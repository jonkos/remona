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
      const res = await fetch(`${base}/api/health`);
      if (res.ok) return;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error('server did not become healthy');
}

test('A/B variant overrides opening and CTA, and insights group by variant', { timeout: 60000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-ab-'));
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
  try {
    await waitHealth(base);
    const createRes = await fetch(`${base}/api/flows`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'A/B demo',
        slug: 'ab-demo',
        product: 'Acme Invoicing',
        targetUrl: `${base}/demo-app/`,
        opening: 'Original opening.',
        ctaLabel: 'Book a call',
        ctaUrl: 'https://example.com/book',
        ab: {
          enabled: true,
          openingB: 'Shorter opening for variant B.',
          ctaLabelB: 'Start free',
          ctaUrlB: 'https://example.com/signup',
        },
      }),
    });
    assert.equal(createRes.status, 201, `${stderr}\n${await createRes.clone().text().catch(() => '')}`);
    const created = await createRes.json();
    const flow = created.flow;
    assert.equal(flow.ab.enabled, true);
    assert.equal(flow.slug, 'ab-demo');

    const sessionB = await (await fetch(`${base}/api/d/${flow.slug}/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ variant: 'B' }),
    })).json();
    assert.equal(sessionB.session.variant, 'B');
    assert.equal(sessionB.flow.opening, 'Shorter opening for variant B.');
    assert.equal(sessionB.flow.ctaLabel, 'Start free');
    assert.equal(sessionB.flow.ctaUrl, 'https://example.com/signup');

    const sessionA = await (await fetch(`${base}/api/d/${flow.slug}/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ variant: 'A' }),
    })).json();
    assert.equal(sessionA.session.variant, 'A');
    assert.equal(sessionA.flow.opening, 'Original opening.');
    assert.equal(sessionA.flow.ctaLabel, 'Book a call');

    const publicInfo = await (await fetch(`${base}/api/d/${flow.slug}`)).json();
    assert.equal(publicInfo.flow.opening, 'Original opening.');

    const insights = await (await fetch(`${base}/api/dashboard/insights?demo=${encodeURIComponent(flow.slug)}`)).json();
    const rows = insights.by_variant || [];
    assert.equal(rows.length, 2);
    assert.equal(rows.find((r) => r.variant === 'A').sessions, 1);
    assert.equal(rows.find((r) => r.variant === 'B').sessions, 1);

    // Invalid variant B CTA URL is rejected.
    const badPatch = await fetch(`${base}/api/flows/${flow.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ab: { enabled: true, ctaUrlB: 'javascript:alert(1)' } }),
    });
    assert.equal(badPatch.status, 400);

    // Disabling the experiment stops variant assignment.
    const disable = await fetch(`${base}/api/flows/${flow.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ab: { enabled: false } }),
    });
    assert.equal(disable.status, 200);
    const noVariant = await (await fetch(`${base}/api/d/${flow.slug}/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ variant: 'B' }),
    })).json();
    assert.equal(noVariant.session.variant, undefined);
    assert.equal(noVariant.flow.opening, 'Original opening.');
  } finally {
    child.kill();
    await new Promise((r) => child.once('exit', r));
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
