import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { generateKeyPairSync, sign as cryptoSign } from 'node:crypto';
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

function b64url(value) {
  return Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url');
}

test('OIDC login: discovery, signed id_token, state/nonce check, account provisioning and cookie session', { timeout: 60000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = publicKey.export({ format: 'jwk' });
  let currentNonce = '';
  let currentAudience = 'test-client';
  const tokenRequests = [];

  const mock = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const url = new URL(req.url || '/', 'http://mock');
      const baseUrl = `http://127.0.0.1:${mock.address().port}`;
      if (url.pathname === '/.well-known/openid-configuration') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          issuer: baseUrl,
          authorization_endpoint: `${baseUrl}/authorize`,
          token_endpoint: `${baseUrl}/token`,
          jwks_uri: `${baseUrl}/jwks`,
          userinfo_endpoint: `${baseUrl}/userinfo`,
        }));
        return;
      }
      if (url.pathname === '/jwks') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ keys: [{ ...jwk, kid: 'test-key', use: 'sig', alg: 'RS256' }] }));
        return;
      }
      if (url.pathname === '/token') {
        tokenRequests.push(Object.fromEntries(new URLSearchParams(body)));
        const now = Math.floor(Date.now() / 1000);
        const header = b64url({ alg: 'RS256', kid: 'test-key', typ: 'JWT' });
        const payload = b64url({
          iss: baseUrl,
          aud: currentAudience,
          sub: 'oidc-user-1',
          email: 'owner@example.com',
          name: 'OIDC Owner',
          nonce: currentNonce,
          iat: now,
          exp: now + 3600,
        });
        const data = `${header}.${payload}`;
        const sig = cryptoSign('RSA-SHA256', Buffer.from(data), privateKey).toString('base64url');
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ access_token: 'mock-access', token_type: 'Bearer', id_token: `${data}.${sig}` }));
        return;
      }
      res.writeHead(404);
      res.end('not found');
    });
  });
  await new Promise((resolve) => mock.listen(0, '127.0.0.1', resolve));
  const mockBase = `http://127.0.0.1:${mock.address().port}`;

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-oidc-'));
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
      REMONA_OIDC_ISSUER_URL: mockBase,
      REMONA_OIDC_CLIENT_ID: 'test-client',
      REMONA_OIDC_CLIENT_SECRET: 'test-secret',
      REMONA_OIDC_LABEL: 'Continue with Test SSO',
      REMONA_OIDC_ALLOWED_DOMAINS: 'example.com',
      LOG_LEVEL: 'error',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  try {
    await waitHealth(base);
    const meBefore = await (await fetch(`${base}/api/auth/me`)).json();
    assert.equal(meBefore.oidc.enabled, true);
    assert.equal(meBefore.oidc.label, 'Continue with Test SSO');

    const start = await fetch(`${base}/api/auth/oidc/start?next=/admin`, { redirect: 'manual' });
    assert.equal(start.status, 302, stderr);
    const authorize = new URL(start.headers.get('location'));
    assert.equal(`${authorize.origin}${authorize.pathname}`, `${mockBase}/authorize`);
    assert.equal(authorize.searchParams.get('client_id'), 'test-client');
    assert.equal(authorize.searchParams.get('redirect_uri'), `${base}/api/auth/oidc/callback`);
    assert.match(authorize.searchParams.get('scope') || '', /openid/);
    const state = authorize.searchParams.get('state');
    currentNonce = authorize.searchParams.get('nonce') || '';
    assert.ok(state && currentNonce);

    const badState = await fetch(`${base}/api/auth/oidc/callback?code=abc&state=not-valid`);
    assert.equal(badState.status, 400);

    const callback = await fetch(`${base}/api/auth/oidc/callback?code=mock-code&state=${encodeURIComponent(state)}`, { redirect: 'manual' });
    assert.equal(callback.status, 302, `${stderr}\n${await callback.clone().text().catch(() => '')}`);
    assert.equal(callback.headers.get('location'), '/admin');
    const cookie = (callback.headers.get('set-cookie') || '').split(';')[0];
    assert.match(cookie, /^od_session=/);
    assert.equal(tokenRequests.length, 1);
    assert.equal(tokenRequests[0].grant_type, 'authorization_code');
    assert.equal(tokenRequests[0].code, 'mock-code');
    assert.equal(tokenRequests[0].client_secret, 'test-secret');

    const me = await (await fetch(`${base}/api/auth/me`, { headers: { Cookie: cookie } })).json();
    assert.equal(me.authenticated, true);
    assert.equal(me.user.email, 'owner@example.com');
    assert.equal(me.user.name, 'OIDC Owner');
    assert.equal(me.user.role, 'owner');
    assert.ok(me.team?.name);

    // A tampered/foreign audience token is rejected.
    currentAudience = 'someone-else';
    const start2 = await fetch(`${base}/api/auth/oidc/start`, { redirect: 'manual' });
    const auth2 = new URL(start2.headers.get('location'));
    currentNonce = auth2.searchParams.get('nonce') || '';
    const callback2 = await fetch(`${base}/api/auth/oidc/callback?code=bad-aud&state=${encodeURIComponent(auth2.searchParams.get('state') || '')}`, { redirect: 'manual' });
    assert.equal(callback2.status, 400);
  } catch (err) {
    if (stderr) console.error('server stderr:\n' + stderr);
    throw err;
  } finally {
    child.kill('SIGTERM');
    await Promise.race([new Promise((r) => child.once('exit', r)), new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    fs.rmSync(dataDir, { recursive: true, force: true });
    await new Promise((resolve) => mock.close(resolve));
  }
});
