import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from './config.js';
import { getMediaSecret } from './store.js';

function secret(): string {
  return config.mediaSecret || getMediaSecret();
}

/** Sign a /recordings or /videos URL with an expiring HMAC query string. */
export function signMediaUrl(url: string | undefined | null, ttlSeconds = 6 * 3600): string | undefined {
  if (!url) return url || undefined;
  const [pathname, query] = String(url).split('?');
  if (!/^\/(recordings|videos)\//.test(pathname)) return url;
  const exp = Math.floor(Date.now() / 1000) + Math.max(30, ttlSeconds);
  const sig = createHmac('sha256', secret()).update(`${pathname}:${exp}`).digest('hex').slice(0, 32);
  return `${pathname}?exp=${exp}&sig=${sig}${query ? `&${query}` : ''}`;
}

export function verifyMediaRequest(
  pathname: string,
  expRaw: unknown,
  sigRaw: unknown
): boolean {
  const exp = Number(expRaw);
  const sig = String(sigRaw || '');
  if (!Number.isFinite(exp) || !sig || exp < Math.floor(Date.now() / 1000)) return false;
  const expected = createHmac('sha256', secret()).update(`${pathname}:${exp}`).digest('hex').slice(0, 32);
  try {
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    return a.length === b.length && timingSafeEqual(a, b);
  } catch {
    return false;
  }
}
