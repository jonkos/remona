import type { Session } from './types.js';

export type LeadIntent = 'cold' | 'warm' | 'hot';

export type LeadIntelligence = {
  score: number;
  intent: LeadIntent;
  signals: string[];
  nextAction: string;
};

const HIGH_INTENT = /(price|pricing|cost|plan|billing|contract|buy|purchase|trial|book|call|meeting|demo|integration|onboard|upgrade|cena|cene|kupiti|probni|ponuda|ugovor)/i;
const HANDOFF = /(human|sales|person|representative|call me|contact me|čovek|čoveku|prodavac|pozovite)/i;
const FRUSTRATION = /(not work|broken|confus|stuck|error|problem|ne radi|greška|zbunjen|problem)/i;

/**
 * Transparent, rule-based lead intelligence for a demo session.
 * It never invents a score from private data: only the session transcript,
 * captured visitor fields, qualification answers, rating and duration.
 */
export function sessionIntelligence(session: Session): LeadIntelligence {
  let score = 0;
  const signals: string[] = [];
  const visitor = session.visitor || {};
  const email = visitor.email || session.lead?.email;
  const userMessages = session.transcript.filter((t) => t.role === 'user').map((t) => t.text || '');
  const text = userMessages.join(' ');
  const seconds = session.durationSeconds || 0;

  if (visitor.id) {
    score += 5;
    signals.push('visitor identified');
  }
  if (email) {
    score += 15;
    signals.push('email captured');
  }
  if (visitor.company) {
    score += 5;
    signals.push('company known');
  }
  if (session.completed || session.status === 'ended') {
    score += 10;
    signals.push('completed the demo');
  }
  if (session.ready) {
    score += 20;
    signals.push('qualified as ready');
  }
  if (typeof session.rating === 'number') {
    if (session.rating >= 4) {
      score += 10;
      signals.push('rated the demo highly');
    } else if (session.rating <= 2) {
      signals.push('rated the demo low');
    }
  }
  if (userMessages.length === 1) {
    score += 8;
    signals.push('asked a question');
  } else if (userMessages.length >= 2) {
    score += 8;
    signals.push('asked multiple questions');
  }
  if (HIGH_INTENT.test(text)) {
    score += 15;
    signals.push('asked about pricing, next steps or integration');
  }
  if (HANDOFF.test(text)) {
    score += 15;
    signals.push('asked for a person');
  }
  if (FRUSTRATION.test(text)) {
    signals.push('mentioned friction or a problem');
  }
  if (seconds >= 45) {
    score += 7;
    signals.push('stayed on the call');
  }
  if ((session.screensReached?.length || 0) >= 3) {
    score += 5;
    signals.push('reached several screens');
  }
  if ((session.answers?.length || 0) >= 2) {
    score += 5;
    signals.push('answered qualifying questions');
  }

  score = Math.max(0, Math.min(100, score));
  const intent: LeadIntent = score >= 65 ? 'hot' : score >= 30 ? 'warm' : 'cold';

  let nextAction = 'Invite the visitor back with a relevant link or recording.';
  if (intent === 'hot' && email) nextAction = 'Send this lead to sales for a call today.';
  else if (intent === 'hot') nextAction = 'Ask for an email and route the buyer to a call.';
  else if (intent === 'warm' && email) nextAction = 'Send the recap and a booking link while the demo is fresh.';
  else if (intent === 'warm') nextAction = 'Follow up with a short recap and ask for a contact.';
  else if (HANDOFF.test(text)) nextAction = 'A human was requested; assign the conversation now.';

  return { score, intent, signals, nextAction };
}
