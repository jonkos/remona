import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distServer = path.join(root, 'dist', 'server.js');
const chromium = process.env.CHROMIUM_PATH || '/usr/bin/chromium';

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
      const res = await fetch(`${base}/api/health`);
      if (res.ok) return await res.json();
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error('server did not become healthy');
}

function connectWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const messages = [];
    const timer = setTimeout(() => reject(new Error('WebSocket open timeout')), 10000);
    ws.addEventListener('open', () => {
      clearTimeout(timer);
      resolve({ ws, messages });
    });
    ws.addEventListener('error', (e) => {
      clearTimeout(timer);
      reject(new Error(`WebSocket error: ${e?.message || 'unknown'}`));
    });
    ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type !== 'frame' && msg.type !== 'cursor') messages.push(msg);
      } catch {
        /* ignore */
      }
    });
  });
}

async function waitFor(fn, timeoutMs = 30000, label = 'condition') {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error(`timed out waiting for ${label}`);
}

function testWav() {
  const samples = Buffer.alloc(640);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + samples.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(16000, 24);
  header.writeUInt32LE(32000, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(samples.length, 40);
  return Buffer.concat([header, samples]);
}

test('BYO is disabled in offline appliance mode and can be disabled by env', () => {
  if (!fs.existsSync(distServer)) return;
  const readConfig = (env) =>
    JSON.parse(
      spawnSync(
        process.execPath,
        ['--input-type=module', '-e', "const { config } = await import('./dist/config.js'); console.log(JSON.stringify({ offline: config.offline, byoEnabled: config.byoEnabled, byoDefaultProvider: config.byoDefaultProvider }));"],
        { cwd: root, env: { ...process.env, ...env }, encoding: 'utf8' }
      ).stdout.trim()
    );
  assert.deepEqual(readConfig({ REMONA_OFFLINE: 'on', REMONA_BYO_ENABLED: 'on' }), {
    offline: true,
    byoEnabled: false,
    byoDefaultProvider: 'openai',
  });
  assert.deepEqual(readConfig({ REMONA_OFFLINE: '', REMONA_BYO_ENABLED: 'off' }), {
    offline: false,
    byoEnabled: false,
    byoDefaultProvider: 'openai',
  });
  assert.deepEqual(readConfig({ REMONA_OFFLINE: '', REMONA_BYO_ENABLED: 'on' }), {
    offline: false,
    byoEnabled: true,
    byoDefaultProvider: 'openai',
  });
  assert.deepEqual(readConfig({ REMONA_OFFLINE: '', REMONA_BYO_ENABLED: 'on', REMONA_BYO_DEFAULT_PROVIDER: 'deepseek' }), {
    offline: false,
    byoEnabled: true,
    byoDefaultProvider: 'deepseek',
  });
});

test('BYO per-session key: scripted zero-spend path and opt-in LLM/TTS/STT key path', { timeout: 120000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run `pnpm build` first');
    return;
  }
  if (!fs.existsSync(chromium)) {
    t.skip(`Chromium not found at ${chromium} — set CHROMIUM_PATH to run the browser test`);
    return;
  }

  const llmKey = 'sk-byo-test-llm-1234567890';
  const ttsKey = 'sk-byo-test-tts-1234567890';
  const sttKey = 'sk-byo-test-stt-1234567890';
  const calls = [];
  const wav = testWav();
  const mock = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      calls.push({ path: req.url, auth: String(req.headers.authorization || ''), body });
      if (req.url === '/v1/chat/completions') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({ say: 'BYO live answer', action: { type: 'done' } }),
                },
              },
            ],
          })
        );
        return;
      }
      if (req.url === '/v1/audio/speech') {
        res.writeHead(200, { 'Content-Type': 'audio/wav' });
        res.end(wav);
        return;
      }
      if (req.url === '/v1/audio/transcriptions') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ text: 'hello via byo stt' }));
        return;
      }
      res.writeHead(404);
      res.end();
    });
  });
  await new Promise((resolve) => mock.listen(0, '127.0.0.1', resolve));
  const mockPort = mock.address().port;
  // 0.0.0.0 is not treated as loopback by the server, so the global LLM stays unconfigured while
  // the mock is still reachable for requests that carry a BYO key.
  const mockBase = `http://0.0.0.0:${mockPort}/v1`;

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-byo-'));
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
      CHROMIUM_PATH: chromium,
      LOG_LEVEL: 'error',
      RATE_LIMIT_ENABLED: 'off',
      REMONA_OFFLINE: '',
      REMONA_BYO_ENABLED: 'on',
      LLM_BASE_URL: mockBase,
      LLM_API_KEY: '',
      LLM_MODEL: 'byo-mock',
      DEEPSEEK_BASE_URL: mockBase,
      DEEPSEEK_MODEL: 'deepseek-mock',
      TTS_ENABLED: 'off',
      TTS_CLOUD_PROVIDER: 'auto',
      OPENAI_TTS_API_KEY: '',
      OPENAI_TTS_BASE_URL: mockBase,
      WHISPER_URL: 'http://127.0.0.1:1',
      STT_CLOUD_PROVIDER: 'auto',
      OPENAI_API_KEY: '',
      OPENAI_STT_API_KEY: '',
      OPENAI_STT_BASE_URL: mockBase,
      OPENAI_STT_MODEL: 'byo-whisper',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  child.stdout.on('data', (d) => (logs += d.toString()));
  child.stderr.on('data', (d) => (logs += d.toString()));
  const jsonHeaders = { 'Content-Type': 'application/json' };

  try {
    const health = await waitHealth(base);
    assert.equal(health.llmConfigured, false);
    assert.equal(health.tts.enabled, false);
    assert.equal(health.stt.enabled, false);
    assert.equal(health.byo.enabled, true);
    assert.equal(health.byo.defaultProvider, 'openai');
    assert.equal(health.byo.provider, 'openai');
    assert.deepEqual(
      health.byo.providers.map(({ id, llm, tts, stt }) => ({ id, llm, tts, stt })),
      [
        { id: 'openai', llm: true, tts: true, stt: true },
        { id: 'deepseek', llm: true, tts: false, stt: false },
      ]
    );

    const audio = Buffer.alloc(200, 1).toString('base64');
    const sttNoKey = await fetch(`${base}/api/stt`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ audio, mime: 'audio/webm' }),
    });
    assert.equal(sttNoKey.status, 503);
    const sttByo = await fetch(`${base}/api/stt`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ audio, mime: 'audio/webm', byoKey: sttKey }),
    });
    assert.equal(sttByo.status, 200, `${logs}\n${await sttByo.clone().text().catch(() => '')}`);
    assert.equal((await sttByo.json()).text, 'hello via byo stt');
    const sttCall = calls.find((c) => c.path === '/v1/audio/transcriptions');
    assert.equal(sttCall?.auth, `Bearer ${sttKey}`);

    const ttsNoKey = await fetch(`${base}/api/tts`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ text: 'hello without key', language: 'en' }),
    });
    assert.equal(ttsNoKey.status, 404);
    const ttsByo = await fetch(`${base}/api/tts`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ text: 'hello with byo tts', language: 'en', byoKey: ttsKey }),
    });
    assert.equal(ttsByo.status, 200, `${logs}\n${await ttsByo.clone().text().catch(() => '')}`);
    assert.equal(Buffer.from(await ttsByo.arrayBuffer()).toString('ascii', 0, 4), 'RIFF');
    const ttsCall = calls.find((c) => c.path === '/v1/audio/speech');
    assert.equal(ttsCall?.auth, `Bearer ${ttsKey}`);
    calls.length = 0;

    // Reject malformed key without calling a provider; the agent stays ready for a valid retry.
    const patchLlm = await fetch(`${base}/api/flows/acme-demo`, {
      method: 'PATCH',
      headers: jsonHeaders,
      body: JSON.stringify({ agentMode: 'llm' }),
    });
    assert.equal(patchLlm.status, 200);
    const llmSession = await (await fetch(`${base}/api/flows/acme-demo/sessions`, { method: 'POST' })).json();
    const conn = await connectWs(`ws://127.0.0.1:${port}${llmSession.wsUrl}`);
    try {
      await waitFor(
        () => conn.messages.some((m) => m.type === 'state' && m.status === 'ready'),
        25000,
        'agent ready'
      );
      const beforeCalls = calls.length;
      conn.ws.send(JSON.stringify({ type: 'start', language: 'en', byoKey: 'bad key' }));
      await waitFor(
        () => conn.messages.some((m) => m.type === 'error' && /API key/i.test(String(m.message))),
        10000,
        'invalid BYO key error'
      );
      await waitFor(
        () => conn.messages.filter((m) => m.type === 'state' && m.status === 'ready').length >= 2,
        10000,
        'agent ready after invalid key'
      );
      assert.equal(calls.length, beforeCalls, 'invalid key must not call a provider');

      conn.ws.send(JSON.stringify({ type: 'start', language: 'en', byoKey: llmKey }));
      await waitFor(
        () => conn.messages.some((m) => m.type === 'assistant_message' && /BYO live answer/.test(m.text)),
        30000,
        'BYO LLM answer'
      );
      const llmCall = calls.find((c) => c.path === '/v1/chat/completions');
      assert.equal(llmCall?.auth, `Bearer ${llmKey}`, 'LLM call must use the visitor key');
      const speechCalls = calls.filter((c) => c.path === '/v1/audio/speech');
      assert.ok(speechCalls.length >= 1, 'session TTS should use the BYO key');
      assert.ok(speechCalls.every((c) => c.auth === `Bearer ${llmKey}`), 'session TTS must use the same visitor key');
      assert.equal(JSON.parse(llmCall.body).model, 'byo-mock');
    } finally {
      conn.ws.close();
    }

    // DeepSeek BYO: LLM goes to the DeepSeek endpoint/model, while TTS/STT stay off.
    calls.length = 0;
    const deepseekKey = 'sk-ds-test-1234567890';
    const dsSession = await (await fetch(`${base}/api/flows/acme-demo/sessions`, { method: 'POST' })).json();
    const connDs = await connectWs(`ws://127.0.0.1:${port}${dsSession.wsUrl}`);
    try {
      await waitFor(
        () => connDs.messages.some((m) => m.type === 'state' && m.status === 'ready'),
        25000,
        'deepseek agent ready'
      );
      connDs.ws.send(JSON.stringify({ type: 'start', language: 'en', byoKey: deepseekKey, byoProvider: 'deepseek' }));
      await waitFor(
        () => connDs.messages.some((m) => m.type === 'assistant_message' && /BYO live answer/.test(m.text)),
        30000,
        'BYO DeepSeek answer'
      );
      const dsCall = calls.find((c) => c.path === '/v1/chat/completions');
      assert.equal(dsCall?.auth, `Bearer ${deepseekKey}`, 'DeepSeek LLM call must use the visitor key');
      assert.equal(JSON.parse(dsCall.body).model, 'deepseek-mock', 'DeepSeek provider must use the DeepSeek model');
      assert.equal(
        calls.filter((c) => c.path === '/v1/audio/speech' || c.path === '/v1/audio/transcriptions').length,
        0,
        'DeepSeek session must not call OpenAI TTS/STT'
      );
      const ttsDs = await fetch(`${base}/api/tts`, {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({ text: 'deepseek has no tts', language: 'en', byoKey: deepseekKey, byoProvider: 'deepseek' }),
      });
      assert.equal(ttsDs.status, 404);
      const audio = Buffer.alloc(200, 1).toString('base64');
      const sttDs = await fetch(`${base}/api/stt`, {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({ audio, mime: 'audio/webm', byoKey: deepseekKey, byoProvider: 'deepseek' }),
      });
      assert.equal(sttDs.status, 503);
      assert.equal(
        calls.filter((c) => c.path === '/v1/audio/speech' || c.path === '/v1/audio/transcriptions').length,
        0,
        'DeepSeek key must never be sent to OpenAI audio endpoints'
      );
    } finally {
      connDs.ws.close();
    }

    // Scripted path with no key must not touch LLM, TTS or STT providers.
    const patchScripted = await fetch(`${base}/api/flows/acme-demo`, {
      method: 'PATCH',
      headers: jsonHeaders,
      body: JSON.stringify({ agentMode: 'scripted' }),
    });
    assert.equal(patchScripted.status, 200);
    calls.length = 0;
    const scriptedSession = await (await fetch(`${base}/api/flows/acme-demo/sessions`, { method: 'POST' })).json();
    const conn2 = await connectWs(`ws://127.0.0.1:${port}${scriptedSession.wsUrl}`);
    try {
      await waitFor(
        () => conn2.messages.some((m) => m.type === 'state' && m.status === 'ready'),
        25000,
        'scripted ready'
      );
      conn2.ws.send(JSON.stringify({ type: 'start', language: 'en' }));
      await waitFor(
        () => conn2.messages.filter((m) => m.type === 'state' && m.status === 'ready').length >= 2,
        30000,
        'scripted start finished'
      );
      conn2.ws.send(JSON.stringify({ type: 'user_message', text: 'What does pricing include?' }));
      await waitFor(
        () => conn2.messages.some((m) => m.type === 'assistant_message' && m.text !== ''),
        15000,
        'scripted answer'
      );
      assert.equal(calls.length, 0, 'scripted/no-key demo must make zero provider calls');
    } finally {
      conn2.ws.close();
    }

    const dbFile = path.join(dataDir, 'db.json');
    const persisted = fs.existsSync(dbFile) ? fs.readFileSync(dbFile, 'utf8') : '';
    for (const key of [llmKey, ttsKey, sttKey]) {
      assert.equal(persisted.includes(key), false, 'BYO key must never be persisted');
      assert.equal(logs.includes(key), false, 'BYO key must never be logged');
    }
  } catch (err) {
    if (logs) console.error('server logs:\n' + logs);
    throw err;
  } finally {
    await new Promise((resolve) => mock.close(resolve));
    child.kill('SIGTERM');
    await Promise.race([new Promise((r) => child.once('exit', r)), new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
