import { createHash, createHmac } from 'node:crypto';
import fs from 'node:fs';
import { config } from './config.js';

export function objectStorageConfigured(): boolean {
  return Boolean(config.s3.endpoint && config.s3.bucket && config.s3.accessKeyId && config.s3.secretAccessKey);
}

export function objectStorageInfo() {
  return {
    configured: objectStorageConfigured(),
    endpoint: config.s3.endpoint || null,
    bucket: config.s3.bucket || null,
    region: config.s3.region,
    forcePathStyle: config.s3.forcePathStyle,
  };
}

function sha256Hex(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

function hmac(key: Buffer | string, data: string): Buffer {
  return createHmac('sha256', key).update(data).digest();
}

function encodeKey(key: string): string {
  return key
    .split('/')
    .filter(Boolean)
    .map((part) => encodeURIComponent(part))
    .join('/');
}

function objectUrl(key: string): URL {
  const endpoint = new URL(config.s3.endpoint);
  const basePath = endpoint.pathname.replace(/\/+$/, '');
  if (config.s3.forcePathStyle) {
    const url = new URL(endpoint.toString());
    url.pathname = `${basePath}/${encodeURIComponent(config.s3.bucket)}/${encodeKey(key)}`;
    return url;
  }
  const host = endpoint.hostname;
  const port = endpoint.port ? `:${endpoint.port}` : '';
  const url = new URL(`${endpoint.protocol}//${config.s3.bucket}.${host}${port}${basePath}/${encodeKey(key)}`);
  return url;
}

async function s3Request(
  method: 'GET' | 'PUT' | 'HEAD' | 'DELETE',
  key: string,
  body?: Buffer,
  contentType?: string
): Promise<Response> {
  const url = objectUrl(key);
  const payload = body || Buffer.alloc(0);
  const payloadHash = sha256Hex(payload);
  const now = new Date();
  const amzDate = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const dateStamp = amzDate.slice(0, 8);
  const region = config.s3.region || 'auto';
  const signed: Record<string, string> = {
    host: url.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
    ...(contentType ? { 'content-type': contentType } : {}),
  };
  const signedKeys = Object.keys(signed).sort();
  const canonicalHeaders = signedKeys.map((name) => `${name}:${signed[name].trim()}\n`).join('');
  const signedHeaders = signedKeys.join(';');
  const canonicalRequest = `${method}\n${url.pathname}\n\n${canonicalHeaders}\n${signedHeaders}\n${payloadHash}`;
  const scope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = `AWS4-HMAC-SHA256\n${amzDate}\n${scope}\n${sha256Hex(canonicalRequest)}`;
  const signingKey = hmac(hmac(hmac(hmac(`AWS4${config.s3.secretAccessKey}`, dateStamp), region), 's3'), 'aws4_request');
  const signature = hmac(signingKey, stringToSign).toString('hex');
  const authorization = `AWS4-HMAC-SHA256 Credential=${config.s3.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  const headers: Record<string, string> = {
    Authorization: authorization,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
    ...(contentType ? { 'Content-Type': contentType } : {}),
  };
  return fetch(url.toString(), {
    method,
    headers,
    body: method === 'GET' || method === 'HEAD' ? undefined : new Uint8Array(payload),
    signal: AbortSignal.timeout(20_000),
  });
}

export async function putObject(
  key: string,
  body: Buffer,
  contentType?: string
): Promise<{ ok: boolean; detail?: string }> {
  if (!objectStorageConfigured()) return { ok: false, detail: 'Object storage is not configured' };
  try {
    const res = await s3Request('PUT', key, body, contentType);
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      return { ok: false, detail: `HTTP ${res.status}${detail ? `: ${detail.slice(0, 180)}` : ''}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, detail: (err as Error)?.message || String(err) };
  }
}

export async function getObject(
  key: string
): Promise<{ ok: boolean; status?: number; body?: Buffer; contentType?: string; detail?: string }> {
  if (!objectStorageConfigured()) return { ok: false, status: 404, detail: 'Object storage is not configured' };
  try {
    const res = await s3Request('GET', key);
    if (!res.ok) return { ok: false, status: res.status, detail: `HTTP ${res.status}` };
    const buf = Buffer.from(await res.arrayBuffer());
    return { ok: true, status: res.status, body: buf, contentType: res.headers.get('content-type') || undefined };
  } catch (err) {
    return { ok: false, detail: (err as Error)?.message || String(err) };
  }
}

export async function deleteObject(key: string): Promise<{ ok: boolean; detail?: string }> {
  if (!objectStorageConfigured()) return { ok: false, detail: 'Object storage is not configured' };
  try {
    const res = await s3Request('DELETE', key);
    if (!res.ok && res.status !== 404) return { ok: false, detail: `HTTP ${res.status}` };
    return { ok: true };
  } catch (err) {
    return { ok: false, detail: (err as Error)?.message || String(err) };
  }
}

/** Mirror an existing local file into the configured bucket; never throws. */
export async function mirrorFileToS3(
  key: string,
  localPath: string,
  contentType?: string
): Promise<{ ok: boolean; detail?: string }> {
  if (!objectStorageConfigured()) return { ok: false, detail: 'Object storage is not configured' };
  try {
    if (!fs.existsSync(localPath)) return { ok: false, detail: 'Local file does not exist' };
    return await putObject(key, fs.readFileSync(localPath), contentType);
  } catch (err) {
    return { ok: false, detail: (err as Error)?.message || String(err) };
  }
}
