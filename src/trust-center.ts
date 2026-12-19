import { chat, llmConfigured } from './llm.js';
import { answerFromKnowledge } from './offline.js';
import * as store from './store.js';
import type { TrustAccessEvent, TrustCenterSettings, TrustDocument } from './types.js';

export const TRUST_GATES = ['public', 'email', 'nda'] as const;

export type TrustAnswer = { answer: string; answered: boolean; usedLlm: boolean };

export type TrustDocumentAccessInput = {
  email?: string;
  name?: string;
  company?: string;
  ndaAccepted?: boolean;
  signerName?: string;
  note?: string;
};

export type TrustRequestMeta = { ip?: string; userAgent?: string };

function extractJsonObject(raw: string): any | null {
  let text = String(raw || '').trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) text = fence[1].trim();
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        const parsed = JSON.parse(text.slice(start, end + 1));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
      } catch {
        return null;
      }
    }
  }
  return null;
}

function looksUnknown(answer: string): boolean {
  return /\b(i don'?t know|i'm not sure|i am not sure|i couldn'?t|cannot help|can'?t help|no information|isn'?t in the documentation|don'?t have (?:that|this)|not in (?:my|the) (?:approved )?(?:knowledge|documentation)|nije u dokumentaciji|nemam informacij|ne znam|nisam siguran)\b/i.test(
    answer
  );
}

export function cleanTrustEmail(value: unknown): string {
  const email = String(value || '').trim().toLowerCase();
  return email.length <= 240 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '';
}

export function cleanTrustText(value: unknown, max: number): string {
  return String(value || '').trim().slice(0, max);
}

export function defaultNdaText(settings: TrustCenterSettings): string {
  const owner = settings.headline && settings.headline !== 'Trust Center' ? settings.headline : 'the company';
  return `Mutual non-disclosure agreement

By accepting this agreement you confirm that you are authorised to receive confidential security, compliance and technical documentation from ${owner} on behalf of your organisation, and that you will not disclose it outside your organisation without prior written consent.`;
}

export function trustPublicPayload(teamId: string) {
  const settings = store.getTrustSettings(teamId);
  return {
    slug: settings.slug,
    enabled: settings.enabled,
    headline: settings.headline,
    intro: settings.intro,
    contactEmail: settings.contactEmail || null,
    updatedAt: settings.updatedAt,
    generatedAt: new Date().toISOString(),
    documents: store.listTrustDocuments(teamId).map((doc) => ({
      id: doc.id,
      slug: doc.slug,
      title: doc.title,
      description: doc.description || '',
      category: doc.category || 'Document',
      gate: doc.gate,
      ...(doc.gate === 'nda' ? { ndaText: doc.ndaText || defaultNdaText(settings) } : {}),
      available: Boolean(doc.content || doc.url),
      updatedAt: doc.updatedAt,
    })),
  };
}

export async function answerTrustQuestion(settings: TrustCenterSettings, question: string): Promise<TrustAnswer> {
  const knowledge = String(settings.knowledge || '').trim();
  const cleanQuestion = cleanTrustText(question, 1000);
  if (!knowledge) {
    const contact = settings.contactEmail ? ` Contact ${settings.contactEmail}.` : '';
    return { answer: `I don't have an approved answer for that yet.${contact}`, answered: false, usedLlm: false };
  }
  if (llmConfigured()) {
    try {
      const raw = await chat(
        [
          {
            role: 'system',
            content: `You are the security and compliance assistant for a Trust Center.
Answer ONLY from the approved knowledge below. Never invent certifications, dates, policies or subprocessors.
If the approved knowledge does not contain the answer, set answered to false and say so plainly.
Reply with ONE JSON object only, no markdown: {"answer":"...","answered":true|false}

Approved knowledge:
${knowledge}`,
          },
          { role: 'user', content: `Question: ${cleanQuestion}` },
        ],
        { teamId: settings.teamId, source: 'trust_center' }
      );
      const parsed = extractJsonObject(raw);
      if (parsed && typeof parsed.answer === 'string' && parsed.answer.trim()) {
        const answer = parsed.answer.trim().slice(0, 2000);
        return { answer, answered: parsed.answered !== false && !looksUnknown(answer), usedLlm: true };
      }
    } catch {
      /* fall back to deterministic retrieval */
    }
  }
  const answer = answerFromKnowledge(cleanQuestion, knowledge, 'en');
  return { answer, answered: !looksUnknown(answer), usedLlm: false };
}

export async function askTrustQuestion(
  settings: TrustCenterSettings,
  input: { question: string; email?: string; name?: string; company?: string },
  meta: TrustRequestMeta = {}
): Promise<{ answer: string; answered: boolean; usedLlm: boolean; event: TrustAccessEvent }> {
  const question = cleanTrustText(input.question, 1000);
  if (!question) throw new Error('question is required');
  const email = cleanTrustEmail(input.email);
  const result = await answerTrustQuestion(settings, question);
  const event = store.addTrustAccess({
    teamId: settings.teamId,
    kind: 'question',
    ...(email ? { email } : {}),
    ...(input.name ? { name: cleanTrustText(input.name, 160) } : {}),
    ...(input.company ? { company: cleanTrustText(input.company, 160) } : {}),
    question,
    answer: result.answer,
    answered: result.answered,
    ...(result.answered ? {} : { status: 'open' as const }),
    ...(meta.ip ? { ip: meta.ip } : {}),
    ...(meta.userAgent ? { userAgent: meta.userAgent } : {}),
  });
  return { ...result, event };
}

export function accessTrustDocument(
  settings: TrustCenterSettings,
  document: TrustDocument,
  input: TrustDocumentAccessInput,
  meta: TrustRequestMeta = {}
): {
  ok: boolean;
  status: number;
  error?: string;
  ndaText?: string;
  document?: TrustDocument;
  access?: {
    eventId: string;
    granted: boolean;
    at: string;
    gate: TrustDocument['gate'];
    ndaAccepted: boolean;
    signerName?: string;
  };
  event?: TrustAccessEvent;
} {
  const email = cleanTrustEmail(input.email);
  const name = cleanTrustText(input.name, 160);
  const company = cleanTrustText(input.company, 160);
  const signerName = cleanTrustText(input.signerName, 160) || name;
  const ndaText = document.ndaText || defaultNdaText(settings);
  if (document.gate !== 'public' && !email) {
    return { ok: false, status: 400, error: 'A valid work email is required to access this document.' };
  }
  if (document.gate === 'nda' && !input.ndaAccepted) {
    const event = store.addTrustAccess({
      teamId: settings.teamId,
      kind: 'document_denied',
      ...(email ? { email } : {}),
      ...(name ? { name } : {}),
      ...(company ? { company } : {}),
      documentId: document.id,
      documentTitle: document.title,
      gate: document.gate,
      ndaAccepted: false,
      ...(signerName ? { signerName } : {}),
      ...(meta.ip ? { ip: meta.ip } : {}),
      ...(meta.userAgent ? { userAgent: meta.userAgent } : {}),
      ...(input.note ? { note: cleanTrustText(input.note, 1000) } : {}),
    });
    return {
      ok: false,
      status: 403,
      error: 'NDA acceptance is required before this document can be shared.',
      ndaText,
      event,
    };
  }
  const event = store.addTrustAccess({
    teamId: settings.teamId,
    kind: 'document_view',
    ...(email ? { email } : {}),
    ...(name ? { name } : {}),
    ...(company ? { company } : {}),
    documentId: document.id,
    documentTitle: document.title,
    gate: document.gate,
    ...(document.gate === 'nda' ? { ndaAccepted: true, ...(signerName ? { signerName } : {}) } : {}),
    ...(meta.ip ? { ip: meta.ip } : {}),
    ...(meta.userAgent ? { userAgent: meta.userAgent } : {}),
    ...(input.note ? { note: cleanTrustText(input.note, 1000) } : {}),
  });
  return {
    ok: true,
    status: 200,
    document,
    access: {
      eventId: event.id,
      granted: true,
      at: event.at,
      gate: document.gate,
      ndaAccepted: document.gate === 'nda',
      ...(document.gate === 'nda' && signerName ? { signerName } : {}),
    },
    event,
  };
}

/** Compact public projection of a document after access is granted. */
export function trustDocumentForClient(doc: TrustDocument) {
  return {
    id: doc.id,
    slug: doc.slug,
    title: doc.title,
    description: doc.description || '',
    category: doc.category || 'Document',
    gate: doc.gate,
    ...(doc.content ? { content: doc.content } : {}),
    ...(doc.url ? { url: doc.url } : {}),
    updatedAt: doc.updatedAt,
  };
}
