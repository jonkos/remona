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
    ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type !== 'frame' && msg.type !== 'cursor') messages.push(msg);
      } catch {
        /* ignore */
      }
    });
    ws.addEventListener('open', () => resolve({ ws, messages }));
    ws.addEventListener('error', () => reject(new Error('ws error')));
  });
}

async function waitFor(fn, timeoutMs = 25000, label = 'condition') {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error(`timed out waiting for ${label}`);
}

test('Hybrid agent runs scripted steps and uses LLM only to answer questions; scripted mode ignores LLM', { timeout: 90000 }, async (t) => {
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
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  say: 'Hybrid answer: Acme starts at $19.',
                  action: { type: 'click', matchText: 'New Invoice' },
                }),
              },
            },
          ],
        })
      );
    });
  });
  await new Promise((r) => llm.listen(0, '127.0.0.1', r));
  const llmPort = llm.address().port;

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-hybrid-'));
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
      LLM_MODEL: 'mock-hybrid',
      TTS_ENABLED: 'off',
      LOG_LEVEL: 'error',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  const jsonHeaders = { 'Content-Type': 'application/json' };
  try {
    const health = await waitHealth(base);
    assert.equal(health.llmConfigured, true);

    // Invalid agentMode is rejected; hybrid is saved and returned.
    const bad = await fetch(`${base}/api/flows/acme-demo`, {
      method: 'PATCH',
      headers: jsonHeaders,
      body: JSON.stringify({ agentMode: 'nonsense' }),
    });
    assert.equal(bad.status, 400);
    const patchHybrid = await fetch(`${base}/api/flows/acme-demo`, {
      method: 'PATCH',
      headers: jsonHeaders,
      body: JSON.stringify({ agentMode: 'hybrid' }),
    });
    assert.equal(patchHybrid.status, 200);
    assert.equal((await patchHybrid.json()).flow.agentMode, 'hybrid');

    const sess = await (await fetch(`${base}/api/flows/acme-demo/sessions`, { method: 'POST' })).json();
    const conn = await connectWs(`ws://127.0.0.1:${port}${sess.wsUrl}`);
    try {
      await waitFor(() => conn.messages.some((m) => m.type === 'state' && m.status === 'ready'), 25000, 'agent ready');
      conn.ws.send(JSON.stringify({ type: 'start', language: 'en' }));
      await waitFor(
        () => conn.messages.filter((m) => m.type === 'assistant_message').length >= 6,
        30000,
        'scripted opening + steps'
      );
      // Wait for the scripted turn to finish (ready state) before asking a question.
      await waitFor(
        () => conn.messages.filter((m) => m.type === 'state' && m.status === 'ready').length >= 2,
        30000,
        'scripted turn ready'
      );
      assert.equal(calls.length, 0, 'hybrid start should not call the LLM');
      assert.ok(conn.messages.some((m) => m.type === 'assistant_message' && /invoice/i.test(m.text)));

      const before = conn.messages.filter((m) => m.type === 'assistant_message').length;
      conn.ws.send(JSON.stringify({ type: 'user_message', text: 'How much does Acme cost?' }));
      await waitFor(
        () => conn.messages.some((m) => m.type === 'assistant_message' && /Hybrid answer/.test(m.text)),
        25000,
        'LLM answer'
      );
      assert.equal(calls.length, 1, 'hybrid question should call the LLM once');
      const systemPrompt = calls[0].messages.find((m) => m.role === 'system')?.content || '';
      assert.match(systemPrompt, /question-only/i);
      // The LLM tried to click "New Invoice", but answer-only mode must ignore actions.
      await new Promise((r) => setTimeout(r, 500));
      assert.equal(conn.messages.filter((m) => m.type === 'assistant_message').length, before + 1);

      // Scripted mode with an LLM configured must not call the LLM at all.
      calls.length = 0;
      const patchScripted = await fetch(`${base}/api/flows/acme-demo`, {
        method: 'PATCH',
        headers: jsonHeaders,
        body: JSON.stringify({ agentMode: 'scripted' }),
      });
      assert.equal(patchScripted.status, 200);
      const sess2 = await (await fetch(`${base}/api/flows/acme-demo/sessions`, { method: 'POST' })).json();
      const conn2 = await connectWs(`ws://127.0.0.1:${port}${sess2.wsUrl}`);
      try {
        await waitFor(() => conn2.messages.some((m) => m.type === 'state' && m.status === 'ready'), 25000, 'scripted ready');
        conn2.ws.send(JSON.stringify({ type: 'start', language: 'en' }));
        await waitFor(
          () => conn2.messages.filter((m) => m.type === 'assistant_message').length >= 6,
          30000,
          'scripted messages'
        );
        await waitFor(
          () => conn2.messages.filter((m) => m.type === 'state' && m.status === 'ready').length >= 2,
          30000,
          'scripted turn done'
        );
        conn2.ws.send(JSON.stringify({ type: 'user_message', text: 'What is the weather on Mars?' }));
        await waitFor(
          () => conn2.messages.some((m) => m.type === 'assistant_message' && /documentation/i.test(m.text)),
          15000,
          'offline answer'
        );
        assert.equal(calls.length, 0, 'scripted mode should ignore the configured LLM');
      } finally {
        conn2.ws.close();
      }
    } finally {
      conn.ws.close();
    }
  } catch (err) {
    if (stderr) console.error('server stderr:\n' + stderr);
    throw err;
  } finally {
    llm.close();
    child.kill('SIGTERM');
    await Promise.race([new Promise((r) => child.once('exit', r)), new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
