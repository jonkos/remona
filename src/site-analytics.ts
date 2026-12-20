import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { config } from './config.js';
import { cleanAttributionPath, cleanAttributionSource, cleanReferrer } from './attribution.js';

export type SitePageview = {
  id: string;
  at: string;
  path: string;
  referrer?: string;
  /** utm_* and similar campaign parameters from the page URL. */
  source?: Record<string, string>;
};

type SiteAnalyticsDb = {
  pageviews: SitePageview[];
};

const MAX_EVENTS = 50_000;
const MAX_AGE_MS = 90 * 86_400_000;

function filePath(): string {
  return path.join(config.dataDir, 'site-analytics.json');
}

let data: SiteAnalyticsDb | null = null;

function load(): SiteAnalyticsDb {
  if (data) return data;
  fs.mkdirSync(config.dataDir, { recursive: true });
  let loaded: Partial<SiteAnalyticsDb> | null = null;
  try {
    loaded = JSON.parse(fs.readFileSync(filePath(), 'utf8')) as Partial<SiteAnalyticsDb>;
  } catch {
    loaded = null;
  }
  data = {
    pageviews: Array.isArray(loaded?.pageviews)
      ? loaded!.pageviews
          .filter((row): row is SitePageview => Boolean(row && typeof row === 'object' && typeof (row as any).at === 'string'))
          .map((row) => ({
            id: String(row.id || randomUUID()),
            at: String(row.at),
            path: cleanAttributionPath(row.path) || '/',
            ...(row.referrer ? { referrer: cleanReferrer(row.referrer) } : {}),
            ...(row.source ? { source: cleanAttributionSource(row.source) } : {}),
          }))
      : [],
  };
  return data;
}

function save(): void {
  if (!data) return;
  fs.mkdirSync(config.dataDir, { recursive: true });
  const file = filePath();
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, file);
}

function prune(list: SitePageview[], now = Date.now()): SitePageview[] {
  const cutoff = now - MAX_AGE_MS;
  const fresh = list.filter((row) => {
    const t = new Date(row.at).getTime();
    return Number.isFinite(t) && t >= cutoff;
  });
  return fresh.length > MAX_EVENTS ? fresh.slice(fresh.length - MAX_EVENTS) : fresh;
}

/** Record one first-party pageview. No IP, user agent or cookie is stored. */
export function recordSitePageview(input: {
  path?: unknown;
  referrer?: unknown;
  source?: unknown;
}): SitePageview | null {
  const page = cleanAttributionPath(input.path);
  if (!page) return null;
  const db = load();
  const event: SitePageview = {
    id: randomUUID(),
    at: new Date().toISOString(),
    path: page,
    ...(cleanReferrer(input.referrer) ? { referrer: cleanReferrer(input.referrer) } : {}),
    ...(Object.keys(cleanAttributionSource(input.source)).length ? { source: cleanAttributionSource(input.source) } : {}),
  };
  db.pageviews = prune([...db.pageviews, event]);
  save();
  return event;
}

function externalReferrerHost(referrer?: string): string {
  if (!referrer) return '';
  try {
    const url = new URL(referrer);
    if (!url.protocol.startsWith('http')) return '';
    if (/(^|\.)getremona\.com$/i.test(url.hostname)) return '';
    return url.hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function pageSourceLabel(view: SitePageview): string {
  const source = view.source || {};
  return source.utm_source || source.utm_medium || source.utm_campaign || externalReferrerHost(view.referrer) || 'direct';
}

export type SiteAnalyticsSummary = {
  days: number;
  generatedAt: string;
  pageviews: number;
  by_day: Array<{ date: string; views: number }>;
  by_source: Array<{ source: string; views: number }>;
  by_page: Array<{ page: string; views: number }>;
  by_utm: Array<{
    source: string;
    medium: string;
    campaign: string;
    content: string;
    term: string;
    views: number;
  }>;
};

export function siteAnalyticsSummary(rawDays: unknown = 30): SiteAnalyticsSummary {
  const daysRaw = Number(rawDays);
  const days = Number.isFinite(daysRaw) && daysRaw > 0 ? Math.min(3650, Math.round(daysRaw)) : 30;
  const cutoff = Date.now() - days * 86_400_000;
  const now = Date.now();
  const views = load().pageviews.filter((row) => {
    const t = new Date(row.at).getTime();
    return Number.isFinite(t) && t >= cutoff;
  });

  const dayKeys: string[] = [];
  for (let i = days - 1; i >= 0; i--) dayKeys.push(new Date(now - i * 86_400_000).toISOString().slice(0, 10));
  const byDay = new Map(dayKeys.map((date) => [date, { date, views: 0 }]));
  const bySource = new Map<string, { source: string; views: number }>();
  const byPage = new Map<string, { page: string; views: number }>();
  const byUtm = new Map<
    string,
    { source: string; medium: string; campaign: string; content: string; term: string; views: number }
  >();

  for (const view of views) {
    const date = new Date(view.at).toISOString().slice(0, 10);
    const day = byDay.get(date);
    if (day) day.views += 1;

    const label = pageSourceLabel(view);
    const sourceRow = bySource.get(label) || { source: label, views: 0 };
    sourceRow.views += 1;
    bySource.set(label, sourceRow);

    const pageRow = byPage.get(view.path) || { page: view.path, views: 0 };
    pageRow.views += 1;
    byPage.set(view.path, pageRow);

    const s = view.source || {};
    const tuple = {
      source: s.utm_source || '',
      medium: s.utm_medium || '',
      campaign: s.utm_campaign || '',
      content: s.utm_content || '',
      term: s.utm_term || '',
    };
    if (tuple.source || tuple.medium || tuple.campaign || tuple.content || tuple.term) {
      const key = JSON.stringify([tuple.source, tuple.medium, tuple.campaign, tuple.content, tuple.term]);
      const utmRow = byUtm.get(key) || { ...tuple, views: 0 };
      utmRow.views += 1;
      byUtm.set(key, utmRow);
    }
  }

  return {
    days,
    generatedAt: new Date().toISOString(),
    pageviews: views.length,
    by_day: [...byDay.values()],
    by_source: [...bySource.values()].sort((a, b) => b.views - a.views || a.source.localeCompare(b.source)).slice(0, 30),
    by_page: [...byPage.values()].sort((a, b) => b.views - a.views || a.page.localeCompare(b.page)).slice(0, 30),
    by_utm: [...byUtm.values()].sort((a, b) => b.views - a.views).slice(0, 50),
  };
}

export function resetSiteAnalyticsForTests(): void {
  data = null;
}
