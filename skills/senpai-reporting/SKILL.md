---
name: senpai-reporting
description: Record confirmed findings and generate the final report with the senpai toolkit - severity/CVSS, evidence hashing, remediation text. Use whenever a vulnerability is confirmed or the user asks for a report.
---

# Findings and reports

Record **as soon as** an issue is verified:

```
senpai finding add --title "Reflected XSS in /search" --cvss 6.1 --status confirmed \
  --target "https://app.example.com/search?q=" --cwe CWE-79 \
  --description "..." --impact "..." --repro "1. ... 2. ..." --remediation "..." \
  --evidence ./proof/request.txt --evidence ./proof/screenshot.png
```

- Status: `confirmed` (reproduced, impact shown), `unconfirmed` (suspected), `theory` (hypothesis). Only confirmed findings go in the report unless `--include-unconfirmed` is passed.
- Severity from CVSS 3.1 base score: 9.0+ critical, 7.0+ high, 4.0+ medium, >0 low. Be honest about impact; do not inflate.
- Reproduction must be step by step and copy-pasteable; remediation must be specific (code/config change), with references (OWASP, vendor advisory).
- Add evidence with `senpai evidence add FILE --finding F-001`; files are hashed and listed in the report.
- Generate: `senpai report --format html` (client-readable), `md`, `json`, or `sarif` (CI tools). Reports land in `.senpai/reports/`.
- `senpai finding list` and `senpai status` give a quick overview before writing the summary for the user.
