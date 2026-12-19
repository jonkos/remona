import * as store from './store.js';
import { applyPronunciations, synthesize, ttsAvailableFor } from './tts.js';
import type { ByoCredential } from './byo.js';
import type { Pronunciation } from './types.js';

export type SpeakDeps = {
  sessionId: string;
  language: string;
  send: (msg: unknown) => void;
  sleep: (ms: number) => Promise<void>;
  isClosed: () => boolean;
  isInterrupted: () => boolean;
  /** Called once per synthesized part with its URL and duration for session recording. */
  onAudioPart?: (url: string, durationSeconds: number) => void;
  /** Optional cloned/preset voice profile for this flow. */
  voiceProfileId?: string;
  /** Terms rewritten only for speech (display text stays unchanged). */
  pronunciations?: Pronunciation[];
  /** Optional visitor-supplied provider key for this session only. */
  byoCredential?: ByoCredential;
};

/** Split a line into sentence-sized chunks so TTS can stream audio parts. */
export function splitSpeechChunks(text: string): string[] {
  const norm = (text || '').replace(/\s+/g, ' ').trim();
  if (!norm) return [];
  const raw = norm.match(/[^.!?…]+[.!?…]+["')\]]*\s*|[^.!?…]+$/g) || [norm];
  const chunks: string[] = [];
  const splitPiece = (piece: string, max = 90): string[] => {
    const parts: string[] = [];
    let rest = piece.trim();
    while (rest.length > max) {
      const window = rest.slice(0, max);
      let cut = -1;
      for (const sep of [', ', '; ', ': ', ' — ', ' - ', '… ']) {
        const idx = window.lastIndexOf(sep);
        if (idx >= Math.floor(max * 0.4)) cut = Math.max(cut, idx + sep.length);
      }
      if (cut < 35) {
        const idx = rest.lastIndexOf(' ', max);
        cut = idx > 30 ? idx + 1 : max;
      }
      parts.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut).trim();
    }
    if (rest) parts.push(rest);
    return parts;
  };
  for (const sentence of raw) {
    for (const piece of splitPiece(sentence.trim())) {
      if (piece.length > 220) {
        let rest = piece;
        while (rest.length > 220) {
          const idx = rest.lastIndexOf(' ', 220);
          const cut = idx > 100 ? idx + 1 : 220;
          chunks.push(rest.slice(0, cut).trim());
          rest = rest.slice(cut).trim();
        }
        if (rest) chunks.push(rest);
      } else if (piece) {
        chunks.push(piece);
      }
    }
  }
  return chunks.filter(Boolean);
}

/**
 * Speak a full message: synthesize the first sentence immediately, emit
 * assistant_message, then stream the remaining sentence audio as audio_part
 * events. Pacing is based on the first part start so synthesis and playback
 * overlap instead of adding up.
 */
export async function speakStreaming(text: string, sayId: string, deps: SpeakDeps): Promise<void> {
  if (!text || deps.isClosed()) return;
  const spokenText = applyPronunciations(text, deps.pronunciations);
  const chunks = splitSpeechChunks(spokenText);
  const ttsOn = ttsAvailableFor(deps.language, undefined, deps.byoCredential);
  store.appendTranscript(deps.sessionId, { role: 'assistant', text });

  let sentMessage = false;
  let totalDuration = 0;
  let playbackStartedAt = 0;
  let parts = 0;

  const sendPart = (url: string, duration: number, first: boolean) => {
    if (first) {
      sentMessage = true;
      playbackStartedAt = Date.now();
      deps.send({
        type: 'assistant_message',
        text,
        sayId,
        audioUrl: url,
        audioDuration: duration,
        audioParts: 1,
      });
    } else {
      deps.send({ type: 'audio_part', sayId, url, duration, index: parts - 1 });
    }
  };

  for (let i = 0; i < chunks.length; i++) {
    if (deps.isClosed() || deps.isInterrupted()) break;
    let audio: { audioUrl: string; durationSeconds: number } | null = null;
    if (ttsOn) {
      try {
        audio = await synthesize(chunks[i], deps.language, deps.voiceProfileId, deps.byoCredential);
      } catch (err) {
        console.error('TTS error:', (err as Error).message);
      }
      if (deps.isClosed() || deps.isInterrupted()) break;
    }
    if (!audio) {
      // If the very first chunk has no audio, fall back to a text-only
      // message so the browser voice (or silence) handles the whole line.
      if (!sentMessage) break;
      continue;
    }
    totalDuration += audio.durationSeconds;
    parts += 1;
    sendPart(audio.audioUrl, audio.durationSeconds, !sentMessage);
    deps.onAudioPart?.(audio.audioUrl, audio.durationSeconds);
  }

  if (!sentMessage) {
    deps.send({ type: 'assistant_message', text, sayId });
    return;
  }
  deps.send({ type: 'audio_done', sayId, parts });
  if (totalDuration > 0 && playbackStartedAt) {
    const elapsedMs = Date.now() - playbackStartedAt;
    const remaining = totalDuration * 1000 + 120 - elapsedMs;
    if (remaining > 0) await deps.sleep(Math.min(remaining, 90_000));
  }
}
