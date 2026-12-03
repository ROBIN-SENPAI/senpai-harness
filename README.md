<div align="center">

<img src="docs/images/senpai-banner-1200.png" alt="Senpai Harness — Your senpai for security testing" width="100%" />

# Senpai Harness

**Your senpai for security testing** — the professional security testing workspace.

An open-source, dark-first AI agent harness for authorized penetration tests, bug bounty
research, security labs, and CTF engagements. Built on a plugin architecture where every
layer — model adapters, tools, sessions, settings, and credentials — is replaceable from
configuration.

**Works with any AI model API.** Bring your own key from OpenAI, Anthropic, DeepSeek,
Google, Mistral, Groq, OpenRouter, Azure OpenAI, or any OpenAI-compatible gateway — one
click auto-discovers your models and you're running.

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

- **Multi-provider LLM engine** — OpenAI Chat Completions & Responses, Anthropic Messages, DeepSeek, and any custom OpenAI-compatible gateway with one-click model auto-discovery
- **Full agent toolset** — shell, filesystem, web research, skills, goals, subagents, background jobs, and workflow control
- **Senpai Mode** — a professional offensive-security operating standard for authorized engagements
- **Senpai Chat** — a general-purpose preset for everyday coding, research, and automation, low-friction and direct
- **Provider cards** — live connection testing, enabled/disabled toggles, per-model context badges
- **Durable sessions** — JSONL/SQLite persistence with replay; resume exactly where you left off
- **Context that never dies** — token metering, automatic compaction, and tool-result pruning
- **Secure by default** — API keys live in an owner-only credential store as references; never in settings files or logs
- **Senpai engagement toolkit** — bundled pentest skills, findings store with hashed evidence, audit log, and md/html/json/SARIF reports ([docs/senpai.md](docs/senpai.md))
- **Tools container** — Kali-based Docker image with the common scanners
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

in any terminal — it boots straight into the Web UI at **http://127.0.0.1:2323** and opens
your browser. No other flags or commands needed.

### Requirements

- **Node.js 20+** (Node 22 recommended)
- **pnpm** (`npm i -g pnpm`)

### Options

```sh
senpai --no-open          # don't open a browser
senpai --port 3000        # run on another port
```

---

## First run — connect any AI model

1. Open **Settings → Models**.
2. Click **Add a custom provider** (or **Edit** an existing one).
3. Paste your API base URL — the provider ID and display name auto-fill.
4. Enter your API key (stored in your local credential store, never in settings).
5. Models auto-discover from the endpoint — click one to add it, or add by hand.
6. Pick a model in the composer and start your engagement.

---

## Defaults

| Setting | Value |
|---|---|
| Web UI | `http://127.0.0.1:2323` |
| Settings file | `$DSH_HOME/settings.yaml` (default `~/.dsh/settings.yaml`) |
| Credentials | `$DSH_HOME/.credentials.yaml` (owner-only permissions) |

---

## License

Senpai Harness is derived from [pentest-harness](https://github.com/S1N6H/pentest-harness)
(MIT License, © 2026 DeepSeek), which remains under that MIT License — see [LICENSE](LICENSE).

The Senpai-original work — `skills/senpai-*`, `tools/senpai/`, the `senpai-findings`
host/client packages, the Senpai brand assets, and the Senpai-specific documentation —
is **© ROBIN-SENPAI. All rights reserved.** No modification, redistribution, or reuse
of this original work is permitted without prior written permission. See
[NOTICE-SENPAI.md](NOTICE-SENPAI.md).

The vendored third-party skill collections (`skills/claude-red/`, `skills/ctf-skills/`,
`skills/android-reverse-engineering/`) each keep their own upstream license — see each
folder's own `NOTICE.md`.
