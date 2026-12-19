# Cedric / Supercedric parity notes

Reference target: [supercedric.com](https://supercedric.com), [meet-cedric.com](https://meet-cedric.com), and the public docs at `/docs`, `/docs/api`, `/docs/mcp`, `/docs/embed`, `/docs/tracking`, `/docs/sandbox`, `/two-ways-cedric-can-show-your-product`.

Observed with REA (Chrome DevTools Protocol provider) on the public pages, plus a public demo call started without a microphone (`/d/acme-2`, `/d/dashboard`) and page/docs analysis. REA evidence is observational only; this project is an original implementation, not a copy of Cedric's code or branding.

## What Cedric is

- Live AI agents that demo and onboard users on the real product, by voice, on the real screen.
- Learns from docs/help centre and a test account; first demo is built by the team ("we build your first demo in 5 days").
- Two ways to show a product: **Mapped** (recorded screens) and **Live** (real product in a sandbox account).
- Surfaces: its own link `/d/<token>`, embed on any page (button or inline), Zoom/Meet/Teams calls, Slack/Teams, API and MCP, browser extension (announced).
- Dashboard: demos, sessions, insights, findings, qualifying questions, named links, embed, API keys, developers.
- Public session UX: start card with AI disclosure, language picker, voice card + orb, mic pill (type, send, pause, mute, end), full screen, starter replies, "you can click in the product too", rating, CTA.
- Tracking: `uid`, `email`, `name`, `company`, UTM tags, custom tags, named `/l/<code>` links.
- API v1: demos CRUD (id or exact name), knowledge text/URLs, images, sessions, insights, findings, limits; MCP `/mcp` + tool manifest.

## Implemented in Remona

| Area | Status |
| --- | --- |
| Demo model (product, audience, goal, opening, knowledge, links, screens, mode, status, language, max minutes, max/day, ask_email, theme, CTA, qualify, slug, token, sandbox) | Done |
| Create demo from URL (Playwright crawler + optional LLM + heuristic scripted fallback) | Done |
| Live demo via Playwright Chromium, CDP screencast, DOM snapshot, `data-od-id`, `matchText` scripted steps, LLM JSON action loop | Done |
| Local neural voices: Kokoro-82M (Apache-2.0, ONNX) in 8 languages (en/es/fr/hi/it/ja/pt/zh with default voices + env overrides) and Serbian Piper fallback; persistent Kokoro worker, server-side `/api/tts` WAV + cache + sentence-streamed audio parts (`audio_part` / `audio_done`), speech-paced agent; browser fallback only with a matching language voice | Done |
| VAD tuning + push-to-talk: widget sensitivity levels (low/normal/high) with threshold scaling, hold-to-talk mode that submits on release and disables silence auto-stop while held, persisted preferences, E2E widget control test | Done |
| Voice tuning: per-demo pronunciation dictionary (TTS-only one-pass rewrite) applied to live/mapped calls, `/api/tts` flow param and promo videos; Whisper hotwords per demo + `STT_HOTWORDS` global prompt, widget sends flow key | Done |
| RVC / English cloning workflow: engine=rvc voice profiles upload .pth + optional .index, Kokoro base voice + pitch, RVC infer CLI conversion, cached WAV, replace/delete cleanup, API + Voices UI, test with fake RVC CLI | Done |
| Barge-in: visitor typing, tapping mic or sending a message interrupts the current spoken/thinking turn; server stops the agent at its next checkpoint and queues the new message | Done |
| Automatic voice barge-in + VAD: WebAudio RMS speech detection in the widget; speaking while the agent talks stops playback, sends `interrupt`, records the utterance and transcribes it | Done |
| Local Whisper STT: `POST /api/stt` proxies recorded audio to local whisper.cpp (`WHISPER_URL`, default `127.0.0.1:8087`), multilingual language hint, 8 MB limit; widget records via MediaRecorder and falls back to browser SpeechRecognition if unreachable | Done |
| Streaming LLM: OpenAI-compatible SSE in `chatStream`; partial `say` extraction (`extractPartialSay`), `assistant_delta` UI text, voice starts when the say field closes before the action finishes; non-stream fallback | Done |
| Voice profiles: `/api/voices` CRUD (Kokoro preset, Piper, ZipVoice zero-shot clone from reference audio + transcript), audio converted to 16 kHz mono WAV in `data/voices`, per-demo selection in editor, used by live calls, `/api/tts` and video export | Done |
| Streaming audio chunks: clause-aware TTS splitting (≤90 chars, splits on commas/dashes for long sentences) so the first audio part starts sooner | Done |
| STT turn-taking: interim partial Whisper transcripts every ~1.2 s shown as live captions, adaptive end-of-speech silence (700 ms after utterances >2.5 s, else 1050 ms), partial fallback if final request fails | Done |
| Key-free local AI conversation: llama.cpp OpenAI-compatible server (`localhost` needs no API key), Qwen2.5-3B/1.5B Q4 tested; `scripts/local-ai.sh` starts llama-server + Remona | Done |
| Authenticated screen recorder: action plan (`url` / `click text`) + optional cookies/storage state, JPEG screenshots, DOM text, hotspot extraction + auto screen linking; editor tab with per-screen title/caption + hotspot target editor; `POST /api/flows/:id/screens/record` | Done |
| Browser extension + bookmarklet for logged-in apps: capture current tab screenshot/DOM/hotspots, write-key import `POST /api/v1/demos/:demo/screens/import`, unpacked `extension/` and copyable bookmarklet in Screens tab | Done |
| UI drift detection: reopen saved screen URLs, compare hotspot labels, flag changed/unreachable screens and missing labels, persist `screenDrift` + Screens UI report/re-record hint | Done |
| Hotspot editor UX: drag to move + corner resize overlay, add/remove hotspots, label editing, multi-target checkboxes persisted via Save; mapped agent cycles multiple targets | Done |
| Open shadow DOM: recorder hotspot extraction, drift label scan, live agent snapshot and `matchText` resolution traverse shadow roots; E2E test clicks a shadow link | Done |
| Mapped hotspots runtime: overlaid clickable hotspots in the call; hotspot click switches to the target recorded screen; visitor clicks anywhere still advance | Done |
| Lead → CRM/email loop: recap + follow-up drafts on lead capture/session end, enriched webhook with retry, HubSpot contact + note upsert, Resend-compatible email send, delivery log in session modal | Done |
| Request-change flow: dashboard Requests view + `POST/GET/PATCH /api/change-requests` and `POST /api/flows/:id/change-requests`, optional webhook notification, open/done status | Done |
| Auth & teams: scrypt password hashing, `od_session` HttpOnly cookie sessions, first-run owner setup, owner/admin/member roles, member add/remove, seat limits; dashboard login screen; public demo/API key/MCP paths stay open | Done |
| Usage & billing: plan definitions (free/starter/pro/enterprise), monthly minute + seat limits, session creation blocked at limit, `/api/usage`, `/api/billing`, Stripe Checkout/Customer Portal/scoped webhook handlers, local plan switch without Stripe | Done |
| Postgres persistence: optional `DATABASE_URL` mirrors the JSON state into `opendemo_state` via `psql`, loaded before listen and written after every change | Done |
| Slack notifications (leads + change requests, test endpoint) and meet-ready tracked links (`POST /api/meetings`, `platform=meet|zoom|teams`) | Done (plus scheduled browser-bot auto-join with optional chat/audio/screen-share actions, see `docs/MEETING-BOT.md`) |
| Meeting host mode: `/meet/<key>` page with tracked join link (utm_source=meeting-host/utm_medium=platform), QR (`/api/qr`), Meet/Zoom/Teams guided steps, copy/Slack/email actions, Google Calendar link, `.ics` download, embedded live demo iframe; dashboard Links tab shortcut | Done |
| Multi-tenant isolation: `teamId` on flows/sessions/findings/links/API keys/change requests/voice profiles; scoped dashboard routes, API v1 and MCP; new-workspace signup (`REMONA_ALLOW_SIGNUP=on`), cross-team access tests | Done |
| Public endpoint rate limiting: per-IP in-memory fixed windows for session creation, STT, TTS and auth endpoints with 429 + Retry-After | Done |
| Multi-workspace accounts: memberships with per-workspace roles, workspace create/switch API + sidebar/Team UI, existing-account invites, active workspace on auth session | Done |
| Distributed rate-limit readiness: pluggable `RATE_LIMIT_BACKEND=postgres` with migration v2 `remona_rate_limits` table and atomic fixed-window upsert; shared across instances, automatic memory fallback, verified with two servers | Done |
| Postgres production schema: ordered migrations (`remona_migrations`), normalized `remona_*` tables + indexes mirrored on each save, legacy state row load, integration test via `TEST_DATABASE_URL` | Done |
| One-command local stack: `scripts/local-ai.sh` detects/starts llama.cpp + whisper.cpp + Remona, auto-runs `setup-tts.sh` when Kokoro/Piper models missing, configurable Whisper/LLM paths and ports; verified on alternate port with LLM+STT+TTS live | Done |
| Self-showcase: `scripts/showcase.mjs` + `/showcase` page generates a demo of bundled Acme from URL, runs a real voice call, captures lead/recap, exports promo + highlight videos, writes report/assets | Done |
| Monitoring: health uptime/memory/error counters, bounded server error capture via Fastify `onError`, staff `/api/errors` list/clear; graceful shutdown flushes Postgres | Done |
| Privacy/retention: staff GDPR export + delete by visitor email with session media cleanup, audit events, scheduled `REMONA_RETENTION_DAYS` sweep + manual `/api/retention/run` | Done |
| Password reset: public request via Resend (generic answer, no enumeration), one-time signed-out confirm with session invalidation, staff copyable reset links, TTL config, Forgot-password/reset UI | Done |
| SSO header hook: optional trusted reverse-proxy email/name headers, auto-provisioning new owner + workspace, cookie session; off unless configured | Done |
| Scheduled follow-ups: background runner for due drafts via Resend-compatible API, `sentAt` + CRM delivery log, cancel/manual run endpoints, session-modal cancel; delay/interval env | Done |
| Email engagement: open pixel, tracked click redirect, unsubscribe link; events on session, unsubscribe cancels follow-up and suppresses future sends | Done |
| Findings → auto-suggestions: LLM/template fix suggestions per open finding, source label in UI, one-click append to demo knowledge + mark handled | Done |
| A/B experiments: 50/50 session variant, variant B opening + CTA overrides in agent/widget, per-variant Insights metrics | Done |
| Session recordings: server-side MP4 (H.264) from screencast/latest frames at 5 fps + AAC voice track mixed from TTS parts at playback offsets; `/recordings/<id>.mp4`; recording status in session modal | Done |
| Deeper analytics: completion/lead rates, funnel, average screens, ratings distribution, recordings count, by day/demo/source tables in Insights/API | Done |
| Product video/ad export: 16:9 (1280×720) and 9:16 (720×1280) MP4 with H.264/AAC, local TTS voiceover, burned-in captions, branding + CTA end card, SRT captions; async job API + editor tab | Done |
| Video music + batch export + translated voiceover: procedural ffmpeg background music (none/soft/upbeat) mixed under voiceover; `/api/videos/batch` expands demos × templates × formats (max 24) with UI batch button; LLM caption translation in export language rendered with local TTS (en/sr) | Done |
| Brand kit on demos: `brandColor`, `brandAccent`, `brandTagline`, `brandLogo`, `videoTemplate` (clean/bold/minimal); applied to promo videos and highlights | Done |
| Remona rebrand: UI, docs, package metadata, default workspace/MCP/Slack/ICS naming; legacy `OPENDEMO_*` env aliases and `opendemo`/`cedric` embed messages remain accepted | Done |
| Signed media URLs: `/recordings/*` and `/videos/*` require expiring HMAC `exp`/`sig` query params; API responses sign recording/video/SRT URLs; secret from `REMONA_MEDIA_SECRET` or auto-generated per data dir | Done |
| Operations: `pnpm self-check` (environment + health), `pnpm backup` (DATA_DIR tar.gz with retention), `pnpm restore` | Done |
| Team onboarding/security: invite links (`/admin?invite=token`, `/api/team/invites`, `/api/auth/accept-invite`) with seat limits, password change with other-session invalidation, team-scoped audit log (`/api/audit` + Team UI) | Done |
| LLM reliability: `matchText` actions in Live/Mapped LLM mode, optional JSON object mode (`LLM_JSON_MODE`), retry on 429/5xx/network for chat, 5-minute in-process response cache keyed by exact messages (`LLM_CACHE=off` disables) | Done |
| Per-demo agent brain: auto / llm / scripted / hybrid (deterministic scripted clicks + LLM question-only answers; LLM action suggestions ignored), switchable in editor/API, covered for live + mapped agents | Done |
| API key scopes: `read` vs `write` enforced on API v1 mutating routes and MCP write tools; scope selectable in Developers | Done |
| Drop-off/attribution analytics: `by_page`, `dropoff` per step, `exit_screens` top list in insights API + Insights UI | Done |
| HubSpot follow-up task + deal: contact + note + task + deal with contact associations on lead capture | Done |
| Session highlight clips: auto-selected user→agent exchange from a recorded session (or manual start/duration), ffmpeg captions burn-in + brand/CTA drawtext, 16:9 and 9:16 H.264/AAC MP4, SRT, async job + session modal controls | Done |
| ZipVoice Serbian zero-shot cloning installed and tested locally (`$HOME/projekti/zipvoice`, Apache-2.0 ONNX int8, ~7 s for 4 s audio on CPU) | Installed; not yet wired into Remona TTS |
| RVC (Retrieval-based Voice Conversion) installed locally (`$HOME/projekti/rvc`, Python 3.12, CPU torch 2.4.1, hubert/rmvpe/pretrained v1+v2 assets, WebUI verified on 7865) | Installed; no target voice trained yet |
| Audio-reactive WebGL orb in lobby + call panel (fbm shader, real audio level through WebAudio analyser, listening ring, paused dim, CSS fallback) | Done |
| Cedric-style `/d/<slug-or-token>` page: lobby/start card, AI disclosure, language picker (33), orb, voice card, transcript, starters, mic pill, pause, mute, end, full screen, timer, click-in-product forwarding, cursor overlay, rating, CTA, lead form, qualifying questions | Done |
| Scripted-mode Q&A: keyword retrieval from knowledge + honest "not in the documentation" answer (also creates a finding) | Done |
| Embed `/embed.js`: button overlay / inline iframe mount, `data-uid/email/name/company`, `data-tag-*`, `data-forward`, `data-ask-email`, `window.remonaUser` (legacy `window.opendemoUser`), postMessage identify/start/phase (supports `remona`, `opendemo` and `cedric` keys) | Done |
| Tracking: URL params -> session visitor/source/page; `/l/<code>` named links with clicks; link stats in editor | Done |
| Session end: duration, completed, screens reached, summary, findings (unanswered questions), rating, visitor/lead sync | Done |
| Dashboard: Library with demo cards, Create-from-URL wizard, manual editor (basics, knowledge, flow/script, live sandbox, links, qualifying), Sessions with transcript modal + CSV/JSON export, Insights, Findings, Developers (API keys, API/MCP/embed docs) | Done |
| API v1: `/me`, `/demos` CRUD, `/demos/:demo/knowledge`, `/images`, `/demos/:demo/map`, `/sessions`, `/insights`, `/findings`, `/demos/:demo/links`; Bearer auth; limits validation | Done |
| MCP OAuth 2.0: discovery metadata, dynamic client registration, PKCE authorization with human Remona sign-in/consent, code→token exchange, refresh rotation, revocation, read/write scopes, `/mcp` accepts API keys or OAuth tokens | Done |
| MCP `/mcp` (Streamable HTTP JSON-RPC tools) + public `/.well-known/mcp-tools.json` | Done (15 tools) |
| Live sandbox settings: hide selectors, never/allow delete+logout, neverType/password/card blocking, starters, greeting, allow list | Done (partially enforced) |
| Arriva Live demo on `https://kolmex.com/arriva` with curated Serbian knowledge + 17-step scripted walkthrough | Done |
| Arriva Mapped demo from 10 recorded screens (`/d/arriva-mapped`), Serbian narration + Q&A | Done |
| Mapped mode: capture viewport screens for the top + main sections of a URL, MappedAgent replay (screen switching, visitor click advances, scripted and LLM narration, offline Q&A) | Done |

## Still missing vs Cedric (audited after parity pass)

Core demo execution is at parity with Supercedric's current docs (`/docs`, `/docs/api`, `/docs/mcp`, `/docs/embed`, `/docs/tracking`, `/docs/sandbox`). What is still missing or deliberately deferred:

### Deferred or external-credential work
- **Meeting bot** — scheduled browser auto-join is implemented (`docs/MEETING-BOT.md`): the bot fills the display name, clicks join and stays for the configured duration; dashboard Meetings view, scheduler and API are live. Optional engagement actions post a chat message, synthesize a TTS greeting into Chromium's fake microphone input and request screen sharing (`shareScreen`), with per-action `botActions` results. Remaining gaps: listening/transcription of meeting audio, robust platform-specific media/control adapters, and waiting rooms/SSO-gated meetings may require host admission or credentials.
- **Knowledge connectors** — implemented: GitHub, Notion, Zendesk Help Center, Confluence and GitBook/public docs sitemap import via dashboard, API v1 and MCP (`sync_knowledge_connector`). OAuth browser flows for provider authorization are not built; connectors use provider API tokens (or public endpoints) and never store credentials. See `docs/KNOWLEDGE-CONNECTORS.md`.
- **CRM connectors** — implemented: generic webhook, HubSpot (contact, note, task, deal), Pipedrive (person + deal), Salesforce (Lead), Intercom (lead contact), monday.com (board item), Slack notifications and email drafts; each delivery is recorded on the session. OAuth browser flows for CRM authorization are not built; connectors use provider tokens/API keys and never store credentials. See `docs/CRM-CONNECTORS.md`.
- **Slack / Microsoft Teams apps** — Slack incoming-webhook notifications exist; there is no installable Slack/Teams app, and no Teams webhook yet.
- **Google / Microsoft OIDC login** — implemented: `REMONA_OIDC_PROVIDER=google|microsoft` presets, `REMONA_OIDC_TENANT` for Microsoft tenants, or any provider via `REMONA_OIDC_ISSUER_URL`; signed id_token + JWKS verification, state/nonce, allowed domains, auto-provisioning and a sign-in button. Email one-time-code sign-in is not implemented.
- **Cloud voice** — optional ElevenLabs and OpenAI TTS providers are wired in (`TTS_CLOUD_PROVIDER` + keys) for higher quality and wider language coverage, including Serbian; local Kokoro-82M, Piper, ZipVoice and RVC remain the key-free default. Cedric's hosted ElevenLabs ConvAI quality still depends on the provider/key you configure.

### Hosted-SaaS hardening (not visible in a self-hosted demo)
- **Postgres as primary read/write store** — `opendemo_state` is the authoritative shared state row with a monotonic `revision`; saves are guarded by an expected-revision check and concurrent writes merge base/local/remote by collection key and field before retrying (unrelated entities and different fields both survive; same-field conflicts count in `postgresSync.conflicts`), startup loads the newest revision, and instance polling (`REMONA_PG_SYNC_INTERVAL_MS`) refreshes state without restart. Normalized `remona_*` tables are still a read-model mirror, not the read path, and same-field conflicts have no manual resolution UI yet (`docs/POSTGRES-PRIMARY.md`).
- **Object storage** — optional S3-compatible mirror + read-through for images, session recordings, promo/highlight videos, captions, cached TTS audio (`/audio/*`) and voice profile assets (`referenceAudio`/RVC model/index), with lazy bucket hydration of voice assets and cleanup on profile update/delete (SigV4, no SDK); local files remain the fast path. Multi-instance video rendering still needs the shared `DATA_DIR` used by external workers (`docs/JOB-QUEUE.md`).
- **Worker queue** — video/highlight renders now use a durable bounded queue with an optional external worker pool (`REMONA_VIDEO_WORKER=external` + `node dist/video-worker.js`): atomic lock-directory claims across processes, stale-run requeue, shared-state polling and persisted queue counts (`docs/JOB-QUEUE.md`). Browser sessions, TTS and recordings still run in the Node process.
- **Precise usage metering & Stripe usage billing** — demo minutes and LLM tokens each have independent workspace/period reported totals, delta-only Stripe `billing/meter_events` with idempotent identifiers, retry/error tracking, dashboard report buttons and optional scheduled reporting (`STRIPE_METER_EVENT_NAME`, `STRIPE_TOKEN_METER_EVENT_NAME`). Tokens use exact provider usage or estimates with per-source breakdown (`docs/TOKEN-METERING.md`, `docs/USAGE-METERING.md`). Seats sync to the Stripe subscription item quantity automatically on member changes and via `POST /api/billing/seats/sync`, with local plan quota checks and failure retention/retry (`docs/USAGE-METERING.md`). No currency cost is calculated because pricing lives in Stripe.
- **Ops** — health/metrics/error log/backup scripts exist; no tracing, alerting or multi-instance browser worker setup.
- **Sandbox preload** — `preload`, `menus` and `places` are stored; `enter`, `places`, `menus`, `confirm`, `ask`, `mail`, `hide`, `never`, `neverType` and `allow` are now enforced/used. `preload` is still not a persistent 5-minute warm browser pool.
- **Browser extension** — unpacked `extension/` and bookmarklet exist; no Chrome Web Store/Edge package.

### Tracking/analytics nuance
- Named links now carry their code through `/l/<code>` → `/d/...?remona_link=...` → session, so clicks are de-duplicated per visitor/IP per day (bots ignored) and sessions/minutes/stars are attributed per link. Remove keeps the old address live; rename keeps address and numbers. A legacy fallback attributes old sessions by `utm_source` name.
- Dashboard exposes page breakdown and drop-off in Insights; the API/MCP expose `by_page`. A dedicated per-demo "where it's used" CMS-style table is not built.
- Team/self-test sessions are excluded from insights; dashboard "Open" links add `?team=1` so they are flagged as team sessions.

### Small API/MCP parity notes
- `/mcp/dashboard` (human OAuth connector) is implemented with `whoami`, `list_demos`, `get_demo_usage`, `list_sessions`, `get_session`, `list_links`, `create_link`, `request_change`, `request_demo`, `list_people`, `add_person`; connected assistants can be disconnected from Developers.
- `/mcp` (API-key/OAuth tool endpoint) implements the full API tool set and OAuth 2.0 discovery/PKCE/refresh/revoke.
- Sample-organization mode for MCP users without a workspace is not implemented; a workspace is required.

## REA observations on Cedric (deep pass)

- `analyze_web_bundle` on `https://supercedric.com/d/acme-2` captured the two page scripts: `assets/orb.js` (WebGL orb shader, driven by audio averages and states `speaking`/`acting`/idle) and `assets/session.js` (session lifecycle).
- A live call started via the public page opens an **ElevenLabs Conversational AI** WebSocket: `wss://api.elevenlabs.io/v1/convai/conversation?agent_id=…&conversation_signature=…&source=js_sdk`, with `agent_output_audio_format: pcm_16000`, streaming `user_audio_chunk` frames and `agent_response_event` / `vad_score_event` messages. So Cedric's realistic voice is a paid cloud ElevenLabs ConvAI agent, not a browser voice. Remona cannot reproduce that exact voice without an ElevenLabs key; the local equivalents are Kokoro (English quality) and ZipVoice/RVC (voice cloning).
- `session.js` shows the public session lifecycle endpoints: `POST /api/public/session` (init), `/api/public/session/ready`, `/api/public/session/starters`, `/api/public/session/timing`, `/api/public/session/rating`, `/api/public/session/booked`, `/api/public/session/end`, plus `/api/public/demo/opened` and `/api/public/sandbox/ahead/…`. Our `/ws` protocol and `/api/d/:key` endpoints cover the same functional surface with a simpler design.
- The public call UI: dark glass page; product card 16:10 on the left; right panel with orb, presenter name/state, language, clock; voice card with transcript; bottom pill with type/send, mic, type-instead, pause, mute, end; starter chips; click-in-product; rating and CTA after the call. Remona implements these with its own WebGL orb shader (audio-reactive via AnalyserNode), transcript, mic pill and local WAV audio. The orb is original code inspired by the behaviour of Cedric's public `orb.js`; no Cedric assets/code were copied.
- **Call surfaces**: auto-joining Zoom/Google Meet/Teams calls is deferred; Slack/Teams apps are not built; browser extension folder/bookmarklet exists.
- **Connectors**: Notion/Confluence/Zendesk/GitHub/GitBook knowledge imports and Salesforce/HubSpot/Intercom/Pipedrive/monday exports. Knowledge URL ingestion and HubSpot/webhook/Slack paths are implemented; provider connectors are not.
- **Tenancy edge**: users can switch workspaces; JSON state is authoritative and mirrors normalized `remona_*` tables via migrations (no normalized read path yet). Rate limits can be shared via Postgres (`RATE_LIMIT_BACKEND=postgres`) or stay per-process memory.
- **Meeting bot**: Meeting host mode, Slack notifications and meet-ready links exist, and a browser bot can auto-join scheduled meeting URLs, stay as a named participant, post a chat message, speak a TTS greeting through the fake microphone and request screen sharing; listening/transcription and reliable platform-specific media adapters remain to be added.
- **MCP OAuth**: implemented as OAuth 2.0 authorization-code + PKCE for MCP clients (dynamic registration, branded consent page with Remona login, read/write scopes, refresh, revoke, discovery metadata); `/mcp` accepts API keys or OAuth tokens. `/mcp/dashboard` now exposes the human dashboard toolset; connected assistants are listed and revocable in Developers.
- **Request change / request demo / add person / email flows**: dashboard Requests, change-request webhook/email notifications and invite emails (when Resend is configured) exist; `/mcp/dashboard` exposes `request_change`, `request_demo` and `add_person`.
- **Sandbox**: `confirm`, `ask`, `mail`, `enter`, `places`, `menus`, `hide`, `never`, `delete/logout`, `neverType`, `allow`, `starters`, `greeting` are active; per-visitor throwaway sandbox leases (`sandbox.perVisitor`, allocate/release API, `?remona_sandbox=` fallback) are implemented; `preload` remains a future warm-pool optimization.
- **Offline / private appliance**: `REMONA_OFFLINE=on` disables cloud LLM/TTS/OIDC/CRM/email/billing and keeps the local model stack; appliance bundle, checker, systemd unit and docs are included. This is a self-hosted Remona differentiator; cloud quality/connectors remain optional when offline is off.
- **Usage analytics**: per-page breakdown/drop-off are in Insights and API/MCP; per-link clicks/sessions/minutes/stars are server-computed and shown in the dashboard.
- **Public gallery / fork**: active demos can be opted into the public `/gallery` and forked by other teams into paused, unlisted drafts (dashboard, API v1 and MCP `fork_demo`). This is a Remona differentiator; the gallery is opt-in per demo and paused/archived demos disappear from it.
- **Agency / white-label portal**: workspace-level brand name, logo, colors, support email, `hidePoweredBy` and public `/portal/<slug>`; branding is applied to the portal, demo widget, embed launcher and dashboard sidebar. This is a Remona differentiator for agencies; the workspace's demos, sessions and billing remain isolated.
- **Billing/limits/permissions**: multi-tenant isolation, roles, scopes, plan quotas and Stripe hooks exist; local media storage and JSON-primary persistence remain SaaS hardening items.

## Design / UX references (observed)

- Public demo page is dark glass: product card left 16:10, conversation panel right, round controls under both; top bar with brand, language, timer, full screen.
- Dashboard is light: left sidebar (Library, Team, Plugins, Request a demo), demo cards with Live/Mapped badges, sessions and insights; demo editor panels for knowledge, links, sandbox.
- Remona uses its own name, orange orb and layout; no Cedric assets, copy or code were copied.
