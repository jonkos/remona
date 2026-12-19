import React from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock,
  Code2,
  FileText,
  Layers,
  MonitorPlay,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import { SiteCtaBand, SiteLayout } from './ui';
import { SiteFaq } from './SiteHome';
import { INDUSTRIES, INDUSTRY_MAP, SOLUTIONS, SOLUTION_MAP } from './content';

function SegmentHero({
  eyebrow,
  title,
  lead,
}: {
  eyebrow: string;
  title: string;
  lead: string;
}) {
  return (
    <section className="site-segment-hero">
      <div className="site-shell">
        <div className="site-eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
        <div className="site-segment-hero-bottom">
          <p className="site-lead">{lead}</p>
          <div className="site-segment-hero-actions">
            <a className="site-btn site-btn-dark site-btn-lg" href="/claim">
              Claim your free demo <ArrowRight size={18} />
            </a>
            <a className="site-btn site-btn-ghost site-btn-lg" href="/showcase">
              See a demo
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}

type SegmentProblem = { n: string; title: string; body: string };
type SegmentChange = { today: string; title: string; body: string; points: string[] };
type SegmentStep = { n: string; title: string; body: string };

function SegmentPage({
  eyebrow,
  title,
  lead,
  problemTitle,
  problems,
  changeTitle,
  changes,
  howTitle,
  steps,
  outputs,
  faqs,
  ctaTitle,
  ctaBody,
}: {
  eyebrow: string;
  title: string;
  lead: string;
  problemTitle: string;
  problems: SegmentProblem[];
  changeTitle: string;
  changes: SegmentChange[];
  howTitle: string;
  steps: SegmentStep[];
  outputs: string[];
  faqs: { q: string; a: string }[];
  ctaTitle: string;
  ctaBody: string;
}) {
  return (
    <SiteLayout>
      <SegmentHero eyebrow={eyebrow} title={title} lead={lead} />

      <section className="site-section site-segment-problem">
        <div className="site-shell">
          <div className="site-eyebrow">The problem</div>
          <h2 className="site-h2">{problemTitle}</h2>
          <div className="site-segment-problem-grid">
            {problems.map((problem) => (
              <article key={problem.n}>
                <span>{problem.n}</span>
                <h3>{problem.title}</h3>
                <p>{problem.body}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="site-section site-segment-changes">
        <div className="site-shell">
          <div className="site-eyebrow">What changes with Remona</div>
          <h2 className="site-h2">{changeTitle}</h2>
          <div className="site-segment-change-list">
            {changes.map((change, index) => (
              <article key={change.title} className={index % 2 ? 'flip' : ''}>
                <div className="site-change-copy">
                  <div className="site-change-today"><s>{change.today}</s></div>
                  <h3>{change.title}</h3>
                  <p>{change.body}</p>
                  <ul className="site-change-points">
                    {change.points.map((point) => (
                      <li key={point}>{point}</li>
                    ))}
                  </ul>
                </div>
                <div className="site-change-panel" aria-hidden>
                  <div className="site-change-panel-top"><span /><span /><span /></div>
                  <div className="site-change-panel-body">
                    <Sparkles size={22} />
                    <b>Remona is live</b>
                    <span>{change.points[0]}</span>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="site-section site-dark site-segment-how">
        <div className="site-shell">
          <div className="site-dark-head">
            <div className="site-eyebrow light">How it works</div>
            <h2 className="site-h2">{howTitle}</h2>
          </div>
          <div className="site-steps-grid">
            {steps.map((step) => (
              <article key={step.n} className="site-step-card">
                <div className="site-step-num">{step.n}</div>
                <h3>{step.title}</h3>
                <p>{step.body}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="site-section site-segment-outputs">
        <div className="site-shell">
          <div className="site-eyebrow">Context lands in</div>
          <div className="site-output-row">
            {outputs.map((output) => (
              <span key={output}>{output}</span>
            ))}
          </div>
        </div>
      </section>

      <section className="site-section site-faq-section">
        <div className="site-shell site-faq-grid">
          <div className="site-faq-intro">
            <div className="site-eyebrow">Questions</div>
            <h2 className="site-h2">What teams ask.</h2>
            <p className="site-lead">A real answer, not a brochure. If yours is not here, ask us directly.</p>
          </div>
          <SiteFaq items={faqs} />
        </div>
      </section>

      <SiteCtaBand title={ctaTitle} body={ctaBody} />
    </SiteLayout>
  );
}

const PRE_SALES = {
  eyebrow: 'For pre-sales',
  title: 'Every lead gets a live demo before the first call.',
  lead: 'Remona gives the first demo on your real product, by voice, the moment a lead asks. It answers their questions, learns what they need, and hands your rep a buyer who already knows the product.',
  problemTitle: 'Demand is there. Your demo capacity is not.',
  problems: [
    { n: '01', title: 'Leads wait days for a demo', body: 'The first demo waits for a free rep. By the time one is, the buyer has cooled off.' },
    { n: '02', title: 'Reps demo to the wrong buyers', body: 'An hour of preparation and a call, for a lead who was never a fit.' },
    { n: '03', title: 'Every demo is different', body: 'Some reps skip the parts that win deals. Buyers get the rep, not your best demo.' },
  ],
  changeTitle: 'The first demo stops waiting for a calendar.',
  changes: [
    {
      today: 'Leads wait days for a demo',
      title: 'A live demo the moment they ask',
      body: 'On your website, by link or in a Zoom, Meet or Teams call, in any time zone. Remona opens the real product and shows each step by voice. Leads interrupt and ask anything, as they would with a rep.',
      points: ['No scheduling', 'On the real product', 'Any time zone'],
    },
    {
      today: 'Pricing questions wait for a rep',
      title: 'Benefits and pricing, answered in the demo',
      body: 'When a lead asks what it costs or why it beats what they use now, Remona answers from what you approve. A lead who is ready can be sent to your booking link on the spot.',
      points: ['Your docs', 'Your terms', 'Booked call'],
    },
    {
      today: 'Reps demo to the wrong buyers',
      title: 'Qualified before the call',
      body: 'You give Remona the questions that matter to your team. It asks them in the flow of the demo, so your reps spend their time on deals that are ready.',
      points: ['Your questions', 'Asked in the demo', 'Ready buyers to your team'],
    },
    {
      today: 'Every demo is different',
      title: 'Your best demo, every time',
      body: 'Remona learns from your product docs, playbook and test account. It follows the workflows you approve and says only what you approve, pricing included.',
      points: ['Your playbook', 'Your rules', 'Change it from the dashboard'],
    },
  ],
  howTitle: 'From your playbook to a demo for every lead.',
  steps: [
    { n: '01', title: 'Share your product', body: 'Your docs, playbook and a test account. No rewriting: Remona learns from what you already have.' },
    { n: '02', title: 'Put Remona where leads ask', body: 'A button on your website, a link in your emails, or the meeting host page for Zoom, Meet and Teams.' },
    { n: '03', title: 'Remona gives the first demo', body: 'Live, by voice, on the real product. It answers questions and asks yours.' },
    { n: '04', title: 'Your rep picks up', body: 'Each buyer’s questions, priorities and context, in writing, in your dashboard and your CRM.' },
  ],
  outputs: ['HubSpot', 'Salesforce', 'Pipedrive', 'Intercom', 'monday.com', 'Generic webhook', 'Slack', 'Email'],
  faqs: [
    { q: 'Does Remona replace our sales reps?', a: 'No. It gives the first demo and qualifies, then hands ready buyers to your team. Your reps take the calls that need a person, with more context than a form ever gave them.' },
    { q: 'Does the demo show the real product?', a: 'Yes, in a test account of your actual software. Not a video, not just screenshots.' },
    { q: 'What does my rep get after a demo?', a: 'The buyer’s questions, priorities and context, in writing. You can also open the session and read the whole conversation.' },
    { q: 'Does Remona talk about pricing?', a: 'Only what you approve. You set what it can and cannot say, and it answers from the knowledge you provide.' },
    { q: 'How do we try it?', a: 'Claim your free demo. All we need is access to your product, and your first 300 minutes are free.' },
  ],
  ctaTitle: 'Give every lead a demo the moment they ask.',
  ctaBody: 'Your first 300 minutes are free. Test it on one workflow with real leads.',
};

const POST_SALES = {
  eyebrow: 'For post-sales',
  title: 'Every new customer gets a live guide to first value.',
  lead: 'Remona walks each new customer through setup inside your product, by voice, on the real screen. It answers how-to questions, shows what the next plan unlocks, and tells your team who is stuck and why.',
  problemTitle: 'Sign-ups are up. Activation is not.',
  problems: [
    { n: '01', title: 'New accounts stall', body: 'They sign up, get stuck on setup and quietly leave.' },
    { n: '02', title: 'Most accounts never get a call', body: 'CSMs repeat one walkthrough to account after account, and the smaller ones are left on their own.' },
    { n: '03', title: 'Churn starts at onboarding', body: 'Accounts that never learned the product leave first. The help center has the answer, but nobody opens it.' },
  ],
  changeTitle: 'Onboarding stops depending on who gets a call.',
  changes: [
    {
      today: 'New accounts stall',
      title: 'A guide to first value, for every account',
      body: 'Remona meets each new customer inside your product and walks them through setup, step by step, by voice. They interrupt and ask anything, as they would with a CSM.',
      points: ['Inside your product', 'On the real screen', 'Any time zone'],
    },
    {
      today: 'Most accounts never get a call',
      title: 'Every account covered, not only the big ones',
      body: 'Key accounts stay with your people. Remona covers the accounts that never get a call, and gives the long tail the same onboarding your best CSM would.',
      points: ['Key accounts to your CSMs', 'The long tail to Remona', 'Nobody left alone'],
    },
    {
      today: 'Churn starts at onboarding',
      title: 'Your team sees who is stuck, and why',
      body: 'After each session your team gets the questions, priorities and context in writing. You see which accounts finished setup, which are stuck, and which asked about the next plan.',
      points: ['Every question in writing', 'Buying signals for sales', 'In your dashboard'],
    },
  ],
  howTitle: 'From your help center to a guide inside your product.',
  steps: [
    { n: '01', title: 'Share your product', body: 'Your help center, guides and the workflows a new customer should finish. No rewriting.' },
    { n: '02', title: 'Put Remona where customers start', body: 'Inside your product, on your website, by link, or in your onboarding calls.' },
    { n: '03', title: 'Remona guides each customer', body: 'Setup step by step, by voice, on the real screen. It answers how-to questions as they come.' },
    { n: '04', title: 'Your team sees what happened', body: 'Who is stuck and why, with every question in writing, in your dashboard and your CRM.' },
  ],
  outputs: ['HubSpot', 'Intercom', 'Salesforce', 'Pipedrive', 'monday.com', 'Generic webhook', 'Slack', 'Email'],
  faqs: [
    { q: 'Will it replace our CSMs?', a: 'No. Key accounts stay with your people. Remona covers the accounts that never get a call.' },
    { q: 'How is Remona different from a support chatbot?', a: 'A chatbot replies with text. Remona opens your product and shows each step by voice.' },
    { q: 'Does Remona talk about upgrades and pricing?', a: 'Only what you approve. You set what it can and cannot say, and buying signals go to your team.' },
    { q: 'Do we need to rewrite our content?', a: 'No. Remona learns from the docs, guides and help articles you already have.' },
    { q: 'How do we try it?', a: 'Claim your free demo. All we need is access to your product, and your first 300 minutes are free.' },
  ],
  ctaTitle: 'Give every customer a guide to first value.',
  ctaBody: 'Your first 300 minutes are free. Test it on one workflow with real customers.',
};

export function SitePreSales() {
  return <SegmentPage {...PRE_SALES} />;
}

export function SitePostSales() {
  return <SegmentPage {...POST_SALES} />;
}

const GETTING_STARTED_STEPS = [
  { tag: 'Day 0', time: 'About 15 min', who: 'You', title: 'You send access', body: 'A test account, and anything that shows how you present your product today.' },
  { tag: 'Days 1 to 5', time: 'Us', who: 'Remona', title: 'We build the first version', body: 'We go through your product, write what Remona knows and says, and test it with real calls.' },
  { tag: 'About 30 min', time: 'You, then us', who: 'Together', title: 'You try it and tell us', body: 'Talk to Remona the way a buyer would, then tell us what to change. We change it.' },
  { tag: 'Any time', time: 'Both', who: 'Live', title: 'Live, and kept current', body: 'Share the link or place it on your site. Read every conversation, and ask for changes from your dashboard.' },
];

export function SiteGettingStarted() {
  return (
    <SiteLayout>
      <SegmentHero
        eyebrow="Getting started"
        title="Get your first demo"
        lead="All we need is access to your product: a test account. We build the first version with you, and you can change it whenever you like from your dashboard."
      />

      <section className="site-section site-timeline-section">
        <div className="site-shell">
          <div className="site-eyebrow">The first week</div>
          <h2 className="site-h2">Four steps. One working demo.</h2>
          <div className="site-timeline-grid">
            {GETTING_STARTED_STEPS.map((step) => (
              <article key={step.title}>
                <div className="site-timeline-tag">{step.tag}</div>
                <div className="site-timeline-dot" />
                <div className="site-timeline-meta">{step.who} · {step.time}</div>
                <h3>{step.title}</h3>
                <p>{step.body}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="site-section site-split-section">
        <div className="site-shell">
          <div className="site-eyebrow">Two ways to show your product</div>
          <h2 className="site-h2">Mapped or Live. You choose.</h2>
          <div className="site-split-grid">
            <div className="site-split-card light">
              <div className="site-mode-tag">Mapped</div>
              <h3>Recorded screens, ready almost immediately.</h3>
              <p className="site-split-lead">We record your product once, screen by screen, and Remona works on the recording. Your live product is not touched during calls.</p>
              <div className="site-eyebrow">What we need from you</div>
              <ul className="site-check-list">
                <li><Check size={17} /> Access to your product once: a test account.</li>
                <li><Check size={17} /> The screens that matter most, if you know them. We can find them too.</li>
              </ul>
            </div>
            <div className="site-split-card dark">
              <div className="site-mode-tag">Live</div>
              <h3>Your real product, in a sandbox account.</h3>
              <p className="site-split-lead">Remona signs in to a test account set aside for it and uses your real product during the call. Best when visitors type in their own data.</p>
              <div className="site-eyebrow light">What we need from you</div>
              <ul className="site-check-list light">
                <li><Check size={17} /> A test account with realistic example data, that stays open.</li>
                <li><Check size={17} /> What Remona must never press: billing, invitations, emails to real people.</li>
                <li><Check size={17} /> Someone to tell us when your product changes a lot.</li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      <section className="site-section site-getting-more">
        <div className="site-shell site-getting-more-grid">
          <div>
            <div className="site-eyebrow">Optional, but useful</div>
            <h2 className="site-h2">What makes the demo even better.</h2>
            <p className="site-lead">None of this is needed to start. The closer Remona gets to your best presenter, the better it sells.</p>
          </div>
          <div className="site-getting-list">
            {[
              ['A short brief', 'Who your visitors are, what to show first, and how a good call ends: a trial, a booked call.'],
              ['A real demo', 'A recording or a transcript of one of your best live demos.'],
              ['Slides and docs', 'Your sales deck, one-pagers, onboarding guides and help articles.'],
              ['Questions people ask', 'Objections, pricing, comparisons, and the answers you give.'],
              ['Links to hand over', 'Pricing, sign-up, booking, help center. Remona shows them when people ask.'],
              ['What to avoid', 'Topics to stay away from, words you never use, features not released yet.'],
            ].map(([title, body]) => (
              <div key={title} className="site-getting-item">
                <FileText size={19} />
                <div>
                  <b>{title}</b>
                  <span>{body}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="site-section site-split-section">
        <div className="site-shell site-split-grid">
          <div className="site-split-card light">
            <div className="site-eyebrow">Easy to keep up to date</div>
            <h3>Change it whenever you like.</h3>
            <ul className="site-check-list">
              <li><Check size={17} /> Read every conversation: questions, screens and emails.</li>
              <li><Check size={17} /> See what visitors struggled with: unanswered questions and confusing steps.</li>
              <li><Check size={17} /> Ask for a change in plain words, or update it from the dashboard.</li>
              <li><Check size={17} /> Connect your AI assistant to the dashboard and ask what visitors asked this week.</li>
            </ul>
          </div>
          <div className="site-split-card light">
            <div className="site-eyebrow">Safe by design</div>
            <h3>Test account, not customer data.</h3>
            <ul className="site-check-list">
              <li><Check size={17} /> In Live mode Remona uses a separate test account, never your customers’ data.</li>
              <li><Check size={17} /> It never deletes, never logs out and never presses what you list. Visitors cannot either.</li>
              <li><Check size={17} /> The login is kept as a secret, used only on your product’s address, and never shown to visitors.</li>
            </ul>
          </div>
        </div>
      </section>

      <section className="site-section site-getting-more">
        <div className="site-shell site-getting-more-grid">
          <div>
            <div className="site-eyebrow">Connect your systems</div>
            <h2 className="site-h2">One key controls it all.</h2>
            <p className="site-lead">Optional, for teams with a developer. A few hours to a day, once.</p>
          </div>
          <div className="site-getting-list">
            {[
              ['Embed on your site', 'Place the demo in your site and start it from your own buttons.'],
              ['Send leads to your CRM', 'Send visitors’ emails and call summaries to HubSpot or any webhook.'],
              ['Keep knowledge current', 'Update what Remona knows when your pricing or docs change.'],
              ['Pull data into reports', 'Read sessions, insights and findings through the API or MCP.'],
            ].map(([title, body]) => (
              <div key={title} className="site-getting-item">
                <Code2 size={19} />
                <div>
                  <b>{title}</b>
                  <span>{body}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <SiteCtaBand
        title="Ready for your first demo?"
        body="Send us access and anything you already have. You get a first version you can put in front of real users."
      />
    </SiteLayout>
  );
}

export function SiteUseCases() {
  return (
    <SiteLayout>
      <SegmentHero
        eyebrow="Use cases"
        title="One agent for the moments when someone needs to see the product."
        lead="Remona runs the first live conversation for sales, onboarding, enablement and product marketing. The same product, the same knowledge, a different goal for each team."
      />
      <section className="site-section">
        <div className="site-shell">
          <div className="site-listing-grid">
            {SOLUTIONS.map((solution) => (
              <a key={solution.slug} className="site-listing-card" href={`/solutions/${solution.slug}`}>
                <div className="site-listing-kicker">Use case</div>
                <h2>{solution.label}</h2>
                <h3>{solution.headline}</h3>
                <p>{solution.lead}</p>
                <span>Explore <ArrowRight size={16} /></span>
              </a>
            ))}
          </div>
        </div>
      </section>
      <SiteCtaBand />
    </SiteLayout>
  );
}

export function SiteSolution({ slug }: { slug: string }) {
  const solution = SOLUTION_MAP[slug];
  if (!solution) return <SiteHomeFallback />;
  return (
    <SiteLayout>
      <SegmentHero eyebrow={`Use case · ${solution.label}`} title={solution.headline} lead={solution.lead} />
      <section className="site-section site-listing-detail">
        <div className="site-shell site-listing-detail-grid">
          <div>
            <div className="site-eyebrow">What changes</div>
            <h2 className="site-h2">Less repeating. More people shown the product.</h2>
            <p className="site-lead">{solution.lead}</p>
          </div>
          <div className="site-listing-points">
            {solution.points.map((point) => (
              <div key={point}><CheckCircle2 size={21} /><span>{point}</span></div>
            ))}
            <div className="site-example-box">
              <Sparkles size={18} />
              <div>
                <b>Example call</b>
                <p>{solution.example}</p>
              </div>
            </div>
          </div>
        </div>
      </section>
      <section className="site-section site-split-section">
        <div className="site-shell site-split-grid">
          <div className="site-split-card light">
            <div className="site-eyebrow">Before</div>
            <h3>Another walkthrough in a calendar.</h3>
            <p className="site-split-lead">A person repeats the same steps, in their own way, when they have time. The knowledge stays in their head and the evidence stays in a call recording.</p>
          </div>
          <div className="site-split-card dark">
            <div className="site-eyebrow light">With Remona</div>
            <h3>Every visitor gets the same first conversation.</h3>
            <p className="site-split-lead">By voice, on the real product, at the moment they ask. The questions, screens, transcript and lead are saved for your team.</p>
          </div>
        </div>
      </section>
      <SiteCtaBand title={`${solution.headline}`} body={solution.example} />
    </SiteLayout>
  );
}

export function SiteIndustries() {
  return (
    <SiteLayout>
      <SegmentHero
        eyebrow="Industries"
        title="Every product has a first workflow. Remona shows it."
        lead="The first success looks different in every industry. Remona learns your product and guides each user to the workflow that makes them stay."
      />
      <section className="site-section">
        <div className="site-shell">
          <div className="site-listing-grid">
            {INDUSTRIES.map((industry) => (
              <a key={industry.slug} className="site-listing-card" href={`/industries/${industry.slug}`}>
                <div className="site-listing-kicker">Industry</div>
                <h2>{industry.label}</h2>
                <h3>{industry.headline}</h3>
                <p>{industry.lead}</p>
                <span>Explore <ArrowRight size={16} /></span>
              </a>
            ))}
          </div>
        </div>
      </section>
      <SiteCtaBand />
    </SiteLayout>
  );
}

export function SiteIndustry({ slug }: { slug: string }) {
  const industry = INDUSTRY_MAP[slug];
  if (!industry) return <SiteHomeFallback />;
  return (
    <SiteLayout>
      <SegmentHero eyebrow={`Industry · ${industry.label}`} title={industry.headline} lead={industry.lead} />
      <section className="site-section site-listing-detail">
        <div className="site-shell site-listing-detail-grid">
          <div>
            <div className="site-eyebrow">What changes</div>
            <h2 className="site-h2">From sign-up to the first real result.</h2>
            <p className="site-lead">{industry.lead}</p>
          </div>
          <div className="site-listing-points">
            {industry.points.map((point) => (
              <div key={point}><CheckCircle2 size={21} /><span>{point}</span></div>
            ))}
            <div className="site-example-box">
              <Sparkles size={18} />
              <div>
                <b>Example call</b>
                <p>{industry.example}</p>
              </div>
            </div>
          </div>
        </div>
      </section>
      <section className="site-section site-split-section">
        <div className="site-shell site-split-grid">
          <div className="site-split-card light">
            <div className="site-eyebrow">The old way</div>
            <h3>A help article and a hope.</h3>
            <p className="site-split-lead">The answer is somewhere in the docs. The user has to find it, translate it into clicks and guess what happens next.</p>
          </div>
          <div className="site-split-card dark">
            <div className="site-eyebrow light">With Remona</div>
            <h3>A live guide through the first workflow.</h3>
            <p className="site-split-lead">Remona opens the product, shows each step on the real screen, answers questions and records what happened.</p>
          </div>
        </div>
      </section>
      <SiteCtaBand title={industry.headline} body={industry.example} />
    </SiteLayout>
  );
}

function SiteHomeFallback() {
  return (
    <SiteLayout>
      <section className="site-section">
        <div className="site-shell">
          <div className="site-eyebrow">Not found</div>
          <h2 className="site-h2">That page does not exist.</h2>
          <p className="site-lead">Go back to the <a href="/" className="site-inline-link">home page</a> or see all <a href="/use-cases" className="site-inline-link">use cases</a>.</p>
        </div>
      </section>
    </SiteLayout>
  );
}
