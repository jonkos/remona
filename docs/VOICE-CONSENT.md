# Voice consent

Cloned voices (ZipVoice zero-shot and RVC) require an explicit, recorded consent.

- `POST /api/voices` with `engine: "zipvoice"` or `engine: "rvc"` must include:
  - `consent: true`
  - `consentConfirmedBy`: the name or email of the person who gave permission
  - optional `consentStatement`: the wording they agreed to
- The profile stores `consent.confirmed`, `consent.confirmedBy`, `consent.confirmedAt` and `consent.statement`.
- Revoke at any time:

```bash
POST /api/voices/:id/consent/revoke
```

A revoked profile can no longer be used by `/api/tts`, calls or exports (TTS availability returns false) and the dashboard shows the revocation timestamp. The Voices page shows the consent record and exposes a **Revoke consent** button. The consent event is written to the workspace audit log.

Existing profiles created before consent tracking keep working; new clone uploads without consent are rejected.
