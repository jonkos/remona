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

test('Live handoff: a visitor can ask for a person and the session records it', { timeout: 60000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-handoff-'));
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
  const jsonHeaders = { 'Content-Type': 'application/json' };
  try {
    await waitHealth(base);
    const sess = await (await fetch(`${base}/api/d/acme-demo/sessions`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ visitor: { email: 'buyer@example.com', name: 'Buyer' } }),
    })).json();
    assert.ok(sess.session.id);
    const res = await fetch(`${base}/api/sessions/${sess.session.id}/handoff`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ reason: 'visitor_clicked' }),
    });
    assert.equal(res.status, 200, `${stderr}\n${await res.clone().text().catch(() => '')}`);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.handoff.status, 'requested');
    const saved = (await (await fetch(`${base}/api/sessions/${sess.session.id}`)).json()).session;
    assert.equal(saved.handoff.status, 'requested');
    assert.equal(saved.handoff.reason, 'visitor_clicked');
    assert.ok(saved.transcript.some((m) => m.role === 'system' && /speak with a person/i.test(m.text)));
    assert.ok(saved.intelligence, 'session summary includes lead intelligence');
    assert.equal(typeof saved.intelligence.score, 'number');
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
