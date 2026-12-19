import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distServer = path.join(root, 'dist', 'server.js');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6ZQAAAABJRU5ErkJggg==', 'base64');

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

function makeWav(seconds = 0.15, sampleRate = 24000) {
  const samples = Math.floor(seconds * sampleRate);
  const dataSize = samples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);
  return buf;
}

test('S3-compatible object storage: mirror uploads and read-through serving', { timeout: 60000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const objects = new Map();
  const calls = [];
  const fixture = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://fixture.local');
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      calls.push({
        method: req.method,
        path: url.pathname,
        auth: req.headers.authorization || '',
        sha: req.headers['x-amz-content-sha256'] || '',
        date: req.headers['x-amz-date'] || '',
        contentType: req.headers['content-type'] || '',
      });
      if (req.method === 'POST' && url.pathname === '/v1/audio/speech') {
        res.writeHead(200, { 'Content-Type': 'audio/wav' });
        return res.end(makeWav());
      }
      if (req.method === 'PUT') {
        objects.set(url.pathname, { body, contentType: req.headers['content-type'] || 'application/octet-stream' });
        res.writeHead(200, { ETag: '"test-etag"' });
        return res.end();
      }
      if (req.method === 'GET') {
        const item = objects.get(url.pathname);
        if (!item) {
          res.writeHead(404, { 'Content-Type': 'application/xml' });
          return res.end('<Error><Code>NoSuchKey</Code></Error>');
        }
        res.writeHead(200, { 'Content-Type': item.contentType, 'Content-Length': String(item.body.length) });
        return res.end(item.body);
      }
      if (req.method === 'DELETE') {
        objects.delete(url.pathname);
        res.writeHead(204);
        return res.end();
      }
      res.writeHead(404);
      res.end();
    });
  });
  await new Promise((resolve) => fixture.listen(0, '127.0.0.1', resolve));
  const fixtureBase = `http://127.0.0.1:${fixture.address().port}`;

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-s3-'));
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
      TTS_CLOUD_PROVIDER: 'openai',
      TTS_CLOUD_FIRST: 'on',
      OPENAI_TTS_API_KEY: 'test-openai-key',
      OPENAI_TTS_BASE_URL: `${fixtureBase}/v1`,
      LLM_API_KEY: '',
      RATE_LIMIT_ENABLED: 'off',
      LOG_LEVEL: 'error',
      REMONA_API_KEY: 'test-s3-key',
      S3_ENDPOINT: fixtureBase,
      S3_BUCKET: 'remona-media',
      S3_REGION: 'auto',
      S3_ACCESS_KEY_ID: 'test-access',
      S3_SECRET_ACCESS_KEY: 'test-secret',
      S3_FORCE_PATH_STYLE: 'on',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  try {
    await waitHealth(base);
    const health = await (await fetch(`${base}/api/health`)).json();
    assert.equal(health.media.objectStorage.configured, true);
    assert.equal(health.media.objectStorage.bucket, 'remona-media');
    assert.equal(health.media.objectStorage.forcePathStyle, true);

    // Upload an image through the API: local file + S3 mirror.
    const upload = await fetch(`${base}/api/v1/images`, {
      method: 'POST',
      headers: { Authorization: 'Bearer test-s3-key', 'Content-Type': 'image/png' },
      body: PNG,
    });
    assert.equal(upload.status, 201, `${stderr}\n${await upload.clone().text().catch(() => '')}`);
    const uploaded = await upload.json();
    assert.match(uploaded.url, /\/images\/[a-f0-9]+\.png$/);
    const name = path.basename(new URL(uploaded.url).pathname);
    const local = path.join(dataDir, 'images', name);
    assert.ok(fs.existsSync(local), 'local image is written first');
    assert.deepEqual(fs.readFileSync(local), PNG);

    const put = calls.find((c) => c.method === 'PUT');
    assert.ok(put, 'S3 PUT was called');
    assert.equal(put.path, `/remona-media/images/${name}`);
    assert.match(put.auth, /^AWS4-HMAC-SHA256 Credential=test-access\/\d{8}\/auto\/s3\/aws4_request, SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/);
    assert.equal(put.sha, createHash('sha256').update(PNG).digest('hex'));
    assert.match(put.date, /^\d{8}T\d{6}Z$/);
    assert.equal(put.contentType, 'image/png');
    assert.deepEqual(objects.get(`/remona-media/images/${name}`).body, PNG);

    // Public image serving uses the S3 copy when the local file is gone.
    fs.unlinkSync(local);
    const fromS3 = await fetch(uploaded.url);
    assert.equal(fromS3.status, 200);
    assert.equal(fromS3.headers.get('content-type'), 'image/png');
    assert.deepEqual(Buffer.from(await fromS3.arrayBuffer()), PNG);
    assert.ok(calls.some((c) => c.method === 'GET' && c.path === `/remona-media/images/${name}`));

    // Missing in both local and S3 is still a clean 404.
    objects.delete(`/remona-media/images/${name}`);
    const missing = await fetch(uploaded.url);
    assert.equal(missing.status, 404);

    // Missing local but S3 has the object: read-through still works.
    objects.set(`/remona-media/images/${name}`, { body: PNG, contentType: 'image/png' });
    const again = await fetch(uploaded.url);
    assert.equal(again.status, 200);
    assert.deepEqual(Buffer.from(await again.arrayBuffer()), PNG);

    // TTS audio cache is mirrored to S3 after synthesis and served through from the bucket when local is cold.
    const ttsRes = await fetch(`${base}/api/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Hello from object storage.', language: 'en' }),
    });
    assert.equal(ttsRes.status, 200, `${stderr}\n${await ttsRes.clone().text().catch(() => '')}`);
    const audioUrl = ttsRes.headers.get('x-tts-url') || '';
    assert.match(audioUrl, /^\/audio\/[a-f0-9]{32}\.wav$/);
    const audioName = path.basename(audioUrl);
    const audioBuf = Buffer.from(await ttsRes.arrayBuffer());
    const localAudio = path.join(dataDir, 'audio', audioName);
    assert.ok(fs.existsSync(localAudio), 'TTS cache file is written locally');
    assert.deepEqual(fs.readFileSync(localAudio), audioBuf);
    const audioObj = objects.get(`/remona-media/audio/${audioName}`);
    assert.ok(audioObj, 'TTS audio was mirrored to S3');
    assert.equal(audioObj.contentType, 'audio/wav');
    assert.deepEqual(audioObj.body, audioBuf);
    fs.unlinkSync(localAudio);
    const audioFromS3 = await fetch(`${base}${audioUrl}`);
    assert.equal(audioFromS3.status, 200, `${stderr}\n${await audioFromS3.clone().text().catch(() => '')}`);
    assert.equal(audioFromS3.headers.get('content-type'), 'audio/wav');
    assert.deepEqual(Buffer.from(await audioFromS3.arrayBuffer()), audioBuf);
    assert.ok(calls.some((c) => c.method === 'GET' && c.path === `/remona-media/audio/${audioName}`));

    // Voice profile uploads are mirrored too, and deleting the profile removes its bucket objects.
    const voiceRes = await fetch(`${base}/api/voices`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'S3 Clone Voice',
        engine: 'zipvoice',
        language: 'en',
        audio: makeWav().toString('base64'),
        referenceText: 'Hello from object storage.',
        consent: true,
        consentConfirmedBy: 'tester@example.com',
      }),
    });
    assert.equal(voiceRes.status, 201, `${stderr}\n${await voiceRes.clone().text().catch(() => '')}`);
    const voice = (await voiceRes.json()).profile;
    assert.ok(voice.referenceAudio);
    const localVoice = path.join(dataDir, 'voices', voice.referenceAudio);
    assert.ok(fs.existsSync(localVoice), 'voice reference audio is written locally');
    const voiceObj = objects.get(`/remona-media/voices/${voice.referenceAudio}`);
    assert.ok(voiceObj, 'voice reference audio was mirrored to S3');
    assert.equal(voiceObj.contentType, 'audio/wav');
    assert.deepEqual(voiceObj.body, fs.readFileSync(localVoice));
    const deleteVoice = await fetch(`${base}/api/voices/${voice.id}`, { method: 'DELETE' });
    assert.equal(deleteVoice.status, 200);
    assert.equal(objects.has(`/remona-media/voices/${voice.referenceAudio}`), false, 'deleting a profile deletes its S3 asset');
  } catch (err) {
    if (stderr) console.error('server stderr:\n' + stderr);
    throw err;
  } finally {
    await new Promise((resolve) => fixture.close(resolve));
    child.kill('SIGTERM');
    await Promise.race([new Promise((r) => child.once('exit', r)), new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
