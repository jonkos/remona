# Auto-redaction & consent vault (F10)

Remona can automatically remove PII from transcripts and visually blur PII in new screen
recordings, keep verifiable proof of visitor consent, and complete data-subject export/delete
and retention requests. Everything is managed from **Dashboard → Privacy** (API + UI).

## Redaction engine

`src/redaction.ts` implements deterministic redaction for six entity families:

| Entity | Example | Replacement |
| --- | --- | --- |
| `email` | `alice@example.com` | `[REDACTED_EMAIL]` |
| `phone` | `+381 64 123 4567`, `(555) 123-4567` | `[REDACTED_PHONE]` |
| `credit_card` | `4111 1111 1111 1111` (Luhn-checked) | `[REDACTED_CREDIT_CARD]` |
| `ssn` | `123-45-6789` | `[REDACTED_SSN]` |
| `ip` | `192.168.1.10` (valid IPv4) | `[REDACTED_IP]` |
| `iban` | `DE89370400440532013000` | `[REDACTED_IBAN]` |

`redactText(text, entities)` returns `{ text, counts, total }` and is used server-side.
Entities default to all six; workspaces can choose a subset in the settings.

### Transcripts and drafts

When a session ends (`store.endSession`), if the workspace has `redactionEnabled` and
`redactTranscripts` (default true), Remona redacts:

- every transcript entry (`user`/`assistant`/`system`/`tool`),
- qualifying answers,
- existing recap/follow-up drafts,
- the generated summary/recap/follow-up/findings (because they are built after redaction).

A report is stored on the session as `session.redaction`:
`{ at, transcripts, recording, entities, counts, total, recordingMode }`.
The lead contact data (`visitor.email`, `lead.email`, name/company) is kept as CRM data and is
not removed by transcript redaction; it is removed by the subject delete endpoint.

Existing sessions can be swept from **Dashboard → Privacy → Redact existing transcripts** or
`POST /api/privacy/redact-sessions` (staff). This updates transcript/answers/summary/drafts in
place and records a fresh `session.redaction` report.

### Screen recordings and mapped screens

Recording redaction happens at capture time with a self-contained browser init script
(`piiRedactionInit`) injected before the recorder/browser opens the product page:

- matching text nodes are wrapped in an inline span with `filter: blur(6px)` and
  `data-remona-pii="blur"`;
- password/email/tel inputs and inputs whose value matches a PII pattern get the same blur;
- a `MutationObserver` re-runs on SPA/DOM changes, so new view content is blurred too;
- the live page still works normally (text is not deleted, only visually blurred).

For **mapped screens** (`POST /api/flows/:id/screens/record` / `recordScreens`), the same init
script is injected before each capture, and the captured text fields (`title`, `caption`,
`text`, hotspot labels) are also redacted server-side. New captures therefore have blurred
images and PII-free text. Recordings/screens captured before enabling the setting are not
retroactively blurred; re-record them if needed.

The workspace settings are applied automatically:
`team.privacy = { redactionEnabled, redactTranscripts, redactRecordings, redactionEntities,
requireConsentForRecording, consentText, consentVersion }`.

## Consent vault

Consent records are stored in the `consents` collection (shared Postgres state row + JSON DB)
with:

`id`, `teamId`, `token` (public verification token), `purpose` (`recording`, `transcript`,
`ai_processing`, `marketing`), `status` (`granted`/`revoked`), `subjectEmail`, `subjectName`,
`subjectCompany`, `sessionId`, `demoId`, `statement`, `version`, `method`
(`web_form`/`api`/`imported`/`voice`), `grantedAt`, `revokedAt`, `revokedBy`, `expiresAt`,
`ip`, `userAgent`, `proofHash` (SHA-256 of canonical proof fields), `note`.

### Visitor consent in the widget

When `requireConsentForRecording` is true, the public flow payload includes
`consent: { required, text, version }`. The demo lobby renders a required checkbox with that
statement; the Start buttons stay disabled until it is checked. Starting the call first posts
`POST /api/sessions/:id/consent` (purpose `recording`) with the visitor's email/name/company
from the widget context, then sends the WebSocket `start`. If consent recording fails, the
call does not start. The server also refuses to record a session without valid consent:
`SessionRecorder` is constructed with `enabled=false`, and ending the session stores
`recording: { status: 'skipped', error: 'Recording skipped: visitor recording consent is required.' }`.
No video file is created.

### Public and admin API

Public (rate-limited, unauthenticated):

- `POST /api/sessions/:id/consent` — `{ purpose?, email?, name?, company?, statement?, version? }`
  saves a consent proof for that session and returns `{ consent, token }`.
- `GET /api/consents/verify/:token` — minimal proof lookup: `valid`, `status`, `purpose`,
  subject name/email/company, statement, version, timestamps, `proofHash`, session/demo.

Staff (`requireStaff`):

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/privacy/redaction` | Effective settings, entity list, consent/redaction stats, retention days. |
| `PATCH` | `/api/privacy/redaction` | Update redaction toggles, entity list, recording-consent requirement, consent text/version. |
| `POST` | `/api/privacy/redact-sessions` | Redact transcript/answers/summary/drafts for existing team sessions. |
| `GET` | `/api/privacy/consents` | Filter (`email`, `purpose`, `status`, `q`, `limit`) and stats. |
| `POST` | `/api/privacy/consents` | Record/import a consent proof (email or session required; optional expiry/note). |
| `POST` | `/api/privacy/consents/:id/revoke` | Revoke (sets status/revokedAt/revokedBy). |
| `GET` | `/api/privacy/consents/export?format=csv\|json` | Export filtered records with proof hash/token. |

Data-subject and retention endpoints extend the existing privacy routes:

- `GET /api/privacy/export?email=...` now also returns `consents` and `redaction` stats.
- `POST /api/privacy/delete { email }` deletes sessions/findings **and** consent records for that
  email (plus session media files) and returns `{ sessions, consents }`.
- `POST /api/retention/run { days? }` now also prunes consent records older than the cutoff and
  returns `consents`.
- `GET /api/privacy/policy` includes `redaction`, `redactionStats`, `consents`, `consentPolicy`
  and consent subject-rights endpoints.

Standard workspace audit events are recorded (`privacy.redaction_updated`,
`privacy.redaction_sweep`, `privacy.consent_recorded`, `privacy.consent_revoked`,
`privacy.consents_exported`, `privacy.exported`, `privacy.deleted`, `privacy.retention_run`).

## Admin UI

`web/src/PrivacyVaultAdmin.tsx` (**Dashboard → Privacy**) contains:

- stats (consents, granted, recording consents, redacted sessions);
- redaction settings form (master switch, transcripts, recordings, entity checkboxes,
  recording-consent requirement, consent statement/version);
- retention & sweeps (run retention, redact existing transcripts) and data-subject
  export/delete by email;
- consent vault list with purpose/status badges, statement, proof hash, verify link, revoke
  button, CSV/JSON export and an import/record consent form.

## Tests

`tests/privacy-vault.test.mjs` covers:

- server-side PII redaction for all six families, false-positive plain numbers, subset selection;
- real Chromium test of the browser blur init script (text nodes and inputs blurred, non-PII
  untouched);
- automatic transcript redaction at session end (raw email/phone absent, lead contact kept,
  counts/report stored, summary/drafts redacted);
- transcript sweep; visitor consent creation/verification/revocation; imported proof;
  CSV/JSON export; subject export and delete removing sessions + consents;
- recording consent gating (`skipped` without consent, not skipped with consent) and public
  flow consent metadata; retention response and privacy policy fields.

```bash
pnpm build
node --test tests/privacy-vault.test.mjs
```
