# Optional offline renderer. Extend with trusted application dependencies in /opt/node_modules.
FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends chromium ca-certificates fonts-liberation \
 && rm -rf /var/lib/apt/lists/* \
 && npm install --prefix /renderer --no-audit --no-fund playwright-core@1.61.1 \
 && npm cache clean --force \
 && groupadd -g 10001 worker && useradd -u 10001 -g 10001 -d /tmp/home worker
USER 10001:10001
WORKDIR /tmp
