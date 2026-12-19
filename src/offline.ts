/**
 * Offline answer used when no LLM key is configured.
 * Retrieval-lite: pick the knowledge chunk that shares the most meaningful words
 * with the question, and say honestly when nothing matches.
 */
export function answerFromKnowledge(question: string, knowledge: string, language: string): string {
  const sr = (language || '').toLowerCase().startsWith('sr');
  const unknown = sr
    ? 'To nije u dokumentaciji koju imam — najbolje da pitaš tim u vezi sa tim.'
    : "That isn't in the documentation I have — I'd check with the team on that.";
  if (!knowledge.trim()) return unknown;

  const chunks = knowledge
    .split(/\n+|(?<=[.!?])\s+/)
    .map((s) => s.replace(/^[-*•\d.)\s]+/, '').trim())
    .filter((s) => s.length > 15 && !s.endsWith(':') && !/^#/.test(s));
  const stop = new Set(
    'the and for with that this what how can you are is to of in on a an it do does i we they me my your about from will would should could have has was were be been kako šta sta da li je su na za od sa se ne i u o koji koja koje mi vi on ona to ovo taj ta te mogu može moze treba koliko gde zašto zasto ko kada li ili a'.split(
      /\s+/
    )
  );
  const tokens = question.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  const query = [...new Set(tokens.filter((t) => t.length > 2 && !stop.has(t)))];
  if (!query.length) return unknown;

  let best = { score: 0, text: '' };
  for (const c of chunks) {
    const cl = c.toLowerCase();
    let score = 0;
    for (const q of query) if (cl.includes(q)) score += q.length > 4 ? 2 : 1;
    if (score > best.score) best = { score, text: c };
  }
  if (!best.score) return unknown;
  return best.text.length > 420 ? `${best.text.slice(0, 420)}…` : best.text;
}
