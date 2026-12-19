import { config } from './config.js';

let probeCache: { at: number; available: boolean } | null = null;

function baseLang(language?: string): string {
  return String(language || 'en')
    .toLowerCase()
    .replace('_', '-')
    .split('-')[0];
}

function extensionFor(mime: string): string {
  const m = (mime || '').toLowerCase();
  if (m.includes('wav')) return 'wav';
  if (m.includes('ogg')) return 'ogg';
  if (m.includes('mp4') || m.includes('m4a')) return 'mp4';
  if (m.includes('mpeg') || m.includes('mp3')) return 'mp3';
  return 'webm';
}

/** Probe the local whisper.cpp server (cached for a few seconds). */
export async function sttAvailable(force = false): Promise<boolean> {
  if (!config.whisperUrl) return false;
  if (!force && probeCache && Date.now() - probeCache.at < 10_000) return probeCache.available;
  try {
    const res = await fetch(`${config.whisperUrl}/health`, { signal: AbortSignal.timeout(1500) });
    const ok = res.ok;
    probeCache = { at: Date.now(), available: ok };
    return ok;
  } catch {
    probeCache = { at: Date.now(), available: false };
    return false;
  }
}

export function sttConfigured(): boolean {
  return Boolean(config.whisperUrl);
}

export async function transcribeAudio(
  audio: Buffer,
  mime: string,
  language?: string,
  hotwords?: string[]
): Promise<{ text: string; language?: string }> {
  if (!config.whisperUrl) throw new Error('Local STT is not configured (set WHISPER_URL)');
  if (!audio.length) throw new Error('Empty audio');
  const form = new FormData();
  const ext = extensionFor(mime);
  const type = mime || 'audio/webm';
  const arrayBuffer = audio.buffer.slice(audio.byteOffset, audio.byteOffset + audio.byteLength) as ArrayBuffer;
  form.append('file', new Blob([arrayBuffer], { type }), `speech.${ext}`);
  form.append('response_format', 'json');
  form.append('temperature', '0');
  const lang = baseLang(language);
  if (lang) form.append('language', lang);
  const words = (hotwords || []).map((w) => String(w || '').trim()).filter(Boolean).slice(0, 50);
  if (words.length) form.append('prompt', `Important names and terms: ${words.join(', ')}.`);
  const res = await fetch(`${config.whisperUrl}/inference`, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Whisper HTTP ${res.status}: ${body.slice(0, 200)}`);
  }
  const data = (await res.json()) as { text?: string; language?: string };
  return { text: String(data.text || '').replace(/\s+/g, ' ').trim(), ...(data.language ? { language: data.language } : {}) };
}
