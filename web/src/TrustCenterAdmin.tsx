import React from 'react';
import { Download, FileText, MessageSquare, ShieldCheck } from 'lucide-react';

type TrustSettings = {
  teamId: string;
  enabled: boolean;
  slug: string;
  headline: string;
  intro: string;
  knowledge: string;
  contactEmail?: string;
  updatedAt?: string;
  updatedBy?: string;
};

type TrustDocument = {
  id: string;
  title: string;
  slug: string;
  description?: string;
  category?: string;
  gate: 'public' | 'email' | 'nda';
  content?: string;
  url?: string;
  ndaText?: string;
  updatedAt: string;
};

type TrustAccessEvent = {
  id: string;
  at: string;
  kind: 'question' | 'document_view' | 'document_denied';
  email?: string;
  name?: string;
  company?: string;
  documentId?: string;
  documentTitle?: string;
  gate?: string;
  question?: string;
  answer?: string;
  answered?: boolean;
  ndaAccepted?: boolean;
  signerName?: string;
  status?: 'open' | 'resolved';
  note?: string;
};

type TrustStats = { questions: number; unanswered: number; documentViews: number; denied: number; open: number };

type DocForm = {
  title: string;
  slug: string;
  description: string;
  category: string;
  gate: 'public' | 'email' | 'nda';
  content: string;
  url: string;
  ndaText: string;
};

const EMPTY_DOC: DocForm = {
  title: '',
  slug: '',
  description: '',
  category: 'Security',
  gate: 'public',
  content: '',
  url: '',
  ndaText: '',
};

function formatDate(value?: string): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString();
}

function gateLabel(gate: string): string {
  if (gate === 'nda') return 'NDA required';
  if (gate === 'email') return 'Email required';
  return 'Public';
}

function kindLabel(kind: string): string {
  if (kind === 'document_view') return 'Document viewed';
  if (kind === 'document_denied') return 'Document denied';
  return 'Question';
}

export function TrustCenterAdmin() {
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');
  const [message, setMessage] = React.useState('');
  const [settings, setSettings] = React.useState<TrustSettings | null>(null);
  const [documents, setDocuments] = React.useState<TrustDocument[]>([]);
  const [events, setEvents] = React.useState<TrustAccessEvent[]>([]);
  const [stats, setStats] = React.useState<TrustStats>({ questions: 0, unanswered: 0, documentViews: 0, denied: 0, open: 0 });
  const [publicUrl, setPublicUrl] = React.useState('');
  const [docForm, setDocForm] = React.useState<DocForm>(EMPTY_DOC);
  const [editingDocId, setEditingDocId] = React.useState<string | null>(null);
  const [docBusy, setDocBusy] = React.useState(false);
  const [docMessage, setDocMessage] = React.useState('');
  const [filterKind, setFilterKind] = React.useState('');
  const [filterStatus, setFilterStatus] = React.useState('');
  const [filterQuery, setFilterQuery] = React.useState('');
  const [notes, setNotes] = React.useState<Record<string, string>>({});

  const load = React.useCallback(async () => {
    setError('');
    try {
      const res = await fetch('/api/trust-center');
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      const next: TrustSettings = data.settings;
      setSettings(next);
      setDocuments(Array.isArray(data.documents) ? data.documents : []);
      setStats(data.stats || { questions: 0, unanswered: 0, documentViews: 0, denied: 0, open: 0 });
      setPublicUrl(data.publicUrl || '');
      const params = new URLSearchParams();
      if (filterKind) params.set('kind', filterKind);
      if (filterStatus) params.set('status', filterStatus);
      if (filterQuery.trim()) params.set('q', filterQuery.trim());
      params.set('limit', '200');
      const accessRes = await fetch(`/api/trust-center/access?${params.toString()}`);
      const accessData = await accessRes.json().catch(() => ({}));
      if (accessRes.ok) {
        const list: TrustAccessEvent[] = Array.isArray(accessData.events) ? accessData.events : [];
        setEvents(list);
        setStats(accessData.stats || data.stats || { questions: 0, unanswered: 0, documentViews: 0, denied: 0, open: 0 });
        setNotes((prev) => {
          const nextNotes: Record<string, string> = { ...prev };
          for (const ev of list) if (nextNotes[ev.id] === undefined) nextNotes[ev.id] = ev.note || '';
          return nextNotes;
        });
      }
    } catch (err) {
      setError(String((err as Error)?.message || err));
    } finally {
      setLoading(false);
    }
  }, [filterKind, filterStatus, filterQuery]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const saveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setMessage('');
    const res = await fetch('/api/trust-center', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        enabled: settings.enabled,
        slug: settings.slug,
        headline: settings.headline,
        intro: settings.intro,
        knowledge: settings.knowledge,
        contactEmail: settings.contactEmail || '',
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setMessage(data.error || `Could not save (HTTP ${res.status})`);
      return;
    }
    setSettings(data.settings);
    setMessage('Trust Center saved.');
    await load();
  };

  const resetDocForm = () => {
    setDocForm(EMPTY_DOC);
    setEditingDocId(null);
    setDocMessage('');
  };

  const editDocument = (doc: TrustDocument) => {
    setEditingDocId(doc.id);
    setDocForm({
      title: doc.title,
      slug: doc.slug,
      description: doc.description || '',
      category: doc.category || 'Security',
      gate: doc.gate,
      content: doc.content || '',
      url: doc.url || '',
      ndaText: doc.ndaText || '',
    });
    setDocMessage('');
  };

  const saveDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    setDocBusy(true);
    setDocMessage('');
    try {
      const payload = {
        title: docForm.title,
        slug: docForm.slug,
        description: docForm.description,
        category: docForm.category,
        gate: docForm.gate,
        content: docForm.content,
        url: docForm.url,
        ndaText: docForm.ndaText,
      };
      const res = await fetch(editingDocId ? `/api/trust-center/documents/${encodeURIComponent(editingDocId)}` : '/api/trust-center/documents', {
        method: editingDocId ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setDocMessage(editingDocId ? 'Document updated.' : 'Document added.');
      resetDocForm();
      await load();
    } catch (err) {
      setDocMessage(String((err as Error)?.message || err));
    } finally {
      setDocBusy(false);
    }
  };

  const deleteDocument = async (doc: TrustDocument) => {
    if (typeof window !== 'undefined' && !window.confirm(`Delete "${doc.title}"? Existing access history is kept.`)) return;
    const res = await fetch(`/api/trust-center/documents/${encodeURIComponent(doc.id)}`, { method: 'DELETE' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setDocMessage(data.error || `Could not delete (HTTP ${res.status})`);
      return;
    }
    if (editingDocId === doc.id) resetDocForm();
    await load();
  };

  const updateEvent = async (ev: TrustAccessEvent, patch: { status?: 'open' | 'resolved'; note?: string }) => {
    const res = await fetch(`/api/trust-center/access/${encodeURIComponent(ev.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.error || `Could not update request (HTTP ${res.status})`);
      return;
    }
    await load();
  };

  if (loading && !settings) {
    return (
      <>
        <header className="dash-head">
          <div>
            <h1>Trust Center</h1>
            <p className="dash-sub">Answer security questions from approved knowledge, gate documents and audit every request.</p>
          </div>
        </header>
        <div className="dash-card">Loading Trust Center…</div>
      </>
    );
  }

  const query = new URLSearchParams();
  if (filterKind) query.set('kind', filterKind);
  if (filterStatus) query.set('status', filterStatus);
  if (filterQuery.trim()) query.set('q', filterQuery.trim());
  const exportQuery = query.toString() ? `?${query.toString()}&format=` : '?format=';

  return (
    <>
      <header className="dash-head">
        <div>
          <h1>Trust Center</h1>
          <p className="dash-sub">Answer security and compliance questions from approved knowledge, gate documents behind email or NDA, and audit who requested what.</p>
        </div>
        <div className="dash-head-actions">
          {settings?.enabled && publicUrl && (
            <a className="dash-btn primary sm" href={publicUrl} target="_blank" rel="noreferrer">
              Open public Trust Center
            </a>
          )}
          <button type="button" className="dash-btn ghost sm" onClick={() => void load()}>Refresh</button>
        </div>
      </header>

      {error && <div className="dash-banner">⚠ {error}</div>}

      <div className="ops-summary-grid" style={{ marginBottom: 16 }}>
        <div className="ops-summary-card"><span>Questions</span><strong>{stats.questions}</strong></div>
        <div className="ops-summary-card"><span>Unanswered</span><strong>{stats.unanswered}</strong></div>
        <div className="ops-summary-card"><span>Documents viewed</span><strong>{stats.documentViews}</strong></div>
        <div className="ops-summary-card"><span>Documents denied</span><strong>{stats.denied}</strong></div>
      </div>

      {settings && (
        <div className="dash-grid2 cards">
          <section className="dash-card">
            <div className="dash-section-head">
              <h3><ShieldCheck size={17} /> Trust Center settings</h3>
            </div>
            <form className="dash-form" onSubmit={saveSettings}>
              <label className="dash-field checkbox">
                <input
                  type="checkbox"
                  checked={settings.enabled}
                  onChange={(e) => setSettings({ ...settings, enabled: e.target.checked })}
                />
                <span>Publish the public Trust Center</span>
              </label>
              <label className="dash-field">
                <span>Public slug (/trust/&lt;slug&gt;)</span>
                <input value={settings.slug} onChange={(e) => setSettings({ ...settings, slug: e.target.value })} placeholder="acme-trust" />
              </label>
              {publicUrl && (
                <div className="dash-muted small">
                  Public URL: <a className="dash-inline-link" href={publicUrl} target="_blank" rel="noreferrer">{publicUrl}</a>
                </div>
              )}
              <label className="dash-field">
                <span>Headline</span>
                <input value={settings.headline} onChange={(e) => setSettings({ ...settings, headline: e.target.value })} placeholder="Trust Center" />
              </label>
              <label className="dash-field">
                <span>Intro</span>
                <textarea rows={3} value={settings.intro} onChange={(e) => setSettings({ ...settings, intro: e.target.value })} />
              </label>
              <label className="dash-field">
                <span>Approved security &amp; compliance knowledge (the agent answers only from this)</span>
                <textarea
                  rows={10}
                  value={settings.knowledge}
                  onChange={(e) => setSettings({ ...settings, knowledge: e.target.value })}
                  placeholder="SOC 2 Type II report available under NDA. Data is encrypted in transit with TLS 1.3 and at rest with AES-256. Subprocessors: AWS, Stripe…"
                />
              </label>
              <label className="dash-field">
                <span>Contact email shown when the agent does not know</span>
                <input
                  type="email"
                  value={settings.contactEmail || ''}
                  onChange={(e) => setSettings({ ...settings, contactEmail: e.target.value })}
                  placeholder="security@example.com"
                />
              </label>
              {message && <div className="dash-muted small">{message}</div>}
              <div className="dash-rec-actions">
                <button type="submit" className="dash-btn primary sm">Save Trust Center</button>
              </div>
            </form>
          </section>

          <section className="dash-card">
            <div className="dash-section-head">
              <h3><FileText size={17} /> Documents</h3>
              <div className="dash-rec-actions">
                <button type="button" className="dash-btn sm" onClick={resetDocForm}>New document</button>
              </div>
            </div>
            {documents.length === 0 ? (
              <div className="dash-muted small">No documents yet. Add a report, security questionnaire, DPA or architecture overview.</div>
            ) : (
              <ul className="finding-list">
                {documents.map((doc) => (
                  <li key={doc.id}>
                    <div>
                      <strong>{doc.title}</strong>{' '}
                      <span className={`dash-badge ${doc.gate === 'public' ? 'light' : 'subtle'}`}>{gateLabel(doc.gate)}</span>
                      <div className="dash-muted small">
                        {doc.category || 'Document'} · slug <code>{doc.slug}</code> · {formatDate(doc.updatedAt)}
                      </div>
                    </div>
                    <div className="dash-rec-actions">
                      <button type="button" className="dash-btn sm" onClick={() => editDocument(doc)}>Edit</button>
                      <button type="button" className="dash-btn sm danger" onClick={() => void deleteDocument(doc)}>Delete</button>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            <form className="dash-form" onSubmit={saveDocument} style={{ marginTop: 16 }}>
              <div className="dash-inline-title">{editingDocId ? 'Edit document' : 'Add document'}</div>
              <label className="dash-field">
                <span>Title</span>
                <input required value={docForm.title} onChange={(e) => setDocForm({ ...docForm, title: e.target.value })} placeholder="SOC 2 Type II report" />
              </label>
              <div className="dash-field-row">
                <label className="dash-field">
                  <span>Slug (optional)</span>
                  <input value={docForm.slug} onChange={(e) => setDocForm({ ...docForm, slug: e.target.value })} placeholder="soc2-report" />
                </label>
                <label className="dash-field">
                  <span>Category</span>
                  <input value={docForm.category} onChange={(e) => setDocForm({ ...docForm, category: e.target.value })} placeholder="Security" />
                </label>
              </div>
              <label className="dash-field">
                <span>Short description</span>
                <input value={docForm.description} onChange={(e) => setDocForm({ ...docForm, description: e.target.value })} placeholder="Independent audit report" />
              </label>
              <label className="dash-field">
                <span>Gate</span>
                <select value={docForm.gate} onChange={(e) => setDocForm({ ...docForm, gate: e.target.value as DocForm['gate'] })}>
                  <option value="public">Public</option>
                  <option value="email">Email required</option>
                  <option value="nda">Email + NDA acceptance required</option>
                </select>
              </label>
              <label className="dash-field">
                <span>Document content / link (markdown or URL)</span>
                <textarea rows={4} value={docForm.content} onChange={(e) => setDocForm({ ...docForm, content: e.target.value })} placeholder="Paste the document text or leave empty and use a URL below." />
              </label>
              <label className="dash-field">
                <span>External URL (optional)</span>
                <input value={docForm.url} onChange={(e) => setDocForm({ ...docForm, url: e.target.value })} placeholder="https://…" />
              </label>
              {docForm.gate === 'nda' && (
                <label className="dash-field">
                  <span>NDA text shown before acceptance (empty = default)</span>
                  <textarea rows={4} value={docForm.ndaText} onChange={(e) => setDocForm({ ...docForm, ndaText: e.target.value })} />
                </label>
              )}
              {docMessage && <div className="dash-muted small">{docMessage}</div>}
              <div className="dash-rec-actions">
                <button type="submit" className="dash-btn primary sm" disabled={docBusy}>{docBusy ? 'Saving…' : editingDocId ? 'Save document' : 'Add document'}</button>
                {editingDocId && <button type="button" className="dash-btn sm" onClick={resetDocForm}>Cancel</button>}
              </div>
            </form>
          </section>
        </div>
      )}

      <section className="dash-card" style={{ marginTop: 16 }}>
        <div className="dash-section-head">
          <h3><MessageSquare size={17} /> Requests &amp; audit ({events.length})</h3>
          <div className="dash-rec-actions">
            <a className="dash-btn sm" href={`/api/trust-center/access/export${exportQuery}csv`}><Download size={13} /> CSV</a>
            <a className="dash-btn sm" href={`/api/trust-center/access/export${exportQuery}json`}><Download size={13} /> JSON</a>
          </div>
        </div>
        <div className="dash-key-form">
          <select value={filterKind} onChange={(e) => setFilterKind(e.target.value)} aria-label="Filter by event kind">
            <option value="">All events</option>
            <option value="question">Questions</option>
            <option value="document_view">Documents viewed</option>
            <option value="document_denied">Documents denied</option>
          </select>
          <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} aria-label="Filter by status">
            <option value="">Any status</option>
            <option value="open">Open</option>
            <option value="resolved">Resolved</option>
          </select>
          <input value={filterQuery} onChange={(e) => setFilterQuery(e.target.value)} placeholder="Search email, question, document…" />
          <button type="button" className="dash-btn sm" onClick={() => void load()}>Filter</button>
        </div>
        {events.length === 0 ? (
          <div className="dash-muted small">No requests yet. Questions and document requests from the public Trust Center appear here.</div>
        ) : (
          <ul className="finding-list">
            {events.map((ev) => (
              <li key={ev.id}>
                <div style={{ minWidth: 0 }}>
                  <strong>{kindLabel(ev.kind)}</strong>{' '}
                  <span className="dash-badge subtle">{ev.status || 'open'}</span>
                  {ev.answered === false && <span className="dash-badge subtle"> unanswered</span>}
                  <div className="dash-muted small">
                    {ev.email || 'anonymous'}{ev.name ? ` · ${ev.name}` : ''}{ev.company ? ` · ${ev.company}` : ''} · {formatDate(ev.at)}
                    {ev.documentTitle ? ` · ${ev.documentTitle}` : ''}{ev.gate ? ` (${gateLabel(ev.gate)})` : ''}
                  </div>
                  {ev.question && <div style={{ marginTop: 6, fontSize: 13 }}><b>Q:</b> {ev.question}</div>}
                  {ev.answer && <div className="dash-muted small"><b>A:</b> {ev.answer}</div>}
                  {ev.ndaAccepted && (
                    <div className="dash-muted small">
                      NDA accepted{ev.signerName ? ` by ${ev.signerName}` : ''}
                    </div>
                  )}
                  <div className="dash-rec-actions" style={{ marginTop: 6 }}>
                    <input
                      aria-label={`Note for ${ev.email || ev.id}`}
                      value={notes[ev.id] ?? ev.note ?? ''}
                      onChange={(e) => setNotes({ ...notes, [ev.id]: e.target.value })}
                      placeholder="Internal note"
                    />
                    <button type="button" className="dash-btn sm" onClick={() => void updateEvent(ev, { note: notes[ev.id] ?? '' })}>Save note</button>
                    <button type="button" className="dash-btn sm" onClick={() => void updateEvent(ev, { status: ev.status === 'resolved' ? 'open' : 'resolved' })}>
                      {ev.status === 'resolved' ? 'Reopen' : 'Mark resolved'}
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
