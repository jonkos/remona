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

test('Widget call controls: VAD sensitivity cycles and push-to-talk mode toggles + persists', { timeout: 90000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  if (!fs.existsSync(chromiumPath)) {
    t.skip('chromium is not available');
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-widget-ptt-'));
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
      LOG_LEVEL: 'error',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  let browser;
  try {
    await waitHealth(base);
    browser = await chromium.launch({ executablePath: chromiumPath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
    const context = await browser.newContext({ viewport: { width: 1100, height: 900 } });
    const page = await context.newPage();
    await page.goto(`${base}/d/acme-demo`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /Start without a microphone/i }).click({ timeout: 15000 });
    const vadBtn = page.getByRole('button', { name: /VAD:/ });
    const pttBtn = page.getByRole('button', { name: /PTT:/ });
    await vadBtn.waitFor({ timeout: 10000 });
    assert.match(await vadBtn.innerText(), /VAD: normal/);
    assert.match(await pttBtn.innerText(), /PTT: off/);
    await vadBtn.click();
    assert.match(await vadBtn.innerText(), /VAD: high/);
    await vadBtn.click();
    assert.match(await vadBtn.innerText(), /VAD: low/);
    await vadBtn.click();
    assert.match(await vadBtn.innerText(), /VAD: normal/);
    await vadBtn.click();
    await pttBtn.click();
    assert.match(await pttBtn.innerText(), /PTT: on/);
    const mic = page.getByRole('button', { name: 'Microphone' });
    assert.equal(await mic.getAttribute('title'), 'Hold to talk (push-to-talk)');

    // Settings persist across a reload (localStorage).
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /Start without a microphone/i }).click({ timeout: 15000 });
    await page.getByRole('button', { name: /PTT:/ }).waitFor({ timeout: 10000 });
    assert.match(await page.getByRole('button', { name: /VAD:/ }).innerText(), /VAD: high/);
    assert.match(await page.getByRole('button', { name: /PTT:/ }).innerText(), /PTT: on/);
  } catch (err) {
    if (stderr) console.error('server stderr:\n' + stderr);
    throw err;
  } finally {
    if (browser) await browser.close().catch(() => {});
    child.kill('SIGTERM');
    await Promise.race([new Promise((r) => child.once('exit', r)), new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
