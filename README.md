# Remona

[![CI](https://github.com/jonkos/remona/actions/workflows/ci.yml/badge.svg)](https://github.com/jonkos/remona/actions/workflows/ci.yml)
[![Website](https://img.shields.io/badge/website-getremona.com-111827)](https://getremona.com)
[![Live demo](https://img.shields.io/badge/live%20demo-acme--demo-7c3aed)](https://app.getremona.com/d/acme-demo)
[![License: AGPL-3.0-or-later](https://img.shields.io/badge/license-AGPL--3.0--or--later-blue)](LICENSE)
[![SDK & embed: MIT](https://img.shields.io/badge/SDK%20%26%20embed-MIT-green)](sdk/LICENSE)

**Remona is the open-source AI demo engineer: every prospect gets a live, voiced demo of your product — and your team gets the transcript, lead and next step.**

It opens your real product in a browser, walks the visitor through the workflow, answers questions from your approved docs, captures the lead and routes the handoff to your CRM. Run it **Live** (real product in a sandbox account) or **Mapped** (recorded screens); self-host with your own model and voices, or use the hosted product at **[getremona.com](https://getremona.com)**.

**Try it now:** [Live Acme demo](https://app.getremona.com/d/acme-demo) · [Website](https://getremona.com) · [Docs](https://getremona.com/docs) · [Pricing](https://getremona.com/pricing) · [Request a demo](https://getremona.com/claim) · [Self-host](#quick-start)

A functional alternative to [Cedric / Supercedric](https://supercedric.com) built from its public product model; see [docs/CEDRIC-PARITY.md](docs/CEDRIC-PARITY.md) for the feature matrix and remaining gaps.

## What works today

- **Create a demo from a URL** (`/admin` → Create a demo from a URL): Remona opens the product in a real browser, reads the page(s), builds a scripted walkthrough and product knowledge. With `LLM_API_KEY` set, the LLM writes the flow and runs a live conversation; without a key the generated flow still works and answers from a simple knowledge retrieval fallback.
- **JavaScript & React SDK**: `/sdk/remona.js` (UMD `window.Remona`), `/sdk/remona.d.ts` TypeScript types and `/sdk/react/RemonaDemo.tsx` typed React wrapper; inline mount or floating launcher with `open/close/start/identify/reload/destroy` and `open/close/ready/phase/start/end/lead/rating/handoff/message` events. The demo widget posts lead/rating/handoff events and `embed.js` forwards them as DOM CustomEvents; see `docs/SDK.md` and `/sdk/README.md`.
- **Analytics export, funnel cohorts & scheduled reports**: server-side CSV/JSON session export at `/api/sessions/export` and `/api/v1/sessions/export` (filters: demo, status, q, from/to, source, sort; optional transcripts), `/api/analytics/funnels` cohort funnels (week, month, source, variant, branch) shown in Insights, and scheduled email/webhook reports with `REMONA_REPORT_INTERVAL_MS`, `/api/reports/schedule` + `/api/reports/send` and an Insights **Scheduled reports** card; see `docs/ANALYTICS-EXPORT.md`.
- **Golden question evals**: deterministic per-demo quality assertions (`goldenQuestions`: `expected`, `mustInclude`, `mustNotInclude`) scored against approved-knowledge retrieval; editable in the demo editor with **Run evals**, exposed at `/api/flows/:id/evals(/run)` and `/api/v1/demos/:demo/evals`, included as the `golden_questions` Demo CI check with health deduction, and runnable via `pnpm eval:golden`; see `docs/EVALS.md`.
- **Demo → Help Center / Docs**: generate shareable help articles, onboarding guides and FAQs from a demo's screens, step script, approved knowledge, golden questions and recent session transcripts. Publish at `/help/:slug` or embed with `?embed=1` and an iframe snippet; manage from **Editor → Flow & script → Help center / Docs** or `/api/flows/:id/help-docs*` and `/api/v1/demos/:demo/help-docs*`. See `docs/HELP-CENTER.md`.
- **Self-healing demos**: deep synthetic checks detect broken mapped screens/hotspots and visual drift, apply safe config autofixes, re-record changed screens, capture healthy snapshots, roll back when repair fails, and alert a webhook/Slack. Schedule enabled demos with `REMONA_SELF_HEAL_INTERVAL_MS`, configure in **Editor → Screens & hotspots → Self-healing demo**, and use `/api/flows/:id/self-heal` (`/run`, `/snapshot`, `/rollback`) plus `/api/v1/demos/:demo/self-heal*`; see `docs/SELF-HEAL.md`.
- **AI Buyer Panel**: five synthetic B2B buyer personas (skeptic, CFO, technical evaluator, end user, internal champion) interview each demo with LLM-generated or deterministic questions, score answer quality and persuasion, surface knowledge gaps, and generate regression + gap golden questions you can apply in the editor. Exposed at `/api/flows/:id/buyer-panel`, `/api/flows/:id/buyer-panel/runs`, `/api/flows/:id/buyer-panel/apply` and `/api/v1/demos/:demo/buyer-panel*`; see `docs/BUYER-PANEL.md`.
- **Billing & usage depth**: `/api/billing` now returns minute/seat `limits` with 80%/over `warnings` and an `estimate` (plan price, included/over minutes, seats, renewal); usage export at `/api/billing/usage/export` (CSV/JSON) and `/api/v1/usage/export`, plus Stripe invoice listing at `/api/billing/invoices` and a Billing page with warning banners, progress bars, exports and an invoices table; see `docs/BILLING-USAGE.md`.
- **English-primary UI**: Admin, meeting-host and widget copy is English-first, with optional demo/voice languages preserved; `tests/english-primary.test.mjs` guards against leftover non-English UI copy.
- **Security hardening**: baseline security headers/CSP, HTTPS HSTS, lead-capture/auth rate limits, tracked-file secret scanning in CI (`pnpm security:secrets`), `SECURITY.md` and `docs/SECURITY-AUDIT.md`.
- **Cedric-style live demo page** (`/d/<slug-or-token>`): start card with AI disclosure, language picker (33 languages), orb + voice card, transcript, starters, mic pill (type, send, mic, pause, mute, end), timer, full screen, click-in-product forwarding, cursor overlay, rating, CTA and lead form.
- **Two ways to show a product**: `live` (real URL in a sandbox account) and `mapped` (recorded screens). Both work: the wizard has a "Mapped: snimi ekrane" checkbox; Remona records viewport screens for the top + main sections, creates a screen-based flow, and the agent replays them without touching the live product (visitor clicks advance to the next screen).
- **Dashboard** (`/admin` or `/dashboard`): Library, create-from-URL wizard, manual editor (basics, knowledge, flow/script, live sandbox, screens & hotspots, links, qualifying), Sessions with transcript + CSV/JSON export + recap/follow-up drafts, Insights, Findings, Requests, Developers (API keys, embed, MCP).
- **Recorder for logged-in apps**: in the editor's *Screens & hotspots* tab, describe a small plan (`url ...` / `click Button text`) and optionally paste cookies for a logged-in session. Remona opens Chromium, records each screen, extracts clickable hotspots, links them to the recorded screens, and builds a Mapped demo. Hotspots are editable in the dashboard and clickable in the live call; clicking one switches the mapped screen.
- **Open shadow DOM support**: the live agent's DOM snapshot, `matchText` click/type resolution and mapped-recorder hotspot extraction all traverse open shadow roots (e.g. web-component buttons/links). Existing light-DOM pages behave the same; closed shadow roots and cross-origin iframes remain outside browser script access.
- **Hotspot editor**: screens in the Screens tab show an interactive overlay — drag a hotspot to move it, drag its corner handle to resize, add/remove hotspots, edit labels, and tick one or more target screens (multi-target hotspots cycle through their targets when clicked in a mapped call). Coordinates stay normalized 0..1 and are bounded inside the screenshot.
- **Editor split preview + autosave/undo**: the dashboard editor has a sticky live preview (headline, opening line, branding, CTA, language, screens, knowledge size, URL/slug) that updates with unsaved form changes; existing demos autosave drafts 1.2s after edits and show saved/dirty/error status; Undo/Redo buttons and `Ctrl/Cmd+Z` / `Ctrl/Cmd+Shift+Z` (plus `Ctrl/Cmd+S` save) track form history; the preview can be hidden on smaller screens. See `docs/EDITOR-UX.md`.
- **Command palette + table filters**: `⌘K` / `Ctrl+K` (or **Jump to…** in the sidebar) opens a command palette to jump to any dashboard view, create from URL, open the manual builder or edit any demo; Library has search + status + mode filters, Sessions has search + demo + status filters and newest/longest/rating sort, Findings has search, and empty states explain how to clear filters. See `docs/ADMIN-UX.md`.
- **Accessibility**: site and dashboard expose **Skip to content** links (`#main-content`, `#dash-main`), `<main>` landmarks and labelled navigation; global `:focus-visible` rings cover links, buttons and form controls (with lime rings on dark surfaces); muted text tokens/placeholders were darkened to meet WCAG AA contrast; `prefers-reduced-motion` disables animations, transitions and smooth scrolling. See `docs/ACCESSIBILITY.md`.
- **Multi-channel share kit**: each demo has a ready-to-paste kit at `GET /api/flows/:id/share-kit` and in **Library → Embed**: website button script, inline embed, email signature HTML, Slack message, Microsoft Teams message, WhatsApp/chat text, SMS text, direct link and QR code (with per-channel `utm_source`/`utm_medium`/`utm_campaign` links); see `docs/SHARE-KIT.md`.
- **Branching / task-based demos**: `branches` on a demo define selectable paths/tasks shown on the start screen; each branch can override `opening`, `steps`, mapped `screenId` or live `url`, and `task` is stored on the session (`branch`, `branchLabel`, `task`). Widget lobby shows branch cards (`radiogroup`), the chosen branch is sent with the start event, and mapped/live agents use the branch script/opening/screen. Edited in **Editor → Flow & script → Branching paths / tasks (JSON)** and shown in the session drawer; see `docs/BRANCHING-DEMOS.md`.
- **Browser extension / bookmarklet + drift check**: capture screens from a real logged-in browser tab without sharing cookies. Load the unpacked extension from `extension/` (Chrome/Edge → Developer mode → Load unpacked), create a write API key in Developers, and click **Capture current tab**; or paste a write API key in the editor's Screens tab and copy the generated bookmarklet. Both upload the visible screenshot, page title/text and normalized hotspots to `POST /api/v1/demos/:demo/screens/import` (Mapped screen appended). The Screens tab also has **Check UI drift**: it reopens saved screen URLs, compares hotspot labels with the live page, flags changed/unreachable screens with missing labels, and persists the report on the flow (re-record suggestion).
- **Key-free local AI**: `scripts/local-ai.sh` starts a local `llama.cpp` OpenAI-compatible server (Qwen2.5-3B or 1.5B GGUF) and Remona; a localhost `LLM_BASE_URL` needs no API key. LLM output is streamed (SSE): the agent shows the partial `say` text as it arrives and starts the voice reply as soon as the say field is complete, before the action JSON finishes. English voice replies stream sentence by sentence through the persistent Kokoro worker, and a new visitor message/tapping the mic interrupts the current turn (barge-in).
- **Local Whisper STT + automatic voice barge-in**: the demo widget records microphone utterances with `getUserMedia`/`MediaRecorder`, detects speech with a WebAudio VAD, transcribes server-side through the local `whisper.cpp` server (`POST /api/stt`, default `WHISPER_URL=http://127.0.0.1:8087`), and falls back to browser `SpeechRecognition` when Whisper is not reachable. While the agent is speaking, detected speech automatically stops playback and interrupts the current turn; the captured utterance is then transcribed and sent as the visitor's message. While the visitor is still speaking, partial Whisper transcripts appear as live captions every ~1.2 s, and the end-of-speech pause adapts (shorter after longer utterances). Audio replies are split into clause-sized chunks (≤90 chars) so the first audio part starts sooner.
- **A/B experiments with auto-winner**: enable per-demo A/B split in the Basics editor; variant B can override the opening line and CTA label/URL. New sessions are assigned 50/50 (`POST /api/d/:key/sessions` also accepts `variant: "A" | "B"` for previews). Optional `autoWinner` picks the winner by completion or lead rate once each variant has enough sessions and a minimum lift, locks it, and routes new sessions to it; evaluate/reset from Insights or `/api/flows/:id/ab/evaluate` and `/reset`. See `docs/AB-AND-FUNNELS.md`.
- **Conversion funnels**: dashboard insights include ordered funnel stages (started → engaged → completed → email → ready) with stage rates, conversion from previous, drop-off, plus funnels by variant and by source; shown as a funnel card in Insights and returned by `/api/dashboard/insights` / `/api/v1/insights`.
- **Lead → CRM / email loop**: on lead capture Remona saves a recap email + a follow-up draft, forwards the enriched lead payload (transcript, recap, answers, flow) to `LEAD_WEBHOOK_URL` with one retry, and upserts a contact + note + follow-up task + deal (associated to the contact) in HubSpot when `HUBSPOT_ACCESS_TOKEN` is set. Recaps/follow-ups can be sent through a Resend-compatible API; drafts and CRM delivery status are visible in the session modal.
- **Change / demo requests**: dashboard *Requests* (and `POST /api/flows/:id/change-requests`) stores requests, optionally notifies `CHANGE_WEBHOOK_URL`, and tracks open/done status.
- **Meeting host mode (`/meet/<slug-or-token>`)**: host-ready page for Google Meet / Zoom / Teams. It shows a tracked join link (`utm_source=meeting-host`), QR code (`/api/qr`), platform-specific instructions, copy/Slack/email invite actions, Google Calendar + `.ics` download (`/api/d/<key>/calendar.ics?platform=...`), and an embedded live demo iframe so the host can share one tab. The dashboard Links tab has a shortcut to it.
- **Session recordings**: each live or mapped call is recorded server-side into an MP4 (screencast frames at 5 fps, H.264) with a voice track mixed from the TTS parts at their playback offsets (AAC), served at `/recordings/<id>.mp4` and playable in the session modal. Requires `ffmpeg`; if it fails, the session still works and the recording status shows the error. Recording and video URLs returned by the API are **signed and expiring** (`REMONA_MEDIA_SECRET`, auto-generated when unset; 6 h TTL); direct unsigned access returns 403.
- **Deeper analytics**: `/api/dashboard/insights` and the Insights view include completion/lead rates, funnel, average screens, ratings distribution, recordings count, sessions by day, by demo, by source/page, drop-off by step and top exit screens.
- **Product video / ad export**: the editor's *Video / ad* tab renders a short promo from the demo's screens and script with local TTS voiceover, burned-in captions, branding and a CTA end card. Outputs H.264/AAC MP4 in 16:9 (1280×720) and 9:16 (720×1280), plus an SRT captions file. Export jobs are asynchronous (`POST /api/flows/:id/video`, poll `/api/video-jobs/:id`). Optional procedural **background music** (`videoMusic`/`video_music`: `none`, `soft`, `upbeat`) is synthesized with ffmpeg and mixed under the voiceover. **Translated voiceovers**: set `videoLanguage`/`video_language` or pass `language` on export — when it differs from the demo language, the configured LLM translates each caption and the target language's local TTS (en/sr) voices it; burned captions and SRT use the translation. **Batch export**: `POST /api/videos/batch` (`{ flowIds?, formats?, templates?, music? }`) starts one job per demo × template (up to 24); the Video tab has a one-click batch for clean + bold + minimal.
- **Brand kit**: demos carry `brandColor`, `brandAccent`, `brandTagline`, optional `brandLogo` (`/images/...` or URL) and `videoTemplate` (`clean`, `bold`, `minimal`), editable in Basics; applied to promo videos and highlight overlays.
- **Session highlight clips**: the session modal can turn a finished recording into a short clip (`POST /api/sessions/:id/highlight`). It auto-picks a user→agent exchange (or accepts `startSeconds`/`durationSeconds`), burns in captions and brand/CTA overlays, and exports 16:9 + 9:16 MP4 plus SRT. Jobs reuse `/api/video-jobs/:id`.
- **Embed** (`/embed.js`): one script tag as a button overlay or inline (`data-mount`), with `data-uid`, `data-email`, `data-name`, `data-company`, `data-tag-NAME`, `data-forward`, `data-ask-email`, `window.remonaUser` (legacy `window.opendemoUser` accepted), and postMessage `identify` / `start` / `phase` (accepts `remona`, `opendemo` and `cedric` keys).
- **Tracking**: URL params (`uid`, `email`, `name`, `company`, `utm_*`, custom tags, `page`), named `/l/<code>` links that carry their link code into the session; clicks are de-duplicated per visitor/IP per day (bots ignored) and sessions/minutes/stars are attributed per link. Rename keeps the address and numbers; removing a link keeps old addresses live.
- **API v1** (Bearer key): demos CRUD, knowledge text/public URLs, images, live map, sessions, insights, findings, links.
- **Personalized demo links**: per-lead links with `name`, `company`, `plan`, `goal` and `email`; placeholders in opening/headline/CTA or an automatic short personalized intro, stored lead context on the session and buyer context in the LLM prompt. API `/api/v1/demos/:demo/personalize`, dashboard Links & share panel and MCP `personalize_demo`.
- **Demo CI / demo-as-code**: `pnpm demo:check` CLI, `POST /api/v1/demos/:demo/check` and MCP `check_demo` validate config, knowledge, links, steps, screens, hotspots and optionally deep screen drift/live reachability. Deep mapped checks also compare a downscaled current screenshot with the saved screen image (ffmpeg) and report visual drift percentage; see `docs/DEMO-CI.md` for a GitHub Actions example.
- **OIDC dashboard login**: optional Google/Microsoft/Keycloak/Auth0 SSO via discovery, signed id_token verification (JWKS), state/nonce checks, allowed email domains and auto-provisioning; one-line presets `REMONA_OIDC_PROVIDER=google|microsoft` (with `REMONA_OIDC_TENANT` for Microsoft), or any provider via `REMONA_OIDC_ISSUER_URL` + client id, and the button on the sign-in page. Tested with a local signed mock provider in `tests/oidc.test.mjs` and preset config in `tests/oidc-presets.test.mjs`.
- **Voice identity + consent**: cloned voices (ZipVoice/RVC) require recorded consent (`consent: true` + `consentConfirmedBy`), store who confirmed and when, can be revoked (`POST /api/voices/:id/consent/revoke`), are blocked from TTS after revocation and show consent state in Voices; see `docs/VOICE-CONSENT.md`.
- **Localization Studio**: one demo becomes multiple language variants with translated script/screens, TTS preview, SRT captions, localized UI screenshots (translated overlay with hotspots preserved), RTL direction and localized share links. Runtime `/api/d/:key?lang=xx`, `/l/<code>` links and WebSocket sessions all resolve the variant; edited from **Editor → Localization** with `/api/flows/:id/localizations*` endpoints; see `docs/LOCALIZATION-STUDIO.md`.
- **Voice Studio / brand voice**: upload a 30–60 s reference sample or choose a built-in voice, see measured sample length/quality, prepare reusable brand voice presets with a pronunciation dictionary (e.g. product-name pronunciation), tone and multilingual variants, preview any variant through local Kokoro/Piper/ZipVoice/RVC, and apply a preset to a demo in one click. Managed under **Dashboard → Voice Studio** with `/api/brand-voices` CRUD, preview and apply endpoints; see `docs/VOICE-STUDIO.md`.
- **Auto-redaction & consent vault**: workspace-level PII redaction (email, phone, card, SSN, IP, IBAN) for transcripts/answers/summaries at session end and visual blur of PII in new screen recordings/mapped screen captures; visitor recording consent checkbox in the widget when required (recording skipped without consent); consent vault records statement/version, IP/UA, session/demo, token and SHA-256 proof hash with verify/revoke/export; subject export/delete now includes consent records and retention prunes them; see `docs/PRIVACY-VAULT.md`.
- **Revenue attribution**: deals (`open`/`won`/`lost`, amount, currency) can be recorded against a session or visitor; the API rolls up pipeline and won revenue by demo, source, page and named link (`GET /api/v1/attribution`), shown in Insights; see `docs/REVENUE-ATTRIBUTION.md`. MCP tools: `list_deals`, `create_deal`, `update_deal`, `get_attribution`.
- **Demo learning plan**: `GET /api/learning/plan`, `GET /api/v1/learning`, `GET /api/v1/demos/:demo/learning` and MCP `get_learning_plan` turn recent sessions and open findings into a reviewable plan: knowledge additions, script suggestions, opening and A/B advice; shown in Insights.
- **Lead intelligence**: session summaries include a transparent 0–100 lead score, intent (`cold`/`warm`/`hot`), signals and a next-best action; shown in the session drawer.
- **Live human handoff**: `POST /api/sessions/:id/handoff` records the request, adds a system transcript line, notifies Slack when configured and is available as a “Talk to a human” button in the call panel.
- **MCP builder**: `generate_demo`, `personalize_demo`, `check_demo` and `fork_demo` are available as MCP tools, so an assistant can create, check, tailor and fork demos.
- **MCP-native demo agent**: `start_demo_conversation`, `send_demo_message`, `get_demo_conversation` and `end_demo_conversation` run a real text demo conversation from an AI assistant (scripted, LLM or hybrid), capture leads and save the session with transcript, summary and recap; `embed_demo` returns the hosted URL, script/iframe snippets and the MCP App resource `ui://remona/demo-app` (`text/html;profile=mcp-app`) so supporting hosts render the interactive demo; see `docs/MCP-AGENT.md`.
- **Public gallery + fork + templates**: tick **List this demo in the public gallery** in the editor (or send `listed: true`) and an active demo appears at `/gallery` with its live link and preview. Any signed-in team can fork a demo from the Library (or `POST /api/flows/:id/fork`, `POST /api/v1/demos/:demo/fork`, MCP `fork_demo`) into a paused, unlisted draft copy. Library also shows **Start from a template** cards from the public gallery (`POST /api/flows/from-template/:slug`, `/admin?template=<slug>`), and the site hero has a **Try live** button that embeds the demo in the browser frame; see `docs/GALLERY.md`.
- **Marketplace trust and private catalogs**: verified authors prove website ownership with a DNS TXT record (`_remona-author.<domain>`), public template cards show a verified author badge and star rating, and visitors can review templates from the library or API (one review per email per template, self-reviews blocked, moderation hide/delete, per-IP rate limit). Staff curate **featured collections** shown in the gallery and as filters in Library, and each workspace can mark demos **List in private team catalog** to share installable private forks with its own admins. See `docs/MARKETPLACE-TRUST.md`.
- **Realtime operations**: the **Operations** dashboard polls `GET /api/ops/overview` (and `/api/v1/ops/overview`) for active sessions with visitor, stage, elapsed time, lead score and latest message; conversion-drop alerts compare ended sessions in the recent window with the previous baseline window per demo; and a queue dashboard lists video jobs, email drafts and CRM deliveries with one-click retry. Alerts are configurable with `windowHours`, `baselineHours`, `minSessions` and `dropThreshold`. Retry endpoints are `POST /api/ops/queue/video/:id/retry`, `POST /api/ops/queue/email/:sessionId/:kind/retry` and `POST /api/ops/queue/crm/:sessionId/retry` (with `/api/v1/ops/...` equivalents for API keys). See `docs/REALTIME-OPS.md`.
- **Agency / white-label portal**: each workspace can set a brand name, logo, primary/accent colors, support email and portal slug from **Team → Agency / white-label portal**. The public `/portal/<slug>` lists only that workspace's active listed demos, and the branding flows into the demo widget, embed launcher and dashboard sidebar; “Powered by Remona” can be hidden. See `docs/AGENCY-WHITELABEL.md`.
- **Per-visitor sandbox leases**: enable **Throwaway sandbox per visitor** in Live sandbox; each live session gets a random `sb_…` key, optionally calls an external allocate API for a fresh product sandbox URL, opens it in the agent browser and releases it when the call ends. Without an allocator, Remona opens the target with `?remona_sandbox=<key>`. Lease status/errors are stored on the session (`sandbox_lease`); see `docs/SANDBOX-LEASES.md`.
- **Offline / private appliance**: `REMONA_OFFLINE=on` blocks cloud LLM (except loopback), cloud TTS, external OIDC, webhooks/CRM, Slack, email and Stripe so the local stack (llama.cpp, Whisper, Kokoro/Piper, Chromium) runs without outbound services. `scripts/appliance-bundle.sh` builds a self-contained tarball, `scripts/appliance-check.sh` verifies it, and `deploy/remona.service` + `deploy/remona.env.example` provide the systemd unit; see `docs/OFFLINE-APPLIANCE.md`.
- **Knowledge connectors**: import approved docs into a demo from GitHub (repo path, Markdown/MDX/HTML/text), Notion (integration token + page ids/search), Zendesk Help Center, Confluence (space) or GitBook/public docs sitemap. Dashboard Knowledge tab, `POST /api/flows/:id/knowledge/connectors`, v1 `POST /api/v1/demos/:demo/knowledge/connectors` and MCP `sync_knowledge_connector`; credentials are never stored and sync history is saved on the flow; see `docs/KNOWLEDGE-CONNECTORS.md`.
- **CRM connectors**: on lead capture Remona can push to generic webhook, HubSpot, **Pipedrive** (person + deal), **Salesforce** (Lead), **Intercom** (lead contact) and **monday.com** (board item), alongside Slack and email drafts; each delivery is recorded on the session. Configure via env vars, `GET /api/health` shows configured providers, and `REMONA_OFFLINE=on` clears them all; see `docs/CRM-CONNECTORS.md`.
- **Bidirectional CRM sync, lead routing & alerts**: workspaces define ordered routing rules (demo, source, score, email domain, plan, branch) with default assignee; hot/routed leads alert Slack or a webhook; `POST /api/sessions/:id/crm/refresh` pulls contact/deal context back into the session, and deal stage/amount changes push to HubSpot/Pipedrive. Edited in **Dashboard → Developers → Lead routing & alerts**; see `docs/CRM-ROUTING.md`.
- **Warm handoff copilot**: when a visitor asks for a person, Remona builds an AI brief (LLM or deterministic rules), transcript excerpt, suggested replies, next weekday slots and booking/meeting links, then delivers the package to Slack, Microsoft Teams and/or a generic webhook. The session drawer shows the brief, copyable replies, delivery log and Resend/Mark resolved actions; the widget can show a Book a time link. Configure in **Dashboard → Developers → Warm handoff copilot**; see `docs/WARM-HANDOFF.md`.
- **CRM-triggered personalized demo links**: a per-workspace CRM webhook (`POST /api/crm/events`, authenticated with a rotatable hashed secret) turns lead and deal events into private, signed, expiring demo links. Buyer context is stored server-side (never in the URL), repeated events update the same link, optional personalized walkthrough videos are queued, and `POST /api/links/:id/revoke` cuts access immediately. Configure in **Dashboard → Developers → CRM-triggered demo links**; see `docs/CRM-DEMO-LINKS.md`.
- **Demo health score & self-healing CI**: every Demo CI report includes a 0–100 health score/grade and safe autofix suggestions; `--fix`, `POST /api/flows/:id/autofix` and `POST /api/v1/demos/:demo/autofix` repair openings, live guardrails, hotspot bounds/targets, invalid links and call limits. Library shows per-demo health and a **Health & fixes** dialog; `GET /api/demos/health` and MCP `autofix_demo` expose the same; see `docs/DEMO-CI.md`.
- **Durable video job queue + external workers**: promo and highlight renders are persisted under `DATA_DIR/videos/`, capped by `REMONA_VIDEO_CONCURRENCY` (default 2); all headless Chromium launches share a `REMONA_BROWSER_CONCURRENCY` cap (default 2, see `docs/JOB-QUEUE.md`), requeued after a server restart, and tracked with `attempts`/`startedAt`/`finishedAt`. `REMONA_VIDEO_WORKER=external` makes the web process only enqueue; run one or more `pnpm video:worker` processes against the same `DATA_DIR`/`DATABASE_URL` and they claim jobs via atomic lock directories (`--once` processes one job). `GET /api/health` and `GET /api/queue` expose `{ concurrency, active, queued, scheduled, mode }`; see `docs/JOB-QUEUE.md`.
- **Precise usage metering**: `GET /api/billing` tracks current, reported and pending billable minutes per workspace/billing period; `POST /api/billing/usage/report` sends only the new delta to Stripe as an idempotent `billing/meter_events` event and records errors/retries; optional `REMONA_USAGE_REPORT_INTERVAL_MS` scheduler. **Seat metering** syncs the active member count to the Stripe subscription item quantity on member add/remove/invite accept (or `POST /api/billing/seats/sync`), with error retention/retry and `REMONA_SEAT_SYNC=off` to disable. Dashboard **Billing & usage** shows minute, token and seat meter states; see `docs/USAGE-METERING.md`.
- **LLM token usage metering**: every LLM call with a workspace context records prompt/completion/total tokens (provider `usage` when reported, character-based estimate otherwise) in the current monthly ledger, broken down by source (`live_agent`, `mapped_agent`, `generate_demo`, `findings_suggestion`, `video_translation`). `GET /api/usage` and `/api/billing` expose `usage.tokens` + `usage.tokenSources`; dashboard Billing shows an **LLM token usage** card, and pending tokens can be reported to a separate Stripe meter (`POST /api/billing/tokens/report`, `STRIPE_TOKEN_METER_EVENT_NAME`, default `remona_llm_tokens`); see `docs/TOKEN-METERING.md`.
- **Postgres shared primary state + conflict merge**: with `DATABASE_URL`, `opendemo_state` is the authoritative shared state row with a monotonic `revision`; every save is guarded by an expected-revision check (`SELECT ... FOR UPDATE`), and a concurrent write triggers a three-way merge by collection key/field followed by a retry, so unrelated entities and different fields of the same entity are preserved (same-field conflicts count in `postgresSync.conflicts`). Startup loads the newest revision, `REMONA_PG_SYNC_INTERVAL_MS` (default 5s) polls for newer revisions from other instances and reloads without restart. `GET /api/health` reports `postgresSync: { intervalMs, revision, writes, merges, conflicts }`; `TEST_DATABASE_URL=... pnpm test:postgres` verifies two live instances including concurrent writes; see `docs/POSTGRES-PRIMARY.md`.
- **Meeting bot auto-join**: schedule a browser bot from **Dashboard → Meetings** (`POST /api/meetings/schedule`) for Google Meet, Zoom, Teams or any web meeting; it fills the display name, clicks join, stays for the configured duration and records scheduled/joining/joined/ended/failed/cancelled states. Optional engagement actions after joining: post a **chat message**, speak a **TTS greeting** through Chromium's fake microphone input (`speakText`), and request **screen sharing** (`shareScreen`); per-action results are stored in `botActions`. It still does not listen/transcribe meeting audio, and media injection is best effort per platform; see `docs/MEETING-BOT.md`.
- **S3/R2 object storage**: optional S3-compatible mirror for uploaded images, session recordings, promo/highlight videos, SRT captions, cached TTS audio and voice profile assets using SigV4 (no SDK). Signed media routes (including `/audio/:name`) serve local files first and read through from the bucket when local files are absent; voice profile files are hydrated lazily during synthesis so a cold instance can use an uploaded clone. `GET /api/health` reports `media.objectStorage`; offline mode blocks external S3 but allows loopback MinIO. See `docs/OBJECT-STORAGE.md`.
- **MCP** (`/mcp`, Streamable HTTP JSON-RPC; manifest at `/.well-known/mcp-tools.json`) with 30 API tools for AI assistants, plus **`/mcp/dashboard`** for signed-in human OAuth connectors (demos, usage, sessions, links, requests, people). Auth works with a Bearer API key **or OAuth 2.0**: dynamic client registration (`POST /oauth/register`), authorization code + PKCE consent page with Remona sign-in (`/oauth/authorize`), token/refresh/revoke (`/oauth/token`, `/oauth/revoke`), and discovery metadata at `/.well-known/oauth-authorization-server` and `/.well-known/oauth-protected-resource` (the 401 advertises `resource_metadata`). Tokens are scoped `read` or `write`, can be revoked, and the Developers page lists connected assistants with a Disconnect button.
- **Trust Center agent**: public `/trust/<slug>` page and API where prospects ask security/compliance questions answered only from workspace-approved knowledge (LLM or deterministic fallback), request documents gated by `public` / `email` / `nda` (NDA acceptance + signer name), and every question, document view and denied request is audited for follow-up with CSV/JSON export; managed from **Dashboard → Trust Center** with settings, document CRUD, stats and request log; see `docs/TRUST-CENTER.md`.
- **Findings & insights**: unanswered questions become findings; sessions summaries, durations, emails, ratings, screens reached; dashboard totals and CSV/JSON export.
- **Live sandbox safety**: block delete/logout by default, `never`, `neverType`, password/card fields, `allow`, `hide`, `confirm` (visitor yes after the last change), `ask` (visitor answered a question), `enter` buttons, named `places`, `menus` options, `mail` domain rewriting, starters and greeting.
- **Local neural voices (no API key)**: run `bash scripts/setup-tts.sh` once. It installs the local TTS venv and downloads:
  - **English: Kokoro-82M** (Apache-2.0, ONNX, ~310 MB, default voice `af_heart`; also supports `af_bella`, `am_michael`, `bf_emma`, `bm_george`, … via `TTS_ENGLISH_VOICE`). This is the primary voice for the global/English product.
  - **Serbian fallback: Piper** `sr_RS-serbski_institut-medium` (rhasspy/piper-voices; model card notes the dataset is CC-BY-NC-SA 4.0 — review before commercial use). It is a stopgap until a better Serbian voice / cloning is wired.
  Voices are synthesized server-side (`/api/tts`, cached in `data/audio`) and played as WAV; the agent waits for the spoken line before the next action. Other languages use the browser voice only when a matching language voice exists.
- **Voice profiles + ZipVoice zero-shot cloning**: dashboard **Voices** tab creates profiles (Kokoro built-in voices, Piper, or ZipVoice cloning from a 15–60 s reference audio + exact transcript). Uploaded audio is converted to 16 kHz mono WAV in `data/voices`; a profile can be selected per demo in the editor and is used by live calls, `/api/tts` (`voiceProfileId`) and exported videos. **RVC voice workflow**: the Voices tab also accepts an engine `rvc` profile — upload a trained `.pth` model (and optional `.index`) plus a Kokoro base voice and pitch shift. Remona synthesizes the text with the base Kokoro voice, runs RVC `infer/cli.py` (`rmvpe`, configurable index rate) and caches the converted WAV under the profile. Uploads are stored in `data/voices`, replaced/deleted with the profile, and served through `/api/tts` and calls/videos like any other profile. Model training itself stays in the RVC project; inference is fully wired. RVC paths can be overridden with `RVC_DIR`/`RVC_PYTHON`/`RVC_SCRIPT`.
- **Push-to-talk + VAD sensitivity**: the widget bar has `VAD: low/normal/high` (threshold multiplier for noisy rooms vs quiet speech) and `PTT: off/on` controls, persisted in `localStorage`. In push-to-talk mode, hold the microphone button to speak; VAD silence auto-stop is disabled while holding and releasing the button submits the captured utterance. Continuous hands-free mode stays the default.
- **Multilingual TTS**: **English is the primary voice** (Kokoro-82M, default `af_heart`). Kokoro also serves 8 languages with default voices — en (`af_heart`), es (`ef_dora`), fr (`ff_siwis`), hi (`hf_alpha`), it (`if_sara`), ja (`jf_alpha`), pt (`pf_dora`), zh (`zf_xiaoxiao`), plus Serbian Piper (`sr`). Override a voice with `TTS_KOKORO_VOICE_<LANG>` (e.g. `TTS_KOKORO_VOICE_ES=em_alex`). Language coverage appears in `/api/health` `tts.languages`, so translated promo voiceovers can target es/fr/hi/it/ja/pt/zh too.
- **Optional cloud TTS**: set `ELEVENLABS_API_KEY` or `OPENAI_TTS_API_KEY` to use ElevenLabs or OpenAI TTS for higher quality and wider language coverage (including Serbian and the other interface languages). `TTS_CLOUD_PROVIDER=auto` picks the configured provider, `TTS_CLOUD_FIRST=on` prefers it when available, and local Kokoro/Piper remains the fallback. Per-demo voices still use local profiles unless you leave the demo on the system voice.
- **Pronunciation dictionary + Whisper hotwords**: in the editor Basics tab, `written = spoken` lines rewrite text only for TTS (longest match first, case-insensitive, single pass; display/transcript keep the original wording) across live/mapped calls, `/api/tts?flow=...` and promo videos. Hotwords (per demo or `STT_HOTWORDS` globally) are sent to whisper.cpp as the initial `prompt` so brand names and product terms transcribe reliably; the widget sends its flow key with each STT request.
- **Audio-reactive WebGL orb**: lobby and call panel use an original WebGL shader orb (fbm fluid sphere, rim, listening ring, paused dim) driven by the real TTS audio level via WebAudio `AnalyserNode`, with synthetic motion for browser speech and thinking states. Falls back to the CSS orb when WebGL is unavailable.
- **Sample apps**: bundled Acme Invoicing target at `/demo-app/`; default Acme flow `acme-demo`; Arriva Live demo on `https://kolmex.com/arriva` (`/d/arriva`); Arriva Mapped demo from recorded screens (`/d/arriva-mapped`).

## Quick start

Requirements: Node 22+, pnpm 10+, Chromium (default `/usr/bin/chromium`, override with `CHROMIUM_PATH`). `ffmpeg` is needed for session recordings and video/ad export; `psql` is needed only when `DATABASE_URL` is set.

```bash
pnpm install
pnpm build
cp .env.example .env   # optional — edit for LLM mode / API key
pnpm start
```

Open:

- Dashboard: <http://localhost:8787/admin> (also `/dashboard`)
- Default demo: <http://localhost:8787/d/acme-demo>
- Sample target app: <http://localhost:8787/demo-app/>

Without `LLM_API_KEY`, flows run in scripted mode: the agent plays the step list, tracks the screens, answers visitor questions from a simple knowledge retrieval fallback, and says when something is not in the documentation. Add a key for open-ended Q&A and autonomous navigation:

The public demo stays zero-spend by default. A visitor can optionally paste their own provider key in the lobby: **DeepSeek** (live LLM answers; voice and microphone stay browser-based) or **OpenAI** (live LLM, OpenAI TTS and OpenAI STT) for that browser session only. The key is sent with that session's requests, kept in memory, never written to `db.json`, session data or logs, and discarded when the session ends. Leave it empty for scripted mode. Set `REMONA_BYO_DEFAULT_PROVIDER=deepseek|openai` to pick the default lobby provider, or `REMONA_BYO_ENABLED=off` (or `REMONA_OFFLINE=on`) to disable the option; see `docs/BYO-SESSION.md`.

LLM responses are cached in-process for 5 minutes by model + exact message list (`LLM_CACHE=off` disables it, max 200 entries), so repeated translations, finding suggestions and generation calls hit the same answer immediately. `chat` retries once on 429/5xx/network errors; streaming falls back to the non-streaming endpoint if SSE fails before content.

**Agent brain per demo** (`agentMode` in the Basics editor or API, `agent_mode` in API payloads):
- `auto` (default): LLM drives browser actions when configured, otherwise scripted steps.
- `llm`: LLM drives actions (falls back to scripted if no LLM is configured).
- `scripted`: only the fixed step list runs; visitor questions use offline retrieval even if an LLM is configured.
- `hybrid`: the step list executes deterministically (no LLM clicks), then visitor questions are answered by the LLM in **question-only** mode using the knowledge + current screen snapshot; any action the LLM suggests is ignored. Use this when you want reliable recorded clicks with smart Q&A.



```bash
LLM_API_KEY=sk-...
LLM_MODEL=gpt-4o-mini
# LLM_BASE_URL=https://api.openai.com/v1   # any OpenAI-compatible endpoint
```

### Key-free local AI (llama.cpp + Kokoro)

You can run a fully local conversation with no cloud keys: llama.cpp serves an OpenAI-compatible endpoint on localhost, and Remona treats any localhost `LLM_BASE_URL` as configured even when `LLM_API_KEY` is empty. TTS uses the local Kokoro-82M English voice (`af_heart`); voice replies stream sentence by sentence and a new visitor message interrupts the current turn (barge-in).

```bash
# Build llama-server and download a GGUF once, then:
LLM_MODEL_PATH=~/projekti/llama.cpp/models/Qwen2.5-3B-Instruct-Q4_K_M.gguf scripts/local-ai.sh
```

`scripts/local-ai.sh` is the **one-command local stack**: it starts `llama-server` on `127.0.0.1:8093` if not running, starts `whisper-server` on `127.0.0.1:8087` if not running, runs `scripts/setup-tts.sh` when local Kokoro/Piper voices are missing, then starts Remona (which serves Kokoro/Piper TTS itself and discovers ZipVoice/RVC when installed). `LLM_MODEL_PATH` defaults to that Qwen2.5-3B Q4_K_M file; 1.5B is faster on CPU, 7B is slower. Whisper paths are configurable with `WHISPER_BIN`, `WHISPER_MODEL`, `WHISPER_PORT`; set `REMONA_STACK_AUTO_SETUP_TTS=off` to skip automatic TTS setup. The same server works with any OpenAI-compatible cloud endpoint by setting `LLM_BASE_URL`, `LLM_API_KEY` and `LLM_MODEL`.
## Website

The public marketing site is live at **[getremona.com](https://getremona.com)**, and the hosted Remona app is at **[app.getremona.com](https://app.getremona.com)**. The site covers the product, use cases, pricing, docs and demo requests — start with [getremona.com](https://getremona.com), read the [docs](https://getremona.com/docs), try the [live Acme demo](https://app.getremona.com/d/acme-demo) or [request a demo](https://getremona.com/claim).

The self-contained site source in `web/src/site` also remains in this Vite app and is served from `/` for local/offline use, with a Supercedric-style information architecture (product, pre-sales, post-sales, getting started, use cases, industries, docs and pricing):

- `/` — home: live-agent hero, the problem, how a session works, product knowledge and CRM handoff, where Remona runs, real showcase, session features, Live vs Mapped, pricing, FAQ and why we built it
- `/pre-sales` — live demo before the first call: problem, what changes, how it works and sales FAQs
- `/post-sales` — live onboarding guide to first value: problem, what changes, how it works and CS FAQs
- `/getting-started` — first-week timeline, Mapped vs Live requirements, what makes a demo better, setup and safety notes
- `/use-cases` and `/solutions/<slug>` — six use cases (learning and development, sales enablement, software rollouts, customer success, trial conversion, product marketing)
- `/industries` and `/industries/<slug>` — ten industries from marketplaces to cloud and IT
- `/how-it-works` — detailed steps, agent responsibilities and sandbox guardrails
- `/pricing` — current plan cards (Self-host, Starter, Pro, Enterprise), comparison table and FAQ
- `/docs` — quick start, embed, API v1, MCP (including `/mcp/dashboard`), tracking and sandbox with code examples
- `/gallery` — public directory of active, listed demos with live links, previews and a “use as template” path; demos are published by ticking the gallery option in the editor
- `/portal/<slug>` — branded client portal for an agency workspace, showing its active listed demos with its own logo, colors, support email and optional “Powered by Remona” footer
- `/claim` — free-demo request form backed by `POST /api/change-requests` (`kind: demo`); `/contact` opens the same form

The site is written in English with the shared design system: oversized **Plus Jakarta Sans Bold** headings, larger body copy, clean white cards and a strong violet/lime accent. Legacy Serbian paths (`/kako-radi`, `/cene`, `/dokumentacija`, `/kontakt`) still resolve. `/admin` and `/dashboard` remain the dashboard; `/d/...` and `/meet/...` remain public demo and host surfaces. `tests/site.test.mjs` checks the main pages, mobile navigation and the claim form.

## Design system

The public site, dashboard, demo widget, meeting host page and showcase share one clean, modern light visual system: soft off-white canvas, white cards with hairline borders, indigo/violet accent, generous radii and restrained shadows. Typography is self-hosted **Plus Jakarta Sans** (400–800, latin + latin-ext) in `web/public/fonts/`, loaded from `web/src/styles.css` / `/fonts/fonts.css`; code uses the system mono stack. The dashboard uses **Base UI** Tabs and Dialog, **Vaul** for the session detail drawer, **Sonner** for notifications, **Lucide** icons, and small **Magic UI**-inspired components (NumberTicker, ShinyText, BorderBeam) built on **Motion**. Tokens live in the `:root` block at the end of `web/src/styles.css`; the brand logo will replace the small violet mark when supplied.

## Showcase — a demo that builds demos

Open **`/showcase`** on a running server (or click **↗ Showcase** in the dashboard sidebar) for a real, self-contained run: Remona reads the bundled **Acme Invoicing** app from its URL, generates a live demo, drives a real Chromium call with voice, answers a visitor question, captures the lead, drafts a recap/follow-up, and exports a branded 16:9 promo video (music + captions) and a 9:16 highlight clip cut from the actual call recording.

Regenerate it at any time (overwrites the `showcase-acme` demo and `showcase/` assets):

```bash
node scripts/showcase.mjs        # or: pnpm showcase
```

Outputs: `showcase/index.html` (interactive page), `report.json`, `promo-acme-16x9.mp4`, `promo-acme.srt`, `highlight-acme-9x16.mp4`, `SHOWCASE.md`. The generator works against an open self-hosted dashboard (`REMONA_URL`, default `http://127.0.0.1:8787`); for the richest Q&A run the local stack so an LLM is configured.

## LLM evaluation

`pnpm eval:llm` runs the repeatable quality baseline in `scripts/llm-eval.mjs` against any OpenAI-compatible endpoint (default local llama.cpp at `127.0.0.1:8093/v1`) using the same prompts/snapshots/parser as the live agent, plus the offline retrieval fallback. It checks approved-knowledge answers, hallucination/refusal cases, JSON validity and click/type/scroll/done action selection, and writes `docs/llm-eval.json` + `docs/LLM-EVAL.md`. The checked-in baseline (`docs/LLM-EVAL.md`) currently covers local Qwen2.5-3B Q4_K_M; see `docs/PACKAGING.md` for the self-hosted vs SaaS decision notes.

## Production, privacy & monitoring

- **Health + monitoring**: `/api/health` includes uptime, memory MB, `errors24h`/`errorsTotal` and the configured retention days. Server errors (status >= 500) are captured in a bounded in-memory/JSON error log with method, path, status, message and stack; owners/admins read it at `GET /api/errors` and clear it with `DELETE /api/errors`.
- **Retention**: set `REMONA_RETENTION_DAYS=N` to delete sessions older than N days on a schedule (`REMONA_RETENTION_INTERVAL_MS`, default 6h); `POST /api/retention/run` (`{ days }`) runs a team-scoped sweep immediately. Deleted sessions also remove their recordings and session highlight video files.
- **GDPR export/delete**: owners/admins can export all sessions + findings + consent records for a visitor email with `GET /api/privacy/export?email=...` and delete them with `POST /api/privacy/delete` (`{ email }`); deletes clean up session media and consent records and are recorded in the audit log. Use the audit log to confirm requests. Auto-redaction, consent vault and subject-request UI live in **Dashboard → Privacy**; see `docs/PRIVACY-VAULT.md`.
- **Graceful shutdown**: `SIGINT`/`SIGTERM` closes Fastify and flushes pending Postgres writes before exit.

## Auth, teams, usage & billing

Remona starts without login (single self-hosted workspace). Create the first owner account from the **Team** tab or `POST /api/auth/setup` — after that the dashboard APIs and UI require sign-in with an `od_session` cookie (public demos, `/ws`, `/api/d/*`, API v1 keys and MCP are unaffected). Set `REMONA_AUTH=on` to require login from the first boot, and `REMONA_ALLOW_SIGNUP=on` to allow self-service new workspaces (`/api/auth/signup`, also available from the sign-in screen with a “New workspace?” toggle).

- **Multi-tenant isolation**: every demo, session, finding, share link, API key, change request and voice profile carries a `teamId`. Dashboard APIs, API v1 keys and MCP tools only read/write records in the caller's team; cross-team ids return 404/400. New workspaces created by signup start empty. Existing data is backfilled to the default team.
- **Workspaces per account**: one user can belong to several workspaces with a separate role in each. Create a workspace with `POST /api/workspaces` or the Team tab, switch with `POST /api/auth/switch-team` (`{ teamId }`) or the sidebar selector; the active workspace is stored on the login session. Invite links also work for an existing account (sign in/enter its password, then membership + role are added to that workspace). Removing a member removes only that workspace membership; the account stays if it belongs elsewhere.
- **Rate limits**: public `POST /api/d/:key/sessions`, `/api/stt`, `/api/tts` and `/api/auth/{setup,login,signup}` are rate-limited per IP per minute (`RATE_LIMIT_*`, `429` + `Retry-After`; disable with `RATE_LIMIT_ENABLED=off`). Default backend is per-process memory; set `RATE_LIMIT_BACKEND=postgres` (with `DATABASE_URL`) to keep shared fixed-window buckets in the `remona_rate_limits` table, so multiple Remona instances enforce one limit together. If Postgres is unavailable it falls back to memory.
- **Scheduled follow-ups + automatic recap**: when `RESEND_API_KEY` and `EMAIL_FROM` are configured, a background scheduler sends due follow-up drafts (`FOLLOWUP_DELAY_DAYS`, default 3; interval `FOLLOWUP_INTERVAL_MS`), records `sentAt` + email CRM delivery, and skips canceled/sent ones. Set `REMONA_AUTO_RECAP=on` to also email the recap (with the transcript and next-step/booking link) as soon as a demo ends or an email lead arrives after the call. Booking links come from the workspace handoff setting, the flow CTA, or `REMONA_BOOKING_URL` (defaults to `<REMONA_WEBSITE_URL>/claim`). Owners can trigger a run with `POST /api/follow-ups/run`, send now, or cancel from the session modal (`POST /api/sessions/:id/follow-up/cancel`). Without email config drafts stay scheduled.
- **Findings → suggested fixes**: the Findings tab has **Suggest fixes** (`POST /api/findings/suggestions`): open findings are turned into a knowledge-base fix suggestion, using the configured LLM when available or a deterministic template otherwise. **Add to demo knowledge** (`POST /api/findings/:id/suggestion/apply`) appends the suggestion to that demo's approved knowledge and marks the finding handled. Suggested fixes show their source (AI/template) and the LLM is told to only use approved facts and flag missing ones for verification.
- **Email engagement + unsubscribe**: recap and follow-up HTML emails include an open pixel (`/api/track/open/:token.gif`), click-wrapped links (`/api/track/click/:token?url=...` with an allow-list redirect), and an unsubscribe link (`/api/track/unsubscribe/:token`). Opens, clicks and unsubscribes are stored as `emailEvents` on the session (shown in the session modal); an unsubscribe cancels the pending follow-up, and manual/scheduled sends skip unsubscribed leads.
- Roles: owner / admin / member. Owners/admins can add members (password 8+ chars with letters and numbers) up to the plan's seat limit.
- **Invites, password change and audit log**: owners/admins create invite links (`POST /api/team/invites`) with optional email + role; the invite URL `/admin?invite=<token>` opens a join form (`POST /api/auth/accept-invite`). Users change their own password with `POST /api/auth/password` (other sessions are invalidated). Key security/workspace actions are recorded in the team audit log (`GET /api/audit`, visible in Team for owner/admin).
- **Password reset**: the sign-in screen has a **Forgot password?** flow (`POST /api/auth/password-reset/request`) that sends a one-time `/admin?reset=<token>` link via Resend when email is configured and always returns the same answer (no account enumeration). `POST /api/auth/password-reset/confirm` validates the link, changes the password, invalidates all existing sessions and signs the user in. Owners/admins can also copy a reset link for a member from Team (`POST /api/team/members/:id/password-reset`) without SMTP. Reset links expire after `REMONA_PASSWORD_RESET_TTL_MINUTES` (default 30) and are single-use.
- **SSO hook**: set `REMONA_SSO_EMAIL_HEADER` (e.g. `x-auth-request-email` from oauth2-proxy/Authelia) to trust a reverse-proxy identity header for dashboard/API requests; `REMONA_SSO_NAME_HEADER` sets the display name and `REMONA_SSO_AUTO_PROVISION=on` creates a new owner + workspace on first login. Leave it unset when Remona is exposed directly.
- **API key scopes**: keys are `read` or `write` (default `write`, existing keys migrate to `write`). Read-only keys work for GET endpoints and read MCP tools; write endpoints and write MCP tools return 403. Choose scope in Developers → API keys (`POST /api/keys {name, scope}`).
- Plans: free (300 min/month, 3 seats), starter (1000 min, 5 seats), pro (3000 min, 20 seats), enterprise (30000 min, 200 seats). New sessions are blocked when the team's monthly minute limit is reached.
- Billing: Stripe Checkout, Customer Portal and webhook handlers are available when `STRIPE_SECRET_KEY`, `STRIPE_PRICE_ID` and `STRIPE_WEBHOOK_SECRET` are set; without Stripe the owner can switch plans locally from the **Billing** tab.
- Usage: current-month minutes, sessions, emails, ready-for-call sessions, seats and limits at `GET /api/usage` and `GET /api/billing`.
- Postgres: set `DATABASE_URL` to persist via `psql`. `opendemo_state` is the authoritative shared state row with a `revision` column; every save updates the row and mirrors into normalized tables (`remona_teams`, `remona_users`, `remona_flows`, `remona_sessions`, `remona_findings`, `remona_api_keys`, `remona_share_links`, `remona_change_requests`, `remona_voice_profiles`, `remona_invites`, `remona_password_resets`, `remona_audit_log`) with helpful indexes. Startup loads the newest revision from Postgres; a poll (`REMONA_PG_SYNC_INTERVAL_MS`, default 5s) reloads state when another instance writes a newer revision. Schema changes run as ordered migrations recorded in `remona_migrations`. Concurrent writers are last-write-wins and normalized tables are still a read-model mirror; see `docs/POSTGRES-PRIMARY.md`. Run the integration test with `TEST_DATABASE_URL=postgresql:///remona_test pnpm test:postgres` (it skips when the env is unset). Without `DATABASE_URL`, `data/db.json` is used.
- Slack/meet: set `SLACK_WEBHOOK_URL` for lead/request notifications, `POST /api/meetings` for API-created tracked links, use `/meet/<key>` as the interactive meeting host page (join link, QR, `.ics`, platform guidance, embedded demo) and **Dashboard → Meetings** for scheduled browser-bot auto-join (see `docs/MEETING-BOT.md`).

## Dev mode

```bash
pnpm dev       # Fastify + agent on :8787
pnpm dev:web   # Vite on :5173 (proxies /api and /ws to :8787)
```

## Routes

| Route | What it is |
| --- | --- |
| `/admin`, `/dashboard` | Light dashboard: Library, Sessions, Insights, Findings, Developers, editor |
| `/d/<slug-or-token>` | Public demo page (lobby → live call → end) |
| `/meet/<slug-or-token>` | Meeting host mode: tracked link + QR + Meet/Zoom/Teams instructions + embedded demo |
| `/demo/<id>` | Legacy alias for `/d/<id>` |
| `/l/<code>` | Named share link → redirects to `/d/<...>?utm_source=<name>` |
| `/embed.js` | Embed script |
| `/api/v1/*` | REST API with `Authorization: Bearer <key>` |
| `/mcp` | MCP over POST JSON-RPC with `Authorization: Bearer <key>` |
| `/.well-known/mcp-tools.json` | Public manifest of MCP tools |
| `/.well-known/oauth-authorization-server` | OAuth metadata for MCP clients |
| `/.well-known/oauth-protected-resource` | Protected resource metadata for `/mcp` |
| `/oauth/authorize`, `/oauth/token`, `/oauth/register`, `/oauth/revoke` | MCP OAuth (PKCE, public clients, refresh, revoke) |
| `/api/d/<key>` | Public demo config + session creation (rate-limited by max sessions/day) |
| `/api/d/<key>/calendar.ics` | Downloadable calendar invite with tracked join link |
| `/api/qr?text=...` | SVG QR code for join links |
| `/ws?session=<id>` | Agent WebSocket: frames, cursor, state, assistant_message; client sends start/user_message/identify/pause/visitor_click/language/end |
| `/demo-app/` | Bundled Acme Invoicing target app |

## Embed

```html
<script src="https://your-remona.example/embed.js" data-demo="arriva"
  data-label="Talk to the demo agent" async></script>
```

or inline:

```html
<div id="demo" style="height:720px"></div>
<script src="https://your-remona.example/embed.js" data-demo="arriva"
  data-mount="#demo" async></script>
```

Tracking attributes: `data-uid`, `data-email`, `data-name`, `data-company`, `data-tag-plan="pro"`, `data-forward="uid,ref"`. Parent page ↔ iframe messages: send `{ remona: "start" }` (or legacy `{ opendemo: "start" }` / `{ cedric: "start" }`); receive `{ remona: "phase", phase: "lobby" | "call" | "done" }` (legacy `opendemo` key also emitted).

## API v1 quick test

```bash
# Create a key in the dashboard (Developers → API keys) or set REMONA_API_KEY.
KEY=od_...
curl http://localhost:8787/api/v1/me -H "Authorization: Bearer $KEY"
curl http://localhost:8787/api/v1/demos -H "Authorization: Bearer $KEY"

curl -X POST http://localhost:8787/api/v1/demos \
  -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' \
  -d '{"name":"My demo","target_url":"https://app.example.com","knowledge":"Approved facts…","max_minutes":8}'

curl -X POST http://localhost:8787/api/v1/demos/my-demo/knowledge \
  -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' \
  -d '{"urls":["https://example.com/pricing"],"replace":true}'

curl "http://localhost:8787/api/v1/sessions?demo=my-demo&limit=20" \
  -H "Authorization: Bearer $KEY"
```

## MCP

```json
{
  "mcpServers": {
    "remona": {
      "url": "http://localhost:8787/mcp",
      "headers": { "Authorization": "Bearer YOUR_KEY" }
    }
  }
}
```

Tools: `whoami`, `list_demos`, `get_demo`, `create_demo`, `update_demo`, `add_knowledge`, `add_image`, `get_live_map`, `list_sessions`, `get_session`, `get_insights`, `list_findings`, `update_finding`, `list_links`, `create_link`.

For teammates, connect `https://your-remona.example/mcp/dashboard` to an MCP client that supports remote OAuth. After Remona sign-in the assistant gets: `whoami`, `list_demos`, `get_demo_usage`, `list_sessions`, `get_session`, `list_links`, `create_link`, `request_change`, `request_demo`, `list_people`, `add_person`. API keys never open the dashboard connector; dashboard OAuth tokens never act as API keys.

## Flow steps (scripted mode)

Steps are a JSON array. Each step can `say` something and run one action:

```json
[
  { "say": "Let me open New Invoice.", "action": "click", "matchText": "New Invoice" },
  { "say": "Client name.", "action": "type", "matchText": "Client name", "text": "Acme Corp" },
  { "say": "And the amount.", "action": "type", "matchText": "Amount", "text": "1200" },
  { "say": "Create it.", "action": "click", "matchText": "Create invoice" },
  { "say": "Done — the invoice is in the list.", "action": "done" }
]
```

`matchText` finds the shortest visible interactive element whose text/value/aria-label/placeholder contains the phrase. Actions: `click`, `type`, `navigate`, `scroll`, `wait`, `done`. Playwright actions send cursor positions and respect sandbox blocks.

## Environment

Legacy `OPENDEMO_API_KEY`, `OPENDEMO_AUTH` and `OPENDEMO_ALLOW_SIGNUP` are still accepted as fallbacks.


| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8787` | Server port |
| `HOST` | `127.0.0.1` | Bind address (`0.0.0.0` in Docker) |
| `PUBLIC_URL` | `http://localhost:$PORT` | Public base URL for demo links, embed snippets and seeded flow |
| `DATA_DIR` | `./data` | `db.json` + uploaded images directory |
| `CHROMIUM_PATH` | `/usr/bin/chromium` | Browser executable for Playwright |
| `LLM_BASE_URL` | `https://api.openai.com/v1` | OpenAI-compatible API base |
| `LLM_API_KEY` | _(empty)_ | Cloud API key; empty = scripted + retrieval mode (or key-free localhost llama.cpp) |
| `LLM_MODEL` | `gpt-4o-mini` | Model name or served llama.cpp alias |
| `REMONA_BYO_ENABLED` | `on` | Allow an optional per-session visitor API key for LLM/TTS/STT (memory only, never persisted; automatically off with `REMONA_OFFLINE`) |
| `REMONA_BYO_DEFAULT_PROVIDER` | `openai` | Default BYO provider in the demo lobby: `openai` or `deepseek` |
| `DEEPSEEK_BASE_URL` | `https://api.deepseek.com` | DeepSeek OpenAI-compatible chat endpoint for BYO DeepSeek keys |
| `DEEPSEEK_MODEL` | `deepseek-flash` | DeepSeek model used for BYO DeepSeek keys |
| `LLM_CACHE` | `on` | In-process 5-minute LLM response cache (`off` disables) |
| `WHISPER_URL` | `http://127.0.0.1:8087` | Local whisper.cpp server for `/api/stt`; fallback to browser speech when unreachable |
| `STT_HOTWORDS` | _(empty)_ | Comma/newline-separated global Whisper initial-prompt terms (per-demo `stt_hotwords` wins) |
| `LEAD_WEBHOOK_URL` | _(empty)_ | POST captured leads + recap + transcript (retries once) |
| `CHANGE_WEBHOOK_URL` | _(empty)_ | POST change/demo requests (falls back to `LEAD_WEBHOOK_URL`) |
| `HUBSPOT_ACCESS_TOKEN` | _(empty)_ | HubSpot private app token: contact upsert + note on lead capture |
| `HUBSPOT_API_BASE` | `https://api.hubapi.com` | HubSpot API base (mockable) |
| `RESEND_API_KEY` | _(empty)_ | Resend-compatible API key for recap/follow-up email sending |
| `EMAIL_FROM` | _(empty)_ | From address for outgoing recap/follow-up emails |
| `RESEND_API_BASE` | `https://api.resend.com` | Resend-compatible API base (mockable) |
| `REMONA_AUTO_RECAP` | `off` | `on` sends the recap email automatically when a demo ends or an email lead arrives afterwards |
| `REMONA_BOOKING_URL` | `<REMONA_WEBSITE_URL>/claim` | Booking/next-step URL in follow-up emails and the post-demo CTA (workspace handoff `bookingUrl` overrides it) |
| `REMONA_API_KEY` | _(empty)_ | Optional static Bearer key for `/api/v1` and `/mcp` |
| `LOG_LEVEL` | `info` | Fastify log level |
| `DATABASE_URL` | _(empty)_ | Optional Postgres URL; state row `opendemo_state` + normalized `remona_*` mirror tables with migrations |
| `REMONA_SELF_HEAL_INTERVAL_MS` | `300000` | Scheduled self-heal synthetic monitoring tick for enabled demos (min 1000) |
| `REMONA_RETENTION_DAYS` | `0` | Delete sessions older than N days (0 = keep forever) |
| `REMONA_RETENTION_INTERVAL_MS` | `21600000` | Retention sweep interval in ms (default 6h, min 60s) |
| `REMONA_AUTH` | _(empty)_ | `on` forces team login even before the first owner account |
| `REMONA_ALLOW_SIGNUP` | _(empty)_ | `on` enables self-service new-workspace signup |
| `REMONA_PASSWORD_RESET_TTL_MINUTES` | `30` | Lifetime of a password reset link (minimum 5) |
| `REMONA_SSO_EMAIL_HEADER` | _(empty)_ | Trusted reverse-proxy email header for SSO login (e.g. `x-auth-request-email`) |
| `REMONA_SSO_NAME_HEADER` | _(empty)_ | Optional trusted display-name header for SSO |
| `REMONA_SSO_AUTO_PROVISION` | _(empty)_ | `on` creates an owner + workspace for a new SSO email |
| `REMONA_MEDIA_SECRET` | _(auto)_ | HMAC secret for expiring recording/video URLs; auto-generated in DATA_DIR if unset |
| `FOLLOWUP_DELAY_DAYS` | `3` | Days before a follow-up draft becomes due |
| `FOLLOWUP_INTERVAL_MS` | `60000` | Scheduler interval for due follow-ups |
| `RATE_LIMIT_ENABLED` | `on` | In-memory per-IP rate limits on public endpoints |
| `RATE_LIMIT_SESSIONS_PER_MIN` | `60` | Public session creation limit per IP/min |
| `RATE_LIMIT_STT_PER_MIN` | `90` | `/api/stt` limit per IP/min |
| `RATE_LIMIT_TTS_PER_MIN` | `180` | `/api/tts` limit per IP/min |
| `RATE_LIMIT_AUTH_PER_MIN` | `20` | setup/login/signup limit per IP/min |
| `RATE_LIMIT_BACKEND` | `memory` | `memory` or `postgres` (shared `remona_rate_limits` buckets across instances) |
| `SLACK_WEBHOOK_URL` | _(empty)_ | Slack incoming webhook for leads and change requests |
| `STRIPE_SECRET_KEY` | _(empty)_ | Stripe secret key for Checkout/Portal |
| `STRIPE_PRICE_ID` | _(empty)_ | Stripe recurring price for the Pro plan |
| `STRIPE_WEBHOOK_SECRET` | _(empty)_ | Stripe webhook signing secret |
| `STRIPE_API_BASE` | `https://api.stripe.com` | Stripe API base (mockable) |
| `TTS_ENABLED` | `auto` | `auto`, `off` or `on` for local Kokoro/Piper voices |
| `TTS_PIPER_BIN` | `./.venv-tts/bin/piper` | Piper binary from `scripts/setup-tts.sh` |
| `TTS_MODEL_SR` | `./models/piper/sr_RS-serbski_institut-medium.onnx` | Serbian voice model |
| `TTS_SPEAKER` | `0` | Voice has 2 speakers (0 or 1) |
| `TTS_LENGTH_SCALE` | `0` | `0` = model default; e.g. `0.9` for a faster pace (Serbian Piper) |
| `TTS_ENGLISH_VOICE` | `af_heart` | Kokoro English voice (`af_heart`, `af_bella`, `am_michael`, `bf_emma`, `bm_george`, …) |
| `TTS_CLOUD_PROVIDER` | `auto` | `auto`, `elevenlabs`, `openai`, `local` or `off` — cloud TTS for wider languages / better Serbian |
| `TTS_CLOUD_FIRST` | `on` | Prefer configured cloud TTS over local voices |
| `ELEVENLABS_API_KEY` | — | Optional ElevenLabs key (multilingual v2 by default) |
| `OPENAI_TTS_API_KEY` | — | Optional OpenAI TTS key (`OPENAI_TTS_MODEL=gpt-4o-mini-tts`, `OPENAI_TTS_VOICE=alloy`) |
| `TTS_ENGLISH_LANG` | `en-us` | Kokoro language (`en-us` or `en-gb`) |
| `TTS_ENGLISH_SPEED` | `1.0` | Kokoro speed |
| `ZIPVOICE_DIR` | `$HOME/projekti/zipvoice` | ZipVoice repo dir (zero-shot cloning) |
| `ZIPVOICE_PYTHON` | `$ZIPVOICE_DIR/.venv/bin/python` | ZipVoice Python interpreter |
| `ZIPVOICE_MODEL_DIR` | `$ZIPVOICE_DIR/exp/zipvoice_distill_sr` | ZipVoice ONNX model dir |
| `ZIPVOICE_THREADS` / `ZIPVOICE_STEPS` | `4` / `4` | ZipVoice CPU threads / inference steps |
| `TTS_KOKORO_MODEL` | `./models/kokoro/kokoro-v1.0.onnx` | Kokoro ONNX model |
| `TTS_KOKORO_VOICES` | `./models/kokoro/voices-v1.0.bin` | Kokoro voice pack |

## Docker

```bash
docker compose up --build
```

Set `LLM_API_KEY` (and optionally `REMONA_API_KEY`) in the shell or a `.env` next to `docker-compose.yml`. Data persists in `./data`.

## Operations

```bash
pnpm self-check      # checks Node/build/browser/ffmpeg/qrencode + running /api/health
pnpm backup          # tars DATA_DIR into backups/remona-data-YYYYmmdd-HHmmss.tar.gz
pnpm restore backups/remona-data-...tar.gz   # stop the server first; existing data is moved aside
pnpm video:worker    # optional external video/highlight render worker (REMONA_VIDEO_WORKER=external)
pnpm meeting:worker  # optional external meeting browser worker (REMONA_MEETING_WORKER=external + Postgres)
pnpm tts:worker      # optional external local TTS worker (REMONA_TTS_WORKER_URL on the web process)
```

`pnpm self-check` can also target another instance: `node scripts/self-check.mjs --url=https://remona.example` (or `--offline` to check local tools only).

## Tests

```bash
pnpm build
pnpm test
```

`pnpm test:e2e` runs the browser end-to-end tests (hotspot drag/resize editor, editor split preview/autosave/undo, command palette + admin filters, accessibility contrast/focus/reduced-motion audit, multi-channel share kit dialog + QR, branching demo lobby/agent, widget VAD/PTT controls, shadow DOM recorder/agent). `tests/opendemo.test.mjs` starts the built server on a random port and verifies flow CRUD, scripted demo over WebSocket (frames, transcript, offline Q&A, findings, summary), API v1 auth/validation/knowledge/map/insights, MCP initialize/list/call, manifest and embed.js. Browser tests skip when Chromium is missing.

## Current limitations / next phase

- **Storage scaling limits** — with `DATABASE_URL`, `opendemo_state` is the shared state row with revision polling and optimistic conflict merge (normalized `remona_*` tables are still a read-model mirror; `REMONA_PG_REQUIRED=on` refuses startup if Postgres is unavailable). Media is local with an optional S3/R2 mirror + read-through for images/recordings/videos/captions; TTS audio/voice files remain local. Request tracing uses `x-request-id`, captured errors include the request id and duration, and an optional alert webhook reports 5xx errors (`REMONA_ALERT_WEBHOOK_URL`). Video/highlight renders have a durable queue and external worker (`pnpm video:worker`), the meeting bot can run in an external worker (`REMONA_MEETING_WORKER=external` + `pnpm meeting:worker`, shared Postgres), and local TTS can be moved to an external HTTP worker (`pnpm tts:worker`, `REMONA_TTS_WORKER_URL`, see `docs/TTS-WORKER.md`); live demo browser sessions and session recordings still run in the Node process.
- **Meeting bot limits** — scheduled browser auto-join is implemented (fills display name, clicks join, stays) with optional chat posting, TTS microphone greeting, screen-share request and opt-in WebRTC audio capture → Whisper/cloud STT transcript, summary and handoff delivery; meeting audio capture depends on the platform exposing remote WebRTC tracks, media/control selectors are platform-dependent, and waiting rooms or SSO-gated meetings may require host admission/credentials.
- **Connectors** — knowledge connectors (GitHub/Notion/Zendesk/Confluence/GitBook) and CRM connectors (HubSpot/Pipedrive/Salesforce/Intercom/monday.com) work; installable Slack/Teams apps and provider OAuth browser flows are not built.
- **Auth** — password accounts, invites, password reset, multi-workspace roles, trusted reverse-proxy SSO header hook and OIDC login with `google`/`microsoft` presets (plus any generic OIDC provider) are implemented; email one-time-code sign-in is not.
- **Voice** — local Kokoro/Piper/ZipVoice/RVC works without keys; optional ElevenLabs/OpenAI cloud TTS uses your own provider key (there is no Remona-hosted voice tier).
- **One Chromium per active live session** — bound concurrency by host memory; sandbox `preload` is not a persistent warm pool.
- **Testing** — `pnpm test` (unit + integration), `pnpm test:e2e`, `pnpm test:postgres`; `docs/CEDRIC-PARITY.md` keeps the detailed gap audit.

## Try Remona

- **Website & product tour:** [getremona.com](https://getremona.com)
- **Live demo:** [app.getremona.com/d/acme-demo](https://app.getremona.com/d/acme-demo)
- **Docs:** [getremona.com/docs](https://getremona.com/docs)
- **Hosted dashboard:** [app.getremona.com/admin](https://app.getremona.com/admin)
- **Your own product demo:** [request a demo](https://getremona.com/claim) or [self-host](#quick-start) in minutes.

If Remona saves you time, a star on GitHub helps other teams find it — and the hosted product at [getremona.com](https://getremona.com) is the easiest way to see the full experience.

## License

Remona core is licensed under the **GNU Affero General Public License v3.0 or later** (`AGPL-3.0-or-later`) — see [LICENSE](LICENSE) and [LICENSING.md](LICENSING.md). The JavaScript SDK and embed widget (`sdk/` and `web/public/embed.js`) are **MIT** — see [sdk/LICENSE](sdk/LICENSE). A separate commercial license may be available for closed-source or AGPL-incompatible use; see [LICENSING.md](LICENSING.md). Third-party dependencies, models and system tools are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
