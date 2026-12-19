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

test('E2E hotspot editor: drag, resize, add and multi-target checkboxes persist via Save demo', { timeout: 150000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  if (!fs.existsSync(chromiumPath)) {
    t.skip('chromium is not available');
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-hotspot-e2e-'));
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
  const jsonHeaders = { 'Content-Type': 'application/json' };
  let browser;
  try {
    await waitHealth(base);
    const flowRes = await fetch(`${base}/api/flows`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({
        name: 'Hotspot demo',
        slug: 'hotspot-demo',
        product: 'Hotspot product',
        targetUrl: `${base}/demo-app/`,
        language: 'en',
        steps: [],
      }),
    });
    assert.equal(flowRes.status, 201, `${stderr}\n${await flowRes.clone().text().catch(() => '')}`);
    const flow = (await flowRes.json()).flow;
    const recRes = await fetch(`${base}/api/flows/${flow.id}/screens/record`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({
        startUrl: `${base}/demo-app/`,
        actions: [{ url: `${base}/demo-app/` }, { clickText: 'Invoices' }, { clickText: 'New Invoice' }],
        setSteps: true,
      }),
    });
    assert.equal(recRes.status, 201, await recRes.clone().text().catch(() => ''));
    const rec = await recRes.json();
    assert.equal(rec.screens.length, 3);
    assert.ok(rec.screens[0].hotspots.length > 0);

    browser = await chromium.launch({ executablePath: chromiumPath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
    const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
    await page.goto(`${base}/admin`, { waitUntil: 'domcontentloaded' });
    const card = page.locator('.demo-card', { hasText: 'Hotspot demo' }).first();
    await card.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.getByRole('tab', { name: 'Screens & hotspots' }).click();
    await page.waitForSelector('.dash-hotspot-box', { timeout: 15000 });

    const firstCard = page.locator('.dash-screen-card').first();
    const firstBox = firstCard.locator('.dash-hotspot-box').first();
    const before = await fetch(`${base}/api/flows/${flow.id}`).then((r) => r.json());
    const beforeHotspot = before.flow.screens[0].hotspots[0];

    // Drag the hotspot box on the preview.
    let box = await firstBox.boundingBox();
    assert.ok(box, 'hotspot box has a bounding box');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 35, box.y + box.height / 2 + 25, { steps: 5 });
    await page.mouse.up();

    // Resize from the corner handle.
    const handle = firstCard.locator('.dash-hotspot-resize').first();
    const hb = await handle.boundingBox();
    assert.ok(hb, 'resize handle has a bounding box');
    await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
    await page.mouse.down();
    await page.mouse.move(hb.x + hb.width / 2 + 30, hb.y + hb.height / 2 + 20, { steps: 5 });
    await page.mouse.up();

    // Multi-target: check two target screens for the first hotspot.
    const checks = firstCard.locator('.dash-hotspot-edit').first().locator('input[type="checkbox"]');
    const checkCount = await checks.count();
    assert.ok(checkCount >= 2, 'expected at least two other target screens');
    await checks.nth(0).check();
    await checks.nth(1).check();

    // Add a new hotspot.
    const boxCountBefore = await firstCard.locator('.dash-hotspot-box').count();
    await firstCard.getByRole('button', { name: '+ Add hotspot' }).click();
    assert.equal(await firstCard.locator('.dash-hotspot-box').count(), boxCountBefore + 1);

    // Save demo and verify persisted geometry + multi-target + new hotspot.
    const patchPromise = page.waitForResponse(
      (r) => r.url().includes(`/api/flows/${flow.id}`) && r.request().method() === 'PATCH',
      { timeout: 15000 }
    );
    await page.getByRole('button', { name: 'Save demo' }).click();
    const patchRes = await patchPromise;
    assert.equal(patchRes.status(), 200);

    const after = await (await fetch(`${base}/api/flows/${flow.id}`)).json();
    const afterHotspot = after.flow.screens[0].hotspots.find((h) => h.id === beforeHotspot.id) || after.flow.screens[0].hotspots[0];
    assert.ok(afterHotspot.x > beforeHotspot.x + 0.02 || afterHotspot.y > beforeHotspot.y + 0.02, 'x/y moved');
    assert.ok(afterHotspot.w > beforeHotspot.w + 0.01 || afterHotspot.h > beforeHotspot.h + 0.01, 'w/h resized');
    assert.equal(afterHotspot.targets?.length, 2, 'multi-target selection saved');
    assert.ok(afterHotspot.target, 'primary target derived');
    assert.equal(after.flow.screens[0].hotspots.length, before.flow.screens[0].hotspots.length + 1);
    assert.ok(after.flow.screens[0].hotspots.every((h) => h.x >= 0 && h.y >= 0 && h.x + h.w <= 1.0001 && h.y + h.h <= 1.0001));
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
