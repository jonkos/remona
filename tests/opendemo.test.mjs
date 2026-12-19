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
const promptModule = path.join(root, 'dist', 'prompts.js');
const chromium = process.env.CHROMIUM_PATH || '/usr/bin/chromium';

test('splitSpeechChunks emits one sentence per chunk and splits long sentences', async () => {
  const { splitSpeechChunks } = await import(path.join(root, 'dist', 'voice.js'));
  assert.deepEqual(splitSpeechChunks('Hello there. How can I help?'), ['Hello there.', 'How can I help?']);
  const long = `${'This is a long clause, '.repeat(14)}and the end.`;
  const chunks = splitSpeechChunks(long);
  assert.ok(chunks.length >= 2, 'long sentence should be split');
  assert.ok(chunks.every((c) => c.length <= 90), 'chunks should stay short enough to stream');
  const clause = splitSpeechChunks('This sentence has many words, and then another clause, and finally a last part that ends here.');
  assert.ok(clause.length >= 2, 'clause-aware split should produce multiple audio parts');
  assert.ok(clause.every((c) => c.length <= 90), 'clause chunks should be short');
  assert.deepEqual(splitSpeechChunks('   '), []);
});

test('extractPartialSay decodes streaming JSON say fields', async () => {
  const { extractPartialSay } = await import(promptModule);
  assert.deepEqual(extractPartialSay('{"say":"Hello wor'), { value: 'Hello wor', complete: false });
  assert.deepEqual(extractPartialSay('{"say":"Hello world.","action":'), { value: 'Hello world.', complete: true });
  assert.equal(extractPartialSay(JSON.stringify({ say: 'He said "hi".' }).slice(0, -1))?.value, 'He said "hi".');
  assert.equal(extractPartialSay('{ "action": { "type": "done" } }'), null);
});

test('parseAgentResponse accepts plain, fenced and prefixed JSON', async () => {
  const { parseAgentResponse } = await import(promptModule);
  const plain = parseAgentResponse('{"say":"hi","action":{"type":"done","summary":"ok"}}');
  assert.equal(plain.say, 'hi');
  assert.equal(plain.action.type, 'done');

  const fenced = parseAgentResponse('```json\n{"say":"yo","action":{"type":"click","elementId":"4"}}\n```');
  assert.equal(fenced.say, 'yo');
  assert.equal(fenced.action.elementId, '4');

  const prefixed = parseAgentResponse('Sure: {"say":"ok","action":{"type":"scroll","dy":300}}');
  assert.equal(prefixed.action.dy, 300);
  const textAction = parseAgentResponse('{"say":"clicking","action":{"type":"click","matchText":"New Invoice"}}');
  assert.equal(textAction.action.matchText, 'New Invoice');

  assert.equal(parseAgentResponse('not json at all'), null);
  assert.equal(parseAgentResponse(''), null);
});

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
  let lastErr;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${base}/api/health`);
      if (res.ok) return await res.json();
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`server did not become healthy: ${lastErr?.message || 'timeout'}`);
}

function connectWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const messages = [];
    let frames = 0;
    let lastFrame = '';
    const timer = setTimeout(() => reject(new Error('WebSocket open timeout')), 10000);
    ws.addEventListener('open', () => {
      clearTimeout(timer);
      resolve({
        ws,
        messages,
        frames: () => frames,
        lastFrame: () => lastFrame,
      });
    });
    ws.addEventListener('error', (e) => {
      clearTimeout(timer);
      reject(new Error(`WebSocket error: ${e?.message || 'unknown'}`));
    });
    ws.addEventListener('message', (ev) => {
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (msg.type === 'frame') {
        frames++;
        lastFrame = msg.data;
      } else {
        messages.push(msg);
      }
    });
  });
}

async function waitFor(predicate, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

test('API, flow CRUD, scripted demo over WebSocket, transcript and lead', { timeout: 90000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run `pnpm build` first');
    return;
  }
  if (!fs.existsSync(chromium)) {
    t.skip(`Chromium not found at ${chromium} — set CHROMIUM_PATH to run the browser test`);
    return;
  }

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opendemo-test-'));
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
      CHROMIUM_PATH: chromium,
      LLM_API_KEY: '',
      LEAD_WEBHOOK_URL: '',
      TTS_ENABLED: 'off',
      LOG_LEVEL: 'error',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => {
    stderr += d.toString();
  });

  try {
    const health = await waitHealth(base);
    assert.equal(health.ok, true);
    assert.equal(health.llmConfigured, false);
    assert.ok(health.tts && typeof health.tts.enabled === 'boolean');

    // Local open-source TTS (Piper Serbian) — checked when the voice is installed.
    if (health.tts.enabled) {
      const ttsRes = await fetch(`${base}/api/tts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'Zdravo, ovo je proba srpskog glasa.', language: 'sr' }),
      });
      assert.equal(ttsRes.status, 200);
      assert.match(ttsRes.headers.get('content-type') || '', /audio\/wav/);
      const wav = Buffer.from(await ttsRes.arrayBuffer());
      assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
      assert.ok(wav.length > 2000, 'expected audible WAV bytes');
      assert.ok(Number(ttsRes.headers.get('x-tts-duration')) > 0.5);
      const audioUrl = ttsRes.headers.get('x-tts-url');
      assert.match(audioUrl || '', /^\/audio\/[a-f0-9]{16,64}\.wav$/);
      const audioRes = await fetch(`${base}${audioUrl}`);
      assert.equal(audioRes.status, 200);
      assert.match(audioRes.headers.get('content-type') || '', /audio\/wav/);
    }

    // Flows: seeded default, create, list, update, delete.
    const seeded = await (await fetch(`${base}/api/flows`)).json();
    assert.ok(seeded.flows.some((f) => f.id === 'acme-demo'));

    const createRes = await fetch(`${base}/api/flows`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Test flow',
        targetUrl: `${base}/demo-app/`,
        goal: 'Test the admin API',
        steps: [{ say: 'hi', action: 'done' }],
      }),
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.flow.name, 'Test flow');
    assert.deepEqual(created.flow.allowedOrigins, [base]);
    const flowId = created.flow.id;

    const patchRes = await fetch(`${base}/api/flows/${flowId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Renamed flow' }),
    });
    assert.equal(patchRes.status, 200);
    assert.equal((await patchRes.json()).flow.name, 'Renamed flow');

    const badCreate = await fetch(`${base}/api/flows`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'bad', targetUrl: 'not a url' }),
    });
    assert.equal(badCreate.status, 400);

    const delRes = await fetch(`${base}/api/flows/${flowId}`, { method: 'DELETE' });
    assert.equal(delRes.status, 200);
    assert.equal((await fetch(`${base}/api/flows/${flowId}`)).status, 404);

    // Demo session end-to-end (scripted mode).
    const sessionRes = await fetch(`${base}/api/flows/acme-demo/sessions`, { method: 'POST' });
    assert.equal(sessionRes.status, 201);
    const sessionData = await sessionRes.json();
    assert.ok(sessionData.session.id);
    assert.equal(sessionData.wsUrl, `/ws?session=${sessionData.session.id}`);

    const conn = await connectWs(`ws://127.0.0.1:${port}${sessionData.wsUrl}`);
    try {
      await waitFor(
        () => conn.messages.some((m) => m.type === 'state' && m.status === 'ready'),
        20000,
        'agent ready'
      );
      conn.ws.send(JSON.stringify({ type: 'user_message', text: 'Show me how it works.' }));
      await waitFor(
        () => conn.messages.filter((m) => m.type === 'assistant_message').length >= 6,
        30000,
        'scripted assistant messages'
      );
      assert.ok(conn.frames() > 0, 'expected screencast frames');
      assert.ok(conn.lastFrame().length > 100, 'expected a JPEG frame');

      const dash = await (await fetch(`${base}/api/sessions/${sessionData.session.id}`)).json();
      assert.equal(dash.session.transcript.length, 7);
      assert.equal(dash.session.transcript[0].role, 'user');
      assert.match(dash.session.transcript[6].text, /invoice/i);

      const leadRes = await fetch(`${base}/api/sessions/${sessionData.session.id}/lead`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Test User', email: 'test@example.com', note: 'Acme' }),
      });
      assert.equal(leadRes.status, 200);
      const afterLead = await (await fetch(`${base}/api/sessions/${sessionData.session.id}`)).json();
      assert.equal(afterLead.session.lead.email, 'test@example.com');

      const list = await (await fetch(`${base}/api/sessions?limit=10`)).json();
      assert.ok(list.sessions.some((s) => s.id === sessionData.session.id));

      // A question outside the knowledge base gets an honest "I don't know" answer,
      // which is recorded as a finding for the dashboard.
      conn.ws.send(JSON.stringify({ type: 'user_message', text: 'What is the weather on Mars?' }));
      await waitFor(
        () => conn.messages.filter((m) => m.type === 'assistant_message').length >= 7,
        15000,
        'offline answer to an unknown question'
      );
      const lastAnswer = conn.messages.filter((m) => m.type === 'assistant_message').at(-1);
      assert.match(lastAnswer.text, /documentation/i);

      conn.ws.send(JSON.stringify({ type: 'end' }));
      let ended = null;
      for (let attempt = 0; attempt < 40; attempt++) {
        await new Promise((r) => setTimeout(r, 150));
        ended = await (await fetch(`${base}/api/sessions/${sessionData.session.id}`)).json();
        if (ended.session.status === 'ended') break;
      }
      assert.equal(ended.session.status, 'ended');
      assert.ok(ended.session.summary, 'session summary should be filled when a session ends');
      assert.ok(ended.session.screensReached.length > 0, 'screens reached should be recorded');
      assert.equal(ended.session.visitor.email, 'test@example.com');
      assert.equal(ended.session.completed, true);

      const findings = await (await fetch(`${base}/api/findings?demo=acme-demo`)).json();
      assert.ok(findings.findings.some((f) => /Could not answer/i.test(f.text)));
    } finally {
      try {
        conn.ws.close();
      } catch {
        /* ignore */
      }
    }

    // Public demo config hides the knowledge text.
    const publicFlow = await (await fetch(`${base}/api/d/acme-demo`)).json();
    assert.match(publicFlow.flow.name, /Acme/);
    assert.equal(publicFlow.flow.knowledge, undefined);

    // API keys, API v1, MCP and embed script.
    const keyRes = await fetch(`${base}/api/keys`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'test key' }),
    });
    assert.equal(keyRes.status, 201);
    const keyData = await keyRes.json();
    const apiKey = keyData.key.key;
    const v1Headers = { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' };

    assert.equal((await fetch(`${base}/api/v1/me`)).status, 401);
    const me = await (await fetch(`${base}/api/v1/me`, { headers: v1Headers })).json();
    assert.equal(me.name, 'Remona');
    assert.equal(me.limits.knowledge_chars, 60000);

    const v1CreateRes = await fetch(`${base}/api/v1/demos`, {
      method: 'POST',
      headers: v1Headers,
      body: JSON.stringify({
        name: 'V1 demo',
        product: 'Widget',
        target_url: `${base}/demo-app/`,
        knowledge: 'Widget adds numbers.',
        links: [{ label: 'Pricing', url: 'https://example.com/pricing' }],
        max_minutes: 5,
        ask_email: true,
        steps: [{ say: 'Hello!', action: 'done' }],
        slug: 'v1-demo',
      }),
    });
    assert.equal(v1CreateRes.status, 201);
    const v1Created = await v1CreateRes.json();
    const v1Demo = v1Created.demo;
    assert.equal(v1Demo.max_minutes, 5);
    assert.equal(v1Demo.ask_email, true);
    assert.ok(v1Demo.link.endsWith('/d/v1-demo'));
    assert.match(v1Demo.embed_snippet, /embed\.js/);
    assert.equal(v1Demo.screens_count, 0);

    const badMax = await fetch(`${base}/api/v1/demos/${v1Demo.id}`, {
      method: 'PATCH',
      headers: v1Headers,
      body: JSON.stringify({ max_minutes: 99 }),
    });
    assert.equal(badMax.status, 400);
    assert.match((await badMax.json()).error, /max_minutes/);

    const v1Patch = await fetch(`${base}/api/v1/demos/${v1Demo.id}`, {
      method: 'PATCH',
      headers: v1Headers,
      body: JSON.stringify({ status: 'paused', max_minutes: 6, opening: 'Hello from the API' }),
    });
    assert.equal(v1Patch.status, 200);
    const v1Patched = (await v1Patch.json()).demo;
    assert.equal(v1Patched.status, 'paused');
    assert.equal(v1Patched.max_minutes, 6);
    assert.equal(v1Patched.opening, 'Hello from the API');

    const knowledgeRes = await fetch(`${base}/api/v1/demos/${v1Demo.id}/knowledge`, {
      method: 'POST',
      headers: v1Headers,
      body: JSON.stringify({ text: 'The Widget plan costs 10 euros a month.' }),
    });
    assert.equal(knowledgeRes.status, 200);
    assert.ok((await knowledgeRes.json()).knowledge_length > 30);

    const map = await (await fetch(`${base}/api/v1/demos/${v1Demo.id}/map`, { headers: v1Headers })).json();
    assert.equal(map.url, `${base}/demo-app/`);

    const insights = await (await fetch(`${base}/api/v1/insights?days=30`, { headers: v1Headers })).json();
    assert.ok(insights.sessions_started >= 1);
    assert.ok(insights.sessions_completed >= 1);

    const mcpInit = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: v1Headers,
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } }),
    });
    assert.equal(mcpInit.status, 200);
    assert.equal((await mcpInit.json()).result.serverInfo.name, 'remona');

    const mcpTools = await (
      await fetch(`${base}/mcp`, { method: 'POST', headers: v1Headers, body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }) })
    ).json();
    assert.ok(mcpTools.result.tools.length >= 15);

    const mcpCall = await (
      await fetch(`${base}/mcp`, {
        method: 'POST',
        headers: v1Headers,
        body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'list_demos', arguments: {} } }),
      })
    ).json();
    assert.equal(mcpCall.result.isError, false);
    assert.match(mcpCall.result.content[0].text, /V1 demo/);

    const manifest = await (await fetch(`${base}/.well-known/mcp-tools.json`)).json();
    assert.ok(manifest.tools.some((t) => t.name === 'get_session'));

    const embed = await fetch(`${base}/embed.js`);
    assert.equal(embed.status, 200);
    assert.match(embed.headers.get('content-type') || '', /javascript/i);
    assert.match(await embed.text(), /data-demo/);

    // Mapped mode: record screens from the URL and replay them without a live browser.
    const mappedGenRes = await fetch(`${base}/api/flows/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetUrl: `${base}/demo-app/`, goal: 'Mapped walkthrough', mode: 'mapped' }),
    });
    assert.equal(mappedGenRes.status, 201);
    const mappedFlow = (await mappedGenRes.json()).flow;
    assert.equal(mappedFlow.mode, 'mapped');
    assert.ok(mappedFlow.screens.length >= 2, 'expected recorded screens');
    assert.match(mappedFlow.screens[0].image, /^\/images\/.+\.jpg$/);
    const mappedImage = await fetch(`${base}${mappedFlow.screens[0].image}`);
    assert.equal(mappedImage.status, 200);
    assert.match(mappedImage.headers.get('content-type') || '', /image\/jpeg/);
    assert.ok((await mappedImage.arrayBuffer()).byteLength > 1000);
    assert.ok(mappedFlow.steps.some((s) => s.action === 'done'));

    const mappedSessionRes = await fetch(`${base}/api/d/${mappedFlow.id}/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ language: 'en' }),
    });
    assert.equal(mappedSessionRes.status, 201);
    const mappedSession = await mappedSessionRes.json();
    const mappedWs = await connectWs(`ws://127.0.0.1:${port}${mappedSession.wsUrl}`);
    try {
      await waitFor(
        () => mappedWs.messages.some((m) => m.type === 'state' && m.status === 'ready'),
        15000,
        'mapped agent ready'
      );
      mappedWs.ws.send(JSON.stringify({ type: 'start', language: 'en' }));
      await waitFor(
        () => mappedWs.messages.filter((m) => m.type === 'assistant_message').length >= mappedFlow.steps.filter((s) => s.say).length,
        15000,
        'mapped scripted messages'
      );
      assert.ok(mappedWs.frames() >= 2, 'expected a frame per recorded screen');
      assert.ok(mappedWs.lastFrame().length > 100, 'expected a JPEG screen frame');

      mappedWs.ws.send(JSON.stringify({ type: 'end' }));
      await waitFor(
        async () => {
          const ended = await (await fetch(`${base}/api/sessions/${mappedSession.session.id}`)).json();
          return ended.session?.status === 'ended';
        },
        5000,
        'mapped session ended'
      );
      const mappedEnded = await (await fetch(`${base}/api/sessions/${mappedSession.session.id}`)).json();
      assert.equal(mappedEnded.session.status, 'ended');
      assert.ok(mappedEnded.session.screensReached.some((s) => s.startsWith('mapped:')));
    } finally {
      try {
        mappedWs.ws.close();
      } catch {
        /* ignore */
      }
    }

    // Screen recorder with action plan + clickable hotspots over the mapped image.
    const recCreate = await fetch(`${base}/api/flows`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Recorder test',
        targetUrl: `${base}/demo-app/`,
        language: 'en',
        steps: [],
      }),
    });
    assert.equal(recCreate.status, 201);
    const recFlow = (await recCreate.json()).flow;
    const recRes = await fetch(`${base}/api/flows/${recFlow.id}/screens/record`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        actions: [
          { url: `${base}/demo-app/` },
          { clickText: 'Invoices' },
          { clickText: 'New Invoice' },
          { clickText: 'Settings' },
        ],
        setSteps: true,
      }),
    });
    assert.equal(recRes.status, 201);
    const recData = await recRes.json();
    assert.equal(recData.screens.length, 4);
    assert.ok(recData.screens[0].hotspots.length > 0, 'expected clickable hotspots');
    const navHotspot = recData.screens[0].hotspots.find((h) => h.target === 'screen-3');
    assert.ok(navHotspot, 'New Invoice hotspot should target the New Invoice screen');
    assert.equal(recData.flow.mode, 'mapped');
    assert.ok(recData.flow.steps.length >= 4);

    const recSessionRes = await fetch(`${base}/api/d/${recFlow.id}/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ language: 'en' }),
    });
    assert.equal(recSessionRes.status, 201);
    const recSession = await recSessionRes.json();
    const recWs = await connectWs(`ws://127.0.0.1:${port}${recSession.wsUrl}`);
    try {
      await waitFor(() => recWs.frames() >= 1, 15000, 'recorder mapped first frame');
      recWs.ws.send(JSON.stringify({ type: 'hotspot', id: navHotspot.id }));
      await waitFor(() => recWs.frames() >= 2, 10000, 'hotspot switched mapped screen');
      const recSessData = await (await fetch(`${base}/api/sessions/${recSession.session.id}`)).json();
      assert.ok(
        recSessData.session.screensReached.includes('mapped:New Invoice'),
        'hotspot should switch to the New Invoice screen'
      );
      recWs.ws.send(JSON.stringify({ type: 'end' }));
      await new Promise((r) => setTimeout(r, 400));
    } finally {
      try {
        recWs.ws.close();
      } catch {
        /* ignore */
      }
    }
    assert.equal((await fetch(`${base}/api/flows/${recFlow.id}`, { method: 'DELETE' })).status, 200);

    // Cleanup the extra demos and key.
    assert.equal((await fetch(`${base}/api/flows/${v1Demo.id}`, { method: 'DELETE' })).status, 200);
    assert.equal((await fetch(`${base}/api/flows/${mappedFlow.id}`, { method: 'DELETE' })).status, 200);
    assert.equal((await fetch(`${base}/api/keys/${keyData.key.id}`, { method: 'DELETE' })).status, 200);
  } catch (err) {
    if (stderr) console.error('server stderr:\n' + stderr);
    throw err;
  } finally {
    child.kill('SIGTERM');
    await Promise.race([once(child, 'exit'), new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('Local open-source TTS: Kokoro English and Piper Serbian', { timeout: 120000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run `pnpm build` first');
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opendemo-tts-'));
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
      CHROMIUM_PATH: chromium,
      LLM_API_KEY: '',
      LEAD_WEBHOOK_URL: '',
      TTS_ENABLED: 'auto',
      LOG_LEVEL: 'error',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => {
    stderr += d.toString();
  });
  try {
    const health = await waitHealth(base);
    if (!health.tts?.enabled) {
      t.skip('Local TTS voices not installed — run scripts/setup-tts.sh');
      return;
    }
    const langs = health.tts.languages || [];
    if (langs.includes('en')) {
      const res = await fetch(`${base}/api/tts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'Hello! This is a test of the local English voice.', language: 'en' }),
      });
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type') || '', /audio\/wav/);
      assert.equal(res.headers.get('x-tts-engine'), 'kokoro');
      assert.equal(res.headers.get('x-tts-voice'), 'af_heart');
      const wav = Buffer.from(await res.arrayBuffer());
      assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
      assert.ok(wav.length > 5000, 'expected audible English WAV bytes');
      const duration = Number(res.headers.get('x-tts-duration'));
      assert.ok(duration > 1 && duration < 15, `unexpected English audio duration: ${duration}`);
      const url = res.headers.get('x-tts-url') || '';
      assert.match(url, /^\/audio\/[a-f0-9]{16,64}\.wav$/);
      const audioRes = await fetch(`${base}${url}`);
      assert.equal(audioRes.status, 200);
      assert.match(audioRes.headers.get('content-type') || '', /audio\/wav/);

      // Local Whisper STT endpoint (optional: only when whisper-server is running).
      const healthWithStt = await waitHealth(base);
      if (healthWithStt.stt?.enabled) {
        const sttRes = await fetch(`${base}/api/stt`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            audio: Buffer.from(await (await fetch(`${base}${url}`)).arrayBuffer()).toString('base64'),
            mime: 'audio/wav',
            language: 'en',
          }),
        });
        assert.equal(sttRes.status, 200);
        const sttData = await sttRes.json();
        assert.equal(sttData.ok, true);
        assert.match(sttData.text.toLowerCase(), /english|voice|hello/);
      }

      // Product video/ad export: 16:9 + 9:16 MP4 with Kokoro voiceover and SRT captions.
      const vidFlowRes = await fetch(`${base}/api/flows`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Video test',
          product: 'Acme Invoicing for small teams',
          targetUrl: `${base}/demo-app/`,
          language: 'en',
          ctaLabel: 'See it live',
          ctaUrl: 'https://example.com/demo',
          brandColor: '#22aa88',
          brandAccent: '#4444ff',
          brandTagline: 'Test tagline',
          videoTemplate: 'bold',
          videoMusic: 'soft',
          steps: [{ say: 'Create invoices in seconds.' }, { say: 'See who still owes you.' }],
        }),
      });
      assert.equal(vidFlowRes.status, 201);
      const vidFlow = (await vidFlowRes.json()).flow;
      assert.equal(vidFlow.videoMusic, 'soft');
      const startVid = await fetch(`${base}/api/flows/${vidFlow.id}/video`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ formats: ['16:9', '9:16'], music: 'soft' }),
      });
      assert.equal(startVid.status, 202);
      let vidJob = (await startVid.json()).job;
      const vidDeadline = Date.now() + 90000;
      while (Date.now() < vidDeadline && vidJob.status !== 'ready' && vidJob.status !== 'failed') {
        await new Promise((r) => setTimeout(r, 500));
        const jobRes = await fetch(`${base}/api/video-jobs/${vidJob.id}`);
        vidJob = (await jobRes.json()).job;
      }
      assert.equal(vidJob.status, 'ready', vidJob.error || 'video export did not finish');
      assert.equal(vidJob.music, 'soft');
      assert.equal(vidJob.outputs.length, 2);
      const wide = vidJob.outputs.find((o) => o.format === '16:9');
      const tall = vidJob.outputs.find((o) => o.format === '9:16');
      assert.ok(wide && tall, 'expected both video formats');
      assert.equal(wide.width, 1280);
      assert.equal(tall.height, 1280);
      const vidRes = await fetch(`${base}${wide.url}`);
      assert.equal(vidRes.status, 200);
      assert.match(vidRes.headers.get('content-type') || '', /video\/mp4/);
      assert.ok((await vidRes.arrayBuffer()).byteLength > 5000, 'expected MP4 bytes');
      const srtRes = await fetch(`${base}${vidJob.captionsUrl}`);
      assert.equal(srtRes.status, 200);
      assert.match(await srtRes.text(), /Create invoices in seconds/);
      assert.equal((await fetch(`${base}/api/flows/${vidFlow.id}`, { method: 'DELETE' })).status, 200);
    }
    if (langs.includes('sr')) {
      const res = await fetch(`${base}/api/tts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'Zdravo, ovo je proba srpskog glasa.', language: 'sr' }),
      });
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type') || '', /audio\/wav/);
      assert.equal(res.headers.get('x-tts-engine'), 'piper');
      const wav = Buffer.from(await res.arrayBuffer());
      assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
      assert.ok(wav.length > 2000, 'expected audible Serbian WAV bytes');
      assert.ok(Number(res.headers.get('x-tts-duration')) > 0.5);
    }
    const bad = await fetch(`${base}/api/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Hello', language: 'xx' }),
    });
    assert.equal(bad.status, 404);
  } catch (err) {
    if (stderr) console.error('tts server stderr:\n' + stderr);
    throw err;
  } finally {
    child.kill('SIGTERM');
    await Promise.race([once(child, 'exit'), new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
