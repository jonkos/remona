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
const TINY_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII=';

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

function mcpClient(base, key) {
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` };
  return async function rpc(method, params) {
    const res = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, ...(params ? { params } : {}) }),
    });
    assert.equal(res.status, 200, `MCP HTTP ${res.status}`);
    return res.json();
  };
}

function toolCaller(rpc) {
  return async function call(name, args) {
    const payload = await rpc('tools/call', { name, arguments: args || {} });
    assert.equal(payload.result?.isError, false, payload.result?.content?.[0]?.text || JSON.stringify(payload));
    return JSON.parse(payload.result.content[0].text);
  };
}

function createDemo(base, extra = {}) {
  return fetch(`${base}/api/flows`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'MCP Agent Demo',
      slug: 'mcp-agent-demo',
      product: 'Acme Invoicing',
      goal: 'Show how a team sends its first invoice.',
      targetUrl: `${base}/demo-app/`,
      mode: 'mapped',
      opening: 'Welcome to Acme.',
      knowledge:
        'Acme invoices cost 10 euros per month. Acme sends payment reminders automatically and supports CSV export.',
      steps: [
        { say: 'Start at the dashboard.', action: 'click', matchText: 'Dashboard' },
        { say: 'Open a new invoice.', action: 'click', matchText: 'New Invoice' },
        { say: 'Send it to the customer.', action: 'done' },
      ],
      screens: [
        {
          id: 's1',
          title: 'Dashboard',
          caption: 'Your invoice overview',
          image: TINY_PNG,
          hotspots: [{ id: 'h1', label: 'New Invoice', x: 0.1, y: 0.1, w: 0.2, h: 0.1, target: 's2' }],
        },
        { id: 's2', title: 'New Invoice', caption: 'Create an invoice', image: TINY_PNG, hotspots: [] },
      ],
      sandbox: { starters: ['What does it cost?', 'Show me the dashboard'] },
      ctaLabel: 'Start a free trial',
      ctaUrl: 'https://example.com/trial',
      ...extra,
    }),
  }).then(async (res) => {
    assert.equal(res.status, 201, await res.clone().text().catch(() => ''));
    return (await res.json()).flow;
  });
}

test('MCP demo agent: text conversation, lead capture, end and embed as interactive app', { timeout: 60000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-mcp-agent-'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const key = 'test-mcp-agent-key';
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
      REMONA_API_KEY: key,
      RATE_LIMIT_ENABLED: 'off',
      LOG_LEVEL: 'error',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  try {
    await waitHealth(base);
    await createDemo(base, { agentMode: 'scripted' });
    const rpc = mcpClient(base, key);
    const call = toolCaller(rpc);

    const init = await rpc('initialize', { protocolVersion: '2025-06-18' });
    assert.equal(init.result.serverInfo.name, 'remona');
    assert.equal(init.result.capabilities.resources !== undefined, true);
    assert.deepEqual(init.result.capabilities.extensions['io.modelcontextprotocol/ui'].mimeTypes, ['text/html;profile=mcp-app']);

    const tools = (await rpc('tools/list')).result.tools;
    for (const name of [
      'start_demo_conversation',
      'send_demo_message',
      'get_demo_conversation',
      'end_demo_conversation',
      'embed_demo',
    ]) {
      assert.ok(tools.some((tool) => tool.name === name), `missing tool ${name}`);
    }
    const embedTool = tools.find((tool) => tool.name === 'embed_demo');
    assert.equal(embedTool._meta.ui.resourceUri, 'ui://remona/demo-app');

    const resources = (await rpc('resources/list')).result.resources;
    const appResource = resources.find((resource) => resource.uri === 'ui://remona/demo-app');
    assert.ok(appResource, 'UI resource is listed');
    assert.equal(appResource.mimeType, 'text/html;profile=mcp-app');
    assert.deepEqual(appResource._meta.ui.csp.frameDomains, [base]);
    const read = (await rpc('resources/read', { uri: 'ui://remona/demo-app' })).result.contents[0];
    assert.equal(read.mimeType, 'text/html;profile=mcp-app');
    assert.match(read.text, /ui\/notifications\/tool-result/);
    assert.match(read.text, /ui\/initialize/);
    assert.deepEqual(read._meta.ui.csp.frameDomains, [base]);
    assert.equal((await rpc('resources/read', { uri: 'ui://remona/nope' })).error.code, -32602);

    const embed = await call('embed_demo', { demo: 'mcp-agent-demo' });
    assert.equal(embed.demo_url, `${base}/d/mcp-agent-demo`);
    assert.match(embed.embed.script, /embed\.js/);
    assert.match(embed.embed.script, /data-demo="mcp-agent-demo"/);
    assert.match(embed.embed.inline, /data-mount="#demo"/);
    assert.match(embed.embed.iframe, /^<iframe /);
    assert.equal(embed.embed.sdk, `${base}/sdk/remona.js`);
    assert.equal(embed.mcp_app.uri, 'ui://remona/demo-app');
    assert.ok(embed.channels.website);

    const started = await call('start_demo_conversation', {
      demo: 'mcp-agent-demo',
      visitor: { name: 'Ana', email: 'ana@example.com', company: 'Acme' },
      source: { utm_source: 'assistant' },
      language: 'en',
    });
    assert.match(started.conversation_id, /^[0-9a-f-]{36}$/);
    assert.match(started.opening, /Hi Ana/);
    assert.match(started.opening, /Acme/);
    assert.equal(started.demo.slug, 'mcp-agent-demo');
    assert.equal(started.demo.url, `${base}/d/mcp-agent-demo`);
    assert.equal(started.demo.mode, 'mapped');
    assert.equal(started.step.index, 0);
    assert.equal(started.step.total, 3);
    assert.equal(started.script.length, 3);
    assert.equal(started.screen.title, 'Dashboard');
    assert.equal(started.screen.total, 2);
    assert.equal(started.progress, 0);
    assert.ok(started.starters.includes('What does it cost?'));
    assert.match(started.embed, /embed\.js/);
    assert.equal(started.share_url, `${base}/d/mcp-agent-demo`);
    const conversation = started.conversation_id;

    const answer = await call('send_demo_message', { conversation, message: 'What does it cost?' });
    assert.match(answer.reply, /10 euros/);
    assert.equal(answer.step.index, 0);
    assert.equal(answer.used_llm, false);
    assert.equal(answer.action, undefined);
    assert.ok(answer.suggestions.includes('Continue the tour'));

    const first = await call('send_demo_message', { conversation, message: 'Continue' });
    assert.match(first.reply, /dashboard/i);
    assert.equal(first.action.type, 'click');
    assert.equal(first.action.matchText, 'Dashboard');
    assert.equal(first.step.index, 1);
    assert.equal(first.step.completed, false);
    assert.equal(first.screen.title, 'Dashboard');

    const second = await call('send_demo_message', { conversation, message: 'Next' });
    assert.match(second.reply, /new invoice/i);
    assert.equal(second.action.type, 'click');
    assert.equal(second.action.matchText, 'New Invoice');
    assert.equal(second.step.index, 2);
    assert.equal(second.screen.title, 'New Invoice');

    const third = await call('send_demo_message', {
      conversation,
      message: 'Finish the tour',
      email: 'buyer@example.com',
      name: 'Buyer',
      company: 'Buyer Co',
    });
    assert.match(third.reply, /customer/i);
    assert.equal(third.action.type, 'done');
    assert.equal(third.step.index, 3);
    assert.equal(third.step.completed, true);
    assert.equal(third.progress, 100);
    assert.equal(third.lead.email, 'buyer@example.com');
    assert.equal(third.lead.name, 'Buyer');
    assert.equal(third.visitor.email, 'buyer@example.com');
    assert.ok(third.transcript.length >= 8);

    const state = await call('get_demo_conversation', { conversation });
    assert.equal(state.status, 'active');
    assert.equal(state.step.completed, true);
    assert.equal(state.lead.email, 'buyer@example.com');
    assert.match(state.cta.label, /free trial/);

    const storedSession = await call('get_session', { session: conversation });
    assert.equal(storedSession.session.status, 'active');
    assert.equal(storedSession.session.conversation.length, third.transcript.length);
    assert.equal(storedSession.session.visitor_email, 'buyer@example.com');

    const ended = await call('end_demo_conversation', { conversation, rating: 5 });
    assert.equal(ended.status, 'ended');
    assert.equal(ended.step.completed, true);
    assert.ok(ended.summary, 'summary is generated on end');
    assert.ok(ended.recap, 'recap is generated on end');
    const finalSession = await call('get_session', { session: conversation });
    assert.equal(finalSession.session.status, 'ended');
    assert.equal(finalSession.session.rating, 5);
    assert.equal(finalSession.session.completed, true);
    assert.equal(finalSession.session.visitor_email, 'buyer@example.com');
    assert.ok(finalSession.session.summary);

    const afterEnd = await rpc('tools/call', { name: 'send_demo_message', arguments: { conversation, message: 'Hello?' } });
    assert.equal(afterEnd.result.isError, true);
    assert.match(afterEnd.result.content[0].text, /ended/);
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

test('MCP demo agent: LLM answers questions and advances the scripted tour', { timeout: 60000 }, async (t) => {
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
      const payload = /price|cost/i.test(user)
        ? { say: 'The Pro plan is 49 dollars per month.', advance: false }
        : { say: 'Opening the dashboard now.', advance: true, action: { type: 'click', matchText: 'Dashboard' } };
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
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-mcp-agent-llm-'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const key = 'test-mcp-agent-llm-key';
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
      REMONA_API_KEY: key,
      RATE_LIMIT_ENABLED: 'off',
      LOG_LEVEL: 'error',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  try {
    await waitHealth(base);
    await createDemo(base, {
      agentMode: 'llm',
      knowledge: 'Acme Pro costs 49 dollars per month. Acme Pro includes unlimited invoices.',
    });
    const rpc = mcpClient(base, key);
    const call = toolCaller(rpc);
    const started = await call('start_demo_conversation', { demo: 'mcp-agent-demo', language: 'en' });
    assert.match(started.opening, /Welcome to Acme/);

    const answer = await call('send_demo_message', { conversation: started.conversation_id, message: 'What is the price?' });
    assert.equal(answer.used_llm, true);
    assert.equal(answer.reply, 'The Pro plan is 49 dollars per month.');
    assert.equal(answer.step.index, 0);
    assert.equal(answer.action, undefined);
    assert.ok(answer.transcript.some((entry) => entry.role === 'assistant' && /49 dollars/.test(entry.text)));

    const systemPrompt = String(requests[0]?.messages?.[0]?.content || '');
    assert.match(systemPrompt, /Approved knowledge/);
    assert.match(systemPrompt, /Acme Pro costs 49 dollars per month/);
    assert.match(systemPrompt, /Demo script progress/);

    const advanced = await call('send_demo_message', { conversation: started.conversation_id, message: 'Walk me through it' });
    assert.equal(advanced.used_llm, true);
    assert.equal(advanced.reply, 'Opening the dashboard now.');
    assert.equal(advanced.action.type, 'click');
    assert.equal(advanced.action.matchText, 'Dashboard');
    assert.equal(advanced.step.index, 1);
    assert.equal(advanced.screen.title, 'Dashboard');

    // The same tools are advertised on the human OAuth dashboard connector.
    const manifest = await (await fetch(`${base}/.well-known/mcp-tools.json`)).json();
    assert.ok(manifest.tools.some((tool) => tool.name === 'send_demo_message'));
    assert.ok(manifest.dashboard_tools.some((tool) => tool.name === 'start_demo_conversation'));
    assert.equal(manifest.ui.extension, 'io.modelcontextprotocol/ui');
    assert.equal(manifest.resources[0].uri, 'ui://remona/demo-app');
    assert.equal((await call('get_demo_conversation', { conversation: started.conversation_id })).step.index, 1);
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
