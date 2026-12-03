# Third-party skills: ctf-skills

The skills in this folder are copied from **ctf-skills** by Lukasz Jagiello
https://github.com/ljagiello/ctf-skills, commit dd4ff9c794958019f3bc20ca0be02580bc813923.
They are licensed under the MIT License (see `LICENSE` in this folder).

Only a subset of the upstream categories is included: `ctf-ai-ml`, `ctf-crypto`,
`ctf-forensics`, `ctf-misc`, `ctf-osint`, `ctf-pwn`, `ctf-reverse`, and `ctf-web`.
Excluded: `ctf-malware` (C2-and-protocols and payload-obfuscation content, excluded
for the same reason `claude-red`'s infrastructure/C2 categories are excluded),
`ctf-similar-search` (an embedding-search helper tool, not a security skill), and
`ctf-writeup` (challenge-writeup formatting, no testing content) — along with the
upstream repository's own tooling (`scripts/`, `evals/`, `tests/`, CI and
contribution files), which is unrelated to skill content.
