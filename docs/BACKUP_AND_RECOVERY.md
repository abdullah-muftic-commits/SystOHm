# Backup and recovery

## What to back up

| Data | Where | Backed up by |
| --- | --- | --- |
| Everything except file contents (accounts, permissions, documents and their versions, messages, tasks, audit log, settings) | PostgreSQL database `systohm` | `npm run backup` (pg_dump, custom format) |
| Uploaded files and document images | `STORAGE_LOCAL_DIR` (local driver) | `npm run backup` (tar.gz) |
| Uploaded files (S3 driver) | the bucket | the storage provider: enable versioning and replication |
| Configuration | `.env` | keep a copy in your password manager — it contains secrets |

The realtime server and the worker hold no data of their own.

## Making backups

```bash
npm run backup                              # or: docker compose exec web npm run backup
```

This writes `backups/<UTC timestamp>/` with `database.dump`, `storage.tar.gz` and `manifest.txt`
(SHA-256 checksums) and keeps the newest 14 backups (`BACKUP_KEEP`). Schedule it daily, for example:

```
15 2 * * *  cd /srv/systohm && docker compose exec -T web npm run backup >> /var/log/systohm-backup.log 2>&1
```

Copy every backup off the server (for example with `rclone` or `restic` to storage in another location).
Backups contain personal data: encrypt them in transit and at rest and restrict who can read them.
Apply the same retention as the platform (see DATA_PROTECTION.md).

## Restoring

1. Stop the application: `docker compose stop web realtime worker`.
2. Restore:
   ```bash
   docker compose run --rm web npm run restore -- backups/20261214T021500Z
   ```
   The script verifies the checksums, asks you to type `RESTORE`, replaces the database contents
   (`pg_restore --clean --single-transaction`, so a failure changes nothing) and restores the files.
   Options: `--database-url URL` to restore elsewhere, `--skip-files`, `--yes` for automation.
3. Start again: `docker compose up -d`. Migrations run automatically, so an older backup is brought up
   to the current schema.
4. In Administration → Audit log, run *Verify integrity* to confirm the audit chain is intact.

## Proving that restores work (acceptance test 15)

```bash
ADMIN_DATABASE_URL=postgres://postgres:...@localhost:5432/postgres bash scripts/verify-backup.sh
```

The script makes a fresh backup, restores it into a scratch database, compares row counts of the main
tables, verifies the audit hash chain in the restored copy and deletes the scratch database. Run it
after every upgrade and at least quarterly. Last result on the reference installation:

```
users / profiles / groups / group_memberships / resources / documents / document_versions /
file_versions / messages / tasks / meetings / decisions / audit_log   all identical
audit chain intact in restored copy: t
PASS: backup restored completely
```

## Restart safety (acceptance test 14)

```bash
bash scripts/verify-restart.sh snapshot
docker compose restart          # or reboot the server
bash scripts/verify-restart.sh compare
```

`compare` checks the row count and a checksum of every row of 16 tables. It was run on the reference
installation across a restart of PostgreSQL, the web app and the realtime server: all tables identical.

## Disaster recovery

| Scenario | Recovery |
| --- | --- |
| Server lost | New server → install as in DEPLOYMENT.md → restore the latest off-site backup → update DNS. Target: within one working day; data loss limited to changes since the last backup. |
| Accidental deletion by a user | Items stay in the bin for the configured period (default 30 days) and can be restored by their managers. |
| Wrong edit of a document | Document → Versions → Restore (the current text is saved as a version first). |
| Configuration mistake | Administration → Change history → restore the previous value. |
| Suspected tampering | Audit log → Verify integrity; compare with the restored copy of an earlier backup. |

For point-in-time recovery, enable PostgreSQL WAL archiving (for example with pgBackRest) in addition
to the daily dumps.
