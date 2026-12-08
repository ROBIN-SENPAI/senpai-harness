/**
 * Rules-of-Engagement scope matching, re-implemented from
 * `tools/senpai/mcp-pentest-tools/scope.mjs`'s algorithm so this harness-level
 * guard has no runtime dependency on that standalone script. See that file's
 * header for the fail-closed rationale this mirrors exactly: no engagement, or
 * an engagement with an empty `scope`, blocks every target.
 *
 * @module @pentest-harness/dsh-tool-call-scope-policy/scope
 */

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** The subset of `.senpai/engagement.json` this guard reads. */
interface Engagement {
  name?: unknown
  scope?: unknown
  outOfScope?: unknown
}

/** `{ allowed: false }` always carries a `reason`; `{ allowed: true }` never needs one. */
export type ScopeVerdict =
  | { allowed: true }
  | { allowed: false; reason: string }

function readEngagement(workspace: string): Engagement | undefined {
  const engagementPath = join(workspace, '.senpai', 'engagement.json')
  if (!existsSync(engagementPath)) return undefined
  try {
    return JSON.parse(readFileSync(engagementPath, 'utf8')) as Engagement
  } catch {
    return undefined
  }
}

/** Pulls a bare host/IP out of a target that may be a URL, `host:port`, or a bare host/IP already. */
export function extractHost(target: string): string {
  const t = target.trim()
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(t)) {
    try {
      return new URL(t).hostname
    } catch {
      // fall through to the manual strip below
    }
  }
  const firstSegment = t.replace(/^\[|\]$/g, '').split('/')[0] ?? ''
  return firstSegment.replace(/:\d+$/, '')
}

function ipToInt(ip: string): number | undefined {
  const parts = ip.split('.').map(Number)
  if (parts.length !== 4 || parts.some(p => !Number.isInteger(p) || p < 0 || p > 255)) return undefined
  return parts.reduce((acc, p) => ((acc << 8) | p) >>> 0, 0)
}

function inCidr(host: string, cidr: string): boolean {
  const slashIndex = cidr.indexOf('/')
  if (slashIndex === -1) return false
  const base = cidr.slice(0, slashIndex)
  const bits = Number(cidr.slice(slashIndex + 1))
  const baseInt = ipToInt(base)
  const hostInt = ipToInt(host)
  if (baseInt === undefined || hostInt === undefined || !Number.isInteger(bits) || bits < 0 || bits > 32) return false
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0
  return (baseInt & mask) === (hostInt & mask)
}

/** One scope-entry vs. one host comparison. IPv4 CIDR only — an IPv6 host or entry never
 *  matches a CIDR entry today (fails closed, not a bypass). */
function entryMatches(entry: string, host: string): boolean {
  const e = entry.trim()
  if (!e) return false
  if (e.includes('/')) return inCidr(host, e)
  if (e.startsWith('*.')) {
    const base = e.slice(2)
    return host === base || host.endsWith(`.${base}`)
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(e)) return host === e
  return host === e || host.endsWith(`.${e}`)
}

/**
 * Checks one target against the engagement recorded at
 * `<workspace>/.senpai/engagement.json`. Fails closed: no engagement, an
 * empty `scope`, or an `outOfScope` match (even alongside a `scope` match) all
 * block; only a positive `scope` match (exact host, `*.domain` suffix, or
 * IPv4 CIDR) allows.
 */
export function checkScope(workspace: string, target: string): ScopeVerdict {
  const eng = readEngagement(workspace)
  if (!eng) {
    return { allowed: false, reason: 'no active engagement (.senpai/engagement.json missing)' }
  }
  const host = extractHost(target)
  if (!host) {
    return { allowed: false, reason: `could not extract a host from target "${target}"` }
  }
  const name = typeof eng.name === 'string' ? eng.name : 'unnamed'
  const outOfScope = Array.isArray(eng.outOfScope) ? (eng.outOfScope as unknown[]).filter(e => typeof e === 'string') : []
  if (outOfScope.some(e => entryMatches(e, host))) {
    return { allowed: false, reason: `"${host}" matches an explicit out-of-scope entry for engagement "${name}"` }
  }
  const scope = Array.isArray(eng.scope) ? (eng.scope as unknown[]).filter(e => typeof e === 'string') : []
  if (scope.length === 0) {
    return { allowed: false, reason: `engagement "${name}" has an empty scope list (empty means nothing is authorized)` }
  }
  if (!scope.some(e => entryMatches(e, host))) {
    return { allowed: false, reason: `"${host}" is not in engagement "${name}"'s scope (${scope.join(', ')})` }
  }
  return { allowed: true }
}
