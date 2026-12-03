#!/usr/bin/env node
// Senpai engagement toolkit: engagement metadata, findings store, evidence
// vault with SHA-256 hashes, audit log, and report generation (md/html/json/sarif).
// Zero dependencies. Data lives in `<workspace>/.senpai/` where the workspace is
// `$SENPAI_WORKSPACE` or the current directory.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync, copyFileSync, statSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'

const SEVERITIES = ['critical', 'high', 'medium', 'low', 'info']
const STATUSES = ['confirmed', 'unconfirmed', 'theory', 'fixed', 'accepted']

const ws = resolve(process.env.SENPAI_WORKSPACE || process.cwd())
const root = join(ws, '.senpai')
const paths = {
  engagement: join(root, 'engagement.json'),
  findings: join(root, 'findings.json'),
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
  audit({ type: 'init', engagement: eng.name })
  console.log(`Engagement initialised in ${root}`)
}

function loadFindings() { return readJson(paths.findings, []) }

async function cmdFinding({ flags, pos }) {
  const [sub, id] = pos
  const findings = loadFindings()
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
    const evidence = []
    for (const f of list(flags.evidence)) evidence.push(await storeEvidence(f))
    const next = findings.reduce((m, f) => Math.max(m, Number(f.id.split('-')[1]) || 0), 0) + 1
    const finding = {
      id: `F-${String(next).padStart(3, '0')}`,
      title: String(flags.title),
      severity, cvss: cvss ?? null,
      cvssVector: flags['cvss-vector'] ? String(flags['cvss-vector']) : null,
      status,
      target: flags.target ? String(flags.target) : '',
      description: flags.description ? String(flags.description) : '',
      impact: flags.impact ? String(flags.impact) : '',
      reproduction: flags.repro ? String(flags.repro) : '',
      remediation: flags.remediation ? String(flags.remediation) : '',
      references: list(flags.ref).map(String),
      cwe: flags.cwe ? String(flags.cwe) : null,
      evidence,
      createdAt: now(), updatedAt: now(),
    }
    findings.push(finding)
    ensureDirs(); writeJson(paths.findings, findings)
    audit({ type: 'finding-add', id: finding.id, severity, status })
    console.log(`Added ${finding.id} [${severity}/${status}] ${finding.title}`)
  } else if (sub === 'list') {
    const sev = flags.severity ? String(flags.severity).toLowerCase() : null
    const rows = findings.filter(f => !sev || f.severity === sev).sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity))
    if (!rows.length) return console.log('No findings.')
    for (const f of rows) console.log(`${f.id}  ${f.severity.padEnd(8)} ${f.status.padEnd(11)} ${f.title}${f.target ? `  (${f.target})` : ''}`)
  } else if (sub === 'show') {
    const f = findings.find(x => x.id === id); if (!f) die(`no such finding: ${id}`)
    console.log(JSON.stringify(f, null, 2))
  } else if (sub === 'update') {
    const f = findings.find(x => x.id === id); if (!f) die(`no such finding: ${id}`)
    if (flags.status) { if (!STATUSES.includes(String(flags.status))) die(`status must be one of ${STATUSES.join(', ')}`); f.status = String(flags.status) }
    if (flags.severity) { if (!SEVERITIES.includes(String(flags.severity))) die(`severity must be one of ${SEVERITIES.join(', ')}`); f.severity = String(flags.severity) }
    for (const [flag, key] of [['title', 'title'], ['target', 'target'], ['description', 'description'], ['impact', 'impact'], ['repro', 'reproduction'], ['remediation', 'remediation']]) {
      if (flags[flag] !== undefined && flags[flag] !== true) f[key] = String(flags[flag])
    }
    for (const file of list(flags.evidence)) f.evidence.push(await storeEvidence(file, f.id))
    f.updatedAt = now()
    writeJson(paths.findings, findings)
    audit({ type: 'finding-update', id: f.id, status: f.status, severity: f.severity })
    console.log(`Updated ${f.id}`)
  } else die('usage: finding add|list|show|update')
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

function reportMarkdown(eng, fs) {
  const c = counts(fs)
  const L = []
  L.push(`# Penetration Test Report — ${eng.name}`, '')
  L.push(`- **Client:** ${eng.client || 'n/a'}`, `- **Tester:** ${eng.tester || 'n/a'}`, `- **Generated:** ${now()}`)
  L.push(`- **In scope:** ${eng.scope?.join(', ') || 'n/a'}`)
  if (eng.outOfScope?.length) L.push(`- **Out of scope:** ${eng.outOfScope.join(', ')}`)
  if (eng.authorization) L.push(`- **Authorization:** ${eng.authorization}`)
  L.push('', '## Summary', '', '| Severity | Count |', '|---|---|')
  for (const s of SEVERITIES) L.push(`| ${s} | ${c[s]} |`)
  L.push('', '## Findings', '')
  for (const f of sorted(fs)) {
    L.push(`### ${f.id} — ${f.title}`, '')
    L.push(`- **Severity:** ${f.severity}${f.cvss !== null ? ` (CVSS ${f.cvss})` : ''}`, `- **Status:** ${f.status}`)
    if (f.target) L.push(`- **Target:** ${f.target}`)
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

function reportHtml(eng, fs) {
  const c = counts(fs)
  const color = { critical: '#b91c1c', high: '#ea580c', medium: '#ca8a04', low: '#2563eb', info: '#6b7280' }
  const block = (label, text) => text ? `<h4>${label}</h4><pre>${esc(text)}</pre>` : ''
  const cards = sorted(fs).map(f => `
<section class="f">
  <h3>${esc(f.id)} — ${esc(f.title)} <span class="sev" style="background:${color[f.severity]}">${esc(f.severity)}${f.cvss !== null ? ` · CVSS ${esc(f.cvss)}` : ''}</span></h3>
  <p class="meta">Status: ${esc(f.status)}${f.target ? ` · Target: ${esc(f.target)}` : ''}${f.cwe ? ` · ${esc(f.cwe)}` : ''}</p>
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

function cmdReport({ flags }) {
  const format = String(flags.format || 'md')
  const eng = readJson(paths.engagement, null) ?? die('no engagement: run `senpai init` first')
  const all = loadFindings()
  const fs = flags['include-unconfirmed'] ? all : all.filter(f => f.status === 'confirmed' || f.status === 'fixed' || f.status === 'accepted')
  ensureDirs()
  const ext = { md: 'md', html: 'html', json: 'json', sarif: 'sarif' }[format] ?? die('format must be md|html|json|sarif')
  const body = format === 'md' ? reportMarkdown(eng, fs)
    : format === 'html' ? reportHtml(eng, fs)
    : format === 'json' ? JSON.stringify({ engagement: eng, findings: fs }, null, 2)
    : JSON.stringify(reportSarif(eng, fs), null, 2)
  const out = flags.out ? resolve(String(flags.out)) : join(paths.reports, `report.${ext}`)
  writeFileSync(out, body + '\n')
  audit({ type: 'report', format, findings: fs.length, excludedUnconfirmed: all.length - fs.length, out })
  console.log(`Report written: ${out} (${fs.length} findings${all.length - fs.length ? `, ${all.length - fs.length} unconfirmed/theory excluded — use --include-unconfirmed to add` : ''})`)
}

function cmdStatus() {
  const eng = readJson(paths.engagement, null)
  if (!eng) return console.log('No engagement. Run: senpai init --name <name> --scope a.com,10.0.0.0/24')
  const fs = loadFindings()
  console.log(`${eng.name}${eng.client ? ` — ${eng.client}` : ''}\nScope: ${eng.scope.join(', ') || 'n/a'}`)
  console.log(`Findings: ${fs.length} (${SEVERITIES.map(s => `${s}:${fs.filter(f => f.severity === s).length}`).join(' ')})`)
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

const HELP = `senpai — engagement toolkit (data in ./.senpai or $SENPAI_WORKSPACE/.senpai)

  init [--name N] [--client C] [--tester T] [--scope a,b] [--out-of-scope x] [--authorization "ref"] [--force]
  status
  finding add --title T (--severity S | --cvss N) [--status confirmed|unconfirmed|theory] [--target X]
              [--description D] [--impact I] [--repro R] [--remediation M] [--cwe CWE-79]
              [--cvss-vector V] [--ref URL]... [--evidence FILE]...
  finding list [--severity S] | show ID | update ID [--status S --severity S --evidence FILE ...]
  evidence add FILE [--finding ID]
  log "note" [--target host]
  run -- <command> [args]          run a command; output -> evidence vault, hash -> audit log
  report [--format md|html|json|sarif] [--out FILE] [--include-unconfirmed]
  dashboard [--port 4747] [--open]  live read-only findings dashboard on 127.0.0.1
`

const [cmd, ...rest] = process.argv.slice(2)
const args = parseArgs(rest)
const table = { init: cmdInit, status: cmdStatus, finding: cmdFinding, evidence: cmdEvidence, log: cmdLog, run: cmdRun, report: cmdReport, dashboard: cmdDashboard }
if (!cmd || cmd === 'help' || cmd === '--help') process.stdout.write(HELP)
else if (!table[cmd]) die(`unknown command: ${cmd}\n\n${HELP}`)
else await table[cmd](args)

