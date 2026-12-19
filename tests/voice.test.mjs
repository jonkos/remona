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
const cloneSample = path.join(root, 'data', 'audio', '489903176b8bba9fb82ffba487e6838b.wav');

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

test('Voice profiles: Kokoro preset and ZipVoice zero-shot clone', { timeout: 180000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run `pnpm build` first');
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opendemo-voice-'));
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
      TTS_ENABLED: 'auto',
      LLM_API_KEY: '',
      LOG_LEVEL: 'error',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => {
    stderr += d.toString();
  });
  try {
    const health = await waitHealth(base);
    if (!health.tts?.enabled) {
      t.skip('Local TTS voices not installed — run scripts/setup-tts.sh');
      return;
    }
    const voices0 = await (await fetch(`${base}/api/voices`)).json();
    assert.ok(Array.isArray(voices0.profiles));
    assert.equal(voices0.engines.kokoro, true);

    // Kokoro profile with a different built-in voice + language.
    const kokoroRes = await fetch(`${base}/api/voices`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Warm English', engine: 'kokoro', language: 'en', voice: 'af_bella' }),
    });
    assert.equal(kokoroRes.status, 201);
    const kokoroProfile = (await kokoroRes.json()).profile;
    assert.equal(kokoroProfile.engine, 'kokoro');
    assert.equal(kokoroProfile.voice, 'af_bella');

    const ttsKokoro = await fetch(`${base}/api/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Hello from a voice profile.', language: 'en', voiceProfileId: kokoroProfile.id }),
    });
    assert.equal(ttsKokoro.status, 200);
    assert.equal(ttsKokoro.headers.get('x-tts-engine'), 'kokoro');
    assert.equal(ttsKokoro.headers.get('x-tts-voice'), 'Warm English');
    assert.ok((await ttsKokoro.arrayBuffer()).byteLength > 2000);

    // ZipVoice zero-shot clone with reference audio + transcript.
    if (voices0.engines.zipvoice && fs.existsSync(cloneSample)) {
      const audio = fs.readFileSync(cloneSample).toString('base64');
      const cloneRes = await fetch(`${base}/api/voices`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Serbian clone',
          engine: 'zipvoice',
          language: 'sr',
          referenceText: 'Zdravo, ovo je proba srpskog glasa pomoću ZipVoice modela.',
          audio,
          consent: true,
          consentConfirmedBy: 'qa@example.com',
        }),
      });
      assert.equal(cloneRes.status, 201, await cloneRes.clone().text().catch(() => ''));
      const cloneProfile = (await cloneRes.json()).profile;
      assert.equal(cloneProfile.engine, 'zipvoice');
      assert.match(cloneProfile.referenceAudio || '', /^voice-[a-f0-9]+\.wav$/);
      assert.ok(fs.existsSync(path.join(dataDir, 'voices', cloneProfile.referenceAudio)));

      const cloneTts = await fetch(`${base}/api/tts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: 'Zdravo, ovo je test kloniranog glasa.',
          language: 'sr',
          voiceProfileId: cloneProfile.id,
        }),
      });
      assert.equal(cloneTts.status, 200);
      assert.equal(cloneTts.headers.get('x-tts-engine'), 'zipvoice');
      assert.equal(cloneTts.headers.get('x-tts-voice'), 'Serbian clone');
      assert.ok(Number(cloneTts.headers.get('x-tts-duration')) > 0.5);
      const wav = Buffer.from(await cloneTts.arrayBuffer());
      assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
      assert.ok(wav.length > 2000);

      // Attach a profile to a flow, validate, then delete the profile and check cleanup.
      const flowRes = await fetch(`${base}/api/flows`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Cloned voice flow',
          targetUrl: `${base}/demo-app/`,
          language: 'sr',
          voiceProfileId: cloneProfile.id,
          steps: [{ say: 'Zdravo.', action: 'done' }],
        }),
      });
      assert.equal(flowRes.status, 201);
      const flow = (await flowRes.json()).flow;
      assert.equal(flow.voiceProfileId, cloneProfile.id);
      const publicFlow = await (await fetch(`${base}/api/d/${flow.id}`)).json();
      assert.equal(publicFlow.flow.voiceProfileId, cloneProfile.id);

      const badFlow = await fetch(`${base}/api/flows`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Bad voice', targetUrl: `${base}/demo-app/`, voiceProfileId: 'does-not-exist' }),
      });
      assert.equal(badFlow.status, 400);

      assert.equal((await fetch(`${base}/api/voices/${cloneProfile.id}`, { method: 'DELETE' })).status, 200);
      const afterDelete = await (await fetch(`${base}/api/flows/${flow.id}`)).json();
      assert.equal(afterDelete.flow.voiceProfileId, undefined);
      assert.equal(fs.existsSync(path.join(dataDir, 'voices', cloneProfile.referenceAudio)), false);
      assert.equal((await fetch(`${base}/api/flows/${flow.id}`, { method: 'DELETE' })).status, 200);
    }

    assert.equal((await fetch(`${base}/api/voices/${kokoroProfile.id}`, { method: 'DELETE' })).status, 200);
  } catch (err) {
    if (stderr) console.error('voice server stderr:\n' + stderr);
    throw err;
  } finally {
    child.kill('SIGTERM');
    await Promise.race([once(child, 'exit'), new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
