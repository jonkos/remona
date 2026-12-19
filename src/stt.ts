import { config } from './config.js';
import { byoProviderOf, type ByoCredential } from './byo.js';

let probeCache: { at: number; available: boolean } | null = null;

export type CloudSttProvider = 'openai';

function cloudSttProvider(credential?: ByoCredential): CloudSttProvider | null {
  // A visitor-supplied OpenAI key opts this session into cloud STT without server spend.
  // DeepSeek has no transcription API, so local Whisper/browser speech remains in charge.
  if (credential?.apiKey && !config.offline) {
    return byoProviderOf(credential) === 'openai' ? 'openai' : null;
  }
  const mode = String(config.sttCloudProvider || 'auto').toLowerCase();
  if (mode === 'off' || mode === 'local') return null;
  if (mode === 'openai') return config.openaiSttApiKey ? 'openai' : null;
  if (mode === 'auto') return config.openaiSttApiKey ? 'openai' : null;
  return null;
}

export function sttCloudInfo(credential?: ByoCredential) {
  const provider = cloudSttProvider(credential);
  return {
    provider,
    configured: Boolean(provider),
    model: provider === 'openai' ? config.openaiSttModel : null,
  };
}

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
export async function sttAvailable(force = false, credential?: ByoCredential): Promise<boolean> {
  if (cloudSttProvider(credential)) return true;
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
  return Boolean(cloudSttProvider() || config.whisperUrl);
}

async function transcribeLocal(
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

async function transcribeCloud(
  provider: CloudSttProvider,
  audio: Buffer,
  mime: string,
  language?: string,
  hotwords?: string[],
  credential?: ByoCredential
): Promise<{ text: string; language?: string }> {
  if (!audio.length) throw new Error('Empty audio');
  const ext = extensionFor(mime);
  const type = mime || 'audio/webm';
  const arrayBuffer = audio.buffer.slice(audio.byteOffset, audio.byteOffset + audio.byteLength) as ArrayBuffer;
  const form = new FormData();
  form.append('file', new Blob([arrayBuffer], { type }), `speech.${ext}`);
  form.append('model', config.openaiSttModel);
  form.append('response_format', 'json');
  const lang = baseLang(language);
  if (lang) form.append('language', lang);
  const words = (hotwords || []).map((w) => String(w || '').trim()).filter(Boolean).slice(0, 50);
  if (words.length) form.append('prompt', `Important names and terms: ${words.join(', ')}.`);
  const baseUrl = provider === 'openai' ? config.openaiSttBaseUrl : 'https://api.openai.com/v1';
  const res = await fetch(`${baseUrl}/audio/transcriptions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${credential?.apiKey || config.openaiSttApiKey}` },
    body: form,
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`STT ${provider} HTTP ${res.status}: ${body.slice(0, 200)}`);
  }
  const data = (await res.json()) as { text?: string; language?: string };
  return { text: String(data.text || '').replace(/\s+/g, ' ').trim(), ...(data.language ? { language: data.language } : { language }) };
}

export async function transcribeAudio(
  audio: Buffer,
  mime: string,
  language?: string,
  hotwords?: string[],
  credential?: ByoCredential
): Promise<{ text: string; language?: string }> {
  if (!audio.length) throw new Error('Empty audio');
  const cloud = cloudSttProvider(credential);
  const mode = String(config.sttCloudProvider || 'auto').toLowerCase();
  if (cloud && (credential?.apiKey || mode === 'openai')) {
    try {
      return await transcribeCloud(cloud, audio, mime, language, hotwords, credential);
    } catch (err) {
      if (config.whisperUrl) return transcribeLocal(audio, mime, language, hotwords);
      throw err;
    }
  }
  if (config.whisperUrl) {
    try {
      return await transcribeLocal(audio, mime, language, hotwords);
    } catch (err) {
      if (cloud) return transcribeCloud(cloud, audio, mime, language, hotwords, credential);
      throw err;
    }
  }
  if (cloud) return transcribeCloud(cloud, audio, mime, language, hotwords, credential);
  throw new Error('STT is not configured (set WHISPER_URL or OPENAI_STT_API_KEY with STT_CLOUD_PROVIDER=openai)');
}
