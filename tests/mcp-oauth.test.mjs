import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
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

test('MCP OAuth: discovery, dynamic client, PKCE login/consent, token exchange, refresh and revocation', { timeout: 90000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-mcp-oauth-'));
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
  const jsonHeaders = { 'Content-Type': 'application/json' };
  const formHeaders = { 'Content-Type': 'application/x-www-form-urlencoded' };
  try {
    await waitHealth(base);
    const setup = await fetch(`${base}/api/auth/setup`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ name: 'Owner', teamName: 'OAuth Team', email: 'owner@example.com', password: 'Password1' }),
    });
    assert.equal(setup.status, 201, `${stderr}\n${await setup.clone().text().catch(() => '')}`);

    const meta = await (await fetch(`${base}/.well-known/oauth-authorization-server`)).json();
    assert.equal(meta.issuer, base);
    assert.equal(meta.authorization_endpoint, `${base}/oauth/authorize`);
    assert.equal(meta.token_endpoint, `${base}/oauth/token`);
    assert.equal(meta.registration_endpoint, `${base}/oauth/register`);
    assert.deepEqual(meta.code_challenge_methods_supported, ['S256']);
    assert.ok(meta.scopes_supported.includes('read') && meta.scopes_supported.includes('write'));
    const resourceMeta = await (await fetch(`${base}/.well-known/oauth-protected-resource`)).json();
    assert.equal(resourceMeta.resource, `${base}/mcp`);
    assert.deepEqual(resourceMeta.authorization_servers, [base]);
    assert.equal((await fetch(`${base}/.well-known/oauth-protected-resource/mcp`)).status, 200);

    const redirectUri = 'http://127.0.0.1:9876/callback';
    const reg = await fetch(`${base}/oauth/register`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ client_name: 'Claude Code Test', redirect_uris: [redirectUri], token_endpoint_auth_method: 'none' }),
    });
    assert.equal(reg.status, 201, await reg.clone().text().catch(() => ''));
    const client = await reg.json();
    assert.match(client.client_id, /^mcp-client-/);
    assert.equal(client.token_endpoint_auth_method, 'none');
    const badRedirect = await fetch(`${base}/oauth/register`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ redirect_uris: ['javascript:alert(1)'] }),
    });
    assert.equal(badRedirect.status, 400);

    const verifier = randomBytes(32).toString('base64url');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const authorizeUrl = `${base}/oauth/authorize?${new URLSearchParams({
      response_type: 'code',
      client_id: client.client_id,
      redirect_uri: redirectUri,
      state: 'state-123',
      scope: 'write',
      code_challenge: challenge,
      code_challenge_method: 'S256',
    }).toString()}`;
    const loginPageRes = await fetch(authorizeUrl);
    assert.equal(loginPageRes.status, 200);
    const loginPage = await loginPageRes.text();
    assert.match(loginPage, /Authorize Claude Code Test/);
    assert.match(loginPage, /name="email"/);
    const requestId = (loginPage.match(/name="request_id" value="([^"]+)"/) || [])[1];
    assert.ok(requestId, 'consent page carries request_id');

    const loginRes = await fetch(`${base}/oauth/authorize`, {
      method: 'POST',
      headers: formHeaders,
      body: new URLSearchParams({ request_id: requestId, action: 'login', email: 'owner@example.com', password: 'Password1' }).toString(),
    });
    assert.equal(loginRes.status, 200);
    const consent = await loginRes.text();
    assert.match(consent, /Authorize access/);
    assert.match(consent, /Signed in as <strong>Owner<\/strong>/);
    assert.match(consent, /OAuth Team/);

    const approve = await fetch(`${base}/oauth/authorize`, {
      method: 'POST',
      headers: formHeaders,
      body: new URLSearchParams({ request_id: requestId, action: 'approve' }).toString(),
      redirect: 'manual',
    });
    assert.equal(approve.status, 302, await approve.clone().text().catch(() => ''));
    const location = new URL(approve.headers.get('location'));
    assert.equal(`${location.origin}${location.pathname}`, redirectUri);
    assert.equal(location.searchParams.get('state'), 'state-123');
    const code = location.searchParams.get('code');
    assert.ok(code);

    // Wrong PKCE verifier must not exchange; the code stays usable for the real verifier.
    const badToken = await fetch(`${base}/oauth/token`, {
      method: 'POST',
      headers: formHeaders,
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
        client_id: client.client_id,
        code_verifier: 'wrong-verifier',
      }).toString(),
    });
    assert.equal(badToken.status, 400);
    assert.equal((await badToken.json()).error, 'invalid_grant');

    const tokenRes = await fetch(`${base}/oauth/token`, {
      method: 'POST',
      headers: formHeaders,
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
        client_id: client.client_id,
        code_verifier: verifier,
      }).toString(),
    });
    assert.equal(tokenRes.status, 200, await tokenRes.clone().text().catch(() => ''));
    const tokens = await tokenRes.json();
    assert.equal(tokens.token_type, 'Bearer');
    assert.ok(tokens.access_token.startsWith('rmoa_'));
    assert.ok(tokens.refresh_token.startsWith('rmor_'));
    assert.equal(tokens.scope, 'write');
    assert.equal(tokens.expires_in, 30 * 86400);

    // Code is single-use.
    const replay = await fetch(`${base}/oauth/token`, {
      method: 'POST',
      headers: formHeaders,
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
        client_id: client.client_id,
        code_verifier: verifier,
      }).toString(),
    });
    assert.equal(replay.status, 400);

    // Unauthenticated /mcp advertises OAuth discovery.
    const unauth = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
    });
    assert.equal(unauth.status, 401);
    assert.match(unauth.headers.get('www-authenticate') || '', /oauth-protected-resource/);

    const mcpCall = async (token, method, params) => {
      const res = await fetch(`${base}/mcp`, {
        method: 'POST',
        headers: { ...jsonHeaders, Authorization: `Bearer ${token}` },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      });
      assert.equal(res.status, 200, await res.clone().text().catch(() => ''));
      return (await res.json()).result;
    };
    const init = await mcpCall(tokens.access_token, 'initialize', {});
    assert.equal(init.serverInfo.name, 'remona');
    const demos = await mcpCall(tokens.access_token, 'tools/call', { name: 'list_demos', arguments: {} });
    assert.match(demos.content[0].text, /acme-demo/);

    // Dashboard connector: human OAuth token, dashboard tools and assistant listing.
    const dashboardCall = async (token, method, params) => {
      const res = await fetch(`${base}/mcp/dashboard`, {
        method: 'POST',
        headers: { ...jsonHeaders, Authorization: `Bearer ${token}` },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      });
      assert.equal(res.status, 200, await res.clone().text().catch(() => ''));
      return (await res.json()).result;
    };
    const dinit = await dashboardCall(tokens.access_token, 'initialize', {});
    assert.equal(dinit.serverInfo.name, 'remona-dashboard');
    const dtools = await dashboardCall(tokens.access_token, 'tools/list', {});
    const dnames = dtools.tools.map((t) => t.name);
    for (const name of ['whoami', 'list_demos', 'get_demo_usage', 'list_links', 'create_link', 'request_change', 'list_people', 'add_person']) {
      assert.ok(dnames.includes(name), `dashboard tool ${name} is listed`);
    }
    const who = await dashboardCall(tokens.access_token, 'tools/call', { name: 'whoami', arguments: {} });
    assert.match(who.content[0].text, /owner@example\.com/);
    assert.match(who.content[0].text, /OAuth Team/);
    const usage = await dashboardCall(tokens.access_token, 'tools/call', { name: 'get_demo_usage', arguments: { demo: 'acme-demo', days: 30 } });
    assert.match(usage.content[0].text, /median_length_seconds/);
    const people = await dashboardCall(tokens.access_token, 'tools/call', { name: 'list_people', arguments: {} });
    assert.match(people.content[0].text, /members/);
    const invite = await dashboardCall(tokens.access_token, 'tools/call', { name: 'add_person', arguments: { email: 'colleague@example.com', role: 'member' } });
    assert.match(invite.content[0].text, /colleague@example\.com/);
    const change = await dashboardCall(tokens.access_token, 'tools/call', { name: 'request_change', arguments: { demo: 'acme-demo', message: 'Please update the opening line.' } });
    assert.match(change.content[0].text, /Please update the opening line/);
    const tokenList = await fetch(`${base}/api/oauth/tokens`, { headers: { Cookie: '' } });
    assert.equal(tokenList.status, 401);

    const refreshRes = await fetch(`${base}/oauth/token`, {
      method: 'POST',
      headers: formHeaders,
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: client.client_id }).toString(),
    });
    assert.equal(refreshRes.status, 200);
    const refreshed = await refreshRes.json();
    assert.notEqual(refreshed.access_token, tokens.access_token);
    assert.notEqual(refreshed.refresh_token, tokens.refresh_token);
    const oldRefresh = await fetch(`${base}/oauth/token`, {
      method: 'POST',
      headers: formHeaders,
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: client.client_id }).toString(),
    });
    assert.equal(oldRefresh.status, 400);
    const pong = await mcpCall(refreshed.access_token, 'ping', {});
    assert.deepEqual(pong, {});

    const revoke = await fetch(`${base}/oauth/revoke`, {
      method: 'POST',
      headers: formHeaders,
      body: new URLSearchParams({ token: refreshed.access_token }).toString(),
    });
    assert.equal(revoke.status, 200);
    const revokedUse = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { ...jsonHeaders, Authorization: `Bearer ${refreshed.access_token}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
    });
    assert.equal(revokedUse.status, 401);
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
