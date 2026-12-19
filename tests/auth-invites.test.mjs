import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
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

test('Team invites, password change and audit log', { timeout: 60000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run `pnpm build` first');
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opendemo-invites-'));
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
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => {
    stderr += d.toString();
  });

  try {
    await waitHealth(base);
    const setupRes = await fetch(`${base}/api/auth/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Owner', teamName: 'Invite Team', email: 'owner@example.com', password: 'Password1' }),
    });
    assert.equal(setupRes.status, 201);
    const ownerCookie = setupRes.headers.get('set-cookie').split(';')[0];
    const ownerHeaders = { 'Content-Type': 'application/json', Cookie: ownerCookie };

    const inviteRes = await fetch(`${base}/api/team/invites`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({ email: 'invited@example.com', role: 'member' }),
    });
    assert.equal(inviteRes.status, 201);
    const inviteData = await inviteRes.json();
    assert.match(inviteData.url, /\/admin\?invite=[a-f0-9]+$/);
    const token = inviteData.token;

    // Wrong email / weak password / unknown token are rejected.
    const wrongEmail = await fetch(`${base}/api/auth/accept-invite`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, name: 'Invited', email: 'other@example.com', password: 'Password1' }),
    });
    assert.equal(wrongEmail.status, 400);
    const weak = await fetch(`${base}/api/auth/accept-invite`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, name: 'Invited', email: 'invited@example.com', password: 'short' }),
    });
    assert.equal(weak.status, 400);
    const unknown = await fetch(`${base}/api/auth/accept-invite`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'nope', name: 'Invited', email: 'invited@example.com', password: 'Password1' }),
    });
    assert.equal(unknown.status, 404);

    const acceptRes = await fetch(`${base}/api/auth/accept-invite`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, name: 'Invited', email: 'invited@example.com', password: 'Password1' }),
    });
    assert.equal(acceptRes.status, 200, await acceptRes.clone().text().catch(() => ''));
    const memberCookie = acceptRes.headers.get('set-cookie').split(';')[0];
    const memberData = await acceptRes.json();
    assert.equal(memberData.team.name, 'Invite Team');
    assert.equal(memberData.user.role, 'member');

    const reuse = await fetch(`${base}/api/auth/accept-invite`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, name: 'Again', email: 'again@example.com', password: 'Password1' }),
    });
    assert.equal(reuse.status, 409);

    // Member cannot create invites or read the audit log.
    const memberInvite = await fetch(`${base}/api/team/invites`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: memberCookie },
      body: JSON.stringify({ role: 'member' }),
    });
    assert.equal(memberInvite.status, 403);
    assert.equal((await fetch(`${base}/api/audit`, { headers: { Cookie: memberCookie } })).status, 403);

    // Seat limit (free plan = 3 seats): owner + member + 1 pending = 3, next pending rejected.
    const pending1 = await fetch(`${base}/api/team/invites`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({}),
    });
    assert.equal(pending1.status, 201);
    const pending2 = await fetch(`${base}/api/team/invites`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({}),
    });
    assert.equal(pending2.status, 402);

    // Password change: wrong current fails, new password works and old sessions are invalidated.
    const wrongCurrent = await fetch(`${base}/api/auth/password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: memberCookie },
      body: JSON.stringify({ currentPassword: 'Wrong123', newPassword: 'NewPassword2' }),
    });
    assert.equal(wrongCurrent.status, 401);
    // Create a second session for the member, then change password from the first one.
    const secondLogin = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'invited@example.com', password: 'Password1' }),
    });
    assert.equal(secondLogin.status, 200);
    const secondCookie = secondLogin.headers.get('set-cookie').split(';')[0];
    const changed = await fetch(`${base}/api/auth/password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: memberCookie },
      body: JSON.stringify({ currentPassword: 'Password1', newPassword: 'NewPassword2' }),
    });
    assert.equal(changed.status, 200);
    assert.equal((await fetch(`${base}/api/team`, { headers: { Cookie: secondCookie } })).status, 401);
    assert.equal((await fetch(`${base}/api/team`, { headers: { Cookie: memberCookie } })).status, 200);
    const oldLogin = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'invited@example.com', password: 'Password1' }),
    });
    assert.equal(oldLogin.status, 401);
    const newLogin = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'invited@example.com', password: 'NewPassword2' }),
    });
    assert.equal(newLogin.status, 200);

    // Read-only API keys can read but cannot write; MCP write tools are rejected.
    const readKeyRes = await fetch(`${base}/api/keys`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({ name: 'readonly', scope: 'read' }),
    });
    assert.equal(readKeyRes.status, 201);
    const readKey = (await readKeyRes.json()).key;
    assert.equal(readKey.scope, 'read');
    const v1Read = await fetch(`${base}/api/v1/demos`, { headers: { Authorization: `Bearer ${readKey.key}` } });
    assert.equal(v1Read.status, 200);
    const v1Write = await fetch(`${base}/api/v1/demos`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${readKey.key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'nope', target_url: `${base}/demo-app/` }),
    });
    assert.equal(v1Write.status, 403);
    const mcpWrite = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${readKey.key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'create_demo', arguments: { name: 'nope', target_url: `${base}/demo-app/` } } }),
    });
    assert.equal(mcpWrite.status, 200);
    assert.equal((await mcpWrite.json()).result.isError, true);

    // Audit log (owner) contains the important security events.
    const auditRes = await fetch(`${base}/api/audit`, { headers: { Cookie: ownerCookie } });
    assert.equal(auditRes.status, 200);
    const events = (await auditRes.json()).events;
    const actions = events.map((e) => e.action);
    assert.ok(actions.includes('auth.setup'));
    assert.ok(actions.includes('team.invite_created'));
    assert.ok(actions.includes('team.invite_accepted'));
    assert.ok(actions.includes('auth.password_changed'));
    const invites = (await (await fetch(`${base}/api/team/invites`, { headers: { Cookie: ownerCookie } })).json()).invites;
    assert.equal(invites.length, 2);
    assert.ok(invites.some((i) => i.usedAt));
    const deleteRes = await fetch(`${base}/api/team/invites/${invites.find((i) => !i.usedAt).id}`, {
      method: 'DELETE',
      headers: { Cookie: ownerCookie },
    });
    assert.equal(deleteRes.status, 200);
  } catch (err) {
    if (stderr) console.error('invite server stderr:\n' + stderr);
    throw err;
  } finally {
    child.kill('SIGTERM');
    await Promise.race([once(child, 'exit'), new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
