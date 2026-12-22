# syntax=docker/dockerfile:1

# --- rqbit torrent engine binary ---
FROM alpine:3 AS rqbit
# renovate: datasource=github-releases depName=ikatson/rqbit
ARG RQBIT_VERSION=9.1.0
ARG RQBIT_SHA256=921061a82ee6a6b26754c6367886b5b6b4ce5916d3edd5db79c6cd5f2c23499f
RUN wget -O /rqbit "https://github.com/ikatson/rqbit/releases/download/v${RQBIT_VERSION}/rqbit-linux-amd64" \
	&& echo "${RQBIT_SHA256}  /rqbit" | sha256sum -c - \
	&& chmod +x /rqbit

FROM oven/bun:1.5.0 AS build
WORKDIR /app

COPY package.json bun.lock turbo.json bunfig.toml ./
COPY apps/backend/package.json apps/backend/
COPY apps/frontend/package.json apps/frontend/
COPY packages/rutracker-ts/package.json packages/rutracker-ts/
COPY packages/typescript-config packages/typescript-config/

# Keep bun.lock so pinned better-auth cannot float to an untested minor.
RUN bun install --frozen-lockfile

COPY apps apps
COPY packages packages

# Empty = same-origin /trpc when backend serves the SPA.
# Version defaults from root package.json (override with --build-arg APP_VERSION=…).
ARG APP_VERSION=
RUN VITE_BACKEND_URL= VITE_APP_VERSION=$APP_VERSION bun run --cwd apps/frontend build \
	&& cp -r apps/frontend/dist/client apps/backend/public

# One executable: the backend, the SPA and the migrations.
RUN bun run --cwd apps/backend build:bin

# Only glibc, certificates and time zones; no shell, Bun or node_modules. Runs as root, like the
# image before it, so that it can write to the /downloads and /data/rqbit volumes.
FROM gcr.io/distroless/base-nossl-debian12

ENV NODE_ENV=production
ENV PORT=8080

COPY --from=build /app/apps/backend/dist/brotracker /brotracker
COPY --from=rqbit /rqbit /usr/local/bin/rqbit

EXPOSE 8080
EXPOSE 6881/tcp 6881/udp

ENTRYPOINT ["/brotracker"]
