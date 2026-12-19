import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';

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
  let lastErr;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${base}/api/health`);
      if (res.ok) return await res.json();
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`server did not become healthy: ${lastErr?.message || 'timeout'}`);
}

test('Lead webhook, HubSpot sync, recap email and change requests', { timeout: 60000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run `pnpm build` first');
    return;
  }
  const seen = [];
  const mock = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      let parsed = null;
      try {
        parsed = body ? JSON.parse(body) : null;
      } catch {
        parsed = body;
      }
      seen.push({ method: req.method, url: req.url, body: parsed });
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/crm/v3/objects/contacts/search') {
        res.end(JSON.stringify({ results: [] }));
      } else if (req.url === '/crm/v3/objects/contacts') {
        res.statusCode = 201;
        res.end(JSON.stringify({ id: 'hs-contact-1' }));
      } else if (req.url === '/crm/v3/objects/notes') {
        res.statusCode = 201;
        res.end(JSON.stringify({ id: 'hs-note-1' }));
      } else if (req.url === '/crm/v3/objects/tasks') {
        res.statusCode = 201;
        res.end(JSON.stringify({ id: 'hs-task-1' }));
      } else if (req.url === '/crm/v3/objects/deals') {
        res.statusCode = 201;
        res.end(JSON.stringify({ id: 'hs-deal-1' }));
      } else if (req.url.startsWith('/crm/v4/objects/notes/')) {
        res.end(JSON.stringify({ ok: true }));
      } else if (req.url === '/emails') {
        res.end(JSON.stringify({ id: 'email-1' }));
      } else {
        res.end(JSON.stringify({ ok: true }));
      }
    });
  });
  await new Promise((resolve) => mock.listen(0, '127.0.0.1', resolve));
  const mockPort = mock.address().port;
  const mockBase = `http://127.0.0.1:${mockPort}`;

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opendemo-crm-'));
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
      LLM_API_KEY: '',
      TTS_ENABLED: 'off',
      LOG_LEVEL: 'error',
      LEAD_WEBHOOK_URL: `${mockBase}/lead`,
      CHANGE_WEBHOOK_URL: `${mockBase}/change`,
      HUBSPOT_ACCESS_TOKEN: 'test-token',
      HUBSPOT_API_BASE: mockBase,
      RESEND_API_KEY: 'test-resend',
      EMAIL_FROM: 'demo@example.com',
      RESEND_API_BASE: mockBase,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => {
    stderr += d.toString();
  });

  try {
    const health = await waitHealth(base);
    assert.equal(health.crm.webhook, true);
    assert.equal(health.crm.hubspot, true);
    assert.equal(health.crm.email, true);
    assert.equal(health.crm.changeWebhook, true);

    const sessRes = await fetch(`${base}/api/flows/acme-demo/sessions`, { method: 'POST' });
    assert.equal(sessRes.status, 201);
    const sessData = await sessRes.json();
    const sessionId = sessData.session.id;

    const leadRes = await fetch(`${base}/api/sessions/${sessionId}/lead`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Ada Lovelace', email: 'ada@example.com', note: 'Interested in pricing' }),
    });
    assert.equal(leadRes.status, 200);
    const leadData = await leadRes.json();
    assert.equal(leadData.ok, true);
    assert.match(leadData.recap.subject, /recap/i);
    assert.match(leadData.recap.body, /Ada/);
    assert.ok(leadData.followUp, 'follow-up draft should be generated');
    assert.ok(leadData.followUp.dueAt, 'follow-up should have a due date');
    const providers = (leadData.crm || []).map((d) => `${d.provider}:${d.ok}`).sort();
    assert.deepEqual(providers, ['hubspot:true', 'webhook:true']);

    const webhook = seen.find((r) => r.url === '/lead');
    assert.ok(webhook, 'lead webhook call recorded');
    assert.equal(webhook.body.event, 'lead.captured');
    assert.equal(webhook.body.lead.email, 'ada@example.com');
    assert.match(webhook.body.recap.body, /Ada/);
    assert.equal(webhook.body.flow.slug || webhook.body.flow.token, 'acme-demo');

    const note = seen.find((r) => r.url === '/crm/v3/objects/notes');
    assert.ok(note, 'HubSpot note was created');
    assert.match(note.body.properties.hs_note_body, /Acme/);
    const contact = seen.find((r) => r.url === '/crm/v3/objects/contacts');
    assert.equal(contact.body.properties.firstname, 'Ada');
    assert.equal(contact.body.properties.lastname, 'Lovelace');
    const task = seen.find((r) => r.url === '/crm/v3/objects/tasks');
    assert.ok(task, 'HubSpot task was created');
    assert.match(task.body.properties.hs_task_subject, /Follow up: Acme/);
    assert.equal(task.body.properties.hs_task_status, 'NOT_STARTED');
    assert.ok(seen.some((r) => r.url === '/crm/v4/objects/tasks/hs-task-1/associations/default/contacts/hs-contact-1'));
    const deal = seen.find((r) => r.url === '/crm/v3/objects/deals');
    assert.ok(deal, 'HubSpot deal was created');
    assert.match(deal.body.properties.dealname, /Acme/);
    assert.equal(deal.body.properties.dealstage, 'appointmentscheduled');
    assert.ok(seen.some((r) => r.url === '/crm/v4/objects/deals/hs-deal-1/associations/default/contacts/hs-contact-1'));

    // Send recap through Resend-compatible endpoint.
    const recapRes = await fetch(`${base}/api/sessions/${sessionId}/recap/send`, { method: 'POST' });
    assert.equal(recapRes.status, 200);
    const recapData = await recapRes.json();
    assert.equal(recapData.ok, true);
    assert.ok(recapData.draft.sentAt);
    assert.equal(recapData.draft.provider, 'resend');
    const email = seen.find((r) => r.url === '/emails');
    assert.ok(email, 'Resend send recorded');
    assert.deepEqual(email.body.to, ['ada@example.com']);
    assert.match(email.body.text, /Ada/);
    const trackingToken = leadData.recap.trackingToken;
    assert.ok(trackingToken, 'recap has a tracking token');
    assert.match(email.body.html, /api\/track\/open\//);
    assert.match(email.body.html, /api\/track\/unsubscribe\//);

    // Open pixel, click redirect and unsubscribe are recorded on the session.
    const pixel = await fetch(`${base}/api/track/open/${trackingToken}.gif`);
    assert.equal(pixel.status, 200);
    assert.match(pixel.headers.get('content-type') || '', /image\/gif/);
    const click = await fetch(`${base}/api/track/click/${trackingToken}?url=${encodeURIComponent('https://example.com/demo')}`, {
      redirect: 'manual',
    });
    assert.equal(click.status, 302);
    assert.equal(click.headers.get('location'), 'https://example.com/demo');
    assert.equal((await fetch(`${base}/api/track/click/${trackingToken}?url=javascript:alert(1)`)).status, 400);
    const unsub = await fetch(`${base}/api/track/unsubscribe/${trackingToken}`);
    assert.equal(unsub.status, 200);
    assert.match(await unsub.text(), /Unsubscribed/i);
    const trackedSession = await (await fetch(`${base}/api/sessions/${sessionId}`)).json();
    const eventTypes = (trackedSession.session.emailEvents || []).map((e) => e.type);
    assert.ok(eventTypes.includes('open'));
    assert.ok(eventTypes.includes('click'));
    assert.ok(eventTypes.includes('unsubscribe'));
    assert.ok(trackedSession.session.followUp?.canceledAt, 'unsubscribe cancels the scheduled follow-up');
    // After unsubscribe, manual send and scheduled run are refused/skipped.
    const recapAfterUnsub = await fetch(`${base}/api/sessions/${sessionId}/recap/send`, { method: 'POST' });
    assert.equal(recapAfterUnsub.status, 409);
    const run = await (await fetch(`${base}/api/follow-ups/run`, { method: 'POST' })).json();
    assert.equal(run.sent, 0);

    // Request a change: stored, listed, webhook notified, can be marked done.
    const reqRes = await fetch(`${base}/api/flows/acme-demo/change-requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Ada', email: 'ada@example.com', message: 'Add a Reports screen.' }),
    });
    assert.equal(reqRes.status, 201);
    const reqData = await reqRes.json();
    assert.equal(reqData.request.status, 'open');
    assert.equal(reqData.delivery.ok, true);
    const changeHook = seen.find((r) => r.url === '/change');
    assert.ok(changeHook, 'change webhook recorded');
    assert.equal(changeHook.body.event, 'change.requested');
    assert.equal(changeHook.body.changeRequest.message, 'Add a Reports screen.');

    const list = await (await fetch(`${base}/api/change-requests`)).json();
    assert.equal(list.requests.length, 1);
    const done = await (
      await fetch(`${base}/api/change-requests/${reqData.request.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'done' }),
      })
    ).json();
    assert.equal(done.request.status, 'done');
  } catch (err) {
    if (stderr) console.error('server stderr:\n' + stderr);
    throw err;
  } finally {
    mock.close();
    child.kill('SIGTERM');
    await Promise.race([once(child, 'exit'), new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
