FROM node:22-bookworm-slim AS build

WORKDIR /app
ENV CI=true

RUN apt-get update \
  && apt-get install -y --no-install-recommends git ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# Root CLI deps + UI deps from their lockfiles.
COPY package.json package-lock.json ./
RUN npm ci
COPY ui/package.json ui/package-lock.json ./ui/
RUN npm --prefix ui ci

COPY tsconfig.json ./
COPY src ./src
COPY ui ./ui
COPY scripts ./scripts
COPY assets ./assets

# tsc -> dist/ (CLI modules) and next build -> dist/ui (static export).
RUN npm run build

# Pinned OpenCode 1.x server (GitBot speaks the v1 API; v2 is incompatible).
# Install it next to the app so the runtime stage can copy just its node_modules.
RUN npm install --no-save --prefix /opt/opencode-v1 opencode-ai@1.19.3


FROM node:22-bookworm-slim AS runtime

WORKDIR /app
ENV NODE_ENV=production \
    CI=true \
    PORT=3000 \
    GITBOT_DATA_DIR=/data/gitbot \
    GITBOT_REPOS_DIR=/data/repos \
    GITBOT_OPENCODE_BIN=/opt/opencode-v1/node_modules/opencode-ai/bin/opencode.exe \
    GITBOT_OPENCODE_DATA_HOME=/data/gitbot/opencode-v1-data \
    GITBOT_PUBLIC_URL=https://gamagitos.gamatory.com

RUN apt-get update \
  && apt-get install -y --no-install-recommends git ca-certificates curl \
  && rm -rf /var/lib/apt/lists/* \
  && mkdir -p /data/gitbot /data/repos

# App: compiled CLI + static UI + production deps only (no devDependencies).
COPY package.json package-lock.json ./
RUN npm ci --omit=dev \
  && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY --from=build /opt/opencode-v1 /opt/opencode-v1

# start-opencode.ts checks `opencode --version` on PATH before falling back to
# GITBOT_OPENCODE_BIN; expose the pinned 1.x binary there too.
RUN ln -sf /opt/opencode-v1/node_modules/opencode-ai/bin/opencode.exe /usr/local/bin/opencode \
  && opencode --version

EXPOSE 3000
VOLUME ["/data/gitbot", "/data/repos"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD curl -fsS "http://127.0.0.1:${PORT}/health" || exit 1

# --public-url makes the server bind 0.0.0.0 (anything other than "local") and
# skips the LAN QR code that makes no sense in a container.
CMD ["node", "dist/index.js", "start", "--port", "3000", "--public-url", "https://gamagitos.gamatory.com"]
