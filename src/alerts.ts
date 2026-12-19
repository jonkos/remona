import { config } from './config.js';

export type ErrorAlertInput = {
  method?: string;
  url?: string;
  status?: number;
  message: string;
  requestId?: string;
  durationMs?: number;
};

let sent = 0;
let failed = 0;
let lastSentAt = '';
let lastError = '';
let lastGlobalAt = 0;
const recent = new Map<string, number>();

function alertKey(input: ErrorAlertInput): string {
  return `${String(input.method || '')}:${String(input.url || '')}:${Number(input.status) || 500}:${String(input.message || '').slice(0, 120)}`;
}

/** Best-effort webhook notification for server errors; never throws or blocks the request. */
export async function notifyErrorAlert(input: ErrorAlertInput): Promise<void> {
  if (!config.alertWebhookUrl || config.offline) return;
  const now = Date.now();
  if (lastGlobalAt && now - lastGlobalAt < config.alertMinIntervalMs) return;
  const key = alertKey(input);
  const previous = recent.get(key) || 0;
  if (previous && now - previous < config.alertMinIntervalMs * 5) return;
  lastGlobalAt = now;
  recent.set(key, now);
  if (recent.size > 500) {
    for (const [k, at] of recent) {
      if (now - at > config.alertMinIntervalMs * 5) recent.delete(k);
    }
  }
  const message = `Remona ${Number(input.status) || 500} ${String(input.method || '')} ${String(input.url || '')}: ${String(input.message || 'Unknown error')}`.slice(0, 500);
  let isNtfy = false;
  try {
    isNtfy = /(^|\.)ntfy\.sh$/i.test(new URL(config.alertWebhookUrl).hostname);
  } catch {
    /* invalid URL will be reported by fetch */
  }
  try {
    const res = await fetch(config.alertWebhookUrl, {
      method: 'POST',
      headers: isNtfy
        ? { Title: 'Remona server error', Priority: 'high', Tags: 'warning' }
        : { 'Content-Type': 'application/json' },
      body: isNtfy
        ? message
        : JSON.stringify({
            event: 'remona.error',
            text: message,
            method: String(input.method || ''),
            url: String(input.url || ''),
            status: Number(input.status) || 500,
            message: String(input.message || 'Unknown error').slice(0, 1000),
            requestId: input.requestId || null,
            durationMs: input.durationMs ?? null,
            at: new Date().toISOString(),
          }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    sent += 1;
    lastSentAt = new Date().toISOString();
    lastError = '';
  } catch (err) {
    failed += 1;
    lastError = ((err as Error)?.message || String(err)).slice(0, 300);
  }
}

export function alertStats() {
  return {
    configured: Boolean(config.alertWebhookUrl) && !config.offline,
    minIntervalMs: config.alertMinIntervalMs,
    sent,
    failed,
    lastSentAt: lastSentAt || null,
    lastError: lastError || null,
  };
}
