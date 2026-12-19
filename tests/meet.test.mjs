import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distServer = path.join(root, 'dist', 'server.js');
const chromium = process.env.CHROMIUM_PATH || '/usr/bin/chromium';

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
      if (res.ok) return await res.json();
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error('server did not become healthy');
}

test('Meeting host mode: page, QR, calendar ICS and tracked join link', { timeout: 60000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run `pnpm build` first');
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opendemo-meet-'));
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
      LLM_API_KEY: '',
      TTS_ENABLED: 'off',
      LOG_LEVEL: 'error',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => {
    stderr += d.toString();
  });

  try {
    await waitHealth(base);

    // SPA route serves the host app shell.
    const pageRes = await fetch(`${base}/meet/acme-demo`);
    assert.equal(pageRes.status, 200);
    assert.match(pageRes.headers.get('content-type') || '', /text\/html/);
    assert.match(await pageRes.text(), /id="root"/);

    // QR endpoint (qrencode is installed on the devbox and in the runtime image).
    const qrRes = await fetch(`${base}/api/qr?text=${encodeURIComponent(`${base}/d/acme-demo?utm_source=meeting-host`)}`);
    if (qrRes.status !== 503) {
      assert.equal(qrRes.status, 200);
      assert.match(qrRes.headers.get('content-type') || '', /image\/svg\+xml/);
      const svg = await qrRes.text();
      assert.match(svg, /<svg/);
    }

    // Calendar ICS with the tracked meeting-host link.
    const icsRes = await fetch(`${base}/api/d/acme-demo/calendar.ics?platform=zoom`);
    assert.equal(icsRes.status, 200);
    assert.match(icsRes.headers.get('content-type') || '', /text\/calendar/);
    assert.match(icsRes.headers.get('content-disposition') || '', /attachment/);
    const ics = await icsRes.text();
    assert.match(ics, /BEGIN:VCALENDAR/);
    assert.match(ics, /BEGIN:VEVENT/);
    assert.match(ics, /utm_source=meeting-host/);
    assert.match(ics, /utm_medium=zoom/);
    assert.match(ics, /page=host/);
    assert.match(ics, /SUMMARY:Acme/);
    assert.match(ics, /END:VCALENDAR/);

    assert.equal((await fetch(`${base}/api/d/no-such-demo/calendar.ics`)).status, 404);

    if (fs.existsSync(chromium)) {
      const { chromium: pw } = await import('playwright-core');
      const browser = await pw.launch({
        executablePath: chromium,
        headless: true,
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
      });
      try {
        const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
        await page.goto(`${base}/meet/acme-demo`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('.host-panel h1', { timeout: 15000 });
        assert.match(await page.locator('.host-panel h1').innerText(), /Acme/);
        const joinValue = await page.locator('.host-link-box input').inputValue();
        assert.match(joinValue, /\/d\/acme-demo\?/);
        assert.match(joinValue, /utm_source=meeting-host/);
        assert.match(joinValue, /utm_medium=meet/);
        assert.match(joinValue, /page=host/);
        const iframeSrc = await page.locator('.host-demo iframe').getAttribute('src');
        assert.match(iframeSrc || '', /embed=1/);
        const qr = page.locator('.host-qr');
        assert.ok(await qr.getAttribute('src').then((s) => String(s).includes('/api/qr?text=')));
        // Switching the meeting platform updates the tracked link and embedded demo.
        await page.locator('.host-platform', { hasText: 'Zoom' }).click();
        const zoomLink = await page.locator('.host-link-box input').inputValue();
        assert.match(zoomLink, /utm_medium=zoom/);
        assert.match(await page.locator('.host-demo iframe').getAttribute('src'), /utm_medium=zoom/);
      } finally {
        await browser.close().catch(() => {});
      }
    }
  } catch (err) {
    if (stderr) console.error('server stderr:\n' + stderr);
    throw err;
  } finally {
    child.kill('SIGTERM');
    await Promise.race([once(child, 'exit'), new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
