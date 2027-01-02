# Build from stdin, without sending a project build context.
FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates ripgrep \
 && rm -rf /var/lib/apt/lists/* \
 && npm install -g --no-audit --no-fund @openai/codex@0.172.0 @anthropic-ai/claude-code@2.1.337 @google/gemini-cli@0.74.1 \
 && npm cache clean --force \
 && groupadd -g 10001 worker && useradd -u 10001 -g 10001 -d /tmp/home worker
USER 10001:10001
WORKDIR /tmp
