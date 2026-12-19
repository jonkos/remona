import React from 'react';
import { Admin } from './Admin';
import { Host } from './Host';
import { Widget } from './Widget';
import { Site } from './site/Site';
import { SiteHelp } from './site/SiteHelp';

function parseRoute(
  pathname: string
):
  | { name: 'site'; path: string }
  | { name: 'admin' }
  | { name: 'demo'; flowKey: string }
  | { name: 'host'; flowKey: string }
  | { name: 'help'; slug: string; embed: boolean } {
  const clean = pathname.replace(/\/+$/, '') || '/';
  const sitePaths = new Set([
    '/',
    '/kako-radi',
    '/how-it-works',
    '/cene',
    '/pricing',
    '/dokumentacija',
    '/docs',
    '/gallery',
    '/claim',
    '/kontakt',
  ]);
  if (sitePaths.has(clean)) return { name: 'site', path: clean };
  const meet = pathname.match(/^\/meet\/([^/]+)\/?$/);
  if (meet) return { name: 'host', flowKey: decodeURIComponent(meet[1]) };
  const d = pathname.match(/^\/d\/([^/]+)\/?$/);
  if (d) return { name: 'demo', flowKey: decodeURIComponent(d[1]) };
  const m = pathname.match(/^\/demo\/([^/]+)\/?$/);
  if (m) return { name: 'demo', flowKey: decodeURIComponent(m[1]) };
  const help = pathname.match(/^\/help\/([^/]+)(?:\/embed)?\/?$/);
  if (help) {
    const embed = Boolean(pathname.match(/\/embed\/?$/)) || new URLSearchParams(window.location.search).get('embed') === '1';
    return { name: 'help', slug: decodeURIComponent(help[1]), embed };
  }
  if (clean === '/admin' || clean === '/dashboard' || clean.startsWith('/admin/') || clean.startsWith('/dashboard/')) {
    return { name: 'admin' };
  }
  return { name: 'site', path: clean };
}

export function App() {
  const [path, setPath] = React.useState(() => window.location.pathname);

  React.useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const route = parseRoute(path);
  if (route.name === 'site') return <Site path={route.path} />;
  if (route.name === 'demo') return <Widget flowKey={route.flowKey} />;
  if (route.name === 'host') return <Host flowKey={route.flowKey} />;
  if (route.name === 'help') return <SiteHelp slug={route.slug} embed={route.embed} />;
  return <Admin />;
}
