import { config } from './config.js';
import type { CrmDelivery } from './types.js';

export function slackConfigured(): boolean {
  return Boolean(config.slackWebhookUrl);
}

/** Post a Block Kit message to a Slack incoming webhook. */
export async function postSlack(
  text: string,
  blocks?: Array<Record<string, unknown>>,
  webhookUrl: string = config.slackWebhookUrl
): Promise<CrmDelivery> {
  const at = new Date().toISOString();
  if (!webhookUrl) {
    return { provider: 'slack', ok: false, at, detail: 'Slack is not configured (set SLACK_WEBHOOK_URL)' };
  }
  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, ...(blocks ? { blocks } : {}) }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      return { provider: 'slack', ok: false, at, detail: `HTTP ${res.status}: ${body.slice(0, 200)}` };
    }
    return { provider: 'slack', ok: true, at, detail: `HTTP ${res.status}` };
  } catch (err) {
    return { provider: 'slack', ok: false, at, detail: (err as Error).message || String(err) };
  }
}
