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
      if (res.ok) return;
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

test('Findings auto-suggestions: LLM drafts a fix and apply adds it to demo knowledge', { timeout: 90000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const calls = [];
  const suggestionText = 'Add a verified answer about international weather coverage; if not a feature, state that Acme only handles invoices.';
  const llm = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      try {
        calls.push(JSON.parse(body || '{}'));
      } catch {
        calls.push({});
      }
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ choices: [{ message: { content: suggestionText } }] }));
    });
  });
  await new Promise((r) => llm.listen(0, '127.0.0.1', r));
  const llmPort = llm.address().port;

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-suggest-'));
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
      LLM_MODEL: 'mock-suggest',
      TTS_ENABLED: 'off',
      LOG_LEVEL: 'error',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  const jsonHeaders = { 'Content-Type': 'application/json' };
  try {
    await waitHealth(base);
    // Use scripted mode so only the suggestions endpoint calls the mock LLM.
    const patch = await fetch(`${base}/api/flows/acme-demo`, {
      method: 'PATCH',
      headers: jsonHeaders,
      body: JSON.stringify({ agentMode: 'scripted' }),
    });
    assert.equal(patch.status, 200);

    const sess = await (await fetch(`${base}/api/flows/acme-demo/sessions`, { method: 'POST' })).json();
    const conn = await connectWs(`ws://127.0.0.1:${port}${sess.wsUrl}`);
    try {
      await waitFor(() => conn.messages.some((m) => m.type === 'state' && m.status === 'ready'), 25000, 'ready');
      conn.ws.send(JSON.stringify({ type: 'start', language: 'en' }));
      await waitFor(
        () => conn.messages.filter((m) => m.type === 'assistant_message').length >= 6,
        30000,
        'scripted messages'
      );
      await waitFor(
        () => conn.messages.filter((m) => m.type === 'state' && m.status === 'ready').length >= 2,
        30000,
        'scripted done'
      );
      conn.ws.send(JSON.stringify({ type: 'user_message', text: 'What is the weather on Mars?' }));
      await waitFor(
        () => conn.messages.some((m) => m.type === 'assistant_message' && /documentation/i.test(m.text)),
        15000,
        'offline answer'
      );
      conn.ws.send(JSON.stringify({ type: 'end' }));
      let finding = null;
      for (let i = 0; i < 50; i++) {
        await new Promise((r) => setTimeout(r, 150));
        const data = await (await fetch(`${base}/api/findings`)).json();
        finding = (data.findings || []).find((f) => /Mars/i.test(f.text));
        if (finding) break;
      }
      assert.ok(finding, 'finding recorded for the unanswered question');
      assert.equal(finding.kind, 'unanswered');
      assert.equal(calls.length, 0, 'no LLM call yet');
    } finally {
      conn.ws.close();
    }

    const suggestRes = await fetch(`${base}/api/findings/suggestions`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ demo: 'acme-demo' }),
    });
    assert.equal(suggestRes.status, 200, `${stderr}\n${await suggestRes.clone().text().catch(() => '')}`);
    const suggested = await suggestRes.json();
    assert.ok(suggested.updated >= 1);
    const withSuggestion = suggested.findings.find((f) => /Mars/i.test(f.text));
    assert.equal(withSuggestion.suggestion, suggestionText);
    assert.equal(withSuggestion.suggestionSource, 'llm');
    assert.equal(calls.length, 1);
    const systemPrompt = calls[0].messages.find((m) => m.role === 'system')?.content || '';
    assert.match(systemPrompt, /approved knowledge/i);

    // Identical suggestions request hits the short-lived LLM response cache.
    const suggestAgain = await fetch(`${base}/api/findings/suggestions`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ demo: 'acme-demo' }),
    });
    assert.equal(suggestAgain.status, 200);
    await suggestAgain.json();
    assert.equal(calls.length, 1, 'identical prompt should reuse the LLM response cache');

    const flowBefore = (await (await fetch(`${base}/api/flows/acme-demo`)).json()).flow;
    assert.ok(!flowBefore.knowledge.includes(suggestionText));
    const applyRes = await fetch(`${base}/api/findings/${encodeURIComponent(withSuggestion.id)}/suggestion/apply`, {
      method: 'POST',
    });
    assert.equal(applyRes.status, 200, await applyRes.clone().text().catch(() => ''));
    const applied = await applyRes.json();
    assert.equal(applied.finding.handled, true);
    const flowAfter = (await (await fetch(`${base}/api/flows/acme-demo`)).json()).flow;
    assert.ok(flowAfter.knowledge.includes(suggestionText), 'suggestion appended to demo knowledge');

    // Applying without a suggestion is refused.
    const noSuggestion = { ...withSuggestion, id: 'nope' };
    assert.equal((await fetch(`${base}/api/findings/${noSuggestion.id}/suggestion/apply`, { method: 'POST' })).status, 404);
  } finally {
    child.kill();
    await Promise.race([new Promise((r) => child.once('exit', r)), new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await new Promise((r) => llm.close(r));
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
