import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distServer = path.join(root, 'dist', 'server.js');
const distRedaction = path.join(root, 'dist', 'redaction.js');
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6ZQAAAABJRU5ErkJggg==';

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
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

function connectWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const messages = [];
    const timer = setTimeout(() => reject(new Error('WebSocket open timeout')), 10000);
    ws.addEventListener('open', () => {
      clearTimeout(timer);
      resolve({ ws, messages });
    });
    ws.addEventListener('error', () => {
      clearTimeout(timer);
      reject(new Error('WebSocket error'));
    });
    ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type !== 'frame') messages.push(msg);
      } catch {
        /* ignore malformed */
      }
    });
  });
}

async function jsonFetch(url, options = {}) {
  const res = await fetch(url, options);
  const data = await res.json().catch(() => ({}));
  return { res, data };
}

const JSON_HEADERS = { 'Content-Type': 'application/json' };

async function createMappedDemo(base) {
  const { res, data } = await jsonFetch(`${base}/api/flows`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({
      name: 'Privacy Demo',
      slug: 'privacy-demo',
      product: 'Acme Invoicing',
      goal: 'Show privacy controls.',
      targetUrl: `${base}/demo-app/`,
      mode: 'mapped',
      agentMode: 'scripted',
      opening: 'Hello from Acme.',
      knowledge: 'Acme encrypts data in transit and at rest.',
      steps: [{ say: 'That is the tour.', action: 'done' }],
      screens: [{ id: 's1', title: 'Home', caption: 'Overview', image: PNG, hotspots: [] }],
    }),
  });
  assert.equal(res.status, 201, JSON.stringify(data));
  return data.flow;
}

async function createSession(base, slug, body = {}) {
  const { res, data } = await jsonFetch(`${base}/api/d/${encodeURIComponent(slug)}/sessions`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify(body),
  });
  assert.equal(res.status, 201, JSON.stringify(data));
  return data.session;
}

test('F10 redaction engine: PII patterns and browser blur init script', { timeout: 60000 }, async (t) => {
  if (!fs.existsSync(distRedaction)) {
    t.skip('dist/redaction.js not found — run pnpm build first');
    return;
  }
  const mod = await import(pathToFileURL(distRedaction).href);
  const raw =
    'Email alice@example.com, phone +381 64 123 4567, card 4111 1111 1111 1111, SSN 123-45-6789, IP 192.168.1.10, IBAN DE89370400440532013000.';
  const out = mod.redactText(raw, ['email', 'phone', 'credit_card', 'ssn', 'ip', 'iban']);
  assert.equal(out.text.includes('alice@example.com'), false);
  assert.equal(out.text.includes('+381 64 123 4567'), false);
  assert.equal(out.text.includes('4111 1111 1111 1111'), false);
  assert.equal(out.text.includes('123-45-6789'), false);
  assert.equal(out.text.includes('192.168.1.10'), false);
  assert.equal(out.text.includes('DE89370400440532013000'), false);
  assert.match(out.text, /\[REDACTED_EMAIL\]/);
  assert.match(out.text, /\[REDACTED_PHONE\]/);
  assert.match(out.text, /\[REDACTED_CREDIT_CARD\]/);
  assert.match(out.text, /\[REDACTED_SSN\]/);
  assert.match(out.text, /\[REDACTED_IP\]/);
  assert.match(out.text, /\[REDACTED_IBAN\]/);
  assert.equal(out.counts.email, 1);
  assert.equal(out.counts.phone, 1);
  assert.equal(out.counts.credit_card, 1);
  assert.equal(out.counts.ssn, 1);
  assert.equal(out.counts.ip, 1);
  assert.equal(out.counts.iban, 1);
  assert.equal(out.total, 6);

  const plain = mod.redactText('Invoice 2026-12-19 for 1234 units. No personal data here.', ['email', 'phone', 'credit_card', 'ssn', 'ip', 'iban']);
  assert.equal(plain.total, 0);
  assert.equal(plain.text, 'Invoice 2026-12-19 for 1234 units. No personal data here.');

  const subset = mod.redactText('alice@example.com 555-123-4567', ['email']);
  assert.match(subset.text, /\[REDACTED_EMAIL\] 555-123-4567/);
  assert.equal(subset.total, 1);

  // Browser init script blurs matching text nodes and inputs in real Chromium.
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html><body>
      <p id="email">Email me at alice@example.com</p>
      <p id="phone">Call +381 64 123 4567</p>
      <p id="plain">Invoice 2026-12-19 total 1234</p>
      <input id="mail" type="email" value="alice@example.com" />
    </body></html>`);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const pagePort = server.address().port;
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  try {
    const context = await browser.newContext();
    await context.addInitScript(mod.piiRedactionInit, ['email', 'phone', 'credit_card', 'ssn', 'ip', 'iban']);
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${pagePort}/`, { waitUntil: 'load' });
    await page.waitForSelector('#email [data-remona-pii="blur"]');
    const state = await page.evaluate(() => ({
      blurredText: Array.from(document.querySelectorAll('[data-remona-pii="blur"]')).map((el) => el.textContent || ''),
      plainMarked: Boolean(document.querySelector('#plain [data-remona-pii="blur"]')),
      inputMarked: document.querySelector('#mail')?.getAttribute('data-remona-pii') || null,
      hasStyle: Boolean(document.getElementById('remona-pii-redaction-style')),
      emailStillInDom: (document.getElementById('email')?.textContent || '').includes('alice@example.com'),
    }));
    assert.ok(state.hasStyle, 'redaction style is injected');
    assert.ok(state.blurredText.some((text) => text.includes('alice@example.com')), 'email text is wrapped and blurred');
    assert.ok(state.blurredText.some((text) => text.includes('+381 64 123 4567')), 'phone text is wrapped and blurred');
    assert.equal(state.plainMarked, false, 'non-PII text is not blurred');
    assert.equal(state.inputMarked, 'blur', 'email input is blurred');
    assert.equal(state.emailStillInDom, true);
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('F10 privacy vault: auto transcript redaction, consent proof, gating, export/delete and audit', { timeout: 90000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-privacy-'));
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

  const endSessionOverWs = async (session) => {
    const ws = await connectWs(`ws://127.0.0.1:${port}/ws?session=${session.id}`);
    try {
      await waitFor(() => ws.messages.some((m) => m.type === 'state' && m.status === 'ready'), 10000, 'agent ready');
      return ws;
    } catch (err) {
      try {
        ws.ws.close();
      } catch {
        /* ignore */
      }
      throw err;
    }
  };

  try {
    await waitHealth(base);
    await createMappedDemo(base);

    const notVisible = await jsonFetch(`${base}/api/d/privacy-demo`);
    assert.equal(notVisible.data.flow.consent, undefined);

    const redactionOn = await jsonFetch(`${base}/api/privacy/redaction`, {
      method: 'PATCH',
      headers: JSON_HEADERS,
      body: JSON.stringify({
        redactionEnabled: true,
        redactTranscripts: true,
        redactRecordings: false,
        redactionEntities: ['email', 'phone', 'credit_card', 'ssn', 'ip', 'iban'],
        requireConsentForRecording: false,
        consentText: 'I agree to this demo being recorded.',
        consentVersion: 'v2',
      }),
    });
    assert.equal(redactionOn.res.status, 200, JSON.stringify(redactionOn.data));
    assert.equal(redactionOn.data.redaction.redactionEnabled, true);
    assert.equal(redactionOn.data.redaction.consentVersion, 'v2');
    assert.deepEqual(redactionOn.data.availableEntities.sort(), ['credit_card', 'email', 'iban', 'ip', 'phone', 'ssn']);

    // Transcript redaction happens automatically when the session ends.
    const redactionSession = await createSession(base, 'privacy-demo', {
      visitor: { email: 'alice@example.com', name: 'Alice' },
    });
    const ws = await endSessionOverWs(redactionSession);
    try {
      ws.ws.send(JSON.stringify({ type: 'start', language: 'en' }));
      await waitFor(() => ws.messages.some((m) => m.type === 'assistant_message'), 10000, 'assistant message');
      ws.ws.send(JSON.stringify({ type: 'user_message', text: 'My email is alice@example.com and my phone is +381 64 123 4567.' }));
      await waitFor(
        async () => {
          const data = (await (await fetch(`${base}/api/sessions/${redactionSession.id}`)).json()).session;
          return data?.transcript?.some((entry) => entry.role === 'user' && /alice@example\.com/.test(entry.text));
        },
        10000,
        'user transcript entry'
      );
      ws.ws.send(JSON.stringify({ type: 'end' }));
      await waitFor(
        async () => {
          const data = (await (await fetch(`${base}/api/sessions/${redactionSession.id}`)).json()).session;
          return data?.status === 'ended' && data?.redaction;
        },
        10000,
        'session ended and redacted'
      );
    } finally {
      try {
        ws.ws.close();
      } catch {
        /* ignore */
      }
    }
    const afterRedaction = (await (await fetch(`${base}/api/sessions/${redactionSession.id}`)).json()).session;
    const transcriptText = afterRedaction.transcript.map((entry) => entry.text).join('\n');
    assert.equal(transcriptText.includes('alice@example.com'), false);
    assert.equal(transcriptText.includes('+381 64 123 4567'), false);
    assert.match(transcriptText, /\[REDACTED_EMAIL\]/);
    assert.match(transcriptText, /\[REDACTED_PHONE\]/);
    assert.ok(afterRedaction.redaction.total >= 2, JSON.stringify(afterRedaction.redaction));
    assert.equal(afterRedaction.redaction.counts.email, 1);
    assert.equal(afterRedaction.redaction.counts.phone, 1);
    assert.equal(afterRedaction.redaction.transcripts, true);
    assert.equal(afterRedaction.visitor.email, 'alice@example.com', 'lead contact data is kept separately from transcript redaction');

    const exportAlice = await jsonFetch(`${base}/api/privacy/export?email=alice@example.com`);
    assert.equal(exportAlice.res.status, 200);
    assert.equal(exportAlice.data.sessions.length, 1);
    assert.equal(JSON.stringify(exportAlice.data.sessions[0].transcript).includes('alice@example.com'), false);
    assert.ok(exportAlice.data.redaction.redactedSessions >= 1);

    const sweep = await jsonFetch(`${base}/api/privacy/redact-sessions`, { method: 'POST', headers: JSON_HEADERS, body: '{}' });
    assert.equal(sweep.res.status, 200, JSON.stringify(sweep.data));
    assert.ok(sweep.data.sessions >= 1);

    // Consent proof from a visitor session.
    const consentSession = await createSession(base, 'privacy-demo', { visitor: { email: 'bob@example.com', name: 'Bob' } });
    const consentRes = await jsonFetch(`${base}/api/sessions/${consentSession.id}/consent`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ purpose: 'recording', email: 'bob@example.com', name: 'Bob', company: 'Bob Co' }),
    });
    assert.equal(consentRes.res.status, 201, JSON.stringify(consentRes.data));
    const bobConsent = consentRes.data.consent;
    assert.equal(bobConsent.status, 'granted');
    assert.equal(bobConsent.purpose, 'recording');
    assert.equal(bobConsent.version, 'v2');
    assert.equal(bobConsent.method, 'web_form');
    assert.match(bobConsent.proofHash, /^[a-f0-9]{64}$/);
    assert.ok(bobConsent.token.length >= 20);
    assert.equal(consentRes.data.token, bobConsent.token);
    const verify = await jsonFetch(`${base}/api/consents/verify/${bobConsent.token}`);
    assert.equal(verify.res.status, 200);
    assert.equal(verify.data.valid, true);
    assert.equal(verify.data.consent.subjectEmail, 'bob@example.com');
    assert.equal(verify.data.consent.proofHash, bobConsent.proofHash);

    // Imported/administrative consent proof.
    const imported = await jsonFetch(`${base}/api/privacy/consents`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({
        subjectEmail: 'carol@example.com',
        subjectName: 'Carol',
        purpose: 'marketing',
        statement: 'I agree to receive product updates.',
        version: 'v1',
        note: 'Signed at conference',
        expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      }),
    });
    assert.equal(imported.res.status, 201, JSON.stringify(imported.data));
    assert.equal(imported.data.consent.method, 'imported');
    assert.equal(imported.data.consent.purpose, 'marketing');

    const listed = await jsonFetch(`${base}/api/privacy/consents?purpose=marketing`);
    assert.equal(listed.res.status, 200);
    assert.equal(listed.data.consents.length, 1);
    assert.equal(listed.data.consents[0].subjectEmail, 'carol@example.com');
    assert.equal(listed.data.stats.granted >= 2, true);
    const csv = await fetch(`${base}/api/privacy/consents/export?format=csv`);
    assert.equal(csv.status, 200);
    const csvText = await csv.text();
    assert.match(csvText, /bob@example\.com/);
    assert.match(csvText, /carol@example\.com/);
    assert.match(csvText, /proofHash/);
    const consentJson = await jsonFetch(`${base}/api/privacy/consents/export?format=json&purpose=recording`);
    assert.equal(consentJson.data.count, 1);
    assert.equal(consentJson.data.consents[0].subjectEmail, 'bob@example.com');

    const revoked = await jsonFetch(`${base}/api/privacy/consents/${bobConsent.id}/revoke`, { method: 'POST', headers: JSON_HEADERS, body: '{}' });
    assert.equal(revoked.res.status, 200);
    assert.equal(revoked.data.consent.status, 'revoked');
    assert.ok(revoked.data.consent.revokedAt);
    const verifyRevoked = await jsonFetch(`${base}/api/consents/verify/${bobConsent.token}`);
    assert.equal(verifyRevoked.data.valid, false);
    assert.equal(verifyRevoked.data.consent.status, 'revoked');

    // Data-subject export then delete removes sessions and consent records.
    const exportBob = await jsonFetch(`${base}/api/privacy/export?email=bob@example.com`);
    assert.equal(exportBob.data.sessions.length, 1);
    assert.equal(exportBob.data.consents.length, 1);
    const deleteBob = await jsonFetch(`${base}/api/privacy/delete`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ email: 'bob@example.com' }),
    });
    assert.equal(deleteBob.res.status, 200);
    assert.equal(deleteBob.data.sessions, 1);
    assert.equal(deleteBob.data.consents, 1);
    assert.equal((await fetch(`${base}/api/sessions/${consentSession.id}`)).status, 404);
    const afterDelete = await jsonFetch(`${base}/api/privacy/consents?email=bob@example.com`);
    assert.equal(afterDelete.data.consents.length, 0);

    // Recording consent gating: no consent = recording skipped; consent = not skipped.
    const gate = await jsonFetch(`${base}/api/privacy/redaction`, {
      method: 'PATCH',
      headers: JSON_HEADERS,
      body: JSON.stringify({ redactionEnabled: false, requireConsentForRecording: true }),
    });
    assert.equal(gate.res.status, 200);
    const publicFlow = await jsonFetch(`${base}/api/d/privacy-demo`);
    assert.equal(publicFlow.data.flow.consent.required, true);
    assert.equal(publicFlow.data.flow.consent.text, 'I agree to this demo being recorded.');
    assert.equal(publicFlow.data.flow.consent.version, 'v2');

    const noConsentSession = await createSession(base, 'privacy-demo', { visitor: { email: 'nope@example.com' } });
    const wsNoConsent = await endSessionOverWs(noConsentSession);
    try {
      await new Promise((r) => setTimeout(r, 600));
      wsNoConsent.ws.send(JSON.stringify({ type: 'end' }));
      await waitFor(
        async () => {
          const data = (await (await fetch(`${base}/api/sessions/${noConsentSession.id}`)).json()).session;
          return data?.status === 'ended' && data?.recording;
        },
        10000,
        'skipped recording'
      );
    } finally {
      wsNoConsent.ws.close();
    }
    const noConsentDone = (await (await fetch(`${base}/api/sessions/${noConsentSession.id}`)).json()).session;
    assert.equal(noConsentDone.recording.status, 'skipped');
    assert.match(noConsentDone.recording.error || '', /consent/i);

    const withConsentSession = await createSession(base, 'privacy-demo', { visitor: { email: 'yes@example.com' } });
    const granted = await jsonFetch(`${base}/api/sessions/${withConsentSession.id}/consent`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ purpose: 'recording' }),
    });
    assert.equal(granted.res.status, 201);
    const wsWithConsent = await endSessionOverWs(withConsentSession);
    try {
      await new Promise((r) => setTimeout(r, 1200));
      wsWithConsent.ws.send(JSON.stringify({ type: 'end' }));
      await waitFor(
        async () => {
          const data = (await (await fetch(`${base}/api/sessions/${withConsentSession.id}`)).json()).session;
          return data?.status === 'ended' && data?.recording && data.recording.status !== 'recording';
        },
        15000,
        'consented recording finished'
      );
    } finally {
      wsWithConsent.ws.close();
    }
    const withConsentDone = (await (await fetch(`${base}/api/sessions/${withConsentSession.id}`)).json()).session;
    assert.notEqual(withConsentDone.recording.status, 'skipped');

    const retention = await jsonFetch(`${base}/api/retention/run`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ days: 3650 }),
    });
    assert.equal(retention.res.status, 200);
    assert.equal(typeof retention.data.consents, 'number');

    const policy = await jsonFetch(`${base}/api/privacy/policy`);
    assert.equal(policy.res.status, 200);
    assert.equal(policy.data.consentPolicy.requireConsentForRecording, true);
    assert.equal(policy.data.consentPolicy.text, 'I agree to this demo being recorded.');
    assert.equal(policy.data.consentPolicy.version, 'v2');
    assert.ok(policy.data.subjectRights.consents);
    assert.equal(policy.data.consents.total >= 2, true);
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
