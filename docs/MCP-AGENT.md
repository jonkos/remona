# MCP-native demo agent

Remona exposes the demo as a **text conversation** and as an **interactive MCP App** through the
same MCP endpoint that already exposes the builder tools. An AI assistant (Claude, ChatGPT,
Cursor, your own agent) can start a demo, relay the visitor's messages, capture the lead and
finish the session — no browser widget required on the assistant side.

## Tools

Available on `POST /mcp` (API key or OAuth) and on `POST /mcp/dashboard` (OAuth dashboard
connector). Conversation write tools require a `write` token/API key; `embed_demo` is read-only.

| Tool | Purpose |
| --- | --- |
| `start_demo_conversation` | Creates a real Remona session, returns `conversation_id`, opening line, script overview, starters, current screen, CTA, demo URL and an embed snippet. Optional `visitor` (`id`, `email`, `name`, `company`), `source` tracking tags, `language`, `branch`. |
| `send_demo_message` | Sends the visitor's next message and returns Remona's `reply`, `action`, `screen`, `step`/`progress`, transcript and lead state. Optional `email`, `name`, `company`, `note` identify and save the lead on the session. |
| `get_demo_conversation` | Reads the current state, transcript, progress, current mapped screen and embed URL of a conversation. |
| `end_demo_conversation` | Ends the session, saves the summary/recap/follow-up, computes findings and accepts an optional `rating` (1–5). |
| `embed_demo` | Returns the hosted demo URL, script tag, inline embed, iframe snippet, full Share Kit channels and the MCP App resource URI. |

Conversation sessions are ordinary Remona sessions: they show up in **Dashboard → Sessions**,
count toward insights, generate recap/follow-up drafts and can be read with `get_session` and
`list_sessions`. Lead fields captured through `send_demo_message` use the same lead pipeline.

### Scripted, LLM and hybrid modes

The conversation follows the demo's existing `agentMode`:

- **scripted** (or no LLM configured): questions are answered with retrieval from approved
  knowledge (`answerFromKnowledge`); a non-question message (for example `Continue` or `Next`)
  narrates the next scripted step and returns its action and mapped screen. When the script
  ends, the reply is the CTA/closing line and `step.completed` is `true`.
- **llm** / **auto** (with an LLM configured): the model receives the approved knowledge, known
  buyer context, current step, upcoming script lines and mapped screen context. It returns
  `{ "say", "advance", "action" }`; LLM usage is recorded with source `mcp_agent`.
- **hybrid**: questions go to the LLM in answer-only mode; non-questions advance the scripted
  tour.

Each call appends to the session transcript, persists step/screen progress on the session
(`session.mcpAgent`) and records the returned action as `session.mcpAgent.lastAction`.

## Example: run a demo conversation

```bash
# 1. Initialize and list tools
curl -s https://remona.example.com/mcp \
  -H "Authorization: Bearer $REMONA_API_KEY" -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'

# 2. Start a conversation
curl -s https://remona.example.com/mcp \
  -H "Authorization: Bearer $REMONA_API_KEY" -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"start_demo_conversation","arguments":{"demo":"acme-demo","visitor":{"name":"Ana","company":"Acme"}}}}'

# 3. Relay the visitor message and read the reply + action
curl -s https://remona.example.com/mcp \
  -H "Authorization: Bearer $REMONA_API_KEY" -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"send_demo_message","arguments":{"conversation":"<conversation_id>","message":"What does it cost?"}}}'

# 4. Identify the lead and finish
curl -s https://remona.example.com/mcp \
  -H "Authorization: Bearer $REMONA_API_KEY" -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"send_demo_message","arguments":{"conversation":"<conversation_id>","message":"Continue","email":"ana@acme.com","name":"Ana"}}}'

curl -s https://remona.example.com/mcp \
  -H "Authorization: Bearer $REMONA_API_KEY" -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"end_demo_conversation","arguments":{"conversation":"<conversation_id>","rating":5}}}'
```

The `reply` is what the assistant should say to the visitor; `action` describes the next product
action (`click`, `type`, `navigate`, `scroll`, `wait`, `done`) and `screen` describes the current
mapped screen (`title`, `caption`, `image`, `hotspots`). Live demos also return the demo page URL
so the assistant can open it in its own browser when it wants to show the product.

## Interactive app (MCP Apps)

The server advertises the MCP Apps extension and serves one UI resource:

- Extension: `io.modelcontextprotocol/ui`, MIME type `text/html;profile=mcp-app`.
- Resource: `ui://remona/demo-app`, returned by `resources/list` and `resources/read`.
- The `embed_demo` tool carries `_meta.ui.resourceUri: "ui://remona/demo-app"`.

The resource is a small self-contained HTML shell. It performs the `ui/initialize` handshake
with the host, listens for `ui/notifications/tool-result`, reads the `demo_url` from the
`embed_demo` result and hosts the real Remona demo page in an iframe. The resource declares
its CSP (`connectDomains`, `resourceDomains`, `frameDomains`) pointing at the Remona origin.
Hosts that do not support MCP Apps still receive the plain text MCP result and the embed
snippet, so the feature degrades gracefully.

For non-MCP-App surfaces, `embed_demo` also returns the classic script tag:

```html
<script src="https://remona.example.com/embed.js" data-demo="acme-demo" async></script>
```

and the inline form:

```html
<div id="demo" style="height:720px"></div>
<script src="https://remona.example.com/embed.js" data-demo="acme-demo" data-mount="#demo" async></script>
```

## Auth and scopes

- `POST /mcp` accepts a workspace API key or an OAuth access token (`Bearer`). Write-scoped
  tokens can call `start_demo_conversation`, `send_demo_message` and `end_demo_conversation`;
  read-only tokens get the standard read-only error for those tools.
- `POST /mcp/dashboard` accepts OAuth tokens only and exposes the same conversation tools.
- `embed_demo`, `get_demo_conversation` and `resources/read` are read operations.

## Manifest

`GET /.well-known/mcp-tools.json` lists all tools (including the agent tools) and adds:

```json
{
  "resources": [
    {
      "uri": "ui://remona/demo-app",
      "name": "remona_demo_app",
      "mimeType": "text/html;profile=mcp-app",
      "_meta": { "ui": { "csp": { "frameDomains": ["https://remona.example.com"] } } }
    }
  ],
  "ui": {
    "extension": "io.modelcontextprotocol/ui",
    "mimeType": "text/html;profile=mcp-app",
    "resource": "ui://remona/demo-app"
  }
}
```

## Tests

`tests/mcp-agent.test.mjs` covers the scripted conversation (knowledge answers, script
advance, mapped screens, action return, lead capture, end/rating/recap), the MCP Apps resource
and `embed_demo`, plus an LLM-backed conversation against a local mock model server. Run:

```bash
pnpm build
node --test tests/mcp-agent.test.mjs
```
