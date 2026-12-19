import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distServer = path.join(root, 'dist', 'server.js');

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const port = srv.address().port;
      srv.close(() => resolve(port));
    });
  });
}

async function waitHealth(base, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if ((await fetch(`${base}/api/health`)).ok) return;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not become healthy');
}

function makeWav(seconds = 0.15, sampleRate = 24000) {
  const samples = Math.floor(seconds * sampleRate);
  const dataSize = samples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);
  return buf;
}

test('Cloud TTS: OpenAI provider for any language and ElevenLabs for Serbian, English primary', { timeout: 90000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const wav = makeWav();
  const openaiCalls = [];
  const elevenCalls = [];
  const mock = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const url = new URL(req.url || '/', 'http://mock');
      if (url.pathname === '/v1/audio/speech') {
        openaiCalls.push({ headers: req.headers, body: JSON.parse(body || '{}') });
        res.writeHead(200, { 'Content-Type': 'audio/wav' });
        res.end(wav);
        return;
      }
      if (url.pathname.startsWith('/v1/text-to-speech/')) {
        elevenCalls.push({ headers: req.headers, url: url.toString(), body: JSON.parse(body || '{}') });
        res.writeHead(200, { 'Content-Type': 'audio/mpeg' });
        res.end(wav);
        return;
      }
      res.writeHead(404);
      res.end('not found');
    });
  });
  await new Promise((resolve) => mock.listen(0, '127.0.0.1', resolve));
  const mockBase = `http://127.0.0.1:${mock.address().port}`;

  const spawnRemona = async (extraEnv) => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-tts-cloud-'));
    const port = await freePort();
    const base = `http://127.0.0.1:${port}`;
    const child = spawn(process.execPath, [distServer], {
      cwd: root,
      env: {
        ...process.env,
        PORT: String(port),
        HOST: '127.0.0.1',
        PUBLIC_URL: base,
        DATA_DIR: dataDir,
        TTS_ENABLED: 'auto',
        TTS_CLOUD_PROVIDER: 'auto',
        LLM_API_KEY: '',
        RATE_LIMIT_ENABLED: 'off',
        LOG_LEVEL: 'error',
        ...extraEnv,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stderr = '';
    child.stderr.on('data', (d) => (stderr += d.toString()));
    await waitHealth(base);
    return { child, base, dataDir, getStderr: () => stderr };
  };

  const stop = async ({ child, dataDir }) => {
    child.kill('SIGTERM');
    await Promise.race([new Promise((r) => child.once('exit', r)), new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    fs.rmSync(dataDir, { recursive: true, force: true });
  };

  try {
    // OpenAI TTS: explicit provider, works with English and German (cloud language coverage).
    const openai = await spawnRemona({
      TTS_CLOUD_PROVIDER: 'openai',
      OPENAI_TTS_API_KEY: 'test-openai-key',
      OPENAI_TTS_BASE_URL: `${mockBase}/v1`,
      OPENAI_TTS_MODEL: 'gpt-4o-mini-tts',
      OPENAI_TTS_VOICE: 'alloy',
    });
    try {
      const health = await (await fetch(`${openai.base}/api/health`)).json();
      assert.equal(health.tts.cloud.provider, 'openai');
      assert.equal(health.tts.primary, 'en');
      const enRes = await fetch(`${openai.base}/api/tts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'Hello, this is Remona.' }),
      });
      assert.equal(enRes.status, 200, `${openai.getStderr()}\n${await enRes.clone().text().catch(() => '')}`);
      assert.equal(enRes.headers.get('x-tts-engine'), 'openai');
      assert.equal(enRes.headers.get('content-type'), 'audio/wav');
      const enBuf = Buffer.from(await enRes.arrayBuffer());
      assert.equal(enBuf.toString('ascii', 0, 4), 'RIFF');
      const body = openaiCalls[0].body;
      assert.equal(openaiCalls[0].headers.authorization, 'Bearer test-openai-key');
      assert.equal(body.model, 'gpt-4o-mini-tts');
      assert.equal(body.voice, 'alloy');
      assert.equal(body.input, 'Hello, this is Remona.');
      assert.equal(body.response_format, 'wav');

      const deRes = await fetch(`${openai.base}/api/tts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'Hallo, das ist Remona.', language: 'de' }),
      });
      assert.equal(deRes.status, 200);
      assert.equal(deRes.headers.get('x-tts-engine'), 'openai');
      assert.equal(openaiCalls[1].body.input, 'Hallo, das ist Remona.');
    } finally {
      await stop(openai);
    }

    // ElevenLabs TTS: Serbian is routed through the cloud provider when configured, not the weak local Piper voice.
    const eleven = await spawnRemona({
      TTS_CLOUD_PROVIDER: 'elevenlabs',
      ELEVENLABS_API_KEY: 'test-eleven-key',
      ELEVENLABS_API_BASE: mockBase,
      ELEVENLABS_MODEL_ID: 'eleven_multilingual_v2',
      ELEVENLABS_VOICE_ID: 'voice123',
    });
    try {
      const health = await (await fetch(`${eleven.base}/api/health`)).json();
      assert.equal(health.tts.cloud.provider, 'elevenlabs');
      const srRes = await fetch(`${eleven.base}/api/tts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'Zdravo, ovo je Remona.', language: 'sr' }),
      });
      assert.equal(srRes.status, 200, `${eleven.getStderr()}\n${await srRes.clone().text().catch(() => '')}`);
      assert.equal(srRes.headers.get('x-tts-engine'), 'elevenlabs');
      assert.equal(srRes.headers.get('content-type'), 'audio/wav');
      const srBuf = Buffer.from(await srRes.arrayBuffer());
      assert.equal(srBuf.toString('ascii', 0, 4), 'RIFF');
      assert.equal(elevenCalls.length, 1);
      assert.equal(elevenCalls[0].headers['xi-api-key'], 'test-eleven-key');
      assert.equal(elevenCalls[0].body.text, 'Zdravo, ovo je Remona.');
      assert.equal(elevenCalls[0].body.model_id, 'eleven_multilingual_v2');
      assert.equal(elevenCalls[0].body.language_code, 'sr');
      assert.ok(new URL(elevenCalls[0].url).pathname.startsWith('/v1/text-to-speech/voice123'));
    } finally {
      await stop(eleven);
    }
  } finally {
    await new Promise((resolve) => mock.close(resolve));
  }
});
