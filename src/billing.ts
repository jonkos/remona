import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from './config.js';
import type { Team } from './types.js';

function formBody(fields: Record<string, string | number | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined && value !== '') params.set(key, String(value));
  }
  return params.toString();
}

async function stripePost(
  path: string,
  fields: Record<string, string | number | undefined>
): Promise<{ ok: boolean; detail?: string; data?: any }> {
  if (!config.stripeSecretKey) return { ok: false, detail: 'Stripe is not configured (set STRIPE_SECRET_KEY)' };
  try {
    const res = await fetch(`${config.stripeApiBase}${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.stripeSecretKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: formBody(fields),
      signal: AbortSignal.timeout(15_000),
    });
    const text = await res.text().catch(() => '');
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!res.ok) {
      return { ok: false, detail: data?.error?.message || text.slice(0, 300) || `Stripe HTTP ${res.status}` };
    }
    return { ok: true, data };
  } catch (err) {
    return { ok: false, detail: (err as Error).message || String(err) };
  }
}

async function stripeGet(path: string): Promise<{ ok: boolean; detail?: string; data?: any }> {
  if (!config.stripeSecretKey) return { ok: false, detail: 'Stripe is not configured (set STRIPE_SECRET_KEY)' };
  try {
    const res = await fetch(`${config.stripeApiBase}${path}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${config.stripeSecretKey}` },
      signal: AbortSignal.timeout(15_000),
    });
    const text = await res.text().catch(() => '');
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!res.ok) {
      return { ok: false, detail: data?.error?.message || text.slice(0, 300) || `Stripe HTTP ${res.status}` };
    }
    return { ok: true, data };
  } catch (err) {
    return { ok: false, detail: (err as Error).message || String(err) };
  }
}

export function stripeConfigured(): boolean {
  return Boolean(config.stripeSecretKey && config.stripePriceId);
}

export function stripeMeteringConfigured(): boolean {
  return Boolean(!config.offline && config.stripeSecretKey && config.stripeMeterEventName);
}

export function stripeTokenMeteringConfigured(): boolean {
  return Boolean(!config.offline && config.stripeSecretKey && config.stripeTokenMeterEventName);
}

export function stripeSeatSyncConfigured(): boolean {
  return Boolean(!config.offline && config.stripeSeatSyncEnabled && config.stripeSecretKey);
}

/** Resolve the first subscription item id (and its current quantity) for seat quantity updates. */
export async function getStripeSubscriptionItem(
  subscriptionId: string
): Promise<{ ok: boolean; itemId?: string; quantity?: number; detail?: string }> {
  if (!stripeSeatSyncConfigured()) {
    return { ok: false, detail: 'Stripe seat sync is not configured (set STRIPE_SECRET_KEY or disable REMONA_SEAT_SYNC).' };
  }
  if (!subscriptionId) return { ok: false, detail: 'No Stripe subscription id.' };
  const result = await stripeGet(`/v1/subscriptions/${encodeURIComponent(subscriptionId)}`);
  if (!result.ok) return { ok: false, detail: result.detail || 'Stripe subscription lookup failed' };
  const item = result.data?.items?.data?.[0];
  if (!item?.id) return { ok: false, detail: 'Stripe subscription has no item to update.' };
  return { ok: true, itemId: String(item.id), quantity: Number(item.quantity || 0) };
}

/** Set the Stripe subscription item quantity to the active seat count. */
export async function updateStripeSubscriptionSeats(
  subscriptionId: string,
  itemId: string,
  seats: number
): Promise<{ ok: boolean; detail?: string }> {
  if (!stripeSeatSyncConfigured()) {
    return { ok: false, detail: 'Stripe seat sync is not configured (set STRIPE_SECRET_KEY or disable REMONA_SEAT_SYNC).' };
  }
  if (!subscriptionId || !itemId) return { ok: false, detail: 'Stripe subscription item is missing.' };
  const quantity = Math.max(0, Math.round(Number(seats) || 0));
  const result = await stripePost(`/v1/subscriptions/${encodeURIComponent(subscriptionId)}`, {
    'items[0][id]': itemId,
    'items[0][quantity]': quantity,
    proration_behavior: 'create_prorations',
  });
  if (!result.ok) return { ok: false, detail: result.detail || 'Stripe subscription update failed' };
  return { ok: true };
}

/**
 * Report a delta of billable demo minutes as a Stripe meter event.
 * `identifier` makes retries idempotent on Stripe's side.
 */
export async function reportStripeMeterEvent(
  customerId: string,
  minutes: number,
  identifier: string
): Promise<{ ok: boolean; detail?: string; id?: string }> {
  if (!stripeMeteringConfigured()) {
    return { ok: false, detail: 'Stripe metering is not configured (set STRIPE_SECRET_KEY and STRIPE_METER_EVENT_NAME).' };
  }
  if (!customerId) return { ok: false, detail: 'No Stripe customer id.' };
  if (!Number.isFinite(minutes) || minutes <= 0) return { ok: false, detail: 'Meter value must be greater than zero.' };
  const result = await stripePost('/v1/billing/meter_events', {
    event_name: config.stripeMeterEventName,
    'payload[stripe_customer_id]': customerId,
    'payload[value]': Math.round(minutes * 100) / 100,
    identifier,
    timestamp: Math.floor(Date.now() / 1000),
  });
  if (!result.ok) return { ok: false, detail: result.detail || 'Stripe meter event failed' };
  return { ok: true, id: String(result.data?.id || '') };
}

/**
 * Report a delta of LLM tokens as a Stripe meter event, independently from demo minutes.
 * `identifier` makes retries idempotent on Stripe's side.
 */
export async function reportStripeTokenMeterEvent(
  customerId: string,
  tokens: number,
  identifier: string
): Promise<{ ok: boolean; detail?: string; id?: string }> {
  if (!stripeTokenMeteringConfigured()) {
    return {
      ok: false,
      detail: 'Stripe token metering is not configured (set STRIPE_SECRET_KEY and STRIPE_TOKEN_METER_EVENT_NAME).',
    };
  }
  if (!customerId) return { ok: false, detail: 'No Stripe customer id.' };
  if (!Number.isFinite(tokens) || tokens <= 0) return { ok: false, detail: 'Meter value must be greater than zero.' };
  const result = await stripePost('/v1/billing/meter_events', {
    event_name: config.stripeTokenMeterEventName,
    'payload[stripe_customer_id]': customerId,
    'payload[value]': Math.round(tokens),
    identifier,
    timestamp: Math.floor(Date.now() / 1000),
  });
  if (!result.ok) return { ok: false, detail: result.detail || 'Stripe token meter event failed' };
  return { ok: true, id: String(result.data?.id || '') };
}

export async function createCheckoutSession(
  team: Team,
  email: string | undefined,
  baseUrl: string
): Promise<{ ok: boolean; url?: string; id?: string; detail?: string }> {
  if (!stripeConfigured()) {
    return { ok: false, detail: 'Stripe is not configured (set STRIPE_SECRET_KEY and STRIPE_PRICE_ID)' };
  }
  const result = await stripePost('/v1/checkout/sessions', {
    mode: 'subscription',
    'line_items[0][price]': config.stripePriceId,
    'line_items[0][quantity]': 1,
    success_url: `${baseUrl}/admin?billing=success`,
    cancel_url: `${baseUrl}/admin?billing=cancel`,
    client_reference_id: team.id,
    customer_email: team.billingEmail || email || undefined,
    'metadata[teamId]': team.id,
    allow_promotion_codes: 'true',
  });
  if (!result.ok) return { ok: false, detail: result.detail };
  if (!result.data?.url) return { ok: false, detail: 'Stripe returned no checkout URL' };
  return { ok: true, url: String(result.data.url), id: String(result.data.id || '') };
}

export async function createPortalSession(
  team: Team,
  baseUrl: string
): Promise<{ ok: boolean; url?: string; detail?: string }> {
  if (!config.stripeSecretKey) return { ok: false, detail: 'Stripe is not configured (set STRIPE_SECRET_KEY)' };
  if (!team.stripeCustomerId) return { ok: false, detail: 'No Stripe customer yet — start a subscription first' };
  const result = await stripePost('/v1/billing_portal/sessions', {
    customer: team.stripeCustomerId,
    return_url: `${baseUrl}/admin?billing=portal`,
  });
  if (!result.ok) return { ok: false, detail: result.detail };
  if (!result.data?.url) return { ok: false, detail: 'Stripe returned no portal URL' };
  return { ok: true, url: String(result.data.url) };
}

/** Verify a Stripe-style `t=...,v1=...` signature over the JSON body string. */
export function verifyStripeSignature(rawBody: string, signatureHeader: string, secret: string): boolean {
  if (!secret) return true;
  const parts = String(signatureHeader || '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  let timestamp = '';
  const signatures: string[] = [];
  for (const part of parts) {
    const [k, v] = part.split('=');
    if (k === 't') timestamp = v || '';
    if (k === 'v1' && v) signatures.push(v);
  }
  if (!timestamp || !signatures.length) return false;
  const expected = createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex');
  const want = Buffer.from(expected, 'utf8');
  return signatures.some((sig) => {
    try {
      const got = Buffer.from(sig, 'utf8');
      return got.length === want.length && timingSafeEqual(got, want);
    } catch {
      return false;
    }
  });
}

/** List recent Stripe invoices for a workspace's Stripe customer. */
export async function listStripeInvoices(
  team: Team,
  limit = 10
): Promise<{
  ok: boolean;
  configured: boolean;
  customerConfigured: boolean;
  invoices: Array<{
    id: string;
    number: string | null;
    status: string | null;
    amountDue: number;
    amountPaid: number;
    currency: string;
    created: string | null;
    periodStart: string | null;
    periodEnd: string | null;
    hostedInvoiceUrl: string | null;
    invoicePdf: string | null;
  }>;
  detail?: string;
}> {
  if (!config.stripeSecretKey) {
    return { ok: false, configured: false, customerConfigured: Boolean(team.stripeCustomerId), invoices: [], detail: 'Stripe is not configured (set STRIPE_SECRET_KEY)' };
  }
  if (!team.stripeCustomerId) {
    return { ok: false, configured: true, customerConfigured: false, invoices: [], detail: 'No Stripe customer yet — start a subscription first.' };
  }
  const result = await stripeGet(`/v1/invoices?customer=${encodeURIComponent(team.stripeCustomerId)}&limit=${Math.max(1, Math.min(100, limit))}`);
  if (!result.ok) {
    return { ok: false, configured: true, customerConfigured: true, invoices: [], detail: result.detail || 'Stripe invoice lookup failed' };
  }
  const rows = Array.isArray(result.data?.data) ? result.data.data : [];
  const timestamp = (value: unknown): string | null =>
    typeof value === 'number' && Number.isFinite(value) ? new Date(value * 1000).toISOString() : null;
  return {
    ok: true,
    configured: true,
    customerConfigured: true,
    invoices: rows.map((invoice: any) => ({
      id: String(invoice.id || ''),
      number: invoice.number ? String(invoice.number) : null,
      status: invoice.status ? String(invoice.status) : null,
      amountDue: Number(invoice.amount_due || 0),
      amountPaid: Number(invoice.amount_paid || 0),
      currency: String(invoice.currency || 'usd').toUpperCase(),
      created: timestamp(invoice.created),
      periodStart: timestamp(invoice.period_start),
      periodEnd: timestamp(invoice.period_end),
      hostedInvoiceUrl: invoice.hosted_invoice_url ? String(invoice.hosted_invoice_url) : null,
      invoicePdf: invoice.invoice_pdf ? String(invoice.invoice_pdf) : null,
    })),
  };
}
