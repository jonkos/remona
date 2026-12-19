# Per-visitor sandbox leases

By default a Live demo opens the product in a fresh Chromium context per session, but the product's own test account and data may be shared across visitors. **Throwaway sandbox per visitor** gives each call its own disposable product environment.

Enable it in the editor: **Live sandbox → Throwaway sandbox per visitor**. The settings live on the flow:

```json
{
  "sandbox": {
    "url": "https://demo.yourproduct.com/",
    "perVisitor": true,
    "allocateUrl": "https://api.yourproduct.com/sandbox/allocate",
    "releaseUrl": "https://api.yourproduct.com/sandbox/release"
  }
}
```

## How a session works

1. A visitor starts a Live session; Remona creates a random lease key (`sb_` + 24 hex chars).
2. If `allocateUrl` is set, Remona sends `POST` JSON (8 s timeout):

   ```json
   {
     "key": "sb_…",
     "demo": "demo-slug",
     "flowId": "flow-id",
     "sessionId": "session-id",
     "visitor": { "id": "uid", "email": "lead@example.com" },
     "personalization": { "name": "…", "company": "…", "plan": "pro", "goal": "…" },
     "email": "lead@example.com"
   }
   ```

   The product should create a fresh tenant/account/workspace and return:

   ```json
   { "url": "https://sandbox-123.yourproduct.com/?token=…", "externalId": "tenant-123" }
   ```

   `url` must be an `http(s)` URL. `externalId` is optional and is passed back on release.

3. The agent browser opens the returned `url` instead of the shared target. The sandbox URL is used for the whole call, including named `places` navigation.
4. When the call ends for any reason (visitor ends it, socket closes, or the demo time limit is reached), Remona sends `POST` to `releaseUrl` (5 s timeout) if configured:

   ```json
   {
     "key": "sb_…",
     "externalId": "tenant-123",
     "demo": "demo-slug",
     "flowId": "flow-id",
     "sessionId": "session-id",
     "url": "https://sandbox-123.yourproduct.com/?token=…"
   }
   ```

5. The lease is stored on the session; summaries (API v1 `get_session`, `/api/v1/sessions`, dashboard session lists) expose `sandbox_lease` (`key`, `status`, `external_id`, `allocated_at`, `released_at`, `error`). The internal session endpoint returns the same record as `sandboxLease`.

## Without an allocator

If `perVisitor` is enabled but `allocateUrl` is empty, Remona appends `?remona_sandbox=<key>` to the configured sandbox URL (existing query parameters are preserved). The product can read that query parameter and provision or namespace state itself. The bundled Acme demo shows the key suffix in its sidebar as a visual confirmation.

## Failure handling

- If allocation fails (timeout, non-2xx or invalid JSON/URL), the call still starts on the keyed fallback URL and the session lease records `error` (for example `Allocator failed: HTTP 500`).
- If release fails, the lease still becomes `released` and the error is kept for review.
- Invalid allocator/release URLs are rejected by flow validation with HTTP 400.
- Leases are copied by `fork_demo` as part of the sandbox settings; existing session leases are not copied.

## Security notes

- The allocate/release URLs are server-side outbound requests; only workspace owners/admins can edit the demo settings.
- Do not return secrets you would not want saved in a session record; the lease URL is stored on the session and returned to the demo agent.
- The product's sandbox API should expire unused environments on its own side as a backstop; Remona's release call is best-effort.
