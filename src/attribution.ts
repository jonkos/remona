/** Small, shared helpers for clean first-party attribution data (no PII). */

const SOURCE_KEY = /^[a-zA-Z0-9_.-]{1,40}$/;

/** Sanitize utm/custom source params from a request body or URL query. */
export function cleanAttributionSource(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  let count = 0;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= 20) break;
    if (!SOURCE_KEY.test(key)) continue;
    if (typeof value !== 'string' && typeof value !== 'number') continue;
    const text = String(value).trim().slice(0, 200);
    if (!text) continue;
    out[key] = text;
    count += 1;
  }
  return out;
}

/** Sanitize a short path / page field. */
export function cleanAttributionPath(raw: unknown, max = 300): string {
  if (typeof raw !== 'string') return '';
  const text = raw.trim();
  if (!text || !text.startsWith('/') || text.length > max || /[\r\n]/.test(text)) return '';
  return text;
}

/** Store only origin + path of a referrer, never search queries or fragments. */
export function cleanReferrer(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const text = raw.trim().slice(0, 500);
  if (!text) return '';
  try {
    const url = new URL(text);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    return `${url.origin}${url.pathname}`.slice(0, 300);
  } catch {
    return '';
  }
}

/** Human label used by simple source tables. */
export function attributionLabel(source?: Record<string, string>, fallback = 'direct'): string {
  const s = source || {};
  return s.utm_source || s.utm_medium || s.utm_campaign || fallback || 'direct';
}

/** Expand a source record into a readable one-line summary for admin lists. */
export function attributionDetail(source?: Record<string, string>, page?: string, referrer?: string): string {
  const parts: string[] = [];
  const s = source || {};
  for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']) {
    if (s[key]) parts.push(`${key.replace(/^utm_/, '')}=${s[key]}`);
  }
  for (const [key, value] of Object.entries(s)) {
    if (key.startsWith('utm_') || ['ref', 'plan'].includes(key) === false) continue;
    parts.push(`${key}=${value}`);
  }
  if (page) parts.push(page);
  if (referrer) parts.push(`ref: ${referrer}`);
  return parts.join(' · ');
}
