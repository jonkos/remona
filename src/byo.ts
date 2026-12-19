/**
 * Bring-your-own (BYO) provider credential for a single public demo session.
 * The key is kept in memory only, passed with that session's requests, and is
 * never written to the store, session data, prompt text, audit log or URL.
 */
export type ByoCredential = { apiKey: string };

export function normalizeByoApiKey(raw: unknown): { key?: string; error?: string } {
  if (raw === undefined || raw === null) return {};
  if (typeof raw !== 'string') return { error: 'API key must be text.' };
  const key = raw.trim();
  if (!key) return {};
  if (key.length < 8 || key.length > 512 || /\s/.test(key)) {
    return { error: 'Enter a valid API key (8-512 characters, no spaces).' };
  }
  return { key };
}
