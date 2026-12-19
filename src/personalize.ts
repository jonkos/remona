import type { DemoPersonalization, Flow } from './types.js';

/** Keep only the supported buyer context fields and cap their length. */
export function cleanPersonalization(input: any = {}): DemoPersonalization | undefined {
  const out: DemoPersonalization = {};
  for (const key of ['uid', 'name', 'email', 'company', 'plan', 'goal'] as const) {
    const value = input?.[key];
    if (typeof value === 'string' && value.trim()) out[key] = value.trim().slice(0, 240);
  }
  return Object.keys(out).length ? out : undefined;
}

/** Merge visitor/source/body fields into one buyer context object. */
export function personalizationFromParts(visitor: any, source: any, extra: any = {}): DemoPersonalization | undefined {
  const src = source || {};
  return cleanPersonalization({
    ...extra,
    uid: extra?.uid || visitor?.id || src.uid,
    name: extra?.name || visitor?.name || src.name,
    email: extra?.email || visitor?.email || src.email,
    company: extra?.company || visitor?.company || src.company,
    plan: extra?.plan || src.plan || src.p_plan || src.pricing,
    goal: extra?.goal || src.goal || src.brief || src.p_goal,
  });
}

/** Replace {placeholders} or prepend a short tailored intro to a line of demo copy. */
export function applyPersonalizationText(text: string, p?: DemoPersonalization): string {
  if (!text || !p) return text || '';
  const values: Record<string, string> = {
    uid: p.uid || '',
    name: p.name || '',
    email: p.email || '',
    company: p.company || '',
    plan: p.plan || '',
    goal: p.goal || '',
  };
  const hasPlaceholder = /\{(?:uid|name|email|company|plan|goal)\}/i.test(text);
  let out = text.replace(/\{(?:uid|name|email|company|plan|goal)\}/gi, (m) => values[m.slice(1, -1).toLowerCase()] || '');
  if (!hasPlaceholder && (p.name || p.company || p.goal)) {
    const intro = [
      p.name ? `Hi ${p.name}.` : 'Hi.',
      p.company ? `I'll tailor this demo for ${p.company}.` : '',
      p.goal ? `We'll focus on ${p.goal}.` : '',
    ]
      .filter(Boolean)
      .join(' ');
    out = out ? `${intro} ${out}` : intro;
  }
  return out.replace(/\s+/g, ' ').trim();
}

/** Return a copy of the demo with personalized opening, headline and CTA. */
export function personalizeFlow(flow: Flow, p?: DemoPersonalization): Flow {
  if (!p) return flow;
  return {
    ...flow,
    opening: applyPersonalizationText(flow.opening, p),
    headline: applyPersonalizationText(flow.headline, p),
    ctaLabel: applyPersonalizationText(flow.ctaLabel, p),
    steps: (flow.steps || []).map((step) =>
      step.say ? { ...step, say: applyPersonalizationText(step.say, p) } : step
    ),
  };
}

/** Apply A/B variant B overrides (opening and CTA) when the experiment is enabled. */
export function variantFlow(flow: Flow, variant?: 'A' | 'B'): Flow {
  if (variant !== 'B' || !flow.ab?.enabled) return flow;
  return {
    ...flow,
    opening: flow.ab.openingB?.trim() || flow.opening,
    ctaLabel: flow.ab.ctaLabelB?.trim() || flow.ctaLabel,
    ctaUrl: flow.ab.ctaUrlB?.trim() || flow.ctaUrl,
  };
}
