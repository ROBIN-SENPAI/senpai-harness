#!/usr/bin/env node
// Senpai engagement toolkit: engagement metadata, findings store, evidence
// vault with SHA-256 hashes, audit log, and report generation (md/html/json/sarif).
// Zero dependencies. Data lives in `<workspace>/.senpai/` where the workspace is
// `$SENPAI_WORKSPACE` or the current directory.
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync, copyFileSync, statSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const SEVERITIES = ['critical', 'high', 'medium', 'low', 'info']
const STATUSES = ['confirmed', 'unconfirmed', 'theory', 'fixed', 'accepted']
const ASSET_KINDS = ['host', 'service', 'app', 'endpoint', 'account', 'other']
const IOC_TYPES = ['ip', 'domain', 'url', 'hash', 'file', 'registry', 'other']

const ws = resolve(process.env.SENPAI_WORKSPACE || process.cwd())
const root = join(ws, '.senpai')
const paths = {
  engagement: join(root, 'engagement.json'),
  findings: join(root, 'findings.json'),
  assets: join(root, 'assets.json'),
  iocs: join(root, 'iocs.json'),
  audit: join(root, 'audit.jsonl'),
  evidence: join(root, 'evidence'),
  reports: join(root, 'reports'),
}

const die = (msg) => { console.error(`senpai: ${msg}`); process.exit(1) }
const now = () => new Date().toISOString()
const readJson = (p, fallback) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : fallback)
const writeJson = (p, v) => writeFileSync(p, JSON.stringify(v, null, 2) + '\n')
const ensureDirs = () => { for (const d of [root, paths.evidence, paths.reports]) mkdirSync(d, { recursive: true }) }

/** Parses `--key value`, `--flag`, and repeatable keys into arrays; returns positionals. */
function parseArgs(argv) {
  const flags = {}
  const pos = []
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--') { pos.push(...argv.slice(i + 1)); break }
    if (a.startsWith('--')) {
      const key = a.slice(2)
      const next = argv[i + 1]
      const val = next === undefined || next.startsWith('--') ? true : (i++, next)
      flags[key] = key in flags ? [].concat(flags[key], val) : val
    } else pos.push(a)
  }
  return { flags, pos }
}
const list = (v) => (v === undefined || v === true ? [] : [].concat(v))

function sha256File(file) {
  return new Promise((res, rej) => {
    const h = createHash('sha256')
    createReadStream(file).on('data', c => h.update(c)).on('end', () => res(h.digest('hex'))).on('error', rej)
  })
}

function severityFromCvss(score) {
  if (score >= 9) return 'critical'
  if (score >= 7) return 'high'
  if (score >= 4) return 'medium'
  if (score > 0) return 'low'
  return 'info'
}

function audit(entry) {
  ensureDirs()
  appendFileSync(paths.audit, JSON.stringify({ time: now(), ...entry }) + '\n')
}

async function storeEvidence(file, findingId) {
  if (!existsSync(file)) die(`evidence file not found: ${file}`)
  ensureDirs()
  const hash = await sha256File(file)
  const name = `${hash.slice(0, 12)}-${basename(file)}`
  const dest = join(paths.evidence, name)
  if (!existsSync(dest)) copyFileSync(file, dest)
  const item = { file: `evidence/${name}`, sha256: hash, bytes: statSync(dest).size, addedAt: now() }
  audit({ type: 'evidence', ...item, finding: findingId ?? null })
  return item
}

// ---------------------------------------------------------------- commands

function cmdInit({ flags }) {
  ensureDirs()
  if (existsSync(paths.engagement) && !flags.force) die('engagement already exists (use --force to overwrite)')
  const eng = {
    name: flags.name || basename(ws),
    client: flags.client || '',
    tester: flags.tester || '',
    scope: list(flags.scope).flatMap(s => String(s).split(',')).map(s => s.trim()).filter(Boolean),
    outOfScope: list(flags['out-of-scope']).flatMap(s => String(s).split(',')).map(s => s.trim()).filter(Boolean),
    authorization: flags.authorization || '',
    startedAt: now(),
  }
  writeJson(paths.engagement, eng)
  if (!existsSync(paths.findings)) writeJson(paths.findings, [])
  if (!existsSync(paths.assets)) writeJson(paths.assets, [])
  if (!existsSync(paths.iocs)) writeJson(paths.iocs, [])
  audit({ type: 'init', engagement: eng.name })
  console.log(`Engagement initialised in ${root}`)
}

function loadFindings() { return readJson(paths.findings, []) }
function loadAssets() { return readJson(paths.assets, []) }
function loadIocs() { return readJson(paths.iocs, []) }

// -------------------------------------------------------------------- ioc
//
// `ioc add/list` is a flat registry of indicators of compromise — a value
// (IP/domain/URL/file hash/path/registry key/other) observed or produced
// during the engagement, with an optional note and a link to the finding
// that explains it — included in every report format for blue-team
// handoff. It is pure documentation: nothing here executes a command,
// touches a target, or represents a C2/implant/evasion capability of any
// kind, by deliberate design.
//
// Idea credit: the post-exploitation framework NukeRat
// (`nukeratframework/nukerat`, GPL-3.0) lists "Reports: executed commands,
// IOCs, and compromised hosts" among its features; this reimplements only
// that one reporting concept — a recorded, reportable list of indicators —
// as an original, standalone registry. The repository extract reviewed
// here is itself just a thin public installer (its C2/implant/evasion
// logic is downloaded separately at install time and was neither present
// to read nor is it reused); Senpai's own IOC registry never touches
// anything of that kind.
function nextIocId(iocs) {
  const next = iocs.reduce((m, i) => Math.max(m, Number(i.id.split('-')[1]) || 0), 0) + 1
  return `IOC-${String(next).padStart(3, '0')}`
}

function cmdIoc({ flags, pos }) {
  const [sub, id] = pos
  const iocs = loadIocs()
  if (sub === 'add') {
    if (!flags.value) die('--value is required')
    const type = flags.type ? String(flags.type).toLowerCase() : 'other'
    if (!IOC_TYPES.includes(type)) die(`type must be one of ${IOC_TYPES.join(', ')}`)
    if (flags.finding && !loadFindings().some(f => f.id === flags.finding)) die(`no such finding: ${flags.finding}`)
    const ioc = {
      id: nextIocId(iocs), type, value: String(flags.value),
      notes: flags.notes ? String(flags.notes) : '',
      findingId: flags.finding ? String(flags.finding) : null,
      createdAt: now(),
    }
    iocs.push(ioc)
    ensureDirs(); writeJson(paths.iocs, iocs)
    audit({ type: 'ioc-add', id: ioc.id, iocType: type, value: ioc.value })
    console.log(`Added ${ioc.id} [${type}] ${ioc.value}`)
  } else if (sub === 'list') {
    const type = flags.type ? String(flags.type).toLowerCase() : null
    const rows = iocs.filter(i => !type || i.type === type)
    if (!rows.length) return console.log('No IOCs recorded.')
    for (const i of rows) console.log(`${i.id}  ${i.type.padEnd(8)} ${i.value}${i.findingId ? `  (${i.findingId})` : ''}${i.notes ? `  — ${i.notes}` : ''}`)
  } else if (sub === 'show') {
    const i = iocs.find(x => x.id === id); if (!i) die(`no such IOC: ${id}`)
    console.log(JSON.stringify(i, null, 2))
  } else die('usage: ioc add --type T --value V [--notes N] [--finding F-001] | list [--type T] | show ID')
}

// ------------------------------------------------------------------ assets
//
// A flat, shared registry of what has been found to exist on the engagement
// (`asset add/list/show/tag`), independent of findings — mirroring, in the
// simplest form this zero-dependency toolkit can carry, the "asset graph"
// half of ARTEX's (github.com/BaaRai/ARTEX, AGPL-3.0) dual-graph design: one
// store for *what exists*, kept separate from findings' *what was found*.
// `finding add --asset ID` is the anchor between the two; `asset coverage`
// reports, per asset, how many findings anchor to it. No ARTEX source is
// reused here — this is an original, deliberately flat implementation (one
// array, one optional parent id) of the same shared-registry idea, not a
// generic graph engine.

function nextAssetId(assets) {
  const next = assets.reduce((m, a) => Math.max(m, Number(a.id.split('-')[1]) || 0), 0) + 1
  return `A-${String(next).padStart(3, '0')}`
}

/** True when `host` is covered by `scope` and not excluded by `outOfScope` (plain substring match, either direction — matching the toolkit's existing scope-string convention, not a CIDR/regex engine). */
function hostInScope(host, scope, outOfScope) {
  const hits = (list) => list.some(s => host.includes(s) || s.includes(host))
  if (outOfScope.length && hits(outOfScope)) return false
  if (scope.length && !hits(scope)) return false
  return true
}

// ---------------------------------------------------------- asset importers
//
// `asset import nmap <file>` turns real recon-tool output into asset records
// deterministically — no LLM in the loop, so there is nothing here for a
// model to hallucinate. The parser (XML and greppable `-oG`) is this
// toolkit's own minimal, narrowly-scoped implementation; no code is reused
// from any other project. The one rule worth stating plainly, because it is
// the actual lesson and not obvious from the code: this importer records
// only what nmap observed directly (a host answered; a port was open) and
// never invents a relationship between two hosts just because one scan
// mentions both — two hosts appearing in the same nmap run means the scanner
// reached each of them, not that they can reach each other. Treating
// co-scanning as reachability was identified as a concrete hallucination
// source by pentestcode (github.com/s0ld13rr/pentestcode, MIT) and is worth
// restating here as a durable design constraint on every future importer.

const NMAP_SERVICE_SKILL_HINT = {
  http: 'web server', https: 'web server', 'http-proxy': 'web server',
  ssh: 'ssh', ftp: 'ftp', smtp: 'mail', pop3: 'mail', imap: 'mail',
  smb: 'smb', 'microsoft-ds': 'smb', 'netbios-ssn': 'smb',
  mysql: 'database', postgresql: 'database', 'ms-sql-s': 'database', redis: 'database', mongodb: 'database',
  domain: 'dns', dns: 'dns', docker: 'docker/k8s', 'kubernetes-api': 'docker/k8s',
  jenkins: 'ci/cd', gitlab: 'ci/cd',
}

/** Extracts `attr="value"` pairs from one XML start tag's attribute text. */
function parseXmlAttrs(tagText) {
  const attrs = {}
  for (const m of tagText.matchAll(/(\w[\w:-]*)\s*=\s*"([^"]*)"/g)) attrs[m[1]] = m[2]
  return attrs
}

/** Minimal nmap XML (`-oX`) reader: narrow to the `<host>`/`<port>`/`<osmatch>` shape nmap emits, not a general XML parser. */
function parseNmapXml(content) {
  const hosts = []
  for (const hostBlock of content.matchAll(/<host\b[^>]*>([\s\S]*?)<\/host>/g)) {
    const body = hostBlock[1]
    const addr = [...body.matchAll(/<address\b([^/]*)\/>/g)]
      .map(m => parseXmlAttrs(m[1]))
      .find(a => a.addrtype === 'ipv4' || a.addrtype === 'ipv6')
    if (!addr?.addr) continue
    const hostnameMatch = body.match(/<hostname\b([^/]*)\/>/)
    const osMatch = body.match(/<osmatch\b([^/]*)\/>/)
    const services = []
    for (const portBlock of body.matchAll(/<port\b([^>]*)>([\s\S]*?)<\/port>/g)) {
      const portAttrs = parseXmlAttrs(portBlock[1])
      const portBody = portBlock[2]
      const state = parseXmlAttrs((portBody.match(/<state\b([^/]*)\/>/) ?? [, ''])[1]).state
      if (state !== 'open' && state !== 'open|filtered') continue
      const svc = parseXmlAttrs((portBody.match(/<service\b([^/]*)\/>/) ?? [, ''])[1])
      services.push({
        port: Number(portAttrs.portid ?? 0), protocol: portAttrs.protocol ?? 'tcp',
        service: svc.name ?? '', version: [svc.product, svc.version, svc.extrainfo].filter(Boolean).join(' '),
      })
    }
    hosts.push({
      ip: addr.addr,
      hostname: hostnameMatch ? parseXmlAttrs(hostnameMatch[1]).name : undefined,
      os: osMatch ? parseXmlAttrs(osMatch[1]).name : undefined,
      services,
    })
  }
  return hosts
}

/** Reads nmap's greppable `-oG` format: one `Host: ip (hostname)  Ports: ...` line per host. */
function parseNmapGreppable(content) {
  const hosts = []
  for (const line of content.split('\n')) {
    const m = line.trim().match(/^Host:\s+(\S+)\s*(?:\(([^)]*)\))?\s+Ports:\s+(.+)/)
    if (!m) continue
    const services = []
    for (const entry of m[3].split(/,\s*/)) {
      const parts = entry.trim().split('/')
      if (parts.length < 5) continue
      const [portStr, state, protocol, , service, , version] = parts
      if (state !== 'open' && state !== 'open|filtered') continue
      services.push({ port: Number(portStr) || 0, protocol: protocol || 'tcp', service: service || '', version: version || '' })
    }
    hosts.push({ ip: m[1], hostname: m[2] || undefined, services })
  }
  return hosts
}

// -------------------------------------------------------------- import text
//
// `asset import text` classifies a freeform list of recon values (one per
// line — IPs, hostnames, URLs, emails, usernames pasted from notes, a recon
// tool's plain-text output, anything) into typed asset records, instead of
// requiring a structured format like nmap's XML/greppable output.
//
// Idea credit: the OSINT graph-exploration tool Flowsint
// (`dextmorgn/flowsint`, Apache-2.0) auto-detects an entity's type from a
// raw text line via a priority-ordered list of per-type `detect()` checks
// before adding it to its graph. This reimplements that same
// detect-then-classify idea for Senpai's own asset kinds — the regexes and
// priority order below are written fresh for this toolkit, and no Flowsint
// source is reused. An unrecognized line is skipped rather than guessed at,
// the same deliberate choice Flowsint's `detect_type` makes by returning no
// match instead of a wrong one.

function detectTextAssetKind(line) {
  const v = line.trim()
  if (!v || v.startsWith('#')) return null
  if (/^(?:\d{1,3}\.){3}\d{1,3}(?:\/\d{1,2})?$/.test(v)) return { kind: 'host', value: v }
  if (/^[0-9a-f]{0,4}(:[0-9a-f]{0,4}){2,7}$/i.test(v)) return { kind: 'host', value: v }
  if (/^https?:\/\//i.test(v)) {
    try {
      const u = new URL(v)
      return (u.pathname && u.pathname !== '/') ? { kind: 'endpoint', value: v, host: u.hostname } : { kind: 'host', value: u.hostname }
    } catch { return null }
  }
  if (/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(v)) return { kind: 'account', value: v }
  if (/^(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}$/.test(v) && !v.includes('..')) return { kind: 'host', value: v }
  const isHashLike = [32, 40, 64].includes(v.replace(/^@/, '').length) && /^[0-9a-fA-F]+$/.test(v.replace(/^@/, ''))
  if (/^@?[a-zA-Z0-9_-]{3,80}$/.test(v) && !isHashLike) return { kind: 'account', value: v.replace(/^@/, '') }
  return null
}

function cmdAssetImportText({ file }) {
  if (!existsSync(file)) die(`no such file: ${file}`)
  const lines = readFileSync(file, 'utf8').split(/\r?\n/)
  const eng = readJson(paths.engagement, null)
  const scope = eng?.scope ?? [], outOfScope = eng?.outOfScope ?? []
  const assets = loadAssets()
  let added = 0, updated = 0, skippedOutOfScope = 0, skippedUnrecognized = 0

  for (const raw of lines) {
    const line = raw.trim()
    if (!line) continue
    const hit = detectTextAssetKind(line)
    if (!hit) { skippedUnrecognized++; continue }
    // A bare username/handle has no host component to check against scope
    // (unlike an email, which does) — scope filtering only ever applies to
    // something that names a network location.
    const scopeHost = hit.host || (hit.kind === 'account' ? (hit.value.includes('@') ? hit.value.split('@')[1] : null) : hit.value)
    if (scopeHost && !hostInScope(scopeHost, scope, outOfScope)) { skippedOutOfScope++; continue }
    const existing = assets.find(a => a.kind === hit.kind && a.value === hit.value)
    if (existing) { existing.lastSeenAt = now(); updated++; continue }
    let parent = null
    if (hit.kind === 'endpoint' && hit.host) parent = assets.find(a => a.kind === 'host' && a.value === hit.host)?.id ?? null
    assets.push({ id: nextAssetId(assets), kind: hit.kind, value: hit.value, parent, tags: ['imported:text'], notes: '', firstSeenAt: now(), lastSeenAt: now() })
    added++
  }

  ensureDirs(); writeJson(paths.assets, assets)
  audit({ type: 'asset-import', format: 'text', file, added, updated, skippedOutOfScope, skippedUnrecognized })
  console.log(`Imported text: ${added} asset(s) added, ${updated} updated.`)
  if (skippedOutOfScope) console.log(`Skipped ${skippedOutOfScope} out-of-scope line(s).`)
  if (skippedUnrecognized) console.log(`Skipped ${skippedUnrecognized} unrecognized line(s) (no confident type match).`)
}

function cmdAssetImport({ flags, pos }) {
  const [, format, file] = pos
  if (format === 'text') { if (!file) die('usage: asset import text <file>'); return cmdAssetImportText({ file }) }
  if (format !== 'nmap') die(`unsupported import format: ${format ?? '(none)'} — only 'nmap' and 'text' are supported today`)
  if (!file) die('usage: asset import nmap <file>')
  if (!existsSync(file)) die(`no such file: ${file}`)
  const content = readFileSync(file, 'utf8')
  const hosts = /<nmaprun\b|<\?xml/.test(content) ? parseNmapXml(content) : parseNmapGreppable(content)
  if (!hosts.length) { console.log('No hosts found in the given nmap output.'); return }

  const eng = readJson(paths.engagement, null)
  const scope = eng?.scope ?? [], outOfScope = eng?.outOfScope ?? []
  const assets = loadAssets()
  let hostsAdded = 0, hostsUpdated = 0, servicesAdded = 0, servicesUpdated = 0
  const outOfScopeHosts = []

  for (const host of hosts) {
    if (!hostInScope(host.ip, scope, outOfScope)) { outOfScopeHosts.push(host.ip); continue }
    let hostAsset = assets.find(a => a.kind === 'host' && a.value === host.ip)
    if (hostAsset) { hostAsset.lastSeenAt = now(); hostsUpdated++ } else {
      hostAsset = {
        id: nextAssetId(assets), kind: 'host', value: host.ip, parent: null, tags: [],
        notes: host.hostname ? `hostname: ${host.hostname}` : '',
        firstSeenAt: now(), lastSeenAt: now(),
      }
      if (host.os) hostAsset.tags.push(`os:${host.os}`)
      assets.push(hostAsset); hostsAdded++
    }
    for (const svc of host.services) {
      const value = `${host.ip}:${svc.port}/${svc.protocol}${svc.service ? ` (${svc.service})` : ''}`
      let svcAsset = assets.find(a => a.kind === 'service' && a.parent === hostAsset.id && a.value === value)
      if (svcAsset) { svcAsset.lastSeenAt = now(); servicesUpdated++ } else {
        const hint = NMAP_SERVICE_SKILL_HINT[svc.service.toLowerCase()]
        assets.push({
          id: nextAssetId(assets), kind: 'service', value, parent: hostAsset.id,
          tags: hint ? [hint] : [], notes: svc.version || '',
          firstSeenAt: now(), lastSeenAt: now(),
        })
        servicesAdded++
      }
    }
  }

  ensureDirs(); writeJson(paths.assets, assets)
  audit({ type: 'asset-import', format: 'nmap', file, hostsAdded, hostsUpdated, servicesAdded, servicesUpdated, outOfScope: outOfScopeHosts.length })
  console.log(`Imported nmap output: ${hostsAdded} host(s) added, ${hostsUpdated} updated; ${servicesAdded} service(s) added, ${servicesUpdated} updated.`)
  if (outOfScopeHosts.length) console.log(`Skipped ${outOfScopeHosts.length} out-of-scope host(s): ${outOfScopeHosts.join(', ')}`)
}

function cmdAsset({ flags, pos }) {
  const [sub, id] = pos
  const assets = loadAssets()
  if (sub === 'add') {
    if (!flags.value) die('--value is required (the host/URL/identifier)')
    const kind = flags.kind ? String(flags.kind).toLowerCase() : 'host'
    if (!ASSET_KINDS.includes(kind)) die(`kind must be one of ${ASSET_KINDS.join(', ')}`)
    if (flags.parent && !assets.some(a => a.id === flags.parent)) die(`no such parent asset: ${flags.parent}`)
    const asset = {
      id: nextAssetId(assets),
      kind,
      value: String(flags.value),
      parent: flags.parent ? String(flags.parent) : null,
      tags: list(flags.tag).map(String),
      notes: flags.notes ? String(flags.notes) : '',
      firstSeenAt: now(), lastSeenAt: now(),
    }
    assets.push(asset)
    ensureDirs(); writeJson(paths.assets, assets)
    audit({ type: 'asset-add', id: asset.id, kind, value: asset.value })
    console.log(`Added ${asset.id} [${kind}] ${asset.value}`)
  } else if (sub === 'import') {
    cmdAssetImport({ flags, pos })
  } else if (sub === 'list') {
    const kind = flags.kind ? String(flags.kind).toLowerCase() : null
    const rows = assets.filter(a => !kind || a.kind === kind)
    if (!rows.length) return console.log('No assets.')
    for (const a of rows) console.log(`${a.id}  ${a.kind.padEnd(8)} ${a.value}${a.parent ? `  (under ${a.parent})` : ''}${a.tags.length ? `  [${a.tags.join(', ')}]` : ''}`)
  } else if (sub === 'show') {
    const a = assets.find(x => x.id === id); if (!a) die(`no such asset: ${id}`)
    console.log(JSON.stringify(a, null, 2))
  } else if (sub === 'tag') {
    const a = assets.find(x => x.id === id); if (!a) die(`no such asset: ${id}`)
    for (const t of list(flags.tag)) if (!a.tags.includes(String(t))) a.tags.push(String(t))
    a.lastSeenAt = now()
    writeJson(paths.assets, assets)
    audit({ type: 'asset-tag', id: a.id, tags: a.tags })
    console.log(`Tagged ${a.id}: ${a.tags.join(', ')}`)
  } else if (sub === 'coverage') {
    const findings = loadFindings()
    if (!assets.length) return console.log('No assets.')
    for (const a of assets) {
      const hits = findings.filter(f => f.assetId === a.id)
      const bySev = SEVERITIES.filter(s => hits.some(f => f.severity === s)).map(s => `${s}:${hits.filter(f => f.severity === s).length}`).join(' ')
      console.log(`${a.id}  ${a.kind.padEnd(8)} ${a.value}  —  ${hits.length} finding(s)${bySev ? ` (${bySev})` : ''}`)
    }
  } else if (sub === 'dedupe') {
    cmdAssetDedupe({ flags, assets })
  } else die('usage: asset add|import|list|show|tag|coverage|dedupe')
}

// -------------------------------------------------------------- dedupe
//
// `asset dedupe` finds asset records that are the same real-world thing
// recorded under superficially different spellings (`app.acme.test` vs.
// `https://app.acme.test/`, a stray trailing slash, `www.` vs. bare host),
// and — with `--apply` — merges them without losing anything: tags union,
// the earliest/latest timestamps are kept, every finding and child asset
// pointed at the merged-away id is repointed, and nothing is silently
// deleted outside that one merge.
//
// Idea credit: the web-scraping framework Scrapling (`D4Vinci/Scrapling`,
// BSD-3-Clause) advertises an adaptive parser that "relocates your
// elements when pages update" instead of breaking on a cosmetic change.
// This reimplements that same resilience-to-cosmetic-change idea for
// asset *identity* instead of DOM elements — the normalization rules
// below are this toolkit's own, and no Scrapling source is reused.
// Scheme (http/https), a leading "www.", a default port and a trailing
// slash are all treated as non-identifying for this purpose: within one
// engagement they're read as the same asset.

function normalizeAssetValue(value) {
  let v = String(value).trim().toLowerCase()
  const scheme = v.match(/^(https?):\/\//)?.[1] ?? null
  v = v.replace(/^https?:\/\//, '')
  v = v.replace(/^www\./, '')
  if (scheme === 'http') v = v.replace(/^([^/]+):80(\/|$)/, '$1$2')
  if (scheme === 'https') v = v.replace(/^([^/]+):443(\/|$)/, '$1$2')
  if (v.length > 1) v = v.replace(/\/+$/, '')
  return v
}

function cmdAssetDedupe({ flags, assets }) {
  const groups = new Map()
  for (const a of assets) {
    const key = `${a.kind}:${normalizeAssetValue(a.value)}`
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(a)
  }
  const dupGroups = [...groups.values()].filter(g => g.length > 1)
  if (!dupGroups.length) return console.log('No duplicate-looking assets found.')

  const apply = !!flags.apply
  const findings = apply ? loadFindings() : null
  let merged = 0
  for (const group of dupGroups) {
    const sorted = [...group].sort((a, b) => a.firstSeenAt.localeCompare(b.firstSeenAt))
    const primary = sorted[0]
    const dupes = sorted.slice(1)
    console.log(`${primary.id} [${primary.kind}] ${primary.value}  <-  ${dupes.map(d => `${d.id} (${d.value})`).join(', ')}`)
    if (!apply) continue
    for (const d of dupes) {
      for (const t of d.tags) if (!primary.tags.includes(t)) primary.tags.push(t)
      primary.firstSeenAt = [primary.firstSeenAt, d.firstSeenAt].sort()[0]
      primary.lastSeenAt = [primary.lastSeenAt, d.lastSeenAt].sort().at(-1)
      primary.notes = [primary.notes, d.notes && `(merged from ${d.id}: ${d.value}) ${d.notes}`].filter(Boolean).join(' | ')
      for (const other of assets) if (other.parent === d.id) other.parent = primary.id
      if (findings) for (const f of findings) if (f.assetId === d.id) f.assetId = primary.id
      merged++
    }
    const dupeIds = new Set(dupes.map(d => d.id))
    assets.splice(0, assets.length, ...assets.filter(a => !dupeIds.has(a.id)))
  }
  if (apply && merged) {
    writeJson(paths.assets, assets)
    if (findings) writeJson(paths.findings, findings)
    audit({ type: 'asset-dedupe', groups: dupGroups.length, merged })
    console.log(`\nMerged ${merged} duplicate asset(s) across ${dupGroups.length} group(s).`)
  } else if (!apply) {
    console.log(`\n${dupGroups.length} duplicate group(s) found. Re-run with --apply to merge.`)
  }
}

function downgradeSeverity(sev, steps = 1) {
  const i = SEVERITIES.indexOf(sev)
  return i < 0 ? sev : SEVERITIES[Math.min(SEVERITIES.length - 1, i + steps)]
}

function targetHost(target) {
  try { return new URL(target).hostname } catch { return (target || '').split('/')[0] }
}

function targetPath(target) {
  try { return new URL(target).pathname } catch { return target || '' }
}

// -------------------------------------------------------------- triage
//
// `finding triage` is a deterministic, evidence-only quality check over
// findings already on file — no network request, no LLM, nothing that can
// hallucinate. It flags a finding whose stored text does not yet back up
// its own claim, so a human reviews it before it goes in front of a client.
// The checks below (content-signature-vs-claim, concrete-PoC-required,
// internal-target note, public-CORS downgrade) are this toolkit's own
// regex sets and thresholds, written fresh for Senpai's finding shape; the
// *shape* of the idea — don't trust a title alone, and separately flag a
// few conditions worth a second look before reporting — is what the web
// vulnerability scanner BugScanner (`eldarshiraliyev/BugScanner`, MIT)
// calls its false-positive filter. No BugScanner source is reused, and
// unlike BugScanner's autonomous filter this never silently drops or
// mutates a finding — only `--apply` changes anything, and only a `status`
// or `severity` field, never a delete. The sensitive-file-signature check
// reads each attached evidence file's own stored content (capped at
// EVIDENCE_SNIFF_BYTES), not just its filename — found necessary during a
// real local-target exercise, where a genuine SQL-dump leak with correct
// evidence attached was still flagged "recheck" because the signature had
// only ever been matched against the free-text description/reproduction.

const SENSITIVE_PATH_SIGNATURES = [
  { marker: /\.env(?:$|[?#])/i, signature: /^[A-Z_][A-Z0-9_]*\s*=|DB_(?:HOST|USER|PASS|NAME)|SECRET_KEY|API_KEY/im },
  { marker: /\.git\/(?:HEAD|config)(?:$|[?#])/i, signature: /^ref:\s+refs\/|repositoryformatversion/im },
  { marker: /\.(?:sql|bak|backup)(?:$|[?#])/i, signature: /CREATE\s+TABLE|INSERT\s+INTO|mysqldump|pg_dump/i },
  { marker: /\.(?:pem|key)(?:$|[?#])/i, signature: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/ },
  { marker: /phpinfo/i, signature: /<title>phpinfo\(\)<\/title>|PHP Extension/i },
]

const INTERNAL_HOST_PATTERN = /^(?:localhost|127(?:\.\d+){3}|::1|10(?:\.\d+){3}|192\.168(?:\.\d+){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d+){2}|[\w-]+\.(?:local|internal|test))$/i

const EVIDENCE_SNIFF_BYTES = 8192

/** Reads up to EVIDENCE_SNIFF_BYTES of an already-stored evidence file's own content, for signature matching. */
function readEvidenceSnippet(evidenceFile) {
  try {
    const full = join(root, evidenceFile)
    return readFileSync(full, 'utf8').slice(0, EVIDENCE_SNIFF_BYTES)
  } catch { return '' }
}

function triageOne(f) {
  const verdicts = []
  const evidenceText = f.evidence.map(e => `${e.file}\n${readEvidenceSnippet(e.file)}`).join('\n')
  const text = [f.description, f.reproduction, evidenceText].join('\n')

  const sig = SENSITIVE_PATH_SIGNATURES.find(s => s.marker.test(f.target) || s.marker.test(f.title))
  if (sig && !sig.signature.test(text)) {
    verdicts.push({ rule: 'sensitive-file-signature', level: 'recheck', message: 'target looks like a sensitive file, but the stored description/reproduction/evidence has no matching content signature — confirm it really exposes what the title claims' })
  }

  if (['critical', 'high', 'medium'].includes(f.severity) && f.reproduction.trim().length < 10 && f.evidence.length === 0) {
    verdicts.push({ rule: 'concrete-poc', level: 'recheck', message: `${f.severity} finding has no reproduction steps and no evidence file on record` })
  }

  const host = targetHost(f.target)
  if (host && INTERNAL_HOST_PATTERN.test(host)) {
    verdicts.push({ rule: 'internal-target', level: 'note', message: 'target host looks internal/private — confirm real-world exploitability before this goes in an external-facing report' })
  }

  if (/cors/i.test(f.title) && /wildcard/i.test(f.title) && ['medium', 'high'].includes(f.severity)) {
    const path = targetPath(f.target)
    if (/\/(?:public|open|health|status)(?:\/|$)/i.test(path) && !/\/(?:auth|user|account|token|admin)(?:\/|$)/i.test(path)) {
      verdicts.push({ rule: 'cors-wildcard-public', level: 'downgrade', message: `wildcard CORS on a public-looking endpoint is usually info-level, not ${f.severity}` })
    }
  }

  return verdicts
}

function cmdFindingTriage({ flags, pos, findings }) {
  const id = pos[1]
  const targets = id ? findings.filter(f => f.id === id) : findings
  if (id && !targets.length) die(`no such finding: ${id}`)
  const apply = !!flags.apply
  let flagged = 0, changed = 0
  for (const f of targets) {
    const verdicts = triageOne(f)
    if (!verdicts.length) continue
    flagged++
    console.log(`${f.id}  [${f.severity}/${f.status}] ${f.title}`)
    for (const v of verdicts) {
      console.log(`  [${v.level}] ${v.rule}: ${v.message}`)
      if (!apply) continue
      if (v.level === 'recheck' && f.status === 'confirmed') { f.status = 'unconfirmed'; f.updatedAt = now(); changed++ }
      if (v.level === 'downgrade') { f.severity = downgradeSeverity(f.severity); f.updatedAt = now(); changed++ }
    }
  }
  if (!flagged) { console.log(id ? `${id}: no triage flags.` : 'No triage flags.'); return }
  if (apply && changed) {
    writeJson(paths.findings, findings)
    audit({ type: 'finding-triage', id: id ?? null, flagged, changed })
    console.log(`\nApplied: ${changed} field change(s) across ${flagged} flagged finding(s).`)
  } else {
    console.log(`\n${flagged} finding(s) flagged. Re-run with --apply to act on 'recheck'/'downgrade' verdicts ('note' verdicts are never applied).`)
  }
}

// -------------------------------------------------------------- intel
//
// `finding intel` builds ready-to-open reference/exploit-search URLs for a
// finding from its own stored text — CVE ids and the CWE id are extracted
// with regex, nothing is fabricated. It never makes an HTTP request itself
// (consistent with the rest of this zero-dependency, offline-by-default
// toolkit): it only prints links for a human to open.
//
// Idea credit: the local AI pentest assistant METATRON
// (`sooryathejas/METATRON`, MIT) has an LLM tool-call that itself queries
// DuckDuckGo and fetches cve.mitre.org live to research a vulnerability.
// This is a much narrower, offline reimplementation of just the
// "CVE-aware vs. CWE-aware vs. generic" routing idea from METATRON's
// `search.py::handle_search_dispatch` — building the right kind of lookup
// link for what the finding already says, not requesting or reading
// anything over the network itself. No METATRON source is reused.

const CVE_PATTERN = /\bCVE-\d{4}-\d{4,7}\b/gi

function findingIntelLinks(f) {
  const text = [f.title, f.description, f.reproduction, f.remediation, ...(f.references || [])].join('\n')
  const cves = [...new Set([...text.matchAll(CVE_PATTERN)].map(m => m[0].toUpperCase()))]
  const links = []
  for (const cve of cves) {
    links.push({ label: `NVD: ${cve}`, url: `https://nvd.nist.gov/vuln/detail/${cve}` })
    links.push({ label: `MITRE: ${cve}`, url: `https://cve.mitre.org/cgi-bin/cvename.cgi?name=${cve}` })
    links.push({ label: `Exploit-DB search: ${cve}`, url: `https://www.exploit-db.com/search?cve=${cve}` })
    links.push({ label: `GitHub PoC search: ${cve}`, url: `https://github.com/search?q=${encodeURIComponent(`${cve} poc`)}&type=repositories` })
  }
  const cweNum = f.cwe ? String(f.cwe).match(/\d+/)?.[0] : null
  if (cweNum) links.push({ label: `MITRE CWE-${cweNum}`, url: `https://cwe.mitre.org/data/definitions/${cweNum}.html` })
  if (!cves.length) {
    links.push({ label: 'Exploit-DB search (by title)', url: `https://www.exploit-db.com/search?q=${encodeURIComponent(f.title)}` })
    links.push({ label: 'GitHub PoC search (by title)', url: `https://github.com/search?q=${encodeURIComponent(`${f.title} poc`)}&type=repositories` })
  }
  links.push({ label: 'General web search', url: `https://duckduckgo.com/html/?q=${encodeURIComponent(`${f.title} exploit vulnerability`)}` })
  return { cves, links }
}

function cmdFindingIntel({ pos, findings }) {
  const id = pos[1]
  if (!id) die('usage: finding intel ID')
  const f = findings.find(x => x.id === id); if (!f) die(`no such finding: ${id}`)
  const { cves, links } = findingIntelLinks(f)
  console.log(`${f.id}  ${f.title}`)
  if (cves.length) console.log(`CVE reference(s) found in finding text: ${cves.join(', ')}`)
  else console.log('No CVE id found in finding text — using title-based search links.')
  for (const l of links) console.log(`  ${l.label.padEnd(32)} ${l.url}`)
}

// -------------------------------------------------------------- verify-bac
//
// `finding verify-bac` turns a broken-access-control/IDOR hypothesis into a
// deterministic verdict from two already-captured HTTP response bodies: the
// original response (seen as the legitimate identity) and the response
// received when the same request was replayed under a second identity's
// session/token. It never performs the replay itself — Senpai does not
// speak HTTP to a target — only compares two files the tester already
// saved (from Burp, curl, mitmproxy, anything).
//
// Idea credit: the Burp Suite extension Sectiv (`zack0x01/sectiv`, MIT) has
// an `IdentitySwap` engine that performs the swap-and-replay itself inside
// Burp, then verifies the hypothesis by token/line similarity plus a
// negative-phrase and marker check, producing a CERTAIN/FIRM/TENTATIVE
// verdict. This reimplements only that comparison/verdict logic — the
// similarity function, phrase list and thresholds below are written fresh
// for this toolkit — as a standalone, replay-free comparator over files the
// tester already has. No Sectiv source is reused.

const BAC_DENIAL_PHRASES = [
  'access denied', 'permission denied', 'not authorized', 'unauthorized',
  'forbidden', 'authentication required', 'session expired', 'invalid session',
  'invalid token', 'please log in', 'please sign in', 'login required',
]

function bacTokens(text) {
  return new Set((text.toLowerCase().match(/[a-z0-9]{2,}/g) || []).slice(0, 6000))
}

function bacLines(text) {
  return new Set(text.split(/\r?\n/).map(l => l.trim()).filter(l => l.length >= 4).slice(0, 800))
}

function bacSimilarity(left, right) {
  if (left === right) return 1
  const lt = bacTokens(left), rt = bacTokens(right)
  if (!lt.size || !rt.size) return 0
  let intersection = 0
  for (const t of lt) if (rt.has(t)) intersection++
  const jaccard = intersection / (lt.size + rt.size - intersection)
  const ll = bacLines(left), rl = bacLines(right)
  let common = 0
  for (const l of ll) if (rl.has(l)) common++
  const lineRatio = (ll.size && rl.size) ? common / Math.max(ll.size, rl.size) : 0
  return Math.max(jaccard, lineRatio)
}

function evaluateBacSwap({ originalBody, swappedBody, swappedStatus, marker }) {
  if (swappedStatus !== undefined && [401, 403, 407].includes(Number(swappedStatus))) {
    return { vulnerable: false, confidence: 'tentative', similarity: 0, reason: `Server rejected the swapped request with HTTP ${swappedStatus} — the endpoint appears to enforce authorization.` }
  }
  const swappedLower = swappedBody.toLowerCase()
  const denial = BAC_DENIAL_PHRASES.find(p => swappedLower.includes(p))
  if (denial && swappedBody.length < originalBody.length * 0.6) {
    return { vulnerable: false, confidence: 'tentative', similarity: 0, reason: `The swapped-identity response looks like an authorization error ("${denial}").` }
  }
  if (!swappedBody.trim() || !originalBody.trim()) {
    return { vulnerable: false, confidence: 'tentative', similarity: 0, reason: 'One of the two responses is empty — cannot compare.' }
  }
  const similarity = bacSimilarity(originalBody, swappedBody)
  const lengthRatio = swappedBody.length / Math.max(originalBody.length, 1)
  const markerSeen = !!marker && swappedLower.includes(String(marker).toLowerCase())
  if (lengthRatio < 0.35) {
    return { vulnerable: false, confidence: 'tentative', similarity, reason: `The swapped-identity response is much smaller than the original (${Math.round(lengthRatio * 100)}%).` }
  }
  if (similarity < 0.72) {
    return { vulnerable: false, confidence: 'tentative', similarity, reason: 'The responses differ substantially — the second identity does not appear to receive the first identity\'s data.' }
  }
  const confidence = markerSeen && similarity >= 0.80 ? 'certain' : (markerSeen || similarity >= 0.92) ? 'firm' : 'tentative'
  let reason = `Swapped-identity response is ${Math.round(similarity * 100)}% similar to the original`
  reason += markerSeen ? '; the original identity\'s marker text was present in it.' : '.'
  if (!markerSeen) reason += ' Review manually to rule out a public or shared resource.'
  return { vulnerable: true, confidence, similarity, reason }
}

const BAC_CONFIDENCE_SCORE = { certain: 0.95, firm: 0.75, tentative: 0.4 }

function cmdFindingVerifyBac({ flags, pos, findings }) {
  const id = pos[1]
  if (!id) die('usage: finding verify-bac ID --original FILE --swapped FILE [--status N] [--marker TEXT] [--apply]')
  const f = findings.find(x => x.id === id); if (!f) die(`no such finding: ${id}`)
  if (!flags.original || !flags.swapped) die('--original FILE and --swapped FILE are both required')
  const originalBody = readFileSync(String(flags.original), 'utf8')
  const swappedBody = readFileSync(String(flags.swapped), 'utf8')
  const verdict = evaluateBacSwap({ originalBody, swappedBody, swappedStatus: flags.status, marker: flags.marker })
  console.log(`${f.id}  ${f.title}`)
  console.log(`  vulnerable:  ${verdict.vulnerable}`)
  console.log(`  confidence:  ${verdict.confidence} (similarity ${(verdict.similarity * 100).toFixed(1)}%)`)
  console.log(`  reason:      ${verdict.reason}`)
  if (flags.apply) {
    f.confidence = BAC_CONFIDENCE_SCORE[verdict.confidence]
    f.reproduction = [f.reproduction, `[verify-bac] ${verdict.reason}`].filter(Boolean).join('\n')
    f.updatedAt = now()
    writeJson(paths.findings, findings)
    audit({ type: 'finding-verify-bac', id: f.id, vulnerable: verdict.vulnerable, confidence: verdict.confidence })
    console.log(`\nApplied: confidence set to ${f.confidence}, reason appended to reproduction.`)
  }
}

// -------------------------------------------------------------- templates
//
// `finding add --template T` pre-fills description/impact/remediation/CWE
// from a small built-in checklist for a vulnerability class, so a finding
// starts from a methodology reminder instead of a blank field; any flag the
// tester also passes (`--description`, `--cwe`, ...) overrides the
// template's value for that field, never the other way round.
//
// Idea credit: the AI code-audit platform AutoCVE (`YSLONG233/AutoCVE`,
// AGPL-3.0) has a "Skills" system — a library of per-vulnerability-class
// methodology documents (e.g. "Java deserialization auditing", "SSRF
// detection methods") bindable to its audit pipeline's stages. AutoCVE's
// own skill *content* is not bundled in its repository (skills are a
// user-supplied `skill_library/` directory) and none of it is reused here;
// only the "a small checklist per vulnerability class, selectable by name"
// structure is reimplemented, with wording written fresh for this toolkit.
const FINDING_TEMPLATES = {
  xss: {
    cwe: 'CWE-79',
    description: 'User-controlled input is reflected/stored and rendered without adequate output encoding, allowing injected script to run in another user\'s browser session.',
    impact: 'Session/token theft, UI redressing, actions performed as the victim, or further client-side compromise depending on what the page can reach.',
    remediation: 'Context-aware output encoding at the render sink (HTML/attribute/JS/URL as appropriate), a restrictive Content-Security-Policy, and treating all user input as untrusted regardless of any client-side filtering.',
  },
  sqli: {
    cwe: 'CWE-89',
    description: 'User-controlled input reaches a SQL statement without parameterization, letting an attacker alter the query\'s logic or extract data outside the intended scope.',
    impact: 'Unauthorized data read/write, authentication bypass, or — depending on DB privileges and stacked-query support — broader database or host compromise.',
    remediation: 'Parameterized queries/prepared statements everywhere user input reaches SQL; least-privilege DB accounts; no string-concatenated queries.',
  },
  ssrf: {
    cwe: 'CWE-918',
    description: 'The server fetches a URL/host supplied or influenced by the user, with no restriction on destination — including internal/private address ranges and cloud metadata endpoints.',
    impact: 'Internal network/service reconnaissance and access, cloud credential theft via metadata endpoints, or pivoting through the server as a proxy.',
    remediation: 'An allowlist of permitted destination hosts/schemes resolved and enforced server-side (not client-suppliable), blocking private/link-local/metadata ranges, and disabling unneeded URL schemes and redirects.',
  },
  idor: {
    cwe: 'CWE-639',
    description: 'An object/record is reached by a predictable or attacker-controlled identifier, and the server does not verify that the requesting identity is authorized to access that specific object.',
    impact: 'Unauthorized read/write access to other users\' data or actions, scaling to every record reachable by iterating the identifier.',
    remediation: 'Enforce an object-level authorization check on every access (not just authentication), scoped to the requesting identity, server-side and on every request path that reaches the object.',
  },
  xxe: {
    cwe: 'CWE-611',
    description: 'An XML parser processes attacker-supplied XML with external entity resolution enabled, letting a crafted DOCTYPE read local files or reach internal/external URLs.',
    impact: 'Local file disclosure, SSRF via entity resolution, or denial of service (entity expansion).',
    remediation: 'Disable DTD processing and external entity resolution in the XML parser configuration (the library\'s secure-by-default mode, where available); never accept XML from untrusted input unless parsed with external entities off.',
  },
  'upload-rce': {
    cwe: 'CWE-434',
    description: 'An uploaded file is accepted with insufficient validation of its type/content and is stored somewhere the web server will execute, or is later processed by something that will.',
    impact: 'Remote code execution on the server, limited by the hosting account\'s privileges.',
    remediation: 'Validate file content (not just extension/Content-Type), store uploads outside any executable web root with randomized names, and serve them with a non-executable content type/disposition.',
  },
  deserialization: {
    cwe: 'CWE-502',
    description: 'Attacker-controlled data is deserialized by a format/library capable of instantiating arbitrary types or invoking code as a side effect of deserialization.',
    impact: 'Remote code execution, or object-graph-driven logic abuse, depending on what gadget classes are reachable on the classpath/runtime.',
    remediation: 'Never deserialize untrusted data with a format that supports type instantiation; prefer data-only formats (JSON/plain DTOs) for anything crossing a trust boundary, or an allowlist of deserializable types where the format is unavoidable.',
  },
  ssti: {
    cwe: 'CWE-1336',
    description: 'User-controlled input is passed into a template-rendering engine in a way that lets template syntax itself execute, rather than only being interpolated as data.',
    impact: 'Information disclosure up to remote code execution, depending on what the template engine\'s sandbox (if any) permits.',
    remediation: 'Never render user input as template source; pass it only as data/variables into a pre-defined, trusted template, with escaping appropriate to the output context.',
  },
}

async function cmdFinding({ flags, pos }) {
  const [sub, id] = pos
  const findings = loadFindings()
  if (sub === 'templates') {
    for (const [name, t] of Object.entries(FINDING_TEMPLATES)) console.log(`${name.padEnd(16)} ${t.cwe.padEnd(10)} ${t.description.slice(0, 80)}…`)
    return
  }
  if (sub === 'add') {
    if (!flags.title) die('--title is required')
    let severity = flags.severity ? String(flags.severity).toLowerCase() : undefined
    const cvss = flags.cvss !== undefined ? Number(flags.cvss) : undefined
    if (cvss !== undefined && (Number.isNaN(cvss) || cvss < 0 || cvss > 10)) die('--cvss must be 0-10')
    if (!severity && cvss !== undefined) severity = severityFromCvss(cvss)
    if (!severity) die('--severity (critical|high|medium|low|info) or --cvss is required')
    if (!SEVERITIES.includes(severity)) die(`severity must be one of ${SEVERITIES.join(', ')}`)
    const status = flags.status ? String(flags.status) : 'unconfirmed'
    if (!STATUSES.includes(status)) die(`status must be one of ${STATUSES.join(', ')}`)
    if (flags.asset && !loadAssets().some(a => a.id === flags.asset)) die(`no such asset: ${flags.asset} (see 'senpai asset list')`)
    const confidence = flags.confidence !== undefined ? Number(flags.confidence) : null
    if (confidence !== null && (Number.isNaN(confidence) || confidence < 0 || confidence > 1)) die('--confidence must be 0-1')
    let template = null
    if (flags.template) {
      template = FINDING_TEMPLATES[String(flags.template).toLowerCase()]
      if (!template) die(`no such template: ${flags.template} — see 'senpai finding templates'`)
    }
    const evidence = []
    for (const f of list(flags.evidence)) evidence.push(await storeEvidence(f))
    const next = findings.reduce((m, f) => Math.max(m, Number(f.id.split('-')[1]) || 0), 0) + 1
    const finding = {
      id: `F-${String(next).padStart(3, '0')}`,
      title: String(flags.title),
      severity, cvss: cvss ?? null,
      cvssVector: flags['cvss-vector'] ? String(flags['cvss-vector']) : null,
      confidence,
      status,
      target: flags.target ? String(flags.target) : '',
      assetId: flags.asset ? String(flags.asset) : null,
      description: flags.description ? String(flags.description) : (template?.description ?? ''),
      impact: flags.impact ? String(flags.impact) : (template?.impact ?? ''),
      reproduction: flags.repro ? String(flags.repro) : '',
      remediation: flags.remediation ? String(flags.remediation) : (template?.remediation ?? ''),
      references: list(flags.ref).map(String),
      cwe: flags.cwe ? String(flags.cwe) : (template?.cwe ?? null),
      evidence,
      createdAt: now(), updatedAt: now(),
    }
    findings.push(finding)
    ensureDirs(); writeJson(paths.findings, findings)
    audit({ type: 'finding-add', id: finding.id, severity, status })
    console.log(`Added ${finding.id} [${severity}/${status}] ${finding.title}`)
  } else if (sub === 'list') {
    const sev = flags.severity ? String(flags.severity).toLowerCase() : null
    const minConf = flags['min-confidence'] !== undefined ? Number(flags['min-confidence']) : null
    const rows = findings.filter(f => (!sev || f.severity === sev) && (minConf === null || (f.confidence ?? 0) >= minConf))
      .sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity))
    if (!rows.length) return console.log('No findings.')
    for (const f of rows) console.log(`${f.id}  ${f.severity.padEnd(8)} ${f.status.padEnd(11)} ${f.confidence !== null && f.confidence !== undefined ? `conf:${f.confidence.toFixed(2)} ` : ''}${f.title}${f.target ? `  (${f.target})` : ''}`)
  } else if (sub === 'show') {
    const f = findings.find(x => x.id === id); if (!f) die(`no such finding: ${id}`)
    console.log(JSON.stringify(f, null, 2))
  } else if (sub === 'update') {
    const f = findings.find(x => x.id === id); if (!f) die(`no such finding: ${id}`)
    if (flags.status) { if (!STATUSES.includes(String(flags.status))) die(`status must be one of ${STATUSES.join(', ')}`); f.status = String(flags.status) }
    if (flags.severity) { if (!SEVERITIES.includes(String(flags.severity))) die(`severity must be one of ${SEVERITIES.join(', ')}`); f.severity = String(flags.severity) }
    for (const [flag, key] of [['title', 'title'], ['target', 'target'], ['description', 'description'], ['impact', 'impact'], ['repro', 'reproduction'], ['remediation', 'remediation'], ['cwe', 'cwe'], ['cvss-vector', 'cvssVector']]) {
      if (flags[flag] !== undefined && flags[flag] !== true) f[key] = String(flags[flag])
    }
    if (flags.asset !== undefined && flags.asset !== true) {
      if (!loadAssets().some(a => a.id === flags.asset)) die(`no such asset: ${flags.asset} (see 'senpai asset list')`)
      f.assetId = String(flags.asset)
    }
    if (flags.cvss !== undefined) {
      const cvss = Number(flags.cvss)
      if (Number.isNaN(cvss) || cvss < 0 || cvss > 10) die('--cvss must be 0-10')
      f.cvss = cvss
    }
    if (flags.confidence !== undefined) {
      const confidence = Number(flags.confidence)
      if (Number.isNaN(confidence) || confidence < 0 || confidence > 1) die('--confidence must be 0-1')
      f.confidence = confidence
    }
    for (const ref of list(flags.ref)) f.references.push(String(ref))
    for (const file of list(flags.evidence)) f.evidence.push(await storeEvidence(file, f.id))
    f.updatedAt = now()
    writeJson(paths.findings, findings)
    audit({ type: 'finding-update', id: f.id, status: f.status, severity: f.severity })
    console.log(`Updated ${f.id}`)
  } else if (sub === 'triage') {
    cmdFindingTriage({ flags, pos, findings })
  } else if (sub === 'intel') {
    cmdFindingIntel({ pos, findings })
  } else if (sub === 'verify-bac') {
    cmdFindingVerifyBac({ flags, pos, findings })
  } else die('usage: finding add|list|show|update|triage|intel|verify-bac|templates')
}

async function cmdEvidence({ flags, pos }) {
  const [sub, file] = pos
  if (sub !== 'add' || !file) die('usage: evidence add <file> [--finding F-001]')
  const item = await storeEvidence(file, flags.finding ? String(flags.finding) : undefined)
  if (flags.finding) {
    const findings = loadFindings()
    const f = findings.find(x => x.id === flags.finding); if (!f) die(`no such finding: ${flags.finding}`)
    f.evidence.push(item); f.updatedAt = now(); writeJson(paths.findings, findings)
  }
  console.log(`${item.file}  sha256=${item.sha256}`)
}

function cmdLog({ flags, pos }) {
  const note = pos.join(' ') || (flags.note ? String(flags.note) : '')
  if (!note) die('usage: log <note> [--target host]')
  audit({ type: 'note', note, target: flags.target ? String(flags.target) : null })
  console.log('Logged.')
}

/** Runs a command, tee-ing output to the evidence vault and recording it in the audit log. */
async function cmdRun({ pos }) {
  if (!pos.length) die('usage: run -- <command> [args...]')
  ensureDirs()
  const started = now()
  const slug = `${started.replace(/[:.]/g, '-')}-${basename(pos[0]).replace(/[^\w.-]/g, '_')}`
  const outFile = join(paths.evidence, `${slug}.log`)
  const out = createWriteStream(outFile)
  const child = spawn(pos[0], pos.slice(1), { stdio: ['inherit', 'pipe', 'pipe'], shell: false })
  child.stdout.on('data', c => { process.stdout.write(c); out.write(c) })
  child.stderr.on('data', c => { process.stderr.write(c); out.write(c) })
  const code = await new Promise(res => {
    child.on('error', err => { out.write(`spawn error: ${err.message}\n`); res(127) })
    child.on('close', c => res(c ?? 1))
  })
  await new Promise(res => out.end(res))
  const hash = await sha256File(outFile)
  audit({ type: 'command', command: pos, exitCode: code, startedAt: started, endedAt: now(), output: `evidence/${basename(outFile)}`, sha256: hash })
  console.error(`[senpai] exit ${code}; output saved to .senpai/evidence/${basename(outFile)}`)
  process.exitCode = code
}

// ---------------------------------------------------------------- reports

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const sorted = (fs) => [...fs].sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || a.id.localeCompare(b.id))
const counts = (fs) => Object.fromEntries(SEVERITIES.map(s => [s, fs.filter(f => f.severity === s).length]))

/** Per-asset finding counts, sorted by hit count descending; assets with zero findings last. */
function assetCoverage(assets, fs) {
  return [...assets]
    .map(a => ({ asset: a, hits: fs.filter(f => f.assetId === a.id) }))
    .sort((a, b) => b.hits.length - a.hits.length)
}

function reportMarkdown(eng, fs, assets = [], iocs = []) {
  const c = counts(fs)
  const L = []
  L.push(`# Penetration Test Report — ${eng.name}`, '')
  L.push(`- **Client:** ${eng.client || 'n/a'}`, `- **Tester:** ${eng.tester || 'n/a'}`, `- **Generated:** ${now()}`)
  L.push(`- **In scope:** ${eng.scope?.join(', ') || 'n/a'}`)
  if (eng.outOfScope?.length) L.push(`- **Out of scope:** ${eng.outOfScope.join(', ')}`)
  if (eng.authorization) L.push(`- **Authorization:** ${eng.authorization}`)
  L.push('', '## Summary', '', '| Severity | Count |', '|---|---|')
  for (const s of SEVERITIES) L.push(`| ${s} | ${c[s]} |`)
  if (assets.length) {
    L.push('', '## Asset Coverage', '', '| Asset | Kind | Findings |', '|---|---|---|')
    for (const { asset, hits } of assetCoverage(assets, fs)) L.push(`| ${asset.value} | ${asset.kind} | ${hits.length} |`)
  }
  if (iocs.length) {
    L.push('', '## Indicators of Compromise', '', '| Type | Value | Finding | Notes |', '|---|---|---|---|')
    for (const i of iocs) L.push(`| ${i.type} | \`${i.value}\` | ${i.findingId || ''} | ${i.notes} |`)
  }
  L.push('', '## Findings', '')
  for (const f of sorted(fs)) {
    L.push(`### ${f.id} — ${f.title}`, '')
    L.push(`- **Severity:** ${f.severity}${f.cvss !== null ? ` (CVSS ${f.cvss})` : ''}`, `- **Status:** ${f.status}`)
    if (f.target) L.push(`- **Target:** ${f.target}`)
    if (f.assetId) L.push(`- **Asset:** ${f.assetId}`)
    if (f.confidence !== null && f.confidence !== undefined) L.push(`- **Confidence:** ${f.confidence.toFixed(2)}`)
    if (f.cwe) L.push(`- **CWE:** ${f.cwe}`)
    if (f.cvssVector) L.push(`- **CVSS vector:** \`${f.cvssVector}\``)
    for (const [label, key] of [['Description', 'description'], ['Impact', 'impact'], ['Reproduction', 'reproduction'], ['Remediation', 'remediation']]) {
      if (f[key]) L.push('', `**${label}**`, '', f[key])
    }
    if (f.evidence.length) { L.push('', '**Evidence**', ''); for (const e of f.evidence) L.push(`- \`${e.file}\` (sha256 \`${e.sha256.slice(0, 16)}…\`)`) }
    if (f.references.length) { L.push('', '**References**', ''); for (const r of f.references) L.push(`- ${r}`) }
    L.push('')
  }
  if (!fs.length) L.push('_No findings recorded._', '')
  return L.join('\n')
}

function reportHtml(eng, fs, assets = [], iocs = []) {
  const c = counts(fs)
  const color = { critical: '#b91c1c', high: '#ea580c', medium: '#ca8a04', low: '#2563eb', info: '#6b7280' }
  const block = (label, text) => text ? `<h4>${label}</h4><pre>${esc(text)}</pre>` : ''
  const coverageRows = assetCoverage(assets, fs).map(({ asset, hits }) => `<tr><td>${esc(asset.value)}</td><td>${esc(asset.kind)}</td><td>${hits.length}</td></tr>`).join('')
  const iocRows = iocs.map(i => `<tr><td>${esc(i.type)}</td><td><code>${esc(i.value)}</code></td><td>${esc(i.findingId || '')}</td><td>${esc(i.notes)}</td></tr>`).join('')
  const cards = sorted(fs).map(f => `
<section class="f">
  <h3>${esc(f.id)} — ${esc(f.title)} <span class="sev" style="background:${color[f.severity]}">${esc(f.severity)}${f.cvss !== null ? ` · CVSS ${esc(f.cvss)}` : ''}</span></h3>
  <p class="meta">Status: ${esc(f.status)}${f.target ? ` · Target: ${esc(f.target)}` : ''}${f.assetId ? ` · Asset: ${esc(f.assetId)}` : ''}${f.confidence !== null && f.confidence !== undefined ? ` · Confidence: ${esc(f.confidence.toFixed(2))}` : ''}${f.cwe ? ` · ${esc(f.cwe)}` : ''}</p>
  ${block('Description', f.description)}${block('Impact', f.impact)}${block('Reproduction', f.reproduction)}${block('Remediation', f.remediation)}
  ${f.evidence.length ? `<h4>Evidence</h4><ul>${f.evidence.map(e => `<li><code>${esc(e.file)}</code> <small>sha256 ${esc(e.sha256.slice(0, 16))}…</small></li>`).join('')}</ul>` : ''}
  ${f.references.length ? `<h4>References</h4><ul>${f.references.map(r => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}
</section>`).join('\n')
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Penetration Test Report — ${esc(eng.name)}</title>
<style>
body{font:15px/1.55 system-ui,Segoe UI,sans-serif;max-width:900px;margin:2rem auto;padding:0 1rem;color:#111}
h1{margin-bottom:.2rem}.meta{color:#555;margin:.2rem 0 .8rem}
table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:.3rem .8rem}
.f{border:1px solid #ddd;border-radius:8px;padding:1rem;margin:1rem 0;page-break-inside:avoid}
.sev{color:#fff;font-size:.75rem;padding:.15rem .5rem;border-radius:999px;vertical-align:middle;margin-left:.5rem}
pre{white-space:pre-wrap;background:#f6f6f6;padding:.6rem;border-radius:6px}
</style></head><body>
<h1>Penetration Test Report — ${esc(eng.name)}</h1>
<p class="meta">Client: ${esc(eng.client || 'n/a')} · Tester: ${esc(eng.tester || 'n/a')} · Generated: ${esc(now())}</p>
<p class="meta">In scope: ${esc(eng.scope?.join(', ') || 'n/a')}${eng.outOfScope?.length ? ` · Out of scope: ${esc(eng.outOfScope.join(', '))}` : ''}</p>
<h2>Summary</h2>
<table><tr><th>Severity</th><th>Count</th></tr>${SEVERITIES.map(s => `<tr><td>${s}</td><td>${c[s]}</td></tr>`).join('')}</table>
${assets.length ? `<h2>Asset Coverage</h2><table><tr><th>Asset</th><th>Kind</th><th>Findings</th></tr>${coverageRows}</table>` : ''}
${iocs.length ? `<h2>Indicators of Compromise</h2><table><tr><th>Type</th><th>Value</th><th>Finding</th><th>Notes</th></tr>${iocRows}</table>` : ''}
<h2>Findings</h2>
${cards || '<p><em>No findings recorded.</em></p>'}
</body></html>
`
}

function reportSarif(eng, fs) {
  const level = { critical: 'error', high: 'error', medium: 'warning', low: 'note', info: 'note' }
  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [{
      tool: { driver: { name: 'Senpai Harness', informationUri: 'https://example.invalid/senpai', rules: sorted(fs).map(f => ({ id: f.id, name: f.title, shortDescription: { text: f.title }, properties: { severity: f.severity, cwe: f.cwe } })) } },
      results: sorted(fs).map(f => ({
        ruleId: f.id, level: level[f.severity],
        message: { text: `${f.title}${f.description ? `: ${f.description}` : ''}` },
        locations: f.target ? [{ physicalLocation: { artifactLocation: { uri: f.target } } }] : [],
        properties: { status: f.status, cvss: f.cvss, remediation: f.remediation },
      })),
      properties: { engagement: eng.name },
    }],
  }
}

// `--min-confidence` on `finding list`/`report` is an optional 0-1 score a
// human (or an AI reviewer) can attach to a finding with `--confidence`,
// independent of its `status`. Idea credit: the recon→scan→AI-validation
// pipeline HawkEye (`Btr4k/bugbounty-agent`, MIT) has its AI validator
// assign each finding a 0-1 confidence score and keeps only findings above
// a configured threshold for the final report. This reimplements that
// same score-and-threshold idea as a plain optional field a human sets —
// Senpai has no AI validator of its own to assign it automatically, and no
// HawkEye source is reused.
function cmdReport({ flags }) {
  const format = String(flags.format || 'md')
  const eng = readJson(paths.engagement, null) ?? die('no engagement: run `senpai init` first')
  const all = loadFindings()
  const assets = loadAssets()
  const iocs = loadIocs()
  const minConf = flags['min-confidence'] !== undefined ? Number(flags['min-confidence']) : null
  const byStatus = flags['include-unconfirmed'] ? all : all.filter(f => f.status === 'confirmed' || f.status === 'fixed' || f.status === 'accepted')
  const fs = minConf === null ? byStatus : byStatus.filter(f => (f.confidence ?? 0) >= minConf)
  ensureDirs()
  const ext = { md: 'md', html: 'html', json: 'json', sarif: 'sarif' }[format] ?? die('format must be md|html|json|sarif')
  const body = format === 'md' ? reportMarkdown(eng, fs, assets, iocs)
    : format === 'html' ? reportHtml(eng, fs, assets, iocs)
    : format === 'json' ? JSON.stringify({ engagement: eng, findings: fs, assets, iocs }, null, 2)
    : JSON.stringify(reportSarif(eng, fs), null, 2)
  const out = flags.out ? resolve(String(flags.out)) : join(paths.reports, `report.${ext}`)
  writeFileSync(out, body + '\n')
  audit({ type: 'report', format, findings: fs.length, excludedUnconfirmed: all.length - byStatus.length, excludedLowConfidence: byStatus.length - fs.length, out })
  console.log(`Report written: ${out} (${fs.length} findings${all.length - byStatus.length ? `, ${all.length - byStatus.length} unconfirmed/theory excluded — use --include-unconfirmed to add` : ''}${byStatus.length - fs.length ? `, ${byStatus.length - fs.length} below --min-confidence excluded` : ''})`)
}

function cmdStatus() {
  const eng = readJson(paths.engagement, null)
  if (!eng) return console.log('No engagement. Run: senpai init --name <name> --scope a.com,10.0.0.0/24')
  const fs = loadFindings()
  console.log(`${eng.name}${eng.client ? ` — ${eng.client}` : ''}\nScope: ${eng.scope.join(', ') || 'n/a'}`)
  console.log(`Findings: ${fs.length} (${SEVERITIES.map(s => `${s}:${fs.filter(f => f.severity === s).length}`).join(' ')})`)
  const assets = loadAssets()
  const anchored = fs.filter(f => f.assetId).length
  console.log(`Assets: ${assets.length}${assets.length ? ` (${anchored}/${fs.length} findings anchored to one)` : ''}`)
}

async function cmdDashboard({ flags }) {
  const port = flags.port !== undefined ? Number(flags.port) : 4747
  if (!Number.isInteger(port) || port < 1 || port > 65535) die('--port must be 1-65535')
  const { startDashboard } = await import('./dashboard.mjs')
  try { await startDashboard({ paths, port }) } catch (e) { die(`cannot listen on 127.0.0.1:${port} (${e.code ?? e.message})`) }
  const url = `http://127.0.0.1:${port}/`
  console.log(`Senpai dashboard: ${url}  (read-only, local only; Ctrl+C to stop)`)
  if (flags.open) {
    const [bin, ...a] = process.platform === 'win32' ? ['cmd', '/c', 'start', '', url] : process.platform === 'darwin' ? ['open', url] : ['xdg-open', url]
    spawn(bin, a, { stdio: 'ignore', detached: true }).unref()
  }
}

async function cmdGraph({ flags }) {
  const { buildGraph, renderGraphHtml } = await import('./graph.mjs')
  const engagement = readJson(paths.engagement, null)
  if (!engagement) die("no engagement — run 'senpai init' first")
  const graph = buildGraph(engagement, loadAssets(), loadFindings())
  const out = flags.out ? String(flags.out) : join('.senpai', 'reports', 'graph.html')
  ensureDirs()
  mkdirSync(join('.senpai', 'reports'), { recursive: true })
  writeFileSync(out, renderGraphHtml(graph))
  audit({ type: 'graph', nodes: graph.meta.nodeCount, edges: graph.meta.edgeCount, out })
  console.log(`Wrote ${graph.meta.nodeCount} node(s), ${graph.meta.edgeCount} edge(s) -> ${out}`)
}

/**
 * Updates this toolkit's own checkout in place: `git fetch` + a fast-forward-only
 * merge (never a force-push-style rewrite, never run against local changes), then
 * re-runs the skill installer so every skill's toolkit path stays correct. Pulls
 * only the new commits — not a full re-clone or a `pnpm install`/`pnpm build` of
 * the whole monorepo — because this script and the skill files are the only
 * things an engagement actually runs.
 */
function cmdUpdate({ flags }) {
  const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
  if (!existsSync(join(repoRoot, '.git'))) die(`not a git checkout (${repoRoot} has no .git) — update by re-cloning the repo instead`)
  const git = (...a) => execFileSync('git', ['-C', repoRoot, ...a], { encoding: 'utf8' }).trim()
  let status
  try { status = git('status', '--porcelain') } catch (e) { die(`git status failed: ${e.message}`) }
  if (status) die('local changes present in the toolkit checkout — commit or stash them first, then run `senpai update` again (this never discards uncommitted work)')
  let branch
  try { branch = git('rev-parse', '--abbrev-ref', 'HEAD') } catch (e) { die(`git rev-parse failed: ${e.message}`) }
  try { git('fetch', '--quiet', 'origin', branch) } catch (e) { die(`git fetch failed: ${e.message}`) }
  const before = git('rev-parse', 'HEAD')
  let upstream
  try { upstream = git('rev-parse', '@{u}') } catch { die(`no upstream configured for branch '${branch}' — set one with: git -C "${repoRoot}" branch --set-upstream-to=origin/${branch}`) }
  if (before === upstream) { console.log(`Already up to date (${branch} @ ${before.slice(0, 10)}).`); return }
  const behindLog = git('log', '--oneline', `${before}..${upstream}`)
  if (flags.check) {
    const n = behindLog.split('\n').filter(Boolean).length
    console.log(`${n} commit(s) behind origin/${branch}:\n${behindLog}\n\nRun 'senpai update' to pull.`)
    return
  }
  try { git('merge', '--ff-only', upstream) } catch (e) { die(`fast-forward failed — the local branch has diverged from origin/${branch}; resolve manually in "${repoRoot}": ${e.message}`) }
  const after = git('rev-parse', 'HEAD')
  console.log(`Updated ${branch}: ${before.slice(0, 10)} -> ${after.slice(0, 10)}\n${behindLog}`)
  const installer = join(repoRoot, 'scripts', 'senpai-install-skills.mjs')
  if (existsSync(installer)) {
    try { execFileSync(process.execPath, [installer], { stdio: 'inherit' }) }
    catch (e) { console.error(`senpai: skills refresh failed (${e.message}) — run manually: node "${installer}"`) }
  }
}

const HELP = `senpai — engagement toolkit (data in ./.senpai or $SENPAI_WORKSPACE/.senpai)

  init [--name N] [--client C] [--tester T] [--scope a,b] [--out-of-scope x] [--authorization "ref"] [--force]
  status
  asset add --value X [--kind host|service|app|endpoint|account|other] [--parent A-001] [--tag T]... [--notes N]
  asset import nmap FILE           parse nmap -oX/-oG output into host/service assets (scope-filtered)
  asset import text FILE           classify a freeform list of IPs/hosts/URLs/emails/usernames into assets (scope-filtered)
  asset list [--kind K] | show ID | tag ID --tag T... | coverage
  asset dedupe [--apply]            find/merge assets that are the same thing under cosmetic spelling differences
  finding templates                 list built-in vuln-class checklists (xss, sqli, ssrf, idor, xxe, upload-rce, deserialization, ssti)
  finding add --title T (--severity S | --cvss N) [--status confirmed|unconfirmed|theory] [--target X] [--asset A-001]
              [--description D] [--impact I] [--repro R] [--remediation M] [--cwe CWE-79] [--template T]
              [--cvss-vector V] [--confidence 0-1] [--ref URL]... [--evidence FILE]...
              (--template pre-fills description/impact/remediation/cwe; an explicit flag always wins)
  finding list [--severity S] [--min-confidence N] | show ID
  finding triage [ID] [--apply]     deterministic quality check (sensitive-file signature, concrete PoC,
                                     internal target, public-CORS downgrade); --apply acts on findings
  finding intel ID                  print ready-to-open NVD/MITRE/Exploit-DB/GitHub-PoC links for a finding
                                     (extracted CVE/CWE only — never makes the HTTP request itself)
  finding verify-bac ID --original FILE --swapped FILE [--status N] [--marker TEXT] [--apply]
                                     BAC/IDOR verdict from two already-captured response bodies (no replay)
  finding update ID [--title T --target X --description D --impact I --repro R --remediation M --asset A-001]
                    [--status S --severity S --cvss N --cvss-vector V --cwe CWE-79 --confidence 0-1]
                    [--ref URL]... [--evidence FILE]...   (--ref/--evidence append, others replace)
  evidence add FILE [--finding ID]
  log "note" [--target host]
  run -- <command> [args]          run a command; output -> evidence vault, hash -> audit log
  report [--format md|html|json|sarif] [--out FILE] [--include-unconfirmed] [--min-confidence N]
  dashboard [--port 4747] [--open]  live read-only findings dashboard on 127.0.0.1
  graph [--out FILE]                standalone draggable/zoomable attack-surface graph (assets + findings) as one HTML file
  ioc add --type ip|domain|url|hash|file|registry|other --value V [--notes N] [--finding F-001]
  ioc list [--type T] | show ID     indicators-of-compromise registry, included in every report format
  update [--check]                  git fetch + fast-forward this toolkit checkout, then refresh installed skills
                                     (pulls only the new commits, not a full re-clone; refuses on local changes)
`

const [cmd, ...rest] = process.argv.slice(2)
const args = parseArgs(rest)
const table = { init: cmdInit, status: cmdStatus, asset: cmdAsset, finding: cmdFinding, evidence: cmdEvidence, log: cmdLog, run: cmdRun, report: cmdReport, dashboard: cmdDashboard, graph: cmdGraph, ioc: cmdIoc, update: cmdUpdate }
// `--help`/`-h` anywhere after the command (e.g. `init --help`), not just as
// the command itself, must short-circuit before any subcommand handler
// runs — otherwise it's parsed as an ordinary unrecognized flag and the
// subcommand executes for real with its other flags (confirmed: `init
// --help` created a real, empty engagement instead of showing usage).
if (!cmd || cmd === 'help' || cmd === '--help') process.stdout.write(HELP)
else if (!table[cmd]) die(`unknown command: ${cmd}\n\n${HELP}`)
else if (args.flags.help || args.flags.h) process.stdout.write(HELP)
else await table[cmd](args)

