import React from 'react';
import { ArrowUpRight, BookOpen, CheckCircle2, HelpCircle, Layers } from 'lucide-react';
import { SiteLayout } from './ui';

type HelpDocSection = { id: string; heading: string; body: string; bullets?: string[] };
type HelpDocStep = { id: string; title: string; body: string; image?: string; caption?: string };
type HelpDocFaq = { question: string; answer: string; source?: string };
type HelpDocPayload = {
  id: string;
  slug: string;
  title: string;
  kind: 'article' | 'onboarding' | 'faq';
  summary: string;
  sections: HelpDocSection[];
  steps: HelpDocStep[];
  faq: HelpDocFaq[];
  language?: string;
  updatedAt: string;
  publishedAt?: string;
  viewCount?: number;
};
type HelpDemo = { slug: string; name: string; product?: string; url: string };

const KIND_LABEL: Record<string, string> = {
  article: 'Help article',
  onboarding: 'Onboarding guide',
  faq: 'FAQ',
};

function formatDate(value?: string): string {
  if (!value) return '';
  try {
    return new Date(value).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  } catch {
    return value;
  }
}

export function SiteHelp({ slug, embed = false }: { slug: string; embed?: boolean }) {
  const [doc, setDoc] = React.useState<HelpDocPayload | null>(null);
  const [demo, setDemo] = React.useState<HelpDemo | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');

  React.useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    fetch(`/api/public/help/${encodeURIComponent(slug)}`)
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        return data;
      })
      .then((data) => {
        if (cancelled) return;
        setDoc(data.doc || null);
        setDemo(data.demo || null);
        document.title = `${data.doc?.title || 'Help center'} — Remona`;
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

  const body = loading ? (
    <div className="site-help-state">Loading help guide…</div>
  ) : error || !doc ? (
    <div className="site-help-state site-help-missing">
      <span className="site-listing-kicker">Not available</span>
      <h1>This help guide is not published.</h1>
      <p>{error && error !== 'help doc not found' ? `Could not load it (${error}).` : 'The guide may be a draft or the link may have changed.'}</p>
      {!embed && (
        <a className="site-btn site-btn-dark" href="/">
          Back to Remona
        </a>
      )}
    </div>
  ) : (
    <>
      <header className="site-help-hero">
        <div className="site-shell">
          <div className="site-eyebrow">{KIND_LABEL[doc.kind] || 'Help center'}</div>
          <h1>{doc.title}</h1>
          {doc.summary && <p className="site-help-summary">{doc.summary}</p>}
          <div className="site-help-meta">
            <span>
              <BookOpen size={14} /> {KIND_LABEL[doc.kind] || 'Help article'}
            </span>
            {doc.updatedAt && <span>Updated {formatDate(doc.updatedAt)}</span>}
            {doc.faq.length > 0 && <span>{doc.faq.length} answers</span>}
            {doc.steps.length > 0 && <span>{doc.steps.length} steps</span>}
          </div>
          {demo && (
            <a className="site-btn site-btn-dark site-help-demo-cta" href={demo.url}>
              Try {demo.product || 'the live demo'} live <ArrowUpRight size={16} />
            </a>
          )}
        </div>
      </header>

      <div className="site-shell site-help-layout">
        <div className="site-help-main">
          {doc.sections.map((section) => (
            <section className="site-help-section" key={section.id} id={section.id}>
              <h2>{section.heading}</h2>
              {section.body && <p>{section.body}</p>}
              {section.bullets && section.bullets.length > 0 && (
                <ul className="site-help-bullets">
                  {section.bullets.map((bullet, index) => (
                    <li key={index}>
                      <CheckCircle2 size={16} /> <span>{bullet}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}

          {doc.steps.length > 0 && (
            <section className="site-help-section" id="steps">
              <h2>{doc.kind === 'onboarding' ? 'Get started step by step' : 'Step-by-step walkthrough'}</h2>
              <div className="site-help-steps">
                {doc.steps.map((step, index) => (
                  <article className="site-help-step" key={step.id}>
                    <div className="site-help-step-num">{String(index + 1).padStart(2, '0')}</div>
                    <div className="site-help-step-body">
                      <h3>{step.title}</h3>
                      {step.image && (
                        <img
                          className="site-help-step-image"
                          src={step.image}
                          alt={step.caption || step.title}
                          loading="lazy"
                          onError={(e) => {
                            e.currentTarget.style.display = 'none';
                          }}
                        />
                      )}
                      {step.body && <p>{step.body}</p>}
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}

          {doc.faq.length > 0 && (
            <section className="site-help-section" id="faq">
              <div className="site-help-section-head">
                <div>
                  <div className="site-eyebrow">Frequently asked</div>
                  <h2>Quick answers</h2>
                </div>
                <HelpCircle size={22} />
              </div>
              <div className="site-help-faq-list">
                {doc.faq.map((item, index) => (
                  <details className="site-help-faq" key={`${item.question}-${index}`} open={index === 0}>
                    <summary>{item.question}</summary>
                    <p>{item.answer}</p>
                  </details>
                ))}
              </div>
            </section>
          )}
        </div>

        {!embed && (
          <aside className="site-help-aside">
            <div className="site-help-toc">
              <div className="site-eyebrow">On this page</div>
              <a href="#overview">Overview</a>
              {doc.sections.slice(1).map((section) => (
                <a key={section.id} href={`#${section.id}`}>{section.heading}</a>
              ))}
              {doc.steps.length > 0 && <a href="#steps">Step-by-step walkthrough</a>}
              {doc.faq.length > 0 && <a href="#faq">FAQ</a>}
            </div>
            <div className="site-help-aside-card">
              <span className="site-help-aside-icon"><Layers size={18} /></span>
              <h3>Want to see it live?</h3>
              <p>Let Remona walk you through {demo?.product || demo?.name || 'the product'} by voice, answer questions from approved knowledge and leave the team your details.</p>
              <a className="site-btn site-btn-dark site-btn-sm" href={demo?.url || '/gallery'}>
                {demo ? 'Open live demo' : 'Browse demos'} <ArrowUpRight size={15} />
              </a>
            </div>
          </aside>
        )}
      </div>
    </>
  );

  if (embed) {
    return (
      <div className="site site-help-embed">
        <div className="site-help-embed-inner">{body}</div>
      </div>
    );
  }

  return <SiteLayout>{body}</SiteLayout>;
}
