import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { config } from './config.js';
import type {
  FlowAb,
  ApiKey,
  AuditEvent,
  AuthSession,
  ChangeRequest,
  CrmContext,
  CrmDelivery,
  BrandVoice,
  CrmLinkMeta,
  CrmWebhookConfig,
  DemoPersonalization,
  FlowForkSource,
  FlowMarketplace,
  HandoffBrief,
  HandoffSettings,
  GoldenQuestion,
  CustomDomain,
  EmailDraft,
  ErrorEvent,
  Finding,
  Flow,
  PasswordResetToken,
  FlowStep,
  McpAgentState,
  OAuthClient,
  OAuthCode,
  OAuthToken,
  QualifyConfig,
  SandboxSettings,
  ScreenRecord,
  Session,
  ShareLink,
  Team,
  TeamBranding,
  TeamInvite,
  TeamMembership,
  LeadRoutingSettings,
  ReportFrequency,
  SessionRouting,
  SessionAlert,
  TeamReporting,
  TranscriptEntry,
  User,
  UserRole,
  VisitorInfo,
  VoiceProfile,
  Deal,
  Meeting,
  MeetingBotActionState,
  MeetingBotActions,
  MeetingTranscript,
  MarketplaceAuthorProfile,
  MarketplaceReview,
  MarketplaceCollection,
  ConsentPurpose,
  ConsentRecord,
  RedactionEntityType,
  SessionRedaction,
  TeamPrivacySettings,
  TrustAccessEvent,
  TrustCenterSettings,
  TrustDocument,
  HelpDoc,
  FlowSelfHeal,
  FlowSnapshot,
  BuyerPanelRun,
} from './types.js';
import { buildRecap, buildFollowUp } from './outreach.js';
import { planOf } from './plans.js';
import { normalizeLeadRouting } from './routing.js';
import { normalizeGoldenQuestions } from './evals.js';
import {
  DEFAULT_RECORDING_CONSENT_TEXT,
  DEFAULT_RECORDING_CONSENT_VERSION,
  normalizeRedactionEntities,
  redactText,
} from './redaction.js';
import { invitableRole, normalizeRole } from './roles.js';
import { normalizePronunciations, normalizeVariants, supportedLanguage } from './voice-studio.js';

type Db = {
  flows: Flow[];
  sessions: Session[];
  findings: Finding[];
  apiKeys: ApiKey[];
  links: ShareLink[];
  changeRequests: ChangeRequest[];
  users: User[];
  teams: Team[];
  authSessions: AuthSession[];
  voiceProfiles: VoiceProfile[];
  mediaSecret: string;
  invites: TeamInvite[];
  passwordResets: PasswordResetToken[];
  auditLog: AuditEvent[];
  errors: ErrorEvent[];
  oauthClients: OAuthClient[];
  oauthCodes: OAuthCode[];
  oauthTokens: OAuthToken[];
  deals: Deal[];
  meetings: Meeting[];
  marketplaceReviews: MarketplaceReview[];
  marketplaceCollections: MarketplaceCollection[];
  consents: ConsentRecord[];
  trustCenters: TrustCenterSettings[];
  trustDocuments: TrustDocument[];
  trustAccess: TrustAccessEvent[];
  helpDocs: HelpDoc[];
  flowSnapshots: FlowSnapshot[];
  buyerPanelRuns: BuyerPanelRun[];
};

const dbFile = path.join(config.dataDir, 'db.json');
const DEFAULT_TEAM_ID = 'team-default';
let db: Db | null = null;

function now(): string {
  return new Date().toISOString();
}

function randomToken(length = 10): string {
  const chars = 'abcdefghijkmnpqrstuvwxyz23456789';
  const bytes = randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) out += chars[bytes[i] % chars.length];
  return out;
}

const execFileAsync = promisify(execFile);
let pgReady = false;
let pgQueue: Promise<unknown> = Promise.resolve();
let pgRevision = 0;
let pgBase: Db | null = null;
let pgWrites = 0;
let pgMerges = 0;
let pgConflicts = 0;
let pgPending = 0;
let pgLastError = '';
let pgLastWriteAt = '';
let pgRetryTimer: ReturnType<typeof setTimeout> | null = null;
let pgRetryAttempt = 0;
/** Incremented for every local save queued while Postgres is active; prevents a poll from clobbering in-flight writes. */
let localWriteVersion = 0;

const COLLECTION_KEYS: Record<string, string> = {
  flows: 'id',
  sessions: 'id',
  findings: 'id',
  apiKeys: 'id',
  links: 'id',
  changeRequests: 'id',
  users: 'id',
  teams: 'id',
  authSessions: 'token',
  voiceProfiles: 'id',
  invites: 'id',
  passwordResets: 'token',
  auditLog: 'id',
  errors: 'id',
  oauthClients: 'id',
  oauthCodes: 'code',
  oauthTokens: 'accessToken',
  deals: 'id',
  meetings: 'id',
  marketplaceReviews: 'id',
  marketplaceCollections: 'id',
  consents: 'id',
  trustCenters: 'teamId',
  trustDocuments: 'id',
  trustAccess: 'id',
  helpDocs: 'id',
  flowSnapshots: 'id',
  buyerPanelRuns: 'id',
};

type MergeContext = { conflicts: number };

function cloneState(state: Db): Db {
  return JSON.parse(JSON.stringify(state)) as Db;
}

function jsonSame(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function isPlainObject(value: unknown): value is Record<string, any> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function detectArrayKey(value: unknown[]): string | null {
  const sample = value.filter(isPlainObject).slice(0, 20);
  if (!sample.length) return null;
  for (const key of ['id', 'token', 'code', 'accessToken']) {
    if (sample.every((item) => typeof item[key] === 'string' && item[key])) return key;
  }
  return null;
}

function mergeArrayByKey(
  baseArr: any[],
  localArr: any[],
  remoteArr: any[],
  keyField: string,
  ctx: MergeContext
): any[] {
  const bMap = new Map<string, any>();
  const lMap = new Map<string, any>();
  const rMap = new Map<string, any>();
  for (const item of baseArr || []) if (isPlainObject(item) && item[keyField] != null) bMap.set(String(item[keyField]), item);
  for (const item of localArr || []) if (isPlainObject(item) && item[keyField] != null) lMap.set(String(item[keyField]), item);
  for (const item of remoteArr || []) if (isPlainObject(item) && item[keyField] != null) rMap.set(String(item[keyField]), item);
  const order = new Set<string>([...bMap.keys(), ...lMap.keys(), ...rMap.keys()]);
  const out: any[] = [];
  for (const id of order) {
    const inB = bMap.has(id);
    const inL = lMap.has(id);
    const inR = rMap.has(id);
    const b = bMap.get(id);
    const l = lMap.get(id);
    const r = rMap.get(id);
    if (inL && inR) {
      out.push(mergeValue(inB ? b : undefined, l, r, ctx));
    } else if (inL) {
      if (!inB) out.push(l);
      else if (jsonSame(l, b)) {
        /* local unchanged, remote deleted: drop */
      } else {
        out.push(l);
        ctx.conflicts += 1;
      }
    } else if (inR) {
      if (!inB) out.push(r);
      else if (jsonSame(r, b)) {
        /* remote unchanged, local deleted: drop */
      } else {
        out.push(r);
        ctx.conflicts += 1;
      }
    }
  }
  return out;
}

function mergeValue(b: any, l: any, r: any, ctx: MergeContext): any {
  if (jsonSame(l, r)) return l;
  if (jsonSame(l, b)) return r;
  if (jsonSame(r, b)) return l;
  if (isPlainObject(l) && isPlainObject(r)) {
    const bObj = isPlainObject(b) ? b : {};
    const out: Record<string, any> = {};
    const keys = new Set<string>([...Object.keys(bObj), ...Object.keys(l), ...Object.keys(r)]);
    for (const key of keys) {
      const inB = key in bObj;
      const inL = key in l;
      const inR = key in r;
      const bv = bObj[key];
      const lv = l[key];
      const rv = r[key];
      if (!inL) {
        if (!inR) continue;
        if (inB && jsonSame(rv, bv)) continue;
        out[key] = rv;
        if (inB) ctx.conflicts += 1;
        continue;
      }
      if (!inR) {
        if (inB && jsonSame(lv, bv)) continue;
        out[key] = lv;
        if (inB) ctx.conflicts += 1;
        continue;
      }
      out[key] = mergeValue(inB ? bv : undefined, lv, rv, ctx);
    }
    return out;
  }
  if (Array.isArray(l) && Array.isArray(r)) {
    const keyField = detectArrayKey([...l, ...r]);
    if (keyField) {
      return mergeArrayByKey(Array.isArray(b) ? b : [], l, r, keyField, ctx);
    }
  }
  ctx.conflicts += 1;
  return l;
}

/** Three-way merge of base/local/remote store snapshots; unrelated edits from both instances are preserved. */
function mergeStoreState(base: Db | null, local: Db, remote: Db): { state: Db; conflicts: number } {
  const ctx: MergeContext = { conflicts: 0 };
  const out: Record<string, any> = {};
  const baseObj = (base || {}) as Record<string, any>;
  const localObj = local as unknown as Record<string, any>;
  const remoteObj = remote as unknown as Record<string, any>;
  const keys = new Set<string>([...Object.keys(baseObj), ...Object.keys(localObj), ...Object.keys(remoteObj)]);
  for (const key of keys) {
    const b = baseObj[key];
    const l = localObj[key];
    const r = remoteObj[key];
    if (Array.isArray(l) && Array.isArray(r)) {
      const keyField = COLLECTION_KEYS[key] || detectArrayKey([...l, ...r]);
      if (keyField) {
        out[key] = mergeArrayByKey(Array.isArray(b) ? b : [], l, r, keyField, ctx);
        continue;
      }
    }
    out[key] = mergeValue(b, l, r, ctx);
  }
  return { state: out as Db, conflicts: ctx.conflicts };
}

function writeLocalState(state: Db) {
  fs.mkdirSync(config.dataDir, { recursive: true });
  const tmp = `${dbFile}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
  fs.renameSync(tmp, dbFile);
}

async function readPostgresState(): Promise<{ revision: number; json: string } | null> {
  const out = await runPsql([
    '-t',
    '-A',
    '-F',
    '|',
    '-c',
    "SELECT revision, encode(convert_to(data::text,'UTF8'),'base64') FROM opendemo_state WHERE id='default'",
  ]);
  const [revRaw, b64] = out.trim().split('|');
  const revision = Number(revRaw);
  if (!Number.isFinite(revision) || !b64) return null;
  return { revision, json: Buffer.from(b64, 'base64').toString('utf8') };
}

function defaultTeam(): Team {
  const nowIso = now();
  return {
    id: DEFAULT_TEAM_ID,
    name: 'Remona',
    plan: 'free',
    createdAt: nowIso,
  };
}

function normalizeMemberships(raw: any, primaryTeamId: string, primaryRole: UserRole): TeamMembership[] {
  const list: TeamMembership[] = Array.isArray(raw?.memberships)
    ? raw.memberships
        .filter((m: any) => m && m.teamId)
        .map((m: any) => ({
          teamId: String(m.teamId),
          role: normalizeRole(m.role, 'member'),
          ...(m.joinedAt ? { joinedAt: String(m.joinedAt) } : {}),
        }))
    : [];
  if (!list.some((m) => m.teamId === primaryTeamId)) {
    list.unshift({ teamId: primaryTeamId, role: primaryRole });
  }
  return list;
}

function normalizeUser(raw: any): User | null {
  if (!raw || !raw.id || !raw.email) return null;
  const role = normalizeRole(raw.role, 'member');
  const teamId = String(raw.teamId || 'team-default');
  return {
    id: String(raw.id),
    email: String(raw.email).toLowerCase(),
    name: String(raw.name || raw.email),
    role,
    teamId,
    memberships: normalizeMemberships(raw, teamId, role),
    passwordHash: String(raw.passwordHash || ''),
    ...(raw.active === false ? { active: false } : {}),
    createdAt: raw.createdAt || now(),
    ...(raw.lastLoginAt ? { lastLoginAt: raw.lastLoginAt } : {}),
  };
}

function normalizeTeamBranding(raw: any): TeamBranding | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: TeamBranding = {};
  if (raw.brandName) out.brandName = String(raw.brandName).slice(0, 80);
  if (raw.logoUrl) out.logoUrl = String(raw.logoUrl).slice(0, 2000);
  if (raw.primaryColor) out.primaryColor = String(raw.primaryColor).slice(0, 20);
  if (raw.accentColor) out.accentColor = String(raw.accentColor).slice(0, 20);
  if (raw.supportEmail) out.supportEmail = String(raw.supportEmail).slice(0,200);
  if (raw.hidePoweredBy !== undefined) out.hidePoweredBy = Boolean(raw.hidePoweredBy);
  return Object.keys(out).length ? out : undefined;
}

function normalizeTeamPrivacy(raw: any): TeamPrivacySettings | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: TeamPrivacySettings = {};
  if (raw.redactionEnabled !== undefined) out.redactionEnabled = Boolean(raw.redactionEnabled);
  if (raw.redactTranscripts !== undefined) out.redactTranscripts = Boolean(raw.redactTranscripts);
  if (raw.redactRecordings !== undefined) out.redactRecordings = Boolean(raw.redactRecordings);
  if (raw.redactionEntities !== undefined) out.redactionEntities = normalizeRedactionEntities(raw.redactionEntities);
  if (raw.requireConsentForRecording !== undefined) out.requireConsentForRecording = Boolean(raw.requireConsentForRecording);
  if (raw.consentText !== undefined) {
    const text = String(raw.consentText || '').trim().slice(0, 2000);
    if (text) out.consentText = text;
    else out.consentText = DEFAULT_RECORDING_CONSENT_TEXT;
  }
  if (raw.consentVersion !== undefined) out.consentVersion = String(raw.consentVersion || DEFAULT_RECORDING_CONSENT_VERSION).slice(0, 40);
  return Object.keys(out).length ? out : undefined;
}

/** Effective privacy settings with safe defaults for consumers. */
export function effectiveTeamPrivacy(teamId: string): Required<Pick<TeamPrivacySettings, 'redactionEnabled' | 'redactTranscripts' | 'redactRecordings' | 'redactionEntities' | 'requireConsentForRecording' | 'consentText' | 'consentVersion'>> {
  const privacy = getTeam(teamId)?.privacy || {};
  const enabled = Boolean(privacy.redactionEnabled);
  return {
    redactionEnabled: enabled,
    redactTranscripts: enabled && privacy.redactTranscripts !== false,
    redactRecordings: enabled && privacy.redactRecordings !== false,
    redactionEntities: normalizeRedactionEntities(privacy.redactionEntities),
    requireConsentForRecording: Boolean(privacy.requireConsentForRecording),
    consentText: privacy.consentText || DEFAULT_RECORDING_CONSENT_TEXT,
    consentVersion: privacy.consentVersion || DEFAULT_RECORDING_CONSENT_VERSION,
  };
}

function normalizeMarketplace(raw: any): FlowMarketplace | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: FlowMarketplace = {};
  const category = String(raw.category || '').trim().slice(0, 40);
  const description = String(raw.description || '').trim().slice(0, 600);
  const author = String(raw.author || '').trim().slice(0, 120);
  if (category) out.category = category;
  if (description) out.description = description;
  if (author) out.author = author;
  if (Array.isArray(raw.tags)) {
    const tags = ([...new Set((raw.tags as any[]).map((tag: any) => String(tag || '').trim().slice(0, 30)).filter(Boolean))] as string[]).slice(0, 10);
    if (tags.length) out.tags = tags;
  }
  if (raw.featured) out.featured = true;
  if (raw.teamCatalog === true) out.teamCatalog = true;
  if (raw.installs !== undefined && Number.isFinite(Number(raw.installs))) out.installs = Math.max(0, Math.round(Number(raw.installs)));
  return Object.keys(out).length ? out : undefined;
}

function normalizeForkSource(raw: any): FlowForkSource | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const demoId = String(raw.demoId || '').trim();
  const name = String(raw.name || '').trim().slice(0, 120);
  if (!demoId || !name) return undefined;
  return {
    demoId,
    name,
    ...(raw.slug ? { slug: String(raw.slug).slice(0, 120) } : {}),
    at: String(raw.at || now()),
  };
}

function normalizeMarketplaceAuthor(raw: any, existing?: MarketplaceAuthorProfile): MarketplaceAuthorProfile | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return existing;
  const out: MarketplaceAuthorProfile = { ...(existing || {}) };
  if (raw.displayName !== undefined) {
    const value = String(raw.displayName || '').trim().slice(0, 120);
    if (value) out.displayName = value;
    else delete out.displayName;
  }
  if (raw.website !== undefined) {
    const value = String(raw.website || '').trim().slice(0, 300);
    if (value && /^https?:\/\//i.test(value)) out.website = value;
    else if (!value) delete out.website;
  }
  if (raw.supportEmail !== undefined) {
    const value = String(raw.supportEmail || '').trim().slice(0, 200);
    if (value && value.includes('@')) out.supportEmail = value;
    else if (!value) delete out.supportEmail;
  }
  if (raw.verificationToken !== undefined) {
    const value = String(raw.verificationToken || '').trim().slice(0, 120);
    if (value) out.verificationToken = value;
    else delete out.verificationToken;
  }
  if (raw.requestedAt !== undefined) {
    if (raw.requestedAt) out.requestedAt = String(raw.requestedAt);
    else delete out.requestedAt;
  }
  if (raw.verified !== undefined) {
    if (raw.verified) out.verified = true;
    else delete out.verified;
  }
  if (raw.verifiedAt !== undefined) {
    if (raw.verifiedAt) out.verifiedAt = String(raw.verifiedAt);
    else delete out.verifiedAt;
  }
  return Object.keys(out).length ? out : undefined;
}

function normalizeReporting(raw: any, existing?: TeamReporting): TeamReporting | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return existing;
  const out: TeamReporting = { ...(existing || {}) };
  if (raw.enabled !== undefined) out.enabled = Boolean(raw.enabled);
  if (raw.frequency !== undefined) {
    const freq = String(raw.frequency || '').toLowerCase();
    out.frequency = freq === 'daily' || freq === 'weekly' || freq === 'monthly' ? (freq as ReportFrequency) : 'weekly';
  }
  if (raw.email !== undefined) {
    const email = String(raw.email || '').trim().slice(0, 200);
    if (email && email.includes('@')) out.email = email;
    else delete out.email;
  }
  if (raw.webhookUrl !== undefined) {
    const url = String(raw.webhookUrl || '').trim().slice(0, 500);
    if (url && /^https?:\/\//i.test(url)) out.webhookUrl = url;
    else delete out.webhookUrl;
  }
  if (raw.days !== undefined) {
    const days = Number(raw.days);
    if (Number.isFinite(days)) out.days = Math.max(1, Math.min(365, Math.round(days)));
    else delete out.days;
  }
  for (const key of ['lastAttemptAt', 'lastSentAt', 'lastStatus', 'lastError'] as const) {
    const value = (raw as any)[key];
    if (value === undefined) continue;
    if (value === null || value === '') delete out[key];
    else if (key === 'lastStatus') out.lastStatus = value === 'sent' ? 'sent' : 'failed';
    else out[key] = String(value).slice(0, key === 'lastError' ? 400 : 60);
  }
  return Object.keys(out).length ? out : undefined;
}

function normalizeCustomDomains(raw: any): CustomDomain[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: CustomDomain[] = [];
  for (const item of raw.slice(0, 20)) {
    if (!item || typeof item !== 'object') continue;
    const hostname = String(item.hostname || '').trim().toLowerCase();
    const teamId = String(item.teamId || DEFAULT_TEAM_ID);
    const token = String(item.verificationToken || '').trim();
    if (!hostname || !token) continue;
    out.push({
      id: String(item.id || randomUUID().slice(0, 8)),
      teamId,
      hostname,
      status: item.status === 'verified' || item.status === 'failed' ? item.status : 'pending',
      verificationToken: token,
      ...(item.demoId ? { demoId: String(item.demoId) } : {}),
      createdAt: String(item.createdAt || now()),
      ...(item.verifiedAt ? { verifiedAt: String(item.verifiedAt) } : {}),
      ...(item.lastCheckedAt ? { lastCheckedAt: String(item.lastCheckedAt) } : {}),
      ...(item.lastError ? { lastError: String(item.lastError).slice(0, 300) } : {}),
    });
  }
  return out.length ? out : undefined;
}

function normalizeBotAction(raw: any): MeetingBotActionState | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  return {
    attempted: Boolean(raw.attempted),
    ok: Boolean(raw.ok),
    ...(raw.error ? { error: String(raw.error).slice(0, 500) } : {}),
    ...(raw.file ? { file: String(raw.file).slice(0, 200) } : {}),
  };
}

function normalizeMeetingBotActions(raw: any): MeetingBotActions | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: MeetingBotActions = {};
  const chat = normalizeBotAction(raw.chat);
  const audio = normalizeBotAction(raw.audio);
  const screenShare = normalizeBotAction(raw.screenShare);
  const listen = normalizeBotAction(raw.listen);
  if (chat) out.chat = chat;
  if (audio) out.audio = audio;
  if (screenShare) out.screenShare = screenShare;
  if (listen) out.listen = listen;
  return Object.keys(out).length ? out : undefined;
}

function normalizeMeetingTranscript(raw: any): MeetingTranscript | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const status = ['capturing', 'transcribing', 'ready', 'unavailable', 'error'].includes(raw.status) ? raw.status : 'error';
  const out: MeetingTranscript = {
    status,
    updatedAt: String(raw.updatedAt || now()),
  };
  if (raw.text != null && String(raw.text).trim()) out.text = String(raw.text).trim().slice(0, 120_000);
  if (raw.language) out.language = String(raw.language).slice(0, 20);
  if (raw.error) out.error = String(raw.error).slice(0, 500);
  if (raw.redaction && typeof raw.redaction === 'object') out.redaction = raw.redaction;
  return out;
}

function normalizeBrandVoices(raw: any): BrandVoice[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: BrandVoice[] = [];
  for (const item of raw.slice(0, 50)) {
    if (!item || typeof item !== 'object') continue;
    const name = String(item.name || '').trim().slice(0, 80);
    if (!name) continue;
    const language = supportedLanguage(item.language) || 'en';
    const voiceProfileId = String(item.voiceProfileId || '').trim().slice(0, 120);
    const description = String(item.description || '').trim().slice(0, 400);
    const tone = String(item.tone || '').trim().slice(0, 160);
    const sampleText = String(item.sampleText || '').trim().slice(0, 600);
    out.push({
      id: String(item.id || randomUUID().slice(0, 8)),
      teamId: String(item.teamId || DEFAULT_TEAM_ID),
      name,
      language,
      ...(voiceProfileId ? { voiceProfileId } : {}),
      ...(description ? { description } : {}),
      ...(tone ? { tone } : {}),
      ...(sampleText ? { sampleText } : {}),
      pronunciations: normalizePronunciations(item.pronunciations || []),
      variants: normalizeVariants(item.variants || []),
      createdAt: String(item.createdAt || now()),
      updatedAt: String(item.updatedAt || item.createdAt || now()),
    });
  }
  return out.length ? out : undefined;
}

function validIanaTimezone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

function normalizeHandoffSettings(raw: any, existing?: HandoffSettings): HandoffSettings | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return existing;
  const out: HandoffSettings = { ...(existing || {}) };
  if (raw.enabled !== undefined) out.enabled = Boolean(raw.enabled);
  for (const key of ['bookingUrl', 'meetingUrl', 'slackWebhookUrl', 'teamsWebhookUrl', 'webhookUrl'] as const) {
    if (raw[key] === undefined) continue;
    const value = String(raw[key] || '').trim().slice(0, 1000);
    if (value && /^https?:\/\//i.test(value)) out[key] = value;
    else delete out[key];
  }
  if (raw.timezone !== undefined) {
    const value = String(raw.timezone || '').trim().slice(0, 80);
    if (value && validIanaTimezone(value)) out.timezone = value;
    else delete out.timezone;
  }
  if (raw.ownerName !== undefined) {
    const value = String(raw.ownerName || '').trim().slice(0, 120);
    if (value) out.ownerName = value;
    else delete out.ownerName;
  }
  if (raw.ownerEmail !== undefined) {
    const value = String(raw.ownerEmail || '').trim().slice(0, 200);
    if (value && value.includes('@')) out.ownerEmail = value;
    else delete out.ownerEmail;
  }
  return Object.keys(out).length ? out : undefined;
}

function normalizeCrmWebhook(raw: any, existing?: CrmWebhookConfig): CrmWebhookConfig | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return existing;
  const out: CrmWebhookConfig = { ...(existing || {}) };
  if (raw.enabled !== undefined) out.enabled = Boolean(raw.enabled);
  if (raw.secretHash !== undefined) {
    const value = String(raw.secretHash || '').trim().slice(0, 128);
    if (value) out.secretHash = value;
    else delete out.secretHash;
  }
  if (raw.secretPrefix !== undefined) {
    const value = String(raw.secretPrefix || '').trim().slice(0, 32);
    if (value) out.secretPrefix = value;
    else delete out.secretPrefix;
  }
  if (raw.defaultFlowId !== undefined) {
    const value = String(raw.defaultFlowId || '').trim().slice(0, 120);
    if (value) out.defaultFlowId = value;
    else delete out.defaultFlowId;
  }
  if (raw.autoVideo !== undefined) out.autoVideo = Boolean(raw.autoVideo);
  if (raw.defaultTtlHours !== undefined) {
    if (raw.defaultTtlHours === null || raw.defaultTtlHours === '') delete out.defaultTtlHours;
    else {
      const hours = Number(raw.defaultTtlHours);
      if (Number.isFinite(hours)) out.defaultTtlHours = Math.max(0, Math.min(43800, Math.round(hours)));
      else delete out.defaultTtlHours;
    }
  }
  if (raw.lastReceivedAt !== undefined) {
    const value = String(raw.lastReceivedAt || '').trim();
    if (value) out.lastReceivedAt = value;
    else delete out.lastReceivedAt;
  }
  if (raw.updatedAt !== undefined) {
    const value = String(raw.updatedAt || '').trim();
    if (value) out.updatedAt = value;
    else delete out.updatedAt;
  }
  return Object.keys(out).length ? out : undefined;
}

function hashCrmSecret(secret: string): string {
  return createHash('sha256').update(`remona-crm-webhook:${secret}`).digest('hex');
}

function normalizeTeam(raw: any): Team | null {
  if (!raw || !raw.id) return null;
  const plan = planOf(raw.plan).id;
  const legacyDefaultName = String(raw.id) === 'team-default' && (!raw.name || raw.name === 'OpenDemo');
  const branding = normalizeTeamBranding(raw.branding);
  const leadRouting = normalizeLeadRouting(raw.leadRouting);
  const customDomains = normalizeCustomDomains(raw.customDomains);
  const reporting = normalizeReporting(raw.reporting);
  const brandVoices = normalizeBrandVoices(raw.brandVoices);
  const handoff = normalizeHandoffSettings(raw.handoff);
  const crmWebhook = normalizeCrmWebhook(raw.crmWebhook);
  const marketplaceAuthor = normalizeMarketplaceAuthor(raw.marketplaceAuthor);
  const privacy = normalizeTeamPrivacy(raw.privacy);
  const metering =
    raw.metering && typeof raw.metering === 'object' && raw.metering.periodStart
      ? {
          periodStart: String(raw.metering.periodStart),
          reportedMinutes: Math.max(0, Number(raw.metering.reportedMinutes) || 0),
          ...(raw.metering.lastReportedAt ? { lastReportedAt: String(raw.metering.lastReportedAt) } : {}),
          ...(raw.metering.lastEventId ? { lastEventId: String(raw.metering.lastEventId) } : {}),
          ...(raw.metering.lastError ? { lastError: String(raw.metering.lastError) } : {}),
        }
      : undefined;
  const tokenMetering =
    raw.tokenMetering && typeof raw.tokenMetering === 'object' && raw.tokenMetering.periodStart
      ? {
          periodStart: String(raw.tokenMetering.periodStart),
          reportedTokens: Math.max(0, Number(raw.tokenMetering.reportedTokens) || 0),
          ...(raw.tokenMetering.lastReportedAt ? { lastReportedAt: String(raw.tokenMetering.lastReportedAt) } : {}),
          ...(raw.tokenMetering.lastEventId ? { lastEventId: String(raw.tokenMetering.lastEventId) } : {}),
          ...(raw.tokenMetering.lastError ? { lastError: String(raw.tokenMetering.lastError) } : {}),
        }
      : undefined;
  const seatMetering =
    raw.seatMetering && typeof raw.seatMetering === 'object'
      ? {
          lastSyncedSeats: Math.max(0, Number(raw.seatMetering.lastSyncedSeats) || 0),
          ...(raw.seatMetering.lastSyncedAt ? { lastSyncedAt: String(raw.seatMetering.lastSyncedAt) } : {}),
          ...(raw.seatMetering.subscriptionItemId
            ? { subscriptionItemId: String(raw.seatMetering.subscriptionItemId) }
            : {}),
          ...(raw.seatMetering.lastError ? { lastError: String(raw.seatMetering.lastError) } : {}),
        }
      : undefined;
  const tokenUsage =
    raw.tokenUsage && typeof raw.tokenUsage === 'object' && raw.tokenUsage.periodStart
      ? {
          periodStart: String(raw.tokenUsage.periodStart),
          promptTokens: Math.max(0, Number(raw.tokenUsage.promptTokens) || 0),
          completionTokens: Math.max(0, Number(raw.tokenUsage.completionTokens) || 0),
          totalTokens: Math.max(0, Number(raw.tokenUsage.totalTokens) || 0),
          requests: Math.max(0, Number(raw.tokenUsage.requests) || 0),
          estimatedRequests: Math.max(0, Number(raw.tokenUsage.estimatedRequests) || 0),
          bySource: Object.fromEntries(
            Object.entries(raw.tokenUsage.bySource && typeof raw.tokenUsage.bySource === 'object' ? raw.tokenUsage.bySource : {})
              .slice(0, 30)
              .map(([key, value]: [string, any]) => [
                String(key).slice(0, 60),
                {
                  promptTokens: Math.max(0, Number(value?.promptTokens) || 0),
                  completionTokens: Math.max(0, Number(value?.completionTokens) || 0),
                  totalTokens: Math.max(0, Number(value?.totalTokens) || 0),
                  requests: Math.max(0, Number(value?.requests) || 0),
                },
              ])
          ),
          updatedAt: String(raw.tokenUsage.updatedAt || now()),
        }
      : undefined;
  return {
    id: String(raw.id),
    name: legacyDefaultName ? 'Remona' : String(raw.name || 'Remona'),
    plan,
    ...(raw.billingEmail ? { billingEmail: String(raw.billingEmail) } : {}),
    ...(raw.stripeCustomerId ? { stripeCustomerId: String(raw.stripeCustomerId) } : {}),
    ...(raw.stripeSubscriptionId ? { stripeSubscriptionId: String(raw.stripeSubscriptionId) } : {}),
    ...(raw.subscriptionStatus ? { subscriptionStatus: String(raw.subscriptionStatus) } : {}),
    ...(raw.currentPeriodEnd ? { currentPeriodEnd: String(raw.currentPeriodEnd) } : {}),
    ...(metering ? { metering } : {}),
    ...(seatMetering ? { seatMetering } : {}),
    ...(tokenMetering ? { tokenMetering } : {}),
    ...(tokenUsage ? { tokenUsage } : {}),
    ...(raw.portalSlug ? { portalSlug: String(raw.portalSlug) } : {}),
    ...(branding ? { branding } : {}),
    ...(leadRouting ? { leadRouting } : {}),
    ...(customDomains ? { customDomains } : {}),
    ...(reporting ? { reporting } : {}),
    ...(brandVoices ? { brandVoices } : {}),
    ...(handoff ? { handoff } : {}),
    ...(crmWebhook ? { crmWebhook } : {}),
    ...(marketplaceAuthor ? { marketplaceAuthor } : {}),
    ...(privacy ? { privacy } : {}),
    ...(raw.dataRetentionDays !== undefined && Number.isFinite(Number(raw.dataRetentionDays)) ? { dataRetentionDays: Math.max(0, Math.min(3650, Math.round(Number(raw.dataRetentionDays)))) } : {}),
    createdAt: raw.createdAt || now(),
  };
}

/** Optional Postgres persistence: mirror JSON state + normalized tables through psql. */
async function runPsql(args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('psql', [config.databaseUrl, '-X', '-q', ...args], {
    timeout: 20_000,
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, PGCONNECT_TIMEOUT: '5' },
  });
  return String(stdout || '');
}

const PG_MIGRATIONS: Array<{ version: number; name: string; sql: string }> = [
  {
    version: 1,
    name: 'normalized mirror tables',
    sql: `
CREATE TABLE IF NOT EXISTS remona_teams (
  id text PRIMARY KEY, name text NOT NULL, plan text, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS remona_users (
  id text PRIMARY KEY, email text NOT NULL, name text, primary_team_id text, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS remona_flows (
  id text PRIMARY KEY, team_id text NOT NULL, slug text, token text, name text, status text, mode text, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS remona_sessions (
  id text PRIMARY KEY, team_id text NOT NULL, flow_id text NOT NULL, status text, visitor_email text, created_at timestamptz, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS remona_findings (
  id text PRIMARY KEY, team_id text NOT NULL, demo_id text, kind text, handled boolean, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS remona_api_keys (
  id text PRIMARY KEY, team_id text NOT NULL, name text, scope text, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS remona_share_links (
  id text PRIMARY KEY, team_id text NOT NULL, demo_id text, code text, clicks integer, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS remona_change_requests (
  id text PRIMARY KEY, team_id text NOT NULL, demo_id text, kind text, status text, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS remona_voice_profiles (
  id text PRIMARY KEY, team_id text NOT NULL, name text, engine text, language text, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS remona_invites (
  id text PRIMARY KEY, team_id text NOT NULL, token text, email text, role text, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS remona_password_resets (
  token text PRIMARY KEY, user_id text NOT NULL, expires_at timestamptz, used_at timestamptz, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS remona_audit_log (
  id text PRIMARY KEY, team_id text NOT NULL, user_id text, action text, at timestamptz, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS remona_users_email_idx ON remona_users (lower(email));
CREATE INDEX IF NOT EXISTS remona_flows_team_idx ON remona_flows (team_id);
CREATE INDEX IF NOT EXISTS remona_flows_slug_idx ON remona_flows (slug);
CREATE INDEX IF NOT EXISTS remona_sessions_team_created_idx ON remona_sessions (team_id, created_at DESC);
CREATE INDEX IF NOT EXISTS remona_sessions_flow_created_idx ON remona_sessions (flow_id, created_at DESC);
CREATE INDEX IF NOT EXISTS remona_findings_team_demo_idx ON remona_findings (team_id, demo_id);
CREATE INDEX IF NOT EXISTS remona_audit_team_at_idx ON remona_audit_log (team_id, at DESC);
`,
  },
  {
    version: 2,
    name: 'distributed rate limit buckets',
    sql: `
CREATE TABLE IF NOT EXISTS remona_rate_limits (
  key text PRIMARY KEY, count integer NOT NULL, reset_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS remona_rate_limits_reset_idx ON remona_rate_limits (reset_at);
`,
  },
];

function pgSqlFile(name: string, sql: string): string {
  fs.mkdirSync(config.dataDir, { recursive: true });
  const file = path.join(config.dataDir, `.${name}.${process.pid}.sql`);
  fs.writeFileSync(file, sql);
  return file;
}

async function runMigrations(): Promise<void> {
  await runPsql([
    '-v',
    'ON_ERROR_STOP=1',
    '-c',
    'CREATE TABLE IF NOT EXISTS remona_migrations (version integer PRIMARY KEY, name text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())',
  ]);
  const out = await runPsql(['-t', '-A', '-c', 'SELECT version FROM remona_migrations ORDER BY version']);
  const applied = new Set(out.split('\n').map((v) => Number(v.trim())).filter((n) => Number.isFinite(n)));
  for (const migration of PG_MIGRATIONS) {
    if (applied.has(migration.version)) continue;
    const file = pgSqlFile(`pg-migration-${migration.version}`, `BEGIN;
${migration.sql}
INSERT INTO remona_migrations (version, name) VALUES (${migration.version}, '${migration.name.replace(/'/g, "''")}');
COMMIT;
`);
    try {
      await runPsql(['-v', 'ON_ERROR_STOP=1', '-f', file]);
    } finally {
      try {
        fs.unlinkSync(file);
      } catch {
        /* ignore */
      }
    }
  }
}

export async function initStore() {
  if (!config.databaseUrl) return;
  try {
    await runMigrations();
    await runPsql([
      '-v',
      'ON_ERROR_STOP=1',
      '-c',
      'CREATE TABLE IF NOT EXISTS opendemo_state (id text PRIMARY KEY, data jsonb NOT NULL, revision bigint NOT NULL DEFAULT 0, updated_at timestamptz NOT NULL DEFAULT now())',
    ]);
    await runPsql([
      '-v',
      'ON_ERROR_STOP=1',
      '-c',
      'ALTER TABLE opendemo_state ADD COLUMN IF NOT EXISTS revision bigint NOT NULL DEFAULT 0',
    ]);
    const remote = await readPostgresState();
    pgRevision = remote?.revision || 0;
    if (remote) {
      fs.mkdirSync(config.dataDir, { recursive: true });
      fs.writeFileSync(dbFile, remote.json);
    }
    db = null;
    const loaded = load();
    pgReady = true;
    pgBase = cloneState(loaded);
    await persistToPostgres();
  } catch (err) {
    pgReady = false;
    pgLastError = ((err as Error).message || String(err)).slice(0, 300);
    if (config.pgRequired) throw err;
    console.error(`Postgres unavailable, using local JSON store: ${(err as Error).message}`);
  }
}

function normalizedSyncSql(b64: string): string {
  const state = `WITH state AS (SELECT convert_from(decode('${b64}','base64'),'UTF8')::jsonb AS data)`;
  return `
DELETE FROM remona_teams; DELETE FROM remona_users; DELETE FROM remona_flows; DELETE FROM remona_sessions;
DELETE FROM remona_findings; DELETE FROM remona_api_keys; DELETE FROM remona_share_links; DELETE FROM remona_change_requests;
DELETE FROM remona_voice_profiles; DELETE FROM remona_invites; DELETE FROM remona_password_resets; DELETE FROM remona_audit_log;
${state}
INSERT INTO remona_teams (id, name, plan, data, updated_at)
SELECT x->>'id', coalesce(x->>'name',''), x->>'plan', x, now()
FROM state, jsonb_array_elements(coalesce(state.data->'teams','[]'::jsonb)) x;
${state}
INSERT INTO remona_users (id, email, name, primary_team_id, data, updated_at)
SELECT x->>'id', coalesce(x->>'email',''), x->>'name', x->>'teamId', x, now()
FROM state, jsonb_array_elements(coalesce(state.data->'users','[]'::jsonb)) x;
${state}
INSERT INTO remona_flows (id, team_id, slug, token, name, status, mode, data, updated_at)
SELECT x->>'id', coalesce(x->>'teamId','team-default'), nullif(x->>'slug',''), x->>'token', x->>'name', x->>'status', x->>'mode', x, now()
FROM state, jsonb_array_elements(coalesce(state.data->'flows','[]'::jsonb)) x;
${state}
INSERT INTO remona_sessions (id, team_id, flow_id, status, visitor_email, created_at, data, updated_at)
SELECT x->>'id', coalesce(x->>'teamId','team-default'), x->>'flowId', x->>'status',
  coalesce(x->'visitor'->>'email', x->'lead'->>'email'), nullif(x->>'createdAt','')::timestamptz, x, now()
FROM state, jsonb_array_elements(coalesce(state.data->'sessions','[]'::jsonb)) x;
${state}
INSERT INTO remona_findings (id, team_id, demo_id, kind, handled, data, updated_at)
SELECT x->>'id', coalesce(x->>'teamId','team-default'), x->>'demoId', x->>'kind', coalesce((x->>'handled')::boolean,false), x, now()
FROM state, jsonb_array_elements(coalesce(state.data->'findings','[]'::jsonb)) x;
${state}
INSERT INTO remona_api_keys (id, team_id, name, scope, data, updated_at)
SELECT x->>'id', coalesce(x->>'teamId','team-default'), x->>'name', x->>'scope', x, now()
FROM state, jsonb_array_elements(coalesce(state.data->'apiKeys','[]'::jsonb)) x;
${state}
INSERT INTO remona_share_links (id, team_id, demo_id, code, clicks, data, updated_at)
SELECT x->>'id', coalesce(x->>'teamId','team-default'), x->>'demoId', x->>'code', coalesce((x->>'clicks')::integer,0), x, now()
FROM state, jsonb_array_elements(coalesce(state.data->'links','[]'::jsonb)) x;
${state}
INSERT INTO remona_change_requests (id, team_id, demo_id, kind, status, data, updated_at)
SELECT x->>'id', coalesce(x->>'teamId','team-default'), x->>'demoId', x->>'kind', x->>'status', x, now()
FROM state, jsonb_array_elements(coalesce(state.data->'changeRequests','[]'::jsonb)) x;
${state}
INSERT INTO remona_voice_profiles (id, team_id, name, engine, language, data, updated_at)
SELECT x->>'id', coalesce(x->>'teamId','team-default'), x->>'name', x->>'engine', x->>'language', x, now()
FROM state, jsonb_array_elements(coalesce(state.data->'voiceProfiles','[]'::jsonb)) x;
${state}
INSERT INTO remona_invites (id, team_id, token, email, role, data, updated_at)
SELECT x->>'id', coalesce(x->>'teamId','team-default'), x->>'token', x->>'email', x->>'role', x, now()
FROM state, jsonb_array_elements(coalesce(state.data->'invites','[]'::jsonb)) x;
${state}
INSERT INTO remona_password_resets (token, user_id, expires_at, used_at, data, updated_at)
SELECT x->>'token', x->>'userId', nullif(x->>'expiresAt','')::timestamptz, nullif(x->>'usedAt','')::timestamptz, x, now()
FROM state, jsonb_array_elements(coalesce(state.data->'passwordResets','[]'::jsonb)) x;
${state}
INSERT INTO remona_audit_log (id, team_id, user_id, action, at, data, updated_at)
SELECT x->>'id', coalesce(x->>'teamId','team-default'), x->>'userId', x->>'action', nullif(x->>'at','')::timestamptz, x, now()
FROM state, jsonb_array_elements(coalesce(state.data->'auditLog','[]'::jsonb)) x;
`;
}

async function persistToPostgres(): Promise<number | undefined> {
  if (!pgReady) return undefined;
  for (let attempt = 0; attempt < 6; attempt++) {
    const local = load();
    const localJson = JSON.stringify(local);
    const expected = pgRevision;
    const b64 = Buffer.from(localJson).toString('base64');
    // Guard the full state + normalized-mirror write with the expected revision so a concurrent
    // writer is never silently overwritten; on conflict we three-way merge and retry.
    const sql = `BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM opendemo_state WHERE id='default') THEN
    IF (SELECT revision FROM opendemo_state WHERE id='default' FOR UPDATE) IS DISTINCT FROM ${expected} THEN
      RAISE EXCEPTION 'REMONA_REVISION_CONFLICT';
    END IF;
  END IF;
END $$;
INSERT INTO opendemo_state (id, data, revision, updated_at)
VALUES ('default', convert_from(decode('${b64}','base64'),'UTF8')::jsonb, ${Math.max(1, expected + 1)}, now())
ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, revision = opendemo_state.revision + 1, updated_at = now();
${normalizedSyncSql(b64)}
SELECT revision FROM opendemo_state WHERE id='default';
COMMIT;
`;
    const tmp = pgSqlFile('pg-state', sql);
    try {
      const out = await runPsql(['-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1', '-f', tmp]);
      const lines = out
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
      const revision = Number(lines[lines.length - 1]);
      if (Number.isFinite(revision)) {
        pgRevision = revision;
        pgBase = JSON.parse(localJson) as Db;
        pgWrites += 1;
        pgLastError = '';
        pgLastWriteAt = now();
        pgPending = 0;
        pgRetryAttempt = 0;
        return revision;
      }
      return undefined;
    } catch (err) {
      const message = (err as Error).message || String(err);
      if (!/REMONA_REVISION_CONFLICT/.test(message)) {
        pgLastError = message.slice(0, 300);
        console.error(`Postgres save failed: ${message}`);
        return undefined;
      }
      // Another instance wrote since our last sync: fetch it, merge with local changes, retry.
      try {
        const remote = await readPostgresState();
        if (!remote) return undefined;
        const remoteState = JSON.parse(remote.json) as Db;
        const localNow = load();
        const merged = mergeStoreState(pgBase || remoteState, localNow, remoteState);
        db = merged.state;
        writeLocalState(merged.state);
        pgBase = cloneState(remoteState);
        pgRevision = remote.revision;
        pgMerges += 1;
        pgConflicts += merged.conflicts;
      } catch (mergeErr) {
        pgLastError = ((mergeErr as Error).message || String(mergeErr)).slice(0, 300);
        console.error(`Postgres conflict merge failed: ${(mergeErr as Error).message}`);
        return undefined;
      }
    } finally {
      try {
        fs.unlinkSync(tmp);
      } catch {
        /* ignore */
      }
    }
  }
  pgLastError = 'Postgres save conflict retries exhausted';
  console.error('Postgres save conflict retries exhausted');
  return undefined;
}

/** Poll the authoritative Postgres state row and reload in-memory state when another instance wrote a newer revision. */
export async function refreshStoreFromPostgres(): Promise<{ reloaded: boolean; revision: number | null }> {
  if (!pgReady || !config.databaseUrl) return { reloaded: false, revision: null };
  try {
    await pgQueue;
    const versionAtStart = localWriteVersion;
    const remote = await readPostgresState();
    await pgQueue;
    // A local save may have been queued while the remote state was being read; never
    // replace the in-memory state in that case, or the pending write would lose its data.
    if (localWriteVersion !== versionAtStart) {
      return { reloaded: false, revision: pgRevision };
    }
    if (!remote || remote.revision <= pgRevision) {
      return { reloaded: false, revision: pgRevision };
    }
    fs.mkdirSync(config.dataDir, { recursive: true });
    fs.writeFileSync(dbFile, remote.json);
    const wasReady = pgReady;
    pgReady = false;
    db = null;
    const loaded = load();
    pgReady = wasReady;
    pgRevision = remote.revision;
    pgBase = cloneState(loaded);
    return { reloaded: true, revision: remote.revision };
  } catch {
    return { reloaded: false, revision: pgRevision };
  }
}

export function postgresRevision(): number {
  return pgRevision;
}

export function postgresStats() {
  return {
    revision: pgRevision,
    writes: pgWrites,
    merges: pgMerges,
    conflicts: pgConflicts,
    pending: pgPending,
    lastWriteAt: pgLastWriteAt || null,
    lastError: pgLastError || null,
  };
}

export async function rateLimitHitPostgres(
  key: string,
  windowMs: number,
  limit: number
): Promise<{ allowed: boolean; retryAfter: number } | null> {
  if (!pgReady) return null;
  const safeKey = String(key || '').replace(/'/g, "''").slice(0, 300);
  const ms = Math.max(1000, Math.round(Number(windowMs) || 60_000));
  const sql = `
INSERT INTO remona_rate_limits (key, count, reset_at)
VALUES ('${safeKey}', 1, now() + interval '${ms} milliseconds')
ON CONFLICT (key) DO UPDATE SET
  count = CASE WHEN remona_rate_limits.reset_at <= now() THEN 1 ELSE remona_rate_limits.count + 1 END,
  reset_at = CASE WHEN remona_rate_limits.reset_at <= now() THEN now() + interval '${ms} milliseconds' ELSE remona_rate_limits.reset_at END
RETURNING count, extract(epoch from reset_at)::bigint AS reset_epoch;
`;
  try {
    const out = await runPsql(['-t', '-A', '-F', '|', '-c', sql]);
    const [countRaw, resetRaw] = out.trim().split('|');
    const count = Number(countRaw);
    const resetEpoch = Number(resetRaw);
    if (!Number.isFinite(count) || !Number.isFinite(resetEpoch)) return null;
    const retryAfter = Math.max(1, Math.ceil(resetEpoch - Date.now() / 1000));
    return { allowed: count <= limit, retryAfter };
  } catch {
    return null;
  }
}

export async function flushStore() {
  await pgQueue;
}

export function postgresEnabled(): boolean {
  return pgReady;
}

function safeOrigin(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function normalizeSteps(steps: unknown): FlowStep[] {
  return Array.isArray(steps) ? (steps as FlowStep[]) : [];
}

function normalizeBranches(raw: unknown): Flow['branches'] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: NonNullable<Flow['branches']> = [];
  for (let i = 0; i < raw.length && out.length < 8; i++) {
    const b = raw[i];
    if (!b || typeof b !== 'object') continue;
    let id =
      String((b as any).id || `branch-${i + 1}`)
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40) || `branch-${i + 1}`;
    let base = id;
    let n = 2;
    while (seen.has(id)) id = `${base}-${n++}`;
    seen.add(id);
    const label = String((b as any).label || `Option ${i + 1}`).trim().slice(0, 120) || `Option ${i + 1}`;
    out.push({
      id,
      label,
      ...((b as any).description ? { description: String((b as any).description).slice(0, 400) } : {}),
      ...((b as any).task ? { task: String((b as any).task).slice(0, 200) } : {}),
      ...((b as any).opening ? { opening: String((b as any).opening).slice(0, 2000) } : {}),
      ...(Array.isArray((b as any).steps) ? { steps: normalizeSteps((b as any).steps) } : {}),
      ...((b as any).screenId ? { screenId: String((b as any).screenId).slice(0, 80) } : {}),
      ...((b as any).url && /^https?:\/\//i.test(String((b as any).url)) ? { url: String((b as any).url).slice(0, 1000) } : {}),
    });
  }
  return out;
}

function normalizeAb(raw: unknown): FlowAb | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const a = raw as any;
  return {
    enabled: Boolean(a.enabled),
    openingB: a.openingB ? String(a.openingB) : undefined,
    ctaLabelB: a.ctaLabelB ? String(a.ctaLabelB) : undefined,
    ctaUrlB: a.ctaUrlB ? String(a.ctaUrlB) : undefined,
    ...(a.autoWinner ? { autoWinner: true } : {}),
    ...(Number.isFinite(Number(a.minSessions)) ? { minSessions: Math.max(2, Math.min(1000, Math.round(Number(a.minSessions)))) } : {}),
    ...(Number.isFinite(Number(a.minLift)) ? { minLift: Math.max(0, Math.min(100, Math.round(Number(a.minLift)))) } : {}),
    ...(a.metric === 'lead' ? { metric: 'lead' as const } : a.metric === 'completion' ? { metric: 'completion' as const } : {}),
    ...(a.winner === 'A' || a.winner === 'B' ? { winner: a.winner } : {}),
    ...(a.winnerAt ? { winnerAt: String(a.winnerAt) } : {}),
    ...(a.winnerReason ? { winnerReason: String(a.winnerReason).slice(0, 500) } : {}),
    ...(a.startedAt ? { startedAt: String(a.startedAt) } : {}),
  };
}

function helpSlugify(value: string): string {
  return String(value || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

export function normalizeHelpDoc(raw: any): HelpDoc | null {
  if (!raw || typeof raw !== 'object' || !raw.id || !raw.flowId) return null;
  const kind = ['article', 'onboarding', 'faq'].includes(raw.kind) ? raw.kind : 'article';
  const sections = (Array.isArray(raw.sections) ? raw.sections : [])
    .filter((section: any) => section && (section.heading || section.body))
    .slice(0, 40)
    .map((section: any, index: number) => ({
      id: String(section.id || `section-${index + 1}`),
      heading: String(section.heading || '').slice(0, 200),
      body: String(section.body || '').slice(0, 6000),
      ...(Array.isArray(section.bullets)
        ? { bullets: section.bullets.map((item: any) => String(item || '').slice(0, 400)).filter(Boolean).slice(0, 20) }
        : {}),
    }));
  const steps = (Array.isArray(raw.steps) ? raw.steps : [])
    .filter((step: any) => step && (step.title || step.body))
    .slice(0, 40)
    .map((step: any, index: number) => ({
      id: String(step.id || `step-${index + 1}`),
      title: String(step.title || '').slice(0, 200),
      body: String(step.body || '').slice(0, 3000),
      ...(step.screenId ? { screenId: String(step.screenId).slice(0, 80) } : {}),
      ...(step.image ? { image: String(step.image).slice(0, 1000) } : {}),
      ...(step.caption ? { caption: String(step.caption).slice(0, 1000) } : {}),
    }));
  const faq = (Array.isArray(raw.faq) ? raw.faq : [])
    .filter((item: any) => item && item.question && item.answer)
    .slice(0, 100)
    .map((item: any) => ({
      question: String(item.question).slice(0, 500),
      answer: String(item.answer).slice(0, 4000),
      ...(['golden', 'transcript', 'knowledge', 'starter'].includes(item.source) ? { source: item.source } : {}),
    }));
  return {
    id: String(raw.id),
    flowId: String(raw.flowId),
    teamId: String(raw.teamId || DEFAULT_TEAM_ID),
    slug: helpSlugify(raw.slug || raw.title || 'help-doc') || String(raw.id),
    title: String(raw.title || 'Help doc').slice(0, 200),
    kind,
    summary: String(raw.summary || '').slice(0, 1200),
    sections,
    steps,
    faq,
    status: raw.status === 'published' ? 'published' : 'draft',
    ...(raw.language ? { language: String(raw.language).slice(0, 20) } : {}),
    ...(raw.generatedFrom && typeof raw.generatedFrom === 'object'
      ? {
          generatedFrom: {
            screens: Math.max(0, Number(raw.generatedFrom.screens) || 0),
            steps: Math.max(0, Number(raw.generatedFrom.steps) || 0),
            knowledgeChars: Math.max(0, Number(raw.generatedFrom.knowledgeChars) || 0),
            sessions: Math.max(0, Number(raw.generatedFrom.sessions) || 0),
            goldenQuestions: Math.max(0, Number(raw.generatedFrom.goldenQuestions) || 0),
            transcriptQuestions: Math.max(0, Number(raw.generatedFrom.transcriptQuestions) || 0),
            at: String(raw.generatedFrom.at || now()),
          },
        }
      : {}),
    viewCount: Math.max(0, Math.round(Number(raw.viewCount) || 0)),
    createdAt: String(raw.createdAt || now()),
    updatedAt: String(raw.updatedAt || raw.createdAt || now()),
    ...(raw.publishedAt ? { publishedAt: String(raw.publishedAt) } : {}),
  };
}

function normalizeSelfHeal(raw: any): FlowSelfHeal | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: FlowSelfHeal = {};
  if (raw.enabled !== undefined) out.enabled = Boolean(raw.enabled);
  if (raw.autoRepair !== undefined) out.autoRepair = Boolean(raw.autoRepair);
  if (raw.autoRollback !== undefined) out.autoRollback = Boolean(raw.autoRollback);
  if (raw.webhookUrl !== undefined) {
    const value = String(raw.webhookUrl || '').trim().slice(0, 500);
    if (value && /^https?:\/\//i.test(value)) out.webhookUrl = value;
  }
  if (raw.slack !== undefined) out.slack = Boolean(raw.slack);
  if (raw.lastRunAt) out.lastRunAt = String(raw.lastRunAt);
  if (['healthy', 'degraded', 'healed', 'rolled_back', 'broken'].includes(raw.lastStatus)) {
    out.lastStatus = raw.lastStatus as FlowSelfHeal['lastStatus'];
  }
  if (raw.lastMessage) out.lastMessage = String(raw.lastMessage).slice(0, 600);
  if (raw.lastAction) out.lastAction = String(raw.lastAction).slice(0, 300);
  if (raw.lastHealAt) out.lastHealAt = String(raw.lastHealAt);
  if (raw.lastRollbackAt) out.lastRollbackAt = String(raw.lastRollbackAt);
  if (raw.lastAlertAt) out.lastAlertAt = String(raw.lastAlertAt);
  if (raw.lastAlertOk !== undefined) out.lastAlertOk = Boolean(raw.lastAlertOk);
  if (raw.lastAlertDetail) out.lastAlertDetail = String(raw.lastAlertDetail).slice(0, 400);
  if (raw.consecutiveFailures !== undefined) {
    out.consecutiveFailures = Math.max(0, Math.round(Number(raw.consecutiveFailures) || 0));
  }
  return Object.keys(out).length ? out : undefined;
}

export function normalizeFlow(raw: Partial<Flow> & { id: string; name?: string; targetUrl?: string }): Flow {
  const id = raw.id;
  const name = raw.name || 'Product demo';
  const targetUrl = raw.targetUrl || raw.sandbox?.url || '';
  const origin = safeOrigin(targetUrl);
  const presenter = raw.presenter || 'Demo agent';
  const isDefault = id === 'acme-demo';
  const token = raw.token || (isDefault ? 'acme-demo' : randomToken(10));
  const slug = raw.slug !== undefined ? raw.slug : isDefault ? 'acme-demo' : undefined;
  const sandbox: SandboxSettings = {
    ...(raw.sandbox || {}),
    url: raw.sandbox?.url || targetUrl,
    starters: Array.isArray(raw.sandbox?.starters) ? raw.sandbox?.starters : [],
  };
  return {
    ...raw,
    id,
    teamId: raw.teamId || DEFAULT_TEAM_ID,
    token,
    slug: slug || undefined,
    name,
    product: raw.product || name,
    audience: raw.audience || '',
    goal: raw.goal || `Show the visitor around ${name}.`,
    opening: raw.opening ?? '',
    headline: raw.headline || `Let ${presenter} show you around ${name}`,
    presenter,
    targetUrl,
    allowedOrigins:
      Array.isArray(raw.allowedOrigins) && raw.allowedOrigins.length
        ? raw.allowedOrigins
        : origin
          ? [origin]
          : [],
    knowledge: raw.knowledge || '',
    knowledgeUrls: Array.isArray(raw.knowledgeUrls) ? raw.knowledgeUrls : [],
    knowledgeSyncs: Array.isArray(raw.knowledgeSyncs) ? raw.knowledgeSyncs.slice(-20) : [],
    links: Array.isArray(raw.links) ? raw.links : [],
    steps: normalizeSteps(raw.steps),
    branches: normalizeBranches(raw.branches),
    mode: raw.mode === 'mapped' ? 'mapped' : 'live',
    status: raw.status === 'paused' || raw.status === 'archived' ? raw.status : 'active',
    sandbox,
    screens: Array.isArray(raw.screens) ? raw.screens : [],
    language: raw.language || 'en',
    voiceProfileId: raw.voiceProfileId ? String(raw.voiceProfileId) : undefined,
    pronunciations: Array.isArray(raw.pronunciations)
      ? raw.pronunciations
          .filter((p: any) => p && typeof p.from === 'string' && typeof p.to === 'string' && p.from.trim() && p.to.trim())
          .slice(0, 100)
          .map((p: any) => ({ from: p.from.trim().slice(0, 80), to: p.to.trim().slice(0, 160) }))
      : [],
    sttHotwords: Array.isArray(raw.sttHotwords)
      ? raw.sttHotwords
          .map((w: any) => String(w || '').trim().slice(0, 80))
          .filter(Boolean)
          .slice(0, 50)
      : [],
    brandColor: raw.brandColor || '#ff9a3c',
    brandAccent: raw.brandAccent || '#6366f1',
    brandTagline: raw.brandTagline || '',
    brandLogo: raw.brandLogo || '',
    videoTemplate: raw.videoTemplate === 'bold' || raw.videoTemplate === 'minimal' ? raw.videoTemplate : 'clean',
    videoMusic: raw.videoMusic === 'soft' || raw.videoMusic === 'upbeat' ? raw.videoMusic : 'none',
    videoLanguage: raw.videoLanguage ? String(raw.videoLanguage).slice(0, 12) : '',
    maxMinutes: clampInt(raw.maxMinutes, 1, 20, 8),
    maxSessionsPerDay: clampInt(raw.maxSessionsPerDay, 1, 500, 100),
    askEmail: Boolean(raw.askEmail),
    theme: raw.theme === 'light' ? 'light' : 'dark',
    ctaLabel: raw.ctaLabel || '',
    ctaUrl: raw.ctaUrl || '',
    ab: normalizeAb(raw.ab),
    agentMode: ['llm', 'scripted', 'hybrid'].includes(String(raw.agentMode)) ? (raw.agentMode as Flow['agentMode']) : 'auto',
    listed: Boolean(raw.listed),
    goldenQuestions: normalizeGoldenQuestions(raw.goldenQuestions),
    marketplace: normalizeMarketplace(raw.marketplace),
    forkedFrom: normalizeForkSource(raw.forkedFrom),
    ...(raw.privateFork ? { privateFork: true } : {}),
    qualify: raw.qualify ?? null,
    createdAt: raw.createdAt || now(),
    updatedAt: raw.updatedAt || raw.createdAt || now(),
  };
}

function defaultFlow(): Flow {
  const base = config.publicUrl || `http://localhost:${config.port}`;
  const targetUrl = `${base}/demo-app/`;
  const opening =
    "Hi! I'm the Acme demo agent. I'll show you how to create an invoice in about a minute — ask me anything along the way.";
  const knowledge =
    'Acme Invoicing helps small teams create invoices, track payments and send reminders. ' +
    'A new invoice needs a client name and an amount; the invoice appears in the Invoices list with status Draft. ' +
    'Settings include automatic payment reminders.';
  const steps: FlowStep[] = [
    { say: 'Let me open New Invoice.', action: 'click', matchText: 'New Invoice' },
    { say: 'I will fill in the client name.', action: 'type', matchText: 'Client name', text: 'Acme Corp' },
    { say: 'Now the amount — 1,200.', action: 'type', matchText: 'Amount', text: '1200' },
    { say: 'Create the invoice.', action: 'click', matchText: 'Create invoice' },
    { say: 'Done — the invoice is created and appears in the list.', action: 'done' },
  ];
  return normalizeFlow({
    id: 'acme-demo',
    token: 'acme-demo',
    slug: 'acme-demo',
    name: 'Acme Invoicing — create an invoice',
    product: 'Acme Invoicing, an invoicing app for small teams',
    audience: 'Small business owners and freelancers who want to get paid faster.',
    goal: 'Show a visitor how to create a new invoice in Acme Invoicing, step by step, and answer questions about the product.',
    opening,
    headline: 'Let the demo agent show you around Acme Invoicing',
    presenter: 'Acme demo agent',
    targetUrl,
    knowledge,
    links: [],
    allowedOrigins: [],
    steps,
    mode: 'live',
    status: 'active',
    sandbox: {
      url: targetUrl,
      greeting: opening,
      starters: ['Show me how it works', 'What can you do?'],
      preload: true,
    },
    language: 'en',
    maxMinutes: 8,
    maxSessionsPerDay: 100,
    askEmail: false,
    theme: 'dark',
    ctaLabel: '',
    ctaUrl: '',
    qualify: null,
    createdAt: now(),
    updatedAt: now(),
  });
}

function normalizeSession(raw: Partial<Session> & { id: string; flowId: string }): Session {
  const visitor: VisitorInfo | undefined = raw.visitor || (raw.lead?.email ? { email: raw.lead.email, name: raw.lead.name } : undefined);
  return {
    id: raw.id,
    teamId: raw.teamId || DEFAULT_TEAM_ID,
    flowId: raw.flowId,
    ...(raw.linkCode ? { linkCode: String(raw.linkCode) } : {}),
    status: raw.status === 'ended' ? 'ended' : 'active',
    transcript: Array.isArray(raw.transcript) ? raw.transcript : [],
    lead: raw.lead,
    visitor,
    source: raw.source || {},
    ...(raw.personalization ? { personalization: raw.personalization } : {}),
    page: raw.page,
    language: raw.language,
    startedAt: raw.startedAt,
    endedAt: raw.endedAt,
    durationSeconds: raw.durationSeconds,
    screensReached: Array.isArray(raw.screensReached) ? raw.screensReached : [],
    summary: raw.summary,
    rating: raw.rating,
    completed: Boolean(raw.completed),
    ready: raw.ready,
    answers: Array.isArray(raw.answers) ? raw.answers : [],
    team: Boolean(raw.team),
    recap: raw.recap,
    followUp: raw.followUp,
    crm: Array.isArray(raw.crm) ? raw.crm : [],
    ...(raw.crmContext && typeof raw.crmContext === 'object' ? { crmContext: raw.crmContext as CrmContext } : {}),
    ...(raw.routing && typeof raw.routing === 'object' ? { routing: raw.routing as SessionRouting } : {}),
    ...(Array.isArray(raw.alerts) ? { alerts: raw.alerts as SessionAlert[] } : {}),
    recording: raw.recording,
    emailEvents: Array.isArray((raw as any).emailEvents) ? (raw as any).emailEvents : [],
    variant: raw.variant === 'B' ? 'B' : raw.variant === 'A' ? 'A' : undefined,
    ...(raw.branch ? { branch: String(raw.branch) } : {}),
    ...(raw.branchLabel ? { branchLabel: String(raw.branchLabel) } : {}),
    ...(raw.task ? { task: String(raw.task) } : {}),
    ...(raw.handoff ? { handoff: raw.handoff } : {}),
    createdAt: raw.createdAt || now(),
  };
}

function load(): Db {
  if (db) return db;
  fs.mkdirSync(config.dataDir, { recursive: true });
  let loaded: Partial<Db> | null = null;
  try {
    loaded = JSON.parse(fs.readFileSync(dbFile, 'utf8')) as Partial<Db>;
  } catch {
    loaded = null;
  }
  const flows = Array.isArray(loaded?.flows) && loaded!.flows.length
    ? loaded!.flows.map((f) => normalizeFlow(f as Flow))
    : [defaultFlow()];
  db = {
    flows,
    sessions: Array.isArray(loaded?.sessions)
      ? loaded!.sessions.map((s) => normalizeSession(s as Session))
      : [],
    findings: Array.isArray(loaded?.findings)
      ? (loaded!.findings as any[]).map((f) => ({ ...f, teamId: f.teamId || DEFAULT_TEAM_ID })) as Finding[]
      : [],
    apiKeys: Array.isArray(loaded?.apiKeys)
      ? (loaded!.apiKeys as any[]).map((k) => ({ ...k, teamId: k.teamId || DEFAULT_TEAM_ID, scope: k.scope === 'read' ? 'read' : 'write' })) as ApiKey[]
      : [],
    links: Array.isArray(loaded?.links)
      ? (loaded!.links as any[]).map((l) => ({ ...l, teamId: l.teamId || DEFAULT_TEAM_ID })) as ShareLink[]
      : [],
    changeRequests: Array.isArray(loaded?.changeRequests)
      ? (loaded!.changeRequests as any[]).map((r) => ({ ...r, teamId: r.teamId || DEFAULT_TEAM_ID })) as ChangeRequest[]
      : [],
    users: Array.isArray(loaded?.users)
      ? (loaded!.users as any[]).map(normalizeUser).filter(Boolean) as User[]
      : [],
    teams: Array.isArray(loaded?.teams) && loaded!.teams.length
      ? (loaded!.teams as any[]).map(normalizeTeam).filter(Boolean) as Team[]
      : [defaultTeam()],
    authSessions: Array.isArray(loaded?.authSessions)
      ? (loaded!.authSessions as AuthSession[]).map((x) => ({
          token: String(x.token),
          userId: String(x.userId),
          ...(x.activeTeamId ? { activeTeamId: String(x.activeTeamId) } : {}),
          createdAt: String(x.createdAt || now()),
          expiresAt: String(x.expiresAt || now()),
        }))
      : [],
    voiceProfiles: Array.isArray(loaded?.voiceProfiles)
      ? (loaded!.voiceProfiles as any[]).map((v) => ({
          id: String(v.id),
          teamId: String(v.teamId || DEFAULT_TEAM_ID),
          name: String(v.name || 'Voice'),
          engine: ['kokoro', 'piper', 'zipvoice', 'rvc'].includes(v.engine) ? v.engine : 'kokoro',
          language: String(v.language || 'en'),
          ...(v.voice ? { voice: String(v.voice) } : {}),
          ...(v.referenceAudio ? { referenceAudio: String(v.referenceAudio) } : {}),
          ...(v.referenceText ? { referenceText: String(v.referenceText) } : {}),
          ...(v.rvcModel ? { rvcModel: String(v.rvcModel) } : {}),
          ...(v.rvcIndex ? { rvcIndex: String(v.rvcIndex) } : {}),
          ...(v.baseVoice ? { baseVoice: String(v.baseVoice) } : {}),
          ...(v.rvcPitch !== undefined ? { rvcPitch: Number(v.rvcPitch) } : {}),
          ...(Number.isFinite(Number(v.sampleDurationSeconds)) && Number(v.sampleDurationSeconds) > 0
            ? { sampleDurationSeconds: Math.round(Number(v.sampleDurationSeconds) * 10) / 10 }
            : {}),
          ...(['short', 'ideal', 'long'].includes(String(v.sampleQuality)) ? { sampleQuality: v.sampleQuality } : {}),
          ...(v.description ? { description: String(v.description) } : {}),
          ...(v.consent && typeof v.consent === 'object'
            ? {
                consent: {
                  confirmed: Boolean(v.consent.confirmed),
                  ...(v.consent.confirmedBy ? { confirmedBy: String(v.consent.confirmedBy) } : {}),
                  ...(v.consent.confirmedAt ? { confirmedAt: String(v.consent.confirmedAt) } : {}),
                  statement: String(v.consent.statement || ''),
                  ...(v.consent.revokedAt ? { revokedAt: String(v.consent.revokedAt) } : {}),
                  ...(v.consent.revokedBy ? { revokedBy: String(v.consent.revokedBy) } : {}),
                },
              }
            : {}),
          createdAt: v.createdAt || now(),
          updatedAt: v.updatedAt || v.createdAt || now(),
        }))
      : [],
    invites: Array.isArray(loaded?.invites)
      ? (loaded!.invites as any[]).map((i) => ({
          id: String(i.id),
          teamId: String(i.teamId || DEFAULT_TEAM_ID),
          token: String(i.token || randomBytes(24).toString('hex')),
          ...(i.email ? { email: String(i.email).toLowerCase() } : {}),
          role: invitableRole(i.role),
          createdBy: String(i.createdBy || ''),
          createdAt: String(i.createdAt || now()),
          expiresAt: String(i.expiresAt || now()),
          ...(i.usedAt ? { usedAt: String(i.usedAt) } : {}),
          ...(i.usedBy ? { usedBy: String(i.usedBy) } : {}),
        })) as TeamInvite[]
      : [],
    passwordResets: Array.isArray(loaded?.passwordResets)
      ? (loaded!.passwordResets as any[]).map((r) => ({
          token: String(r.token || randomBytes(24).toString('hex')),
          userId: String(r.userId || ''),
          createdAt: String(r.createdAt || now()),
          expiresAt: String(r.expiresAt || now()),
          ...(r.usedAt ? { usedAt: String(r.usedAt) } : {}),
        })) as PasswordResetToken[]
      : [],
    auditLog: Array.isArray(loaded?.auditLog)
      ? (loaded!.auditLog as any[]).map((e) => ({
          id: String(e.id || randomUUID()),
          teamId: String(e.teamId || DEFAULT_TEAM_ID),
          ...(e.userId ? { userId: String(e.userId) } : {}),
          action: String(e.action || 'unknown'),
          ...(e.detail ? { detail: String(e.detail) } : {}),
          at: String(e.at || now()),
        })) as AuditEvent[]
      : [],
    mediaSecret: loaded?.mediaSecret || randomBytes(32).toString('hex'),
    errors: Array.isArray(loaded?.errors)
      ? (loaded!.errors as any[]).slice(-300).map((e) => ({
          id: String(e.id || randomUUID()),
          at: String(e.at || now()),
          method: String(e.method || ''),
          url: String(e.url || ''),
          status: Number(e.status) || 500,
          message: String(e.message || ''),
          ...(e.stack ? { stack: String(e.stack).slice(0, 3000) } : {}),
        })) as ErrorEvent[]
      : [],
    deals: Array.isArray(loaded?.deals)
      ? (loaded!.deals as any[]).filter((d) => d && d.id).map((d) => ({
          id: String(d.id),
          teamId: String(d.teamId || DEFAULT_TEAM_ID),
          ...(d.sessionId ? { sessionId: String(d.sessionId) } : {}),
          ...(d.demoId ? { demoId: String(d.demoId) } : {}),
          ...(d.visitorId ? { visitorId: String(d.visitorId) } : {}),
          ...(d.email ? { email: String(d.email) } : {}),
          ...(d.name ? { name: String(d.name) } : {}),
          ...(d.company ? { company: String(d.company) } : {}),
          amount: Number.isFinite(Number(d.amount)) ? Number(d.amount) : 0,
          currency: String(d.currency || 'USD').toUpperCase().slice(0, 8),
          stage: d.stage === 'won' ? 'won' : d.stage === 'lost' ? 'lost' : 'open',
          ...(d.source ? { source: String(d.source) } : {}),
          ...(d.page ? { page: String(d.page) } : {}),
          ...(d.linkCode ? { linkCode: String(d.linkCode) } : {}),
          ...(d.note ? { note: String(d.note).slice(0, 2000) } : {}),
          createdAt: String(d.createdAt || now()),
          updatedAt: String(d.updatedAt || d.createdAt || now()),
        })) as Deal[]
      : [],
    meetings: Array.isArray(loaded?.meetings)
      ? (loaded!.meetings as any[])
          .filter((m) => m && m.id)
          .map((m) => ({
            id: String(m.id),
            teamId: String(m.teamId || DEFAULT_TEAM_ID),
            flowId: String(m.flowId || ''),
            platform: ['meet', 'zoom', 'teams'].includes(m.platform) ? m.platform : 'custom',
            meetingUrl: String(m.meetingUrl || ''),
            scheduledAt: String(m.scheduledAt || m.createdAt || now()),
            durationMinutes: Math.max(1, Math.min(120, Number(m.durationMinutes) || 30)),
            displayName: String(m.displayName || 'Remona'),
            ...(m.note ? { note: String(m.note).slice(0, 1000) } : {}),
            ...(m.chatMessage ? { chatMessage: String(m.chatMessage).slice(0, 1000) } : {}),
            ...(m.speakText ? { speakText: String(m.speakText).slice(0, 1000) } : {}),
            ...(m.shareScreen ? { shareScreen: true } : {}),
            ...(m.transcribe ? { transcribe: true } : {}),
            ...(m.consent && typeof m.consent === 'object'
              ? {
                  consent: {
                    confirmed: Boolean(m.consent.confirmed),
                    ...(m.consent.confirmedAt ? { confirmedAt: String(m.consent.confirmedAt) } : {}),
                    ...(m.consent.confirmedBy ? { confirmedBy: String(m.consent.confirmedBy).slice(0, 200) } : {}),
                    ...(m.consent.statement ? { statement: String(m.consent.statement).slice(0, 2000) } : {}),
                    ...(m.consent.version ? { version: String(m.consent.version).slice(0, 40) } : {}),
                  },
                }
              : {}),
            ...(normalizeMeetingTranscript(m.transcript) ? { transcript: normalizeMeetingTranscript(m.transcript) } : {}),
            ...(m.summary ? { summary: String(m.summary).slice(0, 4000) } : {}),
            ...(m.handoff && typeof m.handoff === 'object' ? { handoff: m.handoff } : {}),
            ...(Array.isArray(m.handoffDeliveries) ? { handoffDeliveries: m.handoffDeliveries.slice(0, 20) } : {}),
            ...(normalizeMeetingBotActions(m.botActions) ? { botActions: normalizeMeetingBotActions(m.botActions) } : {}),
            status: ['scheduled', 'joining', 'joined', 'ended', 'failed', 'cancelled'].includes(m.status) ? m.status : 'scheduled',
            createdAt: String(m.createdAt || now()),
            updatedAt: String(m.updatedAt || m.createdAt || now()),
            ...(m.startedAt ? { startedAt: String(m.startedAt) } : {}),
            ...(m.joinedAt ? { joinedAt: String(m.joinedAt) } : {}),
            ...(m.endedAt ? { endedAt: String(m.endedAt) } : {}),
            ...(m.error ? { error: String(m.error).slice(0, 500) } : {}),
            ...(m.detail ? { detail: String(m.detail).slice(0, 500) } : {}),
            ...(m.stopRequestedAt ? { stopRequestedAt: String(m.stopRequestedAt) } : {}),
          })) as Meeting[]
      : [],
    marketplaceReviews: Array.isArray(loaded?.marketplaceReviews)
      ? (loaded!.marketplaceReviews as any[])
          .filter((review) => review && review.flowId && review.id)
          .map((review) => ({
            id: String(review.id),
            flowId: String(review.flowId),
            ...(review.teamId ? { teamId: String(review.teamId) } : {}),
            authorName: String(review.authorName || 'Visitor').slice(0, 120),
            ...(review.email ? { email: String(review.email).toLowerCase().slice(0, 200) } : {}),
            rating: Math.max(1, Math.min(5, Math.round(Number(review.rating) || 5))),
            ...(review.title ? { title: String(review.title).slice(0, 160) } : {}),
            ...(review.body ? { body: String(review.body).slice(0, 4000) } : {}),
            ...(review.hidden ? { hidden: true } : {}),
            ...(review.verifiedInstall ? { verifiedInstall: true } : {}),
            createdAt: String(review.createdAt || now()),
            ...(review.updatedAt ? { updatedAt: String(review.updatedAt) } : {}),
          })) as MarketplaceReview[]
      : [],
    marketplaceCollections: Array.isArray(loaded?.marketplaceCollections)
      ? (loaded!.marketplaceCollections as any[])
          .filter((collection) => collection && collection.id && collection.name)
          .map((collection) => ({
            id: String(collection.id),
            name: String(collection.name).slice(0, 120),
            ...(collection.description ? { description: String(collection.description).slice(0, 600) } : {}),
            templateIds: Array.isArray(collection.templateIds)
              ? collection.templateIds.map((id: any) => String(id)).filter(Boolean).slice(0, 100)
              : [],
            ...(collection.featured ? { featured: true } : {}),
            ...(collection.createdByTeamId ? { createdByTeamId: String(collection.createdByTeamId) } : {}),
            createdAt: String(collection.createdAt || now()),
            ...(collection.updatedAt ? { updatedAt: String(collection.updatedAt) } : {}),
          })) as MarketplaceCollection[]
      : [],
    helpDocs: Array.isArray(loaded?.helpDocs)
      ? (loaded!.helpDocs as any[]).map((doc) => normalizeHelpDoc(doc)).filter((doc): doc is HelpDoc => Boolean(doc))
      : [],
    flowSnapshots: Array.isArray(loaded?.flowSnapshots)
      ? (loaded!.flowSnapshots as any[])
          .filter((snapshot) => snapshot && snapshot.id && snapshot.flowId)
          .map((snapshot) => ({
            id: String(snapshot.id),
            flowId: String(snapshot.flowId),
            teamId: String(snapshot.teamId || DEFAULT_TEAM_ID),
            createdAt: String(snapshot.createdAt || now()),
            reason: String(snapshot.reason || 'healthy snapshot').slice(0, 200),
            ...(snapshot.healthScore !== undefined ? { healthScore: Number(snapshot.healthScore) || 0 } : {}),
            ...(snapshot.healthGrade ? { healthGrade: String(snapshot.healthGrade).slice(0, 4) } : {}),
            data: snapshot.data && typeof snapshot.data === 'object' ? snapshot.data : {},
          })) as FlowSnapshot[]
      : [],
    buyerPanelRuns: Array.isArray(loaded?.buyerPanelRuns)
      ? (loaded!.buyerPanelRuns as any[])
          .filter((run) => run && run.id && run.flowId)
          .map((run) => ({
            ...run,
            id: String(run.id),
            flowId: String(run.flowId),
            teamId: String(run.teamId || DEFAULT_TEAM_ID),
            createdAt: String(run.createdAt || now()),
            mode: run.mode === 'llm' ? 'llm' : 'heuristic',
            personaIds: Array.isArray(run.personaIds) ? run.personaIds.map((id: any) => String(id)) : [],
            personas: Array.isArray(run.personas) ? run.personas : [],
            score: Number(run.score) || 0,
            answerScore: Number(run.answerScore) || 0,
            persuasionScore: Number(run.persuasionScore) || 0,
            gaps: Array.isArray(run.gaps) ? run.gaps : [],
            suggestedQuestions: Array.isArray(run.suggestedQuestions) ? run.suggestedQuestions : [],
            summary: String(run.summary || ''),
          })) as BuyerPanelRun[]
      : [],
    oauthClients: Array.isArray(loaded?.oauthClients)
      ? (loaded!.oauthClients as any[]).filter((c) => c && c.id).map((c) => ({
          id: String(c.id),
          name: String(c.name || 'MCP client').slice(0, 120),
          redirectUris: Array.isArray(c.redirectUris) ? c.redirectUris.map((u: any) => String(u)).slice(0, 20) : [],
          createdAt: String(c.createdAt || now()),
        })) as OAuthClient[]
      : [],
    oauthCodes: Array.isArray(loaded?.oauthCodes)
      ? (loaded!.oauthCodes as any[]).filter((c) => c && c.code).map((c) => ({
          code: String(c.code),
          clientId: String(c.clientId || ''),
          ...(c.clientName ? { clientName: String(c.clientName) } : {}),
          redirectUri: String(c.redirectUri || ''),
          codeChallenge: String(c.codeChallenge || ''),
          ...(c.userId ? { userId: String(c.userId) } : {}),
          teamId: String(c.teamId || DEFAULT_TEAM_ID),
          scope: c.scope === 'read' ? 'read' : 'write',
          createdAt: String(c.createdAt || now()),
          expiresAt: String(c.expiresAt || now()),
          ...(c.usedAt ? { usedAt: String(c.usedAt) } : {}),
        })) as OAuthCode[]
      : [],
    oauthTokens: Array.isArray(loaded?.oauthTokens)
      ? (loaded!.oauthTokens as any[]).filter((t) => t && t.accessToken).map((t) => ({
          accessToken: String(t.accessToken),
          refreshToken: String(t.refreshToken || ''),
          clientId: String(t.clientId || ''),
          ...(t.clientName ? { clientName: String(t.clientName) } : {}),
          ...(t.userId ? { userId: String(t.userId) } : {}),
          teamId: String(t.teamId || DEFAULT_TEAM_ID),
          scope: t.scope === 'read' ? 'read' : 'write',
          createdAt: String(t.createdAt || now()),
          expiresAt: String(t.expiresAt || now()),
          refreshExpiresAt: String(t.refreshExpiresAt || now()),
          ...(t.revokedAt ? { revokedAt: String(t.revokedAt) } : {}),
        })) as OAuthToken[]
      : [],
    consents: Array.isArray(loaded?.consents)
      ? (loaded!.consents as any[])
          .filter((c) => c && c.id && c.teamId)
          .map((c) => ({
            id: String(c.id),
            teamId: String(c.teamId),
            token: String(c.token || randomBytes(24).toString('hex')),
            purpose: ['recording', 'transcript', 'ai_processing', 'marketing'].includes(c.purpose) ? c.purpose : 'recording',
            status: c.status === 'revoked' ? 'revoked' : 'granted',
            ...(c.subjectEmail ? { subjectEmail: String(c.subjectEmail).toLowerCase().slice(0, 240) } : {}),
            ...(c.subjectName ? { subjectName: String(c.subjectName).slice(0, 160) } : {}),
            ...(c.subjectCompany ? { subjectCompany: String(c.subjectCompany).slice(0, 160) } : {}),
            ...(c.sessionId ? { sessionId: String(c.sessionId) } : {}),
            ...(c.demoId ? { demoId: String(c.demoId) } : {}),
            statement: String(c.statement || DEFAULT_RECORDING_CONSENT_TEXT).slice(0, 2000),
            version: String(c.version || DEFAULT_RECORDING_CONSENT_VERSION).slice(0, 40),
            method: ['web_form', 'api', 'imported', 'voice'].includes(c.method) ? c.method : 'api',
            grantedAt: String(c.grantedAt || now()),
            ...(c.revokedAt ? { revokedAt: String(c.revokedAt) } : {}),
            ...(c.revokedBy ? { revokedBy: String(c.revokedBy).slice(0, 160) } : {}),
            ...(c.expiresAt ? { expiresAt: String(c.expiresAt) } : {}),
            ...(c.ip ? { ip: String(c.ip).slice(0, 80) } : {}),
            ...(c.userAgent ? { userAgent: String(c.userAgent).slice(0, 300) } : {}),
            proofHash: String(c.proofHash || ''),
            ...(c.note ? { note: String(c.note).slice(0, 1000) } : {}),
          })) as ConsentRecord[]
      : [],
    trustCenters: Array.isArray(loaded?.trustCenters)
      ? (loaded!.trustCenters as any[])
          .filter((s) => s && s.teamId)
          .map((s) => ({
            teamId: String(s.teamId),
            enabled: Boolean(s.enabled),
            slug: String(s.slug || 'trust').toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 60) || 'trust',
            headline: String(s.headline || 'Trust Center').slice(0, 160),
            intro: String(s.intro || '').slice(0, 2000),
            knowledge: String(s.knowledge || '').slice(0, 60_000),
            ...(s.contactEmail ? { contactEmail: String(s.contactEmail).slice(0, 200) } : {}),
            updatedAt: String(s.updatedAt || now()),
            ...(s.updatedBy ? { updatedBy: String(s.updatedBy) } : {}),
          })) as TrustCenterSettings[]
      : [],
    trustDocuments: Array.isArray(loaded?.trustDocuments)
      ? (loaded!.trustDocuments as any[])
          .filter((d) => d && d.id && d.teamId)
          .map((d) => ({
            id: String(d.id),
            teamId: String(d.teamId),
            title: String(d.title || 'Document').slice(0, 200),
            slug: String(d.slug || d.id).toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 80) || String(d.id),
            ...(d.description ? { description: String(d.description).slice(0, 1200) } : {}),
            ...(d.category ? { category: String(d.category).slice(0, 60) } : {}),
            gate: d.gate === 'nda' ? 'nda' : d.gate === 'email' ? 'email' : 'public',
            ...(d.content ? { content: String(d.content).slice(0, 200_000) } : {}),
            ...(d.url ? { url: String(d.url).slice(0, 2000) } : {}),
            ...(d.ndaText ? { ndaText: String(d.ndaText).slice(0, 20_000) } : {}),
            createdAt: String(d.createdAt || now()),
            updatedAt: String(d.updatedAt || d.createdAt || now()),
          })) as TrustDocument[]
      : [],
    trustAccess: Array.isArray(loaded?.trustAccess)
      ? (loaded!.trustAccess as any[])
          .filter((e) => e && e.id && e.teamId)
          .map((e) => ({
            id: String(e.id),
            teamId: String(e.teamId),
            at: String(e.at || now()),
            kind: ['question', 'document_view', 'document_denied'].includes(e.kind) ? e.kind : 'question',
            ...(e.email ? { email: String(e.email).toLowerCase().slice(0, 240) } : {}),
            ...(e.name ? { name: String(e.name).slice(0, 160) } : {}),
            ...(e.company ? { company: String(e.company).slice(0, 160) } : {}),
            ...(e.documentId ? { documentId: String(e.documentId) } : {}),
            ...(e.documentTitle ? { documentTitle: String(e.documentTitle).slice(0, 200) } : {}),
            ...(e.gate ? { gate: String(e.gate) } : {}),
            ...(e.question ? { question: String(e.question).slice(0, 1000) } : {}),
            ...(e.answer ? { answer: String(e.answer).slice(0, 2000) } : {}),
            ...(e.answered !== undefined ? { answered: Boolean(e.answered) } : {}),
            ...(e.ndaAccepted !== undefined ? { ndaAccepted: Boolean(e.ndaAccepted) } : {}),
            ...(e.signerName ? { signerName: String(e.signerName).slice(0, 160) } : {}),
            ...(e.ip ? { ip: String(e.ip).slice(0, 80) } : {}),
            ...(e.userAgent ? { userAgent: String(e.userAgent).slice(0, 300) } : {}),
            ...(e.status ? { status: e.status === 'resolved' ? 'resolved' : 'open' } : {}),
            ...(e.note ? { note: String(e.note).slice(0, 1000) } : {}),
          })) as TrustAccessEvent[]
      : [],
  };
  save();
  return db;
}

function schedulePgRetry() {
  if (pgRetryTimer) return;
  const delay = Math.min(30_000, 1000 * 2 ** Math.min(5, pgRetryAttempt++));
  pgRetryTimer = setTimeout(() => {
    pgRetryTimer = null;
    if (!pgReady) return;
    pgQueue = pgQueue
      .then(async () => {
        const revision = await persistToPostgres();
        if (revision === undefined) schedulePgRetry();
      })
      .catch((err) => {
        pgLastError = ((err as Error)?.message || String(err)).slice(0, 300);
        schedulePgRetry();
      });
  }, delay);
  if (typeof pgRetryTimer.unref === 'function') pgRetryTimer.unref();
}

function save() {
  if (!db) return;
  fs.mkdirSync(config.dataDir, { recursive: true });
  const tmp = `${dbFile}.${process.pid}.tmp`;
  const json = JSON.stringify(db, null, 2);
  fs.writeFileSync(tmp, json);
  fs.renameSync(tmp, dbFile);
  if (pgReady) {
    localWriteVersion += 1;
    pgPending += 1;
    pgQueue = pgQueue
      .then(async () => {
        const revision = await persistToPostgres();
        if (revision === undefined) schedulePgRetry();
      })
      .catch((err) => {
        pgLastError = ((err as Error)?.message || String(err)).slice(0, 300);
        schedulePgRetry();
      });
  }
}

export function resetStoreForTests() {
  db = null;
  pgBase = null;
}

export function getMediaSecret(): string {
  const d = load();
  if (!d.mediaSecret) {
    d.mediaSecret = randomBytes(32).toString('hex');
    save();
  }
  return d.mediaSecret;
}

/* ---------------- flows ---------------- */

export function listFlows(includeArchived = true, teamId?: string): Flow[] {
  let flows = load().flows;
  if (teamId) flows = flows.filter((f) => f.teamId === teamId);
  return includeArchived ? flows : flows.filter((f) => f.status !== 'archived');
}

export function getFlow(id: string, teamId?: string): Flow | undefined {
  const flow = load().flows.find((f) => f.id === id);
  if (!flow) return undefined;
  if (teamId && flow.teamId !== teamId) return undefined;
  return flow;
}

/** Resolve a demo by id, token, slug or exact name, optionally inside one team. */
export function findFlow(key: string, teamId?: string): Flow | undefined {
  if (!key) return undefined;
  let flows = load().flows;
  if (teamId) flows = flows.filter((f) => f.teamId === teamId);
  const k = key.trim();
  const lower = k.toLowerCase();
  return (
    flows.find((f) => f.id === k) ||
    flows.find((f) => f.token === k) ||
    flows.find((f) => f.slug && f.slug === k) ||
    flows.find((f) => f.name === k) ||
    flows.find((f) => f.slug && f.slug.toLowerCase() === lower) ||
    flows.find((f) => f.name.toLowerCase() === lower) ||
    flows.find((f) => f.token.toLowerCase() === lower)
  );
}

export type CreateFlowInput = {
  name: string;
  teamId?: string;
  goal?: string;
  targetUrl: string;
  knowledge?: string;
  allowedOrigins?: string[];
  steps?: FlowStep[];
  id?: string;
  token?: string;
  slug?: string;
  product?: string;
  audience?: string;
  opening?: string;
  headline?: string;
  presenter?: string;
  mode?: Flow['mode'];
  status?: Flow['status'];
  sandbox?: SandboxSettings;
  screens?: ScreenRecord[];
  links?: Flow['links'];
  branches?: Flow['branches'];
  knowledgeUrls?: string[];
  language?: string;
  voiceProfileId?: string;
  pronunciations?: Flow['pronunciations'];
  sttHotwords?: string[];
  brandColor?: string;
  brandAccent?: string;
  brandTagline?: string;
  brandLogo?: string;
  videoTemplate?: Flow['videoTemplate'];
  videoMusic?: Flow['videoMusic'];
  videoLanguage?: string;
  maxMinutes?: number;
  maxSessionsPerDay?: number;
  askEmail?: boolean;
  theme?: Flow['theme'];
  ctaLabel?: string;
  ctaUrl?: string;
  ab?: FlowAb;
  agentMode?: Flow['agentMode'];
  qualify?: QualifyConfig | null;
  listed?: boolean;
  goldenQuestions?: GoldenQuestion[];
  marketplace?: FlowMarketplace;
  forkedFrom?: FlowForkSource;
  privateFork?: boolean;
};

function uniqueToken(existing: Flow[], preferred?: string): string {
  const taken = new Set(existing.map((f) => f.token));
  if (preferred && !taken.has(preferred)) return preferred;
  let token = randomToken(10);
  while (taken.has(token)) token = randomToken(10);
  return token;
}

function uniqueSlug(existing: Flow[], preferred?: string): string | undefined {
  if (!preferred) return undefined;
  const slug = preferred
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  if (!slug) return undefined;
  const taken = new Set(existing.map((f) => f.slug).filter(Boolean));
  if (!taken.has(slug)) return slug;
  let i = 2;
  while (taken.has(`${slug}-${i}`)) i++;
  return `${slug}-${i}`;
}

export function createFlow(input: CreateFlowInput, teamId?: string): Flow {
  const d = load();
  const id = input.id || randomUUID().slice(0, 8);
  const ownerTeamId = input.teamId || teamId || DEFAULT_TEAM_ID;
  const origin = safeOrigin(input.targetUrl);
  const token = uniqueToken(d.flows, input.token);
  const slug = uniqueSlug(d.flows, input.slug);
  const flow: Flow = normalizeFlow({
    id,
    teamId: ownerTeamId,
    token,
    slug,
    name: input.name,
    product: input.product,
    audience: input.audience,
    goal: input.goal || `Show the visitor around ${input.name}.`,
    opening: input.opening,
    headline: input.headline,
    presenter: input.presenter,
    targetUrl: input.targetUrl,
    knowledge: input.knowledge || '',
    knowledgeUrls: input.knowledgeUrls,
    links: input.links,
    branches: input.branches,
    allowedOrigins: input.allowedOrigins?.length ? input.allowedOrigins : origin ? [origin] : [],
    steps: input.steps || [],
    mode: input.mode || 'live',
    status: input.status || 'active',
    sandbox: input.sandbox,
    screens: input.screens,
    language: input.language,
    voiceProfileId: input.voiceProfileId,
    pronunciations: input.pronunciations,
    sttHotwords: input.sttHotwords,
    brandColor: input.brandColor,
    brandAccent: input.brandAccent,
    brandTagline: input.brandTagline,
    brandLogo: input.brandLogo,
    videoTemplate: input.videoTemplate,
    videoMusic: input.videoMusic,
    videoLanguage: input.videoLanguage,
    maxMinutes: input.maxMinutes,
    maxSessionsPerDay: input.maxSessionsPerDay,
    askEmail: input.askEmail,
    theme: input.theme,
    ctaLabel: input.ctaLabel,
    ctaUrl: input.ctaUrl,
    ab: input.ab,
    agentMode: input.agentMode,
    listed: Boolean(input.listed),
    goldenQuestions: input.goldenQuestions,
    marketplace: input.marketplace,
    forkedFrom: input.forkedFrom,
    privateFork: Boolean(input.privateFork),
    qualify: input.qualify ?? null,
    createdAt: now(),
    updatedAt: now(),
  });
  d.flows.push(flow);
  save();
  return flow;
}

export function updateFlow(id: string, patch: Partial<Flow>, teamId?: string): Flow | undefined {
  const d = load();
  const flow = d.flows.find((f) => f.id === id);
  if (!flow) return undefined;
  if (teamId && flow.teamId !== teamId) return undefined;
  const merged: Flow = {
    ...flow,
    ...patch,
    id: flow.id,
    token: flow.token,
    createdAt: flow.createdAt,
    updatedAt: now(),
  };
  // Replace whole nested objects when provided.
  const normalized = normalizeFlow(merged);
  if (patch.slug !== undefined && patch.slug !== flow.slug) {
    const slug = uniqueSlug(
      d.flows.filter((f) => f.id !== id),
      patch.slug || undefined
    );
    normalized.slug = slug;
  }
  // Keep token stable for existing flows.
  normalized.token = flow.token;
  Object.assign(flow, normalized);
  save();
  return flow;
}

export function deleteFlow(id: string, teamId?: string): boolean {
  const d = load();
  const i = d.flows.findIndex((f) => f.id === id && (!teamId || f.teamId === teamId));
  if (i === -1) return false;
  d.flows.splice(i, 1);
  d.sessions = d.sessions.filter((s) => s.flowId !== id);
  d.findings = d.findings.filter((f) => f.demoId !== id);
  d.links = d.links.filter((l) => l.demoId !== id);
  save();
  return true;
}

/* ---------------- sessions ---------------- */

export function createSession(
  flowId: string,
  opts: {
    visitor?: VisitorInfo;
    source?: Record<string, string>;
    page?: string;
    language?: string;
    team?: boolean;
    variant?: 'A' | 'B';
    linkCode?: string;
    personalization?: import('./types.js').DemoPersonalization;
  } = {}
): Session {
  const d = load();
  const flow = getFlow(flowId);
  const abEnabled = Boolean(flow?.ab?.enabled);
  const lockedWinner = flow?.ab?.enabled && (flow.ab.winner === 'A' || flow.ab.winner === 'B') ? flow.ab.winner : undefined;
  const variant: 'A' | 'B' | undefined = abEnabled
    ? opts.variant === 'A' || opts.variant === 'B'
      ? opts.variant
      : lockedWinner || (Math.random() < 0.5 ? 'A' : 'B')
    : undefined;
  const session: Session = {
    id: randomUUID(),
    teamId: flow?.teamId || DEFAULT_TEAM_ID,
    flowId,
    ...(opts.linkCode ? { linkCode: String(opts.linkCode) } : {}),
    status: 'active',
    transcript: [],
    visitor: opts.visitor,
    source: opts.source || {},
    ...(opts.personalization ? { personalization: opts.personalization } : {}),
    page: opts.page,
    language: opts.language,
    screensReached: [],
    team: Boolean(opts.team),
    variant,
    createdAt: now(),
  };
  d.sessions.push(session);
  save();
  return session;
}

export function getSession(id: string, teamId?: string): Session | undefined {
  const session = load().sessions.find((s) => s.id === id);
  if (!session) return undefined;
  if (teamId && session.teamId !== teamId) return undefined;
  return session;
}

export function allSessions(teamId?: string): Session[] {
  return teamId ? load().sessions.filter((s) => s.teamId === teamId) : load().sessions;
}

export function listSessions(limit = 50, teamId?: string): Session[] {
  return [...allSessions(teamId)]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, Math.max(0, limit));
}

export function appendTranscript(sessionId: string, entry: Omit<TranscriptEntry, 'at'>) {
  const s = getSession(sessionId);
  if (!s) return;
  s.transcript.push({ ...entry, at: now() });
  save();
}

export function markSessionStarted(sessionId: string) {
  const s = getSession(sessionId);
  if (!s) return;
  if (!s.startedAt) s.startedAt = now();
  save();
}

export function setSandboxLease(sessionId: string, lease: import('./types.js').SandboxLease) {
  const s = getSession(sessionId);
  if (!s) return undefined;
  s.sandboxLease = lease;
  save();
  return s;
}

export function requestSessionHandoff(sessionId: string, reason?: string) {
  const s = getSession(sessionId);
  if (!s) return;
  const at = now();
  if (s.handoff?.status === 'requested') {
    if (reason) s.handoff.reason = String(reason).slice(0, 300);
    save();
    return s;
  }
  s.handoff = {
    requestedAt: at,
    status: 'requested',
    ...(reason ? { reason: String(reason).slice(0, 300) } : {}),
  };
  s.transcript.push({ role: 'system', text: 'Visitor asked to speak with a person.', at });
  save();
  return s;
}

export function setSessionHandoffBrief(sessionId: string, brief: HandoffBrief) {
  const s = getSession(sessionId);
  if (!s) return undefined;
  const current = s.handoff || { requestedAt: now(), status: 'requested' as const };
  s.handoff = { ...current, brief };
  save();
  return s;
}

export function addSessionHandoffDeliveries(sessionId: string, deliveries: Array<import('./types.js').CrmDelivery>) {
  const s = getSession(sessionId);
  if (!s) return undefined;
  const current = s.handoff || { requestedAt: now(), status: 'requested' as const };
  if (!deliveries.length) return s;
  const accepted = deliveries.some((delivery) => delivery.ok);
  s.handoff = {
    ...current,
    deliveries: [...(current.deliveries || []), ...deliveries].slice(-30),
    ...(accepted ? { notifiedAt: now() } : {}),
  };
  save();
  return s;
}

export function resolveSessionHandoff(sessionId: string) {
  const s = getSession(sessionId);
  if (!s?.handoff) return undefined;
  if (s.handoff.status === 'resolved') return s;
  s.handoff = { ...s.handoff, status: 'resolved', resolvedAt: now() };
  save();
  return s;
}

export function updateVisitor(sessionId: string, visitor: VisitorInfo) {
  const s = getSession(sessionId);
  if (!s) return;
  const current = s.visitor || {};
  s.visitor = {
    ...current,
    ...(visitor.id ? { id: visitor.id } : {}),
    ...(visitor.email ? { email: visitor.email } : {}),
    ...(visitor.name ? { name: visitor.name } : {}),
    ...(visitor.company ? { company: visitor.company } : {}),
  };
  if (s.visitor.email) {
    s.lead = { name: s.visitor.name, email: s.visitor.email, note: s.lead?.note };
  } else if (s.visitor.name && s.lead) {
    s.lead.name = s.visitor.name;
  }
  s.personalization = {
    ...(s.personalization || {}),
    ...(s.visitor.id ? { uid: s.visitor.id } : {}),
    ...(s.visitor.email ? { email: s.visitor.email } : {}),
    ...(s.visitor.name ? { name: s.visitor.name } : {}),
    ...(s.visitor.company ? { company: s.visitor.company } : {}),
  };
  save();
}

export function updateSessionMeta(
  sessionId: string,
  meta: { source?: Record<string, string>; page?: string; language?: string }
) {
  const s = getSession(sessionId);
  if (!s) return;
  if (meta.source) s.source = { ...(s.source || {}), ...meta.source };
  if (meta.page !== undefined) s.page = meta.page;
  if (meta.language !== undefined) s.language = meta.language;
  save();
}

export function setSessionLanguage(sessionId: string, language: string) {
  const s = getSession(sessionId);
  if (!s) return;
  s.language = language;
  save();
}

export function setSessionBranch(sessionId: string, branch: { id: string; label?: string; task?: string }) {
  const s = getSession(sessionId);
  if (!s) return;
  s.branch = String(branch.id || '').slice(0, 80);
  if (branch.label) s.branchLabel = String(branch.label).slice(0, 120);
  else delete s.branchLabel;
  if (branch.task) s.task = String(branch.task).slice(0, 200);
  else delete s.task;
  save();
}

export function addSessionRating(sessionId: string, rating: number) {
  const s = getSession(sessionId);
  if (!s) return undefined;
  s.rating = rating;
  save();
  return s;
}

export function setSessionAnswers(
  sessionId: string,
  answers: { question: string; answer: string }[],
  ready: boolean
) {
  const s = getSession(sessionId);
  if (!s) return undefined;
  s.answers = answers.map((a) => ({ question: String(a.question || ''), answer: String(a.answer || '') }));
  s.ready = Boolean(ready);
  save();
  return s;
}

/** Advance or update the text-only MCP conversation state stored on a session. */
export function setSessionMcpState(sessionId: string, patch: Partial<McpAgentState>): Session | undefined {
  const s = getSession(sessionId);
  if (!s) return undefined;
  s.mcpAgent = {
    channel: 'mcp',
    stepIndex: s.mcpAgent?.stepIndex ?? 0,
    ...(s.mcpAgent || {}),
    ...patch,
    updatedAt: now(),
  };
  save();
  return s;
}

export function noteScreen(sessionId: string, url: string) {
  if (!url) return;
  const s = getSession(sessionId);
  if (!s) return;
  if (!s.screensReached.includes(url) && s.screensReached.length < 60) {
    s.screensReached.push(url);
    save();
  }
}

function normalizeFindingText(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

function addFinding(params: {
  demoId: string;
  sessionId: string;
  kind: Finding['kind'];
  text: string;
  teamId?: string;
}) {
  const d = load();
  const text = params.text.replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!text) return;
  const existing = d.findings.find(
    (f) =>
      f.demoId === params.demoId &&
      !f.mergedInto &&
      normalizeFindingText(f.text) === normalizeFindingText(text)
  );
  if (existing) {
    existing.timesSeen += 1;
    existing.lastSeenAt = now();
    existing.sessionId = params.sessionId;
  } else {
    d.findings.push({
      id: randomUUID().slice(0, 8),
      teamId: params.teamId || DEFAULT_TEAM_ID,
      demoId: params.demoId,
      sessionId: params.sessionId,
      kind: params.kind,
      text,
      handled: false,
      timesSeen: 1,
      lastSeenAt: now(),
      createdAt: now(),
    });
  }
}

function buildSummary(session: Session): string {
  const userLines = session.transcript.filter((t) => t.role === 'user').map((t) => t.text.trim());
  const assistantLines = session.transcript.filter((t) => t.role === 'assistant').map((t) => t.text.trim());
  if (!session.transcript.length) return 'No conversation.';
  const asked = userLines[0] ? `Visitor asked: "${userLines[0].slice(0, 140)}"` : 'Visitor watched the demo';
  const last = assistantLines[assistantLines.length - 1];
  const screens = session.screensReached.length ? ` · ${session.screensReached.length} screens` : '';
  const tail = last ? ` · Last: "${last.slice(0, 100)}"` : '';
  return `${asked}${tail}${screens}`.slice(0, 400);
}

function deriveFindings(session: Session) {
  const demoId = session.flowId;
  const unanswerable =
    /\b(i don'?t know|i'm not sure|i am not sure|i couldn'?t|cannot help|can'?t help|not sure|no information|isn'?t in the documentation|don'?t have (?:that|this)|nije u dokumentaciji|nemam informacij|ne znam|nisam siguran)\b/i;
  for (let i = 0; i < session.transcript.length; i++) {
    const t = session.transcript[i];
    if (t.role !== 'assistant') continue;
    if (!unanswerable.test(t.text)) continue;
    let question = '';
    for (let j = i - 1; j >= 0; j--) {
      if (session.transcript[j].role === 'user') {
        question = session.transcript[j].text;
        break;
      }
    }
    addFinding({
      demoId,
      sessionId: session.id,
      teamId: session.teamId,
      kind: 'unanswered',
      text: question ? `Could not answer: "${question.slice(0, 200)}"` : `Could not answer: "${t.text.slice(0, 200)}"`,
    });
  }
}

function outreachBookingUrl(flow: Flow): string {
  const team = getTeam(flow.teamId);
  return String(team?.handoff?.bookingUrl || flow.ctaUrl || config.bookingUrl || '').trim();
}

export function endSession(sessionId: string) {
  const s = getSession(sessionId);
  if (!s) return;
  if (s.status === 'ended') return;
  s.status = 'ended';
  s.endedAt = now();
  const started = new Date(s.startedAt || s.createdAt).getTime();
  const ended = new Date(s.endedAt).getTime();
  s.durationSeconds = Math.max(0, Math.round((ended - started) / 1000));
  const hasAssistant = s.transcript.some((t) => t.role === 'assistant');
  s.completed = (hasAssistant && s.durationSeconds >= 3) || Boolean(s.mcpAgent?.completed);
  const privacy = effectiveTeamPrivacy(s.teamId);
  if (privacy.redactionEnabled) {
    const counts: Record<string, number> = {};
    let total = 0;
    const run = (value: string): string => {
      const result = redactText(value, privacy.redactionEntities);
      for (const [key, count] of Object.entries(result.counts)) counts[key] = (counts[key] || 0) + count;
      total += result.total;
      return result.text;
    };
    if (privacy.redactTranscripts) {
      for (const entry of s.transcript) entry.text = run(entry.text);
      if (s.answers) s.answers = s.answers.map((a) => ({ question: run(a.question), answer: run(a.answer) }));
      if (s.recap) {
        s.recap = { ...s.recap, subject: run(s.recap.subject), body: run(s.recap.body) };
      }
      if (s.followUp) {
        s.followUp = { ...s.followUp, subject: run(s.followUp.subject), body: run(s.followUp.body) };
      }
    }
    const redaction: SessionRedaction = {
      at: now(),
      transcripts: privacy.redactTranscripts,
      recording: privacy.redactRecordings,
      entities: privacy.redactionEntities,
      counts,
      total,
      recordingMode: privacy.redactRecordings ? 'capture' : 'none',
    };
    s.redaction = redaction;
  }
  s.summary = buildSummary(s);
  const flow = getFlow(s.flowId);
  if (flow) {
    const bookingUrl = outreachBookingUrl(flow);
    if (!s.recap?.sentAt) {
      s.recap = {
        ...buildRecap(flow, s, bookingUrl),
        ...(s.recap?.trackingToken ? { trackingToken: s.recap.trackingToken } : {}),
      };
    }
    if ((s.visitor?.email || s.lead?.email) && !s.followUp?.sentAt) {
      s.followUp = {
        ...buildFollowUp(flow, s, config.followupDelayDays, bookingUrl),
        ...(s.followUp?.trackingToken ? { trackingToken: s.followUp.trackingToken } : {}),
        ...(s.followUp?.canceledAt ? { canceledAt: s.followUp.canceledAt } : {}),
      };
    }
  }
  deriveFindings(s);
  save();
}

export function setLead(sessionId: string, lead: { name?: string; email: string; note?: string }) {
  const s = getSession(sessionId);
  if (!s) return undefined;
  s.lead = lead;
  s.visitor = {
    ...(s.visitor || {}),
    email: lead.email,
    ...(lead.name ? { name: lead.name } : {}),
  };
  save();
  return s;
}

export function setSessionRecap(sessionId: string, recap: EmailDraft) {
  const s = getSession(sessionId);
  if (!s) return undefined;
  s.recap = recap;
  save();
  return s;
}

export function setSessionFollowUp(sessionId: string, followUp: EmailDraft) {
  const s = getSession(sessionId);
  if (!s) return undefined;
  s.followUp = followUp;
  save();
  return s;
}

export function addCrmDelivery(sessionId: string, delivery: CrmDelivery) {
  const s = getSession(sessionId);
  if (!s) return undefined;
  s.crm = [...(s.crm || []), delivery].slice(-20);
  save();
  return s;
}

export function setSessionCrmContext(sessionId: string, context: CrmContext | undefined) {
  const s = getSession(sessionId);
  if (!s) return undefined;
  if (context) s.crmContext = context;
  else delete s.crmContext;
  save();
  return s;
}

export function setSessionRouting(sessionId: string, routing: SessionRouting | undefined) {
  const s = getSession(sessionId);
  if (!s) return undefined;
  if (routing) s.routing = routing;
  else delete s.routing;
  save();
  return s;
}

export function addSessionAlert(sessionId: string, alert: SessionAlert) {
  const s = getSession(sessionId);
  if (!s) return undefined;
  s.alerts = [...(s.alerts || []), alert].slice(-20);
  save();
  return s;
}

/** Update one session field(s) without touching the rest of the record. */
export function setSessionCrmFields(
  sessionId: string,
  patch: Partial<Pick<Session, 'crmContext' | 'routing' | 'alerts'>>
) {
  const s = getSession(sessionId);
  if (!s) return undefined;
  if (patch.crmContext !== undefined) {
    if (patch.crmContext) s.crmContext = patch.crmContext;
    else delete s.crmContext;
  }
  if (patch.routing !== undefined) {
    if (patch.routing) s.routing = patch.routing;
    else delete s.routing;
  }
  if (patch.alerts !== undefined) s.alerts = patch.alerts.slice(-20);
  save();
  return s;
}

/** (Re)generate recap and follow-up drafts from the current session state. */
export function generateSessionOutreach(sessionId: string) {
  const s = getSession(sessionId);
  if (!s) return undefined;
  const flow = getFlow(s.flowId);
  if (!flow) return s;
  const bookingUrl = outreachBookingUrl(flow);
  s.recap = {
    ...buildRecap(flow, s, bookingUrl),
    ...(s.recap?.sentAt ? { sentAt: s.recap.sentAt, provider: s.recap.provider } : {}),
    ...(s.recap?.trackingToken ? { trackingToken: s.recap.trackingToken } : {}),
  };
  if (s.visitor?.email || s.lead?.email) {
    s.followUp = {
      ...buildFollowUp(flow, s, config.followupDelayDays, bookingUrl),
      ...(s.followUp?.sentAt ? { sentAt: s.followUp.sentAt, provider: s.followUp.provider } : {}),
      ...(s.followUp?.trackingToken ? { trackingToken: s.followUp.trackingToken } : {}),
      ...(s.followUp?.canceledAt ? { canceledAt: s.followUp.canceledAt } : {}),
    };
  }
  save();
  return s;
}

export function findSessionByTrackingToken(token: string): Session | undefined {
  if (!token) return undefined;
  return load().sessions.find(
    (s) => s.recap?.trackingToken === token || s.followUp?.trackingToken === token
  );
}

export function recordEmailEvent(
  sessionId: string,
  event: { type: 'open' | 'click' | 'unsubscribe'; url?: string }
): Session | undefined {
  const s = getSession(sessionId);
  if (!s) return undefined;
  s.emailEvents = [...(s.emailEvents || []), { ...event, at: now() }].slice(-100);
  if (event.type === 'unsubscribe' && s.followUp && !s.followUp.sentAt && !s.followUp.canceledAt) {
    s.followUp = { ...s.followUp, canceledAt: now() };
  }
  save();
  return s;
}

export function isEmailUnsubscribed(session: Session): boolean {
  return Boolean(session.emailEvents?.some((e) => e.type === 'unsubscribe'));
}

export function setSessionRecording(sessionId: string, recording: Session['recording']) {
  const s = getSession(sessionId);
  if (!s) return undefined;
  s.recording = recording;
  save();
  return s;
}

/* ---------------- change requests ---------------- */

export function listChangeRequests(teamId?: string): ChangeRequest[] {
  return [...load().changeRequests]
    .filter((r) => !teamId || r.teamId === teamId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function createChangeRequest(input: {
  demoId?: string;
  sessionId?: string;
  kind?: 'change' | 'demo' | 'followup';
  name?: string;
  email?: string;
  message: string;
  source?: Record<string, string>;
  page?: string;
  referrer?: string;
  teamId?: string;
}): ChangeRequest {
  const d = load();
  const request: ChangeRequest = {
    id: randomUUID(),
    teamId: input.teamId || DEFAULT_TEAM_ID,
    ...(input.demoId ? { demoId: input.demoId } : {}),
    ...(input.sessionId ? { sessionId: input.sessionId } : {}),
    kind: input.kind || 'change',
    ...(input.name ? { name: input.name } : {}),
    ...(input.email ? { email: input.email } : {}),
    message: input.message,
    ...(input.source && Object.keys(input.source).length ? { source: input.source } : {}),
    ...(input.page ? { page: input.page } : {}),
    ...(input.referrer ? { referrer: input.referrer } : {}),
    status: 'open',
    createdAt: now(),
    updatedAt: now(),
  };
  d.changeRequests.push(request);
  save();
  return request;
}

export function updateChangeRequest(
  id: string,
  patch: { status?: 'open' | 'done' },
  teamId?: string
): ChangeRequest | undefined {
  const request = load().changeRequests.find((r) => r.id === id);
  if (!request) return undefined;
  if (teamId && request.teamId !== teamId) return undefined;
  if (patch.status === 'open' || patch.status === 'done') request.status = patch.status;
  request.updatedAt = now();
  save();
  return request;
}

/* ---------------- findings ---------------- */

export function allFindings(teamId?: string): Finding[] {
  return teamId ? load().findings.filter((f) => f.teamId === teamId) : load().findings;
}

export function listFindings(opts: { demoId?: string; includeHandled?: boolean; teamId?: string } = {}): Finding[] {
  return load()
    .findings.filter((f) => {
      if (f.mergedInto) return false;
      if (opts.teamId && f.teamId !== opts.teamId) return false;
      if (opts.demoId && f.demoId !== opts.demoId) return false;
      if (!opts.includeHandled && f.handled) return false;
      return true;
    })
    .sort((a, b) => b.timesSeen - a.timesSeen || b.lastSeenAt.localeCompare(a.lastSeenAt));
}

export function updateFinding(
  id: string,
  patch: {
    handled?: boolean;
    merge_into?: string;
    suggestion?: string;
    suggestion_source?: Finding['suggestionSource'];
    suggestion_at?: string;
  },
  teamId?: string
): Finding | undefined {
  const d = load();
  const f = d.findings.find((x) => x.id === id);
  if (!f) return undefined;
  if (teamId && f.teamId !== teamId) return undefined;
  if (typeof patch.handled === 'boolean') f.handled = patch.handled;
  if (typeof patch.suggestion === 'string') {
    f.suggestion = patch.suggestion.slice(0, 1200);
    f.suggestionAt = patch.suggestion_at || now();
    f.suggestionSource = patch.suggestion_source || 'template';
  }
  if (patch.merge_into && patch.merge_into !== id) {
    const target = d.findings.find((x) => x.id === patch.merge_into);
    if (target) {
      target.timesSeen += f.timesSeen;
      target.lastSeenAt = f.lastSeenAt;
      f.mergedInto = target.id;
      f.handled = true;
    }
  }
  save();
  return f;
}

/* ---------------- API keys ---------------- */

export function listApiKeys(teamId?: string): ApiKey[] {
  return teamId ? load().apiKeys.filter((k) => k.teamId === teamId) : load().apiKeys;
}

export function createApiKey(name: string, teamId?: string, scope: 'read' | 'write' = 'write'): ApiKey {
  const d = load();
  const key: ApiKey = {
    id: randomUUID().slice(0, 8),
    teamId: teamId || DEFAULT_TEAM_ID,
    scope: scope === 'read' ? 'read' : 'write',
    name: name.trim() || 'API key',
    key: `od_${randomBytes(18).toString('base64url')}`,
    createdAt: now(),
  };
  d.apiKeys.push(key);
  save();
  return key;
}

export function deleteApiKey(id: string, teamId?: string): boolean {
  const d = load();
  const i = d.apiKeys.findIndex((k) => k.id === id && (!teamId || k.teamId === teamId));
  if (i === -1) return false;
  d.apiKeys.splice(i, 1);
  save();
  return true;
}

export function findApiKey(token: string): ApiKey | undefined {
  if (!token) return undefined;
  if (config.apiKey && token === config.apiKey) {
    return {
      id: 'env',
      teamId: DEFAULT_TEAM_ID,
      scope: 'write',
      name: 'Static API key',
      key: token,
      createdAt: now(),
    };
  }
  const d = load();
  const found = d.apiKeys.find((k) => k.key === token);
  if (!found) return undefined;
  found.lastUsedAt = now();
  save();
  return found;
}

export function verifyApiKey(token: string): boolean {
  return Boolean(findApiKey(token));
}

/* ---------------- named share links ---------------- */

export function listShareLinks(demoId?: string, teamId?: string): ShareLink[] {
  let links = load().links.filter((l) => !l.removedAt);
  if (teamId) links = links.filter((l) => l.teamId === teamId);
  return demoId ? links.filter((l) => l.demoId === demoId) : links;
}

export function createShareLink(
  demoId: string,
  name: string,
  teamId?: string,
  opts: {
    expiresAt?: string;
    signed?: boolean;
    language?: string;
    personalization?: DemoPersonalization;
    crm?: CrmLinkMeta;
    videoJobId?: string;
    codeLength?: number;
  } = {}
): ShareLink {
  const d = load();
  const flow = getFlow(demoId);
  const taken = new Set(d.links.map((l) => l.code));
  const length = Math.max(7, Math.min(32, Math.floor(Number(opts.codeLength) || 7)));
  let code = randomToken(length);
  while (taken.has(code)) code = randomToken(length);
  const link: ShareLink = {
    id: randomUUID().slice(0, 8),
    teamId: flow?.teamId || teamId || DEFAULT_TEAM_ID,
    demoId,
    name: name.trim() || 'Shared link',
    code,
    clicks: 0,
    ...(opts.signed ? { signed: true } : {}),
    ...(opts.expiresAt ? { expiresAt: opts.expiresAt } : {}),
    ...(opts.language ? { language: String(opts.language).slice(0, 16) } : {}),
    ...(opts.personalization ? { personalization: opts.personalization } : {}),
    ...(opts.crm ? { crm: opts.crm } : {}),
    ...(opts.videoJobId ? { videoJobId: opts.videoJobId } : {}),
    createdAt: now(),
  };
  d.links.push(link);
  save();
  return link;
}

/** Update link name, access settings and/or stored buyer context. */
export function updateShareLink(
  id: string,
  patch: {
    name?: string;
    expiresAt?: string | null;
    signed?: boolean;
    language?: string | null;
    personalization?: DemoPersonalization | null;
    crm?: CrmLinkMeta;
    videoJobId?: string;
  },
  teamId?: string
): ShareLink | undefined {
  const d = load();
  const link = d.links.find((l) => l.id === id && !l.removedAt && !l.revokedAt && (!teamId || l.teamId === teamId));
  if (!link) return undefined;
  if (patch.name !== undefined) link.name = String(patch.name || '').trim().slice(0, 120) || link.name;
  if (patch.expiresAt !== undefined) {
    if (patch.expiresAt) link.expiresAt = patch.expiresAt;
    else delete link.expiresAt;
  }
  if (patch.signed !== undefined) {
    if (patch.signed) link.signed = true;
    else delete link.signed;
  }
  if (patch.language !== undefined) {
    if (patch.language) link.language = String(patch.language).slice(0, 16);
    else delete link.language;
  }
  if (patch.personalization !== undefined) {
    if (patch.personalization) link.personalization = patch.personalization;
    else delete link.personalization;
  }
  if (patch.crm !== undefined) link.crm = patch.crm;
  if (patch.videoJobId !== undefined) {
    if (patch.videoJobId) link.videoJobId = patch.videoJobId;
    else delete link.videoJobId;
  }
  save();
  return link;
}

/* ---------------- custom domains ---------------- */

export function createCustomDomain(
  teamId: string,
  hostname: string,
  opts: { demoId?: string } = {}
): CustomDomain | undefined {
  const team = getTeam(teamId);
  if (!team) return undefined;
  const domain: CustomDomain = {
    id: randomUUID().slice(0, 8),
    teamId,
    hostname: hostname.trim().toLowerCase(),
    status: 'pending',
    verificationToken: randomBytes(16).toString('hex'),
    ...(opts.demoId ? { demoId: opts.demoId } : {}),
    createdAt: now(),
  };
  team.customDomains = [...(team.customDomains || []), domain].slice(0, 20);
  save();
  return domain;
}

export function findCustomDomainByHostname(hostname: string): { team: Team; domain: CustomDomain } | undefined {
  const needle = String(hostname || '').trim().toLowerCase();
  if (!needle) return undefined;
  for (const team of load().teams) {
    const domain = (team.customDomains || []).find((item) => item.hostname === needle);
    if (domain) return { team, domain };
  }
  return undefined;
}

export function findVerifiedCustomDomain(hostname: string): { team: Team; domain: CustomDomain } | undefined {
  const match = findCustomDomainByHostname(hostname);
  return match && match.domain.status === 'verified' ? match : undefined;
}

export function getCustomDomain(teamId: string, id: string): CustomDomain | undefined {
  return getTeam(teamId)?.customDomains?.find((item) => item.id === id);
}

export function updateCustomDomain(
  teamId: string,
  id: string,
  patch: Partial<Pick<CustomDomain, 'status' | 'verifiedAt' | 'lastCheckedAt' | 'lastError' | 'demoId'>>
): CustomDomain | undefined {
  const team = getTeam(teamId);
  const domain = team?.customDomains?.find((item) => item.id === id);
  if (!team || !domain) return undefined;
  if (patch.status) domain.status = patch.status;
  if (patch.verifiedAt !== undefined) {
    if (patch.verifiedAt) domain.verifiedAt = patch.verifiedAt;
    else delete domain.verifiedAt;
  }
  if (patch.lastCheckedAt !== undefined) {
    if (patch.lastCheckedAt) domain.lastCheckedAt = patch.lastCheckedAt;
    else delete domain.lastCheckedAt;
  }
  if (patch.lastError !== undefined) {
    if (patch.lastError) domain.lastError = patch.lastError;
    else delete domain.lastError;
  }
  if (patch.demoId !== undefined) {
    if (patch.demoId) domain.demoId = patch.demoId;
    else delete domain.demoId;
  }
  save();
  return domain;
}

export function deleteCustomDomain(teamId: string, id: string): boolean {
  const team = getTeam(teamId);
  if (!team || !team.customDomains) return false;
  const idx = team.customDomains.findIndex((item) => item.id === id);
  if (idx === -1) return false;
  team.customDomains.splice(idx, 1);
  if (!team.customDomains.length) delete team.customDomains;
  save();
  return true;
}

export function findShareLinkByCode(code: string): ShareLink | undefined {
  return load().links.find((l) => l.code === code);
}

/** Find the current non-revoked CRM link for one external lead/deal so repeated events update one link. */
export function findCrmShareLink(
  demoId: string,
  teamId: string,
  provider: string,
  externalId: string
): ShareLink | undefined {
  return load().links.find(
    (l) =>
      l.demoId === demoId &&
      l.teamId === teamId &&
      !l.revokedAt &&
      l.crm?.provider === provider &&
      l.crm?.externalId === externalId
  );
}

/** Immediately revoke a link; its address stops resolving and sessions are rejected. */
export function revokeShareLink(id: string, teamId?: string): ShareLink | undefined {
  const d = load();
  const link = d.links.find((l) => l.id === id && !l.removedAt && (!teamId || l.teamId === teamId));
  if (!link) return undefined;
  if (!link.revokedAt) link.revokedAt = now();
  save();
  return link;
}

/** Rotate a workspace's CRM webhook secret. Only the hash and a short prefix are stored. */
export function rotateCrmWebhookSecret(teamId: string): { team: Team; secret: string; config: CrmWebhookConfig } | undefined {
  const team = load().teams.find((t) => t.id === teamId);
  if (!team) return undefined;
  const secret = `rmcrm_${randomBytes(24).toString('base64url')}`;
  const existing = team.crmWebhook || {};
  const config: CrmWebhookConfig = {
    ...existing,
    enabled: true,
    secretHash: hashCrmSecret(secret),
    secretPrefix: secret.slice(0, 12),
    updatedAt: now(),
  };
  team.crmWebhook = config;
  save();
  return { team, secret, config };
}

/** Resolve the team that owns a presented CRM webhook secret. */
export function findTeamByCrmSecret(secret: string): Team | undefined {
  const raw = String(secret || '').trim();
  if (!raw) return undefined;
  const wanted = hashCrmSecret(raw);
  const wantedBuf = Buffer.from(wanted, 'utf8');
  for (const team of load().teams) {
    const cfg = team.crmWebhook;
    if (!cfg?.secretHash) continue;
    const storedBuf = Buffer.from(cfg.secretHash, 'utf8');
    if (storedBuf.length === wantedBuf.length && timingSafeEqual(storedBuf, wantedBuf)) return team;
  }
  return undefined;
}

export function updateCrmWebhook(
  teamId: string,
  patch: Partial<CrmWebhookConfig>
): { team: Team; config: CrmWebhookConfig } | undefined {
  const team = load().teams.find((t) => t.id === teamId);
  if (!team) return undefined;
  const config = normalizeCrmWebhook({ ...patch, updatedAt: now() }, team.crmWebhook);
  if (!config) {
    delete team.crmWebhook;
    save();
    return undefined;
  }
  team.crmWebhook = config;
  save();
  return { team, config };
}

export function touchCrmWebhook(teamId: string): void {
  const team = load().teams.find((t) => t.id === teamId);
  if (!team?.crmWebhook) return;
  team.crmWebhook.lastReceivedAt = now();
  save();
}

export function recordShareLinkClick(code: string, visitorKey?: string) {
  const link = findShareLinkByCode(code);
  if (!link) return;
  const day = new Date().toISOString().slice(0, 10);
  if (visitorKey) {
    const key = `${day}:${visitorKey}`;
    const keys = link.clickKeys || [];
    if (keys.includes(key)) return;
    const cutoff = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
    link.clickKeys = [...keys.filter((k) => k.slice(0, 10) >= cutoff), key].slice(-2000);
  }
  link.clicks += 1;
  save();
}

/** Rename a link without changing its address or numbers. */
export function renameShareLink(id: string, name: string, teamId?: string): ShareLink | undefined {
  const d = load();
  const link = d.links.find((l) => l.id === id && !l.removedAt && (!teamId || l.teamId === teamId));
  if (!link) return undefined;
  link.name = String(name || '').trim().slice(0, 120) || link.name;
  save();
  return link;
}

/** Remove a link from the dashboard while keeping its address live. */
export function deleteShareLink(id: string, teamId?: string): boolean {
  const d = load();
  const link = d.links.find((l) => l.id === id && !l.removedAt && (!teamId || l.teamId === teamId));
  if (!link) return false;
  link.removedAt = now();
  save();
  return true;
}

/* ---------------- revenue / deals ---------------- */

export function listMeetings(teamId?: string): Meeting[] {
  let meetings = load().meetings;
  if (teamId) meetings = meetings.filter((m) => m.teamId === teamId);
  return [...meetings].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
}

export function getMeeting(id: string, teamId?: string): Meeting | undefined {
  const meeting = load().meetings.find((m) => m.id === id);
  if (!meeting) return undefined;
  if (teamId && meeting.teamId !== teamId) return undefined;
  return meeting;
}

export function createMeeting(
  input: Omit<Meeting, 'id' | 'teamId' | 'status' | 'createdAt' | 'updatedAt'> & { teamId?: string }
): Meeting {
  const d = load();
  const nowIso = now();
  const meeting: Meeting = {
    id: randomUUID().slice(0, 8),
    teamId: input.teamId || DEFAULT_TEAM_ID,
    flowId: input.flowId,
    platform: input.platform,
    meetingUrl: input.meetingUrl,
    scheduledAt: input.scheduledAt,
    durationMinutes: Math.max(1, Math.min(120, Number(input.durationMinutes) || 30)),
    displayName: String(input.displayName || 'Remona').slice(0, 80),
    ...(input.note ? { note: String(input.note).slice(0, 1000) } : {}),
    ...(input.chatMessage ? { chatMessage: String(input.chatMessage).slice(0, 1000) } : {}),
    ...(input.speakText ? { speakText: String(input.speakText).slice(0, 1000) } : {}),
    ...(input.shareScreen ? { shareScreen: true } : {}),
    ...(input.transcribe ? { transcribe: true } : {}),
    ...(input.consent ? { consent: input.consent } : {}),
    ...(input.transcript ? { transcript: input.transcript } : {}),
    ...(input.botActions ? { botActions: input.botActions } : {}),
    status: 'scheduled',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  d.meetings.push(meeting);
  save();
  return meeting;
}

export function updateMeeting(id: string, patch: Partial<Meeting>, teamId?: string): Meeting | undefined {
  const meeting = load().meetings.find((m) => m.id === id && (!teamId || m.teamId === teamId));
  if (!meeting) return undefined;
  if (patch.flowId !== undefined) meeting.flowId = String(patch.flowId);
  if (patch.platform !== undefined) meeting.platform = patch.platform;
  if (patch.meetingUrl !== undefined) meeting.meetingUrl = String(patch.meetingUrl);
  if (patch.scheduledAt !== undefined) meeting.scheduledAt = String(patch.scheduledAt);
  if (patch.durationMinutes !== undefined) meeting.durationMinutes = Math.max(1, Math.min(120, Number(patch.durationMinutes) || 30));
  if (patch.displayName !== undefined) meeting.displayName = String(patch.displayName).slice(0, 80);
  if (patch.note !== undefined) meeting.note = String(patch.note).slice(0, 1000);
  if (patch.chatMessage !== undefined) {
    if (patch.chatMessage) meeting.chatMessage = String(patch.chatMessage).slice(0, 1000);
    else delete meeting.chatMessage;
  }
  if (patch.speakText !== undefined) {
    if (patch.speakText) meeting.speakText = String(patch.speakText).slice(0, 1000);
    else delete meeting.speakText;
  }
  if (patch.shareScreen !== undefined) {
    if (patch.shareScreen) meeting.shareScreen = true;
    else delete meeting.shareScreen;
  }
  if (patch.transcribe !== undefined) {
    if (patch.transcribe) meeting.transcribe = true;
    else delete meeting.transcribe;
  }
  if ('transcript' in patch) {
    if (patch.transcript) meeting.transcript = normalizeMeetingTranscript(patch.transcript);
    else delete meeting.transcript;
  }
  if (patch.consent !== undefined) {
    if (patch.consent) meeting.consent = patch.consent;
    else delete meeting.consent;
  }
  if (patch.summary !== undefined) {
    if (patch.summary) meeting.summary = String(patch.summary).slice(0, 4000);
    else delete meeting.summary;
  }
  if (patch.handoff !== undefined) {
    if (patch.handoff) meeting.handoff = patch.handoff;
    else delete meeting.handoff;
  }
  if (patch.handoffDeliveries !== undefined) {
    if (patch.handoffDeliveries) meeting.handoffDeliveries = patch.handoffDeliveries;
    else delete meeting.handoffDeliveries;
  }
  if ('botActions' in patch) {
    if (patch.botActions) meeting.botActions = normalizeMeetingBotActions(patch.botActions);
    else delete meeting.botActions;
  }
  if (patch.status !== undefined) meeting.status = patch.status;
  if ('startedAt' in patch) {
    if (patch.startedAt) meeting.startedAt = patch.startedAt;
    else delete meeting.startedAt;
  }
  if ('joinedAt' in patch) {
    if (patch.joinedAt) meeting.joinedAt = patch.joinedAt;
    else delete meeting.joinedAt;
  }
  if ('endedAt' in patch) {
    if (patch.endedAt) meeting.endedAt = patch.endedAt;
    else delete meeting.endedAt;
  }
  if ('error' in patch) {
    if (patch.error) meeting.error = String(patch.error).slice(0, 500);
    else delete meeting.error;
  }
  if ('detail' in patch) {
    if (patch.detail) meeting.detail = String(patch.detail).slice(0, 500);
    else delete meeting.detail;
  }
  if ('stopRequestedAt' in patch) {
    if (patch.stopRequestedAt) meeting.stopRequestedAt = String(patch.stopRequestedAt);
    else delete meeting.stopRequestedAt;
  }
  meeting.updatedAt = now();
  save();
  return meeting;
}

export function deleteMeeting(id: string, teamId?: string): boolean {
  const d = load();
  const i = d.meetings.findIndex((m) => m.id === id && (!teamId || m.teamId === teamId));
  if (i === -1) return false;
  d.meetings.splice(i, 1);
  save();
  return true;
}

export function listDeals(teamId?: string, opts: { demoId?: string; sessionId?: string; email?: string } = {}): Deal[] {
  let deals = load().deals;
  if (teamId) deals = deals.filter((d) => d.teamId === teamId);
  if (opts.demoId) deals = deals.filter((d) => d.demoId === opts.demoId);
  if (opts.sessionId) deals = deals.filter((d) => d.sessionId === opts.sessionId);
  if (opts.email) deals = deals.filter((d) => (d.email || '').toLowerCase() === opts.email!.toLowerCase());
  return [...deals].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function getDeal(id: string, teamId?: string): Deal | undefined {
  const deal = load().deals.find((d) => d.id === id);
  if (!deal) return undefined;
  if (teamId && deal.teamId !== teamId) return undefined;
  return deal;
}

export function createDeal(input: Omit<Deal, 'id' | 'teamId' | 'createdAt' | 'updatedAt'> & { teamId?: string }): Deal {
  const d = load();
  const nowIso = now();
  const deal: Deal = {
    id: randomUUID().slice(0, 8),
    teamId: input.teamId || DEFAULT_TEAM_ID,
    ...(input.sessionId ? { sessionId: input.sessionId } : {}),
    ...(input.demoId ? { demoId: input.demoId } : {}),
    ...(input.visitorId ? { visitorId: input.visitorId } : {}),
    ...(input.email ? { email: input.email } : {}),
    ...(input.name ? { name: input.name } : {}),
    ...(input.company ? { company: input.company } : {}),
    amount: Math.max(0, Number(input.amount) || 0),
    currency: String(input.currency || 'USD').toUpperCase().slice(0, 8),
    stage: input.stage === 'won' ? 'won' : input.stage === 'lost' ? 'lost' : 'open',
    ...(input.source ? { source: input.source } : {}),
    ...(input.page ? { page: input.page } : {}),
    ...(input.linkCode ? { linkCode: input.linkCode } : {}),
    ...(input.note ? { note: String(input.note).slice(0, 2000) } : {}),
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  d.deals.push(deal);
  save();
  return deal;
}

export function updateDeal(
  id: string,
  patch: Partial<Pick<Deal, 'amount' | 'currency' | 'stage' | 'note' | 'email' | 'name' | 'company'>>,
  teamId?: string
): Deal | undefined {
  const deal = load().deals.find((d) => d.id === id && (!teamId || d.teamId === teamId));
  if (!deal) return undefined;
  if (patch.amount !== undefined) deal.amount = Math.max(0, Number(patch.amount) || 0);
  if (patch.currency !== undefined) deal.currency = String(patch.currency || 'USD').toUpperCase().slice(0, 8);
  if (patch.stage !== undefined) deal.stage = patch.stage === 'won' ? 'won' : patch.stage === 'lost' ? 'lost' : 'open';
  if (patch.note !== undefined) deal.note = String(patch.note).slice(0, 2000);
  if (patch.email !== undefined) deal.email = String(patch.email).trim();
  if (patch.name !== undefined) deal.name = String(patch.name).trim();
  if (patch.company !== undefined) deal.company = String(patch.company).trim();
  deal.updatedAt = now();
  save();
  return deal;
}

export function deleteDeal(id: string, teamId?: string): boolean {
  const d = load();
  const i = d.deals.findIndex((x) => x.id === id && (!teamId || x.teamId === teamId));
  if (i === -1) return false;
  d.deals.splice(i, 1);
  save();
  return true;
}

/* ---------------- misc ---------------- */

export function baseUrl(): string {
  return (config.publicUrl || `http://localhost:${config.port}`).replace(/\/$/, '');
}

export function demoLink(flow: Flow): string {
  return `${baseUrl()}/d/${encodeURIComponent(flow.slug || flow.token)}`;
}

export function embedSnippet(flow: Flow): string {
  return `<script src="${baseUrl()}/embed.js" data-demo="${flow.slug || flow.token}" data-label="Talk to ${flow.presenter || 'the demo agent'}" async></script>`;
}

/* ---------------- voice profiles ---------------- */

export function listVoiceProfiles(teamId?: string): VoiceProfile[] {
  return [...load().voiceProfiles]
    .filter((v) => !teamId || v.teamId === teamId)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function getVoiceProfile(id: string | undefined | null, teamId?: string): VoiceProfile | undefined {
  if (!id) return undefined;
  const profile = load().voiceProfiles.find((v) => v.id === id);
  if (!profile) return undefined;
  if (teamId && profile.teamId !== teamId) return undefined;
  return profile;
}

export function createVoiceProfile(input: {
  name: string;
  engine: VoiceProfile['engine'];
  language: string;
  voice?: string;
  referenceAudio?: string;
  referenceText?: string;
  rvcModel?: string;
  rvcIndex?: string;
  baseVoice?: string;
  rvcPitch?: number;
  sampleDurationSeconds?: number;
  sampleQuality?: VoiceProfile['sampleQuality'];
  description?: string;
  consent?: VoiceProfile['consent'];
  teamId?: string;
}): VoiceProfile {
  const d = load();
  const nowIso = now();
  const profile: VoiceProfile = {
    id: randomUUID(),
    teamId: input.teamId || DEFAULT_TEAM_ID,
    name: String(input.name || 'Voice').slice(0, 80),
    engine: input.engine,
    language: String(input.language || 'en').slice(0, 12),
    ...(input.voice ? { voice: String(input.voice).slice(0, 60) } : {}),
    ...(input.referenceAudio ? { referenceAudio: input.referenceAudio } : {}),
    ...(input.referenceText ? { referenceText: String(input.referenceText).slice(0, 2000) } : {}),
    ...(input.rvcModel ? { rvcModel: String(input.rvcModel) } : {}),
    ...(input.rvcIndex ? { rvcIndex: String(input.rvcIndex) } : {}),
    ...(input.baseVoice ? { baseVoice: String(input.baseVoice).slice(0, 60) } : {}),
    ...(input.rvcPitch !== undefined ? { rvcPitch: Math.max(-24, Math.min(24, Number(input.rvcPitch) || 0)) } : {}),
    ...(input.sampleDurationSeconds !== undefined && Number.isFinite(Number(input.sampleDurationSeconds)) && Number(input.sampleDurationSeconds) > 0
      ? { sampleDurationSeconds: Math.round(Number(input.sampleDurationSeconds) * 10) / 10 }
      : {}),
    ...(input.sampleQuality ? { sampleQuality: input.sampleQuality } : {}),
    ...(input.description ? { description: String(input.description).slice(0, 400) } : {}),
    ...(input.consent ? { consent: input.consent } : {}),
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  d.voiceProfiles.push(profile);
  save();
  return profile;
}

export function updateVoiceProfile(
  id: string,
  patch: Partial<
    Pick<
      VoiceProfile,
      'name' | 'engine' | 'language' | 'voice' | 'referenceAudio' | 'referenceText' | 'rvcModel' | 'rvcIndex' | 'baseVoice' | 'rvcPitch' | 'sampleDurationSeconds' | 'sampleQuality' | 'description'
    >
  >,
  teamId?: string
): VoiceProfile | undefined {
  const profile = load().voiceProfiles.find((v) => v.id === id);
  if (!profile) return undefined;
  if (teamId && profile.teamId !== teamId) return undefined;
  for (const key of ['name', 'language', 'voice', 'referenceAudio', 'referenceText', 'rvcModel', 'rvcIndex', 'baseVoice', 'description'] as const) {
    if (patch[key] !== undefined) {
      const value = String(patch[key] ?? '');
      if (value) (profile as any)[key] = value;
      else delete (profile as any)[key];
    }
  }
  if (patch.rvcPitch !== undefined) profile.rvcPitch = Math.max(-24, Math.min(24, Number(patch.rvcPitch) || 0));
  if (patch.sampleDurationSeconds !== undefined) {
    const seconds = Number(patch.sampleDurationSeconds);
    if (Number.isFinite(seconds) && seconds > 0) profile.sampleDurationSeconds = Math.round(seconds * 10) / 10;
    else delete profile.sampleDurationSeconds;
  }
  if (patch.sampleQuality !== undefined) {
    if (['short', 'ideal', 'long'].includes(String(patch.sampleQuality))) profile.sampleQuality = patch.sampleQuality;
    else delete profile.sampleQuality;
  }
  if (patch.engine && ['kokoro', 'piper', 'zipvoice', 'rvc'].includes(patch.engine)) profile.engine = patch.engine;
  profile.updatedAt = now();
  save();
  return profile;
}

export function revokeVoiceConsent(id: string, by?: string, teamId?: string): VoiceProfile | undefined {
  const profile = load().voiceProfiles.find((v) => v.id === id && (!teamId || v.teamId === teamId));
  if (!profile) return undefined;
  profile.consent = {
    confirmed: false,
    statement: profile.consent?.statement || 'Consent revoked.',
    ...(profile.consent?.confirmedBy ? { confirmedBy: profile.consent.confirmedBy } : {}),
    ...(profile.consent?.confirmedAt ? { confirmedAt: profile.consent.confirmedAt } : {}),
    revokedAt: now(),
    ...(by ? { revokedBy: String(by) } : {}),
  };
  profile.updatedAt = now();
  save();
  return profile;
}

export function deleteVoiceProfile(id: string, teamId?: string): boolean {
  const d = load();
  const idx = d.voiceProfiles.findIndex((v) => v.id === id && (!teamId || v.teamId === teamId));
  if (idx === -1) return false;
  d.voiceProfiles.splice(idx, 1);
  for (const flow of d.flows) {
    if (flow.voiceProfileId === id) delete flow.voiceProfileId;
  }
  for (const team of d.teams) {
    for (const voice of team.brandVoices || []) {
      if (voice.voiceProfileId === id) delete voice.voiceProfileId;
      if (voice.variants.some((variant) => variant.voiceProfileId === id)) {
        voice.variants = voice.variants.filter((variant) => variant.voiceProfileId !== id);
        voice.updatedAt = now();
      }
    }
  }
  save();
  return true;
}

/* ---------------- brand voice presets ---------------- */

export function listBrandVoices(teamId: string): BrandVoice[] {
  const team = load().teams.find((t) => t.id === teamId);
  return [...(team?.brandVoices || [])].sort((a, b) => a.name.localeCompare(b.name));
}

export function getBrandVoice(teamId: string, id: string): BrandVoice | undefined {
  const team = load().teams.find((t) => t.id === teamId);
  return (team?.brandVoices || []).find((voice) => voice.id === id);
}

export function createBrandVoice(
  teamId: string,
  input: {
    name: string;
    description?: string;
    language: string;
    voiceProfileId?: string;
    tone?: string;
    sampleText?: string;
    pronunciations?: unknown;
    variants?: unknown;
  }
): BrandVoice | undefined {
  const team = load().teams.find((t) => t.id === teamId);
  if (!team) return undefined;
  const nowIso = now();
  const voice: BrandVoice = {
    id: randomUUID().slice(0, 8),
    teamId,
    name: String(input.name || 'Brand voice').trim().slice(0, 80) || 'Brand voice',
    language: supportedLanguage(input.language) || 'en',
    ...(input.voiceProfileId ? { voiceProfileId: String(input.voiceProfileId).slice(0, 120) } : {}),
    ...(input.description ? { description: String(input.description).trim().slice(0, 400) } : {}),
    ...(input.tone ? { tone: String(input.tone).trim().slice(0, 160) } : {}),
    ...(input.sampleText ? { sampleText: String(input.sampleText).trim().slice(0, 600) } : {}),
    pronunciations: normalizePronunciations(input.pronunciations || []),
    variants: normalizeVariants(input.variants || []),
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  team.brandVoices = [...(team.brandVoices || []), voice].slice(-50);
  save();
  return voice;
}

export function updateBrandVoice(
  teamId: string,
  id: string,
  patch: {
    name?: string;
    description?: string;
    language?: string;
    voiceProfileId?: string | null;
    tone?: string;
    sampleText?: string;
    pronunciations?: unknown;
    variants?: unknown;
  }
): BrandVoice | undefined {
  const team = load().teams.find((t) => t.id === teamId);
  const voice = team?.brandVoices?.find((item) => item.id === id);
  if (!team || !voice) return undefined;
  if (patch.name !== undefined) voice.name = String(patch.name || '').trim().slice(0, 80) || voice.name;
  if (patch.description !== undefined) {
    const value = String(patch.description || '').trim().slice(0, 400);
    if (value) voice.description = value;
    else delete voice.description;
  }
  if (patch.language !== undefined) {
    const language = supportedLanguage(patch.language);
    if (language) voice.language = language;
  }
  if (patch.voiceProfileId !== undefined) {
    const value = String(patch.voiceProfileId || '').trim().slice(0, 120);
    if (value) voice.voiceProfileId = value;
    else delete voice.voiceProfileId;
  }
  if (patch.tone !== undefined) {
    const value = String(patch.tone || '').trim().slice(0, 160);
    if (value) voice.tone = value;
    else delete voice.tone;
  }
  if (patch.sampleText !== undefined) {
    const value = String(patch.sampleText || '').trim().slice(0, 600);
    if (value) voice.sampleText = value;
    else delete voice.sampleText;
  }
  if (patch.pronunciations !== undefined) voice.pronunciations = normalizePronunciations(patch.pronunciations);
  if (patch.variants !== undefined) voice.variants = normalizeVariants(patch.variants);
  voice.updatedAt = now();
  save();
  return voice;
}

export function deleteBrandVoice(teamId: string, id: string): boolean {
  const team = load().teams.find((t) => t.id === teamId);
  if (!team?.brandVoices) return false;
  const index = team.brandVoices.findIndex((item) => item.id === id);
  if (index === -1) return false;
  team.brandVoices.splice(index, 1);
  if (!team.brandVoices.length) delete team.brandVoices;
  save();
  return true;
}

/* ---------------- users, teams, auth ---------------- */

export function createTeam(name: string, plan = 'free'): Team {
  const d = load();
  const team: Team = {
    id: randomUUID(),
    name: String(name || 'Workspace').trim().slice(0, 120) || 'Workspace',
    plan: planOf(plan).id,
    createdAt: now(),
  };
  d.teams.push(team);
  save();
  return team;
}

export function authRequired(): boolean {
  return load().users.length > 0 || config.authRequired;
}

export function listTeams(): Team[] {
  return load().teams;
}

export function getTeam(id?: string): Team | undefined {
  const d = load();
  return (id && d.teams.find((t) => t.id === id)) || d.teams[0];
}

export function getTeamForUser(userId: string, teamId?: string): Team | undefined {
  const user = getUser(userId);
  if (!user) return undefined;
  if (teamId && getMembership(userId, teamId)) return getTeam(teamId);
  return getTeam(user.teamId);
}

export function getMembership(userId: string, teamId: string): TeamMembership | undefined {
  const user = getUser(userId);
  if (!user) return undefined;
  return (user.memberships || []).find((m) => m.teamId === teamId);
}

export function listUserWorkspaces(userId: string): Array<{ team: Team; role: UserRole }> {
  const user = getUser(userId);
  if (!user) return [];
  return (user.memberships || []).flatMap((m) => {
    const team = getTeam(m.teamId);
    return team ? [{ team, role: m.role }] : [];
  });
}

export function addUserToTeam(userId: string, teamId: string, role: UserRole = 'member'): User | undefined {
  const user = getUser(userId);
  const team = getTeam(teamId);
  if (!user || !team) return undefined;
  user.memberships = user.memberships || [];
  const existing = user.memberships.find((m) => m.teamId === team.id);
  if (existing) existing.role = role;
  else user.memberships.push({ teamId: team.id, role, joinedAt: now() });
  save();
  return user;
}

export function setMembershipRole(userId: string, teamId: string, role: UserRole): User | undefined {
  const user = getUser(userId);
  if (!user) return undefined;
  const membership = (user.memberships || []).find((m) => m.teamId === teamId);
  if (!membership) return undefined;
  membership.role = role;
  if (user.teamId === teamId) user.role = role;
  save();
  return user;
}

export function removeUserFromTeam(userId: string, teamId: string): 'removed' | 'deleted' | undefined {
  const user = getUser(userId);
  if (!user) return undefined;
  const memberships = user.memberships || [];
  if (!memberships.some((m) => m.teamId === teamId)) return undefined;
  user.memberships = memberships.filter((m) => m.teamId !== teamId);
  if (user.memberships.length === 0) {
    deleteUser(userId);
    return 'deleted';
  }
  if (user.teamId === teamId) {
    const next = user.memberships[0];
    user.teamId = next.teamId;
    user.role = next.role;
  }
  save();
  return 'removed';
}

export function updateTeam(id: string, patch: Partial<Team>): Team | undefined {
  const team = load().teams.find((t) => t.id === id);
  if (!team) return undefined;
  if (patch.name !== undefined) team.name = String(patch.name).slice(0, 120);
  if (patch.plan !== undefined) team.plan = planOf(patch.plan).id;
  if (patch.billingEmail !== undefined) team.billingEmail = String(patch.billingEmail);
  if (patch.stripeCustomerId !== undefined) team.stripeCustomerId = String(patch.stripeCustomerId);
  if (patch.stripeSubscriptionId !== undefined) team.stripeSubscriptionId = String(patch.stripeSubscriptionId);
  if (patch.subscriptionStatus !== undefined) team.subscriptionStatus = String(patch.subscriptionStatus);
  if (patch.currentPeriodEnd !== undefined) team.currentPeriodEnd = String(patch.currentPeriodEnd);
  if (patch.metering !== undefined) {
    if (patch.metering) team.metering = { ...patch.metering };
    else delete team.metering;
  }
  if (patch.tokenMetering !== undefined) {
    if (patch.tokenMetering) team.tokenMetering = { ...patch.tokenMetering };
    else delete team.tokenMetering;
  }
  if (patch.seatMetering !== undefined) {
    if (patch.seatMetering) team.seatMetering = { ...patch.seatMetering };
    else delete team.seatMetering;
  }
  if (patch.portalSlug !== undefined) {
    if (patch.portalSlug) team.portalSlug = String(patch.portalSlug);
    else delete team.portalSlug;
  }
  if (patch.branding !== undefined) {
    const branding = normalizeTeamBranding(patch.branding);
    if (branding) team.branding = branding;
    else delete team.branding;
  }
  if (patch.leadRouting !== undefined) {
    const leadRouting = normalizeLeadRouting(patch.leadRouting);
    if (leadRouting) team.leadRouting = leadRouting;
    else delete team.leadRouting;
  }
  if (patch.customDomains !== undefined) {
    const customDomains = normalizeCustomDomains(patch.customDomains);
    if (customDomains) team.customDomains = customDomains;
    else delete team.customDomains;
  }
  if (patch.reporting !== undefined) {
    const reporting = normalizeReporting(patch.reporting, team.reporting);
    if (reporting) team.reporting = reporting;
    else delete team.reporting;
  }
  if (patch.brandVoices !== undefined) {
    const brandVoices = normalizeBrandVoices(patch.brandVoices);
    if (brandVoices) team.brandVoices = brandVoices;
    else delete team.brandVoices;
  }
  if (patch.handoff !== undefined) {
    const handoff = normalizeHandoffSettings(patch.handoff, team.handoff);
    if (handoff) team.handoff = handoff;
    else delete team.handoff;
  }
  if (patch.crmWebhook !== undefined) {
    const crmWebhook = normalizeCrmWebhook(patch.crmWebhook, team.crmWebhook);
    if (crmWebhook) team.crmWebhook = crmWebhook;
    else delete team.crmWebhook;
  }
  if (patch.marketplaceAuthor !== undefined) {
    const author = normalizeMarketplaceAuthor(patch.marketplaceAuthor, team.marketplaceAuthor);
    if (author) team.marketplaceAuthor = author;
    else delete team.marketplaceAuthor;
  }
  if (patch.privacy !== undefined) {
    const privacy = normalizeTeamPrivacy({ ...(team.privacy || {}), ...(patch.privacy || {}) });
    if (privacy) team.privacy = privacy;
    else delete team.privacy;
  }
  if (patch.dataRetentionDays !== undefined) {
    if ((patch.dataRetentionDays as any) === null) delete team.dataRetentionDays;
    else {
      const days = Number(patch.dataRetentionDays);
      if (Number.isFinite(days)) team.dataRetentionDays = Math.max(0, Math.min(3650, Math.round(days)));
      else delete team.dataRetentionDays;
    }
  }
  save();
  return team;
}

export function listUsers(): User[] {
  return load().users;
}

export function listTeamUsers(teamId: string, opts: { includeInactive?: boolean } = {}): User[] {
  return load()
    .users.filter((u) => (u.memberships || []).some((m) => m.teamId === teamId))
    .filter((u) => opts.includeInactive || u.active !== false)
    .map((u) => {
      const membership = (u.memberships || []).find((m) => m.teamId === teamId);
      return { ...u, teamId, role: membership?.role || u.role };
    });
}

export function getUser(id: string): User | undefined {
  return load().users.find((u) => u.id === id);
}

export function findUserByEmail(email: string): User | undefined {
  const needle = String(email || '').trim().toLowerCase();
  return load().users.find((u) => u.email === needle);
}

export function createUser(input: {
  email: string;
  name?: string;
  passwordHash: string;
  role?: UserRole;
  teamId?: string;
}): User {
  const d = load();
  const email = String(input.email || '').trim().toLowerCase();
  if (!email.includes('@')) throw new Error('Valid email is required');
  if (d.users.some((u) => u.email === email)) throw new Error('A user with that email already exists');
  const team = getTeam(input.teamId);
  if (!team) throw new Error('Team not found');
  const user: User = {
    id: randomUUID(),
    email,
    name: String(input.name || email.split('@')[0]),
    role: normalizeRole(input.role, 'member'),
    teamId: team.id,
    memberships: [{ teamId: team.id, role: normalizeRole(input.role, 'member'), joinedAt: now() }],
    passwordHash: input.passwordHash,
    createdAt: now(),
  };
  d.users.push(user);
  save();
  return user;
}

export function updateUser(
  id: string,
  patch: { name?: string; role?: UserRole; passwordHash?: string; active?: boolean }
): User | undefined {
  const user = load().users.find((u) => u.id === id);
  if (!user) return undefined;
  if (patch.name !== undefined) user.name = String(patch.name).slice(0, 120);
  if (patch.role) {
    const role = normalizeRole(patch.role, user.role);
    user.role = role;
    const primary = (user.memberships || []).find((m) => m.teamId === user.teamId);
    if (primary) primary.role = role;
  }
  if (patch.active !== undefined) {
    if (patch.active) delete user.active;
    else user.active = false;
  }
  if (patch.passwordHash) user.passwordHash = patch.passwordHash;
  save();
  return user;
}

export function deleteUser(id: string): boolean {
  const d = load();
  const idx = d.users.findIndex((u) => u.id === id);
  if (idx === -1) return false;
  d.users.splice(idx, 1);
  d.authSessions = d.authSessions.filter((s) => s.userId !== id);
  save();
  return true;
}

export function touchUserLogin(id: string) {
  const user = load().users.find((u) => u.id === id);
  if (!user) return;
  user.lastLoginAt = now();
  save();
}

export function createAuthSession(userId: string, ttlDays = 30, activeTeamId?: string): AuthSession {
  const d = load();
  const nowDate = new Date();
  const user = getUser(userId);
  const team = activeTeamId && getMembership(userId, activeTeamId) ? activeTeamId : user?.teamId;
  const session: AuthSession = {
    token: randomBytes(32).toString('hex'),
    userId,
    ...(team ? { activeTeamId: team } : {}),
    createdAt: nowDate.toISOString(),
    expiresAt: new Date(nowDate.getTime() + ttlDays * 86_400_000).toISOString(),
  };
  d.authSessions.push(session);
  d.authSessions = d.authSessions.filter((s) => new Date(s.expiresAt).getTime() > Date.now());
  save();
  return session;
}

export function getAuthSession(token: string): AuthSession | undefined {
  const d = load();
  if (!token) return undefined;
  const session = d.authSessions.find((s) => s.token === token);
  if (!session) return undefined;
  if (new Date(session.expiresAt).getTime() <= Date.now()) {
    d.authSessions = d.authSessions.filter((s) => s.token !== token);
    save();
    return undefined;
  }
  return session;
}

export function deleteAuthSession(token: string) {
  const d = load();
  const before = d.authSessions.length;
  d.authSessions = d.authSessions.filter((s) => s.token !== token);
  if (d.authSessions.length !== before) save();
}
export function setAuthSessionTeam(token: string, teamId: string): AuthSession | undefined {
  const session = getAuthSession(token);
  if (!session) return undefined;
  if (!getMembership(session.userId, teamId)) return undefined;
  session.activeTeamId = teamId;
  save();
  return session;
}

/* ---------------- password reset tokens ---------------- */

export function createPasswordReset(userId: string, ttlMinutes = 30): PasswordResetToken {
  const d = load();
  if (!d.users.some((u) => u.id === userId)) throw new Error('User not found');
  const nowDate = new Date();
  // Only the newest reset link per user stays valid.
  d.passwordResets = d.passwordResets.filter((r) => r.userId !== userId || Boolean(r.usedAt));
  const reset: PasswordResetToken = {
    token: randomBytes(24).toString('hex'),
    userId,
    createdAt: nowDate.toISOString(),
    expiresAt: new Date(nowDate.getTime() + Math.max(5, ttlMinutes) * 60_000).toISOString(),
  };
  d.passwordResets.push(reset);
  // Keep the collection bounded.
  if (d.passwordResets.length > 2000) d.passwordResets = d.passwordResets.slice(-2000);
  save();
  return reset;
}

export function findPasswordReset(token: string): PasswordResetToken | undefined {
  if (!token) return undefined;
  return load().passwordResets.find((r) => r.token === token);
}

export function consumePasswordReset(token: string, passwordHash: string): User | undefined {
  const d = load();
  const reset = d.passwordResets.find((r) => r.token === token);
  if (!reset || reset.usedAt || new Date(reset.expiresAt).getTime() <= Date.now()) return undefined;
  const user = d.users.find((u) => u.id === reset.userId);
  if (!user) return undefined;
  reset.usedAt = now();
  user.passwordHash = passwordHash;
  d.authSessions = d.authSessions.filter((s) => s.userId !== user.id);
  // Invalidate other outstanding resets for this user.
  for (const other of d.passwordResets) {
    if (other.userId === user.id && !other.usedAt) other.usedAt = now();
  }
  save();
  return user;
}

export function deletePasswordResetsForUser(userId: string) {
  const d = load();
  const before = d.passwordResets.length;
  d.passwordResets = d.passwordResets.filter((r) => r.userId !== userId);
  if (d.passwordResets.length !== before) save();
}

export function deleteOtherAuthSessions(userId: string, keepToken?: string) {
  const d = load();
  const before = d.authSessions.length;
  d.authSessions = d.authSessions.filter((s) => s.userId !== userId || (keepToken && s.token === keepToken));
  if (d.authSessions.length !== before) save();
}

/* ---------------- monitoring, retention & privacy ---------------- */

export function recordError(input: { method?: string; url?: string; status?: number; message: string; stack?: string; requestId?: string; durationMs?: number }): ErrorEvent {
  const d = load();
  const event: ErrorEvent = {
    id: randomUUID().slice(0, 8),
    at: now(),
    method: String(input.method || '').slice(0, 10),
    url: String(input.url || '').slice(0, 300),
    status: Number(input.status) || 500,
    message: String(input.message || 'Unknown error').slice(0, 1000),
    ...(input.stack ? { stack: String(input.stack).slice(0, 3000) } : {}),
    ...(input.requestId ? { requestId: String(input.requestId).slice(0, 80) } : {}),
    ...(input.durationMs !== undefined ? { durationMs: Math.max(0, Math.round(Number(input.durationMs) || 0)) } : {}),
  };
  d.errors = d.errors || [];
  d.errors.push(event);
  if (d.errors.length > 300) d.errors = d.errors.slice(-300);
  save();
  return event;
}

export function listErrors(limit = 100): ErrorEvent[] {
  return [...(load().errors || [])].sort((a, b) => b.at.localeCompare(a.at)).slice(0, Math.max(1, Math.min(300, limit)));
}

export function clearErrors(): number {
  const d = load();
  const count = (d.errors || []).length;
  d.errors = [];
  if (count) save();
  return count;
}

export function exportSessionsByEmail(email: string, teamId?: string): { sessions: Session[]; findings: Finding[] } {
  const needle = String(email || '').trim().toLowerCase();
  const d = load();
  const sessions = d.sessions.filter(
    (s) =>
      (!teamId || s.teamId === teamId) &&
      ((s.visitor?.email || '').toLowerCase() === needle || (s.lead?.email || '').toLowerCase() === needle)
  );
  const ids = new Set(sessions.map((s) => s.id));
  const findings = d.findings.filter((f) => f.sessionId && ids.has(f.sessionId) && (!teamId || f.teamId === teamId));
  return { sessions, findings };
}

function removeSessionsByIds(ids: Set<string>) {
  const d = load();
  if (!ids.size) return;
  d.sessions = d.sessions.filter((s) => !ids.has(s.id));
  d.findings = d.findings.filter((f) => !f.sessionId || !ids.has(f.sessionId));
  save();
}

export function deleteSessionsByEmail(email: string, teamId?: string): { sessions: number; sessionIds: string[] } {
  const { sessions } = exportSessionsByEmail(email, teamId);
  const ids = new Set(sessions.map((s) => s.id));
  removeSessionsByIds(ids);
  return { sessions: ids.size, sessionIds: [...ids] };
}

/* ---------------- F10: consent vault and redaction helpers ---------------- */

function consentProofHash(input: {
  teamId: string;
  purpose: string;
  subjectEmail?: string;
  subjectName?: string;
  statement: string;
  version: string;
  grantedAt: string;
  ip?: string;
  userAgent?: string;
}): string {
  const canonical = [
    input.teamId,
    input.purpose,
    input.subjectEmail || '',
    input.subjectName || '',
    input.statement,
    input.version,
    input.grantedAt,
    input.ip || '',
    input.userAgent || '',
  ].join('|');
  return createHash('sha256').update(canonical).digest('hex');
}

function validConsent(c: ConsentRecord, purpose?: ConsentPurpose): boolean {
  if (c.status !== 'granted') return false;
  if (purpose && c.purpose !== purpose) return false;
  if (c.expiresAt && new Date(c.expiresAt).getTime() <= Date.now()) return false;
  return true;
}

export function createConsent(input: {
  teamId: string;
  purpose?: ConsentPurpose;
  status?: 'granted' | 'revoked';
  subjectEmail?: string;
  subjectName?: string;
  subjectCompany?: string;
  sessionId?: string;
  demoId?: string;
  statement?: string;
  version?: string;
  method?: ConsentRecord['method'];
  expiresAt?: string;
  ip?: string;
  userAgent?: string;
  note?: string;
}): ConsentRecord {
  const d = load();
  const privacy = effectiveTeamPrivacy(input.teamId);
  const purpose: ConsentPurpose = input.purpose || 'recording';
  const grantedAt = now();
  const statement = String(input.statement || privacy.consentText || DEFAULT_RECORDING_CONSENT_TEXT).slice(0, 2000);
  const version = String(input.version || privacy.consentVersion || DEFAULT_RECORDING_CONSENT_VERSION).slice(0, 40);
  const email = input.subjectEmail ? String(input.subjectEmail).trim().toLowerCase().slice(0, 240) : undefined;
  const record: ConsentRecord = {
    id: randomUUID(),
    teamId: input.teamId,
    token: randomBytes(24).toString('hex'),
    purpose,
    status: input.status === 'revoked' ? 'revoked' : 'granted',
    ...(email ? { subjectEmail: email } : {}),
    ...(input.subjectName ? { subjectName: String(input.subjectName).trim().slice(0, 160) } : {}),
    ...(input.subjectCompany ? { subjectCompany: String(input.subjectCompany).trim().slice(0, 160) } : {}),
    ...(input.sessionId ? { sessionId: String(input.sessionId) } : {}),
    ...(input.demoId ? { demoId: String(input.demoId) } : {}),
    statement,
    version,
    method: input.method || 'api',
    grantedAt,
    ...(input.expiresAt ? { expiresAt: String(input.expiresAt) } : {}),
    ...(input.ip ? { ip: String(input.ip).slice(0, 80) } : {}),
    ...(input.userAgent ? { userAgent: String(input.userAgent).slice(0, 300) } : {}),
    proofHash: consentProofHash({
      teamId: input.teamId,
      purpose,
      subjectEmail: email,
      subjectName: input.subjectName,
      statement,
      version,
      grantedAt,
      ip: input.ip,
      userAgent: input.userAgent,
    }),
    ...(input.note ? { note: String(input.note).slice(0, 1000) } : {}),
  };
  d.consents.push(record);
  if (d.consents.length > 20_000) d.consents = d.consents.slice(-20_000);
  save();
  return record;
}

export function listConsents(
  teamId: string,
  opts: { email?: string; purpose?: string; status?: string; q?: string; limit?: number } = {}
): ConsentRecord[] {
  const email = String(opts.email || '').trim().toLowerCase();
  const purpose = String(opts.purpose || '').trim();
  const status = String(opts.status || '').trim();
  const q = String(opts.q || '').trim().toLowerCase();
  const limit = Math.max(1, Math.min(Number(opts.limit) || 200, 2000));
  return [...load().consents]
    .filter((c) => c.teamId === teamId)
    .filter((c) => !email || (c.subjectEmail || '').includes(email))
    .filter((c) => !purpose || c.purpose === purpose)
    .filter((c) => !status || c.status === status)
    .filter((c) => {
      if (!q) return true;
      return [c.subjectEmail, c.subjectName, c.subjectCompany, c.statement, c.version, c.note, c.token]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    })
    .sort((a, b) => b.grantedAt.localeCompare(a.grantedAt))
    .slice(0, limit);
}

export function getConsent(teamId: string, id: string): ConsentRecord | undefined {
  return load().consents.find((c) => c.teamId === teamId && c.id === id);
}

export function findConsentByToken(token: string): ConsentRecord | undefined {
  if (!token) return undefined;
  return load().consents.find((c) => c.token === token);
}

export function revokeConsent(teamId: string, id: string, revokedBy?: string): ConsentRecord | undefined {
  const d = load();
  const record = d.consents.find((c) => c.teamId === teamId && c.id === id);
  if (!record) return undefined;
  if (record.status !== 'revoked') {
    record.status = 'revoked';
    record.revokedAt = now();
    if (revokedBy) record.revokedBy = String(revokedBy).slice(0, 160);
  }
  save();
  return record;
}

export function consentsForEmail(email: string, teamId?: string): ConsentRecord[] {
  const key = String(email || '').trim().toLowerCase();
  if (!key) return [];
  return load().consents.filter((c) => (!teamId || c.teamId === teamId) && c.subjectEmail === key);
}

export function deleteConsentsByEmail(email: string, teamId?: string): number {
  const key = String(email || '').trim().toLowerCase();
  if (!key) return 0;
  const d = load();
  const before = d.consents.length;
  d.consents = d.consents.filter((c) => !((!teamId || c.teamId === teamId) && c.subjectEmail === key));
  const removed = before - d.consents.length;
  if (removed) save();
  return removed;
}

export function pruneConsentsBefore(cutoffIso: string, teamId?: string): number {
  const cut = new Date(cutoffIso).getTime();
  if (!Number.isFinite(cut)) return 0;
  const d = load();
  const before = d.consents.length;
  d.consents = d.consents.filter((c) => {
    if (teamId && c.teamId !== teamId) return true;
    return new Date(c.grantedAt).getTime() >= cut;
  });
  const removed = before - d.consents.length;
  if (removed) save();
  return removed;
}

/** Whether a session has valid granted consent for a purpose (by session, email, or team-wide link). */
export function sessionHasConsent(sessionId: string, purpose: ConsentPurpose = 'recording'): boolean {
  const session = getSession(sessionId);
  if (!session) return false;
  const email = String(session.visitor?.email || session.lead?.email || '').trim().toLowerCase();
  return load().consents.some(
    (c) =>
      c.teamId === session.teamId &&
      validConsent(c, purpose) &&
      (c.sessionId === sessionId || (email && c.subjectEmail === email))
  );
}

/** Recording is allowed unless the workspace requires explicit visitor consent. */
export function recordingAllowed(sessionId: string, teamId: string): boolean {
  const privacy = effectiveTeamPrivacy(teamId);
  if (!privacy.requireConsentForRecording) return true;
  return sessionHasConsent(sessionId, 'recording');
}

export function consentStats(teamId: string): { total: number; granted: number; revoked: number; recording: number; byPurpose: Record<string, number> } {
  const records = load().consents.filter((c) => c.teamId === teamId);
  const byPurpose: Record<string, number> = {};
  for (const c of records) byPurpose[c.purpose] = (byPurpose[c.purpose] || 0) + 1;
  return {
    total: records.length,
    granted: records.filter((c) => c.status === 'granted').length,
    revoked: records.filter((c) => c.status === 'revoked').length,
    recording: records.filter((c) => c.purpose === 'recording').length,
    byPurpose,
  };
}

/** Apply transcript redaction to an already-ended (or active) session. */
export function redactSessionTranscript(sessionId: string, teamId?: string): { session: Session; total: number; counts: Record<string, number> } | undefined {
  const s = getSession(sessionId, teamId);
  if (!s) return undefined;
  const privacy = effectiveTeamPrivacy(s.teamId);
  const entities = privacy.redactionEntities;
  const counts: Record<string, number> = {};
  let total = 0;
  const run = (value: string): string => {
    const result = redactText(value, entities);
    for (const [key, count] of Object.entries(result.counts)) counts[key] = (counts[key] || 0) + count;
    total += result.total;
    return result.text;
  };
  for (const entry of s.transcript) entry.text = run(entry.text);
  if (s.answers) s.answers = s.answers.map((a) => ({ question: run(a.question), answer: run(a.answer) }));
  if (s.summary) s.summary = run(s.summary);
  if (s.recap) s.recap = { ...s.recap, subject: run(s.recap.subject), body: run(s.recap.body) };
  if (s.followUp) s.followUp = { ...s.followUp, subject: run(s.followUp.subject), body: run(s.followUp.body) };
  s.redaction = {
    at: now(),
    transcripts: true,
    recording: privacy.redactRecordings,
    entities,
    counts,
    total,
    recordingMode: privacy.redactRecordings ? 'capture' : 'none',
  };
  save();
  return { session: s, total, counts };
}

export function redactionStats(teamId: string): { redactedSessions: number; entities: Record<string, number>; lastRedactedAt?: string } {
  const sessions = load().sessions.filter((s) => s.teamId === teamId && s.redaction);
  const entities: Record<string, number> = {};
  let lastRedactedAt: string | undefined;
  for (const s of sessions) {
    for (const [key, count] of Object.entries(s.redaction?.counts || {})) {
      entities[key] = (entities[key] || 0) + count;
    }
    if (s.redaction?.at && (!lastRedactedAt || s.redaction.at > lastRedactedAt)) lastRedactedAt = s.redaction.at;
  }
  return { redactedSessions: sessions.length, entities, ...(lastRedactedAt ? { lastRedactedAt } : {}) };
}

export function pruneSessionsBefore(cutoffIso: string, teamId?: string): { sessions: number; sessionIds: string[] } {
  const cutoff = new Date(cutoffIso).getTime();
  if (!Number.isFinite(cutoff)) return { sessions: 0, sessionIds: [] };
  const d = load();
  const ids = new Set(
    d.sessions
      .filter((s) => (!teamId || s.teamId === teamId) && new Date(s.createdAt).getTime() < cutoff)
      .map((s) => s.id)
  );
  removeSessionsByIds(ids);
  return { sessions: ids.size, sessionIds: [...ids] };
}

/* ---------------- marketplace reviews and collections ---------------- */

export function listMarketplaceReviews(flowId?: string, opts: { includeHidden?: boolean } = {}): MarketplaceReview[] {
  return [...load().marketplaceReviews]
    .filter((review) => (!flowId || review.flowId === flowId) && (opts.includeHidden || !review.hidden))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

export function getMarketplaceReview(id: string): MarketplaceReview | undefined {
  return load().marketplaceReviews.find((review) => review.id === id);
}

export function upsertMarketplaceReview(input: {
  flowId: string;
  teamId?: string;
  authorName: string;
  email?: string;
  rating: number;
  title?: string;
  body?: string;
  verifiedInstall?: boolean;
}): MarketplaceReview | undefined {
  const flow = getFlow(input.flowId);
  if (!flow) return undefined;
  const d = load();
  const email = input.email ? String(input.email).trim().toLowerCase() : '';
  const existing = email ? d.marketplaceReviews.find((review) => review.flowId === input.flowId && review.email === email) : undefined;
  const nowIso = now();
  if (existing) {
    existing.teamId = input.teamId || existing.teamId;
    existing.authorName = String(input.authorName || existing.authorName).slice(0, 120);
    existing.rating = Math.max(1, Math.min(5, Math.round(Number(input.rating) || existing.rating)));
    if (input.title !== undefined) existing.title = String(input.title || '').slice(0, 160);
    if (input.body !== undefined) existing.body = String(input.body || '').slice(0, 4000);
    if (input.verifiedInstall) existing.verifiedInstall = true;
    existing.updatedAt = nowIso;
    save();
    return existing;
  }
  const review: MarketplaceReview = {
    id: randomUUID().slice(0, 12),
    flowId: input.flowId,
    ...(input.teamId ? { teamId: input.teamId } : {}),
    authorName: String(input.authorName || 'Visitor').slice(0, 120),
    ...(email ? { email } : {}),
    rating: Math.max(1, Math.min(5, Math.round(Number(input.rating) || 5))),
    ...(input.title ? { title: String(input.title).slice(0, 160) } : {}),
    ...(input.body ? { body: String(input.body).slice(0, 4000) } : {}),
    ...(input.verifiedInstall ? { verifiedInstall: true } : {}),
    createdAt: nowIso,
  };
  d.marketplaceReviews.push(review);
  if (d.marketplaceReviews.length > 5000) d.marketplaceReviews = d.marketplaceReviews.slice(-5000);
  save();
  return review;
}

export function setMarketplaceReviewHidden(id: string, hidden: boolean): MarketplaceReview | undefined {
  const review = getMarketplaceReview(id);
  if (!review) return undefined;
  if (hidden) review.hidden = true;
  else delete review.hidden;
  review.updatedAt = now();
  save();
  return review;
}

export function deleteMarketplaceReview(id: string): boolean {
  const d = load();
  const idx = d.marketplaceReviews.findIndex((review) => review.id === id);
  if (idx === -1) return false;
  d.marketplaceReviews.splice(idx, 1);
  save();
  return true;
}

export function listMarketplaceCollections(): MarketplaceCollection[] {
  return [...load().marketplaceCollections].sort(
    (a, b) =>
      Number(Boolean(b.featured)) - Number(Boolean(a.featured)) ||
      String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt))
  );
}

export function getMarketplaceCollection(id: string): MarketplaceCollection | undefined {
  return load().marketplaceCollections.find(
    (collection) => collection.id === id || collection.name.toLowerCase() === id.toLowerCase()
  );
}

export function createMarketplaceCollection(input: {
  name: string;
  description?: string;
  templateIds?: string[];
  featured?: boolean;
  createdByTeamId?: string;
}): MarketplaceCollection {
  const d = load();
  const collection: MarketplaceCollection = {
    id: randomUUID().slice(0, 10),
    name: String(input.name || '').trim().slice(0, 120) || 'Collection',
    ...(input.description ? { description: String(input.description).slice(0, 600) } : {}),
    templateIds: [...new Set((input.templateIds || []).map(String).filter(Boolean))].slice(0, 100),
    ...(input.featured ? { featured: true } : {}),
    ...(input.createdByTeamId ? { createdByTeamId: String(input.createdByTeamId) } : {}),
    createdAt: now(),
  };
  d.marketplaceCollections.push(collection);
  save();
  return collection;
}

export function updateMarketplaceCollection(
  id: string,
  patch: Partial<Pick<MarketplaceCollection, 'name' | 'description' | 'templateIds' | 'featured'>>
): MarketplaceCollection | undefined {
  const collection = getMarketplaceCollection(id);
  if (!collection) return undefined;
  if (patch.name !== undefined) collection.name = String(patch.name).trim().slice(0, 120) || collection.name;
  if (patch.description !== undefined) {
    if (patch.description) collection.description = String(patch.description).slice(0, 600);
    else delete collection.description;
  }
  if (patch.templateIds !== undefined) {
    collection.templateIds = [...new Set(patch.templateIds.map(String).filter(Boolean))].slice(0, 100);
  }
  if (patch.featured !== undefined) {
    if (patch.featured) collection.featured = true;
    else delete collection.featured;
  }
  collection.updatedAt = now();
  save();
  return collection;
}

export function deleteMarketplaceCollection(id: string): boolean {
  const d = load();
  const idx = d.marketplaceCollections.findIndex((collection) => collection.id === id);
  if (idx === -1) return false;
  d.marketplaceCollections.splice(idx, 1);
  save();
  return true;
}

/* ---------------- help center docs ---------------- */

function uniqueHelpSlug(base: string, excludeId?: string): string {
  const root = helpSlugify(base) || 'help-doc';
  const existing = new Set(
    load()
      .helpDocs.filter((doc) => doc.id !== excludeId)
      .map((doc) => doc.slug.toLowerCase())
  );
  if (!existing.has(root)) return root;
  for (let i = 2; i < 1000; i += 1) {
    const candidate = `${root}-${i}`;
    if (!existing.has(candidate)) return candidate;
  }
  return `${root}-${randomToken(5)}`;
}

export function listHelpDocs(flowId?: string, teamId?: string, limit = 200): HelpDoc[] {
  return [...load().helpDocs]
    .filter((doc) => (!flowId || doc.flowId === flowId) && (!teamId || doc.teamId === teamId))
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
    .slice(0, Math.max(1, Math.min(500, limit)));
}

export function getHelpDoc(id: string, teamId?: string): HelpDoc | undefined {
  const doc = load().helpDocs.find((item) => item.id === id);
  if (!doc) return undefined;
  if (teamId && doc.teamId !== teamId) return undefined;
  return doc;
}

export function getHelpDocBySlug(slug: string, teamId?: string): HelpDoc | undefined {
  const key = String(slug || '').toLowerCase();
  const doc = load().helpDocs.find((item) => item.slug.toLowerCase() === key);
  if (!doc) return undefined;
  if (teamId && doc.teamId !== teamId) return undefined;
  return doc;
}

export function createHelpDoc(input: Omit<HelpDoc, 'id' | 'slug' | 'viewCount' | 'createdAt' | 'updatedAt'> & { slug?: string }): HelpDoc {
  const d = load();
  const doc: HelpDoc = {
    ...input,
    id: randomUUID().slice(0, 12),
    slug: uniqueHelpSlug(input.slug || input.title || 'help-doc'),
    viewCount: 0,
    createdAt: now(),
    updatedAt: now(),
  };
  d.helpDocs.push(doc);
  if (d.helpDocs.length > 2000) d.helpDocs = d.helpDocs.slice(-2000);
  save();
  return doc;
}

export function updateHelpDoc(
  id: string,
  patch: Partial<Pick<HelpDoc, 'title' | 'kind' | 'summary' | 'sections' | 'steps' | 'faq' | 'language' | 'status' | 'publishedAt' | 'generatedFrom'>>,
  teamId?: string
): HelpDoc | undefined {
  const doc = getHelpDoc(id, teamId);
  if (!doc) return undefined;
  const merged = normalizeHelpDoc({ ...doc, ...patch, updatedAt: now() });
  if (!merged) return undefined;
  merged.slug = doc.slug;
  merged.id = doc.id;
  merged.flowId = doc.flowId;
  merged.teamId = doc.teamId;
  merged.createdAt = doc.createdAt;
  merged.updatedAt = now();
  const d = load();
  const index = d.helpDocs.findIndex((item) => item.id === id);
  if (index === -1) return undefined;
  d.helpDocs[index] = merged;
  save();
  return merged;
}

export function deleteHelpDoc(id: string, teamId?: string): boolean {
  const d = load();
  const index = d.helpDocs.findIndex((doc) => doc.id === id && (!teamId || doc.teamId === teamId));
  if (index === -1) return false;
  d.helpDocs.splice(index, 1);
  save();
  return true;
}

export function incrementHelpDocViews(id: string): HelpDoc | undefined {
  const doc = getHelpDoc(id);
  if (!doc) return undefined;
  doc.viewCount = Math.max(0, Number(doc.viewCount) || 0) + 1;
  doc.updatedAt = doc.updatedAt;
  save();
  return doc;
}

/* ---------------- self-heal snapshots ---------------- */

const SNAPSHOT_FIELDS = [
  'name',
  'product',
  'goal',
  'opening',
  'headline',
  'targetUrl',
  'allowedOrigins',
  'knowledge',
  'screens',
  'steps',
  'branches',
  'links',
  'sandbox',
  'maxMinutes',
  'maxSessionsPerDay',
  'language',
  'goldenQuestions',
] as const;

function snapshotFlowData(flow: Flow): Partial<Flow> {
  const data: Partial<Flow> = {};
  const source = flow as any;
  for (const field of SNAPSHOT_FIELDS) {
    if (source[field] !== undefined) (data as any)[field] = JSON.parse(JSON.stringify(source[field]));
  }
  return data;
}

export function captureFlowSnapshot(
  flow: Flow,
  reason = 'healthy snapshot',
  health?: { score?: number; grade?: string }
): { snapshot: FlowSnapshot; created: boolean } {
  const d = load();
  const data = snapshotFlowData(flow);
  const latest = [...d.flowSnapshots]
    .filter((snapshot) => snapshot.flowId === flow.id)
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0];
  if (latest && JSON.stringify(latest.data) === JSON.stringify(data)) {
    return { snapshot: latest, created: false };
  }
  const snapshot: FlowSnapshot = {
    id: randomUUID().slice(0, 12),
    flowId: flow.id,
    teamId: flow.teamId,
    createdAt: now(),
    reason: String(reason || 'healthy snapshot').slice(0, 200),
    ...(health?.score !== undefined ? { healthScore: health.score } : {}),
    ...(health?.grade ? { healthGrade: health.grade } : {}),
    data,
  };
  d.flowSnapshots.push(snapshot);
  const related = d.flowSnapshots
    .filter((item) => item.flowId === flow.id)
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const keep = new Set(related.slice(0, 3).map((item) => item.id));
  d.flowSnapshots = d.flowSnapshots.filter((item) => item.flowId !== flow.id || keep.has(item.id));
  save();
  return { snapshot, created: true };
}

export function listFlowSnapshots(flowId: string, teamId?: string, limit = 10): FlowSnapshot[] {
  return load()
    .flowSnapshots.filter((snapshot) => snapshot.flowId === flowId && (!teamId || snapshot.teamId === teamId))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    .slice(0, Math.max(1, Math.min(20, limit)));
}

export function getFlowSnapshot(id: string, flowId?: string, teamId?: string): FlowSnapshot | undefined {
  const snapshot = load().flowSnapshots.find((item) => item.id === id);
  if (!snapshot) return undefined;
  if (flowId && snapshot.flowId !== flowId) return undefined;
  if (teamId && snapshot.teamId !== teamId) return undefined;
  return snapshot;
}

export function restoreFlowSnapshot(flowId: string, snapshotId: string, teamId?: string): Flow | undefined {
  const snapshot = getFlowSnapshot(snapshotId, flowId, teamId);
  if (!snapshot) return undefined;
  return updateFlow(flowId, snapshot.data, teamId);
}

/* ---------------- AI buyer panel runs ---------------- */

export function addBuyerPanelRun(run: BuyerPanelRun): BuyerPanelRun {
  const d = load();
  d.buyerPanelRuns.push(run);
  if (d.buyerPanelRuns.length > 2000) d.buyerPanelRuns = d.buyerPanelRuns.slice(-2000);
  save();
  return run;
}

export function getBuyerPanelRun(id: string, flowId?: string): BuyerPanelRun | undefined {
  const run = load().buyerPanelRuns.find((item) => item.id === id);
  if (!run) return undefined;
  if (flowId && run.flowId !== flowId) return undefined;
  return run;
}

export function listBuyerPanelRuns(flowId: string, teamId?: string, limit = 10): BuyerPanelRun[] {
  return load()
    .buyerPanelRuns.filter((run) => run.flowId === flowId && (!teamId || run.teamId === teamId))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    .slice(0, Math.max(1, Math.min(50, limit)));
}

/* ---------------- MCP OAuth 2.0 ---------------- */

export function createOAuthClient(name: string, redirectUris: string[]): OAuthClient {
  const d = load();
  const client: OAuthClient = {
    id: `mcp-client-${randomBytes(12).toString('hex')}`,
    name: String(name || 'MCP client').slice(0, 120),
    redirectUris: redirectUris.map((u) => String(u)).slice(0, 20),
    createdAt: now(),
  };
  d.oauthClients.push(client);
  save();
  return client;
}

export function getOAuthClient(id: string): OAuthClient | undefined {
  return load().oauthClients.find((c) => c.id === id);
}

export function createOAuthCode(input: {
  clientId: string;
  clientName?: string;
  redirectUri: string;
  codeChallenge: string;
  userId?: string;
  teamId: string;
  scope: 'read' | 'write';
}): OAuthCode {
  const d = load();
  const code: OAuthCode = {
    code: randomBytes(32).toString('base64url'),
    clientId: input.clientId,
    ...(input.clientName ? { clientName: input.clientName } : {}),
    redirectUri: input.redirectUri,
    codeChallenge: input.codeChallenge,
    ...(input.userId ? { userId: input.userId } : {}),
    teamId: input.teamId,
    scope: input.scope,
    createdAt: now(),
    expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
  };
  d.oauthCodes.push(code);
  // Keep the short-lived code collection bounded.
  if (d.oauthCodes.length > 500) d.oauthCodes = d.oauthCodes.slice(-500);
  save();
  return code;
}

export function getOAuthCode(code: string): OAuthCode | undefined {
  return load().oauthCodes.find((c) => c.code === code);
}

export function markOAuthCodeUsed(code: string): void {
  const c = load().oauthCodes.find((x) => x.code === code);
  if (!c) return;
  c.usedAt = now();
  save();
}

export function createOAuthToken(input: {
  clientId: string;
  clientName?: string;
  userId?: string;
  teamId: string;
  scope: 'read' | 'write';
  ttlDays?: number;
}): OAuthToken {
  const d = load();
  const nowDate = new Date();
  const ttlDays = input.ttlDays ?? 30;
  const token: OAuthToken = {
    accessToken: `rmoa_${randomBytes(24).toString('base64url')}`,
    refreshToken: `rmor_${randomBytes(24).toString('base64url')}`,
    clientId: input.clientId,
    ...(input.clientName ? { clientName: input.clientName } : {}),
    ...(input.userId ? { userId: input.userId } : {}),
    teamId: input.teamId,
    scope: input.scope,
    createdAt: nowDate.toISOString(),
    expiresAt: new Date(nowDate.getTime() + ttlDays * 86_400_000).toISOString(),
    refreshExpiresAt: new Date(nowDate.getTime() + 90 * 86_400_000).toISOString(),
  };
  d.oauthTokens.push(token);
  // Bound the collection and prune long-expired tokens.
  d.oauthTokens = d.oauthTokens.filter((t) => new Date(t.refreshExpiresAt).getTime() > Date.now());
  if (d.oauthTokens.length > 1000) d.oauthTokens = d.oauthTokens.slice(-1000);
  save();
  return token;
}

export function findOAuthAccessToken(token: string): OAuthToken | undefined {
  if (!token) return undefined;
  const tokenRecord = load().oauthTokens.find((t) => t.accessToken === token && !t.revokedAt);
  if (!tokenRecord) return undefined;
  if (new Date(tokenRecord.expiresAt).getTime() <= Date.now()) return undefined;
  return tokenRecord;
}

export function findOAuthRefreshToken(refreshToken: string): OAuthToken | undefined {
  if (!refreshToken) return undefined;
  const tokenRecord = load().oauthTokens.find((t) => t.refreshToken === refreshToken && !t.revokedAt);
  if (!tokenRecord) return undefined;
  if (new Date(tokenRecord.refreshExpiresAt).getTime() <= Date.now()) return undefined;
  return tokenRecord;
}

export function revokeOAuthRefreshToken(refreshToken: string): boolean {
  const tokenRecord = load().oauthTokens.find((t) => t.refreshToken === refreshToken);
  if (!tokenRecord) return false;
  tokenRecord.revokedAt = now();
  save();
  return true;
}

export function revokeOAuthAccessToken(accessToken: string): boolean {
  const tokenRecord = load().oauthTokens.find((t) => t.accessToken === accessToken);
  if (!tokenRecord) return false;
  tokenRecord.revokedAt = now();
  save();
  return true;
}

export function revokeOAuthTokensForClient(clientId: string, teamId?: string): number {
  const d = load();
  let count = 0;
  for (const token of d.oauthTokens) {
    if (token.clientId !== clientId || token.revokedAt) continue;
    if (teamId && token.teamId !== teamId) continue;
    token.revokedAt = now();
    count += 1;
  }
  if (count) save();
  return count;
}

export function listOAuthTokens(teamId?: string): OAuthToken[] {
  return load()
    .oauthTokens.filter((t) => !t.revokedAt && (!teamId || t.teamId === teamId) && new Date(t.refreshExpiresAt).getTime() > Date.now())
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/* ---------------- team invites & audit ---------------- */

export function createTeamInvite(
  teamId: string,
  opts: { email?: string; role?: UserRole; createdBy?: string; ttlDays?: number } = {}
): TeamInvite {
  const d = load();
  if (!d.teams.some((t) => t.id === teamId)) throw new Error('Team not found');
  const invite: TeamInvite = {
    id: randomUUID(),
    teamId,
    token: randomBytes(24).toString('hex'),
    ...(opts.email ? { email: String(opts.email).trim().toLowerCase() } : {}),
    role: invitableRole(opts.role),
    createdBy: String(opts.createdBy || ''),
    createdAt: now(),
    expiresAt: new Date(Date.now() + (opts.ttlDays ?? 7) * 86_400_000).toISOString(),
  };
  d.invites.push(invite);
  save();
  return invite;
}

export function listTeamInvites(teamId: string): TeamInvite[] {
  return [...load().invites]
    .filter((i) => i.teamId === teamId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 100);
}

export function findTeamInviteByToken(token: string): TeamInvite | undefined {
  if (!token) return undefined;
  return load().invites.find((i) => i.token === token);
}

export function markTeamInviteUsed(token: string, userId: string): TeamInvite | undefined {
  const invite = load().invites.find((i) => i.token === token);
  if (!invite) return undefined;
  invite.usedAt = now();
  invite.usedBy = userId;
  save();
  return invite;
}

export function deleteTeamInvite(id: string, teamId: string): boolean {
  const d = load();
  const idx = d.invites.findIndex((i) => i.id === id && i.teamId === teamId);
  if (idx === -1) return false;
  d.invites.splice(idx, 1);
  save();
  return true;
}

export function addAudit(teamId: string, userId: string | undefined, action: string, detail?: string) {
  const d = load();
  d.auditLog.push({
    id: randomUUID(),
    teamId,
    ...(userId ? { userId } : {}),
    action: String(action).slice(0, 80),
    ...(detail ? { detail: String(detail).slice(0, 600) } : {}),
    at: now(),
  });
  if (d.auditLog.length > 2000) d.auditLog = d.auditLog.slice(-2000);
  save();
}

export function listAudit(teamId: string, limit = 100): AuditEvent[] {
  return [...load().auditLog]
    .filter((e) => e.teamId === teamId)
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, Math.max(1, Math.min(500, limit)));
}

/** Export audit events with optional date/action filters (newest first). */
export function exportAudit(
  teamId: string,
  opts: { from?: string; to?: string; action?: string } = {}
): AuditEvent[] {
  const from = opts.from ? new Date(opts.from).getTime() : NaN;
  const to = opts.to ? new Date(opts.to).getTime() : NaN;
  const action = String(opts.action || '').trim().toLowerCase();
  return [...load().auditLog]
    .filter((e) => e.teamId === teamId)
    .filter((e) => {
      const at = new Date(e.at).getTime();
      if (Number.isFinite(from) && at < from) return false;
      if (Number.isFinite(to) && at > to) return false;
      if (action && !e.action.toLowerCase().includes(action)) return false;
      return true;
    })
    .sort((a, b) => b.at.localeCompare(a.at));
}

/* ---------------- plan usage ---------------- */

function usagePeriodStart(): string {
  const start = new Date();
  start.setUTCDate(1);
  start.setUTCHours(0, 0, 0, 0);
  return start.toISOString();
}

/** Add one LLM call's token usage to the workspace's current monthly ledger. */
export function recordTokenUsage(
  teamId: string,
  input: { promptTokens: number; completionTokens: number; totalTokens?: number; estimated?: boolean; source?: string }
): Team | undefined {
  const d = load();
  const team = d.teams.find((t) => t.id === teamId);
  if (!team) return undefined;
  const periodStart = usagePeriodStart();
  if (!team.tokenUsage || team.tokenUsage.periodStart !== periodStart) {
    team.tokenUsage = {
      periodStart,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      requests: 0,
      estimatedRequests: 0,
      bySource: {},
      updatedAt: now(),
    };
  }
  const promptTokens = Math.max(0, Math.round(Number(input.promptTokens) || 0));
  const completionTokens = Math.max(0, Math.round(Number(input.completionTokens) || 0));
  const totalTokens = Math.max(0, Math.round(Number(input.totalTokens) || promptTokens + completionTokens));
  const tu = team.tokenUsage;
  tu.promptTokens += promptTokens;
  tu.completionTokens += completionTokens;
  tu.totalTokens += totalTokens;
  tu.requests += 1;
  if (input.estimated) tu.estimatedRequests += 1;
  const source = String(input.source || 'llm').slice(0, 60);
  const row = (tu.bySource[source] ||= { promptTokens: 0, completionTokens: 0, totalTokens: 0, requests: 0 });
  row.promptTokens += promptTokens;
  row.completionTokens += completionTokens;
  row.totalTokens += totalTokens;
  row.requests += 1;
  tu.updatedAt = now();
  save();
  return team;
}

export function teamUsage(teamId?: string) {
  const team = getTeam(teamId);
  if (!team) throw new Error('Team not found');
  const plan = planOf(team.plan);
  const start = new Date();
  start.setUTCDate(1);
  start.setUTCHours(0, 0, 0, 0);
  const sessions = load().sessions.filter(
    (s) => s.teamId === team.id && !s.team && new Date(s.startedAt || s.createdAt).getTime() >= start.getTime()
  );
  const seconds = sessions.reduce((sum, s) => sum + (s.durationSeconds || 0), 0);
  const minutes = Math.round((seconds / 60) * 10) / 10;
  const seats = listTeamUsers(team.id).length;
  const tokenUsage =
    team.tokenUsage && team.tokenUsage.periodStart === start.toISOString()
      ? team.tokenUsage
      : {
          periodStart: start.toISOString(),
          promptTokens: 0,
          completionTokens: 0,
          totalTokens: 0,
          requests: 0,
          estimatedRequests: 0,
          bySource: {},
          updatedAt: start.toISOString(),
        };
  return {
    team,
    plan,
    periodStart: start.toISOString(),
    usage: {
      sessions: sessions.length,
      minutes,
      emails: sessions.filter((s) => Boolean(s.visitor?.email || s.lead?.email)).length,
      ready: sessions.filter((s) => Boolean(s.ready)).length,
      seats,
      monthlyMinutesLimit: plan.monthlyMinutes,
      remainingMinutes: Math.max(0, Math.round((plan.monthlyMinutes - minutes) * 10) / 10),
      seatLimit: plan.seatLimit,
      overMinutes: minutes >= plan.monthlyMinutes,
      tokens: {
        prompt: tokenUsage.promptTokens,
        completion: tokenUsage.completionTokens,
        total: tokenUsage.totalTokens,
        requests: tokenUsage.requests,
        estimatedRequests: tokenUsage.estimatedRequests,
        updatedAt: tokenUsage.updatedAt,
      },
      tokenSources: tokenUsage.bySource,
    },
  };
}

/* ---------------- Trust Center ---------------- */

function trustSlugify(value: unknown, fallback = 'trust'): string {
  const slug = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return slug || fallback;
}

function defaultTrustSettings(teamId: string): TrustCenterSettings {
  const team = load().teams.find((t) => t.id === teamId);
  const fallback = teamId === DEFAULT_TEAM_ID ? 'remona' : `trust-${teamId.replace(/[^a-z0-9]/gi, '').slice(-8)}`;
  return {
    teamId,
    enabled: false,
    slug: trustSlugify(team?.portalSlug || fallback, 'trust'),
    headline: 'Trust Center',
    intro: 'Answers to common security and compliance questions, with gated documents available on request.',
    knowledge: '',
    updatedAt: now(),
  };
}

export function getTrustSettings(teamId: string): TrustCenterSettings {
  const d = load();
  let settings = d.trustCenters.find((s) => s.teamId === teamId);
  if (!settings) {
    settings = defaultTrustSettings(teamId);
    d.trustCenters.push(settings);
    save();
  }
  return settings;
}

export function updateTrustSettings(
  teamId: string,
  patch: Partial<Pick<TrustCenterSettings, 'enabled' | 'slug' | 'headline' | 'intro' | 'knowledge' | 'contactEmail' | 'updatedBy'>>
): TrustCenterSettings {
  const d = load();
  let settings = d.trustCenters.find((s) => s.teamId === teamId);
  if (!settings) {
    settings = defaultTrustSettings(teamId);
    d.trustCenters.push(settings);
  }
  if (patch.enabled !== undefined) settings.enabled = Boolean(patch.enabled);
  if (patch.slug !== undefined) settings.slug = trustSlugify(patch.slug, settings.slug);
  if (patch.headline !== undefined) settings.headline = String(patch.headline).trim().slice(0, 160) || 'Trust Center';
  if (patch.intro !== undefined) settings.intro = String(patch.intro).trim().slice(0, 2000);
  if (patch.knowledge !== undefined) settings.knowledge = String(patch.knowledge).slice(0, 60_000);
  if (patch.contactEmail !== undefined) {
    const email = String(patch.contactEmail || '').trim();
    if (email) settings.contactEmail = email.slice(0, 200);
    else delete settings.contactEmail;
  }
  if (patch.updatedBy !== undefined) settings.updatedBy = String(patch.updatedBy).slice(0, 120);
  settings.updatedAt = now();
  save();
  return settings;
}

/** Find the Trust Center settings that own a public slug. */
export function findTrustSettingsBySlug(slug: string): TrustCenterSettings | undefined {
  const key = trustSlugify(slug, '');
  if (!key) return undefined;
  return load().trustCenters.find((s) => s.slug === key);
}

export function trustSlugInUse(slug: string, exceptTeamId?: string): boolean {
  const key = trustSlugify(slug, '');
  if (!key) return false;
  return load().trustCenters.some((s) => s.slug === key && s.teamId !== exceptTeamId);
}

export function listTrustDocuments(teamId: string): TrustDocument[] {
  return [...load().trustDocuments]
    .filter((d) => d.teamId === teamId)
    .sort((a, b) => a.title.localeCompare(b.title));
}

export function getTrustDocument(teamId: string, id: string): TrustDocument | undefined {
  return load().trustDocuments.find((d) => d.id === id && d.teamId === teamId);
}

export function findTrustDocument(teamId: string, key: string): TrustDocument | undefined {
  const k = String(key || '').trim().toLowerCase();
  if (!k) return undefined;
  return load().trustDocuments.find(
    (d) => d.teamId === teamId && (d.id.toLowerCase() === k || d.slug.toLowerCase() === k)
  );
}

export function trustDocumentSlugInUse(teamId: string, slug: string, exceptId?: string): boolean {
  const key = trustSlugify(slug, '');
  if (!key) return false;
  return load().trustDocuments.some((d) => d.teamId === teamId && d.slug === key && d.id !== exceptId);
}

export function createTrustDocument(input: {
  teamId: string;
  title: string;
  slug?: string;
  description?: string;
  category?: string;
  gate?: TrustDocument['gate'];
  content?: string;
  url?: string;
  ndaText?: string;
}): TrustDocument {
  const d = load();
  const id = randomUUID();
  const doc: TrustDocument = {
    id,
    teamId: input.teamId,
    title: String(input.title || 'Document').trim().slice(0, 200),
    slug: trustSlugify(input.slug || input.title, id.slice(0, 8)),
    ...(input.description ? { description: String(input.description).slice(0, 1200) } : {}),
    ...(input.category ? { category: String(input.category).slice(0, 60) } : {}),
    gate: input.gate === 'nda' ? 'nda' : input.gate === 'email' ? 'email' : 'public',
    ...(input.content ? { content: String(input.content).slice(0, 200_000) } : {}),
    ...(input.url ? { url: String(input.url).slice(0, 2000) } : {}),
    ...(input.ndaText ? { ndaText: String(input.ndaText).slice(0, 20_000) } : {}),
    createdAt: now(),
    updatedAt: now(),
  };
  d.trustDocuments.push(doc);
  save();
  return doc;
}

export function updateTrustDocument(
  teamId: string,
  id: string,
  patch: Partial<Pick<TrustDocument, 'title' | 'slug' | 'description' | 'category' | 'gate' | 'content' | 'url' | 'ndaText'>>
): TrustDocument | undefined {
  const d = load();
  const doc = d.trustDocuments.find((x) => x.id === id && x.teamId === teamId);
  if (!doc) return undefined;
  if (patch.title !== undefined) doc.title = String(patch.title || 'Document').trim().slice(0, 200) || 'Document';
  if (patch.slug !== undefined) doc.slug = trustSlugify(patch.slug, doc.slug);
  if (patch.description !== undefined) {
    const description = String(patch.description || '').trim();
    if (description) doc.description = description.slice(0, 1200);
    else delete doc.description;
  }
  if (patch.category !== undefined) {
    const category = String(patch.category || '').trim();
    if (category) doc.category = category.slice(0, 60);
    else delete doc.category;
  }
  if (patch.gate !== undefined) doc.gate = patch.gate === 'nda' ? 'nda' : patch.gate === 'email' ? 'email' : 'public';
  if (patch.content !== undefined) {
    const content = String(patch.content || '');
    if (content) doc.content = content.slice(0, 200_000);
    else delete doc.content;
  }
  if (patch.url !== undefined) {
    const url = String(patch.url || '').trim();
    if (url) doc.url = url.slice(0, 2000);
    else delete doc.url;
  }
  if (patch.ndaText !== undefined) {
    const ndaText = String(patch.ndaText || '');
    if (ndaText) doc.ndaText = ndaText.slice(0, 20_000);
    else delete doc.ndaText;
  }
  doc.updatedAt = now();
  save();
  return doc;
}

export function deleteTrustDocument(teamId: string, id: string): boolean {
  const d = load();
  const i = d.trustDocuments.findIndex((x) => x.id === id && x.teamId === teamId);
  if (i === -1) return false;
  d.trustDocuments.splice(i, 1);
  save();
  return true;
}

export function addTrustAccess(input: Omit<TrustAccessEvent, 'id' | 'at' | 'teamId'> & { teamId: string }): TrustAccessEvent {
  const d = load();
  const event: TrustAccessEvent = {
    id: randomUUID(),
    at: now(),
    ...input,
    ...(input.email ? { email: String(input.email).toLowerCase().slice(0, 240) } : {}),
  };
  d.trustAccess.push(event);
  if (d.trustAccess.length > 10_000) d.trustAccess = d.trustAccess.slice(-10_000);
  save();
  return event;
}

export function listTrustAccess(
  teamId: string,
  opts: { kind?: string; status?: string; q?: string; limit?: number } = {}
): TrustAccessEvent[] {
  const kind = String(opts.kind || '').trim();
  const status = String(opts.status || '').trim();
  const q = String(opts.q || '').trim().toLowerCase();
  const limit = Math.max(1, Math.min(Number(opts.limit) || 200, 2000));
  return [...load().trustAccess]
    .filter((e) => e.teamId === teamId)
    .filter((e) => !kind || e.kind === kind)
    .filter((e) => !status || e.status === status)
    .filter((e) => {
      if (!q) return true;
      return [e.email, e.name, e.company, e.question, e.documentTitle, e.signerName, e.note]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    })
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, limit);
}

export function getTrustAccess(teamId: string, id: string): TrustAccessEvent | undefined {
  return load().trustAccess.find((e) => e.id === id && e.teamId === teamId);
}

export function updateTrustAccess(
  teamId: string,
  id: string,
  patch: Partial<Pick<TrustAccessEvent, 'status' | 'note'>>
): TrustAccessEvent | undefined {
  const d = load();
  const event = d.trustAccess.find((e) => e.id === id && e.teamId === teamId);
  if (!event) return undefined;
  if (patch.status !== undefined) event.status = patch.status === 'resolved' ? 'resolved' : 'open';
  if (patch.note !== undefined) {
    const note = String(patch.note || '').trim();
    if (note) event.note = note.slice(0, 1000);
    else delete event.note;
  }
  save();
  return event;
}

export function trustStats(teamId: string): { questions: number; unanswered: number; documentViews: number; denied: number; open: number } {
  const events = load().trustAccess.filter((e) => e.teamId === teamId);
  return {
    questions: events.filter((e) => e.kind === 'question').length,
    unanswered: events.filter((e) => e.kind === 'question' && e.answered === false).length,
    documentViews: events.filter((e) => e.kind === 'document_view').length,
    denied: events.filter((e) => e.kind === 'document_denied').length,
    open: events.filter((e) => e.kind === 'question' && e.answered === false && e.status !== 'resolved').length,
  };
}
