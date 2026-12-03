---
name: senpai-web-testing
description: Web application test checklist aligned with OWASP Top 10 / WSTG - auth, session, access control, injection, XSS, SSRF, file handling, business logic. Use when testing a website or web app you are authorized to test.
---

# Web testing checklist

Prove each issue with the smallest safe request. Capture the raw request/response as evidence.

1. **Auth and sessions** - default/weak credentials on authorized test accounts, lockout and rate limiting, password reset flow (token entropy, host header poisoning), cookie flags (HttpOnly, Secure, SameSite), session fixation, logout invalidation, MFA bypass paths.
2. **Access control** - IDOR: swap object IDs between two test accounts; forced browsing to admin routes; HTTP verb tampering; role parameter tampering; multi-tenant isolation.
3. **Injection** - SQL/NoSQL/command/template injection: start with a benign probe (a quote, arithmetic like `{{7*7}}`) and look for error or behavior change. Use `sqlmap --level 1 --risk 1 --batch` only with permission, and prefer read-only proof (version string) over data extraction.
4. **XSS** - reflected, stored, DOM; test context-specific payloads; check CSP strength. Prove with `alert(document.domain)` style payloads, not data theft.
5. **SSRF / redirects** - URL parameters, webhooks, PDF/image fetchers; use a controlled callback host to confirm; check cloud metadata reachability only if in scope.
6. **File handling** - upload type/extension/content checks, path traversal (`../`), archive extraction, public listing of uploads.
7. **Configuration** - security headers, CORS (`Origin` reflection with credentials), TLS (`testssl.sh`), verbose errors, exposed `.git`/backup/debug endpoints, outdated components.
8. **Business logic** - price/quantity tampering, step skipping, race conditions (parallel requests), coupon/limit abuse.

For each confirmed issue add a finding with CWE, CVSS, reproduction steps and remediation (see senpai-reporting). Mark unverified suspicions `--status theory`.
