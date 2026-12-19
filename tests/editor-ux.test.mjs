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
      if ((await fetch(`${base}/api/health`)).ok) return;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not become healthy');
}

test('Editor UX: split preview reflects form, autosave persists drafts, undo/redo works', { timeout: 60000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  if (!fs.existsSync(chromiumPath)) {
    t.skip(`Chromium not found at ${chromiumPath}`);
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-editor-ux-'));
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
        name: 'Editor UX Demo',
        slug: 'editor-ux-demo',
        product: 'Acme Invoicing',
        headline: 'Run your first invoice',
        opening: 'Original opening line.',
        targetUrl: `${base}/demo-app/`,
        screens: [{ id: 's1', title: 'Home', image: '/images/screen.png', hotspots: [] }],
      }),
    });
    assert.equal(flowRes.status, 201, `${stderr}\n${await flowRes.clone().text().catch(() => '')}`);
    const flow = (await flowRes.json()).flow;

    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e)));
    await page.goto(`${base}/admin`, { waitUntil: 'networkidle' });
    await page
      .locator('.demo-card', { hasText: 'Editor UX Demo' })
      .getByRole('button', { name: 'Edit' })
      .click();
    await page.waitForSelector('.dash-editor-preview', { timeout: 15000 });
    await page.waitForSelector('.dash-editor-save', { timeout: 15000 });

    const originalOpening = await page.getByLabel('Opening line (what the agent says first)').inputValue();
    assert.equal(originalOpening, 'Original opening line.');
    assert.match(await page.locator('.dash-preview-bubble').innerText(), /Original opening line\./);
    assert.match(await page.locator('.dash-editor-save').innerText(), /All changes saved/);

    // Unsaved form changes update the split preview immediately.
    const newOpening = 'Preview updated opening line.';
    await page.getByLabel('Opening line (what the agent says first)').fill(newOpening);
    assert.match(await page.locator('.dash-preview-bubble').innerText(), /Preview updated opening line\./);
    assert.match(await page.locator('.dash-editor-save').innerText(), /Unsaved changes|autosaving/i);

    // Autosave persists the change without clicking Save demo.
    await page.waitForFunction(
      () => /Autosaved/.test(document.querySelector('.dash-editor-save')?.textContent || ''),
      undefined,
      { timeout: 10000 }
    );
    let saved = (await (await fetch(`${base}/api/flows/${flow.id}`)).json()).flow;
    assert.equal(saved.opening, newOpening);

    // Undo restores the previous opening (form snapshot).
    await page.evaluate(() => {
      const active = document.activeElement;
      if (active && typeof active.blur === 'function') active.blur();
    });
    await page.keyboard.press('Control+z');
    assert.equal(await page.getByLabel('Opening line (what the agent says first)').inputValue(), 'Original opening line.');
    assert.match(await page.locator('.dash-preview-bubble').innerText(), /Original opening line\./);

    // Redo returns the edited opening.
    await page.keyboard.press('Control+Shift+z');
    assert.equal(await page.getByLabel('Opening line (what the agent says first)').inputValue(), newOpening);

    // Preview can be hidden and shown without losing the form.
    await page.getByRole('button', { name: 'Hide preview' }).click();
    assert.equal(await page.locator('.dash-editor-preview').count(), 0);
    await page.getByRole('button', { name: 'Show preview' }).click();
    await page.waitForSelector('.dash-editor-preview', { timeout: 5000 });
    assert.match(await page.locator('.dash-preview-bubble').innerText(), /Preview updated opening line\./);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.equal(overflow, 0, 'editor should not overflow horizontally');
    assert.deepEqual(pageErrors, []);
    await page.screenshot({ path: '/tmp/remona-editor-split-preview.png', fullPage: false });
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
