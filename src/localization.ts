import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { chromium } from 'playwright-core';
import { config } from './config.js';
import { chat, llmConfigured } from './llm.js';
import { mirrorFileToS3 } from './object-storage.js';
import type {
  Flow,
  FlowLocalization,
  FlowLocalizationScreen,
  FlowStep,
  LocalizationTranslationSource,
} from './types.js';

export const LOCALIZATION_LANGUAGES = [
  'en', 'sr', 'de', 'fr', 'es', 'it', 'pt', 'nl', 'pl', 'cs', 'sk', 'hu', 'ro', 'bg', 'hr', 'sl',
  'ru', 'uk', 'tr', 'el', 'he', 'ar', 'hi', 'ja', 'ko', 'zh', 'sv', 'da', 'fi', 'no', 'id', 'vi', 'th',
];

export const RTL_LANGUAGES = new Set(['ar', 'he', 'fa', 'ur', 'yi']);

export function baseLanguage(value: unknown): string {
  return String(value || '').trim().toLowerCase().replace('_', '-').split('-')[0];
}

export function supportedLanguage(value: unknown): string | null {
  const raw = String(value || '').trim().toLowerCase().replace('_', '-');
  if (!raw) return null;
  const base = raw.split('-')[0];
  return LOCALIZATION_LANGUAGES.includes(base) ? raw.slice(0, 16) : null;
}

export function directionForLanguage(language: string | undefined): 'ltr' | 'rtl' {
  return RTL_LANGUAGES.has(baseLanguage(language)) ? 'rtl' : 'ltr';
}

export function findLocalization(flow: Flow, language: string | undefined): FlowLocalization | undefined {
  const wanted = baseLanguage(language);
  if (!wanted) return undefined;
  return (flow.localizations || []).find((loc) => baseLanguage(loc.language) === wanted);
}

/** Return a demo copy with the localized script, screens and voice for a language. */
export function localizedFlow(flow: Flow, language: string | undefined): Flow {
  const loc = findLocalization(flow, language);
  if (!loc) return flow;
  const baseScreens = flow.screens || [];
  const screens: FlowLocalization['screens'] = loc.screens?.length
    ? loc.screens.map((screen, index) => {
        const base = baseScreens.find((item) => screen.id && item.id === screen.id) || baseScreens[index];
        return {
          ...(screen.id || base?.id ? { id: screen.id || base?.id } : {}),
          ...(screen.title !== undefined ? { title: screen.title } : base?.title !== undefined ? { title: base.title } : {}),
          ...(screen.caption !== undefined ? { caption: screen.caption } : base?.caption !== undefined ? { caption: base.caption } : {}),
          ...(screen.text !== undefined ? { text: screen.text } : base?.text !== undefined ? { text: base.text } : {}),
          ...(screen.image || base?.image ? { image: screen.image || base?.image } : {}),
          ...(screen.url || base?.url ? { url: screen.url || base?.url } : {}),
          ...(screen.hotspots || base?.hotspots ? { hotspots: screen.hotspots || base?.hotspots } : {}),
        };
      })
    : baseScreens;
  return {
    ...flow,
    language: loc.language,
    opening: loc.opening || flow.opening,
    headline: loc.headline || flow.headline,
    ctaLabel: loc.ctaLabel || flow.ctaLabel,
    steps: loc.steps?.length ? loc.steps : flow.steps,
    screens,
    voiceProfileId: loc.voiceProfileId,
  };
}

export type ScriptTranslation = {
  opening: string;
  headline: string;
  ctaLabel: string;
  steps: FlowStep[];
  screens: FlowLocalizationScreen[];
  source: LocalizationTranslationSource;
};

export type ManualScript = {
  opening?: string;
  headline?: string;
  ctaLabel?: string;
  steps?: unknown;
  screens?: unknown;
};

function baseScript(flow: Flow): ScriptTranslation {
  return {
    opening: flow.opening || '',
    headline: flow.headline || '',
    ctaLabel: flow.ctaLabel || '',
    steps: (flow.steps || []).map((step) => ({ ...step })),
    screens: (flow.screens || []).map((screen) => ({
      ...(screen.id ? { id: screen.id } : {}),
      ...(screen.title !== undefined ? { title: screen.title } : {}),
      ...(screen.caption !== undefined ? { caption: screen.caption } : {}),
      ...(screen.text !== undefined ? { text: screen.text } : {}),
      ...(screen.image ? { image: screen.image } : {}),
      ...(screen.url ? { url: screen.url } : {}),
      ...(screen.hotspots ? { hotspots: screen.hotspots } : {}),
    })),
    source: 'source',
  };
}

function normalizeTranslatedSteps(input: unknown, baseSteps: FlowStep[]): FlowStep[] {
  if (!Array.isArray(input)) return baseSteps;
  return baseSteps.map((step, index) => {
    const value = input[index];
    if (typeof value === 'string') return { ...step, say: value.trim().slice(0, 2000) };
    if (value && typeof value === 'object' && typeof (value as any).say === 'string') {
      return { ...step, say: String((value as any).say).trim().slice(0, 2000) };
    }
    return step;
  });
}

function normalizeTranslatedScreens(input: unknown, baseScreens: FlowLocalizationScreen[]): FlowLocalizationScreen[] {
  if (!Array.isArray(input)) return baseScreens;
  return baseScreens.map((screen, index) => {
    const value = input[index];
    if (!value || typeof value !== 'object') return screen;
    const tr = value as Record<string, unknown>;
    return {
      ...screen,
      ...(typeof tr.title === 'string' ? { title: tr.title.trim().slice(0, 300) } : {}),
      ...(typeof tr.caption === 'string' ? { caption: tr.caption.trim().slice(0, 1200) } : {}),
      ...(typeof tr.text === 'string' ? { text: tr.text.trim().slice(0, 4000) } : {}),
    };
  });
}

export function applyManualScript(flow: Flow, manual: ManualScript, baseOverride?: ScriptTranslation): ScriptTranslation {
  const base = baseOverride || baseScript(flow);
  const steps = manual.steps !== undefined ? normalizeTranslatedSteps(manual.steps, base.steps) : base.steps;
  const screens = manual.screens !== undefined ? normalizeTranslatedScreens(manual.screens, base.screens) : base.screens;
  return {
    opening: manual.opening !== undefined ? String(manual.opening).trim().slice(0, 2000) : base.opening,
    headline: manual.headline !== undefined ? String(manual.headline).trim().slice(0, 400) : base.headline,
    ctaLabel: manual.ctaLabel !== undefined ? String(manual.ctaLabel).trim().slice(0, 200) : base.ctaLabel,
    steps,
    screens,
    source: 'manual',
  };
}

function parseJsonObject(raw: string): Record<string, any> | null {
  const text = String(raw || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(text.slice(start, end + 1));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export async function translateFlowScript(
  flow: Flow,
  targetLanguage: string,
  teamId: string | undefined,
  manual?: ManualScript
): Promise<ScriptTranslation> {
  const base = baseScript(flow);
  if (manual && Object.values(manual).some((value) => value !== undefined)) {
    return applyManualScript(flow, manual);
  }
  if (!llmConfigured()) return base;
  try {
    const raw = await chat(
      [
        {
          role: 'system',
          content:
            `Translate a product demo script from ${flow.language || 'en'} to ${targetLanguage}. ` +
            'Keep product names, numbers, URLs and step actions intact. Return strict JSON only with keys: ' +
            'opening (string), headline (string), ctaLabel (string), steps (array of translated say strings, one per original step), ' +
            'screens (array of {title, caption, text} objects, one per original screen). Do not add commentary.',
        },
        {
          role: 'user',
          content: JSON.stringify({
            opening: base.opening,
            headline: base.headline,
            ctaLabel: base.ctaLabel,
            steps: base.steps.map((step) => step.say || ''),
            screens: base.screens.map((screen) => ({
              title: screen.title || '',
              caption: screen.caption || '',
              text: screen.text || '',
            })),
          }),
        },
      ],
      { teamId, source: 'localization_translate' }
    );
    const parsed = parseJsonObject(raw);
    if (!parsed) return base;
    const translated: ScriptTranslation = {
      opening: typeof parsed.opening === 'string' && parsed.opening.trim() ? parsed.opening.trim().slice(0, 2000) : base.opening,
      headline: typeof parsed.headline === 'string' && parsed.headline.trim() ? parsed.headline.trim().slice(0, 400) : base.headline,
      ctaLabel: typeof parsed.ctaLabel === 'string' && parsed.ctaLabel.trim() ? parsed.ctaLabel.trim().slice(0, 200) : base.ctaLabel,
      steps: normalizeTranslatedSteps(parsed.steps, base.steps),
      screens: normalizeTranslatedScreens(parsed.screens, base.screens),
      source: 'llm',
    };
    return translated;
  } catch {
    return base;
  }
}

function srtTime(seconds: number): string {
  const total = Math.max(0, Math.round(seconds * 1000));
  const h = Math.floor(total / 3_600_000);
  const m = Math.floor((total % 3_600_000) / 60_000);
  const s = Math.floor((total % 60_000) / 1000);
  const ms = total % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function buildLocalizationSrt(localization: Pick<FlowLocalization, 'opening' | 'steps' | 'screens'>): string {
  const texts: string[] = [];
  const push = (text: string | undefined) => {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (clean && !texts.includes(clean)) texts.push(clean);
  };
  push(localization.opening);
  for (const step of localization.steps || []) push(step.say);
  for (const screen of localization.screens || []) {
    push(screen.caption);
    push(screen.title);
  }
  const cues: string[] = [];
  let cursor = 0;
  texts.slice(0, 120).forEach((text, index) => {
    const duration = Math.min(8, Math.max(2, text.length / 18));
    const start = cursor;
    const end = cursor + duration;
    cursor = end + 0.15;
    cues.push(`${index + 1}\n${srtTime(start)} --> ${srtTime(end)}\n${text}\n`);
  });
  return cues.join('\n');
}

export async function writeLocalizationCaptions(localization: FlowLocalization): Promise<string | undefined> {
  const content = buildLocalizationSrt(localization);
  if (!content.trim()) return undefined;
  const dir = path.join(config.dataDir, 'captions');
  fs.mkdirSync(dir, { recursive: true });
  const name = `loc-${localization.id}.srt`;
  const file = path.join(dir, name);
  fs.writeFileSync(file, content, 'utf8');
  await mirrorFileToS3(`captions/${name}`, file, 'text/plain; charset=utf-8').catch(() => undefined);
  return `/captions/${name}`;
}

async function resolveScreenImage(image: string): Promise<Buffer | null> {
  try {
    if (image.startsWith('/images/')) {
      const file = path.join(config.dataDir, 'images', path.basename(image));
      return fs.existsSync(file) ? fs.readFileSync(file) : null;
    }
    if (image.startsWith('data:')) {
      const match = image.match(/^data:image\/[a-z+.-]+;base64,(.*)$/s);
      return match ? Buffer.from(match[1].replace(/\s+/g, ''), 'base64') : null;
    }
    if (/^https?:\/\//i.test(image)) {
      const res = await fetch(image, { signal: AbortSignal.timeout(10_000) });
      return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
    }
  } catch {
    return null;
  }
  return null;
}

function escapeHtml(value: string | undefined): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function imageMime(buf: Buffer): string {
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return 'image/jpeg';
}

/**
 * Create localized screen images by rendering the translated title/caption over each source screenshot.
 * The overlay respects RTL direction and keeps the original hotspots.
 */
export async function generateLocalizedScreenshots(
  screens: FlowLocalizationScreen[],
  dir: 'ltr' | 'rtl'
): Promise<{ screens: FlowLocalizationScreen[]; warnings: string[] }> {
  const warnings: string[] = [];
  if (!screens.some((screen) => screen.image)) return { screens, warnings };
  let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;
  const outputDir = path.join(config.dataDir, 'images');
  fs.mkdirSync(outputDir, { recursive: true });
  try {
    browser = await chromium.launch({
      executablePath: config.chromiumPath,
      headless: true,
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const out: FlowLocalizationScreen[] = [];
    for (let index = 0; index < screens.length; index++) {
      const screen = screens[index];
      if (!screen.image) {
        out.push(screen);
        continue;
      }
      const title = String(screen.title || '').trim();
      const caption = String(screen.caption || '').trim();
      if (!title && !caption) {
        out.push(screen);
        continue;
      }
      const buf = await resolveScreenImage(screen.image);
      if (!buf) {
        warnings.push(`Screen ${screen.id || index + 1}: source image not available`);
        out.push(screen);
        continue;
      }
      try {
        const dataUrl = `data:${imageMime(buf)};base64,${buf.toString('base64')}`;
        await page.setViewportSize({ width: 1280, height: 720 });
        await page.setContent(
          `<!doctype html><html><head><meta charset="utf-8"><style>
            html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:#080b12;font-family:'Plus Jakarta Sans','Segoe UI',Arial,sans-serif}
            .wrap{position:relative;width:100vw;height:100vh}
            img{display:block;width:100%;height:100%;object-fit:cover}
            .shade{position:absolute;left:0;right:0;bottom:0;height:46%;background:linear-gradient(to top,rgba(8,11,18,.94),rgba(8,11,18,.55) 55%,transparent)}
            .overlay{position:absolute;left:0;right:0;bottom:0;padding:28px 34px 30px;color:#fff;direction:${dir};text-align:${dir === 'rtl' ? 'right' : 'left'}}
            .title{font-size:30px;font-weight:800;letter-spacing:-0.03em;line-height:1.2;margin-bottom:8px;text-shadow:0 2px 18px rgba(0,0,0,.45)}
            .caption{font-size:19px;line-height:1.45;color:rgba(255,255,255,.92);max-width:1050px;text-shadow:0 2px 12px rgba(0,0,0,.45)}
            .rtl .caption{margin-left:auto}
          </style></head><body><div class="wrap ${dir === 'rtl' ? 'rtl' : ''}" dir="${dir}">
            <img src="${dataUrl}" alt="">
            <div class="shade"></div>
            <div class="overlay">
              ${title ? `<div class="title">${escapeHtml(title)}</div>` : ''}
              ${caption ? `<div class="caption">${escapeHtml(caption)}</div>` : ''}
            </div>
          </div></body></html>`,
          { waitUntil: 'load' }
        );
        const dims = await page.evaluate(() => {
          const img = document.querySelector('img') as HTMLImageElement | null;
          return { width: img?.naturalWidth || 1280, height: img?.naturalHeight || 720 };
        });
        const width = Math.min(1600, Math.max(320, Math.round(dims.width)));
        const height = Math.min(1200, Math.max(240, Math.round(dims.height)));
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(60);
        const shot = await page.screenshot({ type: 'jpeg', quality: 84 });
        const filename = `loc-${randomBytes(6).toString('hex')}.jpg`;
        const file = path.join(outputDir, filename);
        fs.writeFileSync(file, shot);
        await mirrorFileToS3(`images/${filename}`, file, 'image/jpeg').catch(() => undefined);
        out.push({ ...screen, image: `/images/${filename}` });
      } catch (err) {
        warnings.push(`Screen ${screen.id || index + 1}: ${(err as Error).message}`);
        out.push(screen);
      }
    }
    return { screens: out, warnings };
  } catch (err) {
    warnings.push(`Localized screenshots skipped: ${(err as Error).message}`);
    return { screens, warnings };
  } finally {
    if (browser) await browser.close().catch(() => undefined);
  }
}
