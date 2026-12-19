import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distServer = path.join(root, 'dist', 'server.js');
const chromium = process.env.CHROMIUM_PATH || '/usr/bin/chromium';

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

async function waitFor(predicate, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for ${label}`);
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

test('Meeting bot engagement: chat message, TTS microphone greeting and screen share request', { timeout: 90000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  if (!fs.existsSync(chromium)) {
    t.skip(`Chromium not found at ${chromium}`);
    return;
  }
  const joins = [];
  const chats = [];
  const shares = [];
  const fixture = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://fixture.local');
    if (url.pathname === '/meeting') {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      return res.end(`<!doctype html><html><head><title>Mock engagement meeting</title></head><body>
        <h1>Mock meeting</h1>
        <input placeholder="Your name" />
        <button type="button" id="join">Join now</button>
        <div id="joined" hidden>You joined the meeting</div>
        <div id="meeting-ui" hidden>
          <button type="button" id="chat-toggle" aria-label="Chat">Chat</button>
          <div id="chat-panel" hidden>
            <input id="chat-input" placeholder="Type a message" />
            <button type="button" id="send">Send</button>
          </div>
          <button type="button" id="present" aria-label="Present now">Present now</button>
        </div>
        <script>
          document.getElementById('join').addEventListener('click', function () {
            var name = document.querySelector('input').value || '';
            fetch('/joined?name=' + encodeURIComponent(name)).catch(function () {});
            document.body.dataset.joined = '1';
            document.getElementById('joined').hidden = false;
            document.getElementById('joined').setAttribute('data-meeting-joined', '1');
            document.getElementById('meeting-ui').hidden = false;
          });
          document.getElementById('chat-toggle').addEventListener('click', function () {
            document.getElementById('chat-panel').hidden = false;
          });
          function sendChat() {
            var input = document.getElementById('chat-input');
            if (!input.value) return;
            fetch('/chat?text=' + encodeURIComponent(input.value)).catch(function () {});
            input.value = '';
          }
          document.getElementById('send').addEventListener('click', sendChat);
          document.getElementById('chat-input').addEventListener('keydown', function (e) {
            if (e.key === 'Enter') { e.preventDefault(); sendChat(); }
          });
          document.getElementById('present').addEventListener('click', function () {
            fetch('/share').catch(function () {});
          });
        </script>
      </body></html>`);
    }
    if (url.pathname === '/joined') {
      joins.push(url.searchParams.get('name') || '');
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end('ok');
    }
    if (url.pathname === '/chat') {
      chats.push(url.searchParams.get('text') || '');
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end('ok');
    }
    if (url.pathname === '/share') {
      shares.push(1);
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end('ok');
    }
    if (url.pathname === '/v1/audio/speech') {
      req.resume();
      res.writeHead(200, { 'Content-Type': 'audio/wav' });
      return res.end(makeWav());
    }
    if (url.pathname === '/product') {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      return res.end('<html><body><h1>Product fixture</h1></body></html>');
    }
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('not found');
  });
  await new Promise((resolve) => fixture.listen(0, '127.0.0.1', resolve));
  const fixtureBase = `http://127.0.0.1:${fixture.address().port}`;

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-meeting-engage-'));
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
      REMONA_MEETING_BOT: 'on',
      REMONA_MEETING_SCHEDULER_INTERVAL_MS: '300',
      REMONA_MEETING_JOIN_TIMEOUT_MS: '8000',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  const headers = { 'Content-Type': 'application/json' };
  try {
    await waitHealth(base);
    const health = await (await fetch(`${base}/api/health`)).json();
    assert.deepEqual(health.meetingBot.features, { chat: true, audio: true, screenShare: true, transcribe: true });

    const flowRes = await fetch(`${base}/api/flows`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Engagement demo', slug: 'engagement-demo', targetUrl: `${fixtureBase}/product` }),
    });
    assert.equal(flowRes.status, 201, `${stderr}\n${await flowRes.clone().text().catch(() => '')}`);
    const flow = (await flowRes.json()).flow;

    const future = new Date(Date.now() + 10 * 60_000).toISOString();
    const schedRes = await fetch(`${base}/api/meetings/schedule`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        flowId: flow.id,
        platform: 'meet',
        meetingUrl: `${fixtureBase}/meeting`,
        scheduledAt: future,
        durationMinutes: 1,
        displayName: 'Engaged Bot',
        chatMessage: 'Hello from Remona!',
        speakText: 'Hello team, Remona joining with a quick demo.',
        shareScreen: true,
      }),
    });
    assert.equal(schedRes.status, 201, `${stderr}\n${await schedRes.clone().text().catch(() => '')}`);
    const meeting = (await schedRes.json()).meeting;
    assert.equal(meeting.chatMessage, 'Hello from Remona!');
    assert.equal(meeting.speakText, 'Hello team, Remona joining with a quick demo.');
    assert.equal(meeting.shareScreen, true);

    const joinRes = await fetch(`${base}/api/meetings/${meeting.id}/join`, { method: 'POST' });
    assert.equal(joinRes.status, 202, await joinRes.clone().text().catch(() => ''));
    await waitFor(async () => {
      const m = (await (await fetch(`${base}/api/meetings/${meeting.id}`)).json()).meeting;
      return m.status === 'joined' && m.botActions && m.botActions.chat && m.botActions.audio && m.botActions.screenShare;
    }, 25000, 'bot engagement actions');
    const current = (await (await fetch(`${base}/api/meetings/${meeting.id}`)).json()).meeting;
    assert.equal(current.status, 'joined', current.error || 'bot should join mock meeting');
    assert.equal(current.botActions.chat.attempted, true);
    assert.equal(current.botActions.chat.ok, true, current.botActions.chat.error || 'chat should be posted');
    assert.equal(current.botActions.audio.attempted, true);
    assert.equal(current.botActions.audio.ok, true, current.botActions.audio.error || 'audio greeting should be prepared');
    assert.ok(current.botActions.audio.file);
    const audioFile = path.join(dataDir, 'audio', current.botActions.audio.file);
    assert.ok(fs.existsSync(audioFile), 'TTS microphone WAV exists in the audio cache');
    assert.ok(fs.statSync(audioFile).size > 44);
    assert.equal(current.botActions.screenShare.attempted, true);
    assert.equal(current.botActions.screenShare.ok, true, current.botActions.screenShare.error || 'screen share should be requested');

    await waitFor(() => joins.includes('Engaged Bot'), 5000, 'join event');
    await waitFor(() => chats.includes('Hello from Remona!'), 5000, 'chat message');
    await waitFor(() => shares.length >= 1, 5000, 'screen share click');

    const stopRes = await fetch(`${base}/api/meetings/${meeting.id}/stop`, { method: 'POST' });
    assert.equal(stopRes.status, 200);
    await waitFor(async () => (await (await fetch(`${base}/api/meetings/${meeting.id}`)).json()).meeting.status === 'ended', 10000, 'bot ended');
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
