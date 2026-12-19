import React from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  AudioLines,
  BookOpen,
  Bot,
  Check,
  CheckCircle2,
  Code2,
  FileText,
  Globe2,
  Layers,
  LockKeyhole,
  MessageSquare,
  MonitorPlay,
  MousePointer2,
  Play,
  ScreenShare,
  Send,
  Sparkles,
  Video,
  Webhook,
  Workflow,
  Zap,
} from 'lucide-react';
import { SectionHead, SiteCtaBand, SiteLayout } from './ui';

const PROOF_ITEMS = [
  { n: '01', title: 'Live on your product', sub: 'real clicks and typing, not a video' },
  { n: '02', title: 'Voice by default', sub: 'the visitor can interrupt at any time' },
  { n: '03', title: '33 languages', sub: 'the call runs in the buyer’s language' },
  { n: '04', title: 'Open source', sub: 'self-host with your own keys' },
];

const PROBLEM_CARDS = [
  {
    kicker: 'Docs',
    label: 'Reach everyone',
    title: 'But nobody reads them.',
    body: 'A help centre is a library, not a guide. People want to be shown the one workflow they came for.',
  },
  {
    kicker: 'Calls',
    label: 'Work',
    title: 'But they don’t scale.',
    body: 'A rep can only be on one call. The first demo is repeated every week while leads wait for a calendar.',
  },
  {
    kicker: 'Remona',
    label: 'Live, for every user',
    title: 'It guides each user by voice.',
    body: 'On the real screen, at the moment they ask, and stays until the workflow is done. Every session becomes proof, a lead and a summary.',
  },
];

const STEPS = [
  {
    n: '01',
    title: 'Start with a goal',
    body: 'The visitor opens a link or clicks a button on your site and says what they want to do.',
  },
  {
    n: '02',
    title: 'Remona demonstrates live',
    body: 'It opens your product, explains each step by voice and points as it goes.',
  },
  {
    n: '03',
    title: 'The visitor asks, interrupts, changes course',
    body: 'They can type, speak, pause or take the mouse. Remona picks up from there.',
  },
  {
    n: '04',
    title: 'The workflow is completed',
    body: 'The result is real: a created invoice, a booked meeting, a configured workspace. The lead is saved.',
  },
];

const STACK_KNOWLEDGE = [
  { title: 'Docs and help centre', body: 'Paste text or point Remona at public pages.' },
  { title: 'Recorded screens', body: 'Mapped demos with hotspots you control.' },
  { title: 'Live product', body: 'A test account with sandbox rules.' },
  { title: 'Pricing and playbooks', body: 'Only the answers you approve.' },
];

const STACK_OUTPUTS = [
  { title: 'HubSpot', body: 'Contact, note, task and deal.' },
  { title: 'Webhooks', body: 'Any CRM, automation or data warehouse.' },
  { title: 'Slack', body: 'New leads and change requests.' },
  { title: 'Email', body: 'Recaps and follow-up drafts.' },
  { title: 'API v1', body: 'Sessions, insights and findings in your systems.' },
  { title: 'MCP', body: 'Your assistants can read and change demos.' },
];

const CHANNELS = [
  { icon: Code2, title: 'Your website', body: 'A button over the page or a demo inside it, with one script tag.' },
  { icon: Send, title: 'A shared link', body: 'Send a link in email, a DM or a campaign. It opens straight into the demo.' },
  { icon: MonitorPlay, title: 'Zoom, Meet and Teams', body: 'Share a live demo from the meeting host page during a call.' },
  { icon: Webhook, title: 'API and MCP', body: 'Create demos, read sessions and pull insights into your own systems.' },
  { icon: MousePointer2, title: 'Browser extension', body: 'Capture a logged-in screen and its hotspots in one click.' },
  { icon: Bot, title: 'Claude, ChatGPT and MCP clients', body: 'Your team can ask an assistant about demos, sessions and links.' },
];

const FEATURES = [
  { icon: Globe2, title: '33 languages', body: 'A voice for each language, switchable at any moment during the call.' },
  { icon: MessageSquare, title: 'Ask anything', body: 'Remona answers from approved product knowledge and says when it does not know.' },
  { icon: Zap, title: 'One-tap answers', body: 'Starters and next steps ready to tap under the agent’s first line.' },
  { icon: AudioLines, title: 'Full control', body: 'Type, pause, mute or end whenever the visitor likes. Voice barge-in is always on.' },
  { icon: MousePointer2, title: 'Hands on the product', body: 'The visitor can click in the product; Remona picks up from there.' },
  { icon: FileText, title: 'Every session, summarised', body: 'What they wanted, the screens they saw and the questions they asked, at a glance.' },
  { icon: Video, title: 'Video from the same call', body: 'Export a 16:9 promo or a 9:16 clip from the real recording.' },
];

const PLAN_CARDS = [
  {
    id: 'selfhost',
    name: 'Self-host',
    price: '$0',
    period: 'forever',
    desc: 'The whole codebase on your infrastructure. Your LLM, your voice, your data.',
    features: ['Open-source code', 'Docker and docker-compose', 'Your LLM and TTS keys', 'Unlimited sessions', 'Docs and community'],
    cta: 'Read the docs',
    href: '/docs#self-host',
    featured: false,
    accent: false,
  },
  {
    id: 'starter',
    name: 'Starter',
    price: '$29',
    period: 'per month',
    desc: 'For a small team that needs a first always-on demo.',
    features: ['1,000 demo minutes', '5 team members', 'Live and Mapped demos', 'Embed, links and transcript', 'Email support'],
    cta: 'Choose Starter',
    href: '/claim?plan=starter',
    featured: false,
    accent: false,
  },
  {
    id: 'pro',
    name: 'Pro',
    price: '$99',
    period: 'per month',
    desc: 'For teams that sell through demos and measure every conversation.',
    features: ['3,000 demo minutes', '20 team members', 'CRM, Slack and follow-ups', 'Video export and clips', 'Analytics, A/B and sandbox rules', 'Priority support'],
    cta: 'Choose Pro',
    href: '/claim?plan=pro',
    featured: true,
    accent: false,
  },
  {
    id: 'enterprise',
    name: 'Enterprise',
    price: 'Custom',
    period: '',
    desc: 'For organisations with special requirements, SSO and an SLA.',
    features: ['30,000 demo minutes', '200 team members', 'SSO and advanced access', 'Self-host or hosted', 'Dedicated support and SLA'],
    cta: 'Talk to us',
    href: '/claim?plan=enterprise',
    featured: false,
    accent: true,
  },
];

const FAQ_ITEMS = [
  {
    q: 'How is Remona different from a support chatbot?',
    a: 'A chatbot replies with text. Remona opens your product and shows each step by voice, on the real screen, while the visitor watches and interrupts.',
  },
  {
    q: 'Do we need to rewrite our content?',
    a: 'No. Remona learns from the docs, guides and help articles you already have, plus recorded screens or a test account.',
  },
  {
    q: 'Where do people meet Remona?',
    a: 'On your website, by link, inside your product, or during a Zoom, Google Meet or Microsoft Teams call through the meeting host page.',
  },
  {
    q: 'Does Remona talk about pricing?',
    a: 'Only what you approve. You set what it can and cannot say, and it answers from the knowledge you add.',
  },
  {
    q: 'What if Remona does not know the answer?',
    a: 'It says the answer is not in the documentation and records the question as a finding, so your team sees exactly what buyers ask.',
  },
  {
    q: 'Can Remona touch our real product?',
    a: 'Not in Mapped mode. In Live mode it uses a separate test account, never customer data, and follows the sandbox rules you set.',
  },
  {
    q: 'How do we try it?',
    a: 'Claim your free demo. All we need is access to your product, and your first 300 minutes are free.',
  },
  {
    q: 'Is Remona open source?',
    a: 'Yes. Self-hosting is free with your own LLM and TTS keys. Hosted plans start at $29 per month.',
  },
];

const WHY_POINTS = [
  { title: 'Open source first', body: 'The code is yours. Run it on your infrastructure with your own model and voice keys.' },
  { title: 'A real product, not a video', body: 'Remona works in the browser, clicks and types for real, and shows the result being created.' },
  { title: 'Proof with every call', body: 'Every conversation leaves a transcript, a recording, questions and a lead for your team.' },
];

export function PricingCards() {
  return (
    <div className="site-pricing-grid">
      {PLAN_CARDS.map((plan) => (
        <article key={plan.id} className={`site-price-card ${plan.featured ? 'featured' : ''} ${plan.accent ? 'accent' : ''}`}>
          {plan.featured && <span className="site-price-badge">Most popular</span>}
          <div className="site-price-name">{plan.name}</div>
          <div className="site-price-row">
            <span className="site-price-amount">{plan.price}</span>
            {plan.period && <span className="site-price-period">{plan.period}</span>}
          </div>
          <p className="site-price-desc">{plan.desc}</p>
          <ul className="site-check-list">
            {plan.features.map((f) => (
              <li key={f}>
                <Check size={17} strokeWidth={2.6} /> {f}
              </li>
            ))}
          </ul>
          <a className={`site-btn ${plan.featured ? 'site-btn-lime' : plan.accent ? 'site-btn-accent' : 'site-btn-dark'}`} href={plan.href}>
            {plan.cta} <ArrowRight size={16} />
          </a>
        </article>
      ))}
    </div>
  );
}

export function SiteFaq({ compact = false, items = FAQ_ITEMS }: { compact?: boolean; items?: { q: string; a: string }[] }) {
  const list = compact ? items.slice(0, 5) : items;
  return (
    <div className="site-faq-list">
      {list.map((item) => (
        <details key={item.q} className="site-faq-item">
          <summary>
            <span>{item.q}</span>
            <span className="site-faq-plus" aria-hidden>+</span>
          </summary>
          <p>{item.a}</p>
        </details>
      ))}
    </div>
  );
}

export function StepsSection() {
  return (
    <section className="site-section site-dark site-steps-section">
      <div className="site-shell">
        <div className="site-dark-head">
          <div className="site-eyebrow light">How a session works</div>
          <h2 className="site-h2">From first login to the first successful workflow.</h2>
          <p className="site-lead light">
            No install, no training. One panel beside your product, and everyone gets their own guided tour.
          </p>
        </div>
        <div className="site-steps-grid">
          {STEPS.map((step) => (
            <article key={step.n} className="site-step-card">
              <div className="site-step-num">{step.n}</div>
              <h3>{step.title}</h3>
              <p>{step.body}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

export function ProblemTriptych() {
  return (
    <section className="site-section site-problem-triptych-section">
      <div className="site-shell">
        <SectionHead
          eyebrow="The problem"
          title={<>Software is faster to build.<br />Still slow to adopt.</>}
          lead="The product is ready. The knowledge is in the docs. The only missing part is someone to sit beside every user and show them the way — at the moment they need it."
        />
        <div className="site-triptych">
          {PROBLEM_CARDS.map((card) => (
            <article key={card.kicker} className={`site-triptych-card ${card.kicker === 'Remona' ? 'highlight' : ''}`}>
              <div className="site-triptych-kicker">{card.kicker}</div>
              <div className="site-triptych-label">{card.label}</div>
              <h3>{card.title}</h3>
              <p>{card.body}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

export function StackSection() {
  return (
    <section className="site-section site-stack-section">
      <div className="site-shell">
        <SectionHead
          eyebrow="One layer across your stack"
          title={<>Learns from your tools.<br />Reports back to them.</>}
          lead="Remona uses your product knowledge and the context of the session, then sends the outcome where your team already works."
        />
        <div className="site-stack-grid">
          <div className="site-stack-panel">
            <div className="site-stack-kicker">Product knowledge</div>
            <h3>What Remona learns from</h3>
            <div className="site-stack-list">
              {STACK_KNOWLEDGE.map((item) => (
                <div key={item.title}>
                  <BookOpen size={19} />
                  <div>
                    <b>{item.title}</b>
                    <span>{item.body}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="site-stack-bridge" aria-hidden>
            <span />
            <ArrowRight size={22} />
            <span />
          </div>
          <div className="site-stack-panel dark">
            <div className="site-stack-kicker">Session context</div>
            <h3>Where the result goes</h3>
            <div className="site-stack-list">
              {STACK_OUTPUTS.map((item) => (
                <div key={item.title}>
                  <Send size={19} />
                  <div>
                    <b>{item.title}</b>
                    <span>{item.body}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
        <p className="site-stack-note">Need another system? Use the generic webhook, API v1 or MCP — or bring your own automation.</p>
      </div>
    </section>
  );
}

export function ChannelsSection() {
  return (
    <section className="site-section site-channels-section">
      <div className="site-shell">
        <SectionHead
          eyebrow="Also runs in"
          title={<>One agent, wherever your users are.</>}
          lead="Start from your site, a link, a meeting, your own systems or an AI assistant. The same demo stays in sync everywhere."
        />
        <div className="site-channels-grid">
          {CHANNELS.map((channel) => {
            const Icon = channel.icon;
            return (
              <article key={channel.title} className="site-channel-card">
                <div className="site-feature-icon"><Icon size={22} /></div>
                <h3>{channel.title}</h3>
                <p>{channel.body}</p>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}

export function FeaturesSection() {
  return (
    <section className="site-section site-features-section">
      <div className="site-shell">
        <SectionHead
          eyebrow="What every session includes"
          title={<>A guided tour.<br />Not a demo video.</>}
          lead="People open a link, say what they want, and Remona shows them: on your product’s screens, with its own cursor, out loud."
        />
        <div className="site-features-grid">
          {FEATURES.map((feature) => {
            const Icon = feature.icon;
            return (
              <article key={feature.title} className="site-feature-card">
                <div className="site-feature-icon">
                  <Icon size={23} strokeWidth={2} />
                </div>
                <h3>{feature.title}</h3>
                <p>{feature.body}</p>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}

export function LiveMappedSection() {
  const modes = [
    {
      key: 'live',
      tag: 'Live',
      title: 'Remona uses your product. Live.',
      body: 'It opens the real product in a test account and actually clicks, types and navigates. Results are computed in front of the visitor, not replayed from a recording.',
      best: 'Best for: sales that depend on results, sandbox accounts and products that change often.',
      points: ['Every click is a real action', 'The visitor sees the result just created', 'Sandbox rules protect sensitive actions', 'Product changes show up immediately'],
    },
    {
      key: 'mapped',
      tag: 'Mapped',
      title: 'Recorded screens. No environment dependency.',
      body: 'Remona works on recorded screens of your product, with transitions and hotspots you can edit. It is fast, predictable and never touches a live system.',
      best: 'Best for: a fast start, sensitive access and slow products or demanding test environments.',
      points: ['Works even when your system is slow or down', 'Hotspots guide the visitor through the exact flow', 'Easy to update with a new recording', 'No permanent access to production'],
    },
  ];
  return (
    <section className="site-section site-modes-section" id="live-mapped">
      <div className="site-shell">
        <SectionHead
          eyebrow="Two ways"
          title={<>Two ways Remona can show your product.</>}
          lead="Remona talks, points, clicks and answers the same way in both. What changes is what it works on: recorded screens, or your product in a test account."
        />
        <div className="site-mode-grid">
          {modes.map((mode) => (
            <article key={mode.key} className={`site-mode-card ${mode.key === 'live' ? 'live' : 'mapped'}`}>
              <div className="site-mode-top">
                <span className="site-mode-tag">{mode.tag}</span>
                <span className="site-mode-dot" aria-hidden />
              </div>
              <h3>{mode.title}</h3>
              <p className="site-mode-body">{mode.body}</p>
              <ul className="site-check-list">
                {mode.points.map((point) => (
                  <li key={point}>
                    <Check size={17} strokeWidth={2.6} /> {point}
                  </li>
                ))}
              </ul>
              <p className="site-mode-best">{mode.best}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

type ShowcaseReport = {
  generatedAt?: string;
  session?: { frames?: number; durationSeconds?: number; transcript?: unknown[] };
  lead?: { visitor?: { name?: string; email?: string } };
};

export function ShowcaseSection() {
  const [report, setReport] = React.useState<ShowcaseReport | null>(null);
  React.useEffect(() => {
    let cancelled = false;
    fetch('/showcase/report.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled) setReport(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  const duration = report?.session?.durationSeconds || 31;
  const frames = report?.session?.frames || 54;
  const turns = report?.session?.transcript?.length || 8;
  return (
    <section className="site-section site-dark site-showcase-section">
      <div className="site-shell">
        <div className="site-showcase-grid">
          <div className="site-showcase-copy">
            <div className="site-eyebrow light">Showcase · a real session</div>
            <h2 className="site-h2">From a real call.<br />Acme is our sample product.</h2>
            <p className="site-lead light">
              Remona read Acme Invoicing from its URL, generated a demo, ran a voice conversation, captured the lead and exported two video formats from the same session.
            </p>
            <div className="site-showcase-stats">
              <div>
                <b>{duration}s</b>
                <span>conversation</span>
              </div>
              <div>
                <b>{frames}</b>
                <span>frames</span>
              </div>
              <div>
                <b>{turns}</b>
                <span>exchanges</span>
              </div>
              <div>
                <b>2×</b>
                <span>video formats</span>
              </div>
            </div>
            <div className="site-showcase-actions">
              <a className="site-btn site-btn-lime" href="/showcase">
                Full showcase <ArrowUpRight size={17} />
              </a>
              <a className="site-btn site-btn-outline-light" href="/d/showcase-acme">
                Talk to Remona <ArrowRight size={17} />
              </a>
            </div>
            <p className="site-showcase-caption">
              In this session: the question “Can it send payment reminders automatically?” was answered from approved documentation, and the lead was captured as Ada Lovelace.
            </p>
          </div>
          <div className="site-showcase-media">
            <div className="site-phone-frame">
              <div className="site-phone-bar">
                <span />
                <b>9:16 clip</b>
                <span />
              </div>
              <video
                controls
                muted
                playsInline
                preload="metadata"
                poster="/site/poster-highlight.jpg"
                src="/showcase/highlight-acme-9x16.mp4"
              />
            </div>
            <div className="site-showcase-chip">
              <Sparkles size={15} /> Clip from the call
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function WhySection() {
  return (
    <section className="site-section site-why-section">
      <div className="site-shell site-why-grid">
        <div>
          <div className="site-eyebrow">Why we built Remona</div>
          <h2 className="site-h2">AI made software faster to build. Remona makes it faster to adopt.</h2>
          <p className="site-lead">
            Every product ships faster than a team can show it. Demos still wait for a calendar, and the first conversation is still repeated by hand. Remona gives every visitor that first conversation — on the real product, at the moment they ask, in their language.
          </p>
        </div>
        <div className="site-why-points">
          {WHY_POINTS.map((point) => (
            <article key={point.title}>
              <h3>{point.title}</h3>
              <p>{point.body}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

export default function SiteHome() {
  const [heroLive, setHeroLive] = React.useState(false);
  return (
    <SiteLayout>
      <section className="site-hero">
        <div className="site-shell">
          <div className="site-hero-top">
            <div className="site-hero-copy">
              <div className="site-eyebrow">
                <span className="site-live-dot" /> Live AI agents · demo and onboard · open source
              </div>
              <h1>Live AI agents that demo and onboard users on your real product.</h1>
            </div>
            <div className="site-hero-side">
              <p className="site-hero-lead">
                Remona learns your product from your docs and a test account. Then it shows each lead or user around — live, by voice, on the real screen — and answers as they go.
              </p>
              <div className="site-hero-actions">
                <a className="site-btn site-btn-dark site-btn-lg" href="/claim">
                  Claim your free demo <ArrowRight size={18} />
                </a>
                <a className="site-btn site-btn-ghost site-btn-lg" href="/d/showcase-acme">
                  <Play size={17} fill="currentColor" /> Talk to Remona
                </a>
              </div>
              <p className="site-hero-free">See your product as an interactive demo. <b>300 minutes free.</b></p>
              <div className="site-hero-trust">
                <span><Check size={15} /> Open source</span>
                <span><Check size={15} /> Self-host or hosted</span>
                <span><Check size={15} /> Your model and voice keys</span>
              </div>
            </div>
          </div>

          <div className="site-hero-stage">
            <div className="site-browser">
              <div className="site-browser-bar">
                <div className="site-browser-dots"><i /><i /><i /></div>
                <div className="site-browser-url">remona / acme invoicing / demo</div>
                <div className="site-hero-switch" role="group" aria-label="Hero preview mode">
                  <button
                    type="button"
                    className={heroLive ? '' : 'on'}
                    aria-pressed={!heroLive}
                    onClick={() => setHeroLive(false)}
                  >
                    Watch
                  </button>
                  <button
                    type="button"
                    className={heroLive ? 'on' : ''}
                    aria-pressed={heroLive}
                    onClick={() => setHeroLive(true)}
                  >
                    Try live
                  </button>
                </div>
                <div className="site-browser-live"><span /> live</div>
              </div>
              {heroLive ? (
                <iframe
                  className="site-hero-live"
                  src="/d/showcase-acme?embed=1"
                  title="Remona live Acme demo"
                  allow="microphone; camera; autoplay"
                />
              ) : (
                <video
                  autoPlay
                  muted
                  loop
                  playsInline
                  preload="metadata"
                  poster="/site/poster-promo.jpg"
                  src="/showcase/promo-acme-16x9.mp4"
                />
              )}
              <div className="site-browser-caption">
                <span>Acme Invoicing</span>
                <b>
                  {heroLive
                    ? 'Live demo — talk to Remona right here.'
                    : '“Create invoice” — the whole flow, without touching the keyboard.'}
                </b>
              </div>
            </div>
            <aside className="site-session-card">
              <div className="site-session-top">
                <span className="site-session-name"><span className="site-live-dot" /> Remona</span>
                <span className="site-session-time">00:31</span>
              </div>
              <div className="site-session-orb" aria-hidden>
                <span />
              </div>
              <div className="site-session-state">Speaking · sharing screen</div>
              <div className="site-session-lines">
                <div className="agent">
                  <b>Remona</b>
                  <span>Opening New Invoice and filling in the first one.</span>
                </div>
                <div className="user">
                  <b>Lead</b>
                  <span>Can it send payment reminders automatically?</span>
                </div>
                <div className="agent">
                  <b>Remona</b>
                  <span>Yes — turn on automatic reminders in Settings.</span>
                </div>
              </div>
              <div className="site-session-lead">
                <CheckCircle2 size={18} />
                <div>
                  <b>Lead captured</b>
                  <span>email · transcript · summary</span>
                </div>
              </div>
            </aside>
          </div>

          <div className="site-hero-strip">
            {PROOF_ITEMS.map((item) => (
              <div key={item.n}>
                <span>{item.n}</span>
                <div>
                  <b>{item.title}</b>
                  <small>{item.sub}</small>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <ProblemTriptych />
      <StepsSection />
      <StackSection />
      <ChannelsSection />
      <ShowcaseSection />
      <FeaturesSection />
      <LiveMappedSection />

      <section className="site-section site-pricing-section" id="pricing">
        <div className="site-shell">
          <SectionHead
            eyebrow="Pricing"
            title={<>Public pricing. No call needed to hear the number.</>}
            lead="Self-host is free forever. Hosted plans are clear, monthly and without hidden minutes. The first 300 demo minutes are free to try, no card required."
          />
          <PricingCards />
          <p className="site-pricing-note">
            All prices are in US dollars, excluding VAT. Annual billing and company invoices are available on request.
          </p>
        </div>
      </section>

      <section className="site-section site-faq-section">
        <div className="site-shell site-faq-grid">
          <div className="site-faq-intro">
            <div className="site-eyebrow">Questions</div>
            <h2 className="site-h2">
              What sales and product teams ask.
            </h2>
            <p className="site-lead">If something is not here, send a request and we will answer concretely — no generic presentation.</p>
          </div>
          <SiteFaq />
        </div>
      </section>

      <WhySection />
      <SiteCtaBand />
    </SiteLayout>
  );
}
