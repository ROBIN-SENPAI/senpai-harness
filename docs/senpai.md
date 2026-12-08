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
senpai run -- nmap -sV app.acme.test          # output saved + SHA-256 in audit log
senpai finding add --title "Reflected XSS" --cvss 6.1 --status confirmed --cwe CWE-79 \
  --target "https://app.acme.test/search" --repro "..." --remediation "..." --evidence proof.png
senpai finding list
senpai report --format html                   # also: md, json, sarif
```

- Findings carry severity, CVSS, CWE, status (`confirmed`/`unconfirmed`/`theory`/`fixed`/`accepted`), reproduction, remediation and hashed evidence.
- Reports include confirmed findings only unless `--include-unconfirmed` is passed.
- `audit.jsonl` is an append-only log of commands, evidence, findings and reports.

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
