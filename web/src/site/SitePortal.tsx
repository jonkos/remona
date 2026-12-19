import React from 'react';
import { ArrowRight, ArrowUpRight, Mail, MonitorPlay } from 'lucide-react';

type PortalDemo = {
  slug: string;
  name: string;
  product?: string;
  goal?: string;
  presenter?: string;
  mode?: string;
  language?: string;
  screens?: number;
  preview_image?: string | null;
};

type Portal = {
  slug: string;
  brandName: string;
  logoUrl?: string;
  primaryColor?: string;
  accentColor?: string;
  supportEmail?: string;
  hidePoweredBy?: boolean;
};

export function SitePortal({ slug }: { slug: string }) {
  const [portal, setPortal] = React.useState<Portal | null>(null);
  const [demos, setDemos] = React.useState<PortalDemo[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');

  React.useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    fetch(`/api/portal/${encodeURIComponent(slug)}`)
      .then(async (res) => {
        if (!res.ok) throw new Error(res.status === 404 ? 'This client portal does not exist yet.' : `HTTP ${res.status}`);
        return res.json();
      })
      .then((data) => {
        if (cancelled) return;
        setPortal(data.portal || null);
        setDemos(Array.isArray(data.demos) ? data.demos : []);
        if (data.portal?.brandName) document.title = `${data.portal.brandName} — product demos`;
      })
      .catch((err) => {
        if (!cancelled) setError(String((err as Error)?.message || err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  const brand = portal?.brandName || 'Product demos';
  const primary = portal?.primaryColor || '#09090b';
  const accent = portal?.accentColor || '#5b4bff';
  const style = {
    '--portal-primary': primary,
    '--portal-accent': accent,
  } as React.CSSProperties;

  return (
    <div className="site portal" style={style}>
      <header className="portal-header">
        <div className="site-shell portal-header-inner">
          <a className="portal-brand" href={`/portal/${encodeURIComponent(slug)}`}>
            {portal?.logoUrl ? <img className="portal-logo" src={portal.logoUrl} alt="" /> : <span className="portal-brand-mark" aria-hidden />}
            <span>{brand}</span>
          </a>
          <div className="portal-header-actions">
            {portal?.supportEmail && (
              <a className="portal-mail" href={`mailto:${portal.supportEmail}`}>
                <Mail size={15} /> {portal.supportEmail}
              </a>
            )}
            <a className="site-btn site-btn-sm site-btn-dark portal-primary-btn" href="#demos">
              See demos <ArrowRight size={15} />
            </a>
          </div>
        </div>
      </header>

      <main>
        <section className="portal-hero">
          <div className="site-shell">
            <div className="portal-eyebrow">{portal?.hidePoweredBy ? 'Demo portal' : 'Demo portal · powered by Remona'}</div>
            <h1>See {brand} in action.</h1>
            <p className="portal-lead">
              Talk to a live AI agent that walks through the product by voice, answers your questions
              and helps you decide what to do next. Pick a demo below and try it in your browser.
            </p>
            <div className="portal-hero-meta">
              {portal?.supportEmail && (
                <span>
                  <Mail size={15} /> Questions? <a href={`mailto:${portal.supportEmail}`}>{portal.supportEmail}</a>
                </span>
              )}
              <span className="portal-count">{demos.length} live {demos.length === 1 ? 'demo' : 'demos'}</span>
            </div>
          </div>
        </section>

        <section className="site-section" id="demos">
          <div className="site-shell">
            {loading ? (
              <p className="site-gallery-state">Loading demos…</p>
            ) : error ? (
              <div className="site-gallery-empty">
                <span className="site-listing-kicker">Portal unavailable</span>
                <h2>We could not find this portal.</h2>
                <p>{error}</p>
                <div className="site-gallery-empty-actions">
                  <a className="site-btn site-btn-dark" href="/gallery">
                    Browse the public gallery
                  </a>
                </div>
              </div>
            ) : demos.length === 0 ? (
              <div className="site-gallery-empty">
                <span className="site-listing-kicker">Demos coming soon</span>
                <h2>No public demos are listed yet.</h2>
                <p>
                  {brand} has not published a demo in this portal yet. Check back soon, or get in touch at{' '}
                  {portal?.supportEmail || 'the contact address on their website'}.
                </p>
              </div>
            ) : (
              <div className="site-gallery-grid">
                {demos.map((demo) => (
                  <article className="site-gallery-card" key={demo.slug}>
                    <a className={`site-gallery-shot ${demo.preview_image ? 'has-image' : ''}`} href={`/d/${encodeURIComponent(demo.slug)}`}>
                      <div className="site-gallery-placeholder">
                        <MonitorPlay size={34} />
                        <span>{demo.mode === 'mapped' ? 'Mapped demo' : 'Live product demo'}</span>
                      </div>
                      {demo.preview_image && (
                        <img
                          className="site-gallery-img"
                          src={demo.preview_image}
                          alt={`${demo.name} preview`}
                          loading="lazy"
                          onError={(e) => {
                            e.currentTarget.style.display = 'none';
                          }}
                        />
                      )}
                      <span className="site-gallery-open">Try it live</span>
                    </a>
                    <div className="site-gallery-body">
                      <div className="site-listing-kicker">{demo.product || demo.name}</div>
                      <h2>{demo.name}</h2>
                      <p>{demo.goal || 'A guided product tour with a voice agent.'}</p>
                      <div className="site-gallery-actions">
                        <a className="site-btn site-btn-dark site-btn-sm" href={`/d/${encodeURIComponent(demo.slug)}`}>
                          Try demo <ArrowUpRight size={15} />
                        </a>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        </section>
      </main>

      <footer className="portal-footer">
        <div className="site-shell portal-footer-inner">
          <div>
            <strong>{brand}</strong>
            <span>Product demos, answered live.</span>
          </div>
          <div className="portal-footer-right">
            {portal?.supportEmail && <a href={`mailto:${portal.supportEmail}`}>{portal.supportEmail}</a>}
            {!portal?.hidePoweredBy && (
              <a href="/">
                Powered by Remona <ArrowUpRight size={13} />
              </a>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
}
