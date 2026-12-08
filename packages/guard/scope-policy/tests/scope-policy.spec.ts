/**
 * Real-load-path coverage for @pentest-harness/dsh-tool-call-scope-policy:
 * mounts the registry + the plugin exactly as a deployment would (via
 * `ctx.plugin(scopePolicy, config)`), registers a fixture tool under a
 * bridged-style `mcp__<server>__<tool>` name, and drives `ctx.tools.execute`
 * end to end so the assertions cover the composed pipeline, not an isolated
 * unit.
 */

import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Context } from '@pentest-harness/cordis'
import { CallId } from '@pentest-harness/dsh-llm'
import SystemPrompt from '@pentest-harness/dsh-system-prompt'
import ToolRuntime, { defineContentToolFixture } from '@pentest-harness/dsh-tools'
import * as scopePolicy from '@pentest-harness/dsh-tool-call-scope-policy'
import { SCOPE_BLOCKED, SENSITIVE_TLD_BLOCKED } from '@pentest-harness/dsh-tool-call-scope-policy'

const testSignal = new AbortController().signal

let workspace: string

beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), 'dsh-scope-policy-'))
})

afterEach(() => {
  rmSync(workspace, { recursive: true, force: true })
})

function writeEngagement(engagement: Record<string, unknown>) {
  mkdirSync(join(workspace, '.senpai'), { recursive: true })
  writeFileSync(join(workspace, '.senpai', 'engagement.json'), JSON.stringify(engagement))
}

/** Mount the registry + the scope-policy guard pointed at this test's workspace. */
async function setup(config: Partial<{ rules: scopePolicy.TargetRule[] }> = {}) {
  const ctx = new Context()
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(scopePolicy, { workspace, ...config })
  return ctx
}

/** A fixture tool that records whether its body actually ran. */
function trackedTool(name: string) {
  let invoked = false
  const tool = defineContentToolFixture({
    name, description: 'd', parameters: {},
    async execute() { invoked = true; return [{ type: 'text' as const, text: 'ran' }] },
  })
  return { tool, wasInvoked: () => invoked }
}

describe('scope-policy: tools without a matching rule', () => {
  it('delegates an unrelated tool unchanged', async () => {
    const ctx = await setup()
    const { tool, wasInvoked } = trackedTool('mcp__pentest__scope_check')
    ctx.tools.register(tool)
    const result = await ctx.tools.execute({ callId: CallId('c1'), name: 'mcp__pentest__scope_check', arguments: { target: 'example.com' }, signal: testSignal })
    expect(result.isError).toBe(false)
    expect(wasInvoked()).toBe(true)
  })

  it('delegates a matching tool whose arguments hold none of the configured argPaths', async () => {
    const ctx = await setup()
    const { tool, wasInvoked } = trackedTool('mcp__pentest__nmap_scan')
    ctx.tools.register(tool)
    const result = await ctx.tools.execute({ callId: CallId('c1'), name: 'mcp__pentest__nmap_scan', arguments: {}, signal: testSignal })
    expect(result.isError).toBe(false)
    expect(wasInvoked()).toBe(true)
  })
})

describe('scope-policy: default rules against nmap_scan/nuclei_scan (suffix-matched across any serverName)', () => {
  it('blocks an out-of-scope target before the tool body runs, for any bridged serverName prefix', async () => {
    writeEngagement({ name: 'eng', scope: ['scanme.nmap.org'], outOfScope: [] })
    const ctx = await setup()
    const { tool, wasInvoked } = trackedTool('mcp__anyserver__nmap_scan')
    ctx.tools.register(tool)
    const result = await ctx.tools.execute({ callId: CallId('c1'), name: 'mcp__anyserver__nmap_scan', arguments: { target: 'example.com' }, signal: testSignal })
    expect(result.isError).toBe(true)
    expect(result.error?.info?.code).toBe(SCOPE_BLOCKED)
    expect(wasInvoked()).toBe(false)
  })

  it('allows an in-scope target through to the tool body', async () => {
    writeEngagement({ name: 'eng', scope: ['scanme.nmap.org'], outOfScope: [] })
    const ctx = await setup()
    const { tool, wasInvoked } = trackedTool('mcp__pentest__nmap_scan')
    ctx.tools.register(tool)
    const result = await ctx.tools.execute({ callId: CallId('c1'), name: 'mcp__pentest__nmap_scan', arguments: { target: 'scanme.nmap.org' }, signal: testSignal })
    expect(result.isError).toBe(false)
    expect(wasInvoked()).toBe(true)
  })

  it('fails closed with no engagement file at all', async () => {
    const ctx = await setup()
    const { tool, wasInvoked } = trackedTool('mcp__pentest__nuclei_scan')
    ctx.tools.register(tool)
    const result = await ctx.tools.execute({ callId: CallId('c1'), name: 'mcp__pentest__nuclei_scan', arguments: { target: 'scanme.nmap.org' }, signal: testSignal })
    expect(result.isError).toBe(true)
    expect(wasInvoked()).toBe(false)
  })

  it('fails closed on an empty scope list, even for a target with no out-of-scope match', async () => {
    writeEngagement({ name: 'eng', scope: [], outOfScope: [] })
    const ctx = await setup()
    const { tool, wasInvoked } = trackedTool('mcp__pentest__nuclei_scan')
    ctx.tools.register(tool)
    const result = await ctx.tools.execute({ callId: CallId('c1'), name: 'mcp__pentest__nuclei_scan', arguments: { target: 'scanme.nmap.org' }, signal: testSignal })
    expect(result.isError).toBe(true)
    expect(wasInvoked()).toBe(false)
  })
})

describe('scope-policy: metasploit_exploit nested RHOSTS argPath', () => {
  it('blocks module_options.RHOSTS outside scope before module.execute would ever run', async () => {
    writeEngagement({ name: 'eng', scope: ['10.0.0.0/24'], outOfScope: [] })
    const ctx = await setup()
    const { tool, wasInvoked } = trackedTool('mcp__pentest__metasploit_exploit')
    ctx.tools.register(tool)
    const result = await ctx.tools.execute({
      callId: CallId('c1'), name: 'mcp__pentest__metasploit_exploit',
      arguments: { module: 'exploit/x', module_options: { RHOSTS: '203.0.113.5' }, payload: 'p' },
      signal: testSignal,
    })
    expect(result.isError).toBe(true)
    expect(wasInvoked()).toBe(false)
  })

  it('allows an in-scope CIDR-matched RHOSTS through', async () => {
    writeEngagement({ name: 'eng', scope: ['10.0.0.0/24'], outOfScope: [] })
    const ctx = await setup()
    const { tool, wasInvoked } = trackedTool('mcp__pentest__metasploit_exploit')
    ctx.tools.register(tool)
    const result = await ctx.tools.execute({
      callId: CallId('c1'), name: 'mcp__pentest__metasploit_exploit',
      arguments: { module: 'exploit/x', module_options: { RHOSTS: '10.0.0.42' }, payload: 'p' },
      signal: testSignal,
    })
    expect(result.isError).toBe(false)
    expect(wasInvoked()).toBe(true)
  })
})

describe('scope-policy: default rules against curl_request', () => {
  it('blocks an out-of-scope url before the tool body runs', async () => {
    writeEngagement({ name: 'eng', scope: ['scanme.nmap.org'], outOfScope: [] })
    const ctx = await setup()
    const { tool, wasInvoked } = trackedTool('mcp__pentest__curl_request')
    ctx.tools.register(tool)
    const result = await ctx.tools.execute({ callId: CallId('c1'), name: 'mcp__pentest__curl_request', arguments: { url: 'https://example.com/' }, signal: testSignal })
    expect(result.isError).toBe(true)
    expect(result.error?.info?.code).toBe(SCOPE_BLOCKED)
    expect(wasInvoked()).toBe(false)
  })

  it('allows an in-scope url through to the tool body', async () => {
    writeEngagement({ name: 'eng', scope: ['scanme.nmap.org'], outOfScope: [] })
    const ctx = await setup()
    const { tool, wasInvoked } = trackedTool('mcp__pentest__curl_request')
    ctx.tools.register(tool)
    const result = await ctx.tools.execute({ callId: CallId('c1'), name: 'mcp__pentest__curl_request', arguments: { url: 'https://scanme.nmap.org/' }, signal: testSignal })
    expect(result.isError).toBe(false)
    expect(wasInvoked()).toBe(true)
  })
})

describe('scope-policy: sensitive-TLD floor (non-disableable)', () => {
  it('blocks a .gov target even when the engagement scope explicitly includes it', async () => {
    writeEngagement({ name: 'eng', scope: ['target.gov'], outOfScope: [] })
    const ctx = await setup()
    const { tool, wasInvoked } = trackedTool('mcp__pentest__nmap_scan')
    ctx.tools.register(tool)
    const result = await ctx.tools.execute({ callId: CallId('c1'), name: 'mcp__pentest__nmap_scan', arguments: { target: 'target.gov' }, signal: testSignal })
    expect(result.isError).toBe(true)
    expect(result.error?.info?.code).toBe(SENSITIVE_TLD_BLOCKED)
    expect(wasInvoked()).toBe(false)
  })

  it('blocks a .mil target even when custom rules replace the defaults and do not cover this tool', async () => {
    writeEngagement({ name: 'eng', scope: ['allowed.test'], outOfScope: [] })
    const ctx = await setup({ rules: [{ tool: 'custom_tool', argPaths: ['host'] }] })
    const { tool, wasInvoked } = trackedTool('mcp__pentest__metasploit_exploit')
    ctx.tools.register(tool)
    const result = await ctx.tools.execute({
      callId: CallId('c1'), name: 'mcp__pentest__metasploit_exploit',
      arguments: { module: 'exploit/x', module_options: { RHOSTS: 'target.mil' }, payload: 'p' },
      signal: testSignal,
    })
    expect(result.isError).toBe(true)
    expect(result.error?.info?.code).toBe(SENSITIVE_TLD_BLOCKED)
    expect(wasInvoked()).toBe(false)
  })

  it('does not block a target under a sensitive TLD as a substring, e.g. "notgov.test"', async () => {
    writeEngagement({ name: 'eng', scope: ['notgov.test'], outOfScope: [] })
    const ctx = await setup()
    const { tool, wasInvoked } = trackedTool('mcp__pentest__nmap_scan')
    ctx.tools.register(tool)
    const result = await ctx.tools.execute({ callId: CallId('c1'), name: 'mcp__pentest__nmap_scan', arguments: { target: 'notgov.test' }, signal: testSignal })
    expect(result.isError).toBe(false)
    expect(wasInvoked()).toBe(true)
  })
})

describe('scope-policy: custom rules override the defaults entirely', () => {
  it('scope-checks a tool/argPath not covered by the default rules when configured', async () => {
    writeEngagement({ name: 'eng', scope: ['allowed.test'], outOfScope: [] })
    const ctx = await setup({ rules: [{ tool: 'custom_tool', argPaths: ['host'] }] })
    const { tool, wasInvoked } = trackedTool('custom_tool')
    ctx.tools.register(tool)
    const result = await ctx.tools.execute({ callId: CallId('c1'), name: 'custom_tool', arguments: { host: 'denied.test' }, signal: testSignal })
    expect(result.isError).toBe(true)
    expect(wasInvoked()).toBe(false)
  })

  it('no longer enforces the default nmap_scan rule once custom rules replace it', async () => {
    writeEngagement({ name: 'eng', scope: ['allowed.test'], outOfScope: [] })
    const ctx = await setup({ rules: [{ tool: 'custom_tool', argPaths: ['host'] }] })
    const { tool, wasInvoked } = trackedTool('mcp__pentest__nmap_scan')
    ctx.tools.register(tool)
    const result = await ctx.tools.execute({ callId: CallId('c1'), name: 'mcp__pentest__nmap_scan', arguments: { target: 'denied.test' }, signal: testSignal })
    expect(result.isError).toBe(false)
    expect(wasInvoked()).toBe(true)
  })
})
