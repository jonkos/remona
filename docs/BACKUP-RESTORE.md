# Backup and restore

Remona has two state backends. Back up whichever one the deployment uses.

## Sliplane / single-host volume (`DATA_DIR=/data`)

The production Sliplane service `remona` stores JSON state and media in the `remona-data` volume mounted at `/data`. The devbox backup job `~/db/remona-backup.sh` (called from `~/db/backup-all.sh` at 04:00) pulls a compressed archive over Sliplane SSH, verifies gzip + `db.json` JSON shape, and keeps the last 14 archives in `~/backup/remona/`.

Manual backup:

```bash
~/db/remona-backup.sh
ls -lt ~/backup/remona/ | head
```

The service SSH key (`devbox`, fingerprint stored in Sliplane) must stay attached to the service. The backup contains JSON state including sessions, transcripts and any API keys/consents stored there; keep `~/backup/remona/` private (`700`/`600`).

Restore:

1. Stop the service or run a temporary local container so two processes do not write the same data.
2. Extract the archive into a directory (`tar -xzf ~/backup/remona/remona-data-<ts>.tar.gz -C /tmp/remona-restore`).
3. Verify `db.json` parses and contains `flows`, `sessions`, `teams`, `users`.
4. Local check: mount the directory at `/data` on a local container built from the matching image tag and wait for `GET /api/health` (see `tests`/`proba-sliku.sh` pattern). Confirm `auth.users` count and demo count.
5. For the production service: replace `/data` contents with the restored directory (or recreate the volume from the archive), restart the service, check `GET /api/health`, then test sign-in and one public demo.
6. Keep the old volume/archive until the restored service is verified.

## Postgres (`DATABASE_URL`)

When Postgres is configured, `opendemo_state` is authoritative and the local JSON is a write-through cache.

```bash
# logical backup (from a host with psql + DATABASE_URL)
pg_dump "$DATABASE_URL" --format=custom --file "remona-$(date +%Y%m%d-%H%M%S).dump"
pg_restore -l remona-*.dump | head
```

Restore into a fresh database:

```bash
createdb remona_restore
pg_restore --dbname=remona_restore --clean --if-exists remona-<ts>.dump
# point the app at remona_restore with DATABASE_URL, start it, check /api/health
```

The app runs ordered migrations at startup (`remona_migrations`); do not restore an older schema over a newer database without a verified backup. `REMONA_PG_REQUIRED=on` makes startup fail if Postgres is unreachable rather than falling back to local JSON.

## Verification checklist after any restore

- `GET /api/health` returns `ok: true` and the expected `postgres`/`postgresSync` fields.
- `GET /api/auth/status` / owner sign-in works.
- `GET /api/gallery` and a public `/d/acme-demo` page load.
- A new session and change request can be created, then delete/mark the test request.

## Restore drill log

### 2026-12-19 — Sliplane volume backup

- Ran `~/db/remona-backup.sh`; archive `remona-data-20261219-135644.tar.gz` (253 KiB, gzip + JSON verified).
- Extracted into a temporary directory and started a local server from the matching build with `DATA_DIR` pointing at the restored copy (production was not modified).
- Restored `db.json`: 1 flow, 6 sessions, 1 team, 1 user, plus media files.
- Verification: `GET /api/health` -> 200 (`ok: true`, `auth.required: true`, `auth.users: 1`), `GET /api/d/acme-demo` -> 200, `GET /api/gallery` -> 200.
- Result: restore path works. The temporary directory was deleted after the check.
