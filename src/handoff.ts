import { config } from './config.js';
import { chat, llmConfigured } from './llm.js';
import { sessionIntelligence } from './intelligence.js';
import { postSlack } from './slack.js';
import type {
  CrmDelivery,
  Flow,
  HandoffBrief,
  HandoffSettings,
  HandoffSlot,
  HandoffSuggestedReply,
  Session,
} from './types.js';

function validTimezone(value: string): string {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format(new Date());
    return value;
  } catch {
    return 'UTC';
  }
}

function slotLabel(start: Date, timezone: string): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZoneName: 'short',
    }).format(start);
  } catch {
    return start.toISOString();
  }
}

/** Next few weekday slots (10:00 and 15:00 UTC) labelled in the workspace timezone. */
export function nextHandoffSlots(timezoneInput = 'UTC', count = 4): HandoffSlot[] {
  const timezone = validTimezone(String(timezoneInput || 'UTC'));
  const slots: HandoffSlot[] = [];
  const now = Date.now();
  const cursor = new Date();
  cursor.setUTCHours(0, 0, 0, 0);
  for (let day = 1; day <= 21 && slots.length < count; day++) {
    const date = new Date(cursor.getTime() + day * 86_400_000);
    const weekday = date.getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    for (const hour of [10, 15]) {
      const startDate = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), hour, 0, 0));
      if (startDate.getTime() <= now + 30 * 60_000) continue;
      const endDate = new Date(startDate.getTime() + 30 * 60_000);
      slots.push({
        start: startDate.toISOString(),
        end: endDate.toISOString(),
        label: slotLabel(startDate, timezone),
        timezone,
      });
      if (slots.length >= count) break;
    }
  }
  return slots;
}

function visitorContext(session: Session) {
  const p = session.personalization || {};
  return {
    ...(session.visitor?.name || session.lead?.name || p.name ? { name: session.visitor?.name || session.lead?.name || p.name } : {}),
    ...(session.visitor?.email || session.lead?.email || p.email ? { email: session.visitor?.email || session.lead?.email || p.email } : {}),
    ...(session.visitor?.company || p.company ? { company: session.visitor?.company || p.company } : {}),
    ...(p.plan ? { plan: p.plan } : {}),
    ...(p.goal ? { goal: p.goal } : {}),
  };
}

function transcriptExcerpt(session: Session) {
  return session.transcript
    .filter((entry) => entry.role !== 'system')
    .map((entry) => ({
      role: entry.role,
      text: String(entry.text || '').replace(/\s+/g, ' ').trim().slice(0, 600),
      ...(entry.at ? { at: entry.at } : {}),
    }))
    .filter((entry) => entry.text)
    .slice(-30);
}

function keyQuestionsFrom(session: Session): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of [...session.transcript].reverse()) {
    if (entry.role !== 'user') continue;
    const text = String(entry.text || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    if (!text || seen.has(text)) continue;
    seen.add(text);
    out.push(text);
    if (out.length >= 6) break;
  }
  return out;
}

function linksFor(flow: Flow, settings: HandoffSettings, baseUrl: string) {
  const base = baseUrl.replace(/\/$/, '');
  const meetingHost = `${base}/meet/${encodeURIComponent(flow.slug || flow.token)}`;
  return {
    meetingHost,
    bookingUrl: settings.bookingUrl || meetingHost,
    meetingUrl: settings.meetingUrl || meetingHost,
  };
}

function fallbackBrief(
  session: Session,
  flow: Flow,
  settings: HandoffSettings,
  baseUrl: string
): HandoffBrief {
  const visitor = visitorContext(session);
  const intelligence = sessionIntelligence(session);
  const keyQuestions = keyQuestionsFrom(session);
  const slots = nextHandoffSlots(settings.timezone || 'UTC', 4);
  const links = linksFor(flow, settings, baseUrl);
  const firstName = (visitor.name || '').trim().split(/\s+/)[0] || 'there';
  const product = flow.product || flow.name;
  const owner = settings.ownerName || 'the team';
  const companyPhrase = visitor.company ? ` for ${visitor.company}` : '';
  const duration = session.durationSeconds
    ? `${Math.max(1, Math.round(session.durationSeconds / 60))} minutes`
    : 'a short demo';
  const summaryParts = [
    `${visitor.name || 'A visitor'}${visitor.company ? ` from ${visitor.company}` : ''} asked to speak with a person after ${duration}.`,
    visitor.plan ? `Plan or interest: ${visitor.plan}.` : '',
    visitor.goal ? `Goal: ${visitor.goal}.` : '',
    keyQuestions[0] ? `Latest question: ${keyQuestions[0]}` : '',
    session.summary || '',
    `Lead intelligence: ${intelligence.intent} (${intelligence.score}/100).`,
  ].filter(Boolean);
  const suggestedReplies: HandoffSuggestedReply[] = [
    {
      label: 'Open with context',
      text: `Hi ${firstName}, I'm ${owner} from ${product}. I saw you just walked through ${flow.name}${companyPhrase}. I have the context from your demo and can pick up right where you left off.`,
    },
    {
      label: 'Answer the open question',
      text: keyQuestions[0]
        ? `Thanks for the question about "${keyQuestions[0]}". I can show you exactly how ${product} handles that on a short call, without repeating what you already saw.`
        : `I can show you the most relevant part of ${product}${companyPhrase} on a short call, without repeating what you already saw.`,
    },
    {
      label: 'Offer a time',
      text: `${slots[0] && slots[1] ? `I have ${slots[0].label} or ${slots[1].label} open.` : 'I am happy to find a time that works.'}${
        links.bookingUrl ? ` You can also pick a time here: ${links.bookingUrl}` : ''
      } Which works best for you?`,
    },
  ];
  return {
    generatedAt: new Date().toISOString(),
    source: 'rules',
    summary: summaryParts.join(' ').replace(/\s+/g, ' ').trim().slice(0, 1400),
    nextStep: `Assign this conversation now and confirm one of the suggested times${links.bookingUrl ? ' or the booking link' : ''}.`,
    intent: intelligence.intent,
    score: intelligence.score,
    signals: intelligence.signals,
    visitor,
    keyQuestions,
    suggestedReplies,
    slots,
    bookingUrl: links.bookingUrl,
    meetingUrl: links.meetingUrl,
    transcript: transcriptExcerpt(session),
  };
}

function parseJsonObject(raw: string): Record<string, any> | null {
  const text = String(raw || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

async function llmBrief(
  session: Session,
  flow: Flow,
  settings: HandoffSettings,
  baseUrl: string,
  fallback: HandoffBrief
): Promise<HandoffBrief | null> {
  if (!llmConfigured()) return null;
  try {
    const response = await chat(
      [
        {
          role: 'system',
          content:
            'You are a warm handoff copilot for sales engineers. Use only facts in the supplied demo session; never invent pricing, commitments or product claims. ' +
            'Return strict JSON: {"summary":"2-4 sentence brief for the account executive","nextStep":"one concrete next action",' +
            '"keyQuestions":["visitor question"],"suggestedReplies":[{"label":"short label","text":"ready-to-send reply"}]}. ' +
            'Provide 3 suggested replies: open with context, answer the main open question, offer a time. Keep each reply under 450 characters.',
        },
        {
          role: 'user',
          content: JSON.stringify({
            demo: {
              name: flow.name,
              product: flow.product,
              audience: flow.audience,
              goal: flow.goal,
              presenter: flow.presenter,
            },
            visitor: fallback.visitor,
            intelligence: {
              intent: fallback.intent,
              score: fallback.score,
              signals: fallback.signals,
              nextAction: fallback.nextStep,
            },
            owner: settings.ownerName || '',
            bookingUrl: fallback.bookingUrl,
            suggestedTimes: fallback.slots.map((slot) => slot.label),
            transcript: fallback.transcript,
            sessionSummary: session.summary || '',
          }),
        },
      ],
      { teamId: session.teamId, source: 'handoff_brief' }
    );
    const parsed = parseJsonObject(response);
    if (!parsed) return null;
    const summary = typeof parsed.summary === 'string' && parsed.summary.trim() ? parsed.summary.trim().slice(0, 1400) : fallback.summary;
    const nextStep = typeof parsed.nextStep === 'string' && parsed.nextStep.trim() ? parsed.nextStep.trim().slice(0, 400) : fallback.nextStep;
    const keyQuestions = Array.isArray(parsed.keyQuestions)
      ? parsed.keyQuestions.map((q: unknown) => String(q || '').replace(/\s+/g, ' ').trim().slice(0, 300)).filter(Boolean).slice(0, 8)
      : fallback.keyQuestions;
    const suggestedReplies = Array.isArray(parsed.suggestedReplies)
      ? parsed.suggestedReplies
          .map((reply: any) => ({
            label: String(reply?.label || 'Suggested reply').trim().slice(0, 80) || 'Suggested reply',
            text: String(reply?.text || '').replace(/\s+/g, ' ').trim().slice(0, 700),
          }))
          .filter((reply: HandoffSuggestedReply) => Boolean(reply.text))
          .slice(0, 6)
      : [];
    return {
      ...fallback,
      generatedAt: new Date().toISOString(),
      source: 'llm',
      summary,
      nextStep,
      keyQuestions: keyQuestions.length ? keyQuestions : fallback.keyQuestions,
      suggestedReplies: suggestedReplies.length ? suggestedReplies : fallback.suggestedReplies,
    };
  } catch {
    return null;
  }
}

/** Build the AE brief, suggested replies, slots and links; LLM-enhanced when configured. */
export async function buildHandoffBrief(
  session: Session,
  flow: Flow,
  settings: HandoffSettings | undefined,
  opts: { baseUrl: string; llm?: boolean }
): Promise<HandoffBrief> {
  const safeSettings = settings || {};
  const fallback = fallbackBrief(session, flow, safeSettings, opts.baseUrl);
  if (opts.llm === false) return fallback;
  const enhanced = await llmBrief(session, flow, safeSettings, opts.baseUrl, fallback);
  return enhanced || fallback;
}

export function handoffDestinations(settings: HandoffSettings | undefined) {
  const safe = settings || {};
  const slack = Boolean(safe.slackWebhookUrl || config.slackWebhookUrl);
  const teams = Boolean(safe.teamsWebhookUrl);
  const webhook = Boolean(safe.webhookUrl);
  return { slack, teams, webhook, any: slack || teams || webhook };
}

async function postHandoffWebhook(url: string, payload: unknown, provider: 'teams' | 'webhook'): Promise<CrmDelivery> {
  const at = new Date().toISOString();
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      return { provider, ok: false, at, detail: `HTTP ${res.status}: ${body.slice(0, 200)}`.slice(0, 400) };
    }
    return { provider, ok: true, at, detail: `HTTP ${res.status}` };
  } catch (err) {
    return { provider, ok: false, at, detail: ((err as Error).message || String(err)).slice(0, 400) };
  }
}

function transcriptText(brief: HandoffBrief, limit = 12): string {
  return brief.transcript
    .slice(-limit)
    .map((line) => `${line.role === 'user' ? 'Visitor' : 'Agent'}: ${line.text}`)
    .join('\n')
    .slice(-2600);
}

function repliesText(brief: HandoffBrief): string {
  return brief.suggestedReplies
    .map((reply, index) => `${index + 1}. *${reply.label}* — ${reply.text}`)
    .join('\n')
    .slice(0, 2200);
}

/** Send the handoff brief to the configured Slack, Teams and/or generic webhook destinations. */
export async function deliverHandoff(
  session: Session,
  flow: Flow,
  brief: HandoffBrief,
  settings: HandoffSettings | undefined,
  opts: { baseUrl: string; demoUrl?: string; meetingHostUrl?: string }
): Promise<CrmDelivery[]> {
  const safe = settings || {};
  if (safe.enabled === false) return [];
  const deliveries: CrmDelivery[] = [];
  const name = brief.visitor.name || 'Visitor';
  const email = brief.visitor.email || 'no email';
  const company = brief.visitor.company ? ` · ${brief.visitor.company}` : '';
  const owner = safe.ownerName ? ` for ${safe.ownerName}` : '';
  const title = `Warm handoff${owner} — ${flow.name}: ${name}`;
  const excerpt = transcriptText(brief);

  const slackUrl = safe.slackWebhookUrl || config.slackWebhookUrl;
  if (slackUrl) {
    if (config.offline) {
      deliveries.push({ provider: 'slack', ok: false, at: new Date().toISOString(), detail: 'Offline mode blocks outbound Slack handoff notifications.' });
    } else {
      const blocks: Array<Record<string, unknown>> = [
        {
          type: 'section',
          text: {
            type: 'mrkdwn',
            text: `*Warm handoff requested — ${flow.name}*\n*${name}* · ${email}${company}\n${brief.intent ? `Intent: ${brief.intent} (${brief.score ?? 0}/100)` : ''}`,
          },
        },
        {
          type: 'section',
          text: { type: 'mrkdwn', text: `*AI brief*\n${brief.summary}\n*Next step:* ${brief.nextStep}` },
        },
        ...(brief.keyQuestions.length
          ? [{ type: 'section', text: { type: 'mrkdwn', text: `*Open questions*\n${brief.keyQuestions.map((q) => `• ${q}`).join('\n')}`.slice(0, 3000) } }]
          : []),
        { type: 'section', text: { type: 'mrkdwn', text: `*Suggested replies*\n${repliesText(brief)}`.slice(0, 3000) } },
        {
          type: 'section',
          text: {
            type: 'mrkdwn',
            text: `*Suggested times*\n${brief.slots.map((slot) => `• ${slot.label}`).join('\n') || '—'}\n*Booking:* ${brief.bookingUrl || '—'}\n*Meeting link:* ${brief.meetingUrl || '—'}`.slice(0, 3000),
          },
        },
        ...(excerpt
          ? [{ type: 'section', text: { type: 'mrkdwn', text: `*Transcript excerpt*\n\`\`\`${excerpt}\`\`\``.slice(0, 3000) } }]
          : []),
        ...(brief.bookingUrl
          ? [
              {
                type: 'actions',
                elements: [
                  {
                    type: 'button',
                    text: { type: 'plain_text', text: 'Open booking link' },
                    url: brief.bookingUrl,
                  },
                ],
              },
            ]
          : []),
      ];
      deliveries.push(await postSlack(`${title}${company}`, blocks, slackUrl));
    }
  }

  if (safe.teamsWebhookUrl) {
    if (config.offline) {
      deliveries.push({ provider: 'teams', ok: false, at: new Date().toISOString(), detail: 'Offline mode blocks outbound Teams handoff notifications.' });
    } else {
      const teamsText = [
        `**${name}** · ${email}${company}`,
        '',
        `**AI brief**\n${brief.summary}`,
        '',
        `**Next step**\n${brief.nextStep}`,
        '',
        `**Suggested replies**\n${brief.suggestedReplies.map((reply) => `${reply.label}: ${reply.text}`).join('\n\n')}`,
        '',
        `**Suggested times**\n${brief.slots.map((slot) => slot.label).join('\n') || '—'}`,
        ...(excerpt ? ['', `**Transcript excerpt**\n${excerpt}`] : []),
      ]
        .join('\n')
        .slice(0, 8000);
      const card = {
        '@type': 'MessageCard',
        '@context': 'https://schema.org/extensions',
        themeColor: '4F46E5',
        summary: title,
        title,
        text: teamsText,
        sections: [
          {
            facts: [
              { name: 'Lead', value: `${name} · ${email}${company}` },
              { name: 'Intent', value: `${brief.intent || 'unknown'}${brief.score !== undefined ? ` (${brief.score}/100)` : ''}` },
              { name: 'Next step', value: brief.nextStep },
              { name: 'Booking link', value: brief.bookingUrl || '—' },
              { name: 'Meeting link', value: brief.meetingUrl || '—' },
            ],
          },
        ],
        ...(brief.bookingUrl
          ? {
              potentialAction: [
                {
                  '@type': 'OpenUri',
                  name: 'Open booking link',
                  targets: [{ os: 'default', uri: brief.bookingUrl }],
                },
              ],
            }
          : {}),
      };
      deliveries.push(await postHandoffWebhook(safe.teamsWebhookUrl, card, 'teams'));
    }
  }

  if (safe.webhookUrl) {
    if (config.offline) {
      deliveries.push({ provider: 'webhook', ok: false, at: new Date().toISOString(), detail: 'Offline mode blocks outbound handoff webhooks.' });
    } else {
      const state = session.handoff;
      const handoffMeta = state
        ? {
            requestedAt: state.requestedAt,
            status: state.status,
            ...(state.reason ? { reason: state.reason } : {}),
            ...(state.resolvedAt ? { resolvedAt: state.resolvedAt } : {}),
          }
        : { requestedAt: new Date().toISOString(), status: 'requested', reason: 'visitor_clicked' };
      const payload = {
        event: 'handoff.requested',
        sessionId: session.id,
        flow: { id: flow.id, name: flow.name, product: flow.product, slug: flow.slug || null, token: flow.token },
        handoff: handoffMeta,
        visitor: brief.visitor,
        intelligence: { intent: brief.intent || null, score: brief.score ?? null, signals: brief.signals || [] },
        brief: {
          generatedAt: brief.generatedAt,
          source: brief.source,
          summary: brief.summary,
          nextStep: brief.nextStep,
          keyQuestions: brief.keyQuestions,
          suggestedReplies: brief.suggestedReplies,
          slots: brief.slots,
          bookingUrl: brief.bookingUrl || null,
          meetingUrl: brief.meetingUrl || null,
        },
        transcript: brief.transcript,
        demoUrl: opts.demoUrl || null,
        meetingHostUrl: opts.meetingHostUrl || brief.meetingUrl || null,
        createdAt: new Date().toISOString(),
      };
      deliveries.push(await postHandoffWebhook(safe.webhookUrl, payload, 'webhook'));
    }
  }
  return deliveries;
}
