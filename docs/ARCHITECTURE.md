# Architecture

## Components

| Process | Command | Role |
| --- | --- | --- |
| Web application | `npm start` (`npm run dev` in development) | Next.js 16 (App Router, React 19). Pages are server components; changes go through server actions and a few API routes. |
| Realtime server | `npm run realtime` (`server/realtime.ts`) | Hocuspocus / Yjs for simultaneous editing of documents and systems maps. Authenticates every connection against PostgreSQL. |
| Worker | `npm run worker` (`server/worker.ts`) | Queued jobs (email delivery, announcement emails, scheduled publishing, text extraction) and periodic housekeeping (notification emails, digests, reminders, trash purge, retention). |
| PostgreSQL 16 | | The single source of truth, including permissions (row-level security), the audit chain and full-text search. |
| Object storage | local disk or S3-compatible | Uploaded files and images, addressed by `files/<resource>/<version>`. |
| ClamAV (optional) | | Malware scanning of uploads (`CLAMAV_HOST`). |

No component keeps state in memory that is not also in PostgreSQL or object storage, so any process can
be restarted at any time (acceptance test 14).

## Permission model

Everything a user can open is a **resource** (`resources` table: documents, files, folders, channels,
tasks, projects, meetings, decisions, deliverables, milestones, collaboration requests, announcements,
maps, pages, databases). Each resource has an owning group, a visibility (`private`, `project`,
`group`, `selected_groups`, `action`, `external`), per-audience levels and optional explicit grants.

`app.level_for(resource, user)` (in `db/migrations/002_security.sql`, extended in `011`) computes a level:
0 none · 1 view · 2 comment · 3 edit · 4 manage. It considers group membership and role, project
membership, explicit grants, resources shared with groups (`resource_groups`), the coordinator access
table, oversight of operational records, guest expiry, account status and archival mode.

Every request runs inside `asUser(userId, fn)`: a transaction that sets `app.user_id` and switches to the
restricted role `systohm_app`. Row-level security policies on every table call `app.can_view`,
`app.can_edit` and `app.can_manage`, so a query that forgets a permission check returns nothing rather
than leaking data. Guard triggers stop the restricted role from changing access settings, locks,
ownership, deletion state, database schemas or navigation without manage rights.

`sys` (the owner connection) is used only for authentication, background work and administration after
an explicit permission check. `asActor` runs administrative changes that have passed such a check while
still recording the actor in the audit log.

### Roles

Action-wide roles (`roles` table, editable in Administration → Roles) carry permissions such as
`platform.configure`, `security.audit_view`, `coordination.dashboard`, `content.confidential_access`,
`outputs.deposit` and `ai.use`. Group roles (leader, co-leader, member, observer) come from
`group_memberships`. The Super Administrator role is technical and does **not** include access to
confidential research content; that needs the separate, audited *Confidential content access* role.

## Audit trail

`audit_log` is append-only: triggers reject `UPDATE`, `DELETE` and `TRUNCATE` for every role, including
the owner. Each row stores the SHA-256 hash of the previous row (`app.audit_chain`), and
`app.verify_audit_chain()` (Administration → Audit log → Verify) detects any tampering at the storage level.

## Realtime collaboration

Documents and maps are Yjs documents named `doc:<id>:<epoch>` / `map:<id>:<epoch>`. The web app hands the
browser a short-lived HMAC token that proves identity only. On every connection the realtime server
re-reads the user's level from PostgreSQL and makes the connection read-only below *edit*. Edits are
stored as the editing user under row-level security, with automatic versions every
`AUTO_VERSION_MINUTES`. Permission, lock, session and restore events (PostgreSQL `NOTIFY sc_events`) close
the affected documents; clients re-authenticate at once, so revoked access ends immediately
(acceptance test 16). Restoring a version increments the document's epoch so stale clients reload.

## Search

`resources.search_vector` (title, description, tags, category, DOI and extracted text, weighted) and
`messages.search_vector` are maintained by triggers. Search runs as the requesting user, so titles,
snippets and counts of items they cannot open are never computed (acceptance test 8).

## Background work

Jobs are rows in `jobs`, claimed with `FOR UPDATE SKIP LOCKED`, retried with exponential back-off and
marked failed after five attempts (shown on the Administration overview). Periodic tasks run once a
minute under a PostgreSQL advisory lock, so several worker instances can run safely.

## Exports

| What | Where | Format |
| --- | --- | --- |
| Complete workspace | Administration → Data & privacy (`/api/export/workspace`) | ZIP: JSON, CSV, Markdown, HTML, SVG, original files, README |
| Personal data | Settings → Privacy & data (`/api/export/me`) | ZIP |
| Document | Document → Export (`/api/docs/<id>/export?format=md|html|docx|print`) | Markdown, HTML, DOCX, print/PDF |
| Database view | Database → More → Export CSV | CSV |
| Systems map | Map → Export | SVG, PNG, PDF (print), JSON |
| Progress report | Work plan / Working Group header | HTML, Markdown, CSV |
| Coordination report | Coordination centre → Reports | Markdown |
| Audit records | Administration → Audit log | CSV |
| Contributions | My contributions → Export | CSV, Markdown |
| Calendar | Calendar → Subscribe | iCalendar (ICS) feed per person |
| Zenodo deposit | Public outputs | Zenodo API draft or ZIP package |

Every export runs under the requester's permissions and is written to the audit log.

## Code map

```
db/migrations/      SQL schema, security policies and guards (applied in order by scripts/migrate.ts)
server/             realtime.ts (collaboration), worker.ts (background work)
src/app/(auth)/     sign-in, magic link, MFA, invitations
src/app/(app)/      the application (one folder per area); actions.ts files hold server actions
src/app/api/        downloads, uploads, exports, search, server-sent events
src/lib/            data access (db.ts), auth, permissions, search, storage, exports, worker tasks, assistant
src/components/     interface components (ui.tsx primitives, editor, maps, databases, pages, shell)
scripts/            migrate, seed, reset, backup/restore and verification scripts
tests/              Vitest (permission policies against PostgreSQL, unit tests)
e2e/                Playwright acceptance tests
```

## Design system

Every group has its own geometric pattern, used on its pages, meetings, documents and list entries, so a
group is recognisable at a glance. `src/lib/pattern.ts` maps a group's code to one of eight motifs and
derives a tint and a dark shade from the colour an administrator picked; the shade always reaches 8:1
against white text. `src/components/pattern.tsx` draws them (`Pattern`, `Swatch`, `GroupBand`,
`PatternRibbon`, `Mark`). Patterns are decorative and hidden from assistive technology: the group is
always named in text beside them. Groups added later get a motif automatically.

Tokens are CSS variables in `src/app/globals.css`: a white page (near-black in dark mode), ink buttons,
square corners, and colour reserved for groups and status. The shell is a top bar with text navigation,
a Groups menu and a More menu; below 1280px everything moves into a drawer, and phones add a bottom bar.
The footer carries the Action's code, title, funding line and MoU link. `.bleed` makes a band reach the
window edge. Typeface pairings are selectable in Administration → Appearance (Schibsted Grotesk by
default; see `src/lib/typefaces.ts` for the others). Colours meet WCAG 2.1 AA contrast in both themes;
group and option colours chosen by administrators are mixed towards the text colour when used for text.
