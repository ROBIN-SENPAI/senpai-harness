<div align="center">

<img src="docs/images/senpai-banner-1200.png" alt="Senpai Harness — Your senpai for security testing" width="100%" />

# Senpai Harness

**Your senpai for security testing** — the professional security testing workspace.

[![License: MIT](https://img.shields.io/badge/license-MIT-f97316?style=flat-square)](LICENSE) [![Node](https://img.shields.io/badge/node-%E2%89%A520-f97316?style=flat-square)](#requirements) [![Senpai original work](https://img.shields.io/badge/senpai%20original%20work-all%20rights%20reserved-0b0b0d?style=flat-square)](NOTICE-SENPAI.md) [![Stars](https://img.shields.io/github/stars/ROBIN-SENPAI/senpai-harness?style=flat-square&color=f97316)](https://github.com/ROBIN-SENPAI/senpai-harness/stargazers) [![PRs](https://img.shields.io/badge/PRs-see%20CONTRIBUTING-f97316?style=flat-square)](CONTRIBUTING.md)

An open-source, dark-first AI agent harness for authorized penetration tests, bug bounty research, security labs, and CTF engagements. Built on a plugin architecture where every layer — model adapters, tools, sessions, settings, and credentials — is replaceable from configuration.

**Works with any AI model API.** Bring your own key from OpenAI, Anthropic, DeepSeek, Google, Mistral, Groq, OpenRouter, Azure OpenAI, or any OpenAI-compatible gateway — one click auto-discovers your models and you're running.

[Quick start](#quick-start) · [Features](#features) · [Engagement toolkit](#senpai-engagement-toolkit) · [First run](#first-run--connect-any-ai-model) · [Docs](#further-reading) · [License](#license)

</div>

---

## Screenshots

| Workspace | Provider cards |
|:---:|:---:|
| <img src="docs/images/screenshot-hero.png" alt="Senpai Harness workspace" width="420" /> | <img src="docs/images/screenshot-models.png" alt="Senpai Harness provider cards" width="420" /> |

**Findings dashboard** (Settings → Findings, built into the app; also available standalone via `senpai dashboard`):

<img src="docs/images/screenshot-dashboard.png" alt="Senpai findings dashboard" width="860" />

---

## Features

**Agent core**

- **Multi-provider LLM engine** — OpenAI Chat Completions & Responses, Anthropic Messages, DeepSeek, and any custom OpenAI-compatible gateway with one-click model auto-discovery
- **Full agent toolset** — shell, filesystem, web research, skills, goals, subagents, background jobs, and workflow control
- **Durable sessions** — JSONL/SQLite persistence with replay; resume exactly where you left off
- **Context that never dies** — token metering, automatic compaction, and tool-result pruning
- **Secure by default** — API keys live in an owner-only credential store as references; never in settings files or logs

**Security engagement**

- **Senpai Mode** — a professional offensive-security operating standard for authorized engagements
- **Senpai engagement toolkit** — bundled pentest skills, an asset registry, a findings store with hashed evidence and an indicators-of-compromise registry, a deterministic quality-triage pass, an audit log, a standalone 3D attack-surface graph, and md/html/json/SARIF reports — see [docs/senpai.md](docs/senpai.md)
- **Pentest MCP tools** — scope-checked `nmap`/`nuclei`/`curl`/Metasploit tool calls, blocked outside the active engagement's scope before anything runs
- **Tools container** — Kali-based Docker image with the common scanners

**Everyday use**

- **Senpai Chat** — a general-purpose preset for everyday coding, research, and automation, low-friction and direct
- **Provider cards** — live connection testing, enabled/disabled toggles, per-model context badges
- **Dark-only theme** — a focused, low-glare interface built for long engagements
- **Everything is a plugin** — built on Cordis; no closed core to fight

---

## Demo

<img src="docs/media/pentest-harness-demo.gif" alt="Senpai Harness demo" width="100%" />

Download the full video

---

## Quick start

Download and set up once:

```sh
git clone https://github.com/ROBIN-SENPAI/senpai-harness.git
cd senpai-harness
pnpm install && pnpm build && node scripts/senpai-install-skills.mjs && cd apps/cli && npm link
```

From then on, just type:

```sh
senpai
```

in any terminal — it boots straight into the Web UI at **http://127.0.0.1:2323** and opens your browser. No other flags or commands needed.

### Requirements

- **Node.js 20+** (Node 22 recommended)
- **pnpm** (`npm i -g pnpm`)

### Options

```sh
senpai --no-open          # don't open a browser
senpai --port 3000        # run on another port
```

### Updating

From inside your clone, pull the latest release without re-downloading anything:

```sh
node tools/senpai/senpai.mjs update
```

Fetches and fast-forwards your checkout (refuses on local changes or a diverged branch, never overwrites anything), then refreshes installed skills to match. Add `--check` to see how far behind you are without changing anything.

---

## First run — connect any AI model

1. Open **Settings → Models**.
2. Click **Add a custom provider** (or **Edit** an existing one).
3. Paste your API base URL — the provider ID and display name auto-fill.
4. Enter your API key (stored in your local credential store, never in settings).
5. Models auto-discover from the endpoint — click one to add it, or add by hand.
6. Pick a model in the composer and start your engagement.

---

## Senpai engagement toolkit

A zero-dependency CLI (`senpai init` / `asset` / `finding` / `ioc` / `report` / `graph` / `dashboard`) plus a bundled set of offensive-security skills, so a whole engagement — scope, assets, findings, evidence, indicators of compromise, and a client-ready report — lives in one auditable `.senpai/` workspace. Full command reference, every flag, and idea-credit attributions for the techniques it reimplements: **[docs/senpai.md](docs/senpai.md)**.

---

## Defaults

| Setting | Value |
|---|---|
| Web UI | `http://127.0.0.1:2323` |
| Settings file | `$DSH_HOME/settings.yaml` (default `~/.dsh/settings.yaml`) |
| Credentials | `$DSH_HOME/.credentials.yaml` (owner-only permissions) |

---

## Further reading

| Doc | Covers |
|---|---|
| [docs/senpai.md](docs/senpai.md) | Senpai engagement toolkit: full CLI reference, the MCP pentest tools, the tools container |
| [docs/live-usage-issues.md](docs/live-usage-issues.md) | Issues found and fixed while running the toolkit against real, authorized targets |
| [RUN_FROM_GITHUB.md](RUN_FROM_GITHUB.md) | Running straight from a GitHub checkout without a published package |
| [BENCHMARK.md](BENCHMARK.md) | Benchmark methodology and results |
| [CONTRIBUTING.md](CONTRIBUTING.md) | How to get involved |
| [BRAND_GUIDELINES.md](BRAND_GUIDELINES.md) | Logo, color, and naming usage |

---

## License

Senpai Harness is derived from [pentest-harness](https://github.com/S1N6H/pentest-harness) (MIT License, © 2026 DeepSeek), which remains under that MIT License — see [LICENSE](LICENSE).

The Senpai-original work — `skills/senpai-*`, `tools/senpai/`, the `senpai-findings` host/client packages, the Senpai brand assets, and the Senpai-specific documentation — is **© ROBIN-SENPAI. All rights reserved.** No modification, redistribution, or reuse of this original work is permitted without prior written permission. See [NOTICE-SENPAI.md](NOTICE-SENPAI.md).

The vendored third-party skill collections (`skills/claude-red/`, `skills/ctf-skills/`, `skills/android-reverse-engineering/`) each keep their own upstream license — see each folder's own `NOTICE.md`.
