# Voice Studio

Voice Studio brings voice profiles, cloning samples, consent records, brand pronunciations and reusable brand voice presets into one place under **Dashboard → Voice Studio**.

## Voice profiles and samples

- **Built-in voice**: create a `kokoro` profile (English/multilingual, e.g. `af_heart`, `af_bella`) or a `piper` profile (Serbian). No sample or consent is required.
- **Zero-shot clone (ZipVoice)**: upload a clean WAV/MP3/M4A/OGG/WebM sample with one speaker and provide its exact transcript. A **30–60 s** sample is recommended. Remona measures the uploaded sample and stores `sampleDurationSeconds` plus `sampleQuality` (`short` under 30 s, `ideal` 30–60 s, `long` over 60 s) on the profile. Short samples are still accepted for compatibility but clone less reliably.
- **RVC conversion**: upload a trained `.pth` model (and optional `.index`), pick a Kokoro base voice and pitch, and record consent.
- **Consent**: cloning (ZipVoice/RVC) requires `consent: true` and `consentConfirmedBy`. The consent record stores who confirmed, when and the statement; it can be revoked from Voice Studio or `POST /api/voices/:id/consent/revoke`. Revoked clones are blocked from TTS and from being applied as a brand voice.

## Brand voice presets

A brand voice preset is a reusable bundle stored on the workspace:

- name, description and tone;
- primary language and optional primary voice profile (system default voice when omitted);
- a brand pronunciation dictionary (`{from, to}`), e.g. `Remona = Reh-MOH-nah`, applied only to spoken audio;
- optional preview/sample text;
- multilingual variants: language + optional voice profile per language.

Start from a built-in template (Product expert, Warm consultative, Executive brief, Serbian host) or build a custom preset. Applying a preset to a demo writes the matching voice profile, language and pronunciation dictionary into the demo. The demo editor also has a **Brand voice preset** selector that applies the same settings to the form.

### API

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/brand-voices` | List presets, built-in templates and supported languages |
| `GET` | `/api/brand-voices/:id` | Read one preset |
| `POST` | `/api/brand-voices` | Create a preset (`name`, `language`, optional `voiceProfileId`, `tone`, `description`, `sampleText`, `pronunciations`, `variants`) |
| `PATCH` | `/api/brand-voices/:id` | Update fields partially; `pronunciationsText` accepts `written = spoken` lines |
| `DELETE` | `/api/brand-voices/:id` | Delete a preset |
| `POST` | `/api/brand-voices/:id/preview` | Synthesize `{ language?, text? }` using the matching variant and pronunciation dictionary; returns `audio/wav` with `X-Brand-Voice`, `X-Brand-Voice-Language`, `X-TTS-Engine`, `X-TTS-Voice` headers |
| `POST` | `/api/brand-voices/:id/apply` | Apply `{ flowId, language? }` to a demo; resolves the variant by base language, falls back to system default when no variant exists |

Preview and apply use the existing local Kokoro/Piper/ZipVoice/RVC pipeline. When TTS is unavailable for the selected language/profile, preview returns `404` with a clear message.

## Example

```bash
curl -X POST "$REMONA_URL/api/brand-voices" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Acme Product Voice",
    "language": "en",
    "voiceProfileId": "PROFILE_ID",
    "tone": "Warm, concise",
    "sampleText": "Hi, welcome to Acme. Let me show you how Remona works.",
    "pronunciations": [{ "from": "Remona", "to": "Reh-MOH-nah" }],
    "variants": [{ "language": "sr", "voiceProfileId": "SERBIAN_PROFILE_ID" }]
  }'
```

## Notes

- Deleting a voice profile removes it from brand voice presets and demos that referenced it.
- Voice previews and cloned voices remain subject to the existing consent and offline/self-hosted rules in `docs/VOICE-CONSENT.md`.
