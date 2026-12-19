import React from 'react';
import { ArrowRight, ArrowUpRight, Layers, MonitorPlay } from 'lucide-react';
import { SiteCtaBand, SiteLayout } from './ui';

type GalleryDemo = {
  slug: string;
  name: string;
  product?: string;
  goal?: string;
  presenter?: string;
  mode?: string;
  language?: string;
  screens?: number;
  preview_image?: string | null;
  url: string;
  portal?: { slug: string; name: string } | null;
  marketplace?: { category?: string; tags?: string[]; description?: string; author?: string; featured?: boolean; installs?: number } | null;
  author?: { displayName?: string; verified?: boolean; website?: string } | null;
  rating?: { average?: number; count?: number } | null;
};

type GalleryCollection = {
  id: string;
  name: string;
  description?: string;
  featured?: boolean;
  templates: GalleryDemo[];
};

export function SiteGallery() {
  const [demos, setDemos] = React.useState<GalleryDemo[]>([]);
  const [collections, setCollections] = React.useState<GalleryCollection[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');

  React.useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetch('/api/gallery').then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      }),
      fetch('/api/marketplace/collections')
        .then(async (res) => (res.ok ? res.json() : { collections: [] }))
        .catch(() => ({ collections: [] })),
    ])
      .then(([galleryData, collectionData]) => {
        if (cancelled) return;
        setDemos(Array.isArray(galleryData.demos) ? galleryData.demos : []);
        setCollections(Array.isArray(collectionData.collections) ? collectionData.collections : []);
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
  }, []);

  return (
    <SiteLayout>
      <section className="site-page-hero">
        <div className="site-shell">
          <div className="site-eyebrow">Public gallery</div>
          <h1>Demos you can try, then fork.</h1>
          <div className="site-page-hero-bottom">
            <p className="site-lead">
              Real Remona agents built from product URLs, docs and screen recordings. Open any public demo, talk to it,
              then fork it from the dashboard as a paused draft and make it your own.
            </p>
            <div className="site-page-hero-actions">
              <a className="site-btn site-btn-dark site-btn-lg" href="/claim">
                Build your own <ArrowRight size={18} />
              </a>
              <a className="site-btn site-btn-ghost site-btn-lg" href="/showcase">
                See the showcase
              </a>
            </div>
          </div>
        </div>
      </section>

      {collections.length > 0 && (
        <section className="site-section site-collections-section">
          <div className="site-shell">
            <div className="site-eyebrow">Featured collections</div>
            <h2 className="site-collections-title">Curated packs to start from.</h2>
            <div className="site-collections-grid">
              {collections.map((collection) => (
                <article className="site-collection-card" key={collection.id}>
                  <div className="site-listing-kicker">
                    {collection.featured ? '★ Featured collection' : 'Collection'}
                  </div>
                  <h3>{collection.name}</h3>
                  {collection.description && <p>{collection.description}</p>}
                  <div className="site-collection-links">
                    {collection.templates.slice(0, 4).map((template) => (
                      <a key={template.slug} href={`/d/${encodeURIComponent(template.slug)}`}>
                        {template.name}
                      </a>
                    ))}
                  </div>
                  {collection.templates.length > 4 && (
                    <span className="site-collection-more">+{collection.templates.length - 4} more templates</span>
                  )}
                </article>
              ))}
            </div>
          </div>
        </section>
      )}

      <section className="site-section">
        <div className="site-shell">
          {loading ? (
            <p className="site-gallery-state">Loading public demos…</p>
          ) : error ? (
            <p className="site-gallery-state">Could not load the gallery ({error}). You can still open the showcase.</p>
          ) : demos.length === 0 ? (
            <div className="site-gallery-empty">
              <span className="site-listing-kicker">No public demos yet</span>
              <h2>The first listed demo will appear here.</h2>
              <p>
                A demo is published by a team from its editor: tick “List this demo in the public gallery” and it shows
                up here with a live link and a fork action. Until then, try our sample Acme session.
              </p>
              <div className="site-gallery-empty-actions">
                <a className="site-btn site-btn-dark" href="/d/showcase-acme">
                  Talk to the Acme demo <ArrowUpRight size={16} />
                </a>
                <a className="site-btn site-btn-ghost" href="/claim">
                  Claim a free demo
                </a>
              </div>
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
                    <div className="site-listing-kicker">
                      {demo.marketplace?.category || demo.product || demo.name}
                      {(demo.author?.displayName || demo.marketplace?.author)
                        ? ` · ${demo.author?.displayName || demo.marketplace?.author}`
                        : ''}
                      {demo.author?.verified && <span className="site-verified"> ✓ Verified author</span>}
                    </div>
                    <h2>{demo.name}</h2>
                    <p>{demo.marketplace?.description || demo.goal || 'A guided product tour with a voice agent.'}</p>
                    {(demo.marketplace?.tags || []).length > 0 && (
                      <div className="site-gallery-tags">
                        {(demo.marketplace?.tags || []).map((tag) => (
                          <span key={tag}>{tag}</span>
                        ))}
                      </div>
                    )}
                    <div className="site-gallery-meta">
                      {demo.presenter && <span>{demo.presenter}</span>}
                      {(demo.rating?.count || 0) > 0 && (
                        <span className="site-rating">★ {Number(demo.rating?.average || 0).toFixed(1)} ({demo.rating?.count})</span>
                      )}
                      {(demo.marketplace?.installs || 0) > 0 && <span>{demo.marketplace?.installs} installs</span>}
                      {demo.screens != null && demo.screens > 0 && (
                        <span>
                          <Layers size={13} /> {demo.screens} screens
                        </span>
                      )}
                      <span>{String(demo.language || 'en').toUpperCase()}</span>
                      {demo.portal && (
                        <a className="site-gallery-portal" href={`/portal/${encodeURIComponent(demo.portal.slug)}`}>
                          More from {demo.portal.name}
                        </a>
                      )}
                    </div>
                    <div className="site-gallery-actions">
                      <a className="site-btn site-btn-dark site-btn-sm" href={`/d/${encodeURIComponent(demo.slug)}`}>
                        Try demo <ArrowUpRight size={15} />
                      </a>
                      <a className="site-btn site-btn-ghost site-btn-sm" href={`/admin?template=${encodeURIComponent(demo.slug)}`}>
                        Install private fork
                      </a>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </section>

      <SiteCtaBand
        title="Want your demo in this gallery?"
        body="Build it with us from your product URL and a test account. Publish it publicly when you are ready, or keep it private for your sales team."
      />
    </SiteLayout>
  );
}
