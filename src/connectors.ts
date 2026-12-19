import { config } from './config.js';
import { htmlToText, readUrlsText } from './knowledge.js';

export type KnowledgeConnectorProvider = 'github' | 'notion' | 'zendesk' | 'confluence' | 'gitbook';

export const KNOWLEDGE_CONNECTORS: KnowledgeConnectorProvider[] = ['github', 'notion', 'zendesk', 'confluence', 'gitbook'];

export type KnowledgeConnectorInput = Record<string, unknown> & {
  provider?: string;
  maxPages?: number;
};

export type KnowledgeConnectorResult = {
  provider: KnowledgeConnectorProvider;
  source: string;
  pages: number;
  chars: number;
  text: string;
  warnings: string[];
  truncated: boolean;
};

const MAX_CHARS = 50_000;
const DEFAULT_PAGES = 10;
const MAX_PAGES = 30;

function text(value: unknown, max = 500): string {
  return String(value ?? '').trim().slice(0, max);
}

function pageLimit(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return DEFAULT_PAGES;
  return Math.max(1, Math.min(Math.floor(n), MAX_PAGES));
}

function isLoopback(hostname: string): boolean {
  return ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(hostname);
}

function httpUrl(value: unknown, label: string): URL {
  const raw = text(value, 2000);
  if (!raw) throw new Error(`${label} is required.`);
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`${label} must be a valid http(s) URL.`);
  }
  if (!/^https?:$/.test(url.protocol)) throw new Error(`${label} must be a valid http(s) URL.`);
  return url;
}

function appendPath(base: URL, path: string): URL {
  const url = new URL(base.toString());
  const prefix = base.pathname.replace(/\/+$/, '');
  url.pathname = `${prefix}/${path.replace(/^\/+/, '')}`;
  url.search = '';
  return url;
}

function guardEgress(url: URL, label: string) {
  if (config.offline && !isLoopback(url.hostname)) {
    throw new Error(`${label} (${url.hostname}) is blocked while REMONA_OFFLINE=on. Use a local connector endpoint or turn offline mode off.`);
  }
}

async function request(url: URL | string, init: RequestInit = {}, timeoutMs = 15_000): Promise<Response> {
  const parsed = typeof url === 'string' ? new URL(url) : url;
  guardEgress(parsed, 'Knowledge connector');
  const res = await fetch(parsed.toString(), {
    ...init,
    headers: { 'User-Agent': 'RemonaBot/0.1 (+self-hosted demo agent)', ...(init.headers || {}) },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Connector HTTP ${res.status}${body ? `: ${body.slice(0, 180)}` : ''}`);
  }
  return res;
}

async function requestJson(url: URL | string, init: RequestInit = {}): Promise<any> {
  const res = await request(url, init);
  try {
    return await res.json();
  } catch {
    throw new Error('Connector returned invalid JSON.');
  }
}

function finalize(
  provider: KnowledgeConnectorProvider,
  source: string,
  parts: string[],
  warnings: string[] = [],
  pages = parts.length
): KnowledgeConnectorResult {
  let out = '';
  let truncated = false;
  let included = 0;
  for (const part of parts) {
    const clean = part.trim();
    if (!clean) continue;
    const next = `${out}${out ? '\n\n' : ''}${clean}`;
    if (next.length > MAX_CHARS) {
      truncated = true;
      const remaining = MAX_CHARS - out.length - (out ? 2 : 0);
      if (remaining > 200) {
        out = `${out}${out ? '\n\n' : ''}${clean.slice(0, remaining)}`;
      }
      break;
    }
    out = next;
    included += 1;
  }
  return {
    provider,
    source,
    pages: pages || included,
    chars: out.length,
    text: out,
    warnings: warnings.slice(0, 12),
    truncated,
  };
}

async function syncGithub(cfg: KnowledgeConnectorInput): Promise<KnowledgeConnectorResult> {
  const owner = text(cfg.owner, 120);
  const repo = text(cfg.repo, 120);
  if (!owner || !repo) throw new Error('GitHub connector requires owner and repo.');
  const path = text(cfg.path, 400);
  const ref = text(cfg.ref, 200);
  const token = text(cfg.token || process.env.GITHUB_TOKEN, 2000);
  const maxPages = pageLimit(cfg.maxPages);
  const apiBase = text(cfg.apiBase || process.env.GITHUB_API_BASE || 'https://api.github.com', 1000).replace(/\/$/, '');
  const headers: Record<string, string> = { Accept: 'application/vnd.github+json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const queue = [path];
  const visited = new Set<string>();
  const parts: string[] = [];
  const warnings: string[] = [];

  while (queue.length && parts.length < maxPages) {
    const current = queue.shift() || '';
    if (visited.has(current)) continue;
    visited.add(current);
    const encodedPath = current.split('/').filter(Boolean).map(encodeURIComponent).join('/');
    const api = new URL(`${apiBase}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}`);
    if (ref) api.searchParams.set('ref', ref);
    const data = await requestJson(api, { headers });
    const entries = Array.isArray(data) ? data : [data];
    for (const entry of entries) {
      if (!entry || typeof entry !== 'object') continue;
      if (entry.type === 'dir') {
        if (queue.length < 80) queue.push(String(entry.path || current));
        continue;
      }
      if (entry.type !== 'file') continue;
      const name = String(entry.name || entry.path || '');
      if (!/\.(md|mdx|markdown|txt|rst|adoc|html?)($|\?)/i.test(name)) continue;
      if (Number(entry.size || 0) > 500_000) {
        warnings.push(`Skipped large file ${entry.path}`);
        continue;
      }
      if (parts.length >= maxPages) {
        warnings.push('Stopped at maxPages');
        break;
      }
      const downloadUrl = text(entry.download_url || entry.url, 2000);
      if (!downloadUrl) {
        warnings.push(`No download URL for ${entry.path}`);
        continue;
      }
      const res = await request(downloadUrl, { headers: { Accept: 'text/plain' } });
      const raw = (await res.text()).slice(0, 12_000);
      const body = /\.html?$/i.test(name) ? htmlToText(raw) : raw;
      parts.push(`## ${String(entry.path || name)}\n\n${body.trim()}`);
    }
  }
  return finalize('github', `github:${owner}/${repo}${path ? `/${path}` : ''}${ref ? `@${ref}` : ''}`, parts, warnings);
}

function notionRichText(value: any): string {
  const arr = Array.isArray(value) ? value : [];
  return arr.map((t: any) => String(t?.plain_text ?? t?.text?.content ?? '')).join('');
}

function notionBlockLine(block: any): string {
  const type = String(block?.type || '');
  if (type === 'child_page') return `## ${String(block?.child_page?.title || 'Page')}`;
  if (type === 'child_database') return '';
  if (type === 'divider') return '---';
  if (type === 'code') return notionRichText(block?.code?.rich_text);
  if (type === 'equation') return String(block?.equation?.expression || '');
  const payload = block?.[type] || {};
  if (Array.isArray(payload.rich_text)) return notionRichText(payload.rich_text);
  if (type === 'image') return notionRichText(payload.caption) || String(payload?.file?.url || payload?.external?.url || '');
  return '';
}

async function syncNotion(cfg: KnowledgeConnectorInput): Promise<KnowledgeConnectorResult> {
  const token = text(cfg.token || process.env.NOTION_TOKEN, 2000);
  if (!token) throw new Error('Notion connector requires an integration token.');
  const base = text(cfg.apiBase || process.env.NOTION_API_BASE || 'https://api.notion.com', 1000).replace(/\/$/, '');
  const maxPages = pageLimit(cfg.maxPages);
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    'Notion-Version': '2022-06-28',
    'Content-Type': 'application/json',
  };
  let ids: string[] = [];
  if (Array.isArray(cfg.pageIds)) ids = cfg.pageIds.map((x: any) => text(x, 120)).filter(Boolean);
  else if (typeof cfg.pageIds === 'string') ids = cfg.pageIds.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean);
  if (!ids.length) {
    const data = await requestJson(`${base}/v1/search`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ filter: { property: 'object', value: 'page' }, page_size: Math.min(100, maxPages * 2) }),
    });
    ids = (Array.isArray(data.results) ? data.results : [])
      .filter((r: any) => r?.object === 'page' && r?.id)
      .map((r: any) => String(r.id))
      .slice(0, maxPages);
  }
  if (!ids.length) throw new Error('Notion connector found no pages.');
  const parts: string[] = [];
  const warnings: string[] = [];
  const visited = new Set<string>();
  let blocksSeen = 0;
  const walk = async (id: string, depth: number, titleHint = '') => {
    if (visited.has(id) || parts.length >= maxPages) return;
    visited.add(id);
    const lines: string[] = [];
    let cursor: string | undefined;
    do {
      const url = new URL(`${base}/v1/blocks/${encodeURIComponent(id)}/children`);
      url.searchParams.set('page_size', '100');
      if (cursor) url.searchParams.set('start_cursor', cursor);
      const data = await requestJson(url, { headers });
      for (const block of Array.isArray(data.results) ? data.results : []) {
        blocksSeen += 1;
        if (blocksSeen > 1500) {
          warnings.push('Stopped after 1500 blocks');
          return;
        }
        const line = notionBlockLine(block);
        if (line) lines.push(line);
        if (block?.has_children && depth < 3 && block?.type !== 'child_page' && block?.id) {
          await walk(String(block.id), depth + 1);
        }
      }
      cursor = data.has_more && data.next_cursor ? String(data.next_cursor) : undefined;
    } while (cursor);
    const body = lines.join('\n').trim();
    if (body) parts.push(`## ${titleHint || `Notion page ${id}`}\n\n${body}`);
  };
  for (const id of ids) await walk(id, 0, '');
  return finalize('notion', `notion:${ids.length} page${ids.length === 1 ? '' : 's'}`, parts, warnings);
}

async function syncZendesk(cfg: KnowledgeConnectorInput): Promise<KnowledgeConnectorResult> {
  let baseRaw = text(cfg.baseUrl, 1000);
  if (!baseRaw) {
    const subdomain = text(cfg.subdomain, 120);
    if (!subdomain) throw new Error('Zendesk connector requires a subdomain or baseUrl.');
    baseRaw = `https://${subdomain}.zendesk.com`;
  }
  const base = httpUrl(baseRaw, 'Zendesk baseUrl');
  const url = appendPath(base, 'api/v2/help_center/articles.json');
  url.searchParams.set('per_page', '100');
  if (cfg.locale) url.searchParams.set('locale', text(cfg.locale, 30));
  const headers: Record<string, string> = {};
  const email = text(cfg.email, 200);
  const token = text(cfg.token || process.env.ZENDESK_API_TOKEN, 2000);
  if (email && token) headers.Authorization = `Basic ${Buffer.from(`${email}:${token}`).toString('base64')}`;
  const data = await requestJson(url, { headers });
  const maxPages = pageLimit(cfg.maxPages);
  const articles = (Array.isArray(data.articles) ? data.articles : [])
    .filter((a: any) => a && (a.title || a.body))
    .slice(0, maxPages);
  const parts = articles.map((a: any) => `## ${text(a.title, 300)}\n\n${htmlToText(String(a.body || '')).slice(0, 12_000)}`);
  return finalize('zendesk', `zendesk:${base.host}`, parts, [], articles.length);
}

async function syncConfluence(cfg: KnowledgeConnectorInput): Promise<KnowledgeConnectorResult> {
  const base = httpUrl(cfg.baseUrl || process.env.CONFLUENCE_BASE_URL, 'Confluence baseUrl');
  const spaceKey = text(cfg.spaceKey, 120);
  if (!spaceKey) throw new Error('Confluence connector requires spaceKey.');
  const maxPages = pageLimit(cfg.maxPages);
  const url = appendPath(base, 'rest/api/content');
  url.searchParams.set('type', 'page');
  url.searchParams.set('spaceKey', spaceKey);
  url.searchParams.set('expand', 'body.view');
  url.searchParams.set('limit', String(Math.min(50, maxPages)));
  const headers: Record<string, string> = {};
  const email = text(cfg.email || process.env.CONFLUENCE_EMAIL, 200);
  const token = text(cfg.token || process.env.CONFLUENCE_API_TOKEN, 2000);
  if (email && token) headers.Authorization = `Basic ${Buffer.from(`${email}:${token}`).toString('base64')}`;
  const data = await requestJson(url, { headers });
  const results = (Array.isArray(data.results) ? data.results : []).slice(0, maxPages);
  const parts = results.map((page: any) => `## ${text(page.title, 300)}\n\n${htmlToText(String(page?.body?.view?.value || '')).slice(0, 12_000)}`);
  return finalize('confluence', `confluence:${base.host}/${spaceKey}`, parts, [], results.length);
}

async function syncGitbook(cfg: KnowledgeConnectorInput): Promise<KnowledgeConnectorResult> {
  const base = httpUrl(cfg.baseUrl || process.env.GITBOOK_BASE_URL, 'GitBook baseUrl');
  const maxPages = Math.min(pageLimit(cfg.maxPages), 20);
  const sitemapUrl = appendPath(base, text(cfg.sitemapPath || '/sitemap.xml', 500));
  const res = await request(sitemapUrl);
  const xml = (await res.text()).slice(0, 500_000);
  const urls = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)]
    .map((m) => m[1].replace(/&amp;/g, '&'))
    .filter((u) => /^https?:\/\//i.test(u))
    .slice(0, maxPages);
  if (!urls.length) throw new Error('GitBook sitemap contained no page URLs.');
  for (const raw of urls) guardEgress(new URL(raw), 'GitBook page');
  const results = await readUrlsText(urls, maxPages);
  const warnings = results.filter((r) => r.error).map((r) => `${r.url}: ${r.error}`);
  const parts = results
    .filter((r) => r.text)
    .map((r) => `## ${r.url}\n\n${r.text.slice(0, 12_000)}`);
  return finalize('gitbook', `gitbook:${base.host}`, parts, warnings, parts.length);
}

export function connectorProvider(value: unknown): KnowledgeConnectorProvider {
  const provider = text(value, 40).toLowerCase() as KnowledgeConnectorProvider;
  if (!KNOWLEDGE_CONNECTORS.includes(provider)) {
    throw new Error(`Unsupported knowledge connector "${text(value, 40)}". Use one of: ${KNOWLEDGE_CONNECTORS.join(', ')}.`);
  }
  return provider;
}

/** Fetch and normalize knowledge from a supported provider. Never stores credentials. */
export async function syncKnowledgeConnector(input: KnowledgeConnectorInput): Promise<KnowledgeConnectorResult> {
  const provider = connectorProvider(input.provider);
  if (provider === 'github') return syncGithub(input);
  if (provider === 'notion') return syncNotion(input);
  if (provider === 'zendesk') return syncZendesk(input);
  if (provider === 'confluence') return syncConfluence(input);
  return syncGitbook(input);
}
