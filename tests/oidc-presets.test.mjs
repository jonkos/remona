import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distConfig = path.join(root, 'dist', 'config.js');

function readConfig(env) {
  const code = `const { config } = await import(${JSON.stringify('file://' + distConfig)}); console.log(JSON.stringify(config.oidc));`;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: root,
    env: { ...process.env, REMONA_OIDC_PROVIDER: '', REMONA_OIDC_ISSUER_URL: '', REMONA_OIDC_LABEL: '', REMONA_OIDC_TENANT: '', ...env },
    encoding: 'utf8',
  });
  return JSON.parse(out.trim());
}

test('OIDC presets: Google, Microsoft tenant and custom issuer', { timeout: 30000 }, (t) => {
  if (!fs.existsSync(distConfig)) {
    t.skip('dist/config.js not found — run pnpm build first');
    return;
  }
  const google = readConfig({ REMONA_OIDC_PROVIDER: 'google' });
  assert.equal(google.provider, 'google');
  assert.equal(google.issuerUrl, 'https://accounts.google.com');
  assert.equal(google.label, 'Continue with Google');

  const microsoft = readConfig({ REMONA_OIDC_PROVIDER: 'microsoft', REMONA_OIDC_TENANT: 'contoso.onmicrosoft.com' });
  assert.equal(microsoft.provider, 'microsoft');
  assert.equal(microsoft.issuerUrl, 'https://login.microsoftonline.com/contoso.onmicrosoft.com/v2.0');
  assert.equal(microsoft.label, 'Continue with Microsoft');

  const custom = readConfig({
    REMONA_OIDC_PROVIDER: 'keycloak',
    REMONA_OIDC_ISSUER_URL: 'https://sso.example.com/realms/main/',
    REMONA_OIDC_LABEL: 'Company SSO',
  });
  assert.equal(custom.provider, '');
  assert.equal(custom.issuerUrl, 'https://sso.example.com/realms/main');
  assert.equal(custom.label, 'Company SSO');

  // Explicit env overrides win over the preset label/issuer.
  const overridden = readConfig({ REMONA_OIDC_PROVIDER: 'google', REMONA_OIDC_LABEL: 'Sign in with Google Workspace', REMONA_OIDC_ISSUER_URL: 'https://idp.example.com' });
  assert.equal(overridden.issuerUrl, 'https://idp.example.com');
  assert.equal(overridden.label, 'Sign in with Google Workspace');
});
