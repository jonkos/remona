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
      if ((await fetch(`${base}/api/health`)).ok) return;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not become healthy');
}

async function jsonFetch(url, options = {}) {
  const res = await fetch(url, options);
  const data = await res.json().catch(() => ({}));
  return { res, data };
}

const JSON_HEADERS = { 'Content-Type': 'application/json' };

async function configureTrust(base, extraSettings = {}) {
  const { res, data } = await jsonFetch(`${base}/api/trust-center`, {
    method: 'PATCH',
    headers: JSON_HEADERS,
    body: JSON.stringify({
      enabled: true,
      slug: 'acme-trust',
      headline: 'Acme Trust Center',
      intro: 'How Acme protects customer data.',
      knowledge:
        'Acme stores customer data in the EU (Frankfurt). All data is encrypted in transit with TLS 1.3 and at rest with AES-256. Acme has a SOC 2 Type II report available under NDA. Subprocessors are Hetzner and Stripe.',
      contactEmail: 'security@acme.example',
      ...extraSettings,
    }),
  });
  assert.equal(res.status, 200, JSON.stringify(data));
  return data.settings;
}

async function createTrustDocument(base, body) {
  const { res, data } = await jsonFetch(`${base}/api/trust-center/documents`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify(body),
  });
  assert.equal(res.status, 201, JSON.stringify(data));
  return data.document;
}

test('Trust Center: approved answers, gated documents and access audit', { timeout: 60000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-trust-'));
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
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  try {
    await waitHealth(base);
    const initial = await jsonFetch(`${base}/api/trust-center`);
    assert.equal(initial.res.status, 200);
    assert.equal(initial.data.settings.enabled, false);
    assert.equal(initial.data.settings.slug, 'remona');
    assert.deepEqual(initial.data.documents, []);

    const settings = await configureTrust(base);
    assert.equal(settings.enabled, true);
    assert.equal(settings.slug, 'acme-trust');

    const publicDoc = await createTrustDocument(base, {
      title: 'Security overview',
      slug: 'security-overview',
      category: 'Security',
      gate: 'public',
      description: 'High-level security controls',
      content: 'Acme encrypts data with TLS 1.3 and AES-256. Access is role-based and logged.',
    });
    const emailDoc = await createTrustDocument(base, {
      title: 'SOC 2 report',
      slug: 'soc2-report',
      category: 'Audit',
      gate: 'email',
      description: 'Independent audit report',
      url: 'https://example.com/soc2.pdf',
    });
    const ndaDoc = await createTrustDocument(base, {
      title: 'Penetration test summary',
      slug: 'pentest',
      category: 'Security',
      gate: 'nda',
      description: 'Latest annual penetration test',
      content: 'No critical findings. Two medium findings were remediated.',
      ndaText: 'Confidential security information. Do not distribute outside your organisation.',
    });
    assert.equal(ndaDoc.gate, 'nda');
    assert.equal(publicDoc.slug, 'security-overview');

    const duplicate = await jsonFetch(`${base}/api/trust-center/documents`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ title: 'Duplicate', slug: 'security-overview', gate: 'public', content: 'x' }),
    });
    assert.equal(duplicate.res.status, 409);

    const invalidUrl = await jsonFetch(`${base}/api/trust-center/documents`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ title: 'Bad URL', gate: 'public', url: 'javascript:alert(1)' }),
    });
    assert.equal(invalidUrl.res.status, 400);

    const publicView = await jsonFetch(`${base}/api/trust/${settings.slug}`);
    assert.equal(publicView.res.status, 200);
    assert.equal(publicView.data.trust.headline, 'Acme Trust Center');
    assert.equal(publicView.data.trust.documents.length, 3);
    assert.equal(JSON.stringify(publicView.data).includes('SOC 2 Type II report available under NDA'), false);
    assert.equal(JSON.stringify(publicView.data).includes('TLS 1.3 and AES-256'), false);
    const ndaPublic = publicView.data.trust.documents.find((d) => d.slug === 'pentest');
    assert.match(ndaPublic.ndaText, /Confidential security information/);
    assert.equal(publicView.data.trust.documents.find((d) => d.slug === 'soc2-report').ndaText, undefined);

    const answered = await jsonFetch(`${base}/api/trust/${settings.slug}/ask`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({
        question: 'Where is customer data stored?',
        email: 'buyer@example.com',
        name: 'Buyer',
        company: 'Buyer Co',
      }),
    });
    assert.equal(answered.res.status, 200, JSON.stringify(answered.data));
    assert.equal(answered.data.answered, true);
    assert.match(answered.data.answer, /EU|Frankfurt/);
    assert.ok(answered.data.requestId);
    assert.equal(answered.data.contactEmail, 'security@acme.example');

    const soc2 = await jsonFetch(`${base}/api/trust/${settings.slug}/ask`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ question: 'Do you have a SOC 2 report?' }),
    });
    assert.equal(soc2.data.answered, true);
    assert.match(soc2.data.answer, /SOC 2/);

    const unknown = await jsonFetch(`${base}/api/trust/${settings.slug}/ask`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ question: 'Do you support quantum encryption?', email: 'buyer@example.com' }),
    });
    assert.equal(unknown.res.status, 200);
    assert.equal(unknown.data.answered, false);
    assert.match(unknown.data.answer, /documentation|approved answer/i);

    const badEmail = await jsonFetch(`${base}/api/trust/${settings.slug}/ask`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ question: 'Where is data stored?', email: 'not-an-email' }),
    });
    assert.equal(badEmail.res.status, 400);

    // Public document needs no identity and returns content.
    const publicAccess = await jsonFetch(`${base}/api/trust/${settings.slug}/documents/${publicDoc.id}/access`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: '{}',
    });
    assert.equal(publicAccess.res.status, 200, JSON.stringify(publicAccess.data));
    assert.match(publicAccess.data.document.content, /TLS 1.3/);
    assert.equal(publicAccess.data.access.gate, 'public');

    // Email-gated document requires a valid email.
    const emailMissing = await jsonFetch(`${base}/api/trust/${settings.slug}/documents/${emailDoc.id}/access`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: '{}',
    });
    assert.equal(emailMissing.res.status, 400);
    const emailAccess = await jsonFetch(`${base}/api/trust/${settings.slug}/documents/${emailDoc.id}/access`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ email: 'buyer@example.com', name: 'Buyer', company: 'Buyer Co' }),
    });
    assert.equal(emailAccess.res.status, 200, JSON.stringify(emailAccess.data));
    assert.equal(emailAccess.data.document.url, 'https://example.com/soc2.pdf');
    assert.equal(emailAccess.data.access.gate, 'email');

    // NDA-gated document is denied until the NDA is accepted, then returned with signer metadata.
    const ndaDenied = await jsonFetch(`${base}/api/trust/${settings.slug}/documents/${ndaDoc.id}/access`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ email: 'buyer@example.com', name: 'Buyer', company: 'Buyer Co', ndaAccepted: false }),
    });
    assert.equal(ndaDenied.res.status, 403);
    assert.match(ndaDenied.data.error, /NDA/);
    assert.match(ndaDenied.data.ndaText, /Confidential security information/);
    assert.ok(ndaDenied.data.requestId);

    const ndaAccess = await jsonFetch(`${base}/api/trust/${settings.slug}/documents/${ndaDoc.id}/access`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({
        email: 'buyer@example.com',
        name: 'Buyer',
        company: 'Buyer Co',
        signerName: 'Buyer Person',
        ndaAccepted: true,
      }),
    });
    assert.equal(ndaAccess.res.status, 200, JSON.stringify(ndaAccess.data));
    assert.match(ndaAccess.data.document.content, /No critical findings/);
    assert.equal(ndaAccess.data.access.ndaAccepted, true);
    assert.equal(ndaAccess.data.access.signerName, 'Buyer Person');

    const admin = await jsonFetch(`${base}/api/trust-center`);
    assert.equal(admin.data.documents.length, 3);
    assert.equal(admin.data.stats.questions, 3);
    assert.equal(admin.data.stats.unanswered, 1);
    assert.equal(admin.data.stats.documentViews, 3);
    assert.equal(admin.data.stats.denied, 1);
    assert.ok(admin.data.recentAccess.length >= 7);

    const access = await jsonFetch(`${base}/api/trust-center/access?kind=question`);
    assert.equal(access.res.status, 200);
    assert.equal(access.data.events.length, 3);
    assert.ok(access.data.events.every((ev) => ev.kind === 'question'));
    const openQuestions = await jsonFetch(`${base}/api/trust-center/access?status=open`);
    assert.ok(openQuestions.data.events.length >= 1);
    const unknownEvent = openQuestions.data.events.find((ev) => /quantum/i.test(ev.question || ''));
    assert.ok(unknownEvent, 'unanswered question is open');
    assert.equal(unknownEvent.answered, false);
    assert.equal(unknownEvent.email, 'buyer@example.com');

    const resolved = await jsonFetch(`${base}/api/trust-center/access/${unknownEvent.id}`, {
      method: 'PATCH',
      headers: JSON_HEADERS,
      body: JSON.stringify({ status: 'resolved', note: 'Answered by security team' }),
    });
    assert.equal(resolved.res.status, 200);
    assert.equal(resolved.data.event.status, 'resolved');
    assert.equal(resolved.data.event.note, 'Answered by security team');

    const csvRes = await fetch(`${base}/api/trust-center/access/export?format=csv`);
    assert.equal(csvRes.status, 200);
    const csv = await csvRes.text();
    assert.match(csvRes.headers.get('content-type') || '', /text\/csv/);
    assert.match(csv, /buyer@example\.com/);
    assert.match(csv, /quantum encryption/);
    assert.match(csv, /Penetration test summary/);
    const jsonExport = await jsonFetch(`${base}/api/trust-center/access/export?format=json&kind=document_view`);
    assert.equal(jsonExport.res.status, 200);
    assert.equal(jsonExport.data.count, 3);
    assert.ok(jsonExport.data.events.every((ev) => ev.kind === 'document_view'));
    assert.ok(jsonExport.data.events.some((ev) => ev.ndaAccepted === true && ev.signerName === 'Buyer Person'));

    const policy = await jsonFetch(`${base}/api/privacy/policy`);
    assert.equal(policy.data.trustCenter.enabled, true);
    assert.equal(policy.data.trustCenter.slug, 'acme-trust');
    assert.equal(policy.data.trustCenter.documents, 3);

    // Disabling the Trust Center hides every public endpoint.
    const disabled = await jsonFetch(`${base}/api/trust-center`, {
      method: 'PATCH',
      headers: JSON_HEADERS,
      body: JSON.stringify({ enabled: false }),
    });
    assert.equal(disabled.res.status, 200);
    assert.equal((await jsonFetch(`${base}/api/trust/${settings.slug}`)).res.status, 404);
    assert.equal(
      (
        await jsonFetch(`${base}/api/trust/${settings.slug}/ask`, {
          method: 'POST',
          headers: JSON_HEADERS,
          body: JSON.stringify({ question: 'Where is data stored?' }),
        })
      ).res.status,
      404
    );

    // Slug validation and uniqueness.
    await configureTrust(base, { enabled: true });
    const badSlug = await jsonFetch(`${base}/api/trust-center`, {
      method: 'PATCH',
      headers: JSON_HEADERS,
      body: JSON.stringify({ slug: '!' }),
    });
    assert.equal(badSlug.res.status, 400);

    // Public Trust Center page shell is served by the frontend.
    const page = await fetch(`${base}/trust/acme-trust`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /<div id="root">/);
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

test('Trust Center: LLM answer path uses approved knowledge and respects unknown answers', { timeout: 60000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const requests = [];
  const llm = http.createServer((req, res) => {
    if (req.url !== '/v1/chat/completions') {
      res.statusCode = 404;
      res.end();
      return;
    }
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      let body = {};
      try {
        body = JSON.parse(raw || '{}');
      } catch {
        /* ignore */
      }
      requests.push(body);
      const user = String(body.messages?.[body.messages.length - 1]?.content || '');
      const payload = /quantum/i.test(user)
        ? { answer: "That isn't in the approved knowledge, so I can't confirm it.", answered: false }
        : { answer: 'Acme is SOC 2 Type II audited and encrypts data with AES-256.', answered: true };
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify(payload) } }],
          usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
        })
      );
    });
  });
  await new Promise((resolve) => llm.listen(0, '127.0.0.1', resolve));
  const llmPort = llm.address().port;
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-trust-llm-'));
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
      LLM_API_KEY: 'test-llm-key',
      LLM_BASE_URL: `http://127.0.0.1:${llmPort}/v1`,
      LLM_MODEL: 'test-model',
      LLM_CACHE: 'off',
      RATE_LIMIT_ENABLED: 'off',
      LOG_LEVEL: 'error',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  try {
    await waitHealth(base);
    const settings = await configureTrust(base);
    const answer = await jsonFetch(`${base}/api/trust/${settings.slug}/ask`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ question: 'Are you SOC 2 audited?', email: 'buyer@example.com' }),
    });
    assert.equal(answer.res.status, 200, JSON.stringify(answer.data));
    assert.equal(answer.data.answered, true);
    assert.equal(answer.data.usedLlm, true);
    assert.match(answer.data.answer, /SOC 2 Type II/);

    const systemPrompt = String(requests[0]?.messages?.[0]?.content || '');
    assert.match(systemPrompt, /Answer ONLY from the approved knowledge/);
    assert.match(systemPrompt, /Acme stores customer data in the EU/);

    const unknown = await jsonFetch(`${base}/api/trust/${settings.slug}/ask`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ question: 'Do you support quantum encryption?' }),
    });
    assert.equal(unknown.data.answered, false);
    assert.equal(unknown.data.usedLlm, true);
    const events = await jsonFetch(`${base}/api/trust-center/access?status=open`);
    assert.equal(events.data.events.length, 1);
    assert.match(events.data.events[0].question, /quantum/i);
  } catch (err) {
    if (stderr) console.error('server stderr:\n' + stderr);
    throw err;
  } finally {
    child.kill('SIGTERM');
    await Promise.race([new Promise((r) => child.once('exit', r)), new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await new Promise((resolve) => llm.close(resolve));
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
