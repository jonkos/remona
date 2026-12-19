import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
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

function startReceiver() {
  const requests = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      let body = null;
      try {
        body = raw ? JSON.parse(raw) : null;
      } catch {
        body = raw;
      }
      requests.push({ path: req.url, headers: req.headers, body });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, requests, port: server.address().port }));
  });
}

test('Warm handoff copilot: brief, transcript, replies, slots, booking link and Slack/Teams/webhook delivery', { timeout: 90000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const receiver = await startReceiver();
  const receiverBase = `http://127.0.0.1:${receiver.port}`;
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-warm-handoff-'));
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
    const initial = await (await fetch(`${base}/api/handoff/settings`)).json();
    assert.equal(initial.settings.enabled, true);
    assert.equal(initial.destinations.any, false);
    assert.equal(initial.settings.timezone, 'UTC');

    const badUrl = await fetch(`${base}/api/handoff/settings`, {
      method: 'PATCH',
      headers: jsonHeaders,
      body: JSON.stringify({ bookingUrl: 'calendly.com/not-a-url' }),
    });
    assert.equal(badUrl.status, 400);
    const badTz = await fetch(`${base}/api/handoff/settings`, {
      method: 'PATCH',
      headers: jsonHeaders,
      body: JSON.stringify({ timezone: 'Not/A_Timezone' }),
    });
    assert.equal(badTz.status, 400);

    const bookingUrl = 'https://cal.example.com/ae-ana';
    const meetingUrl = 'https://meet.example.com/room-1';
    const settingsRes = await fetch(`${base}/api/handoff/settings`, {
      method: 'PATCH',
      headers: jsonHeaders,
      body: JSON.stringify({
        enabled: true,
        bookingUrl,
        meetingUrl,
        slackWebhookUrl: `${receiverBase}/slack`,
        teamsWebhookUrl: `${receiverBase}/teams`,
        webhookUrl: `${receiverBase}/webhook`,
        timezone: 'Europe/Belgrade',
        ownerName: 'AE Ana',
        ownerEmail: 'ae@acme.com',
      }),
    });
    assert.equal(settingsRes.status, 200, await settingsRes.clone().text().catch(() => ''));
    const savedSettings = await settingsRes.json();
    assert.equal(savedSettings.settings.bookingUrl, bookingUrl);
    assert.equal(savedSettings.settings.timezone, 'Europe/Belgrade');
    assert.deepEqual(savedSettings.destinations, { slack: true, teams: true, webhook: true, any: true });

    const sessRes = await fetch(`${base}/api/d/acme-demo/sessions`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({
        visitor: { id: 'v-ana', name: 'Ana Petrovic', email: 'ana@acme.com', company: 'Acme Inc.' },
        personalization: { plan: 'Pro', goal: 'create the first invoice' },
      }),
    });
    assert.equal(sessRes.status, 201, stderr);
    const sessionId = (await sessRes.json()).session.id;

    receiver.requests.length = 0;
    const handoffRes = await fetch(`${base}/api/sessions/${sessionId}/handoff`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ reason: 'visitor_clicked' }),
    });
    assert.equal(handoffRes.status, 200, `${stderr}\n${await handoffRes.clone().text().catch(() => '')}`);
    const handoff = await handoffRes.json();
    assert.equal(handoff.ok, true);
    assert.equal(handoff.handoff.status, 'requested');
    assert.equal(handoff.bookingUrl, bookingUrl);
    assert.equal(handoff.brief.source, 'rules');
    assert.match(handoff.brief.summary, /Ana Petrovic/);
    assert.match(handoff.brief.summary, /Acme Inc\./);
    assert.match(handoff.brief.nextStep, /Assign this conversation now/);
    assert.equal(handoff.brief.visitor.email, 'ana@acme.com');
    assert.equal(handoff.brief.visitor.plan, 'Pro');
    assert.equal(handoff.brief.bookingUrl, bookingUrl);
    assert.equal(handoff.brief.meetingUrl, meetingUrl);
    assert.ok(handoff.brief.suggestedReplies.length >= 3);
    assert.ok(handoff.brief.suggestedReplies.some((r) => /Ana/.test(r.text) && /Acme Inc\./.test(r.text)));
    assert.ok(handoff.brief.suggestedReplies.some((r) => r.text.includes(bookingUrl)));
    assert.equal(handoff.brief.slots.length, 4);
    assert.equal(handoff.brief.slots[0].timezone, 'Europe/Belgrade');
    assert.ok(handoff.brief.slots[0].label);
    assert.ok(new Date(handoff.brief.slots[0].end) > new Date(handoff.brief.slots[0].start));
    assert.ok(handoff.handoff.notifiedAt);
    assert.equal(handoff.deliveries.length, 3);
    assert.deepEqual(handoff.deliveries.map((d) => d.provider).sort(), ['slack', 'teams', 'webhook']);
    assert.ok(handoff.deliveries.every((d) => d.ok), JSON.stringify(handoff.deliveries));

    // Slack, Teams and the generic webhook each received the AE-ready package.
    assert.equal(receiver.requests.length, 3, JSON.stringify(receiver.requests.map((r) => r.path)));
    const slackReq = receiver.requests.find((r) => r.path === '/slack');
    const teamsReq = receiver.requests.find((r) => r.path === '/teams');
    const webhookReq = receiver.requests.find((r) => r.path === '/webhook');
    assert.ok(slackReq && teamsReq && webhookReq);
    assert.equal(slackReq.body.text.includes('Ana Petrovic'), true);
    const slackText = JSON.stringify(slackReq.body.blocks);
    assert.match(slackText, /AI brief/);
    assert.match(slackText, /Suggested replies/);
    assert.match(slackText, /Suggested times/);
    assert.match(slackText, /Open booking link/);
    assert.match(slackText, /create the first invoice/);
    assert.equal(teamsReq.body['@type'], 'MessageCard');
    assert.match(teamsReq.body.text, /AI brief/);
    assert.match(teamsReq.body.text, /Ana Petrovic/);
    assert.match(teamsReq.body.text, /Suggested replies/);
    assert.equal(teamsReq.body.potentialAction[0].targets[0].uri, bookingUrl);
    assert.equal(webhookReq.body.event, 'handoff.requested');
    assert.equal(webhookReq.body.sessionId, sessionId);
    assert.equal(webhookReq.body.visitor.email, 'ana@acme.com');
    assert.equal(webhookReq.body.brief.bookingUrl, bookingUrl);
    assert.equal(webhookReq.body.brief.meetingUrl, meetingUrl);
    assert.ok(webhookReq.body.brief.suggestedReplies.length >= 3);
    assert.equal(webhookReq.body.brief.slots.length, 4);
    assert.ok(Array.isArray(webhookReq.body.transcript));
    assert.equal(webhookReq.body.meetingHostUrl, meetingUrl);

    // The session persists the brief and delivery log for the AE dashboard.
    const saved = (await (await fetch(`${base}/api/sessions/${sessionId}`)).json()).session;
    assert.equal(saved.handoff.status, 'requested');
    assert.equal(saved.handoff.brief.summary, handoff.brief.summary);
    assert.equal(saved.handoff.deliveries.length, 3);
    assert.ok(saved.handoff.notifiedAt);

    // Resending uses the same AE brief and notifies destinations again.
    const notifyRes = await fetch(`${base}/api/sessions/${sessionId}/handoff/notify`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({}),
    });
    assert.equal(notifyRes.status, 200, await notifyRes.clone().text().catch(() => ''));
    const notified = await notifyRes.json();
    assert.equal(notified.deliveries.length, 3);
    assert.equal(notified.session.handoff.deliveries.length, 6);
    assert.equal(receiver.requests.length, 6);

    // The AE can resolve the handoff.
    const resolveRes = await fetch(`${base}/api/sessions/${sessionId}/handoff/resolve`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({}),
    });
    assert.equal(resolveRes.status, 200, await resolveRes.clone().text().catch(() => ''));
    const resolved = await resolveRes.json();
    assert.equal(resolved.handoff.status, 'resolved');
    assert.ok(resolved.handoff.resolvedAt);
    assert.equal(resolved.session.handoff.status, 'resolved');
    const resolveAgain = await fetch(`${base}/api/sessions/${sessionId}/handoff/resolve`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({}),
    });
    assert.equal(resolveAgain.status, 200, 'resolving an already resolved handoff is idempotent');
    const cleared = await fetch(`${base}/api/handoff/settings`, {
      method: 'PATCH',
      headers: jsonHeaders,
      body: JSON.stringify({ bookingUrl: '', teamsWebhookUrl: '', ownerName: '' }),
    });
    assert.equal(cleared.status, 200);
    const clearedData = await cleared.json();
    assert.equal(clearedData.settings.bookingUrl, '');
    assert.equal(clearedData.settings.teamsWebhookUrl, '');
    assert.equal(clearedData.settings.ownerName, '');
    assert.equal(clearedData.destinations.teams, false);
    assert.equal(clearedData.destinations.slack, true);

    // Unit check: transcript lines and visitor questions flow into the brief.
    const { buildHandoffBrief } = await import(path.join(root, 'dist', 'handoff.js'));
    const session = {
      id: 's-1',
      teamId: 'team-default',
      flowId: 'f-1',
      status: 'active',
      transcript: [
        { role: 'user', text: 'How does pricing work for 20 seats?', at: '2026-12-19T10:00:00.000Z' },
        { role: 'assistant', text: 'Plans scale by seats and usage.', at: '2026-12-19T10:00:05.000Z' },
        { role: 'user', text: 'Can we import from spreadsheets?', at: '2026-12-19T10:00:10.000Z' },
      ],
      visitor: { name: 'Marko Markovic', email: 'marko@globex.com', company: 'Globex' },
      personalization: { plan: 'Scale', goal: 'migrate invoices' },
      summary: 'Evaluated Pro vs Scale for a 20-person team.',
      durationSeconds: 240,
      screensReached: [],
      createdAt: '2026-12-19T10:00:00.000Z',
    };
    const flow = {
      id: 'f-1',
      token: 'acme-demo',
      slug: 'acme-demo',
      name: 'Acme demo',
      product: 'Acme Invoicing',
      audience: 'Small teams',
      goal: 'Show invoicing',
      presenter: 'Demo agent',
      opening: 'Hi',
      ctaLabel: 'Book a call',
      ctaUrl: '',
    };
    const brief = await buildHandoffBrief(session, flow, { bookingUrl, timezone: 'UTC', ownerName: 'AE Ana' }, { baseUrl: base, llm: false });
    assert.equal(brief.transcript.length, 3);
    assert.equal(brief.keyQuestions[0], 'Can we import from spreadsheets?');
    assert.ok(brief.keyQuestions.includes('How does pricing work for 20 seats?'));
    assert.ok(brief.suggestedReplies.some((r) => /spreadsheets/.test(r.text)));
    assert.ok(brief.suggestedReplies.some((r) => r.text.includes(bookingUrl)));
    assert.match(brief.summary, /Marko Markovic/);
    assert.match(brief.summary, /spreadsheets/);
  } catch (err) {
    if (stderr) console.error('server stderr:\n' + stderr);
    throw err;
  } finally {
    child.kill('SIGTERM');
    receiver.server.close();
    await Promise.race([new Promise((r) => child.once('exit', r)), new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
