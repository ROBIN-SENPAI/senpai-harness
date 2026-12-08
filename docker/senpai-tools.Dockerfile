# Senpai tools image: Kali userland with the tools the Senpai skills reference,
# plus Node for the senpai toolkit. Build:  docker build -f docker/senpai-tools.Dockerfile -t senpai-tools .
# Run:    docker run --rm -it -v "$PWD/engagement:/work" senpai-tools
FROM kalilinux/kali-rolling

ENV DEBIAN_FRONTEND=noninteractive SENPAI_WORKSPACE=/work
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates curl git jq dnsutils iputils-ping netcat-openbsd \
      nmap ffuf gobuster sqlmap nikto whatweb testssl.sh ssh-audit \
      subfinder httpx-toolkit nuclei amass \
      smbclient ldap-utils snmp onesixtyone nfs-common \
      binwalk exiftool xxd python3 python3-pip \
      nodejs npm \
    && rm -rf /var/lib/apt/lists/*

COPY tools/senpai /opt/senpai
RUN printf '#!/bin/sh\nexec node /opt/senpai/senpai.mjs "$@"\n' > /usr/local/bin/senpai && chmod +x /usr/local/bin/senpai

# Pentest MCP tools server (nmap_scan/nuclei_scan/scope_check plus a
# Metasploit RPC tool set, scope-enforced against /work/.senpai/engagement.json)
# — see tools/senpai/mcp-pentest-tools/README.md. msfrpcd itself is NOT
# installed by this image; the Metasploit tools need a separately-run
# msfrpcd reachable via the MSF_RPC_* env vars documented there.
RUN cd /opt/senpai/mcp-pentest-tools && npm install --omit=dev \
    && printf '#!/bin/sh\nexec node /opt/senpai/mcp-pentest-tools/index.mjs "$@"\n' > /usr/local/bin/senpai-mcp-pentest-tools \
    && chmod +x /usr/local/bin/senpai-mcp-pentest-tools

WORKDIR /work
CMD ["bash"]
