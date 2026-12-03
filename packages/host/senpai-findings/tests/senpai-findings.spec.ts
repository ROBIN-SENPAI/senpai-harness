/**
 * REAL-composition coverage: a test-only cordis.yml booted through the
 * vendored Loader mounts the webserver and senpai-findings rows over a
 * fixture `.senpai` workspace, and every assertion observes the served HTTP
 * surface — the state snapshot, evidence downloads, traversal rejection,
 * missing-file handling, and 405 on non-GET.
 */

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@pentest-harness/cordis'
import Loader from '@pentest-harness/cordis-plugin-loader'
import Include from '@pentest-harness/cordis-plugin-include'
import HttpServer from '@pentest-harness/dsh-host-webserver'
import * as SenpaiFindings from '../src/index.ts'

let root: string | undefined
let context: Context | undefined
let previousWorkspace: string | undefined

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  if (root !== undefined) await rm(root, { recursive: true, force: true })
  root = undefined
  if (previousWorkspace === undefined) delete process.env.SENPAI_WORKSPACE
  else process.env.SENPAI_WORKSPACE = previousWorkspace
  previousWorkspace = undefined
})

/** Write a `.senpai` fixture workspace and a two-row cordis.yml, then boot it through the real Loader. */
async function loadComposition(): Promise<Context> {
  root = await mkdtemp(join(tmpdir(), 'dsh-senpai-findings-'))
  previousWorkspace = process.env.SENPAI_WORKSPACE
  process.env.SENPAI_WORKSPACE = root
  const senpaiRoot = join(root, '.senpai')
  await mkdir(join(senpaiRoot, 'evidence'), { recursive: true })
  await writeFile(join(senpaiRoot, 'engagement.json'), JSON.stringify({ name: 'Fixture Lab' }))
  await writeFile(join(senpaiRoot, 'findings.json'), JSON.stringify([{ id: 'F-001', severity: 'high', title: 'Fixture finding' }]))
  await writeFile(join(senpaiRoot, 'audit.jsonl'), `${JSON.stringify({ time: '2026-01-01T00:00:00.000Z', type: 'init' })}\n`)
  await writeFile(join(senpaiRoot, 'evidence', 'proof.txt'), 'evidence body')

  const configPath = join(root, 'cordis.yml')
  await writeFile(configPath, [
    "- name: '@pentest-harness/dsh-host-webserver'",
    '  config:',
    "    host: '127.0.0.1'",
    '    port: 0',
    '- id: senpai-findings',
    "  name: '@pentest-harness/dsh-host-senpai-findings'",
    '',
  ].join('\n'))

  context = new Context()
  context.baseUrl = pathToFileURL(root).href + '/'
  await context.plugin(Loader)
  context.loader.builtins.include = Include
  const modules = new Map<string, unknown>([
    ['@pentest-harness/dsh-host-webserver', HttpServer],
    ['@pentest-harness/dsh-host-senpai-findings', SenpaiFindings],
  ])
  context.loader.internal = {
    version: 'v2',
    async import(specifier: string) {
      if (!modules.has(specifier)) throw new Error(`unexpected Loader import: ${specifier}`)
      return modules.get(specifier)
    },
  } as unknown as NonNullable<typeof context.loader.internal>
  await context.loader.create({
    name: 'cordis:include',
    config: { path: pathToFileURL(configPath).href },
  })
  await context.loader.await()
  return context
}

/** GET one path against the running server. */
async function request(port: number, path: string, init?: RequestInit): Promise<{ status: number; type: string | null; body: string }> {
  const response = await fetch(`http://127.0.0.1:${String(port)}${path}`, init)
  return {
    status: response.status,
    type: response.headers.get('content-type'),
    body: await response.text(),
  }
}

describe('real Loader composition', () => {
  it('serves the engagement/findings/audit snapshot and hashed evidence, with traversal and method guards', { timeout: 60_000 }, async () => {
    const loaded = await loadComposition()
    const unloaded = [...loaded.loader.entries()]
      .filter(entry => entry.fiber === undefined && !entry.disabled)
      .map(entry => entry.options.name)
    expect(unloaded).toEqual([])
    const port = loaded.webServer.port

    const state = await request(port, '/senpai/api/state')
    expect(state.status).toBe(200)
    expect(state.type).toBe('application/json; charset=utf-8')
    const body = JSON.parse(state.body) as { engagement: { name: string }; findings: { id: string }[]; audit: { type: string }[] }
    expect(body.engagement.name).toBe('Fixture Lab')
    expect(body.findings).toEqual([{ id: 'F-001', severity: 'high', title: 'Fixture finding' }])
    expect(body.audit[0]).toMatchObject({ type: 'init' })

    expect((await request(port, '/senpai/api/state', { method: 'POST' })).status).toBe(405)

    const evidence = await request(port, '/senpai/evidence/proof.txt')
    expect(evidence).toMatchObject({ status: 200, body: 'evidence body' })

    await writeFile(join(root!, '.senpai', 'evidence', 'capture.bin'), 'binary blob')
    const unknownExt = await request(port, '/senpai/evidence/capture.bin')
    expect(unknownExt).toMatchObject({ status: 200, type: 'application/octet-stream', body: 'binary blob' })
    expect((await request(port, '/senpai/evidence/proof.txt', { method: 'POST' })).status).toBe(405)
    expect((await request(port, '/senpai/evidence/missing.txt')).status).toBe(404)
    expect((await request(port, '/senpai/evidence/..%2fengagement.json')).status).toBe(404)
    expect((await request(port, '/senpai/evidence/')).status).toBe(404)

    // HMR safety: disposing the row releases both routes, so the unclaimed
    // webserver answers plain 404 instead of the Senpai payload.
    const entry = [...loaded.loader.entries()].find(e => e.options.id === 'senpai-findings')
    expect(entry).toBeDefined()
    await entry!.fiber?.dispose()
    expect((await request(port, '/senpai/api/state')).status).toBe(404)
    expect((await request(port, '/senpai/evidence/proof.txt')).status).toBe(404)
  })

  it('answers an empty, sensible snapshot when no engagement has been initialised', { timeout: 60_000 }, async () => {
    root = await mkdtemp(join(tmpdir(), 'dsh-senpai-findings-empty-'))
    previousWorkspace = process.env.SENPAI_WORKSPACE
    process.env.SENPAI_WORKSPACE = root
    const configPath = join(root, 'cordis.yml')
    await writeFile(configPath, [
      "- name: '@pentest-harness/dsh-host-webserver'",
      '  config:',
      "    host: '127.0.0.1'",
      '    port: 0',
      "- name: '@pentest-harness/dsh-host-senpai-findings'",
      '',
    ].join('\n'))
    context = new Context()
    context.baseUrl = pathToFileURL(root).href + '/'
    await context.plugin(Loader)
    context.loader.builtins.include = Include
    const modules = new Map<string, unknown>([
      ['@pentest-harness/dsh-host-webserver', HttpServer],
      ['@pentest-harness/dsh-host-senpai-findings', SenpaiFindings],
    ])
    context.loader.internal = {
      version: 'v2',
      async import(specifier: string) {
        if (!modules.has(specifier)) throw new Error(`unexpected Loader import: ${specifier}`)
        return modules.get(specifier)
      },
    } as unknown as NonNullable<typeof context.loader.internal>
    await context.loader.create({ name: 'cordis:include', config: { path: pathToFileURL(configPath).href } })
    await context.loader.await()

    const state = await request(context.webServer.port, '/senpai/api/state')
    expect(state.status).toBe(200)
    const body = JSON.parse(state.body) as { engagement: unknown; findings: unknown[]; audit: unknown[] }
    expect(body).toMatchObject({ engagement: null, findings: [], audit: [] })
  })

  it('falls back to each file\'s empty default on malformed JSON/JSONL instead of failing the whole snapshot', { timeout: 60_000 }, async () => {
    root = await mkdtemp(join(tmpdir(), 'dsh-senpai-findings-malformed-'))
    previousWorkspace = process.env.SENPAI_WORKSPACE
    process.env.SENPAI_WORKSPACE = root
    const senpaiRoot = join(root, '.senpai')
    await mkdir(senpaiRoot, { recursive: true })
    await writeFile(join(senpaiRoot, 'engagement.json'), '{not json')
    await writeFile(join(senpaiRoot, 'findings.json'), '[}')
    await writeFile(join(senpaiRoot, 'audit.jsonl'), 'not json either\n')
    const configPath = join(root, 'cordis.yml')
    await writeFile(configPath, [
      "- name: '@pentest-harness/dsh-host-webserver'",
      '  config:',
      "    host: '127.0.0.1'",
      '    port: 0',
      "- name: '@pentest-harness/dsh-host-senpai-findings'",
      '',
    ].join('\n'))
    context = new Context()
    context.baseUrl = pathToFileURL(root).href + '/'
    await context.plugin(Loader)
    context.loader.builtins.include = Include
    const modules = new Map<string, unknown>([
      ['@pentest-harness/dsh-host-webserver', HttpServer],
      ['@pentest-harness/dsh-host-senpai-findings', SenpaiFindings],
    ])
    context.loader.internal = {
      version: 'v2',
      async import(specifier: string) {
        if (!modules.has(specifier)) throw new Error(`unexpected Loader import: ${specifier}`)
        return modules.get(specifier)
      },
    } as unknown as NonNullable<typeof context.loader.internal>
    await context.loader.create({ name: 'cordis:include', config: { path: pathToFileURL(configPath).href } })
    await context.loader.await()

    const state = await request(context.webServer.port, '/senpai/api/state')
    expect(state.status).toBe(200)
    const body = JSON.parse(state.body) as { engagement: unknown; findings: unknown[]; audit: unknown[] }
    expect(body.engagement).toBeNull()
    expect(body.findings).toEqual([])
    expect(body.audit).toEqual([{ type: 'unparsed', raw: 'not json either' }])
  })

  it('falls back to the process cwd when SENPAI_WORKSPACE is unset', { timeout: 60_000 }, async () => {
    previousWorkspace = process.env.SENPAI_WORKSPACE
    delete process.env.SENPAI_WORKSPACE
    root = await mkdtemp(join(tmpdir(), 'dsh-senpai-findings-nowsp-'))
    const configPath = join(root, 'cordis.yml')
    await writeFile(configPath, [
      "- name: '@pentest-harness/dsh-host-webserver'",
      '  config:',
      "    host: '127.0.0.1'",
      '    port: 0',
      "- name: '@pentest-harness/dsh-host-senpai-findings'",
      '',
    ].join('\n'))
    context = new Context()
    context.baseUrl = pathToFileURL(root).href + '/'
    await context.plugin(Loader)
    context.loader.builtins.include = Include
    const modules = new Map<string, unknown>([
      ['@pentest-harness/dsh-host-webserver', HttpServer],
      ['@pentest-harness/dsh-host-senpai-findings', SenpaiFindings],
    ])
    context.loader.internal = {
      version: 'v2',
      async import(specifier: string) {
        if (!modules.has(specifier)) throw new Error(`unexpected Loader import: ${specifier}`)
        return modules.get(specifier)
      },
    } as unknown as NonNullable<typeof context.loader.internal>
    await context.loader.create({ name: 'cordis:include', config: { path: pathToFileURL(configPath).href } })
    await context.loader.await()

    // No assertion on content (the real cwd's `.senpai`, if any, is none of
    // this test's business) — only that the fallback resolves to a usable
    // path and the route answers normally rather than throwing.
    const state = await request(context.webServer.port, '/senpai/api/state')
    expect(state.status).toBe(200)
  })
})
