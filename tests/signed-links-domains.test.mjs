import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import dgram from 'node:dgram';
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

function httpGet(port, pathname, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: pathname, method: 'GET', headers }, (res) => {
      let raw = '';
      res.on('data', (chunk) => (raw += chunk));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: raw }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('Signed/expiring share links and verified custom domains', { timeout: 90000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  // Minimal DNS server that answers TXT queries from a mutable value.
  let dnsTxt = '';
  const dnsServer = dgram.createSocket('udp4');
  dnsServer.on('message', (msg, rinfo) => {
    let offset = 12;
    while (offset < msg.length && msg[offset] !== 0) offset += 1 + msg[offset];
    const qEnd = offset + 1 + 4;
    const hasAnswer = Boolean(dnsTxt);
    const header = Buffer.alloc(12);
    msg.copy(header, 0, 0, 2);
    header.writeUInt16BE(0x8180, 2);
    header.writeUInt16BE(1, 4);
    header.writeUInt16BE(hasAnswer ? 1 : 0, 6);
    header.writeUInt16BE(0, 8);
    header.writeUInt16BE(0, 10);
    const parts = [header, msg.subarray(12, qEnd)];
    if (hasAnswer) {
      parts.push(Buffer.from([0xc0, 0x0c]));
      const meta = Buffer.alloc(8);
      meta.writeUInt16BE(16, 0); // TXT
      meta.writeUInt16BE(1, 2); // IN
      meta.writeUInt32BE(60, 4);
      parts.push(meta);
      const txt = Buffer.from(dnsTxt, 'utf8');
      const len = Buffer.alloc(2);
      len.writeUInt16BE(txt.length + 1, 0);
      parts.push(len, Buffer.from([txt.length]), txt);
    }
    dnsServer.send(Buffer.concat(parts), rinfo.port, rinfo.address);
  });
  await new Promise((resolve) => dnsServer.bind(0, '127.0.0.1', resolve));
  const dnsPort = dnsServer.address().port;

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-signed-domains-'));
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
      REMONA_DNS_SERVERS: `127.0.0.1:${dnsPort}`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  const headers = { 'Content-Type': 'application/json' };
  try {
    await waitHealth(base);
    const flowRes = await fetch(`${base}/api/flows`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: 'Signed link demo',
        slug: 'signed-link-demo',
        product: 'Acme Invoicing',
        targetUrl: `${base}/demo-app/`,
        opening: 'Hello!',
      }),
    });
    assert.equal(flowRes.status, 201, await flowRes.clone().text().catch(() => ''));
    const flow = (await flowRes.json()).flow;

    // Signed + expiring link.
    const createSigned = await fetch(`${base}/api/flows/${flow.id}/links`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Signed launch', signed: true, ttlHours: 1 }),
    });
    assert.equal(createSigned.status, 201, await createSigned.clone().text().catch(() => ''));
    const signedData = await createSigned.json();
    assert.equal(signedData.link.signed, true);
    assert.ok(signedData.link.expiresAt, 'signed link default/ttl expiry recorded');
    assert.ok(new Date(signedData.link.expiresAt).getTime() > Date.now());
    const signedUrl = new URL(signedData.link.url);
    assert.equal(signedUrl.pathname, `/l/${signedData.link.code}`);
    assert.ok(signedUrl.searchParams.get('exp'));
    assert.ok(signedUrl.searchParams.get('sig'));
    assert.equal(signedData.link.expired, false);

    const signedRedirect = await fetch(`${base}${signedUrl.pathname}${signedUrl.search}`, { redirect: 'manual' });
    assert.equal(signedRedirect.status, 302, `${stderr}\n${await signedRedirect.text().catch(() => '')}`);
    const location = new URL(signedRedirect.headers.get('location'));
    assert.equal(location.pathname, `/d/${flow.slug}`);
    assert.equal(location.searchParams.get('remona_link'), signedData.link.code);
    assert.equal(location.searchParams.get('exp'), signedUrl.searchParams.get('exp'));
    assert.equal(location.searchParams.get('sig'), signedUrl.searchParams.get('sig'));

    const tampered = await fetch(`${base}${signedUrl.pathname}?exp=${signedUrl.searchParams.get('exp')}&sig=tampered`, { redirect: 'manual' });
    assert.equal(tampered.status, 403);
    const missingSig = await fetch(`${base}${signedUrl.pathname}`, { redirect: 'manual' });
    assert.equal(missingSig.status, 403);

    // Session creation accepts a valid signed link with its exp/sig in source params.
    const signedSessionRes = await fetch(`${base}/api/d/${flow.slug}/sessions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        linkCode: signedData.link.code,
        source: { exp: signedUrl.searchParams.get('exp'), sig: signedUrl.searchParams.get('sig') },
      }),
    });
    assert.equal(signedSessionRes.status, 201, await signedSessionRes.clone().text().catch(() => ''));
    const signedSession = (await signedSessionRes.json()).session;
    const savedSigned = (await (await fetch(`${base}/api/sessions/${signedSession.id}`)).json()).session;
    assert.equal(savedSigned.linkCode, signedData.link.code);
    const badSessionSig = await fetch(`${base}/api/d/${flow.slug}/sessions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ linkCode: signedData.link.code, source: { exp: signedUrl.searchParams.get('exp'), sig: 'nope' } }),
    });
    assert.equal(badSessionSig.status, 403);

    // Expiring plain link stops resolving and blocks new sessions.
    const soon = new Date(Date.now() + 600).toISOString();
    const createSoon = await fetch(`${base}/api/flows/${flow.id}/links`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Expiring soon', expiresAt: soon }),
    });
    assert.equal(createSoon.status, 201);
    const soonData = await createSoon.json();
    assert.equal(soonData.link.signed, undefined);
    assert.equal(soonData.link.expiresAt, soon);
    const validSoon = await fetch(`${base}/l/${soonData.link.code}`, { redirect: 'manual' });
    assert.equal(validSoon.status, 302);
    await new Promise((r) => setTimeout(r, 800));
    const expiredRes = await fetch(`${base}/l/${soonData.link.code}`, { redirect: 'manual' });
    assert.equal(expiredRes.status, 410);
    const expiredSession = await fetch(`${base}/api/d/${flow.slug}/sessions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ linkCode: soonData.link.code }),
    });
    assert.equal(expiredSession.status, 410);
    const listLinks = await (await fetch(`${base}/api/flows/${flow.id}/links`)).json();
    const listedSoon = listLinks.links.find((l) => l.id === soonData.link.id);
    assert.equal(listedSoon.expired, true);

    // Expiry must be in the future; ttl must be valid.
    const past = await fetch(`${base}/api/flows/${flow.id}/links`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Past', expiresAt: '2020-01-01T00:00:00.000Z' }),
    });
    assert.equal(past.status, 400);
    const badTtl = await fetch(`${base}/api/flows/${flow.id}/links`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Bad ttl', ttlHours: 0 }),
    });
    assert.equal(badTtl.status, 400);

    // PATCH can extend expiry and rename without breaking the address.
    const patchLink = await fetch(`${base}/api/links/${soonData.link.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ name: 'Extended', ttlHours: 24 }),
    });
    assert.equal(patchLink.status, 200, await patchLink.clone().text().catch(() => ''));
    const patchedLink = (await patchLink.json()).link;
    assert.equal(patchedLink.name, 'Extended');
    assert.ok(new Date(patchedLink.expiresAt).getTime() > Date.now());
    assert.equal(patchedLink.expired, false);
    assert.equal((await fetch(`${base}/l/${soonData.link.code}`, { redirect: 'manual' })).status, 302);

    // Custom domains: add, verify failure, verify success, resolve and root redirect.
    const emptyDomains = await (await fetch(`${base}/api/domains`)).json();
    assert.equal(emptyDomains.domains.length, 0);
    const addDomainRes = await fetch(`${base}/api/domains`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ hostname: 'https://Demo.Example.test/path', demoId: flow.id }),
    });
    assert.equal(addDomainRes.status, 201, await addDomainRes.clone().text().catch(() => ''));
    const added = await addDomainRes.json();
    assert.equal(added.domain.hostname, 'demo.example.test');
    assert.equal(added.domain.status, 'pending');
    assert.equal(added.domain.demoId, flow.id);
    assert.equal(added.domain.instructions.txtName, '_remona.demo.example.test');
    const txtValue = added.domain.instructions.txtValue;
    assert.match(txtValue, /^remona-verify=[a-f0-9]+$/);
    assert.equal(added.domain.instructions.cnameName, 'demo.example.test');

    const duplicateDomain = await fetch(`${base}/api/domains`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ hostname: 'demo.example.test' }),
    });
    assert.equal(duplicateDomain.status, 409);
    const invalidDomain = await fetch(`${base}/api/domains`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ hostname: 'not a hostname' }),
    });
    assert.equal(invalidDomain.status, 400);

    const failedVerify = await fetch(`${base}/api/domains/${added.domain.id}/verify`, { method: 'POST', headers, body: '{}' });
    assert.equal(failedVerify.status, 200);
    const failedData = await failedVerify.json();
    assert.equal(failedData.ok, false);
    assert.equal(failedData.domain.status, 'failed');
    assert.ok(failedData.domain.lastError);

    dnsTxt = txtValue;
    const verifyRes = await fetch(`${base}/api/domains/${added.domain.id}/verify`, { method: 'POST', headers, body: '{}' });
    assert.equal(verifyRes.status, 200, `${stderr}\n${await verifyRes.clone().text().catch(() => '')}`);
    const verified = await verifyRes.json();
    assert.equal(verified.ok, true, verified.detail);
    assert.equal(verified.domain.status, 'verified');
    assert.ok(verified.domain.verifiedAt);
    assert.match(verified.detail, /TXT record matched/);

    const resolve = await (await fetch(`${base}/api/domains/resolve?host=demo.example.test`)).json();
    assert.equal(resolve.verified, true);
    assert.equal(resolve.demoSlug, flow.slug);
    assert.equal(resolve.teamName, 'Remona');
    const resolveOther = await (await fetch(`${base}/api/domains/resolve?host=unknown.example.test`)).json();
    assert.equal(resolveOther.verified, false);

    // Verified domain root redirects to the mapped demo when Host matches.
    const rootRedirect = await httpGet(port, '/', { Host: 'demo.example.test' });
    assert.equal(rootRedirect.status, 302);
    assert.equal(rootRedirect.headers.location, `/d/${flow.slug}`);

    const listDomains = await (await fetch(`${base}/api/domains`)).json();
    assert.equal(listDomains.domains.length, 1);
    assert.equal(listDomains.domains[0].instructions.txtValue, txtValue);

    const removeDomain = await fetch(`${base}/api/domains/${added.domain.id}`, { method: 'DELETE' });
    assert.equal(removeDomain.status, 200);
    const afterRemove = await (await fetch(`${base}/api/domains/resolve?host=demo.example.test`)).json();
    assert.equal(afterRemove.verified, false);
  } catch (err) {
    if (stderr) console.error('server stderr:\n' + stderr);
    throw err;
  } finally {
    dnsServer.close();
    child.kill('SIGTERM');
    await Promise.race([new Promise((r) => child.once('exit', r)), new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
