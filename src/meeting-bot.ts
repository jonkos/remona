import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type BrowserContext, type Locator, type Page } from 'playwright-core';
import { config } from './config.js';
import type { MeetingBotActionState, MeetingBotActions, MeetingPlatform } from './types.js';

export type MeetingBotActionType = keyof MeetingBotActions;

export type MeetingBotResult = {
  ok: boolean;
  joined: boolean;
  stopped?: boolean;
  title?: string;
  finalUrl?: string;
  error?: string;
  actions?: MeetingBotActions;
};

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
/** Platform-specific selectors layered on top of the generic meeting selectors. */
export const MEETING_PLATFORM_ADAPTERS: Record<MeetingPlatform, {
  nameSelectors: string[];
  joinLabels: string[];
  chatSelectors: string[];
  screenShareSelectors: string[];
}> = {
  meet: {
    nameSelectors: ['input[jsname="YPqjbf"]', 'input[aria-label="Your name"]', 'input[placeholder="Your name"]'],
    joinLabels: ['join now', 'ask to join'],
    chatSelectors: ['textarea[aria-label*="Send a message" i]', 'textarea[aria-label*="message" i]'],
    screenShareSelectors: ['button[aria-label*="Present now" i]', 'button[aria-label*="present" i]'],
  },
  zoom: {
    nameSelectors: ['input[aria-label*="Your Name" i]', 'input[placeholder*="Your Name" i]', 'input[id*="displayName" i]'],
    joinLabels: ['join', 'join meeting', 'join with computer audio'],
    chatSelectors: ['textarea[placeholder*="Type message here" i]', 'input[placeholder*="Type message here" i]', '[contenteditable="true"][aria-label*="chat" i]'],
    screenShareSelectors: ['button[aria-label*="Share" i]', 'button[aria-label*="Share Screen" i]', '[aria-label*="Share Screen" i]'],
  },
  teams: {
    nameSelectors: ['input[data-tid="display-name-input"]', 'input[placeholder*="name" i]', 'input[aria-label*="name" i]'],
    joinLabels: ['join now', 'join meeting', 'join'],
    chatSelectors: ['[data-tid="message-pane-input"]', 'div[contenteditable="true"][role="textbox"]', 'textarea[aria-label*="message" i]'],
    screenShareSelectors: ['button[data-tid="share-screen-button"]', 'button[aria-label*="Share content" i]', 'button[aria-label*="Share" i]'],
  },
  custom: {
    nameSelectors: [],
    joinLabels: [],
    chatSelectors: [],
    screenShareSelectors: [],
  },
};


async function fillDisplayName(page: Page, name: string, extraSelectors: string[] = []): Promise<boolean> {
  const selectors = [
    ...extraSelectors,
    'input[aria-label*="name" i]',
    'input[placeholder*="name" i]',
    'input[name="name"]',
    'input[id*="name" i]',
    'input[type="text"]',
  ];
  for (const selector of selectors) {
    const inputs = page.locator(selector);
    const count = Math.min(await inputs.count().catch(() => 0), 12);
    for (let i = 0; i < count; i++) {
      const input = inputs.nth(i);
      if (!(await input.isVisible().catch(() => false))) continue;
      const current = await input.inputValue().catch(() => '');
      if (current.trim()) return true;
      await input.fill(name).catch(() => {});
      return true;
    }
  }
  return false;
}

async function clickJoin(page: Page, extraLabels: string[] = []): Promise<boolean> {
  const labels = [...new Set([...extraLabels, 'join now', 'join meeting', 'ask to join', 'join', 'start meeting'])];
  const buttons = page.locator('button');
  const count = Math.min(await buttons.count().catch(() => 0), 40);
  let fallback: ReturnType<typeof buttons.nth> | null = null;
  for (let i = 0; i < count; i++) {
    const button = buttons.nth(i);
    if (!(await button.isVisible().catch(() => false))) continue;
    const text = (await button.innerText().catch(() => '')).replace(/\s+/g, ' ').trim().toLowerCase();
    if (!text) continue;
    if (labels.includes(text)) {
      await button.click({ timeout: 4000 }).catch(() => {});
      return true;
    }
    if (!fallback && labels.some((label) => text.includes(label))) fallback = button;
  }
  if (fallback) {
    await fallback.click({ timeout: 4000 }).catch(() => {});
    return true;
  }
  return false;
}

async function waitForJoin(page: Page, timeoutMs: number, signal: AbortSignal): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline && !signal.aborted) {
    if (page.isClosed()) return false;
    const joined = await page
      .evaluate(() => {
        if (document.body?.dataset?.joined === '1') return true;
        if (document.querySelector('[data-meeting-joined]')) return true;
        const text = (document.body?.innerText || '').slice(0, 60_000);
        return /(you joined|you are in the meeting|leave (call|meeting)|leave room|meeting details|chat with everyone)/i.test(text);
      })
      .catch(() => false);
    if (joined) return true;
    await sleep(500);
  }
  return false;
}

async function firstVisible(page: Page, selectors: string[]): Promise<Locator | null> {
  for (const selector of selectors) {
    const items = page.locator(selector);
    const count = Math.min(await items.count().catch(() => 0), 20);
    for (let i = 0; i < count; i++) {
      const item = items.nth(i);
      if (await item.isVisible().catch(() => false)) return item;
    }
  }
  return null;
}

const CHAT_INPUT_SELECTORS = [
  'textarea[aria-label*="chat" i]',
  'textarea[aria-label*="message" i]',
  'textarea[placeholder*="message" i]',
  'input[aria-label*="chat" i]',
  'input[aria-label*="message" i]',
  'input[placeholder*="message" i]',
  '[contenteditable="true"][aria-label*="message" i]',
  '[contenteditable="true"][role="textbox"]',
  'textarea',
];

async function postChatMessage(page: Page, text: string, extraSelectors: string[] = []): Promise<MeetingBotActionState> {
  const selectors = [...extraSelectors, ...CHAT_INPUT_SELECTORS];
  try {
    let input = await firstVisible(page, selectors);
    if (!input) {
      const toggle = await firstVisible(page, [
        'button[aria-label*="chat" i]',
        'button[aria-label*="message" i]',
        'button[data-tooltip*="chat" i]',
        'button:has-text("Chat")',
        'button:has-text("Messages")',
      ]);
      if (toggle) {
        await toggle.click({ timeout: 4000 }).catch(() => {});
        await sleep(500);
        input = await firstVisible(page, selectors);
      }
    }
    if (!input) {
      return { attempted: true, ok: false, error: 'Chat input not found on the meeting page.' };
    }
    const tag = await input.evaluate((el) => el.tagName.toLowerCase()).catch(() => '');
    if (tag === 'input' || tag === 'textarea') {
      await input.fill(text);
    } else {
      await input.click({ timeout: 4000 });
      await page.keyboard.type(text);
    }
    await input.press('Enter').catch(() => {});
    await sleep(250);
    if (tag === 'input' || tag === 'textarea') {
      const left = await input.inputValue().catch(() => '');
      if (left.trim()) {
        const send = await firstVisible(page, [
          'button[aria-label*="send" i]',
          'button[data-tooltip*="send" i]',
          'button:has-text("Send")',
        ]);
        if (send) await send.click({ timeout: 3000 }).catch(() => {});
      }
    }
    return { attempted: true, ok: true };
  } catch (err) {
    return { attempted: true, ok: false, error: (err as Error)?.message || String(err) };
  }
}

async function startScreenShare(page: Page, extraSelectors: string[] = []): Promise<MeetingBotActionState> {
  try {
    const trigger = await firstVisible(page, [
      ...extraSelectors,
      'button[aria-label*="present" i]',
      'button[aria-label*="share screen" i]',
      'button[aria-label*="share" i]',
      'button[data-tooltip*="present" i]',
      'button:has-text("Present now")',
      'button:has-text("Present")',
      'button:has-text("Share screen")',
    ]);
    if (!trigger) {
      return { attempted: true, ok: false, error: 'Screen share control not found on the meeting page.' };
    }
    await trigger.click({ timeout: 4000 });
    await sleep(500);
    const choice = await firstVisible(page, [
      'button:has-text("Entire screen")',
      '[role="menuitem"]:has-text("Entire screen")',
      '[role="option"]:has-text("Entire screen")',
      'button:has-text("Screen")',
    ]);
    if (choice) {
      await choice.click({ timeout: 3000 }).catch(() => {});
      await sleep(300);
    }
    const confirm = await firstVisible(page, [
      'button:has-text("Start sharing")',
      '[role="dialog"] button:has-text("Share")',
      '[role="dialog"] button:has-text("Start")',
      'button[aria-label="Share"]',
    ]);
    if (confirm) await confirm.click({ timeout: 3000 }).catch(() => {});
    await sleep(300);
    return { attempted: true, ok: true };
  } catch (err) {
    return { attempted: true, ok: false, error: (err as Error)?.message || String(err) };
  }
}

const MEETING_AUDIO_CAPTURE_INIT = `(() => {
  if (window.__remonaMeetingAudioInit) return;
  window.__remonaMeetingAudioInit = true;
  const OrigPC = window.RTCPeerConnection;
  if (!OrigPC) return;
  let ctx = null;
  let dest = null;
  let recorder = null;
  let started = false;
  let stopped = false;
  const connected = new WeakSet();
  function ensure() {
    if (ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    dest = ctx.createMediaStreamDestination();
  }
  function pickMime() {
    const list = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
    for (const m of list) if (window.MediaRecorder && MediaRecorder.isTypeSupported(m)) return m;
    return '';
  }
  function send(data) {
    if (!data || !data.size || typeof window.__remonaMeetingChunk !== 'function') return;
    const reader = new FileReader();
    reader.onloadend = () => {
      try {
        const s = String(reader.result || '');
        const i = s.indexOf(',');
        if (i < 0) return;
        window.__remonaMeetingChunk({
          base64: s.slice(i + 1),
          mime: (recorder && recorder.mimeType) || 'audio/webm',
        }).catch(() => {});
      } catch (e) {}
    };
    reader.readAsDataURL(data);
  }
  function startRecorder() {
    if (started || stopped || !dest) return;
    const MR = window.MediaRecorder;
    if (!MR) return;
    try {
      const mime = pickMime();
      recorder = mime ? new MR(dest.stream, { mimeType: mime }) : new MR(dest.stream);
      recorder.ondataavailable = (e) => send(e.data);
      recorder.start(2500);
      started = true;
    } catch (e) {}
  }
  function attach(stream) {
    if (!stream || connected.has(stream) || !stream.getAudioTracks || !stream.getAudioTracks().length) return;
    try {
      ensure();
      if (!ctx || !dest) return;
      const src = ctx.createMediaStreamSource(stream);
      src.connect(dest);
      connected.add(stream);
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      startRecorder();
    } catch (e) {}
  }
  function wrap(target) {
    return new Proxy(target, {
      construct(T, args, newTarget) {
        const pc = Reflect.construct(T, args, newTarget);
        pc.addEventListener('track', (ev) => {
          if (!ev || !ev.track || ev.track.kind !== 'audio') return;
          const stream = (ev.streams && ev.streams[0]) || new MediaStream([ev.track]);
          attach(stream);
        });
        return pc;
      },
    });
  }
  try { window.RTCPeerConnection = wrap(OrigPC); } catch (e) {}
  window.__remonaMeetingStopCapture = () => {
    stopped = true;
    try { if (recorder && recorder.state !== 'inactive') recorder.stop(); } catch (e) {}
  };
})();`;

/**
 * Join a meeting page as a browser participant with a display name, stay for
 * the configured duration (or until the signal aborts), then leave.
 *
 * Optional engagement controls after joining:
 * - chatMessage: posts a chat message through the meeting UI
 * - audioFile: injected as the browser microphone via Chromium's fake audio capture
 * - shareScreen: clicks the meeting's present/share control (Chromium auto-selects Entire screen)
 *
 * Audio/screen-share injection is best effort and depends on the platform's media UI.
 */
export async function runMeetingBot(opts: {
  url: string;
  platform?: MeetingPlatform;
  displayName: string;
  durationMinutes: number;
  signal: AbortSignal;
  joinTimeoutMs?: number;
  chatMessage?: string;
  audioFile?: string;
  shareScreen?: boolean;
  /** Capture remote meeting audio (WebRTC tracks) as WebM/Opus chunks for transcription. */
  captureAudio?: boolean;
  onAudioChunk?: (chunk: Buffer, mime: string) => void;
  onJoined?: (info: { title: string; url: string }) => void;
  onAction?: (type: MeetingBotActionType, state: MeetingBotActionState) => void;
}): Promise<MeetingBotResult> {
  let browser: Browser | null = null;
  let context: BrowserContext | null = null;
  try {
    const args = [
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      '--autoplay-policy=no-user-gesture-required',
    ];
    if (!opts.captureAudio) args.push('--mute-audio');
    if (opts.audioFile) args.push(`--use-file-for-fake-audio-capture=${opts.audioFile}`);
    if (opts.shareScreen) {
      args.push(
        '--auto-select-desktop-capture-source=Entire screen',
        '--enable-usermedia-screen-capturing',
        '--allow-http-screen-capture'
      );
    }
    browser = await chromium.launch({
      executablePath: config.chromiumPath,
      headless: true,
      args,
    });
    context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      permissions: ['microphone', 'camera'],
    });
    if (opts.captureAudio) {
      await context.exposeBinding('__remonaMeetingChunk', async (_source: any, payload: any) => {
        try {
          const raw = String(payload?.base64 || '');
          if (!raw) return;
          const chunk = Buffer.from(raw, 'base64');
          if (chunk.length) opts.onAudioChunk?.(chunk, String(payload?.mime || 'audio/webm'));
        } catch {
          /* ignore malformed chunks */
        }
      });
      await context.addInitScript(MEETING_AUDIO_CAPTURE_INIT);
    }
    const page = await context.newPage();
    await page.goto(opts.url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    if (opts.signal.aborted) return { ok: true, joined: false, stopped: true };
    await sleep(1200);
    if (opts.signal.aborted) return { ok: true, joined: false, stopped: true };
    const adapter = MEETING_PLATFORM_ADAPTERS[opts.platform || 'custom'] || MEETING_PLATFORM_ADAPTERS.custom;
    await fillDisplayName(page, opts.displayName || 'Remona', adapter.nameSelectors);
    await clickJoin(page, adapter.joinLabels);
    const joined = await waitForJoin(page, opts.joinTimeoutMs || config.meetingBotJoinTimeoutMs, opts.signal);
    if (!joined) {
      if (opts.signal.aborted) return { ok: true, joined: false, stopped: true };
      const bodyText = await page.evaluate(() => (document.body?.innerText || '').slice(0, 3000)).catch(() => '');
      const waiting = /waiting|ask to join|let you in|admit/i.test(bodyText);
      return {
        ok: false,
        joined: false,
        error: waiting
          ? 'Waiting for a meeting host to admit the bot.'
          : 'Join button clicked, but the meeting did not confirm the bot joined.',
      };
    }
    const info = { title: await page.title().catch(() => ''), url: page.url() };
    opts.onJoined?.(info);
    const actions: MeetingBotActions = {};
    const record = (type: MeetingBotActionType, state: MeetingBotActionState) => {
      actions[type] = state;
      opts.onAction?.(type, state);
    };

    if (opts.audioFile) {
      record(
        'audio',
        fs.existsSync(opts.audioFile)
          ? { attempted: true, ok: true, file: path.basename(opts.audioFile) }
          : { attempted: true, ok: false, error: 'Audio file was not found on disk.' }
      );
    }
    if (opts.chatMessage != null && String(opts.chatMessage).trim()) {
      await sleep(400);
      record('chat', await postChatMessage(page, String(opts.chatMessage).trim(), adapter.chatSelectors));
    }
    if (opts.shareScreen) {
      await sleep(400);
      record('screenShare', await startScreenShare(page, adapter.screenShareSelectors));
    }

    const deadline = Date.now() + Math.max(1, Math.min(120, opts.durationMinutes)) * 60_000;
    while (!opts.signal.aborted && Date.now() < deadline) {
      if (page.isClosed()) break;
      await sleep(500);
    }
    if (opts.captureAudio) {
      await page.evaluate(() => (window as any).__remonaMeetingStopCapture?.()).catch(() => {});
      await sleep(700);
    }
    return {
      ok: true,
      joined: true,
      ...(opts.signal.aborted ? { stopped: true } : {}),
      title: info.title,
      finalUrl: page.url(),
      ...(Object.keys(actions).length ? { actions } : {}),
    };
  } catch (err) {
    return { ok: false, joined: false, error: (err as Error)?.message || String(err) };
  } finally {
    await context?.close().catch(() => {});
    await browser?.close().catch(() => {});
  }
}
