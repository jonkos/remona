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

test('Cloud STT: OpenAI-compatible transcription fallback with unreachable local Whisper', { timeout: 60000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  let calls = 0;
  let auth = '';
  const api = http.createServer((req, res) => {
    if (req.url === '/v1/audio/transcriptions' && req.method === 'POST') {
      calls += 1;
      auth = String(req.headers.authorization || '');
      req.resume();
      req.on('end', () => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ text: 'hello from cloud stt' }));
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((resolve) => api.listen(0, '127.0.0.1', resolve));
  const apiBase = `http://127.0.0.1:${api.address().port}`;

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-stt-cloud-'));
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
      TTS_ENABLED: 'off',
      LLM_API_KEY: '',
      RATE_LIMIT_ENABLED: 'off',
      LOG_LEVEL: 'error',
      WHISPER_URL: 'http://127.0.0.1:1',
      STT_CLOUD_PROVIDER: 'openai',
      OPENAI_API_KEY: 'test-openai-key',
      OPENAI_STT_BASE_URL: `${apiBase}/v1`,
      OPENAI_STT_MODEL: 'whisper-1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  try {
    await waitHealth(base);
    const health = await (await fetch(`${base}/api/health`)).json();
    assert.equal(health.stt.configured, true);
    assert.equal(health.stt.enabled, true);
    assert.equal(health.stt.cloud.provider, 'openai');
    const audio = Buffer.alloc(200, 1).toString('base64');
    const res = await fetch(`${base}/api/stt`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ audio, mime: 'audio/webm' }),
    });
    assert.equal(res.status, 200, `${stderr}\n${await res.clone().text().catch(() => '')}`);
    const data = await res.json();
    assert.equal(data.text, 'hello from cloud stt');
    assert.equal(calls, 1);
    assert.equal(auth, 'Bearer test-openai-key');
  } finally {
    await new Promise((resolve) => api.close(resolve));
    child.kill('SIGTERM');
    await Promise.race([new Promise((r) => child.once('exit', r)), new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
