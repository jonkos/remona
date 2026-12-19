import React from 'react';
import { Download, FileCheck2, LockKeyhole, ShieldCheck, Trash2 } from 'lucide-react';

type RedactionSettings = {
  redactionEnabled: boolean;
  redactTranscripts: boolean;
  redactRecordings: boolean;
  redactionEntities: string[];
  requireConsentForRecording: boolean;
  consentText: string;
  consentVersion: string;
};

type ConsentStats = { total: number; granted: number; revoked: number; recording: number; byPurpose?: Record<string, number> };
type RedactionStats = { redactedSessions: number; entities: Record<string, number>; lastRedactedAt?: string };

type PrivacyPayload = {
  redaction: RedactionSettings;
  availableEntities: string[];
  consentStats: ConsentStats;
  redactionStats: RedactionStats;
  effectiveRetentionDays: number;
};

type ConsentRecord = {
  id: string;
  token: string;
  purpose: string;
  status: string;
  subjectEmail?: string;
  subjectName?: string;
  subjectCompany?: string;
  sessionId?: string;
  demoId?: string;
  statement: string;
  version: string;
  method: string;
  grantedAt: string;
  revokedAt?: string;
  revokedBy?: string;
  expiresAt?: string;
  proofHash: string;
  note?: string;
};

const ENTITY_LABELS: Record<string, string> = {
  email: 'Email addresses',
  phone: 'Phone numbers',
  credit_card: 'Credit card numbers',
  ssn: 'US SSN',
  ip: 'IP addresses',
  iban: 'IBAN / bank accounts',
};

function fmtDate(value?: string): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString();
}

function purposeLabel(purpose: string): string {
  if (purpose === 'recording') return 'Recording';
  if (purpose === 'transcript') return 'Transcript';
  if (purpose === 'ai_processing') return 'AI processing';
  if (purpose === 'marketing') return 'Marketing';
  return purpose;
}

export function PrivacyVaultAdmin() {
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');
  const [message, setMessage] = React.useState('');
  const [data, setData] = React.useState<PrivacyPayload | null>(null);
  const [consents, setConsents] = React.useState<ConsentRecord[]>([]);
  const [consentQuery, setConsentQuery] = React.useState('');
  const [consentPurpose, setConsentPurpose] = React.useState('');
  const [consentStatus, setConsentStatus] = React.useState('');
  const [busy, setBusy] = React.useState('');
  const [retentionDays, setRetentionDays] = React.useState('');
  const [retentionResult, setRetentionResult] = React.useState('');
  const [sweepResult, setSweepResult] = React.useState('');
  const [subjectEmail, setSubjectEmail] = React.useState('');
  const [subjectResult, setSubjectResult] = React.useState('');
  const [importForm, setImportForm] = React.useState({
    subjectEmail: '',
    subjectName: '',
    subjectCompany: '',
    purpose: 'recording',
    statement: '',
    version: '',
    expiresAt: '',
    note: '',
  });
  const [importMessage, setImportMessage] = React.useState('');

  const load = React.useCallback(async () => {
    setError('');
    try {
      const [settingsRes, consentsRes] = await Promise.all([fetch('/api/privacy/redaction'), fetch('/api/privacy/consents?limit=500')]);
      const settingsData = await settingsRes.json().catch(() => ({}));
      const consentsData = await consentsRes.json().catch(() => ({}));
      if (!settingsRes.ok) throw new Error(settingsData.error || `HTTP ${settingsRes.status}`);
      if (!consentsRes.ok) throw new Error(consentsData.error || `HTTP ${consentsRes.status}`);
      setData(settingsData);
      setConsents(Array.isArray(consentsData.consents) ? consentsData.consents : []);
      setRetentionDays((prev) => prev || String(settingsData.effectiveRetentionDays ?? ''));
    } catch (err) {
      setError(String((err as Error)?.message || err));
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  const patchSettings = (patch: Partial<RedactionSettings>) => {
    if (!data) return;
    setData({ ...data, redaction: { ...data.redaction, ...patch } });
  };

  const toggleEntity = (entity: string) => {
    if (!data) return;
    const current = data.redaction.redactionEntities || [];
    const next = current.includes(entity) ? current.filter((item) => item !== entity) : [...current, entity];
    patchSettings({ redactionEntities: next.length ? next : data.availableEntities });
  };

  const saveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data) return;
    setBusy('settings');
    setMessage('');
    setError('');
    try {
      const res = await fetch('/api/privacy/redaction', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data.redaction),
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(result.error || `HTTP ${res.status}`);
      setData(result);
      setMessage('Privacy & redaction settings saved.');
    } catch (err) {
      setError(String((err as Error)?.message || err));
    } finally {
      setBusy('');
    }
  };

  const runRetention = async () => {
    setBusy('retention');
    setRetentionResult('');
    setError('');
    try {
      const days = retentionDays.trim() === '' ? undefined : Number(retentionDays);
      const res = await fetch('/api/retention/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(days === undefined ? {} : { days }),
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(result.error || `HTTP ${res.status}`);
      setRetentionResult(`Removed ${result.sessions} session(s) and ${result.consents ?? 0} consent record(s) older than ${result.days} day(s).`);
      await load();
    } catch (err) {
      setError(String((err as Error)?.message || err));
    } finally {
      setBusy('');
    }
  };

  const redactExisting = async () => {
    setBusy('sweep');
    setSweepResult('');
    setError('');
    try {
      const res = await fetch('/api/privacy/redact-sessions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const result = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(result.error || `HTTP ${res.status}`);
      setSweepResult(`Redacted ${result.sessions} session(s), ${result.total} entity(ies) removed from transcripts.`);
      await load();
    } catch (err) {
      setError(String((err as Error)?.message || err));
    } finally {
      setBusy('');
    }
  };

  const addConsent = async (e: React.FormEvent) => {
    e.preventDefault();
    setImportMessage('');
    setError('');
    try {
      const res = await fetch('/api/privacy/consents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...importForm,
          ...(importForm.expiresAt ? { expiresAt: new Date(importForm.expiresAt).toISOString() } : {}),
        }),
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(result.error || `HTTP ${res.status}`);
      setImportMessage('Consent proof recorded.');
      setImportForm({ subjectEmail: '', subjectName: '', subjectCompany: '', purpose: 'recording', statement: '', version: '', expiresAt: '', note: '' });
      await load();
    } catch (err) {
      setImportMessage(String((err as Error)?.message || err));
    }
  };

  const revoke = async (record: ConsentRecord) => {
    if (typeof window !== 'undefined' && !window.confirm(`Revoke ${purposeLabel(record.purpose).toLowerCase()} consent for ${record.subjectEmail || record.subjectName || record.id}?`)) return;
    setError('');
    try {
      const res = await fetch(`/api/privacy/consents/${encodeURIComponent(record.id)}/revoke`, { method: 'POST' });
      const result = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(result.error || `HTTP ${res.status}`);
      await load();
    } catch (err) {
      setError(String((err as Error)?.message || err));
    }
  };

  const exportSubject = async () => {
    const email = subjectEmail.trim().toLowerCase();
    if (!email.includes('@')) {
      setSubjectResult('Enter a valid email address.');
      return;
    }
    setSubjectResult('');
    try {
      const res = await fetch(`/api/privacy/export?email=${encodeURIComponent(email)}`);
      const result = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(result.error || `HTTP ${res.status}`);
      setSubjectResult(`Export ready: ${result.sessions?.length ?? 0} session(s), ${result.findings?.length ?? 0} finding(s), ${result.consents?.length ?? 0} consent record(s).`);
      window.open(`/api/privacy/export?email=${encodeURIComponent(email)}`, '_blank', 'noreferrer');
    } catch (err) {
      setSubjectResult(String((err as Error)?.message || err));
    }
  };

  const deleteSubject = async () => {
    const email = subjectEmail.trim().toLowerCase();
    if (!email.includes('@')) {
      setSubjectResult('Enter a valid email address.');
      return;
    }
    if (typeof window !== 'undefined' && !window.confirm(`Delete all sessions, findings and consent records for ${email}? This cannot be undone.`)) return;
    setSubjectResult('');
    try {
      const res = await fetch('/api/privacy/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(result.error || `HTTP ${res.status}`);
      setSubjectResult(`Deleted ${result.sessions} session(s) and ${result.consents ?? 0} consent record(s) for ${email}.`);
      await load();
    } catch (err) {
      setSubjectResult(String((err as Error)?.message || err));
    }
  };

  const filteredConsents = consents.filter((record) => {
    const q = consentQuery.trim().toLowerCase();
    if (consentPurpose && record.purpose !== consentPurpose) return false;
    if (consentStatus && record.status !== consentStatus) return false;
    if (!q) return true;
    return [record.subjectEmail, record.subjectName, record.subjectCompany, record.statement, record.version, record.proofHash, record.note]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
      .includes(q);
  });

  const consentExportQuery = new URLSearchParams();
  if (consentPurpose) consentExportQuery.set('purpose', consentPurpose);
  if (consentStatus) consentExportQuery.set('status', consentStatus);
  if (consentQuery.trim()) consentExportQuery.set('q', consentQuery.trim());
  const consentExportBase = consentExportQuery.toString() ? `?${consentExportQuery.toString()}&format=` : '?format=';

  if (loading && !data) {
    return (
      <>
        <header className="dash-head">
          <div>
            <h1>Privacy &amp; consent</h1>
            <p className="dash-sub">Automatic PII redaction, a consent vault with proof, and data-subject export/delete.</p>
          </div>
        </header>
        <div className="dash-card">Loading privacy settings…</div>
      </>
    );
  }

  const redaction = data?.redaction;
  const stats = data?.consentStats || { total: 0, granted: 0, revoked: 0, recording: 0 };
  const redactionStats = data?.redactionStats || { redactedSessions: 0, entities: {} };

  return (
    <>
      <header className="dash-head">
        <div>
          <h1>Privacy &amp; consent</h1>
          <p className="dash-sub">Automatically redact PII from transcripts and new screen recordings, keep verifiable consent proof and handle export/delete requests.</p>
        </div>
        <div className="dash-head-actions">
          <a className="dash-btn sm" href="/api/privacy/policy" target="_blank" rel="noreferrer">Privacy policy JSON</a>
          <button type="button" className="dash-btn ghost sm" onClick={() => void load()}>Refresh</button>
        </div>
      </header>

      {error && <div className="dash-banner">⚠ {error}</div>}

      <div className="ops-summary-grid" style={{ marginBottom: 16 }}>
        <div className="ops-summary-card"><span>Consents</span><strong>{stats.total}</strong></div>
        <div className="ops-summary-card"><span>Granted</span><strong>{stats.granted}</strong></div>
        <div className="ops-summary-card"><span>Recording consents</span><strong>{stats.recording}</strong></div>
        <div className="ops-summary-card"><span>Redacted sessions</span><strong>{redactionStats.redactedSessions}</strong></div>
      </div>

      {redaction && data && (
        <div className="dash-grid2 cards">
          <section className="dash-card">
            <div className="dash-section-head">
              <h3><ShieldCheck size={17} /> Auto-redaction</h3>
            </div>
            <form className="dash-form" onSubmit={saveSettings}>
              <label className="dash-field checkbox">
                <input
                  type="checkbox"
                  checked={redaction.redactionEnabled}
                  onChange={(e) => patchSettings({ redactionEnabled: e.target.checked })}
                />
                <span>Enable automatic PII redaction</span>
              </label>
              <label className="dash-field checkbox">
                <input
                  type="checkbox"
                  checked={redaction.redactTranscripts}
                  onChange={(e) => patchSettings({ redactTranscripts: e.target.checked })}
                />
                <span>Redact transcripts, answers, summary and drafts when a session ends</span>
              </label>
              <label className="dash-field checkbox">
                <input
                  type="checkbox"
                  checked={redaction.redactRecordings}
                  onChange={(e) => patchSettings({ redactRecordings: e.target.checked })}
                />
                <span>Blur PII in new screen recordings and recorded mapped screens (at capture time)</span>
              </label>
              <div className="dash-field">
                <span>PII families to redact</span>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 14px', marginTop: 4 }}>
                  {data.availableEntities.map((entity) => (
                    <label key={entity} className="dash-field checkbox inline">
                      <input
                        type="checkbox"
                        checked={redaction.redactionEntities.includes(entity)}
                        onChange={() => toggleEntity(entity)}
                      />
                      <span>{ENTITY_LABELS[entity] || entity}</span>
                    </label>
                  ))}
                </div>
              </div>
              <div className="dash-muted small">
                {redactionStats.redactedSessions} session(s) redacted so far
                {Object.keys(redactionStats.entities || {}).length
                  ? ` · ${Object.entries(redactionStats.entities).map(([key, count]) => `${key}: ${count}`).join(', ')}`
                  : ''}
                {redactionStats.lastRedactedAt ? ` · last ${fmtDate(redactionStats.lastRedactedAt)}` : ''}
              </div>
              <label className="dash-field checkbox">
                <input
                  type="checkbox"
                  checked={redaction.requireConsentForRecording}
                  onChange={(e) => patchSettings({ requireConsentForRecording: e.target.checked })}
                />
                <span>Require explicit visitor recording consent before saving a session recording</span>
              </label>
              <label className="dash-field">
                <span>Recording consent statement shown to visitors</span>
                <textarea rows={3} value={redaction.consentText} onChange={(e) => patchSettings({ consentText: e.target.value })} />
              </label>
              <label className="dash-field">
                <span>Consent version</span>
                <input value={redaction.consentVersion} onChange={(e) => patchSettings({ consentVersion: e.target.value })} placeholder="v1" />
              </label>
              {message && <div className="dash-muted small">{message}</div>}
              <div className="dash-rec-actions">
                <button type="submit" className="dash-btn primary sm" disabled={busy === 'settings'}>{busy === 'settings' ? 'Saving…' : 'Save redaction & consent settings'}</button>
              </div>
            </form>
          </section>

          <section className="dash-card">
            <div className="dash-section-head">
              <h3><LockKeyhole size={17} /> Retention &amp; sweeps</h3>
            </div>
            <p className="dash-muted small">
              Sessions older than the retention window are removed together with their recordings and consent records. Current effective retention: <strong>{data.effectiveRetentionDays}</strong> day(s).
            </p>
            <div className="dash-form">
              <label className="dash-field">
                <span>Run retention with this many days (empty = workspace/global default)</span>
                <input type="number" min={1} max={3650} value={retentionDays} onChange={(e) => setRetentionDays(e.target.value)} />
              </label>
              <div className="dash-rec-actions">
                <button type="button" className="dash-btn primary sm" disabled={busy === 'retention'} onClick={() => void runRetention()}>{busy === 'retention' ? 'Running…' : 'Run retention now'}</button>
                <button type="button" className="dash-btn sm" disabled={busy === 'sweep'} onClick={() => void redactExisting()}>{busy === 'sweep' ? 'Redacting…' : 'Redact existing transcripts'}</button>
              </div>
              {retentionResult && <div className="dash-muted small">{retentionResult}</div>}
              {sweepResult && <div className="dash-muted small">{sweepResult}</div>}
            </div>
            <div className="dash-inline-panel" style={{ marginTop: 12 }}>
              <div className="dash-inline-title">Data-subject requests</div>
              <div className="dash-muted small">
                Export or delete all sessions, findings and consent records for one email. Subject requests are audited.
              </div>
              <div className="dash-key-form" style={{ marginTop: 8 }}>
                <input
                  type="email"
                  value={subjectEmail}
                  onChange={(e) => setSubjectEmail(e.target.value)}
                  placeholder="visitor@company.com"
                  aria-label="Subject email"
                />
                <button type="button" className="dash-btn sm" onClick={() => void exportSubject()}>Export</button>
                <button type="button" className="dash-btn sm danger" onClick={() => void deleteSubject()}><Trash2 size={13} /> Delete</button>
              </div>
              {subjectResult && <div className="dash-muted small">{subjectResult}</div>}
            </div>
          </section>
        </div>
      )}

      <section className="dash-card" style={{ marginTop: 16 }}>
        <div className="dash-section-head">
          <h3><FileCheck2 size={17} /> Consent vault ({filteredConsents.length})</h3>
          <div className="dash-rec-actions">
            <a className="dash-btn sm" href={`/api/privacy/consents/export${consentExportBase}csv`}><Download size={13} /> CSV</a>
            <a className="dash-btn sm" href={`/api/privacy/consents/export${consentExportBase}json`}><Download size={13} /> JSON</a>
          </div>
        </div>
        <div className="dash-key-form">
          <select value={consentPurpose} onChange={(e) => setConsentPurpose(e.target.value)} aria-label="Filter by purpose">
            <option value="">All purposes</option>
            <option value="recording">Recording</option>
            <option value="transcript">Transcript</option>
            <option value="ai_processing">AI processing</option>
            <option value="marketing">Marketing</option>
          </select>
          <select value={consentStatus} onChange={(e) => setConsentStatus(e.target.value)} aria-label="Filter by status">
            <option value="">Any status</option>
            <option value="granted">Granted</option>
            <option value="revoked">Revoked</option>
          </select>
          <input value={consentQuery} onChange={(e) => setConsentQuery(e.target.value)} placeholder="Search email, name, proof hash…" aria-label="Search consents" />
        </div>
        {filteredConsents.length === 0 ? (
          <div className="dash-muted small">No consent records yet. Visitor recording consent and imported proofs appear here with their verification token and SHA-256 proof hash.</div>
        ) : (
          <ul className="finding-list">
            {filteredConsents.map((record) => (
              <li key={record.id}>
                <div style={{ minWidth: 0 }}>
                  <strong>{record.subjectEmail || record.subjectName || record.sessionId || record.id}</strong>{' '}
                  <span className="dash-badge subtle">{purposeLabel(record.purpose)}</span>{' '}
                  <span className={`dash-badge ${record.status === 'granted' ? 'light' : 'subtle'}`}>{record.status}</span>
                  <div className="dash-muted small">
                    {record.subjectName ? `${record.subjectName} · ` : ''}{record.subjectCompany ? `${record.subjectCompany} · ` : ''}
                    {record.method} · v{record.version} · granted {fmtDate(record.grantedAt)}
                    {record.revokedAt ? ` · revoked ${fmtDate(record.revokedAt)}` : ''}{record.expiresAt ? ` · expires ${fmtDate(record.expiresAt)}` : ''}
                  </div>
                  <div className="dash-muted small">Statement: {record.statement}</div>
                  <div className="dash-muted small">
                    Proof: <code>{record.proofHash.slice(0, 16)}…</code> ·{' '}
                    <a className="dash-inline-link" href={`/api/consents/verify/${encodeURIComponent(record.token)}`} target="_blank" rel="noreferrer">verify</a>
                  </div>
                  {record.note && <div className="dash-muted small">Note: {record.note}</div>}
                  <div className="dash-rec-actions" style={{ marginTop: 6 }}>
                    {record.status !== 'revoked' && (
                      <button type="button" className="dash-btn sm danger" onClick={() => void revoke(record)}>Revoke consent</button>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
        <form className="dash-form" onSubmit={addConsent} style={{ marginTop: 16 }}>
          <div className="dash-inline-title">Record or import a consent proof</div>
          <div className="dash-field-row">
            <label className="dash-field">
              <span>Subject email</span>
              <input required type="email" value={importForm.subjectEmail} onChange={(e) => setImportForm({ ...importForm, subjectEmail: e.target.value })} placeholder="person@company.com" />
            </label>
            <label className="dash-field">
              <span>Subject name</span>
              <input value={importForm.subjectName} onChange={(e) => setImportForm({ ...importForm, subjectName: e.target.value })} />
            </label>
          </div>
          <div className="dash-field-row">
            <label className="dash-field">
              <span>Company</span>
              <input value={importForm.subjectCompany} onChange={(e) => setImportForm({ ...importForm, subjectCompany: e.target.value })} />
            </label>
            <label className="dash-field">
              <span>Purpose</span>
              <select value={importForm.purpose} onChange={(e) => setImportForm({ ...importForm, purpose: e.target.value })}>
                <option value="recording">Recording</option>
                <option value="transcript">Transcript</option>
                <option value="ai_processing">AI processing</option>
                <option value="marketing">Marketing</option>
              </select>
            </label>
          </div>
          <label className="dash-field">
            <span>Consent statement (empty = workspace consent text)</span>
            <textarea rows={2} value={importForm.statement} onChange={(e) => setImportForm({ ...importForm, statement: e.target.value })} />
          </label>
          <div className="dash-field-row">
            <label className="dash-field">
              <span>Version (empty = workspace version)</span>
              <input value={importForm.version} onChange={(e) => setImportForm({ ...importForm, version: e.target.value })} placeholder={redaction?.consentVersion || 'v1'} />
            </label>
            <label className="dash-field">
              <span>Expires at (optional)</span>
              <input type="datetime-local" value={importForm.expiresAt} onChange={(e) => setImportForm({ ...importForm, expiresAt: e.target.value })} />
            </label>
          </div>
          <label className="dash-field">
            <span>Internal note</span>
            <input value={importForm.note} onChange={(e) => setImportForm({ ...importForm, note: e.target.value })} placeholder="Signed order form, page 3…" />
          </label>
          {importMessage && <div className="dash-muted small">{importMessage}</div>}
          <div className="dash-rec-actions">
            <button type="submit" className="dash-btn primary sm">Record consent proof</button>
          </div>
        </form>
      </section>
    </>
  );
}
