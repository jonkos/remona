import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { chromium } from 'playwright-core';
import { config } from './config.js';
import { chat, llmConfigured, type ChatMessage } from './llm.js';
import * as store from './store.js';
import type { Flow, FlowStep, ScreenRecord } from './types.js';

export type GenerateInput = {
  targetUrl: string;
  goal?: string;
  notes?: string;
  maxPages?: number;
  /** 'live' opens the real URL in a browser; 'mapped' records screens once. */
  mode?: 'live' | 'mapped';
  teamId?: string;
};

type InteractiveInfo = { tag: string; text: string; href?: string };
type AnchorInfo = { text: string; href: string };

export type PageEvidence = {
  url: string;
  title: string;
  description: string;
  headings: string[];
  text: string;
  interactive: InteractiveInfo[];
  anchors: AnchorInfo[];
};

export type GeneratedDraft = {
  name: string;
  goal: string;
  knowledge: string;
  steps: FlowStep[];
};

const ALLOWED_ACTIONS = new Set(['click', 'type', 'navigate', 'scroll', 'wait', 'done']);
const MAX_PAGES = 3;

async function collectEvidence(targetUrl: string, maxPages = MAX_PAGES): Promise<PageEvidence[]> {
  const browser = await chromium.launch({
    executablePath: config.chromiumPath,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    const pages: PageEvidence[] = [];
    const seen = new Set<string>();
    const queue: string[] = [targetUrl];
    const origin = new URL(targetUrl).origin;

    while (queue.length && pages.length < maxPages) {
      const url = queue.shift()!;
      if (seen.has(url)) continue;
      seen.add(url);
      try {
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
        await page.waitForTimeout(900);
      } catch {
        continue;
      }
      const ev = await page.evaluate(
        ({ visibleSelector }) => {
          const vis = (el: Element) => {
            const r = el.getBoundingClientRect();
            const s = getComputedStyle(el);
            return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
          };
          const metaDesc =
            document.querySelector('meta[name="description"]')?.getAttribute('content') || '';
          const title = document.title || '';
          const headings = Array.from(document.querySelectorAll('h1, h2, h3'))
            .map((e) => (e.textContent || '').replace(/\s+/g, ' ').trim())
            .filter(Boolean)
            .slice(0, 30);
          const text = (document.body.innerText || '')
            .replace(/[ \t]+/g, ' ')
            .replace(/\n{2,}/g, '\n')
            .trim()
            .slice(0, 6000);
          const interactive = Array.from(document.querySelectorAll(visibleSelector))
            .filter(vis)
            .map((el) => {
              const input = el as HTMLInputElement;
              const label = (
                (el as HTMLElement).innerText ||
                input.value ||
                el.getAttribute('aria-label') ||
                el.getAttribute('placeholder') ||
                ''
              )
                .replace(/\s+/g, ' ')
                .trim()
                .slice(0, 90);
              return {
                tag: el.tagName.toLowerCase(),
                text: label,
                href: el.getAttribute('href') ? (el as HTMLAnchorElement).href : undefined,
              };
            })
            .filter((x) => x.text || x.href)
            .slice(0, 150);
          const anchors = Array.from(document.querySelectorAll('a[href]'))
            .filter(vis)
            .map((el) => ({
              text: ((el as HTMLElement).innerText || '').replace(/\s+/g, ' ').trim().slice(0, 80),
              href: (el as HTMLAnchorElement).href,
            }))
            .filter((a) => a.text && a.href)
            .slice(0, 100);
          return { title, description: metaDesc, headings, text, interactive, anchors };
        },
        { visibleSelector: 'a, button, input, select, textarea, [role="button"]' }
      );

      const evidence: PageEvidence = { url, ...ev };
      pages.push(evidence);

      if (pages.length === 1) {
        const candidates: string[] = [];
        for (const a of ev.anchors) {
          try {
            const u = new URL(a.href);
            if (u.origin !== origin) continue;
            u.hash = '';
            const clean = u.toString();
            if (clean === targetUrl.replace(/#.*$/, '') || seen.has(clean)) continue;
            if (/\.(png|jpe?g|webp|svg|pdf|zip|mp4|css|js)$/i.test(u.pathname)) continue;
            if (!candidates.includes(clean)) candidates.push(clean);
          } catch {
            /* ignore bad href */
          }
        }
        queue.push(...candidates.slice(0, Math.max(0, maxPages - 1)));
      }
    }
    return pages;
  } finally {
    await browser.close().catch(() => {});
  }
}

function deriveName(main: PageEvidence, targetUrl: string): string {
  const title = main.title.replace(/\s+/g, ' ').trim();
  if (title) {
    const first = title.split(/\s*[|–—]\s*/)[0].trim();
    const head = first.split(',')[0].trim();
    return (head || first).slice(0, 60);
  }
  try {
    return new URL(targetUrl).hostname.replace(/^www\./, '');
  } catch {
    return 'Product demo';
  }
}

function heuristicDraft(pages: PageEvidence[], input: GenerateInput): GeneratedDraft {
  const main = pages[0];
  const name = deriveName(main, input.targetUrl);
  const goal =
    input.goal?.trim() ||
    main.description.trim() ||
    `Show a visitor around ${name} and answer their questions.`;
  const knowledgeParts = [
    main.description ? `Description: ${main.description}` : '',
    ...pages.map((p) => `Page: ${p.title} (${p.url})\n${p.text}`),
    input.notes?.trim() ? `Additional notes from the owner:\n${input.notes.trim()}` : '',
  ].filter(Boolean);
  const knowledge = knowledgeParts.join('\n\n---\n\n').slice(0, 6000);

  const steps: FlowStep[] = [
    {
      say: `Hi! I'm the demo agent for ${name}. I'll show you around in about a minute — ask me anything along the way.`,
      action: 'wait',
      ms: 300,
    },
  ];

  let origin = '';
  try {
    origin = new URL(main.url).origin;
  } catch {
    origin = '';
  }
  const anchorLinks = main.anchors
    .filter((a) => {
      try {
        const u = new URL(a.href);
        return Boolean(a.text) && u.origin === origin && u.hash && u.hash.length > 1;
      } catch {
        return false;
      }
    })
    .filter((a, i, arr) => arr.findIndex((b) => b.text === a.text) === i)
    .slice(0, 5);

  if (anchorLinks.length) {
    for (const a of anchorLinks) {
      steps.push({ say: `Let's look at “${a.text}”.`, action: 'click', matchText: a.text });
      steps.push({ action: 'wait', ms: 600 });
    }
  } else {
    for (let i = 0; i < 3; i++) {
      steps.push({ say: i === 0 ? 'Let me scroll through the page.' : undefined, action: 'scroll', dy: 650 });
      steps.push({ action: 'wait', ms: 600 });
    }
  }
  steps.push({ say: `That's ${name} in short. Ask me anything about it.`, action: 'done' });
  return { name, goal, knowledge, steps };
}

function buildEvidenceText(pages: PageEvidence[]): string {
  return pages
    .map((p) => {
      const interactive = p.interactive
        .map((i) => `${i.tag}: ${i.text}${i.href ? ` (${i.href})` : ''}`)
        .slice(0, 90)
        .join('\n');
      return (
        `URL: ${p.url}\nTITLE: ${p.title}\nDESCRIPTION: ${p.description}\n` +
        `HEADINGS: ${p.headings.join(' | ')}\n` +
        `INTERACTIVE ELEMENTS:\n${interactive}\n` +
        `PAGE TEXT:\n${p.text}`
      );
    })
    .join('\n\n========\n\n')
    .slice(0, 14_000);
}

function parseObject(raw: string): Record<string, unknown> | null {
  if (!raw) return null;
  let text = raw.trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) text = fence[1].trim();
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        const parsed = JSON.parse(text.slice(start, end + 1));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
      } catch {
        return null;
      }
    }
  }
  return null;
}

async function llmDraft(pages: PageEvidence[], input: GenerateInput): Promise<GeneratedDraft> {
  const system = `You design live browser product demos for website visitors.
Given evidence scraped from a product website, produce a concise, truthful demo plan.
Only use facts present in the evidence or the owner's notes. Never invent features or prices.
The agent will drive a real browser using actions. For scripted steps, "click" and "type" must use "matchText" copied from the visible text / aria-label / placeholder of a real interactive element in the evidence. Use "navigate" only with a relative path or hash on the same origin. Use "done" as the final step.
Write the name, goal, knowledge and say lines in the same language as the website's main content.
Respond with ONE JSON object, no markdown fences:
{
  "name": "short product name",
  "goal": "one sentence describing what the demo should show",
  "knowledge": "approved facts about features, pricing, languages and answers to common questions; plain text, under 2000 words",
  "steps": [
    {"say": "what the agent says", "action": "click", "matchText": "visible text"},
    {"say": "...", "action": "type", "matchText": "...", "text": "..."},
    {"say": "...", "action": "navigate", "path": "/relative-path"},
    {"say": "...", "action": "scroll", "dy": 600},
    {"say": "...", "action": "wait", "ms": 600},
    {"say": "...", "action": "done"}
  ]
}
Aim for 6–14 steps that show the most important workflow(s). Prefer clicking navigation and tabs that are present in the evidence over blind scrolling.`;

  const user =
    `Product URL: ${input.targetUrl}\n` +
    (input.goal ? `Owner's requested goal: ${input.goal}\n` : '') +
    (input.notes ? `Owner's notes / extra documentation:\n${input.notes}\n` : '') +
    `\nEvidence:\n${buildEvidenceText(pages)}`;

  const messages: ChatMessage[] = [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
  const raw = await chat(messages, { teamId: input.teamId, source: 'generate_demo' });
  const obj = parseObject(raw);
  if (!obj) throw new Error('LLM did not return a valid JSON object');
  const steps = Array.isArray(obj.steps) ? obj.steps : [];
  return {
    name: typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : deriveName(pages[0], input.targetUrl),
    goal: typeof obj.goal === 'string' && obj.goal.trim() ? obj.goal.trim() : `Show a visitor around ${deriveName(pages[0], input.targetUrl)}.`,
    knowledge: typeof obj.knowledge === 'string' ? obj.knowledge : '',
    steps: steps as FlowStep[],
  };
}

function sanitizeSteps(raw: FlowStep[], origin: string): FlowStep[] {
  const out: FlowStep[] = [];
  for (const step of Array.isArray(raw) ? raw : []) {
    if (!step || typeof step !== 'object') continue;
    const action = step.action;
    if (action && !ALLOWED_ACTIONS.has(action)) continue;
    const next: FlowStep = {};
    if (typeof step.say === 'string' && step.say.trim()) next.say = step.say.trim().slice(0, 500);
    if (action) next.action = action;
    if (typeof step.matchText === 'string' && step.matchText.trim()) next.matchText = step.matchText.trim().slice(0, 120);
    if (typeof step.text === 'string') next.text = step.text.slice(0, 200);
    if (typeof step.path === 'string' && step.path.trim()) {
      const p = step.path.trim();
      try {
        const u = new URL(p, origin);
        if (u.origin !== origin) continue;
        next.path = p;
      } catch {
        continue;
      }
    }
    if (typeof step.dy === 'number' && Number.isFinite(step.dy)) next.dy = Math.max(-5000, Math.min(5000, Math.round(step.dy)));
    if (typeof step.ms === 'number' && Number.isFinite(step.ms)) next.ms = Math.max(0, Math.min(10_000, Math.round(step.ms)));
    if ((action === 'click' || action === 'type') && !next.matchText) continue;
    if (action === 'type' && typeof next.text !== 'string') continue;
    if (action === 'navigate' && !next.path) continue;
    if (!next.action && !next.say) continue;
    out.push(next);
    if (out.length >= 24) break;
  }
  // The scripted runner stops on "done"; make sure a flow without one ends gracefully.
  if (!out.some((s) => s.action === 'done')) out.push({ say: 'That is the end of the demo.', action: 'done' });
  return out;
}

export type GenerateResult = {
  flow: Flow;
  mode: 'llm' | 'basic';
  warnings: string[];
};

/**
 * Record a handful of viewport-sized screens (the top of the page + each main section heading).
 * Used for Mapped demos: the visitor's call works on these recordings, never on the live product.
 */
export async function captureScreens(targetUrl: string, maxScreens = 10): Promise<ScreenRecord[]> {
  const dir = path.join(config.dataDir, 'images');
  fs.mkdirSync(dir, { recursive: true });
  const browser = await chromium.launch({
    executablePath: config.chromiumPath,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await page.waitForTimeout(1200);

    const screens: ScreenRecord[] = [];
    const seen = new Set<string>();
    const save = async (title: string, caption: string, text?: string) => {
      if (screens.length >= maxScreens) return;
      const cleanTitle = title.replace(/\s+/g, ' ').trim().slice(0, 80) || `Screen ${screens.length + 1}`;
      if (seen.has(cleanTitle.toLowerCase())) return;
      seen.add(cleanTitle.toLowerCase());
      try {
        const buf = await page.screenshot({ type: 'jpeg', quality: 70 });
        const file = `mapped-${randomBytes(6).toString('hex')}.jpg`;
        fs.writeFileSync(path.join(dir, file), buf);
        screens.push({
          id: `screen-${screens.length + 1}`,
          title: cleanTitle,
          image: `/images/${file}`,
          caption: caption.replace(/\s+/g, ' ').trim().slice(0, 420),
          text: (text || caption).replace(/\s+/g, ' ').trim().slice(0, 1200),
        });
      } catch {
        /* ignore one failed capture */
      }
    };

    const meta = await page.evaluate(() => {
      const visible = (el: Element) => {
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
      };
      const headings = Array.from(document.querySelectorAll('h2, h3'))
        .filter(visible)
        .map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim())
        .filter(Boolean)
        .slice(0, 14);
      return {
        headings,
        h1: (document.querySelector('h1')?.textContent || '').replace(/\s+/g, ' ').trim(),
        desc: document.querySelector('meta[name="description"]')?.getAttribute('content') || '',
        body: (document.body.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 1200),
      };
    });

    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(350);
    await save(meta.h1 || meta.desc || 'Overview', meta.desc || meta.body, meta.body);

    // Prefer top-level section headings when the page has enough of them; h3 cards
    // usually belong to one section and would produce near-duplicate screens.
    const selector = await page.evaluate(() =>
      document.querySelectorAll('h2').length >= 3 ? 'h2' : 'h2, h3'
    );
    const count = Math.min(await page.locator(selector).count(), 30);
    for (let i = 0; i < count && screens.length < maxScreens; i++) {
      const loc = page.locator(selector).nth(i);
      let info: { title: string; caption: string } | null = null;
      try {
        info = await loc.evaluate((el) => {
          const r = el.getBoundingClientRect();
          if (!(r.width > 0 && r.height > 0)) return null;
          el.scrollIntoView({ block: 'start' });
          const title = (el.textContent || '').replace(/\s+/g, ' ').trim();
          const section = (el.closest('section') || el.parentElement || document.body) as HTMLElement;
          const caption = (section.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 900);
          return { title, caption };
        });
      } catch {
        continue;
      }
      if (!info || !info.title) continue;
      await page.waitForTimeout(550);
      await save(info.title, info.caption, info.caption);
    }
    return screens;
  } finally {
    await browser.close().catch(() => {});
  }
}

function looksSerbian(text: string): boolean {
  return /[čćžšđ]|\b(je|su|za|od|sa|kako|šta|sta|prijava|rezervacij|gost|hotel|apartman)\b/i.test(text || '');
}

export function mappedSteps(screens: ScreenRecord[], name: string, sr: boolean): FlowStep[] {
  const steps: FlowStep[] = [];
  const first = screens[0];
  if (first) {
    steps.push({
      say: (first.caption || first.title || `Welcome to ${name}.`).slice(0, 480),
      action: 'wait',
      ms: 500,
    });
  }
  for (let i = 1; i < screens.length; i++) {
    const s = screens[i];
    const title = s.title || `Screen ${i + 1}`;
    steps.push({
      say: (s.caption || title).slice(0, 480),
      action: 'click',
      matchText: title,
    });
  }
  steps.push({
    say: sr ? `To je ${name} ukratko. Pitaj me bilo šta o tome.` : `That's ${name} in short. Ask me anything about it.`,
    action: 'done',
  });
  return steps;
}

export async function generateFlow(input: GenerateInput): Promise<GenerateResult> {
  let url: URL;
  try {
    url = new URL(input.targetUrl);
  } catch {
    throw new Error('targetUrl is not a valid URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('targetUrl must be http or https');
  }
  url.hash = '';

  const maxPages = Math.max(1, Math.min(input.maxPages ?? MAX_PAGES, 5));
  const pages = await collectEvidence(url.toString(), maxPages);
  if (!pages.length) throw new Error('Could not load the target URL');

  const warnings: string[] = [];
  let draft: GeneratedDraft | null = null;
  let mode: 'llm' | 'basic' = 'basic';

  if (llmConfigured()) {
    try {
      draft = await llmDraft(pages, input);
      mode = 'llm';
    } catch (err) {
      warnings.push(`LLM generation failed, basic walkthrough used instead: ${(err as Error).message}`);
    }
  } else {
    warnings.push('No LLM_API_KEY configured: created a basic walkthrough. Add a key for a narrated, question-aware demo.');
  }
  if (!draft) draft = heuristicDraft(pages, input);

  const wantMapped = input.mode === 'mapped';
  const screens = wantMapped ? await captureScreens(url.toString()) : [];
  if (wantMapped && !screens.length) {
    warnings.push('No screens could be recorded; the demo was created in Live mode instead.');
  }

  let steps: FlowStep[];
  if (screens.length) {
    const sr = looksSerbian(`${pages[0].description} ${pages[0].text.slice(0, 600)}`);
    steps = mappedSteps(screens, draft.name, sr);
  } else {
    steps = sanitizeSteps(draft.steps || [], url.origin);
    if (!steps.length) {
      steps.push({ say: `Let's look at ${draft.name}.`, action: 'scroll', dy: 600 });
      steps.push({ say: 'That is the end of the demo.', action: 'done' });
    }
  }

  const flow = store.createFlow({
    name: draft.name.slice(0, 120) || 'Product demo',
    goal: (draft.goal || '').slice(0, 500) || `Show a visitor around ${draft.name}.`,
    targetUrl: url.toString(),
    knowledge: (draft.knowledge || '').slice(0, 8000),
    allowedOrigins: [url.origin],
    steps,
    mode: screens.length ? 'mapped' : 'live',
    screens,
  });
  return { flow, mode, warnings };
}
