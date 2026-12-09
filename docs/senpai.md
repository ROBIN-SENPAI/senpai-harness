# Senpai Harness extensions

Senpai Harness adds an engagement layer on top of the agent harness: bundled pentest skills, a findings/evidence/report toolkit, and a tools container.

## Quick start

```sh
pnpm install && pnpm build
node scripts/senpai-install-skills.mjs     # copies skills/ into ~/.dsh/skills
cd apps/cli && npm link                    # one-time: puts `senpai` on PATH
senpai                                      # boots the web UI; choose "Senpai Mode"
```

Set `SENPAI_SKILLS_DIR=<repo>/skills` instead of installing if you prefer to load the skills in place.

## Skills (`skills/`)

| Skill | Use |
|---|---|
| `senpai-engagement` | workspace setup, scope/authorization record, audit trail |
| `senpai-recon` | passive and active recon, attack-surface map |
| `senpai-web-testing` | OWASP/WSTG-style web checklist |
| `senpai-api-testing` | REST, GraphQL, JWT, OWASP API Top 10 |
| `senpai-network-testing` | service enumeration, TLS, AD basics |
| `senpai-ctf` | CTF and lab workflow |
| `senpai-reporting` | recording findings and generating reports |

Also bundled, vendored third-party collections (each with its own `NOTICE.md` and
`LICENSE`): `claude-red` (offensive technique skills across web, API, auth, crypto,
exploit-dev, fuzzing, mobile, network, cloud, container, active-directory, AI,
CI/CD, privesc, recon, post-exploitation, utility), `ctf-skills` (CTF crypto,
pwn, reverse engineering, forensics, OSINT, web, AI/ML), and
`android-reverse-engineering` (APK decompilation, call-flow analysis, API
extraction with jadx/Frida).

## Toolkit (`tools/senpai/senpai.mjs`)

Zero-dependency Node script. Data is stored in `./.senpai/` (or `$SENPAI_WORKSPACE/.senpai/`).

```sh
senpai init --name "Acme web" --client Acme --scope "app.acme.test" --authorization "SOW-42"
senpai asset add --value app.acme.test --kind host --tag primary
senpai asset add --value "https://app.acme.test/search" --kind endpoint --parent A-001
senpai run -- nmap -sV -oX scan.xml app.acme.test
senpai asset import nmap scan.xml              # parses hosts/services into assets, scope-filtered
senpai asset import text recon-notes.txt       # classifies a freeform IP/host/URL/email/username list, scope-filtered
senpai finding add --title "Reflected XSS" --cvss 6.1 --status confirmed --template xss --confidence 0.9 \
  --target "https://app.acme.test/search" --asset A-002 --repro "..." --evidence proof.png
                                                # --template pre-fills description/impact/remediation/cwe
senpai finding list --min-confidence 0.8
senpai finding triage                          # deterministic quality check, no network/LLM
senpai finding intel F-001                      # NVD/MITRE/Exploit-DB/GitHub-PoC links, built offline
senpai finding verify-bac F-001 --original a.json --swapped b.json --marker alice@acme.test --apply
                                                # BAC/IDOR verdict from two captured responses, no replay
senpai asset dedupe --apply                    # merge assets that are the same thing under cosmetic spelling differences
senpai asset coverage                          # findings per asset
senpai report --format html                   # also: md, json, sarif — each includes an Asset Coverage section
senpai graph                                   # standalone HTML attack-surface map of assets + findings
senpai ioc add --type hash --value d41d8... --notes "dropped webshell md5" --finding F-001
senpai ioc list                                 # indicators of compromise, included in every report format
senpai update --check                          # how many commits behind origin, no change made
senpai update                                  # git fetch + fast-forward this toolkit checkout, then refresh installed skills
```

- Findings carry severity, CVSS, CWE, status (`confirmed`/`unconfirmed`/`theory`/`fixed`/`accepted`), reproduction, remediation and hashed evidence.
- Assets (`asset add/list/show/tag/coverage`) are a flat, optional registry of what the engagement has discovered — hosts, services, apps, endpoints, accounts — each with an optional `--parent` link and free-form tags, stored in `.senpai/assets.json` independently of findings. `finding add/update --asset A-001` anchors a finding to a tracked asset (validated to exist); `asset coverage` and every report format then show, per asset, how many findings anchor to it. This is a deliberately flat, original reimplementation of the shared-asset-registry half of the self-hosted multi-agent pentest platform ARTEX's (`BaaRai/ARTEX`, AGPL-3.0) dual-graph design — one array plus one optional parent id, not a generic graph engine, and no ARTEX source is reused.
- `asset import nmap FILE` parses real `nmap -oX`/`-oG` output into host/service assets deterministically — no LLM involved, so nothing here can hallucinate a finding. It never infers a reachability relationship between two hosts from their appearing in the same scan (only a host answering, or a port being open, is recorded) — a hallucination source identified by the terminal pentest agent pentestcode (`s0ld13rr/pentestcode`, MIT); no pentestcode source is reused.
- `finding triage [ID] [--apply]` runs a deterministic, evidence-only quality check over findings already on file — no network request, no LLM. It flags a sensitive-file claim whose stored evidence has no matching content signature, a critical/high/medium finding with no concrete reproduction, an internal/private target (informational only), and a public-looking CORS-wildcard finding worth a severity downgrade; `--apply` is the only thing that changes a finding (`status` or `severity`, never a delete). The checks are this toolkit's own regex sets, written fresh; the idea of flagging a finding whose evidence doesn't yet back up its claim, before it reaches a client, is what the web vulnerability scanner BugScanner (`eldarshiraliyev/BugScanner`, MIT) calls its false-positive filter — no BugScanner source is reused.
- `graph [--out FILE]` writes `.senpai/reports/graph.html` — one self-contained, dependency-free HTML page rendering the engagement's assets and findings as an orbiting 3D scene (hand-written perspective projection and depth sorting over a `<canvas>`, no three.js/WebGL/3D library): every node sits on a Fibonacci-sphere shell around the engagement root, which is itself a small CSS 3D wireframe sphere at the scene's true origin; drag to orbit, wheel to zoom, click a node to select it, plus a severity-chip header, a legend, and a filter box that dims non-matching nodes (no server, no build step). Colors and type styling reuse the exact CSS variables Senpai's own dashboard defines, so the page never introduces a color the rest of the toolkit doesn't already use. The idea of an interactive attack-surface map comes from the AI pentest agent EVA (`arcangelo7/EVA`, MIT), whose `attack_map.py` builds a similar graph by regex-mining an LLM chat transcript for IPs, users and CVEs; this version builds the graph directly from the structured `.senpai/assets.json` and `.senpai/findings.json` records already on file, so every node is a real entered record, not a guess, and nothing here reads chat text or depends on any LLM. No EVA source is reused.
- `finding intel ID` prints ready-to-open NVD/MITRE/Exploit-DB/GitHub-PoC reference links for a finding, built from CVE/CWE ids it extracts from the finding's own stored text — it never performs the HTTP request itself. Idea credit: the local AI pentest assistant METATRON (`sooryathejas/METATRON`, MIT) has an LLM tool-call that itself queries DuckDuckGo and fetches `cve.mitre.org` live; this is a narrower, fully offline reimplementation of just its "route by CVE vs. CWE vs. generic" idea — no METATRON source is reused.
- `asset dedupe [--apply]` finds asset records that are the same real-world thing recorded under a cosmetically different spelling (scheme, `www.`, a default port, or a trailing slash) and, with `--apply`, merges them — tags union, timestamps widen, and every finding/child-asset pointed at the merged-away id is repointed, never silently dropped. Idea credit: the web-scraping framework Scrapling (`D4Vinci/Scrapling`, BSD-3-Clause) advertises an adaptive parser that "relocates your elements when pages update" instead of breaking on a cosmetic change; this applies that same resilience-to-cosmetic-change idea to asset identity instead of DOM elements. No Scrapling source is reused.
- `--confidence 0-1` on `finding add/update`, filterable with `finding list --min-confidence N` and `report --min-confidence N`, is an optional score a human attaches to a finding, independent of its `status`. Idea credit: the recon→scan→AI-validation pipeline HawkEye (`Btr4k/bugbounty-agent`, MIT) has its AI validator assign each finding a 0-1 confidence score and keeps only findings above a configured threshold for the final report; this reimplements the same score-and-threshold idea as a plain field a human sets — Senpai has no AI validator of its own to assign it automatically, and no HawkEye source is reused.
- `finding verify-bac ID --original FILE --swapped FILE [--status N] [--marker TEXT] [--apply]` turns a broken-access-control/IDOR hypothesis into a deterministic CERTAIN/FIRM/TENTATIVE-style verdict by comparing two already-captured HTTP response bodies (the original identity's response, and the response from replaying the same request under a second identity) — Senpai never performs the replay itself. With `--apply` the verdict sets the finding's `--confidence` and appends its reason to the reproduction field. Idea credit: the Burp Suite extension Sectiv (`zack0x01/sectiv`, MIT) has an `IdentitySwap` engine that performs the swap-and-replay itself inside Burp and verifies it by token/line similarity plus a negative-phrase and marker check; this reimplements only that comparison/verdict logic as a standalone, replay-free comparator over files the tester already has — the similarity function, phrase list and thresholds are written fresh, and no Sectiv source is reused.
- `asset import text FILE` classifies a freeform list of recon values (one per line — IPs, hostnames, URLs, emails, usernames) into typed asset records, deduped and scope-filtered the same way as `asset import nmap`. An unrecognized line is skipped rather than guessed at. Idea credit: the OSINT graph-exploration tool Flowsint (`dextmorgn/flowsint`, Apache-2.0) auto-detects an entity's type from a raw text line via a priority-ordered list of per-type `detect()` checks before adding it to its graph; this reimplements that same detect-then-classify idea for Senpai's own asset kinds — the regexes and priority order are written fresh, and no Flowsint source is reused.
- `finding templates` lists built-in checklists for `finding add --template T` (xss, sqli, ssrf, idor, xxe, upload-rce, deserialization, ssti): each pre-fills description/impact/remediation/CWE with a short methodology reminder for that vulnerability class, which any explicit `--description`/`--impact`/`--remediation`/`--cwe` flag overrides. Idea credit: the AI code-audit platform AutoCVE (`YSLONG233/AutoCVE`, AGPL-3.0) has a "Skills" system — a library of per-vulnerability-class methodology documents bindable to its audit pipeline. AutoCVE's own skill content is not bundled in its repository (skills are a user-supplied directory), so none of it is reused; only the "a small checklist per vulnerability class, selectable by name" structure is reimplemented, with all wording written fresh for this toolkit.
- `ioc add --type ip|domain|url|hash|file|registry|other --value V [--notes N] [--finding F-001]` / `ioc list` / `ioc show ID` is a flat indicators-of-compromise registry, stored in `.senpai/iocs.json` and included in every `md`/`html`/`json` report for blue-team handoff. It is pure documentation — nothing here executes a command, touches a target, or represents a C2/implant/evasion capability. Idea credit: the post-exploitation framework NukeRat (`nukeratframework/nukerat`, GPL-3.0) lists "Reports: executed commands, IOCs, and compromised hosts" among its features; this reimplements only that one reporting concept as an original, standalone registry. The archive reviewed here is itself just a thin public installer — its C2/implant/evasion logic is downloaded separately at install time and was neither present to read nor is it reused.
- Reports include confirmed findings only unless `--include-unconfirmed` is passed.
- `audit.jsonl` is an append-only log of commands, evidence, findings, assets and reports.
- `update [--check]` keeps a cloned toolkit checkout current without a full re-clone: it runs `git fetch` against the checkout's own remote, compares the local branch against its upstream, and (without `--check`) fast-forwards only — it refuses outright on uncommitted local changes or a diverged branch rather than overwriting anything. After a successful update it re-runs `scripts/senpai-install-skills.mjs` so every installed skill's toolkit path stays correct. `--check` reports how far behind origin the checkout is without changing anything.

### Findings dashboard

The primary view is **Settings → Findings** inside the Senpai Harness web app (`senpai` / the packaged app): severity cards (click to filter), a findings table, a detail pane with reproduction, remediation, references and hashed evidence downloads, and the audit timeline, polling the current engagement every few seconds. It reads the same `.senpai/` workspace as the CLI, over the app's own `webServer` (`GET /senpai/api/state`, `GET /senpai/evidence/<name>`).

For headless use without the web app, the standalone CLI dashboard still works:

```sh
senpai dashboard --open        # http://127.0.0.1:4747 (override with --port)
```

Same read-only view (severity cards, table, detail pane, audit timeline), as its own zero-dependency Node HTTP server bound to `127.0.0.1`.

## Pentest MCP tools (`tools/senpai/mcp-pentest-tools/`)

A small stdio MCP server exposing `nmap_scan`, `nuclei_scan`, `curl_request`,
`scope_check`, and a 7-tool Metasploit RPC set — one tool per capability,
matching [PentestMCP](https://arxiv.org/abs/2510.03610)'s own tool table
(nmap/curl/nuclei/metasploit). Every call to
`nmap_scan`/`nuclei_scan`/`curl_request`/`metasploit_exploit` is checked
against the active `.senpai/engagement.json` scope *before* anything runs — there is no
engagement, an empty scope, or a target outside `scope`/inside `outOfScope`
and the tool returns a blocked result instead of executing. See
[scope.mjs](../tools/senpai/mcp-pentest-tools/scope.mjs) for the matching
rules (exact host, `*.domain` suffix, and IPv4 CIDR), and the
[server's README](../tools/senpai/mcp-pentest-tools/README.md#metasploit-rpc-configuration)
for the Metasploit tools' `MSF_RPC_*` configuration and their untested-against-a-live-server status.

```sh
senpai init --name "Acme web" --scope "app.acme.test,10.0.0.0/24"   # same workspace as the toolkit above
cd tools/senpai/mcp-pentest-tools && npm install
node test-client.mjs   # smoke test: lists tools, shows a blocked call and a real scan
```

Register it with the harness's existing MCP client bridge
([`@pentest-harness/dsh-mcp-client`](../packages/mcp/mcp-client/README.md)):

```yaml
- id: mcp-pentest-tools
  name: '@pentest-harness/dsh-mcp-client'
  config:
    serverName: pentest
    transport: stdio
    command: node
    args: ['tools/senpai/mcp-pentest-tools/index.mjs']
    env:
      SENPAI_WORKSPACE: !!js process.cwd()
    toolCallTimeoutMs: 300000 # must exceed nuclei_scan's own 240_000ms budget
    # (and nmap_scan's 120_000ms) — the bridge's own 60_000ms default is
    # shorter than either, and the scanner process keeps running against
    # the live target after the bridge times out, with no way left to
    # retrieve its result.
```

The model then sees `mcp__pentest__nmap_scan`, `mcp__pentest__nuclei_scan`,
`mcp__pentest__curl_request`, `mcp__pentest__scope_check`, and the
`mcp__pentest__metasploit_*` tools. `nmap_scan`/`nuclei_scan`/`curl_request`
require `nmap`/`nuclei`/`curl` on `PATH` — present already
in the [tools container](#tools-container) image below, which also installs
this server at `/usr/local/bin/senpai-mcp-pentest-tools`; the Metasploit
tools instead require a separately-run `msfrpcd` reachable via `MSF_RPC_*`
env vars (not bundled by that image).

### Harness-level scope guard (defense in depth)

[`@pentest-harness/dsh-tool-call-scope-policy`](../packages/guard/scope-policy/README.md)
re-checks `nmap_scan`/`nuclei_scan`/`curl_request`/`metasploit_exploit`'s target against the
same `.senpai/engagement.json` scope **at the harness's own `tools/execute`
dispatch point**, before the bridged MCP tool call reaches `dsh-mcp-client`
at all. This is a second, independent layer, not a replacement for the
in-server `scope.mjs` gate above — a bridged external MCP server that lacked
its own scope check would still be blocked here. Register it alongside the
bridge:

```yaml
- id: scope-policy
  name: '@pentest-harness/dsh-tool-call-scope-policy'
```

Its default rules match
`*__nmap_scan`/`*__nuclei_scan`/`*__curl_request`/`*__metasploit_exploit`
by suffix, so they apply regardless of the `serverName` chosen above.

## Tools container

```sh
docker build -f docker/senpai-tools.Dockerfile -t senpai-tools .
docker run --rm -it -v "$PWD/engagement:/work" senpai-tools
```

The image is Kali-based with nmap, ffuf, nuclei, sqlmap, testssl.sh and others, and a `senpai` command on the PATH. It has not been build-tested in this repository.
