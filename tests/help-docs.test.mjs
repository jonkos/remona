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
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6ZQAAAABJRU5ErkJggg==';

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

function waitFor(fn, timeoutMs, label) {
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + timeoutMs;
    const tick = async () => {
      try {
        if (await fn()) return resolve();
      } catch {
        /* retry */
      }
      if (Date.now() >= deadline) return reject(new Error(`Timed out waiting for ${label}`));
      setTimeout(tick, 120);
    };
    void tick();
  });
}

function connectWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const messages = [];
    const timer = setTimeout(() => reject(new Error('WebSocket open timeout')), 10000);
    ws.addEventListener('open', () => {
      clearTimeout(timer);
      resolve({ ws, messages });
    });
    ws.addEventListener('error', (e) => {
      clearTimeout(timer);
      reject(new Error(`WebSocket error: ${e?.message || 'unknown'}`));
    });
    ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type !== 'frame') messages.push(msg);
      } catch {
        /* ignore */
      }
    });
    ws.addEventListener('close', () => {});
  });
}

test('Demo → Help Center docs: generation, transcript FAQ, publish, public page, embed and v1', { timeout: 120000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-help-docs-'));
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
      REMONA_API_KEY: 'f3-api-key',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  const headers = { 'Content-Type': 'application/json' };
  const apiHeaders = { ...headers, Authorization: 'Bearer f3-api-key' };
  try {
    await waitHealth(base);
    const flowRes = await fetch(`${base}/api/flows`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: 'Help Center Demo',
        slug: 'help-center-demo',
        product: 'Acme Invoicing',
        goal: 'Create invoices and get paid faster.',
        opening: 'Hi, let me show you Acme Invoicing.',
        targetUrl: `${base}/demo-app/`,
        mode: 'mapped',
        agentMode: 'scripted',
        screens: [{ id: 's1', title: 'Dashboard', image: PNG, caption: 'See all invoices and payments in one place.', hotspots: [] }],
        steps: [{ say: 'Welcome to Acme Invoicing.', action: 'done' }],
        knowledge: [
          'Acme Invoicing helps small teams create invoices, track payments and send reminders.',
          'Pricing starts at $29 per seat per month with a 14-day free trial.',
          'You can connect HubSpot and Slack to sync customers and notifications.',
        ].join('\n'),
        goldenQuestions: [{ id: 'pricing', question: 'How much does it cost?', mustInclude: ['$29'], expected: 'Plans start at $29 per seat per month with a 14-day free trial.' }],
      }),
    });
    assert.equal(flowRes.status, 201, `${stderr}\n${await flowRes.clone().text().catch(() => '')}`);
    const flow = (await flowRes.json()).flow;

    // Build a real session transcript with a user question so transcript-derived FAQ is exercised.
    const sessRes = await fetch(`${base}/api/flows/${flow.id}/sessions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ visitor: { name: 'Help Visitor', email: 'help@example.test' } }),
    });
    assert.equal(sessRes.status, 201, await sessRes.clone().text().catch(() => ''));
    const session = (await sessRes.json()).session;
    const ws = await connectWs(`ws://127.0.0.1:${port}/ws?session=${session.id}`);
    try {
      await waitFor(() => ws.messages.some((m) => m.type === 'state' && m.status === 'ready'), 10000, 'agent ready');
      ws.ws.send(JSON.stringify({ type: 'start', language: 'en' }));
      await waitFor(() => ws.messages.some((m) => m.type === 'assistant_message'), 10000, 'assistant message');
      ws.ws.send(JSON.stringify({ type: 'user_message', text: 'How do I connect HubSpot and Slack?' }));
      await new Promise((r) => setTimeout(r, 500));
      ws.ws.send(JSON.stringify({ type: 'end' }));
      await waitFor(async () => (await (await fetch(`${base}/api/sessions/${session.id}`)).json()).session?.status === 'ended', 8000, 'session ended');
    } finally {
      try {
        ws.ws.close();
      } catch {
        /* ignore */
      }
    }

    const initial = await (await fetch(`${base}/api/flows/${flow.id}/help-docs`)).json();
    assert.deepEqual(initial.docs, []);
    assert.equal(initial.demo, 'help-center-demo');

    // Generate an article from screens, golden questions and transcript questions.
    const genRes = await fetch(`${base}/api/flows/${flow.id}/help-docs/generate`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ kind: 'article' }),
    });
    assert.equal(genRes.status, 201, `${stderr}\n${await genRes.clone().text().catch(() => '')}`);
    const generated = await genRes.json();
    const doc = generated.doc;
    assert.equal(doc.kind, 'article');
    assert.equal(doc.typeLabel, 'Help article');
    assert.equal(doc.status, 'draft');
    assert.equal(doc.slug, 'help-center-demo');
    assert.ok(doc.sections.length >= 2);
    assert.ok(doc.steps.length === 1);
    assert.equal(doc.steps[0].title, 'Dashboard');
    assert.equal(doc.steps[0].image, PNG);
    assert.ok(doc.faq.some((item) => item.question === 'How much does it cost?' && item.source === 'golden'));
    assert.ok(doc.faq.some((item) => item.question === 'How do I connect HubSpot and Slack?' && item.source === 'transcript'));
    assert.ok(doc.generatedFrom.screens === 1);
    assert.ok(doc.generatedFrom.sessions >= 1);
    assert.ok(doc.generatedFrom.transcriptQuestions >= 1);
    assert.equal(doc.publicUrl, `${base}/help/help-center-demo`);
    assert.equal(doc.embedUrl, `${base}/help/help-center-demo?embed=1`);
    assert.match(doc.embedSnippet, /<iframe[^>]+help\/help-center-demo\?embed=1/);
    assert.equal(generated.docs.length, 1);

    // Draft is not publicly visible.
    const draftPublic = await fetch(`${base}/api/public/help/help-center-demo`);
    assert.equal(draftPublic.status, 404);

    // Edit title and summary.
    const patchRes = await fetch(`${base}/api/help-docs/${doc.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ title: 'Acme Invoicing Help Center', summary: 'Everything you need to get paid faster.' }),
    });
    assert.equal(patchRes.status, 200, await patchRes.clone().text().catch(() => ''));
    const patched = (await patchRes.json()).doc;
    assert.equal(patched.title, 'Acme Invoicing Help Center');
    assert.equal(patched.summary, 'Everything you need to get paid faster.');
    assert.equal(patched.slug, 'help-center-demo');

    // Publish and read the public payload + increment views.
    const publishRes = await fetch(`${base}/api/help-docs/${doc.id}/publish`, { method: 'POST', headers, body: '{}' });
    assert.equal(publishRes.status, 200, await publishRes.clone().text().catch(() => ''));
    const published = (await publishRes.json()).doc;
    assert.equal(published.status, 'published');
    assert.ok(published.publishedAt);

    const publicRes = await fetch(`${base}/api/public/help/help-center-demo`);
    assert.equal(publicRes.status, 200, await publicRes.clone().text().catch(() => ''));
    const publicPayload = await publicRes.json();
    assert.equal(publicPayload.doc.title, 'Acme Invoicing Help Center');
    assert.equal(publicPayload.doc.teamId, undefined);
    assert.equal(publicPayload.doc.flowId, undefined);
    assert.equal(publicPayload.doc.viewCount, 1);
    assert.deepEqual(publicPayload.demo, { slug: 'help-center-demo', name: 'Help Center Demo', product: 'Acme Invoicing', url: '/d/help-center-demo' });
    assert.ok(publicPayload.doc.faq.some((item) => item.source === 'transcript'));

    const publicAgain = await (await fetch(`${base}/api/public/help/help-center-demo`)).json();
    assert.equal(publicAgain.doc.viewCount, 2);
    const managed = (await (await fetch(`${base}/api/help-docs/${doc.id}`, { headers })).json()).doc;
    assert.ok(managed.viewCount >= 2);

    const helpPage = await fetch(`${base}/help/help-center-demo`);
    assert.equal(helpPage.status, 200);
    assert.match(await helpPage.text(), /<div id="root"><\/div>/);
    const embedPage = await fetch(`${base}/help/help-center-demo?embed=1`);
    assert.equal(embedPage.status, 200);

    // Unpublish hides it; publish again restores it.
    const unpublishRes = await fetch(`${base}/api/help-docs/${doc.id}/unpublish`, { method: 'POST', headers, body: '{}' });
    assert.equal(unpublishRes.status, 200);
    assert.equal((await fetch(`${base}/api/public/help/help-center-demo`)).status, 404);
    await fetch(`${base}/api/help-docs/${doc.id}/publish`, { method: 'POST', headers, body: '{}' });
    assert.equal((await fetch(`${base}/api/public/help/help-center-demo`)).status, 200);

    // Onboarding and FAQ variants with unique slugs; FAQ has no steps.
    const onboardingRes = await fetch(`${base}/api/flows/${flow.id}/help-docs/generate`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ kind: 'onboarding', title: 'Getting started with Acme' }),
    });
    assert.equal(onboardingRes.status, 201);
    const onboarding = (await onboardingRes.json()).doc;
    assert.equal(onboarding.kind, 'onboarding');
    assert.equal(onboarding.slug, 'getting-started-with-acme');
    assert.ok(onboarding.steps.length >= 1);
    const faqRes = await fetch(`${base}/api/flows/${flow.id}/help-docs/generate`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ kind: 'faq', useTranscripts: true }),
    });
    assert.equal(faqRes.status, 201, await faqRes.clone().text().catch(() => ''));
    const faqDoc = (await faqRes.json()).doc;
    assert.equal(faqDoc.kind, 'faq');
    assert.equal(faqDoc.steps.length, 0);
    assert.ok(faqDoc.faq.length >= 1);
    assert.notEqual(faqDoc.slug, doc.slug);
    assert.equal(faqRes.status, 201);
    const listAfter = await (await fetch(`${base}/api/flows/${flow.id}/help-docs`, { headers })).json();
    assert.equal(listAfter.docs.length, 3);

    // v1 with bearer key: list, generate, publish and delete.
    const unauth = await fetch(`${base}/api/v1/demos/help-center-demo/help-docs`);
    assert.equal(unauth.status, 401);
    const v1List = await fetch(`${base}/api/v1/demos/help-center-demo/help-docs`, { headers: apiHeaders });
    assert.equal(v1List.status, 200, await v1List.clone().text().catch(() => ''));
    assert.equal((await v1List.json()).docs.length, 3);
    const v1Gen = await fetch(`${base}/api/v1/demos/help-center-demo/help-docs/generate`, {
      method: 'POST',
      headers: apiHeaders,
      body: JSON.stringify({ kind: 'faq', useTranscripts: false }),
    });
    assert.equal(v1Gen.status, 201, await v1Gen.clone().text().catch(() => ''));
    const v1Doc = (await v1Gen.json()).doc;
    assert.equal(v1Doc.kind, 'faq');
    const v1Publish = await fetch(`${base}/api/v1/demos/help-center-demo/help-docs/${v1Doc.id}/publish`, { method: 'POST', headers: apiHeaders, body: '{}' });
    assert.equal(v1Publish.status, 200);
    assert.equal((await v1Publish.json()).doc.status, 'published');
    const v1Delete = await fetch(`${base}/api/v1/demos/help-center-demo/help-docs/${v1Doc.id}`, { method: 'DELETE', headers: { Authorization: 'Bearer f3-api-key' } });
    assert.equal(v1Delete.status, 200);

    // Delete public doc removes it from public route too.
    const delRes = await fetch(`${base}/api/help-docs/${doc.id}`, { method: 'DELETE' });
    assert.equal(delRes.status, 200);
    assert.equal((await fetch(`${base}/api/public/help/help-center-demo`)).status, 404);
    assert.equal((await (await fetch(`${base}/api/flows/${flow.id}/help-docs`, { headers })).json()).docs.length, 2);
  } finally {
    child.kill('SIGTERM');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
