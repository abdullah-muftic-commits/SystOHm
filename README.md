# SystOHm Connect

Collaboration and knowledge workspace for **COST Action CA25122 — Systems Thinking for One Health
implementation (SystOHm)**: Working Group spaces, messaging, a research repository, real-time document
editing, tasks and the work plan, meetings and decisions, systems maps, a coordination centre and
long-term archiving. Permissions are enforced by PostgreSQL itself (row-level security), not by the
interface.

> Official information about the Action is published by COST at <https://www.cost.eu/actions/CA25122/>.
> This platform links to it and does not reproduce official deliverables or member lists.

## Quick start (development)

Requirements: Node.js 22, PostgreSQL 16 (with permission to create the roles below).

```bash
# 1. Database roles (once, as a PostgreSQL superuser)
psql -c "create role systohm_owner login password 'change-me' createdb;" \
     -c "create role systohm_app nologin;" -c "grant systohm_app to systohm_owner;" \
     -c "create database systohm owner systohm_owner;"
# 2. Configuration
cp .env.example .env    # set DATABASE_URL, SESSION_SECRET, APP_URL; DEMO_MODE=true for the demo
# 3. Install, migrate, demo data
npm install
npm run db:migrate
npm run db:seed         # fictional demo accounts and content
# 4. Run (three processes)
npm run dev             # web app on http://localhost:3000
npm run realtime        # collaboration server on :1234
npm run worker          # emails, reminders, digests, retention, scheduled publishing
```

Demo accounts (all fictional, password `systohm-demo-2026`) are listed on the sign-in page when
`DEMO_MODE=true`, for example `admin@`, `chair@`, `coordinator@`, `wg1.leader@`, `hanna.kowal@` and
`robin.faye@guest.example`, all `@demo.systohm.example`. The demo role switcher is disabled
when `DEMO_MODE` is not `true`.

## Try it in GitHub Codespaces

[Open the redesigned SystOHm Connect demo in Codespaces](https://codespaces.new/abdullah-muftic-commits/SystOHm/tree/codex/workspace-redesign).
Setup runs automatically. Open port **3000** and choose a fictional account on the sign-in page.
See the [demo guide](.devcontainer/README.md) for existing Codespaces and sharing.

## Production

`docker compose up -d --build`. See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Tests

```bash
npm test                 # Vitest: permission policies against the real database + unit tests
npm run test:e2e         # Playwright: 16 acceptance scenarios and 3 redesign regression tests (app must be running)
bash scripts/verify-backup.sh    # restores a fresh backup into a scratch database and compares it
bash scripts/verify-restart.sh snapshot && <restart> && bash scripts/verify-restart.sh compare
```

## Documentation

| Document | For |
| --- | --- |
| [docs/USER_GUIDE.md](docs/USER_GUIDE.md) | Members, leaders, coordinators |
| [docs/ADMIN_GUIDE.md](docs/ADMIN_GUIDE.md) | Platform administrators |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Installing and operating the platform |
| [docs/BACKUP_AND_RECOVERY.md](docs/BACKUP_AND_RECOVERY.md) | Backups, restore, disaster recovery |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Developers |
| [docs/SECURITY.md](docs/SECURITY.md) | Security model and hardening |
| [docs/DATA_PROTECTION.md](docs/DATA_PROTECTION.md) | Personal data, retention, data-subject requests |
| [docs/TESTING.md](docs/TESTING.md) | How each acceptance criterion is verified |
| [docs/KNOWN_LIMITATIONS.md](docs/KNOWN_LIMITATIONS.md) | What is not (yet) done |
| [IMPLEMENTATION_CHECKLIST.md](IMPLEMENTATION_CHECKLIST.md) | Specification sections 1–31 and their status |

## Licence and data ownership

The Action owns its data. Every item can be exported in open formats (JSON, CSV, Markdown, HTML, SVG and
the original files) from Administration → Data & privacy; see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#exports).
