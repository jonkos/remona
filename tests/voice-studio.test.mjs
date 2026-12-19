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
      if (res.ok) return await res.json();
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not become healthy');
}

function wavBase64(seconds, sampleRate = 8000) {
  const samples = Math.floor(seconds * sampleRate);
  const data = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++) {
    const value = Math.round(Math.sin((2 * Math.PI * 220 * i) / sampleRate) * 6000);
    data.writeInt16LE(value, i * 2);
  }
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]).toString('base64');
}

test('Voice Studio: 30–60 s sample metadata, brand voice presets, pronunciations, variants and apply', { timeout: 90000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-voice-studio-'));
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
  try {
    await waitHealth(base);

    const enProfileRes = await fetch(`${base}/api/voices`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Studio English', engine: 'kokoro', language: 'en', voice: 'af_heart' }),
    });
    assert.equal(enProfileRes.status, 201, stderr);
    const enProfile = (await enProfileRes.json()).profile;

    const srProfileRes = await fetch(`${base}/api/voices`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Studio Serbian', engine: 'piper', language: 'sr' }),
    });
    assert.equal(srProfileRes.status, 201, stderr);
    const srProfile = (await srProfileRes.json()).profile;

    const sample = wavBase64(30);
    const cloneRes = await fetch(`${base}/api/voices`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: 'Founder sample 30s',
        engine: 'zipvoice',
        language: 'en',
        referenceText: 'Hello, this is a thirty second reference sample for the founder voice.',
        audio: sample,
        consent: true,
        consentConfirmedBy: 'founder@acme.com',
      }),
    });
    assert.equal(cloneRes.status, 201, `${stderr}\n${await cloneRes.clone().text().catch(() => '')}`);
    const clone = (await cloneRes.json()).profile;
    assert.ok(clone.sampleDurationSeconds >= 29.5 && clone.sampleDurationSeconds <= 30.5, `duration ${clone.sampleDurationSeconds}`);
    assert.equal(clone.sampleQuality, 'ideal');
    assert.ok(clone.referenceAudio && fs.existsSync(path.join(dataDir, 'voices', clone.referenceAudio)));
    const voicesList = await (await fetch(`${base}/api/voices`)).json();
    assert.equal(voicesList.profiles.find((p) => p.id === clone.id).sampleQuality, 'ideal');

    // Brand voice template catalogue.
    const initial = await (await fetch(`${base}/api/brand-voices`)).json();
    assert.ok(Array.isArray(initial.voices));
    assert.equal(initial.voices.length, 0);
    assert.ok(initial.templates.length >= 4);
    assert.ok(initial.templates.some((tpl) => tpl.id === 'product-expert' && tpl.pronunciations.length > 0));
    assert.ok(initial.languages.includes('en') && initial.languages.includes('sr'));

    // Validation errors are clear.
    const noName = await fetch(`${base}/api/brand-voices`, { method: 'POST', headers, body: JSON.stringify({ language: 'en' }) });
    assert.equal(noName.status, 400);
    const badLang = await fetch(`${base}/api/brand-voices`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Bad language', language: 'xx' }),
    });
    assert.equal(badLang.status, 400);
    const badProfile = await fetch(`${base}/api/brand-voices`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Bad profile', language: 'en', voiceProfileId: 'missing-profile' }),
    });
    assert.equal(badProfile.status, 400);
    const badVariant = await fetch(`${base}/api/brand-voices`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Bad variant', language: 'en', variants: [{ language: 'sr', voiceProfileId: 'missing' }] }),
    });
    assert.equal(badVariant.status, 400);
    const badPronunciation = await fetch(`${base}/api/brand-voices`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Bad pronunciation', language: 'en', pronunciations: [{ from: '', to: 'x' }] }),
    });
    assert.equal(badPronunciation.status, 400);

    const createRes = await fetch(`${base}/api/brand-voices`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: 'Acme Brand Voice',
        description: 'Primary product demo voice',
        language: 'en',
        voiceProfileId: clone.id,
        tone: 'Warm, concise',
        sampleText: 'Hi, welcome to Acme. Let me show you how Remona works.',
        pronunciations: [
          { from: 'Remona', to: 'Reh-MOH-nah' },
          { from: 'Acme', to: 'Ack-mee' },
        ],
        variants: [{ language: 'sr', voiceProfileId: srProfile.id }],
      }),
    });
    assert.equal(createRes.status, 201, `${stderr}\n${await createRes.clone().text().catch(() => '')}`);
    const created = (await createRes.json()).voice;
    assert.equal(created.name, 'Acme Brand Voice');
    assert.equal(created.language, 'en');
    assert.equal(created.voiceProfileId, clone.id);
    assert.equal(created.tone, 'Warm, concise');
    assert.equal(created.pronunciations.length, 2);
    assert.deepEqual(created.variants, [{ language: 'sr', voiceProfileId: srProfile.id }]);

    const list = await (await fetch(`${base}/api/brand-voices`)).json();
    assert.equal(list.voices.length, 1);
    assert.equal(list.voices[0].id, created.id);

    // Patch updates pronunciations/variants/tone and accepts the newline dictionary form.
    const patchRes = await fetch(`${base}/api/brand-voices/${created.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        tone: 'Executive, direct',
        pronunciationsText: 'Acme = Ack-mee\nROI = return on investment',
        variants: [{ language: 'sr', voiceProfileId: srProfile.id }],
      }),
    });
    assert.equal(patchRes.status, 200, await patchRes.clone().text().catch(() => ''));
    const patched = (await patchRes.json()).voice;
    assert.equal(patched.tone, 'Executive, direct');
    assert.deepEqual(patched.pronunciations, [
      { from: 'Acme', to: 'Ack-mee' },
      { from: 'ROI', to: 'return on investment' },
    ]);

    // Apply primary and variant voices to demos.
    const flowRes = await fetch(`${base}/api/flows`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Brand voice demo', targetUrl: `${base}/demo-app/`, language: 'fr', steps: [{ say: 'Hi', action: 'done' }] }),
    });
    assert.equal(flowRes.status, 201);
    const flow = (await flowRes.json()).flow;
    const applyEn = await fetch(`${base}/api/brand-voices/${created.id}/apply`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ flowId: flow.id, language: 'en' }),
    });
    assert.equal(applyEn.status, 200, await applyEn.clone().text().catch(() => ''));
    const appliedEn = await applyEn.json();
    assert.equal(appliedEn.applied.language, 'en');
    assert.equal(appliedEn.applied.voiceProfileId, clone.id);
    assert.equal(appliedEn.flow.language, 'en');
    assert.equal(appliedEn.flow.voiceProfileId, clone.id);
    assert.deepEqual(appliedEn.flow.pronunciations, patched.pronunciations);

    const applySr = await fetch(`${base}/api/brand-voices/${created.id}/apply`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ flowId: flow.id, language: 'sr' }),
    });
    assert.equal(applySr.status, 200);
    const appliedSr = await applySr.json();
    assert.equal(appliedSr.applied.language, 'sr');
    assert.equal(appliedSr.applied.voiceProfileId, srProfile.id);
    assert.equal(appliedSr.flow.language, 'sr');
    assert.equal(appliedSr.flow.voiceProfileId, srProfile.id);
    const savedFlow = (await (await fetch(`${base}/api/flows/${flow.id}`)).json()).flow;
    assert.equal(savedFlow.language, 'sr');
    assert.deepEqual(savedFlow.pronunciations, patched.pronunciations);

    // Unsupported language falls back to the system voice for that language.
    const applyDe = await fetch(`${base}/api/brand-voices/${created.id}/apply`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ flowId: flow.id, language: 'de' }),
    });
    assert.equal(applyDe.status, 200);
    const appliedDe = await applyDe.json();
    assert.equal(appliedDe.applied.language, 'de');
    assert.equal(appliedDe.applied.voiceProfileId, null);
    assert.equal(appliedDe.flow.language, 'de');
    assert.equal(appliedDe.flow.voiceProfileId, undefined);

    // Preview with TTS disabled reports a clear unavailable state.
    const preview = await fetch(`${base}/api/brand-voices/${created.id}/preview`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ language: 'en' }),
    });
    assert.equal(preview.status, 404);
    assert.match((await preview.json()).error, /TTS is not available/);

    // Revoked consent blocks applying a voice profile and deleting the profile cleans references.
    const rvcRes = await fetch(`${base}/api/voices`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: 'Revoked clone',
        engine: 'rvc',
        language: 'en',
        model: Buffer.alloc(512, 5).toString('base64'),
        consent: true,
        consentConfirmedBy: 'owner@acme.com',
      }),
    });
    assert.equal(rvcRes.status, 201);
    const rvc = (await rvcRes.json()).profile;
    const revokedVoiceRes = await fetch(`${base}/api/brand-voices`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Revoked preset', language: 'en', voiceProfileId: rvc.id }),
    });
    assert.equal(revokedVoiceRes.status, 201);
    const revokedVoice = (await revokedVoiceRes.json()).voice;
    await fetch(`${base}/api/voices/${rvc.id}/consent/revoke`, { method: 'POST' });
    const blockedApply = await fetch(`${base}/api/brand-voices/${revokedVoice.id}/apply`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ flowId: flow.id, language: 'en' }),
    });
    assert.equal(blockedApply.status, 409);
    await fetch(`${base}/api/voices/${rvc.id}`, { method: 'DELETE' });
    const afterDelete = await (await fetch(`${base}/api/brand-voices/${revokedVoice.id}`)).json();
    assert.equal(afterDelete.voice.voiceProfileId, undefined);

    // Delete and 404 behaviour.
    const del = await fetch(`${base}/api/brand-voices/${created.id}`, { method: 'DELETE' });
    assert.equal(del.status, 200);
    assert.equal((await fetch(`${base}/api/brand-voices/${created.id}`)).status, 404);
    const listAfter = await (await fetch(`${base}/api/brand-voices`)).json();
    assert.equal(listAfter.voices.some((voice) => voice.id === created.id), false);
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

test('Voice Studio: brand voice preview uses local TTS and pronunciation dictionary', { timeout: 120000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-voice-preview-'));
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
      RATE_LIMIT_ENABLED: 'off',
      LOG_LEVEL: 'error',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  const headers = { 'Content-Type': 'application/json' };
  try {
    const health = await waitHealth(base);
    if (!health.tts?.enabled || !health.tts?.engines?.includes('kokoro')) {
      t.skip('Kokoro/TTS is not available');
      return;
    }
    const voice = await (
      await fetch(`${base}/api/voices`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ name: 'Preview English', engine: 'kokoro', language: 'en', voice: 'af_heart' }),
      })
    ).json();
    const createdRes = await fetch(`${base}/api/brand-voices`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: 'Preview preset',
        language: 'en',
        voiceProfileId: voice.profile.id,
        sampleText: 'Hello from Remona.',
        pronunciations: [{ from: 'Remona', to: 'Reh-MOH-nah' }],
      }),
    });
    assert.equal(createdRes.status, 201);
    const created = (await createdRes.json()).voice;
    const preview = await fetch(`${base}/api/brand-voices/${created.id}/preview`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ language: 'en' }),
    });
    assert.equal(preview.status, 200, `${stderr}\n${await preview.clone().text().catch(() => '')}`);
    assert.equal(preview.headers.get('content-type'), 'audio/wav');
    assert.equal(preview.headers.get('x-brand-voice'), 'Preview preset');
    assert.equal(preview.headers.get('x-brand-voice-language'), 'en');
    assert.equal(preview.headers.get('x-tts-engine'), 'kokoro');
    assert.equal(preview.headers.get('x-tts-voice'), 'Preview English');
    const wav = Buffer.from(await preview.arrayBuffer());
    assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
    assert.ok(wav.length > 2000);

    // Frontend-free helper checks: variant resolution and sample quality thresholds.
    const { resolveBrandVoiceVariant, sampleQualityFor, normalizeVariants, normalizePronunciations } = await import(
      path.join(root, 'dist', 'voice-studio.js')
    );
    assert.equal(sampleQualityFor(12), 'short');
    assert.equal(sampleQualityFor(30), 'ideal');
    assert.equal(sampleQualityFor(60), 'ideal');
    assert.equal(sampleQualityFor(61), 'long');
    assert.equal(sampleQualityFor(undefined), undefined);
    assert.deepEqual(normalizeVariants([{ language: 'sr', voiceProfileId: 'p1' }, { language: 'sr-RS' }, { language: 'xx' }]), [
      { language: 'sr', voiceProfileId: 'p1' },
    ]);
    assert.deepEqual(normalizePronunciations([{ from: ' Remona ', to: ' Reh-MOH-nah ' }]), [{ from: 'Remona', to: 'Reh-MOH-nah' }]);
    const preset = {
      language: 'en',
      voiceProfileId: 'en-voice',
      variants: [{ language: 'sr', voiceProfileId: 'sr-voice' }],
    };
    assert.deepEqual(resolveBrandVoiceVariant(preset, 'en'), { language: 'en', voiceProfileId: 'en-voice' });
    assert.deepEqual(resolveBrandVoiceVariant(preset, 'sr'), { language: 'sr', voiceProfileId: 'sr-voice' });
    assert.deepEqual(resolveBrandVoiceVariant(preset, 'de'), { language: 'de' });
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
