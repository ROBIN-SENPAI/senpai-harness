# dsh-tool-call-scope-policy

English | [中文](README.zh.md)

Harness-level Rules-of-Engagement enforcer: a single `tools/execute` around-dispatch listener that blocks a configured target-bearing tool call **before it ever reaches the registered tool body** when the target falls outside the active `.senpai/engagement.json` scope. It is a second, independent layer alongside any scope check a bridged external MCP server already does itself — `tools/senpai/mcp-pentest-tools`'s own `scope.mjs` gate, for one — so a target is blocked even if that external server had no scope check of its own, matching RedAmon's hard-coded, non-disableable RoE-block design — the comparison that motivated this package; see the "Pentest MCP tools" section of `docs/senpai.md`.

## Plugin (namespace: `scope-policy`)

A function/namespace plugin (`name` / `inject` / `Config` / `apply`), not a service. It consumes `ctx.tools`'s `tools/execute` waterfall (which the `dsh-tools` registry always provides).

```yaml
- id: scope-policy
  name: '@pentest-harness/dsh-tool-call-scope-policy'
  config:
    workspace: !!js process.cwd()   # default: process.cwd() — omit when that's already correct
```

### Config

```ts
interface ScopePolicyConfig {
  workspace?: string        // default: process.cwd()
  rules?: TargetRule[]      // default: DEFAULT_RULES (see below) — a non-default value REPLACES the defaults entirely
}
interface TargetRule {
  tool: string        // exact exec.name, or '*<suffix>' matching by suffix
  argPaths: string[]  // dot paths into exec.arguments, tried in order; first string wins
}
```

`DEFAULT_RULES` covers the four current target-bearing tools in `tools/senpai/mcp-pentest-tools`, matched by suffix so any bridged `serverName` works regardless of how the deployment's `dsh-mcp-client` entry names it:

| `tool` | `argPaths` |
|---|---|
| `*__nmap_scan` | `target` |
| `*__nuclei_scan` | `target` |
| `*__curl_request` | `url` |
| `*__metasploit_exploit` | `module_options.RHOSTS`, `module_options.RHOST` |

### Behavior

For a dispatched tool whose `exec.name` matches a configured rule's `tool`:

1. Extracts the target from `exec.arguments` per the rule's `argPaths`, in order — the first path holding a non-empty string wins.
2. If none of `argPaths` holds a string, delegates unchanged (`next()`). This plugin blocks a target it can see; it does not invent a missing-target error — the tool's own schema validation owns that case (e.g. `metasploit_exploit`'s own in-server gate already rejects a missing `RHOSTS` outright).
3. Otherwise checks the target against `<workspace>/.senpai/engagement.json`, re-implementing `tools/senpai/mcp-pentest-tools/scope.mjs`'s exact algorithm (exact host, `*.domain` suffix, or IPv4 CIDR; fails closed on no engagement, an empty `scope`, or an `outOfScope` match even alongside a `scope` match). A blocked verdict returns a structured `SCOPE_BLOCKED` result immediately — `next()` is never called, so the tool body (and, for a bridged MCP tool, the external process) never runs.

A tool whose `exec.name` matches no configured rule delegates unchanged — this plugin has no blanket default-deny; only configured rules are enforced.

### Sensitive-TLD floor (non-disableable)

Independent of `config.rules` and of `.senpai/engagement.json`, a dispatched tool whose `exec.name` matches one of `DEFAULT_RULES` — always these four built-in rules, never the configured `rules` — and whose extracted target's host ends in `.gov`, `.mil`, `.edu`, or `.int` is blocked with a structured `SENSITIVE_TLD_BLOCKED` result, matching RedAmon's hard-coded "cannot be disabled" RoE guardrail for the same four TLDs. A custom `rules` config that narrows, replaces, or omits a tool cannot remove this floor for that tool; the only way to remove it is to not register this plugin at all. This floor runs before — and independently of — the configurable scope check in "Behavior" above, so a `.gov` host in an explicit `scope` entry is still blocked.

### Composing with other `tools/execute` wrappers

Combines with `@pentest-harness/dsh-tool-call-timeout-policy` and any future wrapper by cordis registration order, same as that package documents. Registration order has no scope-relevant effect here (this plugin never retries or re-dispatches), but an earlier-registered wrapper's deadline still covers whatever of this plugin's synchronous scope check runs inside it.

## Model Experience

### Conditional tool result

#### What the model sees

This plugin adds no prompt or schema. If a target-bearing tool call is blocked by the sensitive-TLD floor, it replaces the (never-dispatched) tool body's outcome with `Error: scope guard blocked <tool>: "<host>" is on a permanently blocked top-level domain (.gov/.mil/.edu/.int) — this floor cannot be disabled by config` plus structured `SENSITIVE_TLD_BLOCKED`. If blocked instead by the configurable scope check, it replaces it with `Error: scope guard blocked <tool>: "<host>" is not authorized (<reason>)` plus structured `SCOPE_BLOCKED`. Otherwise the tool's own result passes through unchanged.

#### Token effect

Zero tokens on an allowed call. A blocked call adds one small retained error result in place of whatever the tool body would otherwise have returned.

#### KV Cache effect

Append-only; newly visible content follows the reusable request prefix and does not invalidate existing KV-cache entries.

## Known Limitations and Deferred Work

- **IPv4 CIDR only** — mirrors `tools/senpai/mcp-pentest-tools/scope.mjs`'s own documented limitation; an IPv6 host or scope entry never matches a CIDR entry (fails closed, not a bypass).
- **Suffix matching only, no full glob** — a `tool` pattern supports at most one leading `*`; there is no mid-string or multi-wildcard matching.
- **Duplicated scope-matching algorithm** — `src/scope.ts` re-implements `tools/senpai/mcp-pentest-tools/scope.mjs`'s matching rules rather than sharing one module, because that script is a standalone Node ESM file outside this repository's TypeScript package graph (`tools/` is not built by `tsc`/`tsdown`). A change to the scope-matching rules must be ported to both files by hand; this is accepted as the cost of a genuinely independent second enforcement layer (the whole point of defense-in-depth is that the two checks do not share a single point of failure), not an oversight.
- **No blanket default-deny** — only tools matching a configured `rule.tool` are checked; a future bridged MCP tool with its own target argument needs its own `TargetRule` entry (or a matching `*` suffix already in `DEFAULT_RULES`) to be covered by this layer.
- **Sensitive-TLD floor covers only the four built-in rules** — it recognizes a target only via `DEFAULT_RULES`'s fixed tool/argPath list (`nmap_scan`/`nuclei_scan`/`curl_request`/`metasploit_exploit`), never a custom `rules` entry; a future bridged tool needs its pattern added to `DEFAULT_RULES` itself (not just `config.rules`) to gain this floor.
- **Fixed four TLDs, suffix-matched** — `.gov`/`.mil`/`.edu`/`.int` only, mirroring RedAmon's own list; a host under a different sensitive TLD (e.g. a national `.gov.xx` already matches via suffix, but an organization-specific sensitive domain outside this list does not) relies on the configurable scope check instead.
