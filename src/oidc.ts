import { createPublicKey, verify as cryptoVerify } from 'node:crypto';

type JsonWebKey = Record<string, unknown> & { kid?: string; kty?: string; alg?: string; use?: string };
import { config } from './config.js';

export type OidcDiscovery = {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri?: string;
  userinfo_endpoint?: string;
};

export type OidcClaims = {
  sub?: string;
  email?: string;
  name?: string;
  preferred_username?: string;
  [key: string]: unknown;
};

export function oidcConfigured(): boolean {
  return Boolean(config.oidc.issuerUrl && config.oidc.clientId);
}

export function oidcDisplayLabel(): string {
  return config.oidc.label || 'Continue with SSO';
}

let discoveryCache: { issuer: string; discovery: OidcDiscovery; at: number } | null = null;
let jwksCache: { uri: string; keys: JsonWebKey[]; at: number } | null = null;

export async function getOidcDiscovery(): Promise<OidcDiscovery> {
  if (!oidcConfigured()) throw new Error('OIDC is not configured');
  const issuer = config.oidc.issuerUrl;
  if (discoveryCache && discoveryCache.issuer === issuer && Date.now() - discoveryCache.at < 10 * 60_000) {
    return discoveryCache.discovery;
  }
  const res = await fetch(`${issuer}/.well-known/openid-configuration`, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`OIDC discovery failed (${res.status})`);
  const discovery = (await res.json()) as OidcDiscovery;
  if (!discovery.authorization_endpoint || !discovery.token_endpoint) throw new Error('OIDC discovery is incomplete');
  discoveryCache = { issuer, discovery, at: Date.now() };
  return discovery;
}

export function buildOidcAuthorizeUrl(
  discovery: OidcDiscovery,
  opts: { redirectUri: string; state: string; nonce: string }
): string {
  const url = new URL(discovery.authorization_endpoint);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', config.oidc.clientId);
  url.searchParams.set('redirect_uri', opts.redirectUri);
  url.searchParams.set('scope', config.oidc.scopes);
  url.searchParams.set('state', opts.state);
  url.searchParams.set('nonce', opts.nonce);
  return url.toString();
}

function decodePart(part: string): any {
  try {
    return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

async function getJwks(uri: string): Promise<JsonWebKey[]> {
  if (jwksCache && jwksCache.uri === uri && Date.now() - jwksCache.at < 10 * 60_000) return jwksCache.keys;
  const res = await fetch(uri, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`OIDC JWKS fetch failed (${res.status})`);
  const data = (await res.json()) as { keys?: JsonWebKey[] };
  const keys = Array.isArray(data.keys) ? data.keys : [];
  jwksCache = { uri, keys, at: Date.now() };
  return keys;
}

async function verifyIdToken(
  token: string,
  discovery: OidcDiscovery,
  opts: { nonce?: string }
): Promise<OidcClaims> {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('OIDC id_token is malformed');
  const [encodedHeader, encodedPayload, encodedSignature] = parts;
  const header = decodePart(encodedHeader);
  const payload = decodePart(encodedPayload);
  if (!header || !payload) throw new Error('OIDC id_token is malformed');
  if (header.alg !== 'RS256' && header.alg !== 'ES256') throw new Error('Unsupported OIDC id_token algorithm');
  if (!discovery.jwks_uri) throw new Error('OIDC provider has no jwks_uri');
  const keys = await getJwks(discovery.jwks_uri);
  const jwk = keys.find((k) => (header.kid ? k.kid === header.kid : true)) || keys[0];
  if (!jwk) throw new Error('No OIDC signing key found');
  const key = createPublicKey({ key: jwk as any, format: 'jwk' });
  const data = Buffer.from(`${encodedHeader}.${encodedPayload}`);
  const signature = Buffer.from(encodedSignature, 'base64url');
  const ok =
    header.alg === 'RS256'
      ? cryptoVerify('RSA-SHA256', data, key, signature)
      : cryptoVerify('SHA256', data, { key, dsaEncoding: 'ieee-p1363' }, signature);
  if (!ok) throw new Error('OIDC id_token signature is invalid');
  if (String(payload.iss || '') !== String(discovery.issuer || '')) throw new Error('OIDC id_token issuer mismatch');
  const audience = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!audience.includes(config.oidc.clientId)) throw new Error('OIDC id_token audience mismatch');
  if (payload.exp && Number(payload.exp) * 1000 < Date.now() - 30_000) throw new Error('OIDC id_token expired');
  if (opts.nonce && payload.nonce && String(payload.nonce) !== String(opts.nonce)) throw new Error('OIDC nonce mismatch');
  return payload as OidcClaims;
}

export async function exchangeOidcCode(
  discovery: OidcDiscovery,
  opts: { code: string; redirectUri: string; nonce?: string }
): Promise<OidcClaims> {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code: opts.code,
    redirect_uri: opts.redirectUri,
    client_id: config.oidc.clientId,
  });
  if (config.oidc.clientSecret) body.set('client_secret', config.oidc.clientSecret);
  const res = await fetch(discovery.token_endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: body.toString(),
    signal: AbortSignal.timeout(15_000),
  });
  const text = await res.text();
  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = {};
  }
  if (!res.ok) throw new Error(`OIDC token exchange failed (${res.status}): ${String(data.error_description || data.error || text).slice(0, 200)}`);
  if (data.id_token) {
    return verifyIdToken(String(data.id_token), discovery, { nonce: opts.nonce });
  }
  if (data.access_token && discovery.userinfo_endpoint) {
    const info = await fetch(discovery.userinfo_endpoint, {
      headers: { Authorization: `Bearer ${data.access_token}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!info.ok) throw new Error(`OIDC userinfo failed (${info.status})`);
    return (await info.json()) as OidcClaims;
  }
  throw new Error('OIDC token response had no id_token and no usable userinfo');
}
