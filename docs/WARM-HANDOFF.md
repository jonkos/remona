# Warm handoff copilot

When a visitor asks to speak with a person during a demo, the warm handoff copilot packages the conversation for the account executive and sends it to Slack, Microsoft Teams and/or a generic webhook.

The package includes:

- **AI brief**: a short context summary, visitor details and the recommended next step. It uses the configured LLM when available and falls back to deterministic rules built from the transcript, lead intelligence and visitor context.
- **Transcript excerpt**: the recent visitor and agent turns, so the AE does not make the buyer repeat the demo.
- **Suggested replies**: ready-to-send openers, an answer to the main open question, and an offer of a time.
- **Suggested times**: the next four weekday slots (10:00 and 15:00 UTC) labelled in the workspace timezone.
- **Booking and meeting links**: your visitor-facing booking page and the AE meeting room, falling back to the built-in Remona meeting host page.

## Setup

Open **Dashboard → Developers → Warm handoff copilot**.

1. Set the visitor **booking link** (Calendly, Cal.com, HubSpot meetings, etc.) and optionally a static **AE meeting room**.
2. Set the **handoff owner** name/email and the **suggested slot timezone** (`UTC`, `Europe/Belgrade`, ...).
3. Configure at least one destination:
   - **Slack** incoming webhook URL (or rely on the server `SLACK_WEBHOOK_URL`).
   - **Microsoft Teams** incoming webhook URL.
   - **Generic webhook** URL that accepts a JSON `handoff.requested` payload.
4. Save. The card shows which destinations are ready.

Outbound handoff notifications are blocked when `REMONA_OFFLINE=on`; failed delivery attempts are recorded on the session with the reason.

## What gets sent

- **Slack**: Block Kit message with the visitor header, AI brief, next step, open questions, suggested replies, suggested times, booking/meeting links, transcript excerpt and an **Open booking link** button.
- **Teams**: MessageCard with the same brief, suggested replies, times, transcript excerpt and booking action.
- **Generic webhook**:

```json
{
  "event": "handoff.requested",
  "sessionId": "...",
  "flow": { "id": "...", "name": "...", "product": "...", "slug": "..." },
  "handoff": { "requestedAt": "...", "status": "requested", "reason": "visitor_clicked" },
  "visitor": { "name": "Ana Petrovic", "email": "ana@acme.com", "company": "Acme Inc.", "plan": "Pro" },
  "intelligence": { "intent": "warm", "score": 55, "signals": ["..."] },
  "brief": {
    "generatedAt": "...",
    "source": "llm",
    "summary": "...",
    "nextStep": "...",
    "keyQuestions": ["..."],
    "suggestedReplies": [{ "label": "Open with context", "text": "..." }],
    "slots": [{ "start": "...", "end": "...", "label": "...", "timezone": "Europe/Belgrade" }],
    "bookingUrl": "https://cal.com/team/demo",
    "meetingUrl": "https://meet.google.com/..."
  },
  "transcript": [{ "role": "user", "text": "...", "at": "..." }],
  "demoUrl": "https://app.example.com/d/demo",
  "meetingHostUrl": "https://app.example.com/meet/demo"
}
```

## API

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/api/sessions/:id/handoff` | Visitor asks for a person; builds the brief and notifies destinations. Public for the widget. |
| `GET` | `/api/sessions/:id/handoff` | Current handoff state and configured destination flags. |
| `GET` | `/api/handoff/settings` | Staff view of handoff settings and destination status. |
| `PATCH` | `/api/handoff/settings` | Update booking/meeting URLs, timezone, owner and webhook URLs. Staff only. |
| `POST` | `/api/sessions/:id/handoff/notify` | Rebuild the brief and resend to destinations. Staff only. |
| `POST` | `/api/sessions/:id/handoff/resolve` | Mark the handoff resolved (idempotent). Staff only. |

`POST /api/sessions/:id/handoff` also returns `brief` and `bookingUrl`, so the widget can show a **Book a time** link after notifying the team.

## Dashboard

When a session has a handoff request, the session drawer shows:

- request status, reason, notification and resolution timestamps;
- the AI brief, next step and open questions;
- booking/meeting links with copy actions;
- suggested replies with one-click copy;
- suggested times;
- Slack/Teams/webhook delivery results;
- a collapsible transcript excerpt.

The AE can **Resend brief** or **Mark resolved** from the same panel.
