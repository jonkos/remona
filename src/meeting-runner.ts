import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import * as store from './store.js';
import { runMeetingBot } from './meeting-bot.js';
import { synthesize, ttsAvailableFor } from './tts.js';
import { transcribeAudio } from './stt.js';
import { redactText } from './redaction.js';
import { buildHandoffBrief, deliverHandoff, handoffDestinations } from './handoff.js';
import type { Meeting } from './types.js';

const activeMeetingBots = new Map<string, AbortController>();

function baseUrl(): string {
  return store.baseUrl();
}

function lockRoot(): string {
  const dir = path.join(config.dataDir, 'meeting-bot-locks');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function lockDir(id: string): string {
  return path.join(lockRoot(), `${id}.lock`);
}

function lockStale(id: string): boolean {
  const dir = lockDir(id);
  try {
    const stat = fs.statSync(dir);
    if (Date.now() - stat.mtimeMs > 3 * 60 * 60_000) return true;
    const raw = fs.readFileSync(path.join(dir, 'owner.json'), 'utf8');
    const owner = JSON.parse(raw) as { pid?: number };
    if (!owner?.pid) return false;
    try {
      process.kill(owner.pid, 0);
      return false;
    } catch {
      return true;
    }
  } catch {
    return false;
  }
}

/** Remove stale meeting locks left by a crashed worker. */
export function releaseStaleMeetingLocks(): number {
  let removed = 0;
  let names: string[] = [];
  try {
    names = fs.readdirSync(lockRoot());
  } catch {
    return 0;
  }
  for (const name of names) {
    if (!name.endsWith('.lock')) continue;
    const id = name.slice(0, -'.lock'.length);
    if (!lockStale(id)) continue;
    try {
      fs.rmSync(lockDir(id), { recursive: true, force: true });
      removed += 1;
    } catch {
      /* ignore */
    }
  }
  return removed;
}

function claimMeetingLock(id: string): boolean {
  const dir = lockDir(id);
  try {
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'owner.json'), JSON.stringify({ pid: process.pid, claimedAt: new Date().toISOString() }));
    return true;
  } catch {
    if (lockStale(id)) {
      try {
        fs.rmSync(dir, { recursive: true, force: true });
        fs.mkdirSync(dir);
        fs.writeFileSync(path.join(dir, 'owner.json'), JSON.stringify({ pid: process.pid, claimedAt: new Date().toISOString() }));
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }
}

function releaseMeetingLock(id: string) {
  try {
    fs.rmSync(lockDir(id), { recursive: true, force: true });
  } catch {
    /* ignore */
  }
}

function markMeetingJoining(meeting: Meeting): Meeting | undefined {
  const startedAt = meeting.startedAt || new Date().toISOString();
  return store.updateMeeting(meeting.id, {
    status: 'joining',
    startedAt,
    joinedAt: undefined,
    endedAt: undefined,
    error: undefined,
    detail: undefined,
    stopRequestedAt: undefined,
    ...(meeting.transcribe ? { transcript: { status: 'capturing' as const, updatedAt: startedAt } } : {}),
  });
}

/**
 * Run one claimed meeting bot job in this process. Shared by inline server mode and the external worker.
 * The meeting should already exist and be marked `joining` by the caller (worker also marks it before claiming).
 */
export async function executeMeetingBot(meetingInput: Meeting): Promise<void> {
  const meeting = store.getMeeting(meetingInput.id) || meetingInput;
  if (activeMeetingBots.has(meeting.id)) return;
  const flow = store.getFlow(meeting.flowId);
  if (!flow) {
    store.updateMeeting(meeting.id, {
      status: 'failed',
      error: 'Demo not found for meeting bot.',
      endedAt: new Date().toISOString(),
    });
    return;
  }
  markMeetingJoining(meeting);
  const controller = new AbortController();
  activeMeetingBots.set(meeting.id, controller);
  const stopTimer = setInterval(async () => {
    if (store.postgresEnabled()) {
      await store.refreshStoreFromPostgres().catch(() => undefined);
    }
    const current = store.getMeeting(meeting.id);
    if (!current || current.status === 'cancelled' || current.stopRequestedAt) controller.abort();
  }, 500);
  if (typeof stopTimer.unref === 'function') stopTimer.unref();
  const audioChunks: Buffer[] = [];
  let audioMime = 'audio/webm';
  try {
    let audioFile: string | undefined;
    if (meeting.speakText) {
      const language = flow.language || 'en';
      if (!ttsAvailableFor(language, flow.voiceProfileId)) {
        store.updateMeeting(meeting.id, {
          botActions: {
            ...(meeting.botActions || {}),
            audio: { attempted: true, ok: false, error: `TTS is not available for ${language}.` },
          },
        });
      } else {
        try {
          const audio = await synthesize(meeting.speakText, language, flow.voiceProfileId);
          if (!audio) throw new Error('TTS returned no audio.');
          audioFile = audio.file;
        } catch (err) {
          store.updateMeeting(meeting.id, {
            botActions: {
              ...(meeting.botActions || {}),
              audio: { attempted: true, ok: false, error: (err as Error)?.message || String(err) },
            },
          });
        }
      }
    }
    const result = await runMeetingBot({
      url: meeting.meetingUrl,
      platform: meeting.platform,
      displayName: meeting.displayName || flow.presenter || 'Remona',
      durationMinutes: meeting.durationMinutes,
      signal: controller.signal,
      chatMessage: meeting.chatMessage,
      audioFile,
      shareScreen: meeting.shareScreen,
      captureAudio: Boolean(meeting.transcribe),
      onAudioChunk: (chunk, mime) => {
        audioChunks.push(chunk);
        audioMime = mime || audioMime;
      },
      onJoined: (info) => {
        const current = store.getMeeting(meeting.id);
        if (!current || current.status === 'cancelled') return;
        const detail = [info.title ? `Joined: ${info.title}` : 'Joined meeting', info.url ? `URL: ${info.url}` : '']
          .filter(Boolean)
          .join(' · ')
          .slice(0, 500);
        store.updateMeeting(meeting.id, { status: 'joined', joinedAt: new Date().toISOString(), detail });
      },
      onAction: (type, state) => {
        const current = store.getMeeting(meeting.id);
        if (!current || current.status === 'cancelled') return;
        store.updateMeeting(meeting.id, { botActions: { ...(current.botActions || {}), [type]: state } });
      },
    });
    const current = store.getMeeting(meeting.id);
    if (!current || current.status === 'cancelled') return;
    const nowIso = new Date().toISOString();
    if (result.joined) {
      store.updateMeeting(meeting.id, {
        status: 'ended',
        endedAt: nowIso,
        ...(result.stopped ? { detail: 'Left meeting (stopped by user).' } : {}),
      });
    } else if (result.stopped) {
      store.updateMeeting(meeting.id, {
        status: 'ended',
        endedAt: nowIso,
        detail: 'Stopped before joining.',
      });
    } else {
      store.updateMeeting(meeting.id, {
        status: 'failed',
        error: result.error || 'Meeting join failed.',
        endedAt: nowIso,
      });
    }
    if (!meeting.transcribe) return;
    if (!result.joined) {
      store.updateMeeting(meeting.id, {
        transcript: { status: 'unavailable', error: result.error || 'Bot did not join the meeting.', updatedAt: nowIso },
      });
      return;
    }
    const before = store.getMeeting(meeting.id);
    if (!before || before.status === 'cancelled') return;
    if (!audioChunks.length) {
      store.updateMeeting(meeting.id, {
        transcript: { status: 'unavailable', error: 'No meeting audio was captured. The meeting page may not use WebRTC audio.', updatedAt: new Date().toISOString() },
        botActions: { ...(before.botActions || {}), listen: { attempted: true, ok: false, error: 'No meeting audio was captured.' } },
      });
      return;
    }
    store.updateMeeting(meeting.id, {
      transcript: { status: 'transcribing', updatedAt: new Date().toISOString() },
      botActions: { ...(before.botActions || {}), listen: { attempted: true, ok: true } },
    });
    try {
      const language = flow.language || 'en';
      const hotwords = flow.sttHotwords?.length ? flow.sttHotwords : config.sttHotwords;
      const transcribed = await transcribeAudio(Buffer.concat(audioChunks), audioMime, language, hotwords);
      const text = transcribed.text.trim();
      if (!text) {
        store.updateMeeting(meeting.id, {
          transcript: { status: 'error', error: 'No speech was recognized in the meeting audio.', language, updatedAt: new Date().toISOString() },
          botActions: { ...(store.getMeeting(meeting.id)?.botActions || {}), listen: { attempted: true, ok: false, error: 'No speech was recognized.' } },
        });
        return;
      }
      const privacy = store.effectiveTeamPrivacy(meeting.teamId);
      let finalText = text;
      let redaction: any;
      if (privacy.redactionEnabled && privacy.redactTranscripts) {
        const redacted = redactText(text, privacy.redactionEntities);
        finalText = redacted.text;
        redaction = {
          at: new Date().toISOString(),
          transcripts: true,
          recording: false,
          entities: privacy.redactionEntities,
          counts: redacted.counts,
          total: redacted.total,
          recordingMode: 'none',
        };
      }
      const transcriptUpdatedAt = new Date().toISOString();
      const sentences = finalText
        .split(/(?<=[.!?])\s+/)
        .map((line) => line.trim())
        .filter(Boolean);
      const syntheticSession = {
        id: `meeting-${meeting.id}`,
        teamId: meeting.teamId,
        flowId: flow.id,
        status: 'ended',
        transcript: sentences.map((line) => ({ role: /[?]$/.test(line) ? 'user' : 'assistant', text: line, at: transcriptUpdatedAt })),
        visitor: meeting.note ? { name: meeting.note } : {},
        screensReached: [],
        summary: finalText.slice(0, 400),
        createdAt: meeting.createdAt,
        endedAt: transcriptUpdatedAt,
        durationSeconds: Math.max(0, Math.round((Date.now() - new Date(meeting.startedAt || meeting.createdAt).getTime()) / 1000)),
      } as any;
      const handoffSettings = store.getTeam(meeting.teamId)?.handoff;
      let summary = finalText.slice(0, 600);
      let handoffBrief: any;
      let deliveries: any[] = [];
      try {
        handoffBrief = await buildHandoffBrief(syntheticSession, flow, handoffSettings, { baseUrl: baseUrl() });
        if (handoffBrief?.summary) summary = handoffBrief.summary;
        if (handoffSettings && handoffDestinations(handoffSettings).any) {
          deliveries = await deliverHandoff(syntheticSession, flow, handoffBrief, handoffSettings, {
            baseUrl: baseUrl(),
            demoUrl: store.demoLink(flow),
            meetingHostUrl: `${baseUrl()}/meet/${encodeURIComponent(flow.slug || flow.token)}`,
          });
        }
      } catch {
        /* summary/handoff is best effort; transcript stays available */
      }
      store.updateMeeting(meeting.id, {
        transcript: {
          status: 'ready',
          text: finalText.slice(0, 120_000),
          language: transcribed.language || language,
          ...(redaction ? { redaction } : {}),
          updatedAt: transcriptUpdatedAt,
        },
        summary,
        ...(handoffBrief ? { handoff: handoffBrief } : {}),
        ...(deliveries.length ? { handoffDeliveries: deliveries } : {}),
      });
    } catch (err) {
      const message = (err as Error)?.message || String(err);
      store.updateMeeting(meeting.id, {
        transcript: { status: 'error', error: message.slice(0, 500), updatedAt: new Date().toISOString() },
        botActions: { ...(store.getMeeting(meeting.id)?.botActions || {}), listen: { attempted: true, ok: false, error: message.slice(0, 500) } },
      });
    }
  } catch (err) {
    if (store.getMeeting(meeting.id)) {
      store.updateMeeting(meeting.id, {
        status: 'failed',
        error: (err as Error)?.message || String(err),
        endedAt: new Date().toISOString(),
      });
    }
  } finally {
    clearInterval(stopTimer);
    activeMeetingBots.delete(meeting.id);
  }
}

/** Start a meeting bot inline or enqueue it for an external worker, depending on REMONA_MEETING_WORKER. */
export function startMeetingBot(meeting: Meeting): Meeting | undefined {
  if (activeMeetingBots.has(meeting.id)) return store.getMeeting(meeting.id);
  const flow = store.getFlow(meeting.flowId);
  if (!flow) {
    return store.updateMeeting(meeting.id, {
      status: 'failed',
      error: 'Demo not found for meeting bot.',
      endedAt: new Date().toISOString(),
    });
  }
  const prepared = markMeetingJoining(meeting);
  if (!prepared) return undefined;
  if (config.meetingWorkerMode === 'external') return prepared;
  void executeMeetingBot(prepared);
  return store.getMeeting(meeting.id);
}

/** Request a running/queued meeting bot to stop. Returns false when nothing is active/queued. */
export function stopMeetingBot(id: string): boolean {
  const controller = activeMeetingBots.get(id);
  if (controller) {
    controller.abort();
    return true;
  }
  const meeting = store.getMeeting(id);
  if (!meeting) return false;
  if (config.meetingWorkerMode === 'external' && (meeting.status === 'joining' || meeting.status === 'joined')) {
    store.updateMeeting(id, { stopRequestedAt: new Date().toISOString() });
    return true;
  }
  return false;
}

export function isMeetingBotActive(id: string): boolean {
  return activeMeetingBots.has(id);
}

export async function checkDueMeetings(): Promise<void> {
  if (!config.meetingBotEnabled) return;
  const due = store
    .listMeetings()
    .filter((m) => m.status === 'scheduled' && new Date(m.scheduledAt).getTime() <= Date.now());
  for (const meeting of due) {
    if (activeMeetingBots.has(meeting.id)) continue;
    startMeetingBot(meeting);
  }
}

/** Claim and execute one due/queued meeting (external worker poll). Returns processed=false when queue is empty. */
export async function processNextMeetingJob(): Promise<{ processed: boolean; meetingId?: string; error?: string }> {
  releaseStaleMeetingLocks();
  const now = Date.now();
  const candidates = store
    .listMeetings()
    .filter((m) => (m.status === 'joining' || (m.status === 'scheduled' && new Date(m.scheduledAt).getTime() <= now)))
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  for (const meeting of candidates) {
    if (activeMeetingBots.has(meeting.id)) continue;
    if (!claimMeetingLock(meeting.id)) continue;
    try {
      const fresh = store.getMeeting(meeting.id) || meeting;
      if (fresh.status === 'scheduled') markMeetingJoining(fresh);
      if (fresh.stopRequestedAt) {
        store.updateMeeting(fresh.id, {
          status: 'ended',
          endedAt: new Date().toISOString(),
          detail: 'Stopped before joining.',
        });
        return { processed: true, meetingId: fresh.id };
      }
      await executeMeetingBot(fresh);
      return { processed: true, meetingId: fresh.id };
    } catch (err) {
      return { processed: false, meetingId: meeting.id, error: (err as Error)?.message || String(err) };
    } finally {
      releaseMeetingLock(meeting.id);
    }
  }
  return { processed: false };
}
