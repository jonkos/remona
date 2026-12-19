import type { Deal, Flow } from './types.js';

export type RevenueRow = {
  key: string;
  label: string;
  deals: number;
  open: number;
  won: number;
  lost: number;
  pipeline: number;
  won_amount: number;
};

export type RevenueAttribution = {
  generatedAt: string;
  days: number;
  currency: string;
  totals: {
    all: number;
    open: number;
    won: number;
    lost: number;
    dealCount: number;
    wonCount: number;
    openCount: number;
    lostCount: number;
    winRate: number;
    averageDeal: number;
  };
  by_demo: RevenueRow[];
  by_source: RevenueRow[];
  by_page: RevenueRow[];
  by_link: RevenueRow[];
};

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

function row(key: string, label: string, list: Deal[]): RevenueRow {
  const open = list.filter((d) => d.stage === 'open');
  const won = list.filter((d) => d.stage === 'won');
  const lost = list.filter((d) => d.stage === 'lost');
  return {
    key,
    label,
    deals: list.length,
    open: open.length,
    won: won.length,
    lost: lost.length,
    pipeline: round(open.reduce((a, d) => a + d.amount, 0)),
    won_amount: round(won.reduce((a, d) => a + d.amount, 0)),
  };
}

function group(deals: Deal[], keyFn: (d: Deal) => string, labelFn: (d: Deal, key: string) => string): RevenueRow[] {
  const map = new Map<string, Deal[]>();
  for (const deal of deals) {
    const key = keyFn(deal);
    const list = map.get(key) || [];
    list.push(deal);
    map.set(key, list);
  }
  return [...map.entries()]
    .map(([key, list]) => row(key, labelFn(list[0], key), list))
    .sort((a, b) => b.won_amount + b.pipeline - (a.won_amount + a.pipeline) || b.deals - a.deals)
    .slice(0, 12);
}

/**
 * Revenue attribution from recorded deals. Only deals inside the selected
 * period (by createdAt) are included. Currency is grouped by the first deal's
 * currency (most demos use a single sales currency).
 */
export function buildRevenueAttribution(deals: Deal[], flows: Flow[], days = 90): RevenueAttribution {
  const cutoff = Date.now() - Math.max(1, days) * 86_400_000;
  const list = deals
    .filter((d) => new Date(d.createdAt).getTime() >= cutoff)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const flowNames = new Map(flows.map((f) => [f.id, f.name]));
  const byId = new Map(flows.map((f) => [f.id, f]));
  const currency = list[0]?.currency || 'USD';
  const all = round(list.reduce((a, d) => a + d.amount, 0));
  const openList = list.filter((d) => d.stage === 'open');
  const wonList = list.filter((d) => d.stage === 'won');
  const lostList = list.filter((d) => d.stage === 'lost');
  const open = round(openList.reduce((a, d) => a + d.amount, 0));
  const won = round(wonList.reduce((a, d) => a + d.amount, 0));
  const lost = round(lostList.reduce((a, d) => a + d.amount, 0));
  const closed = wonList.length + lostList.length;

  return {
    generatedAt: new Date().toISOString(),
    days,
    currency,
    totals: {
      all,
      open,
      won,
      lost,
      dealCount: list.length,
      wonCount: wonList.length,
      openCount: openList.length,
      lostCount: lostList.length,
      winRate: closed ? Math.round((wonList.length / closed) * 1000) / 10 : 0,
      averageDeal: list.length ? round(all / list.length) : 0,
    },
    by_demo: group(
      list.filter((d) => d.demoId),
      (d) => d.demoId!,
      (d, key) => flowNames.get(key) || byId.get(key)?.slug || key
    ),
    by_source: group(
      list,
      (d) => d.source || 'direct',
      (_d, key) => key
    ),
    by_page: group(
      list,
      (d) => d.page || 'unknown',
      (_d, key) => key
    ),
    by_link: group(
      list.filter((d) => d.linkCode),
      (d) => d.linkCode!,
      (d) => d.linkCode!
    ),
  };
}
