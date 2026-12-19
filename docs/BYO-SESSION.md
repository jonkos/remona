# Bring-your-own key per session

Public demos run in **scripted/offline mode by default**: without a server-side `LLM_API_KEY`, TTS keys or STT keys, the agent plays the flow steps, answers from simple knowledge retrieval, and uses browser speech. That path makes no LLM, TTS or STT provider calls and costs nothing.

Visitors who explicitly want a live AI conversation can paste their own OpenAI API key in the demo lobby. The key is used only for that browser session:

- LLM chat (`/chat/completions`)
- OpenAI-compatible TTS (`/audio/speech`) when the session speaks
- OpenAI-compatible STT (`/audio/transcriptions`) when the session uses the microphone

## Privacy properties

- The key stays in React memory on the client and in the `DemoAgent`/`MappedAgent` instance on the server. It is not written to `db.json`, sessions, transcripts, audit logs, URLs, cookies or `localStorage`.
- It is sent over the session WebSocket `start` message and as `byoKey` on the `/api/tts` and `/api/stt` POST bodies. The server never echoes it in responses or errors.
- It is cleared when the visitor ends the call, when the session ends, and when the component unmounts or changes demo.
- Provider response caching is bypassed for LLM calls carrying a visitor key, so a keyed session never reuses a cached server-funded response.
- The server-side key path is opt-in and can be disabled with `REMONA_BYO_ENABLED=off`. It is always disabled when `REMONA_OFFLINE=on`.

## Provider configuration

The server's existing OpenAI-compatible settings choose the endpoints and models:

| Purpose | Variables |
| --- | --- |
| LLM | `LLM_BASE_URL`, `LLM_MODEL` |
| TTS | `OPENAI_TTS_BASE_URL`, `OPENAI_TTS_MODEL`, `OPENAI_TTS_VOICE` |
| STT | `OPENAI_STT_BASE_URL`, `OPENAI_STT_MODEL` |

A visitor key opts the session into these providers even when the server has `TTS_ENABLED=off`, `STT_CLOUD_PROVIDER=off`, or no server-side provider key. If the key is missing, invalid or the provider rejects it, the session falls back to scripted/offline behavior as far as the flow allows.

`GET /api/health` reports `byo: { enabled, provider: "openai", llm, tts, stt }` so the widget can hide the lobby field when disabled. The field is optional and empty by default.

## Operational notes

- Do not log request bodies containing `byoKey`; the default Fastify logger does not log bodies.
- If an external TTS worker is used (`REMONA_TTS_WORKER_URL`), the key is forwarded over the internal worker request for that synthesis call only and is not logged or stored by the worker.
- Server-side token usage accounting still records usage to the demo's workspace, but never includes the key.
