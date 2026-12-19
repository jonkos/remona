import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distServer = path.join(root, 'dist', 'server.js');
const chromiumPath = process.env.CHROMIUM_PATH || '/usr/bin/chromium';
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

async function waitFor(predicate, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

test('Branching/task-based demo: lobby choices, branch opening/steps/screen and session task', { timeout: 60000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  if (!fs.existsSync(chromiumPath)) {
    t.skip(`Chromium not found at ${chromiumPath}`);
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-branches-'));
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
  const browser = await chromium.launch({
    executablePath: chromiumPath,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  try {
    await waitHealth(base);
    const flowRes = await fetch(`${base}/api/flows`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Branching Demo',
        slug: 'branch-demo',
        product: 'Acme Invoicing',
        opening: 'Default opening line.',
        targetUrl: `${base}/demo-app/`,
        mode: 'mapped',
        agentMode: 'scripted',
        screens: [
          { id: 's1', title: 'Home', image: PNG, hotspots: [] },
          { id: 's2', title: 'Reminders', image: PNG, hotspots: [] },
        ],
        steps: [{ say: 'Default path line.', action: 'done' }],
        branches: [
          {
            id: 'invoice',
            label: 'Create an invoice',
            description: 'Walk through creating the first invoice.',
            task: 'Create your first invoice',
            opening: 'Let us create an invoice.',
            steps: [{ say: 'Invoice path line.', action: 'click', matchText: 's1' }, { action: 'done' }],
          },
          {
            id: 'reminders',
            label: 'Set up payment reminders',
            description: 'Show the reminders screen.',
            task: 'Set up payment reminders',
            opening: 'Let us set up reminders.',
            screenId: 's2',
            steps: [{ say: 'Reminders path line.', action: 'done' }],
          },
        ],
      }),
    });
    assert.equal(flowRes.status, 201, `${stderr}\n${await flowRes.clone().text().catch(() => '')}`);
    const flow = (await flowRes.json()).flow;
    assert.equal(flow.branches.length, 2);

    // Public flow exposes branch choices but not internal steps.
    const pubRes = await fetch(`${base}/api/d/branch-demo`);
    assert.equal(pubRes.status, 200);
    const pub = await pubRes.json();
    assert.equal(pub.flow.branches.length, 2);
    assert.equal(pub.flow.branches[0].id, 'invoice');
    assert.equal(pub.flow.branches[0].label, 'Create an invoice');
    assert.equal(pub.flow.branches[1].task, 'Set up payment reminders');
    assert.equal(pub.flow.branches[0].steps, undefined);

    // Scripted mapped agent: choosing "reminders" uses its opening, steps and target screen.
    const sessRes = await fetch(`${base}/api/d/branch-demo/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    assert.equal(sessRes.status, 201);
    const sessData = await sessRes.json();
    const ws = new WebSocket(`ws://127.0.0.1:${port}${sessData.wsUrl}`);
    const messages = [];
    ws.addEventListener('message', (ev) => {
      try {
        messages.push(JSON.parse(ev.data));
      } catch {
        /* ignore */
      }
    });
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('ws open timeout')), 10000);
      ws.addEventListener('open', () => {
        clearTimeout(timer);
        resolve();
      });
      ws.addEventListener('error', () => reject(new Error('ws error')));
    });
    try {
      await waitFor(() => messages.some((m) => m.type === 'state' && m.status === 'ready'), 10000, 'mapped agent ready');
      ws.send(JSON.stringify({ type: 'start', branch: 'reminders' }));
      await waitFor(
        () => messages.some((m) => m.type === 'assistant_message' && /Let us set up reminders\./.test(m.text)),
        10000,
        'branch opening'
      );
      await waitFor(
        () => messages.some((m) => m.type === 'assistant_message' && /Reminders path line\./.test(m.text)),
        10000,
        'branch step line'
      );
      assert.equal(
        messages.some((m) => m.type === 'assistant_message' && /Default opening line\./.test(m.text)),
        false,
        'default opening should not be used for the selected branch'
      );
      const session = (await (await fetch(`${base}/api/sessions/${sessData.session.id}`)).json()).session;
      assert.equal(session.branch, 'reminders');
      assert.equal(session.branchLabel, 'Set up payment reminders');
      assert.equal(session.task, 'Set up payment reminders');
      assert.ok(session.screensReached.includes('mapped:Reminders'), 'branch screenId jumps to the Reminders screen');
    } finally {
      ws.close();
    }

    // Lobby UI shows branch cards, lets the visitor pick one and sends it on start.
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e)));
    await page.goto(`${base}/d/branch-demo`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.od-branch', { timeout: 15000 });
    assert.equal(await page.locator('.od-branch').count(), 2);
    assert.match(await page.locator('.od-branches').innerText(), /Create an invoice/);
    assert.match(await page.locator('.od-branches').innerText(), /Set up payment reminders/);
    assert.equal(await page.locator('.od-branch.on .od-branch-label').innerText(), 'Create an invoice');
    await page.locator('.od-branch', { hasText: 'Set up payment reminders' }).click();
    assert.equal(await page.locator('.od-branch.on .od-branch-label').innerText(), 'Set up payment reminders');
    await page.screenshot({ path: '/tmp/remona-branching-lobby.png', fullPage: false });
    await page.waitForFunction(
      () => {
        const btn = [...document.querySelectorAll('button')].find((b) => /Start the demo/.test(b.textContent || ''));
        return Boolean(btn && !btn.disabled);
      },
      undefined,
      { timeout: 15000 }
    );
    await page.getByRole('button', { name: /Start the demo/ }).click();
    await waitFor(async () => {
      const list = (await (await fetch(`${base}/api/sessions?limit=10`)).json()).sessions || [];
      return list.some((s) => s.branch === 'reminders' && s.flowId === flow.id);
    }, 15000, 'UI session branch');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.equal(overflow, 0, 'lobby should not overflow horizontally');
    assert.deepEqual(pageErrors, []);
  } catch (err) {
    if (stderr) console.error('server stderr:\n' + stderr);
    throw err;
  } finally {
    await browser.close().catch(() => {});
    child.kill('SIGTERM');
    await Promise.race([new Promise((r) => child.once('exit', r)), new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
