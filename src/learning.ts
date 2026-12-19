import type { Finding, Flow, Session } from './types.js';

export type LearningKnowledgeAddition = {
  findingId: string;
  demoId: string;
  source: string;
  suggestion: string;
};

export type LearningPlan = {
  generatedAt: string;
  days: number;
  sessionsAnalyzed: number;
  completionRate: number;
  leadRate: number;
  averageRating: number | null;
  topFindings: Array<{ id: string; demoId: string; kind: Finding['kind']; text: string; timesSeen: number }>;
  knowledgeAdditions: LearningKnowledgeAddition[];
  scriptSuggestions: string[];
  openingSuggestion: string | null;
  abSuggestion: string | null;
  summary: string[];
};

function pct(n: number, d: number): number {
  return d ? Math.round((n / d) * 1000) / 10 : 0;
}

/**
 * Turn recent sessions and open findings into a small, reviewable learning plan.
 * The plan is advisory: it never edits the demo on its own.
 */
export function buildLearningPlan(
  flow: Flow | undefined,
  allSessions: Session[],
  allFindings: Finding[],
  days = 30
): LearningPlan {
  const cutoff = Date.now() - Math.max(1, days) * 86_400_000;
  const sessions = allSessions
    .filter((s) => !s.team && (!flow || s.flowId === flow.id) && new Date(s.createdAt).getTime() >= cutoff)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const findings = allFindings
    .filter((f) => !f.mergedInto && !f.handled && (!flow || f.demoId === flow.id))
    .sort((a, b) => b.timesSeen - a.timesSeen || b.lastSeenAt.localeCompare(a.lastSeenAt));

  const completed = sessions.filter((s) => Boolean(s.completed)).length;
  const led = sessions.filter((s) => Boolean(s.visitor?.email || s.lead?.email)).length;
  const rated = sessions.filter((s) => typeof s.rating === 'number');
  const averageRating = rated.length
    ? Math.round((rated.reduce((a, s) => a + (s.rating || 0), 0) / rated.length) * 10) / 10
    : null;
  const completionRate = pct(completed, sessions.length);
  const leadRate = pct(led, sessions.length);

  const topFindings = findings.slice(0, 8).map((f) => ({
    id: f.id,
    demoId: f.demoId,
    kind: f.kind,
    text: f.text,
    timesSeen: f.timesSeen,
  }));

  const knowledgeAdditions: LearningKnowledgeAddition[] = findings.slice(0, 6).map((f) => {
    const source = f.text
      .replace(/^Could not answer:\s*/i, '')
      .replace(/^"|"$/g, '')
      .trim();
    const suggestion =
      f.kind === 'unanswered'
        ? `Add a verified answer for “${source}”. Include the exact facts (pricing, availability, setup) approved by the team.`
        : `Clarify the step where visitors get stuck: “${source}”. Add a short caption or scripted line explaining what to click next.`;
    return { findingId: f.id, demoId: f.demoId, source: f.text, suggestion };
  });

  const exitCounts = new Map<string, number>();
  for (const s of sessions) {
    const last = s.screensReached?.[s.screensReached.length - 1];
    if (last) exitCounts.set(last, (exitCounts.get(last) || 0) + 1);
  }
  const topExit = [...exitCounts.entries()].sort((a, b) => b[1] - a[1])[0];

  const scriptSuggestions: string[] = [];
  if (sessions.length >= 3 && completionRate < 60) {
    scriptSuggestions.push(`Completion is ${completionRate}%. Shorten the first scripted section and move the first real result earlier.`);
  }
  if (topExit && sessions.length >= 3) {
    scriptSuggestions.push(`Most visitors leave after “${topExit[0]}” (${topExit[1]} session(s)). Add a clear next step or hotspot there.`);
  }
  if (findings.some((f) => f.kind === 'unanswered')) {
    scriptSuggestions.push('Add verified answers for the top unanswered questions before changing the script.');
  }
  if (sessions.length < 3) {
    scriptSuggestions.push('Run a few more sessions before changing the flow — there is not enough signal yet.');
  }

  let openingSuggestion: string | null = null;
  if (sessions.length >= 3 && completionRate < 55) {
    openingSuggestion =
      'Try an opening that names the visitor’s goal in the first sentence and promises one concrete result by the end.';
  }

  let abSuggestion: string | null = null;
  const variants = (['A', 'B'] as const).map((variant) => {
    const rows = sessions.filter((s) => s.variant === variant);
    const done = rows.filter((s) => Boolean(s.completed)).length;
    return { variant, sessions: rows.length, completed: done, rate: pct(done, rows.length) };
  });
  if (flow?.ab?.enabled) {
    const a = variants[0];
    const b = variants[1];
    if (a.sessions >= 5 && b.sessions >= 5 && Math.abs(a.rate - b.rate) >= 10) {
      const winner = a.rate > b.rate ? a : b;
      abSuggestion = `Keep variant ${winner.variant}: it completes at ${winner.rate}% vs ${a.variant === winner.variant ? b.rate : a.rate}%.`;
    } else if (a.sessions + b.sessions >= 4) {
      abSuggestion = 'Keep the A/B test running until both variants have at least five sessions.';
    }
  } else if (sessions.length >= 3) {
    abSuggestion = 'Enable A/B with a shorter opening and a direct CTA as variant B.';
  }

  const summary: string[] = [];
  summary.push(`${sessions.length} session(s) analysed over ${days} day(s): ${completionRate}% completion, ${leadRate}% lead capture.`);
  if (topFindings.length) summary.push(`${topFindings.length} open learning item(s); the top one was seen ${topFindings[0].timesSeen}×.`);
  if (topExit) summary.push(`The most common exit is “${topExit[0]}” (${topExit[1]}).`);
  if (!findings.length && sessions.length >= 3) summary.push('No unanswered questions were recorded recently.');

  return {
    generatedAt: new Date().toISOString(),
    days,
    sessionsAnalyzed: sessions.length,
    completionRate,
    leadRate,
    averageRating,
    topFindings,
    knowledgeAdditions,
    scriptSuggestions,
    openingSuggestion,
    abSuggestion,
    summary,
  };
}
