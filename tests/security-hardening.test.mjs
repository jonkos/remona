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

test('Security headers, CSP framing rules, HSTS and lead-capture rate limit', { timeout: 90000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-security-'));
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
      RATE_LIMIT_ENABLED: 'on',
      RATE_LIMIT_LEADS_PER_MIN: '2',
      LOG_LEVEL: 'error',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  const jsonHeaders = { 'Content-Type': 'application/json' };
  try {
    await waitHealth(base);
    const admin = await fetch(`${base}/admin`);
    assert.equal(admin.status, 200);
    assert.match(admin.headers.get('content-type') || '', /text\/html/);
    assert.equal(admin.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(admin.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.match(admin.headers.get('permissions-policy') || '', /microphone=\(self\)/);
    assert.equal(admin.headers.get('cross-origin-resource-policy'), 'cross-origin');
    const adminCsp = admin.headers.get('content-security-policy') || '';
    assert.match(adminCsp, /default-src 'self'/);
    assert.match(adminCsp, /object-src 'none'/);
    assert.match(adminCsp, /base-uri 'self'/);
    assert.match(adminCsp, /frame-ancestors 'self'/);
    assert.equal(admin.headers.get('strict-transport-security'), null);

    const demo = await fetch(`${base}/d/acme-demo`);
    assert.equal(demo.status, 200);
    const demoCsp = demo.headers.get('content-security-policy') || '';
    assert.match(demoCsp, /frame-ancestors \*/);
    assert.match(demoCsp, /frame-src 'self' http: https: data: blob:/);
    assert.equal(
      (await fetch(`${base}/d/acme-demo`, { headers: { 'X-Forwarded-Proto': 'https' } })).headers.get('strict-transport-security'),
      'max-age=31536000; includeSubDomains'
    );

    const apiHealth = await fetch(`${base}/api/health`);
    assert.equal(apiHealth.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(apiHealth.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.equal(apiHealth.headers.get('content-security-policy'), null);

    const embed = await fetch(`${base}/embed.js`);
    assert.equal(embed.status, 200);
    assert.equal(embed.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(embed.headers.get('cross-origin-resource-policy'), 'cross-origin');

    // Lead capture gets its own bucket and returns Retry-After when exhausted.
    const sessionRes = await fetch(`${base}/api/d/acme-demo/sessions`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ visitor: { email: 'rate@example.com', name: 'Rate Tester' } }),
    });
    assert.equal(sessionRes.status, 201, `${stderr}\n${await sessionRes.clone().text().catch(() => '')}`);
    const session = (await sessionRes.json()).session;
    const submitLead = async () =>
      fetch(`${base}/api/sessions/${session.id}/lead`, {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({ email: 'rate@example.com', name: 'Rate Tester' }),
      });
    assert.equal((await submitLead()).status, 200);
    assert.equal((await submitLead()).status, 200);
    const limited = await submitLead();
    assert.equal(limited.status, 429);
    assert.ok(Number(limited.headers.get('retry-after')) >= 1);
    assert.match((await limited.json()).error, /Too many requests/i);

    // The tracked-file secret scan is clean in the repository.
    const scan = await new Promise((resolve) => {
      const proc = spawn(process.execPath, [path.join(root, 'scripts', 'secrets-scan.mjs')], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '';
      let err = '';
      proc.stdout.on('data', (d) => (out += d.toString()));
      proc.stderr.on('data', (d) => (err += d.toString()));
      proc.on('close', (code) => resolve({ code, out, err }));
    });
    assert.equal(scan.code, 0, `${scan.err}\n${scan.out}`);
    assert.match(scan.out, /No credential patterns found/);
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
