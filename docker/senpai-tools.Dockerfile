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

WORKDIR /work
CMD ["bash"]
