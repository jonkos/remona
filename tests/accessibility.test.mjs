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

async function contrastReport(page, selectors) {
  return page.evaluate((sels) => {
    const parse = (c) => {
      const m = String(c).match(/rgba?\(([^)]+)\)/);
      if (!m) return null;
      const parts = m[1].split(',').map((s) => parseFloat(s.trim()));
      return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
    };
    const lum = (c) => {
      const f = (v) => {
        const x = v / 255;
        return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
    };
    const composite = (fg, bg) => ({
      r: fg.r * fg.a + bg.r * (1 - fg.a),
      g: fg.g * fg.a + bg.g * (1 - fg.a),
      b: fg.b * fg.a + bg.b * (1 - fg.a),
      a: 1,
    });
    const effectiveBg = (el) => {
      const layers = [];
      let node = el;
      while (node) {
        const cs = getComputedStyle(node);
        const c = parse(cs.backgroundColor);
        if (c && c.a > 0) layers.push(c);
        if (c && c.a >= 0.999) break;
        node = node.parentElement;
      }
      let bg = { r: 255, g: 255, b: 255, a: 1 };
      for (let i = layers.length - 1; i >= 0; i--) bg = composite(layers[i], bg);
      return bg;
    };
    return sels.map((sel) => {
      const el = document.querySelector(sel);
      if (!el) return { sel, missing: true };
      const cs = getComputedStyle(el);
      let fg = parse(cs.color);
      const bg = effectiveBg(el);
      if (!fg) return { sel, missing: true };
      fg = composite(fg, bg);
      const l1 = lum(fg);
      const l2 = lum(bg);
      const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      return {
        sel,
        ratio: Math.round(ratio * 100) / 100,
        color: cs.color,
        bg: `rgb(${Math.round(bg.r)}, ${Math.round(bg.g)}, ${Math.round(bg.b)})`,
        text: (el.textContent || '').trim().slice(0, 30),
      };
    });
  }, selectors);
}

test('Accessibility: landmarks, skip links, focus rings, contrast and reduced motion', { timeout: 60000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  if (!fs.existsSync(chromiumPath)) {
    t.skip(`Chromium not found at ${chromiumPath}`);
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-a11y-'));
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
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e)));

    // Site landmarks + skip link keyboard focus.
    await page.goto(`${base}/`, { waitUntil: 'networkidle' });
    assert.equal(await page.locator('main#main-content').count(), 1, 'site main landmark exists');
    assert.equal(await page.locator('.site-skip').count(), 1, 'site skip link exists');
    assert.equal(await page.locator('.site-nav').getAttribute('aria-label'), 'Main navigation');
    await page.keyboard.press('Tab');
    const siteFocus = await page.evaluate(() => {
      const el = document.activeElement;
      const cs = el ? getComputedStyle(el) : null;
      const r = el ? el.getBoundingClientRect() : null;
      return {
        cls: el?.className || '',
        top: r?.top ?? -999,
        outlineWidth: cs ? parseFloat(cs.outlineWidth) : 0,
        outlineStyle: cs?.outlineStyle || '',
      };
    });
    assert.match(String(siteFocus.cls), /site-skip/);
    assert.ok(siteFocus.top >= 0, 'skip link is visible when focused');
    assert.ok(siteFocus.outlineWidth >= 2 && siteFocus.outlineStyle !== 'none', 'skip link has a visible focus ring');

    const siteContrast = await contrastReport(page, [
      '.site-hero-lead',
      '.site-hero-trust span',
      '.site-browser-url',
      '.site-hero-switch button:not(.on)',
      '.site-session-lines b',
      '.site-footer-brand p',
      '.site-footer-title',
      '.site-footer-cols a',
      '.site-footer-bottom',
    ]);
    for (const row of siteContrast) {
      assert.equal(row.missing, undefined, `${row.sel} exists`);
      assert.ok(row.ratio >= 4.5, `${row.sel} contrast ${row.ratio} < 4.5 (${row.color} on ${row.bg})`);
    }

    // Pricing page featured plan contrast.
    await page.goto(`${base}/pricing`, { waitUntil: 'networkidle' });
    const pricingContrast = await contrastReport(page, [
      '.site-price-desc',
      '.site-price-card.featured .site-price-period',
      '.site-price-card.featured .site-price-desc',
      '.site-footer-title',
    ]);
    for (const row of pricingContrast) {
      assert.equal(row.missing, undefined, `${row.sel} exists`);
      assert.ok(row.ratio >= 4.5, `${row.sel} contrast ${row.ratio} < 4.5 (${row.color} on ${row.bg})`);
    }

    // Reduced motion disables long animations/transitions.
    await page.goto(`${base}/`, { waitUntil: 'networkidle' });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const reduced = await page.evaluate(() => {
      const el = document.querySelector('.site-live-dot');
      const cs = el ? getComputedStyle(el) : null;
      return {
        animationDuration: cs ? parseFloat(cs.animationDuration) : -1,
        scrollBehavior: getComputedStyle(document.documentElement).scrollBehavior,
      };
    });
    assert.ok(reduced.animationDuration >= 0 && reduced.animationDuration <= 0.02, 'animations are effectively disabled');
    assert.equal(reduced.scrollBehavior, 'auto', 'smooth scrolling is disabled');
    await page.emulateMedia({ reducedMotion: 'no-preference' });

    // Admin landmarks, skip link and nav focus ring.
    await page.goto(`${base}/admin`, { waitUntil: 'networkidle' });
    await page.waitForSelector('.demo-grid', { timeout: 15000 });
    assert.equal(await page.locator('main#dash-main').count(), 1, 'admin main landmark exists');
    assert.equal(await page.locator('aside.dash-side').getAttribute('aria-label'), 'Dashboard sidebar');
    assert.equal(await page.locator('.dash-nav').getAttribute('aria-label'), 'Dashboard sections');
    await page.keyboard.press('Tab');
    const adminSkip = await page.evaluate(() => {
      const el = document.activeElement;
      const r = el ? el.getBoundingClientRect() : null;
      return { cls: el?.className || '', top: r?.top ?? -999 };
    });
    assert.match(String(adminSkip.cls), /dash-skip/);
    assert.ok(adminSkip.top >= 0, 'admin skip link is visible when focused');
    await page.keyboard.press('Tab');
    const navFocus = await page.evaluate(() => {
      const el = document.activeElement;
      const cs = el ? getComputedStyle(el) : null;
      return { cls: el?.className || '', outlineWidth: cs ? parseFloat(cs.outlineWidth) : 0, outlineStyle: cs?.outlineStyle || '' };
    });
    assert.match(String(navFocus.cls), /dash-nav-item/);
    assert.ok(navFocus.outlineWidth >= 2 && navFocus.outlineStyle !== 'none', 'admin nav button has a visible focus ring');

    const adminContrast = await contrastReport(page, [
      '.dash-sub',
      '.dash-org-sub',
      '.dash-muted',
      '.dash-filters .dash-muted',
      '.dash-nav-item',
      '.dash-palette-trigger',
    ]);
    for (const row of adminContrast) {
      assert.equal(row.missing, undefined, `${row.sel} exists`);
      assert.ok(row.ratio >= 4.5, `${row.sel} contrast ${row.ratio} < 4.5 (${row.color} on ${row.bg})`);
    }

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.equal(overflow, 0, 'admin has no horizontal overflow');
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
