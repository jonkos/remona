import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';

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

test('Streaming LLM emits assistant_delta before the finished message', { timeout: 60000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run `pnpm build` first');
    return;
  }
  const llm = http.createServer((req, res) => {
    if (req.url !== '/v1/chat/completions') {
      res.statusCode = 404;
      res.end();
      return;
    }
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const data = JSON.parse(body || '{}');
      if (!data.stream) {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ choices: [{ message: { content: '{"say":"done","action":{"type":"done"}}' } }] }));
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      const write = (content) => res.write(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`);
      write('{"say":"Welcome to the ');
      write('Acme demo.",');
      setTimeout(() => {
        write('"action":{"type":"done"}}');
        res.write('data: [DONE]\n\n');
        res.end();
      }, 450);
    });
  });
  await new Promise((resolve) => llm.listen(0, '127.0.0.1', resolve));
  const llmPort = llm.address().port;

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opendemo-stream-'));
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
      LLM_MODEL: 'mock-stream',
      TTS_ENABLED: 'off',
      LOG_LEVEL: 'error',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => {
    stderr += d.toString();
  });

  try {
    const health = await waitHealth(base);
    assert.equal(health.llmConfigured, true, 'loopback LLM needs no API key');
    const sessRes = await fetch(`${base}/api/flows/acme-demo/sessions`, { method: 'POST' });
    assert.equal(sessRes.status, 201);
    const sess = await sessRes.json();
    const ws = new WebSocket(`ws://127.0.0.1:${port}${sess.wsUrl}`);
    const events = [];
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.type !== 'frame' && msg.type !== 'cursor') events.push({ ...msg, at: Date.now() });
    });
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', () => resolve());
      ws.addEventListener('error', () => reject(new Error('ws error')));
    });
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('agent ready timeout')), 20000);
      const handler = (ev) => {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'state' && msg.status === 'ready') {
          clearTimeout(timer);
          ws.removeEventListener('message', handler);
          resolve();
        }
      };
      ws.addEventListener('message', handler);
    });
    const startIndex = events.length;
    ws.send(JSON.stringify({ type: 'start', language: 'en' }));
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      if (
        events
          .slice(startIndex)
          .some((e) => e.type === 'assistant_message' && /Welcome to the Acme demo\./.test(e.text))
      ) {
        break;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    ws.close();
    const deltas = events.filter((e) => e.type === 'assistant_delta');
    assert.ok(deltas.length > 0, 'expected assistant_delta events from the streamed say field');
    assert.match(deltas[0].text, /Welcome/);
    const messages = events.filter((e) => e.type === 'assistant_message');
    const welcomeMessage = messages.find((m) => /Welcome to the Acme demo\./.test(m.text));
    assert.ok(welcomeMessage, 'final assistant message');
    const firstDelta = deltas[0].at;
    assert.ok(firstDelta <= welcomeMessage.at, 'delta should arrive before or with the finished say');
  } catch (err) {
    if (stderr) console.error('server stderr:\n' + stderr);
    throw err;
  } finally {
    llm.close();
    child.kill('SIGTERM');
    await Promise.race([once(child, 'exit'), new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
