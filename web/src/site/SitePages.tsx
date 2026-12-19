import React from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Code2,
  FileText,
  Loader2,
  Send,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { SectionHead, SiteCtaBand, SiteLayout } from './ui';
import { LiveMappedSection, PricingCards, SiteFaq, StepsSection } from './SiteHome';

function PageHero({ eyebrow, title, lead, children }: { eyebrow: string; title: React.ReactNode; lead: React.ReactNode; children?: React.ReactNode }) {
  return (
    <section className="site-page-hero">
      <div className="site-shell">
        <div className="site-eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
        <div className="site-page-hero-bottom">
          <p className="site-lead">{lead}</p>
          {children && <div className="site-page-hero-actions">{children}</div>}
        </div>
      </div>
    </section>
  );
}

export function SiteHow() {
  return (
    <SiteLayout>
      <PageHero
        eyebrow="How it works"
        title={<>A demo that behaves like your best sales engineer.</>}
        lead="Remona opens the real product, talks by voice, answers questions and produces proof of the conversation. You set the boundaries; it runs the first round."
      >
        <a className="site-btn site-btn-dark site-btn-lg" href="/claim">
          Get a demo <ArrowRight size={18} />
        </a>
        <a className="site-btn site-btn-ghost site-btn-lg" href="/d/showcase-acme">
          Watch the live demo
        </a>
      </PageHero>

      <StepsSection />
      <LiveMappedSection />

      <section className="site-section site-split-section">
        <div className="site-shell site-split-grid">
          <div className="site-split-card light">
            <div className="site-eyebrow">Your job</div>
            <h3>You define the product, the message and the boundaries.</h3>
            <ul className="site-check-list">
              <li><Check size={17} /> Test account and product URL</li>
              <li><Check size={17} /> Docs, pricing and approved links</li>
              <li><Check size={17} /> What it may click, what it must never touch and when to ask for confirmation</li>
              <li><Check size={17} /> Where leads go and who gets notified</li>
            </ul>
          </div>
          <div className="site-split-card dark">
            <div className="site-eyebrow light">Remona does the work</div>
            <h3>It runs the conversation, clicks and records everything.</h3>
            <ul className="site-check-list light">
              <li><Check size={17} /> Opens the product and shows the flow step by step</li>
              <li><Check size={17} /> Listens, answers and handles interruptions</li>
              <li><Check size={17} /> Keeps transcript, recording, questions and rating</li>
              <li><Check size={17} /> Produces call summary, follow-up and video clips</li>
            </ul>
          </div>
        </div>
      </section>

      <section className="site-section site-guardrails-section">
        <div className="site-shell site-faq-grid">
          <div className="site-faq-intro">
            <div className="site-eyebrow">Guardrails</div>
            <h2 className="site-h2">
              An agent that knows
              <br />
              when to stop.
            </h2>
            <p className="site-lead">
              A live demo runs in your test account, but that does not mean it can do anything. Rules are set per demo and apply to every conversation.
            </p>
          </div>
          <div className="site-guardrails">
            <article>
              <ShieldCheck size={24} />
              <h3>Never deletes or logs out</h3>
              <p>Delete, remove and logout are blocked by default. You can allow them only for a sandbox account that gets reset.</p>
            </article>
            <article>
              <CheckCircle2 size={24} />
              <h3>Asks before sensitive actions</h3>
              <p>Buttons like Save or Send can only be clicked after the visitor says yes following the last change.</p>
            </article>
            <article>
              <Code2 size={24} />
              <h3>Never types cards or passwords</h3>
              <p>Password and card fields are blocked from input, and you can add your own rules by field name.</p>
            </article>
            <article>
              <ShieldCheck size={24} />
              <h3>Email only to a safe domain</h3>
              <p>If the demo sends real email, Remona types addresses only from the domain you choose. Everything else is blocked.</p>
            </article>
          </div>
        </div>
      </section>

      <SiteCtaBand />
    </SiteLayout>
  );
}

const COMPARISON: { label: string; selfhost: string; starter: string; pro: string; enterprise: string }[] = [
  { label: 'Demo minutes per month', selfhost: 'Unlimited*', starter: '1,000', pro: '3,000', enterprise: '30,000' },
  { label: 'Team members', selfhost: 'Your team', starter: '5', pro: '20', enterprise: '200' },
  { label: 'Live and Mapped demos', selfhost: '✓', starter: '✓', pro: '✓', enterprise: '✓' },
  { label: 'Embed, links and transcript', selfhost: '✓', starter: '✓', pro: '✓', enterprise: '✓' },
  { label: 'CRM, webhook and Slack', selfhost: 'Your keys', starter: '—', pro: '✓', enterprise: '✓' },
  { label: 'Video export and clips', selfhost: '✓', starter: '✓', pro: '✓', enterprise: '✓' },
  { label: 'Analytics, A/B and sandbox rules', selfhost: '✓', starter: '✓', pro: '✓', enterprise: '✓' },
  { label: 'SSO and advanced access control', selfhost: '—', starter: '—', pro: '—', enterprise: '✓' },
  { label: 'Support', selfhost: 'Community', starter: 'Email', pro: 'Priority', enterprise: 'Dedicated + SLA' },
];

export function SitePricing() {
  return (
    <SiteLayout>
      <PageHero
        eyebrow="Pricing"
        title={<>Pricing that does not hide the number.</>}
        lead="Start free with 300 demo minutes or install Remona on your own infrastructure. Hosted plans are billed monthly, with no contract and no call needed to see the price."
      >
        <a className="site-btn site-btn-dark site-btn-lg" href="/claim">
          Get a demo <ArrowRight size={18} />
        </a>
        <a className="site-btn site-btn-ghost site-btn-lg" href="/docs#self-host">
          Self-host guide
        </a>
      </PageHero>

      <section className="site-section site-pricing-section">
        <div className="site-shell">
          <PricingCards />
          <p className="site-pricing-note">
            * With self-hosting, infrastructure and model costs depend on your keys and servers. The first 300 minutes on our hosting are free, no card required.
          </p>
        </div>
      </section>

      <section className="site-section site-compare-section">
        <div className="site-shell">
          <SectionHead eyebrow="Comparison" title={<>What each plan includes.</>} lead="Everything you need for a serious demo is in the base. The difference is volume, integrations and support." />
          <div className="site-compare-wrap">
            <table className="site-compare-table">
              <thead>
                <tr>
                  <th>Capability</th>
                  <th>Self-host</th>
                  <th>Starter</th>
                  <th>Pro</th>
                  <th>Enterprise</th>
                </tr>
              </thead>
              <tbody>
                {COMPARISON.map((row) => (
                  <tr key={row.label}>
                    <td>{row.label}</td>
                    <td>{row.selfhost}</td>
                    <td>{row.starter}</td>
                    <td>{row.pro}</td>
                    <td>{row.enterprise}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="site-section site-faq-section">
        <div className="site-shell site-faq-grid">
          <div className="site-faq-intro">
            <div className="site-eyebrow">Plan questions</div>
            <h2 className="site-h2">
              No fine print
              <br />
              at the bottom.
            </h2>
            <p className="site-lead">If something is unclear before you pay, ask us before choosing a plan.</p>
          </div>
          <SiteFaq />
        </div>
      </section>

      <SiteCtaBand
        title="Try Remona on your product."
        body="The first 300 minutes are free. If it pays off, choose a plan or let us set everything up on your infrastructure."
      />
    </SiteLayout>
  );
}

function CodeBlock({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="site-code-block">
      <div className="site-code-label">{label}</div>
      <pre>
        <code>{children}</code>
      </pre>
    </div>
  );
}

const DOC_SECTIONS = [
  { id: 'self-host', label: 'Self-host' },
  { id: 'embed', label: 'Embed' },
  { id: 'api', label: 'API v1' },
  { id: 'mcp', label: 'MCP' },
  { id: 'tracking', label: 'Tracking' },
  { id: 'sandbox', label: 'Sandbox' },
];

export function SiteDocs() {
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://your-remona.example';
  const embedButton = `<script src="${origin}/embed.js" data-demo="YOUR_DEMO" data-label="Talk to the demo agent" async></script>`;
  const embedInline = `<div id="demo" style="height:720px"></div>\n<script src="${origin}/embed.js" data-demo="YOUR_DEMO" data-mount="#demo" async></script>`;
  const curlList = `curl ${origin}/api/v1/me \\\n  -H "Authorization: Bearer $REMONA_KEY"\n\ncurl ${origin}/api/v1/demos \\\n  -H "Authorization: Bearer $REMONA_KEY"`;
  const mcpConfig = `{\n  "mcpServers": {\n    "remona": {\n      "url": "${origin}/mcp",\n      "headers": { "Authorization": "Bearer YOUR_KEY" }\n    }\n  }\n}`;
  const sandboxJson = `{\n  "url": "https://demo.yourproduct.com/home",\n  "places": [\n    { "name": "Deals", "url": "/deals" },\n    { "name": "Contacts", "url": "/contacts" }\n  ],\n  "enter": ["Log in"],\n  "confirm": ["Save", "Send"],\n  "never": ["Invite user", "Billing"],\n  "mail": "yourproduct.test",\n  "hide": ["#cookie-banner"]\n}`;
  return (
    <SiteLayout>
      <PageHero
        eyebrow="Docs"
        title={<>Everything a developer needs.<br />Nothing more.</>}
        lead="Embed in one line, API for your systems, MCP for AI assistants and sandbox rules for a safe Live demo. The same data is in the dashboard and in code."
      >
        <a className="site-btn site-btn-dark site-btn-lg" href="/admin">
          Open the dashboard <ArrowUpRight size={18} />
        </a>
        <a className="site-btn site-btn-ghost site-btn-lg" href="/.well-known/mcp-tools.json" target="_blank" rel="noreferrer">
          MCP manifest
        </a>
      </PageHero>

      <section className="site-section site-docs-section">
        <div className="site-shell site-docs-grid">
          <aside className="site-docs-side">
            <div className="site-docs-side-title">On this page</div>
            {DOC_SECTIONS.map((s) => (
              <a key={s.id} href={`#${s.id}`}>
                {s.label}
              </a>
            ))}
            <div className="site-docs-side-note">
              <Code2 size={18} />
              <span>API keys are created in the dashboard under Developers.</span>
            </div>
          </aside>

          <div className="site-docs-body">
            <section id="self-host" className="site-doc-block">
              <div className="site-doc-kicker">01 · Self-host</div>
              <h2>The whole system on your machine.</h2>
              <p>
                Remona runs as a Node service and a Vite frontend, with a local browser, TTS and optional Whisper. Docker and a local AI stack need Node 22, pnpm and Chromium.
              </p>
              <CodeBlock label="terminal">{`pnpm install\npnpm build\npnpm start\n\n# or one command for the local AI stack\nscripts/local-ai.sh`}</CodeBlock>
              <p>
                Configuration is through environment variables: <code>PUBLIC_URL</code>, <code>DATA_DIR</code>, <code>LLM_BASE_URL</code>, <code>LLM_API_KEY</code>, <code>LLM_MODEL</code>, <code>REMONA_AUTH</code> and others. The full list is in <code>README.md</code> and <code>.env.example</code>.
              </p>
            </section>

            <section id="embed" className="site-doc-block">
              <div className="site-doc-kicker">02 · Embed</div>
              <h2>One script tag. A demo on your site.</h2>
              <p>
                By default it adds a button over the page. With <code>data-mount</code> the demo goes inside your element, and your page can follow the call phase through <code>postMessage</code>.
              </p>
              <CodeBlock label="Button over the page">{embedButton}</CodeBlock>
              <CodeBlock label="Demo inside your page">{embedInline}</CodeBlock>
              <div className="site-doc-two">
                <div>
                  <h3>Attributes</h3>
                  <ul>
                    <li><code>data-demo</code> — demo token or slug</li>
                    <li><code>data-uid</code>, <code>data-email</code>, <code>data-name</code>, <code>data-company</code> — who the visitor is</li>
                    <li><code>data-tag-NAME</code> — your own session parameter, for example <code>plan=pro</code></li>
                    <li><code>data-forward</code> — names of parameters to pass from your page</li>
                    <li><code>data-ask-email</code> — ask for an email on this page only</li>
                  </ul>
                </div>
                <div>
                  <h3>Events</h3>
                  <ul>
                    <li><code>{'{ cedric: "start" }'}</code> — start the call from your own button</li>
                    <li><code>{'{ cedric: "identify", user }'}</code> — send the visitor once you know them</li>
                    <li><code>{'{ cedric: "phase", phase }'}</code> — comes from the demo: <code>lobby</code>, <code>call</code>, <code>done</code></li>
                  </ul>
                </div>
              </div>
            </section>

            <section id="api" className="site-doc-block">
              <div className="site-doc-kicker">03 · API v1</div>
              <h2>Your systems, the same data.</h2>
              <p>
                The API uses a Bearer key with <code>read</code> or <code>write</code> scope. A demo can be addressed by ID, token, slug or exact name.
              </p>
              <CodeBlock label="First calls">{curlList}</CodeBlock>
              <div className="site-doc-table">
                <div><code>GET /api/v1/me</code><span>account and limits</span></div>
                <div><code>GET|POST|PATCH /api/v1/demos</code><span>demos, screen recordings, rules</span></div>
                <div><code>POST /api/v1/demos/:demo/knowledge</code><span>text and public URLs</span></div>
                <div><code>GET /api/v1/sessions</code><span>sessions with filters: demo, limit, since, before, visitor, source</span></div>
                <div><code>GET /api/v1/insights</code><span>totals and trends</span></div>
                <div><code>GET|PATCH /api/v1/findings</code><span>unanswered questions and merging</span></div>
                <div><code>GET|POST /api/v1/demos/:demo/links</code><span>named links and their stats</span></div>
              </div>
              <p>
                More detail is in <code>docs/CEDRIC-PARITY.md</code> and <code>README.md</code>, and real responses are visible in the dashboard under <strong>Developers</strong>.
              </p>
            </section>

            <section id="mcp" className="site-doc-block">
              <div className="site-doc-kicker">04 · MCP</div>
              <h2>Your AI assistant can ask Remona.</h2>
              <p>
                For automation, use an API key on <code>/mcp</code>. For teams and people there is <code>/mcp/dashboard</code> with OAuth sign-in: the assistant sees what you see in the dashboard, within your workspace role.
              </p>
              <CodeBlock label="MCP client with an API key">{mcpConfig}</CodeBlock>
              <div className="site-doc-callout">
                <FileText size={20} />
                <div>
                  <b>Dashboard connector:</b> <code>{origin}/mcp/dashboard</code>. It supports <code>whoami</code>, <code>list_demos</code>, <code>get_demo_usage</code>, <code>list_sessions</code>, <code>get_session</code>, <code>list_links</code>, <code>create_link</code>, <code>request_change</code>, <code>request_demo</code>, <code>list_people</code> and <code>add_person</code>. Revoke connected assistants in Developers → Connected assistants.
                </div>
              </div>
            </section>

            <section id="tracking" className="site-doc-block">
              <div className="site-doc-kicker">05 · Tracking</div>
              <h2>Know who came in and where from.</h2>
              <p>
                With a link or embed, send <code>uid</code>, <code>email</code>, <code>name</code>, <code>company</code>, <code>utm_*</code> and your own tags. The session remembers the visitor, source, page and named link token.
              </p>
              <CodeBlock label="Link with a visitor">{`${origin}/d/YOUR_DEMO?uid=4812&utm_source=onboarding-mail&plan=pro`}</CodeBlock>
              <p>
                Named links look like <code>{`${origin}/l/x7kp2ab`}</code>. Clicks are counted once a day per visitor, and sessions, minutes and ratings are attributed to the link. Renaming a link keeps its address and numbers; removing a link keeps an address that has already been shared working.
              </p>
            </section>

            <section id="sandbox" className="site-doc-block">
              <div className="site-doc-kicker">06 · Sandbox</div>
              <h2>Live demos with clear boundaries.</h2>
              <p>
                Sandbox settings are per demo. Along with <code>never</code>, <code>neverType</code> and <code>allow</code>, there are <code>enter</code>, <code>places</code>, <code>confirm</code>, <code>ask</code>, <code>mail</code>, <code>menus</code> and <code>hide</code>.
              </p>
              <CodeBlock label="Sandbox settings">{sandboxJson}</CodeBlock>
              <p>
                <code>confirm</code> means the button may only be clicked after the visitor says yes following the last change. <code>ask</code> requires the visitor to answer a question. <code>mail</code> rewrites every email domain to a safe test domain.
              </p>
              <p>
                Set <code>perVisitor: true</code> to give every visitor a throwaway product sandbox. With an <code>allocateUrl</code>, Remona asks your API for a fresh URL and optional <code>externalId</code> before the call, opens that URL in the agent browser, and calls <code>releaseUrl</code> when the call ends. Without an allocator, the product receives <code>?remona_sandbox=&lt;key&gt;</code> and can provision or namespace state from it.
              </p>
            </section>
          </div>
        </div>
      </section>

      <SiteCtaBand
        title="Have a product? Show it properly."
        body="Send us a URL and a goal. We will come back with a demo proposal — or you can build it yourself in the dashboard in minutes."
      />
    </SiteLayout>
  );
}

export function SiteClaim() {
  const params = new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '');
  const initialPlan = params.get('plan') || 'starter';
  const [form, setForm] = React.useState({ name: '', email: '', company: '', productUrl: '', message: '', plan: initialPlan });
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [done, setDone] = React.useState(false);

  const update = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setForm((prev) => ({ ...prev, [key]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const message = [
        form.message.trim(),
        form.company.trim() ? `Company: ${form.company.trim()}` : '',
        form.productUrl.trim() ? `Product: ${form.productUrl.trim()}` : '',
        form.plan ? `Plan: ${form.plan}` : '',
      ]
        .filter(Boolean)
        .join('\n');
      const res = await fetch('/api/change-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'demo', name: form.name.trim(), email: form.email.trim(), message: message || 'Demo requested.' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
      setDone(true);
    } catch (err) {
      setError(String((err as Error)?.message || err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SiteLayout>
      <section className="site-claim-section">
        <div className="site-shell site-claim-grid">
          <div className="site-claim-copy">
            <div className="site-eyebrow">Request a demo</div>
            <h1>
              Show us your
              <br />
              product.
              <br />
              <span>We build the demo.</span>
            </h1>
            <p className="site-lead">
              Leave a few details and a product link. We will reply with a concrete proposal for how Remona could run your first demo — no generic presentation and no obligation.
            </p>
            <ul className="site-claim-points">
              <li><Check size={18} /> First 300 demo minutes free</li>
              <li><Check size={18} /> Reply by email within one business day</li>
              <li><Check size={18} /> Live or Mapped — you choose</li>
              <li><Check size={18} /> Self-host if your data must stay with you</li>
            </ul>
            <div className="site-claim-help">
              <Users size={20} />
              <span>Already have an account? <a href="/admin">Log in to the dashboard</a> and build a demo yourself.</span>
            </div>
          </div>

          <div className="site-claim-form-wrap">
            {done ? (
              <div className="site-claim-success">
                <div className="site-success-icon"><CheckCircle2 size={32} /></div>
                <h2>Request sent.</h2>
                <p>We will reply to <strong>{form.email}</strong> with the next step. If you want to see Remona in action right now, open the demo.</p>
                <div className="site-claim-success-actions">
                  <a className="site-btn site-btn-dark" href="/d/showcase-acme">
                    View the demo <ArrowRight size={17} />
                  </a>
                  <button type="button" className="site-btn site-btn-ghost" onClick={() => setDone(false)}>
                    Send another
                  </button>
                </div>
              </div>
            ) : (
              <form className="site-claim-form" onSubmit={submit}>
                <div className="site-form-row">
                  <label>
                    <span>Full name</span>
                    <input required value={form.name} onChange={update('name')} placeholder="Ana Petrović" autoComplete="name" />
                  </label>
                  <label>
                    <span>Work email</span>
                    <input required type="email" value={form.email} onChange={update('email')} placeholder="ana@company.com" autoComplete="email" />
                  </label>
                </div>
                <div className="site-form-row">
                  <label>
                    <span>Company</span>
                    <input value={form.company} onChange={update('company')} placeholder="Acme Inc." autoComplete="organization" />
                  </label>
                  <label>
                    <span>Product URL</span>
                    <input type="url" value={form.productUrl} onChange={update('productUrl')} placeholder="https://app.company.com" />
                  </label>
                </div>
                <label>
                  <span>Plan you are interested in</span>
                  <select value={form.plan} onChange={update('plan')}>
                    <option value="selfhost">Self-host</option>
                    <option value="free">Trial / Free</option>
                    <option value="starter">Starter — $29/mo</option>
                    <option value="pro">Pro — $99/mo</option>
                    <option value="enterprise">Enterprise — custom</option>
                  </select>
                </label>
                <label>
                  <span>What should the buyer learn in the demo?</span>
                  <textarea
                    required
                    rows={5}
                    value={form.message}
                    onChange={update('message')}
                    placeholder="For example: “The buyer should see how to create their first invoice and send a reminder.”"
                  />
                </label>
                {error && <div className="site-form-error">{error}</div>}
                <button type="submit" className="site-btn site-btn-dark site-btn-lg site-submit" disabled={busy}>
                  {busy ? <Loader2 size={18} className="site-spin" /> : <Send size={18} />}
                  {busy ? 'Sending…' : 'Send request'}
                </button>
                <p className="site-form-fine">
                  By submitting, you agree that we may contact you about this request. We do not share your data with third parties.
                </p>
              </form>
            )}
          </div>
        </div>
      </section>
    </SiteLayout>
  );
}
