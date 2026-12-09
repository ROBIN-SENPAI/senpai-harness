# Live-usage issues (Senpai Harness pentest tooling)

Running log of every problem, friction point, or limitation hit while actually
using `tools/senpai/` (the `senpai` CLI, `mcp-pentest-tools`) and
`packages/guard/scope-policy` against a real target (not a synthetic test),
so each can be triaged and fixed later. One entry per issue, most recent
first. Nothing here is filtered for severity — record everything, however
small.

## Engagement context

- Target: Lightspark Public Bug Bounty (Intigriti), real public program.
- Workspace: `C:\Users\ROBIN\pentest-engagements\lightspark` (outside this repo).
- Started: 2026-12-08.
- Target: demo.testfire.net (Altoro Mutual), HCL/IBM AppScan's own public, intentionally-vulnerable demo site. Workspace: `/tmp/senpai-altoro` (outside this repo). One confirmed finding: reflected XSS (CWE-79) in `search.jsp`'s `query` parameter, verified by an actually-firing `alert(1)` and the raw unescaped HTTP response body, then recorded end to end with `finding add --template xss`, `evidence add`, `finding triage`, and `report --format md`.
- Target: Corporate Tools (HackerOne), real public bounty program, 114 in-scope assets. No `.senpai` workspace opened for this one yet. No confirmed finding: reconnaissance against the live production frontend bundle turned up a guest invoice lookup (`/api/v3/client/invoices/guest_find`, parameters `invoice_number` and `token`) that is a plausible IDOR/broken-access-control candidate, but completing the test needs a real invoice+token pair, and this program's own policy forbids completing a real purchase (every purchase here files a real state document) to obtain one.

## Issues

### 6. FIXED: `finding triage`'s sensitive-file-signature check matched the evidence file's *name* only, missing a real leaked file's own content

**Where:** `tools/senpai/senpai.mjs`, `triageOne()`'s evidence text assembly (now backed by the new `readEvidenceSnippet()` helper).

**How I found it:** While running `finding triage` against a local exercise's `F-002` (a real SQL-dump-exposure finding with a correctly attached evidence file whose stored content actually contained `INSERT INTO users VALUES...`), the check still flagged it `[recheck] sensitive-file-signature`. `triageOne()` built its matched text from `f.description`, `f.reproduction`, and only each evidence entry's `file` *name* (`e.file`) — never the bytes actually stored under `.senpai/evidence/` — so a finding whose free-text fields didn't happen to repeat the leak pattern always missed, regardless of what its evidence file held.

**Why it mattered:** The whole point of this check is to catch a finding whose evidence doesn't yet back up its claim before it reaches a client; a finding with genuinely confirming evidence attached, correctly, still tripped the same false flag — the opposite of what the check is for.

**Fix applied:** Added `readEvidenceSnippet(evidenceFile)`, which reads up to `EVIDENCE_SNIFF_BYTES` (8192) of the evidence file's own stored content from `.senpai/evidence/`, returning `''` on any read failure instead of throwing. `triageOne()` now matches the sensitive-file-signature regex against each evidence file's name *and* this content snippet, not the name alone. Verified against three cases: a real signature match inside evidence content (recheck flag now absent), a text-only match with no evidence file (still flagged, unaffected by the fix), and a finding referencing a since-deleted evidence path (degrades to the name-only match instead of throwing).

**Status:** Fixed.

### 5. FIXED: no CLI usage error for an unknown flag like `--help` — ran `init`/`finding add` for real instead of showing usage, a second time (first hit this same gotcha earlier in the engagement with `init --help`)

**Where:** `tools/senpai/senpai.mjs` — no subcommand validates its flags against a known set; an unrecognized flag is silently ignored rather than rejected.

**How I found it:** Ran `node senpai.mjs finding add --title test --severity low` to check `finding add`'s usage before logging a real finding, intending it as a dry-run/usage check (by analogy with every other CLI tool's `--help`). It created a real `F-001` finding with title "test" in the live Lightspark engagement's `findings.json` instead of showing usage or erring. This is the same class of mistake as the earlier `init --help` incident (recorded only in this session's own history, not yet in this log) — a one-off typo is understandable once, but hitting the identical gotcha twice in one engagement means the CLI's lack of a `--help`/unknown-flag error is a real, recurring hazard, not just operator error.

**Why it matters:** Any command run with a mistyped or unsupported flag silently does something other than what was intended, with no error — for a tool that writes to a findings/evidence/audit trail meant to back a real bug bounty submission, a silent wrong action is worse than a loud failure. Recovered this time only by hand-editing/overwriting the junk record immediately after noticing it in the command's own output.

**Fix applied:** The top-level dispatch in `senpai.mjs` now checks for `--help`/`-h` in the parsed flags of *any* subcommand (not just when `--help` is the command itself) and shows usage before the subcommand handler runs. This fixes the exact repeated gotcha — `<command> --help` no longer executes the command for real. Verified: `init --name test --help` now prints usage and creates no `.senpai` directory at all.

**Not fixed, and out of scope for this change:** A *different* mistyped or unsupported flag (anything other than `--help`/`-h`) is still silently ignored rather than rejected — no subcommand validates its flags against a known set. That is a broader change (per-subcommand flag allowlists) deserving its own review, not bundled into this fix.

**Status:** Fixed (the specific `--help` gotcha); the broader unknown-flag-rejection gap remains open.

### 4. FIXED: `finding update` had no way to add/correct `--ref`, `--cvss`, `--cvss-vector`, or `--cwe` after creation, and its own usage text didn't match what it actually accepted

**Where:** `tools/senpai/senpai.mjs`, the `finding update` branch of `cmdFinding()` and the `HELP` usage string.

**How I found it:** While logging a real finding (clickjacking exposure on `tfr-sandbox.striga.com`, see the dashboard/report), needed to add a `--ref` URL and `--cwe` after already creating the finding with `add`. `finding update F-001 --ref ... --cwe ...` ran without error but silently left `references: []` and `cwe: null` unchanged — `update`'s code only handled `status`/`severity`/`title`/`target`/`description`/`impact`/`repro`/`remediation`/`evidence`, none of which include `ref`/`cvss`/`cvss-vector`/`cwe`. Separately, the CLI's own usage text for `update` listed only `--status --severity --evidence`, silently omitting the six content fields (`title`/`target`/`description`/`impact`/`repro`/`remediation`) that *did* already work — so the documented and actual behavior disagreed in both directions at once.

**Why it mattered:** A finding's references/CVSS/CWE are exactly the fields most likely to be added after the fact (once a CVE/CWE is confirmed, or a reference link is found) rather than known at creation time — with no update path, the only way to add them was deleting and recreating the finding (losing its id, evidence, and audit history) or hand-editing `findings.json` directly, bypassing the tool's own audit log entirely.

**Fix:** `update` now also accepts `--cwe`/`--cvss-vector` (replace) and `--cvss` (validated 0-10, replace), and `--ref` (append, matching `--evidence`'s already-append behavior). The `HELP` usage string now lists the complete, accurate set of `update` flags, split across two lines, and notes which append vs. replace.

**Status:** Fixed.

### 3. FIXED (partial): `nuclei_scan`'s `-as` default timeout (180s) is too tight for a multi-service host — bumped to 240s, but still a guess, not a guarantee

**Where:** `tools/senpai/mcp-pentest-tools/index.mjs`, `nuclei_scan`'s `run('nuclei', args, …)` timeout argument.

**How I found it:** While verifying the fix for issue 2 below, the same `-as` scan that finished in well under a minute against Lightspark's single web app took the full 180s and still timed out against `scanme.nmap.org`, which exposes more services (HTTP + SSH + Apache mod_negotiation) for `-as`'s wappalyzer-tag-driven template selection to match against. The timeout fires by wall clock regardless of the target's actual service surface, so a host with more exposed services can legitimately need longer than one with fewer, even with the same `-as` flag.

**Why it matters:** A hard, fixed scanner timeout picked from one host's behavior will keep false-failing on other real, in-scope hosts with more exposed surface — the same shape of problem as issue 1 below, just at the scanner-vs-tool-timeout layer instead of the tool-vs-bridge layer.

**Fix applied:** Raised the timeout from 180_000ms to 240_000ms as a safety-margin bump, not a principled bound — there is no guarantee 240s covers every real target's `-as` scan time either.

**Suspected further fix direction:** A fixed wall-clock timeout is the wrong shape for a variable-cost scan; a caller-supplied `timeoutMs` parameter (bounded by a sane max) would let the calling agent trade thoroughness for speed per-target, instead of this tool guessing one global number for every host it will ever see.

**Status:** Mitigated, not solved — timeout bumped, but the underlying "one fixed timeout for all targets" design is still wrong.

### 2. FIXED: `run()`'s default stdio left child stdin open, and nmap/nuclei/curl block indefinitely reading it for a piped target list — every scan hung with zero output under this tool, while the identical command finished in seconds run directly from a shell

**Where:** `tools/senpai/mcp-pentest-tools/index.mjs`, `run()` (the shared `child_process.spawn()` helper nmap_scan/nuclei_scan/curl_request all go through).

**How I found it:** `nuclei_scan` against a real in-scope Lightspark asset produced zero output and never returned, even after the `-as`-default fix (issue 3 above) made the same nuclei invocation finish in under a minute when run directly from the Bash tool's shell. Isolated the difference with throwaway `node -e` repros spawning the exact same `nuclei` command: it hung for a full 60s test window with zero stdout/stderr and no output file created, reproduced across `shell:true/false`, `stdio:'inherit'`, with/without `-o <file>`, and with/without `-duc` (disable-update-check) — ruling out a shell-wrapper issue, a stdout-capture bug in our own code, and the automatic update-check network call. Ruled out target-side throttling/WAF by reproducing the identical hang against `scanme.nmap.org`, an unrelated neutral host — so it was not specific to Lightspark's CDN. Removing `-silent` showed nuclei printing its banner and then nothing further — no template-loading or probing progress at all — which pointed at a block immediately after startup, before any scanning work. Confirmed by passing `stdio: ['ignore', 'pipe', 'pipe']` instead of the default (all-`'pipe'`) stdio: nuclei immediately produced real findings in seconds. Root cause: `child_process.spawn()`'s default stdio leaves the child's stdin as an open, never-closed, non-TTY pipe; nmap/nuclei/curl all probe stdin on startup for a piped target list when stdin isn't a TTY, and block waiting for EOF that never arrives — even though a target was already given on the command line. Run directly from an interactive shell, stdin is the terminal's TTY, so none of them do this, which is why manual testing never surfaced it.

**Why it mattered:** Every scan through this tool was unreliable against any real target, not just Lightspark's — the tool looked like it was hanging/broken, when the scanners themselves worked fine. This is exactly the kind of failure the user's live-testing-phase mandate ("everything must work with high efficiency and smoothness") was meant to catch.

**Fix:** `run()` now spawns with `stdio: ['ignore', 'pipe', 'pipe']`, explicitly closing the child's stdin instead of leaving it as an unconsumed pipe. Verified end-to-end through the real MCP server (not just the isolated repro): `nuclei_scan` against a neutral test target went from zero output across a 60s window to 5 real findings streamed back.

**Status:** Fixed.

### 1. CONFIRMED: `nmap_scan`/`nuclei_scan`'s own internal timeouts (120s/180s) exceed `@pentest-harness/dsh-mcp-client`'s default bridge timeout (60s) — real scans will routinely false-fail through the harness, not just a hypothetical

**Where:**
- `tools/senpai/mcp-pentest-tools/index.mjs`: `DEFAULT_TIMEOUT_MS = 120_000` (used by `nmap_scan`); `nuclei_scan` passes an explicit `180_000`.
- `packages/mcp/mcp-client/src/index.ts:33`: `const DEFAULT_TOOL_CALL_TIMEOUT_MS = 60_000` — this is the harness's own bridge default (`toolCallTimeoutMs`), used whenever a `cordis.yml`/`dsh-mcp-client` registration (like the one documented in `docs/senpai.md` for `mcp-pentest-tools`) doesn't explicitly set a larger value. The docs' own example registration snippet does NOT set `toolCallTimeoutMs`.

**How I found it:** First hit this live, not in a unit test: called `nuclei_scan` through a real `@modelcontextprotocol/sdk` `Client` (not `test-client.mjs`'s canned nmap-only smoke test) against a real in-scope Lightspark asset. The call failed after exactly 60s with `McpError: MCP error -32001: Request timed out`, well before nuclei could plausibly finish (template compilation + real HTTP probing against a live CDN-fronted target routinely takes well over 60s). Traced the 60s figure to the SDK's own `Client.callTool()` default, then confirmed the harness's own bridge (`dsh-mcp-client`) ships the *same* 60s default, independently of the SDK.

**Why it matters:** Following `docs/senpai.md`'s own example `cordis.yml` registration for `mcp-pentest-tools` verbatim (no `toolCallTimeoutMs` override) means `nmap_scan` (120s budget) and `nuclei_scan` (180s budget) will both routinely exceed the bridge's 60s timeout on any real-world scan that doesn't finish unusually fast. The underlying `nmap`/`nuclei` child process is NOT killed when the bridge's request layer times out — it keeps running against the live target with no way left to retrieve or correlate its result, so from the harness/agent's point of view the call just "fails" with a generic timeout, even on a target that was perfectly reachable and a scan that would have succeeded. This makes both tools effectively unreliable through the documented, as-written registration, not an edge case.

**Fix applied:** `docs/senpai.md`'s example `cordis.yml` registration now sets `toolCallTimeoutMs: 300000`, above `nuclei_scan`'s current 240_000ms worst case (see issue 3 above) with margin. This fixes the documented, copy-pasteable registration; it does not fix the underlying design (a single fixed bridge timeout chosen to just barely cover today's scanner timeouts breaks again the next time a tool's own budget grows past it).

**Suspected further fix direction:** The bridge surfacing MCP progress notifications would let a long-running bridged tool avoid needing its whole wall-clock budget to fit inside one fixed `toolCallTimeoutMs` at all, instead of every tool and every registration having to independently track every other tool's timeout.

**Status:** Fixed (the documented registration); the one-fixed-timeout-for-everything design is still open.
