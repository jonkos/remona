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
const browserPath = process.env.CHROMIUM_PATH || '/usr/bin/chromium';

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

test('Marketing site: home, pricing, docs, claim form and mobile navigation', { timeout: 90000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  if (!fs.existsSync(browserPath)) {
    t.skip(`Chromium not found at ${browserPath}`);
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-site-'));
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
  const browser = await chromium.launch({ executablePath: browserPath, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  try {
    await waitHealth(base);
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${base}/`, { waitUntil: 'networkidle' });
    assert.match(await page.title(), /Remona/);
    assert.match(await page.locator('h1').innerText(), /Live AI agents that demo and onboard users on your real product\./);
    assert.match(await page.locator('.site-nav').innerText(), /How it works/);
    assert.match(await page.locator('.site-nav').innerText(), /Use cases/);
    assert.match(await page.locator('.site-nav').innerText(), /Industries/);
    assert.match(await page.locator('.site-problem-triptych-section').innerText(), /Software is faster to build/);
    assert.match(await page.locator('.site-stack-grid').innerText(), /HubSpot/);
    assert.match(await page.locator('.site-channels-grid').innerText(), /Zoom, Meet and Teams/);
    await page.locator('.site-nav-menu summary').first().click();
    assert.match(await page.locator('.site-dropdown').first().innerText(), /Sales enablement/);
    await page.locator('.site-nav-menu summary').first().click();
    assert.ok((await page.locator('.site-feature-card').count()) >= 6, 'feature bento is rendered');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, 'home has no horizontal overflow');

    await page.goto(`${base}/pricing`, { waitUntil: 'networkidle' });
    assert.equal(await page.locator('.site-price-card').count(), 4, 'four pricing cards');
    assert.match(await page.locator('.site-price-card.featured').innerText(), /\$99/);

    await page.goto(`${base}/docs`, { waitUntil: 'networkidle' });
    assert.equal(await page.locator('.site-doc-block').count(), 6, 'six documentation blocks');
    assert.match(await page.locator('#embed').innerText(), /embed\.js/);
    assert.match(await page.locator('#sandbox').innerText(), /confirm/);

    for (const [route, expected] of [
      ['/pre-sales', /Every lead gets a live demo before the first call/],
      ['/post-sales', /Every new customer gets a live guide to first value/],
      ['/getting-started', /Get your first demo/],
      ['/use-cases', /One agent for the moments when someone needs to see the product/],
      ['/solutions/sales-enablement', /New reps ramp on the real product/],
      ['/industries', /Every product has a first workflow/],
      ['/industries/accounting', /To the first bank reconciliation/],
    ]) {
      await page.goto(`${base}${route}`, { waitUntil: 'networkidle' });
      assert.match(await page.locator('h1').innerText(), expected, `${route} renders its hero`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, `${route} has no horizontal overflow`);
    }

    await page.goto(`${base}/claim?plan=pro`, { waitUntil: 'networkidle' });
    assert.equal(await page.locator('.site-claim-form select').inputValue(), 'pro');
    await page.locator('input').nth(0).fill('Ana Petrović');
    await page.locator('input[type="email"]').fill('ana@example.com');
    await page.locator('textarea').fill('The buyer should see how to create their first invoice.');
    await page.getByRole('button', { name: 'Send request' }).click();
    await page.waitForSelector('.site-claim-success', { timeout: 8000 });
    assert.match(await page.locator('.site-claim-success').innerText(), /Request sent/);
    const requests = await (await fetch(`${base}/api/change-requests`)).json();
    assert.ok(requests.requests.some((r) => r.kind === 'demo' && r.email === 'ana@example.com' && /first invoice/.test(r.message)));

    const mobile = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await mobile.goto(`${base}/`, { waitUntil: 'networkidle' });
    assert.equal(await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, 'mobile home has no horizontal overflow');
    await mobile.getByRole('button', { name: 'Open menu' }).click();
    assert.match(await mobile.locator('.site-mobile-menu').innerText(), /Pricing/);
    await mobile.locator('.site-mobile-menu').getByText('Pricing', { exact: true }).click();
    await mobile.waitForLoadState('networkidle');
    assert.match(await mobile.title(), /Pricing/);

    assert.deepEqual(errors, [], 'no uncaught page errors');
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
