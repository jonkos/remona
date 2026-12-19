import React from 'react';
import { ArrowUpRight, Check, FileText, LockKeyhole, Mail, MessageSquare, ShieldCheck } from 'lucide-react';
import { SiteLayout } from './ui';

type TrustDocumentItem = {
  id: string;
  slug: string;
  title: string;
  description: string;
  category: string;
  gate: 'public' | 'email' | 'nda';
  ndaText?: string;
  available: boolean;
  updatedAt: string;
};

type TrustData = {
  slug: string;
  headline: string;
  intro: string;
  contactEmail: string | null;
  documents: TrustDocumentItem[];
};

type AccessResult = {
  document?: {
    id: string;
    title: string;
    description: string;
    category: string;
    gate: 'public' | 'email' | 'nda';
    content?: string;
    url?: string;
  };
  access?: { eventId: string; granted: boolean; at: string; gate: string; ndaAccepted: boolean; signerName?: string };
};

function gateLabel(gate: TrustDocumentItem['gate']): string {
  if (gate === 'nda') return 'Email + NDA';
  if (gate === 'email') return 'Email required';
  return 'Public';
}

export function SiteTrust({ slug }: { slug: string }) {
  const [trust, setTrust] = React.useState<TrustData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');
  const [question, setQuestion] = React.useState('');
  const [contact, setContact] = React.useState({ email: '', name: '', company: '' });
  const [asking, setAsking] = React.useState(false);
  const [answer, setAnswer] = React.useState<{ answer: string; answered: boolean; requestId: string } | null>(null);
  const [askError, setAskError] = React.useState('');

  const [selected, setSelected] = React.useState<TrustDocumentItem | null>(null);
  const [accessForm, setAccessForm] = React.useState({ email: '', name: '', company: '', signerName: '', ndaAccepted: false });
  const [accessing, setAccessing] = React.useState(false);
  const [accessError, setAccessError] = React.useState('');
  const [accessResult, setAccessResult] = React.useState<AccessResult | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    fetch(`/api/trust/${encodeURIComponent(slug)}`)
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || (res.status === 404 ? 'This Trust Center does not exist yet.' : `HTTP ${res.status}`));
        return data;
      })
      .then((data) => {
        if (cancelled) return;
        const next: TrustData = data.trust;
        setTrust(next);
        if (next?.headline) document.title = `${next.headline} — Remona`;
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

  const ask = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = question.trim();
    if (!text) return;
    setAsking(true);
    setAskError('');
    setAnswer(null);
    try {
      const res = await fetch(`/api/trust/${encodeURIComponent(slug)}/ask`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: text,
          ...(contact.email.trim() ? { email: contact.email.trim() } : {}),
          ...(contact.name.trim() ? { name: contact.name.trim() } : {}),
          ...(contact.company.trim() ? { company: contact.company.trim() } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setAnswer({ answer: data.answer, answered: Boolean(data.answered), requestId: data.requestId });
    } catch (err) {
      setAskError(String((err as Error)?.message || err));
    } finally {
      setAsking(false);
    }
  };

  const choose = (doc: TrustDocumentItem) => {
    setSelected(doc);
    setAccessError('');
    setAccessResult(null);
    setAccessForm((prev) => ({
      ...prev,
      email: prev.email || contact.email,
      name: prev.name || contact.name,
      company: prev.company || contact.company,
      signerName: prev.signerName || prev.name || contact.name,
      ndaAccepted: false,
    }));
  };

  const access = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    setAccessing(true);
    setAccessError('');
    setAccessResult(null);
    try {
      const res = await fetch(
        `/api/trust/${encodeURIComponent(slug)}/documents/${encodeURIComponent(selected.id)}/access`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...(accessForm.email.trim() ? { email: accessForm.email.trim() } : {}),
            ...(accessForm.name.trim() ? { name: accessForm.name.trim() } : {}),
            ...(accessForm.company.trim() ? { company: accessForm.company.trim() } : {}),
            ...(accessForm.signerName.trim() ? { signerName: accessForm.signerName.trim() } : {}),
            ndaAccepted: accessForm.ndaAccepted,
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setAccessResult(data);
    } catch (err) {
      setAccessError(String((err as Error)?.message || err));
    } finally {
      setAccessing(false);
    }
  };

  if (loading) {
    return (
      <SiteLayout>
        <section className="site-section trust-shell">
          <div className="site-shell trust-state">Loading the Trust Center…</div>
        </section>
      </SiteLayout>
    );
  }

  if (error || !trust) {
    return (
      <SiteLayout>
        <section className="site-section trust-shell">
          <div className="site-shell trust-state">
            <ShieldCheck size={36} />
            <h1>Trust Center unavailable</h1>
            <p>{error || 'This Trust Center does not exist yet.'}</p>
            <a className="site-btn site-btn-dark" href="/">Back to Remona</a>
          </div>
        </section>
      </SiteLayout>
    );
  }

  const publicDocs = trust.documents;

  return (
    <SiteLayout>
      <section className="trust-shell">
        <div className="site-shell">
          <div className="trust-hero">
            <div className="site-eyebrow">Trust Center</div>
            <h1>{trust.headline}</h1>
            <p className="site-lead">{trust.intro}</p>
            {trust.contactEmail && (
              <a className="trust-contact" href={`mailto:${trust.contactEmail}`}>
                <Mail size={16} /> {trust.contactEmail}
              </a>
            )}
          </div>

          <div className="trust-grid">
            <section className="trust-card">
              <div className="trust-card-head">
                <span className="trust-icon"><MessageSquare size={18} /></span>
                <div>
                  <h2>Ask the Trust Center agent</h2>
                  <p>Security, privacy and compliance questions answered from approved knowledge only.</p>
                </div>
              </div>
              <form className="site-claim-form trust-form" onSubmit={ask}>
                <label>
                  <span>Your question</span>
                  <textarea
                    required
                    rows={4}
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    placeholder="Where is data stored, how is it encrypted, and do you have a SOC 2 report?"
                  />
                </label>
                <div className="trust-contact-grid">
                  <label>
                    <span>Work email (optional)</span>
                    <input type="email" value={contact.email} onChange={(e) => setContact({ ...contact, email: e.target.value })} placeholder="you@company.com" />
                  </label>
                  <label>
                    <span>Name (optional)</span>
                    <input value={contact.name} onChange={(e) => setContact({ ...contact, name: e.target.value })} placeholder="Your name" />
                  </label>
                  <label>
                    <span>Company (optional)</span>
                    <input value={contact.company} onChange={(e) => setContact({ ...contact, company: e.target.value })} placeholder="Company" />
                  </label>
                </div>
                {askError && <div className="site-form-error">{askError}</div>}
                <button type="submit" className="site-btn site-btn-accent site-submit" disabled={asking}>
                  {asking ? 'Checking approved knowledge…' : 'Ask the Trust Center'}
                </button>
                <p className="site-form-fine">Answers come only from this workspace's approved security and compliance knowledge. Questions are logged for follow-up.</p>
              </form>
              {answer && (
                <div className={`trust-answer ${answer.answered ? '' : 'unknown'}`} aria-live="polite">
                  <div className="trust-answer-label">
                    {answer.answered ? <Check size={15} /> : <ShieldCheck size={15} />}
                    {answer.answered ? 'Answer' : 'Not in the approved knowledge yet'}
                  </div>
                  <div className="trust-answer-text">{answer.answer}</div>
                  {!answer.answered && trust.contactEmail && (
                    <a className="trust-answer-contact" href={`mailto:${trust.contactEmail}`}>
                      Contact {trust.contactEmail}
                    </a>
                  )}
                </div>
              )}
            </section>

            <section className="trust-card">
              <div className="trust-card-head">
                <span className="trust-icon"><FileText size={18} /></span>
                <div>
                  <h2>Documents</h2>
                  <p>Reports, policies and questionnaires available on request.</p>
                </div>
              </div>
              {publicDocs.length === 0 ? (
                <p className="trust-empty">No documents have been published yet. Ask a question or contact us directly.</p>
              ) : (
                <div className="trust-docs">
                  {publicDocs.map((doc) => (
                    <article key={doc.id} className={`trust-doc ${selected?.id === doc.id ? 'selected' : ''}`}>
                      <div className="trust-doc-top">
                        <span className="trust-doc-category">{doc.category}</span>
                        <span className={`trust-gate ${doc.gate}`}>{gateLabel(doc.gate)}</span>
                      </div>
                      <h3>{doc.title}</h3>
                      {doc.description && <p>{doc.description}</p>}
                      <div className="trust-doc-actions">
                        <button type="button" className="site-btn site-btn-sm site-btn-dark" onClick={() => choose(doc)}>
                          {doc.gate === 'public' ? 'View document' : doc.gate === 'nda' ? 'Request under NDA' : 'Request by email'}
                          <ArrowUpRight size={15} />
                        </button>
                        {!doc.available && <span className="trust-doc-note">Request access</span>}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </div>

          {selected && (
            <section className="trust-card trust-access" aria-live="polite">
              <div className="trust-card-head">
                <span className="trust-icon"><LockKeyhole size={18} /></span>
                <div>
                  <h2>{selected.title}</h2>
                  <p>{selected.description || selected.category}</p>
                </div>
                <button type="button" className="trust-close" onClick={() => { setSelected(null); setAccessResult(null); setAccessError(''); }}>
                  Close
                </button>
              </div>

              {accessResult ? (
                <div className="trust-document-result">
                  <div className="trust-answer-label"><Check size={15} /> Access granted</div>
                  {accessResult.document?.content && (
                    <div className="trust-doc-content">{accessResult.document.content}</div>
                  )}
                  {accessResult.document?.url && (
                    <a className="site-btn site-btn-accent" href={accessResult.document.url} target="_blank" rel="noreferrer">
                      Open document <ArrowUpRight size={16} />
                    </a>
                  )}
                  {!accessResult.document?.content && !accessResult.document?.url && (
                    <p className="trust-empty">Access was recorded. Our team will follow up with the document.</p>
                  )}
                </div>
              ) : (
                <form className="site-claim-form trust-form" onSubmit={access}>
                  {selected.gate !== 'public' && (
                    <div className="trust-contact-grid">
                      <label>
                        <span>Work email</span>
                        <input
                          required
                          type="email"
                          value={accessForm.email}
                          onChange={(e) => setAccessForm({ ...accessForm, email: e.target.value })}
                          placeholder="you@company.com"
                        />
                      </label>
                      <label>
                        <span>Name</span>
                        <input value={accessForm.name} onChange={(e) => setAccessForm({ ...accessForm, name: e.target.value })} placeholder="Your name" />
                      </label>
                      <label>
                        <span>Company</span>
                        <input value={accessForm.company} onChange={(e) => setAccessForm({ ...accessForm, company: e.target.value })} placeholder="Company" />
                      </label>
                    </div>
                  )}
                  {selected.gate === 'nda' && (
                    <>
                      <div className="trust-nda">
                        <div className="trust-nda-title">Non-disclosure agreement</div>
                        <div className="trust-nda-text">{selected.ndaText}</div>
                      </div>
                      <label>
                        <span>Signer name</span>
                        <input
                          value={accessForm.signerName}
                          onChange={(e) => setAccessForm({ ...accessForm, signerName: e.target.value })}
                          placeholder="Full name"
                        />
                      </label>
                      <label className="trust-check">
                        <input
                          type="checkbox"
                          checked={accessForm.ndaAccepted}
                          onChange={(e) => setAccessForm({ ...accessForm, ndaAccepted: e.target.checked })}
                        />
                        <span>I have read and accept the NDA on behalf of my organisation.</span>
                      </label>
                    </>
                  )}
                  {accessError && <div className="site-form-error">{accessError}</div>}
                  <button type="submit" className="site-btn site-btn-accent site-submit" disabled={accessing}>
                    {accessing ? 'Checking access…' : selected.gate === 'public' ? 'Open document' : selected.gate === 'nda' ? 'Accept NDA and view document' : 'Send request and view document'}
                  </button>
                  <p className="site-form-fine">Access is logged with your contact details so our team can follow up.</p>
                </form>
              )}
            </section>
          )}
        </div>
      </section>
    </SiteLayout>
  );
}
