import { createHmac, timingSafeEqual } from 'node:crypto';
import type { ShareLink } from './types.js';

function signature(secret: string, code: string, exp: string): string {
  return createHmac('sha256', secret).update(`remona-share-link:${code}:${exp}`).digest('base64url');
}

/** Build a signed, expiring /l/<code> URL. */
export function signedShareLinkUrl(secret: string, baseUrl: string, code: string, expiresAt?: string): string {
  const base = baseUrl.replace(/\/$/, '');
  const url = new URL(`${base}/l/${encodeURIComponent(code)}`);
  // exp=0 means the link has no time expiry but still carries an HMAC signature.
  const exp = expiresAt ? String(Math.floor(new Date(expiresAt).getTime() / 1000)) : '0';
  url.searchParams.set('exp', exp);
  url.searchParams.set('sig', signature(secret, code, exp));
  return url.toString();
}

/** Verify a signed /l/<code> URL's exp/sig query parameters. */
export function verifyShareLinkSignature(
  secret: string,
  code: string,
  expRaw: unknown,
  sigRaw: unknown
): { ok: boolean; expired: boolean; exp?: number } {
  const exp = Number(expRaw);
  if (!Number.isFinite(exp) || exp < 0 || !sigRaw) return { ok: false, expired: false };
  const expected = Buffer.from(signature(secret, code, String(Math.trunc(exp))));
  const actual = Buffer.from(String(sigRaw));
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return { ok: false, expired: false };
  return { ok: true, expired: exp > 0 && Date.now() / 1000 > exp, exp };
}

export function linkExpired(link: ShareLink, now = Date.now()): boolean {
  return Boolean(link.expiresAt && now > new Date(link.expiresAt).getTime());
}
