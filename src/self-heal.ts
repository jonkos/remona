import { applyDemoAutofixes, runDemoChecks, type DemoCheckReport } from './demo-ci.js';
import { recordScreens } from './recorder.js';
import * as store from './store.js';
import type { Flow, FlowSelfHeal, FlowSnapshot } from './types.js';

export type SelfHealStatus = NonNullable<FlowSelfHeal['lastStatus']>;

export type SelfHealResult = {
  flow: Flow;
  status: SelfHealStatus;
  actions: string[];
  report: DemoCheckReport;
  message: string;
  snapshot?: FlowSnapshot;
  snapshotCreated?: boolean;
  rolledBackTo?: string;
  alertNeeded: boolean;
};

export type SelfHealOptions = {
  deep?: boolean;
  allowAutofix?: boolean;
  allowRepair?: boolean;
  allowRollback?: boolean;
  captureSnapshot?: boolean;
  reason?: string;
};

function isHealthy(report: DemoCheckReport): boolean {
  return report.ok && report.health.status === 'healthy';
}

function updateSelfHealState(flow: Flow, patch: Partial<FlowSelfHeal>): Flow {
  const latest = store.getFlow(flow.id, flow.teamId) || flow;
  const selfHeal: FlowSelfHeal = { ...(latest.selfHeal || {}), ...patch };
  const updated = store.updateFlow(flow.id, { selfHeal }, flow.teamId);
  return updated || latest;
}

function applyFixedFlow(flow: Flow, fixed: Flow): Flow {
  const updated = store.updateFlow(
    flow.id,
    {
      product: fixed.product,
      opening: fixed.opening,
      goal: fixed.goal,
      sandbox: fixed.sandbox,
      screens: fixed.screens,
      links: fixed.links,
      maxMinutes: fixed.maxMinutes,
      maxSessionsPerDay: fixed.maxSessionsPerDay,
      language: fixed.language,
    },
    flow.teamId
  );
  return updated || flow;
}

function screenUrlsFor(flow: Flow): string[] {
  const urls = [...new Set((flow.screens || []).map((screen) => String(screen.url || '').trim()).filter(Boolean))];
  const fallback = String(flow.targetUrl || flow.sandbox?.url || '').trim();
  if (!urls.length && fallback) return [fallback];
  return urls;
}

function driftRelatedFailure(report: DemoCheckReport): boolean {
  return report.checks.some(
    (check) =>
      ['deep_drift', 'deep_visual', 'screen_images', 'hotspots', 'hotspot_targets'].includes(check.id) &&
      check.status !== 'pass'
  );
}

/**
 * Run the self-healing pipeline:
 * 1. run checks (deep by default),
 * 2. apply safe deterministic autofixes,
 * 3. re-record broken mapped screens when drift is detected,
 * 4. capture a healthy snapshot or roll back to the latest healthy snapshot,
 * 5. persist the self-heal status on the flow.
 */
export async function runSelfHeal(flow: Flow, opts: SelfHealOptions = {}): Promise<SelfHealResult> {
  const deep = opts.deep !== false;
  const actions: string[] = [];
  let current = flow;
  let report = await runDemoChecks(current, { deep });
  let healthy = isHealthy(report);
  const settings = current.selfHeal || {};
  const allowRepair = opts.allowRepair !== undefined ? opts.allowRepair : settings.autoRepair !== false;
  const allowRollback = opts.allowRollback !== undefined ? opts.allowRollback : settings.autoRollback !== false;

  if (!healthy && opts.allowAutofix !== false) {
    const fixed = applyDemoAutofixes(current);
    if (fixed.applied.length) {
      current = applyFixedFlow(current, fixed.flow);
      actions.push(`autofix: ${fixed.applied.join('; ')}`.slice(0, 300));
      report = await runDemoChecks(current, { deep });
      healthy = isHealthy(report);
    }
  }

  if (!healthy && allowRepair && current.mode === 'mapped' && driftRelatedFailure(report)) {
    const urls = screenUrlsFor(current);
    const startUrl = String(current.targetUrl || current.sandbox?.url || urls[0] || '').trim();
    if (startUrl && urls.length) {
      try {
        const result = await recordScreens({
          startUrl,
          urls,
          maxScreens: Math.max(1, urls.length),
          waitMs: 450,
          allowedOrigins: current.allowedOrigins,
        });
        if (result.screens.length) {
          const updated = store.updateFlow(
            current.id,
            { screens: result.screens, mode: 'mapped' },
            current.teamId
          );
          if (updated) {
            current = updated;
            actions.push(`rerecord: refreshed ${result.screens.length} screen(s)${result.warnings.length ? ` with ${result.warnings.length} warning(s)` : ''}`);
            report = await runDemoChecks(current, { deep });
            healthy = isHealthy(report);
          }
        } else {
          actions.push(`rerecord_failed: no screens captured${result.warnings.length ? ` (${result.warnings[0]})` : ''}`);
        }
      } catch (err) {
        actions.push(`rerecord_failed: ${(err as Error)?.message || String(err)}`.slice(0, 220));
      }
    } else {
      actions.push('rerecord_failed: no reusable screen URL');
    }
  }

  if (healthy) {
    let snapshot: FlowSnapshot | undefined;
    let snapshotCreated = false;
    if (opts.captureSnapshot !== false) {
      const captured = store.captureFlowSnapshot(
        current,
        opts.reason || (actions.length ? 'self-heal repaired' : 'healthy check'),
        { score: report.health.score, grade: report.health.grade }
      );
      snapshot = captured.snapshot;
      snapshotCreated = captured.created;
    }
    const status: SelfHealStatus = actions.length ? 'healed' : 'healthy';
    const nowIso = new Date().toISOString();
    const message = actions.length
      ? `Self-heal repaired the demo (${actions[0].split(':')[0]}); health ${report.health.score}/100 (${report.health.grade}).`
      : `Healthy: ${report.health.score}/100 (${report.health.grade}).`;
    current = updateSelfHealState(current, {
      lastRunAt: nowIso,
      lastStatus: status,
      lastMessage: message,
      lastAction: actions.length ? actions[0] : 'none',
      ...(actions.length ? { lastHealAt: nowIso } : {}),
      consecutiveFailures: 0,
    });
    return {
      flow: current,
      status,
      actions,
      report,
      message,
      ...(snapshot ? { snapshot } : {}),
      snapshotCreated,
      alertNeeded: status !== 'healthy',
    };
  }

  let rolledBackTo: string | undefined;
  if (allowRollback) {
    const latestSnapshot = store.listFlowSnapshots(flow.id, flow.teamId, 1)[0];
    if (latestSnapshot) {
      const restored = store.restoreFlowSnapshot(flow.id, latestSnapshot.id, flow.teamId);
      if (restored) {
        current = restored;
        rolledBackTo = latestSnapshot.id;
        actions.push(`rollback: restored snapshot ${latestSnapshot.id}`);
        report = await runDemoChecks(current, { deep: false });
      }
    }
  }

  const nowIso = new Date().toISOString();
  const consecutiveFailures = Number(current.selfHeal?.consecutiveFailures || 0) + 1;
  const status: SelfHealStatus = rolledBackTo
    ? 'rolled_back'
    : report.health.status === 'healthy' || report.ok
      ? 'degraded'
      : 'broken';
  const message = rolledBackTo
    ? `Repair failed; rolled back to the last healthy snapshot (${report.health.score}/100 after rollback).`
    : status === 'degraded'
      ? `Demo needs attention (${report.health.score}/100) but no safe automatic repair was found.`
      : `Self-heal could not restore the demo (${report.health.score}/100).`;
  current = updateSelfHealState(current, {
    lastRunAt: nowIso,
    lastStatus: status,
    lastMessage: message,
    lastAction: actions.length ? actions[0] : 'none',
    ...(actions.length ? { lastHealAt: nowIso } : {}),
    ...(rolledBackTo ? { lastRollbackAt: nowIso } : {}),
    consecutiveFailures,
  });
  return {
    flow: current,
    status,
    actions,
    report,
    message,
    ...(rolledBackTo ? { rolledBackTo } : {}),
    alertNeeded: true,
  };
}

export function selfHealSnapshotMeta(snapshot: FlowSnapshot) {
  return {
    id: snapshot.id,
    flowId: snapshot.flowId,
    createdAt: snapshot.createdAt,
    reason: snapshot.reason,
    ...(snapshot.healthScore !== undefined ? { healthScore: snapshot.healthScore } : {}),
    ...(snapshot.healthGrade ? { healthGrade: snapshot.healthGrade } : {}),
    screens: Array.isArray(snapshot.data?.screens) ? snapshot.data.screens.length : 0,
  };
}
