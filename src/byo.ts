/**
 * Bring-your-own (BYO) provider credential for a single public demo session.
 * The key is kept in memory only, passed with that session's requests, and is
 * never written to the store, session data, prompt text, audit log or URL.
 */
export type ByoProvider = 'openai' | 'deepseek';
export type ByoCredential = { apiKey: string; provider?: ByoProvider };

export type ByoProviderInfo = {
  id: ByoProvider;
  label: string;
  llm: boolean;
  tts: boolean;
  stt: boolean;
  note: string;
};

export const BYO_PROVIDERS: ByoProviderInfo[] = [
  {
    id: 'openai',
    label: 'OpenAI',
    llm: true,
    tts: true,
    stt: true,
    note: 'Uses your OpenAI key for live answers, cloud voice and speech-to-text.',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    llm: true,
    tts: false,
    stt: false,
    note: 'Uses your DeepSeek key for live answers; voice and microphone stay browser-based.',
  },
];

export function normalizeByoProvider(
  raw: unknown,
  fallback: ByoProvider = 'openai'
): { provider: ByoProvider; error?: string } {
  if (raw === undefined || raw === null || raw === '') return { provider: fallback };
  const value = String(raw).trim().toLowerCase();
  if (!value) return { provider: fallback };
  if (value === 'openai' || value === 'deepseek') return { provider: value };
  return { provider: fallback, error: 'Unsupported API provider.' };
}

export function byoProviderOf(credential?: ByoCredential): ByoProvider {
  return credential?.provider === 'deepseek' ? 'deepseek' : 'openai';
}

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
