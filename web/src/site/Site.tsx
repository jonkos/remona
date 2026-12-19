import React from 'react';
import './site.css';
import SiteHome from './SiteHome';
import { SiteClaim, SiteDocs, SiteHow, SitePricing } from './SitePages';
import { SiteGallery } from './SiteGallery';
import { SitePortal } from './SitePortal';
import { SiteTrust } from './SiteTrust';
import { INDUSTRY_MAP, SOLUTION_MAP } from './content';
import {
  SiteGettingStarted,
  SiteIndustries,
  SiteIndustry,
  SitePostSales,
  SitePreSales,
  SiteSolution,
  SiteUseCases,
} from './SiteSegments';

const TITLES: Record<string, string> = {
  '/': 'Remona — live AI agents that demo and onboard users',
  '/how-it-works': 'How it works — Remona',
  '/kako-radi': 'How it works — Remona',
  '/pricing': 'Pricing — Remona',
  '/cene': 'Pricing — Remona',
  '/docs': 'Docs — Remona',
  '/dokumentacija': 'Docs — Remona',
  '/gallery': 'Gallery — Remona',
  '/claim': 'Claim your free demo — Remona',
  '/kontakt': 'Claim your free demo — Remona',
  '/contact': 'Contact — Remona',
  '/pre-sales': 'For pre-sales — Remona',
  '/post-sales': 'For post-sales — Remona',
  '/getting-started': 'Getting started — Remona',
  '/use-cases': 'Use cases — Remona',
  '/industries': 'Industries — Remona',
};

export function Site({ path }: { path: string }) {
  const clean = path.replace(/\/+$/, '') || '/';
  const solution = clean.match(/^\/solutions\/([^/]+)$/);
  const industry = clean.match(/^\/industries\/([^/]+)$/);
  const portal = clean.match(/^\/portal\/([^/]+)$/);
  const trust = clean.match(/^\/trust\/([^/]+)$/);
  const dynamicTitle = solution
    ? `${SOLUTION_MAP[decodeURIComponent(solution[1])]?.label || 'Use case'} — Remona`
    : industry
      ? `${INDUSTRY_MAP[decodeURIComponent(industry[1])]?.label || 'Industry'} — Remona`
      : '';
  React.useEffect(() => {
    if (portal || trust) return;
    document.title = dynamicTitle || TITLES[clean] || 'Remona — live AI agents that demo and onboard users';
  }, [clean, dynamicTitle, portal, trust]);

  if (clean === '/how-it-works' || clean === '/kako-radi') return <SiteHow />;
  if (clean === '/pricing' || clean === '/cene') return <SitePricing />;
  if (clean === '/docs' || clean === '/dokumentacija') return <SiteDocs />;
  if (clean === '/gallery') return <SiteGallery />;
  if (clean === '/claim' || clean === '/kontakt' || clean === '/contact') return <SiteClaim />;
  if (clean === '/pre-sales') return <SitePreSales />;
  if (clean === '/post-sales') return <SitePostSales />;
  if (clean === '/getting-started') return <SiteGettingStarted />;
  if (clean === '/use-cases') return <SiteUseCases />;
  if (clean === '/industries') return <SiteIndustries />;
  if (portal) return <SitePortal slug={decodeURIComponent(portal[1])} />;
  if (trust) return <SiteTrust slug={decodeURIComponent(trust[1])} />;
  if (solution) return <SiteSolution slug={decodeURIComponent(solution[1])} />;
  if (industry) return <SiteIndustry slug={decodeURIComponent(industry[1])} />;
  return <SiteHome />;
}
