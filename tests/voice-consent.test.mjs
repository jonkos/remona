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

test('Voice identity: cloning requires recorded consent and can be revoked', { timeout: 60000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-voice-consent-'));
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
  const headers = { 'Content-Type': 'application/json' };
  const fakeModel = Buffer.alloc(1024, 7).toString('base64');
  try {
    await waitHealth(base);
    const missing = await fetch(`${base}/api/voices`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Founder voice', engine: 'rvc', language: 'en', model: fakeModel }),
    });
    assert.equal(missing.status, 400, 'cloning without consent is refused');
    assert.match(await missing.text(), /consent/i);

    const createdRes = await fetch(`${base}/api/voices`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: 'Founder voice',
        engine: 'rvc',
        language: 'en',
        model: fakeModel,
        consent: true,
        consentConfirmedBy: 'ana@company.com',
      }),
    });
    assert.equal(createdRes.status, 201, `${stderr}\n${await createdRes.clone().text().catch(() => '')}`);
    const created = (await createdRes.json()).profile;
    assert.equal(created.consent.confirmed, true);
    assert.equal(created.consent.confirmedBy, 'ana@company.com');
    assert.ok(created.consent.confirmedAt);
    assert.ok(created.consent.statement);

    const list = await (await fetch(`${base}/api/voices`)).json();
    assert.equal(list.profiles.length, 1);
    assert.equal(list.profiles[0].consent.confirmedBy, 'ana@company.com');

    const revokeRes = await fetch(`${base}/api/voices/${created.id}/consent/revoke`, { method: 'POST' });
    assert.equal(revokeRes.status, 200);
    const revoked = (await revokeRes.json()).profile;
    assert.equal(revoked.consent.confirmed, false);
    assert.ok(revoked.consent.revokedAt);
    assert.equal(revoked.consent.revokedBy, 'workspace');

    // A revoked clone is no longer available for TTS.
    const tts = await fetch(`${base}/api/tts`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ text: 'Hello', language: 'en', voiceProfileId: created.id }),
    });
    assert.equal(tts.status, 404);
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
