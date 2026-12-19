import { answerFromKnowledge } from './offline.js';
import type { Flow, HelpDoc, HelpDocFaqItem, HelpDocKind, HelpDocSection, HelpDocStep, Session } from './types.js';

export type HelpDocGenerateOptions = {
  kind?: HelpDocKind;
  title?: string;
  useTranscripts?: boolean;
  sessions?: Session[];
};

export type GeneratedHelpDoc = {
  title: string;
  kind: HelpDocKind;
  summary: string;
  sections: HelpDocSection[];
  steps: HelpDocStep[];
  faq: HelpDocFaqItem[];
  language: string;
  generatedFrom: NonNullable<HelpDoc['generatedFrom']>;
};

const KIND_LABEL: Record<HelpDocKind, string> = {
  article: 'Help article',
  onboarding: 'Onboarding guide',
  faq: 'FAQ',
};

export function normalizeHelpDocKind(value: unknown): HelpDocKind {
  return value === 'onboarding' || value === 'faq' ? value : 'article';
}

export function helpDocKindLabel(kind: HelpDocKind): string {
  return KIND_LABEL[kind] || 'Help article';
}

function clean(value: unknown, max = 4000): string {
  return String(value || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function knowledgeChunks(knowledge: string): string[] {
  const text = String(knowledge || '').trim();
  if (!text) return [];
  return text
    .split(/\n+|(?<=[.!?])\s+/)
    .map((line) => line.replace(/^[-*•\d.)\s]+/, '').trim())
    .filter((line) => line.length > 15 && !line.endsWith(':') && !/^#/.test(line))
    .slice(0, 40);
}

function isUnknownAnswer(answer: string): boolean {
  const lower = String(answer || '').toLowerCase();
  return lower.includes("isn't in the documentation") || lower.includes('nije u dokumentaciji');
}

function idToken(prefix: string, index: number): string {
  return `${prefix}-${index + 1}`;
}

function buildSteps(flow: Flow, kind: HelpDocKind): HelpDocStep[] {
  if (kind === 'faq') return [];
  const steps: HelpDocStep[] = [];
  const screens = (flow.screens || []).slice(0, 20);
  if (screens.length) {
    for (let i = 0; i < screens.length; i += 1) {
      const screen = screens[i];
      const body = clean(screen.caption || screen.text || screen.title || `Open ${flow.name}`, 1200);
      steps.push({
        id: idToken('step', i),
        title: clean(screen.title || `Step ${i + 1}`, 160) || `Step ${i + 1}`,
        body: body || 'Follow this screen in the product walkthrough.',
        ...(screen.id ? { screenId: screen.id } : {}),
        ...(screen.image ? { image: screen.image } : {}),
        ...(screen.caption ? { caption: clean(screen.caption, 600) } : {}),
      });
    }
    return steps;
  }
  const scripted = (flow.steps || []).filter((step) => step && (step.say || step.action)).slice(0, 20);
  for (let i = 0; i < scripted.length; i += 1) {
    const step = scripted[i] as any;
    const action = step.action && step.action !== 'done' ? [step.action, step.matchText ? `"${step.matchText}"` : ''].filter(Boolean).join(' ') : '';
    steps.push({
      id: idToken('step', i),
      title: `Step ${i + 1}${action ? `: ${action}` : ''}`,
      body: clean(step.say || action || 'Continue the walkthrough.', 1200),
    });
  }
  return steps;
}

function buildFaq(
  flow: Flow,
  opts: HelpDocGenerateOptions,
  knowledge: string[]
): { faq: HelpDocFaqItem[]; transcriptQuestions: number; goldenQuestions: number } {
  const faq: HelpDocFaqItem[] = [];
  const seen = new Set<string>();
  const add = (question: string, answer: string, source: HelpDocFaqItem['source']) => {
    const q = clean(question, 500);
    const a = clean(answer, 2000);
    if (!q || !a) return false;
    const key = q.toLowerCase();
    if (seen.has(key) || faq.length >= 30) return false;
    seen.add(key);
    faq.push({ question: q, answer: a, source });
    return true;
  };

  let goldenAdded = 0;
  for (const golden of (flow.goldenQuestions || []).slice(0, 20)) {
    const question = clean(golden.question, 500);
    if (!question) continue;
    let answer = golden.expected || answerFromKnowledge(question, flow.knowledge || '', flow.language || 'en');
    if (isUnknownAnswer(answer)) continue;
    if (add(question, answer, 'golden')) goldenAdded += 1;
  }

  let transcriptAdded = 0;
  if (opts.useTranscripts !== false) {
    const sessions = opts.sessions || [];
    const questions: string[] = [];
    for (const session of sessions) {
      for (const entry of session.transcript || []) {
        if (entry.role !== 'user') continue;
        const text = clean(entry.text, 500);
        if (text.length < 8 || !text.includes('?')) continue;
        if (!questions.some((q) => q.toLowerCase() === text.toLowerCase())) questions.push(text);
      }
    }
    for (const question of questions.slice(0, 30)) {
      const answer = answerFromKnowledge(question, flow.knowledge || '', flow.language || 'en');
      if (isUnknownAnswer(answer)) continue;
      if (add(question, answer, 'transcript')) transcriptAdded += 1;
    }
  }

  if (!faq.length) {
    const fallbackQuestion = `What does ${flow.product || flow.name} do?`;
    const fallbackAnswer = clean(
      [flow.product, flow.goal, flow.opening, knowledge[0]].filter(Boolean).join(' ') || `Learn how ${flow.name} works.`,
      1200
    );
    if (add(fallbackQuestion, fallbackAnswer, 'starter')) {
      /* fallback ensured a helpful FAQ */
    }
  }

  return { faq, transcriptQuestions: transcriptAdded, goldenQuestions: goldenAdded };
}

export function generateHelpDocContent(flow: Flow, opts: HelpDocGenerateOptions = {}): GeneratedHelpDoc {
  const kind = normalizeHelpDocKind(opts.kind);
  const knowledgeText = String(flow.knowledge || '').trim();
  const chunks = knowledgeChunks(knowledgeText);
  const steps = buildSteps(flow, kind);
  const faqResult = buildFaq(flow, opts, chunks);
  const sessions = opts.useTranscripts === false ? [] : opts.sessions || [];
  const productOrName = flow.product || flow.name || 'This product';
  const defaultTitle =
    kind === 'onboarding'
      ? `${flow.name} — onboarding guide`
      : kind === 'faq'
        ? `${flow.name} — frequently asked questions`
        : flow.name || 'Help article';
  const title = clean(opts.title, 200) || defaultTitle;
  const overview = clean([flow.product, flow.goal, flow.opening].filter(Boolean).join(' '), 1400) || `Learn how ${flow.name} works.`;
  const sections: HelpDocSection[] = [
    { id: 'overview', heading: 'Overview', body: overview },
  ];
  if (steps.length && kind !== 'faq') {
    sections.push({
      id: 'walkthrough',
      heading: kind === 'onboarding' ? 'Before you start' : 'What this guide covers',
      body:
        kind === 'onboarding'
          ? `Follow these ${steps.length} step${steps.length === 1 ? '' : 's'} to get started with ${flow.name}.`
          : `This guide follows ${steps.length} step${steps.length === 1 ? '' : 's'} in ${flow.name}.`,
    });
  }
  if (chunks.length) {
    sections.push({
      id: 'approved-knowledge',
      heading: 'Key details from approved knowledge',
      body: `The answers below are based on approved ${productOrName} documentation.`,
      bullets: chunks.slice(0, 6).map((chunk) => clean(chunk, 400)),
    });
  }
  if (kind === 'faq' && faqResult.faq.length) {
    sections.push({
      id: 'faq-intro',
      heading: 'Answers from the demo',
      body: `${faqResult.faq.length} common question${faqResult.faq.length === 1 ? '' : 's'} answered from approved knowledge.`,
    });
  }
  return {
    title,
    kind,
    summary: `${flow.name}: ${clean(flow.goal || flow.product || 'quick help guide', 300)}`,
    sections,
    steps,
    faq: faqResult.faq,
    language: flow.language || 'en',
    generatedFrom: {
      screens: (flow.screens || []).length,
      steps: steps.length,
      knowledgeChars: knowledgeText.length,
      sessions: sessions.length,
      goldenQuestions: (flow.goldenQuestions || []).length,
      transcriptQuestions: faqResult.transcriptQuestions,
      at: new Date().toISOString(),
    },
  };
}

export function publicHelpDoc(doc: HelpDoc) {
  return {
    id: doc.id,
    slug: doc.slug,
    title: doc.title,
    kind: doc.kind,
    summary: doc.summary,
    sections: doc.sections,
    steps: doc.steps,
    faq: doc.faq,
    language: doc.language || 'en',
    status: doc.status,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    ...(doc.publishedAt ? { publishedAt: doc.publishedAt } : {}),
    viewCount: doc.viewCount,
  };
}

export function helpDocEmbedSnippet(baseUrl: string, slug: string, title: string): string {
  const src = `${baseUrl.replace(/\/$/, '')}/help/${encodeURIComponent(slug)}?embed=1`;
  return `<iframe src="${src}" title="${title.replace(/"/g, '&quot;')}" style="width:100%;min-height:720px;border:0" loading="lazy"></iframe>`;
}
