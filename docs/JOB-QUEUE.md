# Durable video job queue

Video promo exports and session highlight clips run through a durable, bounded worker queue instead of unbounded background promises.

## Behaviour

- Jobs are persisted as JSON under `DATA_DIR/videos/<job-id>.json`, including their request options.
- `REMONA_VIDEO_CONCURRENCY` (default `2`, max `8`) limits how many renders run at once. Extra jobs stay `queued` with progress `Queued`.
- A job records `attempts`, `startedAt`, `finishedAt`, `progress`, `outputs`, `captionsUrl` and `error`.
- On server start, jobs left as `queued` or `running` by the previous process are requeued automatically (`resumeVideoJobs`), with progress set to `Requeued after worker restart`. Requeued highlight jobs need the session recording to still be available; otherwise they fail with a clear error.
- Render failures are recorded (`status: "failed"`, error message) and the queue continues with the next job. Failed jobs are not retried automatically; start a new export to retry.
- Batch export (`POST /api/videos/batch`) still creates up to 24 jobs; they now queue behind the concurrency limit instead of all launching at once.

## External worker pool

Set `REMONA_VIDEO_WORKER=external` on the web process (or on every web replica). In this mode the web process **only enqueues** persisted jobs — it does not run renders and does not requeue jobs on startup. Run one or more independent worker processes against the same `DATA_DIR` (and, with Postgres, the same `DATABASE_URL`):

```bash
REMONA_VIDEO_WORKER=external pnpm start           # web/API
pnpm video:worker                                  # long-running worker
node dist/video-worker.js --once                   # process at most one queued job and exit
```

- A worker claims a job by atomically creating `DATA_DIR/videos/.locks/<job-id>.lock` (`mkdir`), writes running state and releases the lock when the render finishes or fails. Two workers racing for the same queued job execute it exactly once.
- `GET /api/queue` and `/api/health` report `mode: "external"` and compute `active`/`queued` from the persisted job files, so a web replica reflects workers running in other processes.
- Jobs left `running` without a live lock (or whose lock is older than `REMONA_VIDEO_LOCK_STALE_MS`, default 30 minutes) are requeued by the next worker poll; a fresh lock is never stolen.
- Job files are written via temp file + rename, so the web process and workers never observe half-written JSON.
- External workers scale horizontally by adding processes; each worker processes one job at a time, and `REMONA_VIDEO_CONCURRENCY` caps parallel jobs per inline process. Other runtime work (browser demo sessions, TTS, recordings) still runs in the web process.

## Observability

`GET /api/health` includes:

```json
{
  "queue": {
    "video": {
      "concurrency": 2,
      "active": 1,
      "queued": 3,
      "scheduled": 4,
      "mode": "inline"
    }
  }
}
```

`GET /api/queue` returns the same `{ video: … }` status for owners/admins (open in self-hosted mode). `active` is the number of renders in progress, `queued` is the waiting list and `scheduled` is the total tracked jobs (active + queued). In `external` mode, `active` and `queued` are counted from persisted job files across all workers and `scheduled` is `0`.

## Scope and limits

Video/highlight renders can now run in an external process pool with durable claims. Browser demo sessions, TTS and recordings still run inside the web Node process, so those are not yet distributed workers.

## Environment

| Variable | Default | Meaning |
| --- | --- | --- |
| `REMONA_VIDEO_CONCURRENCY` | `2` | Simultaneous video/highlight renders per inline process (1–8) |
| `REMONA_VIDEO_WORKER` | `inline` | `inline` renders in the web process; `external` only enqueues and expects `dist/video-worker.js` processes |
| `REMONA_VIDEO_WORKER_POLL_MS` | `2000` | External worker poll interval in milliseconds |
| `REMONA_VIDEO_LOCK_STALE_MS` | `1800000` | Age after which a worker claim lock is considered stale (minimum 30s) |

## Tests

`tests/video-queue.test.mjs` covers restart recovery of an interrupted job, bounded concurrency with a mapped demo render, attempts/timestamps, queue status in `/api/queue` and `/api/health`, and idle queue state after completion. `tests/video-worker.test.mjs` covers external mode: the web process only enqueues, a worker claims and finishes a persisted job, a completed job releases its lock, and two racing workers execute the same job exactly once.

## Browser concurrency

All headless Chromium launches (video renders, session recordings, flow generation, screen capture, localization, meeting bot and live demo sessions) go through `launchBrowser()` in `src/browser.ts`.

- `REMONA_BROWSER_CONCURRENCY` (default `2`, max `8`) caps how many Chromium browsers run at the same time in the process. Extra work waits for a free slot instead of launching another browser.
- Every launch adds memory-saving flags (`--js-flags=--max-old-space-size=256`, `--renderer-process-limit=2`, `--disable-gpu`, `--disable-background-networking`, …).
- A slot is released when the browser disconnects or when `close()` finishes.
