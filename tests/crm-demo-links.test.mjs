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

test('CRM-triggered personalized demo links: secrets, upsert, private personalization, video and revocation', { timeout: 60000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-crm-links-'));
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
      REMONA_API_KEY: 'test-crm-key',
      RATE_LIMIT_ENABLED: 'off',
      REMONA_VIDEO_WORKER_MODE: 'external',
      LOG_LEVEL: 'error',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  const jsonHeaders = { 'Content-Type': 'application/json' };
  try {
    await waitHealth(base);
    const flowRes = await fetch(`${base}/api/flows`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({
        name: 'CRM Demo',
        slug: 'crm-demo',
        product: 'Acme',
        targetUrl: `${base}/demo-app/`,
        mode: 'mapped',
        opening: 'Hi {name}, this demo for {company} covers {goal}.',
        headline: 'Demo prepared for {company}',
        ctaLabel: 'Book next step for {company}',
        steps: [],
      }),
    });
    assert.equal(flowRes.status, 201, stderr);
    const flow = (await flowRes.json()).flow;

    const initial = await (await fetch(`${base}/api/crm/webhook`)).json();
    assert.equal(initial.webhook.configured, false);
    assert.equal(initial.webhook.endpoint, `${base}/api/crm/events`);

    const saveRes = await fetch(`${base}/api/crm/webhook`, {
      method: 'PATCH',
      headers: jsonHeaders,
      body: JSON.stringify({ defaultFlowId: flow.id, autoVideo: false, defaultTtlHours: 24 }),
    });
    assert.equal(saveRes.status, 200, await saveRes.clone().text().catch(() => ''));
    const saved = await saveRes.json();
    assert.equal(saved.webhook.defaultFlowId, flow.id);
    assert.equal(saved.webhook.defaultTtlHours, 24);
    assert.equal(saved.webhook.configured, false);

    const rotateRes = await fetch(`${base}/api/crm/webhook/rotate`, { method: 'POST' });
    assert.equal(rotateRes.status, 201);
    const rotated = await rotateRes.json();
    assert.match(rotated.secret, /^rmcrm_/);
    assert.equal(rotated.secretShownOnce, true);
    assert.equal(rotated.webhook.configured, true);
    assert.equal(rotated.webhook.enabled, true);
    assert.ok(rotated.webhook.prefix);
    const secret = rotated.secret;

    const configAfter = await (await fetch(`${base}/api/crm/webhook`)).text();
    assert.equal(configAfter.includes(secret), false, 'plaintext CRM secret is never returned again');
    assert.equal(configAfter.includes('secretHash'), false, 'secret hash is not exposed to the dashboard');
    const persisted = JSON.parse(fs.readFileSync(path.join(dataDir, 'db.json'), 'utf8'));
    assert.equal(JSON.stringify(persisted).includes(secret), false, 'plaintext CRM secret is not stored in db.json');

    const noSecret = await fetch(`${base}/api/crm/events`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ event: 'lead.created', lead: { email: 'ana@acme.com' } }),
    });
    assert.equal(noSecret.status, 401);
    const badSecret = await fetch(`${base}/api/crm/events`, {
      method: 'POST',
      headers: { ...jsonHeaders, 'X-Remona-CRM-Secret': 'rmcrm_wrong' },
      body: JSON.stringify({ event: 'lead.created', lead: { email: 'ana@acme.com' } }),
    });
    assert.equal(badSecret.status, 401);

    const eventHeaders = { ...jsonHeaders, 'X-Remona-CRM-Secret': secret };
    const leadEvent = await fetch(`${base}/api/crm/events`, {
      method: 'POST',
      headers: eventHeaders,
      body: JSON.stringify({
        event: 'lead.created',
        provider: 'hubspot',
        lead: { id: 'hs-lead-1', email: 'ana@acme.com', name: 'Ana Petrovic', company: 'Acme Inc.' },
        deal: { id: 'hs-deal-9', stage: 'qualified', amount: 4200, currency: 'eur' },
        goal: 'create the first invoice',
      }),
    });
    assert.equal(leadEvent.status, 201, `${stderr}\n${await leadEvent.clone().text().catch(() => '')}`);
    const lead = await leadEvent.json();
    assert.equal(lead.ok, true);
    assert.equal(lead.link.signed, true);
    assert.ok(lead.link.expiresAt);
    assert.equal(lead.link.crm.provider, 'hubspot');
    assert.equal(lead.link.crm.externalId, 'hs-deal-9');
    assert.equal(lead.link.crm.dealId, 'hs-deal-9');
    assert.equal(lead.link.crm.stage, 'qualified');
    assert.equal(lead.link.crm.amount, 4200);
    assert.equal(lead.link.personalization.email, 'ana@acme.com');
    assert.equal(lead.link.personalization.company, 'Acme Inc.');
    assert.equal(lead.link.personalization.goal, 'create the first invoice');
    assert.ok(lead.link.code.length >= 14, 'CRM links use a longer bearer code');

    const crmUrl = new URL(lead.url);
    assert.equal(crmUrl.pathname, `/l/${lead.link.code}`);
    assert.ok(crmUrl.searchParams.get('exp'));
    assert.ok(crmUrl.searchParams.get('sig'));
    for (const param of ['email', 'name', 'company', 'goal', 'uid', 'plan']) {
      assert.equal(crmUrl.searchParams.has(param), false, `${param} must not leak into the URL`);
    }

    const redirect = await fetch(crmUrl.toString(), { redirect: 'manual', headers: { 'user-agent': 'Mozilla/5.0' } });
    assert.equal(redirect.status, 302);
    const location = new URL(redirect.headers.get('location'));
    assert.equal(location.pathname, '/d/crm-demo');
    assert.equal(location.searchParams.get('remona_link'), lead.link.code);
    assert.equal(location.searchParams.has('email'), false);
    const exp = crmUrl.searchParams.get('exp');
    const sig = crmUrl.searchParams.get('sig');

    // Stored buyer context personalizes the lobby and session without query PII.
    const infoRes = await fetch(`${base}/api/d/crm-demo?remona_link=${lead.link.code}&exp=${exp}&sig=${sig}`);
    assert.equal(infoRes.status, 200);
    const info = await infoRes.json();
    assert.equal(info.flow.opening, 'Hi Ana Petrovic, this demo for Acme Inc. covers create the first invoice.');
    assert.equal(info.flow.headline, 'Demo prepared for Acme Inc.');
    assert.equal(info.flow.ctaLabel, 'Book next step for Acme Inc.');
    const unsignedInfo = await (await fetch(`${base}/api/d/crm-demo?remona_link=${lead.link.code}`)).json();
    assert.equal(unsignedInfo.flow.opening.includes('Ana Petrovic'), false, 'signed link needs exp/sig before using stored context');

    const sessionRes = await fetch(`${base}/api/d/crm-demo/sessions`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ linkCode: lead.link.code, source: { exp, sig } }),
    });
    assert.equal(sessionRes.status, 201, await sessionRes.clone().text().catch(() => ''));
    const session = await sessionRes.json();
    assert.match(session.flow.opening, /Hi Ana Petrovic/);
    const savedSession = (await (await fetch(`${base}/api/sessions/${session.session.id}`)).json()).session;
    assert.equal(savedSession.linkCode, lead.link.code);
    assert.equal(savedSession.personalization.email, 'ana@acme.com');
    assert.equal(savedSession.personalization.company, 'Acme Inc.');
    const badSession = await fetch(`${base}/api/d/crm-demo/sessions`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ linkCode: lead.link.code, source: { exp, sig: 'tampered' } }),
    });
    assert.equal(badSession.status, 403);

    // Repeated events for the same lead/deal update the same link instead of creating duplicates.
    const updateEvent = await fetch(`${base}/api/crm/events`, {
      method: 'POST',
      headers: eventHeaders,
      body: JSON.stringify({
        event: 'deal.stage_changed',
        provider: 'hubspot',
        lead: { id: 'hs-lead-1', email: 'ana@acme.com', name: 'Ana Petrovic', company: 'Acme Inc.' },
        deal: { id: 'hs-deal-9', stage: 'demo', amount: 5000, currency: 'eur' },
        plan: 'Pro',
        goal: 'roll out to five teams',
      }),
    });
    assert.equal(updateEvent.status, 200, await updateEvent.clone().text().catch(() => ''));
    const updated = await updateEvent.json();
    assert.equal(updated.link.id, lead.link.id);
    assert.equal(updated.link.code, lead.link.code);
    assert.equal(updated.link.personalization.plan, 'Pro');
    assert.equal(updated.link.crm.stage, 'demo');
    const listed = (await (await fetch(`${base}/api/flows/${flow.id}/links`)).json()).links;
    assert.equal(listed.length, 1);

    // Optional personalized walkthrough video is queued with the link context.
    const videoEvent = await fetch(`${base}/api/crm/events`, {
      method: 'POST',
      headers: eventHeaders,
      body: JSON.stringify({
        event: 'deal.created',
        provider: 'hubspot',
        video: true,
        lead: { id: 'hs-lead-2', email: 'marko@globex.com', name: 'Marko', company: 'Globex' },
        deal: { id: 'hs-deal-10', stage: 'new' },
      }),
    });
    assert.equal(videoEvent.status, 201, await videoEvent.clone().text().catch(() => ''));
    const videoData = await videoEvent.json();
    assert.equal(videoData.video.status, 'queued');
    assert.equal(videoData.link.videoJobId, videoData.video.id);
    assert.equal(videoData.link.video.id, videoData.video.id);
    const videoJob = await (await fetch(`${base}/api/video-jobs/${videoData.video.id}`)).json();
    assert.equal(videoJob.job.personalization.company, 'Globex');

    // Revocation stops redirects and sessions immediately.
    const revokeRes = await fetch(`${base}/api/links/${lead.link.id}/revoke`, { method: 'POST' });
    assert.equal(revokeRes.status, 200, await revokeRes.clone().text().catch(() => ''));
    const revoked = (await revokeRes.json()).link;
    assert.equal(revoked.revoked, true);
    const revokedRedirect = await fetch(crmUrl.toString(), { redirect: 'manual' });
    assert.equal(revokedRedirect.status, 410);
    const revokedSession = await fetch(`${base}/api/d/crm-demo/sessions`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ linkCode: lead.link.code, source: { exp, sig } }),
    });
    assert.equal(revokedSession.status, 410);

    // A later event for the same external record creates a fresh link with a new code.
    const postRevoke = await fetch(`${base}/api/crm/events`, {
      method: 'POST',
      headers: eventHeaders,
      body: JSON.stringify({
        event: 'lead.updated',
        provider: 'hubspot',
        lead: { id: 'hs-lead-1', email: 'ana@acme.com', name: 'Ana Petrovic', company: 'Acme Inc.' },
        deal: { id: 'hs-deal-9', stage: 'demo' },
      }),
    });
    assert.equal(postRevoke.status, 201, await postRevoke.clone().text().catch(() => ''));
    const fresh = await postRevoke.json();
    assert.notEqual(fresh.link.code, lead.link.code);
    assert.equal(fresh.link.revoked, false);

    // A zero-hour TTL creates a signed, non-expiring link (exp=0) that still resolves.
    const foreverEvent = await fetch(`${base}/api/crm/events`, {
      method: 'POST',
      headers: eventHeaders,
      body: JSON.stringify({
        event: 'lead.created',
        provider: 'pipedrive',
        ttlHours: 0,
        lead: { id: 'pd-lead-7', email: 'forever@acme.com', name: 'Forever Lead' },
      }),
    });
    assert.equal(foreverEvent.status, 201, await foreverEvent.clone().text().catch(() => ''));
    const forever = await foreverEvent.json();
    assert.equal(forever.link.expiresAt, undefined);
    const foreverUrl = new URL(forever.url);
    assert.equal(foreverUrl.searchParams.get('exp'), '0');
    assert.ok(foreverUrl.searchParams.get('sig'));
    const foreverRedirect = await fetch(foreverUrl.toString(), { redirect: 'manual' });
    assert.equal(foreverRedirect.status, 302);
    assert.ok(foreverRedirect.headers.get('location'));

    // Rotating the secret invalidates the previous one.
    const rotateAgain = await (await fetch(`${base}/api/crm/webhook/rotate`, { method: 'POST' })).json();
    assert.notEqual(rotateAgain.secret, secret);
    const oldSecretEvent = await fetch(`${base}/api/crm/events`, {
      method: 'POST',
      headers: eventHeaders,
      body: JSON.stringify({ event: 'lead.created', lead: { email: 'x@acme.com' } }),
    });
    assert.equal(oldSecretEvent.status, 401);
    const newSecretEvent = await fetch(`${base}/api/crm/events`, {
      method: 'POST',
      headers: { ...jsonHeaders, 'X-Remona-CRM-Secret': rotateAgain.secret },
      body: JSON.stringify({ event: 'lead.created', lead: { email: 'x@acme.com', name: 'X' } }),
    });
    assert.equal(newSecretEvent.status, 201, await newSecretEvent.clone().text().catch(() => ''));

    // A paused workspace webhook returns 403 instead of processing events.
    const paused = await fetch(`${base}/api/crm/webhook`, {
      method: 'PATCH',
      headers: jsonHeaders,
      body: JSON.stringify({ enabled: false }),
    });
    assert.equal(paused.status, 200);
    const pausedEvent = await fetch(`${base}/api/crm/events`, {
      method: 'POST',
      headers: { ...jsonHeaders, 'X-Remona-CRM-Secret': rotateAgain.secret },
      body: JSON.stringify({ event: 'lead.created', lead: { email: 'paused@acme.com', name: 'Paused' } }),
    });
    assert.equal(pausedEvent.status, 403);
    await fetch(`${base}/api/crm/webhook`, {
      method: 'PATCH',
      headers: jsonHeaders,
      body: JSON.stringify({ enabled: true }),
    });

    // Unsupported events and missing buyer context are rejected.
    const badEvent = await fetch(`${base}/api/crm/events`, {
      method: 'POST',
      headers: { ...jsonHeaders, 'X-Remona-CRM-Secret': rotateAgain.secret },
      body: JSON.stringify({ event: 'invoice.paid', lead: { email: 'y@acme.com' } }),
    });
    assert.equal(badEvent.status, 400);
    const noContext = await fetch(`${base}/api/crm/events`, {
      method: 'POST',
      headers: { ...jsonHeaders, 'X-Remona-CRM-Secret': rotateAgain.secret },
      body: JSON.stringify({ event: 'lead.created', lead: {} }),
    });
    assert.equal(noContext.status, 400);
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
