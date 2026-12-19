# SOC 2 readiness mapping (self-hosted Remona)

> **Not a certification or audit report.** Remona is open-source software. This document maps implemented controls to common SOC 2 Trust Services Criteria so a Controller/hosting provider can build its own SOC 2 program and collect evidence. No SOC 2 attestation is implied.

## Trust Services Criteria mapping

| Criteria | Implemented capability | Evidence / where to verify |
| --- | --- | --- |
| CC6.1 Logical access | Optional team login, OIDC/SSO, role-based access (owner/admin/editor/analyst/member/viewer), read-only roles, API key scopes, MCP OAuth tokens | `src/roles.ts`, auth tests (`tests/auth-invites.test.mjs`, `tests/scim-roles-audit.test.mjs`), `/api/auth/me`, `/api/team` roles |
| CC6.2 Access provisioning/removal | Team invites, per-workspace roles, SCIM 2.0 Users/Groups, deactivation (`active:false`), DELETE removes membership, seat sync | `/scim/v2`, `tests/scim-roles-audit.test.mjs`, audit events `scim.user_created/updated/deleted`, `scim.group_updated` |
| CC6.3 Least privilege | Staff-only billing/team/keys/domains/SCIM; viewer/analyst write block; API key read/write scopes; offline mode disables providers | role helpers, read-only middleware, `tests/offline-appliance.test.mjs` |
| CC6.6 Boundary protection | Reverse-proxy/TLS deployment, signed links, rate limiting (memory/Postgres), webhook/token env configuration, optional offline appliance | `docs/SIGNED-LINKS-DOMAINS.md`, rate-limit tests, `docs/OFFLINE-APPLIANCE.md` |
| CC6.7 Data handling | Retention defaults/overrides, media cleanup, privacy export/delete, signed expiring links, custom domain verification | `/api/privacy/policy`, `/api/retention/run`, `/api/privacy/*`, `docs/DATA-RESIDENCY.md` |
| CC7.1 Detection | Health metrics, error log, session findings/intelligence, UI drift and demo CI health checks | `/api/health`, `docs/DEMO-CI.md`, monitoring tests |
| CC7.2 Monitoring | Audit log of auth/team/flow/link/domain/billing/SCIM/export/retention events; audit export CSV/JSON | `/api/audit`, `/api/audit/export`, `tests/scim-roles-audit.test.mjs` |
| CC7.3 Incident response | Error log with bounded retention, incident notification commitment in DPA template, backup/restore scripts | `docs/DPA.md`, `scripts/backup-data.sh`, `scripts/restore-data.sh` |
| CC8.1 Change management | Open-source repository, automated build/tests (unit, e2e, Postgres, demo CI), migration-in-code | `pnpm build`, `pnpm test`, `pnpm test:e2e`, `pnpm test:postgres`, `docs/POSTGRES-PRIMARY.md` |
| A1.2 Availability | Postgres primary state with polling/conflict merge, durable video queue, backups, health endpoint | `docs/POSTGRES-PRIMARY.md`, `docs/JOB-QUEUE.md`, backup scripts |
| C1.2 Confidentiality | Secrets from env only, no secret values in API responses, offline mode, customer-controlled subprocessors | `/api/privacy/policy` subprocessors, config docs |

## Evidence collection checklist

1. **Access reviews**: export team members and roles (`/api/team`, SCIM `/Users`) quarterly and review owner/admin assignments.
2. **Provisioning/termination**: retain SCIM/audit exports (`/api/audit/export?action=scim`) and seat-sync results.
3. **Change management**: keep CI test results and code review history for the deployment.
4. **Monitoring**: retain health/error log samples and alerting configuration; review retention sweeps (`privacy.retention_run` audit events).
5. **Data subject requests**: log and retain export/delete requests and completion evidence (audit events `privacy.exported`, `privacy.deleted`).
6. **Backups/restore**: periodically run `pnpm backup` and restore verification; record results.
7. **Subprocessors**: capture `/api/privacy/policy` and review enabled providers against the DPA/subprocessor list.
8. **Vulnerability management**: track dependency updates and security advisories for the open-source stack and hosting environment.

## Scope boundaries

SOC 2 readiness depends on the hosting environment, identity provider, change-management workflow, employee controls and physical security, which are the responsibility of the deploying organization. Remona provides the application-level controls above and the audit/export surface to evidence them.
