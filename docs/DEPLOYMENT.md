# Deployment

The Action should host the platform on infrastructure it controls, preferably in the EU/EEA (see
[DATA_PROTECTION.md](DATA_PROTECTION.md)). The recommended setup is a single Linux server with Docker.

## 1. Server

- 2 vCPU, 4 GB RAM and 40 GB disk are enough for a few hundred members. Add disk for files (the default
  quota is 200 GB, set in Administration → Data & privacy).
- Docker Engine with the Compose plugin.
- Two DNS names pointing at the server, for example `connect.example.org` (web) and
  `realtime.connect.example.org` (live collaboration).

## 2. Configuration

```bash
git clone <repository> systohm && cd systohm
cp .env.example .env
```

Set at least:

| Variable | Value |
| --- | --- |
| `APP_URL` | `https://connect.example.org` |
| `NEXT_PUBLIC_REALTIME_URL` | `wss://realtime.connect.example.org` |
| `SESSION_SECRET` | `openssl rand -hex 32` |
| `POSTGRES_SUPERUSER_PASSWORD`, `SYSTOHM_DB_PASSWORD` | long random passwords |
| `DEMO_MODE` | `false` |
| `SMTP_*` | your mail server (without it, emails stay in Administration → Email) |

Optional: `STORAGE_DRIVER=s3` and `S3_*` for S3-compatible storage, `CLAMAV_HOST=clamav` with
`--profile clamav` for malware scanning, `ZENODO_TOKEN` for Zenodo drafts, `ANTHROPIC_API_KEY` or
`AI_API_KEY` for the optional assistant.

## 3. Start

```bash
docker compose up -d --build                 # db, migrate (one-off), web, realtime, worker
docker compose --profile clamav up -d        # optional ClamAV
docker compose logs -f web realtime worker
```

The `migrate` service applies `db/migrations/*.sql` on every start; it is safe to run repeatedly.

## 4. TLS reverse proxy

The containers listen on `127.0.0.1:3000` (web) and `127.0.0.1:1234` (realtime). Terminate TLS in front
of them, for example with Caddy:

```
connect.example.org {
  reverse_proxy 127.0.0.1:3000
}
realtime.connect.example.org {
  reverse_proxy 127.0.0.1:1234
}
```

If the proxy does not pass the public host name on (`Host` or `X-Forwarded-Host`), sign-in fails with
“Invalid Server Actions request”: set `SERVER_ACTIONS_ALLOWED_ORIGINS=connect.example.org` in `.env`.

With nginx, enable WebSocket upgrades for the realtime host (`proxy_http_version 1.1`,
`Upgrade`/`Connection` headers) and allow uploads of your maximum file size (`client_max_body_size`).

The application sends a strict Content-Security-Policy with a per-request nonce (`src/proxy.ts`), HSTS,
`X-Content-Type-Options`, `Referrer-Policy` and `X-Frame-Options`. If you use S3 storage, set
`S3_PUBLIC_URL` to the address browsers download from, so the policy allows it.

## 5. First administrator

```bash
docker compose run --rm -it web npx tsx scripts/create-admin.ts you@institution.eu "Your Name"
```

The script asks for a password (or reads `ADMIN_PASSWORD`), creates the account with the Super
Administrator role and records the step in the audit log. Sign in, enable two-factor authentication in
Settings → Security, and invite everyone else from Administration → People & invitations. The Super
Administrator role is technical: it does not open confidential research content.

For an evaluation instance only, `docker compose run --rm web npm run db:seed` with `DEMO_MODE=true`
creates fictional demo accounts and content instead.

## 6. Operations

| Task | How |
| --- | --- |
| Backups | `docker compose exec web npm run backup` daily (cron); copy `backups/` off the server. See [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md). |
| Updates | `git pull && docker compose up -d --build` (migrations run automatically). |
| Health | Administration → Overview: storage, failed jobs, email delivery, last worker run, audit-chain check. |
| Logs | `docker compose logs`; application errors never include document content. |
| Scaling | Run more `worker` containers freely. The web app is stateless; the realtime server needs sticky sessions if you run more than one. |

## Running without Docker

Install Node.js 22 and PostgreSQL 16, create the roles as in `docker/postgres-init.sh`, set `.env`, then
`npm ci && npm run build && npm run db:migrate` and run `npm start`, `npm run realtime` and
`npm run worker` under a process manager (systemd units or pm2).
