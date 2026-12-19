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
const poster = path.join(root, 'web', 'public', 'site', 'poster-promo.jpg');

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

function connectWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const messages = [];
    const timer = setTimeout(() => reject(new Error('WebSocket open timeout')), 10000);
    ws.addEventListener('open', () => {
      clearTimeout(timer);
      resolve({ ws, messages });
    });
    ws.addEventListener('error', () => reject(new Error('WebSocket error')));
    ws.addEventListener('message', (ev) => {
      try {
        messages.push(JSON.parse(ev.data));
      } catch {
        /* ignore */
      }
    });
  });
}

async function waitFor(predicate, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

test('LLM token metering: generate, streamed agent and findings usage', { timeout: 90000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const llmCalls = [];
  let fixtureBase = '';
  const draft = {
    name: 'Acme Token Demo',
    goal: 'Show how to create an invoice.',
    knowledge: 'Acme creates invoices and sends reminders.',
    steps: [
      { say: 'Open the new invoice page.', action: 'click', matchText: 'New Invoice' },
      { say: 'Done.', action: 'done' },
    ],
  };
  const fixture = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://fixture.local');
    if (url.pathname === '/product') {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      return res.end('<html><head><title>Acme</title></head><body><h1>Acme Invoicing</h1><a href="/pricing">Pricing</a><button>New Invoice</button></body></html>');
    }
    if (url.pathname === '/v1/chat/completions') {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        const body = JSON.parse(raw || '{}');
        const messages = body.messages || [];
        const system = String(messages.find((m) => m.role === 'system')?.content || '');
        llmCalls.push({ stream: Boolean(body.stream), system, messages });
        if (body.stream) {
          res.writeHead(200, { 'Content-Type': 'text/event-stream' });
          const content = JSON.stringify({ say: "I don't know the price yet.", action: { type: 'done' } });
          res.write(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`);
          res.write(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 9, completion_tokens: 6, total_tokens: 15 } })}\n\n`);
          res.write('data: [DONE]\n\n');
          return res.end();
        }
        const content = system.includes('You design live browser product demos')
          ? JSON.stringify(draft)
          : 'Verify the pricing page and add the exact price to approved knowledge.';
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            choices: [{ message: { content } }],
            usage: system.includes('You design live browser product demos')
              ? { prompt_tokens: 111, completion_tokens: 222, total_tokens: 333 }
              : { prompt_tokens: 40, completion_tokens: 10, total_tokens: 50 },
          })
        );
      });
      return;
    }
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('not found');
  });
  await new Promise((resolve) => fixture.listen(0, '127.0.0.1', resolve));
  fixtureBase = `http://127.0.0.1:${fixture.address().port}`;

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-token-meter-'));
  fs.mkdirSync(path.join(dataDir, 'images'), { recursive: true });
  if (fs.existsSync(poster)) fs.copyFileSync(poster, path.join(dataDir, 'images', 'screen.jpg'));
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
      RATE_LIMIT_ENABLED: 'off',
      LOG_LEVEL: 'error',
      LLM_BASE_URL: `${fixtureBase}/v1`,
      LLM_API_KEY: 'test-llm-key',
      LLM_MODEL: 'mock-model',
      LLM_CACHE: 'off',
      REMONA_API_KEY: 'test-token-key',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  const headers = { 'Content-Type': 'application/json' };
  const apiHeaders = { ...headers, Authorization: 'Bearer test-token-key' };
  try {
    await waitHealth(base);

    // 1) Non-streaming generation call records exact provider usage under generate_demo.
    const genRes = await fetch(`${base}/api/flows/generate`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ targetUrl: `${fixtureBase}/product`, goal: 'show creating an invoice', mode: 'live' }),
    });
    assert.equal(genRes.status, 201, `${stderr}\n${await genRes.clone().text().catch(() => '')}`);
    const gen = await genRes.json();
    assert.equal(gen.flow.name, 'Acme Token Demo');
    let usage = await (await fetch(`${base}/api/usage`)).json();
    assert.equal(usage.usage.tokens.prompt, 111);
    assert.equal(usage.usage.tokens.completion, 222);
    assert.equal(usage.usage.tokens.total, 333);
    assert.equal(usage.usage.tokens.requests, 1);
    assert.equal(usage.usage.tokens.estimatedRequests, 0);
    assert.equal(usage.usage.tokenSources.generate_demo.requests, 1);
    assert.equal(usage.usage.tokenSources.generate_demo.totalTokens, 333);

    // 2) Streamed agent call records usage (usage chunk in SSE) and endSession creates a finding.
    const mappedRes = await fetch(`${base}/api/flows`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: 'Token stream demo',
        slug: 'token-stream-demo',
        targetUrl: `${fixtureBase}/product`,
        mode: 'mapped',
        opening: 'Hi, let me show you Acme.',
        knowledge: 'Acme creates invoices.',
        screens: [{ id: 's1', title: 'Acme home', image: '/images/screen.jpg', url: `${fixtureBase}/product`, hotspots: [] }],
        steps: [{ action: 'done' }],
      }),
    });
    assert.equal(mappedRes.status, 201, await mappedRes.clone().text().catch(() => ''));
    const mapped = (await mappedRes.json()).flow;
    const sessRes = await fetch(`${base}/api/flows/${mapped.id}/sessions`, { method: 'POST', headers, body: '{}' });
    assert.equal(sessRes.status, 201);
    const sessData = await sessRes.json();
    const conn = await connectWs(`ws://127.0.0.1:${port}${sessData.wsUrl}`);
    try {
      await waitFor(() => conn.messages.some((m) => m.type === 'state' && m.status === 'ready'), 20000, 'mapped agent ready');
      conn.ws.send(JSON.stringify({ type: 'start', language: 'en' }));
      await new Promise((r) => setTimeout(r, 600));
      conn.ws.send(JSON.stringify({ type: 'user_message', text: 'What is the price?' }));
      await waitFor(
        () => conn.messages.some((m) => m.type === 'assistant_message' && /don't know the price/.test(m.text)),
        20000,
        'streamed assistant answer'
      );
      conn.ws.send(JSON.stringify({ type: 'end' }));
      await waitFor(async () => {
        const s = (await (await fetch(`${base}/api/sessions/${sessData.session.id}`)).json()).session;
        return s.status === 'ended';
      }, 10000, 'session ended');
    } finally {
      try {
        conn.ws.close();
      } catch {
        /* ignore */
      }
    }
    assert.ok(llmCalls.some((c) => c.stream === true), 'the mapped agent used the streaming endpoint');
    usage = await (await fetch(`${base}/api/usage`)).json();
    assert.ok(usage.usage.tokens.total >= 348, `streamed usage included, got ${usage.usage.tokens.total}`);
    assert.ok(usage.usage.tokenSources.mapped_agent?.requests >= 1, 'mapped_agent token source recorded');
    assert.ok(usage.usage.tokenSources.mapped_agent.totalTokens >= 15);

    // 3) Findings suggestions use the non-streaming endpoint and record under their source.
    const findingsRes = await fetch(`${base}/api/v1/findings?demo=token-stream-demo`, { headers: apiHeaders });
    assert.equal(findingsRes.status, 200);
    const findings = (await findingsRes.json()).findings || [];
    assert.ok(findings.length >= 1, 'the unanswerable answer created a finding');
    const suggest = await fetch(`${base}/api/findings/suggestions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ demo: mapped.slug, ids: [findings[0].id] }),
    });
    assert.equal(suggest.status, 200, `${stderr}\n${await suggest.clone().text().catch(() => '')}`);
    const suggestData = await suggest.json();
    assert.equal(suggestData.updated, 1);
    usage = await (await fetch(`${base}/api/usage`)).json();
    assert.equal(usage.usage.tokenSources.findings_suggestion.requests, 1);
    assert.equal(usage.usage.tokenSources.findings_suggestion.totalTokens, 50);
    const billing = await (await fetch(`${base}/api/billing`)).json();
    assert.equal(billing.usage.tokens.total, usage.usage.tokens.total);
    assert.equal(billing.usage.tokens.requests, usage.usage.tokens.requests);
    assert.ok(billing.usage.tokens.requests >= 3);
    assert.ok(billing.usage.tokenSources.generate_demo);
  } catch (err) {
    if (stderr) console.error('server stderr:\n' + stderr);
    throw err;
  } finally {
    await new Promise((resolve) => fixture.close(resolve));
    child.kill('SIGTERM');
    await Promise.race([new Promise((r) => child.once('exit', r)), new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
