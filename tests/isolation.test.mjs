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

test('Multi-tenant isolation, public rate limit and scheduled follow-ups', { timeout: 60000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run `pnpm build` first');
    return;
  }
  const sentEmails = [];
  const mock = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/emails') {
        let parsed = null;
        try {
          parsed = JSON.parse(body);
        } catch {
          parsed = body;
        }
        sentEmails.push(parsed);
        res.end(JSON.stringify({ id: `email-${sentEmails.length}` }));
      } else {
        res.end(JSON.stringify({ ok: true }));
      }
    });
  });
  await new Promise((resolve) => mock.listen(0, '127.0.0.1', resolve));
  const mailBase = `http://127.0.0.1:${mock.address().port}`;

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opendemo-isolation-'));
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
      LOG_LEVEL: 'error',
      OPENDEMO_ALLOW_SIGNUP: 'on',
      RATE_LIMIT_SESSIONS_PER_MIN: '2',
      FOLLOWUP_DELAY_DAYS: '0',
      FOLLOWUP_INTERVAL_MS: '600000',
      RESEND_API_KEY: 'test-resend',
      EMAIL_FROM: 'demo@example.com',
      RESEND_API_BASE: mailBase,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => {
    stderr += d.toString();
  });
  const jsonHeaders = (cookie) => ({ 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) });

  try {
    await waitHealth(base);

    const signup = async (name, email, teamName) => {
      const res = await fetch(`${base}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, password: 'Password1', teamName }),
      });
      assert.equal(res.status, 201, await res.clone().text().catch(() => ''));
      const cookie = res.headers.get('set-cookie').split(';')[0];
      const data = await res.json();
      return { cookie, team: data.team, user: data.user };
    };
    const A = await signup('Alice', 'alice@example.com', 'Team A');
    const B = await signup('Bob', 'bob@example.com', 'Team B');
    assert.notEqual(A.team.id, B.team.id);

    const me = await (await fetch(`${base}/api/auth/me`, { headers: { Cookie: A.cookie } })).json();
    assert.equal(me.team.id, A.team.id);
    assert.equal(me.signupEnabled, true);

    // Flows are isolated per team.
    const createFlow = async (cookie, name, slug, extra = {}) => {
      const res = await fetch(`${base}/api/flows`, {
        method: 'POST',
        headers: jsonHeaders(cookie),
        body: JSON.stringify({ name, targetUrl: `${base}/demo-app/`, slug, ...extra }),
      });
      assert.equal(res.status, 201, await res.clone().text().catch(() => ''));
      return (await res.json()).flow;
    };
    const flowA = await createFlow(A.cookie, 'A demo', 'a-demo');
    const flowB = await createFlow(B.cookie, 'B demo', 'b-demo');
    assert.equal(flowA.teamId, A.team.id);
    assert.equal(flowB.teamId, B.team.id);

    const listA = await (await fetch(`${base}/api/flows`, { headers: { Cookie: A.cookie } })).json();
    const listB = await (await fetch(`${base}/api/flows`, { headers: { Cookie: B.cookie } })).json();
    assert.deepEqual(listA.flows.map((f) => f.id), [flowA.id]);
    assert.deepEqual(listB.flows.map((f) => f.id), [flowB.id]);
    assert.equal((await fetch(`${base}/api/flows/${flowB.id}`, { headers: { Cookie: A.cookie } })).status, 404);
    assert.equal(
      (await fetch(`${base}/api/flows/${flowB.id}`, { method: 'PATCH', headers: jsonHeaders(A.cookie), body: JSON.stringify({ name: 'hijack' }) })).status,
      404
    );
    assert.equal((await fetch(`${base}/api/flows/${flowB.id}`, { method: 'DELETE', headers: { Cookie: A.cookie } })).status, 404);

    // API keys are team-scoped: A's key never sees B's demo.
    const keyA = (await (await fetch(`${base}/api/keys`, { method: 'POST', headers: jsonHeaders(A.cookie), body: JSON.stringify({ name: 'A key' }) })).json()).key;
    const keyB = (await (await fetch(`${base}/api/keys`, { method: 'POST', headers: jsonHeaders(B.cookie), body: JSON.stringify({ name: 'B key' }) })).json()).key;
    const v1A = await (await fetch(`${base}/api/v1/demos`, { headers: { Authorization: `Bearer ${keyA.key}` } })).json();
    const v1B = await (await fetch(`${base}/api/v1/demos`, { headers: { Authorization: `Bearer ${keyB.key}` } })).json();
    assert.deepEqual(v1A.demos.map((d) => d.id), [flowA.id]);
    assert.deepEqual(v1B.demos.map((d) => d.id), [flowB.id]);
    assert.equal((await fetch(`${base}/api/v1/demos/${flowB.id}`, { headers: { Authorization: `Bearer ${keyA.key}` } })).status, 404);
    assert.equal((await fetch(`${base}/api/flows/${flowB.id}/links`, { headers: { Cookie: A.cookie } })).status, 404);

    // Voice profiles are team-scoped and cross-team references are rejected.
    const profileA = (await (
      await fetch(`${base}/api/voices`, {
        method: 'POST',
        headers: jsonHeaders(A.cookie),
        body: JSON.stringify({ name: 'A voice', engine: 'kokoro', language: 'en', voice: 'af_heart' }),
      })
    ).json()).profile;
    assert.equal((await (await fetch(`${base}/api/voices`, { headers: { Cookie: B.cookie } })).json()).profiles.length, 0);
    assert.equal((await fetch(`${base}/api/voices/${profileA.id}`, { method: 'DELETE', headers: { Cookie: B.cookie } })).status, 404);
    const crossProfileFlow = await fetch(`${base}/api/flows`, {
      method: 'POST',
      headers: jsonHeaders(B.cookie),
      body: JSON.stringify({ name: 'Bad voice', targetUrl: `${base}/demo-app/`, voiceProfileId: profileA.id }),
    });
    assert.equal(crossProfileFlow.status, 400);
    const goodProfileFlow = await fetch(`${base}/api/flows/${flowA.id}`, {
      method: 'PATCH',
      headers: jsonHeaders(A.cookie),
      body: JSON.stringify({ voiceProfileId: profileA.id }),
    });
    assert.equal(goodProfileFlow.status, 200);

    // Change requests are isolated.
    const reqA = (await (
      await fetch(`${base}/api/flows/${flowA.id}/change-requests`, {
        method: 'POST',
        headers: jsonHeaders(A.cookie),
        body: JSON.stringify({ message: 'Add reports screen' }),
      })
    ).json()).request;
    assert.equal((await (await fetch(`${base}/api/change-requests`, { headers: { Cookie: B.cookie } })).json()).requests.length, 0);
    assert.equal(
      (await fetch(`${base}/api/change-requests/${reqA.id}`, { method: 'PATCH', headers: jsonHeaders(B.cookie), body: JSON.stringify({ status: 'done' }) })).status,
      404
    );

    // Public session rate limit (2/min for this test), then session isolation + follow-up.
    const createPublicSession = () =>
      fetch(`${base}/api/d/a-demo/sessions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const s1Res = await createPublicSession();
    const s2Res = await createPublicSession();
    assert.equal(s1Res.status, 201);
    assert.equal(s2Res.status, 201);
    const s3Res = await createPublicSession();
    assert.equal(s3Res.status, 429);
    assert.ok(Number(s3Res.headers.get('retry-after')) >= 1);
    const s1 = (await s1Res.json()).session;
    const s2 = (await s2Res.json()).session;

    const leadRes = await fetch(`${base}/api/sessions/${s1.id}/lead`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Ada', email: 'ada@example.com' }),
    });
    assert.equal(leadRes.status, 200);
    const lead = await leadRes.json();
    assert.match(lead.recap.subject, /recap/i);
    assert.ok(lead.followUp?.dueAt, 'follow-up should be scheduled');
    assert.ok(new Date(lead.followUp.dueAt).getTime() <= Date.now() + 1000);

    const listSessionsA = await (await fetch(`${base}/api/sessions`, { headers: { Cookie: A.cookie } })).json();
    const listSessionsB = await (await fetch(`${base}/api/sessions`, { headers: { Cookie: B.cookie } })).json();
    assert.equal(listSessionsA.sessions.length, 2);
    assert.equal(listSessionsB.sessions.length, 0);
    assert.equal((await fetch(`${base}/api/sessions/${s1.id}`, { headers: { Cookie: B.cookie } })).status, 404);
    assert.equal((await fetch(`${base}/api/sessions/${s1.id}/recap/send`, { method: 'POST', headers: { Cookie: B.cookie } })).status, 404);

    // B cannot trigger A's scheduled follow-up.
    const runB = await (await fetch(`${base}/api/follow-ups/run`, { method: 'POST', headers: { Cookie: B.cookie } })).json();
    assert.equal(runB.sent, 0);
    assert.equal(sentEmails.length, 0);

    // A runs the due follow-up -> Resend request, sentAt, CRM delivery.
    const runA = await (await fetch(`${base}/api/follow-ups/run`, { method: 'POST', headers: { Cookie: A.cookie } })).json();
    assert.equal(runA.sent, 1);
    assert.equal(sentEmails.length, 1);
    assert.match(sentEmails[0].text, /Ada/);
    const afterFollowUp = await (await fetch(`${base}/api/sessions/${s1.id}`, { headers: { Cookie: A.cookie } })).json();
    assert.ok(afterFollowUp.session.followUp.sentAt);
    assert.ok(afterFollowUp.session.crm.some((d) => d.provider === 'email' && d.ok));

    // Cancel a second scheduled follow-up; it must never send.
    await fetch(`${base}/api/sessions/${s2.id}/lead`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Grace', email: 'grace@example.com' }),
    });
    const cancelRes = await fetch(`${base}/api/sessions/${s2.id}/follow-up/cancel`, {
      method: 'POST',
      headers: { Cookie: A.cookie },
    });
    assert.equal(cancelRes.status, 200);
    const runAgain = await (await fetch(`${base}/api/follow-ups/run`, { method: 'POST', headers: { Cookie: A.cookie } })).json();
    assert.equal(runAgain.sent, 0);
    assert.equal(sentEmails.length, 1);
  } catch (err) {
    if (stderr) console.error('isolation server stderr:\n' + stderr);
    throw err;
  } finally {
    mock.close();
    child.kill('SIGTERM');
    await Promise.race([once(child, 'exit'), new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
