# Localization Studio

Localization Studio turns one demo into multiple language variants from **Dashboard → Edit demo → Localization**.

Each variant stores:

- translated opening, headline, CTA label and script steps;
- translated screen titles, captions and narration text;
- a language direction (`ltr` / `rtl`);
- optional voice profile for that language;
- generated SRT captions;
- localized UI screenshots (translated title/caption overlay on each source screen, with hotspots preserved);
- localized share links that open the demo in the chosen language.

## Creating a localization

1. Open a demo in the editor and go to **Localization**.
2. Pick a language and optional voice profile.
3. Choose whether to generate localized screenshots and a localized link.
4. Click **Create localization**.

When an LLM is configured, Remona translates the script, steps and screens. Without an LLM it creates an editable source copy and marks `translationSource: "source"`; edit the script fields and click **Save translations** to produce a manual translation.

The same endpoint accepts manual translations:

```json
{
  "language": "ar",
  "label": "Arabic",
  "screenshots": true,
  "createLink": true,
  "script": {
    "opening": "مرحبا بكم في عرض Acme.",
    "headline": "شاهد Acme أثناء العمل",
    "ctaLabel": "احجز مكالمة",
    "steps": ["افتح لوحة التحكم.", "أنشئ أول فاتورة."],
    "screens": [{ "title": "لوحة التحكم", "caption": "كل فواتيرك في مكان واحد", "text": "تعرض اللوحة كل الفواتير." }]
  }
}
```

## Runtime

- `GET /api/d/:key?lang=es` returns the localized script, screens, language and `direction`.
- Localized links (`/l/<code>`) redirect with `lang=<language>&remona_link=<code>`; the session stores the target language and the WebSocket agent uses the localized script/screens.
- The widget sets `dir` and `lang` on the demo page; RTL languages (`ar`, `he`, `fa`, `ur`, `yi`) render right-to-left.
- A localized link carries the same click/session statistics as any named link.

## API

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/flows/:id/localizations` | List variants, links and available TTS languages |
| `POST` | `/api/flows/:id/localizations` | Create a variant (`language`, optional `label`, `voiceProfileId`, `script`, `screenshots`, `createLink`) |
| `PATCH` | `/api/flows/:id/localizations/:locId` | Update translations/voice; refreshes captions and screenshots when requested |
| `DELETE` | `/api/flows/:id/localizations/:locId` | Delete the variant and its main localized link |
| `POST` | `/api/flows/:id/localizations/:locId/preview` | Synthesize localized opening/text with local TTS; returns WAV with `X-Localization-Language`, `X-Localization-Direction`, `X-TTS-Engine`, `X-TTS-Voice` |
| `POST` | `/api/flows/:id/localizations/:locId/link` | Create an additional localized share link |
| `POST` | `/api/flows/:id/localizations/:locId/video` | Queue a localized promo video using the variant's script, screenshots and captions |

Generated files live under `DATA_DIR/captions/loc-<id>.srt` and `DATA_DIR/images/loc-*.jpg`; captions are served at `/captions/<name>`.

## Notes

- Localized screenshots are rendered in Chromium at the source image's aspect ratio with a translated bottom overlay and the original hotspots preserved.
- Video export with a localization uses the localized flow (`localizationLanguage`) through the same durable video queue.
- Adding a localization for the demo's base language or a duplicate language returns `400` / `409`.
