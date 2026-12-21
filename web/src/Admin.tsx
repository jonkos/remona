import React from 'react';
import { Drawer } from 'vaul';
import { Tabs } from '@base-ui-components/react/tabs';
import { Dialog } from '@base-ui-components/react/dialog';
import { Toaster, toast } from 'sonner';
import {
  Activity,
  AudioLines,
  Check,
  ChevronDown,
  Sparkles,
  ChartNoAxesColumn,
  Code2,
  CreditCard,
  ExternalLink,
  Flag,
  Inbox,
  LayoutGrid,
  LogOut,
  MessagesSquare,
  Plus,
  Search,
  ShieldCheck,
  Users,
  Video,
  X,
} from 'lucide-react';
import { BorderBeam, NumberTicker, ShinyText } from './components/magic';
import { PrivacyVaultAdmin } from './PrivacyVaultAdmin';
import { TrustCenterAdmin } from './TrustCenterAdmin';

type LinkCard = { label: string; url: string };
type Sandbox = {
  url?: string;
  enter?: string[];
  places?: { name: string; url: string }[];
  greeting?: string;
  starters?: string[];
  preload?: boolean;
  menus?: boolean;
  hide?: string[];
  never?: string[];
  confirm?: string[];
  ask?: string[];
  neverType?: string[];
  allow?: string[];
  mail?: string;
  perVisitor?: boolean;
  allocateUrl?: string;
  releaseUrl?: string;
};

type Flow = {
  id: string;
  token: string;
  slug?: string;
  name: string;
  product: string;
  audience: string;
  goal: string;
  opening: string;
  headline: string;
  presenter: string;
  targetUrl: string;
  allowedOrigins: string[];
  knowledge: string;
  knowledgeUrls: string[];
  knowledgeSyncs?: Array<{ provider: string; source: string; at: string; pages: number; chars: number; warnings?: string[]; truncated?: boolean }>;
  links: LinkCard[];
  steps: any[];
  mode: 'live' | 'mapped';
  status: 'active' | 'paused' | 'archived';
  sandbox: Sandbox;
  screens: any[];
  screenDrift?: { at: string; results: Array<{ screenId: string; title: string; url: string; status: string; missingHotspots: string[]; hotspotCount: number; titleNow?: string; detail?: string }> };
  selfHeal?: { enabled?: boolean; autoRepair?: boolean; autoRollback?: boolean; webhookUrl?: string; slack?: boolean; lastRunAt?: string; lastStatus?: string; lastMessage?: string; lastAction?: string; lastHealAt?: string; lastRollbackAt?: string; lastAlertAt?: string; lastAlertOk?: boolean; lastAlertDetail?: string; consecutiveFailures?: number };
  language: string;
  voiceProfileId?: string | null;
  pronunciations?: Array<{ from: string; to: string }>;
  sttHotwords?: string[];
  brandColor?: string;
  brandAccent?: string;
  brandTagline?: string;
  brandLogo?: string;
  videoTemplate?: string;
  videoMusic?: string;
  videoLanguage?: string;
  maxMinutes: number;
  maxSessionsPerDay: number;
  askEmail: boolean;
  theme: 'dark' | 'light';
  ctaLabel: string;
  ctaUrl: string;
  agentMode?: string;
  ab?: {
    enabled: boolean;
    openingB?: string;
    ctaLabelB?: string;
    ctaUrlB?: string;
    autoWinner?: boolean;
    minSessions?: number;
    minLift?: number;
    metric?: 'completion' | 'lead';
    winner?: 'A' | 'B' | null;
    winnerAt?: string;
    winnerReason?: string;
    startedAt?: string;
  } | null;
  qualify: any;
  createdAt: string;
  updatedAt: string;
};

type SessionInfo = {
  id: string;
  flowId: string;
  status: string;
  transcript: { role: string; text: string; at: string }[];
  lead?: { name?: string; email: string; note?: string };
  visitor?: { id?: string; email?: string; name?: string; company?: string };
  source?: Record<string, string>;
  linkCode?: string;
  page?: string;
  language?: string;
  startedAt?: string;
  endedAt?: string;
  durationSeconds?: number;
  screensReached?: string[];
  summary?: string;
  rating?: number;
  completed?: boolean;
  ready?: boolean;
  answers?: { question: string; answer: string }[];
  createdAt: string;
  recap?: EmailDraft;
  followUp?: EmailDraft;
  crm?: CrmDelivery[];
  handoff?: {
    requestedAt: string;
    status: string;
    reason?: string;
    resolvedAt?: string;
    notifiedAt?: string;
    brief?: any;
    deliveries?: CrmDelivery[];
  };
  crmContext?: {
    provider: string;
    externalId: string;
    externalDealId?: string;
    name?: string;
    email?: string;
    company?: string;
    lifecycleStage?: string;
    owner?: string;
    dealStage?: string;
    dealAmount?: number;
    dealCurrency?: string;
    updatedAt?: string;
    pulledAt?: string;
  };
  routing?: {
    at: string;
    ruleId?: string;
    ruleName?: string;
    assignee?: string;
    email?: string;
    note?: string;
    reason: string;
    score?: number;
    matches?: string[];
  };
  alerts?: Array<{ kind: string; provider: string; ok: boolean; at: string; detail?: string; score?: number; assignee?: string }>;
  recording?: { status: string; videoUrl?: string; hasAudio?: boolean; durationSeconds?: number; error?: string };
  emailEvents?: Array<{ type: string; url?: string; at: string }>;
  branch?: string;
  branchLabel?: string;
  task?: string;
  intelligence?: { score: number; intent: string; signals: string[]; nextAction: string };
};

type EmailDraft = {
  to?: string;
  subject: string;
  body: string;
  createdAt: string;
  dueAt?: string;
  sentAt?: string;
  canceledAt?: string;
  provider?: string;
  error?: string;
};

type CrmDelivery = { provider: string; ok: boolean; at: string; detail?: string };

type ChangeRequest = {
  id: string;
  demoId?: string;
  sessionId?: string;
  kind: string;
  name?: string;
  email?: string;
  message: string;
  source?: Record<string, string>;
  page?: string;
  referrer?: string;
  status: string;
  createdAt: string;
  updatedAt: string;
};

type Finding = {
  id: string;
  demoId: string;
  sessionId?: string;
  kind: string;
  text: string;
  handled: boolean;
  mergedInto?: string;
  suggestion?: string;
  suggestionAt?: string;
  suggestionSource?: string;
  timesSeen: number;
  lastSeenAt: string;
  createdAt: string;
};

type ApiKey = { id: string; name: string; key: string; createdAt: string; lastUsedAt?: string };
type ShareLink = {
  id: string;
  demoId: string;
  name: string;
  code: string;
  clicks: number;
  createdAt: string;
  url?: string;
  sessions?: number;
  minutes?: number;
  avg_rating?: number | null;
  expiresAt?: string;
  signed?: boolean;
  expired?: boolean;
  revoked?: boolean;
  revokedAt?: string;
  crm?: {
    provider?: string;
    event?: string;
    externalId?: string;
    contactId?: string;
    leadId?: string;
    dealId?: string;
    stage?: string;
    owner?: string;
    amount?: number;
    currency?: string;
  };
  personalization?: { uid?: string; name?: string; email?: string; company?: string; plan?: string; goal?: string };
  videoJobId?: string;
  video?: any;
};

type CrmWebhookInfo = {
  endpoint: string;
  configured: boolean;
  enabled: boolean;
  prefix?: string | null;
  defaultFlowId?: string | null;
  autoVideo: boolean;
  defaultTtlHours: number;
  lastReceivedAt?: string | null;
  updatedAt?: string | null;
};
type OAuthTokenInfo = { client_id: string; client_name: string; user_id?: string | null; scope: string; created_at: string; expires_at: string };

type View = 'library' | 'sessions' | 'ops' | 'meetings' | 'insights' | 'findings' | 'requests' | 'team' | 'billing' | 'voices' | 'trust' | 'privacy' | 'developers' | 'editor';
type EditorForm = {
  name: string;
  product: string;
  audience: string;
  goal: string;
  opening: string;
  headline: string;
  presenter: string;
  targetUrl: string;
  slug: string;
  status: string;
  mode: string;
  language: string;
  voiceProfileId: string;
  pronunciationsText: string;
  sttHotwordsText: string;
  brandColor: string;
  brandAccent: string;
  brandTagline: string;
  brandLogo: string;
  videoTemplate: string;
  videoMusic: string;
  videoLanguage: string;
  theme: string;
  maxMinutes: string;
  maxSessionsPerDay: string;
  askEmail: boolean;
  listed: boolean;
  marketplaceCategory: string;
  marketplaceTags: string;
  marketplaceDescription: string;
  marketplaceAuthor: string;
  marketplaceFeatured: boolean;
  marketplaceTeamCatalog: boolean;
  ctaLabel: string;
  ctaUrl: string;
  agentMode: string;
  abEnabled: boolean;
  abOpeningB: string;
  abCtaLabelB: string;
  abCtaUrlB: string;
  abAutoWinner: boolean;
  abMinSessions: string;
  abMinLift: string;
  abMetric: string;
  knowledge: string;
  stepsText: string;
  branchesText: string;
  goldenQuestionsText: string;
  links: LinkCard[];
  starters: string;
  greeting: string;
  hide: string;
  never: string;
  confirm: string;
  ask: string;
  neverType: string;
  allow: string;
  mail: string;
  preload: boolean;
  sandboxPerVisitor: boolean;
  sandboxAllocateUrl: string;
  sandboxReleaseUrl: string;
  qualifyQuestions: string;
  qualifyReadyWhen: string;
  qualifyReadyLink: string;
  qualifyOtherLink: string;
  screens: any[];
};

const LANGUAGES = ['en', 'sr', 'de', 'fr', 'es', 'it', 'pt', 'nl', 'pl', 'cs', 'sk', 'hu', 'ro', 'bg', 'hr', 'sl', 'ru', 'uk', 'tr', 'el', 'he', 'ar', 'hi', 'ja', 'ko', 'zh', 'sv', 'da', 'fi', 'no', 'id', 'vi', 'th'];

type KnowledgeConnectorField = { key: string; label: string; placeholder?: string; secret?: boolean };
const KNOWLEDGE_CONNECTORS: Array<{ id: string; label: string; hint: string; fields: KnowledgeConnectorField[] }> = [
  {
    id: 'github',
    label: 'GitHub repository',
    hint: 'Imports Markdown, MDX, HTML and text files from a repo path (recurses into folders). Token is optional for public repos.',
    fields: [
      { key: 'owner', label: 'Owner / org', placeholder: 'acme' },
      { key: 'repo', label: 'Repository', placeholder: 'product-docs' },
      { key: 'path', label: 'Path (optional)', placeholder: 'docs' },
      { key: 'ref', label: 'Branch or tag (optional)', placeholder: 'main' },
      { key: 'token', label: 'GitHub token (optional)', placeholder: 'ghp_…', secret: true },
    ],
  },
  {
    id: 'notion',
    label: 'Notion',
    hint: 'Uses a Notion integration token. Leave page ids empty to import the pages shared with the integration (up to max pages).',
    fields: [
      { key: 'pageIds', label: 'Page ids (optional, comma-separated)', placeholder: '32-hex-id, 32-hex-id' },
      { key: 'token', label: 'Notion integration token', placeholder: 'secret_…', secret: true },
    ],
  },
  {
    id: 'zendesk',
    label: 'Zendesk Help Center',
    hint: 'Reads public Help Center articles. Add email + API token for private/authenticated help centers.',
    fields: [
      { key: 'subdomain', label: 'Subdomain (optional if base URL set)', placeholder: 'acme' },
      { key: 'baseUrl', label: 'Base URL (optional, for staging/tests)', placeholder: 'https://acme.zendesk.com' },
      { key: 'email', label: 'Agent email (optional)', placeholder: 'support@acme.com' },
      { key: 'token', label: 'API token (optional)', placeholder: '…', secret: true },
      { key: 'locale', label: 'Locale (optional)', placeholder: 'en-us' },
    ],
  },
  {
    id: 'confluence',
    label: 'Confluence',
    hint: 'Imports pages from one Confluence space. Use email + API token for Confluence Cloud.',
    fields: [
      { key: 'baseUrl', label: 'Base URL', placeholder: 'https://acme.atlassian.net/wiki' },
      { key: 'spaceKey', label: 'Space key', placeholder: 'PROD' },
      { key: 'email', label: 'Email (optional)', placeholder: 'docs@acme.com' },
      { key: 'token', label: 'API token (optional)', placeholder: '…', secret: true },
    ],
  },
  {
    id: 'gitbook',
    label: 'GitBook / docs site',
    hint: 'Reads the sitemap of a public docs site and imports up to max pages (20 max).',
    fields: [
      { key: 'baseUrl', label: 'Base URL', placeholder: 'https://docs.acme.com' },
      { key: 'sitemapPath', label: 'Sitemap path (optional)', placeholder: '/sitemap.xml' },
    ],
  },
];

function linesToList(v: string): string[] {
  return v
    .split(/\n|,/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function formFromFlow(flow: Flow | null): EditorForm {
  const s = flow?.sandbox || {};
  return {
    name: flow?.name || '',
    product: flow?.product || '',
    audience: flow?.audience || '',
    goal: flow?.goal || '',
    opening: flow?.opening || '',
    headline: flow?.headline || '',
    presenter: flow?.presenter || 'Demo agent',
    targetUrl: flow?.targetUrl || '',
    slug: flow?.slug || '',
    status: flow?.status || 'active',
    mode: flow?.mode || 'live',
    language: flow?.language || 'en',
    voiceProfileId: flow?.voiceProfileId || '',
    pronunciationsText: (flow?.pronunciations || []).map((p) => `${p.from} = ${p.to}`).join('\n'),
    sttHotwordsText: (flow?.sttHotwords || []).join('\n'),
    brandColor: flow?.brandColor || '#ff9a3c',
    brandAccent: flow?.brandAccent || '#6366f1',
    brandTagline: flow?.brandTagline || '',
    brandLogo: flow?.brandLogo || '',
    videoTemplate: flow?.videoTemplate || 'clean',
    videoMusic: flow?.videoMusic || 'none',
    videoLanguage: flow?.videoLanguage || '',
    theme: flow?.theme || 'dark',
    maxMinutes: String(flow?.maxMinutes ?? 8),
    maxSessionsPerDay: String(flow?.maxSessionsPerDay ?? 100),
    askEmail: Boolean(flow?.askEmail),
    listed: Boolean(flow?.listed),
    marketplaceCategory: flow?.marketplace?.category || '',
    marketplaceTags: (flow?.marketplace?.tags || []).join(', '),
    marketplaceDescription: flow?.marketplace?.description || '',
    marketplaceAuthor: flow?.marketplace?.author || '',
    marketplaceFeatured: Boolean(flow?.marketplace?.featured),
    marketplaceTeamCatalog: Boolean(flow?.marketplace?.teamCatalog),
    ctaLabel: flow?.ctaLabel || '',
    ctaUrl: flow?.ctaUrl || '',
    agentMode: flow?.agentMode || 'auto',
    abEnabled: Boolean(flow?.ab?.enabled),
    abOpeningB: flow?.ab?.openingB || '',
    abCtaLabelB: flow?.ab?.ctaLabelB || '',
    abCtaUrlB: flow?.ab?.ctaUrlB || '',
    abAutoWinner: Boolean(flow?.ab?.autoWinner),
    abMinSessions: flow?.ab?.minSessions !== undefined ? String(flow.ab.minSessions) : '',
    abMinLift: flow?.ab?.minLift !== undefined ? String(flow.ab.minLift) : '',
    abMetric: flow?.ab?.metric || 'completion',
    knowledge: flow?.knowledge || '',
    stepsText: JSON.stringify(flow?.steps || [], null, 2),
    branchesText: JSON.stringify(flow?.branches || [], null, 2),
    goldenQuestionsText: JSON.stringify(flow?.goldenQuestions || [], null, 2),
    links: flow?.links?.length ? flow.links.map((l) => ({ ...l })) : [],
    starters: (s.starters || []).join('\n'),
    greeting: s.greeting || '',
    hide: (s.hide || []).join('\n'),
    never: (s.never || []).join('\n'),
    confirm: (s.confirm || []).join('\n'),
    ask: (s.ask || []).join('\n'),
    neverType: (s.neverType || []).join('\n'),
    allow: (s.allow || []).join('\n'),
    mail: s.mail || '',
    preload: Boolean(s.preload),
    sandboxPerVisitor: Boolean(s.perVisitor),
    sandboxAllocateUrl: s.allocateUrl || '',
    sandboxReleaseUrl: s.releaseUrl || '',
    qualifyQuestions: (flow?.qualify?.questions || []).join('\n'),
    qualifyReadyWhen: flow?.qualify?.ready_when || '',
    qualifyReadyLink: flow?.qualify?.ready_link || '',
    qualifyOtherLink: flow?.qualify?.other_link || '',
    screens: flow?.screens ? JSON.parse(JSON.stringify(flow.screens)) : [],
  };
}

function emptyFlowForm(): EditorForm {
  return {
    ...formFromFlow(null),
    targetUrl: '',
    name: '',
    product: '',
    presenter: 'Demo agent',
    stepsText: JSON.stringify(
      [
        { say: 'Hi! I will show you around.', action: 'click', matchText: 'New Invoice' },
        { action: 'done' },
      ],
      null,
      2
    ),
  };
}

function fmtDate(v?: string) {
  if (!v) return '—';
  try {
    return new Date(v).toLocaleString();
  } catch {
    return v;
  }
}

function fmtDuration(s?: number) {
  if (s === undefined || s === null) return '—';
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return m ? `${m}m ${sec}s` : `${sec}s`;
}

function changeRequestSource(r: ChangeRequest): string {
  const source = r.source || {};
  const parts: string[] = [];
  for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']) {
    if (source[key]) parts.push(`${key.replace(/^utm_/, '')}=${source[key]}`);
  }
  if (source.ref) parts.push(`ref=${source.ref}`);
  if (r.page) parts.push(r.page);
  if (r.referrer) parts.push(`from ${r.referrer}`);
  return parts.join(' · ');
}

function buyerInitials(name?: string) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return parts.slice(0, 2).map((part) => part[0]?.toUpperCase() || '').join('');
}

function buyerStageLabel(stage: string) {
  if (stage === 'next_step') return 'Next step';
  return stage ? stage[0].toUpperCase() + stage.slice(1) : 'Question';
}

function buyerScoreLabel(score: number) {
  if (score >= 75) return 'Strong buyer confidence';
  if (score >= 50) return 'Mixed signals';
  return 'Needs work before launch';
}

function download(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

const NAV: { id: View; label: string; icon: React.ComponentType<{ size?: number; strokeWidth?: number }> }[] = [
  { id: 'library', label: 'Library', icon: LayoutGrid },
  { id: 'sessions', label: 'Sessions', icon: MessagesSquare },
  { id: 'ops', label: 'Operations', icon: Activity },
  { id: 'meetings', label: 'Meetings', icon: Video },
  { id: 'insights', label: 'Insights', icon: ChartNoAxesColumn },
  { id: 'findings', label: 'Findings', icon: Flag },
  { id: 'requests', label: 'Requests', icon: Inbox },
  { id: 'team', label: 'Team', icon: Users },
  { id: 'billing', label: 'Billing', icon: CreditCard },
  { id: 'voices', label: 'Voice Studio', icon: AudioLines },
  { id: 'trust', label: 'Trust Center', icon: ShieldCheck },
  { id: 'privacy', label: 'Privacy', icon: ShieldCheck },
  { id: 'developers', label: 'Developers', icon: Code2 },
];

function makeBookmarklet(base: string, demo: string, apiKey: string): string {
  const endpoint = `${base.replace(/\/$/, '')}/api/v1/demos/${encodeURIComponent(demo)}/screens/import`;
  const code = [
    '(async function(){try{',
    "var sel='a,button,input,textarea,select,[role=\"button\"],[role=\"link\"],[role=\"tab\"],summary,label';",
    'var vw=window.innerWidth||1280,vh=window.innerHeight||800,hs=[],seen={};',
    'var els=Array.from(document.querySelectorAll(sel));',
    'for(var i=0;i<els.length;i++){var el=els[i],r=el.getBoundingClientRect(),st=getComputedStyle(el);',
    "if(r.width<12||r.height<12||st.visibility==='hidden'||st.display==='none')continue;",
    'if(r.bottom<0||r.right<0||r.top>vh||r.left>vw)continue;',
    "var label=(el.innerText||el.value||el.getAttribute('aria-label')||el.getAttribute('placeholder')||el.getAttribute('title')||'').replace(/\\s+/g,' ').trim().slice(0,70);",
    'if(!label)continue;',
    'var x=Math.max(0,Math.min(1,r.left/vw)),y=Math.max(0,Math.min(1,r.top/vh));',
    'var w=Math.max(0.005,Math.min(1-x,r.width/vw)),h=Math.max(0.005,Math.min(1-y,r.height/vh));',
    "var key=label+'|'+x.toFixed(2)+'|'+y.toFixed(2)+'|'+w.toFixed(2)+'|'+h.toFixed(2);if(seen[key])continue;seen[key]=1;",
    "hs.push({id:'h'+(hs.length+1),label:label,x:Math.round(x*1000)/1000,y:Math.round(y*1000)/1000,w:Math.round(w*1000)/1000,h:Math.round(h*1000)/1000,tag:el.tagName.toLowerCase()});",
    'if(hs.length>=30)break;}',
    'var img;',
    "try{var st=await navigator.mediaDevices.getDisplayMedia({video:{preferCurrentTab:true}});var v=document.createElement('video');v.muted=true;v.srcObject=st;await v.play();await new Promise(function(r){setTimeout(r,300)});var c=document.createElement('canvas');c.width=v.videoWidth;c.height=v.videoHeight;c.getContext('2d').drawImage(v,0,0);img=c.toDataURL('image/jpeg',0.8);st.getTracks().forEach(function(t){t.stop()});}",
    "catch(e){alert('Remona: screen capture was cancelled ('+e.message+')');return;}",
    "var h1=(document.querySelector('h1')&&document.querySelector('h1').innerText||'').replace(/\\s+/g,' ').trim();",
    "var title=(h1||document.title||'Screen').trim().slice(0,100);",
    "var sub=(document.querySelector('h1 + p, main p')&&document.querySelector('h1 + p, main p').innerText||'').replace(/\\s+/g,' ').trim();",
    "var caption=[h1,sub].filter(Boolean).join(' — ').slice(0,600);",
    "var text=(document.body.innerText||'').replace(/\\s+/g,' ').trim().slice(0,2000);",
    'var res=await fetch(' + JSON.stringify(endpoint) + ",{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+ " + JSON.stringify(apiKey) + "},body:JSON.stringify({title:title,url:location.href,image:img,caption:caption,text:text,hotspots:hs})});",
    "alert(res.ok?'Remona: screen saved':('Remona error: '+await res.text()));",
    "}catch(e){alert('Remona error: '+e.message)}})();",
  ].join('');
  return 'javascript:' + encodeURIComponent(code);
}

export function Admin() {
  const origin = window.location.origin;
  const [view, setView] = React.useState<View>('library');
  const [flows, setFlows] = React.useState<Flow[]>([]);
  const [demoHealth, setDemoHealth] = React.useState<Record<string, any>>({});
  const [healthFlow, setHealthFlow] = React.useState<Flow | null>(null);
  const [healthReport, setHealthReport] = React.useState<any>(null);
  const [healthBusy, setHealthBusy] = React.useState(false);
  const [healthMessage, setHealthMessage] = React.useState('');
  const [sessions, setSessions] = React.useState<SessionInfo[]>([]);
  const [findings, setFindings] = React.useState<Finding[]>([]);
  const [keys, setKeys] = React.useState<ApiKey[]>([]);
  const [handoffForm, setHandoffForm] = React.useState({
    enabled: true,
    bookingUrl: '',
    meetingUrl: '',
    slackWebhookUrl: '',
    teamsWebhookUrl: '',
    webhookUrl: '',
    timezone: 'UTC',
    ownerName: '',
    ownerEmail: '',
  });
  const [handoffDestinations, setHandoffDestinations] = React.useState({ slack: false, teams: false, webhook: false, any: false });
  const [handoffDefaults, setHandoffDefaults] = React.useState({ slack: false, publicUrl: '' });
  const [handoffMessage, setHandoffMessage] = React.useState('');
  const [handoffBusy, setHandoffBusy] = React.useState(false);
  const [handoffActionBusy, setHandoffActionBusy] = React.useState('');
  const [crmWebhook, setCrmWebhook] = React.useState<CrmWebhookInfo | null>(null);
  const [crmLinks, setCrmLinks] = React.useState<Array<ShareLink & { demoName?: string }>>([]);
  const [crmSecret, setCrmSecret] = React.useState('');
  const [crmForm, setCrmForm] = React.useState({ defaultFlowId: '', autoVideo: false, defaultTtlHours: '168', enabled: true });
  const [crmMessage, setCrmMessage] = React.useState('');
  const [crmBusy, setCrmBusy] = React.useState(false);
  const [health, setHealth] = React.useState<any>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');

  // auth / team / billing
  const [authChecked, setAuthChecked] = React.useState(false);
  const [auth, setAuth] = React.useState<any>(null);
  const [authBusy, setAuthBusy] = React.useState(false);
  const [authError, setAuthError] = React.useState('');
  const [signupMode, setSignupMode] = React.useState(false);
  const [inviteToken, setInviteToken] = React.useState<string>(() => {
    try {
      return new URLSearchParams(window.location.search).get('invite') || '';
    } catch {
      return '';
    }
  });
  const [authForm, setAuthForm] = React.useState({ email: '', password: '', name: '', teamName: 'My team' });
  const [teamData, setTeamData] = React.useState<{ team: any; members: any[] } | null>(null);
  const [routingForm, setRoutingForm] = React.useState({
    defaultAssignee: '',
    defaultEmail: '',
    hotScore: '',
    slack: false,
    webhookUrl: '',
  });
  const [routingRulesText, setRoutingRulesText] = React.useState('[]');
  const [routingMessage, setRoutingMessage] = React.useState('');
  const [retentionDays, setRetentionDays] = React.useState('');
  const [retentionMessage, setRetentionMessage] = React.useState('');
  const [reportingForm, setReportingForm] = React.useState({
    enabled: false,
    frequency: 'weekly',
    email: '',
    webhookUrl: '',
    days: '',
  });
  const [reportingMessage, setReportingMessage] = React.useState('');
  const [reportingBusy, setReportingBusy] = React.useState(false);
  const [newWorkspaceName, setNewWorkspaceName] = React.useState('');
  const [workspaceMessage, setWorkspaceMessage] = React.useState('');
  const [memberForm, setMemberForm] = React.useState({ name: '', email: '', password: '', role: 'member' });
  const [memberMessage, setMemberMessage] = React.useState('');
  const [invites, setInvites] = React.useState<any[]>([]);
  const [inviteForm, setInviteForm] = React.useState({ email: '', role: 'member' });
  const [inviteMessage, setInviteMessage] = React.useState('');
  const [passwordForm, setPasswordForm] = React.useState({ currentPassword: '', newPassword: '' });
  const [passwordMessage, setPasswordMessage] = React.useState('');
  const [resetToken, setResetToken] = React.useState<string>(() => {
    try {
      return new URLSearchParams(window.location.search).get('reset') || '';
    } catch {
      return '';
    }
  });
  const [resetMode, setResetMode] = React.useState(false);
  const [resetEmail, setResetEmail] = React.useState('');
  const [resetPassword, setResetPassword] = React.useState('');
  const [resetBusy, setResetBusy] = React.useState(false);
  const [resetError, setResetError] = React.useState('');
  const [resetMessage, setResetMessage] = React.useState('');
  const [memberResetMessage, setMemberResetMessage] = React.useState('');
  const [auditEvents, setAuditEvents] = React.useState<any[]>([]);
  const [billing, setBilling] = React.useState<any>(null);
  const [billingMessage, setBillingMessage] = React.useState('');
  const [invoicesData, setInvoicesData] = React.useState<any>(null);
  const [invoicesBusy, setInvoicesBusy] = React.useState(false);
  const [invoicesMessage, setInvoicesMessage] = React.useState('');
  const [meetings, setMeetings] = React.useState<any[]>([]);
  const [meetingMessage, setMeetingMessage] = React.useState('');
  const [meetingForm, setMeetingForm] = React.useState(() => {
    const d = new Date(Date.now() + 5 * 60_000);
    d.setSeconds(0, 0);
    const local = new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
    return {
      flowId: '',
      platform: 'meet',
      meetingUrl: '',
      scheduledAt: local,
      durationMinutes: '30',
      displayName: '',
      note: '',
      chatMessage: '',
      speakText: '',
      shareScreen: false,
      transcribe: false,
    };
  });

  // voice profiles
  const [voiceProfiles, setVoiceProfiles] = React.useState<any[]>([]);
  const [voiceEngines, setVoiceEngines] = React.useState<{ kokoro?: boolean; piper?: boolean; zipvoice?: boolean; rvc?: boolean; elevenlabs?: boolean; openai?: boolean; cloud?: any }>({});
  const [voiceForm, setVoiceForm] = React.useState({
    name: '',
    engine: 'kokoro',
    language: 'en',
    voice: 'af_heart',
    referenceText: '',
    description: '',
    audioBase64: '',
    audioName: '',
    modelBase64: '',
    modelName: '',
    indexBase64: '',
    indexName: '',
    baseVoice: 'af_heart',
    pitch: '0',
    consent: false,
    consentConfirmedBy: '',
  });
  const [voiceMessage, setVoiceMessage] = React.useState('');
  const [voiceBusy, setVoiceBusy] = React.useState(false);
  const [brandVoices, setBrandVoices] = React.useState<any[]>([]);
  const [brandTemplates, setBrandTemplates] = React.useState<any[]>([]);
  const [brandLanguages, setBrandLanguages] = React.useState<string[]>(LANGUAGES);
  const [brandVoiceForm, setBrandVoiceForm] = React.useState({
    name: '',
    description: '',
    language: 'en',
    voiceProfileId: '',
    tone: '',
    sampleText: '',
    pronunciationsText: '',
    variants: [] as Array<{ language: string; voiceProfileId: string }>,
  });
  const [brandMessage, setBrandMessage] = React.useState('');
  const [brandBusy, setBrandBusy] = React.useState(false);
  const [brandPreviewLang, setBrandPreviewLang] = React.useState<Record<string, string>>({});
  const [brandApplyFlow, setBrandApplyFlow] = React.useState<Record<string, string>>({});

  // library
  const [templates, setTemplates] = React.useState<any[]>([]);
  const [templateCategories, setTemplateCategories] = React.useState<Array<{ name: string; count: number }>>([]);
  const [templateQuery, setTemplateQuery] = React.useState('');
  const [templateCategory, setTemplateCategory] = React.useState('');
  const [templateSort, setTemplateSort] = React.useState('popular');
  const [templateBusy, setTemplateBusy] = React.useState('');
  const [templateParam] = React.useState(() =>
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('template') : null
  );
  const autoTemplateRef = React.useRef(false);
  const [showWizard, setShowWizard] = React.useState(true);
  const [genUrl, setGenUrl] = React.useState('');
  const [genGoal, setGenGoal] = React.useState('');
  const [genNotes, setGenNotes] = React.useState('');
  const [genMode, setGenMode] = React.useState<'live' | 'mapped'>('live');
  const [generating, setGenerating] = React.useState(false);
  const [genError, setGenError] = React.useState('');
  const [embedFlow, setEmbedFlow] = React.useState<Flow | null>(null);
  const [shareKit, setShareKit] = React.useState<any>(null);
  const [copied, setCopied] = React.useState('');
  const [libraryQuery, setLibraryQuery] = React.useState('');
  const [libraryStatus, setLibraryStatus] = React.useState('');
  const [libraryMode, setLibraryMode] = React.useState('');
  const [paletteOpen, setPaletteOpen] = React.useState(false);
  const [paletteQuery, setPaletteQuery] = React.useState('');
  const [paletteIndex, setPaletteIndex] = React.useState(0);
  const paletteInputRef = React.useRef<HTMLInputElement | null>(null);

  // editor
  const [editingFlow, setEditingFlow] = React.useState<Flow | null>(null);
  const [form, setForm] = React.useState<EditorForm>(() => emptyFlowForm());
  const [saving, setSaving] = React.useState(false);
  const [saveError, setSaveError] = React.useState('');
  const [editorPreview, setEditorPreview] = React.useState(true);
  const [undoCount, setUndoCount] = React.useState(0);
  const [redoCount, setRedoCount] = React.useState(0);
  const [autosaveStatus, setAutosaveStatus] = React.useState<'idle' | 'dirty' | 'saving' | 'saved' | 'error'>('idle');
  const [autosaveAt, setAutosaveAt] = React.useState('');
  const editorHistoryRef = React.useRef({ past: [] as string[], future: [] as string[], prev: '', lastPush: 0, suppress: false });
  const editorBaselineRef = React.useRef('');
  const savingRef = React.useRef(false);
  const autosaveTimerRef = React.useRef<number | null>(null);
  const [shareLinks, setShareLinks] = React.useState<ShareLink[]>([]);
  const [personalizeForm, setPersonalizeForm] = React.useState({ name: '', email: '', company: '', plan: '', goal: '' });
  const [personalizeUrl, setPersonalizeUrl] = React.useState('');
  const [personalizeBusy, setPersonalizeBusy] = React.useState(false);
  const [newLinkName, setNewLinkName] = React.useState('');
  const [newLinkExpiry, setNewLinkExpiry] = React.useState('');
  const [newLinkSigned, setNewLinkSigned] = React.useState(false);
  const [domainsData, setDomainsData] = React.useState<any>({ domains: [], dnsServers: [], publicHost: '' });
  const [domainForm, setDomainForm] = React.useState({ hostname: '', demoId: '' });
  const [domainBusy, setDomainBusy] = React.useState('');
  const [domainMessage, setDomainMessage] = React.useState('');
  const [knowledgeUrlsText, setKnowledgeUrlsText] = React.useState('');
  const [connectorProvider, setConnectorProvider] = React.useState('github');
  const [connectorFields, setConnectorFields] = React.useState<Record<string, string>>({});
  const [connectorMaxPages, setConnectorMaxPages] = React.useState('10');
  const [connectorReplace, setConnectorReplace] = React.useState(false);
  const [connectorBusy, setConnectorBusy] = React.useState(false);
  const [connectorMessage, setConnectorMessage] = React.useState('');
  const [connectorError, setConnectorError] = React.useState('');
  const [editorTab, setEditorTab] = React.useState<'basics' | 'knowledge' | 'flow' | 'sandbox' | 'screens' | 'video' | 'links' | 'localizations'>('basics');
  const [recPlan, setRecPlan] = React.useState('');
  const [recCookies, setRecCookies] = React.useState('');
  const [recBusy, setRecBusy] = React.useState(false);
  const [recMessage, setRecMessage] = React.useState('');
  const [driftBusy, setDriftBusy] = React.useState(false);
  const [driftMessage, setDriftMessage] = React.useState('');
  const [driftResults, setDriftResults] = React.useState<any[]>([]);
  const [selfHealData, setSelfHealData] = React.useState<any>(null);
  const [selfHealForm, setSelfHealForm] = React.useState({ enabled: false, autoRepair: true, autoRollback: true, webhookUrl: '', slack: false });
  const [selfHealBusy, setSelfHealBusy] = React.useState('');
  const [selfHealMessage, setSelfHealMessage] = React.useState('');
  const [selfHealReport, setSelfHealReport] = React.useState<any>(null);
  const [evalBusy, setEvalBusy] = React.useState(false);
  const [evalResult, setEvalResult] = React.useState<any>(null);
  const [evalError, setEvalError] = React.useState('');
  const [helpDocs, setHelpDocs] = React.useState<any[]>([]);
  const [helpDocKind, setHelpDocKind] = React.useState('article');
  const [helpDocTitle, setHelpDocTitle] = React.useState('');
  const [helpDocBusy, setHelpDocBusy] = React.useState('');
  const [helpDocMessage, setHelpDocMessage] = React.useState('');
  const [buyerPanelData, setBuyerPanelData] = React.useState<any>(null);
  const [buyerPanelSelected, setBuyerPanelSelected] = React.useState<string[]>([]);
  const [buyerPanelOpenPersona, setBuyerPanelOpenPersona] = React.useState<string | null>(null);
  const [buyerPanelIncludeGaps, setBuyerPanelIncludeGaps] = React.useState(false);
  const [buyerPanelBusy, setBuyerPanelBusy] = React.useState('');
  const [buyerPanelMessage, setBuyerPanelMessage] = React.useState('');
  const [bookmarkletKey, setBookmarkletKey] = React.useState('');
  const [videoWide, setVideoWide] = React.useState(true);
  const [videoTall, setVideoTall] = React.useState(true);
  const [videoJob, setVideoJob] = React.useState<any>(null);
  const [videoJobs, setVideoJobs] = React.useState<any[]>([]);
  const [videoBusy, setVideoBusy] = React.useState(false);
  const [videoError, setVideoError] = React.useState('');
  const [localizations, setLocalizations] = React.useState<any[]>([]);
  const [localizationLanguages, setLocalizationLanguages] = React.useState<string[]>(LANGUAGES);
  const [localizationTts, setLocalizationTts] = React.useState<{ enabled?: boolean; languages?: string[]; engines?: string[] }>({});
  const [localizationForm, setLocalizationForm] = React.useState({
    language: 'sr',
    label: '',
    voiceProfileId: '',
    screenshots: true,
    createLink: true,
  });
  const [localizationMessage, setLocalizationMessage] = React.useState('');
  const [localizationBusy, setLocalizationBusy] = React.useState('');
  const [localizationDrafts, setLocalizationDrafts] = React.useState<Record<string, any>>({});

  // sessions
  const [selectedSession, setSelectedSession] = React.useState<SessionInfo | null>(null);
  const [highlightJob, setHighlightJob] = React.useState<any>(null);
  const [highlightBusy, setHighlightBusy] = React.useState(false);
  const [highlightError, setHighlightError] = React.useState('');
  const [sessionDemo, setSessionDemo] = React.useState('');
  const [showAllSessions, setShowAllSessions] = React.useState(false);
  const [sessionQuery, setSessionQuery] = React.useState('');
  const [sessionStatus, setSessionStatus] = React.useState('');
  const [sessionSort, setSessionSort] = React.useState('newest');

  // realtime ops
  const [opsData, setOpsData] = React.useState<any>(null);
  const [opsLoading, setOpsLoading] = React.useState(false);
  const [opsError, setOpsError] = React.useState('');
  const [opsAuto, setOpsAuto] = React.useState(true);
  const [opsBusy, setOpsBusy] = React.useState('');
  const [opsMessage, setOpsMessage] = React.useState('');

  // insights
  const [insights, setInsights] = React.useState<any>(null);
  const [insightsDays, setInsightsDays] = React.useState('30');
  const [insightsDemo, setInsightsDemo] = React.useState('');
  const [insightsLoading, setInsightsLoading] = React.useState(false);
  const [funnelGroupBy, setFunnelGroupBy] = React.useState('week');
  const [funnelData, setFunnelData] = React.useState<any>(null);
  const [abBusy, setAbBusy] = React.useState(false);
  const [abMessage, setAbMessage] = React.useState('');
  const [learningPlan, setLearningPlan] = React.useState<any>(null);
  const [attribution, setAttribution] = React.useState<any>(null);

  // findings
  const [showHandled, setShowHandled] = React.useState(false);
  const [suggestBusy, setSuggestBusy] = React.useState(false);
  const [suggestionMessage, setSuggestionMessage] = React.useState('');
  const [findingQuery, setFindingQuery] = React.useState('');

  // requests (change / demo)
  const [changeRequests, setChangeRequests] = React.useState<ChangeRequest[]>([]);
  const [reqForm, setReqForm] = React.useState({ demoId: '', kind: 'change', name: '', email: '', message: '' });
  const [reqBusy, setReqBusy] = React.useState(false);
  const [reqMessage, setReqMessage] = React.useState('');

  // developers
  const [keyName, setKeyName] = React.useState('');
  const [keyScope, setKeyScope] = React.useState('write');
  const [oauthTokens, setOauthTokens] = React.useState<OAuthTokenInfo[]>([]);

  // marketplace trust, collections and private team catalog
  const [collections, setCollections] = React.useState<any[]>([]);
  const [collectionFilter, setCollectionFilter] = React.useState('');
  const [collectionForm, setCollectionForm] = React.useState({ name: '', description: '', templateIds: [] as string[], featured: true });
  const [collectionMessage, setCollectionMessage] = React.useState('');
  const [collectionBusy, setCollectionBusy] = React.useState(false);
  const [privateCatalog, setPrivateCatalog] = React.useState<any[]>([]);
  const [privateBusy, setPrivateBusy] = React.useState('');
  const [authorForm, setAuthorForm] = React.useState({ displayName: '', website: '', supportEmail: '' });
  const [authorInfo, setAuthorInfo] = React.useState<any>(null);
  const [authorInstructions, setAuthorInstructions] = React.useState<any>(null);
  const [authorMessage, setAuthorMessage] = React.useState('');
  const [authorBusy, setAuthorBusy] = React.useState('');
  const [reviewTemplate, setReviewTemplate] = React.useState<any>(null);
  const [reviewData, setReviewData] = React.useState<any>(null);
  const [reviewForm, setReviewForm] = React.useState({ authorName: '', email: '', rating: '5', title: '', body: '' });
  const [reviewMessage, setReviewMessage] = React.useState('');
  const [reviewBusy, setReviewBusy] = React.useState(false);

  const flash = (msg: string) => {
    toast.success(msg);
  };

  const reloadFlows = React.useCallback(async () => {
    const res = await fetch('/api/flows');
    const data = await res.json();
    setFlows(data.flows || []);
  }, []);

  const reloadDemoHealth = React.useCallback(async () => {
    try {
      const res = await fetch('/api/demos/health');
      if (!res.ok) return;
      const data = await res.json();
      const map: Record<string, any> = {};
      for (const demo of data.demos || []) map[demo.id] = demo;
      setDemoHealth(map);
    } catch {
      /* health is advisory */
    }
  }, []);

  const reloadSessions = React.useCallback(async () => {
    const res = await fetch('/api/sessions?limit=500');
    const data = await res.json();
    setSessions(data.sessions || []);
  }, []);

  const reloadOps = React.useCallback(async () => {
    setOpsLoading(true);
    try {
      const res = await fetch('/api/ops/overview');
      const data = res.ok ? await res.json() : {};
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setOpsData(data);
      setOpsError('');
    } catch (err) {
      setOpsError(String((err as Error)?.message || err));
    } finally {
      setOpsLoading(false);
    }
  }, []);

  const reloadFindings = React.useCallback(async () => {
    const res = await fetch(`/api/findings${showHandled ? '?handled=1' : ''}`);
    const data = await res.json();
    setFindings(data.findings || []);
  }, [showHandled]);

  const reloadKeys = React.useCallback(async () => {
    const res = await fetch('/api/keys');
    const data = await res.json();
    setKeys(data.keys || []);
  }, []);

  const reloadHandoffSettings = React.useCallback(async () => {
    try {
      const res = await fetch('/api/handoff/settings');
      if (!res.ok) return;
      const data = await res.json();
      const settings = data.settings || {};
      setHandoffForm({
        enabled: settings.enabled !== false,
        bookingUrl: settings.bookingUrl || '',
        meetingUrl: settings.meetingUrl || '',
        slackWebhookUrl: settings.slackWebhookUrl || '',
        teamsWebhookUrl: settings.teamsWebhookUrl || '',
        webhookUrl: settings.webhookUrl || '',
        timezone: settings.timezone || 'UTC',
        ownerName: settings.ownerName || '',
        ownerEmail: settings.ownerEmail || '',
      });
      setHandoffDestinations(data.destinations || { slack: false, teams: false, webhook: false, any: false });
      setHandoffDefaults(data.defaults || { slack: false, publicUrl: '' });
    } catch {
      /* handoff settings are optional until Developers is used */
    }
  }, []);

  const reloadCrmWebhook = React.useCallback(async () => {
    try {
      const res = await fetch('/api/crm/webhook');
      if (!res.ok) return;
      const data = await res.json();
      const webhook = data.webhook || null;
      setCrmWebhook(webhook);
      setCrmLinks(Array.isArray(data.links) ? data.links : []);
      if (webhook) {
        setCrmForm({
          defaultFlowId: webhook.defaultFlowId || '',
          autoVideo: Boolean(webhook.autoVideo),
          defaultTtlHours: String(webhook.defaultTtlHours ?? 168),
          enabled: webhook.enabled !== false,
        });
      }
    } catch {
      /* CRM webhook config is optional until the Developers view is used */
    }
  }, []);

  const reloadOAuthTokens = React.useCallback(async () => {
    try {
      const res = await fetch('/api/oauth/tokens');
      if (res.ok) setOauthTokens((await res.json()).tokens || []);
      else setOauthTokens([]);
    } catch {
      setOauthTokens([]);
    }
  }, []);

  const reloadRequests = React.useCallback(async () => {
    const res = await fetch('/api/change-requests');
    const data = await res.json();
    setChangeRequests(data.requests || []);
  }, []);

  const reloadTeam = React.useCallback(async () => {
    const res = await fetch('/api/team');
    if (res.ok) setTeamData(await res.json());
  }, []);

  const reloadInvites = React.useCallback(async () => {
    try {
      const res = await fetch('/api/team/invites');
      if (res.ok) setInvites((await res.json()).invites || []);
      else setInvites([]);
    } catch {
      setInvites([]);
    }
  }, []);

  const reloadAudit = React.useCallback(async () => {
    try {
      const res = await fetch('/api/audit?limit=100');
      if (res.ok) setAuditEvents((await res.json()).events || []);
      else setAuditEvents([]);
    } catch {
      setAuditEvents([]);
    }
  }, []);

  const reloadBilling = React.useCallback(async () => {
    const res = await fetch('/api/billing');
    if (res.ok) setBilling(await res.json());
  }, []);

  const reloadInvoices = React.useCallback(async () => {
    setInvoicesBusy(true);
    setInvoicesMessage('');
    try {
      const res = await fetch('/api/billing/invoices');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setInvoicesData(data);
    } catch (err) {
      setInvoicesMessage(String((err as Error)?.message || err));
    } finally {
      setInvoicesBusy(false);
    }
  }, []);

  const reloadMeetings = React.useCallback(async () => {
    try {
      const res = await fetch('/api/meetings');
      setMeetings(res.ok ? (await res.json()).meetings || [] : []);
    } catch {
      setMeetings([]);
    }
  }, []);

  const reloadVoices = React.useCallback(async () => {
    const [voicesRes, brandRes] = await Promise.all([fetch('/api/voices'), fetch('/api/brand-voices')]);
    if (voicesRes.ok) {
      const data = await voicesRes.json();
      setVoiceProfiles(data.profiles || []);
      setVoiceEngines(data.engines || {});
    }
    if (brandRes.ok) {
      const data = await brandRes.json();
      setBrandVoices(Array.isArray(data.voices) ? data.voices : []);
      setBrandTemplates(Array.isArray(data.templates) ? data.templates : []);
      if (Array.isArray(data.languages) && data.languages.length) setBrandLanguages(data.languages);
    }
  }, []);

  const reloadTemplates = React.useCallback(async () => {
    try {
      const res = await fetch('/api/marketplace/templates?limit=100');
      const data = res.ok ? await res.json() : {};
      setTemplates(Array.isArray(data.templates) ? data.templates : []);
      setTemplateCategories(Array.isArray(data.categories) ? data.categories : []);
    } catch {
      setTemplates([]);
      setTemplateCategories([]);
    }
  }, []);

  const reloadMarketplaceExtras = React.useCallback(async () => {
    try {
      const [collectionsRes, privateRes, authorRes] = await Promise.all([
        fetch('/api/marketplace/collections'),
        fetch('/api/marketplace/private'),
        fetch('/api/marketplace/author'),
      ]);
      if (collectionsRes.ok) {
        const data = await collectionsRes.json();
        setCollections(Array.isArray(data.collections) ? data.collections : []);
      }
      if (privateRes.ok) {
        const data = await privateRes.json();
        setPrivateCatalog(Array.isArray(data.demos) ? data.demos : []);
      } else {
        setPrivateCatalog([]);
      }
      if (authorRes.ok) {
        const data = await authorRes.json();
        setAuthorInfo(data.author || null);
        setAuthorInstructions(data.instructions || null);
        setAuthorForm({
          displayName: data.author?.displayName || '',
          website: data.author?.website || '',
          supportEmail: data.author?.supportEmail || '',
        });
      }
    } catch {
      /* marketplace extras are optional */
    }
  }, []);

  const reloadDomains = React.useCallback(async () => {
    try {
      const res = await fetch('/api/domains');
      if (res.ok) setDomainsData(await res.json());
      else setDomainsData({ domains: [], dnsServers: [], publicHost: '' });
    } catch {
      setDomainsData({ domains: [], dnsServers: [], publicHost: '' });
    }
  }, []);

  const loadDashboard = React.useCallback(async () => {
    setLoading(true);
    try {
      const h = await fetch('/api/health').then((r) => r.json());
      setHealth(h);
      await Promise.all([reloadFlows(), reloadDemoHealth(), reloadSessions(), reloadMeetings(), reloadKeys(), reloadHandoffSettings(), reloadCrmWebhook(), reloadOAuthTokens(), reloadRequests(), reloadTeam(), reloadInvites(), reloadAudit(), reloadBilling(), reloadVoices(), reloadTemplates(), reloadDomains(), reloadMarketplaceExtras()]);
    } catch (e) {
      setError(String((e as Error)?.message || e));
    } finally {
      setLoading(false);
    }
  }, [reloadFlows, reloadDemoHealth, reloadSessions, reloadMeetings, reloadKeys, reloadHandoffSettings, reloadCrmWebhook, reloadOAuthTokens, reloadRequests, reloadTeam, reloadInvites, reloadAudit, reloadBilling, reloadVoices, reloadTemplates, reloadDomains, reloadMarketplaceExtras]);

  React.useEffect(() => {
    if (view !== 'ops') return;
    void reloadOps();
    if (!opsAuto) return;
    const timer = window.setInterval(() => {
      void reloadOps();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [view, opsAuto, reloadOps]);

  React.useEffect(() => {
    const routing = teamData?.team?.leadRouting || {};
    setRoutingForm({
      defaultAssignee: routing.defaultAssignee || '',
      defaultEmail: routing.defaultEmail || '',
      hotScore: routing.alerts?.hotScore !== undefined ? String(routing.alerts.hotScore) : '',
      slack: Boolean(routing.alerts?.slack),
      webhookUrl: routing.alerts?.webhookUrl || '',
    });
    setRoutingRulesText(JSON.stringify(routing.rules || [], null, 2));
    setRetentionDays(teamData?.team?.dataRetentionDays !== undefined ? String(teamData.team.dataRetentionDays) : '');
    const reporting = teamData?.team?.reporting || {};
    setReportingForm({
      enabled: Boolean(reporting.enabled),
      frequency: reporting.frequency || 'weekly',
      email: reporting.email || '',
      webhookUrl: reporting.webhookUrl || '',
      days: reporting.days !== undefined ? String(reporting.days) : '',
    });
  }, [teamData?.team?.id, JSON.stringify(teamData?.team?.leadRouting || null), teamData?.team?.dataRetentionDays, JSON.stringify(teamData?.team?.reporting || null)]);

  React.useEffect(() => {
    (async () => {
      try {
        const me = await fetch('/api/auth/me').then((r) => r.json());
        setAuth(me);
        setAuthChecked(true);
        if (!me.enabled || me.authenticated) await loadDashboard();
        else setLoading(false);
      } catch (e) {
        setError(String((e as Error)?.message || e));
        setAuthChecked(true);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  React.useEffect(() => {
    if (view !== 'billing') return;
    void reloadInvoices();
  }, [view, reloadInvoices]);

  React.useEffect(() => {
    if (view !== 'meetings') return;
    void reloadMeetings();
    const timer = window.setInterval(() => void reloadMeetings(), 3000);
    return () => window.clearInterval(timer);
  }, [view, reloadMeetings]);

  React.useEffect(() => {
    void reloadFindings();
  }, [reloadFindings]);
  React.useEffect(() => {
    setHighlightJob(null);
    setHighlightError('');
    setHighlightBusy(false);
  }, [selectedSession?.id]);


  React.useEffect(() => {
    if (view !== 'insights') return;
    let cancelled = false;
    setInsightsLoading(true);
    const params = new URLSearchParams({ days: insightsDays });
    if (insightsDemo) params.set('demo', insightsDemo);
    fetch(`/api/dashboard/insights?${params.toString()}`)
      .then((r) => r.json())
      .then((d) => {
        if (!cancelled) setInsights(d);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setInsightsLoading(false);
      });
    fetch(`/api/learning/plan?${params.toString()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled) setLearningPlan(d);
      })
      .catch(() => {});
    fetch(`/api/attribution?${params.toString()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled) setAttribution(d);
      })
      .catch(() => {});
    fetch(`/api/analytics/funnels?${params.toString()}&groupBy=${encodeURIComponent(funnelGroupBy)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled) setFunnelData(d);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [view, insightsDays, insightsDemo, funnelGroupBy]);

  const copy = async (text: string, label = 'Copied') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(text);
      flash(label);
      window.setTimeout(() => setCopied(''), 1800);
    } catch {
      window.prompt('Copy:', text);
    }
  };

  const submitChangeRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reqForm.message.trim()) {
      setReqMessage('Describe what you want to change.');
      return;
    }
    setReqBusy(true);
    setReqMessage('');
    try {
      const res = await fetch('/api/change-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(reqForm),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setReqForm({ ...reqForm, message: '' });
      await reloadRequests();
      setReqMessage('Request sent to the team.');
      flash('Request sent');
    } catch (err) {
      setReqMessage(String((err as Error)?.message || err));
    } finally {
      setReqBusy(false);
    }
  };

  const toggleChangeRequest = async (request: ChangeRequest) => {
    try {
      const res = await fetch(`/api/change-requests/${encodeURIComponent(request.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: request.status === 'open' ? 'done' : 'open' }),
      });
      if (res.ok) await reloadRequests();
    } catch {
      /* ignore */
    }
  };

  const sendSessionDraft = async (kind: 'recap' | 'followUp') => {
    if (!selectedSession) return;
    try {
      const res = await fetch(
        `/api/sessions/${encodeURIComponent(selectedSession.id)}/${kind === 'recap' ? 'recap' : 'follow-up'}/send`,
        { method: 'POST' }
      );
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Send failed');
        return;
      }
      if (data.ok) flash('Email sent');
      else toast.error(data.error || 'Email was not sent');
      const updated = await (await fetch(`/api/sessions/${encodeURIComponent(selectedSession.id)}`)).json();
      setSelectedSession(updated.session);
      await reloadSessions();
    } catch (err) {
      toast.error(String((err as Error)?.message || err));
    }
  };

  const cancelSessionFollowUp = async () => {
    if (!selectedSession) return;
    try {
      const res = await fetch(`/api/sessions/${encodeURIComponent(selectedSession.id)}/follow-up/cancel`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      const updated = await (await fetch(`/api/sessions/${encodeURIComponent(selectedSession.id)}`)).json();
      setSelectedSession(updated.session);
      flash('Follow-up otkazan');
    } catch (err) {
      toast.error(String((err as Error)?.message || err));
    }
  };

  const createHighlight = async () => {
    if (!selectedSession) return;
    setHighlightError('');
    setHighlightJob(null);
    setHighlightBusy(true);
    try {
      const res = await fetch(`/api/sessions/${encodeURIComponent(selectedSession.id)}/highlight`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ formats: ['16:9', '9:16'] }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      let job = data.job;
      setHighlightJob(job);
      for (let i = 0; i < 180 && job && job.status !== 'ready' && job.status !== 'failed'; i++) {
        await new Promise((r) => setTimeout(r, 1000));
        const poll = await fetch(`/api/video-jobs/${encodeURIComponent(job.id)}`);
        const pd = await poll.json();
        if (pd.job) {
          job = pd.job;
          setHighlightJob(job);
        }
      }
      if (job?.status === 'failed') setHighlightError(job.error || 'Highlight export failed');
    } catch (err) {
      setHighlightError(String((err as Error)?.message || err));
    } finally {
      setHighlightBusy(false);
    }
  };

  const runGoldenEval = async () => {
    if (!editingFlow) return;
    setEvalBusy(true);
    setEvalError('');
    try {
      const res = await fetch(`/api/flows/${encodeURIComponent(editingFlow.id)}/evals/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setEvalResult(data);
      flash(`${data.passed}/${data.total} golden questions passed (${data.score}%)`);
    } catch (err) {
      setEvalError(String((err as Error)?.message || err));
    } finally {
      setEvalBusy(false);
    }
  };

  const loadHelpDocs = async (flowId: string) => {
    try {
      const res = await fetch(`/api/flows/${encodeURIComponent(flowId)}/help-docs`);
      if (!res.ok) return;
      const data = await res.json();
      setHelpDocs(Array.isArray(data.docs) ? data.docs : []);
    } catch {
      /* help docs are optional */
    }
  };

  const generateHelpDoc = async () => {
    if (!editingFlow) return;
    setHelpDocBusy('generate');
    setHelpDocMessage('');
    try {
      const res = await fetch(`/api/flows/${encodeURIComponent(editingFlow.id)}/help-docs/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: helpDocKind,
          ...(helpDocTitle.trim() ? { title: helpDocTitle.trim() } : {}),
          useTranscripts: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      if (Array.isArray(data.docs)) setHelpDocs(data.docs);
      else await loadHelpDocs(editingFlow.id);
      setHelpDocTitle('');
      setHelpDocMessage(`Generated “${data.doc?.title || 'help doc'}” (${data.doc?.faq?.length || 0} FAQ answers). Publish it to share or embed.`);
      flash('Help doc generated');
      await reloadFlows();
    } catch (err) {
      setHelpDocMessage(String((err as Error)?.message || err));
    } finally {
      setHelpDocBusy('');
    }
  };

  const setHelpDocPublished = async (doc: any, publish: boolean) => {
    if (!editingFlow) return;
    setHelpDocBusy(`${publish ? 'publish' : 'unpublish'}:${doc.id}`);
    setHelpDocMessage('');
    try {
      const res = await fetch(`/api/help-docs/${encodeURIComponent(doc.id)}/${publish ? 'publish' : 'unpublish'}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      await loadHelpDocs(editingFlow.id);
      setHelpDocMessage(publish ? `Published at /help/${doc.slug}.` : `Unpublished “${doc.title}”.`);
      flash(publish ? 'Help doc published' : 'Help doc unpublished');
    } catch (err) {
      setHelpDocMessage(String((err as Error)?.message || err));
    } finally {
      setHelpDocBusy('');
    }
  };

  const deleteHelpDoc = async (doc: any) => {
    if (!editingFlow) return;
    if (!window.confirm(`Delete help doc "${doc.title}"?`)) return;
    setHelpDocBusy(`delete:${doc.id}`);
    setHelpDocMessage('');
    try {
      const res = await fetch(`/api/help-docs/${encodeURIComponent(doc.id)}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      await loadHelpDocs(editingFlow.id);
      setHelpDocMessage(`Deleted “${doc.title}”.`);
    } catch (err) {
      setHelpDocMessage(String((err as Error)?.message || err));
    } finally {
      setHelpDocBusy('');
    }
  };


  const loadBuyerPanel = async (flowId: string) => {
    try {
      const res = await fetch(`/api/flows/${encodeURIComponent(flowId)}/buyer-panel`);
      if (!res.ok) return;
      const data = await res.json();
      setBuyerPanelData(data);
      setBuyerPanelOpenPersona((prev) => prev || data.latest?.personas?.[0]?.personaId || null);
      setBuyerPanelSelected((prev) => {
        const ids = (Array.isArray(data.personas) ? data.personas : []).map((persona: any) => persona.id);
        const kept = prev.filter((id) => ids.includes(id));
        return kept.length ? kept : ids;
      });
    } catch {
      /* buyer panel is optional */
    }
  };

  const startBuyerPanelRun = async () => {
    if (!editingFlow) return;
    setBuyerPanelBusy('run');
    setBuyerPanelMessage('');
    try {
      const res = await fetch(`/api/flows/${encodeURIComponent(editingFlow.id)}/buyer-panel/runs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(buyerPanelSelected.length ? { personaIds: buyerPanelSelected } : {}),
          useLlm: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      if (data.panel) setBuyerPanelData(data.panel);
      else await loadBuyerPanel(editingFlow.id);
      const run = data.run;
      setBuyerPanelOpenPersona(run.personas?.[0]?.personaId || null);
      setBuyerPanelMessage(`Panel scored ${run.score}/100 with ${run.gaps.length} knowledge gap${run.gaps.length === 1 ? '' : 's'}.`);
      flash(`Buyer panel scored ${run.score}/100`);
    } catch (err) {
      setBuyerPanelMessage(String((err as Error)?.message || err));
    } finally {
      setBuyerPanelBusy('');
    }
  };

  const applyBuyerPanelQuestions = async () => {
    const latest = buyerPanelData?.latest;
    if (!editingFlow || !latest) return;
    setBuyerPanelBusy('apply');
    setBuyerPanelMessage('');
    try {
      const res = await fetch(`/api/flows/${encodeURIComponent(editingFlow.id)}/buyer-panel/apply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ runId: latest.id, includeGaps: buyerPanelIncludeGaps }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setForm((prev) => ({ ...prev, goldenQuestionsText: JSON.stringify(data.goldenQuestions || [], null, 2) }));
      if (data.flow) setEditingFlow(data.flow);
      setBuyerPanelMessage(`Added ${data.added} golden question${data.added === 1 ? '' : 's'}${data.skipped ? `, skipped ${data.skipped} duplicate${data.skipped === 1 ? '' : 's'}` : ''}. Save the demo to publish them.`);
      flash(`Added ${data.added} golden question${data.added === 1 ? '' : 's'}`);
      await reloadFlows();
    } catch (err) {
      setBuyerPanelMessage(String((err as Error)?.message || err));
    } finally {
      setBuyerPanelBusy('');
    }
  };

  const loadHealthReport = async (flow: { id: string }, deep = false) => {
    setHealthBusy(true);
    setHealthMessage('');
    try {
      const res = await fetch(`/api/flows/${encodeURIComponent(flow.id)}/check`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deep }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setHealthReport(data);
    } catch (err) {
      setHealthMessage(String((err as Error)?.message || err));
    } finally {
      setHealthBusy(false);
    }
  };

  const openDemoHealth = (flow: Flow) => {
    setHealthFlow(flow);
    setHealthReport(null);
    setHealthMessage('');
    void loadHealthReport(flow, false);
  };

  const runHealthCheck = async (deep: boolean) => {
    if (!healthFlow) return;
    await loadHealthReport(healthFlow, deep);
  };

  const applyHealthAutofix = async () => {
    if (!healthFlow) return;
    setHealthBusy(true);
    setHealthMessage('');
    try {
      const res = await fetch(`/api/flows/${encodeURIComponent(healthFlow.id)}/autofix`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      if (data.flow) {
        setFlows((prev) => prev.map((flow) => (flow.id === data.flow.id ? data.flow : flow)));
        setHealthFlow(data.flow);
        if (editingFlow?.id === data.flow.id) setEditingFlow(data.flow);
      }
      if (data.report) setHealthReport(data.report);
      setHealthMessage(data.applied?.length ? `Applied: ${data.applied.join('; ')}` : data.message || 'Nothing safe to autofix.');
      await reloadDemoHealth();
      flash(data.applied?.length ? `Autofix applied (${data.applied.length})` : 'Nothing safe to autofix');
    } catch (err) {
      setHealthMessage(String((err as Error)?.message || err));
    } finally {
      setHealthBusy(false);
    }
  };

  const syncSessionCrm = async () => {
    if (!selectedSession) return;
    try {
      const res = await fetch(`/api/sessions/${encodeURIComponent(selectedSession.id)}/crm/sync`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      if (data.session) setSelectedSession(data.session);
      flash('CRM synced');
    } catch (err) {
      toast.error(String((err as Error)?.message || err));
    }
  };

  const refreshSessionCrm = async () => {
    if (!selectedSession) return;
    try {
      const res = await fetch(`/api/sessions/${encodeURIComponent(selectedSession.id)}/crm/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      if (data.session) setSelectedSession(data.session);
      flash(data.ok ? 'CRM context refreshed' : data.detail || 'CRM context not available');
    } catch (err) {
      toast.error(String((err as Error)?.message || err));
    }
  };

  const saveHandoffSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setHandoffBusy(true);
    setHandoffMessage('');
    try {
      const res = await fetch('/api/handoff/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(handoffForm),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      const settings = data.settings || {};
      setHandoffForm({
        enabled: settings.enabled !== false,
        bookingUrl: settings.bookingUrl || '',
        meetingUrl: settings.meetingUrl || '',
        slackWebhookUrl: settings.slackWebhookUrl || '',
        teamsWebhookUrl: settings.teamsWebhookUrl || '',
        webhookUrl: settings.webhookUrl || '',
        timezone: settings.timezone || 'UTC',
        ownerName: settings.ownerName || '',
        ownerEmail: settings.ownerEmail || '',
      });
      setHandoffDestinations(data.destinations || { slack: false, teams: false, webhook: false, any: false });
      setHandoffDefaults(data.defaults || { slack: false, publicUrl: '' });
      setHandoffMessage('Handoff settings saved.');
    } catch (err) {
      setHandoffMessage(String((err as Error)?.message || err));
    } finally {
      setHandoffBusy(false);
    }
  };

  const notifyHandoff = async () => {
    if (!selectedSession) return;
    setHandoffActionBusy('notify');
    try {
      const res = await fetch(`/api/sessions/${encodeURIComponent(selectedSession.id)}/handoff/notify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      if (data.session) setSelectedSession(data.session);
      const sent = (data.deliveries || []).filter((d: any) => d.ok).length;
      flash(sent ? `Handoff sent to ${sent} destination${sent === 1 ? '' : 's'}` : 'Brief refreshed — configure a handoff destination to notify the team');
    } catch (err) {
      toast.error(String((err as Error)?.message || err));
    } finally {
      setHandoffActionBusy('');
    }
  };

  const resolveHandoff = async () => {
    if (!selectedSession) return;
    setHandoffActionBusy('resolve');
    try {
      const res = await fetch(`/api/sessions/${encodeURIComponent(selectedSession.id)}/handoff/resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      if (data.session) setSelectedSession(data.session);
      flash('Handoff marked resolved');
    } catch (err) {
      toast.error(String((err as Error)?.message || err));
    } finally {
      setHandoffActionBusy('');
    }
  };

  const saveLeadRouting = async (e: React.FormEvent) => {
    e.preventDefault();
    setRoutingMessage('');
    let rules: any[] = [];
    const rawRules = routingRulesText.trim();
    if (rawRules) {
      try {
        const parsed = JSON.parse(rawRules);
        if (!Array.isArray(parsed)) throw new Error('Rules must be a JSON array.');
        rules = parsed;
      } catch (err) {
        setRoutingMessage(String((err as Error)?.message || err));
        return;
      }
    }
    const alerts: Record<string, unknown> = {};
    if (routingForm.hotScore.trim() !== '') {
      const threshold = Number(routingForm.hotScore);
      if (!Number.isFinite(threshold) || threshold < 0 || threshold > 100) {
        setRoutingMessage('Hot-lead threshold must be between 0 and 100.');
        return;
      }
      alerts.hotScore = Math.round(threshold);
    }
    if (routingForm.slack) alerts.slack = true;
    if (routingForm.webhookUrl.trim()) {
      if (!/^https?:\/\//i.test(routingForm.webhookUrl.trim())) {
        setRoutingMessage('Alert webhook must be an http(s) URL.');
        return;
      }
      alerts.webhookUrl = routingForm.webhookUrl.trim();
    }
    const payload: Record<string, unknown> = {};
    if (routingForm.defaultAssignee.trim()) payload.defaultAssignee = routingForm.defaultAssignee.trim();
    if (routingForm.defaultEmail.trim()) payload.defaultEmail = routingForm.defaultEmail.trim();
    if (rules.length) payload.rules = rules;
    if (Object.keys(alerts).length) payload.alerts = alerts;
    try {
      const res = await fetch('/api/team', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leadRouting: payload }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      await reloadTeam();
      setRoutingMessage('Lead routing saved.');
      flash('Lead routing saved');
    } catch (err) {
      setRoutingMessage(String((err as Error)?.message || err));
    }
  };

  const submitAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError('');
    try {
      const setup = !auth?.hasUsers;
      const endpoint = inviteToken
        ? '/api/auth/accept-invite'
        : setup
          ? '/api/auth/setup'
          : signupMode
            ? '/api/auth/signup'
            : '/api/auth/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(inviteToken ? { ...authForm, token: inviteToken } : authForm),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setAuth({ ...data, hasUsers: true });
      setAuthForm({ email: '', password: '', name: '', teamName: 'My team' });
      setSignupMode(false);
      if (inviteToken) {
        setInviteToken('');
        try {
          window.history.replaceState({}, '', window.location.pathname);
        } catch {
          /* ignore */
        }
      }
      await loadDashboard();
    } catch (err) {
      setAuthError(String((err as Error)?.message || err));
    } finally {
      setAuthBusy(false);
    }
  };

  const logout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch {
      /* ignore */
    }
    setAuth((prev: any) => ({ ...(prev || {}), authenticated: false, user: null }));
    setTeamData(null);
    setBilling(null);
  };

  const requestPasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetBusy(true);
    setResetError('');
    setResetMessage('');
    try {
      const res = await fetch('/api/auth/password-reset/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: resetEmail }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setResetMessage(String(data.message || 'If that email has an account, a reset link was sent.'));
    } catch (err) {
      setResetError(String((err as Error)?.message || err));
    } finally {
      setResetBusy(false);
    }
  };

  const confirmPasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetBusy(true);
    setResetError('');
    try {
      const res = await fetch('/api/auth/password-reset/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: resetToken, password: resetPassword }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setAuth({ ...data, hasUsers: true });
      setResetToken('');
      setResetPassword('');
      try {
        window.history.replaceState({}, '', window.location.pathname);
      } catch {
        /* ignore */
      }
      await loadDashboard();
      flash('Password changed — you are signed in');
    } catch (err) {
      setResetError(String((err as Error)?.message || err));
    } finally {
      setResetBusy(false);
    }
  };

  const createMemberResetLink = async (id: string) => {
    setMemberResetMessage('');
    try {
      const res = await fetch(`/api/team/members/${encodeURIComponent(id)}/password-reset`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setMemberResetMessage(data.resetUrl || '');
      await copy(data.resetUrl || '', 'Reset link copied');
      await reloadAudit();
    } catch (err) {
      setMemberResetMessage(String((err as Error)?.message || err));
    }
  };

  const addMember = async (e: React.FormEvent) => {
    e.preventDefault();
    setMemberMessage('');
    try {
      const res = await fetch('/api/team/members', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(memberForm),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setMemberForm({ name: '', email: '', password: '', role: 'member' });
      setMemberMessage('Member added.');
      await reloadTeam();
      flash('Member added');
    } catch (err) {
      setMemberMessage(String((err as Error)?.message || err));
    }
  };

  const changeMemberRole = async (id: string, role: string) => {
    setMemberMessage('');
    try {
      const res = await fetch(`/api/team/members/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      await reloadTeam();
      setMemberMessage('Role updated.');
      flash('Member role updated');
    } catch (err) {
      setMemberMessage(String((err as Error)?.message || err));
    }
  };

  const removeMember = async (id: string) => {
    try {
      const res = await fetch(`/api/team/members/${encodeURIComponent(id)}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      await reloadTeam();
    } catch (err) {
      setMemberMessage(String((err as Error)?.message || err));
    }
  };

  const createInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviteMessage('');
    try {
      const res = await fetch('/api/team/invites', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(inviteForm),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setInviteForm({ email: '', role: inviteForm.role });
      setInviteMessage(`Invite link: ${data.url}`);
      await reloadInvites();
      await reloadAudit();
    } catch (err) {
      setInviteMessage(String((err as Error)?.message || err));
    }
  };

  const deleteInvite = async (id: string) => {
    try {
      await fetch(`/api/team/invites/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await reloadInvites();
    } catch {
      /* ignore */
    }
  };

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordMessage('');
    try {
      const res = await fetch('/api/auth/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(passwordForm),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setPasswordForm({ currentPassword: '', newPassword: '' });
      setPasswordMessage('Password changed.');
      flash('Password changed');
    } catch (err) {
      setPasswordMessage(String((err as Error)?.message || err));
    }
  };

  const switchWorkspace = async (teamId: string) => {
    if (!teamId || teamId === auth?.activeTeamId) return;
    setWorkspaceMessage('');
    try {
      const res = await fetch('/api/auth/switch-team', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ teamId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setAuth({ ...data, hasUsers: true });
      setEditingFlow(null);
      setSelectedSession(null);
      await loadDashboard();
      flash(`Switched to ${data.team?.name || 'workspace'}`);
    } catch (err) {
      setWorkspaceMessage(String((err as Error)?.message || err));
      flash(String((err as Error)?.message || err));
    }
  };

  const createWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newWorkspaceName.trim();
    if (!name) return;
    setWorkspaceMessage('');
    try {
      const res = await fetch('/api/workspaces', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setAuth({ ...data, hasUsers: true });
      setNewWorkspaceName('');
      setEditingFlow(null);
      setSelectedSession(null);
      await loadDashboard();
      flash('Workspace created');
    } catch (err) {
      setWorkspaceMessage(String((err as Error)?.message || err));
    }
  };

  const saveTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!teamData) return;
    try {
      const res = await fetch('/api/team', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: teamData.team.name,
          billingEmail: teamData.team.billingEmail || '',
          portalSlug: teamData.team.portalSlug || '',
          branding: teamData.team.branding || {},
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      await reloadTeam();
      flash('Team saved');
    } catch (err) {
      setMemberMessage(String((err as Error)?.message || err));
    }
  };

  const updateBranding = (patch: Record<string, any>) => {
    if (!teamData) return;
    setTeamData({
      ...teamData,
      team: {
        ...teamData.team,
        branding: { ...(teamData.team.branding || {}), ...patch },
      },
    });
  };

  const exportUsage = async (format: 'csv' | 'json') => {
    try {
      const res = await fetch(`/api/billing/usage/export?format=${format}`);
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      const text = await res.text();
      download(`remona-usage.${format}`, text, format === 'csv' ? 'text/csv' : 'application/json');
      flash(`Usage exported as ${format.toUpperCase()}`);
    } catch (err) {
      toast.error(String((err as Error)?.message || err));
    }
  };

  const changePlan = async (plan: string) => {
    setBillingMessage('');
    try {
      const res = await fetch('/api/billing/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setBilling(data);
      await reloadTeam();
      flash('Plan updated');
    } catch (err) {
      setBillingMessage(String((err as Error)?.message || err));
    }
  };

  const billingAction = async (kind: 'checkout' | 'portal') => {
    setBillingMessage('');
    try {
      const res = await fetch(`/api/billing/${kind}`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      if (data.url) window.location.href = data.url;
    } catch (err) {
      setBillingMessage(String((err as Error)?.message || err));
    }
  };

  const scheduleMeeting = async (e: React.FormEvent) => {
    e.preventDefault();
    setMeetingMessage('');
    try {
      if (!meetingForm.flowId) throw new Error('Pick a demo first.');
      const when = new Date(meetingForm.scheduledAt);
      if (Number.isNaN(when.getTime())) throw new Error('Pick a valid date and time.');
      const res = await fetch('/api/meetings/schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          flowId: meetingForm.flowId,
          platform: meetingForm.platform,
          meetingUrl: meetingForm.meetingUrl.trim(),
          scheduledAt: when.toISOString(),
          durationMinutes: Number(meetingForm.durationMinutes) || 30,
          displayName: meetingForm.displayName.trim() || undefined,
          note: meetingForm.note.trim() || undefined,
          chatMessage: meetingForm.chatMessage.trim() || undefined,
          speakText: meetingForm.speakText.trim() || undefined,
          shareScreen: meetingForm.shareScreen,
          transcribe: meetingForm.transcribe,
          consent: meetingForm.transcribe,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setMeetingMessage(`Scheduled for ${fmtDate(data.meeting.scheduledAt)}.`);
      setMeetingForm((prev) => ({ ...prev, meetingUrl: '', note: '', chatMessage: '', speakText: '', shareScreen: false, transcribe: false }));
      await reloadMeetings();
      flash('Meeting scheduled');
    } catch (err) {
      setMeetingMessage(String((err as Error)?.message || err));
    }
  };

  const meetingAction = async (id: string, action: 'join' | 'stop' | 'cancel' | 'delete') => {
    setMeetingMessage('');
    try {
      const res = await fetch(`/api/meetings/${encodeURIComponent(id)}${action === 'delete' ? '' : `/${action}`}`, {
        method: action === 'delete' ? 'DELETE' : 'POST',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      flash(
        action === 'join'
          ? 'Bot is joining the meeting'
          : action === 'stop'
            ? 'Stopping the bot'
            : action === 'cancel'
              ? 'Meeting cancelled'
              : 'Meeting deleted'
      );
      await reloadMeetings();
    } catch (err) {
      setMeetingMessage(String((err as Error)?.message || err));
    }
  };

  const reportUsage = async () => {
    setBillingMessage('');
    try {
      const res = await fetch('/api/billing/usage/report', { method: 'POST' });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
      flash(data.reported ? `${data.minutes} minute(s) reported to Stripe` : 'No new billable minutes to report');
      await reloadBilling();
    } catch (err) {
      setBillingMessage(String((err as Error)?.message || err));
    }
  };

  const reportTokenUsage = async () => {
    setBillingMessage('');
    try {
      const res = await fetch('/api/billing/tokens/report', { method: 'POST' });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
      flash(
        data.reported
          ? `${Number(data.tokens).toLocaleString()} token(s) reported to Stripe`
          : 'No new billable tokens to report'
      );
      await reloadBilling();
    } catch (err) {
      setBillingMessage(String((err as Error)?.message || err));
    }
  };

  const syncSeats = async () => {
    setBillingMessage('');
    try {
      const res = await fetch('/api/billing/seats/sync', { method: 'POST' });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
      flash(data.synced ? `${data.seats} seat(s) synced to Stripe` : 'Seats are already in sync');
      await reloadBilling();
    } catch (err) {
      setBillingMessage(String((err as Error)?.message || err));
    }
  };

  const slackTest = async () => {
    try {
      const res = await fetch('/api/integrations/slack/test', { method: 'POST' });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.detail || data.error || 'Slack not configured');
      flash('Slack poruka poslata');
    } catch (err) {
      setBillingMessage(String((err as Error)?.message || err));
    }
  };

  const reloadVideoJobs = React.useCallback(async (flowId: string) => {
    try {
      const res = await fetch(`/api/flows/${encodeURIComponent(flowId)}/videos`);
      if (res.ok) setVideoJobs((await res.json()).jobs || []);
    } catch {
      /* ignore */
    }
  }, []);

  const pollVideoJob = async (jobId: string) => {
    for (let i = 0; i < 180; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      try {
        const res = await fetch(`/api/video-jobs/${encodeURIComponent(jobId)}`);
        const data = await res.json();
        if (data.job) setVideoJob(data.job);
        if (data.job && (data.job.status === 'ready' || data.job.status === 'failed')) break;
      } catch {
        /* retry */
      }
    }
    if (editingFlow) await reloadVideoJobs(editingFlow.id);
    setVideoBusy(false);
  };

  const startVideoExport = async () => {
    if (!editingFlow) {
      setVideoError('Save the demo first, then start the export.');
      return;
    }
    const formats = [videoWide ? '16:9' : '', videoTall ? '9:16' : ''].filter(Boolean);
    if (!formats.length) {
      setVideoError('Choose at least one format.');
      return;
    }
    setVideoError('');
    setVideoBusy(true);
    setVideoJob(null);
    try {
      const res = await fetch(`/api/flows/${encodeURIComponent(editingFlow.id)}/video`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ formats, music: form.videoMusic, language: form.videoLanguage || undefined }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setVideoJob(data.job);
      void pollVideoJob(data.job.id);
    } catch (err) {
      setVideoError(String((err as Error)?.message || err));
      setVideoBusy(false);
    }
  };

  const startBatchExport = async () => {
    if (!editingFlow) {
      setVideoError('Save the demo first, then start the batch export.');
      return;
    }
    const formats = [videoWide ? '16:9' : '', videoTall ? '9:16' : ''].filter(Boolean);
    if (!formats.length) {
      setVideoError('Choose at least one format.');
      return;
    }
    setVideoError('');
    setVideoBusy(true);
    try {
      const res = await fetch('/api/videos/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          flowIds: [editingFlow.id],
          formats,
          templates: ['clean', 'bold', 'minimal'],
          music: form.videoMusic,
          language: form.videoLanguage || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      const jobs = data.jobs || [];
      setVideoJobs(jobs);
      flash(`Batch export started: ${jobs.length} job(s)`);
      if (jobs[0]) {
        setVideoJob(jobs[0]);
        void pollVideoJob(jobs[0].id);
      } else {
        setVideoBusy(false);
      }
    } catch (err) {
      setVideoError(String((err as Error)?.message || err));
      setVideoBusy(false);
    }
  };

  React.useEffect(() => {
    if (editorTab === 'video' && editingFlow) void reloadVideoJobs(editingFlow.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editorTab, editingFlow?.id]);

  const reloadLocalizations = React.useCallback(async (flowId: string) => {
    try {
      const res = await fetch(`/api/flows/${encodeURIComponent(flowId)}/localizations`);
      if (!res.ok) return;
      const data = await res.json();
      const list = Array.isArray(data.localizations) ? data.localizations : [];
      setLocalizations(list);
      if (Array.isArray(data.languages) && data.languages.length) setLocalizationLanguages(data.languages);
      setLocalizationTts(data.tts || {});
      const drafts: Record<string, any> = {};
      for (const loc of list) {
        drafts[loc.id] = {
          opening: loc.opening || '',
          headline: loc.headline || '',
          ctaLabel: loc.ctaLabel || '',
          stepsText: (loc.steps || []).map((step: any) => step.say || '').join('\n'),
          screens: (loc.screens || []).map((screen: any) => ({
            id: screen.id || '',
            title: screen.title || '',
            caption: screen.caption || '',
            text: screen.text || '',
          })),
        };
      }
      setLocalizationDrafts(drafts);
    } catch {
      /* ignore */
    }
  }, []);

  React.useEffect(() => {
    if (editorTab === 'localizations' && editingFlow) void reloadLocalizations(editingFlow.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editorTab, editingFlow?.id]);

  const updateLocalizationDraft = (locId: string, patch: Record<string, any>) => {
    setLocalizationDrafts((prev) => ({ ...prev, [locId]: { ...(prev[locId] || {}), ...patch } }));
  };

  const createLocalization = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingFlow) return;
    setLocalizationBusy('create');
    setLocalizationMessage('');
    try {
      const res = await fetch(`/api/flows/${encodeURIComponent(editingFlow.id)}/localizations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          language: localizationForm.language,
          label: localizationForm.label.trim() || undefined,
          voiceProfileId: localizationForm.voiceProfileId || undefined,
          screenshots: localizationForm.screenshots,
          createLink: localizationForm.createLink,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      await reloadLocalizations(editingFlow.id);
      setLocalizationForm({ ...localizationForm, label: '' });
      const sourceLabel = data.localization?.translationSource === 'llm' ? 'translated with AI' : data.localization?.translationSource === 'manual' ? 'manual translation' : 'source copy (edit the script to translate)';
      setLocalizationMessage(
        `Localization ${localizationForm.language} created (${sourceLabel})${data.link?.url ? ` · link: ${data.link.url}` : ''}.${data.warning ? ` ${data.warning}` : ''}`
      );
      flash('Localization created');
    } catch (err) {
      setLocalizationMessage(String((err as Error)?.message || err));
    } finally {
      setLocalizationBusy('');
    }
  };

  const saveLocalization = async (loc: any) => {
    if (!editingFlow) return;
    const draft = localizationDrafts[loc.id];
    if (!draft) return;
    setLocalizationBusy(`save:${loc.id}`);
    setLocalizationMessage('');
    try {
      const steps = String(draft.stepsText || '')
        .split(/\r?\n/)
        .map((line) => line.trim());
      while (steps.length && !steps[steps.length - 1]) steps.pop();
      const screens = (draft.screens || []).map((screen: any, index: number) => ({
        ...(loc.screens?.[index]?.id ? { id: loc.screens[index].id } : {}),
        title: screen.title,
        caption: screen.caption,
        text: screen.text,
      }));
      const res = await fetch(`/api/flows/${encodeURIComponent(editingFlow.id)}/localizations/${encodeURIComponent(loc.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          opening: draft.opening,
          headline: draft.headline,
          ctaLabel: draft.ctaLabel,
          steps,
          screens,
          screenshots: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      await reloadLocalizations(editingFlow.id);
      setLocalizationMessage(`Translations for ${loc.language} saved; captions and localized screenshots refreshed.`);
      flash('Localization saved');
    } catch (err) {
      setLocalizationMessage(String((err as Error)?.message || err));
    } finally {
      setLocalizationBusy('');
    }
  };

  const previewLocalization = async (loc: any) => {
    if (!editingFlow) return;
    setLocalizationMessage(`Creating a TTS preview for ${loc.label || loc.language}…`);
    try {
      const res = await fetch(`/api/flows/${encodeURIComponent(editingFlow.id)}/localizations/${encodeURIComponent(loc.id)}/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.onended = () => URL.revokeObjectURL(url);
      await audio.play();
      setLocalizationMessage(`Playing ${loc.label || loc.language} TTS preview…`);
    } catch (err) {
      setLocalizationMessage(String((err as Error)?.message || err));
    }
  };

  const createLocalizationLink = async (loc: any) => {
    if (!editingFlow) return;
    setLocalizationBusy(`link:${loc.id}`);
    try {
      const res = await fetch(`/api/flows/${encodeURIComponent(editingFlow.id)}/localizations/${encodeURIComponent(loc.id)}/link`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      await reloadLocalizations(editingFlow.id);
      setLocalizationMessage(`Localized link for ${loc.language}: ${data.url || data.link?.url}`);
      flash('Localized link created');
    } catch (err) {
      setLocalizationMessage(String((err as Error)?.message || err));
    } finally {
      setLocalizationBusy('');
    }
  };

  const renderLocalizationVideo = async (loc: any) => {
    if (!editingFlow) return;
    setLocalizationBusy(`video:${loc.id}`);
    setLocalizationMessage('');
    try {
      const res = await fetch(`/api/flows/${encodeURIComponent(editingFlow.id)}/localizations/${encodeURIComponent(loc.id)}/video`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ useCaptions: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      await reloadLocalizations(editingFlow.id);
      setLocalizationMessage(`Localized video job ${data.job?.id || ''} queued (${data.job?.status || 'queued'}).`);
      flash('Localized video queued');
    } catch (err) {
      setLocalizationMessage(String((err as Error)?.message || err));
    } finally {
      setLocalizationBusy('');
    }
  };

  const deleteLocalization = async (loc: any) => {
    if (!editingFlow) return;
    if (!window.confirm(`Delete the ${loc.language} localization, its captions and its link?`)) return;
    setLocalizationBusy(`delete:${loc.id}`);
    try {
      const res = await fetch(`/api/flows/${encodeURIComponent(editingFlow.id)}/localizations/${encodeURIComponent(loc.id)}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await reloadLocalizations(editingFlow.id);
      setLocalizationMessage('Localization deleted.');
      flash('Localization deleted');
    } catch (err) {
      setLocalizationMessage(String((err as Error)?.message || err));
    } finally {
      setLocalizationBusy('');
    }
  };

  const createVoice = async (e: React.FormEvent) => {
    e.preventDefault();
    setVoiceMessage('');
    if (!voiceForm.name.trim()) {
      setVoiceMessage('Unesi ime profila.');
      return;
    }
    if (voiceForm.engine === 'zipvoice' && (!voiceForm.audioBase64 || !voiceForm.referenceText.trim())) {
      setVoiceMessage('ZipVoice needs reference audio and an exact transcript.');
      return;
    }
    if (voiceForm.engine === 'rvc' && !voiceForm.modelBase64) {
      setVoiceMessage('RVC needs a .pth model (optionally a .index file).');
      return;
    }
    if ((voiceForm.engine === 'zipvoice' || voiceForm.engine === 'rvc') && (!voiceForm.consent || !voiceForm.consentConfirmedBy.trim())) {
      setVoiceMessage('Voice cloning requires explicit consent and the name or email of the person who gave it.');
      return;
    }
    setVoiceBusy(true);
    try {
      const res = await fetch('/api/voices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: voiceForm.name.trim(),
          engine: voiceForm.engine,
          language: voiceForm.language,
          voice: voiceForm.engine === 'kokoro' ? voiceForm.voice || 'af_heart' : undefined,
          referenceText: voiceForm.engine === 'zipvoice' ? voiceForm.referenceText.trim() : undefined,
          description: voiceForm.description.trim() || undefined,
          audio: voiceForm.engine === 'zipvoice' ? voiceForm.audioBase64 : undefined,
          model: voiceForm.engine === 'rvc' ? voiceForm.modelBase64 : undefined,
          index: voiceForm.engine === 'rvc' && voiceForm.indexBase64 ? voiceForm.indexBase64 : undefined,
          baseVoice: voiceForm.engine === 'rvc' ? voiceForm.baseVoice || 'af_heart' : undefined,
          pitch: voiceForm.engine === 'rvc' ? Number(voiceForm.pitch || 0) : undefined,
          consent: voiceForm.engine === 'zipvoice' || voiceForm.engine === 'rvc' ? voiceForm.consent : undefined,
          consentConfirmedBy:
            voiceForm.engine === 'zipvoice' || voiceForm.engine === 'rvc' ? voiceForm.consentConfirmedBy.trim() : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setVoiceForm({
        ...voiceForm,
        name: '',
        referenceText: '',
        description: '',
        audioBase64: '',
        audioName: '',
        modelBase64: '',
        modelName: '',
        indexBase64: '',
        indexName: '',
        consent: false,
        consentConfirmedBy: '',
      });
      await reloadVoices();
      const createdProfile = data.profile || {};
      setVoiceMessage(
        createdProfile.engine === 'zipvoice' && createdProfile.sampleDurationSeconds
          ? `Voice profile created. Reference sample: ${createdProfile.sampleDurationSeconds}s${
              createdProfile.sampleQuality === 'ideal'
                ? ' (ideal 30–60 s length).'
                : createdProfile.sampleQuality === 'short'
                  ? ' (short — aim for 30–60 s for a better clone).'
                  : ' (long — aim for 30–60 s for a better clone).'
            }`
          : 'Voice profile created.'
      );
      flash('Voice profile saved');
    } catch (err) {
      setVoiceMessage(String((err as Error)?.message || err));
    } finally {
      setVoiceBusy(false);
    }
  };

  const revokeVoiceConsent = async (id: string) => {
    try {
      const res = await fetch(`/api/voices/${encodeURIComponent(id)}/consent/revoke`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      await reloadVoices();
      flash('Voice consent revoked');
    } catch (err) {
      toast.error(String((err as Error)?.message || err));
    }
  };

  const deleteVoice = async (id: string) => {
    try {
      const res = await fetch(`/api/voices/${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await reloadVoices();
      flash('Profile deleted');
    } catch (err) {
      setVoiceMessage(String((err as Error)?.message || err));
    }
  };

  const previewVoice = async (profile: any) => {
    setVoiceMessage('Creating a short voice preview…');
    try {
      const text = String(profile.language || '').startsWith('sr')
        ? 'Zdravo, ovo je kratak pregled izabranog glasa.' // intentional Serbian preview sample for sr-* profiles
        : 'Hello, this is a short preview of the selected voice.';
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, language: profile.language, voiceProfileId: profile.id }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.onended = () => URL.revokeObjectURL(url);
      await audio.play();
      setVoiceMessage('Playing preview…');
    } catch (err) {
      setVoiceMessage(String((err as Error)?.message || err));
    }
  };

  const applyBrandTemplate = (templateId: string) => {
    const template = brandTemplates.find((item: any) => item.id === templateId);
    if (!template) return;
    setBrandVoiceForm((prev) => ({
      ...prev,
      name: template.name || prev.name,
      description: template.description || '',
      language: template.language || 'en',
      tone: template.tone || '',
      sampleText: template.sampleText || '',
      pronunciationsText: (template.pronunciations || []).map((p: any) => `${p.from} = ${p.to}`).join('\n'),
    }));
  };

  const createBrandVoice = async (e: React.FormEvent) => {
    e.preventDefault();
    setBrandMessage('');
    if (!brandVoiceForm.name.trim()) {
      setBrandMessage('Name is required.');
      return;
    }
    let pronunciations: Array<{ from: string; to: string }> = [];
    try {
      pronunciations = brandVoiceForm.pronunciationsText
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const index = line.indexOf('=');
          if (index < 0) throw new Error('Each pronunciation line must use: written = spoken');
          return { from: line.slice(0, index).trim(), to: line.slice(index + 1).trim() };
        });
    } catch (err) {
      setBrandMessage(String((err as Error)?.message || err));
      return;
    }
    const variants = brandVoiceForm.variants
      .filter((variant) => variant.language)
      .map((variant) => ({
        language: variant.language,
        ...(variant.voiceProfileId ? { voiceProfileId: variant.voiceProfileId } : {}),
      }));
    setBrandBusy(true);
    try {
      const res = await fetch('/api/brand-voices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: brandVoiceForm.name.trim(),
          description: brandVoiceForm.description.trim() || undefined,
          language: brandVoiceForm.language,
          voiceProfileId: brandVoiceForm.voiceProfileId || undefined,
          tone: brandVoiceForm.tone.trim() || undefined,
          sampleText: brandVoiceForm.sampleText.trim() || undefined,
          pronunciations,
          variants,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setBrandVoiceForm({
        name: '',
        description: '',
        language: 'en',
        voiceProfileId: '',
        tone: '',
        sampleText: '',
        pronunciationsText: '',
        variants: [],
      });
      await reloadVoices();
      setBrandMessage('Brand voice preset created.');
      flash('Brand voice saved');
    } catch (err) {
      setBrandMessage(String((err as Error)?.message || err));
    } finally {
      setBrandBusy(false);
    }
  };

  const deleteBrandVoice = async (voice: any) => {
    if (!window.confirm(`Delete brand voice preset "${voice.name}"?`)) return;
    try {
      const res = await fetch(`/api/brand-voices/${encodeURIComponent(voice.id)}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await reloadVoices();
      flash('Brand voice preset deleted');
    } catch (err) {
      setBrandMessage(String((err as Error)?.message || err));
    }
  };

  const previewBrandVoice = async (voice: any, language?: string) => {
    setBrandMessage(`Creating a preview for ${voice.name}…`);
    try {
      const res = await fetch(`/api/brand-voices/${encodeURIComponent(voice.id)}/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          language: language || voice.language,
          ...(voice.sampleText ? { text: voice.sampleText } : {}),
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.onended = () => URL.revokeObjectURL(url);
      await audio.play();
      setBrandMessage(`Playing ${voice.name} preview…`);
    } catch (err) {
      setBrandMessage(String((err as Error)?.message || err));
    }
  };

  const applyBrandVoice = async (voice: any) => {
    const flowId = brandApplyFlow[voice.id];
    if (!flowId) {
      toast.error('Pick a demo to apply this brand voice to.');
      return;
    }
    try {
      const res = await fetch(`/api/brand-voices/${encodeURIComponent(voice.id)}/apply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ flowId, language: brandPreviewLang[voice.id] || voice.language }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      if (data.flow) setFlows((prev) => prev.map((flow) => (flow.id === data.flow.id ? data.flow : flow)));
      await reloadVoices();
      flash(`Brand voice applied to ${data.flow?.name || 'demo'}`);
    } catch (err) {
      toast.error(String((err as Error)?.message || err));
    }
  };

  /* ---------- wizard ---------- */
  const generate = async (e: React.FormEvent) => {
    e.preventDefault();
    setGenError('');
    setGenerating(true);
    try {
      const res = await fetch('/api/flows/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetUrl: genUrl.trim(),
          goal: genGoal.trim() || undefined,
          notes: genNotes.trim() || undefined,
          mode: genMode,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      await reloadFlows();
      flash('Demo created');
      setGenUrl('');
      setGenGoal('');
      setGenNotes('');
      openEditor(data.flow);
    } catch (err) {
      setGenError(String((err as Error)?.message || err));
    } finally {
      setGenerating(false);
    }
  };

  const resetEditorTracking = (next: EditorForm) => {
    const json = JSON.stringify(next);
    editorHistoryRef.current = { past: [], future: [], prev: json, lastPush: 0, suppress: false };
    editorBaselineRef.current = json;
    setUndoCount(0);
    setRedoCount(0);
    setAutosaveStatus('idle');
    setAutosaveAt('');
  };

  const startManual = () => {
    setEditingFlow(null);
    const next = emptyFlowForm();
    setForm(next);
    resetEditorTracking(next);
    setShareLinks([]);
    setPersonalizeUrl('');
    setPersonalizeForm({ name: '', email: '', company: '', plan: '', goal: '' });
    setKnowledgeUrlsText('');
    setEditorTab('basics');
    setSaveError('');
    setView('editor');
  };

  const openEditor = async (flow: Flow) => {
    setEditingFlow(flow);
    const next = formFromFlow(flow);
    setForm(next);
    resetEditorTracking(next);
    setDriftResults(flow.screenDrift?.results || []);
    setDriftMessage('');
    setSelfHealData(null);
    setSelfHealReport(null);
    setSelfHealMessage('');
    setEvalResult(null);
    setEvalError('');
    setHelpDocs([]);
    setHelpDocMessage('');
    setHelpDocTitle('');
    setBuyerPanelData(null);
    setBuyerPanelMessage('');
    setBuyerPanelSelected([]);
    setBuyerPanelOpenPersona(null);
    setShareLinks([]);
    setKnowledgeUrlsText('');
    setLocalizations([]);
    setLocalizationDrafts({});
    setLocalizationMessage('');
    setSaveError('');
    setEditorTab('basics');
    setView('editor');
    void loadHelpDocs(flow.id);
    void loadSelfHeal(flow.id);
    void loadBuyerPanel(flow.id);
    try {
      const res = await fetch(`/api/flows/${encodeURIComponent(flow.id)}/links`);
      if (res.ok) {
        const d = await res.json();
        setShareLinks(d.links || []);
      }
    } catch {
      /* ignore */
    }
  };

  const startFromTemplate = async (template: any) => {
    const slug = String(template?.slug || '').trim();
    if (!slug) return;
    setGenError('');
    setTemplateBusy(slug);
    try {
      const res = await fetch(`/api/flows/from-template/${encodeURIComponent(slug)}`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      await reloadFlows();
      flash(`Started from ${template.name}`);
      if (templateParam) window.history.replaceState({}, '', '/admin');
      await openEditor(data.flow);
    } catch (err) {
      setGenError(String((err as Error)?.message || err));
    } finally {
      setTemplateBusy('');
    }
  };

  const installPrivateCatalogDemo = async (template: any) => {
    const id = String(template?.id || '').trim();
    if (!id) return;
    setGenError('');
    setPrivateBusy(id);
    try {
      const res = await fetch(`/api/marketplace/private/${encodeURIComponent(id)}/fork`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      await reloadFlows();
      flash(`Installed from team catalog: ${template.name}`);
      await openEditor(data.flow);
    } catch (err) {
      setGenError(String((err as Error)?.message || err));
    } finally {
      setPrivateBusy('');
    }
  };

  const openReviews = async (template: any) => {
    setReviewTemplate(template);
    setReviewData(null);
    setReviewMessage('');
    try {
      const res = await fetch(`/api/marketplace/templates/${encodeURIComponent(template.slug)}/reviews`);
      const data = await res.json().catch(() => ({}));
      if (res.ok) setReviewData(data);
      else setReviewMessage(data.error || `HTTP ${res.status}`);
    } catch (err) {
      setReviewMessage(String((err as Error)?.message || err));
    }
  };

  const submitReview = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!reviewTemplate) return;
    setReviewBusy(true);
    setReviewMessage('');
    try {
      const res = await fetch(`/api/marketplace/templates/${encodeURIComponent(reviewTemplate.slug)}/reviews`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...reviewForm, rating: Number(reviewForm.rating) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setReviewForm({ authorName: '', email: '', rating: '5', title: '', body: '' });
      setReviewMessage('Review saved.');
      await openReviews(reviewTemplate);
      await reloadTemplates();
      await reloadMarketplaceExtras();
      setReviewMessage('Review saved.');
    } catch (err) {
      setReviewMessage(String((err as Error)?.message || err));
    } finally {
      setReviewBusy(false);
    }
  };

  const saveAuthorProfile = async (event: React.FormEvent) => {
    event.preventDefault();
    setAuthorBusy('save');
    setAuthorMessage('');
    try {
      const res = await fetch('/api/marketplace/author', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(authorForm),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setAuthorInfo(data.author || null);
      setAuthorInstructions(data.instructions || null);
      setAuthorMessage('Author profile saved.');
      await reloadTemplates();
    } catch (err) {
      setAuthorMessage(String((err as Error)?.message || err));
    } finally {
      setAuthorBusy('');
    }
  };

  const requestAuthorVerification = async () => {
    setAuthorBusy('request');
    setAuthorMessage('');
    try {
      const res = await fetch('/api/marketplace/author/verify/request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setAuthorInstructions(data.instructions || null);
      setAuthorInfo((prev: any) => ({ ...(prev || {}), verified: Boolean(data.author?.verified), requestedAt: new Date().toISOString() }));
      setAuthorMessage('Verification token ready. Publish the DNS TXT record below, then verify.');
    } catch (err) {
      setAuthorMessage(String((err as Error)?.message || err));
    } finally {
      setAuthorBusy('');
    }
  };

  const verifyAuthor = async () => {
    setAuthorBusy('verify');
    setAuthorMessage('');
    try {
      const res = await fetch('/api/marketplace/author/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setAuthorInfo(data.author || null);
      setAuthorMessage(data.detail ? `Verified: ${data.detail}` : 'Author verified.');
      await reloadTemplates();
      await reloadMarketplaceExtras();
      setAuthorMessage('Author verified. Your public templates now show a verified badge.');
    } catch (err) {
      setAuthorMessage(String((err as Error)?.message || err));
    } finally {
      setAuthorBusy('');
    }
  };

  const createCollection = async (event: React.FormEvent) => {
    event.preventDefault();
    setCollectionBusy(true);
    setCollectionMessage('');
    try {
      const res = await fetch('/api/marketplace/collections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...collectionForm, templateIds: collectionForm.templateIds }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setCollectionForm({ name: '', description: '', templateIds: [], featured: true });
      setCollectionMessage(`Collection “${data.collection?.name || collectionForm.name}” saved.`);
      await reloadMarketplaceExtras();
    } catch (err) {
      setCollectionMessage(String((err as Error)?.message || err));
    } finally {
      setCollectionBusy(false);
    }
  };

  const updateCollectionFeatured = async (collection: any) => {
    setCollectionMessage('');
    try {
      const res = await fetch(`/api/marketplace/collections/${encodeURIComponent(collection.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ featured: !collection.featured }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      await reloadMarketplaceExtras();
    } catch (err) {
      setCollectionMessage(String((err as Error)?.message || err));
    }
  };

  const deleteCollection = async (collection: any) => {
    setCollectionMessage('');
    try {
      const res = await fetch(`/api/marketplace/collections/${encodeURIComponent(collection.id)}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      if (collectionFilter === collection.id) setCollectionFilter('');
      await reloadMarketplaceExtras();
    } catch (err) {
      setCollectionMessage(String((err as Error)?.message || err));
    }
  };

  const retryOpsItem = async (item: any) => {
    setOpsBusy(item.id);
    setOpsMessage('');
    try {
      let url = '';
      if (item.kind === 'video') url = `/api/ops/queue/video/${encodeURIComponent(item.resourceId)}/retry`;
      else if (item.kind === 'email') url = `/api/ops/queue/email/${encodeURIComponent(item.resourceId)}/${encodeURIComponent(item.draftKind)}/retry`;
      else if (item.kind === 'crm') url = `/api/ops/queue/crm/${encodeURIComponent(item.resourceId)}/retry`;
      if (!url) throw new Error('Unknown queue item kind.');
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      if (data.ok === false) throw new Error(data.error || data.crm?.map((delivery: any) => delivery.detail).filter(Boolean).join('; ') || 'Retry failed.');
      setOpsMessage(item.kind === 'video' ? 'Video job requeued.' : item.kind === 'email' ? 'Email retry sent.' : 'CRM sync retried.');
      await reloadOps();
    } catch (err) {
      setOpsError(String((err as Error)?.message || err));
    } finally {
      setOpsBusy('');
    }
  };

  React.useEffect(() => {
    if (!templateParam || autoTemplateRef.current) return;
    if (!authChecked || loading) return;
    if (auth?.enabled && !auth?.authenticated) return;
    const template = templates.find((t) => t.slug === templateParam);
    if (!template) return;
    autoTemplateRef.current = true;
    void startFromTemplate(template);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [templateParam, authChecked, loading, auth, templates]);

  const buildEditorPayload = () => {
    let steps: any;
    try {
      steps = JSON.parse(form.stepsText || '[]');
      if (!Array.isArray(steps)) throw new Error('Steps must be a JSON array.');
    } catch (err) {
      throw new Error(`Steps are not valid JSON: ${(err as Error).message}`);
    }
    let branches: any;
    try {
      branches = JSON.parse(form.branchesText || '[]');
      if (!Array.isArray(branches)) throw new Error('Branches must be a JSON array.');
    } catch (err) {
      throw new Error(`Branches are not valid JSON: ${(err as Error).message}`);
    }
    let goldenQuestions: any;
    try {
      goldenQuestions = JSON.parse(form.goldenQuestionsText || '[]');
      if (!Array.isArray(goldenQuestions)) throw new Error('Golden questions must be a JSON array.');
    } catch (err) {
      throw new Error(`Golden questions are not valid JSON: ${(err as Error).message}`);
    }
    const links = form.links.filter((l) => l.label.trim() || l.url.trim());
    if (links.some((l) => !l.label.trim() || !l.url.trim())) {
      throw new Error('Every link needs a label and a URL.');
    }
    const sandbox: Sandbox = {
      ...(editingFlow?.sandbox || {}),
      url: form.targetUrl.trim(),
      starters: linesToList(form.starters),
      greeting: form.greeting.trim(),
      hide: linesToList(form.hide),
      never: linesToList(form.never),
      confirm: linesToList(form.confirm),
      ask: linesToList(form.ask),
      neverType: linesToList(form.neverType),
      allow: linesToList(form.allow),
      mail: form.mail.trim(),
      preload: form.preload,
      perVisitor: form.sandboxPerVisitor,
      allocateUrl: form.sandboxAllocateUrl.trim(),
      releaseUrl: form.sandboxReleaseUrl.trim(),
    };
    return {
      name: form.name.trim(),
      product: form.product.trim() || form.name.trim(),
      audience: form.audience.trim(),
      goal: form.goal.trim(),
      opening: form.opening.trim(),
      headline: form.headline.trim(),
      presenter: form.presenter.trim() || 'Demo agent',
      targetUrl: form.targetUrl.trim(),
      slug: form.slug.trim(),
      status: form.status,
      mode: form.mode,
      language: form.language,
      voiceProfileId: form.voiceProfileId || undefined,
      pronunciations: form.pronunciationsText
        .split(/\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const m = line.match(/^(.+?)\s*(?:=>|=)\s*(.+)$/);
          return m ? { from: m[1].trim(), to: m[2].trim() } : null;
        })
        .filter(Boolean),
      sttHotwords: linesToList(form.sttHotwordsText),
      brandColor: form.brandColor,
      brandAccent: form.brandAccent,
      brandTagline: form.brandTagline,
      brandLogo: form.brandLogo,
      videoTemplate: form.videoTemplate,
      videoMusic: form.videoMusic,
      videoLanguage: form.videoLanguage,
      theme: form.theme,
      maxMinutes: Number(form.maxMinutes),
      maxSessionsPerDay: Number(form.maxSessionsPerDay),
      askEmail: form.askEmail,
      listed: form.listed,
      marketplace: {
        category: form.marketplaceCategory.trim(),
        tags: form.marketplaceTags
          .split(',')
          .map((tag) => tag.trim())
          .filter(Boolean),
        description: form.marketplaceDescription.trim(),
        author: form.marketplaceAuthor.trim(),
        featured: form.marketplaceFeatured,
        teamCatalog: form.marketplaceTeamCatalog,
      },
      ctaLabel: form.ctaLabel.trim(),
      ctaUrl: form.ctaUrl.trim(),
      agentMode: form.agentMode,
      ab: {
        enabled: form.abEnabled,
        openingB: form.abOpeningB.trim(),
        ctaLabelB: form.abCtaLabelB.trim(),
        ctaUrlB: form.abCtaUrlB.trim(),
        autoWinner: form.abAutoWinner,
        ...(form.abMinSessions.trim() ? { minSessions: Number(form.abMinSessions) } : {}),
        ...(form.abMinLift.trim() ? { minLift: Number(form.abMinLift) } : {}),
        metric: form.abMetric === 'lead' ? 'lead' : 'completion',
      },
      knowledge: form.knowledge,
      steps,
      branches,
      goldenQuestions,
      links,
      sandbox,
      screens: form.screens,
      qualify: linesToList(form.qualifyQuestions).length
        ? {
            questions: linesToList(form.qualifyQuestions),
            ready_when: form.qualifyReadyWhen.trim(),
            ready_link: form.qualifyReadyLink.trim(),
            other_link: form.qualifyOtherLink.trim(),
          }
        : null,
    };
  };

  const persistEditor = async (opts: { auto?: boolean; event?: React.FormEvent } = {}) => {
    opts.event?.preventDefault();
    if (savingRef.current) return;
    setSaveError('');
    const formAtSave = JSON.stringify(form);
    let payload: any;
    try {
      payload = buildEditorPayload();
    } catch (err) {
      setSaveError(String((err as Error)?.message || err));
      if (opts.auto) setAutosaveStatus('error');
      return;
    }
    savingRef.current = true;
    setSaving(true);
    if (opts.auto) setAutosaveStatus('saving');
    try {
      const res = await fetch(editingFlow ? `/api/flows/${encodeURIComponent(editingFlow.id)}` : '/api/flows', {
        method: editingFlow ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      if (data.flow) setEditingFlow(data.flow);
      editorBaselineRef.current = formAtSave;
      await reloadFlows();
      if (opts.auto) {
        setAutosaveStatus('saved');
        setAutosaveAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
      } else {
        flash(editingFlow ? 'Saved' : 'Demo created');
        setView('library');
      }
    } catch (err) {
      setSaveError(String((err as Error)?.message || err));
      if (opts.auto) setAutosaveStatus('error');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const saveEditor = async (e: React.FormEvent) => {
    await persistEditor({ event: e });
  };

  const applyEditorSnapshot = (snapshot: string) => {
    const h = editorHistoryRef.current;
    h.suppress = true;
    h.prev = snapshot;
    setForm(JSON.parse(snapshot) as EditorForm);
    setUndoCount(h.past.length);
    setRedoCount(h.future.length);
  };

  const undoEditor = () => {
    const h = editorHistoryRef.current;
    if (!h.past.length) return;
    const current = JSON.stringify(form);
    const snapshot = h.past.pop()!;
    h.future.push(current);
    applyEditorSnapshot(snapshot);
  };

  const redoEditor = () => {
    const h = editorHistoryRef.current;
    if (!h.future.length) return;
    const current = JSON.stringify(form);
    const snapshot = h.future.pop()!;
    h.past.push(current);
    applyEditorSnapshot(snapshot);
  };

  React.useEffect(() => {
    const h = editorHistoryRef.current;
    const json = JSON.stringify(form);
    if (!h.prev) {
      h.prev = json;
      return;
    }
    if (h.suppress) {
      h.suppress = false;
      h.prev = json;
      return;
    }
    if (json === h.prev) return;
    const now = Date.now();
    if (!h.past.length || now - h.lastPush > 600) {
      h.past.push(h.prev);
      if (h.past.length > 60) h.past.shift();
      h.future = [];
      h.lastPush = now;
      setUndoCount(h.past.length);
      setRedoCount(0);
    }
    h.prev = json;
  }, [form]);

  React.useEffect(() => {
    if (view !== 'editor') return;
    const json = JSON.stringify(form);
    if (!editingFlow) {
      setAutosaveStatus(json === editorBaselineRef.current ? 'idle' : 'dirty');
      return;
    }
    if (json === editorBaselineRef.current) {
      setAutosaveStatus((prev) => (prev === 'dirty' || prev === 'error' ? 'idle' : prev));
      return;
    }
    setAutosaveStatus('dirty');
    if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = window.setTimeout(() => {
      autosaveTimerRef.current = null;
      void persistEditor({ auto: true });
    }, 1200);
    return () => {
      if (autosaveTimerRef.current) {
        window.clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form, view, editingFlow]);

  React.useEffect(() => {
    if (view !== 'editor') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const target = e.target as HTMLElement | null;
      const editable = Boolean(
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      );
      const key = e.key.toLowerCase();
      if (key === 's') {
        e.preventDefault();
        void persistEditor({ auto: false });
        return;
      }
      if (editable) return;
      if (key === 'z') {
        e.preventDefault();
        if (e.shiftKey) redoEditor();
        else undoEditor();
      } else if (key === 'y') {
        e.preventDefault();
        redoEditor();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, form, editingFlow]);

  const recordScreensFromPlan = async () => {
    if (!editingFlow) {
      setRecMessage('Save the demo first, then record screens.');
      return;
    }
    setRecBusy(true);
    setRecMessage('');
    try {
      const actions = recPlan
        .split(/\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          if (/^url\s+/i.test(line)) return { url: line.replace(/^url\s+/i, '').trim() };
          if (/^click\s+/i.test(line)) return { clickText: line.replace(/^click\s+/i, '').trim() };
          if (/^https?:\/\//i.test(line)) return { url: line };
          return { clickText: line };
        });
      let cookies: any[] | undefined;
      if (recCookies.trim()) {
        const parsed = JSON.parse(recCookies);
        if (!Array.isArray(parsed)) throw new Error('Cookies mora biti JSON niz.');
        cookies = parsed;
      }
      const res = await fetch(`/api/flows/${encodeURIComponent(editingFlow.id)}/screens/record`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          startUrl: form.targetUrl.trim() || editingFlow.targetUrl,
          actions,
          cookies,
          setSteps: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      const updated = data.flow as Flow;
      setEditingFlow(updated);
      setForm((prev) => ({
        ...prev,
        screens: updated.screens || [],
        mode: 'mapped',
        stepsText: JSON.stringify(updated.steps || [], null, 2),
      }));
      await reloadFlows();
      const warns = (data.warnings || []).length ? ` Upozorenja: ${(data.warnings || []).join('; ')}` : '';
      setRecMessage(`Screens recorded: ${data.screenshots || (updated.screens || []).length}.${warns}`);
      flash('Ekrani snimljeni');
    } catch (err) {
      setRecMessage(String((err as Error)?.message || err));
    } finally {
      setRecBusy(false);
    }
  };

  const updateScreen = (index: number, patch: Record<string, any>) => {
    setForm((prev) => ({
      ...prev,
      screens: (prev.screens || []).map((s, i) => (i === index ? { ...s, ...patch } : s)),
    }));
  };

  const updateHotspotTargets = (screenIndex: number, hotspotId: string, targets: string[]) => {
    const unique = [...new Set(targets.filter((t) => t))];
    setForm((prev) => ({
      ...prev,
      screens: (prev.screens || []).map((s, i) =>
        i === screenIndex
          ? {
              ...s,
              hotspots: (s.hotspots || []).map((h: any) =>
                h.id === hotspotId
                  ? {
                      ...h,
                      ...(unique[0] ? { target: unique[0] } : { target: undefined }),
                      ...(unique.length > 1 ? { targets: unique } : { targets: undefined }),
                    }
                  : h
              ),
            }
          : s
      ),
    }));
  };

  const updateHotspotRect = (screenIndex: number, hotspotId: string, patch: Record<string, number>) => {
    setForm((prev) => ({
      ...prev,
      screens: (prev.screens || []).map((s, i) =>
        i === screenIndex
          ? {
              ...s,
              hotspots: (s.hotspots || []).map((h: any) => (h.id === hotspotId ? { ...h, ...patch } : h)),
            }
          : s
      ),
    }));
  };

  const updateHotspotLabel = (screenIndex: number, hotspotId: string, label: string) => {
    setForm((prev) => ({
      ...prev,
      screens: (prev.screens || []).map((s, i) =>
        i === screenIndex
          ? {
              ...s,
              hotspots: (s.hotspots || []).map((h: any) => (h.id === hotspotId ? { ...h, label } : h)),
            }
          : s
      ),
    }));
  };

  const addHotspot = (screenIndex: number) => {
    setForm((prev) => ({
      ...prev,
      screens: (prev.screens || []).map((s, i) => {
        if (i !== screenIndex) return s;
        const hotspots = Array.isArray(s.hotspots) ? s.hotspots : [];
        const taken = new Set(hotspots.map((h: any) => h.id));
        let n = hotspots.length + 1;
        while (taken.has(`h${n}`)) n++;
        const id = `h${n}`;
        return {
          ...s,
          hotspots: [...hotspots, { id, label: `Hotspot ${n}`, x: 0.1, y: 0.1, w: 0.2, h: 0.08 }],
        };
      }),
    }));
  };

  const removeHotspot = (screenIndex: number, hotspotId: string) => {
    setForm((prev) => ({
      ...prev,
      screens: (prev.screens || []).map((s, i) =>
        i === screenIndex ? { ...s, hotspots: (s.hotspots || []).filter((h: any) => h.id !== hotspotId) } : s
      ),
    }));
  };

  const startHotspotPointer = (
    e: React.PointerEvent,
    screenIndex: number,
    hotspot: any,
    mode: 'move' | 'resize'
  ) => {
    if (e.button !== undefined && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const canvas = (e.currentTarget as HTMLElement).closest('.dash-hotspot-canvas') as HTMLElement | null;
    if (!canvas) return;
    const bounds = canvas.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const startX = e.clientX;
    const startY = e.clientY;
    const orig = {
      x: Number(hotspot.x) || 0,
      y: Number(hotspot.y) || 0,
      w: Number(hotspot.w) || 0.05,
      h: Number(hotspot.h) || 0.05,
    };
    const round = (v: number) => Math.round(v * 1000) / 1000;
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) / bounds.width;
      const dy = (ev.clientY - startY) / bounds.height;
      if (mode === 'move') {
        const x = Math.max(0, Math.min(1 - orig.w, orig.x + dx));
        const y = Math.max(0, Math.min(1 - orig.h, orig.y + dy));
        updateHotspotRect(screenIndex, hotspot.id, { x: round(x), y: round(y) });
      } else {
        const w = Math.max(0.01, Math.min(1 - orig.x, orig.w + dx));
        const h = Math.max(0.01, Math.min(1 - orig.y, orig.h + dy));
        updateHotspotRect(screenIndex, hotspot.id, { w: round(w), h: round(h) });
      }
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  const runDriftCheck = async () => {
    if (!editingFlow) return;
    setDriftBusy(true);
    setDriftMessage('');
    try {
      const res = await fetch(`/api/flows/${encodeURIComponent(editingFlow.id)}/screens/check`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      const results = data.results || [];
      setDriftResults(results);
      setEditingFlow(data.flow);
      const changed = results.filter((r: any) => r.status === 'changed').length;
      const unreachable = results.filter((r: any) => r.status === 'unreachable').length;
      setDriftMessage(
        changed || unreachable
          ? `${changed} screen(s) changed, ${unreachable} unreachable — consider re-recording.`
          : `All ${results.length} screen(s) still match.`
      );
      await reloadFlows();
    } catch (err) {
      setDriftMessage(String((err as Error)?.message || err));
    } finally {
      setDriftBusy(false);
    }
  };

  const loadSelfHeal = async (flowId: string) => {
    try {
      const res = await fetch(`/api/flows/${encodeURIComponent(flowId)}/self-heal`);
      if (!res.ok) return;
      const data = await res.json();
      setSelfHealData(data);
      const settings = data.selfHeal || {};
      setSelfHealForm({
        enabled: Boolean(settings.enabled),
        autoRepair: settings.autoRepair !== false,
        autoRollback: settings.autoRollback !== false,
        webhookUrl: settings.webhookUrl || '',
        slack: Boolean(settings.slack),
      });
    } catch {
      /* self-heal panel is optional */
    }
  };

  const saveSelfHealSettings = async () => {
    if (!editingFlow) return;
    setSelfHealBusy('save');
    setSelfHealMessage('');
    try {
      const res = await fetch(`/api/flows/${encodeURIComponent(editingFlow.id)}/self-heal`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(selfHealForm),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      if (data.flow) setEditingFlow(data.flow);
      setSelfHealData(data);
      setSelfHealMessage('Self-heal settings saved.');
      flash('Self-heal settings saved');
    } catch (err) {
      setSelfHealMessage(String((err as Error)?.message || err));
    } finally {
      setSelfHealBusy('');
    }
  };

  const runSelfHealNow = async () => {
    if (!editingFlow) return;
    setSelfHealBusy('run');
    setSelfHealMessage('');
    try {
      const res = await fetch(`/api/flows/${encodeURIComponent(editingFlow.id)}/self-heal/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deep: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      if (data.flow) {
        setEditingFlow(data.flow);
        setForm(formFromFlow(data.flow));
        resetEditorTracking(formFromFlow(data.flow));
      }
      setSelfHealReport(data);
      setSelfHealMessage(data.message || `Self-heal finished: ${data.status}`);
      flash(data.message || `Self-heal: ${data.status}`);
      await reloadFlows();
      await loadSelfHeal(editingFlow.id);
    } catch (err) {
      setSelfHealMessage(String((err as Error)?.message || err));
    } finally {
      setSelfHealBusy('');
    }
  };

  const captureSelfHealSnapshot = async () => {
    if (!editingFlow) return;
    setSelfHealBusy('snapshot');
    setSelfHealMessage('');
    try {
      const res = await fetch(`/api/flows/${encodeURIComponent(editingFlow.id)}/self-heal/snapshot`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'manual snapshot' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setSelfHealData(data);
      setSelfHealMessage(data.created ? 'Healthy snapshot saved.' : 'Current state already matches the latest snapshot.');
    } catch (err) {
      setSelfHealMessage(String((err as Error)?.message || err));
    } finally {
      setSelfHealBusy('');
    }
  };

  const rollbackSelfHeal = async (snapshotId?: string) => {
    if (!editingFlow) return;
    setSelfHealBusy(`rollback:${snapshotId || 'latest'}`);
    setSelfHealMessage('');
    try {
      const res = await fetch(`/api/flows/${encodeURIComponent(editingFlow.id)}/self-heal/rollback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(snapshotId ? { snapshotId } : {}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      if (data.flow) {
        setEditingFlow(data.flow);
        setForm(formFromFlow(data.flow));
        resetEditorTracking(formFromFlow(data.flow));
      }
      setSelfHealData(data);
      setSelfHealMessage(data.rolledBackTo ? `Restored snapshot ${data.rolledBackTo}.` : 'Rollback complete.');
      flash('Demo rolled back to a healthy snapshot');
      await reloadFlows();
    } catch (err) {
      setSelfHealMessage(String((err as Error)?.message || err));
    } finally {
      setSelfHealBusy('');
    }
  };

  const copyBookmarklet = async () => {
    if (!editingFlow) return;
    if (!bookmarkletKey.trim()) {
      setDriftMessage('Enter a write API key first (Developers → create key).');
      return;
    }
    const code = makeBookmarklet(origin, editingFlow.slug || editingFlow.id, bookmarkletKey.trim());
    await copy(code, 'Bookmarklet copied — create a bookmark and paste it');
  };

  const addKnowledgeUrls = async () => {
    if (!editingFlow) {
      setSaveError('Save the demo first, then add URLs to knowledge.');
      return;
    }
    const urls = knowledgeUrlsText.split(/\s+/).map((s) => s.trim()).filter(Boolean);
    if (!urls.length) return;
    setSaving(true);
    setSaveError('');
    try {
      const res = await fetch(`/api/flows/${encodeURIComponent(editingFlow.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ knowledge: form.knowledge, knowledgeUrls: urls }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setEditingFlow(data.flow);
      setForm(formFromFlow(data.flow));
      setKnowledgeUrlsText('');
      await reloadFlows();
      flash('Added to knowledge');
    } catch (err) {
      setSaveError(String((err as Error)?.message || err));
    } finally {
      setSaving(false);
    }
  };

  const syncKnowledgeConnector = async () => {
    if (!editingFlow) {
      setConnectorError('Save the demo first, then sync a connector.');
      return;
    }
    setConnectorBusy(true);
    setConnectorError('');
    setConnectorMessage('');
    try {
      const res = await fetch(`/api/flows/${encodeURIComponent(editingFlow.id)}/knowledge/connectors`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: connectorProvider,
          maxPages: Number(connectorMaxPages) || 10,
          replace: connectorReplace,
          ...connectorFields,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setForm((prev) => ({ ...prev, knowledge: data.knowledge || prev.knowledge }));
      setEditingFlow((prev) =>
        prev
          ? {
              ...prev,
              knowledge: data.knowledge || prev.knowledge,
              knowledgeSyncs: [...(prev.knowledgeSyncs || []), data.sync].slice(-5),
            }
          : prev
      );
      setConnectorMessage(
        `Imported ${data.connector.pages} page(s), ${Number(data.connector.chars || 0).toLocaleString()} chars from ${data.connector.source}` +
          (data.connector.truncated ? ' (truncated at 50k)' : '') +
          (data.connector.warnings?.length ? ` · ${data.connector.warnings.length} warning(s)` : '')
      );
      await reloadFlows();
      flash('Knowledge synced');
    } catch (err) {
      setConnectorError(String((err as Error)?.message || err));
    } finally {
      setConnectorBusy(false);
    }
  };

  const createShareLink = async () => {
    if (!editingFlow || !newLinkName.trim()) return;
    try {
      const res = await fetch(`/api/flows/${encodeURIComponent(editingFlow.id)}/links`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newLinkName.trim(),
          ...(newLinkExpiry ? { ttlHours: Number(newLinkExpiry) } : {}),
          ...(newLinkSigned ? { signed: true } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setNewLinkName('');
      setNewLinkExpiry('');
      setNewLinkSigned(false);
      const linksRes = await fetch(`/api/flows/${encodeURIComponent(editingFlow.id)}/links`);
      const linksData = await linksRes.json();
      setShareLinks(linksData.links || []);
      flash('Link created');
    } catch (err) {
      setSaveError(String((err as Error)?.message || err));
    }
  };

  const createPersonalizedLink = async () => {
    if (!editingFlow) return;
    const payload = Object.fromEntries(Object.entries(personalizeForm).filter(([, v]) => v.trim()));
    if (Object.keys(payload).length === 0) {
      toast.error('Add at least one field: name, company, plan, goal or email.');
      return;
    }
    setPersonalizeBusy(true);
    try {
      const res = await fetch(`/api/flows/${encodeURIComponent(editingFlow.id)}/personalize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setPersonalizeUrl(data.url);
      flash('Personalized link created');
    } catch (err) {
      toast.error(String((err as Error)?.message || err));
    } finally {
      setPersonalizeBusy(false);
    }
  };

  const removeShareLink = async (id: string) => {
    try {
      await fetch(`/api/links/${encodeURIComponent(id)}`, { method: 'DELETE' });
      setShareLinks((prev) => prev.filter((l) => l.id !== id));
      flash('Link removed (the address still works)');
    } catch {
      /* ignore */
    }
  };

  const revokeShareLink = async (link: ShareLink) => {
    if (!window.confirm('Revoke this link? Anyone with the address will lose access immediately.')) return;
    try {
      const res = await fetch(`/api/links/${encodeURIComponent(link.id)}/revoke`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setShareLinks((prev) => prev.map((l) => (l.id === link.id ? { ...l, ...data.link } : l)));
      setCrmLinks((prev) => prev.map((l) => (l.id === link.id ? { ...l, ...data.link } : l)));
      flash('Link revoked — the address stops working now');
    } catch (err) {
      toast.error(String((err as Error)?.message || err));
    }
  };

  const saveCrmWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    setCrmBusy(true);
    setCrmMessage('');
    try {
      const res = await fetch('/api/crm/webhook', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          defaultFlowId: crmForm.defaultFlowId || null,
          autoVideo: crmForm.autoVideo,
          enabled: crmForm.enabled,
          defaultTtlHours: crmForm.defaultTtlHours === '' ? null : Number(crmForm.defaultTtlHours),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setCrmWebhook(data.webhook);
      setCrmForm({
        defaultFlowId: data.webhook?.defaultFlowId || '',
        autoVideo: Boolean(data.webhook?.autoVideo),
        defaultTtlHours: String(data.webhook?.defaultTtlHours ?? 168),
        enabled: data.webhook?.enabled !== false,
      });
      setCrmMessage('CRM webhook settings saved.');
    } catch (err) {
      setCrmMessage(String((err as Error)?.message || err));
    } finally {
      setCrmBusy(false);
    }
  };

  const rotateCrmWebhook = async () => {
    if (!window.confirm('Rotate the CRM webhook secret? The previous secret stops working immediately.')) return;
    setCrmBusy(true);
    setCrmMessage('');
    try {
      const res = await fetch('/api/crm/webhook/rotate', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setCrmSecret(data.secret || '');
      setCrmWebhook(data.webhook);
      setCrmForm({
        defaultFlowId: data.webhook?.defaultFlowId || '',
        autoVideo: Boolean(data.webhook?.autoVideo),
        defaultTtlHours: String(data.webhook?.defaultTtlHours ?? 168),
        enabled: data.webhook?.enabled !== false,
      });
      setCrmMessage('New CRM webhook secret issued. Copy it now — it will not be shown again.');
    } catch (err) {
      setCrmMessage(String((err as Error)?.message || err));
    } finally {
      setCrmBusy(false);
    }
  };

  const renameShareLink = async (link: ShareLink) => {
    const next = window.prompt('New link name', link.name);
    if (!next || !next.trim() || next.trim() === link.name) return;
    try {
      const res = await fetch(`/api/links/${encodeURIComponent(link.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: next.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setShareLinks((prev) => prev.map((l) => (l.id === link.id ? data.link : l)));
      flash('Link renamed');
    } catch (err) {
      toast.error(String((err as Error)?.message || err));
    }
  };

  const revokeOAuthClient = async (clientId: string) => {
    try {
      const res = await fetch(`/api/oauth/tokens/${encodeURIComponent(clientId)}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setOauthTokens((prev) => prev.filter((t) => t.client_id !== clientId));
      flash('Assistant access revoked');
    } catch (err) {
      toast.error(String((err as Error)?.message || err));
    }
  };

  /* ---------- demo actions ---------- */
  const toggleStatus = async (flow: Flow) => {
    const next = flow.status === 'active' ? 'paused' : 'active';
    try {
      const res = await fetch(`/api/flows/${encodeURIComponent(flow.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: next }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await reloadFlows();
      flash(next === 'paused' ? 'Demo paused' : 'Demo active');
    } catch (e) {
      flash(String((e as Error)?.message || e));
    }
  };

  const forkFlow = async (flow: Flow) => {
    try {
      const res = await fetch(`/api/flows/${encodeURIComponent(flow.id)}/fork`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      await reloadFlows();
      flash('Forked as a paused draft');
      if (data.flow?.id) {
        setEditingFlow(data.flow);
        setForm(formFromFlow(data.flow));
        setView('editor');
      }
    } catch (e) {
      flash(String((e as Error)?.message || e));
    }
  };

  const removeFlow = async (flow: Flow) => {
    if (!window.confirm(`Delete demo "${flow.name}"?`)) return;
    try {
      const res = await fetch(`/api/flows/${encodeURIComponent(flow.id)}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await reloadFlows();
      flash('Demo deleted');
    } catch (e) {
      flash(String((e as Error)?.message || e));
    }
  };

  const createKey = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch('/api/keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: keyName.trim() || 'API key', scope: keyScope }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setKeyName('');
      await reloadKeys();
      flash('Key created — copy it now');
    } catch (e) {
      flash(String((e as Error)?.message || e));
    }
  };

  const removeKey = async (key: ApiKey) => {
    if (!window.confirm(`Delete key "${key.name}"?`)) return;
    try {
      await fetch(`/api/keys/${encodeURIComponent(key.id)}`, { method: 'DELETE' });
      await reloadKeys();
      flash('Key deleted');
    } catch {
      /* ignore */
    }
  };

  const generateSuggestions = async () => {
    setSuggestBusy(true);
    setSuggestionMessage('');
    try {
      const res = await fetch('/api/findings/suggestions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setSuggestionMessage(data.updated ? `Generated ${data.updated} suggestion(s).` : data.message || 'No open findings.');
      await reloadFindings();
      flash(data.updated ? 'Suggestions ready' : 'No open findings');
    } catch (err) {
      setSuggestionMessage(String((err as Error)?.message || err));
    } finally {
      setSuggestBusy(false);
    }
  };

  const applySuggestion = async (f: Finding) => {
    try {
      const res = await fetch(`/api/findings/${encodeURIComponent(f.id)}/suggestion/apply`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      await reloadFindings();
      await reloadFlows();
      flash('Suggestion added to demo knowledge');
    } catch (err) {
      setSuggestionMessage(String((err as Error)?.message || err));
    }
  };

  const handleFinding = async (f: Finding, handled: boolean) => {
    try {
      const res = await fetch(`/api/findings/${encodeURIComponent(f.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ handled }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await reloadFindings();
      flash(handled ? 'Marked as resolved' : 'Moved back to open');
    } catch (e) {
      flash(String((e as Error)?.message || e));
    }
  };

  const flowName = (id: string) => flows.find((f) => f.id === id)?.name || id;

  const addDomain = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!domainForm.hostname.trim()) return;
    setDomainBusy('add');
    setDomainMessage('');
    try {
      const res = await fetch('/api/domains', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hostname: domainForm.hostname.trim(),
          ...(domainForm.demoId ? { demoId: domainForm.demoId } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setDomainForm({ hostname: '', demoId: '' });
      setDomainMessage(`Added ${data.domain.hostname}. Add the DNS record, then verify.`);
      await reloadDomains();
      flash('Domain added — add the DNS record and verify');
    } catch (err) {
      setDomainMessage(String((err as Error)?.message || err));
    } finally {
      setDomainBusy('');
    }
  };

  const verifyDomain = async (domain: any) => {
    setDomainBusy(domain.id);
    setDomainMessage('');
    try {
      const res = await fetch(`/api/domains/${encodeURIComponent(domain.id)}/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setDomainMessage(data.ok ? `${domain.hostname} verified — DNS is pointing at Remona.` : `${domain.hostname} not verified yet: ${data.detail}`);
      await reloadDomains();
      flash(data.ok ? 'Domain verified' : 'DNS record not found yet');
    } catch (err) {
      setDomainMessage(String((err as Error)?.message || err));
    } finally {
      setDomainBusy('');
    }
  };

  const removeDomain = async (domain: any) => {
    setDomainBusy(domain.id);
    setDomainMessage('');
    try {
      const res = await fetch(`/api/domains/${encodeURIComponent(domain.id)}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setDomainMessage(`${domain.hostname} removed.`);
      await reloadDomains();
      flash('Domain removed');
    } catch (err) {
      setDomainMessage(String((err as Error)?.message || err));
    } finally {
      setDomainBusy('');
    }
  };

  const saveRetention = async (e: React.FormEvent) => {
    e.preventDefault();
    setRetentionMessage('');
    const raw = retentionDays.trim();
    let value: number | null = null;
    if (raw !== '') {
      const days = Number(raw);
      if (!Number.isFinite(days) || days < 0 || days > 3650) {
        setRetentionMessage('Retention must be between 0 and 3650 days (0 = keep forever).');
        return;
      }
      value = Math.round(days);
    }
    try {
      const res = await fetch('/api/team', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dataRetentionDays: value }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      await reloadTeam();
      setRetentionMessage(value === null ? 'Using the global retention default.' : `Sessions will be kept for ${value} day(s).`);
      flash('Retention policy updated');
    } catch (err) {
      setRetentionMessage(String((err as Error)?.message || err));
    }
  };

  const saveReporting = async (e: React.FormEvent) => {
    e.preventDefault();
    setReportingMessage('');
    setReportingBusy(true);
    try {
      const res = await fetch('/api/reports/schedule', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: reportingForm.enabled,
          frequency: reportingForm.frequency,
          email: reportingForm.email.trim(),
          webhookUrl: reportingForm.webhookUrl.trim(),
          ...(reportingForm.days.trim() ? { days: Number(reportingForm.days) } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      await reloadTeam();
      setReportingMessage(data.reporting?.enabled ? 'Report schedule saved.' : 'Scheduled reports disabled.');
      flash('Report schedule saved');
    } catch (err) {
      setReportingMessage(String((err as Error)?.message || err));
    } finally {
      setReportingBusy(false);
    }
  };

  const sendReportNow = async () => {
    setReportingMessage('');
    setReportingBusy(true);
    try {
      const res = await fetch('/api/reports/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(reportingForm.days.trim() ? { days: Number(reportingForm.days) } : {}),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      const detail = (data.deliveries || []).map((d: any) => `${d.provider}: ${d.ok ? 'ok' : d.detail || 'failed'}`).join(' · ');
      setReportingMessage(data.ok ? `Report sent — ${detail}` : `Report failed — ${detail}`);
      await reloadTeam();
      flash(data.ok ? 'Report sent' : 'Report failed');
    } catch (err) {
      setReportingMessage(String((err as Error)?.message || err));
    } finally {
      setReportingBusy(false);
    }
  };

  const evaluateAbWinner = async () => {
    if (!insightsDemo) return;
    setAbBusy(true);
    setAbMessage('');
    try {
      const res = await fetch(`/api/flows/${encodeURIComponent(insightsDemo)}/ab/evaluate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      if (data.flow) setFlows((prev) => prev.map((flow) => (flow.id === data.flow.id ? data.flow : flow)));
      if (data.evaluation) setInsights((prev: any) => (prev ? { ...prev, ab: data.evaluation } : prev));
      setAbMessage(data.message || data.evaluation?.reason || 'Evaluation complete.');
      flash(data.applied ? `Variant ${data.evaluation?.winner} locked as winner` : 'A/B evaluation updated');
    } catch (err) {
      setAbMessage(String((err as Error)?.message || err));
    } finally {
      setAbBusy(false);
    }
  };

  const resetAbExperiment = async () => {
    if (!insightsDemo) return;
    setAbBusy(true);
    setAbMessage('');
    try {
      const res = await fetch(`/api/flows/${encodeURIComponent(insightsDemo)}/ab/reset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      if (data.flow) setFlows((prev) => prev.map((flow) => (flow.id === data.flow.id ? data.flow : flow)));
      if (data.evaluation) setInsights((prev: any) => (prev ? { ...prev, ab: data.evaluation } : prev));
      setAbMessage(data.message || 'A/B experiment reset.');
      flash('A/B experiment reset');
    } catch (err) {
      setAbMessage(String((err as Error)?.message || err));
    } finally {
      setAbBusy(false);
    }
  };

  const flowsFiltered = React.useMemo(() => {
    const q = libraryQuery.trim().toLowerCase();
    return flows.filter((f) => {
      if (libraryStatus && f.status !== libraryStatus) return false;
      if (libraryMode && f.mode !== libraryMode) return false;
      if (!q) return true;
      return [f.name, f.product, f.goal, f.slug || '', f.id].some((v) => String(v || '').toLowerCase().includes(q));
    });
  }, [flows, libraryQuery, libraryStatus, libraryMode]);

  const healthOverview = React.useMemo(() => {
    const entries = flows.map((flow) => demoHealth[flow.id]).filter(Boolean);
    if (!entries.length) return { count: 0, average: 0, attention: 0 };
    return {
      count: entries.length,
      average: Math.round(entries.reduce((sum, entry) => sum + (entry.health?.score || 0), 0) / entries.length),
      attention: entries.filter((entry) => entry.health?.status !== 'healthy').length,
    };
  }, [flows, demoHealth]);

  const canManageMarketplace = !auth?.enabled || auth?.user?.role === 'owner' || auth?.user?.role === 'admin';

  const templatesFiltered = React.useMemo(() => {
    const q = templateQuery.trim().toLowerCase();
    let list = templates.filter((t: any) => {
      if (templateCategory && String(t.marketplace?.category || 'General') !== templateCategory) return false;
      if (collectionFilter) {
        const activeCollection = collections.find((collection: any) => collection.id === collectionFilter);
        if (activeCollection && !(activeCollection.templateIds || []).includes(t.id)) return false;
      }
      if (!q) return true;
      return [t.name, t.product, t.goal, t.marketplace?.description || '', t.marketplace?.author || '', ...(t.marketplace?.tags || [])]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
    list = [...list];
    if (templateSort === 'popular') {
      list.sort((a: any, b: any) => (b.marketplace?.installs || 0) - (a.marketplace?.installs || 0));
    } else if (templateSort === 'name') {
      list.sort((a: any, b: any) => String(a.name).localeCompare(String(b.name)));
    } else {
      list.sort((a: any, b: any) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')));
    }
    return list;
  }, [templates, templateQuery, templateCategory, templateSort, collectionFilter, collections]);

  const sessionsFiltered = React.useMemo(() => {
    let list = [...sessions];
    if (sessionDemo) list = list.filter((s) => s.flowId === sessionDemo);
    const q = sessionQuery.trim().toLowerCase();
    if (q) {
      list = list.filter((s) =>
        [
          s.id,
          s.visitor?.email || '',
          s.lead?.email || '',
          s.visitor?.name || '',
          s.lead?.name || '',
          s.visitor?.company || '',
          s.source?.utm_source || '',
          s.page || '',
          s.summary || '',
          flowName(s.flowId),
        ].some((v) => String(v || '').toLowerCase().includes(q))
      );
    }
    if (sessionStatus === 'lead') list = list.filter((s) => Boolean(s.visitor?.email || s.lead?.email));
    else if (sessionStatus === 'ready') list = list.filter((s) => Boolean(s.ready));
    else if (sessionStatus === 'completed') list = list.filter((s) => Boolean(s.completed));
    else if (sessionStatus === 'live') list = list.filter((s) => s.status === 'active');
    if (sessionSort === 'longest') list.sort((a, b) => (b.durationSeconds || 0) - (a.durationSeconds || 0));
    else if (sessionSort === 'rating') list.sort((a, b) => (b.rating || 0) - (a.rating || 0));
    else list.sort((a, b) => String(b.startedAt || b.createdAt).localeCompare(String(a.startedAt || a.createdAt)));
    return list;
  }, [sessions, sessionDemo, sessionQuery, sessionStatus, sessionSort]);

  const findingsFiltered = React.useMemo(() => {
    const q = findingQuery.trim().toLowerCase();
    if (!q) return findings;
    return findings.filter((f) =>
      [f.text, f.suggestion || '', flowName(f.demoId), f.kind].some((v) => String(v || '').toLowerCase().includes(q))
    );
  }, [findings, findingQuery]);

  const paletteCommands = React.useMemo(() => {
    const q = paletteQuery.trim().toLowerCase();
    const commands = [
      ...NAV.map((n) => ({
        id: `nav-${n.id}`,
        label: `Go to ${n.label}`,
        hint: 'Navigation',
        run: () => {
          setView(n.id);
          if (n.id === 'library') setEditingFlow(null);
        },
      })),
      {
        id: 'create-url',
        label: 'Create demo from URL',
        hint: 'Action',
        run: () => {
          setView('library');
          setShowWizard(true);
          setEditingFlow(null);
        },
      },
      { id: 'manual-builder', label: 'Manual builder', hint: 'Action', run: () => startManual() },
      ...flows.map((f) => ({
        id: `edit-${f.id}`,
        label: `Edit ${f.name}`,
        hint: `Demo · ${f.status}`,
        run: () => void openEditor(f),
      })),
    ];
    return commands.filter((c) => !q || `${c.label} ${c.hint}`.toLowerCase().includes(q)).slice(0, 12);
  }, [paletteQuery, flows]);

  const closePalette = () => {
    setPaletteOpen(false);
    setPaletteQuery('');
    setPaletteIndex(0);
  };

  const runPaletteCommand = (command: (typeof paletteCommands)[number]) => {
    closePalette();
    command.run();
  };

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen(true);
        setPaletteQuery('');
        setPaletteIndex(0);
      } else if (e.key === 'Escape' && paletteOpen) {
        setPaletteOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [paletteOpen]);

  React.useEffect(() => {
    if (paletteOpen) {
      const timer = window.setTimeout(() => paletteInputRef.current?.focus(), 0);
      return () => window.clearTimeout(timer);
    }
  }, [paletteOpen]);

  React.useEffect(() => {
    setPaletteIndex(0);
  }, [paletteQuery]);

  const exportSessions = async (format: 'csv' | 'json') => {
    const params = new URLSearchParams({ format });
    if (sessionDemo) params.set('demo', sessionDemo);
    if (sessionStatus) params.set('status', sessionStatus);
    if (sessionQuery.trim()) params.set('q', sessionQuery.trim());
    if (sessionSort) params.set('sort', sessionSort);
    try {
      const res = await fetch(`/api/sessions/export?${params.toString()}`);
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      const text = await res.text();
      download(`remona-sessions.${format}`, text, format === 'csv' ? 'text/csv' : 'application/json');
      flash(`Sessions exported as ${format.toUpperCase()}`);
    } catch (err) {
      toast.error(String((err as Error)?.message || err));
    }
  };

  const embedSnippet = (flow: Flow) =>
    `<script src="${origin}/embed.js" data-demo="${flow.slug || flow.token}" data-label="Talk to ${flow.presenter || 'the demo agent'}" async></script>`;
  const embedInlineSnippet = (flow: Flow) =>
    `<div id="demo" style="height:720px"></div>\n<script src="${origin}/embed.js" data-demo="${flow.slug || flow.token}" data-mount="#demo" async></script>`;
  const openEmbed = async (flow: Flow) => {
    setEmbedFlow(flow);
    setShareKit(null);
    try {
      const res = await fetch(`/api/flows/${encodeURIComponent(flow.id)}/share-kit`);
      if (res.ok) setShareKit(await res.json());
    } catch {
      /* fall back to locally computed snippets */
    }
  };
  const shareChannels = shareKit?.channels || {};

  if (!authChecked) {
    return (
      <div className="dash">
        <div className="dash-auth-wrap">
          <div className="dash-card dash-auth-card">
            <div className="dash-brand"><img className="dash-brand-logo" src="/logo.svg" alt="Remona" /></div>
            <div className="dash-empty">Loading…</div>
          </div>
        </div>
      </div>
    );
  }

  if (auth?.enabled && !auth?.authenticated) {
    if (resetToken) {
      return (
        <div className="dash">
          <div className="dash-auth-wrap">
            <form className="dash-card dash-auth-card" onSubmit={confirmPasswordReset}>
              <div className="dash-brand"><img className="dash-brand-logo" src="/logo.svg" alt="Remona" /></div>
              <h1>Choose a new password</h1>
              <p className="dash-sub">Your reset link is valid for a limited time and can be used once.</p>
              <label className="dash-field">
                <span>New password (8+ chars, letters + numbers)</span>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={resetPassword}
                  onChange={(e) => setResetPassword(e.target.value)}
                />
              </label>
              {resetError && <div className="dash-banner err">{resetError}</div>}
              <button type="submit" className="dash-btn primary" disabled={resetBusy}>
                {resetBusy ? 'Please wait…' : 'Save new password'}
              </button>
              <button
                type="button"
                className="dash-inline-link"
                style={{ background: 'none', border: 0, cursor: 'pointer', padding: 0, textAlign: 'left' }}
                onClick={() => {
                  setResetToken('');
                  setResetError('');
                  try {
                    window.history.replaceState({}, '', window.location.pathname);
                  } catch {
                    /* ignore */
                  }
                }}
              >
                Back to sign in
              </button>
            </form>
          </div>
        </div>
      );
    }
    if (resetMode) {
      return (
        <div className="dash">
          <div className="dash-auth-wrap">
            <form className="dash-card dash-auth-card" onSubmit={requestPasswordReset}>
              <div className="dash-brand"><img className="dash-brand-logo" src="/logo.svg" alt="Remona" /></div>
              <h1>Reset password</h1>
              <p className="dash-sub">Enter your account email. If email is configured, we send a one-time reset link.</p>
              <label className="dash-field">
                <span>Email</span>
                <input type="email" required value={resetEmail} onChange={(e) => setResetEmail(e.target.value)} />
              </label>
              {resetError && <div className="dash-banner err">{resetError}</div>}
              {resetMessage && <div className="dash-banner">{resetMessage}</div>}
              <button type="submit" className="dash-btn primary" disabled={resetBusy}>
                {resetBusy ? 'Please wait…' : 'Send reset link'}
              </button>
              <button
                type="button"
                className="dash-inline-link"
                style={{ background: 'none', border: 0, cursor: 'pointer', padding: 0, textAlign: 'left' }}
                onClick={() => {
                  setResetMode(false);
                  setResetError('');
                  setResetMessage('');
                }}
              >
                Back to sign in
              </button>
            </form>
          </div>
        </div>
      );
    }
    const setup = !auth?.hasUsers;
    const joining = Boolean(inviteToken);
    const creating = setup || signupMode;
    return (
      <div className="dash">
        <div className="dash-auth-wrap">
          <form className="dash-card dash-auth-card" onSubmit={submitAuth}>
            <div className="dash-brand"><img className="dash-brand-logo" src="/logo.svg" alt="Remona" /></div>
            <h1>{joining ? 'Join your workspace' : setup ? 'Create the owner account' : creating ? 'Create a new workspace' : 'Sign in'}</h1>
            <p className="dash-sub">
              {joining
                ? 'You were invited to join a Remona workspace. Create an account, or enter the password of your existing account to join.'
                : setup
                  ? 'Team login is required. Create the first owner account to continue.'
                  : creating
                    ? 'New workspace, new team, isolated demos and sessions.'
                    : 'Sign in to your Remona workspace.'}
            </p>
            {(creating || joining) && !joining && (
              <>
                <label className="dash-field">
                  <span>Your name</span>
                  <input value={authForm.name} onChange={(e) => setAuthForm({ ...authForm, name: e.target.value })} />
                </label>
                <label className="dash-field">
                  <span>Team name</span>
                  <input value={authForm.teamName} onChange={(e) => setAuthForm({ ...authForm, teamName: e.target.value })} />
                </label>
              </>
            )}
            {joining && (
              <label className="dash-field">
                <span>Your name</span>
                <input value={authForm.name} onChange={(e) => setAuthForm({ ...authForm, name: e.target.value })} />
              </label>
            )}
            <label className="dash-field">
              <span>Email</span>
              <input type="email" required value={authForm.email} onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })} />
            </label>
            <label className="dash-field">
              <span>Password</span>
              <input
                type="password"
                required
                minLength={8}
                value={authForm.password}
                onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })}
              />
            </label>
            {authError && <div className="dash-banner err">{authError}</div>}
            {auth?.oidc?.enabled && !joining && (
              <a
                className="dash-btn"
                href={`/api/auth/oidc/start?next=${encodeURIComponent(typeof window !== 'undefined' ? window.location.pathname : '/admin')}`}
                style={{ width: '100%', justifyContent: 'center', marginBottom: 10 }}
              >
                {auth.oidc.label || 'Continue with SSO'}
              </a>
            )}
            <button type="submit" className="dash-btn primary" disabled={authBusy}>
              {authBusy ? 'Please wait…' : joining ? 'Join workspace' : creating ? 'Create workspace' : 'Sign in'}
            </button>
            {auth?.hasUsers && auth?.signupEnabled && !joining && (
              <button
                type="button"
                className="dash-inline-link"
                style={{ background: 'none', border: 0, cursor: 'pointer', padding: 0, textAlign: 'left' }}
                onClick={() => {
                  setSignupMode(!signupMode);
                  setAuthError('');
                }}
              >
                {signupMode ? 'Already have an account? Sign in' : 'New workspace? Create one'}
              </button>
            )}
            {auth?.hasUsers && !joining && !signupMode && (
              <button
                type="button"
                className="dash-inline-link"
                style={{ background: 'none', border: 0, cursor: 'pointer', padding: 0, textAlign: 'left' }}
                onClick={() => {
                  setResetMode(true);
                  setResetError('');
                  setResetMessage('');
                }}
              >
                Forgot password?
              </button>
            )}
          </form>
        </div>
      </div>
    );
  }

  const activeConnector = KNOWLEDGE_CONNECTORS.find((c) => c.id === connectorProvider) || KNOWLEDGE_CONNECTORS[0];

  /* ---------- render ---------- */
  return (
    <div className="dash">
      <a className="dash-skip" href="#dash-main">Skip to content</a>
      <aside className="dash-side" aria-label="Dashboard sidebar">
        <div className="dash-brand">
          {teamData?.team?.branding?.logoUrl ? (
            <>
              <img className="dash-brand-logo" src={teamData.team.branding.logoUrl} alt="" />
              <span>{teamData?.team?.branding?.brandName || 'Remona'}</span>
            </>
          ) : teamData?.team?.branding?.brandName && teamData.team.branding.brandName !== 'Remona' ? (
            <>
              <span className="dash-logo-dot" />
              <span>{teamData.team.branding.brandName}</span>
            </>
          ) : (
            <img className="dash-brand-logo" src="/logo.svg" alt="Remona" />
          )}
        </div>
        <div className="dash-org">
          <div className="dash-org-badge">{(teamData?.team?.name || 'O').slice(0, 1).toUpperCase()}</div>
          <div style={{ minWidth: 0, flex: 1 }}>
            {auth?.authenticated && (auth.workspaces?.length || 0) > 1 ? (
              <select
                className="dash-workspace-select"
                aria-label="Workspace"
                value={auth.activeTeamId || teamData?.team?.id || ''}
                onChange={(e) => void switchWorkspace(e.target.value)}
              >
                {(auth.workspaces || []).map((w: any) => (
                  <option key={w.id} value={w.id}>
                    {w.name} · {w.role}
                  </option>
                ))}
              </select>
            ) : (
              <>
                <div className="dash-org-name">{teamData?.team?.name || 'Workspace'}</div>
                {teamData?.team?.portalSlug && (
                  <a className="dash-org-sub" href={`/portal/${teamData.team.portalSlug}`} target="_blank" rel="noreferrer">
                    Client portal ↗
                  </a>
                )}
              </>
            )}
            <div className="dash-org-sub">
              {auth?.authenticated ? `${auth.user?.name || auth.user?.email} · ${auth.user?.role}` : auth?.enabled ? 'Sign in' : 'Self-hosted'}
            </div>
          </div>
        </div>
        <nav className="dash-nav" aria-label="Dashboard sections">
          {NAV.map((n) => {
            const Icon = n.icon;
            return (
              <button
                key={n.id}
                type="button"
                className={`dash-nav-item ${view === n.id ? 'on' : ''}`}
                onClick={() => {
                  setView(n.id);
                  if (n.id === 'library') {
                    setEditingFlow(null);
                  }
                }}
              >
                <span className="dash-nav-icon"><Icon size={17} strokeWidth={view === n.id ? 2.3 : 1.9} /></span>
                {n.label}
              </button>
            );
          })}
        </nav>
        {auth?.authenticated && (
          <button type="button" className="dash-nav-item" onClick={() => void logout()}>
            <span className="dash-nav-icon"><LogOut size={17} strokeWidth={1.9} /></span> Sign out
          </button>
        )}
        <button
          type="button"
          className="dash-palette-trigger"
          onClick={() => {
            setPaletteOpen(true);
            setPaletteQuery('');
            setPaletteIndex(0);
          }}
        >
          <Search size={14} />
          <span>Jump to…</span>
          <kbd>⌘K</kbd>
        </button>
        <button type="button" className="dash-new-btn" onClick={() => setShowWizard(true)}>
          <Plus size={15} strokeWidth={2.4} /> Create a demo
        </button>
        <div className="dash-side-foot">
          <a className="dash-side-link" href="/d/acme-demo" target="_blank" rel="noreferrer">
            <ExternalLink size={13} /> Open default demo
          </a>
          <a className="dash-side-link" href="/showcase" target="_blank" rel="noreferrer">
            <ExternalLink size={13} /> Showcase
          </a>
          <span className="dash-llm-badge">
            <span className={`dash-dot ${health?.llmConfigured ? 'ok' : 'warn'}`} />
            {health?.llmConfigured ? `AI · ${health.model}` : 'Scripted mode'}
          </span>
        </div>
      </aside>

      <main id="dash-main" className="dash-main" tabIndex={-1}>
        <Toaster position="top-center" theme="light" richColors closeButton />
        {paletteOpen && (
          <div
            className="dash-palette-backdrop"
            role="presentation"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) closePalette();
            }}
          >
            <div className="dash-palette" role="dialog" aria-modal="true" aria-label="Command palette">
              <div className="dash-palette-input-wrap">
                <Search size={16} />
                <input
                  ref={paletteInputRef}
                  value={paletteQuery}
                  onChange={(e) => setPaletteQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setPaletteIndex((i) => Math.min(paletteCommands.length - 1, i + 1));
                    } else if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      setPaletteIndex((i) => Math.max(0, i - 1));
                    } else if (e.key === 'Enter') {
                      e.preventDefault();
                      const command = paletteCommands[paletteIndex];
                      if (command) runPaletteCommand(command);
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      closePalette();
                    }
                  }}
                  placeholder="Jump to a page, demo or action…"
                  aria-label="Command palette search"
                />
                <kbd>Esc</kbd>
              </div>
              <ul className="dash-palette-list" role="listbox" aria-label="Commands">
                {paletteCommands.length === 0 ? (
                  <li className="dash-palette-empty">No matching commands</li>
                ) : (
                  paletteCommands.map((command, index) => (
                    <li key={command.id} role="option" aria-selected={index === paletteIndex}>
                      <button
                        type="button"
                        className={`dash-palette-item ${index === paletteIndex ? 'on' : ''}`}
                        onMouseEnter={() => setPaletteIndex(index)}
                        onClick={() => runPaletteCommand(command)}
                      >
                        <span>{command.label}</span>
                        <small>{command.hint}</small>
                      </button>
                    </li>
                  ))
                )}
              </ul>
            </div>
          </div>
        )}
        {error && <div className="dash-banner err">{error}</div>}

        {view === 'library' && (
          <>
            <header className="dash-head">
              <div>
                <h1>Library</h1>
                <p className="dash-sub">Live AI agents that demo and onboard users on your real product. <ShinyText>Built to demo.</ShinyText></p>
              </div>
              <div className="dash-head-actions">
                <button type="button" className="dash-btn ghost" onClick={() => setShowWizard((v) => !v)}>
                  {showWizard ? 'Hide creator' : '+ Create from URL'}
                </button>
                <button type="button" className="dash-btn" onClick={startManual}>
                  Manual builder
                </button>
              </div>
            </header>

            {flows.length > 0 && healthOverview.count > 0 && (
              <section className={`demo-health-strip ${healthOverview.attention ? 'attention' : 'healthy'}`} aria-label="Demo health overview">
                <div>
                  <strong>Demo health · {healthOverview.average}/100</strong>
                  <span className="dash-muted small">
                    {healthOverview.count} demo{healthOverview.count === 1 ? '' : 's'} checked
                    {healthOverview.attention ? ` · ${healthOverview.attention} need attention` : ' · all healthy'}
                  </span>
                </div>
                <button type="button" className="dash-btn sm" onClick={() => void reloadDemoHealth()}>
                  Refresh health
                </button>
              </section>
            )}

            {templates.length > 0 && (
              <section className="dash-templates" aria-labelledby="dash-templates-title">
                <div className="dash-section-head">
                  <div>
                    <h3 id="dash-templates-title">Template marketplace</h3>
                    <p className="dash-muted small">
                      Install a public demo as a private fork — a paused, unlisted draft with its own lineage. Change the copy, screens and links for your product.
                    </p>
                  </div>
                  <span className="dash-badge subtle">{templatesFiltered.length} of {templates.length} templates</span>
                </div>
                {collections.length > 0 && (
                  <div className="dash-collections" aria-label="Featured collections">
                    {collections.map((collection: any) => (
                      <button
                        key={collection.id}
                        type="button"
                        className={`dash-collection-chip ${collectionFilter === collection.id ? 'active' : ''}`}
                        onClick={() => setCollectionFilter(collectionFilter === collection.id ? '' : collection.id)}
                        title={collection.description || collection.name}
                      >
                        {collection.featured && <span aria-hidden="true">★</span>} {collection.name}
                        <span className="dash-collection-count">{(collection.templates || []).length}</span>
                      </button>
                    ))}
                    {collectionFilter && (
                      <button type="button" className="dash-btn sm ghost" onClick={() => setCollectionFilter('')}>
                        All templates
                      </button>
                    )}
                  </div>
                )}
                <div className="template-filters">
                  <label className="dash-field inline">
                    <span>Search templates</span>
                    <input
                      type="search"
                      value={templateQuery}
                      onChange={(e) => setTemplateQuery(e.target.value)}
                      placeholder="Name, tag, author…"
                      aria-label="Search templates"
                    />
                  </label>
                  <label className="dash-field inline">
                    <span>Category</span>
                    <select value={templateCategory} onChange={(e) => setTemplateCategory(e.target.value)}>
                      <option value="">All categories</option>
                      {templateCategories.map((cat) => (
                        <option key={cat.name} value={cat.name}>
                          {cat.name} ({cat.count})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="dash-field inline">
                    <span>Sort</span>
                    <select value={templateSort} onChange={(e) => setTemplateSort(e.target.value)}>
                      <option value="popular">Most installed</option>
                      <option value="newest">Newest</option>
                      <option value="name">A–Z</option>
                    </select>
                  </label>
                  {(templateQuery || templateCategory || collectionFilter) && (
                    <button
                      type="button"
                      className="dash-btn sm ghost"
                      onClick={() => {
                        setTemplateQuery('');
                        setTemplateCategory('');
                        setCollectionFilter('');
                      }}
                    >
                      Clear
                    </button>
                  )}
                </div>
                {templatesFiltered.length === 0 ? (
                  <div className="dash-empty">No templates match these filters.</div>
                ) : (
                  <div className="dash-template-grid">
                    {templatesFiltered.map((t: any) => (
                      <article className="dash-template-card" key={t.slug}>
                        <a
                          className="dash-template-shot"
                          href={`/d/${encodeURIComponent(t.slug)}`}
                          target="_blank"
                          rel="noreferrer"
                          aria-label={`Open ${t.name} template demo`}
                        >
                          {t.preview_image ? (
                            <img
                              src={t.preview_image}
                              alt=""
                              loading="lazy"
                              onError={(e) => {
                                e.currentTarget.style.display = 'none';
                              }}
                            />
                          ) : (
                            <LayoutGrid size={26} />
                          )}
                          <span>{t.mode === 'mapped' ? 'Mapped' : 'Live'}</span>
                        </a>
                        <div className="dash-template-body">
                          <div className="template-card-top">
                            <span className="template-card-category">{t.marketplace?.category || 'General'}</span>
                            {t.marketplace?.featured && <span className="template-card-featured">Featured</span>}
                            {(t.rating?.count || 0) > 0 && (
                              <span className="template-rating" title={`${t.rating.count} review${t.rating.count === 1 ? '' : 's'}`}>
                                ★ {Number(t.rating.average).toFixed(1)} ({t.rating.count})
                              </span>
                            )}
                          </div>
                          <strong>{t.name}</strong>
                          <p>{t.marketplace?.description || t.goal || t.product || 'A guided product tour with a voice agent.'}</p>
                          {(t.marketplace?.tags || []).length > 0 && (
                            <div className="template-tags">
                              {(t.marketplace?.tags || []).map((tag: string) => (
                                <span key={tag}>{tag}</span>
                              ))}
                            </div>
                          )}
                          <div className="dash-template-meta">
                            {t.author?.verified && <span className="template-verified">✓ Verified author</span>}{' '}
                            {t.author?.displayName || t.marketplace?.author || t.product || t.name} · {String(t.language || 'en').toUpperCase()}
                            {' · '}
                            {t.marketplace?.installs || 0} install{(t.marketplace?.installs || 0) === 1 ? '' : 's'}
                          </div>
                          <div className="template-card-actions">
                            <button
                              type="button"
                              className="dash-btn sm primary"
                              onClick={() => void startFromTemplate(t)}
                              disabled={templateBusy === t.slug}
                            >
                              {templateBusy === t.slug ? 'Preparing…' : 'Install private fork'}
                            </button>
                            <button type="button" className="dash-btn sm ghost" onClick={() => void openReviews(t)}>
                              Reviews ({(t.rating?.count || 0)})
                            </button>
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
                {canManageMarketplace && (
                  <details className="dash-collection-admin">
                    <summary>Manage featured collections</summary>
                    <form className="dash-form" onSubmit={createCollection}>
                      <div className="dash-grid2">
                        <label className="dash-field">
                          <span>Collection name</span>
                          <input
                            value={collectionForm.name}
                            onChange={(e) => setCollectionForm({ ...collectionForm, name: e.target.value })}
                            placeholder="e.g. Sales outreach starter pack"
                          />
                        </label>
                        <label className="dash-field">
                          <span>Short description</span>
                          <input
                            value={collectionForm.description}
                            onChange={(e) => setCollectionForm({ ...collectionForm, description: e.target.value })}
                            placeholder="What this collection is for"
                          />
                        </label>
                      </div>
                      <label className="dash-field">
                        <span>Templates (select one or more)</span>
                        <select
                          multiple
                          rows={Math.min(6, Math.max(2, templates.length))}
                          value={collectionForm.templateIds}
                          onChange={(e) => setCollectionForm({ ...collectionForm, templateIds: Array.from(e.target.selectedOptions).map((option) => option.value) })}
                        >
                          {templates.map((template: any) => (
                            <option key={template.id} value={template.id}>
                              {template.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="dash-field checkbox">
                        <input
                          type="checkbox"
                          checked={collectionForm.featured}
                          onChange={(e) => setCollectionForm({ ...collectionForm, featured: e.target.checked })}
                        />
                        <span>Feature this collection at the top of the marketplace and gallery</span>
                      </label>
                      <div className="dash-rec-actions">
                        <button type="submit" className="dash-btn primary sm" disabled={collectionBusy || !collectionForm.name.trim() || collectionForm.templateIds.length === 0}>
                          {collectionBusy ? 'Saving…' : 'Create collection'}
                        </button>
                      </div>
                      {collectionMessage && <div className="dash-muted small">{collectionMessage}</div>}
                    </form>
                    {collections.length > 0 && (
                      <ul className="collection-admin-list">
                        {collections.map((collection: any) => (
                          <li key={collection.id}>
                            <div>
                              <strong>{collection.name}</strong>
                              {collection.featured && <span className="template-card-featured"> Featured</span>}
                              <span className="dash-muted small"> · {(collection.templates || []).length} templates</span>
                            </div>
                            <div className="dash-rec-actions">
                              <button type="button" className="dash-btn sm" onClick={() => void updateCollectionFeatured(collection)}>
                                {collection.featured ? 'Unfeature' : 'Feature'}
                              </button>
                              <button type="button" className="dash-btn sm danger" onClick={() => void deleteCollection(collection)}>
                                Delete
                              </button>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </details>
                )}
              </section>
            )}

            {canManageMarketplace && privateCatalog.length > 0 && (
              <section className="dash-templates" aria-labelledby="dash-private-catalog-title">
                <div className="dash-section-head">
                  <div>
                    <h3 id="dash-private-catalog-title">Team catalog</h3>
                    <p className="dash-muted small">
                      Private demos marked “List in private team catalog”. Only workspace admins see this catalog; install creates a private fork you can edit.
                    </p>
                  </div>
                  <span className="dash-badge subtle">{privateCatalog.length} private</span>
                </div>
                <div className="dash-template-grid">
                  {privateCatalog.map((template: any) => (
                    <article className="dash-template-card" key={template.id}>
                      <div className="dash-template-body">
                        <div className="template-card-top">
                          <span className="template-card-category">Team catalog</span>
                          <span className="template-card-featured">Private</span>
                        </div>
                        <strong>{template.name}</strong>
                        <p>{template.marketplace?.description || template.goal || template.product || 'A private workspace demo.'}</p>
                        <div className="dash-template-meta">
                          {template.author?.displayName || template.marketplace?.author || template.product || template.name} · {String(template.language || 'en').toUpperCase()}
                        </div>
                        <div className="template-card-actions">
                          <button
                            type="button"
                            className="dash-btn sm primary"
                            onClick={() => void installPrivateCatalogDemo(template)}
                            disabled={privateBusy === template.id}
                          >
                            {privateBusy === template.id ? 'Preparing…' : 'Install private fork'}
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            )}

            {showWizard && (
              <section className="dash-card dash-wizard">
                <div className="dash-wizard-head">
                  <div>
                    <h2>Create a demo from a URL</h2>
                    <p className="dash-sub">
                      Paste your product URL. The agent opens it in a real browser, reads the pages and builds a demo.
                      {health?.llmConfigured === false && ' Without an LLM key you get a basic walkthrough.'}
                    </p>
                  </div>
                  <span className="dash-badge subtle">{health?.llmConfigured ? 'AI mode' : 'Basic mode'}</span>
                </div>
                <ol className="dash-wizard-steps" aria-label="Demo creation steps">
                  <li><b>1</b> Paste your product URL</li>
                  <li><b>2</b> Set the goal and notes</li>
                  <li><b>3</b> Preview, publish and share</li>
                </ol>
                <form className="dash-wizard-form" onSubmit={generate}>
                  <label className="dash-field wide">
                    <span>Product URL</span>
                    <input
                      required
                      type="url"
                      value={genUrl}
                      onChange={(e) => setGenUrl(e.target.value)}
                      placeholder="https://app.yourcompany.com"
                    />
                  </label>
                  <label className="dash-field">
                    <span>Goal (optional)</span>
                    <input
                      value={genGoal}
                      onChange={(e) => setGenGoal(e.target.value)}
                      placeholder="e.g. Show creating a booking and guest check-in"
                    />
                  </label>
                  <label className="dash-field wide">
                    <span>Notes / docs (optional)</span>
                    <input
                      value={genNotes}
                      onChange={(e) => setGenNotes(e.target.value)}
                      placeholder="Test account, docs links, what the agent may claim…"
                    />
                  </label>
                  <div className="dash-wizard-actions">
                    <button type="submit" className="dash-btn primary" disabled={generating}>
                      {generating ? 'Building demo…' : 'Build demo'}
                    </button>
                    <label className="dash-field checkbox inline" style={{ margin: 0 }}>
                      <input
                        type="checkbox"
                        checked={genMode === 'mapped'}
                        onChange={(e) => setGenMode(e.target.checked ? 'mapped' : 'live')}
                      />
                      <span>Mapped: record screens (does not open the live product during calls)</span>
                    </label>
                    {genError && <span className="dash-error-inline">{genError}</span>}
                  </div>
                </form>
              </section>
            )}

            {flows.length > 0 && (
              <div className="dash-filters">
                <label className="dash-field inline">
                  <span>Search demos</span>
                  <input
                    type="search"
                    value={libraryQuery}
                    onChange={(e) => setLibraryQuery(e.target.value)}
                    placeholder="Name, product, slug…"
                    aria-label="Search demos"
                  />
                </label>
                <label className="dash-field inline">
                  <span>Status</span>
                  <select value={libraryStatus} onChange={(e) => setLibraryStatus(e.target.value)}>
                    <option value="">All statuses</option>
                    <option value="active">Active</option>
                    <option value="paused">Paused</option>
                    <option value="archived">Archived</option>
                  </select>
                </label>
                <label className="dash-field inline">
                  <span>Mode</span>
                  <select value={libraryMode} onChange={(e) => setLibraryMode(e.target.value)}>
                    <option value="">All modes</option>
                    <option value="live">Live</option>
                    <option value="mapped">Mapped</option>
                  </select>
                </label>
                {(libraryQuery || libraryStatus || libraryMode) && (
                  <button
                    type="button"
                    className="dash-btn sm ghost"
                    onClick={() => {
                      setLibraryQuery('');
                      setLibraryStatus('');
                      setLibraryMode('');
                    }}
                  >
                    Clear filters
                  </button>
                )}
                <span className="dash-muted small">
                  {flowsFiltered.length} of {flows.length} demo{flows.length === 1 ? '' : 's'}
                </span>
              </div>
            )}

            {loading ? (
              <div className="dash-empty">Loading…</div>
            ) : flows.length === 0 ? (
              <div className="dash-empty">No demos yet. Start from a template or build the first one from your product URL above.</div>
            ) : flowsFiltered.length === 0 ? (
              <div className="dash-empty">
                No demos match these filters.{' '}
                <button
                  type="button"
                  className="dash-inline-link"
                  onClick={() => {
                    setLibraryQuery('');
                    setLibraryStatus('');
                    setLibraryMode('');
                  }}
                >
                  Clear filters
                </button>
              </div>
            ) : (
              <div className="demo-grid">
                {flowsFiltered.map((flow) => {
                  const count = sessions.filter((s) => s.flowId === flow.id).length;
                  const link = `${origin}/d/${flow.slug || flow.token}`;
                  return (
                    <article className="demo-card" key={flow.id}>
                      {flow.status === 'active' && <BorderBeam duration={9} />}
                      <div className={`demo-preview mode-${flow.mode} status-${flow.status}`}>
                        <div className="demo-preview-top">
                          <span className="dash-badge light">{flow.mode === 'mapped' ? '● Mapped' : '● Live'}</span>
                          <span className={`dash-status ${flow.status}`}>{flow.status}</span>
                        </div>
                        <div className="demo-preview-mini">
                          <div className="demo-preview-bar" />
                          <div className="demo-preview-title">{flow.product || flow.name}</div>
                          <div className="demo-preview-sub">{flow.name}</div>
                        </div>
                        <div className="demo-preview-glare" />
                      </div>
                      <div className="demo-card-body">
                        <div className="demo-card-title">
                          {flow.name}
                          {flow.listed && <span className="dash-badge subtle" style={{ marginLeft: 8 }}>Gallery</span>}
                          {flow.forkedFrom && (
                            <span className="dash-badge subtle" style={{ marginLeft: 8 }} title={`Private fork of ${flow.forkedFrom.name}`}>
                              Private fork
                            </span>
                          )}
                        </div>
                        <div className="demo-card-sub">{flow.goal}</div>
                        <div className="demo-card-meta">
                          <span>{count} session{count === 1 ? '' : 's'}</span>
                          <span>·</span>
                          <span>{flow.language.toUpperCase()}</span>
                          <span>·</span>
                          <span>{flow.maxMinutes} min</span>
                        </div>
                        <div className="demo-card-health-row">
                          {demoHealth[flow.id] ? (
                            <span
                              className={`demo-health-badge status-${demoHealth[flow.id].health.status}`}
                              title={`${demoHealth[flow.id].health.label} · ${demoHealth[flow.id].summary.pass} pass, ${demoHealth[flow.id].summary.warn} warn, ${demoHealth[flow.id].summary.fail} fail`}
                            >
                              <b>{demoHealth[flow.id].health.score}</b> / 100 · {demoHealth[flow.id].health.grade} · {demoHealth[flow.id].health.label}
                            </span>
                          ) : (
                            <span className="dash-muted small">Health not checked</span>
                          )}
                          <button type="button" className="dash-btn sm" onClick={() => openDemoHealth(flow)}>
                            Health &amp; fixes
                          </button>
                        </div>
                        <div className="demo-card-actions">
                          <a className="dash-btn primary sm" href={`/d/${encodeURIComponent(flow.slug || flow.token)}?team=1`} target="_blank" rel="noreferrer">
                            Open
                          </a>
                          <button type="button" className="dash-btn sm" onClick={() => copy(link, 'Link copied')}>
                            {copied === link ? 'Copied!' : 'Copy link'}
                          </button>
                          <button type="button" className="dash-btn sm" onClick={() => void openEmbed(flow)}>
                            Embed
                          </button>
                          <button type="button" className="dash-btn sm" onClick={() => void openEditor(flow)}>
                            Edit
                          </button>
                          <button type="button" className="dash-btn sm" onClick={() => void forkFlow(flow)}>
                            Fork
                          </button>
                          <button type="button" className="dash-btn sm" onClick={() => void toggleStatus(flow)}>
                            {flow.status === 'active' ? 'Pause' : 'Activate'}
                          </button>
                          <button type="button" className="dash-btn sm danger" onClick={() => void removeFlow(flow)}>
                            Delete
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </>
        )}

        {view === 'editor' && (
          <>
            <header className="dash-head">
              <div>
                <h1>{editingFlow ? 'Edit demo' : 'New demo'}</h1>
                <p className="dash-sub">
                  {editingFlow ? (
                    <>
                      <code>{editingFlow.id}</code> · token <code>{editingFlow.token}</code> ·{' '}
                      <a className="dash-inline-link" href={`/d/${editingFlow.slug || editingFlow.token}`} target="_blank" rel="noreferrer">
                        open demo ↗
                      </a>
                    </>
                  ) : (
                    'Configure the demo manually.'
                  )}
                </p>
              </div>
              <div className="dash-head-actions">
                <button type="button" className="dash-btn ghost" onClick={() => setView('library')}>
                  ← Back
                </button>
                <button
                  type="button"
                  className="dash-btn ghost"
                  onClick={undoEditor}
                  disabled={!undoCount}
                  title="Undo (Ctrl/Cmd+Z)"
                >
                  Undo
                </button>
                <button
                  type="button"
                  className="dash-btn ghost"
                  onClick={redoEditor}
                  disabled={!redoCount}
                  title="Redo (Ctrl/Cmd+Shift+Z)"
                >
                  Redo
                </button>
                <button
                  type="button"
                  className="dash-btn ghost"
                  onClick={() => setEditorPreview((v) => !v)}
                  aria-pressed={editorPreview}
                >
                  {editorPreview ? 'Hide preview' : 'Show preview'}
                </button>
                <button type="submit" form="demo-editor-form" className="dash-btn primary" disabled={saving}>
                  {saving ? 'Saving…' : 'Save demo'}
                </button>
              </div>
            </header>

            <div className="dash-editor-status" aria-live="polite">
              <span className={`dash-editor-save ${autosaveStatus}`}>
                {editingFlow
                  ? autosaveStatus === 'saving'
                    ? 'Saving…'
                    : autosaveStatus === 'dirty'
                      ? 'Unsaved changes — autosaving shortly'
                      : autosaveStatus === 'error'
                        ? 'Autosave failed — use Save demo'
                        : autosaveStatus === 'saved'
                          ? `Autosaved ${autosaveAt}`
                          : 'All changes saved'
                  : 'New demo — save once to enable autosave'}
              </span>
              <span className="dash-editor-shortcuts">⌘/Ctrl+Z undo · ⇧⌘/Ctrl+Z redo · ⌘/Ctrl+S save</span>
            </div>

            {saveError && <div className="dash-banner err">{saveError}</div>}

            <Tabs.Root
              value={editorTab}
              onValueChange={(value) => setEditorTab(value as typeof editorTab)}
            >
              <Tabs.List className="dash-editor-tabs">
                <Tabs.Indicator className="dash-tabs-pill" />
                {(
                  [
                    ['basics', 'Basics'],
                    ['knowledge', 'Knowledge'],
                    ['flow', 'Flow & script'],
                    ['sandbox', 'Live sandbox'],
                    ['screens', 'Screens & hotspots'],
                    ['video', 'Video / ad'],
                    ['links', 'Links & share'],
                    ['localizations', 'Localization'],
                  ] as const
                ).map(([id, label]) => (
                  <Tabs.Tab key={id} value={id} className="dash-tab">
                    {label}
                  </Tabs.Tab>
                ))}
              </Tabs.List>
              <Tabs.Panel value={editorTab} className="dash-tab-panel">
            <div className={`dash-editor-layout ${editorPreview ? 'with-preview' : ''}`}>
            <form id="demo-editor-form" className="dash-card dash-editor" onSubmit={saveEditor}>
              {editorTab === 'basics' && (
                <>
                  <div className="dash-grid2">
                    <label className="dash-field">
                      <span>Name</span>
                      <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                    </label>
                    <label className="dash-field">
                      <span>Product</span>
                      <input
                        value={form.product}
                        onChange={(e) => setForm({ ...form, product: e.target.value })}
                        placeholder="Acme Invoicing, an invoicing app for small teams"
                      />
                    </label>
                  </div>
                  <label className="dash-field">
                    <span>Audience</span>
                    <input
                      value={form.audience}
                      onChange={(e) => setForm({ ...form, audience: e.target.value })}
                      placeholder="Who the visitors are and what they care about"
                    />
                  </label>
                  <label className="dash-field">
                    <span>Goal</span>
                    <textarea rows={2} value={form.goal} onChange={(e) => setForm({ ...form, goal: e.target.value })} />
                  </label>
                  <div className="dash-grid2">
                    <label className="dash-field">
                      <span>Headline (start card)</span>
                      <input value={form.headline} onChange={(e) => setForm({ ...form, headline: e.target.value })} />
                    </label>
                    <label className="dash-field">
                      <span>Presenter name</span>
                      <input value={form.presenter} onChange={(e) => setForm({ ...form, presenter: e.target.value })} />
                    </label>
                  </div>
                  <label className="dash-field">
                    <span>Opening line (what the agent says first)</span>
                    <textarea rows={2} value={form.opening} onChange={(e) => setForm({ ...form, opening: e.target.value })} />
                  </label>
                  <div className="dash-grid3">
                    <label className="dash-field">
                      <span>Product URL (Live)</span>
                      <input
                        type="url"
                        value={form.targetUrl}
                        onChange={(e) => setForm({ ...form, targetUrl: e.target.value })}
                        placeholder="https://app.yourproduct.com"
                      />
                    </label>
                    <label className="dash-field">
                      <span>Readable link slug</span>
                      <input value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} placeholder="arriva" />
                    </label>
                    <label className="dash-field">
                      <span>Status</span>
                      <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                        <option value="active">active</option>
                        <option value="paused">paused</option>
                        <option value="archived">archived</option>
                      </select>
                    </label>
                  </div>
                  <label className="dash-field checkbox">
                    <input
                      type="checkbox"
                      checked={form.listed}
                      onChange={(e) => setForm({ ...form, listed: e.target.checked })}
                    />
                    <span>List this demo in the public gallery so anyone can try it and fork it as a template</span>
                  </label>
                  <div className="dash-inline-panel">
                    <div className="dash-inline-title">Marketplace template details</div>
                    <p className="dash-muted small">
                      Optional metadata shown in the template marketplace and public gallery. Forks are private, unlisted drafts and do not inherit this listing.
                    </p>
                    {editingFlow?.forkedFrom && (
                      <div className="dash-muted small">
                        Private fork of <strong>{editingFlow.forkedFrom.name}</strong>
                        {editingFlow.forkedFrom.slug ? ` (${editingFlow.forkedFrom.slug})` : ''} · created {fmtDate(editingFlow.forkedFrom.at)}
                      </div>
                    )}
                    <div className="dash-grid2">
                      <label className="dash-field">
                        <span>Category</span>
                        <input
                          value={form.marketplaceCategory}
                          onChange={(e) => setForm({ ...form, marketplaceCategory: e.target.value })}
                          placeholder="e.g. Sales, Onboarding, Support"
                        />
                      </label>
                      <label className="dash-field">
                        <span>Author / team</span>
                        <input
                          value={form.marketplaceAuthor}
                          onChange={(e) => setForm({ ...form, marketplaceAuthor: e.target.value })}
                          placeholder="e.g. Acme RevOps"
                        />
                      </label>
                    </div>
                    <label className="dash-field">
                      <span>Tags (comma separated)</span>
                      <input
                        value={form.marketplaceTags}
                        onChange={(e) => setForm({ ...form, marketplaceTags: e.target.value })}
                        placeholder="invoicing, fintech, crm"
                      />
                    </label>
                    <label className="dash-field">
                      <span>Marketplace description</span>
                      <textarea
                        rows={2}
                        value={form.marketplaceDescription}
                        onChange={(e) => setForm({ ...form, marketplaceDescription: e.target.value })}
                        placeholder="What this template demonstrates and who it is for"
                      />
                    </label>
                    <label className="dash-field checkbox">
                      <input
                        type="checkbox"
                        checked={form.marketplaceFeatured}
                        onChange={(e) => setForm({ ...form, marketplaceFeatured: e.target.checked })}
                      />
                      <span>Mark as featured in the template marketplace</span>
                    </label>
                    <label className="dash-field checkbox">
                      <input
                        type="checkbox"
                        checked={form.marketplaceTeamCatalog}
                        onChange={(e) => setForm({ ...form, marketplaceTeamCatalog: e.target.checked })}
                      />
                      <span>List in this workspace's private team catalog (visible only to workspace admins)</span>
                    </label>
                    {editingFlow?.marketplace?.installs !== undefined && (
                      <div className="dash-muted small">Installs: {editingFlow.marketplace.installs}</div>
                    )}
                  </div>
                  <div className="dash-grid4">
                    <label className="dash-field">
                      <span>Mode</span>
                      <select value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value })}>
                        <option value="live">live</option>
                        <option value="mapped">mapped</option>
                      </select>
                    </label>
                    <label className="dash-field">
                      <span>Language</span>
                      <select value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value })}>
                        {LANGUAGES.map((l) => (
                          <option key={l} value={l}>
                            {l}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="dash-field">
                      <span>Max minutes</span>
                      <input
                        type="number"
                        min={1}
                        max={20}
                        value={form.maxMinutes}
                        onChange={(e) => setForm({ ...form, maxMinutes: e.target.value })}
                      />
                    </label>
                    <label className="dash-field">
                      <span>Max sessions / day</span>
                      <input
                        type="number"
                        min={1}
                        max={500}
                        value={form.maxSessionsPerDay}
                        onChange={(e) => setForm({ ...form, maxSessionsPerDay: e.target.value })}
                      />
                    </label>
                  </div>
                  <div className="dash-grid2">
                    <label className="dash-field">
                      <span>Agent brain (LLM vs scripted)</span>
                      <select value={form.agentMode} onChange={(e) => setForm({ ...form, agentMode: e.target.value })}>
                        <option value="auto">auto — LLM if configured, otherwise scripted steps</option>
                        <option value="llm">llm — LLM drives browser actions</option>
                        <option value="scripted">scripted — steps only, offline answers</option>
                        <option value="hybrid">hybrid — scripted steps + LLM answers only (no LLM clicks)</option>
                      </select>
                    </label>
                    <div className="dash-hint" style={{ alignSelf: 'end' }}>
                      Hybrid keeps clicks deterministic while the LLM answers visitor questions from knowledge and the current screen.
                    </div>
                  </div>
                  <label className="dash-field">
                    <span>Voice profile (optional)</span>
                    <select
                      value={form.voiceProfileId}
                      onChange={(e) => setForm({ ...form, voiceProfileId: e.target.value })}
                    >
                      <option value="">System default voice (Kokoro English / Piper Serbian)</option>
                      {voiceProfiles.map((p: any) => (
                        <option key={p.id} value={p.id}>
                          {p.name} · {p.engine} · {p.language}
                        </option>
                      ))}
                    </select>
                  </label>
                  {brandVoices.length > 0 && (
                    <label className="dash-field">
                      <span>Brand voice preset (optional)</span>
                      <select
                        value=""
                        onChange={(e) => {
                          const voice = brandVoices.find((item: any) => item.id === e.target.value);
                          if (!voice) return;
                          const base = (value: string) => String(value || '').toLowerCase().split(/[-_]/)[0];
                          const wanted = base(form.language);
                          const variant = (voice.variants || []).find((item: any) => base(item.language) === wanted);
                          const primary = wanted === base(voice.language);
                          setForm({
                            ...form,
                            language: variant?.language || (primary ? voice.language : form.language),
                            voiceProfileId: variant ? variant.voiceProfileId || '' : primary ? voice.voiceProfileId || '' : '',
                            pronunciationsText: (voice.pronunciations || [])
                              .map((p: any) => `${p.from} = ${p.to}`)
                              .join('\n'),
                          });
                        }}
                      >
                        <option value="">Apply preset voice, language &amp; pronunciations…</option>
                        {brandVoices.map((voice: any) => (
                          <option key={voice.id} value={voice.id}>
                            {voice.name} · {voice.language}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <div className="dash-grid2">
                    <label className="dash-field">
                      <span>Pronunciation dictionary (one per line: written = spoken)</span>
                      <textarea
                        rows={3}
                        value={form.pronunciationsText}
                        onChange={(e) => setForm({ ...form, pronunciationsText: e.target.value })}
                        placeholder={'Remona = Remona\nROI = return on investment\nKolmex = Kolmeks'}
                      />
                    </label>
                    <label className="dash-field">
                      <span>Whisper hotwords (one per line or comma-separated)</span>
                      <textarea
                        rows={3}
                        value={form.sttHotwordsText}
                        onChange={(e) => setForm({ ...form, sttHotwordsText: e.target.value })}
                        placeholder={'Remona\nKolmex\nArriva'}
                      />
                    </label>
                  </div>
                  <div className="dash-hint">
                    Pronunciation entries change only the spoken audio (transcript/display keeps the original text). Hotwords are sent as the
                    Whisper initial prompt so names and product terms are recognised more reliably.
                  </div>
                  <div className="dash-grid2">
                    <label className="dash-field">
                      <span>Brand color (videos & highlights)</span>
                      <input
                        value={form.brandColor}
                        onChange={(e) => setForm({ ...form, brandColor: e.target.value })}
                        placeholder="#ff9a3c"
                      />
                    </label>
                    <label className="dash-field">
                      <span>Brand accent</span>
                      <input
                        value={form.brandAccent}
                        onChange={(e) => setForm({ ...form, brandAccent: e.target.value })}
                        placeholder="#6366f1"
                      />
                    </label>
                  </div>
                  <div className="dash-grid2">
                    <label className="dash-field">
                      <span>Brand tagline / footer text</span>
                      <input
                        value={form.brandTagline}
                        onChange={(e) => setForm({ ...form, brandTagline: e.target.value })}
                        placeholder="Invoicing for small teams"
                      />
                    </label>
                    <label className="dash-field">
                      <span>Brand logo URL or /images/ path (optional)</span>
                      <input
                        value={form.brandLogo}
                        onChange={(e) => setForm({ ...form, brandLogo: e.target.value })}
                        placeholder="https://... or /images/logo.png"
                      />
                    </label>
                  </div>
                  <label className="dash-field">
                    <span>Video template</span>
                    <select
                      value={form.videoTemplate}
                      onChange={(e) => setForm({ ...form, videoTemplate: e.target.value })}
                    >
                      <option value="clean">clean — dark gradient</option>
                      <option value="bold">bold — stronger brand colors</option>
                      <option value="minimal">minimal — light background</option>
                    </select>
                  </label>
                  <label className="dash-field">
                    <span>Video background music</span>
                    <select
                      value={form.videoMusic}
                      onChange={(e) => setForm({ ...form, videoMusic: e.target.value })}
                    >
                      <option value="none">none</option>
                      <option value="soft">soft — gentle ambient chord</option>
                      <option value="upbeat">upbeat — brighter pulse</option>
                    </select>
                  </label>
                  <div className="dash-grid3">
                    <label className="dash-field">
                      <span>Theme</span>
                      <select value={form.theme} onChange={(e) => setForm({ ...form, theme: e.target.value })}>
                        <option value="dark">dark</option>
                        <option value="light">light</option>
                      </select>
                    </label>
                    <label className="dash-field checkbox">
                      <input
                        type="checkbox"
                        checked={form.askEmail}
                        onChange={(e) => setForm({ ...form, askEmail: e.target.checked })}
                      />
                      <span>Ask for work email before the call starts</span>
                    </label>
                    <label className="dash-field checkbox">
                      <input
                        type="checkbox"
                        checked={form.preload}
                        onChange={(e) => setForm({ ...form, preload: e.target.checked })}
                      />
                      <span>Preload the product as soon as the page opens</span>
                    </label>
                  </div>
                  <div className="dash-grid2">
                    <label className="dash-field">
                      <span>CTA label (shown at the end)</span>
                      <input value={form.ctaLabel} onChange={(e) => setForm({ ...form, ctaLabel: e.target.value })} placeholder="Book a call" />
                    </label>
                    <label className="dash-field">
                      <span>CTA URL</span>
                      <input value={form.ctaUrl} onChange={(e) => setForm({ ...form, ctaUrl: e.target.value })} placeholder="https://cal.com/you/demo" />
                    </label>
                  </div>
                  <div className="dash-inline-panel">
                    <div className="dash-inline-title">A/B experiment (variant B overrides the opening and CTA)</div>
                    <label className="dash-field checkbox">
                      <input
                        type="checkbox"
                        checked={form.abEnabled}
                        onChange={(e) => setForm({ ...form, abEnabled: e.target.checked })}
                      />
                      <span>Split new sessions 50/50 between variant A and variant B</span>
                    </label>
                    <label className="dash-field">
                      <span>Variant B opening line</span>
                      <textarea rows={2} value={form.abOpeningB} onChange={(e) => setForm({ ...form, abOpeningB: e.target.value })} placeholder="Alternative opening — leave empty to use the main one" />
                    </label>
                    <div className="dash-grid2">
                      <label className="dash-field">
                        <span>Variant B CTA label</span>
                        <input value={form.abCtaLabelB} onChange={(e) => setForm({ ...form, abCtaLabelB: e.target.value })} placeholder="Try it free" />
                      </label>
                      <label className="dash-field">
                        <span>Variant B CTA URL</span>
                        <input value={form.abCtaUrlB} onChange={(e) => setForm({ ...form, abCtaUrlB: e.target.value })} placeholder="https://example.com/signup" />
                      </label>
                    </div>
                    <label className="dash-field checkbox">
                      <input
                        type="checkbox"
                        checked={form.abAutoWinner}
                        onChange={(e) => setForm({ ...form, abAutoWinner: e.target.checked })}
                      />
                      <span>Auto-pick the winner once both variants are statistically ahead and send new sessions to it</span>
                    </label>
                    <div className="dash-grid2">
                      <label className="dash-field">
                        <span>Winner metric</span>
                        <select value={form.abMetric} onChange={(e) => setForm({ ...form, abMetric: e.target.value })}>
                          <option value="completion">Completion rate</option>
                          <option value="lead">Lead capture rate</option>
                        </select>
                      </label>
                      <label className="dash-field">
                        <span>Min sessions per variant</span>
                        <input
                          type="number"
                          min={2}
                          max={1000}
                          value={form.abMinSessions}
                          onChange={(e) => setForm({ ...form, abMinSessions: e.target.value })}
                          placeholder="5"
                        />
                      </label>
                    </div>
                    <label className="dash-field">
                      <span>Minimum lift to pick a winner (percentage points)</span>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={form.abMinLift}
                        onChange={(e) => setForm({ ...form, abMinLift: e.target.value })}
                        placeholder="10"
                      />
                    </label>
                    {editingFlow?.ab?.winner && (
                      <div className="dash-muted small">
                        Locked winner: variant {editingFlow.ab.winner}
                        {editingFlow.ab.winnerReason ? ` · ${editingFlow.ab.winnerReason}` : ''}. Reset the experiment in Insights to split traffic again.
                      </div>
                    )}
                  </div>
                </>
              )}

              {editorTab === 'knowledge' && (
                <>
                  <div className="dash-field-row">
                    <h3>What the agent knows</h3>
                    <span className="dash-muted">{form.knowledge.length.toLocaleString()} / 60,000 characters</span>
                  </div>
                  <textarea
                    className="dash-knowledge"
                    rows={18}
                    value={form.knowledge}
                    onChange={(e) => setForm({ ...form, knowledge: e.target.value })}
                    placeholder="Approved facts: features, pricing, languages, FAQ answers. The agent only claims what is here."
                  />
                  <div className="dash-inline-panel">
                    <div className="dash-inline-title">Add public pages to what the agent knows</div>
                    <textarea
                      rows={2}
                      value={knowledgeUrlsText}
                      onChange={(e) => setKnowledgeUrlsText(e.target.value)}
                      placeholder="https://yourproduct.com/pricing&#10;https://yourproduct.com/faq"
                    />
                    <div className="dash-inline-actions">
                      <button type="button" className="dash-btn" onClick={() => void addKnowledgeUrls()} disabled={saving || !editingFlow}>
                        {editingFlow ? 'Read pages & add' : 'Save demo first'}
                      </button>
                      <span className="dash-muted">Fetched as text and appended to existing knowledge (up to 8 URLs).</span>
                    </div>
                    {editingFlow?.knowledgeUrls?.length ? (
                      <div className="dash-chips">
                        {editingFlow.knowledgeUrls.map((u) => (
                          <span key={u} className="dash-chip">
                            {u}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                  <div className="dash-inline-panel">
                    <div className="dash-inline-title">Knowledge connectors</div>
                    <p className="dash-muted small">
                      Import approved product docs from a source instead of pasting text. Credentials are used for this sync only and are not
                      stored; the last sync result is saved on the demo.
                    </p>
                    <div className="dash-grid2">
                      <label className="dash-field">
                        <span>Provider</span>
                        <select
                          value={connectorProvider}
                          onChange={(e) => {
                            setConnectorProvider(e.target.value);
                            setConnectorFields({});
                            setConnectorMessage('');
                            setConnectorError('');
                          }}
                        >
                          {KNOWLEDGE_CONNECTORS.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="dash-field">
                        <span>Max pages</span>
                        <input
                          type="number"
                          min={1}
                          max={30}
                          value={connectorMaxPages}
                          onChange={(e) => setConnectorMaxPages(e.target.value)}
                        />
                      </label>
                    </div>
                    <div className="dash-hint">{activeConnector.hint}</div>
                    <div className="dash-grid2">
                      {activeConnector.fields.map((field) => (
                        <label className="dash-field" key={field.key}>
                          <span>{field.label}</span>
                          <input
                            type={field.secret ? 'password' : 'text'}
                            value={connectorFields[field.key] || ''}
                            onChange={(e) => setConnectorFields((prev) => ({ ...prev, [field.key]: e.target.value }))}
                            placeholder={field.placeholder}
                            autoComplete="off"
                          />
                        </label>
                      ))}
                    </div>
                    <label className="dash-field checkbox">
                      <input
                        type="checkbox"
                        checked={connectorReplace}
                        onChange={(e) => setConnectorReplace(e.target.checked)}
                      />
                      <span>Replace existing knowledge instead of appending</span>
                    </label>
                    <div className="dash-inline-actions">
                      <button type="button" className="dash-btn" onClick={() => void syncKnowledgeConnector()} disabled={connectorBusy || !editingFlow}>
                        {connectorBusy ? 'Syncing…' : editingFlow ? `Sync from ${activeConnector.label}` : 'Save demo first'}
                      </button>
                      <span className="dash-muted">Appends up to ~50k characters; total knowledge is capped at 60k.</span>
                    </div>
                    {connectorError && <div className="dash-banner err">{connectorError}</div>}
                    {connectorMessage && <div className="dash-muted small">{connectorMessage}</div>}
                    {editingFlow?.knowledgeSyncs?.length ? (
                      <ul className="finding-list" style={{ marginTop: 10 }}>
                        {editingFlow.knowledgeSyncs
                          .slice()
                          .reverse()
                          .map((s, i) => (
                            <li key={`${s.provider}-${s.at}-${i}`}>
                              <div>
                                <strong>{s.provider}</strong> · {s.source}
                                <div className="dash-muted small">
                                  {new Date(s.at).toLocaleString()} · {s.pages} page(s) · {Number(s.chars || 0).toLocaleString()} chars
                                  {s.truncated ? ' · truncated' : ''}
                                  {s.warnings?.length ? ` · ${s.warnings.length} warning(s)` : ''}
                                </div>
                              </div>
                            </li>
                          ))}
                      </ul>
                    ) : null}
                  </div>
                </>
              )}

              {editorTab === 'flow' && (
                <>
                  <label className="dash-field">
                    <span>Scripted steps (JSON) — used when no LLM key is set, or as fallback</span>
                    <textarea
                      className="dash-mono"
                      rows={18}
                      value={form.stepsText}
                      onChange={(e) => setForm({ ...form, stepsText: e.target.value })}
                    />
                  </label>
                  <div className="dash-hint">
                    Actions: <code>click</code> / <code>type</code> with <code>matchText</code>, <code>navigate</code> with{' '}
                    <code>path</code>, <code>scroll</code>, <code>wait</code>, <code>done</code>. The agent says{' '}
                    <code>say</code> and then performs the action. In Live mode with an LLM key the agent can ignore this
                    script and follow the visitor.
                  </div>
                  <label className="dash-field">
                    <span>Branching paths / tasks (JSON) — optional choices shown before the demo starts</span>
                    <textarea
                      className="dash-mono"
                      rows={10}
                      value={form.branchesText}
                      onChange={(e) => setForm({ ...form, branchesText: e.target.value })}
                      placeholder={
                        '[\n  { "id": "invoice", "label": "Create an invoice", "task": "Create your first invoice", "opening": "Let me show you how to create an invoice.", "steps": [ { "say": "Open New Invoice.", "action": "click", "matchText": "New Invoice" }, { "action": "done" } ] },\n  { "id": "reminders", "label": "Set up payment reminders", "screenId": "screen-2", "steps": [ { "say": "Here are payment reminders.", "action": "done" } ] }\n]'
                      }
                    />
                  </label>
                  <div className="dash-hint">
                    Each path can override <code>opening</code>, <code>steps</code>, <code>screenId</code> (Mapped) or{' '}
                    <code>url</code> (Live). <code>task</code> is recorded on the session for reporting. Leave{' '}
                    <code>[]</code> for a single-path demo.
                  </div>

                  <div className="dash-inline-panel">
                    <div className="dash-inline-title">Golden questions / agent quality evals</div>
                    <p className="dash-muted small">
                      Deterministic regression checks against approved knowledge. Each question is answered from the demo knowledge; <code>expected</code> (content-token overlap ≥ 50%), <code>mustInclude</code> and <code>mustNotInclude</code> assertions must pass. Demo CI includes the score as the <code>golden_questions</code> check.
                    </p>
                    <label className="dash-field">
                      <span>Golden questions (JSON array)</span>
                      <textarea
                        className="dash-mono"
                        rows={8}
                        value={form.goldenQuestionsText}
                        onChange={(e) => setForm({ ...form, goldenQuestionsText: e.target.value })}
                        placeholder={'[\n  { "id": "pricing", "question": "How much does the Starter plan cost?", "mustInclude": ["$29"] },\n  { "id": "refusal", "question": "Do you support Slack?", "mustNotInclude": ["never"] }\n]'}
                      />
                    </label>
                    <div className="dash-rec-actions">
                      <button type="button" className="dash-btn sm" onClick={() => void runGoldenEval()} disabled={!editingFlow || evalBusy}>
                        {evalBusy ? 'Running evals…' : 'Run evals'}
                      </button>
                      {!editingFlow && <span className="dash-muted small">Save the demo first to run evals.</span>}
                      {evalResult && (
                        <span className={`dash-badge subtle ${evalResult.failed ? 'fail' : 'ok'}`}>
                          {evalResult.passed}/{evalResult.total} passed · {evalResult.score}%
                        </span>
                      )}
                    </div>
                    {evalError && <div className="dash-inline-error">{evalError}</div>}
                    {evalResult?.results?.length > 0 && (
                      <ul className="finding-list">
                        {evalResult.results.map((result: any) => (
                          <li key={result.index}>
                            <div>
                              <strong>{result.passed ? '✓' : '✗'} {result.id}</strong> · {result.question} · {result.score}%
                              {result.reason ? <div className="dash-muted small">{result.reason}</div> : null}
                              <div className="dash-muted small">Answer: {result.answer}</div>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <section className="bp-shell" aria-labelledby="buyer-panel-title">
                    <header className="bp-header">
                      <div className="bp-title-row">
                        <span className="bp-title-icon"><Sparkles size={16} /></span>
                        <div>
                          <div className="bp-eyebrow">AI quality lab</div>
                          <h3 id="buyer-panel-title">AI Buyer Panel</h3>
                        </div>
                      </div>
                      <p className="bp-subtitle">
                        Let a panel of synthetic buyers interview this demo from approved knowledge. Score answer quality and persuasion, expose knowledge gaps, and turn findings into golden regression questions.
                      </p>
                    </header>

                    <div className="bp-setup">
                      <div className="bp-setup-head">
                        <span className="bp-step-label">1</span>
                        <div>
                          <strong>Choose your buyers</strong>
                          <small>{buyerPanelSelected.length} of {buyerPanelData?.personas?.length || 0} selected</small>
                        </div>
                      </div>
                      {buyerPanelData?.personas?.length > 0 ? (
                        <div className="bp-persona-grid" aria-label="Buyer personas">
                          {buyerPanelData.personas.map((persona: any) => (
                            <label
                              key={persona.id}
                              className={`bp-persona-card ${buyerPanelSelected.includes(persona.id) ? 'is-selected' : ''}`}
                            >
                              <input
                                type="checkbox"
                                checked={buyerPanelSelected.includes(persona.id)}
                                onChange={(e) =>
                                  setBuyerPanelSelected((prev) =>
                                    e.target.checked ? [...new Set([...prev, persona.id])] : prev.filter((id) => id !== persona.id)
                                  )
                                }
                              />
                              <span className="bp-avatar">{buyerInitials(persona.buyerName)}</span>
                              <span className="bp-persona-copy">
                                <strong>{persona.label}</strong>
                                <small>{persona.buyerName} · {persona.role}</small>
                              </span>
                              <span className="bp-check-mark"><Check size={12} /></span>
                            </label>
                          ))}
                        </div>
                      ) : (
                        <div className="bp-empty-small">Save and open a demo to load buyer personas.</div>
                      )}
                    </div>

                    <div className="bp-action-row">
                      <button
                        type="button"
                        className="dash-btn primary"
                        onClick={() => void startBuyerPanelRun()}
                        disabled={!editingFlow || buyerPanelBusy === 'run' || buyerPanelSelected.length === 0}
                      >
                        <Sparkles size={14} />
                        {buyerPanelBusy === 'run' ? 'Interviewing buyers…' : 'Run buyer panel'}
                      </button>
                      {buyerPanelData?.latest && (
                        <span className="bp-last-run">
                          Last run {fmtDate(buyerPanelData.latest.createdAt)} · {buyerPanelData.latest.mode === 'llm' ? 'LLM personas' : 'Heuristic personas'}
                        </span>
                      )}
                      {!editingFlow && <span className="bp-last-run">Save the demo first to run the panel.</span>}
                    </div>
                    {buyerPanelMessage && <div className="bp-notice">{buyerPanelMessage}</div>}

                    {buyerPanelData?.latest && (
                      <div className="bp-dashboard">
                        <div className="bp-hero">
                          <div
                            className="bp-score-ring"
                            style={{ '--bp-score': `${buyerPanelData.latest.score}%` } as React.CSSProperties}
                            aria-label={`Panel score ${buyerPanelData.latest.score} out of 100`}
                          >
                            <div className="bp-score-inner">
                              <strong>{buyerPanelData.latest.score}</strong>
                              <span>/100</span>
                            </div>
                          </div>
                          <div className="bp-hero-copy">
                            <div className="bp-eyebrow">Panel verdict</div>
                            <h4>{buyerScoreLabel(buyerPanelData.latest.score)}</h4>
                            <p>{buyerPanelData.latest.summary}</p>
                            <div className="bp-meta-row">
                              <span>{buyerPanelData.latest.personas.length} buyer{buyerPanelData.latest.personas.length === 1 ? '' : 's'}</span>
                              <span>{buyerPanelData.latest.gaps.length} gap{buyerPanelData.latest.gaps.length === 1 ? '' : 's'}</span>
                              <span>{buyerPanelData.latest.suggestedQuestions.length} suggested question{buyerPanelData.latest.suggestedQuestions.length === 1 ? '' : 's'}</span>
                            </div>
                          </div>
                          <div className="bp-metrics">
                            <div className="bp-metric">
                              <div className="bp-metric-head"><span>Persuasion</span><strong>{buyerPanelData.latest.persuasionScore}</strong></div>
                              <div className="bp-meter"><span style={{ width: `${buyerPanelData.latest.persuasionScore}%` }} /></div>
                            </div>
                            <div className="bp-metric">
                              <div className="bp-metric-head"><span>Answer quality</span><strong>{buyerPanelData.latest.answerScore}</strong></div>
                              <div className="bp-meter"><span style={{ width: `${buyerPanelData.latest.answerScore}%` }} /></div>
                            </div>
                            <div className="bp-metric">
                              <div className="bp-metric-head"><span>Knowledge gaps</span><strong>{buyerPanelData.latest.gaps.length}</strong></div>
                              <div className="bp-metric-note">
                                {buyerPanelData.latest.gaps.length === 0 ? 'Approved knowledge covers every buyer question.' : 'Add facts or assert missing topics in golden evals.'}
                              </div>
                            </div>
                          </div>
                        </div>

                        <div className="bp-workspace">
                          <section className="bp-conversations">
                            <div className="bp-section-head">
                              <div>
                                <div className="bp-eyebrow">Interview transcripts</div>
                                <h4>Buyer conversations</h4>
                              </div>
                              <span className="bp-count">{buyerPanelData.latest.personas.length} buyers</span>
                            </div>
                            <div className="bp-persona-list">
                              {(buyerPanelData.latest.personas || []).map((persona: any) => {
                                const isOpen = buyerPanelOpenPersona === persona.personaId;
                                return (
                                  <article className={`bp-persona-result ${isOpen ? 'is-open' : ''}`} key={persona.personaId}>
                                    <button
                                      type="button"
                                      className="bp-persona-toggle"
                                      onClick={() => setBuyerPanelOpenPersona(isOpen ? null : persona.personaId)}
                                      aria-expanded={isOpen}
                                    >
                                      <span className="bp-avatar">{buyerInitials(persona.buyerName)}</span>
                                      <span className="bp-persona-heading">
                                        <strong>{persona.label}</strong>
                                        <small>{persona.buyerName} · {persona.role}</small>
                                      </span>
                                      <span className="bp-persona-score">
                                        <span className="bp-meter"><span style={{ width: `${persona.persuasionScore}%` }} /></span>
                                        <strong>{persona.persuasionScore}</strong>
                                      </span>
                                      <span className={`bp-verdict is-${persona.verdict}`}>{persona.verdict}</span>
                                      <ChevronDown size={16} className="bp-chevron" />
                                    </button>
                                    {isOpen && (
                                      <div className="bp-conversation">
                                        {(persona.turns || []).map((turn: any, index: number) => (
                                          <div className={`bp-exchange ${turn.answered ? '' : 'is-gap'}`} key={index}>
                                            <div className="bp-bubble bp-bubble-buyer">
                                              <span className="bp-bubble-meta">{persona.buyerName} · {buyerStageLabel(turn.stage)}</span>
                                              <p>{turn.question}</p>
                                            </div>
                                            <div className={`bp-bubble bp-bubble-demo ${turn.answered ? '' : 'is-gap'}`}>
                                              <span className="bp-bubble-meta">
                                                {turn.answered ? 'Remona' : 'Missing from approved knowledge'}
                                                {turn.score ? ` · ${turn.score}%` : ''}
                                              </span>
                                              <p>{turn.answered ? turn.answer : "I couldn't find this in the approved documentation yet."}</p>
                                              {!turn.answered && (turn.missingKeywords || []).length > 0 && (
                                                <div className="bp-missing">
                                                  Missing topics: {(turn.missingKeywords || []).slice(0, 5).join(', ')}
                                                </div>
                                              )}
                                            </div>
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                  </article>
                                );
                              })}
                            </div>
                          </section>

                          <aside className="bp-side">
                            <section className="bp-side-card">
                              <div className="bp-section-head">
                                <div>
                                  <div className="bp-eyebrow">Priority</div>
                                  <h4>Knowledge gaps</h4>
                                </div>
                                <span className={`bp-count ${buyerPanelData.latest.gaps.length ? 'is-warn' : 'is-ok'}`}>{buyerPanelData.latest.gaps.length}</span>
                              </div>
                              {buyerPanelData.latest.gaps.length === 0 ? (
                                <div className="bp-success">
                                  <span className="bp-success-icon"><Check size={14} /></span>
                                  <div>
                                    <strong>Knowledge looks complete</strong>
                                    <small>Every buyer question matched approved knowledge.</small>
                                  </div>
                                </div>
                              ) : (
                                <div className="bp-gap-list">
                                  {buyerPanelData.latest.gaps.map((gap: any, index: number) => (
                                    <article className="bp-gap-item" key={index}>
                                      <div className="bp-gap-head">
                                        <span className="bp-avatar sm">{buyerInitials(gap.personaLabel)}</span>
                                        <span>{gap.personaLabel}</span>
                                      </div>
                                      <p>{gap.question}</p>
                                      <small>{gap.reason}</small>
                                    </article>
                                  ))}
                                </div>
                              )}
                            </section>

                            <section className="bp-side-card">
                              <div className="bp-section-head">
                                <div>
                                  <div className="bp-eyebrow">Regression evals</div>
                                  <h4>Suggested golden questions</h4>
                                </div>
                                <span className="bp-count">{buyerPanelData.latest.suggestedQuestions.length}</span>
                              </div>
                              {buyerPanelData.latest.suggestedQuestions.length === 0 ? (
                                <div className="bp-empty-small">No suggested questions for this run.</div>
                              ) : (
                                <div className="bp-suggest-list">
                                  {buyerPanelData.latest.suggestedQuestions.map((question: any, index: number) => (
                                    <div className="bp-suggest-item" key={index}>
                                      <span className={`bp-kind is-${question.kind}`}>{question.kind === 'gap' ? 'Gap' : 'Regression'}</span>
                                      <span>{question.question}</span>
                                    </div>
                                  ))}
                                </div>
                              )}
                              <div className="bp-apply-row">
                                <label className="bp-switch-row">
                                  <input
                                    type="checkbox"
                                    checked={buyerPanelIncludeGaps}
                                    onChange={(e) => setBuyerPanelIncludeGaps(e.target.checked)}
                                  />
                                  <span>Include gap assertions</span>
                                </label>
                                <button
                                  type="button"
                                  className="dash-btn primary sm"
                                  onClick={() => void applyBuyerPanelQuestions()}
                                  disabled={buyerPanelBusy === 'apply' || buyerPanelData.latest.suggestedQuestions.length === 0}
                                >
                                  {buyerPanelBusy === 'apply' ? 'Adding…' : 'Add to golden evals'}
                                </button>
                              </div>
                            </section>
                          </aside>
                        </div>
                      </div>
                    )}
                  </section>

                  <div className="dash-inline-panel">
                    <div className="dash-inline-title">Qualifying questions (optional)</div>
                    <div className="dash-grid3">
                      <label className="dash-field">
                        <span>Questions (one per line, 1–5)</span>
                        <textarea
                          rows={4}
                          value={form.qualifyQuestions}
                          onChange={(e) => setForm({ ...form, qualifyQuestions: e.target.value })}
                          placeholder="How many units do you manage?&#10;What is your monthly revenue?"
                        />
                      </label>
                      <label className="dash-field">
                        <span>Ready when (plain words)</span>
                        <textarea
                          rows={4}
                          value={form.qualifyReadyWhen}
                          onChange={(e) => setForm({ ...form, qualifyReadyWhen: e.target.value })}
                          placeholder="Monthly revenue of $50,000 or more"
                        />
                      </label>
                      <label className="dash-field">
                        <span>Labels of links (from Links tab)</span>
                        <input
                          value={form.qualifyReadyLink}
                          onChange={(e) => setForm({ ...form, qualifyReadyLink: e.target.value })}
                          placeholder="Ready link: Book a call"
                        />
                        <input
                          value={form.qualifyOtherLink}
                          onChange={(e) => setForm({ ...form, qualifyOtherLink: e.target.value })}
                          placeholder="Other link: Start free trial"
                        />
                      </label>
                    </div>
                  </div>

                  <div className="dash-inline-panel help-doc-panel">
                    <div className="dash-inline-title">Help center / Docs</div>
                    <p className="dash-muted small">
                      Turn this demo, recent transcripts and approved knowledge into a public help article, onboarding guide or FAQ. Publish it at a shareable link and embed it anywhere with an iframe.
                    </p>
                    <div className="help-doc-form">
                      <label className="dash-field">
                        <span>Format</span>
                        <select value={helpDocKind} onChange={(e) => setHelpDocKind(e.target.value)}>
                          <option value="article">Help article</option>
                          <option value="onboarding">Onboarding guide</option>
                          <option value="faq">FAQ</option>
                        </select>
                      </label>
                      <label className="dash-field">
                        <span>Title (optional)</span>
                        <input
                          value={helpDocTitle}
                          onChange={(e) => setHelpDocTitle(e.target.value)}
                          placeholder="Leave empty to generate a title"
                        />
                      </label>
                    </div>
                    <div className="dash-rec-actions">
                      <button type="button" className="dash-btn primary sm" onClick={() => void generateHelpDoc()} disabled={!editingFlow || helpDocBusy === 'generate'}>
                        {helpDocBusy === 'generate' ? 'Generating…' : 'Generate help doc'}
                      </button>
                      {!editingFlow && <span className="dash-muted small">Save the demo first to generate a help doc.</span>}
                    </div>
                    {helpDocMessage && <div className="dash-muted small">{helpDocMessage}</div>}
                    {helpDocs.length === 0 ? (
                      <div className="dash-muted small help-doc-empty">No help docs yet. Generate one from this demo’s content.</div>
                    ) : (
                      <div className="help-doc-list">
                        {helpDocs.map((doc: any) => (
                          <article className="help-doc-card" key={doc.id}>
                            <div className="help-doc-card-main">
                              <div className="help-doc-card-title">
                                <strong>{doc.title}</strong>
                                <span className={`dash-badge subtle ${doc.status === 'published' ? 'ok' : 'warn'}`}>{doc.status === 'published' ? 'Published' : 'Draft'}</span>
                                <span className="help-doc-kind">{doc.typeLabel || doc.kind}</span>
                              </div>
                              <div className="dash-muted small">
                                {doc.faq?.length || 0} FAQ · {doc.steps?.length || 0} step{(doc.steps?.length || 0) === 1 ? '' : 's'} · updated {fmtDate(doc.updatedAt)}
                                {doc.status === 'published' ? ` · ${doc.viewCount || 0} view${(doc.viewCount || 0) === 1 ? '' : 's'}` : ''}
                              </div>
                            </div>
                            <div className="help-doc-actions">
                              {doc.status === 'published' && (
                                <a className="dash-btn sm" href={doc.publicUrl} target="_blank" rel="noreferrer">Open</a>
                              )}
                              <button type="button" className="dash-btn sm" onClick={() => void copy(doc.status === 'published' ? doc.publicUrl : doc.embedUrl, 'Link copied')} disabled={doc.status !== 'published'}>
                                Copy link
                              </button>
                              <button type="button" className="dash-btn sm" onClick={() => void copy(doc.embedSnippet, 'Embed code copied')} disabled={doc.status !== 'published'}>
                                Copy embed
                              </button>
                              <button
                                type="button"
                                className="dash-btn sm"
                                onClick={() => void setHelpDocPublished(doc, doc.status !== 'published')}
                                disabled={Boolean(helpDocBusy)}
                              >
                                {helpDocBusy === `${doc.status !== 'published' ? 'publish' : 'unpublish'}:${doc.id}`
                                  ? 'Working…'
                                  : doc.status === 'published'
                                    ? 'Unpublish'
                                    : 'Publish'}
                              </button>
                              <button type="button" className="dash-btn sm danger" onClick={() => void deleteHelpDoc(doc)} disabled={Boolean(helpDocBusy)}>
                                Delete
                              </button>
                            </div>
                          </article>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}

              {editorTab === 'sandbox' && (
                <>
                  <div className="dash-grid2">
                    <label className="dash-field">
                      <span>Starters (one per line) — quick replies under the first message</span>
                      <textarea rows={4} value={form.starters} onChange={(e) => setForm({ ...form, starters: e.target.value })} />
                    </label>
                    <label className="dash-field">
                      <span>Greeting when the product is already open</span>
                      <textarea rows={4} value={form.greeting} onChange={(e) => setForm({ ...form, greeting: e.target.value })} />
                    </label>
                  </div>
                  <div className="dash-grid3">
                    <label className="dash-field">
                      <span>Never press (one per line)</span>
                      <textarea rows={4} value={form.never} onChange={(e) => setForm({ ...form, never: e.target.value })} placeholder="Invite user&#10;Billing" />
                    </label>
                    <label className="dash-field">
                      <span>Confirm before pressing</span>
                      <textarea rows={4} value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} placeholder="Save" />
                    </label>
                    <label className="dash-field">
                      <span>Ask before pressing</span>
                      <textarea rows={4} value={form.ask} onChange={(e) => setForm({ ...form, ask: e.target.value })} placeholder="Approve" />
                    </label>
                  </div>
                  <div className="dash-grid3">
                    <label className="dash-field">
                      <span>Never type in fields</span>
                      <textarea rows={4} value={form.neverType} onChange={(e) => setForm({ ...form, neverType: e.target.value })} placeholder="Card number&#10;Password" />
                    </label>
                    <label className="dash-field">
                      <span>Hide CSS selectors (one per line)</span>
                      <textarea rows={4} value={form.hide} onChange={(e) => setForm({ ...form, hide: e.target.value })} placeholder="#cookie-banner" />
                    </label>
                    <label className="dash-field">
                      <span>Allow (delete, remove, logout)</span>
                      <textarea rows={4} value={form.allow} onChange={(e) => setForm({ ...form, allow: e.target.value })} placeholder="delete" />
                    </label>
                  </div>
                  <label className="dash-field">
                    <span>Mail domain for made-up addresses (optional)</span>
                    <input value={form.mail} onChange={(e) => setForm({ ...form, mail: e.target.value })} placeholder="example.com" />
                  </label>
                  <div className="dash-inline-panel">
                    <div className="dash-inline-title">Throwaway sandbox per visitor</div>
                    <p className="dash-muted small">
                      Give every live session its own disposable product environment instead of sharing one test account.
                    </p>
                    <label className="dash-field checkbox">
                      <input
                        type="checkbox"
                        checked={form.sandboxPerVisitor}
                        onChange={(e) => setForm({ ...form, sandboxPerVisitor: e.target.checked })}
                      />
                      <span>Create a fresh, isolated sandbox for every visitor session</span>
                    </label>
                    <div className="dash-grid2">
                      <label className="dash-field">
                        <span>Allocate URL (optional — POST JSON returns {'{url, externalId?}'})</span>
                        <input
                          type="url"
                          value={form.sandboxAllocateUrl}
                          onChange={(e) => setForm({ ...form, sandboxAllocateUrl: e.target.value })}
                          placeholder="https://api.yourproduct.com/sandbox/allocate"
                        />
                      </label>
                      <label className="dash-field">
                        <span>Release URL (optional — called when the call ends)</span>
                        <input
                          type="url"
                          value={form.sandboxReleaseUrl}
                          onChange={(e) => setForm({ ...form, sandboxReleaseUrl: e.target.value })}
                          placeholder="https://api.yourproduct.com/sandbox/release"
                        />
                      </label>
                    </div>
                    <div className="dash-hint">
                      Without an allocate URL, Remona opens the product with <code>?remona_sandbox=&lt;key&gt;</code> so your app can
                      provision or namespace state from that key. If allocation fails, the call falls back to the normal target URL
                      and the error is stored on the session lease.
                    </div>
                  </div>
                  <div className="dash-hint">
                    Deleting and logging out are blocked by default. Content in <code>never</code> is never pressed;{' '}
                    <code>neverType</code> fields never receive text. These settings apply to Live demos.
                  </div>
                </>
              )}

              {editorTab === 'screens' && (
                <>
                  <div className="dash-banner">
                    Record screens from the logged-in product (Mapped). The plan is one action per line:{' '}
                    <code>url ...</code> or <code>click Button text</code>. The first action can be blank —
                    that records the current page. Cookies are used only for this capture and are not stored.
                  </div>
                  {!editingFlow && <div className="dash-banner err">Save the demo first, then record screens.</div>}
                  <div className="dash-grid2">
                    <label className="dash-field">
                      <span>Plan snimanja (URL-ovi / klikovi)</span>
                      <textarea
                        rows={7}
                        value={recPlan}
                        onChange={(e) => setRecPlan(e.target.value)}
                        placeholder={'url https://app.example.com/\nclick Invoices\nclick New Invoice\nclick Settings'}
                      />
                    </label>
                    <label className="dash-field">
                      <span>Cookies / storage for the logged-in session (JSON, optional)</span>
                      <textarea
                        rows={7}
                        value={recCookies}
                        onChange={(e) => setRecCookies(e.target.value)}
                        placeholder={'[{"name":"session","value":"...","domain":"app.example.com"}]'}
                      />
                    </label>
                  </div>
                  <div className="dash-rec-actions">
                    <button
                      type="button"
                      className="dash-btn primary"
                      onClick={() => void recordScreensFromPlan()}
                      disabled={recBusy || !editingFlow}
                    >
                      {recBusy ? 'Snimam ekrane…' : 'Record screens & hotspots'}
                    </button>
                    {recMessage && <span className="dash-sub">{recMessage}</span>}
                  </div>
                  <div className="dash-grid2 cards" style={{ marginTop: 14 }}>
                    <section className="dash-inline-panel">
                      <div className="dash-inline-title">UI drift check</div>
                      <p className="dash-muted small">
                        Reopens saved screen URLs and compares the saved hotspot labels with the live page. Login-only pages still need
                        the browser extension or a re-record with cookies.
                      </p>
                      <button type="button" className="dash-btn" onClick={() => void runDriftCheck()} disabled={driftBusy || !editingFlow || (form.screens || []).length === 0}>
                        {driftBusy ? 'Checking…' : 'Check UI drift'}
                      </button>
                      {driftMessage && <div className="dash-muted small" style={{ marginTop: 8 }}>{driftMessage}</div>}
                      {driftResults.length > 0 && (
                        <table className="dash-table compact" style={{ marginTop: 10 }}>
                          <thead><tr><th>Screen</th><th>Status</th><th>Missing hotspots</th></tr></thead>
                          <tbody>
                            {driftResults.map((r: any) => (
                              <tr key={r.screenId}>
                                <td>{r.title}</td>
                                <td>{r.status === 'ok' ? 'OK' : r.status === 'changed' ? 'Changed — re-record?' : 'Unreachable'}</td>
                                <td>{(r.missingHotspots || []).join(', ') || (r.detail || '—')}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </section>
                    <section className="dash-inline-panel">
                      <div className="dash-inline-title">Browser extension / bookmarklet (logged-in apps)</div>
                      <p className="dash-muted small">
                        The unpacked Chrome/Edge extension is in <code>extension/</code> (load via chrome://extensions → Developer mode → Load unpacked).
                        Or create a write API key in Developers, paste it below and copy the bookmarklet; run it on the app page and pick the current tab when the browser asks.
                      </p>
                      <label className="dash-field">
                        <span>Write API key for bookmarklet</span>
                        <input
                          type="password"
                          value={bookmarkletKey}
                          onChange={(e) => setBookmarkletKey(e.target.value)}
                          placeholder="rm_..."
                        />
                      </label>
                      <button type="button" className="dash-btn" onClick={() => void copyBookmarklet()} disabled={!editingFlow || !bookmarkletKey.trim()}>
                        Copy bookmarklet
                      </button>
                    </section>
                  </div>
                  {(form.screens || []).length === 0 ? (
                    <p className="dash-sub">No screens recorded for this demo yet.</p>
                  ) : (
                    <div className="dash-screen-grid">
                      {(form.screens || []).map((screen: any, si: number) => (
                        <div className="dash-screen-card" key={screen.id || si}>
                          <div className="dash-screen-thumb dash-hotspot-canvas">
                            {screen.image ? <img src={screen.image} alt={screen.title || `Screen ${si + 1}`} /> : null}
                            {(screen.hotspots || []).map((h: any) => (
                              <div
                                key={h.id}
                                className="dash-hotspot-box"
                                title={`${h.label || h.id} — drag to move`}
                                style={{
                                  left: `${(Number(h.x) || 0) * 100}%`,
                                  top: `${(Number(h.y) || 0) * 100}%`,
                                  width: `${(Number(h.w) || 0.05) * 100}%`,
                                  height: `${(Number(h.h) || 0.05) * 100}%`,
                                }}
                                onPointerDown={(e) => startHotspotPointer(e, si, h, 'move')}
                              >
                                <span className="dash-hotspot-label">{h.label || h.id}</span>
                                <span
                                  className="dash-hotspot-resize"
                                  title="Drag to resize"
                                  onPointerDown={(e) => startHotspotPointer(e, si, h, 'resize')}
                                />
                              </div>
                            ))}
                          </div>
                          <label className="dash-field">
                            <span>Screen {si + 1} title</span>
                            <input
                              value={screen.title || ''}
                              onChange={(e) => updateScreen(si, { title: e.target.value })}
                            />
                          </label>
                          <label className="dash-field">
                            <span>Caption (what the agent may say)</span>
                            <textarea
                              rows={2}
                              value={screen.caption || ''}
                              onChange={(e) => updateScreen(si, { caption: e.target.value })}
                            />
                          </label>
                          <div className="dash-hotspots">
                            <div className="dash-field-row">
                              <span className="dash-sub">Hotspots ({(screen.hotspots || []).length}) — drag on the image, resize from the corner</span>
                              <button type="button" className="dash-btn sm" onClick={() => addHotspot(si)}>
                                + Add hotspot
                              </button>
                            </div>
                            {(screen.hotspots || []).map((h: any) => {
                              const selected = h.targets?.length ? h.targets : h.target ? [h.target] : [];
                              return (
                                <div className="dash-hotspot-edit" key={h.id}>
                                  <div className="dash-hotspot-row">
                                    <input
                                      className="dash-hotspot-label-input"
                                      value={h.label || ''}
                                      onChange={(e) => updateHotspotLabel(si, h.id, e.target.value)}
                                      placeholder="Hotspot label"
                                      aria-label={`Hotspot label ${h.id}`}
                                    />
                                    <span className="dash-muted small" style={{ whiteSpace: 'nowrap' }}>
                                      {Math.round((Number(h.x) || 0) * 100)}%, {Math.round((Number(h.y) || 0) * 100)}% ·{' '}
                                      {Math.round((Number(h.w) || 0) * 100)}×{Math.round((Number(h.h) || 0) * 100)}%
                                    </span>
                                    <button type="button" className="dash-btn sm danger" onClick={() => removeHotspot(si, h.id)}>
                                      Remove
                                    </button>
                                  </div>
                                  {(form.screens || []).some((other: any) => other.id && other.id !== screen.id) && (
                                    <div className="dash-hotspot-targets">
                                      {(form.screens || []).map((other: any, oi: number) =>
                                        other.id && other.id !== screen.id ? (
                                          <label key={other.id} className="dash-hotspot-target-check">
                                            <input
                                              type="checkbox"
                                              checked={selected.includes(other.id)}
                                              onChange={(e) => {
                                                const next = e.target.checked
                                                  ? [...selected, other.id]
                                                  : selected.filter((x) => x !== other.id);
                                                updateHotspotTargets(si, h.id, next);
                                              }}
                                            />
                                            <span>{other.title || `Screen ${oi + 1}`}</span>
                                          </label>
                                        ) : null
                                      )}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                          <button
                            type="button"
                            className="dash-btn ghost"
                            onClick={() => setForm((prev) => ({ ...prev, screens: (prev.screens || []).filter((_: any, i: number) => i !== si) }))}
                          >
                            Remove screen
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  <section className="dash-inline-panel self-heal-panel" style={{ marginTop: 14 }}>
                    <div className="self-heal-head">
                      <div className="dash-inline-title">Self-healing demo</div>
                      {selfHealData?.selfHeal?.lastStatus && (
                        <span className={`dash-badge subtle ${selfHealData.selfHeal.lastStatus === 'healthy' ? 'ok' : selfHealData.selfHeal.lastStatus === 'healed' ? 'ok' : selfHealData.selfHeal.lastStatus === 'broken' ? 'fail' : 'warn'}`}>
                          {String(selfHealData.selfHeal.lastStatus).replace('_', ' ')}
                        </span>
                      )}
                    </div>
                    <p className="dash-muted small">
                      Periodic synthetic checks detect broken screens and hotspots, apply safe configuration fixes, re-record changed mapped screens, save healthy snapshots and roll back when a repair fails. Failures alert the optional webhook and Slack.
                    </p>
                    <div className="self-heal-toggles">
                      <label className="dash-field checkbox">
                        <input type="checkbox" checked={selfHealForm.enabled} onChange={(e) => setSelfHealForm({ ...selfHealForm, enabled: e.target.checked })} />
                        <span>Enable scheduled monitoring</span>
                      </label>
                      <label className="dash-field checkbox">
                        <input type="checkbox" checked={selfHealForm.autoRepair} onChange={(e) => setSelfHealForm({ ...selfHealForm, autoRepair: e.target.checked })} />
                        <span>Auto re-record broken screens</span>
                      </label>
                      <label className="dash-field checkbox">
                        <input type="checkbox" checked={selfHealForm.autoRollback} onChange={(e) => setSelfHealForm({ ...selfHealForm, autoRollback: e.target.checked })} />
                        <span>Rollback on failed repair</span>
                      </label>
                      <label className="dash-field checkbox">
                        <input type="checkbox" checked={selfHealForm.slack} onChange={(e) => setSelfHealForm({ ...selfHealForm, slack: e.target.checked })} />
                        <span>Slack alerts</span>
                      </label>
                    </div>
                    <label className="dash-field">
                      <span>Alert webhook URL (optional)</span>
                      <input
                        type="url"
                        value={selfHealForm.webhookUrl}
                        onChange={(e) => setSelfHealForm({ ...selfHealForm, webhookUrl: e.target.value })}
                        placeholder="https://hooks.example.com/remona-self-heal"
                      />
                    </label>
                    <div className="dash-rec-actions">
                      <button type="button" className="dash-btn primary sm" onClick={() => void saveSelfHealSettings()} disabled={!editingFlow || selfHealBusy === 'save'}>
                        {selfHealBusy === 'save' ? 'Saving…' : 'Save self-heal settings'}
                      </button>
                      <button type="button" className="dash-btn sm" onClick={() => void runSelfHealNow()} disabled={!editingFlow || selfHealBusy === 'run' || (form.screens || []).length === 0}>
                        {selfHealBusy === 'run' ? 'Healing…' : 'Run self-heal now'}
                      </button>
                      <button type="button" className="dash-btn sm" onClick={() => void captureSelfHealSnapshot()} disabled={!editingFlow || selfHealBusy === 'snapshot'}>
                        {selfHealBusy === 'snapshot' ? 'Saving…' : 'Save healthy snapshot'}
                      </button>
                      {(selfHealData?.snapshots || []).length > 0 && (
                        <button
                          type="button"
                          className="dash-btn sm"
                          onClick={() => void rollbackSelfHeal()}
                          disabled={Boolean(selfHealBusy)}
                        >
                          {selfHealBusy === 'rollback:latest' ? 'Rolling back…' : 'Rollback latest'}
                        </button>
                      )}
                      {!editingFlow && <span className="dash-muted small">Save the demo first to enable self-healing.</span>}
                    </div>
                    {selfHealMessage && <div className="dash-muted small">{selfHealMessage}</div>}
                    {selfHealData?.selfHeal?.lastMessage && (
                      <div className="dash-muted small">
                        Last run {fmtDate(selfHealData.selfHeal.lastRunAt)}: {selfHealData.selfHeal.lastMessage}
                        {selfHealData.selfHeal.consecutiveFailures ? ` · ${selfHealData.selfHeal.consecutiveFailures} consecutive failure(s)` : ''}
                        {selfHealData.selfHeal.lastAlertAt ? ` · alert ${selfHealData.selfHeal.lastAlertOk ? 'sent' : 'failed'} ${fmtDate(selfHealData.selfHeal.lastAlertAt)}` : ''}
                      </div>
                    )}
                    {selfHealReport && (
                      <div className="self-heal-result">
                        <div className="self-heal-summary">
                          <span className={`dash-badge subtle ${selfHealReport.status === 'healthy' || selfHealReport.status === 'healed' ? 'ok' : 'warn'}`}>
                            {String(selfHealReport.status).replace('_', ' ')}
                          </span>
                          {selfHealReport.report?.health && (
                            <span className="dash-badge subtle">Health {selfHealReport.report.health.score}/100 · {selfHealReport.report.health.grade}</span>
                          )}
                          {(selfHealReport.actions || []).map((action: string, index: number) => (
                            <span key={index} className="dash-badge subtle">{action}</span>
                          ))}
                        </div>
                      </div>
                    )}
                    {(selfHealData?.snapshots || []).length > 0 && (
                      <div className="self-heal-snapshots">
                        <div className="dash-inline-title">Healthy snapshots ({selfHealData.snapshots.length})</div>
                        <ul>
                          {selfHealData.snapshots.map((snapshot: any) => (
                            <li key={snapshot.id}>
                              <div>
                                <strong>{snapshot.reason}</strong>
                                <div className="dash-muted small">
                                  {fmtDate(snapshot.createdAt)}
                                  {snapshot.healthScore !== undefined ? ` · health ${snapshot.healthScore}${snapshot.healthGrade ? ` (${snapshot.healthGrade})` : ''}` : ''}
                                  {` · ${snapshot.screens} screen${snapshot.screens === 1 ? '' : 's'}`}
                                </div>
                              </div>
                              <button
                                type="button"
                                className="dash-btn sm"
                                onClick={() => void rollbackSelfHeal(snapshot.id)}
                                disabled={Boolean(selfHealBusy)}
                              >
                                {selfHealBusy === `rollback:${snapshot.id}` ? 'Restoring…' : 'Restore'}
                              </button>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </section>
                </>
              )}

              {editorTab === 'video' && (
                <>
                  <div className="dash-banner">
                    Export a product video/ad: screenshots from the demo, local TTS voiceover, burned-in captions and a CTA end card.
                    Outputs are MP4 (H.264 + AAC) in 16:9 and/or 9:16, plus an SRT captions file.
                  </div>
                  {!editingFlow && <div className="dash-banner err">Save the demo first, then start the export.</div>}
                  <label className="dash-field">
                    <span>Background music (procedural, mixed under the voiceover)</span>
                    <select value={form.videoMusic} onChange={(e) => setForm({ ...form, videoMusic: e.target.value })}>
                      <option value="none">none</option>
                      <option value="soft">soft — gentle ambient chord</option>
                      <option value="upbeat">upbeat — brighter pulse</option>
                    </select>
                  </label>
                  <label className="dash-field">
                    <span>Voiceover / caption language (translation)</span>
                    <select value={form.videoLanguage} onChange={(e) => setForm({ ...form, videoLanguage: e.target.value })}>
                      <option value="">Same as demo language ({form.language})</option>
                      {LANGUAGES.map((l) => (
                        <option key={l} value={l}>{l}</option>
                      ))}
                    </select>
                  </label>
                  {form.videoLanguage && form.videoLanguage !== form.language && (
                    <div className="dash-hint">
                      Different language: the LLM translates each caption before TTS synthesis; the target language must have a local TTS voice (en, sr).
                    </div>
                  )}
                  <div className="dash-grid2">
                    <label className="dash-field checkbox">
                      <input type="checkbox" checked={videoWide} onChange={(e) => setVideoWide(e.target.checked)} />
                      <span>16:9 — website / YouTube / demo page</span>
                    </label>
                    <label className="dash-field checkbox">
                      <input type="checkbox" checked={videoTall} onChange={(e) => setVideoTall(e.target.checked)} />
                      <span>9:16 — Reels / Shorts / TikTok</span>
                    </label>
                  </div>
                  <div className="dash-rec-actions">
                    <button type="button" className="dash-btn primary" onClick={() => void startVideoExport()} disabled={videoBusy || !editingFlow}>
                      {videoBusy ? 'Rendering video…' : 'Export video / ad'}
                    </button>
                    <button type="button" className="dash-btn" onClick={() => void startBatchExport()} disabled={videoBusy || !editingFlow}>
                      Batch: clean + bold + minimal
                    </button>
                    {videoJob && <span className="dash-sub">{videoJob.status} — {videoJob.progress}</span>}
                  </div>
                  {videoError && <div className="dash-banner err">{videoError}</div>}
                  {videoJob?.status === 'failed' && <div className="dash-banner err">{videoJob.error}</div>}
                  {videoJob?.status === 'ready' && (
                    <div className="dash-video-preview">
                      {(videoJob.outputs || []).map((o: any) => (
                        <div key={o.format} className="dash-video-item">
                          <div className="dash-muted small">{o.format} · {o.width}×{o.height} · {videoJob.durationSeconds}s</div>
                          <video controls preload="metadata" src={o.url} />
                          <a className="dash-btn sm" href={o.url} target="_blank" rel="noreferrer">Download MP4</a>
                        </div>
                      ))}
                      {videoJob.captionsUrl && (
                        <a className="dash-btn sm" href={videoJob.captionsUrl} target="_blank" rel="noreferrer">Download SRT captions</a>
                      )}
                    </div>
                  )}
                  {videoJobs.length > 0 && (
                    <div className="dash-card">
                      <h3>Previous exports</h3>
                      <ul className="finding-list">
                        {videoJobs.slice(0, 8).map((j: any) => (
                          <li key={j.id}>
                            <div>
                              <strong>{j.status}</strong> · {j.formats?.join(' + ')} · {fmtDate(j.createdAt)}
                              {j.error ? ` · ${j.error}` : ''}
                            </div>
                            <div className="dash-rec-actions">
                              {(j.outputs || []).map((o: any) => (
                                <a key={o.format} className="dash-btn sm" href={o.url} target="_blank" rel="noreferrer">{o.format}</a>
                              ))}
                              {j.captionsUrl && <a className="dash-btn sm" href={j.captionsUrl} target="_blank" rel="noreferrer">SRT</a>}
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              )}

              {editorTab === 'links' && (
                <>
                  <div className="dash-field-row">
                    <h3>Links the agent can hand over as cards</h3>
                    <button
                      type="button"
                      className="dash-btn sm"
                      onClick={() => setForm({ ...form, links: [...form.links, { label: '', url: '' }] })}
                    >
                      + Add link
                    </button>
                  </div>
                  {form.links.length === 0 && <div className="dash-empty small">No links yet. Add pricing, sign-up or a help center.</div>}
                  {form.links.map((l, i) => (
                    <div className="dash-link-row" key={i}>
                      <input
                        placeholder="Label (Pricing)"
                        value={l.label}
                        onChange={(e) => {
                          const links = [...form.links];
                          links[i] = { ...links[i], label: e.target.value };
                          setForm({ ...form, links });
                        }}
                      />
                      <input
                        placeholder="https://yourproduct.com/pricing"
                        value={l.url}
                        onChange={(e) => {
                          const links = [...form.links];
                          links[i] = { ...links[i], url: e.target.value };
                          setForm({ ...form, links });
                        }}
                      />
                      <button
                        type="button"
                        className="dash-btn sm danger"
                        onClick={() => setForm({ ...form, links: form.links.filter((_, j) => j !== i) })}
                      >
                        ×
                      </button>
                    </div>
                  ))}

                  {editingFlow && (
                    <div className="dash-inline-panel">
                      <div className="dash-inline-title">Personalized demo link (per lead)</div>
                      <p className="dash-muted small">
                        Fill in what you know about the lead. Remona personalizes the opening line, CTA and buyer context for this link.
                        Use <code>{'{name}'}</code>, <code>{'{company}'}</code>, <code>{'{plan}'}</code> or <code>{'{goal}'}</code> in the opening/headline if you want exact placement.
                      </p>
                      <div className="dash-grid2">
                        <label className="dash-field">
                          <span>Name</span>
                          <input value={personalizeForm.name} onChange={(e) => setPersonalizeForm({ ...personalizeForm, name: e.target.value })} placeholder="Ana Petrovic" />
                        </label>
                        <label className="dash-field">
                          <span>Company</span>
                          <input value={personalizeForm.company} onChange={(e) => setPersonalizeForm({ ...personalizeForm, company: e.target.value })} placeholder="Acme Inc." />
                        </label>
                        <label className="dash-field">
                          <span>Email</span>
                          <input value={personalizeForm.email} onChange={(e) => setPersonalizeForm({ ...personalizeForm, email: e.target.value })} placeholder="ana@acme.com" />
                        </label>
                        <label className="dash-field">
                          <span>Plan / interest</span>
                          <input value={personalizeForm.plan} onChange={(e) => setPersonalizeForm({ ...personalizeForm, plan: e.target.value })} placeholder="Pro plan" />
                        </label>
                      </div>
                      <label className="dash-field">
                        <span>Goal for this demo</span>
                        <input value={personalizeForm.goal} onChange={(e) => setPersonalizeForm({ ...personalizeForm, goal: e.target.value })} placeholder="Create the first invoice and send a reminder" />
                      </label>
                      <div className="dash-rec-actions">
                        <button type="button" className="dash-btn primary sm" onClick={() => void createPersonalizedLink()} disabled={personalizeBusy}>
                          {personalizeBusy ? 'Generating…' : 'Generate personalized link'}
                        </button>
                        {personalizeUrl && (
                          <>
                            <input readOnly value={personalizeUrl} style={{ flex: 1, minWidth: 240 }} />
                            <button type="button" className="dash-btn sm" onClick={() => void copy(personalizeUrl, 'Personalized link copied')}>
                              Copy link
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  )}

                  {editingFlow && (
                    <div className="dash-inline-panel">
                      <div className="dash-inline-title">Meeting host mode (Meet / Zoom / Teams)</div>
                      <p className="dash-muted small">
                        Open this page during the call: copy the link, share the tab with the visitor, download the .ics or send it to Slack.
                      </p>
                      <div className="dash-link-row">
                        <input
                          readOnly
                          value={`${origin}/meet/${encodeURIComponent(editingFlow.slug || editingFlow.token)}`}
                        />
                        <a
                          className="dash-btn sm"
                          href={`/meet/${encodeURIComponent(editingFlow.slug || editingFlow.token)}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Open
                        </a>
                        <button
                          type="button"
                          className="dash-btn sm"
                          onClick={() =>
                            void copy(`${origin}/meet/${encodeURIComponent(editingFlow.slug || editingFlow.token)}`, 'Host link copied')
                          }
                        >
                          Copy
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="dash-inline-panel">
                    <div className="dash-inline-title">Named share links (track which place brings people)</div>
                    {editingFlow ? (
                      <>
                        <div className="dash-link-row share-link-create">
                          <input
                            placeholder="e.g. Weekly email, Instagram ad, Help centre"
                            value={newLinkName}
                            onChange={(e) => setNewLinkName(e.target.value)}
                          />
                          <select
                            value={newLinkExpiry}
                            onChange={(e) => setNewLinkExpiry(e.target.value)}
                            aria-label="Link expiry"
                          >
                            <option value="">No expiry</option>
                            <option value="1">1 hour</option>
                            <option value="24">24 hours</option>
                            <option value="168">7 days</option>
                            <option value="720">30 days</option>
                          </select>
                          <button type="button" className="dash-btn" onClick={() => void createShareLink()} disabled={!newLinkName.trim()}>
                            New link
                          </button>
                        </div>
                        <label className="dash-field checkbox inline" style={{ margin: '8px 0' }}>
                          <input
                            type="checkbox"
                            checked={newLinkSigned}
                            onChange={(e) => setNewLinkSigned(e.target.checked)}
                          />
                          <span>Sign the link (HMAC signature; expires after 7 days if no expiry is selected)</span>
                        </label>
                        {shareLinks.length > 0 && (
                          <table className="dash-table compact share-links-table">
                            <thead>
                              <tr>
                                <th>Name</th>
                                <th>Access</th>
                                <th>Address</th>
                                <th>Activity</th>
                                <th />
                              </tr>
                            </thead>
                            <tbody>
                              {shareLinks.map((l) => {
                                const ls = sessions.filter((s) =>
                                  s.linkCode ? s.linkCode === l.code : s.source?.utm_source === l.name
                                );
                                const secs = ls.reduce((a, s) => a + (s.durationSeconds || 0), 0);
                                const rated = ls.filter((s) => typeof s.rating === 'number');
                                const computedAvg = rated.length
                                  ? Number((rated.reduce((a, s) => a + (s.rating || 0), 0) / rated.length).toFixed(1))
                                  : null;
                                const sessionsCount = l.sessions ?? ls.length;
                                const minutes = l.minutes ?? Math.round((secs / 60) * 10) / 10;
                                const avg = l.avg_rating ?? computedAvg;
                                return (
                                  <tr key={l.id}>
                                    <td>
                                      <div>{l.name}</div>
                                      {l.crm && (
                                        <div className="dash-muted small">
                                          {[l.crm.provider, l.crm.event, l.personalization?.company || l.personalization?.email]
                                            .filter(Boolean)
                                            .join(' · ')}
                                        </div>
                                      )}
                                    </td>
                                    <td>
                                      <div className="share-link-access">
                                        {l.crm && <span className="dash-badge subtle">CRM</span>}
                                        {l.signed && <span className="dash-badge subtle">signed</span>}
                                        {l.revoked && <span className="dash-badge subtle fail">revoked</span>}
                                        {l.expiresAt ? (
                                          <span className={`dash-badge subtle ${l.expired ? 'fail' : ''}`}>
                                            {l.expired ? 'expired' : `expires ${new Date(l.expiresAt).toLocaleDateString()}`}
                                          </span>
                                        ) : (
                                          <span className="dash-muted small">no expiry</span>
                                        )}
                                      </div>
                                    </td>
                                    <td>
                                      <code className="share-link-url" title={l.url || `${origin}/l/${l.code}`}>
                                        {origin}/l/{l.code}
                                      </code>
                                    </td>
                                    <td>
                                      <div className="share-link-stats">
                                        <span>{l.clicks} clicks</span>
                                        <span>{sessionsCount} sessions</span>
                                        <span>{minutes} min</span>
                                        {avg != null && <span>★ {avg.toFixed(1)}</span>}
                                      </div>
                                    </td>
                                    <td>
                                      <div className="share-link-actions">
                                        {!l.revoked && !l.expired && (
                                          <button
                                            type="button"
                                            className="dash-btn sm"
                                            onClick={() => void copy(l.url || `${origin}/l/${l.code}`, 'Link copied')}
                                          >
                                            Copy
                                          </button>
                                        )}
                                        {!l.revoked && (
                                          <button type="button" className="dash-btn sm" onClick={() => void renameShareLink(l)}>
                                            Rename
                                          </button>
                                        )}
                                        {!l.revoked && (
                                          <button type="button" className="dash-btn sm danger" onClick={() => void revokeShareLink(l)}>
                                            Revoke
                                          </button>
                                        )}
                                        <button type="button" className="dash-btn sm danger" onClick={() => void removeShareLink(l.id)}>
                                          ×
                                        </button>
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        )}
                      </>
                    ) : (
                      <div className="dash-muted">Save the demo, then create share links.</div>
                    )}
                  </div>
                </>
              )}
              {editorTab === 'localizations' && (
                <>
                  <div className="dash-section-head">
                    <h3>Localization Studio</h3>
                    <div className="dash-rec-actions">
                      <button
                        type="button"
                        className="dash-btn sm"
                        onClick={() => editingFlow && void reloadLocalizations(editingFlow.id)}
                      >
                        Refresh
                      </button>
                    </div>
                  </div>
                  <p className="dash-muted small">
                    One demo, many languages: translated script, TTS preview, captions, localized screenshots, RTL direction and localized links.
                    Configure an LLM for automatic translation, or create a source draft and edit the script below.
                  </p>
                  {editingFlow ? (
                    <>
                      <div className="dash-inline-panel loc-create">
                        <div className="dash-inline-title">New localization</div>
                        <div className="dash-grid2">
                          <label className="dash-field">
                            <span>Language</span>
                            <select
                              value={localizationForm.language}
                              onChange={(e) => setLocalizationForm({ ...localizationForm, language: e.target.value })}
                            >
                              {localizationLanguages.map((lang) => (
                                <option key={lang} value={lang}>{lang}</option>
                              ))}
                            </select>
                          </label>
                          <label className="dash-field">
                            <span>Voice profile (optional)</span>
                            <select
                              value={localizationForm.voiceProfileId}
                              onChange={(e) => setLocalizationForm({ ...localizationForm, voiceProfileId: e.target.value })}
                            >
                              <option value="">Auto / system default voice</option>
                              {voiceProfiles.map((p: any) => (
                                <option key={p.id} value={p.id}>{p.name} · {p.engine} · {p.language}</option>
                              ))}
                            </select>
                          </label>
                        </div>
                        <label className="dash-field">
                          <span>Label (optional)</span>
                          <input
                            value={localizationForm.label}
                            onChange={(e) => setLocalizationForm({ ...localizationForm, label: e.target.value })}
                            placeholder="Spanish launch, Arabic Gulf..."
                          />
                        </label>
                        <label className="dash-field checkbox inline">
                          <input
                            type="checkbox"
                            checked={localizationForm.screenshots}
                            onChange={(e) => setLocalizationForm({ ...localizationForm, screenshots: e.target.checked })}
                          />
                          <span>Create localized UI screenshots by overlaying translated titles/captions on each demo screen</span>
                        </label>
                        <label className="dash-field checkbox inline">
                          <input
                            type="checkbox"
                            checked={localizationForm.createLink}
                            onChange={(e) => setLocalizationForm({ ...localizationForm, createLink: e.target.checked })}
                          />
                          <span>Create a localized share link automatically</span>
                        </label>
                        <div className="dash-hint">
                          TTS languages: {localizationTts.enabled && localizationTts.languages?.length ? localizationTts.languages.join(', ') : 'not available on this server'}.
                          Automatic translation uses the configured LLM; without it, the source copy is created as an editable draft.
                        </div>
                        <div className="dash-rec-actions">
                          <button
                            type="button"
                            className="dash-btn primary sm"
                            onClick={(e) => void createLocalization(e)}
                            disabled={localizationBusy === 'create'}
                          >
                            {localizationBusy === 'create' ? 'Creating…' : 'Create localization'}
                          </button>
                        </div>
                      </div>
                      {localizationMessage && <div className="dash-muted small loc-message">{localizationMessage}</div>}
                      {localizations.length === 0 ? (
                        <div className="dash-empty small">No localized variants yet. Add a language above to translate the script and create a localized link.</div>
                      ) : (
                        <ul className="loc-list">
                          {localizations.map((loc: any) => {
                            const draft = localizationDrafts[loc.id] || {
                              opening: loc.opening || '',
                              headline: loc.headline || '',
                              ctaLabel: loc.ctaLabel || '',
                              stepsText: (loc.steps || []).map((step: any) => step.say || '').join('\n'),
                              screens: (loc.screens || []).map((screen: any) => ({
                                id: screen.id || '',
                                title: screen.title || '',
                                caption: screen.caption || '',
                                text: screen.text || '',
                              })),
                            };
                            const busy = Boolean(localizationBusy) && localizationBusy.endsWith(`:${loc.id}`);
                            const shots = (loc.screens || []).filter((screen: any) => screen.image).slice(0, 4);
                            return (
                              <li key={loc.id} className="loc-card">
                                <div className="loc-head">
                                  <div>
                                    <strong>{loc.label || loc.language}</strong>{' '}
                                    <span className="dash-badge subtle">{loc.language}</span>{' '}
                                    {loc.dir === 'rtl' && <span className="dash-badge subtle">RTL</span>}{' '}
                                    <span className="dash-badge subtle">{loc.translationSource}</span>{' '}
                                    {loc.ttsReady && <span className="dash-badge subtle ok">TTS ready</span>}
                                  </div>
                                  <div className="dash-rec-actions">
                                    <button
                                      type="button"
                                      className="dash-btn sm"
                                      onClick={() => void previewLocalization(loc)}
                                      disabled={busy}
                                    >
                                      Preview TTS
                                    </button>
                                    <button
                                      type="button"
                                      className="dash-btn sm"
                                      onClick={() => void renderLocalizationVideo(loc)}
                                      disabled={busy}
                                    >
                                      Render video
                                    </button>
                                    <button
                                      type="button"
                                      className="dash-btn sm danger"
                                      onClick={() => void deleteLocalization(loc)}
                                      disabled={busy}
                                    >
                                      Delete
                                    </button>
                                  </div>
                                </div>
                                <div className="loc-links">
                                  {(loc.links || []).map((link: any) => (
                                    <span className="loc-link-row" key={link.id}>
                                      <button
                                        type="button"
                                        className="dash-btn sm"
                                        onClick={() => void copy(link.url || `${origin}/l/${link.code}`, 'Localized link copied')}
                                      >
                                        Copy link
                                      </button>
                                      <a className="dash-btn sm" href={link.url || `${origin}/l/${link.code}`} target="_blank" rel="noreferrer">
                                        Open
                                      </a>
                                    </span>
                                  ))}
                                  <button
                                    type="button"
                                    className="dash-btn sm"
                                    onClick={() => void createLocalizationLink(loc)}
                                    disabled={busy}
                                  >
                                    New link
                                  </button>
                                  {loc.captionsUrl && (
                                    <a className="dash-btn sm" href={loc.captionsUrl} target="_blank" rel="noreferrer">
                                      SRT captions
                                    </a>
                                  )}
                                  {loc.videoJobId && <span className="dash-muted small">Video job {loc.videoJobId}</span>}
                                </div>
                                {shots.length > 0 && (
                                  <div className="loc-thumbs">
                                    {shots.map((screen: any, index: number) => (
                                      <a key={index} href={screen.image} target="_blank" rel="noreferrer">
                                        <img src={screen.image} alt={screen.title || `Localized screen ${index + 1}`} />
                                      </a>
                                    ))}
                                  </div>
                                )}
                                <details className="loc-editor">
                                  <summary className="dash-muted small">
                                    Edit translated script and screens ({loc.translationSource})
                                  </summary>
                                  <div className="dash-grid2" style={{ marginTop: 10 }}>
                                    <label className="dash-field">
                                      <span>Opening</span>
                                      <textarea
                                        rows={3}
                                        value={draft.opening}
                                        onChange={(e) => updateLocalizationDraft(loc.id, { opening: e.target.value })}
                                      />
                                    </label>
                                    <label className="dash-field">
                                      <span>Headline</span>
                                      <textarea
                                        rows={3}
                                        value={draft.headline}
                                        onChange={(e) => updateLocalizationDraft(loc.id, { headline: e.target.value })}
                                      />
                                    </label>
                                  </div>
                                  <label className="dash-field">
                                    <span>CTA label</span>
                                    <input
                                      value={draft.ctaLabel}
                                      onChange={(e) => updateLocalizationDraft(loc.id, { ctaLabel: e.target.value })}
                                    />
                                  </label>
                                  <label className="dash-field">
                                    <span>Script steps (one spoken line per step)</span>
                                    <textarea
                                      rows={5}
                                      value={draft.stepsText}
                                      onChange={(e) => updateLocalizationDraft(loc.id, { stepsText: e.target.value })}
                                    />
                                  </label>
                                  {(draft.screens || []).map((screen: any, index: number) => (
                                    <div className="loc-screen-edit" key={index}>
                                      <div className="dash-muted small">
                                        Screen {index + 1}
                                        {loc.screens?.[index]?.id ? ` · ${loc.screens[index].id}` : ''}
                                      </div>
                                      <div className="dash-grid2">
                                        <label className="dash-field">
                                          <span>Title</span>
                                          <input
                                            value={screen.title}
                                            onChange={(e) => {
                                              const next = [...(draft.screens || [])];
                                              next[index] = { ...next[index], title: e.target.value };
                                              updateLocalizationDraft(loc.id, { screens: next });
                                            }}
                                          />
                                        </label>
                                        <label className="dash-field">
                                          <span>Caption</span>
                                          <input
                                            value={screen.caption}
                                            onChange={(e) => {
                                              const next = [...(draft.screens || [])];
                                              next[index] = { ...next[index], caption: e.target.value };
                                              updateLocalizationDraft(loc.id, { screens: next });
                                            }}
                                          />
                                        </label>
                                      </div>
                                      <label className="dash-field">
                                        <span>Screen notes / narration</span>
                                        <textarea
                                          rows={2}
                                          value={screen.text}
                                          onChange={(e) => {
                                            const next = [...(draft.screens || [])];
                                            next[index] = { ...next[index], text: e.target.value };
                                            updateLocalizationDraft(loc.id, { screens: next });
                                          }}
                                        />
                                      </label>
                                    </div>
                                  ))}
                                  <div className="dash-rec-actions">
                                    <button
                                      type="button"
                                      className="dash-btn sm primary"
                                      onClick={() => void saveLocalization(loc)}
                                      disabled={busy}
                                    >
                                      {busy ? 'Saving…' : 'Save translations'}
                                    </button>
                                  </div>
                                </details>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </>
                  ) : (
                    <div className="dash-muted small">Save the demo first, then add localized variants.</div>
                  )}
                </>
              )}
            </form>
            {editorPreview && (
              <aside className="dash-editor-preview" aria-label="Live demo preview">
                <div className="dash-preview-head">
                  <div>
                    <strong>Live preview</strong>
                    <span className="dash-badge subtle">
                      {form.mode === 'mapped' ? 'Mapped' : 'Live'} · {form.status}
                    </span>
                  </div>
                  {editingFlow && (
                    <a
                      className="dash-inline-link"
                      href={`/d/${encodeURIComponent(form.slug || editingFlow.slug || editingFlow.token)}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Open ↗
                    </a>
                  )}
                </div>
                <div
                  className="dash-preview-stage"
                  style={
                    {
                      '--preview-brand': form.brandColor || '#ff9a3c',
                      '--preview-accent': form.brandAccent || '#6366f1',
                    } as React.CSSProperties
                  }
                >
                  <div className="dash-preview-browser-bar" aria-hidden>
                    <span />
                    <span />
                    <span />
                  </div>
                  <div className={`dash-preview-card theme-${form.theme || 'dark'}`}>
                    {form.brandLogo ? (
                      <img
                        className="dash-preview-logo"
                        src={form.brandLogo}
                        alt=""
                        onError={(e) => {
                          e.currentTarget.style.display = 'none';
                        }}
                      />
                    ) : (
                      <div className="dash-preview-orb">
                        {String(form.name || form.product || 'R').slice(0, 1).toUpperCase()}
                      </div>
                    )}
                    <div className="dash-preview-kicker">{form.product || form.name || 'Your product'}</div>
                    <h3>
                      {form.headline ||
                        `Let ${form.presenter || 'Remona'} show you around ${form.product || form.name || 'your product'}`}
                    </h3>
                    <p className="dash-preview-opening">
                      {form.opening || 'The opening line appears here as the agent starts speaking.'}
                    </p>
                    <div className="dash-preview-bubble">
                      <b>{form.presenter || 'Remona'}</b>
                      <span>{form.opening || 'Hi! Want a quick tour?'}</span>
                    </div>
                    {(form.ctaLabel || form.ctaUrl) && (
                      <div className="dash-preview-cta">{form.ctaLabel || 'Get started'} →</div>
                    )}
                    {form.brandTagline && <div className="dash-preview-tagline">{form.brandTagline}</div>}
                  </div>
                  <div className="dash-preview-meta">
                    <span>{String(form.language || 'en').toUpperCase()}</span>
                    <span>
                      {(form.screens || []).length} screen{(form.screens || []).length === 1 ? '' : 's'}
                    </span>
                    <span>{form.maxMinutes || '8'} min</span>
                    <span>{Number((form.knowledge || '').length).toLocaleString()} chars knowledge</span>
                  </div>
                </div>
                <div className="dash-preview-foot">
                  <div className="dash-preview-url">
                    /d/{form.slug || editingFlow?.token || 'preview'}
                  </div>
                  <p className="dash-muted small">
                    Preview reflects unsaved form changes. Save to publish; autosave keeps drafts current.
                  </p>
                </div>
              </aside>
            )}
            </div>
              </Tabs.Panel>
            </Tabs.Root>
          </>
        )}

        {view === 'ops' && (
          <>
            <header className="dash-head">
              <div>
                <h1>Operations</h1>
                <p className="dash-sub">Live sessions, conversion drop alerts and retry queues for video, email and CRM deliveries.</p>
              </div>
              <div className="dash-head-actions">
                <label className="dash-field inline ops-auto">
                  <input type="checkbox" checked={opsAuto} onChange={(e) => setOpsAuto(e.target.checked)} />
                  <span>Auto-refresh 5s</span>
                </label>
                <button type="button" className="dash-btn ghost" onClick={() => void reloadOps()} disabled={opsLoading}>
                  {opsLoading ? 'Refreshing…' : 'Refresh'}
                </button>
              </div>
            </header>
            {opsError && <div className="dash-banner err">{opsError}</div>}
            {opsMessage && <div className="dash-banner">{opsMessage}</div>}
            {!opsData ? (
              <div className="dash-empty">Loading operations overview…</div>
            ) : (
              <>
                <div className="ops-summary-grid">
                  <div className="ops-summary-card">
                    <span>Live sessions</span>
                    <strong>{opsData.summary?.activeSessions ?? 0}</strong>
                    <small>{opsData.summary?.activeDemos ?? 0} active demo{opsData.summary?.activeDemos === 1 ? '' : 's'}</small>
                  </div>
                  <div className="ops-summary-card">
                    <span>Sessions · last hour</span>
                    <strong>{opsData.summary?.sessionsLastHour ?? 0}</strong>
                    <small>all demos in this workspace</small>
                  </div>
                  <div className={`ops-summary-card ${(opsData.summary?.alerts || 0) > 0 ? 'warn' : ''}`}>
                    <span>Conversion alerts</span>
                    <strong>{opsData.summary?.alerts ?? 0}</strong>
                    <small>{opsData.summary?.criticalAlerts ?? 0} critical</small>
                  </div>
                  <div className={`ops-summary-card ${(opsData.summary?.queueFailed || 0) > 0 ? 'warn' : ''}`}>
                    <span>Queue failures</span>
                    <strong>{opsData.summary?.queueFailed ?? 0}</strong>
                    <small>{opsData.summary?.queueQueued ?? 0} queued · {opsData.summary?.queueRunning ?? 0} running</small>
                  </div>
                </div>

                <section className="dash-card ops-alerts-card">
                  <div className="dash-section-head">
                    <div>
                      <h3>Conversion drop alerts</h3>
                      <p className="dash-muted small">
                        Compares ended sessions in the last {opsData.conversion?.windowHours ?? 24}h with the previous {opsData.conversion?.baselineHours ?? 24}h.
                        Alerts fire with at least {opsData.conversion?.thresholds?.minSessions ?? 5} sessions per window and a {Math.round((opsData.conversion?.thresholds?.dropThreshold ?? 0.15) * 100)} point drop.
                      </p>
                    </div>
                    <span className={`dash-badge subtle ${(opsData.conversion?.alerts?.length || 0) > 0 ? 'warn' : 'ok'}`}>
                      {(opsData.conversion?.alerts?.length || 0) > 0 ? `${opsData.conversion.alerts.length} alert${opsData.conversion.alerts.length === 1 ? '' : 's'}` : 'Healthy'}
                    </span>
                  </div>
                  {(opsData.conversion?.alerts || []).length === 0 ? (
                    <div className="dash-empty">No conversion drop detected in the current window.</div>
                  ) : (
                    <div className="ops-alert-list">
                      {opsData.conversion.alerts.map((alert: any) => (
                        <article key={alert.id} className={`ops-alert-item ${alert.severity}`}>
                          <div className="ops-alert-head">
                            <strong>{alert.demoName}</strong>
                            <span className={`dash-badge subtle ${alert.severity === 'critical' ? 'fail' : 'warn'}`}>{alert.severity}</span>
                          </div>
                          <p>{alert.message}</p>
                          <div className="ops-alert-stats">
                            <span>
                              Recent: {alert.recent.conversions}/{alert.recent.sessions} ({Math.round(alert.recent.rate * 100)}%)
                            </span>
                            <span>
                              Baseline: {alert.baseline.conversions}/{alert.baseline.sessions} ({Math.round(alert.baseline.rate * 100)}%)
                            </span>
                            <span>Drop: {Math.round(alert.drop * 100)} points</span>
                          </div>
                        </article>
                      ))}
                    </div>
                  )}
                </section>

                <section className="dash-card">
                  <div className="dash-section-head">
                    <div>
                      <h3>Live monitoring</h3>
                      <p className="dash-muted small">Sessions currently in progress, with elapsed time, current stage and the latest message.</p>
                    </div>
                    <span className="dash-badge subtle">{opsData.live?.activeCount ?? 0} active</span>
                  </div>
                  {(opsData.live?.sessions || []).length === 0 ? (
                    <div className="dash-empty">No live sessions right now. New sessions appear here within a few seconds.</div>
                  ) : (
                    <div className="ops-live-list">
                      {opsData.live.sessions.map((session: any) => (
                        <article className="ops-live-item" key={session.id}>
                          <div className="ops-live-main">
                            <div className="ops-live-head">
                              <strong>{session.visitor?.name || session.visitor?.email || 'Anonymous visitor'}</strong>
                              <span className="dash-badge subtle">{session.intent} · {session.score}</span>
                              <span className="dash-badge subtle">{fmtDuration(session.elapsedSeconds)}</span>
                              {session.leadCaptured && <span className="dash-badge verified">Lead captured</span>}
                            </div>
                            <div className="dash-muted small">
                              {session.demoName} · stage: {session.stage} · {session.turns} messages
                              {session.visitor?.company ? ` · ${session.visitor.company}` : ''}
                              {session.visitor?.email ? ` · ${session.visitor.email}` : ''}
                            </div>
                            {session.lastMessage && (
                              <p className="ops-live-message">
                                <strong>{session.lastMessage.role === 'assistant' ? 'Agent' : session.lastMessage.role === 'user' ? 'Visitor' : session.lastMessage.role}:</strong>{' '}
                                {session.lastMessage.text}
                              </p>
                            )}
                          </div>
                        </article>
                      ))}
                    </div>
                  )}
                </section>

                <section className="dash-card">
                  <div className="dash-section-head">
                    <div>
                      <h3>Queue dashboard</h3>
                      <p className="dash-muted small">
                        Video renders, email drafts and CRM deliveries that are queued, running or failed. Retry failed items after fixing the upstream issue.
                      </p>
                    </div>
                    <span className="dash-badge subtle">
                      {opsData.queue?.totals?.total ?? 0} queued/failed
                    </span>
                  </div>
                  {(['video', 'email', 'crm'] as const).map((kind) => {
                    const kindItems = (opsData.queue?.items || []).filter((item: any) => item.kind === kind);
                    const kindCounts = opsData.queue?.byKind?.[kind];
                    const kindTitle = kind === 'video' ? 'Video jobs' : kind === 'email' ? 'Email deliveries' : 'CRM deliveries';
                    return (
                      <div className="ops-queue-group" key={kind}>
                        <div className="ops-queue-head">
                          <h4>{kindTitle}</h4>
                          <span className="dash-muted small">
                            {(kindCounts?.queued || 0)} queued · {(kindCounts?.running || 0)} running · {(kindCounts?.failed || 0)} failed
                            {kind === 'video' && opsData.queue?.videoWorker ? ` · worker ${opsData.queue.videoWorker.mode}` : ''}
                          </span>
                        </div>
                        {kindItems.length === 0 ? (
                          <div className="dash-empty">Nothing in this queue.</div>
                        ) : (
                          <div className="ops-queue-list">
                            {kindItems.map((item: any) => (
                              <article className="ops-queue-item" key={item.id}>
                                <div>
                                  <div className="ops-queue-title">
                                    <strong>{item.label}</strong>
                                    <span className={`dash-badge subtle ${item.status === 'failed' ? 'fail' : item.status === 'running' ? 'ok' : 'warn'}`}>
                                      {item.status}
                                    </span>
                                    {item.attempts ? <span className="dash-muted small">attempt {item.attempts}</span> : null}
                                  </div>
                                  {item.detail && <div className="dash-muted small">{item.detail}</div>}
                                  {item.error && <div className="ops-queue-error">{item.error}</div>}
                                  <div className="dash-muted small">created {fmtDate(item.createdAt)}</div>
                                </div>
                                {item.retryable && (
                                  <button
                                    type="button"
                                    className="dash-btn sm primary"
                                    onClick={() => void retryOpsItem(item)}
                                    disabled={opsBusy === item.id}
                                  >
                                    {opsBusy === item.id ? 'Retrying…' : 'Retry'}
                                  </button>
                                )}
                              </article>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </section>
              </>
            )}
          </>
        )}

        {view === 'sessions' && (
          <>
            <header className="dash-head">
              <div>
                <h1>Sessions</h1>
                <p className="dash-sub">Every call: what they wanted, what they saw and the conversation.</p>
              </div>
              <div className="dash-head-actions">
                <button type="button" className="dash-btn ghost" onClick={() => void reloadSessions()}>
                  Refresh
                </button>
                <button type="button" className="dash-btn" onClick={() => void exportSessions('csv')}>
                  Export CSV
                </button>
                <button type="button" className="dash-btn" onClick={() => void exportSessions('json')}>
                  Export JSON
                </button>
              </div>
            </header>
            <div className="dash-filters">
              <label className="dash-field inline">
                <span>Search sessions</span>
                <input
                  type="search"
                  value={sessionQuery}
                  onChange={(e) => setSessionQuery(e.target.value)}
                  placeholder="Visitor, email, summary, source…"
                  aria-label="Search sessions"
                />
              </label>
              <label className="dash-field inline">
                <span>Demo</span>
                <select value={sessionDemo} onChange={(e) => setSessionDemo(e.target.value)}>
                  <option value="">All demos</option>
                  {flows.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="dash-field inline">
                <span>Status</span>
                <select value={sessionStatus} onChange={(e) => setSessionStatus(e.target.value)}>
                  <option value="">All sessions</option>
                  <option value="lead">With email / lead</option>
                  <option value="ready">Ready for a call</option>
                  <option value="completed">Completed</option>
                  <option value="live">Active / live</option>
                </select>
              </label>
              <label className="dash-field inline">
                <span>Sort</span>
                <select value={sessionSort} onChange={(e) => setSessionSort(e.target.value)}>
                  <option value="newest">Newest first</option>
                  <option value="longest">Longest first</option>
                  <option value="rating">Best rated</option>
                </select>
              </label>
              {(sessionQuery || sessionDemo || sessionStatus || sessionSort !== 'newest') && (
                <button
                  type="button"
                  className="dash-btn sm ghost"
                  onClick={() => {
                    setSessionQuery('');
                    setSessionDemo('');
                    setSessionStatus('');
                    setSessionSort('newest');
                  }}
                >
                  Clear filters
                </button>
              )}
              <label className="dash-field checkbox inline">
                <input type="checkbox" checked={showAllSessions} onChange={(e) => setShowAllSessions(e.target.checked)} />
                <span>Show sessions from all demos (limit 500)</span>
              </label>
            </div>
            <div className="dash-card table-wrap">
              {sessionsFiltered.length === 0 ? (
                <div className="dash-empty">
                  {sessions.length === 0 ? (
                    'No sessions yet. Open a demo and start a call.'
                  ) : (
                    <>
                      No sessions match these filters.{' '}
                      <button
                        type="button"
                        className="dash-inline-link"
                        onClick={() => {
                          setSessionQuery('');
                          setSessionDemo('');
                          setSessionStatus('');
                          setSessionSort('newest');
                        }}
                      >
                        Clear filters
                      </button>
                    </>
                  )}
                </div>
              ) : (
                <table className="dash-table">
                  <thead>
                    <tr>
                      <th>Start</th>
                      <th>Demo</th>
                      <th>Visitor</th>
                      <th>Source</th>
                      <th>Length</th>
                      <th>Summary</th>
                      <th>Rating</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sessionsFiltered.map((s) => (
                      <tr key={s.id} className="clickable" onClick={() => setSelectedSession(s)}>
                        <td className="nowrap">{fmtDate(s.startedAt || s.createdAt)}</td>
                        <td>{flowName(s.flowId)}</td>
                        <td>
                          {s.visitor?.email || s.lead?.email || '—'}
                          {s.visitor?.name ? ` (${s.visitor.name})` : ''}
                          {s.visitor?.id ? ` · ${s.visitor.id}` : ''}
                        </td>
                        <td>{s.source?.utm_source || '—'}</td>
                        <td>{fmtDuration(s.durationSeconds)}</td>
                        <td className="summary-cell">{s.summary || '—'}</td>
                        <td>{s.rating ? `${s.rating}★` : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            <div className="dash-muted dash-result-count">
              Showing {sessionsFiltered.length} of {sessions.length} session{sessions.length === 1 ? '' : 's'}
              {showAllSessions ? ' (latest 500 loaded)' : ''}.
            </div>
          </>
        )}

        {view === 'meetings' && (
          <>
            <header className="dash-head">
              <div>
                <h1>Meetings</h1>
                <p className="dash-sub">
                  Schedule the browser bot to join Google Meet, Zoom, Teams or any meeting URL. The bot joins as a named participant
                  and can optionally post a chat message, speak a greeting through the bot microphone and request screen sharing.
                </p>
              </div>
              <div className="dash-head-actions">
                <button type="button" className="dash-btn ghost" onClick={() => void reloadMeetings()}>Refresh</button>
              </div>
            </header>
            {meetingMessage && <div className="dash-banner">{meetingMessage}</div>}
            <div className="dash-grid2 cards">
              <section className="dash-card">
                <h3>Schedule a meeting join</h3>
                <form className="dash-form" onSubmit={scheduleMeeting}>
                  <label className="dash-field">
                    <span>Demo to show</span>
                    <select
                      required
                      value={meetingForm.flowId}
                      onChange={(e) => setMeetingForm({ ...meetingForm, flowId: e.target.value })}
                    >
                      <option value="">Pick a demo…</option>
                      {flows.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="dash-grid2">
                    <label className="dash-field">
                      <span>Platform</span>
                      <select
                        value={meetingForm.platform}
                        onChange={(e) => setMeetingForm({ ...meetingForm, platform: e.target.value })}
                      >
                        <option value="meet">Google Meet</option>
                        <option value="zoom">Zoom</option>
                        <option value="teams">Microsoft Teams</option>
                        <option value="custom">Other / custom</option>
                      </select>
                    </label>
                    <label className="dash-field">
                      <span>Bot display name</span>
                      <input
                        value={meetingForm.displayName}
                        onChange={(e) => setMeetingForm({ ...meetingForm, displayName: e.target.value })}
                        placeholder="Remona"
                      />
                    </label>
                  </div>
                  <label className="dash-field">
                    <span>Meeting URL</span>
                    <input
                      required
                      type="url"
                      value={meetingForm.meetingUrl}
                      onChange={(e) => setMeetingForm({ ...meetingForm, meetingUrl: e.target.value })}
                      placeholder="https://meet.google.com/abc-defg-hij"
                    />
                  </label>
                  <div className="dash-grid2">
                    <label className="dash-field">
                      <span>Join at (local time)</span>
                      <input
                        required
                        type="datetime-local"
                        value={meetingForm.scheduledAt}
                        onChange={(e) => setMeetingForm({ ...meetingForm, scheduledAt: e.target.value })}
                      />
                    </label>
                    <label className="dash-field">
                      <span>Stay for (minutes)</span>
                      <input
                        type="number"
                        min={1}
                        max={120}
                        value={meetingForm.durationMinutes}
                        onChange={(e) => setMeetingForm({ ...meetingForm, durationMinutes: e.target.value })}
                      />
                    </label>
                  </div>
                  <label className="dash-field">
                    <span>Note (optional)</span>
                    <input
                      value={meetingForm.note}
                      onChange={(e) => setMeetingForm({ ...meetingForm, note: e.target.value })}
                      placeholder="Account name, host, context…"
                    />
                  </label>
                  <label className="dash-field">
                    <span>Chat message after joining (optional)</span>
                    <input
                      value={meetingForm.chatMessage}
                      onChange={(e) => setMeetingForm({ ...meetingForm, chatMessage: e.target.value })}
                      placeholder="Hi — Remona here. I can walk you through the demo."
                    />
                  </label>
                  <label className="dash-field">
                    <span>Spoken greeting via bot microphone (optional)</span>
                    <input
                      value={meetingForm.speakText}
                      onChange={(e) => setMeetingForm({ ...meetingForm, speakText: e.target.value })}
                      placeholder="Hi everyone, Remona joining with a quick demo."
                    />
                  </label>
                  <label className="dash-field checkbox">
                    <input
                      type="checkbox"
                      checked={meetingForm.shareScreen}
                      onChange={(e) => setMeetingForm({ ...meetingForm, shareScreen: e.target.checked })}
                    />
                    <span>Request screen share after joining (Chromium auto-selects Entire screen; best effort)</span>
                  </label>
                  <label className="dash-field checkbox">
                    <input
                      type="checkbox"
                      checked={meetingForm.transcribe}
                      onChange={(e) => setMeetingForm({ ...meetingForm, transcribe: e.target.checked })}
                    />
                    <span>Transcribe meeting audio (WebRTC audio → Whisper STT; confirm participants consent to recording/transcription)</span>
                  </label>
                  <div className="dash-rec-actions">
                    <button type="submit" className="dash-btn primary">Schedule bot join</button>
                  </div>
                  <div className="dash-hint">
                    The scheduler checks due meetings every {Math.max(1, Math.round((health?.meetingBot?.intervalMs || 15000) / 1000))}s. The
                    meeting host may still need to admit the bot from a waiting room.
                  </div>
                </form>
              </section>
              <section className="dash-card">
                <h3>Scheduled meetings ({meetings.length})</h3>
                {meetings.length === 0 ? (
                  <div className="dash-empty small">No meetings scheduled yet.</div>
                ) : (
                  <ul className="finding-list">
                    {meetings.map((m: any) => {
                      const flow = flows.find((f) => f.id === m.flowId);
                      const active = m.status === 'joining' || m.status === 'joined';
                      return (
                        <li key={m.id}>
                          <div style={{ minWidth: 0 }}>
                            <div>
                              <strong>{flow?.name || m.flowId}</strong>{' '}
                              <span className="dash-badge">{m.status}</span>
                            </div>
                            <div className="dash-muted small">
                              {m.platform} · {fmtDate(m.scheduledAt)} · {m.durationMinutes} min · bot: {m.displayName}
                            </div>
                            {m.meetingUrl && (
                              <div className="dash-muted small" style={{ overflowWrap: 'anywhere' }}>
                                {m.meetingUrl}
                              </div>
                            )}
                            {m.error && <div className="dash-muted small" style={{ color: 'var(--danger)' }}>{m.error}</div>}
                            {m.detail && <div className="dash-muted small">{m.detail}</div>}
                            {m.botActions && (
                              <div className="dash-muted small">
                                {(['chat', 'audio', 'screenShare', 'listen'] as const)
                                  .filter((k) => m.botActions[k])
                                  .map((k) => {
                                    const action = m.botActions[k];
                                    const label = k === 'chat' ? 'chat' : k === 'audio' ? 'audio' : k === 'listen' ? 'transcription' : 'screen share';
                                    return `${label}: ${action.ok ? 'ok' : `failed${action.error ? ` (${action.error})` : ''}`}`;
                                  })
                                  .join(' · ')}
                              </div>
                            )}
                            {m.transcript && (
                              <div className="dash-muted small" style={{ marginTop: 6 }}>
                                <span className="dash-badge">transcript: {m.transcript.status}</span>
                                {m.transcript.error && <div style={{ color: 'var(--danger)' }}>{m.transcript.error}</div>}
                                {m.transcript.text && (
                                  <details style={{ marginTop: 4 }}>
                                    <summary>Meeting transcript ({m.transcript.text.length} chars)</summary>
                                    <pre style={{ whiteSpace: 'pre-wrap', margin: '6px 0 0', fontSize: 12 }}>{m.transcript.text}</pre>
                                  </details>
                                )}
                                {m.summary && <div style={{ marginTop: 4 }}>Summary: {m.summary}</div>}
                                {m.handoff?.nextStep && <div style={{ marginTop: 2 }}>Next step: {m.handoff.nextStep}</div>}
                                {m.handoffDeliveries?.length > 0 && <div style={{ marginTop: 2 }}>Handoff deliveries: {m.handoffDeliveries.map((d: any) => `${d.provider}:${d.ok ? 'ok' : 'failed'}`).join(' · ')}</div>}
                              </div>
                            )}
                          </div>
                          <div className="dash-rec-actions" style={{ margin: 0, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                            {(m.status === 'scheduled' || m.status === 'ended' || m.status === 'failed') && !active && (
                              <button type="button" className="dash-btn sm primary" onClick={() => void meetingAction(m.id, 'join')}>
                                Join now
                              </button>
                            )}
                            {active && (
                              <button type="button" className="dash-btn sm" onClick={() => void meetingAction(m.id, 'stop')}>
                                Stop
                              </button>
                            )}
                            {m.status === 'scheduled' && (
                              <button type="button" className="dash-btn sm" onClick={() => void meetingAction(m.id, 'cancel')}>
                                Cancel
                              </button>
                            )}
                            <button type="button" className="dash-btn sm danger" onClick={() => void meetingAction(m.id, 'delete')}>
                              Delete
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            </div>
          </>
        )}

        {view === 'insights' && (
          <>
            <header className="dash-head">
              <div>
                <h1>Insights</h1>
                <p className="dash-sub">Totals over a period, without the team's own test calls.</p>
              </div>
              <div className="dash-head-actions">
                <label className="dash-field inline">
                  <span>Demo</span>
                  <select value={insightsDemo} onChange={(e) => setInsightsDemo(e.target.value)}>
                    <option value="">All demos</option>
                    {flows.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="dash-field inline">
                  <span>Period</span>
                  <select value={insightsDays} onChange={(e) => setInsightsDays(e.target.value)}>
                    <option value="7">7 days</option>
                    <option value="30">30 days</option>
                    <option value="90">90 days</option>
                    <option value="365">365 days</option>
                  </select>
                </label>
              </div>
            </header>
            {insightsLoading && !insights ? (
              <div className="dash-empty">Loading…</div>
            ) : insights ? (
              <>
                <div className="stat-grid">
                  <Stat label="Sessions started" value={insights.sessions_started} />
                  <Stat label="Sessions completed" value={insights.sessions_completed} />
                  <Stat label="Completion rate" value={`${insights.completion_rate ?? 0}%`} />
                  <Stat label="Minutes" value={insights.minutes} />
                  <Stat label="Avg length" value={fmtDuration(insights.average_length_seconds)} />
                  <Stat label="Emails left" value={insights.emails_left} />
                  <Stat label="Lead rate" value={`${insights.lead_rate ?? 0}%`} />
                  <Stat label="Ready for a call" value={insights.ready} />
                  <Stat label="Avg screens" value={insights.average_screens ?? 0} />
                  <Stat label="Avg rating" value={insights.average_rating ? `${insights.average_rating}★` : '—'} />
                  <Stat label="Recordings" value={insights.recordings ?? 0} />
                  <Stat label="Open findings" value={insights.findings?.open ?? 0} />
                </div>
                <section className="dash-card">
                  <div className="dash-section-head">
                    <h3>Launch traffic — getremona.com</h3>
                    <span className="dash-muted small">First-party pageviews, no cookies · not filtered by demo</span>
                  </div>
                  <div className="stat-grid">
                    <Stat label="Site pageviews" value={insights.site?.pageviews ?? 0} />
                    <Stat label="Demo requests" value={insights.claims?.total ?? 0} />
                  </div>
                  <div className="dash-grid2 cards">
                    <div>
                      <h4>Site visits by source</h4>
                      {(insights.site?.by_source || []).length === 0 ? (
                        <div className="dash-muted small">No pageviews recorded for this period yet.</div>
                      ) : (
                        <table className="dash-table compact">
                          <thead><tr><th>Source</th><th>Visits</th></tr></thead>
                          <tbody>
                            {(insights.site?.by_source || []).map((row: any) => (
                              <tr key={row.source}><td>{row.source}</td><td>{row.views}</td></tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                    <div>
                      <h4>Demo requests by source</h4>
                      {(insights.claims?.by_source || []).length === 0 ? (
                        <div className="dash-muted small">No demo requests recorded for this period yet.</div>
                      ) : (
                        <table className="dash-table compact">
                          <thead><tr><th>Source</th><th>Requests</th></tr></thead>
                          <tbody>
                            {(insights.claims?.by_source || []).map((row: any) => (
                              <tr key={row.source}><td>{row.source}</td><td>{row.claims}</td></tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  </div>
                  {(insights.site?.by_utm || []).length > 0 && (
                    <>
                      <h4>Site UTM breakdown</h4>
                      <table className="dash-table compact">
                        <thead><tr><th>Source</th><th>Medium</th><th>Campaign</th><th>Content</th><th>Visits</th></tr></thead>
                        <tbody>
                          {(insights.site?.by_utm || []).map((row: any, i: number) => (
                            <tr key={`${row.source}-${row.campaign}-${row.content}-${i}`}>
                              <td>{row.source || '—'}</td><td>{row.medium || '—'}</td><td>{row.campaign || '—'}</td><td>{row.content || '—'}</td><td>{row.views}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </>
                  )}
                  {(insights.claims?.by_utm || []).length > 0 && (
                    <>
                      <h4>Demo requests by UTM</h4>
                      <table className="dash-table compact">
                        <thead><tr><th>Source</th><th>Medium</th><th>Campaign</th><th>Content</th><th>Requests</th></tr></thead>
                        <tbody>
                          {(insights.claims?.by_utm || []).map((row: any, i: number) => (
                            <tr key={`${row.source}-${row.campaign}-${row.content}-${i}`}>
                              <td>{row.source || '—'}</td><td>{row.medium || '—'}</td><td>{row.campaign || '—'}</td><td>{row.content || '—'}</td><td>{row.claims}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </>
                  )}
                </section>
                {insights.ab && (
                  <section className="dash-card ab-experiment-card">
                    <div className="dash-section-head">
                      <h3>A/B experiment</h3>
                      <span className={`dash-badge ${insights.ab.winner ? 'subtle' : insights.ab.ready ? 'primary' : 'subtle'}`}>
                        {!insights.ab.enabled
                          ? 'Not enabled'
                          : insights.ab.winner
                            ? `Winner: variant ${insights.ab.winner}`
                            : insights.ab.ready
                              ? `Leader: variant ${insights.ab.leader}`
                              : 'Collecting data'}
                      </span>
                    </div>
                    {insights.ab.enabled ? (
                      <>
                        <p className="dash-muted small">
                          Metric: {insights.ab.metric === 'lead' ? 'lead capture rate' : 'completion rate'} · min {insights.ab.minSessions} sessions per variant · min lift {insights.ab.minLift} pts · auto-winner {insights.ab.autoWinner ? 'on' : 'off'}
                        </p>
                        <div className="ab-variant-grid">
                          {(insights.ab.variants || []).map((v: any) => (
                            <div key={v.variant} className={`ab-variant-card ${insights.ab.winner === v.variant ? 'winner' : ''}`}>
                              <div className="ab-variant-head">
                                <strong>Variant {v.variant}</strong>
                                {insights.ab.winner === v.variant && <span className="demo-fix-auto">winning</span>}
                                {!insights.ab.winner && insights.ab.ready && insights.ab.leader === v.variant && <span className="demo-fix-auto">leader</span>}
                              </div>
                              <div className="ab-variant-stats">
                                <div><b>{v.sessions}</b><span>sessions</span></div>
                                <div><b>{v.completion_rate}%</b><span>completed</span></div>
                                <div><b>{v.lead_rate}%</b><span>lead rate</span></div>
                                <div><b>{v.average_rating ? `${v.average_rating}★` : '—'}</b><span>rating</span></div>
                              </div>
                            </div>
                          ))}
                        </div>
                        <div className={`ab-reason ${insights.ab.ready ? 'ready' : ''}`}>
                          {insights.ab.winner
                            ? `Variant ${insights.ab.winner} is locked as the winner${insights.ab.winnerReason ? ` — ${insights.ab.winnerReason}` : ''}. New sessions go to variant ${insights.ab.winner}.`
                            : insights.ab.reason}
                        </div>
                        <div className="dash-rec-actions">
                          <button type="button" className="dash-btn sm primary" onClick={() => void evaluateAbWinner()} disabled={abBusy || !insights.ab.enabled}>
                            {abBusy ? 'Evaluating…' : 'Evaluate & apply winner'}
                          </button>
                          {insights.ab.winner && (
                            <button type="button" className="dash-btn sm" onClick={() => void resetAbExperiment()} disabled={abBusy}>
                              Reset experiment
                            </button>
                          )}
                        </div>
                        {abMessage && <div className="dash-muted small">{abMessage}</div>}
                      </>
                    ) : (
                      <p className="dash-muted small">
                        A/B is off for this demo. Enable it in the demo editor → A/B experiment, then set a variant B opening/CTA.
                      </p>
                    )}
                  </section>
                )}
                {insights.funnel?.stages && (
                  <section className="dash-card funnel-card">
                    <div className="dash-section-head">
                      <h3>Conversion funnel</h3>
                      <span className="dash-muted small">
                        {insights.funnel.started} started → {insights.funnel.email} emailed → {insights.funnel.ready} ready
                      </span>
                    </div>
                    <div className="funnel-stages">
                      {(insights.funnel.stages || []).map((stage: any, index: number) => (
                        <div className="funnel-stage" key={stage.key}>
                          <div className="funnel-stage-head">
                            <strong>{stage.label}</strong>
                            <span>{stage.count} · {stage.rate_from_start}% of started</span>
                          </div>
                          <div className="funnel-bar-track">
                            <div
                              className={`funnel-bar-fill stage-${stage.key}`}
                              style={{ width: `${Math.max(1, Math.min(100, stage.rate_from_start))}%` }}
                            />
                          </div>
                          {index > 0 && (
                            <div className="dash-muted small">
                              {stage.conversion_from_previous}% from previous step · {stage.dropoff} dropped
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                    {(insights.funnel_by_variant || []).some((row: any) => row.started > 0) && (
                      <div className="funnel-sub">
                        <h4>Funnel by variant</h4>
                        <table className="dash-table compact">
                          <thead><tr><th>Variant</th><th>Started</th><th>Engaged</th><th>Completed</th><th>Email</th><th>Ready</th></tr></thead>
                          <tbody>
                            {(insights.funnel_by_variant || []).filter((row: any) => row.started > 0).map((row: any) => (
                              <tr key={row.variant}>
                                <td>{row.variant}</td><td>{row.started}</td><td>{row.engaged}</td><td>{row.completed}</td><td>{row.email}</td><td>{row.ready}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                    {(insights.funnel_by_source || []).length > 1 && (
                      <div className="funnel-sub">
                        <h4>Funnel by source</h4>
                        <table className="dash-table compact">
                          <thead><tr><th>Source</th><th>Started</th><th>Engaged</th><th>Completed</th><th>Email</th><th>Ready</th></tr></thead>
                          <tbody>
                            {(insights.funnel_by_source || []).map((row: any) => (
                              <tr key={row.source}>
                                <td>{row.source}</td><td>{row.started}</td><td>{row.engaged}</td><td>{row.completed}</td><td>{row.email}</td><td>{row.ready}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                    <div className="funnel-sub">
                      <div className="funnel-cohort-head">
                        <h4>Funnel cohorts</h4>
                        <label className="dash-field inline" style={{ margin: 0 }}>
                          <span>Group by</span>
                          <select value={funnelGroupBy} onChange={(e) => setFunnelGroupBy(e.target.value)}>
                            <option value="week">Week</option>
                            <option value="month">Month</option>
                            <option value="source">Source</option>
                            <option value="variant">Variant</option>
                            <option value="branch">Branch</option>
                          </select>
                        </label>
                      </div>
                      {(funnelData?.cohorts || []).length === 0 ? (
                        <div className="dash-muted small">No sessions in this period for cohorts.</div>
                      ) : (
                        <table className="dash-table compact">
                          <thead>
                            <tr><th>Cohort</th><th>Started</th><th>Engaged</th><th>Completed</th><th>Email</th><th>Ready</th><th>Completion</th></tr>
                          </thead>
                          <tbody>
                            {(funnelData?.cohorts || []).map((cohort: any) => (
                              <tr key={cohort.key}>
                                <td>{cohort.label}</td>
                                <td>{cohort.started}</td>
                                <td>{cohort.engaged}</td>
                                <td>{cohort.completed}</td>
                                <td>{cohort.email}</td>
                                <td>{cohort.ready}</td>
                                <td>{cohort.stages?.find((stage: any) => stage.key === 'completed')?.rate_from_start ?? 0}%</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  </section>
                )}
                <section className="dash-card">
                  <div className="dash-section-head">
                    <h3>Scheduled reports</h3>
                    <span className="dash-muted small">
                      {teamData?.team?.reporting?.lastSentAt
                        ? `Last sent ${fmtDate(teamData.team.reporting.lastSentAt)}`
                        : 'Never sent'}
                    </span>
                  </div>
                  <p className="dash-muted small">
                    Email or POST a JSON analytics summary on a schedule. Reports include sessions, funnel, top demos/sources, A/B status and open findings.
                  </p>
                  <form className="dash-form" onSubmit={saveReporting}>
                    <label className="dash-field checkbox">
                      <input
                        type="checkbox"
                        checked={reportingForm.enabled}
                        onChange={(e) => setReportingForm({ ...reportingForm, enabled: e.target.checked })}
                      />
                      <span>Enable scheduled reports</span>
                    </label>
                    <div className="dash-grid2">
                      <label className="dash-field">
                        <span>Frequency</span>
                        <select
                          value={reportingForm.frequency}
                          onChange={(e) => setReportingForm({ ...reportingForm, frequency: e.target.value })}
                        >
                          <option value="daily">Daily</option>
                          <option value="weekly">Weekly</option>
                          <option value="monthly">Monthly</option>
                        </select>
                      </label>
                      <label className="dash-field">
                        <span>Look-back days (optional)</span>
                        <input
                          type="number"
                          min={1}
                          max={365}
                          value={reportingForm.days}
                          onChange={(e) => setReportingForm({ ...reportingForm, days: e.target.value })}
                          placeholder={reportingForm.frequency === 'daily' ? '1' : reportingForm.frequency === 'weekly' ? '7' : '30'}
                        />
                      </label>
                    </div>
                    <div className="dash-grid2">
                      <label className="dash-field">
                        <span>Report email (optional)</span>
                        <input
                          type="email"
                          value={reportingForm.email}
                          onChange={(e) => setReportingForm({ ...reportingForm, email: e.target.value })}
                          placeholder="reports@example.com"
                        />
                      </label>
                      <label className="dash-field">
                        <span>Report webhook URL (optional)</span>
                        <input
                          value={reportingForm.webhookUrl}
                          onChange={(e) => setReportingForm({ ...reportingForm, webhookUrl: e.target.value })}
                          placeholder="https://hooks.example.com/remona-report"
                        />
                      </label>
                    </div>
                    {teamData?.team?.reporting?.lastStatus === 'failed' && teamData?.team?.reporting?.lastError && (
                      <div className="dash-muted small">Last report failed: {teamData.team.reporting.lastError}</div>
                    )}
                    {reportingMessage && <div className="dash-muted small">{reportingMessage}</div>}
                    <div className="dash-rec-actions">
                      <button type="submit" className="dash-btn sm primary" disabled={reportingBusy}>
                        {reportingBusy ? 'Saving…' : 'Save report schedule'}
                      </button>
                      <button type="button" className="dash-btn sm" onClick={() => void sendReportNow()} disabled={reportingBusy}>
                        Send report now
                      </button>
                    </div>
                  </form>
                </section>
                {attribution && (
                  <div className="dash-card">
                    <div className="dash-section-head">
                      <h3>Revenue attribution</h3>
                      <span className="dash-muted small">{attribution.totals.dealCount} deal(s) · {attribution.days} days · {attribution.currency}</span>
                    </div>
                    <div className="stat-grid">
                      <Stat label="Open pipeline" value={`${attribution.currency} ${attribution.totals.open}`} />
                      <Stat label="Won revenue" value={`${attribution.currency} ${attribution.totals.won}`} />
                      <Stat label="Win rate" value={`${attribution.totals.winRate}%`} />
                      <Stat label="Average deal" value={`${attribution.currency} ${attribution.totals.averageDeal}`} />
                    </div>
                    {(attribution.by_source || []).length > 0 && (
                      <table className="dash-table compact" style={{ marginTop: 14 }}>
                        <thead><tr><th>Source / page</th><th>Deals</th><th>Open</th><th>Won</th><th>Pipeline</th><th>Won amount</th></tr></thead>
                        <tbody>
                          {(attribution.by_source || []).map((row: any) => (
                            <tr key={row.key}>
                              <td>{row.label}</td><td>{row.deals}</td><td>{row.open}</td><td>{row.won}</td>
                              <td>{attribution.currency} {row.pipeline}</td><td>{attribution.currency} {row.won_amount}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                    {(attribution.by_source || []).length === 0 && (
                      <div className="dash-muted small" style={{ marginTop: 10 }}>
                        Record deals through the API, MCP or the session endpoint to see pipeline and revenue by demo, source, page and link.
                      </div>
                    )}
                  </div>
                )}
                {learningPlan && (
                  <div className="dash-card">
                    <div className="dash-section-head">
                      <h3>Learning plan</h3>
                      <span className="dash-muted small">{learningPlan.sessionsAnalyzed} sessions · {learningPlan.days} days</span>
                    </div>
                    <ul className="finding-list">
                      {(learningPlan.summary || []).map((line: string, i: number) => (
                        <li key={i}><div>{line}</div></li>
                      ))}
                      {(learningPlan.scriptSuggestions || []).map((line: string, i: number) => (
                        <li key={`s${i}`}><div><strong>Script:</strong> {line}</div></li>
                      ))}
                      {learningPlan.openingSuggestion && (
                        <li><div><strong>Opening:</strong> {learningPlan.openingSuggestion}</div></li>
                      )}
                      {learningPlan.abSuggestion && (
                        <li><div><strong>A/B:</strong> {learningPlan.abSuggestion}</div></li>
                      )}
                      {(learningPlan.knowledgeAdditions || []).slice(0, 3).map((a: any) => (
                        <li key={a.findingId}>
                          <div>
                            <strong>Knowledge:</strong> {a.suggestion}
                            <div className="dash-muted small">From finding: {a.source}</div>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <div className="dash-card">
                  <h3>Sessions by day</h3>
                  <div className="dash-bars">
                    {(insights.by_day || []).slice(-14).map((d: any) => {
                      const max = Math.max(1, ...(insights.by_day || []).slice(-14).map((x: any) => x.sessions));
                      return (
                        <div className="dash-bar-col" key={d.date} title={`${d.date}: ${d.sessions} sessions, ${d.minutes} min`}>
                          <div className="dash-bar" style={{ height: `${Math.max(3, (d.sessions / max) * 100)}%` }} />
                          <span>{d.date.slice(5)}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
                <div className="dash-grid2 cards">
                  <section className="dash-card">
                    <h3>By demo</h3>
                    <table className="dash-table">
                      <thead><tr><th>Demo</th><th>Sessions</th><th>Completed</th><th>Emails</th><th>Min</th><th>Rating</th></tr></thead>
                      <tbody>
                        {(insights.by_demo || []).map((d: any) => (
                          <tr key={d.demo_id}>
                            <td>{d.name}</td><td>{d.sessions}</td><td>{d.completed}</td><td>{d.emails}</td><td>{d.minutes}</td><td>{d.avg_rating ? `${d.avg_rating}★` : '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </section>
                  <section className="dash-card">
                    <h3>By source / page</h3>
                    <table className="dash-table">
                      <thead><tr><th>Source</th><th>Sessions</th><th>Completed</th><th>Emails</th><th>Min</th></tr></thead>
                      <tbody>
                        {(insights.by_source || []).map((d: any) => (
                          <tr key={d.source}>
                            <td>{d.source}</td><td>{d.sessions}</td><td>{d.completed}</td><td>{d.emails}</td><td>{d.minutes}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </section>
                </div>
                {(insights.by_utm || []).length > 0 && (
                  <section className="dash-card">
                    <h3>Demo sessions by UTM</h3>
                    <p className="dash-muted small">Per-link breakdown including utm_content; the By source / page table groups by utm_source only.</p>
                    <table className="dash-table compact">
                      <thead><tr><th>Source</th><th>Medium</th><th>Campaign</th><th>Content</th><th>Sessions</th><th>Completed</th><th>Emails</th><th>Ready</th></tr></thead>
                      <tbody>
                        {(insights.by_utm || []).map((row: any, i: number) => (
                          <tr key={`${row.source}-${row.medium}-${row.campaign}-${row.content}-${i}`}>
                            <td>{row.source || '—'}</td>
                            <td>{row.medium || '—'}</td>
                            <td>{row.campaign || '—'}</td>
                            <td>{row.content || '—'}</td>
                            <td>{row.sessions}</td>
                            <td>{row.completed}</td>
                            <td>{row.emails}</td>
                            <td>{row.ready}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </section>
                )}
                {(insights.by_variant || []).length > 0 && (
                  <section className="dash-card">
                    <h3>By variant (A/B)</h3>
                    <table className="dash-table compact">
                      <thead><tr><th>Variant</th><th>Sessions</th><th>Completed</th><th>Completion rate</th><th>Lead rate</th><th>Emails</th><th>Rating</th></tr></thead>
                      <tbody>
                        {(insights.by_variant || []).map((d: any) => (
                          <tr key={d.variant}>
                            <td>{d.variant}</td><td>{d.sessions}</td><td>{d.completed}</td><td>{d.completion_rate}%</td><td>{d.lead_rate}%</td><td>{d.emails}</td><td>{d.average_rating ? `${d.average_rating}★` : '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </section>
                )}
                <div className="dash-grid2 cards">
                  <section className="dash-card">
                    <h3>Drop-off by step</h3>
                    {(insights.dropoff || []).length === 0 ? (
                      <div className="dash-muted small">Not enough sessions yet.</div>
                    ) : (
                      <table className="dash-table compact">
                        <thead><tr><th>Step</th><th>Sessions reaching</th><th>Drop</th></tr></thead>
                        <tbody>
                          {(insights.dropoff || []).map((d: any, i: number, arr: any[]) => (
                            <tr key={d.step}>
                              <td>{d.step}</td><td>{d.sessions}</td><td>{i === 0 ? '—' : arr[i - 1].sessions - d.sessions}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </section>
                  <section className="dash-card">
                    <h3>Top exit screens</h3>
                    {(insights.exit_screens || []).length === 0 ? (
                      <div className="dash-muted small">No data yet.</div>
                    ) : (
                      <ul className="finding-list">
                        {(insights.exit_screens || []).map((e: any) => (
                          <li key={e.screen}><div>{e.screen}<div className="dash-muted small">{e.sessions} session(s)</div></div></li>
                        ))}
                      </ul>
                    )}
                  </section>
                </div>
                <section className="dash-card">
                  <h3>By page</h3>
                  {(insights.by_page || []).length === 0 ? (
                    <div className="dash-muted small">No data yet.</div>
                  ) : (
                    <table className="dash-table compact">
                      <thead><tr><th>Page</th><th>Sessions</th><th>Completed</th><th>Emails</th><th>Min</th></tr></thead>
                      <tbody>
                        {(insights.by_page || []).map((d: any) => (
                          <tr key={d.page}><td>{d.page}</td><td>{d.sessions}</td><td>{d.completed}</td><td>{d.emails}</td><td>{d.minutes}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </section>
              </>
            ) : (
              <div className="dash-empty">No data yet.</div>
            )}
            <div className="dash-card">
              <div className="dash-section-head">
                <h3>Open findings</h3>
                <button type="button" className="dash-btn sm" onClick={() => setView('findings')}>
                  View all
                </button>
              </div>
              {findings.filter((f) => !f.handled).length === 0 ? (
                <div className="dash-empty small">No open findings — nice!</div>
              ) : (
                <ul className="finding-list">
                  {findings
                    .filter((f) => !f.handled)
                    .slice(0, 6)
                    .map((f) => (
                      <li key={f.id}>
                        <div>
                          <div>{f.text}</div>
                          <div className="dash-muted small">
                            {flowName(f.demoId)} · {f.timesSeen}× · {fmtDate(f.lastSeenAt)}
                          </div>
                        </div>
                        <button type="button" className="dash-btn sm" onClick={() => void handleFinding(f, true)}>
                          Mark handled
                        </button>
                      </li>
                    ))}
                </ul>
              )}
            </div>
          </>
        )}

        {view === 'findings' && (
          <>
            <header className="dash-head">
              <div>
                <h1>Findings</h1>
                <p className="dash-sub">What visitors ran into: a question the agent could not answer, a step that confused them.</p>
              </div>
              <div className="dash-head-actions">
                <label className="dash-field checkbox inline">
                  <input type="checkbox" checked={showHandled} onChange={(e) => setShowHandled(e.target.checked)} />
                  <span>Show handled</span>
                </label>
                <button
                  type="button"
                  className="dash-btn"
                  onClick={() => void generateSuggestions()}
                  disabled={suggestBusy || findings.filter((f) => !f.handled).length === 0}
                >
                  {suggestBusy ? 'Generating…' : 'Suggest fixes'}
                </button>
                <button type="button" className="dash-btn ghost" onClick={() => void reloadFindings()}>
                  Refresh
                </button>
              </div>
            </header>
            {suggestionMessage && <div className="dash-banner">{suggestionMessage}</div>}
            <div className="dash-filters">
              <label className="dash-field inline">
                <span>Search findings</span>
                <input
                  type="search"
                  value={findingQuery}
                  onChange={(e) => setFindingQuery(e.target.value)}
                  placeholder="Question, demo, suggested fix…"
                  aria-label="Search findings"
                />
              </label>
              {findingQuery && (
                <button type="button" className="dash-btn sm ghost" onClick={() => setFindingQuery('')}>
                  Clear search
                </button>
              )}
              <span className="dash-muted small">
                {findingsFiltered.length} of {findings.length} finding{findings.length === 1 ? '' : 's'}
              </span>
            </div>
            <div className="dash-card">
              {findings.length === 0 ? (
                <div className="dash-empty">
                  No findings yet. When the agent does not know an answer or a visitor gets stuck, it will appear here.
                </div>
              ) : findingsFiltered.length === 0 ? (
                <div className="dash-empty">
                  No findings match this search.{' '}
                  <button type="button" className="dash-inline-link" onClick={() => setFindingQuery('')}>
                    Clear search
                  </button>
                </div>
              ) : (
                <ul className="finding-list">
                  {findingsFiltered.map((f) => (
                    <li key={f.id} className={f.handled ? 'handled' : ''}>
                      <div>
                        <div>{f.text}</div>
                        <div className="dash-muted small">
                          {flowName(f.demoId)} · {f.kind} · {f.timesSeen}× · last seen {fmtDate(f.lastSeenAt)}
                        </div>
                        {f.suggestion && (
                          <div className="dash-inline-panel" style={{ marginTop: 8 }}>
                            <div className="dash-inline-title">Suggested fix {f.suggestionSource === 'llm' ? '(AI)' : '(template)'}</div>
                            <div className="dash-muted small">{f.suggestion}</div>
                            {!f.handled && (
                              <button
                                type="button"
                                className="dash-btn sm"
                                style={{ marginTop: 6 }}
                                onClick={() => void applySuggestion(f)}
                              >
                                Add to demo knowledge
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                      <button type="button" className="dash-btn sm" onClick={() => void handleFinding(f, !f.handled)}>
                        {f.handled ? 'Reopen' : 'Mark handled'}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}

        {view === 'requests' && (
          <>
            <header className="dash-head">
              <div>
                <h1>Requests</h1>
                <p className="dash-sub">Request a change to a demo or ask the team for a new demo. Requests can also trigger a webhook.</p>
              </div>
              <div className="dash-head-actions">
                <button type="button" className="dash-btn ghost" onClick={() => void reloadRequests()}>
                  Refresh
                </button>
              </div>
            </header>
            <div className="dash-grid2 cards">
              <section className="dash-card">
                <h3>New request</h3>
                <form onSubmit={submitChangeRequest} className="dash-form">
                  <label className="dash-field">
                    <span>Demo</span>
                    <select
                      value={reqForm.demoId}
                      onChange={(e) => setReqForm({ ...reqForm, demoId: e.target.value })}
                    >
                      <option value="">General</option>
                      {flows.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="dash-grid2">
                    <label className="dash-field">
                      <span>Kind</span>
                      <select
                        value={reqForm.kind}
                        onChange={(e) => setReqForm({ ...reqForm, kind: e.target.value })}
                      >
                        <option value="change">Change an existing demo</option>
                        <option value="demo">Request a new demo</option>
                        <option value="followup">Follow up</option>
                      </select>
                    </label>
                    <label className="dash-field">
                      <span>Your name</span>
                      <input
                        value={reqForm.name}
                        onChange={(e) => setReqForm({ ...reqForm, name: e.target.value })}
                      />
                    </label>
                  </div>
                  <label className="dash-field">
                    <span>Email</span>
                    <input
                      type="email"
                      value={reqForm.email}
                      onChange={(e) => setReqForm({ ...reqForm, email: e.target.value })}
                    />
                  </label>
                  <label className="dash-field">
                    <span>What should change?</span>
                    <textarea
                      rows={5}
                      value={reqForm.message}
                      onChange={(e) => setReqForm({ ...reqForm, message: e.target.value })}
                      placeholder="E.g. add a screen for the Reports page, or change the opening line..."
                    />
                  </label>
                  <div className="dash-rec-actions">
                    <button type="submit" className="dash-btn primary" disabled={reqBusy}>
                      {reqBusy ? 'Sending…' : 'Send request'}
                    </button>
                    {reqMessage && <span className="dash-sub">{reqMessage}</span>}
                  </div>
                </form>
              </section>
              <section className="dash-card">
                <h3>Requests ({changeRequests.length})</h3>
                {changeRequests.length === 0 ? (
                  <div className="dash-empty small">No requests yet.</div>
                ) : (
                  <ul className="finding-list">
                    {changeRequests.map((r) => (
                      <li key={r.id} className={r.status === 'done' ? 'handled' : ''}>
                        <div>
                          <div>
                            <strong>{r.kind}</strong> · {r.demoId ? flowName(r.demoId) : 'General'}
                          </div>
                          <div className="dash-muted small">
                            {[r.name, r.email].filter(Boolean).join(' · ')}
                            {r.name || r.email ? ' · ' : ''}
                            {fmtDate(r.createdAt)}
                          </div>
                          {changeRequestSource(r) && <div className="dash-muted small">{changeRequestSource(r)}</div>}
                          <div>{r.message}</div>
                        </div>
                        <button type="button" className="dash-btn sm" onClick={() => void toggleChangeRequest(r)}>
                          {r.status === 'open' ? 'Mark done' : 'Reopen'}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </>
        )}

        {view === 'team' && (
          <>
            <header className="dash-head">
              <div>
                <h1>Team</h1>
                <p className="dash-sub">People, roles and workspace access.</p>
              </div>
              {auth?.authenticated && (
                <div className="dash-head-actions">
                  <button type="button" className="dash-btn ghost" onClick={() => void reloadTeam()}>Refresh</button>
                </div>
              )}
            </header>
            {auth?.authenticated && (
              <section className="dash-card" style={{ marginBottom: 16 }}>
                <h3>Workspaces ({(auth.workspaces || []).length})</h3>
                <p className="dash-muted small">
                  One account can belong to several workspaces. Each workspace has its own demos, sessions, team and billing;
                  switch between them here or in the sidebar.
                </p>
                <ul className="finding-list">
                  {(auth.workspaces || []).map((w: any) => (
                    <li key={w.id}>
                      <div>
                        <strong>{w.name}</strong> · {w.role} · {w.plan}
                        {w.id === auth.activeTeamId ? ' · current' : ''}
                      </div>
                      {w.id !== auth.activeTeamId && (
                        <button type="button" className="dash-btn sm" onClick={() => void switchWorkspace(w.id)}>
                          Switch
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
                <form onSubmit={createWorkspace} className="dash-form" style={{ marginTop: 12 }}>
                  <div className="dash-field-row">
                    <label className="dash-field" style={{ flex: 1 }}>
                      <span>New workspace</span>
                      <input
                        value={newWorkspaceName}
                        onChange={(e) => setNewWorkspaceName(e.target.value)}
                        placeholder="e.g. Client demos"
                      />
                    </label>
                    <button type="submit" className="dash-btn primary" disabled={!newWorkspaceName.trim()}>
                      Create workspace
                    </button>
                  </div>
                  {workspaceMessage && <div className="dash-muted small">{workspaceMessage}</div>}
                </form>
              </section>
            )}
            {!auth?.hasUsers && (
              <div className="dash-card">
                <h3>Enable team login</h3>
                <p className="dash-muted small">
                  Team login is optional in self-hosted mode. Create the owner account here to require sign-in for the dashboard.
                </p>
                <form onSubmit={submitAuth} className="dash-form">
                  <div className="dash-grid2">
                    <label className="dash-field">
                      <span>Your name</span>
                      <input value={authForm.name} onChange={(e) => setAuthForm({ ...authForm, name: e.target.value })} />
                    </label>
                    <label className="dash-field">
                      <span>Team name</span>
                      <input value={authForm.teamName} onChange={(e) => setAuthForm({ ...authForm, teamName: e.target.value })} />
                    </label>
                  </div>
                  <div className="dash-grid2">
                    <label className="dash-field">
                      <span>Email</span>
                      <input type="email" required value={authForm.email} onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })} />
                    </label>
                    <label className="dash-field">
                      <span>Password</span>
                      <input type="password" required minLength={8} value={authForm.password} onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })} />
                    </label>
                  </div>
                  {authError && <div className="dash-banner err">{authError}</div>}
                  <button type="submit" className="dash-btn primary" disabled={authBusy}>
                    {authBusy ? 'Please wait…' : 'Create owner account'}
                  </button>
                </form>
              </div>
            )}
            {auth?.hasUsers && (
              <div className="dash-grid2 cards">
                <section className="dash-card">
                  <h3>Workspace</h3>
                  {teamData ? (
                    <form onSubmit={saveTeam} className="dash-form">
                      <label className="dash-field">
                        <span>Team name</span>
                        <input
                          value={teamData.team.name || ''}
                          onChange={(e) => setTeamData({ ...teamData, team: { ...teamData.team, name: e.target.value } })}
                        />
                      </label>
                      <label className="dash-field">
                        <span>Billing email</span>
                        <input
                          type="email"
                          value={teamData.team.billingEmail || ''}
                          onChange={(e) => setTeamData({ ...teamData, team: { ...teamData.team, billingEmail: e.target.value } })}
                        />
                      </label>
                      <div className="dash-muted small">
                        Plan: <strong>{teamData.team.plan}</strong> · id: <code>{teamData.team.id}</code>
                      </div>
                      <div className="dash-inline-panel" style={{ marginTop: 10 }}>
                        <div className="dash-inline-title">Agency / white-label portal</div>
                        <p className="dash-muted small">
                          Brand the public client portal, the demo widget and the dashboard sidebar. Only active, listed demos appear in the portal.
                        </p>
                        <div className="dash-grid2">
                          <label className="dash-field">
                            <span>Brand name</span>
                            <input
                              value={teamData.team.branding?.brandName || ''}
                              onChange={(e) => updateBranding({ brandName: e.target.value })}
                              placeholder="e.g. Northstar Demos"
                            />
                          </label>
                          <label className="dash-field">
                            <span>Portal slug</span>
                            <input
                              value={teamData.team.portalSlug || ''}
                              onChange={(e) => setTeamData({ ...teamData, team: { ...teamData.team, portalSlug: e.target.value } })}
                              placeholder="northstar"
                            />
                          </label>
                        </div>
                        <label className="dash-field">
                          <span>Logo URL (optional, /images/... or https://...)</span>
                          <input
                            value={teamData.team.branding?.logoUrl || ''}
                            onChange={(e) => updateBranding({ logoUrl: e.target.value })}
                            placeholder="https://cdn.example.com/logo.svg"
                          />
                        </label>
                        <div className="dash-grid2">
                          <label className="dash-field">
                            <span>Primary color (buttons)</span>
                            <input
                              value={teamData.team.branding?.primaryColor || ''}
                              onChange={(e) => updateBranding({ primaryColor: e.target.value })}
                              placeholder="#09090b"
                            />
                          </label>
                          <label className="dash-field">
                            <span>Accent color (orb, highlights)</span>
                            <input
                              value={teamData.team.branding?.accentColor || ''}
                              onChange={(e) => updateBranding({ accentColor: e.target.value })}
                              placeholder="#5b4bff"
                            />
                          </label>
                        </div>
                        <label className="dash-field">
                          <span>Support email shown on demos (optional)</span>
                          <input
                            type="email"
                            value={teamData.team.branding?.supportEmail || ''}
                            onChange={(e) => updateBranding({ supportEmail: e.target.value })}
                            placeholder="support@agency.com"
                          />
                        </label>
                        <label className="dash-field checkbox">
                          <input
                            type="checkbox"
                            checked={Boolean(teamData.team.branding?.hidePoweredBy)}
                            onChange={(e) => updateBranding({ hidePoweredBy: e.target.checked })}
                          />
                          <span>Hide “Powered by Remona” on the portal and demo widget</span>
                        </label>
                        {teamData.team.portalSlug && (
                          <div className="dash-muted small">
                            Portal: <a className="dash-inline-link" href={`/portal/${teamData.team.portalSlug}`} target="_blank" rel="noreferrer">
                              /portal/{teamData.team.portalSlug} ↗
                            </a>
                          </div>
                        )}
                      </div>
                      <button type="submit" className="dash-btn primary">Save team</button>
                    </form>
                  ) : (
                    <div className="dash-empty small">Loading…</div>
                  )}
                </section>
                <section className="dash-card">
                  <h3>Members ({teamData?.members?.length || 0})</h3>
                  <ul className="finding-list">
                    {(teamData?.members || []).map((m: any) => (
                      <li key={m.id}>
                        <div>
                          <strong>{m.name}</strong> · {m.email}
                          <div className="dash-muted small">
                            {m.role}
                            {m.lastLoginAt ? ` · last login ${fmtDate(m.lastLoginAt)}` : ''}
                            {(teamData?.roles || []).find((r: any) => r.id === m.role)?.description
                              ? ` · ${(teamData?.roles || []).find((r: any) => r.id === m.role)?.description}`
                              : ''}
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                          {auth?.user?.role !== 'member' && (
                            <select
                              value={m.role}
                              onChange={(e) => void changeMemberRole(m.id, e.target.value)}
                              aria-label={`Role for ${m.email}`}
                              className="dash-role-select"
                            >
                              {['owner', 'admin', 'editor', 'analyst', 'member', 'viewer'].map((role) => (
                                <option key={role} value={role}>{role}</option>
                              ))}
                            </select>
                          )}
                          {auth?.user?.role !== 'member' && (
                            <button type="button" className="dash-btn sm" onClick={() => void createMemberResetLink(m.id)}>
                              Reset link
                            </button>
                          )}
                          {auth?.user?.role !== 'member' && m.id !== auth?.user?.id && (
                            <button type="button" className="dash-btn sm danger" onClick={() => void removeMember(m.id)}>
                              Remove
                            </button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                  {memberResetMessage && (
                    <div className="dash-muted small" style={{ wordBreak: 'break-all' }}>
                      Password reset link for the selected member (valid once): <code>{memberResetMessage}</code>
                    </div>
                  )}
                  {auth?.user?.role !== 'member' && (
                    <form onSubmit={addMember} className="dash-form dash-member-form">
                      <h4>Add member</h4>
                      <div className="dash-grid2">
                        <label className="dash-field">
                          <span>Name</span>
                          <input value={memberForm.name} onChange={(e) => setMemberForm({ ...memberForm, name: e.target.value })} />
                        </label>
                        <label className="dash-field">
                          <span>Role</span>
                          <select value={memberForm.role} onChange={(e) => setMemberForm({ ...memberForm, role: e.target.value })}>
                            {['admin', 'editor', 'analyst', 'member', 'viewer'].map((role) => (
                              <option key={role} value={role}>{role}</option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <label className="dash-field">
                        <span>Email</span>
                        <input type="email" required value={memberForm.email} onChange={(e) => setMemberForm({ ...memberForm, email: e.target.value })} />
                      </label>
                      <label className="dash-field">
                        <span>Temporary password (8+ chars, letters + numbers)</span>
                        <input type="password" required minLength={8} value={memberForm.password} onChange={(e) => setMemberForm({ ...memberForm, password: e.target.value })} />
                      </label>
                      {memberMessage && <div className="dash-muted small">{memberMessage}</div>}
                      <button type="submit" className="dash-btn primary">Add member</button>
                    </form>
                  )}
                </section>
              </div>
            )}
            {auth?.hasUsers && (
              <>
                <div className="dash-grid2 cards" style={{ marginTop: 16 }}>
                  <section className="dash-card">
                    <h3>Invite people</h3>
                    <form onSubmit={createInvite} className="dash-form">
                      <div className="dash-grid2">
                        <label className="dash-field">
                          <span>Email (optional)</span>
                          <input type="email" value={inviteForm.email} onChange={(e) => setInviteForm({ ...inviteForm, email: e.target.value })} />
                        </label>
                        <label className="dash-field">
                          <span>Role</span>
                          <select value={inviteForm.role} onChange={(e) => setInviteForm({ ...inviteForm, role: e.target.value })}>
                            {['admin', 'editor', 'analyst', 'member', 'viewer'].map((role) => (
                              <option key={role} value={role}>{role}</option>
                            ))}
                          </select>
                        </label>
                      </div>
                      {inviteMessage && <div className="dash-muted small">{inviteMessage}</div>}
                      <button type="submit" className="dash-btn primary">Create invite link</button>
                    </form>
                    {invites.length > 0 && (
                      <ul className="finding-list">
                        {invites.map((inv: any) => (
                          <li key={inv.id}>
                            <div>
                              <strong>{inv.email || 'Open invite'}</strong> · {inv.role}
                              <div className="dash-muted small">
                                {inv.usedAt ? `used ${fmtDate(inv.usedAt)}` : inv.expired ? 'expired' : `expires ${fmtDate(inv.expiresAt)}`}
                              </div>
                              {!inv.usedAt && !inv.expired && (
                                <div className="dash-muted small">
                                  <code>{inv.url}</code>{' '}
                                  <button type="button" className="dash-btn sm" onClick={() => void copy(inv.url, 'Invite link copied')}>Copy</button>
                                </div>
                              )}
                            </div>
                            <button type="button" className="dash-btn sm danger" onClick={() => void deleteInvite(inv.id)}>Remove</button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                  <section className="dash-card">
                    <h3>Change password</h3>
                    <form onSubmit={changePassword} className="dash-form">
                      <label className="dash-field">
                        <span>Current password</span>
                        <input type="password" required value={passwordForm.currentPassword} onChange={(e) => setPasswordForm({ ...passwordForm, currentPassword: e.target.value })} />
                      </label>
                      <label className="dash-field">
                        <span>New password (8+ chars, letters + numbers)</span>
                        <input type="password" required minLength={8} value={passwordForm.newPassword} onChange={(e) => setPasswordForm({ ...passwordForm, newPassword: e.target.value })} />
                      </label>
                      {passwordMessage && <div className="dash-muted small">{passwordMessage}</div>}
                      <button type="submit" className="dash-btn primary">Change password</button>
                    </form>
                  </section>
                </div>
                {auth?.user?.role !== 'member' && (
                  <section className="dash-card" style={{ marginTop: 16 }}>
                    <div className="dash-section-head">
                      <h3>Audit log ({auditEvents.length})</h3>
                      <div className="dash-rec-actions">
                        <button type="button" className="dash-btn sm" onClick={() => void reloadAudit()}>Refresh</button>
                        <a className="dash-btn sm" href="/api/audit/export?format=csv">Export CSV</a>
                        <a className="dash-btn sm" href="/api/audit/export?format=json">Export JSON</a>
                      </div>
                    </div>
                    {auditEvents.length === 0 ? (
                      <div className="dash-muted small">No events yet.</div>
                    ) : (
                      <ul className="finding-list">
                        {auditEvents.slice(0, 30).map((ev: any) => (
                          <li key={ev.id}>
                            <div>
                              <strong>{ev.action}</strong>{ev.detail ? ` · ${ev.detail}` : ''}
                              <div className="dash-muted small">{fmtDate(ev.at)}</div>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                )}
              </>
            )}
          </>
        )}

        {view === 'billing' && (
          <>
            <header className="dash-head">
              <div>
                <h1>Billing & usage</h1>
                <p className="dash-sub">Monthly demo minutes, seats and plan. Stripe checkout is used when configured.</p>
              </div>
              <div className="dash-head-actions">
                <button type="button" className="dash-btn ghost" onClick={() => void reloadBilling()}>Refresh</button>
              </div>
            </header>
            {billing?.warnings?.length > 0 && (
              <div className="dash-banner">
                {billing.warnings.map((warning: string, index: number) => (
                  <div key={index}>⚠ {warning}</div>
                ))}
              </div>
            )}
            {billing && (
              <>
                <div className="dash-card">
                  <div className="dash-section-head">
                    <h3>{billing.plan.name} plan</h3>
                    <span className="dash-badge">{billing.team.plan}</span>
                  </div>
                  <div className="dash-muted">
                    {billing.usage.minutes} / {billing.usage.monthlyMinutesLimit} minutes this month · {billing.usage.sessions} sessions · {billing.usage.seats}/{billing.usage.seatLimit} seats
                  </div>
                  <div className="dash-progress"><div style={{ width: `${Math.min(100, (billing.usage.minutes / Math.max(1, billing.usage.monthlyMinutesLimit)) * 100)}%` }} /></div>
                </div>
                <div className="dash-card">
                  <div className="dash-section-head">
                    <h3>Usage limits &amp; estimate</h3>
                    <div className="dash-rec-actions">
                      <button type="button" className="dash-btn sm" onClick={() => void exportUsage('csv')}>Export usage CSV</button>
                      <button type="button" className="dash-btn sm" onClick={() => void exportUsage('json')}>Export usage JSON</button>
                    </div>
                  </div>
                  {billing.limits && (
                    <div className="dash-grid2">
                      <div>
                        <div className="dash-muted small">
                          Demo minutes: {billing.limits.minutes.used} / {billing.limits.minutes.limit} ({billing.limits.minutes.percent}%) · {billing.limits.minutes.status}
                        </div>
                        <div className="dash-progress">
                          <div
                            className={billing.limits.minutes.status === 'ok' ? '' : billing.limits.minutes.status === 'warning' ? 'warn' : 'over'}
                            style={{ width: `${Math.min(100, billing.limits.minutes.percent)}%` }}
                          />
                        </div>
                      </div>
                      <div>
                        <div className="dash-muted small">
                          Seats: {billing.limits.seats.used} / {billing.limits.seats.limit} ({billing.limits.seats.percent}%) · {billing.limits.seats.status}
                        </div>
                        <div className="dash-progress">
                          <div
                            className={billing.limits.seats.status === 'ok' ? '' : billing.limits.seats.status === 'warning' ? 'warn' : 'over'}
                            style={{ width: `${Math.min(100, billing.limits.seats.percent)}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  )}
                  {billing.estimate && (
                    <div className="dash-muted small" style={{ marginTop: 10 }}>
                      Estimate: <strong>${billing.estimate.estimatedPlanTotal}/month</strong> · {billing.estimate.planName} plan
                      {billing.estimate.overMinutes > 0 ? ` · ${billing.estimate.overMinutes} minute(s) over included allowance` : ` · ${billing.estimate.includedMinutes} minutes included`}
                      {billing.estimate.currentPeriodEnd ? ` · renews ${fmtDate(billing.estimate.currentPeriodEnd)}` : ''}.
                      {' '}{billing.estimate.note}
                      {' '}Usage export is available as CSV and JSON; workspace usage data covers the current period starting {fmtDate(billing.periodStart)}.
                    </div>
                  )}
                </div>
                {billing.usage.tokens && (
                  <div className="dash-card">
                    <h3>LLM token usage</h3>
                    <div className="dash-muted">
                      {Number(billing.usage.tokens.total || 0).toLocaleString()} tokens this month ·{' '}
                      {Number(billing.usage.tokens.prompt || 0).toLocaleString()} prompt ·{' '}
                      {Number(billing.usage.tokens.completion || 0).toLocaleString()} completion · {billing.usage.tokens.requests} request(s)
                      {billing.usage.tokens.estimatedRequests ? ` · ${billing.usage.tokens.estimatedRequests} estimated` : ''}
                    </div>
                    {Object.keys(billing.usage.tokenSources || {}).length > 0 && (
                      <div className="dash-muted small" style={{ marginTop: 8 }}>
                        {Object.entries(billing.usage.tokenSources).map(([source, u]: [string, any]) => (
                          <span key={source} style={{ marginRight: 14 }}>
                            <code>{source}</code>: {Number(u.totalTokens || 0).toLocaleString()} tokens ({u.requests} calls)
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="dash-muted small" style={{ marginTop: 6 }}>
                      Tokens come from provider usage fields; providers that omit usage are estimated from characters.
                    </div>
                  </div>
                )}
                <div className="dash-grid2 cards">
                  {billing.plans.map((p: any) => (
                    <section className="dash-card" key={p.id}>
                      <h3>{p.name} {billing.team.plan === p.id ? '· current' : ''}</h3>
                      <div className="dash-muted">
                        {p.monthlyMinutes.toLocaleString()} minutes / month · {p.seatLimit} seats
                        {p.priceMonthly ? ` · $${p.priceMonthly}/month` : ''}
                      </div>
                      {billing.team.plan !== p.id && (
                        <div className="dash-rec-actions">
                          {p.checkout && billing.stripe.configured ? (
                            <button type="button" className="dash-btn primary sm" onClick={() => void billingAction('checkout')}>
                              Upgrade with Stripe
                            </button>
                          ) : (
                            <button type="button" className="dash-btn sm" onClick={() => void changePlan(p.id)}>
                              Switch to {p.name}
                            </button>
                          )}
                        </div>
                      )}
                    </section>
                  ))}
                </div>
                {billing.metering && (
                  <div className="dash-card">
                    <div className="dash-section-head">
                      <h3>Usage metering (Stripe)</h3>
                      <span className="dash-badge">{billing.metering.configured ? 'configured' : 'not configured'}</span>
                    </div>
                    <div className="dash-muted">
                      {billing.metering.currentMinutes} minutes this period · reported {billing.metering.reportedMinutes} ·{' '}
                      <strong>{billing.metering.pendingMinutes} pending</strong>
                    </div>
                    <div className="dash-muted small" style={{ marginTop: 6 }}>
                      Meter event: <code>{billing.metering.eventName}</code>
                      {billing.metering.customerConfigured ? ' · Stripe customer linked' : ' · no Stripe customer yet'}
                      {billing.metering.lastReportedAt ? ` · last report ${fmtDate(billing.metering.lastReportedAt)}` : ''}
                    </div>
                    {billing.metering.lastError && (
                      <div className="dash-muted small" style={{ color: 'var(--danger)', marginTop: 6 }}>
                        Last error: {billing.metering.lastError}
                      </div>
                    )}
                    <div className="dash-rec-actions">
                      <button
                        type="button"
                        className="dash-btn sm"
                        onClick={() => void reportUsage()}
                        disabled={
                          !billing.metering.configured ||
                          !billing.metering.customerConfigured ||
                          Number(billing.metering.pendingMinutes || 0) <= 0
                        }
                      >
                        Report pending usage to Stripe
                      </button>
                      <span className="dash-muted small">
                        Sends only new minutes since the last report; the Stripe event identifier makes retries idempotent.
                      </span>
                    </div>
                  </div>
                )}
                {billing.tokenMetering && (
                  <div className="dash-card">
                    <div className="dash-section-head">
                      <h3>LLM token metering (Stripe)</h3>
                      <span className="dash-badge">{billing.tokenMetering.configured ? 'configured' : 'not configured'}</span>
                    </div>
                    <div className="dash-muted">
                      {Number(billing.tokenMetering.currentTokens || 0).toLocaleString()} tokens this period · reported{' '}
                      {Number(billing.tokenMetering.reportedTokens || 0).toLocaleString()} ·{' '}
                      <strong>{Number(billing.tokenMetering.pendingTokens || 0).toLocaleString()} pending</strong>
                    </div>
                    <div className="dash-muted small" style={{ marginTop: 6 }}>
                      Meter event: <code>{billing.tokenMetering.eventName}</code>
                      {billing.tokenMetering.customerConfigured ? ' · Stripe customer linked' : ' · no Stripe customer yet'}
                      {billing.tokenMetering.lastReportedAt
                        ? ` · last report ${fmtDate(billing.tokenMetering.lastReportedAt)}`
                        : ''}
                    </div>
                    {billing.tokenMetering.lastError && (
                      <div className="dash-muted small" style={{ color: 'var(--danger)', marginTop: 6 }}>
                        Last error: {billing.tokenMetering.lastError}
                      </div>
                    )}
                    <div className="dash-rec-actions">
                      <button
                        type="button"
                        className="dash-btn sm"
                        onClick={() => void reportTokenUsage()}
                        disabled={
                          !billing.tokenMetering.configured ||
                          !billing.tokenMetering.customerConfigured ||
                          Number(billing.tokenMetering.pendingTokens || 0) <= 0
                        }
                      >
                        Report pending tokens to Stripe
                      </button>
                      <span className="dash-muted small">
                        Reports the delta since the last token report; the Stripe event identifier makes retries idempotent.
                      </span>
                    </div>
                  </div>
                )}
                {billing.seatMetering && (
                  <div className="dash-card">
                    <div className="dash-section-head">
                      <h3>Seat metering (Stripe)</h3>
                      <span className="dash-badge">{billing.seatMetering.configured ? 'configured' : 'not configured'}</span>
                    </div>
                    <div className="dash-muted">
                      {billing.seatMetering.currentSeats} / {billing.seatMetering.seatLimit} seats active · synced to Stripe:{' '}
                      <strong>
                        {billing.seatMetering.lastSyncedSeats === null
                          ? 'never'
                          : billing.seatMetering.lastSyncedSeats}
                      </strong>
                      {billing.seatMetering.needsSync ? ' · sync needed' : ''}
                    </div>
                    <div className="dash-muted small" style={{ marginTop: 6 }}>
                      {billing.seatMetering.subscriptionConfigured
                        ? 'Stripe subscription linked — the seat count is written to its subscription item quantity.'
                        : 'No Stripe subscription yet — start a Stripe subscription first.'}
                      {billing.seatMetering.subscriptionItemId ? (
                        <>
                          {' '}
                          · item <code>{billing.seatMetering.subscriptionItemId}</code>
                        </>
                      ) : null}
                      {billing.seatMetering.lastSyncedAt
                        ? ` · last sync ${fmtDate(billing.seatMetering.lastSyncedAt)}`
                        : ''}
                    </div>
                    {billing.seatMetering.lastError && (
                      <div className="dash-muted small" style={{ color: 'var(--danger)', marginTop: 6 }}>
                        Last error: {billing.seatMetering.lastError}
                      </div>
                    )}
                    <div className="dash-rec-actions">
                      <button
                        type="button"
                        className="dash-btn sm"
                        onClick={() => void syncSeats()}
                        disabled={
                          !billing.seatMetering.configured ||
                          !billing.seatMetering.subscriptionConfigured ||
                          !billing.seatMetering.needsSync
                        }
                      >
                        Sync seats to Stripe
                      </button>
                      <span className="dash-muted small">
                        Updates the subscription item quantity to the current member count; adding or removing members syncs automatically.
                      </span>
                    </div>
                  </div>
                )}
                <div className="dash-card">
                  <div className="dash-section-head">
                    <h3>Invoices</h3>
                    <button type="button" className="dash-btn sm" onClick={() => void reloadInvoices()} disabled={invoicesBusy}>
                      {invoicesBusy ? 'Loading…' : 'Refresh invoices'}
                    </button>
                  </div>
                  {invoicesMessage && <div className="dash-muted small">{invoicesMessage}</div>}
                  {!invoicesData ? (
                    <div className="dash-muted small">{invoicesBusy ? 'Loading invoices…' : 'No invoice data loaded yet.'}</div>
                  ) : invoicesData.ok && invoicesData.invoices?.length > 0 ? (
                    <table className="dash-table compact">
                      <thead><tr><th>Invoice</th><th>Date</th><th>Status</th><th>Amount due</th><th>Paid</th><th>Links</th></tr></thead>
                      <tbody>
                        {invoicesData.invoices.map((invoice: any) => (
                          <tr key={invoice.id}>
                            <td>{invoice.number || invoice.id}</td>
                            <td>{invoice.created ? fmtDate(invoice.created) : '—'}</td>
                            <td>{invoice.status || '—'}</td>
                            <td>{invoice.currency} {invoice.amountDue}</td>
                            <td>{invoice.currency} {invoice.amountPaid}</td>
                            <td>
                              {invoice.hostedInvoiceUrl && <a className="dash-inline-link" href={invoice.hostedInvoiceUrl} target="_blank" rel="noreferrer">Open</a>}
                              {invoice.invoicePdf && <> · <a className="dash-inline-link" href={invoice.invoicePdf} target="_blank" rel="noreferrer">PDF</a></>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <div className="dash-muted small">
                      {invoicesData.ok
                        ? 'No invoices found for this Stripe customer yet.'
                        : invoicesData.detail || 'Stripe invoices are not available.'}
                    </div>
                  )}
                  <div className="dash-muted small" style={{ marginTop: 6 }}>
                    Invoices come from Stripe when a customer is linked; usage estimates and limits are calculated from current-period Remona usage and plan entitlements.
                  </div>
                </div>
                <div className="dash-card">
                  <h3>Integrations</h3>
                  <div className="dash-muted small">
                    Stripe: {billing.stripe.configured ? 'configured' : 'not configured'} · Slack: {billing.slack.configured ? 'configured' : 'not configured'}
                  </div>
                  <div className="dash-rec-actions">
                    {billing.stripe.secretConfigured && (
                      <button type="button" className="dash-btn sm" onClick={() => void billingAction('portal')}>
                        Manage billing in Stripe
                      </button>
                    )}
                    {billing.slack.configured && (
                      <button type="button" className="dash-btn sm" onClick={() => void slackTest()}>
                        Send Slack test
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}
            {billingMessage && <div className="dash-banner err">{billingMessage}</div>}
          </>
        )}

        {view === 'voices' && (
          <>
            <header className="dash-head">
              <div>
                <h1>Voice Studio</h1>
                <p className="dash-sub">Build voice profiles from a 30–60 s sample or a built-in voice, record consent, define brand pronunciations and save reusable brand voice presets with multilingual variants.</p>
              </div>
              <div className="dash-head-actions">
                <button type="button" className="dash-btn ghost" onClick={() => void reloadVoices()}>
                  Refresh
                </button>
              </div>
            </header>
            <div className="dash-banner">
              Engines: Kokoro {voiceEngines.kokoro ? '✓' : '—'} · Piper {voiceEngines.piper ? '✓' : '—'} · ZipVoice cloning{' '}
              {voiceEngines.zipvoice ? '✓' : '— (install/configure ZipVoice on this server)'} · RVC{' '}
              {voiceEngines.rvc ? '✓' : '— (install/configure RVC on this server)'} · Cloud{' '}
              {voiceEngines.cloud?.provider ? `✓ (${voiceEngines.cloud.provider})` : '— (optional ElevenLabs / OpenAI TTS key)'}
            </div>
            <div className="dash-grid2 cards">
              <section className="dash-card">
                <h3>New voice profile</h3>
                <form onSubmit={createVoice} className="dash-form">
                  <div className="dash-grid2">
                    <label className="dash-field">
                      <span>Name</span>
                      <input
                        value={voiceForm.name}
                        onChange={(e) => setVoiceForm({ ...voiceForm, name: e.target.value })}
                        placeholder="Owner voice, Sales voice..."
                      />
                    </label>
                    <label className="dash-field">
                      <span>Engine</span>
                      <select
                        value={voiceForm.engine}
                        onChange={(e) => setVoiceForm({ ...voiceForm, engine: e.target.value })}
                      >
                        <option value="zipvoice">ZipVoice — zero-shot clone (reference audio + transcript)</option>
                        <option value="rvc">RVC — convert a Kokoro base voice with your trained .pth model</option>
                        <option value="kokoro">Kokoro — built-in English/multilingual voice</option>
                        <option value="piper">Piper — built-in Serbian voice</option>
                      </select>
                    </label>
                  </div>
                  <div className="dash-grid2">
                    <label className="dash-field">
                      <span>Language</span>
                      <select
                        value={voiceForm.language}
                        onChange={(e) => setVoiceForm({ ...voiceForm, language: e.target.value })}
                      >
                        {LANGUAGES.map((l) => (
                          <option key={l} value={l}>{l}</option>
                        ))}
                      </select>
                    </label>
                    {voiceForm.engine === 'kokoro' && (
                      <label className="dash-field">
                        <span>Kokoro voice</span>
                        <input
                          value={voiceForm.voice}
                          onChange={(e) => setVoiceForm({ ...voiceForm, voice: e.target.value })}
                          placeholder="af_heart, af_bella, am_michael..."
                        />
                      </label>
                    )}
                  </div>
                  {voiceForm.engine === 'rvc' && (
                    <>
                      <label className="dash-field">
                        <span>RVC model (.pth, trained voice)</span>
                        <input
                          type="file"
                          accept=".pth"
                          onChange={(e) => {
                            const file = e.target.files?.[0] || null;
                            if (!file) {
                              setVoiceForm({ ...voiceForm, modelBase64: '', modelName: '' });
                              return;
                            }
                            const reader = new FileReader();
                            reader.onload = () =>
                              setVoiceForm((prev) => ({
                                ...prev,
                                modelBase64: String(reader.result || ''),
                                modelName: file.name,
                              }));
                            reader.readAsDataURL(file);
                          }}
                        />
                        <span className="dash-muted small">{voiceForm.modelName || 'A .pth model is required.'}</span>
                      </label>
                      <label className="dash-field">
                        <span>RVC index (.index, optional, improves similarity)</span>
                        <input
                          type="file"
                          accept=".index"
                          onChange={(e) => {
                            const file = e.target.files?.[0] || null;
                            if (!file) {
                              setVoiceForm({ ...voiceForm, indexBase64: '', indexName: '' });
                              return;
                            }
                            const reader = new FileReader();
                            reader.onload = () =>
                              setVoiceForm((prev) => ({
                                ...prev,
                                indexBase64: String(reader.result || ''),
                                indexName: file.name,
                              }));
                            reader.readAsDataURL(file);
                          }}
                        />
                        <span className="dash-muted small">{voiceForm.indexName || 'Without an index, only the model is used.'}</span>
                      </label>
                      <div className="dash-grid2">
                        <label className="dash-field">
                          <span>Base Kokoro voice (synthesized before conversion)</span>
                          <input
                            value={voiceForm.baseVoice}
                            onChange={(e) => setVoiceForm({ ...voiceForm, baseVoice: e.target.value })}
                            placeholder="af_heart, am_michael..."
                          />
                        </label>
                        <label className="dash-field">
                          <span>Pitch shift (semitones, -24..24)</span>
                          <input
                            type="number"
                            min={-24}
                            max={24}
                            value={voiceForm.pitch}
                            onChange={(e) => setVoiceForm({ ...voiceForm, pitch: e.target.value })}
                          />
                        </label>
                      </div>
                      <p className="dash-muted small">
                        RVC runs the uploaded model with the base Kokoro voice (English/multilingual). Training the voice itself is done in
                        the RVC project; this profile handles inference upload + serving.
                      </p>
                    </>
                  )}
                  {voiceForm.engine === 'zipvoice' && (
                    <>
                      <label className="dash-field">
                        <span>Reference sample (30–60 s clean voice, WAV/MP3/M4A/WebM)</span>
                        <input
                          type="file"
                          accept="audio/*"
                          onChange={(e) => {
                            const file = e.target.files?.[0] || null;
                            if (!file) {
                              setVoiceForm({ ...voiceForm, audioBase64: '', audioName: '' });
                              return;
                            }
                            const reader = new FileReader();
                            reader.onload = () =>
                              setVoiceForm((prev) => ({
                                ...prev,
                                audioBase64: String(reader.result || ''),
                                audioName: file.name,
                              }));
                            reader.readAsDataURL(file);
                          }}
                        />
                        <span className="dash-muted small">
                          {voiceForm.audioName ? `Selected: ${voiceForm.audioName}` : 'Upload a 30–60 s clean sample with one speaker; shorter samples are accepted but clone less reliably.'}
                        </span>
                      </label>
                      <label className="dash-field">
                        <span>Exact transcript of the reference audio</span>
                        <textarea
                          rows={3}
                          value={voiceForm.referenceText}
                          onChange={(e) => setVoiceForm({ ...voiceForm, referenceText: e.target.value })}
                          placeholder="What exactly is said in the reference recording..."
                        />
                      </label>
                    </>
                  )}
                  {(voiceForm.engine === 'zipvoice' || voiceForm.engine === 'rvc') && (
                    <div className="dash-inline-panel">
                      <div className="dash-inline-title">Voice consent</div>
                      <label className="dash-field checkbox">
                        <input
                          type="checkbox"
                          checked={voiceForm.consent}
                          onChange={(e) => setVoiceForm({ ...voiceForm, consent: e.target.checked })}
                        />
                        <span>I confirm I have permission from this person to clone their voice for this workspace.</span>
                      </label>
                      <label className="dash-field">
                        <span>Consent confirmed by (name or email)</span>
                        <input
                          value={voiceForm.consentConfirmedBy}
                          onChange={(e) => setVoiceForm({ ...voiceForm, consentConfirmedBy: e.target.value })}
                          placeholder="ana@company.com"
                        />
                      </label>
                      <div className="dash-hint">The consent record is stored with the voice profile and can be revoked at any time.</div>
                    </div>
                  )}
                  <label className="dash-field">
                    <span>Description (optional)</span>
                    <input
                      value={voiceForm.description}
                      onChange={(e) => setVoiceForm({ ...voiceForm, description: e.target.value })}
                    />
                  </label>
                  {voiceMessage && <div className="dash-muted small">{voiceMessage}</div>}
                  <button type="submit" className="dash-btn primary" disabled={voiceBusy}>
                    {voiceBusy ? 'Saving…' : 'Create voice profile'}
                  </button>
                </form>
              </section>
              <section className="dash-card">
                <h3>Profiles ({voiceProfiles.length})</h3>
                {voiceProfiles.length === 0 ? (
                  <div className="dash-empty small">No voice profiles yet. Create the first voice above.</div>
                ) : (
                  <ul className="finding-list">
                    {voiceProfiles.map((p: any) => (
                      <li key={p.id}>
                        <div>
                          <strong>{p.name}</strong> · {p.engine} · {p.language}
                          {p.voice ? ` · ${p.voice}` : ''}
                          {p.engine === 'rvc' ? ` · base ${p.baseVoice || 'af_heart'} · pitch ${p.rvcPitch ?? 0}` : ''}
                          {p.description ? ` — ${p.description}` : ''}
                          {p.consent?.revokedAt ? (
                            <div className="dash-muted small">Consent revoked {fmtDate(p.consent.revokedAt)}</div>
                          ) : p.consent?.confirmed ? (
                            <div className="dash-muted small">Consent confirmed by {p.consent.confirmedBy || 'workspace'} · {fmtDate(p.consent.confirmedAt || p.createdAt)}</div>
                          ) : null}
                          {p.sampleDurationSeconds ? (
                            <div className="dash-muted small">
                              Reference sample: {p.sampleDurationSeconds}s ·{' '}
                              {p.sampleQuality === 'ideal'
                                ? 'ideal 30–60 s'
                                : p.sampleQuality === 'short'
                                  ? 'short — aim for 30–60 s'
                                  : 'long — aim for 30–60 s'}
                            </div>
                          ) : null}
                          {p.referenceText ? (
                            <div className="dash-muted small">Reference: {p.referenceText.slice(0, 120)}</div>
                          ) : null}
                        </div>
                        <div className="dash-rec-actions">
                          <button type="button" className="dash-btn sm" onClick={() => void previewVoice(p)}>
                            Preview
                          </button>
                          {p.consent?.confirmed && !p.consent?.revokedAt && (
                            <button type="button" className="dash-btn sm danger" onClick={() => void revokeVoiceConsent(p.id)}>
                              Revoke consent
                            </button>
                          )}
                          <button type="button" className="dash-btn sm danger" onClick={() => void deleteVoice(p.id)}>
                            Delete
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
            <div className="dash-grid2 cards brand-voice-grid">
              <section className="dash-card">
                <h3>New brand voice preset</h3>
                <p className="dash-muted small">
                  A preset bundles a chosen voice, tone, pronunciation dictionary and multilingual variants. Apply it to a demo in one click.
                </p>
                <form onSubmit={createBrandVoice} className="dash-form">
                  <label className="dash-field">
                    <span>Start from a template (optional)</span>
                    <select
                      defaultValue=""
                      onChange={(e) => {
                        applyBrandTemplate(e.target.value);
                        e.currentTarget.value = '';
                      }}
                    >
                      <option value="">Choose a template…</option>
                      {brandTemplates.map((t: any) => (
                        <option key={t.id} value={t.id}>
                          {t.name} · {t.language}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="dash-grid2">
                    <label className="dash-field">
                      <span>Name</span>
                      <input
                        required
                        value={brandVoiceForm.name}
                        onChange={(e) => setBrandVoiceForm({ ...brandVoiceForm, name: e.target.value })}
                        placeholder="Product expert, Executive brief..."
                      />
                    </label>
                    <label className="dash-field">
                      <span>Primary language</span>
                      <select
                        value={brandVoiceForm.language}
                        onChange={(e) => setBrandVoiceForm({ ...brandVoiceForm, language: e.target.value })}
                      >
                        {brandLanguages.map((l) => (
                          <option key={l} value={l}>{l}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <div className="dash-grid2">
                    <label className="dash-field">
                      <span>Primary voice profile</span>
                      <select
                        value={brandVoiceForm.voiceProfileId}
                        onChange={(e) => setBrandVoiceForm({ ...brandVoiceForm, voiceProfileId: e.target.value })}
                      >
                        <option value="">System default voice (Kokoro/Piper)</option>
                        {voiceProfiles.map((p: any) => (
                          <option key={p.id} value={p.id}>
                            {p.name} · {p.engine} · {p.language}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="dash-field">
                      <span>Tone</span>
                      <input
                        value={brandVoiceForm.tone}
                        onChange={(e) => setBrandVoiceForm({ ...brandVoiceForm, tone: e.target.value })}
                        placeholder="Warm, concise, consultative"
                      />
                    </label>
                  </div>
                  <label className="dash-field">
                    <span>Description (optional)</span>
                    <input
                      value={brandVoiceForm.description}
                      onChange={(e) => setBrandVoiceForm({ ...brandVoiceForm, description: e.target.value })}
                      placeholder="When to use this voice..."
                    />
                  </label>
                  <label className="dash-field">
                    <span>Brand pronunciations (one per line: written = spoken)</span>
                    <textarea
                      rows={3}
                      value={brandVoiceForm.pronunciationsText}
                      onChange={(e) => setBrandVoiceForm({ ...brandVoiceForm, pronunciationsText: e.target.value })}
                      placeholder={'Remona = Reh-MOH-nah\nROI = return on investment'}
                    />
                  </label>
                  <label className="dash-field">
                    <span>Preview / sample line (optional)</span>
                    <textarea
                      rows={2}
                      value={brandVoiceForm.sampleText}
                      onChange={(e) => setBrandVoiceForm({ ...brandVoiceForm, sampleText: e.target.value })}
                      placeholder="What the Preview button should say..."
                    />
                  </label>
                  <div className="dash-inline-panel">
                    <div className="dash-inline-title">Multilingual variants</div>
                    <div className="dash-hint">
                      Add a language and optional voice profile. Variants share the same pronunciation dictionary and can be previewed or applied independently.
                    </div>
                    {brandVoiceForm.variants.map((variant, index) => (
                      <div className="brand-variant-row" key={index}>
                        <select
                          value={variant.language}
                          aria-label="Variant language"
                          onChange={(e) => {
                            const next = [...brandVoiceForm.variants];
                            next[index] = { ...next[index], language: e.target.value };
                            setBrandVoiceForm({ ...brandVoiceForm, variants: next });
                          }}
                        >
                          {brandLanguages.map((l) => (
                            <option key={l} value={l}>{l}</option>
                          ))}
                        </select>
                        <select
                          value={variant.voiceProfileId}
                          aria-label="Variant voice profile"
                          onChange={(e) => {
                            const next = [...brandVoiceForm.variants];
                            next[index] = { ...next[index], voiceProfileId: e.target.value };
                            setBrandVoiceForm({ ...brandVoiceForm, variants: next });
                          }}
                        >
                          <option value="">System default voice</option>
                          {voiceProfiles.map((p: any) => (
                            <option key={p.id} value={p.id}>
                              {p.name} · {p.engine} · {p.language}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className="dash-btn sm danger"
                          onClick={() =>
                            setBrandVoiceForm({
                              ...brandVoiceForm,
                              variants: brandVoiceForm.variants.filter((_, i) => i !== index),
                            })
                          }
                        >
                          ×
                        </button>
                      </div>
                    ))}
                    <div>
                      <button
                        type="button"
                        className="dash-btn sm"
                        onClick={() => {
                          const nextLanguage =
                            brandLanguages.find(
                              (l) =>
                                l !== brandVoiceForm.language &&
                                !brandVoiceForm.variants.some((v) => v.language === l)
                            ) || 'sr';
                          setBrandVoiceForm({
                            ...brandVoiceForm,
                            variants: [...brandVoiceForm.variants, { language: nextLanguage, voiceProfileId: '' }],
                          });
                        }}
                      >
                        Add variant
                      </button>
                    </div>
                  </div>
                  {brandMessage && <div className="dash-muted small">{brandMessage}</div>}
                  <button type="submit" className="dash-btn primary" disabled={brandBusy}>
                    {brandBusy ? 'Saving…' : 'Create brand voice preset'}
                  </button>
                </form>
              </section>
              <section className="dash-card">
                <h3>Brand voice presets ({brandVoices.length})</h3>
                {brandVoices.length === 0 ? (
                  <div className="dash-empty small">No brand voice presets yet. Start from a template on the left.</div>
                ) : (
                  <ul className="brand-voice-list">
                    {brandVoices.map((voice: any) => {
                      const profile = voiceProfiles.find((p: any) => p.id === voice.voiceProfileId);
                      const languages = Array.from(
                        new Set([voice.language, ...(voice.variants || []).map((v: any) => v.language)].filter(Boolean))
                      );
                      const previewLang = brandPreviewLang[voice.id] || voice.language;
                      return (
                        <li key={voice.id} className="brand-voice-item">
                          <div className="brand-voice-head">
                            <div>
                              <strong>{voice.name}</strong>{' '}
                              <span className="dash-badge subtle">{voice.language}</span>{' '}
                              {voice.tone && <span className="dash-badge subtle">{voice.tone}</span>}
                            </div>
                            <div className="dash-rec-actions">
                              <select
                                value={previewLang}
                                onChange={(e) => setBrandPreviewLang({ ...brandPreviewLang, [voice.id]: e.target.value })}
                                aria-label="Preview language"
                              >
                                {languages.map((lang: any) => (
                                  <option key={lang} value={lang}>{lang}</option>
                                ))}
                              </select>
                              <button
                                type="button"
                                className="dash-btn sm"
                                onClick={() => void previewBrandVoice(voice, previewLang)}
                              >
                                Preview
                              </button>
                              <button type="button" className="dash-btn sm danger" onClick={() => void deleteBrandVoice(voice)}>
                                Delete
                              </button>
                            </div>
                          </div>
                          {voice.description && <div className="dash-muted small">{voice.description}</div>}
                          <div className="dash-muted small">
                            Voice: {profile ? `${profile.name} · ${profile.engine} · ${profile.language}` : 'System default (Kokoro/Piper)'}
                          </div>
                          {voice.pronunciations?.length > 0 && (
                            <div className="brand-voice-meta">
                              {voice.pronunciations.map((p: any, i: number) => (
                                <span className="dash-chip" key={i}>
                                  {p.from} → {p.to}
                                </span>
                              ))}
                            </div>
                          )}
                          {voice.variants?.length > 0 && (
                            <div className="brand-voice-variants">
                              {voice.variants.map((variant: any, i: number) => {
                                const variantProfile = voiceProfiles.find((p: any) => p.id === variant.voiceProfileId);
                                return (
                                  <span className="dash-chip" key={i}>
                                    {variant.language} · {variantProfile ? variantProfile.name : 'system default'}
                                  </span>
                                );
                              })}
                            </div>
                          )}
                          <div className="brand-voice-apply">
                            <select
                              value={brandApplyFlow[voice.id] || ''}
                              onChange={(e) => setBrandApplyFlow({ ...brandApplyFlow, [voice.id]: e.target.value })}
                              aria-label="Demo to apply brand voice"
                            >
                              <option value="">Choose demo…</option>
                              {flows
                                .filter((flow) => flow.status !== 'archived')
                                .map((flow) => (
                                  <option key={flow.id} value={flow.id}>
                                    {flow.name}
                                  </option>
                                ))}
                            </select>
                            <button
                              type="button"
                              className="dash-btn sm"
                              onClick={() => void applyBrandVoice(voice)}
                              disabled={!brandApplyFlow[voice.id]}
                            >
                              Apply to demo
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            </div>
          </>
        )}

        {view === 'privacy' && <PrivacyVaultAdmin />}
        {view === 'trust' && <TrustCenterAdmin />}

        {view === 'developers' && (
          <>
            <header className="dash-head">
              <div>
                <h1>Developers</h1>
                <p className="dash-sub">API, MCP, embed and tracking — the same operations as the dashboard, from your own systems.</p>
              </div>
            </header>

            <div className="dash-grid2 cards">
              <section className="dash-card">
                <h3>API keys</h3>
                <form className="dash-key-form" onSubmit={createKey}>
                  <input placeholder="Key name (e.g. CRM sync)" value={keyName} onChange={(e) => setKeyName(e.target.value)} />
                  <select value={keyScope} onChange={(e) => setKeyScope(e.target.value)} aria-label="API key scope">
                    <option value="write">read + write</option>
                    <option value="read">read only</option>
                  </select>
                  <button type="submit" className="dash-btn primary sm">
                    Create key
                  </button>
                </form>
                {keys.length === 0 ? (
                  <div className="dash-muted small">No keys yet. Create one and use it as a Bearer token.</div>
                ) : (
                  <ul className="key-list">
                    {keys.map((k) => (
                      <li key={k.id}>
                        <div>
                          <div className="key-name">{k.name} · {k.scope || 'write'}</div>
                          <code className="key-value">{k.key}</code>
                          <div className="dash-muted small">
                            {fmtDate(k.createdAt)}
                            {k.lastUsedAt ? ` · last used ${fmtDate(k.lastUsedAt)}` : ''}
                          </div>
                        </div>
                        <div className="key-actions">
                          <button type="button" className="dash-btn sm" onClick={() => void copy(k.key, 'Key copied')}>
                            Copy
                          </button>
                          <button type="button" className="dash-btn sm danger" onClick={() => void removeKey(k)}>
                            Revoke
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="dash-card" aria-labelledby="handoff-copilot-title">
                <div className="dash-section-head">
                  <h3 id="handoff-copilot-title">Warm handoff copilot</h3>
                  <span className={`dash-badge subtle ${handoffDestinations.any && handoffForm.enabled ? 'ok' : ''}`}>
                    {handoffDestinations.any ? (handoffForm.enabled ? 'ready' : 'paused') : 'not configured'}
                  </span>
                </div>
                <p className="dash-muted small">
                  When a visitor asks for a person, send the account executive an AI brief, transcript, suggested replies, next available times and a booking link through Slack, Teams or your webhook.
                </p>
                <form className="dash-form" onSubmit={saveHandoffSettings} style={{ marginTop: 10 }}>
                  <label className="dash-field checkbox">
                    <input
                      type="checkbox"
                      checked={handoffForm.enabled}
                      onChange={(e) => setHandoffForm({ ...handoffForm, enabled: e.target.checked })}
                    />
                    <span>Send handoff notifications when a visitor asks for a person</span>
                  </label>
                  <div className="dash-grid2">
                    <label className="dash-field">
                      <span>Booking link for visitors</span>
                      <input
                        type="url"
                        value={handoffForm.bookingUrl}
                        onChange={(e) => setHandoffForm({ ...handoffForm, bookingUrl: e.target.value })}
                        placeholder="https://cal.com/team/demo"
                      />
                    </label>
                    <label className="dash-field">
                      <span>AE meeting room (optional)</span>
                      <input
                        type="url"
                        value={handoffForm.meetingUrl}
                        onChange={(e) => setHandoffForm({ ...handoffForm, meetingUrl: e.target.value })}
                        placeholder="https://meet.google.com/..."
                      />
                    </label>
                  </div>
                  <div className="dash-grid2">
                    <label className="dash-field">
                      <span>Handoff owner</span>
                      <input
                        value={handoffForm.ownerName}
                        onChange={(e) => setHandoffForm({ ...handoffForm, ownerName: e.target.value })}
                        placeholder="AE name"
                      />
                    </label>
                    <label className="dash-field">
                      <span>Owner email</span>
                      <input
                        type="email"
                        value={handoffForm.ownerEmail}
                        onChange={(e) => setHandoffForm({ ...handoffForm, ownerEmail: e.target.value })}
                        placeholder="ae@company.com"
                      />
                    </label>
                  </div>
                  <label className="dash-field">
                    <span>Suggested slot timezone</span>
                    <input
                      value={handoffForm.timezone}
                      onChange={(e) => setHandoffForm({ ...handoffForm, timezone: e.target.value })}
                      placeholder="Europe/Belgrade"
                    />
                    <span className="dash-hint">An IANA timezone such as UTC or Europe/Belgrade. Proposed times are 10:00 and 15:00 UTC on weekdays.</span>
                  </label>
                  <div className="dash-inline-panel">
                    <div className="dash-inline-title">Delivery destinations</div>
                    <div className="dash-chips">
                      <span className={`dash-badge subtle ${handoffDestinations.slack ? 'ok' : ''}`}>Slack {handoffDestinations.slack ? '✓' : '—'}</span>
                      <span className={`dash-badge subtle ${handoffDestinations.teams ? 'ok' : ''}`}>Teams {handoffDestinations.teams ? '✓' : '—'}</span>
                      <span className={`dash-badge subtle ${handoffDestinations.webhook ? 'ok' : ''}`}>Webhook {handoffDestinations.webhook ? '✓' : '—'}</span>
                    </div>
                    <label className="dash-field">
                      <span>Slack incoming webhook URL {handoffDefaults.slack ? '· server SLACK_WEBHOOK_URL is also configured' : ''}</span>
                      <input
                        type="url"
                        value={handoffForm.slackWebhookUrl}
                        onChange={(e) => setHandoffForm({ ...handoffForm, slackWebhookUrl: e.target.value })}
                        placeholder="https://hooks.slack.com/services/..."
                      />
                    </label>
                    <label className="dash-field">
                      <span>Microsoft Teams incoming webhook URL</span>
                      <input
                        type="url"
                        value={handoffForm.teamsWebhookUrl}
                        onChange={(e) => setHandoffForm({ ...handoffForm, teamsWebhookUrl: e.target.value })}
                        placeholder="https://...webhook.office.com/..."
                      />
                    </label>
                    <label className="dash-field">
                      <span>Generic handoff webhook URL (JSON)</span>
                      <input
                        type="url"
                        value={handoffForm.webhookUrl}
                        onChange={(e) => setHandoffForm({ ...handoffForm, webhookUrl: e.target.value })}
                        placeholder="https://hooks.example.com/warm-handoff"
                      />
                    </label>
                    <div className="dash-hint">
                      The generic webhook receives the full brief, transcript, suggested replies, slots, booking link and visitor context. Booking and meeting links fall back to the built-in meeting host page.
                    </div>
                  </div>
                  <div className="dash-rec-actions">
                    <button type="submit" className="dash-btn primary sm" disabled={handoffBusy}>
                      {handoffBusy ? 'Saving…' : 'Save handoff settings'}
                    </button>
                  </div>
                </form>
                {handoffMessage && <div className="dash-muted small">{handoffMessage}</div>}
              </section>

              <section className="dash-card" aria-labelledby="crm-webhook-title">
                <div className="dash-section-head">
                  <h3 id="crm-webhook-title">CRM-triggered demo links</h3>
                  <span className={`dash-badge subtle ${crmWebhook?.configured && crmWebhook?.enabled ? 'ok' : ''}`}>
                    {crmWebhook ? (crmWebhook.configured ? (crmWebhook.enabled ? 'connected' : 'paused') : 'not configured') : 'loading'}
                  </span>
                </div>
                <p className="dash-muted small">
                  Turn HubSpot, Pipedrive, Salesforce or any CRM webhook into a private personalized demo link. Buyer context is stored server-side, links are signed and expiring, and every link can be revoked instantly.
                </p>
                {crmWebhook ? (
                  <>
                    {crmWebhook.lastReceivedAt && (
                      <div className="dash-muted small" style={{ marginTop: 6 }}>
                        Last event received {fmtDate(crmWebhook.lastReceivedAt)}.
                      </div>
                    )}
                    <div className="dash-inline-panel">
                      <div className="dash-inline-title">Webhook endpoint</div>
                      <div className="dash-link-row">
                        <input readOnly value={crmWebhook.endpoint} aria-label="CRM webhook endpoint" />
                        <button type="button" className="dash-btn sm" onClick={() => void copy(crmWebhook.endpoint, 'CRM webhook URL copied')}>
                          Copy
                        </button>
                      </div>
                      {crmSecret ? (
                        <>
                          <div className="dash-inline-title" style={{ marginTop: 10 }}>Webhook secret (shown once)</div>
                          <div className="dash-link-row">
                            <input readOnly value={crmSecret} aria-label="CRM webhook secret" />
                            <button type="button" className="dash-btn sm" onClick={() => void copy(crmSecret, 'CRM webhook secret copied')}>
                              Copy
                            </button>
                          </div>
                          <div className="dash-hint">
                            Store this secret in your CRM. Only a hash is kept on the server; it cannot be shown again.
                          </div>
                        </>
                      ) : (
                        <div className="dash-muted small" style={{ marginTop: 8 }}>
                          {crmWebhook.configured
                            ? `Secret configured (${crmWebhook.prefix || 'hidden'}…). Rotate to issue a new secret; the old one stops working immediately.`
                            : 'Generate a secret and send it with each CRM event as X-Remona-CRM-Secret.'}
                        </div>
                      )}
                    </div>
                    <form className="dash-form" onSubmit={saveCrmWebhook}>
                      <label className="dash-field">
                        <span>Default demo for CRM events</span>
                        <select
                          value={crmForm.defaultFlowId}
                          onChange={(e) => setCrmForm({ ...crmForm, defaultFlowId: e.target.value })}
                        >
                          <option value="">First active demo</option>
                          {flows
                            .filter((flow) => flow.status !== 'archived')
                            .map((flow) => (
                              <option key={flow.id} value={flow.id}>
                                {flow.name}
                              </option>
                            ))}
                        </select>
                      </label>
                      <div className="dash-grid2">
                        <label className="dash-field">
                          <span>Link lifetime (hours, 0 = no expiry)</span>
                          <input
                            type="number"
                            min={0}
                            max={43800}
                            value={crmForm.defaultTtlHours}
                            onChange={(e) => setCrmForm({ ...crmForm, defaultTtlHours: e.target.value })}
                          />
                        </label>
                        <label className="dash-field checkbox crm-check">
                          <input
                            type="checkbox"
                            checked={crmForm.autoVideo}
                            onChange={(e) => setCrmForm({ ...crmForm, autoVideo: e.target.checked })}
                          />
                          <span>Queue a personalized walkthrough video with each link</span>
                        </label>
                      </div>
                      <label className="dash-field checkbox">
                        <input
                          type="checkbox"
                          checked={crmForm.enabled}
                          onChange={(e) => setCrmForm({ ...crmForm, enabled: e.target.checked })}
                        />
                        <span>Accept CRM events on the webhook endpoint</span>
                      </label>
                      <div className="dash-rec-actions">
                        <button type="submit" className="dash-btn primary sm" disabled={crmBusy}>
                          {crmBusy ? 'Saving…' : 'Save CRM settings'}
                        </button>
                        <button type="button" className="dash-btn sm" onClick={() => void rotateCrmWebhook()} disabled={crmBusy}>
                          {crmWebhook.configured ? 'Rotate secret' : 'Generate secret'}
                        </button>
                      </div>
                    </form>
                    {crmMessage && <div className="dash-muted small">{crmMessage}</div>}
                    <details style={{ marginTop: 8 }}>
                      <summary className="dash-muted small">Example CRM event</summary>
                      <pre className="dash-code">{`POST ${crmWebhook.endpoint}
X-Remona-CRM-Secret: YOUR_SECRET
Content-Type: application/json

{
  "event": "lead.created",
  "provider": "hubspot",
  "lead": { "id": "lead-1", "email": "ana@acme.com", "name": "Ana Petrovic", "company": "Acme Inc." },
  "deal": { "id": "deal-1", "stage": "qualified", "amount": 4200, "currency": "EUR" },
  "goal": "create the first invoice"
}`}</pre>
                    </details>
                    {crmLinks.length > 0 && (
                      <div style={{ marginTop: 10 }}>
                        <div className="dash-inline-title">Recent CRM links</div>
                        <ul className="finding-list">
                          {crmLinks.slice(0, 6).map((link) => (
                            <li key={link.id}>
                              <div>
                                <strong>{link.personalization?.name || link.personalization?.company || link.personalization?.email || link.name}</strong>{' '}
                                {link.crm?.event && <span className="dash-badge subtle">{link.crm.event}</span>}{' '}
                                {link.revoked ? (
                                  <span className="dash-badge subtle fail">revoked</span>
                                ) : link.expired ? (
                                  <span className="dash-badge subtle fail">expired</span>
                                ) : null}
                                <div className="dash-muted small">
                                  {[link.demoName || link.demoId, link.crm?.stage, link.crm?.provider, link.personalization?.company]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </div>
                              </div>
                              <div className="dash-rec-actions">
                                {!link.revoked && !link.expired && (
                                  <button
                                    type="button"
                                    className="dash-btn sm"
                                    onClick={() => void copy(link.url || `${origin}/l/${link.code}`, 'CRM link copied')}
                                  >
                                    Copy
                                  </button>
                                )}
                                {!link.revoked && (
                                  <button type="button" className="dash-btn sm danger" onClick={() => void revokeShareLink(link)}>
                                    Revoke
                                  </button>
                                )}
                              </div>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="dash-muted small">Loading CRM webhook settings…</div>
                )}
              </section>

              <section className="dash-card" aria-labelledby="marketplace-author-title">
                <div className="author-card-head">
                  <h3 id="marketplace-author-title">Marketplace author profile</h3>
                  <span className={`dash-badge ${authorInfo?.verified ? 'verified' : 'subtle'}`}>
                    {authorInfo?.verified ? '✓ Verified author' : 'Not verified'}
                  </span>
                </div>
                <p className="dash-muted small">
                  Your author profile appears on every public template from this workspace. Verify ownership of your website with a DNS TXT record to show the verified author badge.
                </p>
                <form className="dash-form" onSubmit={saveAuthorProfile}>
                  <div className="dash-grid2">
                    <label className="dash-field">
                      <span>Author display name</span>
                      <input
                        value={authorForm.displayName}
                        onChange={(e) => setAuthorForm({ ...authorForm, displayName: e.target.value })}
                        placeholder="e.g. Acme RevOps"
                      />
                    </label>
                    <label className="dash-field">
                      <span>Support email</span>
                      <input
                        type="email"
                        value={authorForm.supportEmail}
                        onChange={(e) => setAuthorForm({ ...authorForm, supportEmail: e.target.value })}
                        placeholder="support@acme.com"
                      />
                    </label>
                  </div>
                  <label className="dash-field">
                    <span>Website</span>
                    <input
                      value={authorForm.website}
                      onChange={(e) => setAuthorForm({ ...authorForm, website: e.target.value })}
                      placeholder="https://acme.com"
                    />
                  </label>
                  <div className="dash-rec-actions">
                    <button type="submit" className="dash-btn primary sm" disabled={authorBusy === 'save'}>
                      {authorBusy === 'save' ? 'Saving…' : 'Save author profile'}
                    </button>
                    {!authorInfo?.verified && (
                      <button
                        type="button"
                        className="dash-btn sm"
                        onClick={() => void requestAuthorVerification()}
                        disabled={authorBusy === 'request'}
                      >
                        {authorBusy === 'request' ? 'Preparing…' : authorInstructions ? 'Refresh verification token' : 'Request verification'}
                      </button>
                    )}
                  </div>
                </form>
                {authorInstructions && (
                  <div className="dash-inline-panel author-verify-panel">
                    <div className="dash-inline-title">DNS verification</div>
                    <p className="dash-muted small">{authorInstructions.note}</p>
                    <div className="author-dns-row">
                      <span>TXT name</span>
                      <code>{authorInstructions.txtName}</code>
                    </div>
                    <div className="author-dns-row">
                      <span>TXT value</span>
                      <code>{authorInstructions.txtValue}</code>
                    </div>
                    <div className="dash-rec-actions">
                      <button
                        type="button"
                        className="dash-btn sm primary"
                        onClick={() => void verifyAuthor()}
                        disabled={authorBusy === 'verify'}
                      >
                        {authorBusy === 'verify' ? 'Checking DNS…' : 'Verify author'}
                      </button>
                    </div>
                  </div>
                )}
                {authorMessage && <div className="dash-muted small">{authorMessage}</div>}
              </section>

              <section className="dash-card">
                <h3>Lead routing & alerts</h3>
                <p className="dash-muted small">
                  Route new demo leads to the right owner by demo, source, plan, branch, email domain or lead score. Hot-lead alerts can post to Slack or a webhook.
                </p>
                <form className="dash-form" onSubmit={saveLeadRouting}>
                  <div className="dash-grid2">
                    <label className="dash-field">
                      <span>Default assignee</span>
                      <input
                        value={routingForm.defaultAssignee}
                        onChange={(e) => setRoutingForm({ ...routingForm, defaultAssignee: e.target.value })}
                        placeholder="e.g. Enterprise sales"
                      />
                    </label>
                    <label className="dash-field">
                      <span>Default assignee email</span>
                      <input
                        type="email"
                        value={routingForm.defaultEmail}
                        onChange={(e) => setRoutingForm({ ...routingForm, defaultEmail: e.target.value })}
                        placeholder="sales@example.com"
                      />
                    </label>
                  </div>
                  <div className="dash-grid2">
                    <label className="dash-field">
                      <span>Hot-lead score threshold</span>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={routingForm.hotScore}
                        onChange={(e) => setRoutingForm({ ...routingForm, hotScore: e.target.value })}
                        placeholder="e.g. 75"
                      />
                    </label>
                    <label className="dash-field">
                      <span>Alert webhook URL</span>
                      <input
                        value={routingForm.webhookUrl}
                        onChange={(e) => setRoutingForm({ ...routingForm, webhookUrl: e.target.value })}
                        placeholder="https://hooks.example.com/remona-leads"
                      />
                    </label>
                  </div>
                  <label className="dash-field checkbox">
                    <input
                      type="checkbox"
                      checked={routingForm.slack}
                      onChange={(e) => setRoutingForm({ ...routingForm, slack: e.target.checked })}
                    />
                    <span>Send routed and hot-lead alerts to Slack when SLACK_WEBHOOK_URL is configured</span>
                  </label>
                  <label className="dash-field">
                    <span>Routing rules (JSON array, first match wins)</span>
                    <textarea
                      rows={6}
                      value={routingRulesText}
                      onChange={(e) => setRoutingRulesText(e.target.value)}
                      spellCheck={false}
                      placeholder={'[{\"name\":\"Enterprise demo\",\"when\":{\"demoId\":\"enterprise\"},\"assignee\":\"AE team\",\"email\":\"ae@example.com\",\"slack\":true}]'}
                    />
                  </label>
                  <div className="dash-muted small">
                    Conditions: <code>demoId</code>, <code>source</code>, <code>minScore</code>, <code>emailDomain</code>,{' '}
                    <code>plan</code>, <code>branch</code>. All conditions in one rule must match.
                  </div>
                  {routingMessage && <div className="dash-muted small">{routingMessage}</div>}
                  <div className="dash-rec-actions">
                    <button type="submit" className="dash-btn primary sm">
                      Save lead routing
                    </button>
                  </div>
                </form>
              </section>

              <section className="dash-card">
                <h3>Custom domains</h3>
                <p className="dash-muted small">
                  Serve a demo or your agency portal from your own hostname. Add the DNS record, verify ownership, then point the hostname at this Remona instance through your reverse proxy.
                </p>
                <form className="dash-form" onSubmit={addDomain}>
                  <div className="dash-grid2">
                    <label className="dash-field">
                      <span>Hostname</span>
                      <input
                        value={domainForm.hostname}
                        onChange={(e) => setDomainForm({ ...domainForm, hostname: e.target.value })}
                        placeholder="demo.yourcompany.com"
                      />
                    </label>
                    <label className="dash-field">
                      <span>Serve at domain root</span>
                      <select
                        value={domainForm.demoId}
                        onChange={(e) => setDomainForm({ ...domainForm, demoId: e.target.value })}
                      >
                        <option value="">Workspace portal</option>
                        {flows.map((flow) => (
                          <option key={flow.id} value={flow.id}>
                            {flow.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <div className="dash-rec-actions">
                    <button type="submit" className="dash-btn primary sm" disabled={domainBusy === 'add' || !domainForm.hostname.trim()}>
                      {domainBusy === 'add' ? 'Adding…' : 'Add domain'}
                    </button>
                  </div>
                </form>
                {domainMessage && <div className="dash-muted small">{domainMessage}</div>}
                {(domainsData.domains || []).length > 0 ? (
                  <ul className="domain-list">
                    {(domainsData.domains || []).map((domain: any) => (
                      <li key={domain.id} className={`domain-item status-${domain.status}`}>
                        <div className="domain-item-head">
                          <div>
                            <strong>{domain.hostname}</strong>{' '}
                            <span className={`dash-badge subtle ${domain.status === 'verified' ? 'ok' : domain.status === 'failed' ? 'fail' : ''}`}>
                              {domain.status}
                            </span>
                            <div className="dash-muted small">
                              Root: {domain.demoId ? flows.find((flow) => flow.id === domain.demoId)?.name || domain.demoId : 'Workspace portal'}
                              {domain.verifiedAt ? ` · verified ${fmtDate(domain.verifiedAt)}` : ''}
                            </div>
                          </div>
                          <div className="dash-rec-actions">
                            <button type="button" className="dash-btn sm" onClick={() => void verifyDomain(domain)} disabled={domainBusy === domain.id}>
                              {domainBusy === domain.id ? 'Checking…' : 'Verify DNS'}
                            </button>
                            <button type="button" className="dash-btn sm danger" onClick={() => void removeDomain(domain)} disabled={domainBusy === domain.id}>
                              Remove
                            </button>
                          </div>
                        </div>
                        <div className="domain-dns">
                          <div>
                            <span className="dash-muted small">TXT name</span>
                            <code>{domain.instructions?.txtName || `_remona.${domain.hostname}`}</code>
                          </div>
                          <div>
                            <span className="dash-muted small">TXT value</span>
                            <code>{domain.instructions?.txtValue || `remona-verify=${domain.verificationToken}`}</code>
                            <button
                              type="button"
                              className="dash-btn sm"
                              onClick={() => void copy(domain.instructions?.txtValue || `remona-verify=${domain.verificationToken}`, 'TXT value copied')}
                            >
                              Copy
                            </button>
                          </div>
                          <div>
                            <span className="dash-muted small">or CNAME</span>
                            <code>{domain.hostname} → {domain.instructions?.cnameTarget || domainsData.publicHost}</code>
                          </div>
                        </div>
                        {domain.lastError && domain.status !== 'verified' && (
                          <div className="dash-muted small">Last check: {domain.lastError}</div>
                        )}
                        {domain.status === 'verified' && (
                          <div className="dash-muted small">
                            Root URL: <a className="dash-inline-link" href={domain.instructions?.urls?.demoRoot || `https://${domain.hostname}/`} target="_blank" rel="noreferrer">https://{domain.hostname}/ ↗</a>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="dash-muted small">No custom domains yet. Demo URLs and the portal keep working on the main instance URL.</div>
                )}
                {(domainsData.dnsServers || []).length > 0 && (
                  <div className="dash-muted small">DNS verification uses: {(domainsData.dnsServers || []).join(', ')}</div>
                )}
              </section>

              <section className="dash-card">
                <h3>SCIM provisioning</h3>
                <p className="dash-muted small">
                  Connect an identity provider to provision users and role groups automatically over SCIM 2.0. Users are created in this workspace; Groups map to roles ({['owner', 'admin', 'editor', 'analyst', 'member', 'viewer'].join(', ')}).
                </p>
                <div className="dash-muted small">
                  Status:{' '}
                  <span className={`dash-badge subtle ${health?.scim?.configured ? 'ok' : ''}`}>
                    {health?.scim?.configured ? `enabled${health.scim.teamId ? ` · ${health.scim.teamId}` : ''}` : 'not configured'}
                  </span>
                </div>
                <div className="dash-inline-panel" style={{ marginTop: 10 }}>
                  <div className="dash-inline-title">SCIM base URL</div>
                  <pre className="dash-code">{`${origin}/scim/v2`}</pre>
                  <div className="dash-muted small">
                    Set <code>REMONA_SCIM_TOKEN</code> (and optionally <code>REMONA_SCIM_TEAM_ID</code>) on the server, then use
                    <code> Authorization: Bearer &lt;token&gt;</code>. Supports <code>/Users</code> (GET, POST, PATCH, PUT, DELETE, <code>userName eq</code> filter), <code>/Groups</code> role groups, <code>/ServiceProviderConfig</code> and <code>/ResourceTypes</code>.
                    Users deactivated with <code>active: false</code> lose login access and seats; role changes require owner/admin.
                  </div>
                </div>
                <div className="dash-muted small">
                  Role permissions: {['owner', 'admin', 'editor', 'analyst', 'member', 'viewer'].map((role) => (
                    <span key={role} style={{ display: 'inline-block', marginRight: 10 }}>
                      <code>{role}</code> — {(teamData?.roles || []).find((r: any) => r.id === role)?.description || ''}
                    </span>
                  ))}
                </div>
              </section>

              <section className="dash-card">
                <h3>Data residency &amp; retention</h3>
                <p className="dash-muted small">
                  Self-host Remona in your region and keep session data only as long as your policy requires. Current deployment region:{' '}
                  <strong>{health?.residency?.region || 'self-hosted'}</strong>.
                </p>
                <form className="dash-form" onSubmit={saveRetention}>
                  <label className="dash-field">
                    <span>Workspace session retention (days; empty = global default {health?.retention?.days ?? '—'} days, 0 = keep forever)</span>
                    <input
                      type="number"
                      min={0}
                      max={3650}
                      value={retentionDays}
                      onChange={(e) => setRetentionDays(e.target.value)}
                      placeholder={String(health?.retention?.days ?? '')}
                    />
                  </label>
                  {retentionMessage && <div className="dash-muted small">{retentionMessage}</div>}
                  <div className="dash-rec-actions">
                    <button type="submit" className="dash-btn primary sm">Save retention</button>
                    <a className="dash-btn sm" href="/api/privacy/policy" target="_blank" rel="noreferrer">Privacy policy JSON</a>
                  </div>
                </form>
                <div className="dash-inline-panel" style={{ marginTop: 10 }}>
                  <div className="dash-inline-title">Compliance documents</div>
                  <div className="dash-muted small">
                    <a className="dash-inline-link" href="/legal/dpa" target="_blank" rel="noreferrer">DPA template</a> ·{' '}
                    <a className="dash-inline-link" href="/legal/soc2" target="_blank" rel="noreferrer">SOC 2 readiness mapping</a> ·{' '}
                    <a className="dash-inline-link" href="/legal/subprocessors" target="_blank" rel="noreferrer">Subprocessors</a> ·{' '}
                    <a className="dash-inline-link" href="/legal/data-residency" target="_blank" rel="noreferrer">Data residency &amp; retention</a>
                  </div>
                  <div className="dash-muted small">
                    Set <code>REMONA_DATA_REGION</code> for the deployment label and <code>REMONA_RETENTION_DAYS</code> for the global default; scheduled sweeps remove old sessions and media. Subject export/delete: <code>/api/privacy/export</code> and <code>/api/privacy/delete</code>.
                  </div>
                </div>
              </section>

              <section className="dash-card">
                <h3>Embed on your site</h3>
                <p className="dash-muted small">One script tag, no key. As a button over the page or inside any element with data-mount.</p>
                <pre className="dash-code">{`<script src="${origin}/embed.js" data-demo="YOUR_DEMO" data-label="Talk to the demo agent" async></script>`}</pre>
                <pre className="dash-code">{`<div id="demo" style="height:720px"></div>
<script src="${origin}/embed.js" data-demo="YOUR_DEMO" data-mount="#demo" async></script>`}</pre>
                <p className="dash-muted small">
                  Supports <code>data-uid</code>, <code>data-email</code>, <code>data-name</code>, <code>data-company</code>,{' '}
                  <code>data-tag-NAME</code>, <code>data-forward</code>, and <code>window.remonaUser</code> (legacy <code>window.opendemoUser</code>). Parent page can
                  postMessage <code>{'{ opendemo: "start" }'}</code> or <code>{'{ cedric: "start" }'}</code> to the iframe.
                </p>
              </section>

              <section className="dash-card">
                <h3>JavaScript &amp; React SDK</h3>
                <p className="dash-muted small">
                  Typed embed SDK with programmatic methods and events for phases, leads, ratings and handoff requests. Inline mount or floating launcher.
                </p>
                <pre className="dash-code">{`<script src="${origin}/sdk/remona.js"></script>
<script>
  const embed = Remona.create({
    demo: 'YOUR_DEMO',
    origin: '${origin}',
    mount: '#demo', // omit for the floating launcher
    label: 'Talk to the demo agent',
    user: { uid: 'u_1', email: 'ana@example.com' }
  });
  embed.on('ready', () => console.log('Demo ready'));
  embed.on('lead', (lead) => console.log('Lead', lead));
  embed.on('phase', ({ phase }) => console.log('Phase', phase));
</script>`}</pre>
                <div className="dash-muted small">
                  Methods: <code>open()</code>, <code>close()</code>, <code>start()</code>, <code>identify(user)</code>, <code>reload()</code>, <code>destroy()</code>. Events:{' '}
                  <code>open</code>, <code>close</code>, <code>ready</code>, <code>phase</code>, <code>start</code>, <code>end</code>, <code>lead</code>, <code>rating</code>, <code>handoff</code>, <code>message</code>.
                </div>
                <div className="dash-rec-actions" style={{ marginTop: 10 }}>
                  <a className="dash-btn sm" href="/sdk/remona.js" target="_blank" rel="noreferrer">remona.js</a>
                  <a className="dash-btn sm" href="/sdk/remona.d.ts" target="_blank" rel="noreferrer">TypeScript types</a>
                  <a className="dash-btn sm" href="/sdk/react/RemonaDemo.tsx" target="_blank" rel="noreferrer">React component</a>
                  <a className="dash-btn sm" href="/sdk/README.md" target="_blank" rel="noreferrer">SDK docs</a>
                </div>
              </section>

              <section className="dash-card">
                <h3>API v1</h3>
                <p className="dash-muted small">
                  Base <code>{origin}/api/v1</code> · <code>Authorization: Bearer YOUR_KEY</code>
                </p>
                <ul className="dash-endpoints">
                  <li><code>GET /me</code> — account & limits</li>
                  <li><code>GET|POST /demos</code>, <code>GET|PATCH /demos/:demo</code> — manage demos</li>
                  <li><code>POST /demos/:demo/knowledge</code> — add text / public pages</li>
                  <li><code>GET /demos/:demo/map</code> — live map & sandbox</li>
                  <li><code>GET /sessions</code>, <code>GET /sessions/:id</code> — sessions & conversations</li>
                  <li><code>GET /insights</code>, <code>GET|PATCH /findings</code></li>
                  <li><code>POST /images</code> — PNG/JPEG/WebP up to 1.5 MB</li>
                </ul>
              </section>

              <section className="dash-card">
                <h3>AI assistants (MCP)</h3>
                <p className="dash-muted small">The same operations as tools for Claude, Cursor, VS Code, ChatGPT and other MCP clients.</p>
                <p className="dash-muted small">
                  Dashboard connector for teammates (sign in through OAuth): <code>{origin}/mcp/dashboard</code>
                </p>
                <pre className="dash-code">{`{
  "mcpServers": {
    "remona": {
      "url": "${origin}/mcp",
      "headers": { "Authorization": "Bearer YOUR_KEY" }
    }
  }
}`}</pre>
                <p className="dash-muted small">
                  Tool list without signing in: <code>{origin}/.well-known/mcp-tools.json</code>
                </p>
                <p className="dash-muted small">
                  <strong>OAuth for MCP clients</strong> is built in: clients that support remote MCP auth discover
                  <code>{origin}/.well-known/oauth-protected-resource</code>, register dynamically, open a Remona consent page where you
                  sign in, and receive a scoped token (read or read + write) with refresh and revocation. No API key needed:
                </p>
                <pre className="dash-code">{`{
  "mcpServers": {
    "remona": {
      "url": "${origin}/mcp"
    }
  }
}`}</pre>
                <p className="dash-muted small">
                  OAuth endpoints: <code>/oauth/authorize</code> · <code>/oauth/token</code> · <code>/oauth/register</code> ·{' '}
                  <code>/oauth/revoke</code> · metadata <code>/.well-known/oauth-authorization-server</code>
                </p>
                <div className="dash-inline-panel" style={{ marginTop: 14 }}>
                  <div className="dash-inline-title">Connected assistants</div>
                  {oauthTokens.length === 0 ? (
                    <div className="dash-muted small">No assistant has connected to this workspace yet.</div>
                  ) : (
                    <ul className="key-list">
                      {oauthTokens.map((t) => (
                        <li key={t.client_id}>
                          <div>
                            <div className="key-name">{t.client_name} · {t.scope}</div>
                            <div className="dash-muted small">
                              connected {fmtDate(t.created_at)}
                              {t.user_id ? ` · user ${t.user_id}` : ''}
                            </div>
                          </div>
                          <div className="key-actions">
                            <button type="button" className="dash-btn sm danger" onClick={() => void revokeOAuthClient(t.client_id)}>
                              Disconnect
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </section>
            </div>
          </>
        )}
      </main>

      <Dialog.Root
        open={Boolean(reviewTemplate)}
        onOpenChange={(open) => {
          if (!open) {
            setReviewTemplate(null);
            setReviewData(null);
            setReviewMessage('');
          }
        }}
      >
        <Dialog.Portal>
          <Dialog.Backdrop className="dash-modal-backdrop" />
          <Dialog.Popup className="dash-modal">
            {reviewTemplate && (
              <>
                <div className="dash-modal-head">
                  <Dialog.Title asChild>
                    <h3>Reviews · {reviewTemplate.name}</h3>
                  </Dialog.Title>
                  <Dialog.Close className="dash-btn sm" aria-label="Close">
                    <X size={14} />
                  </Dialog.Close>
                </div>
                <div className="review-summary">
                  {reviewData?.summary?.count > 0 ? (
                    <>
                      <strong>★ {Number(reviewData.summary.average).toFixed(1)}</strong>
                      <span>{reviewData.summary.count} review{reviewData.summary.count === 1 ? '' : 's'}</span>
                    </>
                  ) : (
                    <span className="dash-muted small">No reviews yet.</span>
                  )}
                </div>
                <form className="dash-form review-form" onSubmit={submitReview}>
                  <div className="dash-inline-title">Write a review</div>
                  <div className="dash-grid2">
                    <label className="dash-field">
                      <span>Your name</span>
                      <input
                        value={reviewForm.authorName}
                        onChange={(e) => setReviewForm({ ...reviewForm, authorName: e.target.value })}
                        placeholder="Your name"
                        required
                      />
                    </label>
                    <label className="dash-field">
                      <span>Email (optional, used to update your review)</span>
                      <input
                        type="email"
                        value={reviewForm.email}
                        onChange={(e) => setReviewForm({ ...reviewForm, email: e.target.value })}
                        placeholder="you@company.com"
                      />
                    </label>
                  </div>
                  <div className="dash-grid2">
                    <label className="dash-field">
                      <span>Rating</span>
                      <select value={reviewForm.rating} onChange={(e) => setReviewForm({ ...reviewForm, rating: e.target.value })}>
                        <option value="5">★★★★★ · 5</option>
                        <option value="4">★★★★☆ · 4</option>
                        <option value="3">★★★☆☆ · 3</option>
                        <option value="2">★★☆☆☆ · 2</option>
                        <option value="1">★☆☆☆☆ · 1</option>
                      </select>
                    </label>
                    <label className="dash-field">
                      <span>Review title (optional)</span>
                      <input
                        value={reviewForm.title}
                        onChange={(e) => setReviewForm({ ...reviewForm, title: e.target.value })}
                        placeholder="e.g. Great starting point"
                      />
                    </label>
                  </div>
                  <label className="dash-field">
                    <span>Review</span>
                    <textarea
                      rows={3}
                      value={reviewForm.body}
                      onChange={(e) => setReviewForm({ ...reviewForm, body: e.target.value })}
                      placeholder="What did this template help you do?"
                    />
                  </label>
                  <div className="dash-rec-actions">
                    <button type="submit" className="dash-btn primary sm" disabled={reviewBusy}>
                      {reviewBusy ? 'Saving…' : 'Submit review'}
                    </button>
                  </div>
                  {reviewMessage && <div className="dash-muted small">{reviewMessage}</div>}
                </form>
                <div className="review-list">
                  {(reviewData?.reviews || []).length === 0 ? (
                    <div className="dash-empty">Be the first to review this template.</div>
                  ) : (
                    (reviewData?.reviews || []).map((review: any) => (
                      <article key={review.id} className="review-item">
                        <div className="review-item-head">
                          <strong>{review.authorName}</strong>
                          <span className="review-stars" aria-label={`${review.rating} out of 5 stars`}>
                            {'★'.repeat(review.rating)}{'☆'.repeat(5 - review.rating)}
                          </span>
                          {review.verifiedInstall && <span className="dash-badge subtle">Verified install</span>}
                        </div>
                        {review.title && <div className="review-item-title">{review.title}</div>}
                        {review.body && <p>{review.body}</p>}
                        <div className="dash-muted small">{fmtDate(review.updatedAt || review.createdAt)}</div>
                      </article>
                    ))
                  )}
                </div>
              </>
            )}
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>

      <Dialog.Root open={Boolean(embedFlow)} onOpenChange={(open) => { if (!open) setEmbedFlow(null); }}>
        <Dialog.Portal>
          <Dialog.Backdrop className="dash-modal-backdrop" />
          <Dialog.Popup className="dash-modal">
            {embedFlow && (
            <>
            <div className="dash-modal-head">
              <Dialog.Title asChild>
                <h3>Share &amp; embed · {embedFlow.name}</h3>
              </Dialog.Title>
              <Dialog.Close className="dash-btn sm" aria-label="Close">
                <X size={14} />
              </Dialog.Close>
            </div>
            <div className="dash-share-kit">
              <section className="dash-share-section">
                <div className="dash-inline-title">Website button (script)</div>
                <pre className="dash-code">{shareChannels.website || embedSnippet(embedFlow)}</pre>
                <button type="button" className="dash-btn sm" onClick={() => void copy(shareChannels.website || embedSnippet(embedFlow), 'Copied')}>
                  Copy button snippet
                </button>
              </section>
              <section className="dash-share-section">
                <div className="dash-inline-title">Inline embed inside a page</div>
                <pre className="dash-code">{shareChannels.inline || embedInlineSnippet(embedFlow)}</pre>
                <button type="button" className="dash-btn sm" onClick={() => void copy(shareChannels.inline || embedInlineSnippet(embedFlow), 'Copied')}>
                  Copy inline snippet
                </button>
              </section>
              <div className="dash-share-grid">
                <section className="dash-share-section">
                  <div className="dash-inline-title">Email signature (HTML)</div>
                  <pre className="dash-code">{shareChannels.email || 'Loading email snippet…'}</pre>
                  {shareChannels.email && (
                    <button type="button" className="dash-btn sm" onClick={() => void copy(shareChannels.email, 'Copied')}>
                      Copy email HTML
                    </button>
                  )}
                </section>
                <section className="dash-share-section">
                  <div className="dash-inline-title">Slack message</div>
                  <pre className="dash-code">{shareChannels.slack || 'Loading Slack message…'}</pre>
                  {shareChannels.slack && (
                    <button type="button" className="dash-btn sm" onClick={() => void copy(shareChannels.slack, 'Copied')}>
                      Copy Slack message
                    </button>
                  )}
                </section>
                <section className="dash-share-section">
                  <div className="dash-inline-title">Microsoft Teams message</div>
                  <pre className="dash-code">{shareChannels.teams || 'Loading Teams message…'}</pre>
                  {shareChannels.teams && (
                    <button type="button" className="dash-btn sm" onClick={() => void copy(shareChannels.teams, 'Copied')}>
                      Copy Teams message
                    </button>
                  )}
                </section>
                <section className="dash-share-section">
                  <div className="dash-inline-title">WhatsApp / chat</div>
                  <pre className="dash-code">{shareChannels.whatsapp || 'Loading WhatsApp text…'}</pre>
                  {shareChannels.whatsapp && (
                    <button type="button" className="dash-btn sm" onClick={() => void copy(shareChannels.whatsapp, 'Copied')}>
                      Copy WhatsApp text
                    </button>
                  )}
                </section>
                <section className="dash-share-section">
                  <div className="dash-inline-title">SMS</div>
                  <pre className="dash-code">{shareChannels.sms || 'Loading SMS text…'}</pre>
                  {shareChannels.sms && (
                    <button type="button" className="dash-btn sm" onClick={() => void copy(shareChannels.sms, 'Copied')}>
                      Copy SMS text
                    </button>
                  )}
                </section>
                <section className="dash-share-section">
                  <div className="dash-inline-title">QR code (print / events)</div>
                  {shareChannels.qr ? (
                    <>
                      <img className="dash-qr" src={shareChannels.qr} alt={`QR code for ${embedFlow.name}`} loading="lazy" />
                      <div className="dash-rec-actions">
                        <a className="dash-btn sm" href={shareChannels.qr} target="_blank" rel="noreferrer">
                          Open QR SVG
                        </a>
                        <button type="button" className="dash-btn sm" onClick={() => void copy(shareChannels.qrUrl || '', 'Copied')}>
                          Copy QR link
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="dash-muted small">Loading QR code…</div>
                  )}
                </section>
              </div>
              <section className="dash-share-section">
                <div className="dash-inline-title">Direct link (UTM-tagged channels are generated per channel)</div>
                <pre className="dash-code">{shareChannels.direct || `${origin}/d/${embedFlow.slug || embedFlow.token}`}</pre>
                <div className="dash-inline-title" style={{ marginTop: 10 }}>
                  Link with visitor tracking
                </div>
                <pre className="dash-code">{`${origin}/d/${embedFlow.slug || embedFlow.token}?uid={user_id}&utm_source=welcome-mail`}</pre>
              </section>
            </div>
            </>
            )}
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>

      <Dialog.Root open={Boolean(healthFlow)} onOpenChange={(open) => { if (!open) setHealthFlow(null); }}>
        <Dialog.Portal>
          <Dialog.Backdrop className="dash-modal-backdrop" />
          <Dialog.Popup className="dash-modal">
            {healthFlow && (
              <>
                <div className="dash-modal-head">
                  <Dialog.Title asChild>
                    <h3>Demo health · {healthFlow.name}</h3>
                  </Dialog.Title>
                  <Dialog.Close className="dash-btn sm" aria-label="Close">
                    <X size={14} />
                  </Dialog.Close>
                </div>
                {healthReport ? (
                  <div className="demo-health-dialog">
                    <div className={`demo-health-hero status-${healthReport.health?.status || 'attention'}`}>
                      <div className="demo-health-score">
                        {healthReport.health?.score}
                        <small>/100</small>
                      </div>
                      <div>
                        <strong>
                          {healthReport.health?.grade} · {healthReport.health?.label}
                        </strong>
                        <div className="dash-muted small">
                          {healthReport.summary?.pass} pass · {healthReport.summary?.warn} warn · {healthReport.summary?.fail} fail
                          {healthReport.deep ? ' · deep check' : ''}
                        </div>
                      </div>
                    </div>
                    <div className="dash-rec-actions">
                      <button type="button" className="dash-btn sm" onClick={() => void runHealthCheck(false)} disabled={healthBusy}>
                        {healthBusy ? 'Checking…' : 'Run checks'}
                      </button>
                      <button type="button" className="dash-btn sm" onClick={() => void runHealthCheck(true)} disabled={healthBusy}>
                        Deep check (drift + live)
                      </button>
                      <button
                        type="button"
                        className="dash-btn sm primary"
                        onClick={() => void applyHealthAutofix()}
                        disabled={healthBusy}
                      >
                        Apply safe autofixes
                      </button>
                    </div>
                    {healthMessage && <div className="dash-muted small demo-health-message">{healthMessage}</div>}
                    {healthReport.suggestions?.length > 0 && (
                      <section className="demo-health-section">
                        <h4>Suggested fixes ({healthReport.suggestions.length})</h4>
                        <ul className="demo-fix-list">
                          {healthReport.suggestions.map((suggestion: any) => (
                            <li key={suggestion.checkId}>
                              <div>
                                <strong>{suggestion.title}</strong>{' '}
                                <span className={`dash-badge subtle ${suggestion.severity}`}>{suggestion.severity}</span>
                                {suggestion.autoFixable && <span className="demo-fix-auto">auto-fix</span>}
                              </div>
                              <p>{suggestion.summary}</p>
                              <p className="dash-muted small">{suggestion.recommendation}</p>
                            </li>
                          ))}
                        </ul>
                      </section>
                    )}
                    <section className="demo-health-section">
                      <h4>Checks</h4>
                      <ul className="finding-list">
                        {healthReport.checks.map((check: any) => (
                          <li key={check.id}>
                            <div>
                              <strong>{check.title}</strong> · {check.status} · {check.detail}
                            </div>
                          </li>
                        ))}
                      </ul>
                    </section>
                  </div>
                ) : (
                  <div className="dash-empty">{healthBusy ? 'Running demo checks…' : healthMessage || 'No report yet.'}</div>
                )}
              </>
            )}
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>

      <Drawer.Root open={Boolean(selectedSession)} onOpenChange={(open) => { if (!open) setSelectedSession(null); }} direction="right">
        <Drawer.Portal>
          <Drawer.Overlay className="dash-drawer-overlay" />
          <Drawer.Content className="dash-drawer-content">
            {selectedSession && (
            <>
            <div className="dash-drawer-head">
              <Drawer.Title asChild>
                <h3>Session · {flowName(selectedSession.flowId)}</h3>
              </Drawer.Title>
              <Drawer.Close asChild>
                <button type="button" className="dash-btn sm" aria-label="Close">
                  <X size={14} />
                </button>
              </Drawer.Close>
            </div>
            <div className="session-meta-grid">
              <div>
                <span className="dash-muted small">Started</span>
                <div>{fmtDate(selectedSession.startedAt || selectedSession.createdAt)}</div>
              </div>
              <div>
                <span className="dash-muted small">Length</span>
                <div>{fmtDuration(selectedSession.durationSeconds)}</div>
              </div>
              <div>
                <span className="dash-muted small">Visitor</span>
                <div>
                  {selectedSession.visitor?.email || selectedSession.lead?.email || '—'}
                  {selectedSession.visitor?.name ? ` · ${selectedSession.visitor.name}` : ''}
                </div>
              </div>
              <div>
                <span className="dash-muted small">Source / page</span>
                <div>
                  {selectedSession.source?.utm_source || '—'} {selectedSession.page ? `· ${selectedSession.page}` : ''}
                </div>
              </div>
              {selectedSession.branch && (
                <div>
                  <span className="dash-muted small">Path / task</span>
                  <div>
                    {selectedSession.branchLabel || selectedSession.branch}
                    {selectedSession.task ? ` — ${selectedSession.task}` : ''}
                  </div>
                </div>
              )}
              <div>
                <span className="dash-muted small">Status</span>
                <div>
                  {selectedSession.status} · {selectedSession.completed ? 'completed' : 'not completed'}
                  {selectedSession.ready !== undefined && selectedSession.ready !== null
                    ? ` · ${selectedSession.ready ? 'Ready' : 'Not ready'}`
                    : ''}
                </div>
              </div>
              <div>
                <span className="dash-muted small">Rating</span>
                <div>{selectedSession.rating ? `${selectedSession.rating}★` : '—'}</div>
              </div>
              <div>
                <span className="dash-muted small">Lead intelligence</span>
                <div>
                  {selectedSession.intelligence
                    ? `${selectedSession.intelligence.score}/100 · ${selectedSession.intelligence.intent}`
                    : '—'}
                </div>
              </div>
            </div>
            {selectedSession.intelligence && (
              <div className="session-summary">
                <span className="dash-muted small">Next best action</span>
                <p>{selectedSession.intelligence.nextAction}</p>
                {selectedSession.intelligence.signals.length > 0 && (
                  <div className="dash-chips">
                    {selectedSession.intelligence.signals.map((sig: string) => (
                      <span className="dash-chip" key={sig}>{sig}</span>
                    ))}
                  </div>
                )}
              </div>
            )}
            {selectedSession.summary && (
              <div className="session-summary">
                <span className="dash-muted small">Summary</span>
                <p>{selectedSession.summary}</p>
              </div>
            )}
            {selectedSession.handoff && (
              <div className="session-handoff">
                <div className="dash-section-head">
                  <h3>Warm handoff</h3>
                  <span className={`dash-badge subtle ${selectedSession.handoff.status === 'resolved' ? 'ok' : ''}`}>
                    {selectedSession.handoff.status}
                  </span>
                  <div className="dash-rec-actions">
                    <button type="button" className="dash-btn sm" onClick={() => void notifyHandoff()} disabled={handoffActionBusy === 'notify'}>
                      {handoffActionBusy === 'notify' ? 'Sending…' : 'Resend brief'}
                    </button>
                    {selectedSession.handoff.status !== 'resolved' && (
                      <button type="button" className="dash-btn sm" onClick={() => void resolveHandoff()} disabled={handoffActionBusy === 'resolve'}>
                        {handoffActionBusy === 'resolve' ? 'Resolving…' : 'Mark resolved'}
                      </button>
                    )}
                  </div>
                </div>
                <div className="dash-muted small">
                  Requested {fmtDate(selectedSession.handoff.requestedAt)}
                  {selectedSession.handoff.reason ? ` · ${selectedSession.handoff.reason}` : ''}
                  {selectedSession.handoff.notifiedAt ? ` · team notified ${fmtDate(selectedSession.handoff.notifiedAt)}` : ''}
                  {selectedSession.handoff.resolvedAt ? ` · resolved ${fmtDate(selectedSession.handoff.resolvedAt)}` : ''}
                </div>
                {selectedSession.handoff.brief ? (
                  <>
                    <div className="handoff-brief-card">
                      <div className="dash-inline-title">
                        AI brief{' '}
                        <span className="dash-badge subtle">{selectedSession.handoff.brief.source === 'llm' ? 'LLM' : 'rules'}</span>
                      </div>
                      <p>{selectedSession.handoff.brief.summary}</p>
                      <div className="handoff-next-step">
                        <strong>Next step:</strong> {selectedSession.handoff.brief.nextStep}
                      </div>
                      {selectedSession.handoff.brief.keyQuestions?.length > 0 && (
                        <div>
                          <div className="dash-muted small">Open questions</div>
                          <ul className="handoff-questions">
                            {selectedSession.handoff.brief.keyQuestions.map((q: string, i: number) => (
                              <li key={i}>{q}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                    {(selectedSession.handoff.brief.bookingUrl || selectedSession.handoff.brief.meetingUrl) && (
                      <div className="handoff-links">
                        {selectedSession.handoff.brief.bookingUrl && (
                          <a className="dash-btn sm" href={selectedSession.handoff.brief.bookingUrl} target="_blank" rel="noreferrer">
                            Booking link ↗
                          </a>
                        )}
                        {selectedSession.handoff.brief.meetingUrl && (
                          <a className="dash-btn sm" href={selectedSession.handoff.brief.meetingUrl} target="_blank" rel="noreferrer">
                            Meeting room ↗
                          </a>
                        )}
                        {selectedSession.handoff.brief.bookingUrl && (
                          <button
                            type="button"
                            className="dash-btn sm"
                            onClick={() => void copy(selectedSession.handoff!.brief.bookingUrl, 'Booking link copied')}
                          >
                            Copy booking link
                          </button>
                        )}
                      </div>
                    )}
                    {selectedSession.handoff.brief.suggestedReplies?.length > 0 && (
                      <div className="handoff-replies">
                        {selectedSession.handoff.brief.suggestedReplies.map((reply: any, i: number) => (
                          <div className="handoff-reply" key={i}>
                            <div className="dash-muted small">{reply.label}</div>
                            <p>{reply.text}</p>
                            <div>
                              <button
                                type="button"
                                className="dash-btn sm"
                                onClick={() => void copy(reply.text, 'Suggested reply copied')}
                              >
                                Copy reply
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                    {selectedSession.handoff.brief.slots?.length > 0 && (
                      <div>
                        <div className="dash-muted small">
                          Suggested times · {selectedSession.handoff.brief.slots[0].timezone}
                        </div>
                        <div className="dash-chips">
                          {selectedSession.handoff.brief.slots.map((slot: any) => (
                            <span className="dash-chip" key={slot.start}>
                              {slot.label}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                    {selectedSession.handoff.deliveries && selectedSession.handoff.deliveries.length > 0 && (
                      <div>
                        <div className="dash-muted small">Notifications</div>
                        <ul className="handoff-deliveries">
                          {selectedSession.handoff.deliveries.map((delivery, i) => (
                            <li key={i}>
                              <strong>{delivery.provider}</strong> · {delivery.ok ? 'ok' : 'failed'} · {fmtDate(delivery.at)}
                              {delivery.detail ? ` · ${delivery.detail}` : ''}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {selectedSession.handoff.brief.transcript?.length > 0 && (
                      <details className="handoff-transcript">
                        <summary className="dash-muted small">
                          Transcript excerpt sent with the brief ({selectedSession.handoff.brief.transcript.length} lines)
                        </summary>
                        <div className="session-transcript">
                          {selectedSession.handoff.brief.transcript.map((line: any, i: number) => (
                            <div key={i} className={`session-line ${line.role}`}>
                              <span>{line.role === 'assistant' ? 'Agent' : line.role === 'user' ? 'Visitor' : line.role}</span>
                              {line.text}
                            </div>
                          ))}
                        </div>
                      </details>
                    )}
                  </>
                ) : (
                  <div className="dash-muted small">The handoff brief has not been generated yet.</div>
                )}
              </div>
            )}
            {selectedSession.recording && (
              <div className="session-recording">
                <span className="dash-muted small">Session recording</span>
                {selectedSession.recording.status === 'ready' && selectedSession.recording.videoUrl ? (
                  <>
                    <video controls preload="metadata" src={selectedSession.recording.videoUrl} />
                    <div className="dash-rec-actions">
                      <a className="dash-btn sm" href={selectedSession.recording.videoUrl} target="_blank" rel="noreferrer">
                        Open / download MP4
                      </a>
                      <span className="dash-muted small">
                        {selectedSession.recording.durationSeconds ? `${selectedSession.recording.durationSeconds}s` : ''}
                        {selectedSession.recording.hasAudio ? ' · with voice track' : ' · video only'}
                      </span>
                    </div>
                  </>
                ) : (
                  <div className="dash-muted small">
                    Recording {selectedSession.recording.status}
                    {selectedSession.recording.error ? `: ${selectedSession.recording.error}` : ''}
                  </div>
                )}
              </div>
            )}
            {selectedSession.screensReached && selectedSession.screensReached.length > 0 && (
              <div className="session-screens">
                <span className="dash-muted small">Screens reached</span>
                <div className="dash-chips">
                  {selectedSession.screensReached.map((u, i) => (
                    <span className="dash-chip" key={i}>
                      {u}
                    </span>
                  ))}
                </div>
              </div>
            )}
            {selectedSession.answers && selectedSession.answers.length > 0 && (
              <div className="session-answers">
                <span className="dash-muted small">Qualifying answers</span>
                {selectedSession.answers.map((a, i) => (
                  <div key={i}>
                    <strong>{a.question}</strong> → {a.answer}
                  </div>
                ))}
              </div>
            )}
            {selectedSession.recording?.status === 'ready' && (
              <div className="session-recording">
                <div className="dash-section-head">
                  <h3>Highlight clip</h3>
                  <button type="button" className="dash-btn sm" onClick={() => void createHighlight()} disabled={highlightBusy}>
                    {highlightBusy ? 'Rendering clip…' : 'Create highlight clip'}
                  </button>
                </div>
                <div className="dash-muted small">
                  Auto-picks a short exchange from the recording and exports 16:9 + 9:16 with burned-in captions and brand/CTA overlay.
                </div>
                {highlightJob && (
                  <div className="dash-muted small">
                    {highlightJob.status} — {highlightJob.progress}
                    {highlightJob.error ? ` · ${highlightJob.error}` : ''}
                  </div>
                )}
                {highlightJob?.status === 'ready' && (
                  <div className="dash-video-preview">
                    {(highlightJob.outputs || []).map((o: any) => (
                      <div key={o.format} className="dash-video-item">
                        <div className="dash-muted small">{o.format} · {o.width}×{o.height} · {highlightJob.durationSeconds}s</div>
                        <video controls preload="metadata" src={o.url} />
                        <a className="dash-btn sm" href={o.url} target="_blank" rel="noreferrer">Open MP4</a>
                      </div>
                    ))}
                    {highlightJob.captionsUrl && (
                      <a className="dash-btn sm" href={highlightJob.captionsUrl} target="_blank" rel="noreferrer">SRT captions</a>
                    )}
                  </div>
                )}
                {highlightError && <div className="dash-inline-error">{highlightError}</div>}
              </div>
            )}
            {(selectedSession.recap || selectedSession.followUp || selectedSession.crm?.length || selectedSession.crmContext || selectedSession.routing || selectedSession.alerts?.length) && (
              <div className="session-outreach">
                <div className="dash-section-head">
                  <h3>Follow-up emails & CRM</h3>
                  <div className="dash-rec-actions">
                    <button type="button" className="dash-btn sm" onClick={() => void syncSessionCrm()}>
                      Sync CRM
                    </button>
                    <button type="button" className="dash-btn sm" onClick={() => void refreshSessionCrm()}>
                      Refresh CRM context
                    </button>
                  </div>
                </div>
                {(selectedSession.routing || selectedSession.alerts?.length || selectedSession.crmContext) && (
                  <div className="dash-inline-panel" style={{ marginBottom: 12 }}>
                    <div className="dash-inline-title">CRM context & lead routing</div>
                    {selectedSession.routing && (
                      <div className="dash-muted small">
                        Routed{selectedSession.routing.assignee ? ` to ${selectedSession.routing.assignee}` : ''}
                        {selectedSession.routing.email ? ` <${selectedSession.routing.email}>` : ''}
                        {selectedSession.routing.ruleName ? ` · ${selectedSession.routing.ruleName}` : ''}
                        {' · '}
                        {selectedSession.routing.reason}
                        {selectedSession.routing.score !== undefined ? ` · score ${selectedSession.routing.score}` : ''}
                        {selectedSession.routing.note ? ` · ${selectedSession.routing.note}` : ''}
                      </div>
                    )}
                    {selectedSession.crmContext && (
                      <div className="dash-muted small">
                        {selectedSession.crmContext.provider} · {selectedSession.crmContext.name || selectedSession.crmContext.email || selectedSession.crmContext.externalId}
                        {selectedSession.crmContext.company ? ` · ${selectedSession.crmContext.company}` : ''}
                        {selectedSession.crmContext.lifecycleStage ? ` · lifecycle ${selectedSession.crmContext.lifecycleStage}` : ''}
                        {selectedSession.crmContext.owner ? ` · owner ${selectedSession.crmContext.owner}` : ''}
                        {selectedSession.crmContext.dealStage ? ` · deal ${selectedSession.crmContext.dealStage}` : ''}
                        {selectedSession.crmContext.dealAmount !== undefined
                          ? ` ${selectedSession.crmContext.dealCurrency || ''} ${selectedSession.crmContext.dealAmount}`
                          : ''}
                        {' · pulled '}
                        {fmtDate(selectedSession.crmContext.pulledAt)}
                      </div>
                    )}
                    {selectedSession.alerts && selectedSession.alerts.length > 0 && (
                      <ul className="finding-list">
                        {selectedSession.alerts.map((a, i) => (
                          <li key={i}>
                            <div>
                              <strong>{a.kind === 'hot_lead' ? 'Hot lead alert' : 'Routing alert'}</strong> · {a.provider} ·{' '}
                              {a.ok ? 'ok' : 'failed'} · {fmtDate(a.at)}
                              {a.detail ? ` · ${a.detail}` : ''}
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
                {selectedSession.emailEvents && selectedSession.emailEvents.length > 0 && (
                  <div className="dash-muted small">
                    Email engagement: {selectedSession.emailEvents.filter((e) => e.type === 'open').length} open(s) ·{' '}
                    {selectedSession.emailEvents.filter((e) => e.type === 'click').length} click(s)
                    {selectedSession.emailEvents.some((e) => e.type === 'unsubscribe') ? ' · unsubscribed' : ''}
                  </div>
                )}
                {selectedSession.recap && (
                  <div className="outreach-draft">
                    <div className="dash-muted small">
                      Recap{selectedSession.recap.sentAt ? ` · sent ${fmtDate(selectedSession.recap.sentAt)}` : ' · draft'}
                      {selectedSession.recap.to ? ` · to ${selectedSession.recap.to}` : ''}
                    </div>
                    <strong>{selectedSession.recap.subject}</strong>
                    <pre>{selectedSession.recap.body}</pre>
                    <div className="dash-rec-actions">
                      <button
                        type="button"
                        className="dash-btn sm"
                        onClick={() => void copy(selectedSession.recap!.body, 'Recap copied')}
                      >
                        Copy recap
                      </button>
                      <button type="button" className="dash-btn sm" onClick={() => void sendSessionDraft('recap')}>
                        Send recap
                      </button>
                    </div>
                    {selectedSession.recap.error && <div className="dash-muted small">Slanje: {selectedSession.recap.error}</div>}
                  </div>
                )}
                {selectedSession.followUp && (
                  <div className="outreach-draft">
                    <div className="dash-muted small">
                      Follow-up{selectedSession.followUp.dueAt ? ` · due ${fmtDate(selectedSession.followUp.dueAt)}` : ''}
                      {selectedSession.followUp.sentAt
                        ? ` · sent ${fmtDate(selectedSession.followUp.sentAt)}`
                        : selectedSession.followUp.canceledAt
                          ? ` · canceled ${fmtDate(selectedSession.followUp.canceledAt)}`
                          : ' · scheduled'}
                      {selectedSession.followUp.to ? ` · to ${selectedSession.followUp.to}` : ''}
                    </div>
                    <strong>{selectedSession.followUp.subject}</strong>
                    <pre>{selectedSession.followUp.body}</pre>
                    <div className="dash-rec-actions">
                      <button
                        type="button"
                        className="dash-btn sm"
                        onClick={() => void copy(selectedSession.followUp!.body, 'Follow-up copied')}
                      >
                        Copy follow-up
                      </button>
                      {!selectedSession.followUp.sentAt && !selectedSession.followUp.canceledAt && (
                        <>
                          <button type="button" className="dash-btn sm" onClick={() => void sendSessionDraft('followUp')}>
                            Send now
                          </button>
                          <button type="button" className="dash-btn sm danger" onClick={() => void cancelSessionFollowUp()}>
                            Cancel follow-up
                          </button>
                        </>
                      )}
                    </div>
                    {selectedSession.followUp.error && <div className="dash-muted small">Slanje: {selectedSession.followUp.error}</div>}
                  </div>
                )}
                {selectedSession.crm && selectedSession.crm.length > 0 && (
                  <ul className="finding-list">
                    {selectedSession.crm.map((d, i) => (
                      <li key={i}>
                        <div>
                          <strong>{d.provider}</strong> · {d.ok ? 'ok' : 'failed'} · {fmtDate(d.at)}
                          {d.detail ? ` · ${d.detail}` : ''}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <div className="session-transcript">
              <span className="dash-muted small">Conversation</span>
              {selectedSession.transcript.length === 0 ? (
                <div className="dash-muted">No conversation yet.</div>
              ) : (
                selectedSession.transcript.map((t, i) => (
                  <div key={i} className={`session-line ${t.role}`}>
                    <span>{t.role === 'assistant' ? 'Agent' : t.role === 'user' ? 'Visitor' : t.role}</span>
                    {t.text}
                  </div>
                ))
              )}
            </div>
            </>
            )}
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  let rendered: React.ReactNode = value;
  if (typeof value === 'number') {
    rendered = <NumberTicker value={value} />;
  } else if (typeof value === 'string') {
    const pct = value.match(/^(-?\d+(?:\.\d+)?)(%)$/);
    if (pct) rendered = <NumberTicker value={Number(pct[1])} suffix="%" />;
  }
  return (
    <div className="stat-card">
      <div className="stat-value">{rendered}</div>
      <div className="stat-label">{label}</div>
    </div>
  );
}
