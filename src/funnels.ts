import type { Session } from './types.js';

export type FunnelStageKey = 'started' | 'engaged' | 'completed' | 'email' | 'ready';

export type FunnelStage = {
  key: FunnelStageKey;
  label: string;
  count: number;
  rate_from_start: number;
  conversion_from_previous: number;
  dropoff: number;
};

export type FunnelSummary = {
  started: number;
  engaged: number;
  completed: number;
  email: number;
  ready: number;
  stages: FunnelStage[];
};

export type FunnelGroupBy = 'week' | 'month' | 'source' | 'variant' | 'branch';
export type FunnelCohort = FunnelSummary & { key: string; label: string };

function rate(n: number, d: number): number {
  return d ? Math.round((n / d) * 1000) / 10 : 0;
}

/** Build the ordered started → engaged → completed → email → ready conversion funnel. */
export function buildFunnel(rows: Session[]): FunnelSummary {
  const started = rows.length;
  const engaged = rows.filter((s) => (s.transcript || []).length > 0).length;
  const completed = rows.filter((s) => s.completed || s.status === 'ended').length;
  const email = rows.filter((s) => Boolean(s.visitor?.email || s.lead?.email)).length;
  const ready = rows.filter((s) => Boolean(s.ready)).length;
  const counts: Array<{ key: FunnelStageKey; label: string; count: number }> = [
    { key: 'started', label: 'Started', count: started },
    { key: 'engaged', label: 'Engaged', count: engaged },
    { key: 'completed', label: 'Completed', count: completed },
    { key: 'email', label: 'Email captured', count: email },
    { key: 'ready', label: 'Ready', count: ready },
  ];
  return {
    started,
    engaged,
    completed,
    email,
    ready,
    stages: counts.map((stage, index) => ({
      ...stage,
      rate_from_start: rate(stage.count, started),
      conversion_from_previous: index === 0 ? 100 : rate(stage.count, counts[index - 1].count),
      dropoff: index === 0 ? 0 : Math.max(0, counts[index - 1].count - stage.count),
    })),
  };
}

function weekStartKey(date: Date): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay() || 7; // Monday = 1 ... Sunday = 7
  d.setUTCDate(d.getUTCDate() - (day - 1));
  return d.toISOString().slice(0, 10);
}

function cohortKey(session: Session, groupBy: FunnelGroupBy): { key: string; label: string } {
  const created = new Date(session.createdAt);
  if (groupBy === 'week') {
    const start = weekStartKey(Number.isFinite(created.getTime()) ? created : new Date());
    return { key: start, label: `Week of ${start}` };
  }
  if (groupBy === 'month') {
    const key = (Number.isFinite(created.getTime()) ? created : new Date()).toISOString().slice(0, 7);
    return { key, label: key };
  }
  if (groupBy === 'source') {
    const source =
      session.source?.utm_source ||
      session.source?.utm_medium ||
      session.source?.utm_campaign ||
      session.page ||
      'direct';
    return { key: source, label: source };
  }
  if (groupBy === 'variant') {
    const variant = session.variant === 'A' || session.variant === 'B' ? session.variant : 'unassigned';
    return { key: variant, label: variant };
  }
  const branch = session.branchLabel || session.branch || 'main';
  return { key: branch, label: branch };
}

/** Group sessions into cohorts (week, month, source, variant or branch) and build each cohort's funnel. */
export function buildFunnelCohorts(sessions: Session[], groupBy: FunnelGroupBy = 'week'): FunnelCohort[] {
  const groups = new Map<string, { label: string; rows: Session[] }>();
  for (const session of sessions) {
    const { key, label } = cohortKey(session, groupBy);
    let group = groups.get(key);
    if (!group) {
      group = { label, rows: [] };
      groups.set(key, group);
    }
    group.rows.push(session);
  }
  const timeGroup = groupBy === 'week' || groupBy === 'month';
  return [...groups.entries()]
    .map(([key, group]) => ({ key, label: group.label, ...buildFunnel(group.rows) }))
    .sort((a, b) => (timeGroup ? b.key.localeCompare(a.key) : b.started - a.started || a.key.localeCompare(b.key)));
}

export function normalizeFunnelGroupBy(value: unknown): FunnelGroupBy {
  const raw = String(value || '').trim().toLowerCase();
  return raw === 'month' || raw === 'source' || raw === 'variant' || raw === 'branch' ? raw : 'week';
}
