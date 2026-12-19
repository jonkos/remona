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
      const res = await fetch(`${base}/api/health`);
      if (res.ok) return;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error('server did not become healthy');
}

test('Password reset links, emailed reset flow, session invalidation and SSO header hook', { timeout: 90000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const mails = [];
  const resendPort = await freePort();
  const resend = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      try {
        mails.push(JSON.parse(raw));
      } catch {
        mails.push({ raw });
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ id: `mail-${mails.length}` }));
    });
  });
  await new Promise((r) => resend.listen(resendPort, '127.0.0.1', r));

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-reset-'));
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
      RESEND_API_KEY: 'test-key',
      EMAIL_FROM: 'Remona <no-reply@example.com>',
      RESEND_API_BASE: `http://127.0.0.1:${resendPort}`,
      REMONA_SSO_EMAIL_HEADER: 'x-auth-request-email',
      REMONA_SSO_AUTO_PROVISION: 'on',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  const headers = (cookie) => ({ 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) });
  try {
    await waitHealth(base);
    const setup = await fetch(`${base}/api/auth/setup`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ name: 'Owner', teamName: 'Reset Team', email: 'owner@example.com', password: 'Password1' }),
    });
    assert.equal(setup.status, 201, `${stderr}\n${await setup.clone().text().catch(() => '')}`);
    const ownerCookie = setup.headers.get('set-cookie').split(';')[0];

    const addMember = await fetch(`${base}/api/team/members`, {
      method: 'POST',
      headers: headers(ownerCookie),
      body: JSON.stringify({ name: 'Member', email: 'member@example.com', password: 'MemberPass1', role: 'member' }),
    });
    assert.equal(addMember.status, 201);
    const memberId = (await addMember.json()).member.id;

    const memberLogin = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ email: 'member@example.com', password: 'MemberPass1' }),
    });
    assert.equal(memberLogin.status, 200);
    const memberCookie = memberLogin.headers.get('set-cookie').split(';')[0];

    // Staff generates a reset link; member is not required to have email configured.
    const linkRes = await fetch(`${base}/api/team/members/${encodeURIComponent(memberId)}/password-reset`, {
      method: 'POST',
      headers: { Cookie: ownerCookie },
    });
    assert.equal(linkRes.status, 200, await linkRes.clone().text().catch(() => ''));
    const linkData = await linkRes.json();
    assert.match(linkData.resetUrl, /\/admin\?reset=[a-f0-9]+$/);
    const token = new URL(linkData.resetUrl).searchParams.get('reset');

    // Weak password rejected, unknown token rejected.
    assert.equal((await fetch(`${base}/api/auth/password-reset/confirm`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ token, password: 'short' }),
    })).status, 400);
    assert.equal((await fetch(`${base}/api/auth/password-reset/confirm`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ token: 'nope', password: 'NewMember2' }),
    })).status, 400);

    const confirm = await fetch(`${base}/api/auth/password-reset/confirm`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ token, password: 'NewMember2' }),
    });
    assert.equal(confirm.status, 200, await confirm.clone().text().catch(() => ''));
    const confirmData = await confirm.json();
    assert.equal(confirmData.authenticated, true);
    const newCookie = confirm.headers.get('set-cookie').split(';')[0];
    assert.ok(newCookie && newCookie !== memberCookie);

    // Old session is invalidated, old password fails, new password works.
    const oldMe = await (await fetch(`${base}/api/auth/me`, { headers: { Cookie: memberCookie } })).json();
    assert.equal(oldMe.authenticated, false);
    assert.equal((await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ email: 'member@example.com', password: 'MemberPass1' }),
    })).status, 401);
    assert.equal((await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ email: 'member@example.com', password: 'NewMember2' }),
    })).status, 200);

    // Reusing the reset link fails.
    assert.equal((await fetch(`${base}/api/auth/password-reset/confirm`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ token, password: 'AnotherPass3' }),
    })).status, 400);

    // Public request sends an email for a known address, but reveals nothing for unknown addresses.
    const before = mails.length;
    const requestKnown = await fetch(`${base}/api/auth/password-reset/request`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ email: 'member@example.com' }),
    });
    assert.equal(requestKnown.status, 200);
    const knownBody = await requestKnown.json();
    assert.equal(knownBody.ok, true);
    assert.equal(knownBody.resetUrl, undefined);
    assert.equal(knownBody.token, undefined);
    assert.equal(mails.length, before + 1);
    const mail = mails[mails.length - 1];
    assert.deepEqual(mail.to, ['member@example.com']);
    assert.match(mail.html, /admin\?reset=/);
    const emailedToken = (mail.text.match(/reset=([a-f0-9]+)/) || [])[1];
    assert.ok(emailedToken, 'reset link is in the email body');
    const requestUnknown = await fetch(`${base}/api/auth/password-reset/request`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ email: 'nobody@example.com' }),
    });
    assert.equal(requestUnknown.status, 200);
    assert.equal((await requestUnknown.json()).message, knownBody.message);
    assert.equal(mails.length, before + 1);
    // Emailed token works end to end.
    const emailedConfirm = await fetch(`${base}/api/auth/password-reset/confirm`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ token: emailedToken, password: 'FinalPass4' }),
    });
    assert.equal(emailedConfirm.status, 200);

    // SSO header hook: existing user is signed in by trusted header.
    const ssoOwner = await fetch(`${base}/api/auth/me`, { headers: { 'x-auth-request-email': 'owner@example.com' } });
    assert.equal(ssoOwner.status, 200);
    const ssoOwnerData = await ssoOwner.json();
    assert.equal(ssoOwnerData.authenticated, true);
    assert.equal(ssoOwnerData.user.email, 'owner@example.com');
    assert.ok(ssoOwner.headers.get('set-cookie'));

    // New SSO user is auto-provisioned in a fresh workspace.
    const ssoNew = await fetch(`${base}/api/auth/me`, { headers: { 'x-auth-request-email': 'new-sso@example.com' } });
    const ssoNewData = await ssoNew.json();
    assert.equal(ssoNewData.authenticated, true);
    assert.equal(ssoNewData.user.email, 'new-sso@example.com');
    assert.equal(ssoNewData.team.name, "new-sso's workspace");
    assert.equal(ssoNewData.workspaces.length, 1);
    const ssoCookie = ssoNew.headers.get('set-cookie').split(';')[0];
    const flows = await (await fetch(`${base}/api/flows`, { headers: { Cookie: ssoCookie } })).json();
    assert.deepEqual(flows.flows, []);
  } finally {
    child.kill();
    await new Promise((r) => child.once('exit', r));
    await new Promise((r) => resend.close(r));
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
