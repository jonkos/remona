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

async function waitHealth(base, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${base}/api/health`);
      if (res.ok) return await res.json();
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('server did not become healthy');
}

test('Multilingual Kokoro TTS: Spanish, French and Japanese voices are available and synthesize audio', { timeout: 90000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-multitts-'));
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
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  try {
    const health = await waitHealth(base);
    if (!health.tts?.enabled) {
      t.skip('Local TTS is not available');
      return;
    }
    for (const lang of ['en', 'sr', 'es', 'fr', 'hi', 'it', 'ja', 'pt', 'zh']) {
      assert.ok(health.tts.languages.includes(lang), `expected TTS language ${lang} in ${health.tts.languages}`);
    }
    const cases = [
      { lang: 'es', voice: 'ef_dora', text: 'Hola, esto es una prueba de voz en español.' },
      { lang: 'fr', voice: 'ff_siwis', text: 'Bonjour, ceci est un test de voix en français.' },
      { lang: 'ja', voice: 'jf_alpha', text: 'こんにちは、これは音声のテストです。' },
    ];
    for (const c of cases) {
      const res = await fetch(`${base}/api/tts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: c.text, language: c.lang }),
      });
      assert.equal(res.status, 200, `${c.lang}: ${stderr}\n${await res.clone().text().catch(() => '')}`);
      assert.match(res.headers.get('content-type') || '', /audio\/wav/);
      assert.equal(res.headers.get('x-tts-engine'), 'kokoro');
      assert.equal(res.headers.get('x-tts-voice'), c.voice);
      const wav = Buffer.from(await res.arrayBuffer());
      assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
      assert.ok(wav.length > 3000, `expected audible ${c.lang} audio, got ${wav.length} bytes`);
      assert.ok(Number(res.headers.get('x-tts-duration')) > 0.5);
    }
    const bad = await fetch(`${base}/api/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Hello', language: 'xx' }),
    });
    assert.equal(bad.status, 404);
  } catch (err) {
    if (stderr) console.error('server stderr:\n' + stderr);
    throw err;
  } finally {
    child.kill('SIGTERM');
    await Promise.race([new Promise((r) => child.once('exit', r)), new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
