import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import type { ByoCredential } from './byo.js';
import { chatStream, llmConfigured, type ChatMessage } from './llm.js';
import { answerFromKnowledge } from './offline.js';
import { buildSnapshotMessage, buildSystemPrompt, extractPartialSay, parseAgentResponse } from './prompts.js';
import * as store from './store.js';
import { speakStreaming } from './voice.js';
import { SessionRecorder } from './session-recording.js';
import type { DemoBranch, Flow, ScreenRecord, Snapshot, VisitorInfo } from './types.js';

type StartPayload = { visitor?: VisitorInfo; language?: string; branch?: string };

function mimeFor(file: string): string {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  return 'image/jpeg';
}

/**
 * Mapped demo: the product is a set of recorded screens.
 * No browser, no live product — the agent switches between screens and narrates,
 * which is the "Mapped" half of Cedric's two ways to show a product.
 */
export class MappedAgent {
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
  private byoCredential?: ByoCredential;
  private readonly recorder: SessionRecorder;
  private readonly screens: ScreenRecord[];
  private index = 0;

  private constructor(
    private readonly sessionId: string,
    private readonly flow: Flow,
    private readonly sendFn: (msg: unknown) => void
  ) {
    this.language = flow.language || 'en';
    this.screens = (flow.screens || []).filter((s) => s && s.image);
    this.recorder = new SessionRecorder(sessionId, store.recordingAllowed(sessionId, flow.teamId));
  }

  static async create(sessionId: string, flow: Flow, send: (msg: unknown) => void): Promise<MappedAgent> {
    const agent = new MappedAgent(sessionId, flow, send);
    agent.recorder.start();
    await agent.showScreen(0);
    agent.sendFn({ type: 'state', status: 'ready' });
    return agent;
  }

  private sendState(status: string, extra: Record<string, unknown> = {}) {
    this.sendFn({ type: 'state', status, ...extra });
  }

  private async frameFor(screen: ScreenRecord): Promise<{ data: string; mime: string } | null> {
    const img = screen.image || '';
    try {
      if (img.startsWith('/images/')) {
        const file = path.join(config.dataDir, 'images', path.basename(img));
        if (!fs.existsSync(file)) return null;
        const buf = fs.readFileSync(file);
        return { data: buf.toString('base64'), mime: mimeFor(file) };
      }
      if (img.startsWith('data:')) {
        const m = img.match(/^data:([^;]+);base64,(.*)$/s);
        if (m) return { data: m[2], mime: m[1] };
        return null;
      }
      if (/^https?:\/\//i.test(img)) {
        const res = await fetch(img, { signal: AbortSignal.timeout(15_000) });
        if (!res.ok) return null;
        const buf = Buffer.from(await res.arrayBuffer());
        return { data: buf.toString('base64'), mime: res.headers.get('content-type') || 'image/jpeg' };
      }
    } catch {
      return null;
    }
    return null;
  }

  private async showScreen(i: number) {
    if (!this.screens.length) return;
    this.index = Math.max(0, Math.min(this.screens.length - 1, i));
    const screen = this.screens[this.index];
    const frame = await this.frameFor(screen);
    if (frame) {
      this.recorder.addFrame(frame.data);
      this.sendFn({
        type: 'frame',
        data: frame.data,
        mime: frame.mime,
        screenId: screen.id || `screen-${this.index + 1}`,
        title: screen.title || '',
        hotspots: screen.hotspots || [],
      });
    }
    try {
      store.noteScreen(this.sessionId, `mapped:${screen.title || screen.id || this.index + 1}`);
    } catch {
      /* ignore */
    }
  }

  private screenSnapshot(): Snapshot {
    const current = this.screens[this.index];
    return {
      url: `mapped://screen-${this.index + 1}`,
      title: current?.title || `Screen ${this.index + 1}`,
      text: [current?.caption, current?.text].filter(Boolean).join('\n').slice(0, 2500),
      interactive: [
        ...this.screens.map((s, i) => ({
          id: `screen-${i + 1}`,
          tag: 'button',
          text: s.title || `Screen ${i + 1}`,
        })),
        ...(this.screens[this.index]?.hotspots || []).flatMap((h) => {
          const keys = h.targets?.length ? h.targets : h.target ? [h.target] : [];
          return keys.map((key) => ({
            id: `screen-${Math.max(1, this.screens.findIndex((scr) => scr.id === key) + 1)}`,
            tag: 'button',
            text: `${h.label} (hotspot)`,
          }));
        }),
      ],
    };
  }

  private screenIndexByKey(key: string): number {
    const k = (key || '').trim().toLowerCase();
    if (!k) return -1;
    for (let i = 0; i < this.screens.length; i++) {
      const s = this.screens[i];
      const id = (s.id || `screen-${i + 1}`).toLowerCase();
      const title = (s.title || '').toLowerCase();
      if (id === k || `screen-${i + 1}` === k || title === k) return i;
    }
    for (let i = 0; i < this.screens.length; i++) {
      const s = this.screens[i];
      const id = (s.id || `screen-${i + 1}`).toLowerCase();
      const title = (s.title || '').toLowerCase();
      if (title && (title.includes(k) || k.includes(title))) return i;
      if (id && k.includes(id)) return i;
    }
    const n = Number(k.replace(/[^0-9]/g, ''));
    if (Number.isFinite(n) && n >= 1 && n <= this.screens.length) return n - 1;
    return -1;
  }

  private async gotoKey(key: string) {
    const i = this.screenIndexByKey(key);
    if (i !== -1) await this.showScreen(i);
  }

  private async waitWhilePaused() {
    while (this.paused && !this.closed) {
      await new Promise<void>((resolve) => this.pauseWaiters.push(resolve));
    }
  }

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
    const sayId = `${this.sessionId}-m${++this.saySeq}`;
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
        await new Promise((r) => setTimeout(r, 350));
      }
      await this.waitWhilePaused();
      if (this.closed || this.interrupted) break;
      const key = step.matchText || step.elementId || step.path || '';
      if (step.action === 'click' || step.action === 'navigate') {
        if (key) await this.gotoKey(key);
      } else if (step.action === 'wait') {
        await new Promise((r) => setTimeout(r, Math.min(step.ms || 500, 3000)));
      } else if (step.action === 'done') {
        break;
      }
      // type/scroll have no meaning in mapped mode
      await new Promise((r) => setTimeout(r, 600));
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
    const firstSnap = this.screenSnapshot();
    const messages: ChatMessage[] = [
      {
        role: 'system',
        content:
          `${buildSystemPrompt(this.flow, session?.personalization)}\n` +
          `This is a Mapped demo: the product is a set of recorded screens, not a live browser. ` +
          `Use click actions with elementId="screen-N" (or the screen title as matchText) to switch screens. ` +
          `Type and scroll are not possible. The visitor's language is ${this.language}.` +
          (opts.answerOnly
            ? ' This turn is question-only: answer the visitor from the approved knowledge and current screen, do not switch screens. Use {"type":"done"} as the action.'
            : ''),
      },
      ...prior,
      { role: 'user', content: `Visitor says: ${userText}\n\n${buildSnapshotMessage(firstSnap)}` },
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
      }, { teamId: store.getSession(this.sessionId)?.teamId, source: 'mapped_agent' }, this.byoCredential);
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
      const key = action.elementId || action.matchText || action.text || action.path || '';
      if (action.type === 'click' || action.type === 'navigate') {
        if (key) await this.gotoKey(key);
      } else if (action.type === 'wait') {
        await new Promise((r) => setTimeout(r, Math.min(action.ms || 500, 3000)));
      }
      await new Promise((r) => setTimeout(r, 600));
      if (this.interrupted) break;
      messages.push({ role: 'user', content: buildSnapshotMessage(this.screenSnapshot()) });
    }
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
        if (branch.screenId) {
          const idx = this.screenIndexByKey(branch.screenId);
          if (idx !== -1) await this.showScreen(idx);
        }
      }
    }
    const openingLine = this.branch?.opening || this.flow.opening;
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
        await this.say(answerFromKnowledge(userText, this.flow.knowledge || '', this.language));
      }
    } catch (err) {
      await this.say(`Sorry, something went wrong: ${(err as Error).message}`);
    } finally {
      this.sendState('ready');
    }
  }

  handleStart(payload: StartPayload = {}): Promise<void> {
    this.queue = this.queue.then(() => this.processStart(payload)).catch((err) => {
      console.error('mapped agent error:', err);
      this.sendFn({ type: 'state', status: 'error', message: String((err as Error)?.message || err) });
    });
    return this.queue;
  }

  handleUserMessage(userText: string): Promise<void> {
    this.queue = this.queue.then(() => this.processUserMessage(userText)).catch((err) => {
      console.error('mapped agent error:', err);
      this.sendFn({ type: 'state', status: 'error', message: String((err as Error)?.message || err) });
    });
    return this.queue;
  }

  /** Visitor clicked a recorded hotspot: switch to its target screen when linked. */
  async handleHotspot(id: string) {
    if (this.closed || this.paused) return;
    const screen = this.screens[this.index];
    const hotspot = screen?.hotspots?.find((h) => h.id === id);
    if (!hotspot) return;
    this.sendFn({
      type: 'cursor',
      x: hotspot.x + hotspot.w / 2,
      y: hotspot.y + hotspot.h / 2,
      click: true,
    });
    const keys = hotspot.targets?.length ? hotspot.targets : hotspot.target ? [hotspot.target] : [];
    const candidates = keys.map((key) => this.screenIndexByKey(key)).filter((i) => i !== -1);
    if (candidates.length) {
      const next = candidates.find((i) => i !== this.index) ?? candidates[0];
      if (next !== this.index) await this.showScreen(next);
    }
  }

  async handleVisitorClick(xNorm: number, yNorm: number) {
    if (this.closed || this.paused) return;
    this.sendFn({ type: 'cursor', x: xNorm, y: yNorm, click: true });
    if (this.index < this.screens.length - 1) {
      await this.showScreen(this.index + 1);
    }
  }

  /** Set or clear the visitor's per-session provider key; it stays in memory only. */
  setByoCredential(credential?: ByoCredential) {
    this.byoCredential = credential?.apiKey
      ? { apiKey: credential.apiKey, ...(credential.provider ? { provider: credential.provider } : {}) }
      : undefined;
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
  }
}
