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
      const res = await fetch(`${base}/api/health`);
      if (res.ok) return;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error('server did not become healthy');
}

test('Multi-workspace switching, isolation, invites for existing users and role per workspace', { timeout: 90000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-workspaces-'));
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
  child.stderr.on('data', (d) => (stderr += d.toString()));
  const json = (cookie) => ({ 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) });
  try {
    await waitHealth(base);
    const setup = await fetch(`${base}/api/auth/setup`, {
      method: 'POST',
      headers: json(),
      body: JSON.stringify({ name: 'Owner', teamName: 'Workspace A', email: 'owner@example.com', password: 'Password1' }),
    });
    assert.equal(setup.status, 201, `${stderr}\n${await setup.clone().text().catch(() => '')}`);
    const ownerCookie = setup.headers.get('set-cookie').split(';')[0];
    const setupData = await setup.json();
    const teamA = setupData.team.id;
    assert.equal(setupData.user.role, 'owner');

    // Create workspace B and switch into it automatically.
    const createB = await fetch(`${base}/api/workspaces`, {
      method: 'POST',
      headers: json(ownerCookie),
      body: JSON.stringify({ name: 'Workspace B' }),
    });
    assert.equal(createB.status, 201, await createB.clone().text().catch(() => ''));
    const dataB = await createB.json();
    const teamB = dataB.activeTeamId;
    assert.ok(teamB && teamB !== teamA);
    assert.equal(dataB.workspaces.length, 2);
    assert.equal(dataB.team.name, 'Workspace B');

    // A flow in B is not visible in A.
    const flowBRes = await fetch(`${base}/api/flows`, {
      method: 'POST',
      headers: json(ownerCookie),
      body: JSON.stringify({ name: 'B demo', product: 'B product', targetUrl: `${base}/demo-app/` }),
    });
    assert.equal(flowBRes.status, 201);
    const flowB = (await flowBRes.json()).flow;
    const flowsB = await (await fetch(`${base}/api/flows`, { headers: { Cookie: ownerCookie } })).json();
    assert.ok(flowsB.flows.some((f) => f.id === flowB.id));

    const switchA = await fetch(`${base}/api/auth/switch-team`, {
      method: 'POST',
      headers: json(ownerCookie),
      body: JSON.stringify({ teamId: teamA }),
    });
    assert.equal(switchA.status, 200);
    const dataA = await switchA.json();
    assert.equal(dataA.activeTeamId, teamA);
    assert.equal(dataA.team.name, 'Workspace A');
    const flowsA = await (await fetch(`${base}/api/flows`, { headers: { Cookie: ownerCookie } })).json();
    assert.ok(!flowsA.flows.some((f) => f.id === flowB.id));
    assert.equal((await fetch(`${base}/api/auth/switch-team`, {
      method: 'POST',
      headers: json(ownerCookie),
      body: JSON.stringify({ teamId: 'team-does-not-exist' }),
    })).status, 403);

    // Make a second user in a third workspace C, then invite that existing account into B.
    const createC = await fetch(`${base}/api/workspaces`, {
      method: 'POST',
      headers: json(ownerCookie),
      body: JSON.stringify({ name: 'Workspace C' }),
    });
    assert.equal(createC.status, 201);
    const teamC = (await createC.json()).activeTeamId;
    const addSecond = await fetch(`${base}/api/team/members`, {
      method: 'POST',
      headers: json(ownerCookie),
      body: JSON.stringify({ name: 'Second', email: 'second@example.com', password: 'SecondPass1', role: 'member' }),
    });
    assert.equal(addSecond.status, 201, await addSecond.clone().text().catch(() => ''));
    const secondId = (await addSecond.json()).member.id;

    // Switch owner to B and invite the existing user there.
    await fetch(`${base}/api/auth/switch-team`, { method: 'POST', headers: json(ownerCookie), body: JSON.stringify({ teamId: teamB }) });
    const inviteRes = await fetch(`${base}/api/team/invites`, {
      method: 'POST',
      headers: json(ownerCookie),
      body: JSON.stringify({ email: 'second@example.com', role: 'admin' }),
    });
    assert.equal(inviteRes.status, 201);
    const invite = await inviteRes.json();

    // Existing account joins with its existing password (no duplicate user created).
    const accept = await fetch(`${base}/api/auth/accept-invite`, {
      method: 'POST',
      headers: json(),
      body: JSON.stringify({ token: invite.token, email: 'second@example.com', password: 'SecondPass1' }),
    });
    assert.equal(accept.status, 200, await accept.clone().text().catch(() => ''));
    const secondCookie = accept.headers.get('set-cookie').split(';')[0];
    const accepted = await accept.json();
    assert.equal(accepted.user.role, 'admin');
    assert.equal(accepted.activeTeamId, teamB);
    assert.equal(accepted.workspaces.length, 2);
    assert.ok(accepted.workspaces.some((w) => w.id === teamC && w.role === 'member'));
    assert.ok(accepted.workspaces.some((w) => w.id === teamB && w.role === 'admin'));

    // Role is per workspace: member/owner in C, admin in B.
    const secondMeB = await (await fetch(`${base}/api/auth/me`, { headers: { Cookie: secondCookie } })).json();
    assert.equal(secondMeB.user.role, 'admin');
    assert.equal(secondMeB.activeTeamId, teamB);
    assert.equal((await fetch(`${base}/api/team/invites`, {
      method: 'POST',
      headers: json(secondCookie),
      body: JSON.stringify({ role: 'member' }),
    })).status, 201);

    const switchC = await fetch(`${base}/api/auth/switch-team`, {
      method: 'POST',
      headers: json(secondCookie),
      body: JSON.stringify({ teamId: teamC }),
    });
    assert.equal(switchC.status, 200);
    const inC = await switchC.json();
    assert.equal(inC.user.role, 'member');
    assert.equal(inC.activeTeamId, teamC);
    assert.equal((await fetch(`${base}/api/team/invites`, {
      method: 'POST',
      headers: json(secondCookie),
      body: JSON.stringify({ role: 'member' }),
    })).status, 403);

    // Owner removes second from B; second's active session safely falls back to C.
    await fetch(`${base}/api/auth/switch-team`, { method: 'POST', headers: json(ownerCookie), body: JSON.stringify({ teamId: teamB }) });
    const remove = await fetch(`${base}/api/team/members/${encodeURIComponent(secondId)}`, {
      method: 'DELETE',
      headers: { Cookie: ownerCookie },
    });
    assert.equal(remove.status, 200);
    const secondAfterRemove = await (await fetch(`${base}/api/auth/me`, { headers: { Cookie: secondCookie } })).json();
    assert.equal(secondAfterRemove.workspaces.length, 1);
    assert.equal(secondAfterRemove.workspaces[0].id, teamC);
    assert.equal(secondAfterRemove.user.role, 'member');

    // Audit log records workspace actions in active workspace.
    const auditB = await (await fetch(`${base}/api/audit`, { headers: { Cookie: ownerCookie } })).json();
    assert.ok(auditB.events.some((e) => e.action === 'workspace.switched' || e.action === 'workspace.created' || e.action === 'team.invite_accepted'));
  } finally {
    child.kill();
    await new Promise((r) => child.once('exit', r));
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
