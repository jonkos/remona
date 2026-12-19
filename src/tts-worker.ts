import http from 'node:http';
import { config } from './config.js';
import { normalizeByoApiKey, normalizeByoProvider, byoProviderOf } from './byo.js';
import * as store from './store.js';
import { synthesizeLocal, ttsInfo } from './tts.js';

function json(res: http.ServerResponse, status: number, payload: unknown) {
  const body = JSON.stringify(payload);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

await store.initStore();

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', 'http://tts-worker');
    if (url.pathname === '/health' && req.method === 'GET') {
      return json(res, 200, { ok: true, tts: ttsInfo(), dataDir: config.dataDir, postgres: store.postgresEnabled() });
    }
    if (url.pathname === '/synthesize' && req.method === 'POST') {
      let body = '';
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 1_000_000) return json(res, 413, { error: 'request too large' });
      }
      const input = JSON.parse(body || '{}') as {
        text?: string;
        language?: string;
        voiceProfileId?: string;
        byoKey?: unknown;
        byoProvider?: unknown;
      };
      const text = String(input.text || '');
      if (!text.trim()) return json(res, 400, { error: 'text is required' });
      const byo = config.byoEnabled ? normalizeByoApiKey(input.byoKey) : {};
      if (byo.error) return json(res, 400, { error: byo.error });
      const byoProvider = normalizeByoProvider(input.byoProvider, config.byoDefaultProvider);
      if (byoProvider.error) return json(res, 400, { error: byoProvider.error });
      if (store.postgresEnabled()) await store.refreshStoreFromPostgres().catch(() => undefined);
      const credential = byo.key ? { apiKey: byo.key, provider: byoProvider.provider } : undefined;
      const audio = await synthesizeLocal(
        text,
        String(input.language || 'en'),
        input.voiceProfileId ? String(input.voiceProfileId) : undefined,
        credential && byoProviderOf(credential) === 'openai' ? credential : undefined
      );
      return json(res, 200, audio);
    }
    return json(res, 404, { error: 'not found' });
  } catch (err) {
    return json(res, 500, { error: (err as Error)?.message || String(err) });
  }
});

server.listen(config.ttsWorkerPort, config.ttsWorkerHost, () => {
  console.log(
    JSON.stringify({
      event: 'tts-worker-start',
      host: config.ttsWorkerHost,
      port: config.ttsWorkerPort,
      dataDir: config.dataDir,
      postgres: store.postgresEnabled(),
    })
  );
});

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}
