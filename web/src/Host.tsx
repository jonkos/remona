import React from 'react';

type HostFlow = {
  id: string;
  token: string;
  slug?: string | null;
  name: string;
  product?: string;
  headline?: string;
  presenter?: string;
  mode?: string;
  status?: string;
  language?: string;
};

type Platform = 'meet' | 'zoom' | 'teams';

const PLATFORM_LABEL: Record<Platform, string> = {
  meet: 'Google Meet',
  zoom: 'Zoom',
  teams: 'Microsoft Teams',
};

const PLATFORM_HELP: Record<Platform, string[]> = {
  meet: [
    'Start or join your Google Meet call first.',
    'Click “Open demo in a new tab” (or use the embedded demo on the right) and click Start the demo.',
    'Share that browser tab with the visitor — they see the live product demo and hear the agent.',
    'Paste the join link into the Meet chat if the visitor should open it on their own device.',
  ],
  zoom: [
    'Start your Zoom meeting.',
    'Click “Open demo in a new tab” and start the demo.',
    'In Zoom choose Share Screen → the browser window with the demo.',
    'Put the join link in the Zoom chat so the visitor can also open it locally.',
  ],
  teams: [
    'Start your Microsoft Teams meeting.',
    'Click “Open demo in a new tab” and start the demo.',
    'In Teams choose Share → the browser window with the demo.',
    'Paste the join link into the Teams chat for a local device.',
  ],
};

function googleCalendarUrl(flow: HostFlow, joinUrl: string): string {
  const start = new Date(Date.now() + 5 * 60 * 1000);
  start.setSeconds(0, 0);
  const end = new Date(start.getTime() + 30 * 60 * 1000);
  const dates = `${start.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')}/${end
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z')}`;
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: `${flow.name} — live product demo`,
    dates,
    details: `Join the live demo: ${joinUrl}`,
    location: joinUrl,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text);
  return new Promise((resolve, reject) => {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      resolve();
    } catch (err) {
      reject(err);
    }
  });
}

export function Host({ flowKey }: { flowKey: string }) {
  const [flow, setFlow] = React.useState<HostFlow | null>(null);
  const [error, setError] = React.useState('');
  const [platform, setPlatform] = React.useState<Platform>(() => {
    try {
      const p = new URLSearchParams(window.location.search).get('platform');
      return p === 'zoom' || p === 'teams' ? p : 'meet';
    } catch {
      return 'meet';
    }
  });
  const [copied, setCopied] = React.useState('');
  const [slackState, setSlackState] = React.useState('');
  const [qrFailed, setQrFailed] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/d/${encodeURIComponent(flowKey)}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        if (!cancelled) setFlow(data.flow as HostFlow);
      } catch (err) {
        if (!cancelled) setError(String((err as Error)?.message || err));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [flowKey]);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const key = flow ? flow.slug || flow.token || flowKey : flowKey;
  const joinParams = new URLSearchParams({
    utm_source: 'meeting-host',
    utm_medium: platform,
    utm_campaign: flow ? flow.slug || flow.name : '',
    page: 'host',
  });
  const joinUrl = flow ? `${origin}/d/${encodeURIComponent(key)}?${joinParams.toString()}` : '';
  const embedUrl = flow ? `${joinUrl}&embed=1` : '';
  const hostUrl = flow ? `${origin}/meet/${encodeURIComponent(flow.slug || flow.token || flowKey)}?platform=${platform}` : '';
  const calendarUrl = flow ? `/api/d/${encodeURIComponent(flowKey)}/calendar.ics?platform=${platform}` : '#';
  const qrUrl = joinUrl ? `/api/qr?text=${encodeURIComponent(joinUrl)}&size=7` : '';
  const slackMessage = flow
    ? `Live product demo — ${flow.name}\n${joinUrl}\nHost page: ${hostUrl}`
    : '';
  const emailSubject = flow ? `Live product demo — ${flow.name}` : 'Live product demo';
  const emailBody = flow
    ? `Hi,\n\nHere is the link for the live ${flow.name} demo:\n${joinUrl}\n\nSee you there!`
    : '';
  const mailtoUrl = `mailto:?subject=${encodeURIComponent(emailSubject)}&body=${encodeURIComponent(emailBody)}`;

  const copy = async (value: string, label: string) => {
    try {
      await copyText(value);
      setCopied(label);
      window.setTimeout(() => setCopied(''), 2200);
    } catch {
      setCopied('Copy failed');
    }
  };

  const sendToSlack = async () => {
    if (!flow) return;
    setSlackState('');
    try {
      const res = await fetch('/api/meetings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ flowId: flow.id, platform }),
      });
      const data = await res.json();
      if (res.ok && data.slack?.ok) {
        setSlackState('Message sent to Slack.');
        return;
      }
      await copyText(slackMessage);
      setSlackState('Slack is not connected — the message was copied; paste it into Slack.');
    } catch {
      try {
        await copyText(slackMessage);
      } catch {
        /* ignore */
      }
      setSlackState('Slack is unavailable — the message was copied.');
    }
  };

  if (error) {
    return (
      <div className="host-page">
        <div className="host-card host-error">
          <div className="host-brand"><img className="host-logo" src="/logo.svg" alt="Remona" /><span>Meeting host</span></div>
          <h1>Demo unavailable</h1>
          <p>{error}</p>
          <a className="host-btn" href="/admin">← Dashboard</a>
        </div>
      </div>
    );
  }

  return (
    <div className="host-page">
      <header className="host-top">
        <div className="host-brand"><img className="host-logo" src="/logo.svg" alt="Remona" /><span>Meeting host</span></div>
        <div className="host-top-right">
          <span className="host-pill">Live call helper</span>
          <a className="host-link" href="/admin">Dashboard ↗</a>
        </div>
      </header>

      {!flow ? (
        <div className="host-card host-loading">Loading demo…</div>
      ) : (
        <div className="host-grid">
          <section className="host-panel host-glass">
            <div className="host-kicker">{flow.product || flow.mode || 'Product demo'}</div>
            <h1>{flow.name}</h1>
            <p className="host-sub">
              {flow.headline || `Let ${flow.presenter || 'the demo agent'} show the product live.`}
            </p>
            {flow.status && flow.status !== 'active' && (
              <div className="host-warning">Demo status is “{flow.status}” — new calls may be blocked.</div>
            )}

            <div className="host-platforms" role="tablist" aria-label="Meeting platform">
              {(['meet', 'zoom', 'teams'] as Platform[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  role="tab"
                  aria-selected={platform === p}
                  className={`host-platform ${platform === p ? 'on' : ''}`}
                  onClick={() => setPlatform(p)}
                >
                  {PLATFORM_LABEL[p]}
                </button>
              ))}
            </div>

            <div className="host-link-box">
              <input readOnly value={joinUrl} aria-label="Tracked join link" onFocus={(e) => e.currentTarget.select()} />
              <button type="button" className="host-btn primary" onClick={() => void copy(joinUrl, 'Link copied')}>
                Copy link
              </button>
            </div>
            {copied && <div className="host-toast">{copied}</div>}

            <div className="host-actions">
              <a className="host-btn primary" href={joinUrl} target="_blank" rel="noreferrer">
                Open demo in a new tab ↗
              </a>
              <a className="host-btn" href={calendarUrl}>
                Download .ics
              </a>
              <a className="host-btn" href={googleCalendarUrl(flow, joinUrl)} target="_blank" rel="noreferrer">
                Google Calendar ↗
              </a>
              <a className="host-btn" href={mailtoUrl}>
                Email invite
              </a>
              <button type="button" className="host-btn" onClick={() => void sendToSlack()}>
                Share to Slack
              </button>
            </div>
            {slackState && <div className="host-note">{slackState}</div>}

            <div className="host-qr-row">
              {!qrFailed && qrUrl && (
                <img
                  className="host-qr"
                  src={qrUrl}
                  alt="QR code for the demo link"
                  onError={() => setQrFailed(true)}
                />
              )}
              <div>
                <strong>Send the link before the call</strong>
                <p className="host-note">
                  The link carries <code>utm_source=meeting-host</code>, <code>utm_medium={platform}</code> and{' '}
                  <code>page=host</code>, so the dashboard shows the call came from a meeting.
                </p>
                <a className="host-link" href={hostUrl} target="_blank" rel="noreferrer">
                  Link to this host page
                </a>
              </div>
            </div>

            <div className="host-steps">
              <h2>How to host the call in {PLATFORM_LABEL[platform]}</h2>
              <ol>
                {PLATFORM_HELP[platform].map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ol>
            </div>
          </section>

          <section className="host-demo host-glass">
            <div className="host-demo-head">
              <div>
                <strong>Embedded demo</strong>
                <div className="host-note">Share this tab with the visitor — the demo runs live in the iframe.</div>
              </div>
              <a className="host-link" href={embedUrl} target="_blank" rel="noreferrer">
                Full tab ↗
              </a>
            </div>
            <iframe
              key={platform}
              src={embedUrl}
              title={`${flow.name} live demo`}
              allow="microphone; fullscreen; clipboard-write"
              allowTransparency
            />
          </section>
        </div>
      )}
    </div>
  );
}
