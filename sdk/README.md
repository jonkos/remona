# Remona SDK v1

Typed JavaScript SDK and React component for embedding a Remona demo with events.

> **License:** MIT (see [LICENSE](LICENSE)); the Remona server and dashboard are AGPL-3.0-or-later. See the repository [LICENSING.md](../LICENSING.md).

Served by every Remona instance:

- `/sdk/remona.js` — browser UMD bundle (`window.Remona`)
- `/sdk/remona.d.ts` — TypeScript types for options, instances, events and global `window.Remona`
- `/sdk/react/RemonaDemo.tsx` — typed React wrapper (loads `/sdk/remona.js` automatically)
- `/sdk/react/RemonaDemo.d.ts` — declarations for the React wrapper

## Vanilla JavaScript

```html
<div id="demo" style="height:720px"></div>
<script src="https://remona.example.com/sdk/remona.js"></script>
<script>
  const embed = Remona.create({
    demo: 'acme-demo',
    origin: 'https://remona.example.com',
    mount: '#demo',              // omit for the floating launcher
    label: 'Talk to the demo agent',
    askEmail: false,
    user: { uid: 'u_1', email: 'ana@example.com', name: 'Ana', company: 'Acme' },
    tags: { plan: 'pro', source: 'help-center' },
    forward: ['plan'],           // extra host-page query params to forward as tags
  });

  embed.on('ready', () => console.log('Demo ready'));
  embed.on('phase', ({ phase }) => console.log('Phase:', phase)); // lobby | call | done
  embed.on('lead', (lead) => console.log('Lead captured', lead));
  embed.on('rating', ({ rating }) => console.log('Rating', rating));
  embed.on('handoff', ({ reason }) => console.log('Human requested', reason));
  embed.on('open', () => console.log('Opened'));
  embed.on('close', () => console.log('Closed'));
</script>
```

### Options

| Option | Default | Description |
| --- | --- | --- |
| `demo` | required | Demo slug, token or id |
| `origin` | script origin / current origin | Remona instance origin |
| `mount` | floating launcher | CSS selector or element for inline mode |
| `mode` | `inline` when `mount` is set, otherwise `floating` | `inline` or `floating` |
| `label` | `Talk to the demo agent` | Launcher button text (also title fallback) |
| `title` | `label` | Iframe title |
| `askEmail` | `false` | Ask for email before the call starts |
| `user` | global `window.remonaUser` / `opendemoUser` / `cedricUser` | `{ uid, email, name, company }` |
| `tags` | `{}` | Extra `tag_*` query params forwarded to the session source |
| `forward` | `[]` | Host-page query params to forward as tags (all `utm_*` are always forwarded) |
| `params` | `{}` | Extra query params appended to the iframe URL |
| `branding` | `true` | Fetch workspace white-label colors for the floating launcher |
| `autoIdentify` | `true` | Send identity to the demo iframe on load |

### Instance

- `open()`, `close()` — show/hide the floating overlay (for inline mode, `open()` mounts if needed)
- `start()` — start the call (opens the floating overlay first if needed)
- `identify(user)` — update visitor identity and notify the running iframe
- `reload()` — rebuild the iframe URL from current context
- `destroy()` — remove listeners, iframe, launcher and overlay
- `on(event, handler)` → unsubscribe function; `off(event, handler?)`
- `iframe`, `isOpen`, `element`, `demo`, `origin`, `mode`, `version`

### Events

`open`, `close`, `ready` (phase `lobby`), `phase` (`{ phase }` where phase is `lobby | call | done`), `start` (phase `call`), `end` (phase `done`), `lead` (`{ email, name?, note? }`), `rating` (`{ rating }`), `handoff` (`{ reason? }`), `message` (raw iframe postMessage payload).

Phase, lead, rating and handoff events are sent by the demo widget via `postMessage`. The legacy `/embed.js` script tag also forwards them as DOM CustomEvents (`remona:phase`, `remona:ready`, `remona:start`, `remona:end`, `remona:event`, `remona:lead.submitted`, `remona:rating.submitted`, `remona:handoff.requested`, plus `opendemo:*` aliases).

## React

Copy `sdk/react/RemonaDemo.tsx` (and `sdk/remona.d.ts`) into your React app, or import it from the Remona repository:

```tsx
import { RemonaDemo } from './sdk/react/RemonaDemo';

export function Page() {
  return (
    <RemonaDemo
      demo="acme-demo"
      origin="https://remona.example.com"
      style={{ height: 720 }}
      user={{ email: 'ana@example.com', name: 'Ana' }}
      onReady={() => console.log('ready')}
      onPhase={(phase) => console.log(phase)}
      onLead={(lead) => console.log('lead', lead)}
      onRating={(rating) => console.log('rating', rating)}
      onHandoff={(reason) => console.log('handoff', reason)}
      onError={(err) => console.error(err)}
    />
  );
}
```

The React wrapper loads `/sdk/remona.js` from `origin` automatically (set `autoLoad={false}` if you already loaded it). It renders an inline container by default; pass `mode="floating"` for the launcher. It is client-side only (the script tag is injected in `useEffect`).

## Self-hosting and CSP

- SDK assets are served from `/sdk/*` by the Remona server.
- The host page only needs `script-src` for your Remona origin if you use a strict CSP.
- `/d/*` responses allow framing (`frame-ancestors *`); admin/site pages do not.
- The iframe uses `allow="microphone; fullscreen; clipboard-write"`.

Typecheck the SDK sources with `pnpm build:sdk` (`tsc -p tsconfig.sdk.json`); `pnpm build` runs it together with the web and server builds.
