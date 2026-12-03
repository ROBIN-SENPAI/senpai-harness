---
name: senpai-network-testing
description: Network and infrastructure assessment of authorized hosts - service enumeration, misconfiguration, weak protocols, Active Directory review basics. Use for internal/external network pentests and labs.
---

# Network and infrastructure testing

- **Enumerate** with `nmap -sV -sC`; use NSE scripts by category (`--script safe,default`; `vuln` only with permission).
- **Per service**: SMB (`smbclient -L`, signing status, null sessions, share permissions), FTP/Telnet (cleartext, anonymous), SNMP (default communities with `onesixtyone`), SSH (weak algorithms, `ssh-audit`), RDP/VNC (exposure, NLA), databases (unauthenticated access, default creds), LDAP, NFS (`showmount -e`), DNS (zone transfer attempt: `dig axfr`).
- **TLS**: `testssl.sh` / `sslyze` for weak protocols, ciphers, certificate issues.
- **Vulnerability validation**: map versions to advisories, then verify with a non-destructive check (banner, safe NSE script, vendor detection). Do not run exploits against production or shared systems without explicit written permission; ask the user.
- **Active Directory (lab/authorized)**: enumerate with `ldapsearch`/BloodHound collectors, review kerberoastable accounts, delegation, ADCS templates, password policy, SMB signing and LDAP signing; recommend fixes rather than persisting.
- **Credentials found**: report them and stop at proving access to one low-risk resource; never spray lists against real user accounts without approval.
