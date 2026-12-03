---
name: senpai-ctf
description: CTF and security-lab solving workflow - categories, tooling, note keeping and flag handling. Use for competitions, HackTheBox/TryHackMe-style labs and training ranges.
---

# CTF workflow

1. Read the challenge text and files; list categories: web, crypto, pwn, reverse, forensics, misc, OSINT.
2. Triage quickly: `file`, `strings`, `binwalk`, `exiftool`, `xxd | head`, `checksec`, open in a decompiler (Ghidra) for binaries; for web, view source and proxy traffic.
3. **Web**: see senpai-web-testing; look for source disclosure, templating, deserialization, JWT, SQLi, LFI.
4. **Crypto**: identify scheme; check key sizes, nonce reuse, small exponents (RsaCtfTool, `sage`, Python).
5. **Pwn/RE**: find the vulnerable function, determine protections, script the exploit with `pwntools` against the provided local copy first, then the remote instance.
6. **Forensics**: `volatility3` for memory, `wireshark`/`tshark` for pcaps, `foremost` for carving.
7. Keep notes in `notes.md` per challenge and record solved flags as findings with `--severity info --status confirmed` if a report is wanted.
8. Respect competition rules: only attack the provided infrastructure, no attacks on other teams or the platform.
