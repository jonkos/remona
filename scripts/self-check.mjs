#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const homeDir = os.homedir();
const args = process.argv.slice(2);
const appliance = args.includes('--appliance');
const offline = args.includes('--offline') || appliance;
const urlArg = args.find((a) => a.startsWith('--url='));
const base = (
  urlArg?.slice('--url='.length) ||
  process.env.REMONA_URL ||
  process.env.OPENDEMO_URL ||
  process.env.PUBLIC_URL ||
  `http://127.0.0.1:${process.env.PORT || 8787}`
).replace(/\/$/, '');

let failed = 0;
let warned = 0;
function report(name, ok, detail = '', required = true) {
  const mark = ok ? 'PASS' : required ? 'FAIL' : 'WARN';
  console.log(`[${mark}] ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) {
    if (required) failed += 1;
    else warned += 1;
  }
}
function hasCommand(cmd, args = ['--version']) {
  try {
    execFileSync(cmd, args, { stdio: 'ignore', timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

console.log(`Remona self-check${offline ? ' (offline)' : ` — ${base}`}`);
const nodeMajor = Number(process.versions.node.split('.')[0]);
report('Node.js >= 22', nodeMajor >= 22, process.versions.node);
report('Server build (dist/server.js)', fs.existsSync(path.join(root, 'dist', 'server.js')), 'run pnpm build if missing');
report('Web build (web/dist/index.html)', fs.existsSync(path.join(root, 'web', 'dist', 'index.html')), 'run pnpm build if missing');
report('Chromium executable', fs.existsSync(process.env.CHROMIUM_PATH || '/usr/bin/chromium'), process.env.CHROMIUM_PATH || '/usr/bin/chromium');
report('ffmpeg', hasCommand('ffmpeg', ['-version']), 'needed for recordings, highlights and promo videos');
report('qrencode', hasCommand('qrencode', ['--version']), 'needed for meeting host QR codes', false);
report('psql', hasCommand('psql', ['--version']), 'needed only when DATABASE_URL is set', false);

if (appliance) {
  const truthy = (v) => ['1', 'true', 'on', 'yes'].includes(String(v || '').toLowerCase());
  report('Offline mode (REMONA_OFFLINE=on)', truthy(process.env.REMONA_OFFLINE || process.env.OPENDEMO_OFFLINE), 'blocks cloud LLM/TTS/CRM/email/billing egress');
  const kokoroModel = process.env.TTS_KOKORO_MODEL || path.join(root, 'models', 'kokoro', 'kokoro-v1.0.onnx');
  const kokoroVoices = process.env.TTS_KOKORO_VOICES || path.join(root, 'models', 'kokoro', 'voices-v1.0.bin');
  const piperModel = process.env.TTS_MODEL_SR || path.join(root, 'models', 'piper', 'sr_RS-serbski_institut-medium.onnx');
  report('Kokoro English model', fs.existsSync(kokoroModel) && fs.existsSync(kokoroVoices), kokoroModel, false);
  report('Piper Serbian model', fs.existsSync(piperModel), piperModel, false);
  const ttsPython = process.env.TTS_PYTHON || path.join(root, '.venv-tts', 'bin', 'python');
  const piperBin = process.env.TTS_PIPER_BIN || path.join(root, '.venv-tts', 'bin', 'piper');
  report('Local TTS runtime', fs.existsSync(ttsPython) && fs.existsSync(piperBin), path.dirname(ttsPython), false);
  const whisperBin = process.env.WHISPER_BIN || path.join(homeDir, 'src', 'whisper.cpp', 'build', 'bin', 'whisper-server');
  const whisperModel = process.env.WHISPER_MODEL || path.join(homeDir, '.local', 'share', 'sveska', 'models', 'ggml-small-q5_1.bin');
  report('Whisper STT binary/model', fs.existsSync(whisperBin) && fs.existsSync(whisperModel), `${whisperBin} / ${whisperModel}`, false);
  const llamaDir = process.env.LLAMA_CPP_DIR || path.join(homeDir, 'projekti', 'llama.cpp');
  const llmModelPath = process.env.LLM_MODEL_PATH || path.join(llamaDir, 'models', 'Qwen2.5-3B-Instruct-Q4_K_M.gguf');
  report('llama.cpp server/model', fs.existsSync(path.join(llamaDir, 'build', 'bin', 'llama-server')) && fs.existsSync(llmModelPath), llmModelPath, false);
  const dataDir = process.env.DATA_DIR || path.join(root, 'data');
  let dataOk = false;
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.accessSync(dataDir, fs.constants.W_OK);
    dataOk = true;
  } catch {
    /* report below */
  }
  report('Data directory writable', dataOk, dataDir);
  console.log('Appliance note: TTS, Whisper and llama.cpp are optional warnings; Node, Chromium, ffmpeg, builds and writable data are required.');
}

if (offline) {
  console.log(`Offline checks done — ${failed} failed, ${warned} warnings`);
  process.exit(failed ? 1 : 0);
}

try {
  const res = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const h = await res.json();
  report('Health endpoint', h.ok === true, `${base}/api/health`);
  report('Local TTS', Boolean(h.tts?.enabled), h.tts ? `${h.tts.engine}${h.tts.cloned ? ' + ZipVoice clone' : ''}` : 'no tts info', false);
  report('Whisper STT', Boolean(h.stt?.enabled), h.stt ? (h.stt.enabled ? 'reachable' : 'not reachable — widget falls back to browser speech') : 'no stt info', false);
  report('LLM configured', Boolean(h.llmConfigured), h.llmConfigured ? String(h.model || 'configured') : 'scripted + retrieval mode', false);
  report('Auth required', Boolean(h.auth?.required), h.auth ? `${h.auth.users} user(s)` : '', false);
  report('Postgres mirror', Boolean(h.postgres), h.postgres ? 'active' : 'using local JSON store', false);
  report('Rate limits', Boolean(h.rateLimit?.enabled), h.rateLimit ? `${h.rateLimit.backend} backend` : 'unknown', false);
  console.log(`Health: demos=${h.demos ?? '?'} tts=${h.tts?.engine || 'off'} stt=${h.stt?.enabled ? 'on' : 'off'} auth=${h.auth?.required ? 'on' : 'off'}`);
} catch (err) {
  report('Health endpoint', false, `${base}/api/health: ${err.message}`, true);
}
console.log(`Self-check done — ${failed} failed, ${warned} warnings`);
process.exit(failed ? 1 : 0);
