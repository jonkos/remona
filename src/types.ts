export type ActionType = 'click' | 'type' | 'navigate' | 'scroll' | 'wait' | 'done';

export type AgentAction = {
  type: ActionType;
  elementId?: string;
  matchText?: string;
  text?: string;
  path?: string;
  dy?: number;
  ms?: number;
  summary?: string;
};

export type FlowStep = {
  say?: string;
  action?: ActionType;
  /** za skriptovani režim: nađi interaktivni element po tekstu */
  matchText?: string;
  elementId?: string;
  text?: string;
  path?: string;
  dy?: number;
  ms?: number;
};

export type LinkCard = { label: string; url: string };

/** Spoken substitution for TTS: written text "from" is spoken as "to". */
export type Pronunciation = { from: string; to: string };

export type SandboxPlace = { name: string; url: string };

/** Settings for a Live demo: where the product opens and what the agent may do there. */
export type SandboxSettings = {
  url?: string;
  enter?: string[];
  places?: SandboxPlace[];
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
  /** Create a fresh, isolated sandbox target for every visitor session. */
  perVisitor?: boolean;
  /** Optional external allocation endpoint (POST JSON) returning { url, externalId? }. */
  allocateUrl?: string;
  /** Optional external release endpoint called when the visitor's call ends. */
  releaseUrl?: string;
};

export type KnowledgeSync = {
  provider: string;
  source: string;
  at: string;
  pages: number;
  chars: number;
  warnings?: string[];
  truncated?: boolean;
};

export type SandboxLease = {
  key: string;
  url?: string;
  externalId?: string;
  status: 'active' | 'released' | 'failed';
  allocatedAt: string;
  releasedAt?: string;
  error?: string;
};

export type QualifyConfig = {
  questions: string[];
  ready_when?: string;
  ready_link?: string;
  other_link?: string;
};

/** A clickable area in a recorded screen (normalized 0..1 viewport coordinates). */
export type ScreenHotspot = {
  id: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Screen id to switch to when the visitor clicks this hotspot. */
  target?: string;
  /** Optional multiple destination screens (click cycles to the next one). */
  targets?: string[];
  tag?: string;
};

export type ScreenDriftResult = {
  screenId: string;
  title: string;
  url: string;
  status: 'ok' | 'changed' | 'unreachable';
  missingHotspots: string[];
  hotspotCount: number;
  titleNow?: string;
  detail?: string;
  /** Pixel-level comparison between the saved screen image and the current page screenshot. */
  visual?: { status: 'same' | 'changed' | 'unavailable'; diffRatio?: number; detail?: string };
};

/** A recorded screen for a Mapped demo. */
export type ScreenRecord = {
  id?: string;
  title?: string;
  image?: string;
  caption?: string;
  /** More text the agent may narrate or answer from while this screen is shown. */
  text?: string;
  /** Original URL captured for this screen, when recorded from a live app. */
  url?: string;
  /** Clickable areas overlaid on the recorded image. */
  hotspots?: ScreenHotspot[];
};

export type ScreenDriftReport = {
  at: string;
  results: ScreenDriftResult[];
};

export type VoiceSampleQuality = 'short' | 'ideal' | 'long';
export type FlowSelfHeal = {
  /** Scheduled synthetic monitoring + automatic repair/rollback for this demo. */
  enabled?: boolean;
  /** Re-record broken mapped screens when drift is detected. */
  autoRepair?: boolean;
  /** Restore the latest healthy snapshot when repair fails. */
  autoRollback?: boolean;
  /** Optional webhook that receives self-heal status alerts. */
  webhookUrl?: string;
  /** Also post alerts to Slack when SLACK_WEBHOOK_URL is configured. */
  slack?: boolean;
  lastRunAt?: string;
  lastStatus?: 'healthy' | 'degraded' | 'healed' | 'rolled_back' | 'broken';
  lastMessage?: string;
  lastAction?: string;
  lastHealAt?: string;
  lastRollbackAt?: string;
  lastAlertAt?: string;
  lastAlertOk?: boolean;
  lastAlertDetail?: string;
  consecutiveFailures?: number;
};

/** A previously healthy demo configuration kept for self-heal rollback. */
export type FlowSnapshot = {
  id: string;
  flowId: string;
  teamId: string;
  createdAt: string;
  reason: string;
  healthScore?: number;
  healthGrade?: string;
  data: Partial<Flow>;
};

export type VoiceProfile = {
  id: string;
  teamId: string;
  name: string;
  engine: 'kokoro' | 'piper' | 'zipvoice' | 'rvc';
  language: string;
  /** Kokoro voice name (e.g. af_heart), when engine=kokoro. */
  voice?: string;
  /** Relative file name inside DATA_DIR/voices, used by zipvoice zero-shot cloning. */
  referenceAudio?: string;
  /** Exact transcript of referenceAudio. */
  referenceText?: string;
  /** RVC: uploaded .pth model and optional .index file inside DATA_DIR/voices. */
  rvcModel?: string;
  rvcIndex?: string;
  /** RVC base voice synthesized by Kokoro before conversion (default af_heart). */
  baseVoice?: string;
  /** RVC pitch shift in semitones. */
  rvcPitch?: number;
  /** Measured length of the uploaded reference sample (ZipVoice). */
  sampleDurationSeconds?: number;
  /** Short (<30 s), ideal (30–60 s) or long (>60 s) reference sample. */
  sampleQuality?: VoiceSampleQuality;
  /** Consent record for cloned voices (ZipVoice / RVC). */
  consent?: {
    confirmed: boolean;
    confirmedBy?: string;
    confirmedAt?: string;
    statement: string;
    revokedAt?: string;
    revokedBy?: string;
  };
  description?: string;
  createdAt: string;
  updatedAt: string;
};

export type BrandVoiceVariant = {
  language: string;
  /** Optional voice profile for this language; omitted means the system default voice. */
  voiceProfileId?: string;
};

/** Reusable voice preset: chosen voice, pronunciation dictionary and multilingual variants. */
export type BrandVoice = {
  id: string;
  teamId: string;
  name: string;
  description?: string;
  language: string;
  /** Primary voice profile; omitted means the system default Kokoro/Piper voice. */
  voiceProfileId?: string;
  /** Tone guidance shown to the team and used in preview scripts. */
  tone?: string;
  /** Text used by the one-click voice preview. */
  sampleText?: string;
  pronunciations: Pronunciation[];
  variants: BrandVoiceVariant[];
  createdAt: string;
  updatedAt: string;
};

export type BrandVoiceTemplate = {
  id: string;
  name: string;
  description: string;
  language: string;
  tone: string;
  sampleText: string;
  pronunciations: Pronunciation[];
};

/** A deterministic quality assertion for a demo answer. */
export type GoldenQuestion = {
  id?: string;
  question: string;
  /** Canonical expected answer text; content-token overlap is scored. */
  expected?: string;
  /** Every phrase must appear in the retrieved answer (case-insensitive). */
  mustInclude?: string[];
  /** None of these phrases may appear in the retrieved answer. */
  mustNotInclude?: string[];
};

export type HelpDocKind = 'article' | 'onboarding' | 'faq';

export type HelpDocSection = {
  id: string;
  heading: string;
  body: string;
  bullets?: string[];
};

export type HelpDocStep = {
  id: string;
  title: string;
  body: string;
  screenId?: string;
  image?: string;
  caption?: string;
};

export type HelpDocFaqItem = {
  question: string;
  answer: string;
  source?: 'golden' | 'transcript' | 'knowledge' | 'starter';
};

export type HelpDoc = {
  id: string;
  flowId: string;
  teamId: string;
  slug: string;
  title: string;
  kind: HelpDocKind;
  summary: string;
  sections: HelpDocSection[];
  steps: HelpDocStep[];
  faq: HelpDocFaqItem[];
  status: 'draft' | 'published';
  language?: string;
  generatedFrom?: {
    screens: number;
    steps: number;
    knowledgeChars: number;
    sessions: number;
    goldenQuestions: number;
    transcriptQuestions: number;
    at: string;
  };
  viewCount: number;
  createdAt: string;
  updatedAt: string;
  publishedAt?: string;
};

export type BuyerPersonaId = 'skeptic' | 'cfo' | 'technical' | 'end_user' | 'champion';

export type BuyerPanelTurnResult = {
  stage: 'discovery' | 'objection' | 'next_step';
  question: string;
  answer: string;
  answered: boolean;
  score: number;
  matchedKeywords: string[];
  missingKeywords: string[];
};

export type BuyerPanelGap = {
  personaId: string;
  personaLabel: string;
  question: string;
  reason: string;
  keywords?: string[];
};

export type BuyerPanelSuggestedQuestion = GoldenQuestion & {
  kind: 'regression' | 'gap';
  personaId: string;
};

export type BuyerPanelPersonaResult = {
  personaId: string;
  label: string;
  buyerName: string;
  role: string;
  goal: string;
  turns: BuyerPanelTurnResult[];
  answerScore: number;
  persuasionScore: number;
  verdict: 'strong' | 'mixed' | 'weak';
  gaps: BuyerPanelGap[];
  summary: string;
};

export type BuyerPanelRun = {
  id: string;
  flowId: string;
  teamId: string;
  createdAt: string;
  mode: 'llm' | 'heuristic';
  personaIds: string[];
  personas: BuyerPanelPersonaResult[];
  score: number;
  answerScore: number;
  persuasionScore: number;
  gaps: BuyerPanelGap[];
  suggestedQuestions: BuyerPanelSuggestedQuestion[];
  summary: string;
};

export type FlowMarketplace = {
  category?: string;
  tags?: string[];
  description?: string;
  author?: string;
  featured?: boolean;
  installs?: number;
  /** Listed in the workspace's private team catalog (not public unless also listed). */
  teamCatalog?: boolean;
};

export type MarketplaceAuthorProfile = {
  displayName?: string;
  website?: string;
  supportEmail?: string;
  verificationToken?: string;
  requestedAt?: string;
  verified?: boolean;
  verifiedAt?: string;
};

export type MarketplaceReview = {
  id: string;
  flowId: string;
  /** Reviewer workspace, when authenticated/known. */
  teamId?: string;
  authorName: string;
  email?: string;
  rating: number;
  title?: string;
  body?: string;
  hidden?: boolean;
  /** Reviewer's workspace has installed/forked this template. */
  verifiedInstall?: boolean;
  createdAt: string;
  updatedAt?: string;
};

export type MarketplaceCollection = {
  id: string;
  name: string;
  description?: string;
  /** Demo ids; only listed active demos are exposed publicly. */
  templateIds: string[];
  featured?: boolean;
  createdByTeamId?: string;
  createdAt: string;
  updatedAt?: string;
};

export type FlowForkSource = {
  demoId: string;
  name: string;
  slug?: string;
  at: string;
};

export type FlowMode = 'live' | 'mapped';
export type FlowStatus = 'active' | 'paused' | 'archived';

export type Flow = {
  id: string;
  teamId: string;
  /** Private token used in /d/<token> links. */
  token: string;
  /** Optional readable link, /d/<slug>. */
  slug?: string;
  name: string;
  /** What is presented, the way the agent says it: "Lumen, an invoicing app for freelancers". */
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
  /** Recent connector syncs (no credentials stored). */
  knowledgeSyncs?: KnowledgeSync[];
  links: LinkCard[];
  steps: FlowStep[];
  /** Optional branching paths / tasks shown on the demo start screen. */
  branches?: DemoBranch[];
  /** Localized script, TTS voice, captions and screenshot variants per language. */
  localizations?: FlowLocalization[];
  mode: FlowMode;
  status: FlowStatus;
  sandbox: SandboxSettings;
  screens: ScreenRecord[];
  /** Latest UI drift check for mapped screens. */
  screenDrift?: ScreenDriftReport;
  /** Self-healing monitor, repair and rollback settings/state. */
  selfHeal?: FlowSelfHeal;
  language: string;
  /** Optional voice profile id (cloned or preset voice); empty = system default. */
  voiceProfileId?: string;
  /** Terms rewritten only for TTS (brand/product names, abbreviations). */
  pronunciations?: Pronunciation[];
  /** Words/phrases sent as Whisper initial prompt to bias speech recognition. */
  sttHotwords?: string[];
  /** Optional brand kit used by exported promo videos and highlight clips. */
  brandColor?: string;
  brandAccent?: string;
  brandTagline?: string;
  brandLogo?: string;
  videoTemplate?: 'clean' | 'bold' | 'minimal';
  /** Optional procedural background music for exported promo videos. */
  videoMusic?: 'none' | 'soft' | 'upbeat';
  /** Optional target language for translated promo video voiceover/captions (empty = demo language). */
  videoLanguage?: string;
  /** Listed in the public demo gallery. */
  listed?: boolean;
  /** Golden questions evaluated deterministically in Demo CI / the eval API. */
  goldenQuestions?: GoldenQuestion[];
  /** Marketplace catalogue metadata and install count. */
  marketplace?: FlowMarketplace;
  /** Source demo when this demo is a fork/install of another template. */
  forkedFrom?: FlowForkSource;
  /** Forks start private (unlisted paused drafts) and are not marketplace templates. */
  privateFork?: boolean;
  maxMinutes: number;
  maxSessionsPerDay: number;
  askEmail: boolean;
  theme: 'dark' | 'light';
  ctaLabel: string;
  ctaUrl: string;
  /** Optional A/B experiment: variant B may override the opening and CTA. */
  ab?: FlowAb;
  /** How the demo runs: auto (LLM if configured, else scripted), llm, scripted, or hybrid (script steps + LLM answers only). */
  agentMode?: 'auto' | 'llm' | 'scripted' | 'hybrid';
  qualify: QualifyConfig | null;
  createdAt: string;
  updatedAt: string;
};

export type FlowAbMetric = 'completion' | 'lead';

export type FlowAb = {
  enabled: boolean;
  openingB?: string;
  ctaLabelB?: string;
  ctaUrlB?: string;
  /** Automatically pick and lock the winning variant once enough sessions exist. */
  autoWinner?: boolean;
  /** Minimum sessions in each variant before a winner can be picked (default 5). */
  minSessions?: number;
  /** Minimum absolute percentage-point lift required (default 10). */
  minLift?: number;
  /** Primary metric used to pick the winner (default completion). */
  metric?: FlowAbMetric;
  /** Locked winner; new sessions go to this variant when set. */
  winner?: 'A' | 'B' | null;
  winnerAt?: string;
  winnerReason?: string;
  /** Sessions before this timestamp are ignored when evaluating this experiment. */
  startedAt?: string;
};

export type LocalizationTranslationSource = 'llm' | 'manual' | 'source';

export type FlowLocalizationScreen = {
  id?: string;
  title?: string;
  caption?: string;
  text?: string;
  image?: string;
  url?: string;
  hotspots?: ScreenHotspot[];
};

/** One localized variant of a demo: translated script, voice, captions, screenshots and a link. */
export type FlowLocalization = {
  id: string;
  language: string;
  label?: string;
  dir: 'ltr' | 'rtl';
  opening: string;
  headline: string;
  ctaLabel: string;
  steps: FlowStep[];
  screens: FlowLocalizationScreen[];
  voiceProfileId?: string;
  translationSource: LocalizationTranslationSource;
  captionsUrl?: string;
  ttsReady?: boolean;
  ttsGeneratedAt?: string;
  videoJobId?: string;
  linkId?: string;
  createdAt: string;
  updatedAt: string;
};

/** A selectable branching path or task on the demo start screen. */
export type DemoBranch = {
  id: string;
  label: string;
  description?: string;
  /** Task wording recorded on the session (e.g. "Create your first invoice"). */
  task?: string;
  /** Opening line override for this path. */
  opening?: string;
  /** Scripted steps override for this path; falls back to the demo's main steps. */
  steps?: FlowStep[];
  /** Mapped mode: screen id/title to jump to when this path starts. */
  screenId?: string;
  /** Live mode: optional URL override for this path. */
  url?: string;
};

export type TranscriptRole = 'user' | 'assistant' | 'system' | 'tool';

export type TranscriptEntry = {
  role: TranscriptRole;
  text: string;
  at: string;
};

export type VisitorInfo = {
  id?: string;
  email?: string;
  name?: string;
  company?: string;
};

export type EmailDraft = {
  to?: string;
  subject: string;
  body: string;
  /** Opaque token used for open/click/unsubscribe tracking links. */
  trackingToken?: string;
  createdAt: string;
  /** Follow-up emails get a due date; recap emails are ready immediately. */
  dueAt?: string;
  sentAt?: string;
  provider?: string;
  error?: string;
  canceledAt?: string;
};

export type CrmDelivery = {
  provider: 'webhook' | 'hubspot' | 'email' | 'slack' | 'teams' | 'salesforce' | 'intercom' | 'pipedrive' | 'monday';
  ok: boolean;
  at: string;
  detail?: string;
  /** Provider record id for the synced contact/lead (for later two-way updates). */
  externalId?: string;
  /** Provider record id for the opened deal/opportunity, when returned. */
  externalDealId?: string;
};

/** CRM record context pulled back from the provider to keep Remona and the CRM in step. */
export type CrmContext = {
  provider: 'hubspot' | 'pipedrive' | 'salesforce' | 'intercom' | 'monday';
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
  /** When the context was pulled from the provider. */
  pulledAt: string;
};

export type LeadRouteCondition = {
  demoId?: string;
  source?: string;
  minScore?: number;
  emailDomain?: string;
  plan?: string;
  branch?: string;
};

export type LeadRouteRule = {
  id?: string;
  name?: string;
  when?: LeadRouteCondition;
  assignee?: string;
  email?: string;
  slack?: boolean;
  note?: string;
};

export type LeadAlertSettings = {
  /** Alert when a lead's session intelligence score reaches this value. */
  hotScore?: number;
  slack?: boolean;
  /** Optional generic webhook that receives a lead.routed payload. */
  webhookUrl?: string;
};

export type LeadRoutingSettings = {
  defaultAssignee?: string;
  defaultEmail?: string;
  rules?: LeadRouteRule[];
  alerts?: LeadAlertSettings;
};

/** The routing decision recorded on a session when a lead is captured. */
export type SessionRouting = {
  at: string;
  ruleId?: string;
  ruleName?: string;
  assignee?: string;
  email?: string;
  note?: string;
  reason: string;
  score?: number;
  matches?: string[];
  /** Rule requested a Slack alert even if the score is below the hot-lead threshold. */
  notifySlack?: boolean;
};

export type SessionAlert = {
  kind: 'hot_lead' | 'rule';
  provider: CrmDelivery['provider'];
  ok: boolean;
  at: string;
  detail?: string;
  score?: number;
  assignee?: string;
};

export type ChangeRequest = {
  id: string;
  teamId: string;
  demoId?: string;
  sessionId?: string;
  kind: 'change' | 'demo' | 'followup';
  name?: string;
  email?: string;
  message: string;
  /** First-party attribution from the public request (utm_* params). */
  source?: Record<string, string>;
  page?: string;
  referrer?: string;
  status: 'open' | 'done';
  createdAt: string;
  updatedAt: string;
};

export type SessionRecording = {
  status: 'recording' | 'ready' | 'failed' | 'skipped';
  videoUrl?: string;
  /** Wall-clock start of the recording, used to align transcript times to the video. */
  startedAt?: string;
  audioUrl?: string;
  hasAudio?: boolean;
  durationSeconds?: number;
  error?: string;
  createdAt?: string;
};

export type DemoPersonalization = {
  uid?: string;
  name?: string;
  email?: string;
  company?: string;
  plan?: string;
  goal?: string;
};

/** Progress for a demo conversation run by an MCP client instead of the browser widget. */
export type McpAgentState = {
  channel: 'mcp';
  /** Index of the next scripted step to narrate. */
  stepIndex: number;
  /** Current mapped screen index, when the demo has recorded screens. */
  screenIndex?: number;
  /** True once the scripted tour reached the end or the agent finished. */
  completed?: boolean;
  /** Last action returned to the MCP client. */
  lastAction?: string;
  updatedAt: string;
};

export type Session = {
  id: string;
  teamId: string;
  flowId: string;
  /** Named share link (/l/<code>) that opened this session, when known. */
  linkCode?: string;
  status: 'active' | 'ended';
  transcript: TranscriptEntry[];
  /** Older lead form; kept in sync with visitor.email for compatibility. */
  lead?: { name?: string; email: string; note?: string };
  visitor?: VisitorInfo;
  /** utm_* and custom tracking parameters (plan=pro, etc.). */
  source?: Record<string, string>;
  /** Lead/visitor context used to personalize the opening line and agent prompt. */
  personalization?: DemoPersonalization;
  page?: string;
  language?: string;
  startedAt?: string;
  endedAt?: string;
  durationSeconds?: number;
  screensReached: string[];
  summary?: string;
  rating?: number;
  completed?: boolean;
  ready?: boolean;
  answers?: { question: string; answer: string }[];
  team?: boolean;
  /** Follow-up email drafts (recap + scheduled follow-up), generated from the call. */
  recap?: EmailDraft;
  followUp?: EmailDraft;
  /** CRM/webhook delivery log for this session. */
  crm?: CrmDelivery[];
  /** Latest two-way CRM record context for this session. */
  crmContext?: CrmContext;
  /** Lead routing decision for the captured lead. */
  routing?: SessionRouting;
  /** Alert deliveries triggered by lead capture/routing. */
  alerts?: SessionAlert[];
  /** Server-side screen recording (MP4 with the agent's voice track when available). */
  recording?: SessionRecording;
  /** Email engagement events (open/click/unsubscribe), newest last. */
  emailEvents?: Array<{ type: 'open' | 'click' | 'unsubscribe'; url?: string; at: string }>;
  /** A/B experiment variant assigned when the session was created. */
  variant?: 'A' | 'B';
  /** Branching path chosen by the visitor on the start screen. */
  branch?: string;
  /** Human-readable branch label/task for reporting. */
  branchLabel?: string;
  task?: string;
  /** Visitor asked to speak with a person during the demo. */
  handoff?: HandoffState;
  /** Text-only demo conversation driven through the MCP endpoint. */
  mcpAgent?: McpAgentState;
  /** Throwaway per-visitor sandbox lease, when the demo uses sandbox.perVisitor. */
  sandboxLease?: SandboxLease;
  /** Automatic PII redaction applied to this session at end (or by an admin sweep). */
  redaction?: SessionRedaction;
  createdAt: string;
};

export type HandoffSlot = {
  start: string;
  end: string;
  label: string;
  timezone: string;
};

export type HandoffSuggestedReply = {
  label: string;
  text: string;
};

export type HandoffTranscriptLine = {
  role: string;
  text: string;
  at?: string;
};

/** Everything an account executive needs to pick up a live demo conversation. */
export type HandoffBrief = {
  generatedAt: string;
  source: 'llm' | 'rules';
  summary: string;
  nextStep: string;
  intent?: string;
  score?: number;
  signals?: string[];
  visitor: {
    name?: string;
    email?: string;
    company?: string;
    plan?: string;
    goal?: string;
  };
  keyQuestions: string[];
  suggestedReplies: HandoffSuggestedReply[];
  slots: HandoffSlot[];
  bookingUrl?: string;
  meetingUrl?: string;
  transcript: HandoffTranscriptLine[];
};

export type HandoffState = {
  requestedAt: string;
  status: 'requested' | 'resolved';
  reason?: string;
  resolvedAt?: string;
  /** Brief, transcript, suggested replies, slots and links sent to the AE. */
  brief?: HandoffBrief;
  /** Delivery attempts to Slack, Teams and the generic webhook. */
  deliveries?: CrmDelivery[];
  /** Last time at least one destination accepted the handoff notification. */
  notifiedAt?: string;
};

export type HandoffSettings = {
  enabled?: boolean;
  /** Visitor-facing booking page (Calendly, Cal.com, HubSpot meetings, etc.). */
  bookingUrl?: string;
  /** Static AE meeting room (Meet, Zoom, Teams) used in notifications. */
  meetingUrl?: string;
  slackWebhookUrl?: string;
  teamsWebhookUrl?: string;
  webhookUrl?: string;
  /** IANA timezone used to label suggested handoff slots. Defaults to UTC. */
  timezone?: string;
  ownerName?: string;
  ownerEmail?: string;
};

export type MeetingPlatform = 'meet' | 'zoom' | 'teams' | 'custom';
export type MeetingStatus = 'scheduled' | 'joining' | 'joined' | 'ended' | 'failed' | 'cancelled';

export type MeetingBotActionState = {
  attempted: boolean;
  ok: boolean;
  error?: string;
  /** Basename of the synthesized WAV injected as the bot microphone for a spoken greeting. */
  file?: string;
};

export type MeetingBotActions = {
  chat?: MeetingBotActionState;
  audio?: MeetingBotActionState;
  screenShare?: MeetingBotActionState;
  listen?: MeetingBotActionState;
};

export type MeetingTranscriptStatus = 'capturing' | 'transcribing' | 'ready' | 'unavailable' | 'error';

/** Transcript of meeting audio captured by the bot (when transcription is enabled). */
export type MeetingTranscript = {
  status: MeetingTranscriptStatus;
  text?: string;
  language?: string;
  error?: string;
  redaction?: SessionRedaction;
  updatedAt: string;
};

/** A scheduled meeting the browser bot should join automatically. */
export type Meeting = {
  id: string;
  teamId: string;
  flowId: string;
  platform: MeetingPlatform;
  meetingUrl: string;
  scheduledAt: string;
  durationMinutes: number;
  displayName: string;
  note?: string;
  /** Optional chat message the bot posts after joining. */
  chatMessage?: string;
  /** Optional text synthesized with TTS and injected as the bot microphone (best effort). */
  speakText?: string;
  /** Optional best-effort screen share request after joining. */
  shareScreen?: boolean;
  /** Opt-in: capture the meeting audio and transcribe it with the configured Whisper STT. */
  transcribe?: boolean;
  /** Participant consent confirmation recorded when transcription was requested. */
  consent?: { confirmed: boolean; confirmedAt?: string; confirmedBy?: string; statement?: string; version?: string };
  /** Transcript state/text captured from the meeting audio. */
  transcript?: MeetingTranscript;
  /** Summary and handoff brief generated from the meeting transcript. */
  summary?: string;
  handoff?: HandoffBrief;
  handoffDeliveries?: CrmDelivery[];
  botActions?: MeetingBotActions;
  /** Set by the server when an external worker should stop the running bot. */
  stopRequestedAt?: string;
  status: MeetingStatus;
  createdAt: string;
  updatedAt: string;
  startedAt?: string;
  joinedAt?: string;
  endedAt?: string;
  error?: string;
  detail?: string;
};

export type DealStage = 'open' | 'won' | 'lost';

/** A CRM opportunity attributed to a demo session or an identified visitor. */
export type Deal = {
  id: string;
  teamId: string;
  sessionId?: string;
  demoId?: string;
  visitorId?: string;
  email?: string;
  name?: string;
  company?: string;
  amount: number;
  currency: string;
  stage: DealStage;
  source?: string;
  page?: string;
  linkCode?: string;
  note?: string;
  createdAt: string;
  updatedAt: string;
};

export type Finding = {
  id: string;
  teamId: string;
  demoId: string;
  sessionId?: string;
  kind: 'unanswered' | 'confusion' | 'other';
  text: string;
  handled: boolean;
  mergedInto?: string;
  /** Auto-generated fix suggestion (LLM or template) from findings. */
  suggestion?: string;
  suggestionAt?: string;
  suggestionSource?: 'llm' | 'template';
  timesSeen: number;
  lastSeenAt: string;
  createdAt: string;
};

export type ApiKey = {
  id: string;
  teamId: string;
  /** write keys can read and write; read keys can only read. */
  scope?: 'read' | 'write';
  name: string;
  key: string;
  createdAt: string;
  lastUsedAt?: string;
};

export type UserRole = 'owner' | 'admin' | 'editor' | 'analyst' | 'member' | 'viewer';

export type TeamMembership = {
  teamId: string;
  role: UserRole;
  joinedAt?: string;
};

export type User = {
  id: string;
  email: string;
  name: string;
  /** Primary workspace role (mirrors memberships for legacy code). */
  role: UserRole;
  /** Primary workspace id. */
  teamId: string;
  /** Every workspace this user can access, with a role per workspace. */
  memberships?: TeamMembership[];
  passwordHash: string;
  /** SCIM-provisioned accounts can be deactivated without deleting history. */
  active?: boolean;
  createdAt: string;
  lastLoginAt?: string;
};

export type TeamBranding = {
  brandName?: string;
  logoUrl?: string;
  primaryColor?: string;
  accentColor?: string;
  supportEmail?: string;
  hidePoweredBy?: boolean;
};

export type UsageMetering = {
  /** Start of the billing period these reported minutes belong to (ISO). */
  periodStart: string;
  reportedMinutes: number;
  lastReportedAt?: string;
  lastEventId?: string;
  lastError?: string;
};

export type TokenMetering = {
  /** Start of the billing period these reported tokens belong to (ISO). */
  periodStart: string;
  reportedTokens: number;
  lastReportedAt?: string;
  lastEventId?: string;
  lastError?: string;
};

export type SeatMetering = {
  /** Seat count last pushed to the Stripe subscription quantity. */
  lastSyncedSeats: number;
  lastSyncedAt?: string;
  /** Stripe subscription item whose quantity tracks active seats. */
  subscriptionItemId?: string;
  lastError?: string;
};

export type TokenUsage = {
  periodStart: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  requests: number;
  /** Requests where the provider did not report usage and tokens were estimated. */
  estimatedRequests: number;
  bySource: Record<string, { promptTokens: number; completionTokens: number; totalTokens: number; requests: number }>;
  updatedAt: string;
};

export type ReportFrequency = 'daily' | 'weekly' | 'monthly';

export type TeamReporting = {
  enabled?: boolean;
  frequency?: ReportFrequency;
  email?: string;
  webhookUrl?: string;
  /** Look-back window for the report, in days (default 7 for daily, 30 for weekly/monthly, max 365). */
  days?: number;
  lastAttemptAt?: string;
  lastSentAt?: string;
  lastStatus?: 'sent' | 'failed';
  lastError?: string;
};

export type Team = {
  id: string;
  name: string;
  plan: string;
  billingEmail?: string;
  stripeCustomerId?: string;
  stripeSubscriptionId?: string;
  subscriptionStatus?: string;
  currentPeriodEnd?: string;
  /** Precise Stripe meter reporting state for the current billing period. */
  metering?: UsageMetering;
  /** LLM token usage for the current billing period (provider usage or char-based estimate). */
  tokenUsage?: TokenUsage;
  /** Precise Stripe meter reporting state for LLM tokens in the current billing period. */
  tokenMetering?: TokenMetering;
  /** Active-seat sync state for the workspace's Stripe subscription quantity. */
  seatMetering?: SeatMetering;
  /** Public agency portal slug; `/portal/<slug>` lists this team's active, listed demos. */
  portalSlug?: string;
  branding?: TeamBranding;
  /** Lead routing rules and alert settings for the workspace. */
  leadRouting?: LeadRoutingSettings;
  /** Custom hostnames mapped to this workspace's demos or portal. */
  customDomains?: CustomDomain[];
  /** Optional workspace override for session retention (days; 0 = keep forever). */
  dataRetentionDays?: number;
  /** Scheduled analytics reports via email/webhook. */
  reporting?: TeamReporting;
  /** Warm handoff copilot destinations, booking link and slot timezone. */
  handoff?: HandoffSettings;
  /** CRM webhook that turns lead and deal events into personalized demo links. */
  crmWebhook?: CrmWebhookConfig;
  /** Marketplace author profile and author verification state. */
  marketplaceAuthor?: MarketplaceAuthorProfile;
  /** Privacy, PII redaction and recording-consent settings. */
  privacy?: TeamPrivacySettings;
  /** Reusable brand voice presets for demos, previews and multilingual variants. */
  brandVoices?: BrandVoice[];
  createdAt: string;
};

export type CustomDomain = {
  id: string;
  teamId: string;
  hostname: string;
  status: 'pending' | 'verified' | 'failed';
  verificationToken: string;
  /** Optional demo served at the domain root; otherwise the team portal is used. */
  demoId?: string;
  createdAt: string;
  verifiedAt?: string;
  lastCheckedAt?: string;
  lastError?: string;
};

export type AuthSession = {
  token: string;
  userId: string;
  /** Workspace currently selected for this login session. */
  activeTeamId?: string;
  createdAt: string;
  expiresAt: string;
};

export type PasswordResetToken = {
  token: string;
  userId: string;
  createdAt: string;
  expiresAt: string;
  usedAt?: string;
};

export type OAuthClient = {
  id: string;
  name: string;
  redirectUris: string[];
  createdAt: string;
};

export type OAuthCode = {
  code: string;
  clientId: string;
  clientName?: string;
  redirectUri: string;
  codeChallenge: string;
  userId?: string;
  teamId: string;
  scope: 'read' | 'write';
  createdAt: string;
  expiresAt: string;
  usedAt?: string;
};

export type OAuthToken = {
  accessToken: string;
  refreshToken: string;
  clientId: string;
  clientName?: string;
  userId?: string;
  teamId: string;
  scope: 'read' | 'write';
  createdAt: string;
  expiresAt: string;
  refreshExpiresAt: string;
  revokedAt?: string;
};

export type TeamInvite = {
  id: string;
  teamId: string;
  token: string;
  email?: string;
  role: Exclude<UserRole, 'owner'>;
  createdBy: string;
  createdAt: string;
  expiresAt: string;
  usedAt?: string;
  usedBy?: string;
};

export type ErrorEvent = {
  id: string;
  at: string;
  method: string;
  url: string;
  status: number;
  message: string;
  stack?: string;
  /** Fastify request id (also returned as x-request-id) for log correlation. */
  requestId?: string;
  durationMs?: number;
};

export type AuditEvent = {
  id: string;
  teamId: string;
  userId?: string;
  action: string;
  detail?: string;
  at: string;
};

export type ShareLink = {
  id: string;
  teamId: string;
  demoId: string;
  name: string;
  code: string;
  clicks: number;
  /** Keys such as "2026-12-18:<visitor>" used to count a visitor once a day. */
  clickKeys?: string[];
  /** Removed links stay resolvable so links already shared keep working. */
  removedAt?: string;
  /** Revoked links stop resolving immediately and cannot create new sessions. */
  revokedAt?: string;
  /** Optional ISO expiry; after this time /l/<code> and session creation reject the link. */
  expiresAt?: string;
  /** Require a valid HMAC exp/sig signature on /l/<code> and session creation. */
  signed?: boolean;
  /** Localized demo language selected by this link (e.g. es, sr, ar). */
  language?: string;
  /** Buyer context stored server-side so private details never appear in the URL. */
  personalization?: DemoPersonalization;
  /** Present when the link was created automatically from a CRM event. */
  crm?: CrmLinkMeta;
  /** Personal walkthrough video queued for this link, when requested. */
  videoJobId?: string;
  createdAt: string;
};

export type CrmLinkMeta = {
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

export type CrmWebhookConfig = {
  enabled?: boolean;
  /** SHA-256 of the webhook secret. The plaintext secret is shown once on rotation. */
  secretHash?: string;
  /** Short non-secret prefix shown in the dashboard so admins can identify the active secret. */
  secretPrefix?: string;
  defaultFlowId?: string;
  autoVideo?: boolean;
  defaultTtlHours?: number;
  lastReceivedAt?: string;
  updatedAt?: string;
};

export type InteractiveElement = {
  id: string;
  tag: string;
  text: string;
  type?: string;
  name?: string;
  href?: string;
};

export type Snapshot = {
  url: string;
  title: string;
  text: string;
  interactive: InteractiveElement[];
};

/* F10: auto-redaction, consent vault and data-subject requests */
export type RedactionEntityType = 'email' | 'phone' | 'credit_card' | 'ssn' | 'ip' | 'iban';

export type SessionRedaction = {
  at: string;
  transcripts: boolean;
  recording: boolean;
  entities: RedactionEntityType[];
  counts: Record<string, number>;
  total: number;
  /** Where recording redaction happened: visual blur at capture time, or not enabled. */
  recordingMode?: 'capture' | 'none';
};

export type TeamPrivacySettings = {
  /** Master switch for automatic PII redaction. */
  redactionEnabled?: boolean;
  /** Redact transcript, answers, summary and drafts when a session ends (default true when enabled). */
  redactTranscripts?: boolean;
  /** Blur PII in new screen recordings and recorded mapped screens (default true when enabled). */
  redactRecordings?: boolean;
  /** PII entity families to remove (default all). */
  redactionEntities?: RedactionEntityType[];
  /** Refuse to record a session unless the visitor granted recording consent. */
  requireConsentForRecording?: boolean;
  /** Consent statement shown to visitors and stored as proof. */
  consentText?: string;
  consentVersion?: string;
};

export type ConsentPurpose = 'recording' | 'transcript' | 'ai_processing' | 'marketing';

export type ConsentRecord = {
  id: string;
  teamId: string;
  /** Public verification token shown to the subject / stored as proof. */
  token: string;
  purpose: ConsentPurpose;
  status: 'granted' | 'revoked';
  subjectEmail?: string;
  subjectName?: string;
  subjectCompany?: string;
  sessionId?: string;
  demoId?: string;
  statement: string;
  version: string;
  method: 'web_form' | 'api' | 'imported' | 'voice';
  grantedAt: string;
  revokedAt?: string;
  revokedBy?: string;
  expiresAt?: string;
  ip?: string;
  userAgent?: string;
  /** SHA-256 of the canonical proof (subject + purpose + statement + version + grantedAt + IP/UA). */
  proofHash: string;
  note?: string;
};

/** Trust Center: public security/compliance answers, gated documents and access audit. */
export type TrustDocumentGate = 'public' | 'email' | 'nda';

export type TrustDocument = {
  id: string;
  teamId: string;
  title: string;
  slug: string;
  description?: string;
  category?: string;
  gate: TrustDocumentGate;
  /** Markdown/text returned once access is granted. */
  content?: string;
  /** Alternative to content: an external document URL returned once access is granted. */
  url?: string;
  /** NDA text shown before acceptance when gate is 'nda'. */
  ndaText?: string;
  createdAt: string;
  updatedAt: string;
};

export type TrustCenterSettings = {
  teamId: string;
  enabled: boolean;
  /** Public URL slug: /trust/<slug>. */
  slug: string;
  headline: string;
  intro: string;
  /** Approved security/compliance knowledge the Trust Center agent answers from. */
  knowledge: string;
  contactEmail?: string;
  updatedAt: string;
  updatedBy?: string;
};

export type TrustAccessKind = 'question' | 'document_view' | 'document_denied';

export type TrustAccessEvent = {
  id: string;
  teamId: string;
  at: string;
  kind: TrustAccessKind;
  email?: string;
  name?: string;
  company?: string;
  documentId?: string;
  documentTitle?: string;
  gate?: TrustDocumentGate;
  question?: string;
  answer?: string;
  answered?: boolean;
  ndaAccepted?: boolean;
  signerName?: string;
  ip?: string;
  userAgent?: string;
  status?: 'open' | 'resolved';
  note?: string;
};
