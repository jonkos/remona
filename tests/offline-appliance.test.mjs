import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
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
      const res = await fetch(`${base}/api/health`);
      if (res.ok) return await res.json();
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not become healthy');
}

async function withServer(extraEnv, fn) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-offline-'));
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
      RATE_LIMIT_ENABLED: 'off',
      LOG_LEVEL: 'error',
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  try {
    return await fn({ base, health: await waitHealth(base), stderr: () => stderr });
  } finally {
    child.kill('SIGTERM');
    await Promise.race([new Promise((r) => child.once('exit', r)), new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

test('Offline appliance: cloud egress disabled, local loopback LLM preserved, scripts ready', { timeout: 60000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const cloudEnv = {
    REMONA_OFFLINE: 'on',
    LLM_BASE_URL: 'https://api.openai.com/v1',
    LLM_API_KEY: 'sk-test',
    TTS_ENABLED: 'auto',
    TTS_CLOUD_PROVIDER: 'openai',
    OPENAI_TTS_API_KEY: 'sk-tts',
    ELEVENLABS_API_KEY: 'el-key',
    LEAD_WEBHOOK_URL: 'https://example.com/lead',
    CHANGE_WEBHOOK_URL: 'https://example.com/change',
    HUBSPOT_ACCESS_TOKEN: 'pat-test',
    PIPEDRIVE_API_TOKEN: 'pd-test',
    SALESFORCE_ACCESS_TOKEN: 'sf-test',
    SALESFORCE_INSTANCE_URL: 'https://acme.my.salesforce.com',
    INTERCOM_ACCESS_TOKEN: 'ic-test',
    MONDAY_API_TOKEN: 'm-test',
    MONDAY_BOARD_ID: 'board-test',
    S3_ENDPOINT: 'https://s3.amazonaws.com',
    S3_BUCKET: 'offline-test',
    S3_ACCESS_KEY_ID: 's3-key',
    S3_SECRET_ACCESS_KEY: 's3-secret',
    SLACK_WEBHOOK_URL: 'https://hooks.slack.com/services/test',
    RESEND_API_KEY: 're-test',
    EMAIL_FROM: 'Remona <no-reply@example.com>',
    STRIPE_SECRET_KEY: 'sk_live_test',
    STRIPE_PRICE_ID: 'price_test',
    REMONA_OIDC_PROVIDER: 'google',
    REMONA_OIDC_CLIENT_ID: 'client-id',
    REMONA_OIDC_CLIENT_SECRET: 'client-secret',
  };

  // External cloud URLs/keys are ignored in offline mode.
  await withServer(cloudEnv, async ({ base, health }) => {
    assert.equal(health.offline, true);
    assert.equal(health.outbound, 'blocked');
    assert.equal(health.llmConfigured, false, 'external LLM is ignored');
    assert.equal(health.model, null);
    assert.equal(health.crm.webhook, false);
    assert.equal(health.crm.changeWebhook, false);
    assert.equal(health.crm.hubspot, false);
    assert.equal(health.crm.pipedrive, false);
    assert.equal(health.crm.salesforce, false);
    assert.equal(health.crm.intercom, false);
    assert.equal(health.crm.monday, false);
    assert.equal(health.crm.email, false);
    assert.equal(health.crm.slack, false);
    assert.equal(health.billing.stripe, false);
    assert.equal(health.billing.metering, false);
    assert.equal(health.media.objectStorage.configured, false);
    assert.equal(health.tts.cloud.configured, false);
    assert.equal(health.tts.cloud.provider, null);
    const auth = await (await fetch(`${base}/api/auth/me`)).json();
    assert.equal(auth.oidc.enabled, false, 'external OIDC issuer is disabled in offline mode');
  });

  // A loopback OpenAI-compatible LLM still counts as configured.
  const localPort = await freePort();
  await withServer(
    { ...cloudEnv, LLM_BASE_URL: `http://127.0.0.1:${localPort}/v1`, REMONA_OIDC_ISSUER_URL: 'http://127.0.0.1:8080/realms/main' },
    async ({ health }) => {
      assert.equal(health.offline, true);
      assert.equal(health.llmConfigured, true, 'local loopback LLM remains available in offline mode');
      assert.equal(health.outbound, 'blocked');
    }
  );

  // The appliance bundle and systemd assets are present and the scripts parse.
  for (const file of [
    'scripts/appliance-bundle.sh',
    'scripts/appliance-check.sh',
    'scripts/local-ai.sh',
    'scripts/setup-tts.sh',
    'deploy/remona.service',
    'deploy/remona.env.example',
    'docs/OFFLINE-APPLIANCE.md',
  ]) {
    assert.ok(fs.existsSync(path.join(root, file)), `${file} exists`);
  }
  execFileSync('bash', ['-n', 'scripts/appliance-bundle.sh', 'scripts/appliance-check.sh', 'scripts/local-ai.sh', 'scripts/setup-tts.sh'], {
    cwd: root,
    stdio: 'pipe',
  });
  const help = execFileSync('bash', ['scripts/appliance-bundle.sh', '--help'], { cwd: root, encoding: 'utf8' });
  assert.match(help, /Build a self-contained Remona appliance tarball/);
  const unit = fs.readFileSync(path.join(root, 'deploy/remona.service'), 'utf8');
  assert.match(unit, /REMONA_OFFLINE=on/);
  assert.match(unit, /ExecStart=.*local-ai\.sh/);
  const envExample = fs.readFileSync(path.join(root, 'deploy/remona.env.example'), 'utf8');
  assert.match(envExample, /REMONA_OFFLINE=on/);

  // The local checker reports offline readiness using the bundled/known assets.
  try {
    const check = execFileSync('bash', ['scripts/appliance-check.sh'], {
      cwd: root,
      env: { ...process.env, REMONA_OFFLINE: 'on', CHROMIUM_PATH: process.env.CHROMIUM_PATH || '/usr/bin/chromium' },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 20000,
    });
    assert.match(check, /Offline mode \(REMONA_OFFLINE=on\)/);
    assert.match(check, /Data directory writable/);
  } catch (err) {
    // A minimal host may lack Chromium/ffmpeg; the check must still print its structured report.
    const out = `${err.stdout || ''}${err.stderr || ''}`;
    assert.match(out, /Remona self-check/);
    assert.match(out, /Offline mode \(REMONA_OFFLINE=on\)/);
  }
});
