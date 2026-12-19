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

test('Multi-channel share kit: channel snippets, UTM links, QR and dashboard dialog', { timeout: 60000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  if (!fs.existsSync(chromiumPath)) {
    t.skip(`Chromium not found at ${chromiumPath}`);
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-share-kit-'));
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
        name: 'Share Kit "Demo" & <Test>',
        slug: 'share-kit-demo',
        product: 'Acme Invoicing',
        targetUrl: `${base}/demo-app/`,
      }),
    });
    assert.equal(flowRes.status, 201, `${stderr}\n${await flowRes.clone().text().catch(() => '')}`);
    const flow = (await flowRes.json()).flow;

    const kitRes = await fetch(`${base}/api/flows/${flow.id}/share-kit`);
    assert.equal(kitRes.status, 200);
    const kit = await kitRes.json();
    const c = kit.channels;
    assert.equal(kit.flow.url, `${base}/d/share-kit-demo`);
    assert.match(c.website, /\/embed\.js/);
    assert.match(c.website, /data-demo="share-kit-demo"/);
    assert.match(c.inline, /data-mount="#demo"/);
    assert.match(c.email, /utm_source=email/);
    assert.match(c.email, /&amp;|<Test>|&lt;Test&gt;/);
    assert.match(c.slack, /utm_source=slack/);
    assert.match(c.slack, /<http:\/\/127\.0\.0\.1:\d+\/d\/share-kit-demo\?[^|]+\|/);
    assert.match(c.teams, /utm_source=teams/);
    assert.match(c.teams, /\[Share Kit "Demo" & <Test> — live interactive demo\]\(/);
    assert.match(c.whatsapp, /utm_source=whatsapp/);
    assert.match(c.sms, /utm_source=sms/);
    assert.match(c.qr, /^\/api\/qr\?text=/);
    assert.match(c.qrUrl, /utm_source=qr/);
    assert.equal(c.direct, `${base}/d/share-kit-demo`);
    assert.equal(c.tracking.qr, c.qrUrl);

    const qrRes = await fetch(`${base}${c.qr}`);
    if (qrRes.status === 200) {
      assert.match(qrRes.headers.get('content-type') || '', /image\/svg\+xml/);
      assert.match(await qrRes.text(), /<svg/);
    } else {
      assert.equal(qrRes.status, 503);
    }

    const missing = await fetch(`${base}/api/flows/missing/share-kit`);
    assert.equal(missing.status, 404);

    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e)));
    await page.goto(`${base}/admin`, { waitUntil: 'networkidle' });
    await page.waitForSelector('.demo-grid', { timeout: 15000 });
    await page
      .locator('.demo-card', { hasText: 'Share Kit' })
      .getByRole('button', { name: 'Embed' })
      .click();
    await page.waitForSelector('text=Share & embed', { timeout: 10000 });
    await page.waitForSelector('text=Email signature (HTML)', { timeout: 10000 });
    await page.waitForSelector('.dash-qr', { timeout: 10000 });
    await page.waitForFunction(
      () => document.querySelector('.dash-share-kit')?.textContent?.includes('utm_source=email'),
      undefined,
      { timeout: 10000 }
    );
    await page.waitForFunction(
      () => {
        const img = document.querySelector('.dash-qr');
        return Boolean(img && img.complete && img.naturalWidth > 0);
      },
      undefined,
      { timeout: 10000 }
    );
    const qrLoaded = await page.evaluate(() => {
      const img = document.querySelector('.dash-qr');
      return img ? img.complete && img.naturalWidth > 0 : false;
    });
    assert.equal(qrLoaded, true, 'QR code image loads in the share dialog');
    assert.match(await page.locator('.dash-share-kit').innerText(), /Slack message/);
    assert.match(await page.locator('.dash-share-kit').innerText(), /Microsoft Teams message/);
    assert.match(await page.locator('.dash-share-kit').innerText(), /WhatsApp/);
    assert.match(await page.locator('.dash-share-kit').innerText(), /QR code/);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.equal(overflow, 0, 'share dialog should not overflow horizontally');
    assert.deepEqual(pageErrors, []);
    await page.screenshot({ path: '/tmp/remona-share-kit.png', fullPage: false });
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
