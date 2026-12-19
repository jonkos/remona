import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { config } from './config.js';
import { mirrorFileToS3 } from './object-storage.js';
import type { SessionRecording } from './types.js';

const FPS = 5;
const SAMPLE_RATE = 16000;

type AudioPart = {
  file: string;
  startMs: number;
  durationMs: number;
};

function wavHeader(dataBytes: number, sampleRate: number, channels = 1, bits = 16): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + dataBytes, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * channels * (bits / 8), 28);
  header.writeUInt16LE(channels * (bits / 8), 32);
  header.writeUInt16LE(bits, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(dataBytes, 40);
  return header;
}

function buildAudioTrack(parts: AudioPart[], totalMs: number, outFile: string): boolean {
  const usable = parts.filter((p) => p.file && fs.existsSync(p.file));
  if (!usable.length) return false;
  const totalSamples = Math.max(1, Math.ceil((totalMs / 1000) * SAMPLE_RATE));
  const mixed = new Int16Array(totalSamples);
  let any = false;
  for (const part of usable) {
    let raw: Buffer;
    try {
      raw = execFileSync(
        'ffmpeg',
        ['-v', 'error', '-i', part.file, '-f', 's16le', '-ac', '1', '-ar', String(SAMPLE_RATE), '-'],
        { maxBuffer: 64 * 1024 * 1024, timeout: 20_000 }
      );
    } catch {
      continue;
    }
    const count = Math.floor(raw.length / 2);
    if (!count) continue;
    any = true;
    const offset = Math.max(0, Math.round((part.startMs / 1000) * SAMPLE_RATE));
    for (let i = 0; i < count && offset + i < totalSamples; i++) {
      const sample = raw.readInt16LE(i * 2);
      const sum = mixed[offset + i] + sample;
      mixed[offset + i] = sum > 32767 ? 32767 : sum < -32768 ? -32768 : sum;
    }
  }
  if (!any) return false;
  const data = Buffer.from(mixed.buffer, mixed.byteOffset, mixed.byteLength);
  fs.writeFileSync(outFile, Buffer.concat([wavHeader(data.length, SAMPLE_RATE), data]));
  return true;
}

/**
 * Records a session into an MP4: the latest screencast/frame is piped to
 * ffmpeg at 5 fps, and the TTS parts emitted by the agent are mixed into a
 * voice track at their approximate playback offsets, then muxed with video.
 */
export class SessionRecorder {
  private ffmpeg: ChildProcess | null = null;
  private timer: NodeJS.Timeout | null = null;
  private latestFrame: Buffer | null = null;
  private startedAt = 0;
  private audioParts: AudioPart[] = [];
  private lastAudioEndMs = 0;
  private stderr = '';
  private tempVideo = '';
  private finalVideo = '';
  private dir = '';
  private closed = false;

  constructor(private readonly sessionId: string, private readonly enabled = true) {}

  start() {
    if (!this.enabled || this.startedAt) return;
    try {
      this.dir = path.join(config.dataDir, 'recordings');
      fs.mkdirSync(this.dir, { recursive: true });
      const safe = this.sessionId.replace(/[^a-zA-Z0-9_-]/g, '');
      this.tempVideo = path.join(this.dir, `${safe}.video.mp4`);
      this.finalVideo = path.join(this.dir, `${safe}.mp4`);
      this.startedAt = Date.now();
      const proc = spawn(
        'ffmpeg',
        [
          '-y',
          '-hide_banner',
          '-loglevel',
          'error',
          '-f',
          'image2pipe',
          '-vcodec',
          'mjpeg',
          '-framerate',
          String(FPS),
          '-i',
          'pipe:0',
          '-an',
          '-c:v',
          'libx264',
          '-preset',
          'ultrafast',
          '-pix_fmt',
          'yuv420p',
          '-movflags',
          '+faststart',
          this.tempVideo,
        ],
        { stdio: ['pipe', 'ignore', 'pipe'] }
      );
      this.ffmpeg = proc;
      proc.stderr.on('data', (chunk) => {
        if (this.stderr.length < 2000) this.stderr += chunk.toString();
      });
      proc.on('error', (err) => {
        if (this.stderr.length < 2000) this.stderr += err.message;
      });
      this.timer = setInterval(() => this.writeLatestFrame(), Math.round(1000 / FPS));
      if (typeof this.timer.unref === 'function') this.timer.unref();
    } catch (err) {
      this.stderr += (err as Error).message;
      this.startedAt = 0;
    }
  }

  addFrame(base64: string) {
    if (!this.enabled || !base64 || this.closed) return;
    try {
      this.latestFrame = Buffer.from(base64, 'base64');
    } catch {
      /* ignore malformed frame */
    }
  }

  addAudioPart(audioUrl: string, durationSeconds: number) {
    if (!this.enabled || !this.startedAt || !audioUrl || this.closed) return;
    const hash = path.basename(String(audioUrl).split('?')[0]);
    if (!hash) return;
    const file = path.join(config.tts.cacheDir, hash);
    if (!fs.existsSync(file)) return;
    const now = Date.now() - this.startedAt;
    const startMs = Math.max(this.lastAudioEndMs, now);
    const durationMs = Math.max(0, Number(durationSeconds) * 1000);
    this.audioParts.push({ file, startMs, durationMs });
    this.lastAudioEndMs = startMs + durationMs;
  }

  private writeLatestFrame() {
    const proc = this.ffmpeg;
    const stdin = proc?.stdin;
    if (!stdin || stdin.destroyed || !this.latestFrame) return;
    try {
      stdin.write(this.latestFrame);
    } catch {
      /* ffmpeg exited early */
    }
  }

  private async closeFfmpeg(): Promise<void> {
    const proc = this.ffmpeg;
    this.ffmpeg = null;
    if (!proc) return;
    await new Promise<void>((resolve) => {
      const timeout = setTimeout(() => {
        try {
          proc.kill('SIGKILL');
        } catch {
          /* ignore */
        }
        resolve();
      }, 8000);
      proc.once('close', () => {
        clearTimeout(timeout);
        resolve();
      });
      try {
        proc.stdin?.end();
      } catch {
        clearTimeout(timeout);
        resolve();
      }
    });
  }

  async stop(): Promise<SessionRecording> {
    if (!this.enabled) {
      this.closed = true;
      return {
        status: 'skipped',
        error: 'Recording skipped: visitor recording consent is required.',
        createdAt: new Date().toISOString(),
      };
    }
    if (this.closed) return { status: 'failed', error: 'recorder already stopped' };
    this.closed = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (!this.startedAt) {
      return { status: 'failed', error: this.stderr || 'ffmpeg could not start', createdAt: new Date().toISOString() };
    }
    const wallMs = Date.now() - this.startedAt;
    await this.closeFfmpeg();
    try {
      const hasVideo = fs.existsSync(this.tempVideo) && fs.statSync(this.tempVideo).size > 500;
      if (!hasVideo) {
        return {
          status: 'failed',
          error: this.stderr || 'no frames were recorded',
          createdAt: new Date().toISOString(),
        };
      }
      const totalMs = Math.max(this.lastAudioEndMs, wallMs, 500);
      const audioFile = path.join(this.dir, `${this.sessionId.replace(/[^a-zA-Z0-9_-]/g, '')}.wav`);
      const hasAudio = buildAudioTrack(this.audioParts, totalMs, audioFile);
      let muxed = false;
      if (hasAudio) {
        try {
          execFileSync(
            'ffmpeg',
            [
              '-y',
              '-hide_banner',
              '-loglevel',
              'error',
              '-i',
              this.tempVideo,
              '-i',
              audioFile,
              '-c:v',
              'copy',
              '-c:a',
              'aac',
              '-b:a',
              '128k',
              '-shortest',
              '-movflags',
              '+faststart',
              this.finalVideo,
            ],
            { timeout: 60_000 }
          );
          muxed = true;
        } catch (err) {
          this.stderr += ` mux: ${(err as Error).message}`;
        }
      }
      if (!muxed) {
        fs.renameSync(this.tempVideo, this.finalVideo);
      } else {
        try {
          fs.unlinkSync(this.tempVideo);
        } catch {
          /* ignore */
        }
      }
      try {
        fs.unlinkSync(audioFile);
      } catch {
        /* ignore */
      }
      await mirrorFileToS3(`recordings/${path.basename(this.finalVideo)}`, this.finalVideo, 'video/mp4');
      return {
        status: 'ready',
        videoUrl: `/recordings/${path.basename(this.finalVideo)}`,
        hasAudio: muxed,
        durationSeconds: Math.round(totalMs / 1000),
        startedAt: new Date(this.startedAt).toISOString(),
        createdAt: new Date().toISOString(),
      };
    } catch (err) {
      return {
        status: 'failed',
        error: `${(err as Error).message}${this.stderr ? ` (${this.stderr.slice(0, 300)})` : ''}`.slice(0, 500),
        createdAt: new Date().toISOString(),
      };
    }
  }
}
