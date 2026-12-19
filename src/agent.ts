import {
  chromium,
  type Browser,
  type BrowserContext,
  type CDPSession,
  type Locator,
  type Page,
} from 'playwright-core';
import { config } from './config.js';
import type { ByoCredential } from './byo.js';
import { chatStream, llmConfigured, type ChatMessage } from './llm.js';
import { answerFromKnowledge } from './offline.js';
import { buildSnapshotMessage, buildSystemPrompt, extractPartialSay, parseAgentResponse } from './prompts.js';
import * as store from './store.js';
import { speakStreaming } from './voice.js';
import { SessionRecorder } from './session-recording.js';
import { piiRedactionInit } from './redaction.js';
import type { DemoBranch, Flow, Snapshot, VisitorInfo } from './types.js';

const INTERACTIVE_SELECTOR =
  'a, button, input, textarea, select, [role="button"], [role="link"], [role="tab"], summary';

type StartPayload = { visitor?: VisitorInfo; language?: string; branch?: string };

export class DemoAgent {
  private branch?: DemoBranch;
  private closed = false;
  private started = false;
  private paused = false;
  private pauseWaiters: Array<() => void> = [];
  private scriptedDone = false;
  private queue: Promise<void> = Promise.resolve();
  private language: string;
  private interrupted = false;
  private saySeq = 0;
  private lastVisitorText = '';
  private lastVisitorAt = 0;
  private lastActionAt = 0;
  private byoCredential?: ByoCredential;
  private readonly recorder: SessionRecorder;

  private constructor(
    private readonly sessionId: string,
    private readonly flow: Flow,
    private readonly sendFn: (msg: unknown) => void,
    private readonly browser: Browser,
    private readonly context: BrowserContext,
    private readonly page: Page,
    private readonly cdp: CDPSession
  ) {
    this.language = flow.language || 'en';
    this.recorder = new SessionRecorder(sessionId, store.recordingAllowed(sessionId, flow.teamId));
  }

  static async create(sessionId: string, flow: Flow, send: (msg: unknown) => void): Promise<DemoAgent> {
    const browser = await chromium.launch({
      executablePath: config.chromiumPath,
      headless: true,
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const privacy = store.effectiveTeamPrivacy(flow.teamId);
    if (privacy.redactionEnabled && privacy.redactRecordings) {
      await context.addInitScript(piiRedactionInit, privacy.redactionEntities);
    }
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    const agent = new DemoAgent(sessionId, flow, send, browser, context, page, cdp);
    await agent.init();
    return agent;
  }

  private async init() {
    this.page.on('dialog', (d) => d.dismiss().catch(() => {}));
    this.cdp.on('Page.screencastFrame', (ev: any) => {
      if (this.closed) return;
      this.recorder.addFrame(ev.data);
      this.sendFn({ type: 'frame', data: ev.data });
      this.cdp.send('Page.screencastFrameAck', { sessionId: ev.sessionId }).catch(() => {});
    });
    await this.page.goto(this.flow.targetUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await this.applySandbox();
    await this.runEnterSteps();
    await this.page.waitForTimeout(500);
    this.recordScreen();
    this.recorder.start();
    try {
      await this.cdp.send('Page.startScreencast', {
        format: 'jpeg',
        quality: 60,
        maxWidth: 1280,
        maxHeight: 800,
        everyNthFrame: 2,
      });
    } catch {
      /* screencast optional */
    }
    try {
      // Screencast only emits on visual changes; seed the recording with the
      // current screen so a short or static call still has a valid video.
      const first = await this.page.screenshot({ type: 'jpeg', quality: 60 });
      this.recorder.addFrame(first.toString('base64'));
    } catch {
      /* initial frame is best-effort */
    }
    this.sendFn({ type: 'state', status: 'ready' });
  }

  /** Apply sandbox hide selectors to the current page. */
  private async applySandbox() {
    const hide = this.flow.sandbox?.hide || [];
    if (!hide.length) return;
    await this.page
      .evaluate((selectors) => {
        let style = document.getElementById('od-hide-style') as HTMLStyleElement | null;
        if (!style) {
          style = document.createElement('style');
          style.id = 'od-hide-style';
          document.head.appendChild(style);
        }
        style.textContent = selectors.map((s) => `${s}{display:none !important}`).join('\n');
      }, hide)
      .catch(() => {});
  }

  /** Click the sandbox.enter buttons (e.g. the public sample account's "Log in"). */
  private async runEnterSteps() {
    for (const raw of this.flow.sandbox?.enter || []) {
      const label = String(raw || '').trim();
      if (!label || this.closed) continue;
      try {
        const pattern = new RegExp(label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        const loc = this.page.locator(INTERACTIVE_SELECTOR).filter({ hasText: pattern }).first();
        if ((await loc.count()) > 0) {
          await loc.click({ timeout: 2500 });
          await this.page.waitForTimeout(600);
          await this.applySandbox();
          this.recordScreen();
        }
      } catch {
        /* entering is best-effort and must never break the call */
      }
    }
  }

  private recordScreen() {
    try {
      store.noteScreen(this.sessionId, this.page.url());
    } catch {
      /* ignore */
    }
  }

  private sendState(status: string, extra: Record<string, unknown> = {}) {
    this.sendFn({ type: 'state', status, ...extra });
  }

  /** Pause-aware sleep so the agent does not run ahead of the voice. */
  private async sleep(ms: number) {
    let left = ms;
    while (left > 0 && !this.closed && !this.interrupted) {
      if (this.paused) {
        await this.waitWhilePaused();
        continue;
      }
      const step = Math.min(100, left);
      await new Promise((r) => setTimeout(r, step));
      left -= step;
    }
  }

  private async say(text: string) {
    if (!text || this.closed) return;
    const sayId = `${this.sessionId}-${++this.saySeq}`;
    await speakStreaming(text, sayId, {
      sessionId: this.sessionId,
      language: this.language,
      send: this.sendFn,
      sleep: (ms) => this.sleep(ms),
      isClosed: () => this.closed,
      isInterrupted: () => this.interrupted,
      onAudioPart: (url, durationSeconds) => this.recorder.addAudioPart(url, durationSeconds),
      voiceProfileId: this.flow.voiceProfileId,
      pronunciations: this.flow.pronunciations,
      byoCredential: this.byoCredential,
    });
  }

  private async waitWhilePaused() {
    while (this.paused && !this.closed) {
      await new Promise<void>((resolve) => this.pauseWaiters.push(resolve));
    }
  }

  /** Soft barge-in: wake the current sleep and let loops exit at the next checkpoint. */
  interrupt() {
    this.interrupted = true;
  }

  setPaused(paused: boolean) {
    this.paused = Boolean(paused);
    if (!this.paused) {
      const waiters = this.pauseWaiters.splice(0);
      for (const w of waiters) w();
    }
    this.sendFn({ type: 'state', status: this.paused ? 'paused' : 'ready' });
  }

  setLanguage(language: string) {
    this.language = language || this.language;
  }

  /** Set or clear the visitor's per-session provider key; it stays in memory only. */
  setByoCredential(credential?: ByoCredential) {
    this.byoCredential = credential?.apiKey
      ? { apiKey: credential.apiKey, ...(credential.provider ? { provider: credential.provider } : {}) }
      : undefined;
  }

  private blockReason(label: string): string | null {
    const l = (label || '').toLowerCase();
    const allow = new Set((this.flow.sandbox?.allow || []).map((x) => x.toLowerCase()));
    const never = (this.flow.sandbox?.never || []).map((x) => x.toLowerCase());
    if (never.some((x) => x && l.includes(x))) return 'That action is disabled in this demo.';
    if (!allow.has('delete') && /\b(delete|remove|obriši|izbriši)\b/i.test(l)) {
      return 'Deleting is disabled in this demo.';
    }
    if (!allow.has('logout') && /\b(log ?out|sign ?out|odjavi)\b/i.test(l)) {
      return 'Logging out is disabled in this demo.';
    }
    return null;
  }

  private typeBlockReason(label: string): string | null {
    const l = (label || '').toLowerCase();
    const neverType = (this.flow.sandbox?.neverType || []).map((x) => x.toLowerCase());
    if (neverType.some((x) => x && l.includes(x))) return 'Typing into that field is disabled in this demo.';
    if (/\b(password|card number|credit card|lozinka)\b/i.test(l)) {
      return 'Entering passwords or card numbers is disabled in this demo.';
    }
    return null;
  }

  private actionGateReason(label: string): string | null {
    const l = (label || '').toLowerCase();
    const confirm = (this.flow.sandbox?.confirm || []).map((x) => x.toLowerCase());
    if (confirm.some((x) => x && l.includes(x))) {
      const settled = this.lastVisitorAt > this.lastActionAt;
      const affirmative = /^(yes|yeah|yep|sure|ok|okay|confirm|do it|go ahead|please do|yes please|da|moze|može|vazi|važi|naravno|svakako)\b/i.test(
        this.lastVisitorText.trim()
      );
      if (!settled || !affirmative) return `Waiting for the visitor to confirm before pressing "${label}".`;
    }
    const ask = (this.flow.sandbox?.ask || []).map((x) => x.toLowerCase());
    if (ask.some((x) => x && l.includes(x))) {
      if (!(this.lastVisitorAt > this.lastActionAt)) return `Waiting for the visitor to answer before pressing "${label}".`;
    }
    return null;
  }

  private async labelOf(locator: Locator): Promise<string> {
    try {
      const text = await locator.innerText({ timeout: 800 }).catch(() => '');
      if (text && text.trim()) return text.trim();
      const aria = await locator.getAttribute('aria-label');
      if (aria) return aria;
      const name = await locator.getAttribute('name');
      if (name) return name;
      const ph = await locator.getAttribute('placeholder');
      return ph || '';
    } catch {
      return '';
    }
  }

  private async cursorAt(locator: Locator) {
    try {
      const box = await locator.boundingBox();
      if (!box) return;
      const vp = this.page.viewportSize() || { width: 1280, height: 800 };
      this.sendFn({
        type: 'cursor',
        x: (box.x + box.width / 2) / vp.width,
        y: (box.y + box.height / 2) / vp.height,
        click: true,
      });
    } catch {
      /* cursor is cosmetic */
    }
  }

  private async snapshot(): Promise<Snapshot> {
    const menuSelector = this.flow.sandbox?.menus
      ? ',[role="menuitem"],[role="menuitemcheckbox"],[role="menuitemradio"],[role="option"],[role="combobox"]'
      : '';
    const snap = await this.page.evaluate(
      ({ selector }) => {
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
        const visible = els.filter((el) => {
          const r = el.getBoundingClientRect();
          const s = getComputedStyle(el);
          return (
            r.width > 0 &&
            r.height > 0 &&
            s.visibility !== 'hidden' &&
            s.display !== 'none' &&
            !(el as HTMLButtonElement).disabled
          );
        });
        deepAll(document, '[data-od-id]').forEach((el) => el.removeAttribute('data-od-id'));
        deepAll(document, '[data-od-match]').forEach((el) => el.removeAttribute('data-od-match'));
        let n = 0;
        const interactive: Array<Record<string, string | undefined>> = [];
        for (const el of visible) {
          n++;
          el.setAttribute('data-od-id', String(n));
          const input = el as HTMLInputElement;
          const text = (
            el.innerText ||
            input.value ||
            el.getAttribute('aria-label') ||
            el.getAttribute('placeholder') ||
            ''
          )
            .trim()
            .replace(/\s+/g, ' ')
            .slice(0, 80);
          interactive.push({
            id: String(n),
            tag: el.tagName.toLowerCase(),
            text,
            type: el.getAttribute('type') || undefined,
            name: el.getAttribute('name') || undefined,
            href: el.getAttribute('href') || undefined,
          });
        }
        const text = (document.body.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 1400);
        return {
          url: location.href,
          title: document.title,
          text,
          interactive: interactive.slice(0, 50),
        };
      },
      { selector: INTERACTIVE_SELECTOR + menuSelector }
    );
    this.recordScreen();
    return snap as Snapshot;
  }

  private async resolveByText(text: string): Promise<string | null> {
    return await this.page.evaluate(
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
        deepAll(document, '[data-od-match]').forEach((el) => el.removeAttribute('data-od-match'));
        const norm = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
        const target = norm(needle);
        const candidates = deepAll(document, selector);
        const visible = candidates.filter((el) => {
          const r = el.getBoundingClientRect();
          const s = getComputedStyle(el);
          return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
        });
        const scored: Array<{ el: HTMLElement; len: number }> = [];
        for (const el of visible) {
          const input = el as HTMLInputElement;
          const label = norm(
            el.innerText || input.value || el.getAttribute('aria-label') || el.getAttribute('placeholder') || ''
          );
          if (label.includes(target)) scored.push({ el, len: label.length });
        }
        if (!scored.length) return null;
        scored.sort((a, b) => a.len - b.len);
        const chosen = scored[0].el;
        chosen.setAttribute('data-od-match', '1');
        return chosen.getAttribute('data-od-id') || 'match';
      },
      { selector: INTERACTIVE_SELECTOR, needle: text }
    );
  }

  private async click(opts: { elementId?: string; matchText?: string }) {
    if (opts.elementId) {
      const loc = this.page.locator(`[data-od-id="${opts.elementId}"]`).first();
      const label = await this.labelOf(loc);
      const reason = this.blockReason(label) || this.actionGateReason(label);
      if (reason) throw new Error(reason);
      await this.cursorAt(loc);
      await loc.click({ timeout: 4000 });
      this.lastActionAt = Date.now();
      this.recordScreen();
      return;
    }
    if (opts.matchText) {
      const id = await this.resolveByText(opts.matchText);
      if (!id) throw new Error(`Element not found by text: ${opts.matchText}`);
      const loc = this.page.locator('[data-od-match="1"]').first();
      const label = await this.labelOf(loc);
      const reason = this.blockReason(label) || this.actionGateReason(label);
      if (reason) throw new Error(reason);
      await this.cursorAt(loc);
      await loc.click({ timeout: 4000 });
      this.lastActionAt = Date.now();
      await this.page.evaluate(() => {
        const walk = (node: Document | ShadowRoot) => {
          node.querySelectorAll('[data-od-match="1"]').forEach((e) => e.removeAttribute('data-od-match'));
          node.querySelectorAll('*').forEach((el) => {
            if ((el as HTMLElement).shadowRoot) walk((el as HTMLElement).shadowRoot!);
          });
        };
        walk(document);
      });
      this.recordScreen();
    }
  }

  private async type(opts: { elementId?: string; matchText?: string; text: string }) {
    const safeText = (label: string, typeAttr: string | null, raw: string) => {
      const mail = String(this.flow.sandbox?.mail || '').trim().replace(/^@/, '');
      if (!mail) return raw;
      const isEmailField = String(typeAttr || '').toLowerCase() === 'email' || /email|e-?mail|mail|imejl|mejl/i.test(label);
      if (isEmailField) {
        const local = String(raw || '').split('@')[0].trim() || 'demo';
        return `${local}@${mail}`;
      }
      if (/@/.test(raw) && !String(raw).toLowerCase().endsWith(`@${mail.toLowerCase()}`)) {
        const local = String(raw).split('@')[0].trim() || 'demo';
        return `${local}@${mail}`;
      }
      return raw;
    };
    if (opts.elementId) {
      const loc = this.page.locator(`[data-od-id="${opts.elementId}"]`).first();
      const label = await this.labelOf(loc);
      const reason = this.typeBlockReason(label);
      if (reason) throw new Error(reason);
      await this.cursorAt(loc);
      await loc.fill(safeText(label, await loc.getAttribute('type'), opts.text), { timeout: 4000 });
      this.lastActionAt = Date.now();
      return;
    }
    if (opts.matchText) {
      const id = await this.resolveByText(opts.matchText);
      if (!id) throw new Error(`Element not found by text: ${opts.matchText}`);
      const loc = this.page.locator('[data-od-match="1"]').first();
      const label = await this.labelOf(loc);
      const reason = this.typeBlockReason(label);
      if (reason) throw new Error(reason);
      await this.cursorAt(loc);
      await loc.fill(safeText(label, await loc.getAttribute('type'), opts.text), { timeout: 4000 });
      this.lastActionAt = Date.now();
      await this.page.evaluate(() => {
        const walk = (node: Document | ShadowRoot) => {
          node.querySelectorAll('[data-od-match="1"]').forEach((e) => e.removeAttribute('data-od-match'));
          node.querySelectorAll('*').forEach((el) => {
            if ((el as HTMLElement).shadowRoot) walk((el as HTMLElement).shadowRoot!);
          });
        };
        walk(document);
      });
    }
  }

  private async navigate(pathOrUrl: string) {
    const place = (this.flow.sandbox?.places || []).find(
      (p) =>
        p.name.toLowerCase() === String(pathOrUrl || '').toLowerCase() ||
        p.url.toLowerCase() === String(pathOrUrl || '').toLowerCase()
    );
    const destination = place ? place.url : pathOrUrl;
    const placeBase = place ? this.flow.sandbox?.url || this.page.url() : this.page.url();
    const url = new URL(destination, placeBase).toString();
    const origin = new URL(url).origin;
    const allowed = this.flow.allowedOrigins.length
      ? this.flow.allowedOrigins
      : [new URL(this.flow.targetUrl).origin];
    if (!allowed.includes(origin)) throw new Error(`Navigation outside allowed origins: ${origin}`);
    await this.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20_000 });
    await this.applySandbox();
    this.recordScreen();
  }

  private async scroll(dy: number) {
    await this.page.evaluate((d) => window.scrollBy(0, d), dy || 300);
  }

  private async doAction(action: {
    type: string;
    elementId?: string;
    matchText?: string;
    text?: string;
    path?: string;
    dy?: number;
    ms?: number;
  }) {
    switch (action.type) {
      case 'click':
        await this.click({ elementId: action.elementId, matchText: action.matchText });
        break;
      case 'type':
        await this.type({ elementId: action.elementId, matchText: action.matchText, text: action.text || '' });
        break;
      case 'navigate':
        await this.navigate(action.path || '/');
        break;
      case 'scroll':
        await this.scroll(action.dy || 300);
        this.lastActionAt = Date.now();
        break;
      case 'wait':
        await this.page.waitForTimeout(Math.min(action.ms || 500, 4000));
        break;
      case 'done':
        break;
      default:
        throw new Error(`Unknown action: ${action.type}`);
    }
  }

  private async runScripted() {
    if (this.scriptedDone) return;
    this.scriptedDone = true;
    const steps = this.branch?.steps?.length ? this.branch.steps : this.flow.steps;
    for (const step of steps) {
      if (this.closed || this.interrupted) break;
      await this.waitWhilePaused();
      if (this.closed || this.interrupted) break;
      if (step.say) {
        await this.say(step.say);
        if (this.interrupted) break;
        await this.page.waitForTimeout(150);
      }
      await this.waitWhilePaused();
      if (this.closed || this.interrupted) break;
      try {
        if (step.action === 'wait') await this.page.waitForTimeout(Math.min(step.ms || 500, 3000));
        else if (step.action === 'click') await this.click({ elementId: step.elementId, matchText: step.matchText });
        else if (step.action === 'type')
          await this.type({ elementId: step.elementId, matchText: step.matchText, text: step.text || '' });
        else if (step.action === 'navigate') await this.navigate(step.path || '/');
        else if (step.action === 'scroll') await this.scroll(step.dy || 300);
        else if (step.action === 'done') break;
      } catch (err) {
        if (this.interrupted) break;
        await this.say(`I couldn't complete that step (${(err as Error).message}).`);
        break;
      }
      if (this.interrupted) break;
      await this.page.waitForTimeout(500);
    }
  }

  private agentMode(): 'auto' | 'llm' | 'scripted' | 'hybrid' {
    return this.flow.agentMode || 'auto';
  }

  private startUsesScripted(): boolean {
    const mode = this.agentMode();
    return mode === 'scripted' || mode === 'hybrid' || !llmConfigured(this.byoCredential);
  }

  private answerUsesLLM(): boolean {
    return llmConfigured(this.byoCredential) && this.agentMode() !== 'scripted';
  }

  private async runLLM(userText: string, opts: { answerOnly?: boolean } = {}) {
    const session = store.getSession(this.sessionId);
    const transcript = session?.transcript || [];
    const prior = transcript
      .slice(0, -1)
      .filter((t) => t.role === 'user' || t.role === 'assistant')
      .slice(-6)
      .map((t) => ({
        role: (t.role === 'assistant' ? 'assistant' : 'user') as 'assistant' | 'user',
        content: t.text,
      }));

    const snap = await this.snapshot();
    const messages: ChatMessage[] = [
      {
        role: 'system',
        content:
          `${buildSystemPrompt(this.flow, session?.personalization)}\nThe visitor's language is ${this.language}.` +
          (opts.answerOnly
            ? '\nThis turn is question-only: answer the visitor from the approved knowledge and current screen, do not click, type, navigate or scroll. Use {"type":"done"} as the action.'
            : ''),
      },
      ...prior,
      { role: 'user', content: `Visitor says: ${userText}\n\n${buildSnapshotMessage(snap)}` },
    ];

    for (let i = 0; i < 6; i++) {
      if (this.closed || this.interrupted) break;
      await this.waitWhilePaused();
      if (this.closed || this.interrupted) break;
      let sayPromise: Promise<void> | null = null;
      let streamedSay = '';
      let lastDelta = '';
      const raw = await chatStream(messages, (_delta, partial) => {
        const partialSay = extractPartialSay(partial);
        if (!partialSay) return;
        const text = partialSay.value.trim();
        if (!text || text === lastDelta) return;
        lastDelta = text;
        if (!this.closed && !this.interrupted) this.sendFn({ type: 'assistant_delta', text });
        if (partialSay.complete && !sayPromise && !this.interrupted) {
          streamedSay = partialSay.value;
          sayPromise = this.say(partialSay.value);
        }
      }, { teamId: store.getSession(this.sessionId)?.teamId, source: 'live_agent' }, this.byoCredential);
      if (sayPromise) await sayPromise;
      const parsed = parseAgentResponse(raw);
      if (!parsed) {
        await this.say("I'm sorry, I got a bit lost there — could you say that again?");
        break;
      }
      if (parsed.say && !streamedSay) await this.say(parsed.say);
      if (this.interrupted) break;
      messages.push({ role: 'assistant', content: raw });
      if (opts.answerOnly) break;
      const action = parsed.action;
      if (!action || action.type === 'done') break;
      try {
        await this.doAction(action);
      } catch (err) {
        if (this.interrupted) break;
        await this.say(`I couldn't complete that step (${(err as Error).message}).`);
        break;
      }
      if (this.interrupted) break;
      await this.page.waitForTimeout(700);
      const nextSnap = await this.snapshot().catch(() => null);
      if (!nextSnap) break;
      messages.push({ role: 'user', content: buildSnapshotMessage(nextSnap) });
    }
  }

  private offlineAnswer(question: string): string {
    return answerFromKnowledge(question, this.flow.knowledge || '', this.language);
  }

  private async processStart(payload: StartPayload) {
    if (this.closed || this.started) return;
    this.interrupted = false;
    this.started = true;
    store.markSessionStarted(this.sessionId);
    if (payload.visitor) store.updateVisitor(this.sessionId, payload.visitor);
    if (payload.language) {
      this.language = payload.language;
      store.setSessionLanguage(this.sessionId, payload.language);
    }
    this.sendState('thinking');
    await this.waitWhilePaused();
    if (payload.branch) {
      const branch = (this.flow.branches || []).find((b) => b.id === payload.branch);
      if (branch) {
        this.branch = branch;
        store.setSessionBranch(this.sessionId, { id: branch.id, label: branch.label, task: branch.task });
        if (branch.url && this.page.url() !== branch.url) {
          try {
            await this.page.goto(branch.url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
            await this.applySandbox();
            this.recordScreen();
          } catch {
            /* branch URL override is best effort */
          }
        }
      }
    }
    const openingLine =
      this.branch?.opening ||
      (this.flow.mode === 'live' && this.flow.sandbox?.greeting ? this.flow.sandbox.greeting : this.flow.opening);
    const startPrompt = this.branch
      ? `Start the demo for this path: ${this.branch.label}${this.branch.task ? `. Task: ${this.branch.task}` : ''}${this.branch.description ? `. ${this.branch.description}` : ''}`
      : 'Start the demo and show me around.';
    try {
      if (openingLine) await this.say(openingLine);
      if (this.startUsesScripted()) await this.runScripted();
      else await this.runLLM(startPrompt);
    } catch (err) {
      await this.say(`Sorry, something went wrong: ${(err as Error).message}`);
    } finally {
      this.sendState('ready');
    }
  }

  private async processUserMessage(userText: string) {
    if (this.closed) return;
    this.interrupted = false;
    this.lastVisitorText = userText || '';
    this.lastVisitorAt = Date.now();
    store.appendTranscript(this.sessionId, { role: 'user', text: userText });
    this.sendState('thinking');
    await this.waitWhilePaused();
    try {
      if (!this.started) {
        this.started = true;
        store.markSessionStarted(this.sessionId);
        if (this.flow.opening) await this.say(this.flow.opening);
        if (this.startUsesScripted()) await this.runScripted();
        else await this.runLLM(userText);
        if (this.agentMode() === 'hybrid' && this.answerUsesLLM()) await this.runLLM(userText, { answerOnly: true });
      } else if (this.answerUsesLLM()) {
        await this.runLLM(userText, { answerOnly: this.agentMode() === 'hybrid' });
      } else {
        await this.say(this.offlineAnswer(userText));
      }
    } catch (err) {
      await this.say(`Sorry, something went wrong: ${(err as Error).message}`);
    } finally {
      this.sendState('ready');
    }
  }

  handleStart(payload: StartPayload = {}): Promise<void> {
    this.queue = this.queue.then(() => this.processStart(payload)).catch((err) => {
      console.error('agent error:', err);
      this.sendFn({ type: 'state', status: 'error', message: String((err as Error)?.message || err) });
    });
    return this.queue;
  }

  handleUserMessage(userText: string): Promise<void> {
    this.queue = this.queue.then(() => this.processUserMessage(userText)).catch((err) => {
      console.error('agent error:', err);
      this.sendFn({ type: 'state', status: 'error', message: String((err as Error)?.message || err) });
    });
    return this.queue;
  }

  async handleVisitorClick(xNorm: number, yNorm: number) {
    if (this.closed) return;
    const vp = this.page.viewportSize() || { width: 1280, height: 800 };
    const x = Math.max(0.01, Math.min(0.99, xNorm));
    const y = Math.max(0.01, Math.min(0.99, yNorm));
    this.sendFn({ type: 'cursor', x, y, click: true });
    await this.page.mouse.click(x * vp.width, y * vp.height).catch(() => {});
    this.recordScreen();
  }

  async close() {
    if (this.closed) return;
    this.closed = true;
    this.interrupted = true;
    this.paused = false;
    this.byoCredential = undefined;
    const waiters = this.pauseWaiters.splice(0);
    for (const w of waiters) w();
    const recording = await this.recorder.stop();
    try {
      store.endSession(this.sessionId);
      store.setSessionRecording(this.sessionId, recording);
    } catch {
      /* ignore */
    }
    this.sendFn({ type: 'state', status: 'ended' });
    await this.context.close().catch(() => {});
    await this.browser.close().catch(() => {});
  }
}
