# Bring-your-own key per session

Public demos run in **scripted/offline mode by default**: without a server-side `LLM_API_KEY`, TTS keys or STT keys, the agent plays the flow steps, answers from simple knowledge retrieval, and uses browser speech. That path makes no LLM, TTS or STT provider calls and costs nothing.

Visitors who explicitly want a live AI conversation can paste their own provider key in the demo lobby. The key is used only for that browser session.

| Provider | Live LLM | Cloud TTS | Cloud STT | Notes |
| --- | --- | --- | --- | --- |
| DeepSeek | yes (`/chat/completions` on `DEEPSEEK_BASE_URL`) | no | no | Voice and microphone stay browser-based |
| OpenAI | yes (`/chat/completions`) | yes (`/audio/speech`) | yes (`/audio/transcriptions`) | Full server-side voice path |

## Privacy properties

- The key stays in React memory on the client and in the `DemoAgent`/`MappedAgent` instance on the server. It is not written to `db.json`, sessions, transcripts, audit logs, URLs, cookies or `localStorage`.
- It is sent over the session WebSocket `start` message and as `byoKey` + `byoProvider` on the `/api/tts` and `/api/stt` POST bodies. The server never echoes it in responses or errors.
- It is cleared when the visitor ends the call, when the session ends, and when the component unmounts or changes demo.
- Changing the provider in the lobby clears the key field so a key is never sent to the wrong provider.
- Provider response caching is bypassed for LLM calls carrying a visitor key, so a keyed session never reuses a cached server-funded response.
- The server-side key path is opt-in and can be disabled with `REMONA_BYO_ENABLED=off`. It is always disabled when `REMONA_OFFLINE=on`.

## Provider configuration

The server's existing OpenAI-compatible settings choose the endpoints and models:

| Purpose | Provider | Variables |
| --- | --- | --- |
| LLM | OpenAI-compatible | `LLM_BASE_URL`, `LLM_MODEL` |
| LLM | DeepSeek | `DEEPSEEK_BASE_URL`, `DEEPSEEK_MODEL` |
| TTS | OpenAI | `OPENAI_TTS_BASE_URL`, `OPENAI_TTS_MODEL`, `OPENAI_TTS_VOICE` |
| STT | OpenAI | `OPENAI_STT_BASE_URL`, `OPENAI_STT_MODEL` |

`REMONA_BYO_DEFAULT_PROVIDER=deepseek|openai` sets which provider the lobby selects first. A visitor key enables only that provider's capabilities: DeepSeek never receives TTS/STT calls and its key is never forwarded to OpenAI audio endpoints. An OpenAI key opts the session into OpenAI TTS/STT even when the server has `TTS_ENABLED=off`, `STT_CLOUD_PROVIDER=off`, or no server-side provider key.

If the key is missing, invalid, out of credits or the provider rejects it, the session falls back to scripted/offline behavior as far as the flow allows. `GET /api/health` reports:

```json
{
  "byo": {
    "enabled": true,
    "provider": "deepseek",
    "defaultProvider": "deepseek",
    "llm": true,
    "tts": false,
    "stt": false,
    "providers": [
      { "id": "openai", "label": "OpenAI", "llm": true, "tts": true, "stt": true },
      { "id": "deepseek", "label": "DeepSeek", "llm": true, "tts": false, "stt": false }
    ]
  }
}
```

The lobby hides the BYO field when disabled, shows the provider selector when more than one provider is available, and defaults to the configured provider.

## Operational notes

- Do not log request bodies containing `byoKey`; the default Fastify logger does not log bodies.
- If an external TTS worker is used (`REMONA_TTS_WORKER_URL`), an OpenAI BYO key is forwarded over the internal worker request for that synthesis call only and is not logged or stored by the worker. DeepSeek credentials are never sent to the TTS worker.
- Server-side token usage accounting still records usage to the demo's workspace, but never includes the key.
