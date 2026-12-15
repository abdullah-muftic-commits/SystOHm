# SystOHm Connect — one image for the web app, the realtime collaboration server and the background worker.
FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM deps AS build
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:22-bookworm-slim AS runtime
# postgresql-client provides pg_dump/pg_restore for scripts/backup.sh and restore.sh.
RUN apt-get update && apt-get install -y --no-install-recommends postgresql-client ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
COPY --from=build /app /app
RUN mkdir -p /app/storage /app/backups && chown -R node:node /app/storage /app/backups
USER node
EXPOSE 3000 1234
# Default: the web application. docker-compose.yml overrides the command for the realtime server and worker.
CMD ["npm", "start"]
