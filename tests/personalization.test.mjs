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

test('Personalized demo: lead link, template placeholders, session context and API v1', { timeout: 60000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-personalize-'));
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
      REMONA_API_KEY: 'test-personal-key',
      RATE_LIMIT_ENABLED: 'off',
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
        name: 'Personalized Demo',
        product: 'Acme',
        targetUrl: `${base}/demo-app/`,
        mode: 'mapped',
        opening: 'Hi {name}, welcome. I will show {company} how {plan} works and help you {goal}.',
        headline: 'A demo for {company}',
        ctaLabel: '{plan} next step',
        goal: 'Help the buyer understand the product',
        steps: [],
      }),
    });
    assert.equal(flowRes.status, 201, stderr);
    const flow = (await flowRes.json()).flow;
    const key = flow.slug || flow.token || flow.id;
    assert.ok(key);

    const genRes = await fetch(`${base}/api/flows/${flow.id}/personalize`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ name: 'Ana', company: 'Acme Inc.', plan: 'Pro', goal: 'create an invoice', email: 'ana@acme.com' }),
    });
    assert.equal(genRes.status, 200, await genRes.clone().text().catch(() => ''));
    const generated = await genRes.json();
    assert.match(generated.opening, /^Hi Ana, welcome\. I will show Acme Inc\. how Pro works and help you create an invoice\.$/);
    assert.equal(generated.ctaLabel, 'Pro next step');
    const url = new URL(generated.url);
    assert.equal(url.searchParams.get('name'), 'Ana');
    assert.equal(url.searchParams.get('company'), 'Acme Inc.');
    assert.equal(url.searchParams.get('plan'), 'Pro');
    assert.equal(url.searchParams.get('goal'), 'create an invoice');
    assert.equal(url.searchParams.get('utm_source'), 'personalized');

    // The lobby endpoint personalizes from the link query string.
    const publicInfo = await (await fetch(`${base}/api/d/${key}?name=Ana&company=Acme%20Inc.&plan=Pro&goal=create%20an%20invoice`)).json();
    assert.equal(publicInfo.flow.headline, 'A demo for Acme Inc.');
    assert.match(publicInfo.flow.opening, /Hi Ana/);
    assert.equal(publicInfo.flow.ctaLabel, 'Pro next step');

    // Session creation stores the lead context and returns the personalized flow.
    const sessRes = await fetch(`${base}/api/d/${key}/sessions`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({
        visitor: { id: 'lead-1', name: 'Ana', email: 'ana@acme.com', company: 'Acme Inc.' },
        source: { plan: 'Pro', goal: 'create an invoice', utm_source: 'personalized' },
      }),
    });
    assert.equal(sessRes.status, 201, await sessRes.clone().text().catch(() => ''));
    const sess = await sessRes.json();
    assert.match(sess.flow.opening, /Hi Ana/);
    const saved = (await (await fetch(`${base}/api/sessions/${sess.session.id}`)).json()).session;
    assert.equal(saved.personalization.name, 'Ana');
    assert.equal(saved.personalization.company, 'Acme Inc.');
    assert.equal(saved.personalization.plan, 'Pro');
    assert.equal(saved.personalization.goal, 'create an invoice');

    // When the opening has no placeholders, a short personalized intro is prepended.
    const plainFlow = await (await fetch(`${base}/api/flows`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ name: 'Plain Demo', targetUrl: `${base}/demo-app/`, mode: 'mapped', opening: 'Let us get started.', steps: [] }),
    })).json();
    const auto = await (await fetch(`${base}/api/flows/${plainFlow.flow.id}/personalize`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ name: 'Mika', company: 'Globex', goal: 'add a first contact' }),
    })).json();
    assert.equal(auto.opening, "Hi Mika. I'll tailor this demo for Globex. We'll focus on add a first contact. Let us get started.");

    // API v1 exposes the same personalization endpoint.
    const v1Headers = { Authorization: 'Bearer test-personal-key', 'Content-Type': 'application/json' };
    const v1Res = await fetch(`${base}/api/v1/demos/${flow.id}/personalize`, {
      method: 'POST',
      headers: v1Headers,
      body: JSON.stringify({ name: 'V1 User', company: 'V1 Corp' }),
    });
    assert.equal(v1Res.status, 200);
    const v1 = await v1Res.json();
    assert.match(v1.opening, /V1 User/);
    assert.match(v1.url, /name=V1\+User/);

    // The LLM prompt receives the buyer context as well.
    const { buildSystemPrompt } = await import(path.join(root, 'dist', 'prompts.js'));
    const prompt = buildSystemPrompt(
      { name: 'X', goal: 'Y', knowledge: 'We sell widgets.', sandbox: {}, mode: 'mapped', language: 'en' },
      { name: 'Ana', company: 'Acme Inc.', plan: 'Pro', goal: 'create an invoice' }
    );
    assert.match(prompt, /Known buyer context/);
    assert.match(prompt, /Company: Acme Inc\./);
    assert.match(prompt, /Plan or interest: Pro/);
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
