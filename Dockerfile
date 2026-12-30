# Build browser assets once on the builder CPU, even for multi-platform builds.
FROM --platform=$BUILDPLATFORM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS ui
WORKDIR /build
RUN npm install --global pnpm@10.34.10
COPY apps/sky/package.json apps/sky/pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY apps/sky/index.html apps/sky/svelte.config.js apps/sky/tsconfig.json apps/sky/vite.config.ts ./
COPY apps/sky/public/ ./public/
COPY apps/sky/src/ ./src/
RUN pnpm build

FROM python:3.13-slim-trixie@sha256:8ecf205d1da0963036b80808e1d91b2a92c6eb305ecf9e663b5b4934e33d0f1f AS base

FROM base AS dependencies
COPY --from=ghcr.io/astral-sh/uv:0.13.4@sha256:9f130421e930bfbdc563c00740466603f8723158e90297d07957c2294640262b /uv /usr/local/bin/uv
WORKDIR /app/apps/backend
COPY apps/backend/pyproject.toml apps/backend/uv.lock ./
RUN uv sync --locked --no-dev --no-install-project --no-cache --no-python-downloads

FROM base AS runtime
LABEL org.opencontainers.image.title="Sky" \
      org.opencontainers.image.description="ADS-B flight tracker, recorder and SQLite archive" \
      org.opencontainers.image.source="https://github.com/advnpzn/sky" \
      org.opencontainers.image.licenses="GPL-3.0-only"

ENV PATH="/app/apps/backend/.venv/bin:$PATH" \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    SKY_HOST=0.0.0.0 \
    SKY_FEED=/run/readsb \
    SKY_DATA=/var/lib/sky

RUN groupadd --gid 10001 sky && useradd --uid 10001 --gid sky --no-create-home --shell /usr/sbin/nologin sky \
    && install -d -m 0700 -o sky -g sky /var/lib/sky
WORKDIR /app/apps/backend
COPY --from=dependencies /app/apps/backend/.venv ./.venv
COPY apps/backend/sky/*.py apps/backend/sky/schema.sql ./sky/
COPY --from=ui /build/dist /app/apps/sky/dist
COPY LICENSE /app/
COPY --chmod=755 start.sh /app/
USER 10001:10001
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD python -c "import json, os, sys, urllib.request as http; \
    port = int(os.getenv('SKY_PORT', 8787)); \
    state = json.load(http.urlopen(f'http://127.0.0.1:{port}/api/v1/health', timeout=3))['state']; \
    sys.exit(0 if state == 'recording' else state)"
CMD ["/app/start.sh"]
