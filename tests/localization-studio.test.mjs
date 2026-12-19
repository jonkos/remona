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
const TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII=';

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

test('Localization Studio: AI script translation, RTL, captions, localized screenshots, links and runtime', { timeout: 120000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const llm = http.createServer((req, res) => {
    if (req.url !== '/v1/chat/completions') {
      res.statusCode = 404;
      res.end();
      return;
    }
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      let target = 'unknown';
      let source = {};
      try {
        const body = JSON.parse(raw || '{}');
        const system = body.messages?.[0]?.content || '';
        const match = system.match(/to ([a-z-]+)/i);
        if (match) target = match[1];
        source = JSON.parse(body.messages?.[1]?.content || '{}');
      } catch {
        source = {};
      }
      const translated = {
        opening: `[${target}] ${source.opening || ''}`,
        headline: `[${target}] ${source.headline || ''}`,
        ctaLabel: `[${target}] ${source.ctaLabel || ''}`,
        steps: (source.steps || []).map((s) => `[${target}] ${s}`),
        screens: (source.screens || []).map((s) => ({
          title: `[${target}] ${s.title || ''}`,
          caption: `[${target}] ${s.caption || ''}`,
          text: `[${target}] ${s.text || ''}`,
        })),
      };
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(translated) } }] }));
    });
  });
  await new Promise((resolve) => llm.listen(0, '127.0.0.1', resolve));
  const llmPort = llm.address().port;

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-localization-'));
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
      LLM_BASE_URL: `http://127.0.0.1:${llmPort}/v1`,
      LLM_API_KEY: '',
      LLM_MODEL: 'mock-localization',
      RATE_LIMIT_ENABLED: 'off',
      REMONA_VIDEO_WORKER_MODE: 'external',
      LOG_LEVEL: 'error',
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
        name: 'Localized demo',
        slug: 'localized-demo',
        product: 'Acme',
        targetUrl: `${base}/demo-app/`,
        language: 'en',
        opening: 'Welcome to the Acme demo.',
        headline: 'See Acme in action',
        ctaLabel: 'Book a call',
        steps: [
          { say: 'Open the dashboard.', action: 'click', matchText: 'Dashboard' },
          { say: 'Create the first invoice.', action: 'done' },
        ],
        screens: [
          {
            id: 'screen-1',
            title: 'Dashboard',
            caption: 'Your invoices at a glance',
            text: 'The dashboard shows every invoice.',
            image: TINY_PNG,
            hotspots: [{ label: 'New invoice', x: 10, y: 10, w: 20, h: 10, target: 'screen-1' }],
          },
        ],
        mode: 'mapped',
      }),
    });
    assert.equal(flowRes.status, 201, `${stderr}\n${await flowRes.clone().text().catch(() => '')}`);
    const flow = (await flowRes.json()).flow;

    const initial = await (await fetch(`${base}/api/flows/${flow.id}/localizations`)).json();
    assert.equal(initial.localizations.length, 0);
    assert.equal(initial.baseLanguage, 'en');
    assert.ok(initial.languages.includes('es') && initial.languages.includes('ar'));

    const baseLang = await fetch(`${base}/api/flows/${flow.id}/localizations`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ language: 'en' }),
    });
    assert.equal(baseLang.status, 400);
    const unsupported = await fetch(`${base}/api/flows/${flow.id}/localizations`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ language: 'xx' }),
    });
    assert.equal(unsupported.status, 400);
    const badProfile = await fetch(`${base}/api/flows/${flow.id}/localizations`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ language: 'es', voiceProfileId: 'missing-profile' }),
    });
    assert.equal(badProfile.status, 400);

    // AI translation creates the localized script, screenshots, captions and link.
    const esRes = await fetch(`${base}/api/flows/${flow.id}/localizations`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ language: 'es', label: 'Spanish launch', screenshots: true, createLink: true }),
    });
    assert.equal(esRes.status, 201, `${stderr}\n${await esRes.clone().text().catch(() => '')}`);
    const esData = await esRes.json();
    const es = esData.localization;
    assert.equal(es.language, 'es');
    assert.equal(es.dir, 'ltr');
    assert.equal(es.translationSource, 'llm');
    assert.equal(es.opening, '[es] Welcome to the Acme demo.');
    assert.equal(es.headline, '[es] See Acme in action');
    assert.equal(es.ctaLabel, '[es] Book a call');
    assert.equal(es.steps[0].say, '[es] Open the dashboard.');
    assert.equal(es.steps[0].action, 'click');
    assert.equal(es.screens[0].title, '[es] Dashboard');
    assert.equal(es.screens[0].caption, '[es] Your invoices at a glance');
    assert.match(es.screens[0].image, /^\/images\/loc-[a-f0-9]+\.jpg$/);
    assert.ok(fs.existsSync(path.join(dataDir, 'images', path.basename(es.screens[0].image))));
    assert.equal(es.screens[0].hotspots.length, 1, 'hotspots are preserved on localized screenshots');
    assert.ok(es.captionsUrl?.startsWith('/captions/loc-'));
    const captions = await (await fetch(`${base}${es.captionsUrl}`)).text();
    assert.match(captions, /\[es\] Welcome to the Acme demo\./);
    assert.match(captions, /\[es\] Open the dashboard\./);
    assert.ok(esData.link?.url);
    assert.equal(esData.link.language, 'es');
    assert.equal(esData.link.url, `${base}/l/${esData.link.code}`);

    const dup = await fetch(`${base}/api/flows/${flow.id}/localizations`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ language: 'es-ES' }),
    });
    assert.equal(dup.status, 409);

    // Manual RTL localization.
    const arRes = await fetch(`${base}/api/flows/${flow.id}/localizations`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        language: 'ar',
        label: 'Arabic',
        screenshots: false,
        createLink: true,
        script: {
          opening: 'مرحبا بكم في عرض Acme.',
          headline: 'شاهد Acme أثناء العمل',
          ctaLabel: 'احجز مكالمة',
          steps: ['افتح لوحة التحكم.', 'أنشئ أول فاتورة.'],
          screens: [{ title: 'لوحة التحكم', caption: 'كل فواتيرك في مكان واحد', text: 'تعرض اللوحة كل الفواتير.' }],
        },
      }),
    });
    assert.equal(arRes.status, 201, `${stderr}\n${await arRes.clone().text().catch(() => '')}`);
    const arData = await arRes.json();
    const ar = arData.localization;
    assert.equal(ar.language, 'ar');
    assert.equal(ar.dir, 'rtl');
    assert.equal(ar.translationSource, 'manual');
    assert.match(ar.opening, /مرحبا/);
    assert.match(ar.captionsUrl, /^\/captions\/loc-/);

    // Public demo resolves the translated script, screens and RTL direction.
    const esPublic = (await (await fetch(`${base}/api/d/localized-demo?lang=es`)).json()).flow;
    assert.equal(esPublic.language, 'es');
    assert.equal(esPublic.direction, 'ltr');
    assert.equal(esPublic.opening, '[es] Welcome to the Acme demo.');
    assert.equal(esPublic.headline, '[es] See Acme in action');
    assert.equal(esPublic.ctaLabel, '[es] Book a call');
    assert.equal(esPublic.screens[0].title, '[es] Dashboard');
    assert.equal(esPublic.screens[0].caption, '[es] Your invoices at a glance');
    const arPublic = (await (await fetch(`${base}/api/d/localized-demo?lang=ar`)).json()).flow;
    assert.equal(arPublic.language, 'ar');
    assert.equal(arPublic.direction, 'rtl');
    assert.match(arPublic.opening, /مرحبا/);
    assert.equal(arPublic.screens[0].title, 'لوحة التحكم');

    // Localized links redirect with lang and sessions persist the target language.
    const esRedirect = await fetch(esData.link.url, { redirect: 'manual' });
    assert.equal(esRedirect.status, 302);
    const esLocation = new URL(esRedirect.headers.get('location'));
    assert.equal(esLocation.searchParams.get('lang'), 'es');
    assert.equal(esLocation.searchParams.get('remona_link'), esData.link.code);
    const arRedirect = await fetch(arData.link.url, { redirect: 'manual' });
    assert.equal(arRedirect.status, 302);
    assert.equal(new URL(arRedirect.headers.get('location')).searchParams.get('lang'), 'ar');

    const esSessionRes = await fetch(`${base}/api/d/localized-demo/sessions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ linkCode: esData.link.code }),
    });
    assert.equal(esSessionRes.status, 201, await esSessionRes.clone().text().catch(() => ''));
    const esSession = await esSessionRes.json();
    assert.equal(esSession.flow.language, 'es');
    assert.equal(esSession.flow.opening, '[es] Welcome to the Acme demo.');
    assert.equal(esSession.flow.direction, 'ltr');
    const savedEs = (await (await fetch(`${base}/api/sessions/${esSession.session.id}`)).json()).session;
    assert.equal(savedEs.language, 'es');
    assert.equal(savedEs.linkCode, esData.link.code);

    const arSessionRes = await fetch(`${base}/api/d/localized-demo/sessions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ linkCode: arData.link.code }),
    });
    assert.equal(arSessionRes.status, 201);
    const arSession = await arSessionRes.json();
    assert.equal(arSession.flow.language, 'ar');
    assert.equal(arSession.flow.direction, 'rtl');
    const savedAr = (await (await fetch(`${base}/api/sessions/${arSession.session.id}`)).json()).session;
    assert.equal(savedAr.language, 'ar');

    // Manual patch updates script, captions and localized screenshots.
    const patchEs = await fetch(`${base}/api/flows/${flow.id}/localizations/${es.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        opening: 'Bienvenido a la demo de Acme.',
        headline: 'Mira Acme en accion',
        ctaLabel: 'Reserva una llamada',
        steps: ['Abre el panel.', 'Crea la primera factura.'],
        screens: [{ title: 'Panel', caption: 'Tus facturas de un vistazo', text: 'El panel muestra todas las facturas.' }],
        screenshots: true,
      }),
    });
    assert.equal(patchEs.status, 200, await patchEs.clone().text().catch(() => ''));
    const patchedEs = (await patchEs.json()).localization;
    assert.equal(patchedEs.opening, 'Bienvenido a la demo de Acme.');
    assert.equal(patchedEs.translationSource, 'manual');
    assert.equal(patchedEs.steps[0].say, 'Abre el panel.');
    assert.equal(patchedEs.screens[0].title, 'Panel');
    assert.match(patchedEs.screens[0].image, /^\/images\/loc-/);
    assert.match(await (await fetch(`${base}${patchedEs.captionsUrl}`)).text(), /Bienvenido a la demo de Acme\./);

    // TTS preview reports the exact language/profile availability (TTS is off here).
    const preview = await fetch(`${base}/api/flows/${flow.id}/localizations/${es.id}/preview`, {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    });
    assert.equal(preview.status, 404);
    assert.match((await preview.json()).error, /TTS is not available/);

    // Localized video job is queued with the localization language.
    const videoRes = await fetch(`${base}/api/flows/${flow.id}/localizations/${es.id}/video`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ useCaptions: true }),
    });
    assert.equal(videoRes.status, 202, await videoRes.clone().text().catch(() => ''));
    const video = await videoRes.json();
    assert.equal(video.job.status, 'queued');
    assert.equal(video.job.localizationLanguage, 'es');
    const afterVideo = await (await fetch(`${base}/api/flows/${flow.id}/localizations`)).json();
    assert.equal(afterVideo.localizations.find((loc) => loc.id === es.id).videoJobId, video.job.id);

    // Extra link endpoint creates another localized link.
    const extraLinkRes = await fetch(`${base}/api/flows/${flow.id}/localizations/${ar.id}/link`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Arabic launch', ttlHours: 24 }),
    });
    assert.equal(extraLinkRes.status, 201);
    const extraLink = await extraLinkRes.json();
    assert.equal(extraLink.link.language, 'ar');
    assert.ok(extraLink.link.expiresAt);

    // Delete removes the localized variant and its main link.
    const del = await fetch(`${base}/api/flows/${flow.id}/localizations/${es.id}`, { method: 'DELETE' });
    assert.equal(del.status, 200);
    const afterDelete = await (await fetch(`${base}/api/flows/${flow.id}/localizations`)).json();
    assert.equal(afterDelete.localizations.some((loc) => loc.id === es.id), false);
    assert.equal(afterDelete.localizations.length, 1);
    const linksAfter = (await (await fetch(`${base}/api/flows/${flow.id}/links`)).json()).links;
    assert.equal(linksAfter.some((link) => link.id === es.linkId), false);

    // Runtime helper checks.
    const { directionForLanguage, localizedFlow } = await import(path.join(root, 'dist', 'localization.js'));
    assert.equal(directionForLanguage('ar'), 'rtl');
    assert.equal(directionForLanguage('he-IL'), 'rtl');
    assert.equal(directionForLanguage('es'), 'ltr');
    const current = (await (await fetch(`${base}/api/flows/${flow.id}`)).json()).flow;
    const arLocalized = localizedFlow(current, 'ar');
    assert.equal(arLocalized.language, 'ar');
    assert.equal(arLocalized.opening, 'مرحبا بكم في عرض Acme.');
    assert.equal(localizedFlow(current, 'fr').opening, current.opening);
  } catch (err) {
    if (stderr) console.error('server stderr:\n' + stderr);
    throw err;
  } finally {
    child.kill('SIGTERM');
    llm.close();
    await Promise.race([new Promise((r) => child.once('exit', r)), new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('Localization Studio: TTS preview speaks the localized script in the target language', { timeout: 120000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-localization-tts-'));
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
      TTS_ENABLED: 'auto',
      LLM_API_KEY: '',
      RATE_LIMIT_ENABLED: 'off',
      LOG_LEVEL: 'error',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  const headers = { 'Content-Type': 'application/json' };
  try {
    await waitHealth(base);
    const health = await (await fetch(`${base}/api/health`)).json();
    if (!health.tts?.enabled || !health.tts?.languages?.includes('es')) {
      t.skip('Kokoro Spanish TTS is not available');
      return;
    }
    const flow = (
      await (
        await fetch(`${base}/api/flows`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            name: 'Spanish TTS demo',
            targetUrl: `${base}/demo-app/`,
            language: 'en',
            opening: 'Welcome to the demo.',
            headline: 'Demo',
            ctaLabel: 'Book a call',
            steps: [{ say: 'Open the dashboard.', action: 'done' }],
          }),
        })
      ).json()
    ).flow;
    const createdRes = await fetch(`${base}/api/flows/${flow.id}/localizations`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        language: 'es',
        screenshots: false,
        createLink: false,
        script: {
          opening: 'Bienvenido a la demo de Remona.',
          headline: 'Mira la demo',
          ctaLabel: 'Reserva una llamada',
          steps: ['Abre el panel.'],
          screens: [],
        },
      }),
    });
    assert.equal(createdRes.status, 201, `${stderr}\n${await createdRes.clone().text().catch(() => '')}`);
    const loc = (await createdRes.json()).localization;
    assert.equal(loc.translationSource, 'manual');
    assert.equal(loc.dir, 'ltr');

    const preview = await fetch(`${base}/api/flows/${flow.id}/localizations/${loc.id}/preview`, {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    });
    assert.equal(preview.status, 200, `${stderr}\n${await preview.clone().text().catch(() => '')}`);
    assert.equal(preview.headers.get('content-type'), 'audio/wav');
    assert.equal(preview.headers.get('x-localization-language'), 'es');
    assert.equal(preview.headers.get('x-localization-direction'), 'ltr');
    assert.equal(preview.headers.get('x-tts-engine'), 'kokoro');
    assert.ok(Number(preview.headers.get('x-tts-duration')) > 0.5);
    const wav = Buffer.from(await preview.arrayBuffer());
    assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
    assert.ok(wav.length > 2000);

    const list = await (await fetch(`${base}/api/flows/${flow.id}/localizations`)).json();
    const refreshed = list.localizations.find((item) => item.id === loc.id);
    assert.equal(refreshed.ttsReady, true);
    assert.ok(refreshed.ttsGeneratedAt);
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
