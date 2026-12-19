# Subprocessors and third-party services

Remona is self-hosted and open source. Only providers configured by the deployment are contacted. `GET /api/privacy/policy` reports the live `configured` status for each category. With `REMONA_OFFLINE=on`, cloud providers and webhooks are cleared and only loopback services/local models remain.

| Category | Service / configuration | Data exposed when enabled |
| --- | --- | --- |
| LLM | OpenAI-compatible endpoint (`LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`) | Demo knowledge, prompt context, visitor messages and tool results needed for agent responses |
| Speech-to-text | Whisper (local or configured endpoint) | Recorded visitor audio |
| Text-to-speech | Local Kokoro/Piper/ZipVoice/RVC, or cloud TTS (`TTS_CLOUD_PROVIDER`, ElevenLabs/OpenAI) | Spoken text (and voices where configured) |
| Payments | Stripe (`STRIPE_SECRET_KEY`, price/meter configuration) | Workspace billing identifiers, usage meter events and seat quantities; no visitor content |
| Transactional email | Resend-compatible API (`RESEND_API_KEY`, `EMAIL_FROM`) | Recipient email and recap/follow-up content |
| CRM / lead webhook | HubSpot, Pipedrive, Salesforce, Intercom, monday.com, `LEAD_WEBHOOK_URL` / `CHANGE_WEBHOOK_URL`, alert webhooks | Lead/visitor details, demo summary, transcript/answers, source/page, routing context |
| Alerting | Slack incoming webhook (`SLACK_WEBHOOK_URL`) | Lead/alert summary and demo link |
| Object storage | S3-compatible endpoint (`S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`) | Recordings, screenshots, audio and voice assets |
| Identity | OIDC provider and/or SSO header (`OIDC_*`, SSO settings) | Login email/name/subject and workspace memberships |
| Hosting/database | Your chosen host, Postgres (`DATABASE_URL`) and reverse proxy | All Remona state persisted by the deployment |

Subprocessors are not contacted unless configured. For data residency, keep cloud endpoints in the chosen region or disable them via `REMONA_OFFLINE=on`; see `docs/DATA-RESIDENCY.md`.
