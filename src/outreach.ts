import { randomBytes } from 'node:crypto';
import type { EmailDraft, Flow, Session } from './types.js';

function firstName(session: Session): string {
  const name = session.visitor?.name || session.lead?.name || '';
  return (name || '').trim().split(/\s+/)[0] || 'there';
}

function minutes(seconds?: number): string {
  if (!seconds || seconds < 45) return 'under a minute';
  const m = Math.round(seconds / 60);
  return m <= 1 ? 'about a minute' : `about ${m} minutes`;
}

function visitorQuestions(session: Session): string[] {
  return session.transcript
    .filter((t) => t.role === 'user')
    .map((t) => t.text.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .slice(0, 6);
}

function assistantHighlights(session: Session): string[] {
  return session.transcript
    .filter((t) => t.role === 'assistant')
    .map((t) => t.text.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .slice(-3);
}

function transcriptLines(flow: Flow, session: Session): string[] {
  const speaker = flow.presenter || 'Agent';
  return session.transcript
    .filter((t) => (t.role === 'user' || t.role === 'assistant') && t.text && t.text.trim())
    .slice(-30)
    .map((t) => `${t.role === 'user' ? 'You' : speaker}: ${t.text.replace(/\s+/g, ' ').trim().slice(0, 500)}`);
}

function nextStep(flow: Flow, bookingUrl?: string): string {
  const label = flow.ctaLabel || 'Book a live call';
  const url = bookingUrl || flow.ctaUrl || '';
  return url ? `${label}: ${url}` : label;
}

/** Build a ready-to-send recap email from the visitor's demo call. */
export function buildRecap(flow: Flow, session: Session, bookingUrl?: string): EmailDraft {
  const email = session.visitor?.email || session.lead?.email;
  const questions = visitorQuestions(session);
  const highlights = assistantHighlights(session);
  const transcript = transcriptLines(flow, session);
  const lines = [
    `Hi ${firstName(session)},`,
    '',
    `Thanks for taking the ${flow.name} demo with ${flow.presenter}. Here is a short recap of your call.`,
    '',
  ];
  if (session.summary) lines.push(`In short: ${session.summary}`, '');
  if (questions.length) {
    lines.push('What you asked about:');
    for (const q of questions) lines.push(`- ${q}`);
    lines.push('');
  }
  if (highlights.length) {
    lines.push('Key points:');
    for (const h of highlights) lines.push(`- ${h}`);
    lines.push('');
  }
  if (transcript.length) {
    lines.push('Conversation:');
    for (const line of transcript) lines.push(line);
    lines.push('');
  }
  if (session.answers?.length) {
    lines.push('Your qualifying answers:');
    for (const a of session.answers) lines.push(`- ${a.question} ${a.answer}`);
    lines.push('');
  }
  const screens = session.screensReached?.length || 0;
  lines.push(
    `You saw ${screens} screen${screens === 1 ? '' : 's'} in ${minutes(session.durationSeconds)}.`,
    '',
    `Next step: ${nextStep(flow, bookingUrl)}`,
    '',
    `— ${flow.presenter} · ${flow.name}`
  );
  return {
    ...(email ? { to: email } : {}),
    subject: `Your ${flow.name} demo recap`,
    body: lines.join('\n').trim(),
    trackingToken: randomBytes(12).toString('hex'),
    createdAt: new Date().toISOString(),
  };
}

/** Build a follow-up email draft, due a few days after the call. */
export function buildFollowUp(flow: Flow, session: Session, delayDays = 3, bookingUrl?: string): EmailDraft {
  const email = session.visitor?.email || session.lead?.email;
  const product = flow.product || flow.name;
  const lines = [
    `Hi ${firstName(session)},`,
    '',
    `I wanted to follow up on your ${flow.name} demo. If ${product} looked useful, the easiest next step is to see it with your own data and workflow.`,
    '',
    `Next step: ${nextStep(flow, bookingUrl)}`,
    '',
    `If you have a question that we did not cover on the call, just reply to this email.`,
    '',
    `— ${flow.presenter} · ${flow.name}`
  ];
  return {
    ...(email ? { to: email } : {}),
    subject: `Following up on ${flow.name}`,
    body: lines.join('\n').trim(),
    trackingToken: randomBytes(12).toString('hex'),
    createdAt: new Date().toISOString(),
    dueAt: new Date(Date.now() + delayDays * 86_400_000).toISOString(),
  };
}
