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

## Tools container

```sh
docker build -f docker/senpai-tools.Dockerfile -t senpai-tools .
docker run --rm -it -v "$PWD/engagement:/work" senpai-tools
```

The image is Kali-based with nmap, ffuf, nuclei, sqlmap, testssl.sh and others, and a `senpai` command on the PATH. It has not been build-tested in this repository.
