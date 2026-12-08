/**
 * Harness-level Rules-of-Engagement enforcement: a `tools/execute`
 * around-dispatch listener that blocks a configured tool call before it ever
 * reaches the registered tool body (bridged external MCP tool included) when
 * its target argument falls outside the active `.senpai/engagement.json`
 * scope. Independent, second-layer defense alongside any scope check a
 * bridged MCP server already does itself (`tools/senpai/mcp-pentest-tools`'s
 * own `scope.mjs` gate, for one) — this plugin never trusts an external
 * server to have self-policed, matching RedAmon's hard-coded, non-disableable
 * RoE-block design (see the "Pentest MCP tools" section of
 * [docs/senpai.md](../../../docs/senpai.md) for the PentestMCP/RedAmon
 * context this was adopted from).
 *
 * @module @pentest-harness/dsh-tool-call-scope-policy
 */

import { resolve } from 'node:path'
import type { Context } from '@pentest-harness/cordis'
import Schema from '@pentest-harness/schemastery'
import type { ToolExecutionResult } from '@pentest-harness/dsh-tools'
import { checkScope, extractHost } from './scope.ts'

/**
 * The structured error `code` on the replacement tool result, mirroring
 * `@pentest-harness/dsh-tool-call-timeout-policy`'s `TOOL_TIMEOUT` convention.
 */
export const SCOPE_BLOCKED = 'SCOPE_BLOCKED'

/**
 * The structured error `code` for a {@link SENSITIVE_TLDS} hit — distinct from
 * {@link SCOPE_BLOCKED} because this floor is never a matter of engagement
 * configuration.
 */
export const SENSITIVE_TLD_BLOCKED = 'SENSITIVE_TLD_BLOCKED'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'scope-policy'

/** The tool registry service this plugin wraps (`tools/execute`). */
export const inject = ['tools']

/**
 * One target-bearing tool rule: `tool` matches `exec.name` exactly, or (with
 * a single leading `*`) by suffix — `'*__nmap_scan'` matches any bridged MCP
 * tool name ending in `__nmap_scan` regardless of the configured
 * `serverName` prefix. `argPaths` are dot paths into `exec.arguments`, tried
 * in order; the first one holding a string is the checked target. A rule
 * whose tool matches but whose arguments hold none of `argPaths` delegates
 * unchanged — this plugin blocks a target it can see, it does not invent a
 * missing-target error (the tool's own schema validation owns that).
 */
export interface TargetRule {
  tool: string
  argPaths: string[]
}

/** Plugin config: the target-bearing tool rules to scope-check before dispatch. */
export interface ScopePolicyConfig {
  /** Workspace root containing `.senpai/engagement.json`. Default: `process.cwd()`. */
  workspace?: string
  /**
   * Target-bearing tool rules. Defaults to the four current consumers in
   * `tools/senpai/mcp-pentest-tools`, matched by suffix so any bridged
   * `serverName` works: `nmap_scan`/`nuclei_scan`/`curl_request`'s `target`
   * (`url` for `curl_request`), and `metasploit_exploit`'s
   * `module_options.RHOSTS` (falling back to `module_options.RHOST`).
   */
  rules?: TargetRule[]
}

const DEFAULT_RULES: TargetRule[] = [
  { tool: '*__nmap_scan', argPaths: ['target'] },
  { tool: '*__nuclei_scan', argPaths: ['target'] },
  { tool: '*__curl_request', argPaths: ['url'] },
  { tool: '*__metasploit_exploit', argPaths: ['module_options.RHOSTS', 'module_options.RHOST'] },
]

/**
 * Top-level domains permanently blocked regardless of `.senpai/engagement.json`
 * or `config.rules` — matching RedAmon's hard-coded, non-disableable
 * `.gov`/`.mil`/`.edu`/`.int` guardrail. Checked via {@link DEFAULT_RULES}'s
 * own target extraction, never the configured `rules`, so narrowing or
 * emptying `rules` cannot remove this floor; the only way to remove it is to
 * not register this plugin at all.
 */
const SENSITIVE_TLDS = ['gov', 'mil', 'edu', 'int']

function isSensitiveTld(host: string): boolean {
  const normalized = host.toLowerCase().replace(/\.$/, '')
  return SENSITIVE_TLDS.some(tld => normalized === tld || normalized.endsWith(`.${tld}`))
}

function sensitiveTldBlockedResult(toolName: string, host: string): ToolExecutionResult {
  const message = `scope guard blocked ${toolName}: "${host}" is on a permanently blocked top-level domain (.gov/.mil/.edu/.int) — this floor cannot be disabled by config`
  return {
    content: [{ type: 'text', text: `Error: ${message}` }],
    isError: true,
    error: { message, info: { name: 'SensitiveTldBlockedError', code: SENSITIVE_TLD_BLOCKED } },
  }
}

export const Config: Schema<ScopePolicyConfig> = Schema.object({
  workspace: Schema.string(),
  rules: Schema.array(Schema.object({
    tool: Schema.string().required(),
    argPaths: Schema.array(Schema.string()).required(),
  })).default(DEFAULT_RULES),
})

function toolMatches(pattern: string, toolName: string): boolean {
  if (pattern.startsWith('*')) return toolName.endsWith(pattern.slice(1))
  return toolName === pattern
}

function readPath(obj: unknown, path: string): unknown {
  let cur = obj
  for (const key of path.split('.')) {
    if (typeof cur !== 'object' || cur === null) return undefined
    cur = (cur as Record<string, unknown>)[key]
  }
  return cur
}

/** Finds the first configured rule matching `toolName`, if any. */
function matchRule(rules: TargetRule[], toolName: string): TargetRule | undefined {
  return rules.find(r => toolMatches(r.tool, toolName))
}

/** Extracts the checked target from `arguments` per `rule.argPaths`, first string wins. */
function extractTarget(rule: TargetRule, args: unknown): string | undefined {
  for (const path of rule.argPaths) {
    const value = readPath(args, path)
    if (typeof value === 'string' && value.length > 0) return value
  }
  return undefined
}

function scopeBlockedResult(toolName: string, target: string, reason: string): ToolExecutionResult {
  const message = `scope guard blocked ${toolName}: "${target}" is not authorized (${reason})`
  return {
    content: [{ type: 'text', text: `Error: ${message}` }],
    isError: true,
    error: { message, info: { name: 'ScopeBlockedError', code: SCOPE_BLOCKED } },
  }
}

/**
 * Register the scope guard. For a dispatched tool matching a configured
 * rule, extracts the target per the rule's `argPaths` and checks it against
 * `<workspace>/.senpai/engagement.json` ({@link checkScope}) before calling
 * `next()` — a blocked target never reaches the tool body at all.
 */
export function apply(ctx: Context, config: ScopePolicyConfig): void {
  const workspace = resolve(config.workspace ?? process.cwd())
  const rules = config.rules ?? DEFAULT_RULES

  ctx.on('tools/execute', async (exec, next): Promise<ToolExecutionResult> => {
    const floorRule = matchRule(DEFAULT_RULES, exec.name)
    const floorTarget = floorRule ? extractTarget(floorRule, exec.arguments) : undefined
    if (floorTarget !== undefined) {
      const host = extractHost(floorTarget)
      if (isSensitiveTld(host)) return sensitiveTldBlockedResult(exec.name, host)
    }

    const rule = matchRule(rules, exec.name)
    if (!rule) return next()

    const target = extractTarget(rule, exec.arguments)
    if (target === undefined) return next()

    const verdict = checkScope(workspace, target)
    if (!verdict.allowed) {
      return scopeBlockedResult(exec.name, extractHost(target), verdict.reason)
    }
    return next()
  })
}
