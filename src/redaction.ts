import type { RedactionEntityType } from './types.js';

export const REDACTION_ENTITIES: RedactionEntityType[] = ['email', 'phone', 'credit_card', 'ssn', 'ip', 'iban'];

export const REDACTION_LABELS: Record<RedactionEntityType, string> = {
  email: '[REDACTED_EMAIL]',
  phone: '[REDACTED_PHONE]',
  credit_card: '[REDACTED_CREDIT_CARD]',
  ssn: '[REDACTED_SSN]',
  ip: '[REDACTED_IP]',
  iban: '[REDACTED_IBAN]',
};

export const DEFAULT_RECORDING_CONSENT_TEXT =
  'I consent to this demo session being recorded (screen and voice) and the conversation being saved as text so the team can follow up.';
export const DEFAULT_RECORDING_CONSENT_VERSION = 'v1';

export function normalizeRedactionEntities(value: unknown): RedactionEntityType[] {
  const list = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[,\s]+/) : [];
  const selected = [...new Set(list.map((item) => String(item || '').trim().toLowerCase()))].filter((item): item is RedactionEntityType =>
    (REDACTION_ENTITIES as string[]).includes(item)
  );
  return selected.length ? selected : [...REDACTION_ENTITIES];
}

function luhnValid(digits: string): boolean {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = Number(digits[i]);
    if (double) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    double = !double;
  }
  return digits.length >= 13 && sum % 10 === 0;
}

function validIpv4(value: string): boolean {
  const parts = value.split('.');
  if (parts.length !== 4) return false;
  return parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) >= 0 && Number(part) <= 255);
}

type Pattern = {
  entity: RedactionEntityType;
  regex: RegExp;
  validate?: (match: string) => boolean;
};

function patterns(): Pattern[] {
  return [
    { entity: 'email', regex: /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi },
    { entity: 'iban', regex: /\b[A-Z]{2}\d{2}[A-Z0-9]{10,30}\b/gi },
    { entity: 'ssn', regex: /\b\d{3}-\d{2}-\d{4}\b/g },
    { entity: 'ip', regex: /\b(?:\d{1,3}\.){3}\d{1,3}\b/g, validate: validIpv4 },
    {
      entity: 'credit_card',
      regex: /\b(?:\d[ -]*?){13,19}\b/g,
      validate: (match) => luhnValid(match.replace(/\D/g, '')),
    },
    {
      entity: 'phone',
      // International or local phone formats with separators; avoids matching bare years/IDs.
      regex: /(?<![\w-])(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)|\d{2,4})[\s.-]\d{3,4}[\s.-]\d{3,4}(?![\w-])/g,
      validate: (match) => {
        const digits = match.replace(/\D/g, '');
        return digits.length >= 8 && digits.length <= 15;
      },
    },
  ];
}

export type RedactionResult = {
  text: string;
  counts: Record<string, number>;
  total: number;
};

/** Redact deterministic PII entities from a text value. */
export function redactText(text: string, entities?: unknown): RedactionResult {
  const input = String(text ?? '');
  const selected = normalizeRedactionEntities(entities);
  const counts: Record<string, number> = {};
  let out = input;
  for (const pattern of patterns()) {
    if (!selected.includes(pattern.entity)) continue;
    out = out.replace(pattern.regex, (match) => {
      if (pattern.validate && !pattern.validate(match)) return match;
      counts[pattern.entity] = (counts[pattern.entity] || 0) + 1;
      return REDACTION_LABELS[pattern.entity];
    });
  }
  const total = Object.values(counts).reduce((sum, n) => sum + n, 0);
  return { text: out, counts, total };
}

/** Merge redaction counters from multiple runs. */
export function mergeRedactionCounts(target: Record<string, number>, add: Record<string, number>) {
  for (const [key, value] of Object.entries(add)) target[key] = (target[key] || 0) + value;
  return target;
}

/**
 * Self-contained browser init script. It blurs text nodes and inputs that match
 * PII patterns so screencast/screenshot recordings mask them visually while the
 * live page keeps working normally. Runs on every document and observes SPA changes.
 */
export function piiRedactionInit(entities: string[]) {
  type Item = { entity: string; re: RegExp; validate?: (m: string) => boolean };
  const w = window as any;
  if (w.__remonaPiiRedaction) return;
  w.__remonaPiiRedaction = true;
  const selected: string[] = Array.isArray(entities) && entities.length ? entities : ['email', 'phone', 'credit_card', 'ssn', 'ip', 'iban'];
  const luhn = (digits: string): boolean => {
    let sum = 0;
    let dbl = false;
    for (let i = digits.length - 1; i >= 0; i--) {
      let n = Number(digits[i]);
      if (dbl) {
        n *= 2;
        if (n > 9) n -= 9;
      }
      sum += n;
      dbl = !dbl;
    }
    return digits.length >= 13 && sum % 10 === 0;
  };
  const ipOk = (v: string): boolean => {
    const p = v.split('.');
    return p.length === 4 && p.every((x) => /^\d{1,3}$/.test(x) && Number(x) <= 255);
  };
  const items: Item[] = [
    { entity: 'email', re: /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi },
    { entity: 'iban', re: /\b[A-Z]{2}\d{2}[A-Z0-9]{10,30}\b/gi },
    { entity: 'ssn', re: /\b\d{3}-\d{2}-\d{4}\b/g },
    { entity: 'ip', re: /\b(?:\d{1,3}\.){3}\d{1,3}\b/g, validate: ipOk },
    { entity: 'credit_card', re: /\b(?:\d[ -]*?){13,19}\b/g, validate: (m: string) => luhn(m.replace(/\D/g, '')) },
    {
      entity: 'phone',
      re: /(?<![\w-])(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)|\d{2,4})[\s.-]\d{3,4}[\s.-]\d{3,4}(?![\w-])/g,
      validate: (m: string) => {
        const d = m.replace(/\D/g, '');
        return d.length >= 8 && d.length <= 15;
      },
    },
  ].filter((item) => selected.includes(item.entity));
  if (!items.length) return;

  const style = document.createElement('style');
  style.id = 'remona-pii-redaction-style';
  style.textContent = '[data-remona-pii="blur"]{filter:blur(6px)!important;user-select:none!important}';
  const ensureStyle = () => {
    if (!document.getElementById('remona-pii-redaction-style')) (document.head || document.documentElement).appendChild(style);
  };
  const hasPii = (text: string): boolean => {
    for (const item of items) {
      item.re.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = item.re.exec(text))) {
        if (!item.validate || item.validate(m[0])) return true;
        if (m[0].length === 0) break;
      }
    }
    return false;
  };
  const redactNode = (node: Text) => {
    if (!node.nodeValue || !conversationSafe(node)) return;
    if (!hasPii(node.nodeValue)) return;
    const parent = node.parentElement;
    if (!parent || parent.closest('[data-remona-pii]')) return;
    const span = document.createElement('span');
    span.setAttribute('data-remona-pii', 'blur');
    span.textContent = node.nodeValue;
    node.parentNode?.replaceChild(span, node);
  };
  const conversationSafe = (node: Node): boolean => {
    const el = node.parentElement;
    if (!el) return false;
    if (el.closest('script, style, noscript, textarea, [data-remona-pii]')) return false;
    return true;
  };
  const processInputs = () => {
    const inputs = Array.from(document.querySelectorAll('input, [contenteditable="true"]')) as HTMLElement[];
    for (const el of inputs) {
      const input = el as HTMLInputElement;
      const type = String(input.type || '').toLowerCase();
      const value = String(input.value || input.textContent || '');
      if (type === 'password' || type === 'email' || type === 'tel' || hasPii(value)) {
        if (!el.hasAttribute('data-remona-pii')) el.setAttribute('data-remona-pii', 'blur');
      }
    }
  };
  const run = () => {
    ensureStyle();
    const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    let n: Node | null;
    while ((n = walker.nextNode())) nodes.push(n as Text);
    for (const node of nodes) redactNode(node);
    processInputs();
  };
  let scheduled = false;
  const schedule = () => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      run();
    });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', schedule, { once: true });
  else schedule();
  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
}
