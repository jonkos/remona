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
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6ZQAAAABJRU5ErkJggg==';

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
    ws.addEventListener('error', (e) => {
      clearTimeout(timer);
      reject(new Error(`WebSocket error: ${e?.message || 'unknown'}`));
    });
    ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type !== 'frame') messages.push(msg);
      } catch {
        /* ignore malformed frames */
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

test('A/B auto-winner locks the winning variant and conversion funnels expose stage rates', { timeout: 90000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-ab-winner-'));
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
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  const headers = { 'Content-Type': 'application/json' };
  try {
    await waitHealth(base);
    const flowRes = await fetch(`${base}/api/flows`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: 'A/B Winner Demo',
        slug: 'ab-winner-demo',
        product: 'Acme Invoicing',
        opening: 'Original opening.',
        targetUrl: `${base}/demo-app/`,
        mode: 'mapped',
        agentMode: 'scripted',
        screens: [{ id: 's1', title: 'Home', image: PNG, hotspots: [] }],
        steps: [{ say: 'Hello from the winner demo.', action: 'done' }],
        ab: {
          enabled: true,
          openingB: 'Shorter opening for variant B.',
          ctaLabel: 'Book a call',
          ctaLabelB: 'Start free',
          autoWinner: true,
          minSessions: 5,
          minLift: 10,
          metric: 'completion',
        },
      }),
    });
    assert.equal(flowRes.status, 201, `${stderr}\n${await flowRes.clone().text().catch(() => '')}`);
    const flow = (await flowRes.json()).flow;
    assert.equal(flow.ab.autoWinner, true);
    assert.equal(flow.ab.minSessions, 5);
    assert.equal(flow.ab.minLift, 10);
    assert.ok(flow.ab.startedAt, 'experiment start timestamp recorded');

    const createSession = async (variant, source) => {
      const res = await fetch(`${base}/api/flows/${flow.id}/sessions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ variant, source: { utm_source: source } }),
      });
      assert.equal(res.status, 201, await res.clone().text().catch(() => ''));
      return (await res.json()).session;
    };

    const aSessions = [];
    const bSessions = [];
    for (let i = 0; i < 5; i++) aSessions.push(await createSession('A', 'ads'));
    for (let i = 0; i < 5; i++) bSessions.push(await createSession('B', 'email'));
    assert.ok(aSessions.every((s) => s.variant === 'A'));
    assert.ok(bSessions.every((s) => s.variant === 'B'));

    // Before any B session ends, both rates are tied — no winner yet.
    const before = await (await fetch(`${base}/api/flows/${flow.id}/ab`)).json();
    assert.equal(before.evaluation.winner, null);
    assert.equal(before.evaluation.ready, false);

    // End each B session; the 5th completion makes B a clear winner.
    for (const session of bSessions) {
      const ws = await connectWs(`ws://127.0.0.1:${port}/ws?session=${session.id}`);
      try {
        await waitFor(() => ws.messages.some((m) => m.type === 'state' && m.status === 'ready'), 10000, 'agent ready');
        ws.ws.send(JSON.stringify({ type: 'start', language: 'en' }));
        await waitFor(() => ws.messages.some((m) => m.type === 'assistant_message'), 10000, 'assistant message');
        ws.ws.send(JSON.stringify({ type: 'end' }));
        await waitFor(
          async () => {
            const res = await fetch(`${base}/api/sessions/${session.id}`);
            const data = await res.json();
            return data.session?.status === 'ended';
          },
          8000,
          'session ended'
        );
      } finally {
        try {
          ws.ws.close();
        } catch {
          /* ignore */
        }
      }
    }

    await waitFor(
      async () => {
        const data = await (await fetch(`${base}/api/flows/${flow.id}/ab`)).json();
        return data.evaluation?.winner === 'B';
      },
      8000,
      'auto winner locked'
    );
    const after = await (await fetch(`${base}/api/flows/${flow.id}/ab`)).json();
    assert.equal(after.evaluation.winner, 'B');
    assert.equal(after.evaluation.ready, true);
    assert.equal(after.evaluation.leader, 'B');
    assert.match(after.evaluation.winnerReason, /Variant B won on completion rate/);
    assert.ok(after.evaluation.winnerAt);

    // New sessions are routed to the locked winner; explicit previews still work.
    const newSession = await createSession(undefined, 'direct');
    assert.equal(newSession.variant, 'B');
    const previewA = await createSession('A', 'direct');
    assert.equal(previewA.variant, 'A');

    // Conversion funnel stages and per-variant/source breakdowns are exposed.
    const insights = await (await fetch(`${base}/api/dashboard/insights?demo=${encodeURIComponent(flow.slug)}`)).json();
    assert.ok(Array.isArray(insights.funnel.stages));
    assert.equal(insights.funnel.stages.length, 5);
    assert.equal(insights.funnel.stages[0].key, 'started');
    assert.equal(insights.funnel.started, 12);
    assert.equal(insights.funnel.stages[0].label, 'Started');
    assert.equal(insights.funnel.stages[0].rate_from_start, 100);
    assert.equal(insights.funnel.stages[2].key, 'completed');
    assert.equal(insights.funnel.stages[2].count, 5);
    assert.equal(insights.funnel.stages[2].rate_from_start, 41.7);
    assert.ok(insights.funnel.stages.every((stage) => typeof stage.conversion_from_previous === 'number'));
    assert.ok(insights.funnel_by_variant.some((row) => row.variant === 'B' && row.started === 6 && row.completed === 5));
    assert.equal(insights.funnel_by_source.length, 3);
    assert.ok(insights.funnel_by_source.some((row) => row.source === 'email' && row.started === 5));
    assert.ok(insights.funnel_by_source.some((row) => row.source === 'ads' && row.started === 5));
    assert.equal(insights.ab.winner, 'B');
    assert.equal(insights.by_variant.find((row) => row.variant === 'B').funnel.started, 6);

    // Re-evaluating an already locked winner is idempotent.
    const evalAgain = await (await fetch(`${base}/api/flows/${flow.id}/ab/evaluate`, { method: 'POST', headers, body: '{}' })).json();
    assert.equal(evalAgain.applied, false);
    assert.match(evalAgain.message, /already the locked winner/);

    // Reset clears the winner and starts a fresh experiment window.
    const resetRes = await fetch(`${base}/api/flows/${flow.id}/ab/reset`, { method: 'POST', headers, body: '{}' });
    assert.equal(resetRes.status, 200);
    const reset = await resetRes.json();
    assert.equal(reset.flow.ab.winner, undefined);
    assert.equal(reset.evaluation.winner, null);
    assert.equal(reset.evaluation.ready, false);
    assert.equal(reset.evaluation.variants.find((v) => v.variant === 'A').sessions, 0);
    assert.equal(reset.evaluation.variants.find((v) => v.variant === 'B').sessions, 0);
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
