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

test('Admin UX: command palette, demo filters and session table filters/sort', { timeout: 60000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  if (!fs.existsSync(chromiumPath)) {
    t.skip(`Chromium not found at ${chromiumPath}`);
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-admin-ux-'));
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
    const headers = { 'Content-Type': 'application/json' };
    const createFlow = async (body) => {
      const res = await fetch(`${base}/api/flows`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ targetUrl: `${base}/demo-app/`, product: 'Acme Invoicing', ...body }),
      });
      assert.equal(res.status, 201, `${stderr}\n${await res.clone().text().catch(() => '')}`);
      return (await res.json()).flow;
    };
    const live = await createFlow({ name: 'UX Filter Live', slug: 'ux-filter-live', mode: 'live', status: 'active' });
    await createFlow({ name: 'UX Filter Mapped', slug: 'ux-filter-mapped', mode: 'mapped', status: 'active' });
    await createFlow({ name: 'UX Filter Paused', slug: 'ux-filter-paused', mode: 'live', status: 'paused' });
    const sessionLive = await fetch(`${base}/api/d/${live.slug}/sessions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ visitor: { email: 'ada@example.com', name: 'Ada Lovelace' }, source: { utm_source: 'newsletter' } }),
    });
    assert.equal(sessionLive.status, 201, `${stderr}\n${await sessionLive.clone().text().catch(() => '')}`);
    const sessionOther = await fetch(`${base}/api/d/ux-filter-mapped/sessions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ source: { utm_source: 'conference' } }),
    });
    assert.equal(sessionOther.status, 201);

    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e)));
    await page.goto(`${base}/admin`, { waitUntil: 'networkidle' });
    await page.waitForSelector('.demo-grid', { timeout: 15000 });

    // Command palette opens with Ctrl+K, filters commands and navigates.
    await page.keyboard.press('Control+k');
    await page.waitForSelector('.dash-palette', { timeout: 5000 });
    assert.equal(await page.locator('.dash-palette').getAttribute('aria-label'), 'Command palette');
    await page.getByLabel('Command palette search').fill('Sessions');
    await page.waitForTimeout(100);
    assert.match(await page.locator('.dash-palette-list').innerText(), /Go to Sessions/);
    await page.screenshot({ path: '/tmp/remona-command-palette.png', fullPage: false });
    await page.keyboard.press('Enter');
    await page.waitForSelector('.dash-palette', { state: 'detached', timeout: 5000 });
    await page.waitForFunction(() => document.querySelector('.dash-head h1')?.textContent?.includes('Sessions'), undefined, { timeout: 5000 });

    // Back to Library via the palette.
    await page.keyboard.press('Control+k');
    await page.getByLabel('Command palette search').fill('Library');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('.dash-head h1')?.textContent?.includes('Library'), undefined, { timeout: 5000 });
    await page.waitForSelector('.demo-grid');

    // Library filters: search + status + mode + clear.
    await page.getByLabel('Search demos').fill('UX Filter');
    await page.waitForFunction(() => document.querySelectorAll('.demo-card').length === 3, undefined, { timeout: 5000 });
    await page.locator('.dash-filters select').nth(0).selectOption('paused');
    await page.waitForFunction(() => document.querySelectorAll('.demo-card').length === 1, undefined, { timeout: 5000 });
    assert.match(await page.locator('.demo-card').innerText(), /UX Filter Paused/);
    await page.locator('.dash-filters select').nth(1).selectOption('mapped');
    await page.waitForSelector('.dash-empty', { timeout: 5000 });
    assert.match(await page.locator('.dash-empty').innerText(), /No demos match these filters/);
    await page.getByRole('button', { name: 'Clear filters' }).first().click();
    await page.waitForFunction(() => document.querySelectorAll('.demo-card').length >= 4, undefined, { timeout: 5000 });

    // Sessions view: search by email, filter by lead status, empty state and clear, sort.
    await page.keyboard.press('Control+k');
    await page.getByLabel('Command palette search').fill('Sessions');
    await page.waitForTimeout(100);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('.dash-head h1')?.textContent?.includes('Sessions'), undefined, { timeout: 5000 });
    await page.waitForSelector('.dash-table');
    await page.getByLabel('Search sessions').fill('ada@example.com');
    await page.waitForFunction(() => document.querySelectorAll('.dash-table tbody tr').length === 1, undefined, { timeout: 5000 });
    assert.match(await page.locator('.dash-table tbody').innerText(), /Ada Lovelace/);
    await page.getByLabel('Search sessions').fill('nobody-matches-this');
    await page.waitForSelector('.dash-empty', { timeout: 5000 });
    assert.match(await page.locator('.dash-empty').innerText(), /No sessions match these filters/);
    await page.getByRole('button', { name: 'Clear filters' }).first().click();
    await page.waitForFunction(() => document.querySelectorAll('.dash-table tbody tr').length === 2, undefined, { timeout: 5000 });
    const filters = page.locator('.dash-filters select');
    await filters.nth(1).selectOption('lead');
    await page.waitForFunction(() => document.querySelectorAll('.dash-table tbody tr').length === 1, undefined, { timeout: 5000 });
    assert.match(await page.locator('.dash-table tbody').innerText(), /Ada Lovelace/);
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await filters.nth(2).selectOption('longest');
    await page.waitForFunction(() => document.querySelectorAll('.dash-table tbody tr').length === 2, undefined, { timeout: 5000 });
    assert.match(await page.locator('.dash-result-count').innerText(), /Showing 2 of 2 sessions/);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.equal(overflow, 0, 'admin should not overflow horizontally');
    assert.deepEqual(pageErrors, []);
    await page.screenshot({ path: '/tmp/remona-admin-ux.png', fullPage: false });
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
