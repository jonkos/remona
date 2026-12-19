import { randomUUID } from 'node:crypto';
import { answerFromKnowledge } from './offline.js';
import { chat, llmConfigured } from './llm.js';
import { normalizeGoldenQuestions } from './evals.js';
import type {
  BuyerPanelGap,
  BuyerPanelPersonaResult,
  BuyerPanelRun,
  BuyerPanelSuggestedQuestion,
  BuyerPanelTurnResult,
  BuyerPersonaId,
  Flow,
  GoldenQuestion,
} from './types.js';

type QuestionStage = BuyerPanelTurnResult['stage'];

type QuestionSpec = {
  stage: QuestionStage;
  question: string;
  keywords: string[];
};

export type BuyerPersonaDefinition = {
  id: BuyerPersonaId;
  label: string;
  buyerName: string;
  role: string;
  goal: string;
  style: string;
  questions: QuestionSpec[];
};

const STOP_WORDS = new Set(
  'the and for with that this what how can you are is to of in on a an it do does i we they me my your about from will would should could have has was were be been our us their them there here when where why which who whom'.split(
    /\s+/
  )
);

export const BUYER_PERSONAS: BuyerPersonaDefinition[] = [
  {
    id: 'skeptic',
    label: 'Skeptical buyer',
    buyerName: 'Sam',
    role: 'Operations lead evaluating alternatives',
    goal: 'Determine whether this is meaningfully better than the current tool.',
    style: 'Direct, comparison-driven, asks for proof.',
    questions: [
      {
        stage: 'discovery',
        question: 'What problem does this product solve and who is it for?',
        keywords: ['problem', 'solve', 'help', 'team', 'workflow', 'for'],
      },
      {
        stage: 'objection',
        question: 'How is pricing structured and what does it cost?',
        keywords: ['price', 'pricing', 'cost', 'plan', 'seat', 'month', 'billing'],
      },
      {
        stage: 'next_step',
        question: 'How do you handle security and data privacy?',
        keywords: ['security', 'soc', 'gdpr', 'encrypt', 'privacy', 'data'],
      },
    ],
  },
  {
    id: 'cfo',
    label: 'CFO / finance buyer',
    buyerName: 'Maya',
    role: 'Finance leader',
    goal: 'Justify budget, understand ROI and limit risk.',
    style: 'Numbers-first, cautious about commitments, asks about exit options.',
    questions: [
      {
        stage: 'discovery',
        question: 'What is the expected return on investment and how do teams save money?',
        keywords: ['roi', 'return', 'save', 'saving', 'cost', 'revenue', 'money'],
      },
      {
        stage: 'objection',
        question: 'What does the total cost look like for a growing team?',
        keywords: ['price', 'pricing', 'cost', 'plan', 'seat', 'billing'],
      },
      {
        stage: 'next_step',
        question: 'Is there a trial or exit option if we are not satisfied?',
        keywords: ['trial', 'pilot', 'cancel', 'refund', 'exit', 'contract'],
      },
    ],
  },
  {
    id: 'technical',
    label: 'Technical evaluator',
    buyerName: 'Devon',
    role: 'Engineering / IT evaluator',
    goal: 'Verify integration, deployment and security fit.',
    style: 'Specific, checks APIs and data handling.',
    questions: [
      {
        stage: 'discovery',
        question: 'Which integrations and APIs are available?',
        keywords: ['api', 'integration', 'integrations', 'webhook', 'sdk', 'connect'],
      },
      {
        stage: 'objection',
        question: 'How does deployment and data storage work?',
        keywords: ['deploy', 'deployment', 'cloud', 'on-prem', 'storage', 'region', 'host', 'data'],
      },
      {
        stage: 'next_step',
        question: 'How do you secure access and sensitive data?',
        keywords: ['security', 'sso', 'encrypt', 'audit', 'privacy', 'soc', 'access'],
      },
    ],
  },
  {
    id: 'end_user',
    label: 'End user / daily operator',
    buyerName: 'Riley',
    role: 'Team member who will use the product daily',
    goal: 'Know whether it is quick to learn and easy to get help.',
    style: 'Practical, time-conscious, asks about onboarding and support.',
    questions: [
      {
        stage: 'discovery',
        question: 'How quickly can my team get started?',
        keywords: ['quick', 'minutes', 'onboarding', 'start', 'setup', 'guide'],
      },
      {
        stage: 'objection',
        question: 'What support is available when we get stuck?',
        keywords: ['support', 'help', 'chat', 'email', 'documentation', 'success'],
      },
      {
        stage: 'next_step',
        question: 'Can the product be customized to our workflow?',
        keywords: ['custom', 'workflow', 'template', 'configure', 'field', 'brand'],
      },
    ],
  },
  {
    id: 'champion',
    label: 'Internal champion',
    buyerName: 'Jordan',
    role: 'Business sponsor driving adoption',
    goal: 'Build the internal case and plan a smooth rollout.',
    style: 'Outcome-focused, asks about proof and next steps.',
    questions: [
      {
        stage: 'discovery',
        question: 'How do I convince my manager this is worth adopting?',
        keywords: ['roi', 'save', 'report', 'value', 'case', 'team', 'worth'],
      },
      {
        stage: 'objection',
        question: 'What happens during rollout and migration?',
        keywords: ['migrate', 'migration', 'import', 'onboard', 'rollout', 'setup'],
      },
      {
        stage: 'next_step',
        question: 'What is the next step to schedule a pilot?',
        keywords: ['trial', 'pilot', 'demo', 'contact', 'book', 'meeting'],
      },
    ],
  },
];

const PERSONA_BY_ID = new Map(BUYER_PERSONAS.map((persona) => [persona.id, persona]));

export type PublicBuyerPersona = {
  id: BuyerPersonaId;
  label: string;
  buyerName: string;
  role: string;
  goal: string;
  style: string;
  questionCount: number;
};

export function isBuyerPersonaId(value: unknown): value is BuyerPersonaId {
  return typeof value === 'string' && PERSONA_BY_ID.has(value as BuyerPersonaId);
}

export function listBuyerPersonas(): PublicBuyerPersona[] {
  return BUYER_PERSONAS.map((persona) => ({
    id: persona.id,
    label: persona.label,
    buyerName: persona.buyerName,
    role: persona.role,
    goal: persona.goal,
    style: persona.style,
    questionCount: persona.questions.length,
  }));
}

function contentTokens(text: string): string[] {
  const tokens = String(text || '')
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu);
  return [...new Set((tokens || []).filter((token) => token.length > 2 && !STOP_WORDS.has(token)))];
}

function isUnknownAnswer(answer: string): boolean {
  const lower = String(answer || '').toLowerCase();
  return lower.includes("isn't in the documentation") || lower.includes('nije u dokumentaciji');
}

function parseLlmQuestions(raw: string): string[] {
  const text = String(raw || '').trim();
  let parsed: any = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        parsed = JSON.parse(text.slice(start, end + 1));
      } catch {
        parsed = null;
      }
    }
  }
  const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.questions) ? parsed.questions : [];
  return list
    .map((item: any) => (typeof item === 'string' ? item : item?.question))
    .map((item: any) => String(item || '').trim().slice(0, 500))
    .filter(Boolean)
    .slice(0, 3);
}

async function questionSpecsForPersona(
  flow: Flow,
  persona: BuyerPersonaDefinition,
  opts: { useLlm: boolean; teamId?: string }
): Promise<{ questions: QuestionSpec[]; usedLlm: boolean }> {
  const heuristic = persona.questions.map((question) => ({ ...question, keywords: [...question.keywords] }));
  if (!opts.useLlm || !llmConfigured()) return { questions: heuristic, usedLlm: false };
  try {
    const raw = await chat(
      [
        {
          role: 'system',
          content:
            'You simulate a realistic B2B buyer evaluating a product demo. Return only valid JSON in the form {"questions":["...","...","..."]}. Ask exactly three concise questions in this order: discovery, objection, next step. Never use markdown fences.',
        },
        {
          role: 'user',
          content: [
            `Buyer persona: ${persona.label} (${persona.role})`,
            `Buyer goal: ${persona.goal}`,
            `Buyer style: ${persona.style}`,
            `Product being demoed: ${flow.product || flow.name}`,
            `Demo goal: ${flow.goal || 'Show the product value'}`,
            'Write questions this buyer would genuinely ask during the demo.',
          ].join('\n'),
        },
      ],
      { teamId: opts.teamId, source: 'buyer_panel' }
    );
    const generated = parseLlmQuestions(raw);
    if (!generated.length) return { questions: heuristic, usedLlm: false };
    return {
      usedLlm: true,
      questions: heuristic.map((spec, index) => {
        const question = generated[index] || spec.question;
        const keywords = contentTokens(question);
        return {
          ...spec,
          question,
          keywords: keywords.length ? keywords.slice(0, 8) : spec.keywords,
        };
      }),
    };
  } catch {
    return { questions: heuristic, usedLlm: false };
  }
}

function average(values: number[]): number {
  if (!values.length) return 0;
  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

function verdictFor(score: number): BuyerPanelPersonaResult['verdict'] {
  if (score >= 75) return 'strong';
  if (score >= 45) return 'mixed';
  return 'weak';
}

export async function runBuyerPanel(
  flow: Flow,
  opts: { personaIds?: string[]; useLlm?: boolean; teamId?: string } = {}
): Promise<BuyerPanelRun> {
  const requested = Array.isArray(opts.personaIds)
    ? opts.personaIds.filter((id): id is BuyerPersonaId => isBuyerPersonaId(id))
    : [];
  const definitions = requested.length ? BUYER_PERSONAS.filter((persona) => requested.includes(persona.id)) : BUYER_PERSONAS;
  const useLlm = opts.useLlm !== false;
  let anyLlm = false;
  const personas: BuyerPanelPersonaResult[] = [];
  const suggestedQuestions: BuyerPanelSuggestedQuestion[] = [];
  const seenQuestions = new Set<string>();

  for (const definition of definitions) {
    const { questions, usedLlm } = await questionSpecsForPersona(flow, definition, {
      useLlm,
      teamId: opts.teamId || flow.teamId,
    });
    if (usedLlm) anyLlm = true;
    const gaps: BuyerPanelGap[] = [];
    const turns: BuyerPanelTurnResult[] = [];
    for (const spec of questions) {
      const answer = answerFromKnowledge(spec.question, flow.knowledge || '', flow.language || 'en');
      const unknown = isUnknownAnswer(answer);
      const lowerAnswer = answer.toLowerCase();
      const matchedKeywords = spec.keywords.filter((keyword) => lowerAnswer.includes(keyword.toLowerCase()));
      const missingKeywords = spec.keywords.filter((keyword) => !lowerAnswer.includes(keyword.toLowerCase()));
      const score = unknown
        ? 0
        : Math.round(35 + 65 * (matchedKeywords.length / Math.max(1, spec.keywords.length)));
      const isGap = unknown || matchedKeywords.length === 0;
      turns.push({
        stage: spec.stage,
        question: spec.question,
        answer,
        answered: !unknown,
        score,
        matchedKeywords,
        missingKeywords,
      });
      if (isGap) {
        gaps.push({
          personaId: definition.id,
          personaLabel: definition.label,
          question: spec.question,
          reason: unknown
            ? 'No approved knowledge matched this question.'
            : `Answer missed expected topics: ${missingKeywords.join(', ')}`,
          ...(spec.keywords.length ? { keywords: spec.keywords } : {}),
        });
      }
      const key = spec.question.trim().toLowerCase();
      if (key && !seenQuestions.has(key) && suggestedQuestions.length < 20) {
        seenQuestions.add(key);
        if (isGap) {
          const mustInclude = (missingKeywords.length ? missingKeywords : spec.keywords).slice(0, 2);
          if (mustInclude.length) {
            suggestedQuestions.push({
              kind: 'gap',
              personaId: definition.id,
              question: spec.question,
              mustInclude,
            });
          }
        } else {
          suggestedQuestions.push({
            kind: 'regression',
            personaId: definition.id,
            question: spec.question,
            expected: answer.slice(0, 1200),
          });
        }
      }
    }
    const answerScore = average(turns.map((turn) => turn.score));
    const persuasionScore = Math.max(0, Math.round(answerScore - gaps.length * 5));
    personas.push({
      personaId: definition.id,
      label: definition.label,
      buyerName: definition.buyerName,
      role: definition.role,
      goal: definition.goal,
      turns,
      answerScore,
      persuasionScore,
      verdict: verdictFor(persuasionScore),
      gaps,
      summary: `${definition.label} scored ${persuasionScore}/100 across ${turns.length} questions with ${gaps.length} knowledge gap${gaps.length === 1 ? '' : 's'}.`,
    });
  }

  const allTurns = personas.flatMap((persona) => persona.turns);
  const gaps = personas.flatMap((persona) => persona.gaps);
  const answerScore = average(allTurns.map((turn) => turn.score));
  const persuasionScore = average(personas.map((persona) => persona.persuasionScore));
  const score = Math.round(answerScore * 0.6 + persuasionScore * 0.4);
  const run: BuyerPanelRun = {
    id: randomUUID().slice(0, 12),
    flowId: flow.id,
    teamId: opts.teamId || flow.teamId,
    createdAt: new Date().toISOString(),
    mode: anyLlm ? 'llm' : 'heuristic',
    personaIds: personas.map((persona) => persona.personaId),
    personas,
    score,
    answerScore,
    persuasionScore,
    gaps,
    suggestedQuestions,
    summary: `${personas.length} synthetic buyer${personas.length === 1 ? '' : 's'} scored the demo ${score}/100 (persuasion ${persuasionScore}, answer quality ${answerScore}); ${gaps.length} knowledge gap${gaps.length === 1 ? '' : 's'} found.`,
  };
  return run;
}

export function applyBuyerPanelQuestions(
  flow: Flow,
  run: BuyerPanelRun,
  includeGaps = false
): { goldenQuestions: GoldenQuestion[]; added: number; skipped: number } {
  const selected = (run.suggestedQuestions || []).filter(
    (question) => question.kind === 'regression' || (includeGaps && question.kind === 'gap')
  );
  const existing = flow.goldenQuestions || [];
  const seen = new Set(existing.map((question) => question.question.trim().toLowerCase()));
  const merged: GoldenQuestion[] = [...existing];
  let added = 0;
  let skipped = 0;
  for (const question of selected) {
    const key = question.question.trim().toLowerCase();
    if (!key || seen.has(key)) {
      skipped += 1;
      continue;
    }
    if (merged.length >= 50) {
      skipped += 1;
      continue;
    }
    seen.add(key);
    const clean: GoldenQuestion = {
      ...(question.id ? { id: question.id } : {}),
      question: question.question,
      ...(question.expected ? { expected: question.expected } : {}),
      ...(question.mustInclude?.length ? { mustInclude: question.mustInclude } : {}),
      ...(question.mustNotInclude?.length ? { mustNotInclude: question.mustNotInclude } : {}),
    };
    const normalized = normalizeGoldenQuestions([clean]);
    if (!normalized || !normalized.length) {
      skipped += 1;
      continue;
    }
    merged.push(normalized[0]);
    added += 1;
  }
  const goldenQuestions = normalizeGoldenQuestions(merged) || [];
  return { goldenQuestions, added, skipped };
}
