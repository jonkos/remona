import { config } from './config.js';
import { rateLimitHitPostgres } from './store.js';

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

function clientKey(req: any): string {
  const ip =
    req?.ip ||
    req?.socket?.remoteAddress ||
    req?.raw?.socket?.remoteAddress ||
    'unknown';
  return String(ip);
}

/**
 * Fixed-window in-memory rate limiter. Returns true when the request is
 * allowed; otherwise sends a 429 response with Retry-After and returns false.
 */
export async function enforceRateLimit(
  req: any,
  reply: any,
  bucket: string,
  limit: number,
  windowMs = 60_000
): Promise<boolean> {
  const key = `${bucket}:${clientKey(req)}`;
  if (config.rateLimitBackend === 'postgres' && config.databaseUrl) {
    const shared = await rateLimitHitPostgres(key, windowMs, limit);
    if (shared) {
      if (shared.allowed) return true;
      reply
        .code(429)
        .header('Retry-After', String(shared.retryAfter))
        .send({ error: 'Too many requests — please try again shortly.', retryAfter: shared.retryAfter });
      return false;
    }
    // Postgres unavailable: fall back to the per-process limiter below.
  }
  const now = Date.now();
  let entry = buckets.get(key);
  if (!entry || entry.resetAt <= now) {
    entry = { count: 0, resetAt: now + windowMs };
    buckets.set(key, entry);
  }
  entry.count += 1;
  if (entry.count <= limit) return true;
  const retryAfter = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
  reply
    .code(429)
    .header('Retry-After', String(retryAfter))
    .send({ error: 'Too many requests — please try again shortly.', retryAfter });
  return false;
}

export function resetRateLimits() {
  buckets.clear();
}

const cleanup = setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of buckets) {
    if (entry.resetAt <= now) buckets.delete(key);
  }
}, 60_000);
if (typeof cleanup.unref === 'function') cleanup.unref();
