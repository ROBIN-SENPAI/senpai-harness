/**
 * @pentest-harness/dsh-host-senpai-findings — serves the Senpai engagement
 * toolkit's `.senpai/` workspace data (engagement metadata, findings, the
 * audit log, and evidence files) to the Web client over two read-only,
 * GET-only named routes on {@link WebServer}: `/senpai/api/state` (JSON
 * snapshot) and `/senpai/evidence/<name>` (one hashed evidence file). Data
 * lives at `$SENPAI_WORKSPACE/.senpai` (default: the process cwd's
 * `.senpai`), matching `tools/senpai/senpai.mjs`.
 * @module @pentest-harness/dsh-host-senpai-findings
 */

import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs'
import type { ServerResponse } from 'node:http'
import { basename, extname, join, resolve, sep } from 'node:path'
import type { Context } from '@pentest-harness/cordis'
import type {} from '@pentest-harness/dsh-host-webserver'

/** Stable Cordis plugin name. */
export const name = 'senpai-findings'

/** Service required before the routes can be claimed. */
export const inject = ['webServer']

/** The engagement root and its four fixed file/directory paths. */
interface SenpaiPaths {
  engagement: string
  findings: string
  audit: string
  evidence: string
}

/**
 * Resolve the workspace's `.senpai` paths fresh on every call (never cached
 * at module scope), so a changed `SENPAI_WORKSPACE` — including between test
 * compositions sharing this module — takes effect on the next request.
 * @returns the four fixed `.senpai` file/directory paths.
 */
function senpaiPaths(): SenpaiPaths {
  const root = join(resolve(process.env.SENPAI_WORKSPACE ?? process.cwd()), '.senpai')
  return {
    engagement: join(root, 'engagement.json'),
    findings: join(root, 'findings.json'),
    audit: join(root, 'audit.jsonl'),
    evidence: resolve(join(root, 'evidence')),
  }
}

const EVIDENCE_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.txt': 'text/plain; charset=utf-8',
  '.log': 'text/plain; charset=utf-8',
  '.json': 'application/json',
  '.pcap': 'application/vnd.tcpdump.pcap',
  '.har': 'application/json',
}

/**
 * Parse a JSON file, or return `fallback` when it is absent or malformed.
 * @param path - absolute file path.
 * @param fallback - value returned when the file is missing or invalid.
 * @returns the parsed value or `fallback`.
 */
function readJson<T>(path: string, fallback: T): T {
  if (!existsSync(path)) return fallback
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T
  } catch {
    return fallback
  }
}

/**
 * Tail the append-only audit log (one JSON object per line), newest first.
 * @param path - absolute path of `audit.jsonl`.
 * @param limit - maximum entries returned.
 * @returns parsed entries, most recent first; unparsable lines surface as
 * `{ type: 'unparsed', raw }` rather than being silently dropped.
 */
function readAuditTail(path: string, limit: number): unknown[] {
  if (!existsSync(path)) return []
  const lines = readFileSync(path, 'utf8').split('\n').filter(line => line.length > 0)
  return lines.slice(-limit).reverse().map((line) => {
    try {
      return JSON.parse(line) as unknown
    } catch {
      return { type: 'unparsed', raw: line }
    }
  })
}

/**
 * Write a JSON body with cache-busting headers (the Findings panel polls).
 * @param res - the response to write.
 * @param status - HTTP status code.
 * @param body - value serialized as the JSON response body.
 */
function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

/**
 * Claim the two read-only Senpai routes on {@link WebServer}.
 * @param ctx - plugin context carrying the `webServer` service.
 */
export function apply(ctx: Context): void {
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/senpai/api/state',
    handler(req, res) {
      if (req.method !== 'GET') { res.writeHead(405).end(); return }
      const paths = senpaiPaths()
      sendJson(res, 200, {
        engagement: readJson(paths.engagement, null),
        findings: readJson(paths.findings, []),
        audit: readAuditTail(paths.audit, 60),
        generatedAt: new Date().toISOString(),
      })
    },
  }), 'senpai-findings: state route')

  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: '/senpai/evidence',
    handler(req, res) {
      if (req.method !== 'GET') { res.writeHead(405).end(); return }
      const evidenceRoot = senpaiPaths().evidence
      /* v8 ignore next -- node:http always sets url on server requests */
      const rawPath = new URL(req.url ?? '/', 'http://x').pathname
      const name = decodeURIComponent(rawPath.slice('/senpai/evidence/'.length))
      const file = resolve(join(evidenceRoot, name))
      if (
        (file !== evidenceRoot && !file.startsWith(evidenceRoot + sep))
        || !existsSync(file) || !statSync(file).isFile()
      ) {
        res.writeHead(404).end()
        return
      }
      const type = EVIDENCE_MIME[extname(file).toLowerCase()] ?? 'application/octet-stream'
      res.writeHead(200, {
        'content-type': type,
        'content-disposition': `attachment; filename="${basename(file)}"`,
      })
      createReadStream(file).pipe(res)
    },
  }), 'senpai-findings: evidence route')
}
