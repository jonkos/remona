import * as store from './store.js';
import { sessionIntelligence } from './intelligence.js';
import { listVideoJobs, videoQueueStatus } from './video.js';
import type { Session } from './types.js';

export type OpsLiveSession = {
  id: string;
  demo: string;
  demoId: string;
  demoName: string;
  visitor: {
    name: string | null;
    email: string | null;
    company: string | null;
    id: string | null;
  };
  startedAt: string;
  elapsedSeconds: number;
  stage: string;
  branch: string | null;
  task: string | null;
  screensReached: number;
  lastMessage: { role: string; text: string; at?: string } | null;
  turns: number;
  leadCaptured: boolean;
  score: number;
  intent: string;
};

export type OpsConversionAlert = {
  id: string;
  type: 'conversion_drop';
  severity: 'warning' | 'critical';
  demoId: string;
  demoName: string;
  message: string;
  recent: { sessions: number; conversions: number; rate: number };
  baseline: { sessions: number; conversions: number; rate: number };
  drop: number;
  windowHours: number;
  baselineHours: number;
  detectedAt: string;
};

export type OpsQueueItem = {
  id: string;
  kind: 'video' | 'email' | 'crm';
  resourceId: string;
  sessionId?: string;
  draftKind?: 'recap' | 'followUp';
  status: 'queued' | 'running' | 'failed';
  label: string;
  detail?: string;
  error?: string;
  attempts?: number;
  retryable: boolean;
  flowId?: string;
  flowName?: string;
  createdAt: string;
  updatedAt?: string;
};

export type OpsQueue = {
  items: OpsQueueItem[];
  totals: { total: number; queued: number; running: number; failed: number; retryable: number };
  byKind: Record<'video' | 'email' | 'crm', { total: number; queued: number; running: number; failed: number; retryable: number }>;
  videoWorker: ReturnType<typeof videoQueueStatus>;
  at: string;
};

export type OpsWindowOptions = {
  windowHours?: number;
  baselineHours?: number;
  minSessions?: number;
  dropThreshold?: number;
  now?: number;
};

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function isConverted(session: Session): boolean {
  return Boolean(session.lead?.email || session.visitor?.email || session.completed);
}

function sessionTime(session: Session): number {
  const raw = session.endedAt || session.startedAt || session.createdAt;
  const time = new Date(raw).getTime();
  return Number.isFinite(time) ? time : 0;
}

export function buildLiveSessions(teamId: string, opts: { limit?: number; now?: number } = {}) {
  const nowMs = opts.now ?? Date.now();
  const limit = Math.max(1, Math.min(100, Number(opts.limit) || 50));
  const flows = store.listFlows(true, teamId);
  const flowMap = new Map(flows.map((flow) => [flow.id, flow]));
  const active = store
    .allSessions(teamId)
    .filter((session) => !session.team && session.status === 'active')
    .sort((a, b) => sessionTime(b) - sessionTime(a));
  const sessions: OpsLiveSession[] = active.slice(0, limit).map((session) => {
    const flow = flowMap.get(session.flowId);
    const startRaw = session.startedAt || session.createdAt;
    const startMs = new Date(startRaw).getTime();
    const elapsedSeconds = Math.max(0, Math.round((nowMs - (Number.isFinite(startMs) ? startMs : nowMs)) / 1000));
    const lastEntry = [...session.transcript].reverse().find((entry) => entry && entry.text);
    const screenId = session.screensReached[session.screensReached.length - 1];
    const screen = flow?.screens?.find((item) => item.id === screenId);
    const stage = session.branchLabel || session.branch || screen?.title || (session.screensReached.length ? `Screen ${session.screensReached.length}` : 'Opening');
    const intelligence = sessionIntelligence(session);
    return {
      id: session.id,
      demo: flow?.slug || flow?.token || session.flowId,
      demoId: session.flowId,
      demoName: flow?.name || 'Demo',
      visitor: {
        name: session.visitor?.name || session.lead?.name || null,
        email: session.visitor?.email || session.lead?.email || null,
        company: session.visitor?.company || null,
        id: session.visitor?.id || null,
      },
      startedAt: startRaw,
      elapsedSeconds,
      stage,
      branch: session.branch || null,
      task: session.task || null,
      screensReached: session.screensReached.length,
      lastMessage: lastEntry
        ? { role: lastEntry.role, text: String(lastEntry.text).slice(0, 300), ...(lastEntry.at ? { at: lastEntry.at } : {}) }
        : null,
      turns: session.transcript.length,
      leadCaptured: Boolean(session.lead?.email || session.visitor?.email),
      score: intelligence.score,
      intent: intelligence.intent,
    };
  });
  return {
    sessions,
    activeCount: active.length,
    tracked: active.length,
    at: new Date(nowMs).toISOString(),
  };
}

export function buildConversionAlerts(teamId: string, opts: OpsWindowOptions = {}) {
  const windowHours = clampNumber(opts.windowHours, 24, 1, 720);
  const baselineHours = clampNumber(opts.baselineHours, 24, 1, 720);
  const minSessions = Math.round(clampNumber(opts.minSessions, 5, 1, 1000));
  const dropThreshold = clampNumber(opts.dropThreshold, 0.15, 0.01, 1);
  const nowMs = opts.now ?? Date.now();
  const windowMs = windowHours * 3_600_000;
  const baselineMs = baselineHours * 3_600_000;
  const flows = store.listFlows(true, teamId);
  const flowMap = new Map(flows.map((flow) => [flow.id, flow]));
  const ended = store.allSessions(teamId).filter((session) => !session.team && session.status === 'ended');
  const alerts: OpsConversionAlert[] = [];
  for (const flow of flows) {
    const recentSessions = ended.filter((session) => {
      if (session.flowId !== flow.id) return false;
      const at = sessionTime(session);
      return at > nowMs - windowMs && at <= nowMs;
    });
    if (recentSessions.length < minSessions) continue;
    const baselineSessions = ended.filter((session) => {
      if (session.flowId !== flow.id) return false;
      const at = sessionTime(session);
      return at > nowMs - windowMs - baselineMs && at <= nowMs - windowMs;
    });
    if (baselineSessions.length < minSessions) continue;
    const recentConversions = recentSessions.filter(isConverted).length;
    const baselineConversions = baselineSessions.filter(isConverted).length;
    const recentRate = recentConversions / recentSessions.length;
    const baselineRate = baselineConversions / baselineSessions.length;
    const drop = baselineRate - recentRate;
    if (drop + 1e-9 < dropThreshold) continue;
    const severity: OpsConversionAlert['severity'] = drop >= 0.3 ? 'critical' : 'warning';
    alerts.push({
      id: `conversion-drop-${flow.id}`,
      type: 'conversion_drop',
      severity,
      demoId: flow.id,
      demoName: flow.name,
      message: `${flow.name} conversion dropped ${Math.round(drop * 100)} points: ${Math.round(recentRate * 100)}% in the last ${windowHours}h vs ${Math.round(baselineRate * 100)}% in the previous ${baselineHours}h.`,
      recent: { sessions: recentSessions.length, conversions: recentConversions, rate: Math.round(recentRate * 1000) / 1000 },
      baseline: { sessions: baselineSessions.length, conversions: baselineConversions, rate: Math.round(baselineRate * 1000) / 1000 },
      drop: Math.round(drop * 1000) / 1000,
      windowHours,
      baselineHours,
      detectedAt: new Date(nowMs).toISOString(),
    });
  }
  alerts.sort((a, b) => b.drop - a.drop || a.demoName.localeCompare(b.demoName));
  return {
    alerts,
    windowHours,
    baselineHours,
    thresholds: { minSessions, dropThreshold },
    at: new Date(nowMs).toISOString(),
  };
}

function emptyKindCounts() {
  return { total: 0, queued: 0, running: 0, failed: 0, retryable: 0 };
}

function addCounts(bucket: { total: number; queued: number; running: number; failed: number; retryable: number }, item: OpsQueueItem) {
  bucket.total += 1;
  bucket[item.status] += 1;
  if (item.retryable) bucket.retryable += 1;
}

export function buildOpsQueue(teamId: string): OpsQueue {
  const flows = store.listFlows(true, teamId);
  const flowMap = new Map(flows.map((flow) => [flow.id, flow]));
  const items: OpsQueueItem[] = [];

  for (const job of listVideoJobs()) {
    const flow = flowMap.get(job.flowId);
    if (!flow) continue;
    if (!['queued', 'running', 'failed'].includes(job.status)) continue;
    const status = job.status as OpsQueueItem['status'];
    items.push({
      id: `video-${job.id}`,
      kind: 'video',
      resourceId: job.id,
      ...(job.sessionId ? { sessionId: job.sessionId } : {}),
      status,
      label: `${job.kind === 'highlight' ? 'Highlight video' : 'Promo video'} · ${flow.name}`,
      detail: job.progress || job.kind || 'video export',
      ...(job.error ? { error: job.error } : {}),
      attempts: job.attempts || 0,
      retryable: status === 'failed',
      flowId: flow.id,
      flowName: flow.name,
      createdAt: job.createdAt,
      updatedAt: job.updatedAt,
    });
  }

  for (const session of store.allSessions(teamId)) {
    const flow = flowMap.get(session.flowId);
    const flowName = flow?.name || 'Demo';
    const unsubscribed = store.isEmailUnsubscribed(session);
    for (const kind of ['recap', 'followUp'] as const) {
      const draft = kind === 'recap' ? session.recap : session.followUp;
      if (!draft || draft.sentAt || draft.canceledAt || !draft.to || unsubscribed) continue;
      const failed = Boolean(draft.error);
      const status: OpsQueueItem['status'] = failed ? 'failed' : 'queued';
      const due = draft.dueAt ? ` · due ${draft.dueAt}` : '';
      items.push({
        id: `email-${session.id}-${kind}`,
        kind: 'email',
        resourceId: session.id,
        sessionId: session.id,
        draftKind: kind,
        status,
        label: `${kind === 'recap' ? 'Recap email' : 'Follow-up email'} · ${flowName}`,
        detail: `to ${draft.to}${due}`,
        ...(draft.error ? { error: draft.error } : {}),
        retryable: failed,
        flowId: session.flowId,
        flowName,
        createdAt: draft.createdAt || session.createdAt,
      });
    }

    const latestByProvider = new Map<string, { delivery: NonNullable<Session['crm']>[number]; index: number }>();
    (session.crm || []).forEach((delivery, index) => {
      latestByProvider.set(delivery.provider, { delivery, index });
    });
    for (const [provider, { delivery, index }] of latestByProvider) {
      // Email deliveries are tracked in the email queue, not the CRM retry queue.
      if (delivery.provider === 'email' || delivery.ok) continue;
      items.push({
        id: `crm-${session.id}-${provider}-${index}`,
        kind: 'crm',
        resourceId: session.id,
        sessionId: session.id,
        status: 'failed',
        label: `CRM sync · ${provider} · ${flowName}`,
        ...(delivery.detail ? { detail: delivery.detail, error: delivery.detail } : { detail: 'provider sync failed' }),
        retryable: true,
        flowId: session.flowId,
        flowName,
        createdAt: delivery.at || session.createdAt,
      });
    }
  }

  items.sort((a, b) => Number(b.retryable) - Number(a.retryable) || String(b.createdAt).localeCompare(String(a.createdAt)));
  const totals = emptyKindCounts();
  const byKind = { video: emptyKindCounts(), email: emptyKindCounts(), crm: emptyKindCounts() };
  for (const item of items) {
    addCounts(totals, item);
    addCounts(byKind[item.kind], item);
  }
  return { items, totals, byKind, videoWorker: videoQueueStatus(), at: new Date().toISOString() };
}

export function buildOpsOverview(teamId: string, opts: OpsWindowOptions & { liveLimit?: number } = {}) {
  const live = buildLiveSessions(teamId, { limit: opts.liveLimit, now: opts.now });
  const conversion = buildConversionAlerts(teamId, opts);
  const queue = buildOpsQueue(teamId);
  const hourAgo = (opts.now ?? Date.now()) - 3_600_000;
  const sessionsLastHour = store
    .allSessions(teamId)
    .filter((session) => !session.team && sessionTime(session) >= hourAgo).length;
  return {
    at: new Date(opts.now ?? Date.now()).toISOString(),
    summary: {
      activeSessions: live.activeCount,
      sessionsLastHour,
      activeDemos: new Set(live.sessions.map((session) => session.demoId)).size,
      alerts: conversion.alerts.length,
      criticalAlerts: conversion.alerts.filter((alert) => alert.severity === 'critical').length,
      queueTotal: queue.totals.total,
      queueQueued: queue.totals.queued,
      queueRunning: queue.totals.running,
      queueFailed: queue.totals.failed,
      queueRetryable: queue.totals.retryable,
    },
    live,
    conversion,
    queue,
  };
}

