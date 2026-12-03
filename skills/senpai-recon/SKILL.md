---
name: senpai-recon
description: Reconnaissance and attack-surface mapping for an authorized target - subdomains, DNS, ports, tech stack, content discovery, OSINT. Use before active testing.
---

# Recon methodology

Work from passive to active. Record every tool run with `senpai run -- ...`.

## Passive
- DNS records: `dig`/`nslookup` for A, AAAA, MX, NS, TXT (SPF/DMARC reveal providers).
- Certificate transparency: `curl -s "https://crt.sh/?q=%25.example.com&output=json"` (needs `jq`) for subdomains.
- Tools if installed: `subfinder -d example.com -silent`, `amass enum -passive -d example.com`.
- Public code and docs: search the org's repositories for hostnames, API paths, leaked config (report secrets, never use them).
- Wayback/URL history: `gau example.com` or `waybackurls example.com`.

## Active (in scope only, throttled)
- Resolve and probe: `dnsx -l subs.txt -silent | httpx -title -tech-detect -status-code`.
- Ports: `nmap -sS -T3 --top-ports 1000 host`, then `nmap -sV -sC -p <open ports> host`; full range only when permitted.
- Web content discovery: `ffuf -u https://host/FUZZ -w <wordlist> -mc 200,204,301,302,401,403 -rate 20`.
- Fingerprint: response headers, `whatweb`, JS bundles (endpoints, keys), `robots.txt`, `sitemap.xml`, `.well-known/`.

## Output
Write a short surface map to `recon.md`: hosts, open ports/services, technologies and versions, auth mechanisms, interesting endpoints, and the next tests to run. Note version -> known CVE candidates, but treat them as unconfirmed until verified safely.
