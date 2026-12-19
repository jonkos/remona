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

test('SCIM provisioning, granular roles and audit export', { timeout: 90000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-scim-'));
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
      REMONA_SCIM_TOKEN: 'scim-secret',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  const jsonHeaders = { 'Content-Type': 'application/json' };
  const scimHeaders = { 'Content-Type': 'application/scim+json', Authorization: 'Bearer scim-secret' };
  try {
    await waitHealth(base);
    const health = await (await fetch(`${base}/api/health`)).json();
    assert.equal(health.scim.configured, true);

    const setupRes = await fetch(`${base}/api/auth/setup`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ name: 'Owner', teamName: 'SCIM Team', email: 'owner@example.com', password: 'Password1' }),
    });
    assert.equal(setupRes.status, 201, await setupRes.clone().text().catch(() => ''));
    const ownerCookie = setupRes.headers.get('set-cookie').split(';')[0];
    const ownerHeaders = { ...jsonHeaders, Cookie: ownerCookie };
    const teamInfo = await (await fetch(`${base}/api/team`, { headers: { Cookie: ownerCookie } })).json();
    assert.ok(teamInfo.roles.some((r) => r.id === 'analyst' && r.description));
    assert.ok(teamInfo.roles.some((r) => r.id === 'viewer'));

    // SCIM auth + discovery.
    assert.equal((await fetch(`${base}/scim/v2/Users`)).status, 401);
    assert.equal((await fetch(`${base}/scim/v2/Users`, { headers: { Authorization: 'Bearer wrong' } })).status, 401);
    const configRes = await fetch(`${base}/scim/v2/ServiceProviderConfig`, { headers: scimHeaders });
    assert.equal(configRes.status, 200);
    assert.match(configRes.headers.get('content-type') || '', /application\/scim\+json/);
    const config = await configRes.json();
    assert.equal(config.patch.supported, true);
    assert.equal(config.filter.supported, true);
    const types = await (await fetch(`${base}/scim/v2/ResourceTypes`, { headers: scimHeaders })).json();
    assert.ok(types.Resources.some((r) => r.id === 'User'));
    assert.ok(types.Resources.some((r) => r.id === 'Group'));

    // Viewer role is read-only and cannot read audit or make API keys.
    const viewerRes = await fetch(`${base}/api/team/members`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({ name: 'Vera Viewer', email: 'viewer@example.com', password: 'Password1', role: 'viewer' }),
    });
    assert.equal(viewerRes.status, 201, `${stderr}\n${await viewerRes.clone().text().catch(() => '')}`);
    const viewerMember = (await viewerRes.json()).member;
    assert.equal(viewerMember.role, 'viewer');
    const viewerLogin = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ email: 'viewer@example.com', password: 'Password1' }),
    });
    assert.equal(viewerLogin.status, 200);
    const viewerCookie = viewerLogin.headers.get('set-cookie').split(';')[0];
    assert.equal((await fetch(`${base}/api/flows`, { headers: { Cookie: viewerCookie } })).status, 200);
    assert.equal((await fetch(`${base}/api/flows`, { method: 'POST', headers: { ...jsonHeaders, Cookie: viewerCookie }, body: '{}' })).status, 403);
    assert.equal((await fetch(`${base}/api/audit`, { headers: { Cookie: viewerCookie } })).status, 403);
    assert.equal((await fetch(`${base}/api/keys`, { method: 'POST', headers: { ...jsonHeaders, Cookie: viewerCookie }, body: JSON.stringify({ name: 'x' }) })).status, 403);

    // SCIM creates an editor user (seat limit: owner + viewer + editor = 3).
    const createUserRes = await fetch(`${base}/scim/v2/Users`, {
      method: 'POST',
      headers: scimHeaders,
      body: JSON.stringify({
        schemas: ['urn:ietf:params:scim:schemas:core:2.0:User'],
        userName: 'editor@example.com',
        name: { givenName: 'Ed', familyName: 'Editor' },
        active: true,
        roles: [{ value: 'editor' }],
      }),
    });
    assert.equal(createUserRes.status, 201, `${stderr}\n${await createUserRes.clone().text().catch(() => '')}`);
    const createdUser = await createUserRes.json();
    assert.equal(createdUser.userName, 'editor@example.com');
    assert.equal(createdUser.displayName, 'Ed Editor');
    assert.equal(createdUser.active, true);
    assert.equal(createdUser.roles[0].value, 'editor');
    assert.equal(createdUser.meta.resourceType, 'User');
    const editorId = createdUser.id;
    const duplicateUser = await fetch(`${base}/scim/v2/Users`, {
      method: 'POST',
      headers: scimHeaders,
      body: JSON.stringify({ userName: 'editor@example.com' }),
    });
    assert.equal(duplicateUser.status, 409);
    const seatLimitUser = await fetch(`${base}/scim/v2/Users`, {
      method: 'POST',
      headers: scimHeaders,
      body: JSON.stringify({ userName: 'extra@example.com' }),
    });
    assert.equal(seatLimitUser.status, 402);
    const invalidUser = await fetch(`${base}/scim/v2/Users`, {
      method: 'POST',
      headers: scimHeaders,
      body: JSON.stringify({ userName: 'not-an-email' }),
    });
    assert.equal(invalidUser.status, 400);

    const filtered = await (await fetch(`${base}/scim/v2/Users?filter=${encodeURIComponent('userName eq "editor@example.com"')}`, { headers: scimHeaders })).json();
    assert.equal(filtered.totalResults, 1);
    assert.equal(filtered.Resources[0].id, editorId);
    const badFilter = await fetch(`${base}/scim/v2/Users?filter=${encodeURIComponent('title eq "x"')}`, { headers: scimHeaders });
    assert.equal(badFilter.status, 400);

    // Deactivating drops the user from active members/seats but remains queryable.
    const deactivateRes = await fetch(`${base}/scim/v2/Users/${editorId}`, {
      method: 'PATCH',
      headers: scimHeaders,
      body: JSON.stringify({ schemas: ['urn:ietf:params:scim:api:messages:2.0:PatchOp'], Operations: [{ op: 'replace', path: 'active', value: false }] }),
    });
    assert.equal(deactivateRes.status, 200);
    assert.equal((await deactivateRes.json()).active, false);
    const activeMembers = await (await fetch(`${base}/api/team`, { headers: { Cookie: ownerCookie } })).json();
    assert.ok(!activeMembers.members.some((m) => m.email === 'editor@example.com'));
    const inactiveList = await (await fetch(`${base}/scim/v2/Users?filter=${encodeURIComponent('active eq false')}`, { headers: scimHeaders })).json();
    assert.equal(inactiveList.totalResults, 1);

    // Reactivate and change role to analyst in one patch.
    const analystPatch = await fetch(`${base}/scim/v2/Users/${editorId}`, {
      method: 'PATCH',
      headers: scimHeaders,
      body: JSON.stringify({ Operations: [{ op: 'replace', value: { active: true, roles: [{ value: 'analyst' }] } }] }),
    });
    assert.equal(analystPatch.status, 200, await analystPatch.clone().text().catch(() => ''));
    const analystUser = await analystPatch.json();
    assert.equal(analystUser.active, true);
    assert.equal(analystUser.roles[0].value, 'analyst');

    // Analyst can read analytics/audit and export it, but cannot write workspace data.
    const resetRes = await fetch(`${base}/api/team/members/${editorId}/password-reset`, { method: 'POST', headers: ownerHeaders, body: '{}' });
    assert.equal(resetRes.status, 200);
    const resetUrl = new URL((await resetRes.json()).resetUrl);
    const resetToken = resetUrl.searchParams.get('reset');
    const confirmRes = await fetch(`${base}/api/auth/password-reset/confirm`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ token: resetToken, password: 'Analyst123' }),
    });
    assert.equal(confirmRes.status, 200, await confirmRes.clone().text().catch(() => ''));
    const analystCookie = confirmRes.headers.get('set-cookie').split(';')[0];
    assert.equal((await fetch(`${base}/api/dashboard/insights`, { headers: { Cookie: analystCookie } })).status, 200);
    assert.equal((await fetch(`${base}/api/audit`, { headers: { Cookie: analystCookie } })).status, 200);
    assert.equal((await fetch(`${base}/api/flows`, { method: 'POST', headers: { ...jsonHeaders, Cookie: analystCookie }, body: '{}' })).status, 403);
    assert.equal((await fetch(`${base}/api/team/invites`, { method: 'POST', headers: { ...jsonHeaders, Cookie: analystCookie }, body: '{}' })).status, 403);

    // SCIM groups map to roles; add/remove updates the user's role.
    const groups = await (await fetch(`${base}/scim/v2/Groups`, { headers: scimHeaders })).json();
    assert.ok(groups.Resources.some((g) => g.id === 'role:analyst'));
    const groupAdd = await fetch(`${base}/scim/v2/Groups/role:viewer`, {
      method: 'PATCH',
      headers: scimHeaders,
      body: JSON.stringify({ Operations: [{ op: 'add', value: { members: [{ value: editorId }] } }] }),
    });
    assert.equal(groupAdd.status, 200, await groupAdd.clone().text().catch(() => ''));
    const afterGroupAdd = await (await fetch(`${base}/scim/v2/Users/${editorId}`, { headers: scimHeaders })).json();
    assert.equal(afterGroupAdd.roles[0].value, 'viewer');
    const groupRemove = await fetch(`${base}/scim/v2/Groups/role:viewer`, {
      method: 'PATCH',
      headers: scimHeaders,
      body: JSON.stringify({ Operations: [{ op: 'remove', value: { members: [{ value: editorId }] } }] }),
    });
    assert.equal(groupRemove.status, 200);
    const afterGroupRemove = await (await fetch(`${base}/scim/v2/Users/${editorId}`, { headers: scimHeaders })).json();
    assert.equal(afterGroupRemove.roles[0].value, 'member');

    // PUT replaces the SCIM user's display name/role/active fields.
    const putUser = await fetch(`${base}/scim/v2/Users/${editorId}`, {
      method: 'PUT',
      headers: scimHeaders,
      body: JSON.stringify({ userName: 'editor@example.com', displayName: 'Ed Updated', active: true, roles: [{ value: 'analyst' }] }),
    });
    assert.equal(putUser.status, 200, await putUser.clone().text().catch(() => ''));
    const putData = await putUser.json();
    assert.equal(putData.displayName, 'Ed Updated');
    assert.equal(putData.roles[0].value, 'analyst');

    // Audit export (CSV + filtered JSON).
    const exportCsv = await fetch(`${base}/api/audit/export?format=csv`, { headers: { Cookie: ownerCookie } });
    assert.equal(exportCsv.status, 200, `${stderr}\n${await exportCsv.clone().text().catch(() => '')}`);
    assert.match(exportCsv.headers.get('content-type') || '', /text\/csv/);
    assert.match(exportCsv.headers.get('content-disposition') || '', /attachment; filename="remona-audit-/);
    const csv = await exportCsv.text();
    assert.equal(csv.split('\n')[0], 'at,userId,action,detail');
    assert.match(csv, /scim\.user_created/);
    assert.match(csv, /team\.member_added/);
    const exportJson = await (await fetch(`${base}/api/audit/export?format=json&action=scim`, { headers: { Cookie: analystCookie } })).json();
    assert.ok(exportJson.count >= 4);
    assert.ok(exportJson.events.every((event) => event.action.includes('scim')));
    assert.ok(exportJson.events.some((event) => event.action === 'scim.group_updated'));
    assert.equal(exportJson.exportedAt !== undefined, true);
    const futureJson = await (await fetch(`${base}/api/audit/export?action=scim&from=${encodeURIComponent('2099-01-01T00:00:00.000Z')}`, { headers: { Cookie: ownerCookie } })).json();
    assert.equal(futureJson.count, 0);
    assert.equal((await fetch(`${base}/api/audit/export`, { headers: { Cookie: viewerCookie } })).status, 403);
    assert.equal((await fetch(`${base}/api/audit/export`)).status, 401);

    // SCIM delete removes membership and frees the seat.
    const deleteUser = await fetch(`${base}/scim/v2/Users/${editorId}`, { method: 'DELETE', headers: scimHeaders });
    assert.equal(deleteUser.status, 204);
    assert.equal((await fetch(`${base}/scim/v2/Users/${editorId}`, { headers: scimHeaders })).status, 404);
    const freedSeat = await fetch(`${base}/scim/v2/Users`, {
      method: 'POST',
      headers: scimHeaders,
      body: JSON.stringify({ userName: 'newanalyst@example.com', roles: [{ value: 'analyst' }] }),
    });
    assert.equal(freedSeat.status, 201);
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
