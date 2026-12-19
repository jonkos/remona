import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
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

test('Translated promo video: LLM translates captions and Serbian TTS voiceover is rendered', { timeout: 150000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const calls = [];
  const llm = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      let data = {};
      try {
        data = JSON.parse(body || '{}');
      } catch {
        /* ignore */
      }
      calls.push(data);
      const lastUser = [...(data.messages || [])].reverse().find((m) => m.role === 'user')?.content || '';
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ choices: [{ message: { content: `SR: ${lastUser}` } }] }));
    });
  });
  await new Promise((r) => llm.listen(0, '127.0.0.1', r));
  const llmPort = llm.address().port;

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-vidtrans-'));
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
      LLM_BASE_URL: `http://127.0.0.1:${llmPort}/v1`,
      LLM_API_KEY: '',
      LLM_MODEL: 'mock-translate',
      TTS_ENABLED: 'auto',
      LOG_LEVEL: 'error',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  const jsonHeaders = { 'Content-Type': 'application/json' };
  try {
    const health = await waitHealth(base);
    if (!health.tts?.languages?.includes('sr')) {
      t.skip('Serbian Piper TTS is not available on this machine');
      return;
    }
    const flowRes = await fetch(`${base}/api/flows`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({
        name: 'Translated video demo',
        product: 'Acme Invoicing',
        targetUrl: `${base}/demo-app/`,
        language: 'en',
        videoLanguage: 'sr',
        steps: [{ say: 'Create invoices in seconds.' }, { say: 'See who still owes you.' }],
      }),
    });
    assert.equal(flowRes.status, 201, await flowRes.clone().text().catch(() => ''));
    const flow = (await flowRes.json()).flow;
    assert.equal(flow.videoLanguage, 'sr');

    const start = await fetch(`${base}/api/flows/${flow.id}/video`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ formats: ['16:9'], language: 'sr' }),
    });
    assert.equal(start.status, 202, await start.clone().text().catch(() => ''));
    let job = (await start.json()).job;
    const deadline = Date.now() + 110000;
    while (Date.now() < deadline && job.status !== 'ready' && job.status !== 'failed') {
      await new Promise((r) => setTimeout(r, 500));
      job = (await (await fetch(`${base}/api/video-jobs/${job.id}`)).json()).job;
    }
    assert.equal(job.status, 'ready', `${job.error || 'video did not finish'}\n${stderr}`);
    assert.equal(job.language, 'sr');
    assert.equal(job.outputs.length, 1);
    assert.ok(calls.length >= 2, 'LLM should translate each caption');
    const systemPrompt = calls[0].messages?.find((m) => m.role === 'system')?.content || '';
    assert.match(systemPrompt, /Translate a short product-demo caption/i);
    assert.match(systemPrompt, /to sr/i);

    const srt = await (await fetch(`${base}${job.captionsUrl}`)).text();
    assert.match(srt, /SR: /);
    assert.match(srt, /Create invoices in seconds\./);
    const mp4 = await fetch(`${base}${job.outputs[0].url}`);
    assert.equal(mp4.status, 200);
    assert.match(mp4.headers.get('content-type') || '', /video\/mp4/);
    assert.ok((await mp4.arrayBuffer()).byteLength > 5000);
  } catch (err) {
    if (stderr) console.error('server stderr:\n' + stderr);
    throw err;
  } finally {
    child.kill('SIGTERM');
    await Promise.race([new Promise((r) => child.once('exit', r)), new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await new Promise((r) => llm.close(r));
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
