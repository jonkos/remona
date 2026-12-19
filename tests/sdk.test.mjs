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

async function waitFor(fn, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

test('Typed embed SDK and React component: assets, inline/floating lifecycle and events', { timeout: 90000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  if (!fs.existsSync(chromiumPath)) {
    t.skip(`Chromium not found at ${chromiumPath}`);
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-sdk-'));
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
  const browser = await chromium.launch({ executablePath: chromiumPath, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  try {
    await waitHealth(base);

    // SDK assets and TypeScript declarations are served with safe content types.
    const js = await fetch(`${base}/sdk/remona.js`);
    assert.equal(js.status, 200);
    assert.match(js.headers.get('content-type') || '', /javascript/);
    assert.match(await js.text(), /Remona\.create|create: create/);
    const dts = await fetch(`${base}/sdk/remona.d.ts`);
    assert.equal(dts.status, 200);
    assert.match(await dts.text(), /interface RemonaCreateOptions/);
    const reactSource = await fetch(`${base}/sdk/react/RemonaDemo.tsx`);
    assert.equal(reactSource.status, 200);
    assert.match(await reactSource.text(), /export function RemonaDemo/);
    const reactTypes = await fetch(`${base}/sdk/react/RemonaDemo.d.ts`);
    assert.equal(reactTypes.status, 200);
    assert.match(await reactTypes.text(), /interface RemonaDemoProps/);
    const sdkReadme = await fetch(`${base}/sdk/README.md`);
    assert.equal(sdkReadme.status, 200);
    assert.match(sdkReadme.headers.get('content-type') || '', /text\/markdown/);
    assert.equal((await fetch(`${base}/sdk/missing.js`)).status, 404);

    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    await page.goto(`${base}/demo-app/`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => {
      const mount = document.createElement('div');
      mount.id = 'mount';
      mount.style.height = '640px';
      document.body.prepend(mount);
      window.scrollTo(0, 0);
    });
    await page.addScriptTag({ url: `${base}/sdk/remona.js` });
    const created = await page.evaluate(
      ({ origin }) => {
        window.__events = [];
        const embed = window.Remona.create({
          demo: 'acme-demo',
          origin,
          mount: '#mount',
          label: 'SDK inline',
          user: { email: 'sdk@example.com', name: 'SDK Tester' },
          tags: { plan: 'pro' },
        });
        ['open', 'close', 'ready', 'phase', 'start', 'end', 'lead', 'rating', 'handoff', 'message'].forEach((name) => {
          embed.on(name, (detail) => window.__events.push({ name, detail }));
        });
        window.__embed = embed;
        return {
          sdkVersion: window.Remona.version,
          mode: embed.mode,
          open: embed.isOpen,
          src: embed.iframe.src,
          title: embed.iframe.title,
          hasElement: Boolean(embed.element),
        };
      },
      { origin: base }
    );
    assert.equal(created.sdkVersion, '1.0.0');
    assert.equal(created.mode, 'inline');
    assert.equal(created.open, true);
    assert.match(created.src, new RegExp(`${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/d/acme-demo\\?`));
    assert.match(created.src, /embed=1/);
    assert.match(created.src, /email=sdk%40example\.com/);
    assert.match(created.src, /tag_plan=pro/);
    assert.equal(created.title, 'SDK inline');

    await waitFor(async () => {
      const events = await page.evaluate(() => window.__events || []);
      return events.some((event) => event.name === 'open') && events.some((event) => event.name === 'ready');
    }, 15000, 'inline SDK ready event');

    // Identify + reload updates the iframe URL context.
    const reloaded = await page.evaluate(() => {
      window.__embed.identify({ uid: 'u_sdk', email: 'reloaded@example.com', company: 'Acme' });
      window.__embed.reload();
      return window.__embed.iframe.src;
    });
    assert.match(reloaded, /uid=u_sdk/);
    assert.match(reloaded, /email=reloaded%40example\.com/);
    assert.match(reloaded, /company=Acme/);
    await waitFor(async () => {
      const events = await page.evaluate(() => window.__events || []);
      return events.filter((event) => event.name === 'ready').length >= 2;
    }, 15000, 'SDK ready after reload');

    // start() sends the start message and surfaces the call phase.
    await page.waitForTimeout(1800);
    await page.evaluate(() => window.__embed.start());
    await waitFor(async () => {
      const events = await page.evaluate(() => window.__events || []);
      return events.some((event) => event.name === 'start') && events.some((event) => event.name === 'phase' && event.detail.phase === 'call');
    }, 15000, 'SDK start event');

    // Floating launcher lifecycle.
    const floating = await page.evaluate(
      ({ origin }) => {
        window.__floatEvents = [];
        const embed = window.Remona.create({ demo: 'acme-demo', origin, label: 'Floating SDK demo' });
        ['open', 'close', 'ready'].forEach((name) => embed.on(name, (detail) => window.__floatEvents.push({ name, detail })));
        window.__float = embed;
        const launcher = document.querySelector('button[data-remona-launcher]');
        return { mode: embed.mode, label: launcher ? launcher.textContent : null, isOpen: embed.isOpen };
      },
      { origin: base }
    );
    assert.equal(floating.mode, 'floating');
    assert.equal(floating.label, 'Floating SDK demo');
    assert.equal(floating.isOpen, false);
    await page.evaluate(() => window.__float.open());
    await waitFor(async () => {
      const events = await page.evaluate(() => window.__floatEvents || []);
      return events.some((event) => event.name === 'open') && events.some((event) => event.name === 'ready');
    }, 15000, 'floating SDK open/ready');
    const shown = await page.evaluate(() => ({
      isOpen: window.__float.isOpen,
      iframe: Boolean(window.__float.iframe),
      overlayFlex: [...document.querySelectorAll('div')].some((el) => el.style.zIndex === '2147483647' && el.style.display === 'flex'),
    }));
    assert.equal(shown.isOpen, true);
    assert.equal(shown.iframe, true);
    assert.equal(shown.overlayFlex, true);
    await page.evaluate(() => window.__float.close());
    const closed = await page.evaluate(() => ({
      isOpen: window.__float.isOpen,
      events: window.__floatEvents.map((e) => e.name),
    }));
    assert.equal(closed.isOpen, false);
    assert.ok(closed.events.includes('close'));
    await page.evaluate(() => window.__float.destroy());
    const destroyed = await page.evaluate(() => ({
      launcher: Boolean(document.querySelector('button[data-remona-launcher]')),
      iframe: window.__float.iframe,
    }));
    assert.equal(destroyed.launcher, false);
    assert.equal(destroyed.iframe, null);
    assert.deepEqual(pageErrors, []);

    // Legacy embed.js still works and forwards ready/phase CustomEvents.
    const legacy = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await legacy.goto(`${base}/demo-app/`, { waitUntil: 'domcontentloaded' });
    await legacy.evaluate(({ origin }) => {
      window.__legacyEvents = [];
      window.addEventListener('remona:ready', (event) => window.__legacyEvents.push({ name: 'ready', detail: event.detail }));
      window.addEventListener('remona:phase', (event) => window.__legacyEvents.push({ name: 'phase', detail: event.detail }));
      const script = document.createElement('script');
      script.src = `${origin}/embed.js`;
      script.dataset.demo = 'acme-demo';
      script.dataset.label = 'Legacy embed';
      document.body.appendChild(script);
    }, { origin: base });
    await legacy.waitForSelector('button[data-remona-launcher]');
    await legacy.evaluate(() => {
      const launcher = document.querySelector('button[data-remona-launcher]');
      if (launcher) launcher.click();
    });
    await waitFor(async () => {
      const events = await legacy.evaluate(() => window.__legacyEvents || []);
      return events.some((event) => event.name === 'ready');
    }, 15000, 'legacy embed ready CustomEvent');
    await legacy.close();
    await page.close();
  } catch (err) {
    if (stderr) console.error('server stderr:\n' + stderr);
    throw err;
  } finally {
    await browser.close();
    child.kill('SIGTERM');
    await Promise.race([new Promise((r) => child.once('exit', r)), new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
