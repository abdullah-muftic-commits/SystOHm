# Testing

## Suites

| Suite | Command | Needs |
| --- | --- | --- |
| Permission policies and unit tests (Vitest) | `npm test` | migrated and seeded database |
| Acceptance tests (Playwright) | `npm run test:e2e` | running web app, realtime server and worker; seeded database |
| Backup restore | `ADMIN_DATABASE_URL=… bash scripts/verify-backup.sh` | a role that can create databases |
| Restart safety | `bash scripts/verify-restart.sh snapshot`, restart, `… compare` | |
| Types | `npm run typecheck` | |

The Playwright tests change demo data (they add a request, a task, versions). Re-seed afterwards:
`npm run db:reset && npm run db:seed`, then **restart the web app, realtime server and worker** (their
database connections cache type identifiers of the dropped schema). If your Playwright version has no
browser installed, point it at an existing Chromium with `PLAYWRIGHT_CHROMIUM_PATH=/path/to/chrome`.

All tests use several real accounts and the real PostgreSQL policies; nothing is mocked except the two
external services noted below.

## Acceptance criteria (specification section 28)

| # | Criterion | Verified by | Result |
| --- | --- | --- | --- |
| 1 | A member belongs to two WGs with different roles | `acceptance.spec.ts` 1; `security.test.ts` “acceptance 1” | pass |
| 2 | A WG leader manages their group without access to others | e2e 2; vitest “acceptance 2” (incl. a direct SQL update attempt) | pass |
| 3 | The Coordinator sees exactly the authorised groups | e2e 3 (access removed → 404); vitest “acceptance 3” (no delete rights) | pass |
| 4 | Two users edit the same document simultaneously | e2e 4: two browsers type at once; both edits visible in both and stored | pass |
| 5 | Restore an earlier version | e2e 5 | pass |
| 6 | File upload produces a genuine audit record | e2e 6: checks actor id, name, event and timestamp in `audit_log` | pass |
| 7 | Collaboration request created, assigned, discussed, completed | e2e 7: WG1 asks WG2; WG2 accepts and replies in the request channel; WG1 closes with an outcome | pass |
| 8 | Private document unreachable by URL, search, API | e2e 8 (page 404, search API and page, export API); vitest “acceptance 8” (RLS, search titles) | pass |
| 9 | One resource referenced by several WGs | e2e 9; vitest “acceptance 9” | pass |
| 10 | Meeting decisions linked to tasks and deliverables | e2e 10: decision shows its meeting and deliverable; a task is linked through the UI | pass |
| 11 | Deactivated user loses access immediately | e2e 11: administrator clicks *Deactivate*; the open session's next request is refused; vitest “acceptance 11” | pass |
| 12 | Documents and metadata exportable | e2e 12: Markdown, HTML, DOCX, progress CSV, workspace ZIP | pass |
| 13 | Core workflows on mobile | e2e 13: iPhone 13 viewport, no horizontal overflow, navigation | pass |
| 14 | Data intact after restart | e2e 14 + `verify-restart.sh` across a restart of PostgreSQL, web and realtime | pass |
| 15 | Backup restoration works | `verify-backup.sh`: restore into a scratch database, row counts and audit chain identical | pass |
| 16 | Concurrent permission changes and edits | e2e 16: membership removed while the document is open — editor locks at once, server refuses; vitest “acceptance 16” | pass |

## Other checks performed during development

- **Accessibility:** axe-core (WCAG 2.1 A/AA rules) over 22 main pages in light and dark mode. Found
  issues (contrast of accent colours, names of icon buttons, table semantics in databases, nested
  controls, labels) were fixed; see KNOWN_LIMITATIONS.md for what automated checks do not cover.
- **Content-Security-Policy:** no violations on the main pages, the realtime editor and the map canvas.
- **Zenodo:** full deposit flow against a local mock of the Zenodo REST API (draft creation, file
  upload, DOI recording, permission refusal, package download).
- **Assistant:** source-only mode, a self-hosted model mock (answers with citations, channel summaries),
  withholding of confidential items, refusal without the permission, audit entries.
- **Worker:** queued emails, digests, notification emails, task and meeting reminders, trash purge.
