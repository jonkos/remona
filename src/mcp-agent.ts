import { chat, llmConfigured } from './llm.js';
import { answerFromKnowledge } from './offline.js';
import { personalizationFromParts, personalizeFlow, variantFlow } from './flow-variants.js';
import * as store from './store.js';
import type { DemoBranch, Flow, FlowStep, McpAgentState, Session, VisitorInfo } from './types.js';

export type McpStartInput = {
  visitor?: Partial<VisitorInfo>;
  source?: Record<string, string>;
  page?: string;
  language?: string;
  branch?: string;
  team?: boolean;
  uid?: string;
  email?: string;
  name?: string;
  company?: string;
  plan?: string;
  goal?: string;
};

export type McpMessageInput = {
  message: string;
  visitor?: Partial<VisitorInfo>;
  email?: string;
  name?: string;
  company?: string;
  note?: string;
};

type McpAction = {
  type: string;
  elementId?: string;
  matchText?: string;
  text?: string;
  path?: string;
  dy?: number;
  ms?: number;
  summary?: string;
};

export type McpConversationView = {
  conversation_id: string;
  demo: {
    id: string;
    slug: string;
    name: string;
    product: string;
    goal: string;
    mode: Flow['mode'];
    language: string;
    url: string;
  };
  status: Session['status'];
  opening: string;
  reply?: string;
  transcript: Array<{ role: string; text: string; at: string }>;
  script: Array<{ step: number; say?: string; action?: string; matchText?: string; path?: string }>;
  step: { index: number; total: number; completed: boolean };
  progress: number;
  screen: McpScreen | null;
  cta: { label: string; url: string } | null;
  starters: string[];
  suggestions: string[];
  lead: Session['lead'] | null;
  visitor: VisitorInfo | null;
  used_llm: boolean;
  action?: McpAction;
};

export type McpScreen = {
  index: number;
  total: number;
  id?: string;
  title?: string;
  caption?: string;
  text?: string;
  image?: string;
  hotspots?: number;
};

const QUESTION_RE =
  /(?:\?|^\s*(?:what|how|why|when|where|who|which|can|could|do|does|did|is|are|will|would|should|have|has|tell me|explain|describe|show me about|kako|šta|sta|zašto|zasto|gde|gdje|kada|ko|koji|koja|koje|da li|koliko|možeš|mozes|mozeš|objasni|reci mi)\b)/i;

function nowIso(): string {
  return new Date().toISOString();
}

function cleanLanguage(value: unknown, fallback: string): string {
  const raw = String(value || '').trim().toLowerCase().replace('_', '-');
  return /^[a-z]{2,3}(?:-[a-z0-9]{2,8})?$/.test(raw) ? raw.slice(0, 16) : fallback || 'en';
}

function isQuestion(message: string): boolean {
  return QUESTION_RE.test(String(message || '').trim());
}

/** Apply the same variant + personalization rules as the public widget. */
export function mcpFlowForSession(flow: Flow, session: Session): Flow {
  return personalizeFlow(variantFlow(flow, session.variant), session.personalization);
}

function branchFor(flow: Flow, branchId: string | undefined): DemoBranch | undefined {
  if (!branchId) return undefined;
  const key = String(branchId).trim().toLowerCase();
  return (flow.branches || []).find(
    (branch) => branch.id.toLowerCase() === key || String(branch.label || '').toLowerCase() === key
  );
}

function stepsFor(flow: Flow, session: Session): FlowStep[] {
  const branch = branchFor(flow, session.branch);
  return branch?.steps?.length ? branch.steps : flow.steps || [];
}

function actionFromStep(step: FlowStep): McpAction | undefined {
  if (!step.action) return undefined;
  return {
    type: step.action,
    ...(step.elementId ? { elementId: step.elementId } : {}),
    ...(step.matchText ? { matchText: step.matchText } : {}),
    ...(step.text ? { text: step.text } : {}),
    ...(step.path ? { path: step.path } : {}),
    ...(step.dy !== undefined ? { dy: step.dy } : {}),
    ...(step.ms !== undefined ? { ms: step.ms } : {}),
    ...(step.say ? { summary: step.say.slice(0, 200) } : {}),
  };
}

function describeAction(step: FlowStep): string {
  if (!step.action) return '';
  const target = step.matchText || step.elementId || step.path || step.text || '';
  if (step.action === 'done') return 'That completes the walkthrough.';
  if (step.action === 'wait') return 'One moment while the product loads.';
  if (step.action === 'scroll') return 'Scrolling the page.';
  if (step.action === 'navigate') return target ? `Opening ${target}.` : 'Opening the next page.';
  if (step.action === 'type') return target ? `Typing into ${target}.` : 'Typing the sample values.';
  return target ? `Clicking ${target}.` : 'Continuing in the product.';
}

function closingLine(flow: Flow): string {
  const cta = flow.ctaUrl ? `: ${flow.ctaUrl}` : '';
  if (flow.ctaLabel) return `That's the walkthrough. ${flow.ctaLabel}${cta}`;
  return "That's the walkthrough. Ask me anything else about the product.";
}

function resolveScreenIndex(flow: Flow, key: string, current: number): number {
  const screens = flow.screens || [];
  if (!screens.length) return current;
  const raw = String(key || '').trim().toLowerCase();
  if (!raw) return current;
  for (let i = 0; i < screens.length; i++) {
    const screen = screens[i];
    const id = String(screen.id || `screen-${i + 1}`).toLowerCase();
    const title = String(screen.title || '').toLowerCase();
    if (id === raw || `screen-${i + 1}` === raw || (title && (title === raw || title.includes(raw) || raw.includes(title)))) return i;
  }
  const numeric = Number(raw.replace(/[^0-9]/g, ''));
  if (Number.isFinite(numeric) && numeric >= 1 && numeric <= screens.length) return numeric - 1;
  return current;
}

function screenFor(flow: Flow, index: number): McpScreen | null {
  const screens = flow.screens || [];
  if (!screens.length) return null;
  const i = Math.max(0, Math.min(screens.length - 1, index || 0));
  const screen = screens[i];
  return {
    index: i + 1,
    total: screens.length,
    ...(screen.id ? { id: screen.id } : {}),
    ...(screen.title ? { title: screen.title } : {}),
    ...(screen.caption ? { caption: screen.caption } : {}),
    ...(screen.text ? { text: screen.text.slice(0, 1000) } : {}),
    ...(screen.image ? { image: screen.image } : {}),
    hotspots: (screen.hotspots || []).length,
  };
}

function scriptView(steps: FlowStep[]): McpConversationView['script'] {
  return steps.slice(0, 40).map((step, i) => ({
    step: i + 1,
    ...(step.say ? { say: step.say } : {}),
    ...(step.action ? { action: step.action } : {}),
    ...(step.matchText ? { matchText: step.matchText } : {}),
    ...(step.path ? { path: step.path } : {}),
  }));
}

function suggestionsFor(flow: Flow, completed: boolean, question: boolean): string[] {
  if (completed) {
    const out: string[] = [];
    if (flow.ctaLabel) out.push(flow.ctaLabel);
    out.push('Ask a product question');
    return out;
  }
  return question
    ? ['Continue the tour', 'Ask another question']
    : ['Continue', 'How does it work?', 'What does it cost?'];
}

function failureState(session: Session): McpAgentState {
  return session.mcpAgent || { channel: 'mcp', stepIndex: 0, updatedAt: nowIso() };
}

export function startMcpConversation(flow: Flow, input: McpStartInput = {}): {
  session: Session;
  flow: Flow;
  branch?: DemoBranch;
  opening: string;
  steps: FlowStep[];
} {
  if (flow.status !== 'active') throw new Error('This demo is not active.');
  const branchKey = input.branch ? String(input.branch) : undefined;
  if (branchKey && !branchFor(flow, branchKey)) throw new Error(`Unknown branch: ${branchKey}`);

  const visitor = (input.visitor || {}) as VisitorInfo;
  const source = input.source || {};
  const personalization = personalizationFromParts(visitor, source, input);
  const language = cleanLanguage(input.language, flow.language || 'en');
  const session = store.createSession(flow.id, {
    visitor,
    source,
    page: input.page || 'mcp',
    language,
    team: Boolean(input.team),
    personalization,
  });
  store.markSessionStarted(session.id);
  store.setSessionLanguage(session.id, language);

  const effective = mcpFlowForSession(flow, store.getSession(session.id) || session);
  const branch = branchFor(effective, branchKey);
  if (branch) {
    store.setSessionBranch(session.id, { id: branch.id, label: branch.label, task: branch.task });
  }
  const steps = branch?.steps?.length ? branch.steps : effective.steps || [];
  const opening = branch?.opening || effective.opening || steps.find((step) => step.say)?.say || '';
  let screenIndex = 0;
  if (branch?.screenId) screenIndex = Math.max(0, resolveScreenIndex(effective, branch.screenId, 0));
  if (opening) store.appendTranscript(session.id, { role: 'assistant', text: opening });
  store.setSessionMcpState(session.id, { stepIndex: 0, screenIndex, completed: false });
  store.noteScreen(session.id, screenIndex > 0 ? `mapped:${effective.screens?.[screenIndex]?.title || `screen-${screenIndex + 1}`}` : 'mcp:start');
  const updated = store.getSession(session.id) || session;
  return { session: updated, flow: effective, ...(branch ? { branch } : {}), opening, steps };
}

export function conversationView(
  sessionId: string,
  teamId: string | undefined,
  opts: { reply?: string; usedLlm?: boolean; action?: McpAction; demoUrl?: string } = {}
): McpConversationView {
  const session = store.getSession(sessionId, teamId);
  if (!session) throw new Error('No conversation with that id in your account.');
  const rawFlow = store.getFlow(session.flowId, teamId);
  if (!rawFlow) throw new Error('No demo with that id in your account.');
  const flow = mcpFlowForSession(rawFlow, session);
  const steps = stepsFor(flow, session);
  const state = failureState(session);
  const screen = screenFor(flow, state.screenIndex || 0);
  const completed = Boolean(state.completed);
  const lastQuestion = [...session.transcript].reverse().find((entry) => entry.role === 'user');
  const lead = session.lead || (session.visitor?.email ? { email: session.visitor.email, name: session.visitor.name } : null);
  const opening = session.transcript.find((entry) => entry.role === 'assistant')?.text || flow.opening || '';
  const baseUrl = String(flow.targetUrl || '');
  return {
    conversation_id: session.id,
    demo: {
      id: flow.id,
      slug: flow.slug || flow.token,
      name: flow.name,
      product: flow.product,
      goal: flow.goal,
      mode: flow.mode,
      language: session.language || flow.language || 'en',
      url: opts.demoUrl || baseUrl,
    },
    status: session.status,
    opening,
    ...(opts.reply ? { reply: opts.reply } : {}),
    transcript: session.transcript.map((entry) => ({ role: entry.role, text: entry.text, at: entry.at })),
    script: scriptView(steps),
    step: { index: Math.min(state.stepIndex || 0, steps.length), total: steps.length, completed },
    progress: steps.length ? Math.round(((state.stepIndex || 0) / steps.length) * 100) : 100,
    screen,
    cta: flow.ctaLabel || flow.ctaUrl ? { label: flow.ctaLabel || '', url: flow.ctaUrl || '' } : null,
    starters: flow.sandbox?.starters || [],
    suggestions: suggestionsFor(flow, completed, Boolean(lastQuestion && isQuestion(lastQuestion.text))),
    lead,
    visitor: session.visitor || null,
    used_llm: Boolean(opts.usedLlm),
    ...(opts.action ? { action: opts.action } : {}),
  };
}

type ReplyResult = {
  reply: string;
  action?: McpAction;
  stepIndex: number;
  screenIndex: number;
  completed: boolean;
  usedLlm: boolean;
};

function nextScripted(flow: Flow, steps: FlowStep[], state: McpAgentState): ReplyResult {
  let index = Math.min(state.stepIndex || 0, steps.length);
  let screenIndex = state.screenIndex || 0;
  let action: McpAction | undefined;
  let reply = '';
  let completed = Boolean(state.completed);

  while (index < steps.length) {
    const step = steps[index];
    const stepAction = actionFromStep(step);
    if (stepAction && (stepAction.type === 'click' || stepAction.type === 'navigate')) {
      const key = stepAction.elementId || stepAction.matchText || stepAction.path || '';
      if (key) screenIndex = resolveScreenIndex(flow, key, screenIndex);
    }
    if (stepAction) action = stepAction;
    index += 1;
    if (step.say) {
      reply = step.say;
      break;
    }
    if (step.action === 'done') {
      reply = closingLine(flow);
      completed = true;
      break;
    }
    reply = describeAction(step);
    if (reply) break;
  }

  if (!reply) {
    reply = closingLine(flow);
    completed = true;
  }
  if (index >= steps.length) completed = true;
  return { reply, ...(action ? { action } : {}), stepIndex: index, screenIndex, completed, usedLlm: false };
}

function extractJsonObject(raw: string): any | null {
  let text = String(raw || '').trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) text = fence[1].trim();
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        const parsed = JSON.parse(text.slice(start, end + 1));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
      } catch {
        return null;
      }
    }
  }
  return null;
}

function cleanAction(raw: any): McpAction | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const type = String(raw.type || '').trim().toLowerCase();
  if (!['click', 'type', 'navigate', 'scroll', 'wait', 'done'].includes(type)) return undefined;
  const out: McpAction = { type };
  for (const key of ['elementId', 'matchText', 'text', 'path', 'summary'] as const) {
    if (typeof raw[key] === 'string' && raw[key].trim()) out[key] = raw[key].trim().slice(0, 200);
  }
  if (typeof raw.dy === 'number' && Number.isFinite(raw.dy)) out.dy = raw.dy;
  if (typeof raw.ms === 'number' && Number.isFinite(raw.ms)) out.ms = raw.ms;
  return out;
}

function buildMcpPrompt(
  flow: Flow,
  session: Session,
  steps: FlowStep[],
  state: McpAgentState,
  language: string,
  answerOnly: boolean
): string {
  const personalization = session.personalization;
  const buyer: string[] = [];
  if (personalization?.name) buyer.push(`Name: ${personalization.name}`);
  if (personalization?.company) buyer.push(`Company: ${personalization.company}`);
  if (personalization?.plan) buyer.push(`Plan or interest: ${personalization.plan}`);
  if (personalization?.goal) buyer.push(`What they want to see: ${personalization.goal}`);
  const screen = screenFor(flow, state.screenIndex || 0);
  const stepIndex = Math.min(state.stepIndex || 0, steps.length);
  const current = steps[stepIndex];
  const upcoming = steps.slice(stepIndex, stepIndex + 4).map((step, i) => `${stepIndex + i + 1}. ${step.say || describeAction(step)}`);
  return `You are Remona, an AI demo engineer having a live text conversation through an MCP client.
You demonstrate a software product and answer the visitor's questions from approved knowledge.

Product demo: ${flow.name}
Product: ${flow.product}
Goal: ${flow.goal}
Reply language: ${language}
${buyer.length ? `\nKnown buyer context (use naturally, never invent more):\n- ${buyer.join('\n- ')}\n` : ''}
Approved knowledge (use only this for product, pricing and feature claims; if unsure, say you'll check):
${flow.knowledge || '(none)'}

Demo script progress: step ${stepIndex} of ${steps.length} already narrated.
Upcoming script:
${upcoming.length ? upcoming.join('\n') : '(tour complete)'}
${current?.say ? `Current scripted line: ${current.say}` : ''}
${screen ? `Current mapped screen: ${screen.title || `Screen ${screen.index}`}. ${screen.caption || ''}` : ''}
${answerOnly ? 'This turn is an answer-only question: answer the visitor from the approved knowledge. Do not advance the tour.' : 'You may advance the tour when the visitor asks to continue or the next scripted step is the natural reply.'}

Rules:
- Be concise and natural, like a sales engineer. 1–2 sentences.
- Reply in the visitor's language (${language}).
- Do not claim prices or features not in the approved knowledge.
- Reply with ONE JSON object only, no markdown fences, no extra text.
JSON schema:
{
  "say": "what you say to the visitor",
  "advance": true, // true only when the next scripted step should be consumed after this reply
  "action": // optional, one of:
    {"type":"click","matchText":"visible button text"} |
    {"type":"type","matchText":"visible field label","text":"..."} |
    {"type":"navigate","path":"/relative-path"} |
    {"type":"done","summary":"..."}
}`;
}

async function llmReply(
  flow: Flow,
  session: Session,
  steps: FlowStep[],
  state: McpAgentState,
  message: string,
  language: string,
  answerOnly: boolean
): Promise<ReplyResult | null> {
  const prior = session.transcript
    .filter((entry) => entry.role === 'user' || entry.role === 'assistant')
    .slice(-8)
    .map((entry) => ({
      role: (entry.role === 'assistant' ? 'assistant' : 'user') as 'assistant' | 'user',
      content: entry.text,
    }));
  const messages = [
    { role: 'system' as const, content: buildMcpPrompt(flow, session, steps, state, language, answerOnly) },
    ...prior,
    { role: 'user' as const, content: `Visitor says: ${message}` },
  ];
  let raw = '';
  try {
    raw = await chat(messages, { teamId: session.teamId, source: 'mcp_agent' });
  } catch {
    return null;
  }
  const parsed = extractJsonObject(raw);
  if (!parsed || typeof parsed.say !== 'string' || !parsed.say.trim()) return null;
  const action = cleanAction(parsed.action);
  const advance = !answerOnly && (parsed.advance === true || ['click', 'navigate', 'type'].includes(String(action?.type || '')));
  let stepIndex = Math.min(state.stepIndex || 0, steps.length);
  if (advance && stepIndex < steps.length) stepIndex += 1;
  if (answerOnly) stepIndex = state.stepIndex || 0;
  let screenIndex = state.screenIndex || 0;
  if (action) {
    const key = action.elementId || action.matchText || action.path || '';
    if (key) screenIndex = resolveScreenIndex(flow, key, screenIndex);
  }
  const completed = Boolean(state.completed) || action?.type === 'done' || stepIndex >= steps.length;
  return {
    reply: parsed.say.trim().slice(0, 2000),
    ...(action ? { action } : {}),
    stepIndex,
    screenIndex,
    completed,
    usedLlm: true,
  };
}

export async function sendMcpMessage(
  sessionId: string,
  teamId: string | undefined,
  input: McpMessageInput
): Promise<{ session: Session; flow: Flow; result: ReplyResult; steps: FlowStep[] }> {
  const loaded = store.getSession(sessionId, teamId);
  if (!loaded) throw new Error('No conversation with that id in your account.');
  if (loaded.status === 'ended') throw new Error('This conversation has ended. Start a new one with start_demo_conversation.');
  const rawFlow = store.getFlow(loaded.flowId, teamId);
  if (!rawFlow) throw new Error('No demo with that id in your account.');
  const flow = mcpFlowForSession(rawFlow, loaded);
  const steps = stepsFor(flow, loaded);
  const message = String(input.message || '').trim();
  if (!message) throw new Error('message is required');
  if (message.length > 4000) throw new Error('message must be 4000 characters or fewer');

  const visitor = input.visitor || {};
  const email = String(input.email || visitor.email || '').trim().toLowerCase();
  if (email && !email.includes('@')) throw new Error('A valid email address is required.');
  if (email || input.name || visitor.name || input.company || visitor.company) {
    store.updateVisitor(sessionId, {
      ...(visitor.id ? { id: visitor.id } : {}),
      ...(email ? { email } : {}),
      ...(input.name || visitor.name ? { name: String(input.name || visitor.name) } : {}),
      ...(input.company || visitor.company ? { company: String(input.company || visitor.company) } : {}),
    });
  }
  if (email) store.setLead(sessionId, { ...(input.name || visitor.name ? { name: String(input.name || visitor.name) } : {}), email, ...(input.note ? { note: input.note } : {}) });

  store.appendTranscript(sessionId, { role: 'user', text: message });
  const before = store.getSession(sessionId) || loaded;
  const state = failureState(before);
  const language = before.language || flow.language || 'en';
  const question = isQuestion(message);
  const mode = flow.agentMode || 'auto';
  const useFullLlm = llmConfigured() && (mode === 'auto' || mode === 'llm');
  const useAnswerLlm = llmConfigured() && mode === 'hybrid' && question;

  let result: ReplyResult | null = null;
  if (useFullLlm) result = await llmReply(flow, before, steps, state, message, language, false);
  else if (useAnswerLlm) result = await llmReply(flow, before, steps, state, message, language, true);
  if (!result) {
    if (question) {
      const reply = answerFromKnowledge(message, flow.knowledge || '', language);
      result = {
        reply,
        stepIndex: state.stepIndex || 0,
        screenIndex: state.screenIndex || 0,
        completed: Boolean(state.completed),
        usedLlm: false,
      };
    } else {
      result = nextScripted(flow, steps, state);
    }
  }

  store.appendTranscript(sessionId, { role: 'assistant', text: result.reply });
  store.setSessionMcpState(sessionId, {
    stepIndex: result.stepIndex,
    screenIndex: result.screenIndex,
    completed: result.completed,
    ...(result.action ? { lastAction: result.action.type } : {}),
  });
  const screen = screenFor(flow, result.screenIndex);
  if (screen?.title) store.noteScreen(sessionId, `mapped:${screen.title}`);
  else store.noteScreen(sessionId, `mcp:step-${result.stepIndex}`);
  return { session: store.getSession(sessionId) || before, flow, result, steps };
}

export function endMcpConversation(
  sessionId: string,
  teamId: string | undefined,
  opts: { rating?: number; completed?: boolean } = {}
): { session: Session; flow: Flow; steps: FlowStep[] } {
  const loaded = store.getSession(sessionId, teamId);
  if (!loaded) throw new Error('No conversation with that id in your account.');
  const rawFlow = store.getFlow(loaded.flowId, teamId);
  if (!rawFlow) throw new Error('No demo with that id in your account.');
  const flow = mcpFlowForSession(rawFlow, loaded);
  const steps = stepsFor(flow, loaded);
  const state = failureState(loaded);
  if (opts.completed !== undefined || state.completed) {
    store.setSessionMcpState(sessionId, { completed: opts.completed ?? state.completed });
  }
  if (opts.rating !== undefined) {
    const rating = Math.max(1, Math.min(5, Math.round(Number(opts.rating))));
    if (Number.isFinite(rating)) store.addSessionRating(sessionId, rating);
  }
  store.endSession(sessionId);
  return { session: store.getSession(sessionId) || loaded, flow, steps };
}

