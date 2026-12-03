---
name: senpai-engagement
description: Start and run an authorized engagement - set up the workspace, record scope and authorization, keep an audit trail. Use at the beginning of any pentest, bug bounty, lab or CTF task.
---

# Engagement workflow

Run the toolkit with `node <senpai-repo>/tools/senpai/senpai.mjs` (written `senpai` below; if the path still shows a placeholder, use `$SENPAI_HOME/tools/senpai/senpai.mjs`). Data lives in `./.senpai/`.

1. **Initialise** once per target set:
   `senpai init --name "<name>" --client "<client>" --scope "a.com,10.0.0.0/24" --out-of-scope "mail.a.com" --authorization "<SOW / program URL>"`
2. **Plan** with todo_write: recon -> surface mapping -> targeted testing -> validation -> report.
3. **Run tools through the vault** so output and hashes are kept:
   `senpai run -- nmap -sV -p- target`
4. **Log decisions** that are not commands: `senpai log "Skipping brute force: lockout policy unknown" --target host`
5. **Record each finding the moment it is confirmed** (see senpai-reporting). Never keep findings only in chat.
6. Finish with `senpai report --format html` and give the user the path.

Rules of thumb: prefer low-impact checks first; throttle scans; stop and ask the user before anything destructive (data deletion, account lockout, DoS-like load, persistence on shared systems).
