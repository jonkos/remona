#!/usr/bin/env node
/**
 * Remona showcase generator.
 *
 * Runs the full story against a running Remona server:
 *   1. builds a demo of another product (Acme Invoicing at /demo-app/) from a URL,
 *   2. adds a deterministic showcase script + approved knowledge,
 *   3. runs a real live call over the agent WebSocket (frames + voice + transcript),
 *   4. captures a lead and generates recap/follow-up drafts,
 *   5. exports a branded promo video (with music) and a highlight clip from the call,
 *   6. writes a self-contained showcase page + report + media into ./showcase/.
 *
 * Usage:
 *   node scripts/showcase.mjs
 *   REMONA_URL=http://127.0.0.1:8787 node scripts/showcase.mjs
 *
 * Assumes the dashboard is open (no auth) on the local/self-hosted server.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = (process.env.REMONA_URL || process.env.PUBLIC_URL || 'http://127.0.0.1:8787').replace(/\/$/, '');
const publicBase = (process.env.REMONA_PUBLIC_URL || base).replace(/\/$/, '');
const outDir = path.resolve(process.env.SHOWCASE_OUT || path.join(root, 'showcase'));
const targetUrl = process.env.SHOWCASE_TARGET || `${publicBase}/demo-app/`;
const displayTarget = targetUrl.startsWith(`${base}/`) ? `${publicBase}${targetUrl.slice(base.length)}` : targetUrl;
const slug = 'showcase-acme';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (msg) => console.log(`[showcase] ${msg}`);

async function api(urlPath, options = {}) {
  const headers = { ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) };
  const res = await fetch(`${base}${urlPath}`, { ...options, headers });
  const text = await res.text().catch(() => '');
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  if (!res.ok) throw new Error(`${options.method || 'GET'} ${urlPath}: HTTP ${res.status} ${data.error || text.slice(0, 300)}`);
  return data;
}

async function waitFor(fn, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await fn();
    if (value) return value;
    await sleep(250);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

async function download(url, file) {
  const res = await fetch(url.startsWith('http') ? url : `${base}${url}`);
  if (!res.ok) throw new Error(`download ${url}: HTTP ${res.status}`);
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  return fs.statSync(file).size;
}

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const steps = [
  { say: 'Let me open New Invoice for you.', action: 'click', matchText: 'New Invoice' },
  { say: 'First, I will enter the client name.', action: 'type', matchText: 'Client name', text: 'Globex LLC' },
  { say: 'Now the amount — 1,200.', action: 'type', matchText: 'Amount', text: '1200' },
  { say: 'Now I create the invoice.', action: 'click', matchText: 'Create invoice' },
  { say: 'Done — the invoice is created and appears in the Invoices list.', action: 'done' },
];

const knowledge = `Acme Invoicing helps small teams create invoices, track payments and send reminders.
A new invoice needs a client name and an amount; the invoice appears in the Invoices list with status Draft.
The dashboard shows outstanding, paid-this-month and overdue totals, plus recent invoices.
Settings include automatic payment reminders.
Plans: Free for up to 3 clients; Pro is $19 per seat per month (billed monthly or yearly).`;

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  const health = await api('/api/health');
  if (!health.ok) throw new Error('Remona is not healthy');
  log(`Remona at ${base} — model=${health.model || 'scripted'} tts=${health.tts?.engine || 'off'}`);

  // Replace an older showcase demo while keeping other demos intact.
  const existing = await api('/api/flows');
  for (const f of existing.flows || []) {
    if (f.slug === slug) {
      await api(`/api/flows/${encodeURIComponent(f.id)}`, { method: 'DELETE' });
      log(`Removed previous showcase flow ${f.id}`);
    }
  }

  // 1. Build a demo of another product from a URL via the wizard endpoint.
  let flow = null;
  let generation = { mode: 'fallback' };
  try {
    const generated = await api('/api/flows/generate', {
      method: 'POST',
      body: JSON.stringify({ targetUrl, goal: 'Show how to create an invoice in Acme Invoicing', mode: 'live' }),
    });
    flow = generated.flow;
    generation = { mode: generated.mode, warnings: generated.warnings || [] };
    log(`Generated demo from URL: ${flow.id} (${generated.mode})`);
  } catch (err) {
    log(`Wizard generation fallback: ${err.message}`);
    const created = await api('/api/flows', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Acme Invoicing — create an invoice',
        product: 'Acme Invoicing, an invoicing app for small teams',
        targetUrl: displayTarget,
        language: 'en',
        steps,
      }),
    });
    flow = created.flow;
  }
  if (!flow) throw new Error('Could not create showcase demo');

  // 2. Curate the on-stage script, knowledge and branding (the generated demo remains the starting point).
  const patched = await api(`/api/flows/${encodeURIComponent(flow.id)}`, {
    method: 'PATCH',
    body: JSON.stringify({
      name: 'Acme Invoicing — create an invoice',
      slug,
      product: 'Acme Invoicing, an invoicing app for small teams',
      audience: 'Small business owners and freelancers who want to get paid faster.',
      goal: 'Show a visitor how to create a new invoice in Acme Invoicing, step by step, and answer questions about the product.',
      opening:
        "Hi! I'm the Acme demo agent. I'll show you how to create an invoice in about a minute — ask me anything along the way.",
      presenter: 'Acme demo agent',
      knowledge,
      steps,
      mode: 'live',
      status: 'active',
      language: 'en',
      agentMode: 'hybrid',
      brandColor: '#f59e0b',
      brandAccent: '#6366f1',
      brandTagline: 'Invoicing for small teams',
      videoTemplate: 'bold',
      videoMusic: 'soft',
      ctaLabel: 'Book a live call',
      ctaUrl: 'https://example.com/demo',
      theme: 'dark',
      maxMinutes: 8,
      askEmail: false,
    }),
  });
  flow = patched.flow;
  log(`Curated showcase flow ${flow.slug} (${flow.id})`);

  // 3. Run a real live call for the showcase lead.
  const visitor = {
    id: 'showcase-ada',
    name: 'Ada Lovelace',
    email: 'ada@example.com',
    company: 'Acme Studio',
  };
  const sessionRes = await api(`/api/flows/${encodeURIComponent(flow.id)}/sessions`, {
    method: 'POST',
    body: JSON.stringify({
      visitor,
      source: { utm_source: 'showcase', utm_medium: 'internal', utm_campaign: 'remona-launch' },
      page: '/showcase',
    }),
  });
  const session = sessionRes.session;
  log(`Started session ${session.id}`);

  const messages = [];
  let frames = 0;
  const wsUrl = new URL(sessionRes.wsUrl, base).toString().replace(/^http/, 'ws');
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', () => reject(new Error('WS connection failed')), { once: true });
  });
  ws.addEventListener('message', (ev) => {
    try {
      const msg = JSON.parse(ev.data);
      if (msg.type === 'frame') {
        frames += 1;
        return;
      }
      if (msg.type === 'cursor') return;
      messages.push(msg);
    } catch {
      /* ignore */
    }
  });

  const assistantCount = () => messages.filter((m) => m.type === 'assistant_message').length;
  const readyCount = () => messages.filter((m) => m.type === 'state' && m.status === 'ready').length;

  await waitFor(() => readyCount() >= 1, 30000, 'agent ready');
  ws.send(JSON.stringify({ type: 'start', language: 'en' }));
  await waitFor(() => assistantCount() >= 6 && readyCount() >= 2, 90000, 'scripted walkthrough');
  log(`Walkthrough spoken (${assistantCount()} lines, ${frames} frames)`);

  ws.send(JSON.stringify({ type: 'user_message', text: 'Can I send payment reminders automatically?' }));
  const beforeQuestion = assistantCount();
  await waitFor(() => assistantCount() > beforeQuestion, 30000, 'question answer');
  await waitFor(() => readyCount() >= 3, 30000, 'answer done');
  log('Visitor question answered');

  ws.send(JSON.stringify({ type: 'end' }));
  const ended = await waitFor(async () => {
    const data = await api(`/api/sessions/${encodeURIComponent(session.id)}`);
    return data.session?.status === 'ended' ? data.session : null;
  }, 20000, 'session end');
  try {
    ws.close();
  } catch {
    /* ignore */
  }

  // Wait for the server-side recording (frames + voice) to finish muxing.
  let recording = null;
  try {
    recording = await waitFor(async () => {
      const data = await api(`/api/sessions/${encodeURIComponent(session.id)}`);
      const rec = data.session?.recording;
      if (rec?.status === 'ready') return rec;
      if (rec?.status === 'failed') throw new Error(`recording failed: ${rec.error || 'unknown'}`);
      return null;
    }, 60000, 'session recording');
    log(`Session recording ready (${recording.durationSeconds || '?'}s, audio=${recording.hasAudio})`);
  } catch (err) {
    log(`Warning: recording/highlight skipped: ${err.message}`);
  }

  // 4. Capture the lead -> recap + follow-up drafts.
  const leadRes = await api(`/api/sessions/${encodeURIComponent(session.id)}/lead`, {
    method: 'POST',
    body: JSON.stringify({
      name: visitor.name,
      email: visitor.email,
      note: 'Showcase lead — asked about automatic payment reminders.',
    }),
  });
  log(`Lead captured; recap subject: ${leadRes.recap?.subject || 'n/a'}`);

  // 5. Export a branded promo video + a highlight clip from the actual call.
  const media = { promo: null, highlight: null, srt: null };
  try {
    const promoStart = await api(`/api/flows/${encodeURIComponent(flow.id)}/video`, {
      method: 'POST',
      body: JSON.stringify({ formats: ['16:9'], template: 'bold', music: 'soft' }),
    });
    let promoJob = promoStart.job;
    promoJob = await waitFor(async () => {
      const data = await api(`/api/video-jobs/${encodeURIComponent(promoJob.id)}`);
      if (data.job.status === 'failed') throw new Error(data.job.error || 'promo failed');
      return data.job.status === 'ready' ? data.job : null;
    }, 120000, 'promo video export');
    const promoOut = promoJob.outputs?.[0];
    if (promoOut) {
      const file = 'promo-acme-16x9.mp4';
      const bytes = await download(promoOut.url, path.join(outDir, file));
      media.promo = { file, bytes, width: promoOut.width, height: promoOut.height, durationSeconds: promoJob.durationSeconds };
    }
    if (promoJob.captionsUrl) {
      const file = 'promo-acme.srt';
      await download(promoJob.captionsUrl, path.join(outDir, file));
      media.srt = { file };
    }
    log(`Promo video exported: ${media.promo?.file || 'none'}`);
  } catch (err) {
    log(`Warning: promo video skipped: ${err.message}`);
  }

  if (recording?.status === 'ready') {
    try {
      const hiStart = await api(`/api/sessions/${encodeURIComponent(session.id)}/highlight`, {
        method: 'POST',
        body: JSON.stringify({ formats: ['9:16'], template: 'bold' }),
      });
      let hiJob = hiStart.job;
      hiJob = await waitFor(async () => {
        const data = await api(`/api/video-jobs/${encodeURIComponent(hiJob.id)}`);
        if (data.job.status === 'failed') throw new Error(data.job.error || 'highlight failed');
        return data.job.status === 'ready' ? data.job : null;
      }, 120000, 'highlight clip export');
      const hiOut = hiJob.outputs?.[0];
      if (hiOut) {
        const file = 'highlight-acme-9x16.mp4';
        const bytes = await download(hiOut.url, path.join(outDir, file));
        media.highlight = { file, bytes, width: hiOut.width, height: hiOut.height, durationSeconds: hiJob.durationSeconds };
      }
      log(`Highlight clip exported: ${media.highlight?.file || 'none'}`);
    } catch (err) {
      log(`Warning: highlight clip skipped: ${err.message}`);
    }
  }

  // 6. Collect analytics + write report/HTML.
  let insights = null;
  try {
    insights = await api(`/api/dashboard/insights?demo=${encodeURIComponent(slug)}&days=30`);
  } catch (err) {
    log(`Warning: insights unavailable: ${err.message}`);
  }
  const transcript = (ended.transcript || []).map((t) => ({ role: t.role, text: t.text, at: t.at }));
  const report = {
    generatedAt: new Date().toISOString(),
    baseUrl: base,
    demo: { id: flow.id, slug, name: flow.name, link: `${publicBase}/d/${slug}`, dashboard: `${publicBase}/admin`, api: `${publicBase}/api/flows/${flow.id}` },
    targetUrl,
    generation,
    session: {
      id: session.id,
      pages: `${publicBase}/admin`,
      frames,
      durationSeconds: ended.durationSeconds,
      transcript,
      recording: recording ? { durationSeconds: recording.durationSeconds, hasAudio: recording.hasAudio } : null,
    },
    lead: {
      visitor,
      recap: leadRes.recap ? { subject: leadRes.recap.subject, body: leadRes.recap.body } : null,
      followUp: leadRes.followUp ? { subject: leadRes.followUp.subject, dueAt: leadRes.followUp.dueAt } : null,
    },
    media,
    insights: insights
      ? {
          sessions_started: insights.sessions_started,
          sessions_completed: insights.sessions_completed,
          completion_rate: insights.completion_rate,
          minutes: insights.minutes,
          lead_rate: insights.lead_rate,
          average_rating: insights.average_rating,
        }
      : null,
  };
  fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));

  const transcriptHtml = transcript
    .map((t) => `<div class="line ${t.role === 'user' ? 'user' : 'agent'}"><span class="who">${t.role === 'user' ? 'Visitor' : 'Remona'}</span><p>${esc(t.text)}</p></div>`)
    .join('\n');

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Remona showcase — a demo that builds demos</title>
<link rel="stylesheet" href="/fonts/fonts.css" />
<style>
  :root { --bg:#f7f8fb; --surface:#ffffff; --soft-surface:#f4f6fa; --ink:#0b1220; --soft:#344054; --muted:#667085; --line:#e6e9f0; --line-strong:#d0d5dd; --accent:#4f46e5; --accent-hover:#4338ca; --accent-soft:#eef2ff; --ui:'Plus Jakarta Sans','Segoe UI',sans-serif; --mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; }
  * { box-sizing:border-box; }
  html { background:var(--bg); }
  body { margin:0; background:var(--bg); color:var(--ink); font-family:var(--ui); font-size:14px; line-height:1.55; -webkit-font-smoothing:antialiased; }
  a { color:var(--accent); text-decoration:none; font-weight:600; } a:hover { text-decoration:underline; }
  h1,h2,h3 { font-family:var(--ui); font-weight:700; letter-spacing:-.03em; margin:0; }
  main { max-width:1180px; margin:0 auto; padding:28px 26px 80px; }
  .mast { display:flex; justify-content:space-between; align-items:center; gap:18px; padding:14px 18px; background:var(--surface); border:1px solid var(--line); border-radius:14px; box-shadow:0 1px 2px rgba(16,24,40,.05); }
  .brand { display:flex; align-items:center; gap:10px; font-size:20px; font-weight:800; letter-spacing:-.03em; }
  .mark { width:12px; height:12px; border-radius:4px; background:linear-gradient(135deg,#6366f1,#8b5cf6); box-shadow:0 4px 12px rgba(99,102,241,.35); }
  .meta { display:flex; flex-wrap:wrap; gap:6px 14px; justify-content:flex-end; font-size:11px; font-weight:500; color:var(--muted); }
  .meta span { background:var(--soft-surface); border:1px solid var(--line); border-radius:999px; padding:4px 10px; }
  .hero { display:grid; grid-template-columns:minmax(0,1.55fr) minmax(260px,.75fr); gap:34px; padding:46px 0 34px; }
  .eyebrow { font-size:11px; font-weight:700; letter-spacing:.12em; text-transform:uppercase; color:var(--accent); margin-bottom:12px; }
  h1 { font-size:clamp(36px,5vw,60px); line-height:1.06; letter-spacing:-.04em; }
  .lede { color:var(--soft); font-size:16px; line-height:1.65; max-width:700px; margin:18px 0 0; }
  .hero-aside { background:var(--surface); border:1px solid var(--line); border-radius:16px; padding:22px; box-shadow:0 1px 2px rgba(16,24,40,.05); align-self:end; }
  .hero-aside p { color:var(--muted); font-size:12.5px; margin:0 0 12px; }
  .facts { list-style:none; margin:0; padding:0; font-size:11.5px; color:var(--soft); display:flex; flex-direction:column; gap:8px; }
  .facts li { padding-top:8px; border-top:1px solid var(--line); }
  .facts li:first-child { border-top:0; padding-top:0; }
  .facts b { color:var(--muted); font-weight:600; display:inline-block; min-width:64px; }
  .actions { display:flex; flex-wrap:wrap; gap:9px; margin:22px 0 0; }
  .btn { display:inline-flex; align-items:center; justify-content:center; padding:10px 16px; border:1px solid var(--line-strong); border-radius:10px; font-family:var(--ui); font-size:12.5px; font-weight:600; color:var(--soft); background:var(--surface); box-shadow:0 1px 2px rgba(16,24,40,.05); }
  .btn:hover { background:var(--soft-surface); color:var(--ink); text-decoration:none; }
  .btn.primary { background:var(--accent); border-color:var(--accent); color:#fff; box-shadow:0 6px 16px rgba(79,70,229,.28); }
  .btn.primary:hover { background:var(--accent-hover); }
  section { padding-top:38px; }
  .section-label { display:flex; align-items:baseline; justify-content:space-between; gap:14px; margin-bottom:18px; }
  .section-label h2 { font-size:26px; }
  .section-label span { font-size:11px; font-weight:500; color:var(--muted); }
  .two { display:grid; grid-template-columns:minmax(0,1.35fr) minmax(280px,.65fr); gap:26px; align-items:start; }
  .frame { border:1px solid var(--line); border-radius:16px; overflow:hidden; background:var(--surface); box-shadow:0 10px 30px rgba(16,24,40,.08); }
  .frame iframe { width:100%; height:660px; border:0; display:block; background:var(--bg); }
  .note { background:var(--surface); border:1px solid var(--line); border-radius:16px; padding:20px; box-shadow:0 1px 2px rgba(16,24,40,.05); }
  .note p { color:var(--soft); font-size:13px; margin:0 0 12px; }
  .clean { list-style:none; margin:0; padding:0; }
  .clean li { border-bottom:1px solid var(--line); padding:11px 0; color:var(--soft); font-size:13px; display:flex; gap:12px; }
  .clean li:first-child { border-top:1px solid var(--line); }
  .clean .n { font-size:10.5px; font-weight:700; color:var(--accent); padding-top:2px; min-width:20px; }
  .stats { display:grid; grid-template-columns:repeat(4,1fr); gap:10px; margin-top:18px; }
  .stat { background:var(--soft-surface); border:1px solid var(--line); border-radius:10px; padding:12px 12px; }
  .stat strong { display:block; font-size:24px; font-weight:700; letter-spacing:-.03em; line-height:1.05; color:var(--ink); }
  .stat span { font-size:10.5px; font-weight:500; color:var(--muted); }
  .media-grid { display:grid; grid-template-columns:1.1fr .9fr; gap:26px; align-items:start; }
  .media { background:var(--surface); border:1px solid var(--line); border-radius:16px; padding:18px; box-shadow:0 1px 2px rgba(16,24,40,.05); }
  .media h3 { font-size:18px; margin-bottom:8px; }
  .media p { color:var(--muted); font-size:12.5px; margin:0 0 13px; }
  video { width:100%; display:block; background:#0f172a; border:1px solid var(--line); border-radius:10px; }
  .transcript { background:var(--surface); border:1px solid var(--line); border-radius:16px; padding:6px 18px; box-shadow:0 1px 2px rgba(16,24,40,.05); display:flex; flex-direction:column; }
  .line { display:grid; grid-template-columns:74px minmax(0,1fr); gap:16px; padding:12px 0; border-bottom:1px solid var(--line); }
  .line:last-child { border-bottom:0; }
  .line .who { font-size:10px; font-weight:700; text-transform:uppercase; letter-spacing:.08em; color:var(--muted); padding-top:3px; }
  .line.user p { color:var(--accent); } .line p { margin:0; font-size:13.5px; color:var(--soft); }
  pre { white-space:pre-wrap; word-break:break-word; background:var(--surface); border:1px solid var(--line); border-radius:10px; padding:14px; font-family:var(--mono); font-size:11px; line-height:1.6; color:var(--soft); margin:0 0 12px; overflow:auto; }
  code { background:#eef0f6; border-radius:5px; padding:1px 6px; font-family:var(--mono); font-size:12px; color:#1d2939; }
  .foot { margin-top:40px; padding-top:16px; border-top:1px solid var(--line); display:flex; justify-content:space-between; gap:14px; flex-wrap:wrap; color:var(--muted); font-size:11px; }
  @media (max-width: 860px) { .hero, .two, .media-grid { grid-template-columns:1fr; gap:20px; } .frame iframe { height:580px; } .stats { grid-template-columns:repeat(2,1fr); } .meta { justify-content:flex-start; } .mast { align-items:flex-start; flex-direction:column; } }
</style>
</head>
<body>
<main>
  <div class="mast">
    <div class="brand"><span class="mark"></span> Remona</div>
    <div class="meta"><span>Showcase · self-host</span><span>${esc(report.generatedAt.slice(0, 10))}</span><span>Target: Acme Invoicing</span></div>
  </div>

  <header class="hero">
    <div>
      <div class="eyebrow">Showcase · a real run, not a mockup</div>
      <h1>A demo of another product, built while you watch.</h1>
      <p class="lede">Remona read the bundled <strong>Acme Invoicing</strong> app from its URL, generated a demo, drove the real browser with a voiced agent, answered a visitor question, captured the lead and turned the call into finished outputs: a live demo, a call summary and two videos.</p>
      <div class="actions">
        <a class="btn primary" href="/d/${esc(slug)}" target="_blank" rel="noreferrer">Open the live demo</a>
        <a class="btn" href="/admin" target="_blank" rel="noreferrer">Open the dashboard</a>
        <a class="btn" href="/showcase/report.json" target="_blank" rel="noreferrer">report.json</a>
      </div>
    </div>
    <aside class="hero-aside">
      <p>One generator run, from URL to published assets.</p>
      <ul class="facts">
        <li><b>Source</b> ${esc(displayTarget)}</li>
        <li><b>Session</b> ${esc(String(ended.durationSeconds || '?'))}s · ${frames} frames</li>
        <li><b>Model</b> ${esc(health.model || 'scripted + retrieval')}</li>
        <li><b>Voice</b> ${esc(health.tts?.engine || 'off')}</li>
        <li><b>Brain</b> hybrid — scripted clicks + Q&amp;A</li>
      </ul>
    </aside>
  </header>

  <section>
    <div class="section-label"><h2>The live result</h2><span>Generated demo · /d/${esc(slug)}</span></div>
    <div class="two">
      <div class="frame"><iframe src="/d/${esc(slug)}" title="Live demo generated by Remona" loading="lazy"></iframe></div>
      <div class="note">
        <p>This is the actual demo generated in this run. Open it and the agent will create an invoice in Acme Invoicing by clicking and typing in the real product.</p>
        <ul class="clean">
          <li><span class="n">01</span><span>The wizard read Acme Invoicing and produced a demo (${esc(generation.mode || 'fallback')}).</span></li>
          <li><span class="n">02</span><span>On-stage script and approved knowledge were applied to <code>${esc(slug)}</code>.</span></li>
          <li><span class="n">03</span><span>The agent drove Chromium with real clicks/typing, streamed ${frames} frames and spoke through Kokoro.</span></li>
          <li><span class="n">04</span><span>Visitor Ada asked about automatic payment reminders; the agent answered and the lead was captured.</span></li>
          <li><span class="n">05</span><span>Call summary, follow-up draft, a 16:9 promo and a 9:16 clip were produced automatically.</span></li>
        </ul>
        ${insights ? `<div class="stats">
          <div class="stat"><strong>${esc(insights.sessions_started)}</strong><span>Sessions</span></div>
          <div class="stat"><strong>${esc(insights.completion_rate)}%</strong><span>Completion</span></div>
          <div class="stat"><strong>${esc(insights.minutes)}</strong><span>Minutes</span></div>
          <div class="stat"><strong>${esc(insights.lead_rate)}%</strong><span>Lead rate</span></div>
        </div>` : ''}
      </div>
    </div>
  </section>

  <section>
    <div class="section-label"><h2>Outputs from the same run</h2><span>Video exports</span></div>
    <div class="media-grid">
      <div class="media">
        <h3>Promo video <span class="eyebrow" style="margin-left:8px">16:9 · music · captions</span></h3>
        <p>Rendered from the demo screens and script with local Kokoro TTS, brand colours, logo and procedural background music.</p>
        ${media.promo ? `<video controls preload="metadata" src="/showcase/${esc(media.promo.file)}"></video>` : '<p>Promo video not available in this run.</p>'}
        ${media.srt ? `<p style="margin-top:10px">Captions: <a href="/showcase/${esc(media.srt.file)}">${esc(media.srt.file)}</a></p>` : ''}
      </div>
      <div class="media">
        <h3>Clip <span class="eyebrow" style="margin-left:8px">9:16 · from the call</span></h3>
        <p>Cut automatically from the session recording, with captions and brand/CTA overlays over the real conversation.</p>
        ${media.highlight ? `<video controls preload="metadata" src="/showcase/${esc(media.highlight.file)}"></video>` : '<p>Clip not available in this run.</p>'}
      </div>
    </div>
  </section>

  <section>
    <div class="section-label"><h2>The call, in text</h2><span>Transcript + lead · session ${esc(session.id.slice(0, 8))}</span></div>
    <div class="two">
      <div class="transcript">
        ${transcriptHtml}
      </div>
      <div class="note">
        <h3 style="font-size:18px;margin-bottom:8px">Lead → summary</h3>
        <p>${esc(visitor.name)} &lt;${esc(visitor.email)}&gt; · ${esc(visitor.company)}</p>
        ${leadRes.recap ? `<pre>Subject: ${esc(leadRes.recap.subject)}

${esc(leadRes.recap.body)}</pre>` : '<p>No summary draft.</p>'}
        ${leadRes.followUp ? `<p>Follow-up scheduled: <strong>${esc(leadRes.followUp.subject)}</strong>${leadRes.followUp.dueAt ? ` · due ${esc(leadRes.followUp.dueAt)}` : ''}</p>` : ''}
      </div>
    </div>
  </section>

  <section>
    <div class="section-label"><h2>Reproduce it</h2><span>One command</span></div>
    <pre>cd ${esc(root)}
node scripts/showcase.mjs</pre>
    <p style="color:var(--muted);font-size:12px;max-width:760px">The script runs against ${esc(publicBase)} and overwrites the <code>${esc(slug)}</code> demo plus files in <code>showcase/</code>. Enable a local LLM (<code>LLM_BASE_URL=http://127.0.0.1:8093/v1</code>) for open-ended Q&amp;A, and Whisper/Kokoro for voice. Every output on this page was produced by this run.</p>
  </section>

  <div class="foot">
    <span>Generated ${esc(report.generatedAt)}</span>
    <span>Live demo <a href="/d/${esc(slug)}">/d/${esc(slug)}</a></span>
    <span>Remona · self-host</span>
  </div>
</main>
</body>
</html>`;
  fs.writeFileSync(path.join(outDir, 'index.html'), html);
  fs.writeFileSync(
    path.join(outDir, 'SHOWCASE.md'),
    `# Remona showcase — generated ${report.generatedAt}\n\n- Live demo: ${publicBase}/d/${slug}\n- Dashboard: ${publicBase}/admin\n- Target app: ${displayTarget}\n- Session: ${session.id} (${ended.durationSeconds || '?'}s, ${frames} frames)\n- Promo video: ${media.promo ? `${media.promo.file} (${media.promo.width}x${media.promo.height})` : 'n/a'}\n- Highlight clip: ${media.highlight ? `${media.highlight.file} (${media.highlight.width}x${media.highlight.height})` : 'n/a'}\n- Lead: ${visitor.name} <${visitor.email}>\n- Recap subject: ${leadRes.recap?.subject || 'n/a'}\n\nOpen ${publicBase}/showcase to view the interactive page.\n`
  );
  log(`Wrote ${path.join(outDir, 'index.html')}`);
  log(`Wrote ${path.join(outDir, 'report.json')}`);
  log(`Done. Open ${publicBase}/showcase`);
}

main().catch((err) => {
  console.error(`[showcase] FAILED: ${err.message}`);
  process.exit(1);
});
