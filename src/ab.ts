import type { Flow, FlowAb, FlowAbMetric, Session } from './types.js';

export type AbVariantStats = {
  variant: 'A' | 'B';
  sessions: number;
  completed: number;
  emails: number;
  ready: number;
  completion_rate: number;
  lead_rate: number;
  average_rating: number | null;
  rating_count: number;
};

export type AbEvaluation = {
  enabled: boolean;
  autoWinner: boolean;
  metric: FlowAbMetric;
  minSessions: number;
  minLift: number;
  winner: 'A' | 'B' | null;
  winnerAt?: string;
  winnerReason?: string;
  ready: boolean;
  leader: 'A' | 'B' | null;
  lift: number;
  reason: string;
  variants: AbVariantStats[];
};

function pct(n: number, d: number): number {
  return d ? Math.round((n / d) * 1000) / 10 : 0;
}

export function abMetricLabel(metric: FlowAbMetric): string {
  return metric === 'lead' ? 'lead rate' : 'completion rate';
}

function variantStats(variant: 'A' | 'B', rows: Session[]): AbVariantStats {
  const completed = rows.filter((s) => s.completed || s.status === 'ended').length;
  const emails = rows.filter((s) => Boolean(s.visitor?.email || s.lead?.email)).length;
  const ready = rows.filter((s) => Boolean(s.ready)).length;
  const rated = rows.filter((s) => typeof s.rating === 'number');
  return {
    variant,
    sessions: rows.length,
    completed,
    emails,
    ready,
    completion_rate: pct(completed, rows.length),
    lead_rate: pct(emails, rows.length),
    average_rating: rated.length
      ? Math.round((rated.reduce((a, s) => a + (s.rating || 0), 0) / rated.length) * 10) / 10
      : null,
    rating_count: rated.length,
  };
}

function metricValue(stats: AbVariantStats, metric: FlowAbMetric): number {
  return metric === 'lead' ? stats.lead_rate : stats.completion_rate;
}

/**
 * Evaluate an A/B experiment deterministically. The winner is only ready when
 * both variants have at least minSessions and the leader is ahead by minLift
 * percentage points on the configured metric.
 */
export function evaluateAbExperiment(flow: Flow, allSessions: Session[]): AbEvaluation {
  const ab: FlowAb = flow.ab || { enabled: false };
  const metric: FlowAbMetric = ab.metric === 'lead' ? 'lead' : 'completion';
  const minSessions = Math.max(2, Math.round(Number(ab.minSessions) || 5));
  const minLift = Math.max(0, Math.round(Number(ab.minLift ?? 10)));
  const startedAt = ab.startedAt ? new Date(ab.startedAt).getTime() : null;
  const relevant = allSessions.filter((session) => {
    if (session.team || session.flowId !== flow.id) return false;
    if (session.variant !== 'A' && session.variant !== 'B') return false;
    if (startedAt && Number.isFinite(startedAt)) {
      if (new Date(session.createdAt).getTime() < startedAt) return false;
    }
    return true;
  });
  const variants = (['A', 'B'] as const).map((variant) =>
    variantStats(
      variant,
      relevant.filter((session) => session.variant === variant)
    )
  );
  const [a, b] = variants;
  const aValue = metricValue(a, metric);
  const bValue = metricValue(b, metric);
  const lift = Math.round(Math.abs(aValue - bValue) * 10) / 10;
  const leader: 'A' | 'B' | null = lift > 0 ? (bValue > aValue ? 'B' : 'A') : null;
  const bothEnough = a.sessions >= minSessions && b.sessions >= minSessions;
  const ready = Boolean(ab.enabled) && bothEnough && Boolean(leader) && lift >= minLift;
  let reason = '';
  if (!ab.enabled) {
    reason = 'A/B experiment is not enabled.';
  } else if (!bothEnough) {
    reason = `Keep the experiment running — ${a.sessions}/${minSessions} A and ${b.sessions}/${minSessions} B sessions collected.`;
  } else if (!leader) {
    reason = `Both variants are tied on ${abMetricLabel(metric)} (${aValue}%).`;
  } else if (lift < minLift) {
    reason = `Variant ${leader} leads by ${lift} pts, below the ${minLift}-pt threshold.`;
  } else {
    const leaderStats = leader === 'A' ? a : b;
    const otherStats = leader === 'A' ? b : a;
    reason = `Variant ${leader} won on ${abMetricLabel(metric)}: ${metricValue(leaderStats, metric)}% vs ${metricValue(otherStats, metric)}% (${lift} pt lift, ${leaderStats.sessions} sessions vs ${otherStats.sessions}).`;
  }
  return {
    enabled: Boolean(ab.enabled),
    autoWinner: Boolean(ab.autoWinner),
    metric,
    minSessions,
    minLift,
    winner: ab.winner === 'A' || ab.winner === 'B' ? ab.winner : null,
    ...(ab.winnerAt ? { winnerAt: ab.winnerAt } : {}),
    ...(ab.winnerReason ? { winnerReason: ab.winnerReason } : {}),
    ready,
    leader,
    lift,
    reason,
    variants,
  };
}
