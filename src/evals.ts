import { answerFromKnowledge } from './offline.js';
import type { Flow, GoldenQuestion } from './types.js';

export type GoldenQuestionCheck = { type: 'expected' | 'mustInclude' | 'mustNotInclude'; value: string; ok: boolean };

export type GoldenQuestionResult = {
  index: number;
  id: string;
  question: string;
  answer: string;
  passed: boolean;
  score: number;
  checks: GoldenQuestionCheck[];
  reason?: string;
};

export type GoldenEvalResult = {
  total: number;
  passed: number;
  failed: number;
  score: number;
  results: GoldenQuestionResult[];
};

const STOP_WORDS = new Set(
  'the and for with that this what how can you are is to of in on a an it do does i we they me my your about from will would should could have has was were be been'.split(
    /\s+/
  )
);

function cleanText(value: unknown, max: number): string {
  if (value === undefined || value === null) return '';
  return String(value).trim().slice(0, max);
}

function cleanList(value: unknown, maxItems = 20): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => cleanText(item, 160))
    .filter(Boolean)
    .slice(0, maxItems);
}

/** Sanitize golden questions from API input or stored JSON. */
export function normalizeGoldenQuestions(raw: unknown): GoldenQuestion[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: GoldenQuestion[] = [];
  for (const item of raw.slice(0, 50)) {
    if (!item || typeof item !== 'object') continue;
    const question = cleanText((item as any).question, 500);
    if (!question) continue;
    const expected = cleanText((item as any).expected, 1200);
    const mustInclude = cleanList((item as any).mustInclude);
    const mustNotInclude = cleanList((item as any).mustNotInclude);
    const id = cleanText((item as any).id, 80);
    out.push({
      ...(id ? { id } : {}),
      question,
      ...(expected ? { expected } : {}),
      ...(mustInclude.length ? { mustInclude } : {}),
      ...(mustNotInclude.length ? { mustNotInclude } : {}),
    });
  }
  return out.length ? out : undefined;
}

function contentTokens(text: string): string[] {
  const tokens = String(text || '')
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu);
  return [...new Set((tokens || []).filter((token) => token.length > 2 && !STOP_WORDS.has(token)))];
}

function overlapScore(expected: string, answer: string): number {
  const wanted = contentTokens(expected);
  if (!wanted.length) return 0;
  const answerText = String(answer || '').toLowerCase();
  const matched = wanted.filter((token) => answerText.includes(token)).length;
  return matched / wanted.length;
}

/** Evaluate one golden question against the deterministic approved-knowledge answer. */
export function evaluateQuestion(flow: Flow, question: GoldenQuestion, index = 0): GoldenQuestionResult {
  const answer = answerFromKnowledge(question.question, flow.knowledge || '', flow.language || 'en');
  const lowerAnswer = answer.toLowerCase();
  const checks: GoldenQuestionCheck[] = [];
  let expectedScore: number | null = null;
  if (question.expected) {
    expectedScore = overlapScore(question.expected, answer);
    checks.push({ type: 'expected', value: question.expected, ok: expectedScore >= 0.5 });
  }
  for (const phrase of question.mustInclude || []) {
    checks.push({ type: 'mustInclude', value: phrase, ok: lowerAnswer.includes(phrase.toLowerCase()) });
  }
  for (const phrase of question.mustNotInclude || []) {
    checks.push({ type: 'mustNotInclude', value: phrase, ok: !lowerAnswer.includes(phrase.toLowerCase()) });
  }
  const hasAssertion = checks.length > 0;
  const passed = hasAssertion && checks.every((check) => check.ok);
  let score = 0;
  if (passed) score = 100;
  else if (expectedScore !== null) score = Math.round(expectedScore * 100);
  else if (hasAssertion) {
    const passedChecks = checks.filter((check) => check.ok).length;
    score = Math.round((passedChecks / checks.length) * 100);
  }
  const failedChecks = checks.filter((check) => !check.ok);
  const reason = !hasAssertion
    ? 'No assertion configured (add expected, mustInclude or mustNotInclude).'
    : passed
      ? undefined
      : failedChecks
          .map((check) =>
            check.type === 'mustInclude'
              ? `missing "${check.value}"`
              : check.type === 'mustNotInclude'
                ? `forbidden "${check.value}" found`
                : `expected answer overlap ${Math.round((expectedScore || 0) * 100)}% < 50%`
          )
          .join('; ');
  return {
    index,
    id: question.id || `q${index + 1}`,
    question: question.question,
    answer,
    passed,
    score,
    checks,
    ...(reason ? { reason } : {}),
  };
}

/** Run every golden question for a demo and compute the regression score (0–100). */
export function evaluateGoldenQuestions(flow: Flow): GoldenEvalResult {
  const questions = flow.goldenQuestions || [];
  const results = questions.map((question, index) => evaluateQuestion(flow, question, index));
  const passed = results.filter((result) => result.passed).length;
  const score = results.length ? Math.round(results.reduce((sum, result) => sum + result.score, 0) / results.length) : 100;
  return { total: results.length, passed, failed: results.length - passed, score, results };
}
