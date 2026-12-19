import type { BrandVoice, BrandVoiceTemplate, BrandVoiceVariant, Pronunciation, VoiceSampleQuality } from './types.js';

/** Language codes offered in Voice Studio (English is the product default). */
export const SUPPORTED_LANGUAGES = [
  'en', 'sr', 'de', 'fr', 'es', 'it', 'pt', 'nl', 'pl', 'cs', 'sk', 'hu', 'ro', 'bg', 'hr', 'sl',
  'ru', 'uk', 'tr', 'el', 'he', 'ar', 'hi', 'ja', 'ko', 'zh', 'sv', 'da', 'fi', 'no', 'id', 'vi', 'th',
];

export const BRAND_VOICE_TEMPLATES: BrandVoiceTemplate[] = [
  {
    id: 'product-expert',
    name: 'Product expert',
    description: 'Clear, calm walkthroughs that stay close to the approved product story.',
    language: 'en',
    tone: 'Clear, concise, product-focused',
    sampleText: 'Hi, I am the product guide. I will show you how this works in under a minute.',
    pronunciations: [{ from: 'Remona', to: 'Reh-MOH-nah' }],
  },
  {
    id: 'warm-consultative',
    name: 'Warm consultative',
    description: 'Friendly discovery tone for inbound leads and first conversations.',
    language: 'en',
    tone: 'Warm, curious, consultative',
    sampleText: 'Hi, I would love to understand what you are trying to solve and show you the most relevant part of the product.',
    pronunciations: [{ from: 'Remona', to: 'Reh-MOH-nah' }],
  },
  {
    id: 'executive-brief',
    name: 'Executive brief',
    description: 'Direct, fast summaries for busy buyers who want outcomes first.',
    language: 'en',
    tone: 'Direct, executive, outcome-first',
    sampleText: 'Here is the short version: what the product does, why it matters and what your team gets in the first week.',
    pronunciations: [{ from: 'ROI', to: 'return on investment' }],
  },
  {
    id: 'serbian-host',
    name: 'Serbian host',
    description: 'Warm Serbian demo host for local buyers and regional teams.',
    language: 'sr',
    tone: 'Warm, professional, clear',
    sampleText: 'Zdravo, ja sam vaš vodič kroz proizvod. Pokazaću vam kako sve funkcioniše.',
    pronunciations: [{ from: 'Remona', to: 'Remona' }],
  },
];

export function supportedLanguage(value: unknown): string | null {
  const raw = String(value || '').trim().toLowerCase().replace('_', '-');
  if (!raw) return null;
  const base = raw.split('-')[0];
  return SUPPORTED_LANGUAGES.includes(base) ? raw.slice(0, 16) : null;
}

export function baseLanguage(value: unknown): string {
  return String(value || '').trim().toLowerCase().replace('_', '-').split('-')[0];
}

export function sampleQualityFor(seconds: number | undefined): VoiceSampleQuality | undefined {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) return undefined;
  if (seconds < 30) return 'short';
  if (seconds <= 60) return 'ideal';
  return 'long';
}

export function normalizePronunciations(raw: unknown, opts: { strict?: boolean } = {}): Pronunciation[] {
  if (!Array.isArray(raw)) {
    if (opts.strict && raw !== undefined && raw !== null) {
      throw new Error('pronunciations must be a list of {from,to}');
    }
    return [];
  }
  if (raw.length > 100) throw new Error('pronunciations may list at most 100 entries');
  const out: Pronunciation[] = [];
  for (const item of raw) {
    if (!item || typeof item.from !== 'string' || typeof item.to !== 'string' || !item.from.trim() || !item.to.trim()) {
      if (opts.strict) throw new Error('each pronunciation needs non-empty from and to text');
      continue;
    }
    out.push({ from: item.from.trim().slice(0, 80), to: item.to.trim().slice(0, 160) });
  }
  return out;
}

export function normalizeVariants(raw: unknown, opts: { strict?: boolean } = {}): BrandVoiceVariant[] {
  if (!Array.isArray(raw)) {
    if (opts.strict && raw !== undefined && raw !== null) throw new Error('variants must be a list of {language, voiceProfileId}');
    return [];
  }
  if (raw.length > 20) throw new Error('variants may list at most 20 languages');
  const seen = new Set<string>();
  const out: BrandVoiceVariant[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      if (opts.strict) throw new Error('each variant needs a language');
      continue;
    }
    const language = supportedLanguage((item as any).language);
    if (!language) {
      if (opts.strict) throw new Error('variant language is not supported');
      continue;
    }
    const key = baseLanguage(language);
    if (seen.has(key)) continue;
    seen.add(key);
    const profileId = String((item as any).voiceProfileId || '').trim().slice(0, 120);
    out.push({ language, ...(profileId ? { voiceProfileId: profileId } : {}) });
  }
  return out;
}

export function normalizeBrandVoiceTemplates(): BrandVoiceTemplate[] {
  return BRAND_VOICE_TEMPLATES.map((template) => ({ ...template, pronunciations: template.pronunciations.map((p) => ({ ...p })) }));
}

/** Pick the variant for a requested language, falling back to the primary language. */
export function resolveBrandVoiceVariant(
  voice: Pick<BrandVoice, 'language' | 'voiceProfileId' | 'variants'>,
  requestedLanguage?: string
): { language: string; voiceProfileId?: string } {
  const requested = supportedLanguage(requestedLanguage) || supportedLanguage(voice.language) || 'en';
  const wantedBase = baseLanguage(requested);
  const variant = (voice.variants || []).find((item) => baseLanguage(item.language) === wantedBase);
  if (variant) return { language: variant.language, ...(variant.voiceProfileId ? { voiceProfileId: variant.voiceProfileId } : {}) };
  const primary = supportedLanguage(voice.language) || 'en';
  if (wantedBase === baseLanguage(primary)) {
    return { language: primary, ...(voice.voiceProfileId ? { voiceProfileId: voice.voiceProfileId } : {}) };
  }
  return { language: requested };
}
