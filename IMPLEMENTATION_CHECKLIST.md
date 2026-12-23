# Implementation checklist

Status of every section of the specification. ✅ implemented and tested · 🟡 implemented with a stated
limitation · ⛔ not implemented (reason given). Details of limitations: [docs/KNOWN_LIMITATIONS.md](docs/KNOWN_LIMITATIONS.md).
How each acceptance test is verified: [docs/TESTING.md](docs/TESTING.md).

| § | Section | Status | Where / notes |
| --- | --- | --- | --- |
| 1 | Project vision | ✅ | One workspace for collaboration, knowledge and continuity of COST Action CA25122. |
| 2 | Working Group structure | ✅ | WG1–WG5 (as listed on the official COST Action page) seeded as editable records (Administration → Working Groups); MC, YRI and task forces as further groups; create, rename, archive without code. |
| 3 | Design philosophy and UX | ✅ | Archival design system (hairline borders, serif-free IBM Plex by default, selectable typefaces), light/dark themes, keyboard shortcuts, command palette, WCAG 2.1 AA contrast, responsive layout, empty and loading states. |
| 4 | Authentication and membership | 🟡 | Invitations (single and CSV), administrator approval, password + Argon2id, magic links, TOTP 2FA with recovery codes, sessions per device, guests with expiry, deactivation. ⛔ e-COST synchronisation (no verified API — not assumed) and ⛔ institutional SSO. |
| 5 | Roles and permissions | ✅ | All specified roles; group roles per membership; coordinator access table; Confidential content access as a separate audited role; permission matrix editable; enforced by PostgreSQL row-level security (`db/migrations/002_security.sql`). |
| 6 | Personal homepage | ✅ | Attention items, tasks, meetings, announcements, collaboration requests, recent items, customisable widgets; Catch up page. |
| 7 | Working Group workspaces | ✅ | Overview, announcements, discussions, documents, repository, projects, tasks, meetings, deliverables, decisions, members, activity, custom pages as tabs; leader customisation. |
| 8 | Communication system | ✅ | Channels, threads, DMs and group DMs, mentions, attachments, reactions, pins, polls, drafts, unanswered questions, search; Cross-WG Hub with structured requests (all listed fields), dependency map, shared resources without copies; announcements (targeted, Action-wide, scheduled, acknowledgement, email, archive). |
| 9 | Central research repository | ✅ | Folders, categories, tags, metadata, DOI, licence, citation, versions with checksums, preview drawer, malware scanning (with ClamAV), sharing across groups, bin with restore. |
| 10 | Real-time collaborative editor | 🟡 | Yjs/Hocuspocus co-editing, presence, comments, suggestions, named and automatic versions, restore, approval and locking, DOCX/Markdown/HTML import and export with stated formatting limits, print to PDF. ⛔ ONLYOFFICE/Collabora (needs a licensed server). |
| 11 | Version control and audit trail | ✅ | Versions for documents, files, maps, pages and database schemas; append-only, hash-chained audit log; search, filter, export; integrity verification. |
| 12 | Task and project management | ✅ | Tasks (list, board, calendar, timeline), assignees, checklists, dependencies, recurrence, projects (incl. cross-WG), conversion from messages, reminders. |
| 13 | Deliverables and milestones | ✅ | Grant periods, deliverables, milestones, four-year timeline, transparent progress (tasks / milestones / manual with stated basis), “official” only with a source; downloadable WG and Action-wide progress reports (HTML, Markdown, CSV). |
| 14 | Meetings and calendar | 🟡 | Action calendar, meeting types, agendas from items, time polls, RSVPs, attendance, minutes, decisions and follow-up tasks, ICS per meeting and personal ICS feed, reminders. Google/Outlook via ICS subscription only (no direct API integration). |
| 15 | Decision register | ✅ | Types, statuses, votes and consultations, rationale, outcome, links to meetings, tasks, deliverables and documents; MC procedure note; supersession. |
| 16 | Researcher directory | ✅ | Filters by group, country, institution, discipline, interests, expertise, skills, languages, availability; per-field visibility; optional network graph of expertise, memberships and documented collaborations. |
| 17 | Systems thinking workspace | ✅ | Real-time canvas (causal loop, stakeholder, concept, system, framework, workflow), loops and polarity, templates, versions; export SVG, PNG, PDF (print) and JSON. |
| 18 | Coordination centre | ✅ | Restricted dashboard, activity feed with filters, blocked items and contacts, dependency map, weekly/monthly/grant-period reports; coordinators cannot delete, change security, leadership or MC decisions. |
| 19 | Contribution records | ✅ | Documented contributions by category, CRediT roles, member-controlled sharing, CSV/Markdown export; no rankings or scores. |
| 20 | Search and knowledge discovery | ✅ | Universal search across all listed types with filters and highlights; Ctrl/Cmd+K palette; permissions applied in the database, no leakage in titles, snippets, counts or suggestions (tested). |
| 21 | Notifications and preferences | ✅ | Per-type settings, grouping of related notifications, quiet hours (in each person's time zone), daily/weekly digests, emails after a short delay only for important items, browser notifications, follows. |
| 22 | Optional intelligent assistance | 🟡 | Off by default; permission-aware retrieval, cited answers, discussion summaries with stated action items as drafts; classification ceiling; external providers only after recorded data-protection confirmation; audit of every request. Anthropic path not exercised against the live API in testing; self-hosted path tested with a mock. Version comparison and overlap detection are not offered as separate assistant functions. |
| 23 | Knowledge continuity | 🟡 | Complete workspace export in open formats with persistent identifiers, repository exports with metadata, document versions, meeting and decision archives, member and contribution records, read-only archival mode (enforced in the database), Zenodo deposit workflow (draft only; publication stays manual). Zenodo tested against a mock of its API. |
| 24 | Privacy, security, GDPR | ✅ | Data minimisation, per-field visibility, privacy notice (controller details to be completed by the Action), data export and requests, retention and anonymisation, CSP, security headers, rate limits. The platform is **not** described as GDPR-compliant: see docs/DATA_PROTECTION.md. |
| 25 | Technical architecture | ✅ | Next.js 16 / React 19 / TypeScript, PostgreSQL 16 with RLS, Yjs realtime server, background worker, S3-compatible or local storage, Docker. |
| 26 | Database architecture | ✅ | `db/migrations/001–014`; resources model with permissions, versions, audit, search vectors, jobs. |
| 27 | Demonstration environment | ✅ | `npm run db:seed`: fictional people (no real researchers), all roles incl. guest and YRI, documents with versions, files, agendas, tasks, requests, a systems map, a database, a page, activity; demo role switcher only with `DEMO_MODE=true`. |
| 28 | Acceptance tests | ✅ | All 16 pass: `e2e/acceptance.spec.ts`, `tests/security.test.ts`, `scripts/verify-backup.sh`, `scripts/verify-restart.sh`. |
| 29 | Development priorities | ✅ | Phases 1–4 delivered (phase 4: reporting, CSP and hardening, automated accessibility checks, complete export, archival mode). |
| 30 | Final implementation instructions | ✅ | Persistent storage, authentication, permissions, realtime, uploads/downloads, search, histories, responsive UI, migrations, tests, deployment, admin and user documentation, backup docs, limitations register. |
| 31 | No-code administration | ✅ | Visual page editor (blocks, drafts and publishing, revisions, templates), workspace and navigation customisation, Notion-style databases (table, board, calendar, gallery, list, timeline; field types, formulas, relations, CSV export, schema history), branding and typeface, modules, workflows, email templates, roles, retention, change history with restore. |

Phase work logged during development (for reviewers): background worker (`server/worker.ts`), workspace
export, Zenodo deposits (`/outputs`), assistant (`/assistant`), progress reports, Content-Security-Policy
(`src/proxy.ts`), accessibility fixes across the interface, immediate revocation in open editors.
