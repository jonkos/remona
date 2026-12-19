import React from 'react';
import { ArrowRight, ArrowUpRight, Menu, X } from 'lucide-react';
import { INDUSTRIES, SOLUTIONS } from './content';

export const siteNav = [
  { href: '/how-it-works', label: 'How it works' },
  { href: '/pricing', label: 'Pricing' },
  { href: '/docs', label: 'Docs' },
  { href: '/showcase', label: 'Showcase' },
  { href: '/gallery', label: 'Gallery' },
];

export function SiteLogo({ light = false }: { light?: boolean }) {
  return (
    <a className={`site-logo ${light ? 'light' : ''}`} href="/" aria-label="Remona — home">
      <span className="site-logo-mark" aria-hidden />
      <span>Remona</span>
    </a>
  );
}

function NavMenu({ label, items, href }: { label: string; items: { href: string; label: string; sub?: string }[]; href: string }) {
  return (
    <details className="site-nav-menu">
      <summary>{label}</summary>
      <div className="site-dropdown">
        {items.map((item) => (
          <a key={item.href} href={item.href}>
            <b>{item.label}</b>
            {item.sub && <span>{item.sub}</span>}
          </a>
        ))}
        <a className="site-dropdown-all" href={href}>
          View all <ArrowRight size={14} />
        </a>
      </div>
    </details>
  );
}

export function SiteHeader() {
  const [open, setOpen] = React.useState(false);
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <header className="site-header">
      <div className="site-shell site-header-inner">
        <SiteLogo />
        <nav className="site-nav" aria-label="Main navigation">
          <a href="/how-it-works">How it works</a>
          <NavMenu
            label="Use cases"
            href="/use-cases"
            items={SOLUTIONS.map((s) => ({ href: `/solutions/${s.slug}`, label: s.label, sub: s.headline }))}
          />
          <NavMenu
            label="Industries"
            href="/industries"
            items={INDUSTRIES.map((i) => ({ href: `/industries/${i.slug}`, label: i.label, sub: i.headline }))}
          />
          <a href="/pricing">Pricing</a>
          <a href="/docs">Docs</a>
          <a href="/showcase">Showcase</a>
          <a href="/gallery">Gallery</a>
        </nav>
        <div className="site-header-actions">
          <a className="site-nav-login" href="/admin">
            Log in
          </a>
          <a className="site-btn site-btn-sm site-btn-dark" href="/claim">
            Claim your free demo <ArrowRight size={16} />
          </a>
        </div>
        <button
          type="button"
          className="site-menu-btn"
          aria-label={open ? 'Close menu' : 'Open menu'}
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? <X size={22} /> : <Menu size={22} />}
        </button>
      </div>
      {open && (
        <div className="site-mobile-menu">
          <div className="site-mobile-group">
            <div className="site-mobile-label">Product</div>
            <a href="/how-it-works" onClick={() => setOpen(false)}>How it works</a>
            <a href="/pre-sales" onClick={() => setOpen(false)}>For pre-sales</a>
            <a href="/post-sales" onClick={() => setOpen(false)}>For post-sales</a>
            <a href="/getting-started" onClick={() => setOpen(false)}>Getting started</a>
            <a href="/pricing" onClick={() => setOpen(false)}>Pricing</a>
            <a href="/showcase" onClick={() => setOpen(false)}>Showcase</a>
            <a href="/gallery" onClick={() => setOpen(false)}>Gallery</a>
          </div>
          <div className="site-mobile-group">
            <div className="site-mobile-label">Use cases</div>
            {SOLUTIONS.map((s) => (
              <a key={s.slug} href={`/solutions/${s.slug}`} onClick={() => setOpen(false)}>
                {s.label}
              </a>
            ))}
            <a href="/use-cases" onClick={() => setOpen(false)}>All use cases</a>
          </div>
          <div className="site-mobile-group">
            <div className="site-mobile-label">Industries</div>
            {INDUSTRIES.map((i) => (
              <a key={i.slug} href={`/industries/${i.slug}`} onClick={() => setOpen(false)}>
                {i.label}
              </a>
            ))}
            <a href="/industries" onClick={() => setOpen(false)}>All industries</a>
          </div>
          <div className="site-mobile-group">
            <div className="site-mobile-label">Developers</div>
            <a href="/docs" onClick={() => setOpen(false)}>Docs</a>
            <a href="/docs#api" onClick={() => setOpen(false)}>API v1</a>
            <a href="/docs#mcp" onClick={() => setOpen(false)}>MCP</a>
            <a href="/admin" onClick={() => setOpen(false)}>Log in</a>
          </div>
          <a className="site-btn site-btn-accent" href="/claim" onClick={() => setOpen(false)}>
            Claim your free demo <ArrowRight size={17} />
          </a>
        </div>
      )}
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="site-shell">
        <div className="site-footer-top">
          <div className="site-footer-brand">
            <SiteLogo light />
            <p>Live AI agents that demo and onboard users on your real product. Remona learns from your docs and a test account, then guides each visitor by voice and leaves your team the lead.</p>
            <a className="site-btn site-btn-lime site-btn-sm" href="/d/showcase-acme">
              Talk to Remona <ArrowUpRight size={16} />
            </a>
          </div>
          <div className="site-footer-cols">
            <div>
              <div className="site-footer-title">Product</div>
              <a href="/how-it-works">How it works</a>
              <a href="/pre-sales">For pre-sales</a>
              <a href="/post-sales">For post-sales</a>
              <a href="/getting-started">Getting started</a>
              <a href="/pricing">Pricing</a>
              <a href="/showcase">Showcase</a>
              <a href="/gallery">Gallery</a>
              <a href="/docs">Docs</a>
            </div>
            <div>
              <div className="site-footer-title">Use cases</div>
              {SOLUTIONS.map((s) => (
                <a key={s.slug} href={`/solutions/${s.slug}`}>{s.label}</a>
              ))}
            </div>
            <div>
              <div className="site-footer-title">Industries</div>
              {INDUSTRIES.map((i) => (
                <a key={i.slug} href={`/industries/${i.slug}`}>{i.label}</a>
              ))}
            </div>
            <div>
              <div className="site-footer-title">Developers &amp; company</div>
              <a href="/docs#embed">Embed</a>
              <a href="/docs#api">API v1</a>
              <a href="/docs#mcp">MCP</a>
              <a href="/docs#sandbox">Sandbox</a>
              <a href="/docs#self-host">Self-host</a>
              <a href="/admin">Sign in</a>
              <a href="/claim">Contact</a>
            </div>
          </div>
        </div>
        <div className="site-footer-bottom">
          <span>© {new Date().getFullYear()} Remona</span>
          <span>Remona is an AI agent. Conversations are saved as text.</span>
        </div>
      </div>
    </footer>
  );
}

export function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="site">
      <a className="site-skip" href="#main-content">
        Skip to content
      </a>
      <SiteHeader />
      <main id="main-content" tabIndex={-1}>
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}

export function SectionHead({
  eyebrow,
  title,
  lead,
  align = 'split',
}: {
  eyebrow?: string;
  title: React.ReactNode;
  lead?: React.ReactNode;
  align?: 'split' | 'center';
}) {
  return (
    <div className={`site-section-head ${align === 'center' ? 'center' : ''}`}>
      {eyebrow && <div className="site-eyebrow">{eyebrow}</div>}
      <h2 className="site-h2">{title}</h2>
      {lead && <p className="site-lead">{lead}</p>}
    </div>
  );
}

export function SiteCtaBand({
  title = 'Your first 300 minutes are free.',
  body = 'Test one workflow with real users. All we need is access to your product: a test account and the flow you want people to finish.',
}: {
  title?: React.ReactNode;
  body?: string;
}) {
  return (
    <section className="site-section site-cta-section">
      <div className="site-shell">
        <div className="site-cta-band">
          <div className="site-cta-copy">
            <div className="site-eyebrow light">Ready to go live?</div>
            <h2>{title}</h2>
            <p>{body}</p>
            <ul className="site-cta-points">
              <li>All we need is access to your product</li>
              <li>We build the first version with you</li>
              <li>Change it whenever you like from the dashboard</li>
            </ul>
          </div>
          <div className="site-cta-actions">
            <a className="site-btn site-btn-lime site-btn-lg" href="/claim">
              Claim your free demo <ArrowRight size={18} />
            </a>
            <a className="site-btn site-btn-outline-light site-btn-lg" href="/showcase">
              See a demo
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
