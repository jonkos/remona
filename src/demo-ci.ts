import { checkScreenDrift } from './recorder.js';
import { evaluateGoldenQuestions, type GoldenEvalResult } from './evals.js';
import type { Flow } from './types.js';

export type DemoCheckStatus = 'pass' | 'warn' | 'fail';

export type DemoCheck = {
  id: string;
  title: string;
  status: DemoCheckStatus;
  detail: string;
  /** True when the deterministic autofix can repair this check. */
  autoFixable?: boolean;
};

/** Health score and grade derived from the demo checks. */
export type DemoHealth = {
  score: number;
  grade: 'A' | 'B' | 'C' | 'D';
  label: string;
  status: 'healthy' | 'attention' | 'critical';
  pass: number;
  warn: number;
  fail: number;
};

export type DemoFixSuggestion = {
  checkId: string;
  title: string;
  severity: 'warn' | 'fail';
  summary: string;
  recommendation: string;
  autoFixable: boolean;
};

export type DemoCheckReport = {
  ok: boolean;
  demo: string;
  mode: Flow['mode'];
  checkedAt: string;
  deep: boolean;
  summary: { pass: number; warn: number; fail: number };
  health: DemoHealth;
  suggestions: DemoFixSuggestion[];
  evals: GoldenEvalResult;
  checks: DemoCheck[];
};

const CHECK_WEIGHTS: Record<string, number> = {
  name: 15,
  opening: 15,
  target_url: 12,
  sandbox_url: 10,
  screen_images: 15,
  screens: 15,
  hotspots: 10,
  hotspot_targets: 8,
  links: 6,
  steps: 8,
  knowledge: 10,
  limits: 6,
  language: 4,
  sandbox_rules: 4,
  allowed_origins: 4,
  product: 4,
  goal: 4,
  deep_drift: 15,
  deep_visual: 10,
  deep_live: 10,
  golden_questions: 15,
};

const AUTO_FIXABLE = new Set([
  'product',
  'opening',
  'goal',
  'sandbox_rules',
  'hotspots',
  'hotspot_targets',
  'links',
  'limits',
  'language',
]);

const FIX_RECOMMENDATIONS: Record<string, string> = {
  name: 'Give the demo a clear product name in Editor → Flow & script.',
  product: 'Add a short product description the agent can say in the opening.',
  opening: 'Write an opening line that introduces the product and sets up the demo.',
  goal: 'Describe the buyer goal in one sentence so the agent knows what success looks like.',
  target_url: 'Set a valid http(s) product URL (or target URL for mapped demos).',
  sandbox_url: 'Set where the live product opens, e.g. its sign-in or dashboard URL.',
  allowed_origins: 'Use full http(s) origins in Allowed origins.',
  sandbox_rules: 'Add at least one guardrail rule (confirm, ask, never or neverType) for the live product.',
  screens: 'Record at least one screen, or record a short walkthrough with the browser recorder.',
  screen_images: 'Re-record the affected screen or upload an image so every screen has a visual.',
  hotspots: 'Clamp or remove out-of-bounds hotspots in the screen editor.',
  hotspot_targets: 'Point each hotspot at an existing screen id, or remove the broken destination.',
  knowledge: 'Add approved docs, pricing and FAQ text so the agent can answer questions.',
  links: 'Add a label and a valid http(s) URL to every handover link.',
  steps: 'Fix or remove the listed scripted steps in the script editor.',
  limits: 'Keep call length between 1 and 20 minutes and at least one session per day.',
  language: 'Pick a default demo language.',
  deep_drift: 'Re-record the changed screens or refresh the hotspot labels.',
  deep_visual: 'Review the visual change, then re-record the affected screen if the new UI is correct.',
  deep_live: 'Check the target URL and that the product responds from the Remona server.',
  golden_questions: 'Add the missing facts to approved knowledge, or adjust the failing golden questions so they assert the approved answer.',
};

function buildHealth(checks: DemoCheck[]): DemoHealth {
  let penalty = 0;
  for (const check of checks) {
    if (check.status === 'pass') continue;
    const weight = CHECK_WEIGHTS[check.id] ?? 8;
    penalty += check.status === 'fail' ? weight : Math.max(2, Math.round(weight / 3));
  }
  const score = Math.max(0, Math.min(100, 100 - penalty));
  const pass = checks.filter((c) => c.status === 'pass').length;
  const warn = checks.filter((c) => c.status === 'warn').length;
  const fail = checks.filter((c) => c.status === 'fail').length;
  const grade: DemoHealth['grade'] = score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : 'D';
  const label = grade === 'A' ? 'Excellent' : grade === 'B' ? 'Good' : grade === 'C' ? 'Needs attention' : 'At risk';
  const status: DemoHealth['status'] = grade === 'A' || grade === 'B' ? 'healthy' : grade === 'C' ? 'attention' : 'critical';
  return { score, grade, label, status, pass, warn, fail };
}

/** Deterministically repair safe, low-risk demo configuration problems. */
export function applyDemoAutofixes(input: Flow): { flow: Flow; applied: string[] } {
  const flow = JSON.parse(JSON.stringify(input)) as Flow;
  const applied: string[] = [];

  const fallbackName = flow.name?.trim() || 'our product';
  if (!flow.product?.trim()) {
    flow.product = fallbackName;
    applied.push('Filled in the product description');
  }
  if (!flow.opening?.trim()) {
    flow.opening = `Hi! I'm ${flow.presenter?.trim() || 'your demo guide'}. Let me show you how ${flow.product || fallbackName} works.`;
    applied.push('Added a default opening line');
  }
  if (!flow.goal?.trim()) {
    flow.goal = `Show how ${flow.product || fallbackName} solves the visitor's problem.`;
    applied.push('Added a default buyer goal');
  }

  if (flow.mode === 'live') {
    const sandbox = { ...(flow.sandbox || {}) } as NonNullable<Flow['sandbox']>;
    const ruleCount =
      (sandbox.never?.length || 0) +
      (sandbox.neverType?.length || 0) +
      (sandbox.confirm?.length || 0) +
      (sandbox.ask?.length || 0);
    if (!ruleCount) {
      sandbox.confirm = ['delete', 'pay'];
      flow.sandbox = sandbox;
      applied.push('Added default confirmation guardrails for delete and pay');
    }
  }

  if (Array.isArray(flow.screens)) {
    const ids = new Set(flow.screens.map((screen, index) => screen.id || `screen-${index + 1}`));
    let clamped = 0;
    let fixedTargets = 0;
    for (const screen of flow.screens) {
      for (const hotspot of screen.hotspots || []) {
        const x = Math.max(0, Math.min(1, Number(hotspot.x) || 0));
        const y = Math.max(0, Math.min(1, Number(hotspot.y) || 0));
        const w = Math.max(0.01, Math.min(1, Number(hotspot.w) || 0.01));
        const h = Math.max(0.01, Math.min(1, Number(hotspot.h) || 0.01));
        const nx = Math.min(x, 0.99);
        const ny = Math.min(y, 0.99);
        const nw = Math.min(w, 1 - nx);
        const nh = Math.min(h, 1 - ny);
        if (nx !== hotspot.x || ny !== hotspot.y || nw !== hotspot.w || nh !== hotspot.h) {
          hotspot.x = nx;
          hotspot.y = ny;
          hotspot.w = nw;
          hotspot.h = nh;
          clamped++;
        }
        if (Array.isArray(hotspot.targets)) {
          const valid = hotspot.targets.filter((target) => ids.has(target));
          if (valid.length !== hotspot.targets.length) {
            fixedTargets++;
            if (valid.length) hotspot.targets = valid;
            else delete hotspot.targets;
          }
        }
        if (hotspot.target && !ids.has(hotspot.target)) {
          fixedTargets++;
          if (hotspot.targets?.length) hotspot.target = hotspot.targets[0];
          else delete hotspot.target;
        }
      }
    }
    if (clamped) applied.push(`Clamped ${clamped} hotspot(s) inside the viewport`);
    if (fixedTargets) applied.push(`Removed ${fixedTargets} broken hotspot destination(s)`);
  }

  if (Array.isArray(flow.links)) {
    const valid = flow.links.filter((link) => Boolean(link.label?.trim()) && Boolean(httpUrl(link.url || '')));
    if (valid.length !== flow.links.length) {
      const removed = flow.links.length - valid.length;
      flow.links = valid;
      applied.push(`Removed ${removed} invalid handover link(s)`);
    }
  }

  const maxMinutes = Math.max(1, Math.min(20, Math.round(Number(flow.maxMinutes) || 0)));
  if (maxMinutes !== flow.maxMinutes) {
    flow.maxMinutes = maxMinutes;
    applied.push(`Clamped call length to ${maxMinutes} minute(s)`);
  }
  const maxSessions = Math.max(1, Math.round(Number(flow.maxSessionsPerDay) || 0));
  if (maxSessions !== flow.maxSessionsPerDay) {
    flow.maxSessionsPerDay = maxSessions;
    applied.push(`Clamped daily sessions to ${maxSessions}`);
  }
  if (!flow.language?.trim()) {
    flow.language = 'en';
    applied.push('Set the demo language to English');
  }
  return { flow, applied };
}

function httpUrl(value: string): URL | null {
  try {
    const url = new URL(value);
    return /^https?:$/.test(url.protocol) ? url : null;
  } catch {
    return null;
  }
}

export async function runDemoChecks(flow: Flow, opts: { deep?: boolean } = {}): Promise<DemoCheckReport> {
  const checks: DemoCheck[] = [];
  const add = (id: string, title: string, status: DemoCheckStatus, detail: string) => {
    checks.push({ id, title, status, detail, ...(AUTO_FIXABLE.has(id) ? { autoFixable: true } : {}) });
  };

  add('name', 'Demo name', flow.name?.trim() ? 'pass' : 'fail', flow.name?.trim() ? `“${flow.name}”` : 'Give the demo a name.');
  add('product', 'Product description', flow.product?.trim() ? 'pass' : 'warn', flow.product?.trim() ? flow.product : 'A short product description makes the opening clearer.');
  add('opening', 'Opening line', flow.opening?.trim() ? 'pass' : 'fail', flow.opening?.trim() ? `${flow.opening.trim().length} characters` : 'The agent needs an opening line.');
  add('goal', 'Buyer goal', flow.goal?.trim() ? 'pass' : 'warn', flow.goal?.trim() ? flow.goal : 'Describe what a successful demo should achieve.');

  const target = httpUrl(flow.targetUrl || '');
  if (flow.mode === 'live') {
    add('target_url', 'Live target URL', target ? 'pass' : 'fail', target ? target.toString() : 'Live demos need a valid http(s) target URL.');
    const sandboxUrl = flow.sandbox?.url || flow.targetUrl;
    add('sandbox_url', 'Sandbox entry URL', httpUrl(sandboxUrl) ? 'pass' : 'fail', sandboxUrl ? sandboxUrl : 'Set sandbox.url to where the product opens.');
    if (flow.allowedOrigins?.length) {
      const bad = flow.allowedOrigins.filter((o) => !httpUrl(o));
      add('allowed_origins', 'Allowed origins', bad.length ? 'fail' : 'pass', bad.length ? `Invalid: ${bad.join(', ')}` : `${flow.allowedOrigins.length} origin(s)`);
    }
    const ruleCount = (flow.sandbox?.never?.length || 0) + (flow.sandbox?.neverType?.length || 0) + (flow.sandbox?.confirm?.length || 0) + (flow.sandbox?.ask?.length || 0);
    add('sandbox_rules', 'Sandbox guardrails', ruleCount ? 'pass' : 'warn', ruleCount ? `${ruleCount} guardrail rule(s)` : 'Add at least one never/confirm/ask/neverType rule for a live product.');
  } else {
    add('target_url', 'Product URL', target ? 'pass' : 'warn', target ? target.toString() : 'No product URL saved for screen drift checks.');
    const screens = flow.screens || [];
    add('screens', 'Recorded screens', screens.length ? 'pass' : 'fail', screens.length ? `${screens.length} screen(s)` : 'Mapped demos need at least one recorded screen.');
    const withImage = screens.filter((s) => Boolean(s && s.image)).length;
    add('screen_images', 'Screen images', screens.length > 0 && withImage === screens.length ? 'pass' : screens.length ? 'fail' : 'fail', `${withImage}/${screens.length} screen(s) have an image.`);
    const ids = new Set(screens.map((s, i) => s.id || `screen-${i + 1}`));
    const badTargets: string[] = [];
    const badHotspots: string[] = [];
    for (let i = 0; i < screens.length; i++) {
      const s = screens[i];
      const sid = s.id || `screen-${i + 1}`;
      for (const hotspot of s.hotspots || []) {
        if (typeof hotspot.x !== 'number' || typeof hotspot.y !== 'number' || typeof hotspot.w !== 'number' || typeof hotspot.h !== 'number' || hotspot.x < 0 || hotspot.y < 0 || hotspot.w <= 0 || hotspot.h <= 0 || hotspot.x + hotspot.w > 1.001 || hotspot.y + hotspot.h > 1.001) {
          badHotspots.push(sid);
        }
        const targets = hotspot.targets?.length ? hotspot.targets : hotspot.target ? [hotspot.target] : [];
        for (const t of targets) if (!ids.has(t)) badTargets.push(`${sid} -> ${t}`);
      }
    }
    add('hotspots', 'Hotspot coordinates', badHotspots.length ? 'fail' : 'pass', badHotspots.length ? `Out of bounds on: ${[...new Set(badHotspots)].join(', ')}` : 'All hotspots are inside the viewport.');
    add('hotspot_targets', 'Hotspot destinations', badTargets.length ? 'fail' : 'pass', badTargets.length ? `Unknown target: ${badTargets.slice(0, 5).join('; ')}` : 'All hotspot targets exist.');
  }

  const knowledgeLength = (flow.knowledge || '').trim().length;
  add('knowledge', 'Approved knowledge', knowledgeLength ? 'pass' : flow.screens?.length ? 'warn' : 'fail', knowledgeLength ? `${knowledgeLength.toLocaleString('en-US')} characters` : 'Add docs, pricing and FAQ text so the agent can answer.');
  const badLinks = (flow.links || []).filter((l) => !l.label?.trim() || !httpUrl(l.url || ''));
  add('links', 'Handover links', badLinks.length ? 'fail' : 'pass', badLinks.length ? `${badLinks.length} invalid link(s)` : `${flow.links?.length || 0} link(s)`);
  const badSteps: string[] = [];
  const validActions = new Set(['click', 'type', 'navigate', 'scroll', 'wait', 'done']);
  for (let i = 0; i < (flow.steps || []).length; i++) {
    const step = flow.steps[i] as any;
    if (!step || (!step.say && !step.action)) badSteps.push(`step ${i + 1}: empty`);
    else if (step.action && !validActions.has(String(step.action))) badSteps.push(`step ${i + 1}: unknown action ${step.action}`);
    else if (step.action === 'click' && !step.matchText && !step.elementId) badSteps.push(`step ${i + 1}: click needs matchText or elementId`);
    else if (step.action === 'type' && !step.matchText && !step.elementId) badSteps.push(`step ${i + 1}: type needs matchText or elementId`);
  }
  add('steps', 'Scripted steps', badSteps.length ? 'fail' : 'pass', badSteps.length ? badSteps.slice(0, 6).join('; ') : `${flow.steps?.length || 0} step(s)`);
  add('limits', 'Call limits', flow.maxMinutes >= 1 && flow.maxMinutes <= 20 ? 'pass' : 'fail', `${flow.maxMinutes} minute(s), ${flow.maxSessionsPerDay} session(s)/day`);
  add('language', 'Language', flow.language ? 'pass' : 'fail', flow.language || 'Not set');

  const golden = evaluateGoldenQuestions(flow);
  if (golden.total > 0) {
    const failures = golden.results
      .filter((result) => !result.passed)
      .slice(0, 4)
      .map((result) => `${result.id}: ${result.reason || 'failed'}`)
      .join('; ');
    add(
      'golden_questions',
      'Golden question evals',
      golden.failed ? 'fail' : 'pass',
      `${golden.passed}/${golden.total} passed · ${golden.score}% score${failures ? ` · ${failures}` : ''}`
    );
  } else {
    add('golden_questions', 'Golden question evals', 'pass', 'No golden questions configured');
  }

  if (opts.deep) {
    if (flow.mode === 'mapped') {
      try {
        const drift = await checkScreenDrift(flow);
        const bad = drift.results.filter((r) => r.status !== 'ok');
        add(
          'deep_drift',
          'Deep screen drift check',
          bad.length ? 'fail' : 'pass',
          bad.length
            ? bad
                .slice(0, 4)
                .map((r) => `${r.title}: ${r.status}${r.missingHotspots?.length ? ` (${r.missingHotspots.length} missing)` : ''}`)
                .join('; ')
            : `${drift.results.length} screen(s) reachable and unchanged`
        );
        const visualChanged = drift.results.filter((r) => r.visual?.status === 'changed');
        const visualUnavailable = drift.results.filter((r) => r.visual?.status === 'unavailable');
        if (visualChanged.length) {
          add(
            'deep_visual',
            'Deep visual drift check',
            'fail',
            visualChanged
              .slice(0, 4)
              .map((r) => `${r.title}: ${Math.round(Number(r.visual?.diffRatio || 0) * 100)}% pixels changed`)
              .join('; ')
          );
        } else if (visualUnavailable.length) {
          add(
            'deep_visual',
            'Deep visual drift check',
            'warn',
            `${visualUnavailable.length}/${drift.results.length} screen(s) had no comparable baseline screenshot`
          );
        } else {
          add('deep_visual', 'Deep visual drift check', 'pass', `${drift.results.length} screen(s) visually unchanged`);
        }
      } catch (err) {
        add('deep_drift', 'Deep screen drift check', 'fail', `Could not run drift check: ${(err as Error).message}`);
      }
    } else if (target) {
      try {
        const res = await fetch(target.toString(), { method: 'GET', signal: AbortSignal.timeout(10_000), redirect: 'follow' });
        add('deep_live', 'Live target reachability', res.status < 500 ? 'pass' : 'fail', `HTTP ${res.status}`);
      } catch (err) {
        add('deep_live', 'Live target reachability', 'fail', `Could not reach the target: ${(err as Error).message}`);
      }
    } else {
      add('deep_live', 'Live target reachability', 'fail', 'No valid target URL to check.');
    }
  }

  const summary = {
    pass: checks.filter((c) => c.status === 'pass').length,
    warn: checks.filter((c) => c.status === 'warn').length,
    fail: checks.filter((c) => c.status === 'fail').length,
  };
  const health = buildHealth(checks);
  const suggestions: DemoFixSuggestion[] = checks
    .filter((check) => check.status !== 'pass')
    .map((check) => ({
      checkId: check.id,
      title: check.title,
      severity: check.status === 'fail' ? 'fail' : 'warn',
      summary: check.detail,
      recommendation: FIX_RECOMMENDATIONS[check.id] || 'Review this check and update the demo configuration.',
      autoFixable: Boolean(check.autoFixable),
    }));
  return {
    ok: summary.fail === 0,
    demo: flow.slug || flow.token || flow.id,
    mode: flow.mode,
    checkedAt: new Date().toISOString(),
    deep: Boolean(opts.deep),
    summary,
    health,
    suggestions,
    evals: golden,
    checks,
  };
}
