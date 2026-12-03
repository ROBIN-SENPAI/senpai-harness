---
name: senpai-api-testing
description: REST/GraphQL/JWT API security testing (OWASP API Top 10) - object and function level authorization, mass assignment, rate limits, token flaws. Use when the target exposes an API.
---

# API testing

- **Discover**: OpenAPI/Swagger (`/swagger.json`, `/openapi.json`, `/v3/api-docs`), GraphQL introspection (`{__schema{types{name}}}`), JS bundles, mobile app traffic.
- **BOLA/IDOR** (API1): with user A's token request user B's object IDs; try sequential and UUID IDs leaked elsewhere.
- **Broken auth** (API2): JWT checks - `alg:none`, weak HS256 secret (offline check with a wordlist on a token you were issued), missing `exp`, `kid`/`jku` handling, token reuse after logout.
- **Property level** (API3): mass assignment - add `role`, `isAdmin`, `balance` to update bodies; check excessive data in responses.
- **Resource consumption** (API4): pagination limits, expensive GraphQL queries (depth/aliases/batching) with small, bounded tests.
- **Function level** (API5): call admin endpoints as a normal user; switch HTTP methods.
- **SSRF / unsafe consumption** (API7, API10), **misconfiguration** (API8: CORS, verbose errors, debug), **inventory** (API9: old versions `/v1/`, shadow endpoints).
- Keep a Postman/curl collection of proof requests as evidence (`senpai evidence add collection.json --finding F-00X`).
