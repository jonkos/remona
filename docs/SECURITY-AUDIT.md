# Security audit and hardening checklist

This is a practical, lightweight audit of the self-hosted Remona codebase, not a third-party penetration test or certification. See `SECURITY.md` for reporting.

## Implemented in Phase D1

- **Response headers** (`src/server.ts` `onSend` hook):
  - `X-Content-Type-Options: nosniff`
  - `Referrer-Policy: strict-origin-when-cross-origin`
  - `Permissions-Policy: camera=(), microphone=(self), geolocation=(), payment=()`
  - `Cross-Origin-Resource-Policy: cross-origin` (needed so `embed.js`, images and media can be used by customer sites)
  - `Strict-Transport-Security: max-age=31536000; includeSubDomains` when the request is HTTPS or `PUBLIC_URL` is HTTPS
  - HTML `Content-Security-Policy`: self-hosted scripts/styles/media, inline styles/scripts required by the React bundle, `frame-src` for live embedded demos, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`. `/d` and `/d/*` use `frame-ancestors *` so the demo can be embedded; admin/site pages use `frame-ancestors 'self'`.
- **Rate limits**: added lead-capture bucket (`POST /api/sessions/:id/lead`, `RATE_LIMIT_LEADS_PER_MIN`, default 60/min) and included `/api/auth/accept-invite` in the auth bucket. Existing buckets cover demo sessions, STT, TTS and auth setup/login/signup/password-reset. Memory and Postgres backends are supported.
- **Secret scanning**: `scripts/secrets-scan.mjs` (`pnpm security:secrets`) scans tracked files for private keys, AWS/GitHub/Slack/Stripe/OpenAI/Anthropic/Google token patterns and Slack webhook URLs; wired into `.github/workflows/ci.yml`.
- **Disclosure**: `SECURITY.md` with private vulnerability reporting and deployment responsibility notes.
- **Dependency/security hygiene**: CI runs a clean install from the lockfile, build, unit tests, Postgres integration tests and E2E tests. Keep dependencies updated and review `pnpm audit` in your own environment.

## Input and access review notes

- Fastify uses a default JSON body limit (1 MB); routes with larger payloads set explicit limits (`/api/stt` 12 MB, `/api/voices` 140 MB for voice model uploads). Review these limits if you expose uploads to untrusted users.
- Team login should be enabled on any internet-facing deployment. Without auth, staff routes are intentionally open for local/self-hosted evaluation.
- `analyst` and `viewer` are blocked from non-public write requests when team login is enabled. Public demo capture routes remain available to visitors.
- API keys and MCP OAuth tokens are stored in the local state/Postgres and checked per request; use read-only keys for read-only integrations and revoke unused keys.
- SCIM requires `REMONA_SCIM_TOKEN`; without it every `/scim/v2` request returns `503`. Use a long random token and rotate it if leaked.
- Custom domain verification requires a TXT record or CNAME pointing to the Remona host. DNS verification uses `REMONA_DNS_SERVERS` when configured.
- Link signing uses the per-install media secret (`REMONA_MEDIA_SECRET`) or an auto-generated secret in `DATA_DIR`; signed links expire and signatures are checked on redirect and session creation.
- `REMONA_OFFLINE=on` clears cloud LLM/TTS/STT/webhooks/CRM/Slack/email/Stripe credentials and keeps loopback/local services.

## Remaining hardening backlog

- Dedicated CSP report-only tuning for third-party customer media if you enable remote brand assets.
- External secret scanner (e.g. gitleaks/trufflehog) and dependency update automation in repositories with stricter compliance needs.
- Optional per-IP rate limits on public gallery/API reads for high-traffic public deployments (use your reverse proxy/WAF).
- Regular external penetration test and threat model for multi-tenant/hosted deployments.
- Review reverse proxy TLS/certificate/HSTS configuration and backup encryption in your hosting environment.
