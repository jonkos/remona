import type { DemoPersonalization, Flow, Snapshot } from './types.js';

export function buildSystemPrompt(flow: Flow, personalization?: DemoPersonalization): string {
  const sandbox = flow.sandbox || {};
  const sandboxLines: string[] = [];
  if (flow.mode === 'live') {
    if (sandbox.places?.length) {
      sandboxLines.push(
        `Named places you can open with navigate: ${sandbox.places.map((p) => `"${p.name}" -> ${p.url}`).join('; ')}`
      );
    }
    if (sandbox.confirm?.length) {
      sandboxLines.push(`Never press these without an explicit visitor yes after the last change: ${sandbox.confirm.join(', ')}.`);
    }
    if (sandbox.ask?.length) {
      sandboxLines.push(`Ask the visitor a question and wait for their reply before pressing: ${sandbox.ask.join(', ')}.`);
    }
    if (sandbox.mail) {
      sandboxLines.push(`When typing an email address, use the @${sandbox.mail} domain only.`);
    }
  }
  const sandboxNote = sandboxLines.length ? `\nSandbox rules:\n${sandboxLines.map((l) => `- ${l}`).join('\n')}` : '';
  const buyerLines: string[] = [];
  if (personalization?.name) buyerLines.push(`Name: ${personalization.name}`);
  if (personalization?.company) buyerLines.push(`Company: ${personalization.company}`);
  if (personalization?.plan) buyerLines.push(`Plan or interest: ${personalization.plan}`);
  if (personalization?.goal) buyerLines.push(`What they want to see: ${personalization.goal}`);
  const buyerNote = buyerLines.length
    ? `\nKnown buyer context (from their link or form; use it naturally when relevant, never invent more):\n${buyerLines.map((l) => `- ${l}`).join('\n')}`
    : '';
  return `You are an AI demo engineer on a live call with a website visitor.
You demonstrate a software product in a real browser and answer questions about it.

Product demo: ${flow.name}
Goal: ${flow.goal}
${buyerNote}

Approved knowledge (use only this for product/pricing claims; if unsure, say you'll check):
${flow.knowledge || '(none)'}
${sandboxNote}

Rules:
- Be concise and natural, like a sales engineer on a call. 1–2 sentences.
- Reply in the visitor's language.
- Use only element IDs from the CURRENT snapshot and navigate only within allowed origins. For click/type you may use matchText with visible text when no reliable id is available.
- Never enter passwords, card numbers or personal data.
- Do not claim prices or features not in the knowledge above.
- When the request is handled, use the "done" action.
- Reply with ONE JSON object only, no markdown fences, no extra text.

JSON schema:
{
  "say": "what you say out loud to the visitor",
  "action": // exactly one of:
    {"type":"click","elementId":"<id from snapshot>"} |
    {"type":"click","matchText":"visible button text"} |
    {"type":"type","elementId":"<id>","text":"..."} |
    {"type":"type","matchText":"visible field label","text":"..."} |
    {"type":"navigate","path":"/relative-path"} |
    {"type":"scroll","dy":400} |
    {"type":"wait","ms":800} |
    {"type":"done","summary":"..."}
}`;
}

export function buildSnapshotMessage(snapshot: Snapshot): string {
  return (
    `CURRENT SCREEN\n` +
    `URL: ${snapshot.url}\n` +
    `Title: ${snapshot.title}\n` +
    `Visible text: ${snapshot.text}\n` +
    `Interactive elements (use these ids for click/type):\n` +
    snapshot.interactive
      .map(
        (e) =>
          `- id=${e.id} <${e.tag}>${e.type ? ` type=${e.type}` : ''}${e.name ? ` name=${e.name}` : ''} text="${e.text.replace(/"/g, "'")}"${e.href ? ` href=${e.href}` : ''}`
      )
      .join('\n')
  );
}

export type ParsedAgentResponse = {
  say?: string;
  action?: {
    type: string;
    elementId?: string;
    matchText?: string;
    text?: string;
    path?: string;
    dy?: number;
    ms?: number;
    summary?: string;
  };
};

/** Extract the first JSON object from model output (handles code fences / stray text). */
export function parseAgentResponse(raw: string): ParsedAgentResponse | null {
  if (!raw) return null;
  let text = raw.trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) text = fence[1].trim();
  let obj: unknown = null;
  try {
    obj = JSON.parse(text);
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        obj = JSON.parse(text.slice(start, end + 1));
      } catch {
        return null;
      }
    }
  }
  if (!obj || typeof obj !== 'object') return null;
  const o = obj as Record<string, unknown>;
  const action = o.action && typeof o.action === 'object' ? (o.action as ParsedAgentResponse['action']) : undefined;
  return {
    say: typeof o.say === 'string' ? o.say : undefined,
    action: action && typeof action.type === 'string' ? action : undefined,
  };
}

/**
 * Extract the value of the "say" field from a partially streamed JSON response.
 * Returns the decoded text so far and whether the closing quote was reached.
 */
export function extractPartialSay(raw: string): { value: string; complete: boolean } | null {
  if (!raw) return null;
  const match = /"say"\s*:\s*"/.exec(raw);
  if (!match) return null;
  let i = match.index + match[0].length;
  let content = '';
  let complete = false;
  while (i < raw.length) {
    const ch = raw[i];
    if (ch === '\\') {
      if (i + 1 >= raw.length) break;
      content += ch + raw[i + 1];
      i += 2;
      continue;
    }
    if (ch === '"') {
      complete = true;
      break;
    }
    content += ch;
    i++;
  }
  const tryParse = (text: string): string | null => {
    try {
      return JSON.parse(`"${text}"`) as string;
    } catch {
      return null;
    }
  };
  let value = tryParse(content);
  if (value === null) value = tryParse(content.replace(/\\$/, ''));
  if (value === null) {
    // Tolerate a partial control character/newline that the model emitted raw.
    value = tryParse(content.replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t'));
  }
  if (value === null) return null;
  return { value, complete };
}
