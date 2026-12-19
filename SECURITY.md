# Security policy

## Reporting a vulnerability

Please do **not** open a public issue for security vulnerabilities. Use GitHub's private vulnerability reporting:

**https://github.com/jonkos/remona/security/advisories/new**

Include a description, reproduction steps or proof of concept, affected version/commit, and impact. We will acknowledge the report as soon as possible and coordinate disclosure. Please give us a reasonable window to release a fix before publishing details.

For self-hosted deployments, also check whether the issue is in your reverse proxy, identity provider, Postgres, object storage or browser configuration.

## Supported versions

Remona is an open-source project under active development. Security fixes target the latest `main` branch and the most recent tagged release.

## Security model

- Remona is self-hosted software. The operator is responsible for TLS termination, reverse proxy configuration, host hardening, database/object-storage security, backups, identity provider settings and cloud account access.
- Team login is optional in self-hosted mode and can be enabled from Dashboard → Team. Enable it for any multi-user or internet-facing deployment.
- `REMONA_OFFLINE=on` blocks outbound cloud providers/webhooks and keeps loopback LLM and local voice models. It is the recommended mode for private appliances.
- Secrets are read from environment variables (see `.env.example`) and are never intentionally returned in API responses. Do not commit `.env` files, private keys, cookies or provider tokens.
- Lead capture, CRM, Slack, SMTP/Resend, Stripe, object storage and custom domains are disabled unless explicitly configured.

## Baseline protections

- Security headers on all responses: `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Resource-Policy`, HTTPS HSTS when behind TLS, and a Content Security Policy on HTML pages. `/d/*` pages allow framing for embedding; admin/site pages use `frame-ancestors 'self'`.
- Rate limiting (memory or Postgres-backed) for demo session creation, speech-to-text, text-to-speech, auth endpoints and lead capture.
- Role-based access (`owner`, `admin`, `editor`, `analyst`, `member`, `viewer`), read-only enforcement for `analyst`/`viewer`, staff-only management routes, and API key/MCP OAuth scopes.
- Signed/expiring named links, verified custom domain ownership, privacy export/delete, retention sweeps and audit export.
- `pnpm security:secrets` scans tracked files for common credential formats and runs in CI.

See `docs/SECURITY-AUDIT.md` for the current audit checklist and remaining hardening backlog.
