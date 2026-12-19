import type {
  Flow,
  LeadAlertSettings,
  LeadRouteCondition,
  LeadRouteRule,
  LeadRoutingSettings,
  Session,
  SessionRouting,
} from './types.js';

function text(value: unknown, max = 120): string | undefined {
  if (value === undefined || value === null) return undefined;
  const trimmed = String(value).trim();
  return trimmed ? trimmed.slice(0, max) : undefined;
}

function normalizeCondition(raw: any): LeadRouteCondition | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: LeadRouteCondition = {};
  const demoId = text(raw.demoId, 80);
  const source = text(raw.source, 120);
  const emailDomain = text(raw.emailDomain, 120);
  const plan = text(raw.plan, 40);
  const branch = text(raw.branch, 80);
  if (demoId) out.demoId = demoId;
  if (source) out.source = source;
  if (emailDomain) out.emailDomain = emailDomain.replace(/^@/, '').toLowerCase();
  if (plan) out.plan = plan.toLowerCase();
  if (branch) out.branch = branch;
  const minScore = Number(raw.minScore);
  if (raw.minScore !== undefined && raw.minScore !== '' && Number.isFinite(minScore)) {
    out.minScore = Math.max(0, Math.min(100, Math.round(minScore)));
  }
  return Object.keys(out).length ? out : undefined;
}

function normalizeRule(raw: any, index: number): LeadRouteRule | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: LeadRouteRule = {};
  const assignee = text(raw.assignee, 120);
  const email = text(raw.email, 200);
  const name = text(raw.name, 120);
  const id = text(raw.id, 60);
  const note = text(raw.note, 300);
  const when = normalizeCondition(raw.when);
  if (id) out.id = id;
  if (name) out.name = name;
  if (when) out.when = when;
  if (assignee) out.assignee = assignee;
  if (email) out.email = email;
  if (raw.slack === true) out.slack = true;
  if (note) out.note = note;
  // A rule needs at least a destination or an alert to do anything useful.
  if (!out.assignee && !out.email && !out.slack) return undefined;
  if (!out.name) out.name = `Rule ${index + 1}`;
  return out;
}

/** Sanitize workspace lead routing settings coming from API input or db.json. */
export function normalizeLeadRouting(raw: any): LeadRoutingSettings | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: LeadRoutingSettings = {};
  const defaultAssignee = text(raw.defaultAssignee, 120);
  const defaultEmail = text(raw.defaultEmail, 200);
  if (defaultAssignee) out.defaultAssignee = defaultAssignee;
  if (defaultEmail) out.defaultEmail = defaultEmail;
  if (Array.isArray(raw.rules)) {
    const rules = raw.rules
      .slice(0, 25)
      .map((rule: any, index: number) => normalizeRule(rule, index))
      .filter(Boolean) as LeadRouteRule[];
    if (rules.length) out.rules = rules;
  }
  if (raw.alerts && typeof raw.alerts === 'object' && !Array.isArray(raw.alerts)) {
    const alerts: LeadAlertSettings = {};
    const hot = Number(raw.alerts.hotScore);
    if (raw.alerts.hotScore !== undefined && raw.alerts.hotScore !== '' && Number.isFinite(hot)) {
      alerts.hotScore = Math.max(0, Math.min(100, Math.round(hot)));
    }
    if (raw.alerts.slack === true) alerts.slack = true;
    const url = text(raw.alerts.webhookUrl, 500);
    if (url && /^https?:\/\//i.test(url)) alerts.webhookUrl = url;
    if (Object.keys(alerts).length) out.alerts = alerts;
  }
  return Object.keys(out).length ? out : undefined;
}

function sourceValues(session: Session): string[] {
  return Object.entries(session.source || {})
    .map(([key, value]) => `${key}=${value}`)
    .concat(Object.values(session.source || {}))
    .map((value) => String(value).toLowerCase());
}

function matchRule(
  rule: LeadRouteRule,
  session: Session,
  flow: Flow,
  score: number,
  email: string
): string[] | null {
  const when = rule.when;
  if (!when) return [];
  const matches: string[] = [];
  if (when.demoId) {
    const needle = when.demoId.toLowerCase();
    const ids = [flow.id, flow.slug, flow.token].filter(Boolean).map((value) => String(value).toLowerCase());
    if (!ids.includes(needle)) return null;
    matches.push(`demo=${when.demoId}`);
  }
  if (when.source) {
    const needle = when.source.toLowerCase();
    const direct = [session.linkCode, session.source?.utm_source, session.source?.utm_campaign, session.source?.utm_content, session.source?.utm_term, session.source?.ref]
      .filter(Boolean)
      .map((value) => String(value).toLowerCase());
    const anyMatch = direct.some((value) => value === needle || value.includes(needle)) || sourceValues(session).some((value) => value.includes(needle));
    if (!anyMatch) return null;
    matches.push(`source=${when.source}`);
  }
  if (when.minScore !== undefined && score < when.minScore) return null;
  if (when.minScore !== undefined) matches.push(`score>=${when.minScore}`);
  if (when.emailDomain) {
    const domain = email.split('@')[1]?.toLowerCase() || '';
    if (!domain || !(domain === when.emailDomain || domain.endsWith(`.${when.emailDomain}`))) return null;
    matches.push(`email=@${when.emailDomain}`);
  }
  if (when.plan) {
    const plan = String(session.personalization?.plan || session.source?.plan || '').toLowerCase();
    if (!plan || plan !== when.plan) return null;
    matches.push(`plan=${when.plan}`);
  }
  if (when.branch) {
    const branch = String(session.branch || session.branchLabel || '').toLowerCase();
    const needle = when.branch.toLowerCase();
    if (!branch || !(branch === needle || branch.includes(needle))) return null;
    matches.push(`branch=${when.branch}`);
  }
  return matches;
}

/**
 * Pick the first matching lead routing rule (all conditions in a rule are ANDed).
 * Falls back to the workspace default assignee. Returns null when nothing routes.
 */
export function routeLead(
  session: Session,
  flow: Flow,
  settings: LeadRoutingSettings | undefined,
  score: number
): SessionRouting | null {
  if (!settings) return null;
  const email = String(session.visitor?.email || session.lead?.email || '').trim().toLowerCase();
  const at = new Date().toISOString();
  for (const [index, rule] of (settings.rules || []).entries()) {
    const matches = matchRule(rule, session, flow, score, email);
    if (!matches) continue;
    return {
      at,
      ...(rule.id ? { ruleId: rule.id } : {}),
      ruleName: rule.name || `Rule ${index + 1}`,
      ...(rule.assignee ? { assignee: rule.assignee } : {}),
      ...(rule.email ? { email: rule.email } : {}),
      ...(rule.note ? { note: rule.note } : {}),
      ...(rule.slack ? { notifySlack: true } : {}),
      reason: matches.length ? `Matched ${matches.join(', ')}` : 'Matched any lead',
      score,
      ...(matches.length ? { matches } : {}),
    };
  }
  if (settings.defaultAssignee || settings.defaultEmail) {
    return {
      at,
      ...(settings.defaultAssignee ? { assignee: settings.defaultAssignee } : {}),
      ...(settings.defaultEmail ? { email: settings.defaultEmail } : {}),
      reason: 'Default assignee',
      score,
    };
  }
  return null;
}
