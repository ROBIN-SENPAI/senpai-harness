# @pentest-harness/dsh-client-ui-senpai-findings

English | [中文](README.zh.md)

Read-only **Findings** tab for Web Settings, over the Senpai engagement toolkit's `.senpai/` workspace. The browser plugin registers one localized `settings.section` contribution with id `senpai-findings`; the Settings shell owns the navigation entry and section chrome. It performs no Remote/Typert call: the component's injected `fetchState` callback does a plain same-origin `fetch('/senpai/api/state')` against the [`senpai-findings`](../../host/senpai-findings/README.md) host routes, which serve the same `WebServer` instance as the rest of the app.

Selecting the tab mounts it and polls the snapshot every four seconds. It renders severity cards (click to filter the table), a findings table sorted by severity then CVSS, a detail pane (description, impact, reproduction, remediation, references, hashed evidence download links) for the selected row, and an audit timeline. Loading and error states stay local to the mounted component.

## Model Experience

None, as this package only visualizes a Host-owned `.senpai/` workspace snapshot in browser Settings and registers nothing model-facing.

#### KV Cache effect

None; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work

- **Poll, not push** — the tab polls on a fixed interval; it does not subscribe to a live feed or push update when the underlying `.senpai/` files change between polls.
- **Single global workspace** — the host route resolves one `.senpai/` workspace (`SENPAI_WORKSPACE` or server cwd), not a per-session engagement; this package shows whatever that route serves.
