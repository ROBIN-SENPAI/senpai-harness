# `@pentest-harness/dsh-host-senpai-findings`

English | [中文](README.zh.md)

Read-only Web routes over the Senpai engagement toolkit's `.senpai/` workspace (`tools/senpai/senpai.mjs`): a function plugin that claims two named routes on [webserver](../webserver/README.md), never the fallback seat. `GET /senpai/api/state` returns the current engagement metadata, the findings array, and the last 60 audit-log entries (newest first) as one JSON snapshot; a missing or unparsable file answers with its empty fallback (`null` engagement, `[]` findings/audit) rather than an error, since an engagement not yet initialised is the ordinary first-run state. `GET /senpai/evidence/<name>` streams one hashed evidence file from `.senpai/evidence/` with a `content-disposition: attachment` header; a name resolving outside that directory, or naming something that is not a file, answers 404. Both routes reject non-GET methods with 405. The workspace root is `$SENPAI_WORKSPACE` or the process's current working directory, resolved fresh on every request — the same resolution `senpai.mjs` uses, so the dashboard reflects the same `.senpai/` the CLI toolkit writes, and reacts to a changed `SENPAI_WORKSPACE` without a process restart.

## Model Experience

None, as this package serves browser requests for engagement data; nothing here reaches a model request.

#### KV Cache effect

None; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work

- **Single global workspace, not per-session** — the routes read one `.senpai/` root for the whole Web process, matching the toolkit's own default; a deployment running several concurrent engagements needs one `SENPAI_WORKSPACE` per process, not per browser session.
- **No live push** — the client polls `/senpai/api/state`; there is no SSE/WS channel invalidating the client on write (unlike pushed settings/credentials invalidations elsewhere in the client stack).
