# Data residency, retention and privacy operations

Remona is deployable as a self-hosted open-source appliance, so the deployment region is chosen by where you run it and where its backing services live. The `/api/privacy/policy` endpoint reports the effective configuration for a workspace (owner/admin), and `/legal/data-residency`, `/legal/dpa`, `/legal/soc2` and `/legal/subprocessors` serve the companion documents.

## Residency controls

- `REMONA_DATA_REGION` (or `DATA_REGION`) sets the deployment region label (e.g. `eu-central-1`). It is shown in `/api/health` (`residency.region`) and in the privacy policy report. Default: `self-hosted`.
- **State**: without `DATABASE_URL`, workspace state lives in `DATA_DIR/db.json` on this host. With `DATABASE_URL`, Postgres is authoritative and the JSON file is a local cache. Choose a region-local Postgres instance.
- **Media**: recordings, screenshots and TTS audio live in `DATA_DIR` and may be mirrored to the configured S3-compatible endpoint (`S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`). Keep the bucket and endpoint in the same region as the deployment.
- **Processing**: LLM calls go to the configured OpenAI-compatible endpoint (`LLM_BASE_URL`); cloud TTS/STT is used only when configured (`TTS_CLOUD_PROVIDER`, STT settings). `REMONA_OFFLINE=on` blocks all cloud egress and clears cloud tokens/webhooks while keeping loopback LLM and local voice models; see `docs/OFFLINE-APPLIANCE.md`.
- **Secrets**: credentials stay in environment variables and are never returned by API responses. The policy endpoint reports configured/not configured per category, not secret values.

## Retention

- Session records, transcripts, answers and associated media are kept until deleted or until a retention sweep removes sessions older than the effective retention window.
- Global default: `REMONA_RETENTION_DAYS` (0 = keep forever). Workspace override: `dataRetentionDays` on the team (`PATCH /api/team { "dataRetentionDays": 30 }`, `0` = keep forever, `null` = use the global default).
- Scheduled sweeps run every `REMONA_RETENTION_INTERVAL_MS` (default 6 hours). A manual sweep is available via `POST /api/retention/run` (`{ "days": 30 }` overrides for that run); sweeps remove session records and their recording/video/audio files.
- Audit events are retained in the audit log (capped at 2,000 events per deployment) and are exported via `/api/audit/export?format=csv|json` with `from`, `to` and `action` filters.

## Subject rights

- **Access/export**: `GET /api/privacy/export?email=<visitor-email>` returns sessions and findings for that email (staff/owner).
- **Erasure**: `POST /api/privacy/delete { "email": "<visitor-email>" }` removes matching sessions/findings and media files; audit event `privacy.deleted` is recorded.
- **Retention run**: `POST /api/retention/run`; audit event `privacy.retention_run`.
- Leads captured by the CRMs configured by the customer are governed by that CRM; erasing Remona data does not delete records already pushed to a third-party CRM. Configure CRM retention/deletion there as well.

## Policy report

```bash
curl https://remona.example.com/api/privacy/policy \
  -H "Authorization: Bearer $REMONA_SESSION_COOKIE_OR_COOKIE_HEADER"
```

Returns `region`, `residency` (state provider, media, processing), `retention` (effective/default/override days, interval, scheduling), `subjectRights`, `audit` and `subprocessors` (category, service, configured), plus document URLs. In self-hosted mode without team login the endpoint is open like other staff routes; enable team login for production.

## Deployment checklist

1. Pick a region and set `REMONA_DATA_REGION`; deploy app, Postgres and object storage in that region.
2. Set `PUBLIC_URL` and keep `REMONA_OFFLINE=on` where no third-party processing is permitted.
3. Decide default retention (`REMONA_RETENTION_DAYS`) and per-client overrides (`dataRetentionDays`).
4. Review `subprocessors` in `/api/privacy/policy` and disable unused providers.
5. Sign the DPA template with customers; use SOC 2 readiness mapping to collect evidence for your own audit.
