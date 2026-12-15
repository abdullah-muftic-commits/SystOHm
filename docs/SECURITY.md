# Security

This document describes the security design and the measures an operator still has to take.
Report vulnerabilities to the platform administrators, not in public channels.

## Principles

- **Permissions are enforced by the database.** Every request runs as the restricted role
  `systohm_app` with the verified user id; row-level security policies decide what exists for that
  person. Hiding a button is never the protection.
- **Least privilege.** The Super Administrator is a technical role without access to confidential
  research content. Reading everything requires the separate *Confidential content access* role; granting
  it and every use are written to the security audit log. Coordinators see only the groups listed in the
  coordinator access table, and never gain deletion, security, leadership or Management Committee powers.
- **Nothing leaks through side channels.** Search, counts, suggestions, notifications, emails, exports
  and the assistant all run under the requester's permissions.
- **Immutable history.** The audit log is append-only for every database role and hash-chained.

## Authentication

- Invitation-only registration with administrator approval (Administration → People & invitations).
- Passwords hashed with Argon2id (19 MiB memory, 2 iterations). Minimum length and character mix enforced.
- Magic sign-in links: single-use, 15-minute lifetime, stored only as hashes.
- TOTP two-factor authentication with recovery codes (Settings → Security). Administration → People shows who has enabled it.
- Sessions: random tokens stored as hashes, `HttpOnly`, `SameSite=Lax`, `Secure` in production;
  revocable per device in Settings; ended immediately when an account is suspended or deactivated.
- Brute-force protection: accounts lock for 15 minutes after 8 failed sign-ins; per-IP rate limits on sign-in and sign-in links; per-user limits on uploads and assistant requests.
- Guest accounts expire automatically; expiry is enforced in the permission function itself.

## Web application hardening

- Content-Security-Policy with a fresh nonce per page (`src/proxy.ts`): scripts only from the
  application itself, `object-src 'none'`, `frame-ancestors 'self'`, `form-action 'self'`, connections
  only to the application and its realtime server.
- HSTS, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `X-Frame-Options`.
- Server actions validate input with zod; SQL is parameterised throughout (no string concatenation).
- User-written Markdown and rich text are sanitised before rendering; search snippets are escaped
  except for the highlight markers.
- CSV exports neutralise spreadsheet formulas (`=`, `+`, `-`, `@`).
- Uploads: size limits, blocked executable file types, content sniffing, optional ClamAV scanning; infected files
  cannot be downloaded. Downloads use short-lived signed URLs issued after a permission check.
- The realtime server accepts a short-lived HMAC token and re-checks access in PostgreSQL on every
  connection and after every permission change.

## Operator checklist

- [ ] `DEMO_MODE=false`; do not seed demo data in production.
- [ ] Strong `SESSION_SECRET`, database passwords; `.env` readable only by the service user.
- [ ] TLS everywhere (reverse proxy), HSTS kept on.
- [ ] PostgreSQL not reachable from the internet; only the owner role can log in.
- [ ] Everyone holding an administrative or leadership role has enabled two-factor authentication (check Administration → People).
- [ ] ClamAV enabled if members upload files from outside the Action.
- [ ] Daily encrypted, off-site backups and a tested restore (BACKUP_AND_RECOVERY.md).
- [ ] Operating system and container updates applied regularly; `npm audit` reviewed on upgrade.
- [ ] Review the security audit log and role assignments quarterly.

## Verification

`tests/security.test.ts` checks the policies directly in PostgreSQL (private items, search, deactivation,
group boundaries, coordinator access, audit immutability, guard triggers). `e2e/acceptance.spec.ts`
checks the same through the browser, including revocation while a document is open. An automated
accessibility and Content-Security-Policy check runs over the main pages during development.
