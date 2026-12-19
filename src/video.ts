import fs from 'node:fs';
import path from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';
import { config } from './config.js';
import { captureScreens } from './generator.js';
import * as store from './store.js';
import { applyPronunciations, synthesize, ttsAvailableFor } from './tts.js';
import { localizedFlow } from './localization.js';
import { chat, llmConfigured } from './llm.js';
import { mirrorFileToS3 } from './object-storage.js';
import type { DemoPersonalization, Flow, ScreenRecord, SessionRecording } from './types.js';
import { personalizeFlow } from './personalize.js';

export type VideoFormat = '16:9' | '9:16';

export type VideoJob = {
  id: string;
  flowId: string;
  flowName: string;
  kind?: 'promo' | 'highlight';
  sessionId?: string;
  template?: string;
  music?: string;
  language?: string;
  status: 'queued' | 'running' | 'ready' | 'failed';
  progress: string;
  formats: VideoFormat[];
  outputs: Array<{ format: VideoFormat; url: string; width: number; height: number }>;
  captionsUrl?: string;
  durationSeconds?: number;
  error?: string;
  /** Language of a stored localization used for the script, screenshots and captions. */
  localizationLanguage?: string;
  /** Buyer context used to personalize the opening, CTA and script lines. */
  personalization?: DemoPersonalization;
  /** Request options kept for durable retry/resume after restart. */
  request?: { useCaptions?: boolean; startSeconds?: number; durationSeconds?: number };
  attempts?: number;
  startedAt?: string;
  finishedAt?: string;
  createdAt: string;
  updatedAt: string;
};

const VIDEO_CONCURRENCY = Math.max(1, Math.min(8, Number(process.env.REMONA_VIDEO_CONCURRENCY || 2)));
const VIDEO_WORKER_MODE: 'inline' | 'external' = config.videoWorkerMode === 'external' ? 'external' : 'inline';
const jobs = new Map<string, VideoJob>();
const videoQueue: string[] = [];
const scheduledVideoJobs = new Set<string>();
let activeVideoJobs = 0;
let ffmpegChecked: boolean | null = null;

function ffmpegAvailable(): boolean {
  if (ffmpegChecked !== null) return ffmpegChecked;
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore', timeout: 5000 });
    ffmpegChecked = true;
  } catch {
    ffmpegChecked = false;
  }
  return ffmpegChecked;
}

function videosDir(): string {
  const dir = path.join(config.dataDir, 'videos');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function persistJob(job: VideoJob) {
  try {
    const file = path.join(videosDir(), `${job.id}.json`);
    // Write via a temp file + rename so another process (external worker or web process) never reads half a JSON document.
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(job, null, 2));
    fs.renameSync(tmp, file);
  } catch {
    /* ignore */
  }
}

export function getVideoJob(id: string): VideoJob | undefined {
  try {
    const file = path.join(config.dataDir, 'videos', `${id}.json`);
    if (fs.existsSync(file)) {
      const job = JSON.parse(fs.readFileSync(file, 'utf8')) as VideoJob;
      jobs.set(id, job);
      return job;
    }
  } catch {
    /* fall back to in-memory copy */
  }
  return jobs.get(id);
}

export function listVideoJobs(flowId?: string): VideoJob[] {
  const dir = path.join(config.dataDir, 'videos');
  if (!fs.existsSync(dir)) return [];
  const list: VideoJob[] = [];
  for (const name of fs.readdirSync(dir)) {
    if (!name.endsWith('.json')) continue;
    try {
      const job = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')) as VideoJob;
      if (!flowId || job.flowId === flowId) list.push(job);
    } catch {
      /* ignore malformed job file */
    }
  }
  return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function videoQueueStatus() {
  if (VIDEO_WORKER_MODE === 'external') {
    const all = listVideoJobs();
    return {
      concurrency: VIDEO_CONCURRENCY,
      active: all.filter((job) => job.status === 'running').length,
      queued: all.filter((job) => job.status === 'queued').length,
      scheduled: 0,
      mode: 'external',
    };
  }
  return {
    concurrency: VIDEO_CONCURRENCY,
    active: activeVideoJobs,
    queued: videoQueue.length,
    scheduled: scheduledVideoJobs.size,
    mode: 'inline',
  };
}

function setJobFields(job: VideoJob, patch: Partial<VideoJob>) {
  Object.assign(job, patch, { updatedAt: new Date().toISOString() });
  persistJob(job);
}

async function executeVideoJob(job: VideoJob) {
  setJobFields(job, {
    status: 'running',
    progress: job.progress === 'Queued' || job.progress.startsWith('Requeued') ? 'Starting…' : job.progress,
    attempts: (job.attempts || 0) + 1,
    startedAt: job.startedAt || new Date().toISOString(),
  });
  try {
    if (job.kind === 'highlight') {
      if (!job.sessionId) throw new Error('Highlight job has no session id.');
      const session = store.getSession(job.sessionId);
      if (!session) throw new Error('Session not found for highlight job.');
      const flow = store.getFlow(session.flowId) || store.getFlow(job.flowId);
      if (!flow) throw new Error('Flow not found for highlight job.');
      if (!session.recording || session.recording.status !== 'ready' || !session.recording.videoUrl) {
        throw new Error('Session recording is not ready yet.');
      }
      await runHighlightJob(job, session, flow, {
        formats: job.formats,
        startSeconds: job.request?.startSeconds,
        durationSeconds: job.request?.durationSeconds,
      });
    } else {
      const rawFlow = store.getFlow(job.flowId);
      if (!rawFlow) throw new Error('Flow not found for video job.');
      const localized = localizedFlow(rawFlow, job.localizationLanguage);
      const flow = personalizeFlow(localized, job.personalization);
      await runVideoJob(job, flow, {
        formats: job.formats,
        useCaptions: job.request?.useCaptions !== false,
        template: job.template,
        music: job.music,
        language: job.language,
      });
    }
  } catch (err) {
    setJobFields(job, {
      status: 'failed',
      progress: 'Failed',
      error: (err as Error)?.message || String(err),
      finishedAt: new Date().toISOString(),
    });
  }
  if (job.status === 'ready' || job.status === 'failed') {
    if (!job.finishedAt) setJobFields(job, { finishedAt: new Date().toISOString() });
  }
}

function pumpVideoQueue() {
  while (activeVideoJobs < VIDEO_CONCURRENCY && videoQueue.length) {
    const id = videoQueue.shift()!;
    const job = getVideoJob(id);
    if (!job || (job.status !== 'queued' && job.status !== 'running')) {
      scheduledVideoJobs.delete(id);
      continue;
    }
    activeVideoJobs += 1;
    void executeVideoJob(job)
      .catch((err) => {
        setJobFields(job, {
          status: 'failed',
          progress: 'Failed',
          error: (err as Error)?.message || String(err),
          finishedAt: new Date().toISOString(),
        });
      })
      .finally(() => {
        activeVideoJobs = Math.max(0, activeVideoJobs - 1);
        scheduledVideoJobs.delete(id);
        pumpVideoQueue();
      });
  }
}

function queueVideoJob(id: string) {
  if (VIDEO_WORKER_MODE === 'external') return;
  if (scheduledVideoJobs.has(id)) return;
  scheduledVideoJobs.add(id);
  videoQueue.push(id);
  pumpVideoQueue();
}

/** Requeue jobs left queued/running by a previous process (crash/restart recovery). */
export function resumeVideoJobs(): number {
  if (VIDEO_WORKER_MODE === 'external') return 0;
  let resumed = 0;
  for (const job of listVideoJobs()) {
    if (job.status !== 'queued' && job.status !== 'running') continue;
    const fresh: VideoJob = {
      ...job,
      status: 'queued',
      progress: job.status === 'running' ? 'Requeued after worker restart' : job.progress,
      updatedAt: new Date().toISOString(),
    };
    delete fresh.error;
    jobs.set(fresh.id, fresh);
    persistJob(fresh);
    queueVideoJob(fresh.id);
    resumed += 1;
  }
  return resumed;
}

function videoLockRoot(): string {
  return path.join(videosDir(), '.locks');
}

function videoLockDir(id: string): string {
  return path.join(videoLockRoot(), `${id}.lock`);
}

function lockIsStale(id: string): boolean {
  try {
    return Date.now() - fs.statSync(videoLockDir(id)).mtimeMs > config.videoLockStaleMs;
  } catch {
    return true;
  }
}

/** Atomically claim one persisted job for this worker process. */
function claimVideoJob(id: string): boolean {
  const dir = videoLockDir(id);
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      fs.mkdirSync(dir);
      fs.writeFileSync(
        path.join(dir, 'owner.json'),
        JSON.stringify({ pid: process.pid, claimedAt: new Date().toISOString() })
      );
      return true;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
      if (attempt === 0 && lockIsStale(id)) {
        try {
          fs.rmSync(dir, { recursive: true, force: true });
        } catch {
          /* another worker won the cleanup race */
        }
        continue;
      }
      return false;
    }
  }
  return false;
}

function releaseVideoLock(id: string) {
  try {
    fs.rmSync(videoLockDir(id), { recursive: true, force: true });
  } catch {
    /* ignore */
  }
}

/**
 * Requeue jobs left "running" without a live lock (worker crash or an inline job from before switching modes).
 * A fresh lock means another worker is still rendering, so that job is left alone.
 */
export function releaseStaleVideoJobs(): number {
  let released = 0;
  for (const job of listVideoJobs()) {
    if (job.status !== 'running') continue;
    if (!lockIsStale(job.id)) continue;
    try {
      fs.rmSync(videoLockDir(job.id), { recursive: true, force: true });
    } catch {
      /* ignore */
    }
    const fresh = getVideoJob(job.id);
    if (!fresh || fresh.status !== 'running') continue;
    setJobFields(fresh, { status: 'queued', progress: 'Requeued after worker restart' });
    released += 1;
  }
  return released;
}

/**
 * External worker poll: claim and execute at most one queued job.
 * Multiple `video-worker` processes can run against the same DATA_DIR; atomic lock directories decide the winner.
 */
export async function processNextVideoJob(): Promise<{
  processed: boolean;
  jobId?: string;
  status?: VideoJob['status'];
  error?: string;
}> {
  releaseStaleVideoJobs();
  for (const candidate of listVideoJobs()) {
    if (candidate.status !== 'queued') continue;
    if (!claimVideoJob(candidate.id)) continue;
    try {
      const fresh = getVideoJob(candidate.id);
      if (!fresh || fresh.status !== 'queued') continue;
      await executeVideoJob(fresh);
      return { processed: true, jobId: fresh.id, status: fresh.status, error: fresh.error };
    } finally {
      releaseVideoLock(candidate.id);
    }
  }
  return { processed: false };
}

function esc(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function truncate(s: string, max: number): string {
  const clean = (s || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).trim()}…`;
}

function dataUrlForImage(imagePath: string): string {
  const buf = fs.readFileSync(imagePath);
  const ext = path.extname(imagePath).toLowerCase();
  const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
  return `data:${mime};base64,${buf.toString('base64')}`;
}

function imageFileFor(screen: ScreenRecord): string | null {
  const image = screen.image || '';
  if (!image) return null;
  if (image.startsWith('/images/')) {
    const file = path.join(config.dataDir, 'images', path.basename(image));
    return fs.existsSync(file) ? file : null;
  }
  if (image.startsWith('data:')) {
    const match = image.match(/^data:([^;]+);base64,(.*)$/s);
    if (!match) return null;
    const ext = match[1].includes('png') ? 'png' : match[1].includes('webp') ? 'webp' : 'jpg';
    const file = path.join(videosDir(), `tmp-${randomBytes(5).toString('hex')}.${ext}`);
    fs.writeFileSync(file, Buffer.from(match[2], 'base64'));
    return file;
  }
  return null;
}

function cleanHex(value: string | undefined, fallback: string): string {
  const raw = String(value || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(raw)) return raw.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(raw)) {
    return `#${raw
      .slice(1)
      .split('')
      .map((c) => c + c)
      .join('')}`.toLowerCase();
  }
  return fallback;
}

function hexToRgb(hex: string): [number, number, number] {
  const h = cleanHex(hex, '#ff9a3c').slice(1);
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function textOn(hex: string): string {
  const [r, g, b] = hexToRgb(hex);
  const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return luminance > 0.62 ? '#0b1020' : '#ffffff';
}

function sceneHtml(opts: {
  format: VideoFormat;
  imageUrl: string;
  caption: string;
  sub?: string;
  eyebrow: string;
  brand: string;
  brandColor?: string;
  brandAccent?: string;
  tagline?: string;
  logoUrl?: string;
  template?: 'clean' | 'bold' | 'minimal';
  ctaLabel?: string;
  ctaUrl?: string;
  index: number;
  total: number;
  isCta?: boolean;
}): string {
  const wide = opts.format === '16:9';
  const width = wide ? 1280 : 720;
  const height = wide ? 720 : 1280;
  const template = opts.template || 'clean';
  const primary = cleanHex(opts.brandColor, '#ff9a3c');
  const accent = cleanHex(opts.brandAccent, '#6366f1');
  const [pr, pg, pb] = hexToRgb(primary);
  const [ar, ag, ab] = hexToRgb(accent);
  const cta = opts.ctaLabel || opts.ctaUrl;
  const light = template === 'minimal';
  const bold = template === 'bold';
  const pageBg = light ? '#f8fafc' : '#080b12';
  const ink = light ? '#0f172a' : '#f8fafc';
  const muted = light ? '#475569' : '#b8c4d8';
  const soft = light ? '#64748b' : '#93a4bd';
  const brandInk = light ? '#0f172a' : '#ffd7ad';
  const stageBg = light
    ? `radial-gradient(900px 600px at 12% 8%, rgba(${pr}, ${pg}, ${pb}, 0.16), transparent 60%), radial-gradient(700px 500px at 92% 92%, rgba(${ar}, ${ag}, ${ab}, 0.12), transparent 65%), linear-gradient(135deg, #ffffff 0%, #f1f5f9 60%, #eef2ff 100%)`
    : bold
      ? `radial-gradient(1000px 700px at 18% 14%, rgba(${pr}, ${pg}, ${pb}, 0.55), transparent 58%), radial-gradient(800px 600px at 88% 90%, rgba(${ar}, ${ag}, ${ab}, 0.45), transparent 62%), linear-gradient(135deg, #05070d 0%, #101827 55%, #0b1020 100%)`
      : `radial-gradient(900px 600px at 12% 8%, rgba(${pr}, ${pg}, ${pb}, 0.28), transparent 60%), radial-gradient(700px 500px at 92% 92%, rgba(${ar}, ${ag}, ${ab}, 0.24), transparent 65%), linear-gradient(135deg, #080b12 0%, #111827 55%, #0b1020 100%)`;
  const captionSize = wide ? (bold ? 46 : 38) : bold ? 46 : 38;
  const logoMarkup = opts.logoUrl
    ? `<img class="brand-logo" src="${esc(opts.logoUrl)}" alt="">`
    : `<span class="brand-dot"></span>`;
  const footerLeft = opts.tagline || (opts.isCta ? opts.ctaUrl || opts.brand : opts.brand);
  return `<!doctype html>
<html><head><meta charset="utf-8"><style>
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; width: ${width}px; height: ${height}px; overflow: hidden; background: ${pageBg}; color: ${ink};
  font-family: Inter, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
.stage { position: relative; width: ${width}px; height: ${height}px; overflow: hidden;
  background: ${stageBg};
  display: flex; flex-direction: ${wide ? 'row' : 'column'}; align-items: center; justify-content: ${wide ? 'space-between' : 'flex-start'};
  padding: ${wide ? '54px 64px' : '64px 48px 54px'}; gap: ${wide ? '44px' : '38px'}; }
.copy { width: ${wide ? (bold ? '46%' : '43%') : '100%'}; display: flex; flex-direction: column; gap: 18px; z-index: 2; }
.brand { display: inline-flex; align-items: center; gap: 10px; font-size: ${wide ? 20 : 22}px; font-weight: 700; letter-spacing: 0.2px; color: ${brandInk}; }
.brand-dot { width: 14px; height: 14px; border-radius: 50%; background: linear-gradient(135deg, ${primary}, ${accent}); box-shadow: 0 0 22px rgba(${pr}, ${pg}, ${pb}, 0.8); }
.brand-logo { height: ${wide ? 30 : 34}px; max-width: 160px; object-fit: contain; display: block; }
.eyebrow { font-size: ${wide ? 16 : 18}px; text-transform: uppercase; letter-spacing: 2.2px; color: ${light ? accent : soft}; font-weight: 700; }
.caption { font-size: ${captionSize}px; line-height: 1.12; font-weight: 800; letter-spacing: -0.5px; margin: 0; max-width: 100%; text-wrap: balance; color: ${ink}; }
.sub { font-size: ${wide ? 19 : 20}px; line-height: 1.4; color: ${muted}; margin: 0; overflow-wrap: anywhere; }
.cta { display: inline-flex; align-items: center; gap: 10px; margin-top: 8px; padding: 14px 22px; border-radius: 999px; width: fit-content;
  background: linear-gradient(135deg, ${primary}, ${accent}); color: ${textOn(primary)}; font-weight: 800; font-size: ${wide ? 19 : 20}px;
  box-shadow: 0 16px 40px rgba(${pr}, ${pg}, ${pb}, 0.30); }
.shot-wrap { position: relative; width: ${wide ? (bold ? '50%' : '53%') : '100%'}; flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; }
.shot-wrap::before { content: ''; position: absolute; inset: -18px; border-radius: 26px; background: linear-gradient(135deg, rgba(${pr}, ${pg}, ${pb}, 0.25), rgba(${ar}, ${ag}, ${ab}, 0.12)); filter: blur(26px); }
.shot { position: relative; width: 100%; max-height: ${wide ? '560px' : '620px'}; border-radius: 18px; overflow: hidden; border: 1px solid ${light ? 'rgba(15,23,42,0.12)' : 'rgba(255,255,255,0.22)'};
  background: ${light ? '#ffffff' : '#0f172a'}; box-shadow: 0 30px 70px ${light ? 'rgba(15,23,42,0.16)' : 'rgba(0,0,0,0.55)'}; }
.shot img { width: 100%; height: 100%; object-fit: cover; display: block; }
.footer { position: absolute; left: ${wide ? '64px' : '48px'}; right: ${wide ? '64px' : '48px'}; bottom: 22px; display: flex; align-items: center; justify-content: space-between; font-size: 14px; color: ${soft}; }
.dots { display: flex; gap: 7px; }
.dot { width: 22px; height: 5px; border-radius: 999px; background: ${light ? 'rgba(15,23,42,0.12)' : 'rgba(255,255,255,0.16)'}; }
.dot.on { background: ${primary}; box-shadow: 0 0 12px rgba(${pr}, ${pg}, ${pb}, 0.65); }
.progress { position: absolute; left: 0; top: 0; height: 4px; background: linear-gradient(90deg, ${primary}, ${accent}); width: ${Math.round(((opts.index + 1) / opts.total) * 100)}%; }
</style></head><body>
<div class="stage">
  <div class="progress"></div>
  <div class="copy">
    <div class="brand">${logoMarkup}${esc(opts.brand)}</div>
    <div class="eyebrow">${esc(opts.eyebrow)}</div>
    <h1 class="caption">${esc(opts.caption)}</h1>
    ${opts.sub ? `<p class="sub">${esc(opts.sub)}</p>` : ''}
    ${cta ? `<div class="cta">${esc(opts.ctaLabel || 'Learn more')}${opts.ctaUrl ? ` →` : ''}</div>` : ''}
  </div>
  <div class="shot-wrap"><div class="shot"><img src="${opts.imageUrl}" alt=""></div></div>
  <div class="footer">
    <span>${esc(footerLeft)}</span>
    <div class="dots">${Array.from({ length: opts.total }, (_, i) => `<span class="dot ${i <= opts.index ? 'on' : ''}"></span>`).join('')}</div>
  </div>
</div>
</body></html>`;
}

function concatAudio(sceneAudio: string[], gapsMs: number[], sampleRate: number, outFile: string): number {
  const parts: Buffer[] = [];
  let totalSamples = 0;
  const silenceGap = (ms: number) => {
    const samples = Math.round((ms / 1000) * sampleRate);
    return Buffer.alloc(samples * 2);
  };
  for (let i = 0; i < sceneAudio.length; i++) {
    const raw = execFileSync(
      'ffmpeg',
      ['-v', 'error', '-i', sceneAudio[i], '-f', 's16le', '-ac', '1', '-ar', String(sampleRate), '-'],
      { maxBuffer: 64 * 1024 * 1024, timeout: 20_000 }
    );
    parts.push(raw);
    totalSamples += raw.length / 2;
    if (i < gapsMs.length) {
      const gap = silenceGap(gapsMs[i]);
      parts.push(gap);
      totalSamples += gap.length / 2;
    }
  }
  const pcm = Buffer.concat(parts);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(pcm.length, 40);
  fs.writeFileSync(outFile, Buffer.concat([header, pcm]));
  return totalSamples / sampleRate;
}

function srtTime(seconds: number): string {
  const ms = Math.round(seconds * 1000);
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  const rest = ms % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(rest).padStart(3, '0')}`;
}

const MUSIC_PRESETS: Record<string, string> = {
  soft: '0.10*sin(2*PI*220*t)+0.06*sin(2*PI*277.18*t)+0.04*sin(2*PI*329.63*t)*(0.7+0.3*sin(2*PI*0.15*t))',
  upbeat: '0.08*sin(2*PI*330*t)+0.05*sin(2*PI*440*t)+0.035*sin(2*PI*554.37*t)*(0.6+0.4*sin(2*PI*1.8*t))',
};

async function translateCaptionTexts(texts: string[], sourceLanguage: string, targetLanguage: string, teamId?: string): Promise<string[]> {
  if (!llmConfigured()) {
    throw new Error('Translated voiceover needs an LLM (set LLM_BASE_URL/LLM_API_KEY) to translate the script.');
  }
  const out: string[] = [];
  for (const text of texts) {
    const raw = await chat([
      {
        role: 'system',
        content:
          `Translate a short product-demo caption from ${sourceLanguage} to ${targetLanguage}. ` +
          'Keep it concise, natural for a voiceover, and preserve product names. Reply with the translation only — no quotes, labels or notes.',
      },
      { role: 'user', content: text },
    ], { teamId, source: 'video_translation' });
    const clean = raw
      .replace(/```[a-z]*/gi, '')
      .replace(/```/g, '')
      .replace(/^["'\s]+|["'\s]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!clean) throw new Error('Translation returned an empty caption');
    out.push(truncate(clean, 400));
  }
  return out;
}

async function runVideoJob(
  job: VideoJob,
  flow: Flow,
  input: { formats: VideoFormat[]; useCaptions: boolean; template?: string; music?: string; language?: string }
) {
  const update = (patch: Partial<VideoJob>) => {
    Object.assign(job, patch, { updatedAt: new Date().toISOString() });
    persistJob(job);
  };
  try {
    if (!ffmpegAvailable()) throw new Error('ffmpeg is not installed');
    const sourceLanguage = flow.language || 'en';
    const targetLanguage = String(input.language || flow.videoLanguage || sourceLanguage);
    if (!ttsAvailableFor(targetLanguage)) {
      throw new Error(`Voiceover requires local TTS for ${targetLanguage} — run scripts/setup-tts.sh`);
    }
    update({ status: 'running', progress: 'Collecting screens…' });

    let screens: ScreenRecord[] = [];
    if (flow.mode === 'mapped' && (flow.screens || []).some((s) => s.image)) {
      screens = (flow.screens || []).filter((s) => s.image).slice(0, 6);
    } else {
      try {
        screens = (await captureScreens(flow.targetUrl, 6)).slice(0, 6);
      } catch (err) {
        throw new Error(`Could not capture product screens: ${(err as Error).message}`);
      }
    }
    if (!screens.length) throw new Error('No product screens available for this demo');
    const imageFiles = screens.map((s) => imageFileFor(s)).filter((f): f is string => Boolean(f));
    if (!imageFiles.length) throw new Error('No screen images available for this demo');

    const stepTexts = (flow.steps || [])
      .map((s) => (s.say || '').replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    const texts: string[] = [];
    if (flow.mode === 'mapped') {
      for (const s of screens) texts.push(truncate(s.caption || s.text || s.title || flow.opening || flow.name, 260));
    } else {
      for (const t of stepTexts) texts.push(truncate(t, 260));
      if (!texts.length) texts.push(truncate(flow.opening || `Meet ${flow.name}.`, 260));
    }
    while (texts.length < Math.min(3, imageFiles.length)) {
      const next = screens[texts.length];
      texts.push(truncate(next?.caption || next?.title || flow.opening || flow.name, 260));
    }
    const captionTexts = texts.slice(0, 6);
    const sceneImages: string[] = [];
    for (let i = 0; i < captionTexts.length; i++) sceneImages.push(imageFiles[i % imageFiles.length]);
    const ctaText = (flow.ctaLabel || '').trim();
    const ctaUrl = (flow.ctaUrl || '').trim();
    if (ctaText || ctaUrl) {
      captionTexts.push(truncate(ctaText || `Try ${flow.name}`, 120));
      sceneImages.push(imageFiles[imageFiles.length - 1]);
    }
    const isCtaLast = Boolean(ctaText || ctaUrl);
    const sourceBase = sourceLanguage.toLowerCase().replace('_', '-').split('-')[0];
    const targetBase = targetLanguage.toLowerCase().replace('_', '-').split('-')[0];
    if (targetBase !== sourceBase) {
      update({ progress: `Translating ${captionTexts.length} captions (${sourceBase} → ${targetBase})…` });
      const translated = await translateCaptionTexts(captionTexts, sourceLanguage, targetLanguage, flow.teamId);
      captionTexts.splice(0, captionTexts.length, ...translated);
    }

    update({ progress: `Synthesizing ${captionTexts.length} voiceover scenes…` });
    const audioFiles: string[] = [];
    const audioDurations: number[] = [];
    for (const text of captionTexts) {
      const audio = await synthesize(applyPronunciations(text, flow.pronunciations), targetLanguage, flow.voiceProfileId);
      if (!audio || !fs.existsSync(audio.file)) throw new Error(`TTS failed for scene: ${text.slice(0, 60)}`);
      audioFiles.push(audio.file);
      audioDurations.push(Math.max(0.4, audio.durationSeconds));
    }

    update({ progress: 'Rendering frames…' });
    let logoUrl = '';
    if (flow.brandLogo) {
      if (flow.brandLogo.startsWith('/images/')) {
        const logoFile = path.join(config.dataDir, 'images', path.basename(flow.brandLogo));
        if (fs.existsSync(logoFile)) logoUrl = dataUrlForImage(logoFile);
      } else if (flow.brandLogo.startsWith('data:') || /^https?:\/\//i.test(flow.brandLogo)) {
        logoUrl = flow.brandLogo;
      }
    }
    const template = (['clean', 'bold', 'minimal'].includes(String(input.template || flow.videoTemplate))
      ? input.template || flow.videoTemplate
      : 'clean') as 'clean' | 'bold' | 'minimal';
    const dir = videosDir();
    const framesRoot = path.join(dir, `${job.id}-frames`);
    fs.mkdirSync(framesRoot, { recursive: true });
    const browser = await chromium.launch({
      executablePath: config.chromiumPath,
      headless: true,
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    const frameFiles: Record<VideoFormat, string[]> = { '16:9': [], '9:16': [] };
    const dims: Record<VideoFormat, { width: number; height: number }> = {
      '16:9': { width: 1280, height: 720 },
      '9:16': { width: 720, height: 1280 },
    };
    try {
      const page = await browser.newPage({ viewport: dims['16:9'], deviceScaleFactor: 1 });
      for (const format of input.formats) {
        const { width, height } = dims[format];
        await page.setViewportSize({ width, height });
        for (let i = 0; i < captionTexts.length; i++) {
          const isCta = isCtaLast && i === captionTexts.length - 1;
          const imageData = dataUrlForImage(sceneImages[i]);
          const html = sceneHtml({
            format,
            imageUrl: imageData,
            caption: isCta ? ctaText || `Try ${flow.name}` : captionTexts[i],
            sub: isCta ? ctaUrl : flow.product || flow.name,
            eyebrow: isCta ? 'Next step' : i === 0 ? 'Product demo' : `Scene ${i + 1}`,
            brand: flow.name,
            brandColor: flow.brandColor,
            brandAccent: flow.brandAccent,
            tagline: flow.brandTagline,
            logoUrl,
            template,
            ctaLabel: isCta ? ctaText || undefined : undefined,
            ctaUrl: isCta ? ctaUrl || undefined : undefined,
            index: i,
            total: captionTexts.length,
            isCta,
          });
          await page.setContent(html, { waitUntil: 'load' });
          await page.evaluate(() =>
            Promise.all(Array.from(document.images).map((img) => img.decode().catch(() => undefined)))
          );
          const file = path.join(framesRoot, `${format.replace(':', 'x')}-${i}.jpg`);
          await page.screenshot({ path: file, type: 'jpeg', quality: 86 });
          frameFiles[format].push(file);
        }
      }
    } finally {
      await browser.close().catch(() => {});
    }

    const gapMs = 300;
    let audioFile = path.join(dir, `${job.id}.wav`);
    const gaps = captionTexts.map((_, i) => (i < captionTexts.length - 1 ? gapMs : 0));
    const audioDuration = concatAudio(audioFiles, gaps, 44100, audioFile);
    const requestedMusic = String(input.music || flow.videoMusic || 'none');
    const musicMode = ['soft', 'upbeat'].includes(requestedMusic) ? requestedMusic : 'none';
    if (musicMode !== 'none') {
      update({ progress: `Mixing ${musicMode} background music…` });
      const voiceFile = audioFile;
      const mixedFile = path.join(dir, `${job.id}-mixed.wav`);
      const expr = MUSIC_PRESETS[musicMode];
      execFileSync(
        'ffmpeg',
        [
          '-y',
          '-v',
          'error',
          '-i',
          voiceFile,
          '-f',
          'lavfi',
          '-i',
          `aevalsrc=${expr}:d=${audioDuration.toFixed(3)}:s=44100`,
          '-filter_complex',
          '[1:a]volume=0.18[m];[0:a][m]amix=inputs=2:duration=first:normalize=0[out]',
          '-map',
          '[out]',
          '-c:a',
          'pcm_s16le',
          mixedFile,
        ],
        { timeout: 60_000 }
      );
      try {
        fs.unlinkSync(voiceFile);
      } catch {
        /* ignore */
      }
      audioFile = mixedFile;
    }
    const sceneDurations = audioDurations.map((d, i) => d + (i < audioDurations.length - 1 ? gapMs / 1000 : 0));
    const srtLines: string[] = [];
    let cursor = 0;
    captionTexts.forEach((text, i) => {
      srtLines.push(`${i + 1}\n${srtTime(cursor)} --> ${srtTime(cursor + sceneDurations[i])}\n${text}\n`);
      cursor += sceneDurations[i];
    });
    const captionsFile = path.join(dir, `${job.id}.srt`);
    fs.writeFileSync(captionsFile, srtLines.join('\n'));

    const outputs: VideoJob['outputs'] = [];
    for (const format of input.formats) {
      update({ progress: `Encoding ${format}…` });
      const { width, height } = dims[format];
      const listFile = path.join(dir, `${job.id}-${format.replace(':', 'x')}.txt`);
      const lines: string[] = [];
      frameFiles[format].forEach((file, i) => {
        lines.push(`file '${file.replace(/'/g, "'\\''")}'`, `duration ${Math.max(0.4, sceneDurations[i]).toFixed(3)}`);
      });
      lines.push(`file '${frameFiles[format][frameFiles[format].length - 1].replace(/'/g, "'\\''")}'`);
      fs.writeFileSync(listFile, lines.join('\n') + '\n');
      const outFile = path.join(dir, `${job.id}-${format.replace(':', 'x')}.mp4`);
      execFileSync(
        'ffmpeg',
        [
          '-y',
          '-hide_banner',
          '-loglevel',
          'error',
          '-f',
          'concat',
          '-safe',
          '0',
          '-i',
          listFile,
          '-i',
          audioFile,
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-crf',
          '24',
          '-pix_fmt',
          'yuv420p',
          '-r',
          '30',
          '-c:a',
          'aac',
          '-b:a',
          '128k',
          '-shortest',
          '-movflags',
          '+faststart',
          outFile,
        ],
        { timeout: 180_000 }
      );
      outputs.push({ format, url: `/videos/${path.basename(outFile)}`, width, height });
    }
    try {
      fs.rmSync(framesRoot, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
    try {
      fs.unlinkSync(audioFile);
    } catch {
      /* ignore */
    }
    await mirrorFileToS3(`videos/${path.basename(captionsFile)}`, captionsFile, 'text/plain; charset=utf-8');
    for (const out of outputs) {
      const name = path.basename(out.url);
      await mirrorFileToS3(`videos/${name}`, path.join(videosDir(), name), 'video/mp4');
    }
    update({
      status: 'ready',
      progress: 'Ready',
      outputs,
      captionsUrl: `/videos/${path.basename(captionsFile)}`,
      durationSeconds: Math.round(audioDuration * 10) / 10,
      music: musicMode,
      language: targetLanguage,
      error: undefined,
    });
  } catch (err) {
    update({ status: 'failed', progress: 'Failed', error: (err as Error).message || String(err) });
  }
}

function drawTextEscape(text: string): string {
  return String(text || '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/:/g, '\\:')
    .replace(/%/g, '\\%')
    .replace(/'/g, '')
    .slice(0, 80);
}

function fontPart(): string {
  const bold = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
  if (fs.existsSync(bold)) return `fontfile=${bold}`;
  const regular = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf';
  if (fs.existsSync(regular)) return `fontfile=${regular}`;
  return 'font=Sans';
}

function srtEscape(text: string): string {
  return String(text || '').replace(/\r/g, '').replace(/-->/g, '→');
}

function highlightWindow(
  session: NonNullable<ReturnType<typeof store.getSession>>,
  recording: SessionRecording,
  opts: { startSeconds?: number; durationSeconds?: number }
): { start: number; duration: number; captions: Array<{ start: number; end: number; text: string }> } {
  const total = Math.max(1, Number(recording.durationSeconds) || 20);
  const baseIso = recording.startedAt || session.startedAt || session.createdAt;
  const baseMs = new Date(baseIso).getTime();
  const entries = session.transcript
    .map((t) => ({
      role: t.role,
      text: t.text.replace(/\s+/g, ' ').trim(),
      at: Math.max(0, (new Date(t.at).getTime() - baseMs) / 1000),
    }))
    .filter((t) => t.text && Number.isFinite(t.at));

  let start = 0;
  let duration = Math.min(20, total);
  if (Number.isFinite(Number(opts.startSeconds))) {
    start = Math.max(0, Number(opts.startSeconds));
    duration = Number.isFinite(Number(opts.durationSeconds))
      ? Math.max(3, Number(opts.durationSeconds))
      : Math.min(20, total - start);
  } else {
    let best: { start: number; duration: number; score: number } | null = null;
    for (let i = 0; i < entries.length; i++) {
      if (entries[i].role !== 'user') continue;
      const answer = entries.slice(i + 1).find((e) => e.role === 'assistant');
      if (!answer) continue;
      const s = Math.max(0, entries[i].at - 1);
      const rawDur = Math.max(6, Math.min(26, answer.at + 3 - s));
      const dur = Math.min(rawDur, Math.max(3, total - s));
      if (s >= total - 1) continue;
      const score = entries[i].text.length * 0.4 + answer.text.length + (answer.at - entries[i].at < 12 ? 30 : 0);
      if (!best || score > best.score) best = { start: s, duration: dur, score };
    }
    if (best) {
      start = best.start;
      duration = best.duration;
    } else {
      start = 0;
      duration = Math.min(20, total);
    }
  }
  start = Math.max(0, Math.min(start, Math.max(0, total - 1)));
  duration = Math.max(1, Math.min(duration, Math.max(1, total - start)));

  const inside = entries.filter((e) => e.at >= start - 0.4 && e.at <= start + duration + 0.4);
  const captions = inside.map((entry, i) => {
    const next = inside[i + 1];
    const cs = Math.max(0, entry.at - start);
    const ce = Math.min(duration, next ? next.at - start : Math.max(cs + 1.5, duration));
    return {
      start: cs,
      end: Math.max(cs + 0.4, ce),
      text: `${entry.role === 'assistant' ? 'Agent' : entry.role === 'user' ? 'Visitor' : entry.role}: ${srtEscape(entry.text).slice(0, 240)}`,
    };
  });
  if (!captions.length) {
    captions.push({
      start: 0,
      end: duration,
      text: srtEscape(store.getFlow(session.flowId)?.name || 'Remona') + ' — live product demo',
    });
  }
  return { start, duration, captions };
}

async function runHighlightJob(
  job: VideoJob,
  session: NonNullable<ReturnType<typeof store.getSession>>,
  flow: Flow,
  opts: { formats: VideoFormat[]; startSeconds?: number; durationSeconds?: number }
) {
  const update = (patch: Partial<VideoJob>) => {
    Object.assign(job, patch, { updatedAt: new Date().toISOString() });
    persistJob(job);
  };
  try {
    if (!ffmpegAvailable()) throw new Error('ffmpeg is not installed');
    const recording = session.recording;
    if (!recording || recording.status !== 'ready' || !recording.videoUrl) {
      throw new Error('Session recording is not ready yet');
    }
    const sourceFile = path.join(config.dataDir, 'recordings', path.basename(recording.videoUrl));
    if (!fs.existsSync(sourceFile)) throw new Error('Session recording file is missing');
    update({ status: 'running', progress: 'Choosing the best moment…' });

    const { start, duration, captions } = highlightWindow(session, recording, opts);
    const dir = videosDir();
    const captionsFile = path.join(dir, `${job.id}.srt`);
    const srt = captions
      .map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text}\n`)
      .join('\n');
    fs.writeFileSync(captionsFile, srt);

    const primary = cleanHex(flow.brandColor, '#ff9a3c');
    const primaryHex = `0x${primary.slice(1)}`;
    const ctaText = drawTextEscape(flow.ctaLabel || flow.ctaUrl || '');
    const brandText = drawTextEscape(flow.brandTagline || flow.name);
    const font = fontPart();
    let logoFile = '';
    let tempLogo = '';
    if (flow.brandLogo) {
      if (flow.brandLogo.startsWith('/images/')) {
        const candidate = path.join(config.dataDir, 'images', path.basename(flow.brandLogo));
        if (fs.existsSync(candidate)) logoFile = candidate;
      } else if (flow.brandLogo.startsWith('data:')) {
        const match = flow.brandLogo.match(/^data:([^;]+);base64,(.*)$/s);
        if (match) {
          const ext = match[1].includes('png') ? 'png' : match[1].includes('webp') ? 'webp' : 'jpg';
          tempLogo = path.join(dir, `${job.id}.logo.${ext}`);
          fs.writeFileSync(tempLogo, Buffer.from(match[2], 'base64'));
          logoFile = tempLogo;
        }
      }
    }
    const outputs: VideoJob['outputs'] = [];

    for (const format of opts.formats) {
      update({ progress: `Encoding highlight ${format}…` });
      const wide = format === '16:9';
      const width = wide ? 1280 : 720;
      const height = wide ? 720 : 1280;
      const outName = `${job.id}-${format.replace(':', 'x')}.mp4`;
      const outFile = path.join(dir, outName);
      const subtitleStyle = wide
        ? "FontName=DejaVu Sans,FontSize=22,PrimaryColour=&H00FFFFFF,OutlineColour=&HCC000000,Outline=2,Shadow=0,Bold=1,MarginV=36"
        : "FontName=DejaVu Sans,FontSize=16,PrimaryColour=&H00FFFFFF,OutlineColour=&HCC000000,Outline=2,Shadow=0,Bold=1,MarginV=170";
      const brandX = logoFile ? (wide ? 98 : 94) : wide ? 38 : 30;
      const brandDraw = `${font}:text='${brandText}':x=${brandX}:y=${wide ? 34 : 48}:fontsize=${wide ? 24 : 26}:fontcolor=white@0.95:box=1:boxcolor=black@0.45:boxborderw=12`;
      const ctaDraw = ctaText
        ? `,drawtext=${font}:text='${ctaText}':x=${wide ? 38 : 30}:y=${wide ? 632 : 1150}:fontsize=${wide ? 22 : 24}:fontcolor=white:box=1:boxcolor=${primaryHex}@0.9:boxborderw=12`
        : '';
      const baseInput = [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-ss',
        start.toFixed(3),
        '-t',
        duration.toFixed(3),
        '-i',
        sourceFile,
      ];
      const encArgs = [
        '-t',
        duration.toFixed(3),
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '24',
        '-pix_fmt',
        'yuv420p',
        '-r',
        '30',
        ...(recording.hasAudio ? ['-c:a', 'aac', '-b:a', '128k'] : ['-an']),
        '-movflags',
        '+faststart',
        outName,
      ];
      let args: string[];
      if (wide) {
        const vf = `scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2:color=0x080b12,subtitles=${job.id}.srt:force_style='${subtitleStyle}',drawtext=${brandDraw}${ctaDraw}`;
        if (logoFile) {
          const fc = `[0:v]${vf}[base];[1:v]scale=42:-1[logo];[base][logo]overlay=38:30[outv]`;
          args = [
            ...baseInput,
            '-loop',
            '1',
            '-i',
            logoFile,
            '-filter_complex',
            fc,
            '-map',
            '[outv]',
            ...(recording.hasAudio ? ['-map', '0:a:0?'] : []),
            '-shortest',
            ...encArgs,
          ];
        } else {
          args = [...baseInput, '-vf', vf, ...encArgs];
        }
      } else {
        const fcBase = [
          `[0:v]split=2[bg][fg]`,
          `[bg]scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,boxblur=24:2[bg]`,
          `[fg]scale=720:1280:force_original_aspect_ratio=decrease[fg]`,
          `[bg][fg]overlay=(W-w)/2:(H-h)/2,subtitles=${job.id}.srt:force_style='${subtitleStyle}',drawtext=${brandDraw}${ctaDraw}`,
        ].join(';');
        if (logoFile) {
          const fc = `${fcBase}[base];[1:v]scale=54:-1[logo];[base][logo]overlay=30:44[outv]`;
          args = [
            ...baseInput,
            '-loop',
            '1',
            '-i',
            logoFile,
            '-filter_complex',
            fc,
            '-map',
            '[outv]',
            ...(recording.hasAudio ? ['-map', '0:a:0?'] : []),
            '-shortest',
            ...encArgs,
          ];
        } else {
          args = [...baseInput, '-filter_complex', `${fcBase}[outv]`, '-map', '[outv]', ...(recording.hasAudio ? ['-map', '0:a:0?'] : []), ...encArgs];
        }
      }
      execFileSync('ffmpeg', args, { cwd: dir, timeout: 180_000 });
      outputs.push({ format, url: `/videos/${outName}`, width, height });
    }
    if (tempLogo) {
      try {
        fs.unlinkSync(tempLogo);
      } catch {
        /* ignore */
      }
    }
    await mirrorFileToS3(`videos/${path.basename(captionsFile)}`, captionsFile, 'text/plain; charset=utf-8');
    for (const out of outputs) {
      const name = path.basename(out.url);
      await mirrorFileToS3(`videos/${name}`, path.join(videosDir(), name), 'video/mp4');
    }
    update({
      status: 'ready',
      progress: 'Ready',
      outputs,
      captionsUrl: `/videos/${path.basename(captionsFile)}`,
      durationSeconds: Math.round(duration * 10) / 10,
      error: undefined,
    });
  } catch (err) {
    update({ status: 'failed', progress: 'Failed', error: (err as Error).message || String(err) });
  }
}

/** Requeue a failed video job for another render attempt. */
export function retryVideoJob(id: string): VideoJob {
  const job = getVideoJob(id);
  if (!job) throw Object.assign(new Error('video job not found'), { statusCode: 404 });
  if (job.status !== 'failed') {
    throw Object.assign(new Error('Only failed video jobs can be retried.'), { statusCode: 409 });
  }
  const { error: _error, finishedAt: _finishedAt, ...rest } = job;
  const fresh: VideoJob = {
    ...rest,
    status: 'queued',
    progress: 'Requeued',
    updatedAt: new Date().toISOString(),
  };
  jobs.set(fresh.id, fresh);
  persistJob(fresh);
  queueVideoJob(fresh.id);
  return fresh;
}

export function startHighlightExport(
  sessionId: string,
  opts: { formats?: string[]; startSeconds?: number; durationSeconds?: number; template?: string } = {}
): VideoJob {
  const session = store.getSession(sessionId);
  if (!session) throw Object.assign(new Error('session not found'), { statusCode: 404 });
  const flow = store.getFlow(session.flowId);
  if (!flow) throw Object.assign(new Error('flow not found'), { statusCode: 404 });
  if (!session.recording || session.recording.status !== 'ready' || !session.recording.videoUrl) {
    throw new Error('Session recording is not ready yet');
  }
  if (!ffmpegAvailable()) throw new Error('ffmpeg is not installed on this server');
  const requested = Array.isArray(opts.formats) ? opts.formats : ['16:9', '9:16'];
  const formats = requested.filter((f): f is VideoFormat => f === '16:9' || f === '9:16');
  const finalFormats: VideoFormat[] = formats.length ? [...new Set(formats)] : ['16:9', '9:16'];
  const now = new Date().toISOString();
  const job: VideoJob = {
    id: randomUUID().slice(0, 8),
    flowId: flow.id,
    flowName: flow.name,
    kind: 'highlight',
    sessionId: session.id,
    status: 'queued',
    progress: 'Queued',
    formats: finalFormats,
    outputs: [],
    request: { startSeconds: opts.startSeconds, durationSeconds: opts.durationSeconds },
    createdAt: now,
    updatedAt: now,
  };
  jobs.set(job.id, job);
  persistJob(job);
  queueVideoJob(job.id);
  return job;
}

export function startVideoExport(
  flowId: string,
  opts: {
    formats?: string[];
    useCaptions?: boolean;
    template?: string;
    music?: string;
    language?: string;
    localizationLanguage?: string;
    personalization?: DemoPersonalization;
  } = {}
): VideoJob {
  const flow = store.getFlow(flowId);
  if (!flow) throw Object.assign(new Error('flow not found'), { statusCode: 404 });
  if (!ffmpegAvailable()) throw new Error('ffmpeg is not installed on this server');
  const requested = Array.isArray(opts.formats) ? opts.formats : ['16:9', '9:16'];
  const formats = requested.filter((f): f is VideoFormat => f === '16:9' || f === '9:16');
  const finalFormats: VideoFormat[] = formats.length ? [...new Set(formats)] : ['16:9', '9:16'];
  const now = new Date().toISOString();
  const job: VideoJob = {
    id: randomUUID().slice(0, 8),
    flowId: flow.id,
    flowName: flow.name,
    template: opts.template || flow.videoTemplate,
    music: opts.music || flow.videoMusic || 'none',
    language: opts.language || flow.videoLanguage || flow.language || 'en',
    status: 'queued',
    progress: 'Queued',
    formats: finalFormats,
    outputs: [],
    ...(opts.localizationLanguage ? { localizationLanguage: opts.localizationLanguage } : {}),
    ...(opts.personalization ? { personalization: opts.personalization } : {}),
    request: { useCaptions: opts.useCaptions !== false },
    createdAt: now,
    updatedAt: now,
  };
  jobs.set(job.id, job);
  persistJob(job);
  queueVideoJob(job.id);
  return job;
}
