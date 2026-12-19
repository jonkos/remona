# S3-compatible object storage (S3 / R2 / MinIO)

Media is written locally under `DATA_DIR` and mirrored to an S3-compatible bucket when configured. Signed media routes serve the local file when present and read through from the bucket when it is not, which lets multiple Remona instances share generated media.

## Configuration

```bash
S3_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com   # or https://s3.amazonaws.com, http://127.0.0.1:9000
S3_BUCKET=remona-media
S3_REGION=auto                    # e.g. us-east-1 for AWS S3
S3_ACCESS_KEY_ID=...
S3_SECRET_ACCESS_KEY=...
# Path-style URLs are the default (works for R2/MinIO and mock fixtures).
# Set to off for virtual-hosted-style buckets.
S3_FORCE_PATH_STYLE=on
```

`R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY` are accepted as aliases. Signing uses AWS Signature Version 4 (host, `x-amz-content-sha256`, `x-amz-date`, and content-type for PUT). No extra SDK dependency is required.

In **offline mode** (`REMONA_OFFLINE=on`) an external S3 endpoint is ignored; a loopback S3-compatible service (for example MinIO on `127.0.0.1`) still works.

`GET /api/health` reports:

```json
{
  "media": {
    "objectStorage": {
      "configured": true,
      "endpoint": "https://…",
      "bucket": "remona-media",
      "region": "auto",
      "forcePathStyle": true
    }
  }
}
```

## What is mirrored

| Media | Bucket key | When |
| --- | --- | --- |
| Uploaded images (`/api/v1/images`, `/api/v1/demos/:demo/screens/import`, MCP `add_image`) | `images/<file>` | after local write |
| Session recordings (`/recordings/<id>.mp4`) | `recordings/<id>.mp4` | after ffmpeg finishes |
| Promo/highlight outputs and SRT captions (`/videos/<file>`) | `videos/<file>` | after each render job |
| TTS audio cache (`/audio/<hash>.wav`) | `audio/<hash>.wav` | after synthesis (attempted once per process per hash; local cache remains the fast path) |
| Voice profile uploads / model files (`referenceAudio`, `rvcModel`, `rvcIndex`) | `voices/<file>` | after profile create/update; deleted from the bucket when the profile replaces or removes the file |
| Video job JSON / temp files | not mirrored | local queue state |

Upload failures never block the local write or the user request. Local files remain the fast path; the bucket is the durable shared copy.

## Read-through

`GET /images/:name`, `GET /audio/:name`, `GET /videos/:name` (signed URL) and `GET /recordings/:name` (signed URL) check the local `DATA_DIR` first. If the file is missing and object storage is configured, Remona fetches the object server-side and returns it with its stored content type. Signed URL enforcement and workspace checks are unchanged; S3 credentials never reach the browser.

Voice profile assets are hydrated lazily during TTS synthesis: if the local `DATA_DIR/voices/<file>` is missing, `hydrateVoiceAssets` fetches it from the bucket before the engine runs, so a cold instance can synthesize with an uploaded clone. Missing objects fall back to the engine's clear missing-asset error.

## Limits and operations

- This is a mirror + read-through, not a full media migration: deleting a local file does not automatically delete the bucket object for images/recordings/videos; local uploads still require disk space during processing.
- Voice profile updates/deletes remove the replaced bucket objects (`voices/…`), but stale TTS cache entries (`audio/…`) are left for bucket lifecycle rules.
- Video job JSON/temp files still live under local `DATA_DIR`; multi-instance video rendering requires the shared `DATA_DIR` used by the external worker pool (`docs/JOB-QUEUE.md`).
- Object size/egress costs are controlled by your S3/R2 bucket policy. Use a dedicated bucket and least-privilege keys (PutObject/GetObject/DeleteObject on the bucket prefix).
- For R2, set `S3_REGION=auto`; for AWS S3 set your bucket region. `S3_FORCE_PATH_STYLE=off` enables virtual-hosted-style URLs.

## Tests

`tests/object-storage.test.mjs` uses a mock S3 endpoint to verify SigV4 headers, upload mirroring, local-first serving, read-through after local deletion, 404 when absent everywhere, TTS audio mirroring + `/audio` read-through, voice profile asset mirroring + delete cleanup, and the health report. `tests/voice-assets-s3.test.mjs` verifies cold-instance hydration of a missing voice profile file from the bucket. Offline blocking is covered by `tests/offline-appliance.test.mjs`.
