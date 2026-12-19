# SCIM provisioning, granular roles and audit export

## Roles and permissions

| Role | Behavior |
| --- | --- |
| `owner` | Full access including billing, workspace management, keys, domains, SCIM, audit. Keeps at least one owner. |
| `admin` | Workspace management (team, billing, keys, domains, integrations, audit) plus demo editing. |
| `editor` | Create/edit demos, links, knowledge, findings and publish demos. |
| `member` | Legacy editor role; same demo editing access as `editor`. |
| `analyst` | Read-only demos/sessions/analytics/findings plus audit read and audit export. |
| `viewer` | Read-only demos/sessions/analytics/findings. |

- `src/roles.ts` is the source of truth (`ALL_ROLES`, `INVITABLE_ROLES`, `isReadOnlyRole`, `rolePermissions`, descriptions).
- When team login is enabled, `analyst` and `viewer` are blocked from `POST/PATCH/PUT/DELETE` on non-public API routes with a `403` ("read-only"). Public demo/session capture routes remain usable for visitors.
- Staff-only endpoints (team, billing, API keys, domains, SCIM, privacy policy) require `owner`/`admin`; `/api/audit` also permits `analyst`.
- Invites and team member creation accept `admin`, `editor`, `analyst`, `member`, `viewer`; role changes can promote/demote between all roles while keeping at least one owner.
- SCIM-provisioned users have `active` state; `active: false` excludes them from active team members/seats and blocks login/password reset until reactivated.

Dashboard **Team** shows role descriptions, lets staff change roles inline, and the profile/team payload includes role descriptions. SCIM status and role permission summaries are shown in **Developers → SCIM provisioning**.

## SCIM 2.0

Configure:

```bash
REMONA_SCIM_TOKEN=replace-with-a-long-random-token   # required to enable
REMONA_SCIM_TEAM_ID=team-default                      # optional; defaults to first workspace
```

All SCIM requests use `Authorization: Bearer <REMONA_SCIM_TOKEN>` and `Content-Type: application/scim+json` (plain JSON is also accepted where Fastify parses it).

Endpoints under `/scim/v2`:

- `GET /ServiceProviderConfig` — patch/filter support and bearer auth scheme.
- `GET /ResourceTypes`, `GET /Schemas`.
- `GET /Users` — `startIndex`, `count` (max 200), filters `userName eq "x"`, `emails.value eq "x"` and `active eq true|false`. Returns a SCIM ListResponse with `schemas`, `totalResults`, `startIndex`, `itemsPerPage`, `Resources` (id, userName, displayName, name, emails, active, roles, meta).
- `GET /Users/:id`.
- `POST /Users` — creates a user (or adds an existing global user to the workspace) with `userName`/`emails[0].value`, name/displayName, `active`, optional roles (`{ value: "editor" }`); enforces seat limits and rejects duplicates with `409` (`scimType: uniqueness`). Users provisioned without SSO receive a random unusable password and can be given a password reset or SSO access.
- `PATCH /Users/:id` — SCIM PatchOp `Operations` supporting `active`, `displayName`, `name.givenName`/`familyName`, and `roles`/`role` (or an object operation without `path`). Protects the last owner.
- `PUT /Users/:id` — replaces `active`, display name and role fields.
- `DELETE /Users/:id` — removes workspace membership, frees the seat and writes `scim.user_deleted`.
- `GET /Groups` — exposes role groups (`role:owner`, `role:admin`, `role:editor`, `role:analyst`, `role:member`, `role:viewer`) with members.
- `GET /Groups/:id`, `PATCH /Groups/:id` — add/remove users to a role group (add assigns the group role; remove demotes to `member`) with last-owner protection.

Seat sync to Stripe runs after SCIM create/update/delete/group changes when seat metering is configured. Audit events: `scim.user_created`, `scim.user_updated`, `scim.user_deleted`, `scim.group_updated`. SCIM errors use `application/scim+json` with `schemas: ["urn:ietf:params:scim:api:messages:2.0:Error"]`, `detail`, `status` and optional `scimType`.

If `REMONA_SCIM_TOKEN` is unset every `/scim/v2` endpoint returns `503`; invalid/missing bearer tokens return `401`.

## Audit export

Requires team login and `owner`/`admin`/`analyst`:

```bash
curl "https://remona.example.com/api/audit/export?format=csv&from=2026-01-01T00:00:00Z&to=2026-02-01T00:00:00Z&action=scim" \
  -H "Cookie: od_session=..."
```

- `format=csv` returns `text/csv` with `Content-Disposition: attachment; filename="remona-audit-YYYY-MM-DD.csv"` and columns `at,userId,action,detail` (quoted/escaped).
- `format=json` (default) returns `{ exportedAt, teamId, count, events }`; also downloadable.
- Filters: `from`/`to` ISO timestamps, `action` case-insensitive substring.
- Export itself is audited as `audit.exported`.
- The dashboard **Team → Audit log** card has **Export CSV** and **Export JSON** links.

Tests: `tests/scim-roles-audit.test.mjs` covers viewer read-only enforcement, SCIM CRUD/filter/deactivation/role groups/PUT/delete, seat limit, audit CSV/JSON export and RBAC.
