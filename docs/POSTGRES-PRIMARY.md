# Postgres as the shared primary state store

With `DATABASE_URL` set, Remona uses the Postgres row `opendemo_state` (`id='default'`) as the authoritative shared state for all app data. The local `DATA_DIR/db.json` remains a write-through cache for fast synchronous reads. The normalized `remona_*` tables continue to be refreshed as a read-model mirror.

## What changed

- `opendemo_state` now has a `revision bigint` column (added automatically on startup with `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`).
- Every save:
  1. writes the local JSON cache atomically (`.tmp` + rename),
  2. begins a Postgres transaction that locks the state row, verifies its `revision` equals the revision this instance last loaded/wrote (`SELECT ... FOR UPDATE`), and raises `REMONA_REVISION_CONFLICT` if another instance wrote in the meantime,
  3. otherwise updates the state row, increments `revision`, refreshes the normalized mirror tables and commits.
- **Optimistic concurrency + three-way merge:** on a revision conflict the instance reads the remote state and merges base (last synced/known remote), local changes and remote changes by collection key (`flows`, `sessions`, `teams`, `users`, `meetings`, `deals`, `links`, `oauthTokens`, …). Unrelated entities and changes to different fields of the same entity are preserved; same-field conflicts are resolved in favor of the local write and counted in `postgresSync.conflicts`. The merged state is written locally and saved on a retry with the new expected revision (up to 6 attempts). The state + mirror write stays atomic on each attempt.
- At startup Remona loads the newest state row from Postgres and writes it to the local cache.
- A background poll (`REMONA_PG_SYNC_INTERVAL_MS`, default `5000`, `0` = off) reads the state revision; when another instance has written a higher revision, it reloads the local state from Postgres without restarting the process. The poll waits for pending local writes before and after reading; if a local save was queued meanwhile (`localWriteVersion` changed), the reload is skipped so an in-flight local mutation is never clobbered.
- `GET /api/health` exposes `postgres` and `postgresSync: { intervalMs, revision, writes, merges, conflicts }`.
- Writes made by one instance are visible to other instances within roughly the poll interval (default 5s) without restarting; writes from concurrent instances are merged on save instead of silently overwriting each other.

This makes multiple Remona instances usable for shared read/write traffic on non-overlapping changes and different fields of the same entity. It is still a single shared JSON state row with optimistic merging rather than row-level normalized writes, and same-field concurrent edits remain last-writer-wins for that field.

## Configuration

```bash
DATABASE_URL=postgresql:///remona
# How often to poll the shared state revision (ms). 0 disables polling.
REMONA_PG_SYNC_INTERVAL_MS=5000
```

`psql` must be on PATH. Migrations and normalized mirror tables run automatically at startup.

## Behaviour and limits

- **Conflict policy:** revision-guarded saves prevent whole-state overwrites. Concurrent edits to different collections or different fields merge; concurrent edits to the same field on the same entity resolve to the local write and increment `conflicts` (no manual conflict UI yet). Deletions are merged by key: deleting an entity wins only if the other side did not change it. Very high write contention can exhaust the 6 retries and log `Postgres save conflict retries exhausted`, leaving the local file ahead until the next save.
- **Normalized tables are still a mirror:** reads continue to use the in-memory state loaded from the state row; the `remona_*` tables are not the read path yet.
- **Media** is not in Postgres: recordings, videos, images and audio are local files plus optional S3/R2 mirror (`docs/OBJECT-STORAGE.md`). A shared `DATA_DIR` or S3/R2 is required for media in a multi-instance setup.
- **Rate limits** already have an optional shared Postgres backend (`RATE_LIMIT_BACKEND=postgres`), independent of state polling.
- **Startup ordering:** start the database first; if Postgres is unreachable Remona falls back to the local JSON store (reported in logs and `health.postgres=false`).
- **Backups:** keep backing up Postgres (`opendemo_state` + `remona_*`) and/or `scripts/backup-data.sh` for media files.

## Tests

`tests/postgres.test.mjs` (requires `TEST_DATABASE_URL`, e.g. `postgresql:///remona_test`) covers:

- migrations + normalized mirror tables + restart reload;
- distributed rate-limit buckets;
- **two live instances**: a flow created on instance A becomes visible on instance B via polling, and a rename on B becomes visible on A, both without restarting;
- **concurrent writes with a long poll interval**: two instances create different flows and patch different fields of the same flow from conflicting bases; both flows and both field edits survive, and `postgresSync.merges` reports the conflict merges.

## Write retry and required mode

- A failed Postgres save no longer disappears silently: the local state is kept, `postgresSync.pending` reflects unsynced writes, and a bounded exponential backoff retry is scheduled (1 s up to 30 s). A later success flushes the full state snapshot and resets `pending`, `lastError` and `lastWriteAt`.
- Set `REMONA_PG_REQUIRED=on` when `DATABASE_URL` is configured to make startup fail if Postgres is unavailable instead of falling back to the local JSON file.
- `GET /api/health` reports `postgresSync: { intervalMs, revision, writes, merges, conflicts, pending, lastWriteAt, lastError }`.

For backup, restore and volume recovery procedures see [`BACKUP-RESTORE.md`](BACKUP-RESTORE.md).
