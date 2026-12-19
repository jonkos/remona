import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distServer = path.join(root, 'dist', 'server.js');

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

test('Agency white-label branding and client portal', { timeout: 60000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-branding-'));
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
  try {
    await waitHealth(base);
    const json = (body) => ({ method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

    const update = await fetch(
      `${base}/api/team`,
      json({
        name: 'Northstar Studio',
        portalSlug: 'Northstar',
        branding: {
          brandName: 'Northstar Demos',
          logoUrl: 'https://cdn.example.com/northstar.svg',
          primaryColor: '#AbC',
          accentColor: '#7c3aed',
          supportEmail: 'Hello@Northstar.example',
          hidePoweredBy: true,
        },
      })
    );
    assert.equal(update.status, 200, `${stderr}\n${await update.clone().text().catch(() => '')}`);
    const team = (await update.json()).team;
    assert.equal(team.portalSlug, 'northstar', 'slug is normalized to lowercase');
    assert.equal(team.branding.brandName, 'Northstar Demos');
    assert.equal(team.branding.primaryColor, '#aabbcc', 'short hex is expanded');
    assert.equal(team.branding.supportEmail, 'hello@northstar.example');
    assert.equal(team.branding.hidePoweredBy, true);

    const teamGet = await (await fetch(`${base}/api/team`)).json();
    assert.equal(teamGet.team.portalSlug, 'northstar');
    assert.equal(teamGet.team.branding.brandName, 'Northstar Demos');

    // Create one listed demo and one private demo.
    const create = async (body) => {
      const res = await fetch(`${base}/api/flows`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      assert.equal(res.status, 201, await res.clone().text().catch(() => ''));
      return (await res.json()).flow;
    };
    const listed = await create({
      name: 'Northstar onboarding',
      slug: 'northstar-onboarding',
      product: 'Northstar Platform',
      targetUrl: `${base}/demo-app/`,
      listed: true,
      screens: [{ id: 's1', title: 'Start', image: '/images/start.png', hotspots: [] }],
    });
    await create({
      name: 'Internal demo',
      slug: 'northstar-internal',
      targetUrl: `${base}/demo-app/`,
      listed: false,
    });

    const portalRes = await fetch(`${base}/api/portal/northstar`);
    assert.equal(portalRes.status, 200);
    const portal = await portalRes.json();
    assert.equal(portal.portal.brandName, 'Northstar Demos');
    assert.equal(portal.portal.logoUrl, 'https://cdn.example.com/northstar.svg');
    assert.equal(portal.portal.primaryColor, '#aabbcc');
    assert.equal(portal.portal.accentColor, '#7c3aed');
    assert.equal(portal.portal.supportEmail, 'hello@northstar.example');
    assert.equal(portal.portal.hidePoweredBy, true);
    assert.equal(portal.demos.length, 1);
    assert.equal(portal.demos[0].slug, 'northstar-onboarding');
    assert.equal(portal.demos[0].portal.slug, 'northstar');
    assert.equal(portal.demos[0].url, `${base}/d/northstar-onboarding`);

    // Public gallery items carry the portal link too.
    const gallery = await (await fetch(`${base}/api/gallery`)).json();
    const galleryItem = gallery.demos.find((d) => d.slug === 'northstar-onboarding');
    assert.equal(galleryItem.portal.slug, 'northstar');
    assert.equal(galleryItem.portal.name, 'Northstar Demos');

    // The demo page receives the white-label branding.
    const publicFlow = (await (await fetch(`${base}/api/d/northstar-onboarding`)).json()).flow;
    assert.equal(publicFlow.branding.brandName, 'Northstar Demos');
    assert.equal(publicFlow.branding.logoUrl, 'https://cdn.example.com/northstar.svg');
    assert.equal(publicFlow.branding.primaryColor, '#aabbcc');
    assert.equal(publicFlow.branding.accentColor, '#7c3aed');
    assert.equal(publicFlow.branding.supportEmail, 'hello@northstar.example');
    assert.equal(publicFlow.branding.hidePoweredBy, true);

    // Invalid branding is rejected without corrupting the saved values.
    const badColor = await fetch(`${base}/api/team`, json({ branding: { primaryColor: 'red' } }));
    assert.equal(badColor.status, 400);
    const badLogo = await fetch(`${base}/api/team`, json({ branding: { logoUrl: 'javascript:alert(1)' } }));
    assert.equal(badLogo.status, 400);
    const badSlug = await fetch(`${base}/api/team`, json({ portalSlug: 'x' }));
    assert.equal(badSlug.status, 400);
    const afterBad = await (await fetch(`${base}/api/team`)).json();
    assert.equal(afterBad.team.branding.primaryColor, '#aabbcc');

    // Updating only the brand name keeps the slug; clearing the slug disables the portal.
    const rename = await fetch(`${base}/api/team`, json({ branding: { brandName: 'Northstar Live' } }));
    assert.equal(rename.status, 200);
    const renamed = (await rename.json()).team;
    assert.equal(renamed.portalSlug, 'northstar');
    assert.equal(renamed.branding.brandName, 'Northstar Live');
    assert.equal(renamed.branding.logoUrl, 'https://cdn.example.com/northstar.svg');

    const cleared = await fetch(`${base}/api/team`, json({ portalSlug: '' }));
    assert.equal(cleared.status, 200);
    assert.equal((await cleared.json()).team.portalSlug, undefined);
    assert.equal((await fetch(`${base}/api/portal/northstar`)).status, 404);

    // The portal page is served by the SPA shell.
    const page = await fetch(`${base}/portal/northstar`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /<div id="root">/);
  } catch (err) {
    if (stderr) console.error('server stderr:\n' + stderr);
    throw err;
  } finally {
    child.kill('SIGTERM');
    await Promise.race([new Promise((r) => child.once('exit', r)), new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
