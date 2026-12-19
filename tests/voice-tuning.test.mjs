import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distServer = path.join(root, 'dist', 'server.js');
const ttsModule = pathToFileURL(path.join(root, 'dist', 'tts.js')).href;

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
      if (res.ok) return;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error('server did not become healthy');
}

test('Pronunciation dictionary applies in one pass; Whisper hotwords reach the STT prompt', { timeout: 60000 }, async (t) => {
  const { applyPronunciations } = await import(ttsModule);
  assert.equal(
    applyPronunciations('Remona and Acme Corp, roi, Acme users', [
      { from: 'ROI', to: 'return on investment' },
      { from: 'Remona', to: 'Remona Pro' },
      { from: 'Acme Corp', to: 'Acme Corporation' },
      { from: 'Acme', to: 'ACME' },
    ]),
    'Remona Pro and Acme Corporation, return on investment, ACME users'
  );
  assert.equal(applyPronunciations('no entries', []), 'no entries');

  const inferenceBodies = [];
  const whisperPort = await freePort();
  const whisper = http.createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"status":"ok"}');
      return;
    }
    let raw = '';
    req.setEncoding('latin1');
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      inferenceBodies.push(raw);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ text: 'Hello Remona from Kolmex.' }));
    });
  });
  await new Promise((r) => whisper.listen(whisperPort, '127.0.0.1', r));

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-voice-tuning-'));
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
      WHISPER_URL: `http://127.0.0.1:${whisperPort}`,
      STT_HOTWORDS: 'GlobalTerm',
      TTS_ENABLED: 'off',
      LLM_API_KEY: '',
      LOG_LEVEL: 'error',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  const jsonHeaders = { 'Content-Type': 'application/json' };
  try {
    await waitHealth(base);
    const create = await fetch(`${base}/api/flows`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({
        name: 'Voice tuning demo',
        slug: 'voice-demo',
        product: 'Remona',
        targetUrl: `${base}/demo-app/`,
        language: 'en',
        pronunciations: [
          { from: 'Remona', to: 'Remona Pro' },
          { from: 'ROI', to: 'return on investment' },
        ],
        sttHotwords: ['Remona', 'Kolmex', 'Arriva'],
      }),
    });
    assert.equal(create.status, 201, `${stderr}\n${await create.clone().text().catch(() => '')}`);
    const flow = (await create.json()).flow;
    assert.deepEqual(flow.pronunciations, [
      { from: 'Remona', to: 'Remona Pro' },
      { from: 'ROI', to: 'return on investment' },
    ]);
    assert.deepEqual(flow.sttHotwords, ['Remona', 'Kolmex', 'Arriva']);

    const publicFlow = await (await fetch(`${base}/api/d/voice-demo`)).json();
    assert.deepEqual(publicFlow.flow.sttHotwords, ['Remona', 'Kolmex', 'Arriva']);

    const bad = await fetch(`${base}/api/flows/${flow.id}`, {
      method: 'PATCH',
      headers: jsonHeaders,
      body: JSON.stringify({ pronunciations: [{ from: '', to: 'x' }] }),
    });
    assert.equal(bad.status, 400);
    const badHot = await fetch(`${base}/api/flows/${flow.id}`, {
      method: 'PATCH',
      headers: jsonHeaders,
      body: JSON.stringify({ sttHotwords: 'not-a-list' }),
    });
    assert.equal(badHot.status, 400);

    const audio = Buffer.alloc(300, 5).toString('base64');
    const sttFlow = await fetch(`${base}/api/stt`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ audio, mime: 'audio/webm', language: 'en', flow: 'voice-demo' }),
    });
    assert.equal(sttFlow.status, 200, await sttFlow.clone().text().catch(() => ''));
    assert.equal((await sttFlow.json()).text, 'Hello Remona from Kolmex.');
    assert.equal(inferenceBodies.length, 1);
    assert.match(inferenceBodies[0], /name="prompt"/);
    assert.match(inferenceBodies[0], /Remona/);
    assert.match(inferenceBodies[0], /Kolmex/);
    assert.match(inferenceBodies[0], /Arriva/);
    assert.ok(!inferenceBodies[0].includes('GlobalTerm'), 'flow hotwords override the global default');

    const sttGlobal = await fetch(`${base}/api/stt`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ audio, mime: 'audio/webm', language: 'en' }),
    });
    assert.equal(sttGlobal.status, 200);
    assert.equal(inferenceBodies.length, 2);
    assert.match(inferenceBodies[1], /GlobalTerm/);
  } finally {
    child.kill();
    await Promise.race([new Promise((r) => child.once('exit', r)), new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await new Promise((r) => whisper.close(r));
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
