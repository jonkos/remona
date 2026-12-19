import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chromium } from 'playwright-core';
import { config } from './config.js';
import { normalizeRedactionEntities, piiRedactionInit, redactText } from './redaction.js';
import type { Flow, ScreenDriftResult, ScreenHotspot, ScreenRecord } from './types.js';

export type RecordAction = {
  /** Navigate to this URL (or path relative to the start URL) before capturing. */
  url?: string;
  /** Click the visible interactive element whose text contains this string. */
  clickText?: string;
  /** Optional overrides for the captured screen. */
  title?: string;
  caption?: string;
};

export type RecordScreensInput = {
  startUrl: string;
  actions?: RecordAction[];
  urls?: string[];
  cookies?: Array<Record<string, unknown>>;
  storageState?: { cookies?: Array<Record<string, unknown>>; origins?: Array<Record<string, unknown>> };
  viewport?: { width?: number; height?: number };
  maxScreens?: number;
  waitMs?: number;
  allowedOrigins?: string[];
  /** Blur PII in captured screenshots and redact captured text/hotspot labels. */
  redactPii?: boolean;
  redactionEntities?: unknown;
};

const CLICKABLE =
  'a, button, input, textarea, select, [role="button"], [role="link"], [role="tab"], summary, label';

function cleanText(s: unknown): string {
  return String(s || '')
    .replace(/\s+/g, ' ')
    .trim();
}

function originOf(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

function sameOriginAllowed(url: string, allowed: string[]): boolean {
  return allowed.includes(originOf(url));
}

/** Extract visible clickable rectangles (normalized to the viewport) for a recorded screen. */
async function extractHotspots(page: import('playwright-core').Page): Promise<ScreenHotspot[]> {
  return (await page.evaluate((selector) => {
    const deepAll = (root: Document | ShadowRoot, sel: string): HTMLElement[] => {
      const out: HTMLElement[] = [];
      const walk = (node: Document | ShadowRoot) => {
        out.push(...(Array.from(node.querySelectorAll(sel)) as HTMLElement[]));
        for (const el of Array.from(node.querySelectorAll('*'))) {
          if ((el as HTMLElement).shadowRoot) walk((el as HTMLElement).shadowRoot!);
        }
      };
      walk(root);
      return out;
    };
    const candidates = deepAll(document, selector);
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 800;
    const seen = new Set<string>();
    const out: Array<{
      id: string;
      label: string;
      x: number;
      y: number;
      w: number;
      h: number;
      tag?: string;
    }> = [];
    for (const el of candidates) {
      const r = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      if (r.width < 12 || r.height < 12 || st.visibility === 'hidden' || st.display === 'none') continue;
      if (r.bottom < 0 || r.right < 0 || r.top > vh || r.left > vw) continue;
      const input = el as HTMLInputElement;
      const label = (
        el.innerText ||
        input.value ||
        el.getAttribute('aria-label') ||
        el.getAttribute('placeholder') ||
        el.getAttribute('title') ||
        ''
      )
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 70);
      if (!label) continue;
      const x = Math.max(0, Math.min(1, r.left / vw));
      const y = Math.max(0, Math.min(1, r.top / vh));
      const w = Math.max(0.005, Math.min(1 - x, r.width / vw));
      const h = Math.max(0.005, Math.min(1 - y, r.height / vh));
      if (w <= 0.005 || h <= 0.005) continue;
      const key = `${label}|${x.toFixed(2)}|${y.toFixed(2)}|${w.toFixed(2)}|${h.toFixed(2)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        id: `h${out.length + 1}`,
        label,
        x: Math.round(x * 1000) / 1000,
        y: Math.round(y * 1000) / 1000,
        w: Math.round(w * 1000) / 1000,
        h: Math.round(h * 1000) / 1000,
        tag: el.tagName.toLowerCase(),
      });
      if (out.length >= 30) break;
    }
    return out;
  }, CLICKABLE)) as ScreenHotspot[];
}

/** Link hotspot labels to recorded screen titles so mapped clicks navigate. */
export function linkHotspotsToScreens(screens: ScreenRecord[]): ScreenRecord[] {
  return screens.map((screen) => ({
    ...screen,
    hotspots: (screen.hotspots || []).map((hotspot) => {
      if (hotspot.target) return hotspot;
      const label = cleanText(hotspot.label).toLowerCase();
      if (!label) return hotspot;
      const match = screens.find((other) => {
        if (!other.id || other.id === screen.id) return false;
        const title = cleanText(other.title).toLowerCase();
        if (!title) return false;
        return title === label || (label.length >= 4 && title.includes(label)) || (title.length >= 4 && label.includes(title));
      });
      return match?.id ? { ...hotspot, target: match.id } : hotspot;
    }),
  }));
}

/**
 * Record authenticated screens for a Mapped demo. Runs a real Chromium with
 * optional cookies/storage state, executes a small action plan, saves JPEG
 * screenshots and extracts clickable hotspots. Credentials are used only for
 * this run and never persisted by this module.
 */
export async function recordScreens(input: RecordScreensInput): Promise<{
  screens: ScreenRecord[];
  warnings: string[];
  screenshots: number;
}> {
  if (!input.startUrl) throw new Error('startUrl is required');
  let start: URL;
  try {
    start = new URL(input.startUrl);
  } catch {
    throw new Error('startUrl must be a valid URL');
  }
  if (!/^https?:$/.test(start.protocol)) throw new Error('startUrl must use http or https');
  const allowed = (input.allowedOrigins?.length ? input.allowedOrigins : [start.origin]).map((o) =>
    o.replace(/\/$/, '')
  );
  if (!sameOriginAllowed(start.toString(), allowed)) throw new Error('startUrl origin is not allowed');

  let actions: RecordAction[] = Array.isArray(input.actions) ? input.actions.filter((a) => a && typeof a === 'object') : [];
  if (!actions.length && Array.isArray(input.urls) && input.urls.length) {
    actions = input.urls.map((url) => ({ url: String(url) }));
  }
  if (!actions.length) actions = [{ url: start.toString() }];
  const maxScreens = Math.max(1, Math.min(60, Number(input.maxScreens) || 12));
  if (actions.length > maxScreens) actions = actions.slice(0, maxScreens);
  const waitMs = Math.max(150, Math.min(5000, Number(input.waitMs) || 800));
  const viewport = {
    width: Math.max(800, Math.min(1920, Number(input.viewport?.width) || 1280)),
    height: Math.max(500, Math.min(1200, Number(input.viewport?.height) || 800)),
  };

  const dir = path.join(config.dataDir, 'images');
  fs.mkdirSync(dir, { recursive: true });
  const warnings: string[] = [];
  const screens: ScreenRecord[] = [];

  const browser = await chromium.launch({
    executablePath: config.chromiumPath,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  try {
    const storageState =
      input.storageState && typeof input.storageState === 'object' ? input.storageState : undefined;
    const context = await browser.newContext({ viewport, storageState: storageState as any });
    const redactionEntities = input.redactPii ? normalizeRedactionEntities(input.redactionEntities) : [];
    if (input.redactPii) {
      await context.addInitScript(piiRedactionInit, redactionEntities);
    }
    if (input.cookies?.length && !input.storageState) {
      // addCookies is more forgiving than the storageState validator: allow a
      // plain exported cookie list without requiring an explicit url field.
      const cookies = input.cookies
        .filter((c) => c && typeof c === 'object' && c.name && c.value !== undefined)
        .map((c) => {
          const cookie: Record<string, unknown> = { ...c };
          if (!cookie.domain && !cookie.url) cookie.url = start.toString();
          if (!cookie.path && cookie.domain) cookie.path = '/';
          return cookie;
        });
      await context.addCookies(cookies as any);
    }
    const page = await context.newPage();
    try {
      await page.goto(start.toString(), { waitUntil: 'domcontentloaded', timeout: 30_000 });
      await page.waitForTimeout(waitMs);

      for (let i = 0; i < actions.length; i++) {
        const action = actions[i];
        try {
          if (action.url) {
            const resolved = new URL(action.url, page.url()).toString();
            if (!sameOriginAllowed(resolved, allowed)) {
              warnings.push(`Skipped screen ${i + 1}: ${resolved} is outside allowed origins`);
              continue;
            }
            await page.goto(resolved, { waitUntil: 'domcontentloaded', timeout: 30_000 });
            await page.waitForTimeout(waitMs);
          }
          if (action.clickText) {
            const needle = action.clickText.trim();
            const clicked = await page.evaluate(
              ({ selector, needle }) => {
                const deepAll = (root: Document | ShadowRoot, sel: string): HTMLElement[] => {
                  const out: HTMLElement[] = [];
                  const walk = (node: Document | ShadowRoot) => {
                    out.push(...(Array.from(node.querySelectorAll(sel)) as HTMLElement[]));
                    for (const el of Array.from(node.querySelectorAll('*'))) {
                      if ((el as HTMLElement).shadowRoot) walk((el as HTMLElement).shadowRoot!);
                    }
                  };
                  walk(root);
                  return out;
                };
                deepAll(document, '[data-od-record]').forEach((el) => el.removeAttribute('data-od-record'));
                const els = deepAll(document, selector);
                const norm = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
                const target = norm(needle);
                const scored: Array<{ el: HTMLElement; len: number }> = [];
                for (const el of els) {
                  const r = el.getBoundingClientRect();
                  const s = getComputedStyle(el);
                  if (r.width <= 0 || r.height <= 0 || s.visibility === 'hidden' || s.display === 'none') continue;
                  const input = el as HTMLInputElement;
                  const label = norm(
                    el.innerText ||
                      input.value ||
                      el.getAttribute('aria-label') ||
                      el.getAttribute('placeholder') ||
                      ''
                  );
                  if (label.includes(target)) scored.push({ el, len: label.length });
                }
                if (!scored.length) return false;
                scored.sort((a, b) => a.len - b.len);
                scored[0].el.setAttribute('data-od-record', '1');
                return true;
              },
              { selector: CLICKABLE, needle }
            );
            if (!clicked) {
              warnings.push(`Screen ${i + 1}: click target "${needle}" was not found`);
            } else {
              try {
                await page.locator('[data-od-record="1"]').first().click({ timeout: 4000 });
              } catch {
                await page.evaluate(() =>
                  (() => {
                    const walk = (node: Document | ShadowRoot): HTMLElement | null => {
                      const hit = node.querySelector('[data-od-record="1"]') as HTMLElement | null;
                      if (hit) return hit;
                      for (const el of Array.from(node.querySelectorAll('*'))) {
                        const sr = (el as HTMLElement).shadowRoot;
                        if (sr) {
                          const deep = walk(sr);
                          if (deep) return deep;
                        }
                      }
                      return null;
                    };
                    walk(document)?.click();
                  })()
                );
              }
              await page.waitForTimeout(waitMs);
            }
          }

          const meta = await page.evaluate(() => {
            const text = (document.body.innerText || '').replace(/\s+/g, ' ').trim();
            const h1 = (document.querySelector('h1')?.textContent || '').replace(/\s+/g, ' ').trim();
            const sub = (document.querySelector('h1 + p, h1 ~ p, main p')?.textContent || '')
              .replace(/\s+/g, ' ')
              .trim();
            return {
              title: h1 || document.title || `Screen ${screens.length + 1}`,
              caption: [h1, sub].filter(Boolean).join(' — ').slice(0, 600) || text.slice(0, 600),
              text: text.slice(0, 2000),
            };
          });
          const buf = await page.screenshot({ type: 'jpeg', quality: 78 });
          const file = `map-${randomBytes(6).toString('hex')}.jpg`;
          fs.writeFileSync(path.join(dir, file), buf);
          let hotspots = await extractHotspots(page);
          const redact = (value: string) => (input.redactPii ? redactText(value, redactionEntities).text : value);
          const title = redact(cleanText(action.title || meta.title).slice(0, 100)) || `Screen ${i + 1}`;
          const caption = redact(cleanText(action.caption || meta.caption).slice(0, 600));
          const text = redact(String(meta.text || ''));
          if (input.redactPii) hotspots = hotspots.map((hotspot) => ({ ...hotspot, label: redact(hotspot.label) }));
          screens.push({
            id: `screen-${screens.length + 1}`,
            title,
            image: `/images/${file}`,
            caption,
            text,
            url: page.url(),
            hotspots,
          });
        } catch (err) {
          warnings.push(`Screen ${i + 1} failed: ${(err as Error).message}`);
        }
      }
    } finally {
      await context.close().catch(() => {});
    }
  } finally {
    await browser.close().catch(() => {});
  }
  return { screens: linkHotspotsToScreens(screens), warnings, screenshots: screens.length };
}


const VISUAL_DIFF_THRESHOLD = 0.05;
const VISUAL_THUMB = '48:30';

function visualThumb(buf: Buffer): Buffer | null {
  try {
    return execFileSync(
      'ffmpeg',
      ['-v', 'error', '-i', 'pipe:0', '-vf', `scale=${VISUAL_THUMB}:flags=area`, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'],
      { input: buf, timeout: 8000, maxBuffer: 1_000_000 }
    );
  } catch {
    return null;
  }
}

function visualDiffRatio(a: Buffer, b: Buffer): number | null {
  if (!a.length || a.length !== b.length) return null;
  const pixels = a.length / 3;
  let changed = 0;
  for (let i = 0; i < a.length; i += 3) {
    const delta = (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])) / 3;
    if (delta > 18) changed += 1;
  }
  return changed / pixels;
}

async function screenImageBuffer(image?: string): Promise<Buffer | null> {
  if (!image) return null;
  try {
    if (image.startsWith('/images/')) {
      const file = path.join(config.dataDir, 'images', path.basename(image));
      return fs.existsSync(file) ? fs.readFileSync(file) : null;
    }
    if (image.startsWith('data:')) {
      const match = image.match(/^data:[^;]+;base64,(.*)$/s);
      return match ? Buffer.from(match[1], 'base64') : null;
    }
    if (/^https?:\/\//i.test(image)) {
      const res = await fetch(image, { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) return null;
      return Buffer.from(await res.arrayBuffer());
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Re-open each mapped screen URL and compare the saved hotspot labels with the
 * live page. Detects removed/renamed buttons so the operator can re-record.
 * Also compares a downscaled screenshot against the saved screen image to
 * catch visual-only changes (layout, styling, missing content).
 * Screens without a saved URL fall back to the flow target URL.
 */
export async function checkScreenDrift(flow: Flow): Promise<{
  results: ScreenDriftResult[];
  checkedAt: string;
}> {
  const start = flow.targetUrl || flow.sandbox?.url || '';
  let startOrigin = '';
  try {
    startOrigin = new URL(start).origin;
  } catch {
    /* ignore */
  }
  const allowed = (flow.allowedOrigins?.length ? flow.allowedOrigins : startOrigin ? [startOrigin] : []).map((o) =>
    o.replace(/\/$/, '')
  );
  const results: ScreenDriftResult[] = [];
  const screens = (flow.screens || []).slice(0, 30);
  if (!screens.length) return { results, checkedAt: new Date().toISOString() };
  const browser = await chromium.launch({
    executablePath: config.chromiumPath,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    for (let i = 0; i < screens.length; i++) {
      const screen = screens[i];
      const id = screen.id || `screen-${i + 1}`;
      const title = cleanText(screen.title) || `Screen ${i + 1}`;
      const targetUrl = screen.url || start;
      const baseResult = { screenId: id, title, url: targetUrl, hotspotCount: (screen.hotspots || []).length };
      if (!targetUrl) {
        results.push({ ...baseResult, status: 'unreachable', missingHotspots: [], detail: 'No saved URL' });
        continue;
      }
      let parsed: URL;
      try {
        parsed = new URL(targetUrl);
      } catch {
        results.push({ ...baseResult, status: 'unreachable', missingHotspots: [], detail: 'Invalid saved URL' });
        continue;
      }
      if (!/^https?:$/.test(parsed.protocol) || (allowed.length && !allowed.includes(parsed.origin))) {
        results.push({ ...baseResult, status: 'unreachable', missingHotspots: [], detail: 'URL is outside allowed origins' });
        continue;
      }
      try {
        await page.goto(parsed.toString(), { waitUntil: 'domcontentloaded', timeout: 25_000 });
        await page.waitForTimeout(700);
        const meta = await page.evaluate((selector) => {
          const deepAll = (root: Document | ShadowRoot, sel: string): HTMLElement[] => {
            const out: HTMLElement[] = [];
            const walk = (node: Document | ShadowRoot) => {
              out.push(...(Array.from(node.querySelectorAll(sel)) as HTMLElement[]));
              for (const el of Array.from(node.querySelectorAll('*'))) {
                if ((el as HTMLElement).shadowRoot) walk((el as HTMLElement).shadowRoot!);
              }
            };
            walk(root);
            return out;
          };
          const els = deepAll(document, selector);
          const vw = window.innerWidth || 1280;
          const vh = window.innerHeight || 800;
          const labels: string[] = [];
          for (const el of els) {
            const r = el.getBoundingClientRect();
            const st = getComputedStyle(el);
            if (r.width < 12 || r.height < 12 || st.visibility === 'hidden' || st.display === 'none') continue;
            if (r.bottom < 0 || r.right < 0 || r.top > vh || r.left > vw) continue;
            const input = el as HTMLInputElement;
            const label = (
              el.innerText ||
              input.value ||
              el.getAttribute('aria-label') ||
              el.getAttribute('placeholder') ||
              el.getAttribute('title') ||
              ''
            )
              .replace(/\s+/g, ' ')
              .trim()
              .toLowerCase()
              .slice(0, 70);
            if (label) labels.push(label);
            if (labels.length >= 400) break;
          }
          const h1 = (document.querySelector('h1')?.textContent || '').replace(/\s+/g, ' ').trim();
          return { labels, titleNow: h1 || document.title || '' };
        }, CLICKABLE);
        const currentLabels = new Set(meta.labels);
        const missing: string[] = [];
        for (const hotspot of screen.hotspots || []) {
          const label = cleanText(hotspot.label).toLowerCase();
          if (!label) continue;
          let found = currentLabels.has(label);
          if (!found) {
            // Labels may include surrounding whitespace or extra icon text; allow containment matches.
            for (const current of currentLabels) {
              if (current.includes(label) || (label.length >= 4 && label.includes(current))) {
                found = true;
                break;
              }
            }
          }
          if (!found) missing.push(hotspot.label || hotspot.id);
        }
        let visual: ScreenDriftResult['visual'];
        const baseline = await screenImageBuffer(screen.image);
        if (!baseline) {
          visual = { status: 'unavailable', detail: 'No saved baseline screenshot image' };
        } else {
          try {
            const currentShot = await page.screenshot({ type: 'jpeg', quality: 72 });
            const baselineThumb = visualThumb(baseline);
            const currentThumb = visualThumb(currentShot);
            if (!baselineThumb || !currentThumb) {
              visual = { status: 'unavailable', detail: 'Could not decode screenshots (ffmpeg required)' };
            } else {
              const ratio = visualDiffRatio(baselineThumb, currentThumb);
              visual =
                ratio === null
                  ? { status: 'unavailable', detail: 'Screenshot sizes could not be compared' }
                  : {
                      status: ratio >= VISUAL_DIFF_THRESHOLD ? 'changed' : 'same',
                      diffRatio: Math.round(ratio * 1000) / 1000,
                      ...(ratio >= VISUAL_DIFF_THRESHOLD ? { detail: `${Math.round(ratio * 100)}% of pixels changed` } : {}),
                    };
            }
          } catch (err) {
            visual = { status: 'unavailable', detail: (err as Error).message.slice(0, 120) };
          }
        }
        const visualChanged = visual?.status === 'changed';
        const status: ScreenDriftResult['status'] = missing.length > 0 || visualChanged ? 'changed' : 'ok';
        const details = [
          ...(missing.length > 0 ? ['Some hotspot labels are no longer on the page'] : []),
          ...(visualChanged && visual?.detail ? [`Visual: ${visual.detail}`] : []),
        ];
        results.push({
          ...baseResult,
          status,
          missingHotspots: missing.slice(0, 20),
          titleNow: meta.titleNow.slice(0, 100),
          ...(visual ? { visual } : {}),
          ...(status === 'changed' ? { detail: details.join(' · ') } : {}),
        });
      } catch (err) {
        results.push({
          ...baseResult,
          status: 'unreachable',
          missingHotspots: [],
          detail: (err as Error).message.slice(0, 200),
        });
      }
    }
    await context.close().catch(() => {});
  } finally {
    await browser.close().catch(() => {});
  }
  return { results, checkedAt: new Date().toISOString() };
}
