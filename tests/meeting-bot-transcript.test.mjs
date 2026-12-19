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

test('Meeting bot 2.0: captures WebRTC meeting audio and persists the transcript', { timeout: 120000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  if (!fs.existsSync(chromium)) {
    t.skip(`Chromium not found at ${chromium}`);
    return;
  }
  let whisperRequests = 0;
  const whisper = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://fixture.local');
    if (url.pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end('{"ok":true}');
    }
    if (url.pathname === '/inference') {
      whisperRequests += 1;
      req.resume();
      req.on('end', () => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ text: 'Email ana@example.com about annual billing. Follow up next week.', language: 'en' }));
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((resolve) => whisper.listen(0, '127.0.0.1', resolve));
  const whisperUrl = `http://127.0.0.1:${whisper.address().port}`;

  const webhookPayloads = [];
  const fixture = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://fixture.local');
    if (url.pathname === '/webhook' && req.method === 'POST') {
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => {
        try { webhookPayloads.push(JSON.parse(body)); } catch { webhookPayloads.push(body); }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"ok":true}');
      });
      return;
    }
    if (url.pathname === '/meeting') {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      return res.end(`<!doctype html><html><head><title>Mock audio meeting</title></head><body>
        <h1>Mock audio meeting</h1>
        <input placeholder="Your name" />
        <button type="button" id="join">Join now</button>
        <div id="joined" hidden>You joined the meeting</div>
        <script>
          document.getElementById('join').addEventListener('click', async function () {
            document.body.dataset.joined = '1';
            document.getElementById('joined').hidden = false;
            document.getElementById('joined').setAttribute('data-meeting-joined', '1');
            try {
              const AC = window.AudioContext || window.webkitAudioContext;
              const ac = new AC();
              const osc = ac.createOscillator();
              osc.frequency.value = 440;
              const dest = ac.createMediaStreamDestination();
              osc.connect(dest);
              osc.start();
              const pc1 = new RTCPeerConnection();
              const pc2 = new RTCPeerConnection();
              pc1.onicecandidate = (e) => e.candidate && pc2.addIceCandidate(e.candidate).catch(() => {});
              pc2.onicecandidate = (e) => e.candidate && pc1.addIceCandidate(e.candidate).catch(() => {});
              dest.stream.getTracks().forEach((track) => pc1.addTrack(track, dest.stream));
              const offer = await pc1.createOffer();
              await pc1.setLocalDescription(offer);
              await pc2.setRemoteDescription(offer);
              const answer = await pc2.createAnswer();
              await pc2.setLocalDescription(answer);
              await pc1.setRemoteDescription(answer);
              window.__meetingAudio = { ac, pc1, pc2 };
            } catch (err) {}
          });
        </script>
      </body></html>`);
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

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-meeting-transcript-'));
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
      WHISPER_URL: whisperUrl,
      REMONA_MEETING_BOT: 'on',
      REMONA_MEETING_JOIN_TIMEOUT_MS: '8000',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  const headers = { 'Content-Type': 'application/json' };
  try {
    await waitHealth(base);
    const flowRes = await fetch(`${base}/api/flows`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Meeting transcript demo', slug: 'meeting-transcript-demo', targetUrl: `${fixtureBase}/product` }),
    });
    assert.equal(flowRes.status, 201, await flowRes.clone().text().catch(() => ''));
    const flow = (await flowRes.json()).flow;

    const handoffRes = await fetch(`${base}/api/handoff/settings`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ enabled: true, webhookUrl: `${fixtureBase}/webhook` }),
    });
    assert.equal(handoffRes.status, 200, await handoffRes.clone().text().catch(() => ''));

    const privacyRes = await fetch(`${base}/api/privacy/redaction`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ redactionEnabled: true, redactTranscripts: true }),
    });
    assert.equal(privacyRes.status, 200, await privacyRes.clone().text().catch(() => ''));

    const missingConsent = await fetch(`${base}/api/meetings/schedule`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        flowId: flow.id,
        meetingUrl: `${fixtureBase}/meeting`,
        transcribe: true,
      }),
    });
    assert.equal(missingConsent.status, 400);

    const scheduleRes = await fetch(`${base}/api/meetings/schedule`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        flowId: flow.id,
        platform: 'meet',
        meetingUrl: `${fixtureBase}/meeting`,
        scheduledAt: new Date(Date.now() + 60_000).toISOString(),
        durationMinutes: 5,
        displayName: 'Transcript Bot',
        transcribe: true,
        consent: true,
      }),
    });
    assert.equal(scheduleRes.status, 201, await scheduleRes.clone().text().catch(() => ''));
    const meeting = (await scheduleRes.json()).meeting;
    assert.equal(meeting.transcribe, true);

    const getMeeting = async () => (await (await fetch(`${base}/api/meetings/${meeting.id}`)).json()).meeting;
    const joinRes = await fetch(`${base}/api/meetings/${meeting.id}/join`, { method: 'POST' });
    assert.equal(joinRes.status, 202, await joinRes.clone().text().catch(() => ''));
    await waitFor(async () => (await getMeeting()).status === 'joined', 20000, 'bot joined meeting');
    await waitFor(async () => (await getMeeting()).transcript?.status === 'capturing', 5000, 'transcript capturing state');

    // Let the mock meeting send a few WebRTC audio packets to the bot.
    await new Promise((r) => setTimeout(r, 6000));
    const stopRes = await fetch(`${base}/api/meetings/${meeting.id}/stop`, { method: 'POST' });
    assert.equal(stopRes.status, 200);
    await waitFor(async () => {
      const m = await getMeeting();
      return m.status === 'ended' && ['ready', 'error', 'unavailable'].includes(m.transcript?.status);
    }, 30000, 'meeting transcript processed');

    const done = await getMeeting();
    assert.equal(done.status, 'ended');
    assert.equal(done.transcript.status, 'ready', JSON.stringify(done.transcript));
    assert.match(done.transcript.text, /annual billing/i);
    assert.match(done.transcript.text, /\[REDACTED_EMAIL\]/);
    assert.ok(!done.transcript.text.includes('ana@example.com'), 'email was redacted from the meeting transcript');
    assert.ok(done.transcript.redaction?.total >= 1, 'redaction metadata persisted');
    assert.equal(done.transcript.language, 'en');
    assert.ok(whisperRequests >= 1, 'Whisper inference was called');
    assert.equal(done.botActions.listen.ok, true);
    assert.ok(done.summary && /annual billing/i.test(done.summary), 'meeting summary persisted');
    assert.ok(done.handoff && done.handoff.nextStep, 'meeting handoff brief persisted');
    assert.equal(done.consent.confirmed, true);
    assert.ok(done.handoffDeliveries?.some((d) => d.provider === 'webhook' && d.ok), 'meeting handoff webhook delivered');
    const delivered = webhookPayloads.find((p) => p?.event === 'handoff.requested');
    assert.ok(delivered, 'handoff webhook payload received');
    assert.match(String(delivered.transcript?.[0]?.text || ''), /annual billing|REDACTED_EMAIL/i);

    const list = await (await fetch(`${base}/api/meetings`)).json();
    const listed = list.meetings.find((m) => m.id === meeting.id);
    assert.match(listed.transcript.text, /annual billing/i);
  } catch (err) {
    if (stderr) console.error('server stderr:\n' + stderr);
    throw err;
  } finally {
    await new Promise((resolve) => fixture.close(resolve));
    await new Promise((resolve) => whisper.close(resolve));
    child.kill('SIGTERM');
    await Promise.race([new Promise((r) => child.once('exit', r)), new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
