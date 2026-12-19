import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('Voice assets: hydrate a missing profile file from S3 on a cold instance', { timeout: 30000 }, async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-voice-s3-'));
  const objects = new Map();
  const fixture = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://fixture.local');
    if (req.method === 'GET') {
      const item = objects.get(url.pathname);
      if (!item) {
        res.writeHead(404, { 'Content-Type': 'application/xml' });
        return res.end('<Error><Code>NoSuchKey</Code></Error>');
      }
      res.writeHead(200, { 'Content-Type': item.contentType });
      return res.end(item.body);
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((resolve) => fixture.listen(0, '127.0.0.1', resolve));
  const fixtureBase = `http://127.0.0.1:${fixture.address().port}`;

  process.env.DATA_DIR = dataDir;
  process.env.S3_ENDPOINT = fixtureBase;
  process.env.S3_BUCKET = 'remona-media';
  process.env.S3_REGION = 'auto';
  process.env.S3_ACCESS_KEY_ID = 'test-access';
  process.env.S3_SECRET_ACCESS_KEY = 'test-secret';
  process.env.S3_FORCE_PATH_STYLE = 'on';
  delete process.env.REMONA_OFFLINE;

  const { hydrateVoiceAssets } = await import('../dist/tts.js');
  const { config } = await import('../dist/config.js');
  const wav = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(200, 3)]);
  try {
    assert.equal(config.tts.voicesDir, path.join(dataDir, 'voices'));
    objects.set('/remona-media/voices/voice-cold.wav', { body: wav, contentType: 'audio/wav' });
    const fetched = await hydrateVoiceAssets({ referenceAudio: 'voice-cold.wav' });
    assert.equal(fetched, 1);
    const local = path.join(dataDir, 'voices', 'voice-cold.wav');
    assert.ok(fs.existsSync(local));
    assert.deepEqual(fs.readFileSync(local), wav);
    assert.equal(await hydrateVoiceAssets({ referenceAudio: 'voice-cold.wav' }), 0, 'existing local file is not downloaded again');

    const missing = await hydrateVoiceAssets({ rvcModel: 'missing.pth' });
    assert.equal(missing, 0, 'a bucket miss is non-fatal');
  } finally {
    await new Promise((resolve) => fixture.close(resolve));
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
