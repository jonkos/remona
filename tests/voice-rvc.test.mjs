import test from 'node:test';
import assert from 'node:assert/strict';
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
      const res = await fetch(`${base}/api/health`);
      if (res.ok) return await res.json();
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error('server did not become healthy');
}

test('RVC voice profile workflow uploads model/index and converts a Kokoro base voice', { timeout: 90000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const rvcDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-rvc-'));
  const logPath = path.join(rvcDir, 'rvc-call.json');
  const scriptPath = path.join(rvcDir, 'fake-rvc.cjs');
  fs.writeFileSync(
    scriptPath,
    `const fs = require('fs');
const args = process.argv.slice(2);
const get = (k) => args[args.indexOf(k) + 1];
const input = get('--input');
const output = get('--output');
const log = process.env.RVC_TEST_LOG;
if (log) fs.writeFileSync(log, JSON.stringify({ args }));
if (!input || !output || !fs.existsSync(input)) process.exit(2);
fs.copyFileSync(input, output);
process.exit(0);
`
  );
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-rvc-data-'));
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
      LLM_API_KEY: '',
      LOG_LEVEL: 'error',
      RVC_DIR: rvcDir,
      RVC_PYTHON: process.execPath,
      RVC_SCRIPT: scriptPath,
      RVC_TEST_LOG: logPath,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  const jsonHeaders = { 'Content-Type': 'application/json' };
  try {
    const health = await waitHealth(base);
    if (!health.tts?.enabled || !health.tts?.languages?.includes('en')) {
      t.skip('Kokoro/TTS is not available');
      return;
    }
    assert.ok(health.tts.engines?.includes('rvc'));
    const voices = await (await fetch(`${base}/api/voices`)).json();
    assert.equal(voices.engines.rvc, true);

    const missingModel = await fetch(`${base}/api/voices`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ name: 'No model', engine: 'rvc', language: 'en' }),
    });
    assert.equal(missingModel.status, 400);
    const badPitch = await fetch(`${base}/api/voices`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ name: 'Bad pitch', engine: 'rvc', language: 'en', model: Buffer.alloc(300, 3).toString('base64'), pitch: 30 }),
    });
    assert.equal(badPitch.status, 400);

    const modelBytes = Buffer.alloc(500, 7);
    const indexBytes = Buffer.alloc(300, 9);
    const create = await fetch(`${base}/api/voices`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({
        name: 'RVC English clone',
        engine: 'rvc',
        language: 'en',
        model: modelBytes.toString('base64'),
        index: indexBytes.toString('base64'),
        baseVoice: 'af_heart',
        pitch: 2,
        description: 'Test conversion model',
        consent: true,
        consentConfirmedBy: 'qa@example.com',
      }),
    });
    assert.equal(create.status, 201, `${stderr}\n${await create.clone().text().catch(() => '')}`);
    const { profile } = await create.json();
    assert.equal(profile.engine, 'rvc');
    assert.match(profile.rvcModel, /^rvc-model-[a-f0-9]+\.pth$/);
    assert.match(profile.rvcIndex, /^rvc-index-[a-f0-9]+\.index$/);
    assert.equal(profile.baseVoice, 'af_heart');
    assert.equal(profile.rvcPitch, 2);
    assert.equal(fs.statSync(path.join(dataDir, 'voices', profile.rvcModel)).size, 500);
    assert.equal(fs.statSync(path.join(dataDir, 'voices', profile.rvcIndex)).size, 300);

    const tts = await fetch(`${base}/api/tts`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ text: 'Hello from the RVC converted voice.', language: 'en', voiceProfileId: profile.id }),
    });
    assert.equal(tts.status, 200, `${stderr}\n${await tts.clone().text().catch(() => '')}`);
    assert.equal(tts.headers.get('x-tts-engine'), 'rvc');
    assert.equal(tts.headers.get('x-tts-voice'), 'RVC English clone');
    const wav = Buffer.from(await tts.arrayBuffer());
    assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
    assert.ok(wav.length > 1000);
    const log = JSON.parse(fs.readFileSync(logPath, 'utf8'));
    const args = log.args;
    assert.ok(args.includes('--model'));
    assert.ok(args.includes('--input'));
    assert.ok(args.includes('--output'));
    assert.equal(args[args.indexOf('--pitch') + 1], '2');
    assert.ok(args.includes('--index'));
    assert.equal(args[args.indexOf('--f0-method') + 1], 'rmvpe');
    const modelArg = args[args.indexOf('--model') + 1];
    assert.ok(fs.existsSync(modelArg), 'RVC receives the uploaded model path');

    // Preview endpoint works through the same profile; deleting cleans model/index.
    const del = await fetch(`${base}/api/voices/${encodeURIComponent(profile.id)}`, { method: 'DELETE' });
    assert.equal(del.status, 200);
    assert.ok(!fs.existsSync(path.join(dataDir, 'voices', profile.rvcModel)));
    assert.ok(!fs.existsSync(path.join(dataDir, 'voices', profile.rvcIndex)));
  } catch (err) {
    if (stderr) console.error('server stderr:\n' + stderr);
    throw err;
  } finally {
    child.kill('SIGTERM');
    await Promise.race([new Promise((r) => child.once('exit', r)), new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    fs.rmSync(rvcDir, { recursive: true, force: true });
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
