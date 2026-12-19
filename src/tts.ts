import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { config } from './config.js';
import { getVoiceProfile } from './store.js';
import { byoProviderOf, type ByoCredential } from './byo.js';
import { getObject, mirrorFileToS3, objectStorageConfigured } from './object-storage.js';
import type { Pronunciation, VoiceProfile } from './types.js';

export type TtsAudio = {
  hash: string;
  file: string;
  mime: 'audio/wav';
  durationSeconds: number;
  audioUrl: string;
  engine: 'kokoro' | 'piper' | 'zipvoice' | 'rvc' | 'elevenlabs' | 'openai';
  voice?: string;
};

let kokoroChecked: boolean | null = null;
let piperChecked: boolean | null = null;
const audioMirrorAttempted = new Set<string>();

function baseLang(language: string): string {
  return (language || 'en').toLowerCase().replace('_', '-').split('-')[0];
}

const KOKORO_LANGS = Object.keys(config.tts.kokoroLanguages);

function kokoroDefaults(language: string): { voice: string; lang: string } {
  const table = config.tts.kokoroLanguages as Record<string, { voice: string; lang: string }>;
  const lang = baseLang(language);
  if (table[lang]) return table[lang];
  return table.en;
}

/** Apply the voice pronunciation dictionary (longest written form first, case-insensitive). */
export function applyPronunciations(text: string, pronunciations?: Pronunciation[]): string {
  const out = String(text || '');
  const list = (pronunciations || []).filter((p) => p && p.from && p.to).sort((a, b) => b.from.length - a.from.length);
  if (!list.length) return out;
  const replacements = new Map(list.map((p) => [p.from.toLowerCase(), p.to]));
  const pattern = list
    .map((p) => p.from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|');
  try {
    // One pass so replacement text is never rewritten again by shorter entries.
    return out.replace(new RegExp(pattern, 'gi'), (match) => replacements.get(match.toLowerCase()) ?? match);
  } catch {
    return out;
  }
}

function ttsDisabled(): boolean {
  const mode = config.tts.mode;
  return mode === 'off' || mode === '0' || mode === 'false';
}

export type CloudTtsProvider = 'elevenlabs' | 'openai';

export function cloudTtsProvider(credential?: ByoCredential): CloudTtsProvider | null {
  // A visitor-supplied OpenAI key opts this session into cloud TTS even when the server has no TTS configured.
  // DeepSeek has no TTS API, so that provider stays on local/browser voice.
  if (credential?.apiKey && !config.offline) {
    return byoProviderOf(credential) === 'openai' ? 'openai' : null;
  }
  if (ttsDisabled()) return null;
  const explicit = config.tts.cloudProvider;
  if (explicit === 'local' || explicit === 'off' || explicit === 'none' || explicit === '0') return null;
  if (explicit === 'elevenlabs') return config.tts.elevenlabsApiKey ? 'elevenlabs' : null;
  if (explicit === 'openai') return config.tts.openaiTtsApiKey ? 'openai' : null;
  if (config.tts.elevenlabsApiKey) return 'elevenlabs';
  if (config.tts.openaiTtsApiKey) return 'openai';
  return null;
}

export function cloudTtsAvailable(credential?: ByoCredential): boolean {
  return Boolean(cloudTtsProvider(credential));
}

export function cloudTtsInfo(credential?: ByoCredential) {
  const provider = cloudTtsProvider(credential);
  if (!provider) return { provider: null as CloudTtsProvider | null, configured: false };
  return {
    provider,
    configured: true,
    model: provider === 'elevenlabs' ? config.tts.elevenlabsModel : config.tts.openaiTtsModel,
    voice: provider === 'elevenlabs' ? config.tts.elevenlabsVoice : config.tts.openaiTtsVoice,
  };
}

export function isKokoroAvailable(): boolean {
  if (kokoroChecked !== null) return kokoroChecked;
  if (ttsDisabled()) {
    kokoroChecked = false;
    return kokoroChecked;
  }
  kokoroChecked =
    fs.existsSync(config.tts.python) &&
    fs.existsSync(config.tts.kokoroScript) &&
    fs.existsSync(config.tts.kokoroModel) &&
    fs.existsSync(config.tts.kokoroVoices);
  return kokoroChecked;
}

export function isPiperAvailable(): boolean {
  if (piperChecked !== null) return piperChecked;
  if (ttsDisabled()) {
    piperChecked = false;
    return piperChecked;
  }
  piperChecked = fs.existsSync(config.tts.piperBin) && fs.existsSync(config.tts.modelSr);
  return piperChecked;
}

export function isZipVoiceAvailable(): boolean {
  if (ttsDisabled()) return false;
  return (
    fs.existsSync(config.tts.zipvoicePython) &&
    fs.existsSync(config.tts.zipvoiceScript) &&
    fs.existsSync(path.join(config.tts.zipvoiceModelDir, 'fm_decoder_int8.onnx')) &&
    fs.existsSync(path.join(config.tts.zipvoiceModelDir, 'text_encoder_int8.onnx'))
  );
}

export function isRvcAvailable(): boolean {
  if (ttsDisabled()) return false;
  return fs.existsSync(config.tts.rvcPython) && fs.existsSync(config.tts.rvcScript);
}

export function isTtsAvailable(): boolean {
  return isKokoroAvailable() || isPiperAvailable() || isZipVoiceAvailable() || isRvcAvailable();
}

export function ttsAvailableFor(language: string, voiceProfileId?: string, credential?: ByoCredential): boolean {
  const profile = getVoiceProfile(voiceProfileId);
  if (profile) {
    if (profile.consent?.revokedAt) return false;
    if (profile.engine === 'zipvoice') return isZipVoiceAvailable();
    if (profile.engine === 'rvc') return isRvcAvailable() && isKokoroAvailable();
    if (profile.engine === 'kokoro') return isKokoroAvailable();
    if (profile.engine === 'piper') return isPiperAvailable();
  }
  const lang = baseLang(language);
  const localAvailable = KOKORO_LANGS.includes(lang) ? isKokoroAvailable() : lang === 'sr' ? isPiperAvailable() : false;
  if (cloudTtsAvailable(credential) && (config.tts.cloudFirst || !localAvailable)) return true;
  return localAvailable;
}

export function ttsInfo() {
  const engines: string[] = [];
  if (isKokoroAvailable()) engines.push('kokoro');
  if (isPiperAvailable()) engines.push('piper');
  if (isZipVoiceAvailable()) engines.push('zipvoice');
  if (isRvcAvailable()) engines.push('rvc');
  const languages: string[] = [];
  const voices: Record<string, string> = {};
  if (isKokoroAvailable()) {
    for (const lang of KOKORO_LANGS) {
      languages.push(lang);
      voices[lang] = kokoroDefaults(lang).voice;
    }
  }
  if (isPiperAvailable()) {
    languages.push('sr');
    voices.sr = 'sr_RS-serbski_institut-medium';
  }
  const cloud = cloudTtsInfo();
  if (cloud.configured && cloud.provider) engines.push(cloud.provider);
  return {
    enabled: isTtsAvailable() || cloud.configured,
    engine: engines.join('+') || 'none',
    engines,
    languages,
    voices,
    primary: 'en',
    model: path.basename(config.tts.kokoroModel),
    cloned: isZipVoiceAvailable() || isRvcAvailable(),
    rvc: isRvcAvailable(),
    cloud,
  };
}

export function ttsLanguages(): string[] {
  const languages: string[] = [];
  if (isKokoroAvailable()) languages.push('en');
  if (isPiperAvailable()) languages.push('sr');
  return languages;
}

function sanitizeText(text: string): string {
  return (text || '')
    .replace(/\r/g, '\n')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[*_`#>|]/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 4000);
}

export function wavDurationSeconds(buf: Buffer): number {
  if (buf.length < 44 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    return 0;
  }
  let offset = 12;
  let sampleRate = 0;
  let channels = 1;
  let bits = 16;
  let byteRate = 0;
  let dataSize = 0;
  while (offset + 8 <= buf.length) {
    const id = buf.toString('ascii', offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === 'fmt ' && body + 16 <= buf.length) {
      channels = buf.readUInt16LE(body + 2);
      sampleRate = buf.readUInt32LE(body + 4);
      byteRate = buf.readUInt32LE(body + 8);
      bits = buf.readUInt16LE(body + 14);
    } else if (id === 'data') {
      // ffmpeg writing WAV to a pipe often leaves the chunk size as 0xFFFFFFFF.
      dataSize = size === 0xffffffff || size > buf.length - body ? buf.length - body : size;
      break;
    }
    offset = body + size + (size % 2);
  }
  if (byteRate > 0) return dataSize / byteRate;
  if (sampleRate > 0 && channels > 0 && bits > 0) return dataSize / (sampleRate * channels * (bits / 8));
  return 0;
}

function runProcess(
  bin: string,
  args: string[],
  text: string,
  outFile: string,
  timeoutMs: number,
  cwd = config.root
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      cwd,
      stdio: ['pipe', 'ignore', 'pipe'],
    });
    let stderr = '';
    let done = false;
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      try {
        child.kill('SIGKILL');
      } catch {
        /* ignore */
      }
      reject(new Error(`${path.basename(bin)} timed out`));
    }, timeoutMs);
    child.stderr.on('data', (d) => {
      stderr += d.toString().slice(0, 2000);
    });
    child.on('error', (err) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (code === 0 && fs.existsSync(outFile) && fs.statSync(outFile).size > 44) resolve();
      else reject(new Error(`${path.basename(bin)} failed (${code}): ${stderr.slice(0, 300)}`));
    });
    child.stdin.on('error', () => {
      /* the child may exit before reading stdin */
    });
    child.stdin.end(text, 'utf8');
  });
}

function runPiper(text: string, outFile: string): Promise<void> {
  const args = [
    '-m',
    config.tts.modelSr,
    '-f',
    outFile,
    '-s',
    String(config.tts.speaker),
    '--noise-scale',
    String(config.tts.noiseScale),
    '--noise-w-scale',
    String(config.tts.noiseW),
  ];
  if (config.tts.lengthScale > 0) args.push('--length-scale', String(config.tts.lengthScale));
  return runProcess(config.tts.piperBin, args, text, outFile, 45_000);
}

function runZipVoice(text: string, outFile: string, profile: VoiceProfile): Promise<void> {
  if (!isZipVoiceAvailable()) return Promise.reject(new Error('ZipVoice is not installed/configured'));
  const promptPath = profile.referenceAudio
    ? path.isAbsolute(profile.referenceAudio)
      ? profile.referenceAudio
      : path.join(config.tts.voicesDir, profile.referenceAudio)
    : '';
  if (!profile.referenceText) return Promise.reject(new Error('Voice profile needs referenceText'));
  if (!promptPath || !fs.existsSync(promptPath)) {
    return Promise.reject(new Error('Voice profile reference audio is missing'));
  }
  const args = [
    config.tts.zipvoiceScript,
    '--onnx-int8',
    'True',
    '--model-name',
    config.tts.zipvoiceModelName,
    '--model-dir',
    config.tts.zipvoiceModelDir,
    '--tokenizer',
    'espeak',
    '--lang',
    baseLang(profile.language || 'sr'),
    '--prompt-wav',
    promptPath,
    '--prompt-text',
    profile.referenceText,
    '--text',
    text,
    '--res-wav-path',
    outFile,
    '--num-step',
    String(config.tts.zipvoiceSteps),
    '--guidance-scale',
    String(config.tts.zipvoiceGuidance),
    '--num-thread',
    String(config.tts.zipvoiceThreads),
  ];
  return runProcess(config.tts.zipvoicePython, args, '', outFile, 180_000);
}

async function runRvc(text: string, outFile: string, profile: VoiceProfile): Promise<void> {
  if (!isRvcAvailable()) return Promise.reject(new Error('RVC is not installed/configured'));
  if (!isKokoroAvailable()) return Promise.reject(new Error('RVC voice needs Kokoro for the base voice'));
  if (!profile.rvcModel) return Promise.reject(new Error('RVC voice profile needs an uploaded .pth model'));
  const modelPath = path.isAbsolute(profile.rvcModel)
    ? profile.rvcModel
    : path.join(config.tts.voicesDir, path.basename(profile.rvcModel));
  if (!fs.existsSync(modelPath)) return Promise.reject(new Error('RVC model file is missing'));
  const indexPath = profile.rvcIndex
    ? path.isAbsolute(profile.rvcIndex)
      ? profile.rvcIndex
      : path.join(config.tts.voicesDir, path.basename(profile.rvcIndex))
    : '';
  if (profile.rvcIndex && !fs.existsSync(indexPath)) return Promise.reject(new Error('RVC index file is missing'));
  const baseDefaults = kokoroDefaults('en');
  const baseTmp = `${outFile}.base.wav`;
  try {
    await runKokoro(text, baseTmp, {
      voice: profile.baseVoice || baseDefaults.voice,
      lang: baseDefaults.lang,
    });
    const args = [
      config.tts.rvcScript,
      '--model',
      modelPath,
      '--input',
      baseTmp,
      '--output',
      outFile,
      '--pitch',
      String(profile.rvcPitch ?? 0),
      '--f0-method',
      config.tts.rvcF0Method,
      '--index-rate',
      String(config.tts.rvcIndexRate),
    ];
    if (indexPath) args.push('--index', indexPath);
    await runProcess(config.tts.rvcPython, args, '', outFile, 180_000, config.tts.rvcDir);
  } finally {
    try {
      if (fs.existsSync(baseTmp)) fs.unlinkSync(baseTmp);
    } catch {
      /* ignore */
    }
  }
}

type KokoroWorker = {
  proc: ChildProcessWithoutNullStreams;
  ready: Promise<void>;
  pending: Map<string, { resolve: () => void; reject: (err: Error) => void }>;
  buffer: string;
};

let kokoroWorker: KokoroWorker | null = null;
let kokoroRequestSeq = 0;

function startKokoroWorker(): KokoroWorker | null {
  if (!isKokoroAvailable()) return null;
  if (kokoroWorker) return kokoroWorker;
  const script = path.join(config.root, 'scripts', 'tts_worker.py');
  if (!fs.existsSync(script)) return null;
  const proc = spawn(
    config.tts.python,
    [
      script,
      '--model',
      config.tts.kokoroModel,
      '--voices',
      config.tts.kokoroVoices,
      '--voice',
      config.tts.kokoroVoice,
      '--lang',
      config.tts.kokoroLang,
      '--speed',
      String(config.tts.kokoroSpeed),
    ],
    { cwd: config.root, stdio: ['pipe', 'pipe', 'pipe'] }
  );
  let readyResolve: () => void = () => {};
  let readyReject: (err: Error) => void = () => {};
  const ready = new Promise<void>((resolve, reject) => {
    readyResolve = resolve;
    readyReject = reject;
  });
  const worker: KokoroWorker = { proc, ready, pending: new Map(), buffer: '' };

  const failAll = (err: Error) => {
    for (const pending of worker.pending.values()) pending.reject(err);
    worker.pending.clear();
    readyReject(err);
    if (kokoroWorker === worker) kokoroWorker = null;
  };

  proc.stdout.on('data', (chunk) => {
    worker.buffer += chunk.toString();
    let index = worker.buffer.indexOf('\n');
    while (index !== -1) {
      const line = worker.buffer.slice(0, index).trim();
      worker.buffer = worker.buffer.slice(index + 1);
      index = worker.buffer.indexOf('\n');
      if (!line) continue;
      try {
        const msg = JSON.parse(line) as { ready?: boolean; id?: string; ok?: boolean; error?: string };
        if (msg.ready) {
          readyResolve();
          continue;
        }
        const pending = msg.id ? worker.pending.get(String(msg.id)) : undefined;
        if (!pending) continue;
        worker.pending.delete(String(msg.id));
        if (msg.ok) pending.resolve();
        else pending.reject(new Error(msg.error || 'Kokoro worker error'));
      } catch {
        /* ignore one malformed line */
      }
    }
  });
  proc.stderr.on('data', () => {
    /* keep the pipe drained; errors are reported per request */
  });
  proc.on('error', (err) => failAll(err instanceof Error ? err : new Error(String(err))));
  proc.on('exit', (code) => failAll(new Error(`Kokoro worker exited (${code ?? 'signal'})`)));

  kokoroWorker = worker;
  return worker;
}

function runKokoro(
  text: string,
  outFile: string,
  opts: { voice?: string; lang?: string; speed?: number } = {}
): Promise<void> {
  const worker = startKokoroWorker();
  if (!worker) return Promise.reject(new Error('Kokoro worker unavailable'));
  return new Promise<void>((resolve, reject) => {
    const id = String(++kokoroRequestSeq);
    const timer = setTimeout(() => {
      worker.pending.delete(id);
      reject(new Error('Kokoro request timed out'));
    }, 90_000);
    worker.pending.set(id, {
      resolve: () => {
        clearTimeout(timer);
        resolve();
      },
      reject: (err) => {
        clearTimeout(timer);
        reject(err);
      },
    });
    const send = () => {
      try {
        worker.proc.stdin.write(
          JSON.stringify({
            id,
            text,
            out: outFile,
            ...(opts.voice ? { voice: opts.voice } : {}),
            ...(opts.lang ? { lang: opts.lang } : {}),
            ...(opts.speed ? { speed: opts.speed } : {}),
          }) + '\n'
        );
      } catch (err) {
        worker.pending.delete(id);
        clearTimeout(timer);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    };
    void worker.ready.then(send, (err) => {
      worker.pending.delete(id);
      clearTimeout(timer);
      reject(err instanceof Error ? err : new Error(String(err)));
    });
  });
}

async function runCloudTts(
  text: string,
  language: string,
  outFile: string,
  provider: CloudTtsProvider,
  credential?: ByoCredential
): Promise<void> {
  const lang = baseLang(language || 'en');
  if (provider === 'openai') {
    const res = await fetch(`${config.tts.openaiTtsBaseUrl}/audio/speech`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${credential?.apiKey || config.tts.openaiTtsApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: config.tts.openaiTtsModel,
        voice: config.tts.openaiTtsVoice,
        input: text,
        response_format: 'wav',
        ...(config.tts.openaiTtsInstructions
          ? { instructions: `${config.tts.openaiTtsInstructions} The speaker should use ${lang}.` }
          : {}),
      }),
      signal: AbortSignal.timeout(90_000),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`OpenAI TTS failed (${res.status}): ${detail.slice(0, 300)}`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length <= 44) throw new Error('OpenAI TTS returned an empty audio file');
    if (buf.toString('ascii', 0, 4) === 'RIFF') {
      fs.writeFileSync(outFile, buf);
      return;
    }
    const src = `${outFile}.openai.src`;
    try {
      fs.writeFileSync(src, buf);
      await runProcess('ffmpeg', ['-y', '-i', src, '-ar', '24000', '-ac', '1', outFile], '', outFile, 90_000);
    } finally {
      try {
        if (fs.existsSync(src)) fs.unlinkSync(src);
      } catch {
        /* ignore */
      }
    }
    return;
  }

  const url = `${config.tts.elevenlabsBaseUrl}/v1/text-to-speech/${encodeURIComponent(config.tts.elevenlabsVoice)}?output_format=mp3_44100_128`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'xi-api-key': config.tts.elevenlabsApiKey,
      'Content-Type': 'application/json',
      Accept: 'audio/mpeg',
    },
    body: JSON.stringify({
      text,
      model_id: config.tts.elevenlabsModel,
      ...(lang ? { language_code: lang } : {}),
    }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`ElevenLabs TTS failed (${res.status}): ${detail.slice(0, 300)}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length <= 100) throw new Error('ElevenLabs TTS returned an empty audio file');
  const src = `${outFile}.elevenlabs.mp3`;
  try {
    fs.writeFileSync(src, buf);
    await runProcess('ffmpeg', ['-y', '-i', src, '-ar', '24000', '-ac', '1', outFile], '', outFile, 90_000);
  } finally {
    try {
      if (fs.existsSync(src)) fs.unlinkSync(src);
    } catch {
      /* ignore */
    }
  }
}

/**
 * Fetch a voice profile's reference audio / model / index from object storage when the local file is
 * missing, so any instance sharing the bucket can synthesize with an uploaded clone.
 */
export async function hydrateVoiceAssets(profile?: VoiceProfile | null): Promise<number> {
  if (!profile || !objectStorageConfigured()) return 0;
  const names = new Set<string>();
  for (const raw of [profile.referenceAudio, profile.rvcModel, profile.rvcIndex]) {
    if (!raw || path.isAbsolute(raw)) continue;
    names.add(path.basename(raw));
  }
  let fetched = 0;
  for (const name of names) {
    const dest = path.join(config.tts.voicesDir, name);
    if (fs.existsSync(dest)) continue;
    try {
      const obj = await getObject(`voices/${name}`);
      if (!obj.ok || !obj.body || !obj.body.length) continue;
      fs.mkdirSync(config.tts.voicesDir, { recursive: true });
      const tmp = `${dest}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, obj.body);
      fs.renameSync(tmp, dest);
      fetched += 1;
    } catch {
      /* hydration is best effort; the engine reports a clear missing-asset error */
    }
  }
  return fetched;
}

async function synthesizeNow(
  text: string,
  language: string,
  voiceProfileId?: string,
  credential?: ByoCredential
): Promise<TtsAudio | null> {
  const profile = getVoiceProfile(voiceProfileId);
  if (profile?.consent?.revokedAt) return null;
  if (profile && (profile.engine === 'zipvoice' || profile.engine === 'rvc') && profile.consent && !profile.consent.confirmed) return null;
  await hydrateVoiceAssets(profile);
  const lang = baseLang(profile?.language || language);
  let localEngine: 'kokoro' | 'piper' | 'zipvoice' | 'rvc' | null = null;
  if (profile?.engine === 'rvc' && isRvcAvailable() && isKokoroAvailable()) localEngine = 'rvc';
  else if (profile?.engine === 'zipvoice' && isZipVoiceAvailable()) localEngine = 'zipvoice';
  else if (profile?.engine === 'kokoro' && isKokoroAvailable()) localEngine = 'kokoro';
  else if (profile?.engine === 'piper' && isPiperAvailable()) localEngine = 'piper';
  else if (!profile) {
    localEngine = KOKORO_LANGS.includes(lang) && isKokoroAvailable() ? 'kokoro' : lang === 'sr' && isPiperAvailable() ? 'piper' : null;
  }
  const cloud = !profile ? cloudTtsProvider(credential) : null;
  const engine: 'kokoro' | 'piper' | 'zipvoice' | 'rvc' | CloudTtsProvider | null =
    cloud && (config.tts.cloudFirst || !localEngine) ? cloud : localEngine;
  if (!engine) return null;
  const isCloud = engine === 'elevenlabs' || engine === 'openai';
  const kokoroDefault = kokoroDefaults(engine === 'rvc' ? 'en' : lang);
  const kokoroVoice = engine === 'rvc' ? profile?.baseVoice || kokoroDefault.voice : profile?.voice || kokoroDefault.voice;
  const kokoroLang = engine === 'rvc' ? kokoroDefault.lang : profile?.language ? kokoroDefaults(profile.language).lang : kokoroDefault.lang;

  const clean = sanitizeText(text);
  if (!clean) return null;

  const profileKey = profile
    ? `${profile.id}|${profile.engine}|${profile.language}|${profile.voice || ''}|${profile.referenceAudio || ''}|${profile.updatedAt}`
    : '';
  const voiceKey =
    engine === 'kokoro'
      ? `${kokoroVoice}|${kokoroLang}|${config.tts.kokoroSpeed}|${config.tts.kokoroModel}`
      : engine === 'zipvoice'
        ? profileKey
        : engine === 'rvc'
          ? `${profileKey}|${profile?.rvcModel || ''}|${profile?.rvcIndex || ''}|${profile?.rvcPitch ?? 0}|${kokoroVoice}`
          : engine === 'elevenlabs'
            ? `${config.tts.elevenlabsModel}|${config.tts.elevenlabsVoice}|${config.tts.elevenlabsBaseUrl}|${lang}`
            : engine === 'openai'
              ? `${config.tts.openaiTtsModel}|${config.tts.openaiTtsVoice}|${config.tts.openaiTtsBaseUrl}|${config.tts.openaiTtsInstructions}|${lang}`
              : `${config.tts.modelSr}|${config.tts.speaker}|${config.tts.lengthScale}`;
  const fingerprint = createHash('sha256')
    .update(`${engine}|${profileKey}|${voiceKey}|${clean}`)
    .digest('hex')
    .slice(0, 32);
  const dir = config.tts.cacheDir;
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${fingerprint}.wav`);

  if (!fs.existsSync(file)) {
    const tmp = path.join(dir, `.${fingerprint}.${process.pid}.tmp.wav`);
    try {
      if (engine === 'kokoro') {
        await runKokoro(clean, tmp, { voice: kokoroVoice, lang: kokoroLang });
      } else if (engine === 'zipvoice') {
        await runZipVoice(clean, tmp, profile!);
      } else if (engine === 'rvc') {
        await runRvc(clean, tmp, profile!);
      } else if (engine === 'elevenlabs' || engine === 'openai') {
        await runCloudTts(clean, lang, tmp, engine, credential);
      } else {
        await runPiper(clean, tmp);
      }
      fs.renameSync(tmp, file);
    } catch (err) {
      try {
        if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
      } catch {
        /* ignore */
      }
      throw err;
    }
  }
  // Mirror the cached WAV once per process so other instances can serve /audio/<hash>.wav when their local cache is cold.
  if (objectStorageConfigured() && !audioMirrorAttempted.has(fingerprint)) {
    audioMirrorAttempted.add(fingerprint);
    await mirrorFileToS3(`audio/${fingerprint}.wav`, file, 'audio/wav');
  }
  const buf = fs.readFileSync(file);
  const durationSeconds = wavDurationSeconds(buf);
  return {
    hash: fingerprint,
    file,
    mime: 'audio/wav',
    durationSeconds,
    audioUrl: `/audio/${fingerprint}.wav`,
    engine,
    ...(engine === 'kokoro'
      ? { voice: kokoroVoice }
      : engine === 'rvc'
        ? { voice: profile?.name || 'rvc' }
        : engine === 'piper'
          ? { voice: 'sr_RS-serbski_institut-medium' }
          : engine === 'elevenlabs'
            ? { voice: config.tts.elevenlabsVoice }
            : engine === 'openai'
              ? { voice: config.tts.openaiTtsVoice }
              : {}),
  };
}

let queue: Promise<unknown> = Promise.resolve();

/** Serialized local/cloud synthesis in this process; used by both inline mode and the TTS worker itself. */
export function synthesizeLocal(
  text: string,
  language: string,
  voiceProfileId?: string,
  credential?: ByoCredential
): Promise<TtsAudio | null> {
  const task = () => synthesizeNow(text, language, voiceProfileId, credential);
  const next = queue.then(task, task);
  queue = next.catch(() => {});
  return next;
}

async function synthesizeRemote(
  text: string,
  language: string,
  voiceProfileId?: string,
  credential?: ByoCredential
): Promise<TtsAudio | null> {
  const res = await fetch(`${config.ttsWorkerUrl}/synthesize`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text,
      language,
      voiceProfileId,
      ...(credential?.apiKey ? { byoKey: credential.apiKey, byoProvider: byoProviderOf(credential) } : {}),
    }),
    signal: AbortSignal.timeout(180_000),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`TTS worker HTTP ${res.status}: ${body.slice(0, 200)}`);
  }
  const data = (await res.json()) as TtsAudio | null;
  return data || null;
}

/** Synthesize through an external TTS worker when REMONA_TTS_WORKER_URL is configured, otherwise in-process. */
export function synthesize(
  text: string,
  language: string,
  voiceProfileId?: string,
  credential?: ByoCredential
): Promise<TtsAudio | null> {
  if (config.ttsWorkerUrl) return synthesizeRemote(text, language, voiceProfileId, credential);
  return synthesizeLocal(text, language, voiceProfileId, credential);
}

/** Where cached audio files live (used by the /audio/:name route). */
export function audioCacheDir(): string {
  return config.tts.cacheDir;
}
