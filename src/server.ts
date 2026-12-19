import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { Resolver } from 'node:dns/promises';
import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import fastifyWebsocket from '@fastify/websocket';
import { config } from './config.js';
import { alertStats, notifyErrorAlert } from './alerts.js';
import { hashPassword, parseCookies, passwordProblem, verifyPassword } from './auth.js';
import { createCheckoutSession, createPortalSession, getStripeSubscriptionItem, listStripeInvoices, reportStripeMeterEvent, reportStripeTokenMeterEvent, stripeConfigured, stripeMeteringConfigured, stripeSeatSyncConfigured, stripeTokenMeteringConfigured, updateStripeSubscriptionSeats, verifyStripeSignature } from './billing.js';
import { planList, planOf } from './plans.js';
import { postSlack, slackConfigured } from './slack.js';
import { enforceRateLimit } from './ratelimit.js';
import { signMediaUrl, verifyMediaRequest } from './media.js';
import { deleteObject, getObject, mirrorFileToS3, objectStorageConfigured, objectStorageInfo } from './object-storage.js';
import { sttAvailable, sttCloudInfo, sttConfigured, transcribeAudio } from './stt.js';
import { DemoAgent } from './agent.js';
import { runMeetingBot } from './meeting-bot.js';
import { applyDemoAutofixes, runDemoChecks } from './demo-ci.js';
import { evaluateAbExperiment } from './ab.js';
import { REDACTION_ENTITIES, normalizeRedactionEntities, redactText } from './redaction.js';
import {
  accessTrustDocument,
  askTrustQuestion,
  cleanTrustEmail,
  cleanTrustText,
  trustDocumentForClient,
  trustPublicPayload,
} from './trust-center.js';
import { conversationView, endMcpConversation, mcpFlowForSession, sendMcpMessage, startMcpConversation } from './mcp-agent.js';
import { buildFunnel, buildFunnelCohorts, normalizeFunnelGroupBy } from './funnels.js';
import { evaluateGoldenQuestions, normalizeGoldenQuestions } from './evals.js';
import { generateHelpDocContent, helpDocEmbedSnippet, helpDocKindLabel, normalizeHelpDocKind, publicHelpDoc } from './help-docs.js';
import { applyBuyerPanelQuestions, isBuyerPersonaId, listBuyerPersonas, runBuyerPanel } from './buyer-panel.js';
import { sessionIntelligence } from './intelligence.js';
import { buildLearningPlan } from './learning.js';
import { buildRevenueAttribution } from './revenue.js';
import { buildOidcAuthorizeUrl, exchangeOidcCode, getOidcDiscovery, oidcConfigured, oidcDisplayLabel } from './oidc.js';
import { generateFlow, mappedSteps } from './generator.js';
import { checkScreenDrift, recordScreens } from './recorder.js';
import { getVideoJob, listVideoJobs, resumeVideoJobs, retryVideoJob, startHighlightExport, startVideoExport, type VideoJob, videoQueueStatus } from './video.js';
import { buildOpsOverview, buildLiveSessions, buildConversionAlerts, buildOpsQueue } from './ops.js';
import { runSelfHeal, selfHealSnapshotMeta, type SelfHealResult } from './self-heal.js';
import { MappedAgent } from './mapped-agent.js';
import { readUrlsText } from './knowledge.js';
import { syncKnowledgeConnector } from './connectors.js';
import { chat, llmConfigured } from './llm.js';
import {
  emailConfigured,
  hubspotConfigured,
  intercomConfigured,
  mondayConfigured,
  notifyChangeRequest,
  notifyLeadRouting,
  pipedriveConfigured,
  pullCrmContext,
  pushDealToCrm,
  salesforceConfigured,
  sendEmailDraft,
  sendPasswordResetEmail,
  syncLead,
} from './crm.js';
import { normalizeLeadRouting, routeLead } from './routing.js';
import { ALL_ROLES, ROLE_DESCRIPTIONS, invitableRole, isReadOnlyRole, isStaffRole, normalizeRole } from './roles.js';
import { linkExpired, signedShareLinkUrl, verifyShareLinkSignature } from './signed-links.js';
import {
  LOCALIZATION_LANGUAGES,
  applyManualScript,
  baseLanguage,
  directionForLanguage,
  generateLocalizedScreenshots,
  localizedFlow,
  translateFlowScript,
  writeLocalizationCaptions,
  type ManualScript,
  type ScriptTranslation,
} from './localization.js';
import { buildHandoffBrief, deliverHandoff, handoffDestinations } from './handoff.js';
import { cleanPersonalization, personalizationFromParts, personalizeFlow, variantFlow } from './personalize.js';
import * as store from './store.js';
import {
  applyPronunciations,
  audioCacheDir,
  cloudTtsInfo,
  isKokoroAvailable,
  isPiperAvailable,
  isRvcAvailable,
  isZipVoiceAvailable,
  synthesize,
  ttsAvailableFor,
  ttsInfo,
  wavDurationSeconds,
} from './tts.js';
import type { ApiKey, Deal, DealStage, DemoPersonalization, Finding, Flow, FlowAb, FlowLocalization, LeadRoutingSettings, LinkCard, Meeting, ReportFrequency, SandboxLease, SandboxSettings, Session, SessionAlert, Team, TeamBranding, TeamReporting, User, UserRole, VisitorInfo, Pronunciation } from './types.js';
import {
  BRAND_VOICE_TEMPLATES,
  SUPPORTED_LANGUAGES,
  normalizePronunciations,
  normalizeVariants,
  resolveBrandVoiceVariant,
  sampleQualityFor,
  supportedLanguage,
} from './voice-studio.js';

const app = Fastify({ logger: { level: process.env.LOG_LEVEL || 'info' } });
await app.register(fastifyWebsocket);

app.addContentTypeParser(
  ['image/png', 'image/jpeg', 'image/webp'],
  { parseAs: 'buffer' },
  (_req, body, done) => done(null, body)
);

app.addContentTypeParser('application/scim+json', { parseAs: 'string' }, (_req, body, done) => {
  try {
    const raw = String(body || '').trim();
    done(null, raw ? JSON.parse(raw) : {});
  } catch (err) {
    done(err as Error, undefined);
  }
});

app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_req, body, done) => {
  try {
    const params = new URLSearchParams(String(body || ''));
    const out: Record<string, string> = {};
    for (const [key, value] of params) out[key] = value;
    done(null, out);
  } catch (err) {
    done(err as Error, undefined);
  }
});

const ALLOWED_ACTIONS = new Set(['click', 'type', 'navigate', 'scroll', 'wait', 'done']);

// Baseline response hardening. HTML pages get a strict CSP; /d/* stays embeddable.
app.addHook('onSend', async (req, reply, payload) => {
  reply.header('X-Content-Type-Options', 'nosniff');
  reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  reply.header('Permissions-Policy', 'camera=(), microphone=(self), geolocation=(), payment=()');
  reply.header('Cross-Origin-Resource-Policy', 'cross-origin');
  const forwardedProto = String(req.headers?.['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  if (forwardedProto === 'https' || req.protocol === 'https' || /^https:\/\//i.test(config.publicUrl || '')) {
    reply.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  const contentType = String(reply.getHeader('content-type') || '');
  if (contentType.includes('text/html')) {
    const pathname = String(req.url || '').split('?')[0];
    const embeddable = pathname === '/d' || pathname.startsWith('/d/');
    const frameAncestors = embeddable ? '*' : "'self'";
    reply.header(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob: https: http:",
        "media-src 'self' blob: data: https: http:",
        "font-src 'self' data:",
        "connect-src 'self' ws: wss: https: http:",
        "frame-src 'self' http: https: data: blob:",
        "worker-src 'self' blob:",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        `frame-ancestors ${frameAncestors}`,
      ].join('; ')
    );
  }
  return payload;
});

// Verified custom domains serve the mapped demo or team portal at the domain root.
app.addHook('onRequest', async (req, reply) => {
  const host = requestHostname(req);
  if (!host) return;
  const match = store.findVerifiedCustomDomain(host);
  if (!match) return;
  (req as any).customDomain = match;
  const pathname = String(req.url || '').split('?')[0];
  if (pathname === '/' || pathname === '') {
    if (match.domain.demoId) {
      const flow = store.getFlow(match.domain.demoId, match.team.id);
      if (flow && flow.status !== 'archived') {
        return reply.redirect(`/d/${encodeURIComponent(flow.slug || flow.token)}`);
      }
    }
    if (match.team.portalSlug) return reply.redirect(`/portal/${match.team.portalSlug}`);
  }
  if (pathname === '/portal' && match.team.portalSlug) {
    return reply.redirect(`/portal/${match.team.portalSlug}`);
  }
});
const AUTH_COOKIE = 'od_session';

function publicUser(user: User | undefined | null) {
  if (!user) return null;
  const { passwordHash: _passwordHash, ...rest } = user;
  return rest;
}

function setAuthCookie(req: any, reply: any, token: string) {
  const secure = String(req.headers?.['x-forwarded-proto'] || req.protocol || '').includes('https');
  reply.header(
    'Set-Cookie',
    `${AUTH_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${30 * 86_400}${secure ? '; Secure' : ''}`
  );
}

function clearAuthCookie(reply: any) {
  reply.header('Set-Cookie', `${AUTH_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

function currentUser(req: any): User | undefined {
  const token = parseCookies(req.headers?.cookie)[AUTH_COOKIE];
  const session = token ? store.getAuthSession(token) : undefined;
  const user = session ? store.getUser(session.userId) : undefined;
  return user && user.active !== false ? user : undefined;
}

function reqRole(req: any): UserRole {
  const role = String(req?.authRole || '');
  const user = req?.authUser as User | undefined;
  return normalizeRole(role || user?.role, 'member');
}

function isStaff(user: User | undefined, role?: UserRole): boolean {
  const r = role || user?.role;
  return Boolean(user && isStaffRole(r));
}

function teamIdFor(req: any): string {
  const apiTeam = req?.apiTeamId ? String(req.apiTeamId) : '';
  if (apiTeam) return apiTeam;
  const authTeam = req?.authTeamId ? String(req.authTeamId) : '';
  if (authTeam) return authTeam;
  const user = req?.authUser as User | undefined;
  if (user?.teamId) return user.teamId;
  const team = store.getTeam();
  return team?.id || 'team-default';
}

function activeTeamFor(req: any): Team | undefined {
  const user = (req as any).authUser as User | undefined;
  if (user) return store.getTeam(teamIdFor(req)) || store.getTeamForUser(user.id);
  return store.getTeam();
}

function teamFlow(req: any, key: string): Flow | undefined {
  return store.getFlow(key, teamIdFor(req)) || store.findFlow(key, teamIdFor(req));
}

function teamSession(req: any, id: string): { session: Session; flow: Flow } | undefined {
  const session = store.getSession(id);
  if (!session) return undefined;
  const flow = store.getFlow(session.flowId, teamIdFor(req));
  return flow ? { session, flow } : undefined;
}

function audit(req: any, action: string, detail = '') {
  try {
    const user = (req as any).authUser as User | undefined;
    store.addAudit(teamIdFor(req), user?.id, action, detail);
  } catch {
    /* audit must never break the request */
  }
}

function authPayload(req: any) {
  const user = (req as any).authUser as User | undefined;
  const users = store.listUsers();
  const activeRole = user ? reqRole(req) : undefined;
  const team = user ? activeTeamFor(req) : store.getTeam();
  const workspaces = user
    ? store.listUserWorkspaces(user.id).map(({ team: t, role }) => ({
        id: t.id,
        name: t.name,
        plan: t.plan,
        role,
      }))
    : [];
  return {
    enabled: store.authRequired(),
    setupRequired: users.length === 0 && store.authRequired(),
    hasUsers: users.length > 0,
    signupEnabled: config.allowSignup,
    oidc: { enabled: oidcConfigured(), label: oidcDisplayLabel() },
    authenticated: Boolean(user),
    user: user ? { ...publicUser(user), role: activeRole || user.role } : null,
    team,
    activeTeamId: team?.id || null,
    workspaces,
  };
}

function isPublicApi(req: any): boolean {
  const url = String(req.url || '').split('?')[0];
  if (!url.startsWith('/api/') && url !== '/mcp') return true;
  if (req.method === 'OPTIONS') return true;
  if (url.startsWith('/api/auth/')) return true;
  if (url === '/api/health' || url === '/api/tts' || url === '/api/stt' || url === '/api/qr' || url === '/api/billing/webhook') return true;
  if (url.startsWith('/api/d/') || url.startsWith('/api/v1/') || url.startsWith('/api/public/')) return true;
  if (url === '/api/crm/events') return true;
  if (url === '/api/gallery' && req.method === 'GET') return true;
  if (url === '/api/change-requests' && req.method === 'POST') return true;
  if (url.startsWith('/api/portal/')) return true;
  if (url.startsWith('/api/marketplace/')) return true;
  if (url.startsWith('/api/trust/')) return true;
  if (url === '/api/domains/resolve') return true;
  if (url.startsWith('/scim/')) return true;
  if (url.startsWith('/api/track/')) return true;
  if (url.startsWith('/audio/') || url.startsWith('/images/') || url.startsWith('/.well-known/')) return true;
  if (url === '/mcp') return true;
  if (req.method === 'POST' && /^\/api\/sessions\/[^/]+\/(lead|rating|answers|visitor|handoff|consent)$/.test(url)) return true;
  if (req.method === 'GET' && /^\/api\/consents\/verify\/[^/]+$/.test(url)) return true;
  return false;
}

app.addHook('onRequest', async (req, reply) => {
  const requestId = String((req as any).id || '');
  if (requestId) reply.header('x-request-id', requestId);
  if (config.rateLimitEnabled) {
    const url = String(req.url || '').split('?')[0];
    const method = String(req.method || '').toUpperCase();
    let rule: { bucket: string; limit: number } | null = null;
    if (method === 'POST' && /^\/api\/d\/[^/]+\/sessions$/.test(url)) {
      rule = { bucket: 'sessions', limit: config.rateLimitSessionsPerMin };
    } else if (method === 'POST' && url === '/api/stt') {
      rule = { bucket: 'stt', limit: config.rateLimitSttPerMin };
    } else if (url === '/api/tts') {
      rule = { bucket: 'tts', limit: config.rateLimitTtsPerMin };
    } else if (method === 'POST' && /^\/api\/auth\/(setup|login|signup|accept-invite|password-reset\/(request|confirm))$/.test(url)) {
      rule = { bucket: 'auth', limit: config.rateLimitAuthPerMin };
    } else if (method === 'POST' && /^\/api\/sessions\/[^/]+\/lead$/.test(url)) {
      rule = { bucket: 'leads', limit: config.rateLimitLeadsPerMin };
    } else if (method === 'POST' && url === '/api/change-requests') {
      rule = { bucket: 'change-requests', limit: config.rateLimitLeadsPerMin };
    } else if (method === 'POST' && /^\/api\/marketplace\/templates\/[^/]+\/reviews$/.test(url)) {
      rule = { bucket: 'reviews', limit: config.rateLimitReviewsPerMin };
    } else if (method === 'POST' && /^\/api\/sessions\/[^/]+\/consent$/.test(url)) {
      rule = { bucket: 'consent', limit: config.rateLimitLeadsPerMin };
    } else if (method === 'POST' && /^\/api\/trust\/[^/]+\/(ask|documents\/[^/]+\/access)$/.test(url)) {
      rule = { bucket: 'trust', limit: config.rateLimitLeadsPerMin };
    } else if (method === 'POST' && /^\/oauth\/(authorize|token|register|revoke)$/.test(url)) {
      rule = { bucket: 'auth', limit: config.rateLimitAuthPerMin };
    }
    if (rule && !(await enforceRateLimit(req, reply, rule.bucket, rule.limit))) return reply;
  }
  let user = currentUser(req);
  const hookUrl = String(req.url || '').split('?')[0];
  if (!user && config.ssoEmailHeader && hookUrl.startsWith('/api/')) {
    const ssoEmail = String(req.headers[config.ssoEmailHeader] || '').trim().toLowerCase();
    if (ssoEmail.includes('@')) {
      let ssoUser = store.findUserByEmail(ssoEmail);
      if (!ssoUser && config.ssoAutoProvision) {
        const ssoName = config.ssoNameHeader ? String(req.headers[config.ssoNameHeader] || '').trim() : '';
        const team = store.createTeam(ssoName ? `${ssoName}'s workspace` : `${ssoEmail.split('@')[0]}'s workspace`);
        ssoUser = store.createUser({
          email: ssoEmail,
          name: ssoName || ssoEmail.split('@')[0],
          passwordHash: hashPassword(randomBytes(24).toString('hex')),
          role: 'owner',
          teamId: team.id,
        });
        store.addAudit(team.id, ssoUser.id, 'auth.sso_provisioned', ssoEmail);
      }
      if (ssoUser) {
        const ssoSession = store.createAuthSession(ssoUser.id, 30, ssoUser.teamId);
        setAuthCookie(req, reply, ssoSession.token);
        user = ssoUser;
        store.addAudit(ssoUser.teamId, ssoUser.id, 'auth.sso_login', ssoEmail);
      }
    }
  }
  (req as any).authUser = user;
  if (user) {
    const token = parseCookies(req.headers?.cookie)[AUTH_COOKIE];
    const authSession = token ? store.getAuthSession(token) : undefined;
    const activeTeamId =
      authSession?.activeTeamId && store.getMembership(user.id, authSession.activeTeamId)
        ? authSession.activeTeamId
        : user.teamId;
    const membership = store.getMembership(user.id, activeTeamId) || store.getMembership(user.id, user.teamId);
    (req as any).authTeamId = activeTeamId;
    (req as any).authRole = membership?.role || user.role;
  }
  if (isPublicApi(req)) return;
  if (!store.authRequired()) return;
  if (!user) {
    reply.code(401).send({ error: 'Sign in required' });
    return reply;
  }
  const method = String(req.method || '').toUpperCase();
  if (isReadOnlyRole(reqRole(req)) && ['POST', 'PATCH', 'PUT', 'DELETE'].includes(method)) {
    reply.code(403).send({ error: `The ${reqRole(req)} role is read-only and cannot change workspace data.` });
    return reply;
  }
});

app.addHook('onError', async (req, reply, err) => {
  try {
    const status = Number((err as any)?.statusCode) || Number(reply.statusCode) || 500;
    if (status < 500) return;
    const errorInput = {
      method: String(req.method || ''),
      url: String(req.url || '').split('?')[0],
      status,
      message: (err as Error)?.message || String(err),
      requestId: String((req as any).id || ''),
      durationMs: Number((reply as any).elapsedTime) || 0,
    };
    store.recordError({ ...errorInput, stack: (err as Error)?.stack });
    void notifyErrorAlert(errorInput);
  } catch {
    /* monitoring must never break error responses */
  }
});

/* ------------------------------ helpers ------------------------------ */

function baseFor(req?: any): string {
  if (config.publicUrl) return config.publicUrl.replace(/\/$/, '');
  if (!req) return store.baseUrl();
  const proto = String(req.headers?.['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const host = String(req.headers?.['x-forwarded-host'] || req.headers?.host || `localhost:${config.port}`)
    .split(',')[0]
    .trim();
  return `${proto}://${host}`;
}

function linkFor(req: any, flow: Flow): string {
  return `${baseFor(req)}/d/${encodeURIComponent(flow.slug || flow.token)}`;
}

function privateLinkFor(req: any, flow: Flow): string {
  return `${baseFor(req)}/d/${encodeURIComponent(flow.token)}`;
}

function trackedMeetingUrl(req: any, flow: Flow, platform = 'meet'): string {
  const base = baseFor(req);
  const url = new URL(`${base}/d/${encodeURIComponent(flow.slug || flow.token)}`);
  url.searchParams.set('utm_source', 'meeting-host');
  url.searchParams.set('utm_medium', platform);
  url.searchParams.set('utm_campaign', flow.slug || flow.name);
  url.searchParams.set('page', 'host');
  return url.toString();
}

function icsEscape(value: string): string {
  return String(value || '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function icsDate(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function embedFor(req: any, flow: Flow): string {
  const label = (flow.presenter || 'the demo agent').replace(/"/g, '&quot;');
  return `<script src="${baseFor(req)}/embed.js" data-demo="${flow.slug || flow.token}" data-label="Talk to ${label}" async></script>`;
}

function trackedDemoLink(req: any, flow: Flow, source: string, medium?: string): string {
  const url = new URL(linkFor(req, flow));
  url.searchParams.set('utm_source', source);
  if (medium) url.searchParams.set('utm_medium', medium);
  url.searchParams.set('utm_campaign', flow.slug || flow.name);
  return url.toString();
}

/** Ready-to-paste distribution kit for every channel: web, email, chat, social/SMS and QR. */
function shareKitFor(req: any, flow: Flow) {
  const slug = flow.slug || flow.token;
  const base = baseFor(req);
  const label = (flow.presenter || 'the demo agent').replace(/"/g, '&quot;');
  const safeName = String(flow.name || 'Live demo')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
  const url = linkFor(req, flow);
  const emailUrl = trackedDemoLink(req, flow, 'email', 'signature');
  const slackUrl = trackedDemoLink(req, flow, 'slack', 'chat');
  const teamsUrl = trackedDemoLink(req, flow, 'teams', 'chat');
  const whatsappUrl = trackedDemoLink(req, flow, 'whatsapp', 'chat');
  const smsUrl = trackedDemoLink(req, flow, 'sms', 'chat');
  const qrUrl = trackedDemoLink(req, flow, 'qr', 'print');
  const website = embedFor(req, flow);
  const inline = `<div id="demo" style="height:720px"></div>\n<script src="${base}/embed.js" data-demo="${slug}" data-mount="#demo" async></script>`;
  return {
    flow: { id: flow.id, name: flow.name, slug, url },
    channels: {
      website,
      inline,
      email: `<a href="${emailUrl}" style="display:inline-block;padding:12px 18px;border-radius:10px;background:#4f46e5;color:#fff;font-family:sans-serif;font-weight:700;text-decoration:none">${safeName} — try the live demo</a>`,
      slack: `<${slackUrl}|${flow.name}> — live interactive demo`,
      teams: `[${flow.name} — live interactive demo](${teamsUrl})`,
      whatsapp: `${flow.name} — live demo: ${whatsappUrl}`,
      sms: `Try ${flow.name}: ${smsUrl}`,
      qr: `/api/qr?text=${encodeURIComponent(qrUrl)}&size=6`,
      qrUrl,
      direct: url,
      tracking: {
        email: emailUrl,
        slack: slackUrl,
        teams: teamsUrl,
        whatsapp: whatsappUrl,
        sms: smsUrl,
        qr: qrUrl,
      },
      label,
    },
  };
}

function flowSummary(req: any, flow: Flow) {
  const sessions = store.allSessions(flow.teamId).filter((s) => s.flowId === flow.id);
  const recent = sessions.filter((s) => Date.now() - new Date(s.createdAt).getTime() < 30 * 86_400_000);
  return {
    id: flow.id,
    token: flow.token,
    slug: flow.slug || null,
    name: flow.name,
    product: flow.product,
    status: flow.status,
    mode: flow.mode,
    listed: Boolean(flow.listed),
    golden_questions_count: (flow.goldenQuestions || []).length,
    marketplace: flow.marketplace || null,
    forked_from: flow.forkedFrom || null,
    private_fork: Boolean(flow.privateFork),
    link: linkFor(req, flow),
    preview_link: linkFor(req, flow),
    private_link: privateLinkFor(req, flow),
    embed_snippet: embedFor(req, flow),
    screens: flow.screens.length,
    language: flow.language,
    max_minutes: flow.maxMinutes,
    sessions_30d: recent.length,
    knowledge_syncs: (flow.knowledgeSyncs || []).slice(-5),
    created_at: flow.createdAt,
    updated_at: flow.updatedAt,
  };
}

function flowFull(req: any, flow: Flow, includeKnowledge = false) {
  const out: Record<string, unknown> = {
    ...flowSummary(req, flow),
    screens: flow.screens,
    screens_count: flow.screens.length,
    target_url: flow.targetUrl,
    audience: flow.audience,
    goal: flow.goal,
    opening: flow.opening,
    headline: flow.headline,
    presenter: flow.presenter,
    links: flow.links,
    knowledge_urls: flow.knowledgeUrls,
    knowledge_length: flow.knowledge.length,
    pronunciations: flow.pronunciations || [],
    stt_hotwords: flow.sttHotwords || [],
    max_sessions_per_day: flow.maxSessionsPerDay,
    ask_email: flow.askEmail,
    theme: flow.theme,
    cta_label: flow.ctaLabel,
    cta_url: flow.ctaUrl,
    video_music: flow.videoMusic || 'none',
    video_language: flow.videoLanguage || '',
    ab: flow.ab || null,
    agent_mode: flow.agentMode || 'auto',
    qualify: flow.qualify,
    status: flow.status,
    mode: flow.mode,
    listed: Boolean(flow.listed),
    golden_questions: flow.goldenQuestions || [],
    marketplace: flow.marketplace || null,
    forked_from: flow.forkedFrom || null,
    private_fork: Boolean(flow.privateFork),
  };
  if (flow.mode === 'live') out.sandbox = flow.sandbox;
  if (includeKnowledge) out.knowledge = flow.knowledge;
  return out;
}

function linkView(req: any, flow: Flow, link: any) {
  const all = store.allSessions(flow.teamId).filter((s) => s.flowId === flow.id);
  const linked = all.filter((s) => (s.linkCode ? s.linkCode === link.code : s.source?.utm_source === link.name));
  const rated = linked.filter((s) => typeof s.rating === 'number');
  const seconds = linked.reduce((a, s) => a + (s.durationSeconds || 0), 0);
  const url = link.signed
    ? signedShareLinkUrl(store.getMediaSecret(), baseFor(req), link.code, link.expiresAt)
    : `${baseFor(req)}/l/${link.code}`;
  const videoJob = link.videoJobId ? getVideoJob(link.videoJobId) : undefined;
  return {
    ...link,
    url,
    expired: linkExpired(link),
    revoked: Boolean(link.revokedAt),
    sessions: linked.length,
    minutes: Math.round((seconds / 60) * 10) / 10,
    avg_rating: rated.length
      ? Math.round((rated.reduce((a, s) => a + (s.rating || 0), 0) / rated.length) * 10) / 10
      : null,
    ...(videoJob ? { video: signJob(videoJob) } : {}),
  };
}

function shareLinkProblem(link: any, values: { exp?: unknown; sig?: unknown }): { status: number; error: string } | null {
  if (link.revokedAt) return { status: 410, error: 'This demo link has been revoked.' };
  if (linkExpired(link)) return { status: 410, error: 'This demo link has expired.' };
  if (link.signed) {
    const verified = verifyShareLinkSignature(store.getMediaSecret(), link.code, values.exp, values.sig);
    if (!verified.ok) return { status: 403, error: 'This demo link signature is invalid or missing.' };
    if (verified.expired) return { status: 410, error: 'This demo link has expired.' };
  }
  return null;
}

function linkAccessFromBody(body: any): { expiresAt?: string; signed?: boolean } {
  const out: { expiresAt?: string; signed?: boolean } = {};
  if (body.signed !== undefined) out.signed = Boolean(body.signed);
  if (body.expiresAt !== undefined) {
    if (body.expiresAt === null || body.expiresAt === '') {
      out.expiresAt = undefined;
    } else {
      const date = new Date(String(body.expiresAt));
      if (!Number.isFinite(date.getTime())) throw new Error('expiresAt must be a valid ISO date');
      out.expiresAt = date.toISOString();
    }
  } else if (body.ttlHours !== undefined && body.ttlHours !== null && body.ttlHours !== '') {
    const hours = Number(body.ttlHours);
    if (!Number.isFinite(hours) || hours <= 0 || hours > 24 * 365 * 5) throw new Error('ttlHours must be between 0 and 43800');
    out.expiresAt = new Date(Date.now() + hours * 3_600_000).toISOString();
  }
  return out;
}

function linkPersonalizationFor(flow: Flow, values: Record<string, any>): DemoPersonalization | undefined {
  const raw = values?.remona_link || values?.linkCode;
  if (!raw) return undefined;
  const link = store.findShareLinkByCode(String(raw));
  if (!link || link.demoId !== flow.id) return undefined;
  const problem = shareLinkProblem(link, { exp: values?.exp, sig: values?.sig });
  if (problem) return undefined;
  return link.personalization;
}

function requestHostname(req: any): string {
  const raw = String(req.headers?.host || '').split(',')[0].trim().toLowerCase();
  if (!raw) return '';
  try {
    return new URL(`http://${raw}`).hostname.toLowerCase();
  } catch {
    return raw.replace(/:\d+$/, '');
  }
}

function normalizeDomainHostname(input: unknown): string | undefined {
  let raw = String(input || '').trim().toLowerCase();
  if (!raw) return undefined;
  if (raw.includes('://')) {
    try {
      raw = new URL(raw).hostname.toLowerCase();
    } catch {
      return undefined;
    }
  }
  raw = raw.replace(/^https?:\/\//, '').split('/')[0].replace(/^\[|\]$/g, '').replace(/:\d+$/, '').replace(/\.$/, '');
  if (!/^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(raw)) return undefined;
  if (raw === 'localhost' || raw.endsWith('.localhost')) return undefined;
  return raw;
}

function publicHost(req?: any): string {
  try {
    return new URL(config.publicUrl || baseFor(req)).hostname.toLowerCase();
  } catch {
    return String(config.publicUrl || '')
      .replace(/^https?:\/\//, '')
      .replace(/\/.*$/, '')
      .replace(/:\d+$/, '')
      .toLowerCase();
  }
}

function domainInstructions(req: any, domain: any) {
  const target = publicHost(req);
  return {
    hostname: domain.hostname,
    status: domain.status,
    txtName: `_remona.${domain.hostname}`,
    txtValue: `remona-verify=${domain.verificationToken}`,
    cnameName: domain.hostname,
    cnameTarget: target,
    urls: {
      demoRoot: `https://${domain.hostname}/`,
      portalRoot: `https://${domain.hostname}/portal`,
    },
    note: 'Add either the TXT record or a CNAME to the Remona host, then click Verify. Point the domain at the same reverse proxy as Remona.',
  };
}

async function verifyDomainDns(team: any, domain: any): Promise<{ ok: boolean; error?: string; detail?: string }> {
  const resolver = new Resolver({ timeout: 3000, tries: 1 });
  if (config.customDomainDnsServers.length) resolver.setServers(config.customDomainDnsServers);
  const errors: string[] = [];
  try {
    const records = await resolver.resolveTxt(`_remona.${domain.hostname}`);
    const values = records.map((parts) => parts.join('')).map((value) => value.trim());
    if (values.some((value) => value.includes(domain.verificationToken))) {
      return { ok: true, detail: `TXT record matched on _remona.${domain.hostname}` };
    }
    errors.push('TXT record found but token did not match');
  } catch (err) {
    errors.push(`TXT: ${(err as Error).message || String(err)}`);
  }
  try {
    const cnames = await resolver.resolveCname(domain.hostname);
    const target = publicHost();
    if (cnames.some((name) => String(name).toLowerCase().replace(/\.$/, '') === target)) {
      return { ok: true, detail: `CNAME matched ${target}` };
    }
    errors.push(`CNAME (${cnames.join(', ') || 'none'}) does not point to ${target}`);
  } catch (err) {
    errors.push(`CNAME: ${(err as Error).message || String(err)}`);
  }
  return { ok: false, error: errors.join('; ').slice(0, 400) };
}

function personalizedLinkFor(req: any, flow: Flow, p: DemoPersonalization): string {
  const url = new URL(`${baseFor(req)}/d/${encodeURIComponent(flow.slug || flow.token)}`);
  for (const key of ['uid', 'email', 'name', 'company', 'plan', 'goal'] as const) {
    if (p[key]) url.searchParams.set(key, p[key]!);
  }
  url.searchParams.set('utm_source', 'personalized');
  url.searchParams.set('utm_campaign', flow.slug || flow.name);
  return url.toString();
}

function cleanHexColor(value: unknown): string | undefined {
  const raw = String(value || '').trim();
  if (/^#[0-9a-f]{3}$/i.test(raw)) {
    return `#${raw[1]}${raw[1]}${raw[2]}${raw[2]}${raw[3]}${raw[3]}`.toLowerCase();
  }
  return /^#[0-9a-f]{6}$/i.test(raw) ? raw.toLowerCase() : undefined;
}

function cleanTeamBranding(input: any, existing?: TeamBranding): TeamBranding | undefined {
  const raw = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const out: TeamBranding = { ...(existing || {}) };
  const clear = (key: keyof TeamBranding) => {
    delete out[key];
  };
  if (raw.brandName !== undefined) {
    const v = String(raw.brandName || '').trim().slice(0, 80);
    if (v) out.brandName = v;
    else clear('brandName');
  }
  if (raw.logoUrl !== undefined) {
    const v = String(raw.logoUrl || '').trim();
    if (!v) clear('logoUrl');
    else if (v.startsWith('/images/') || /^https?:\/\//i.test(v) || /^data:image\/(png|jpeg|webp);base64,/i.test(v)) out.logoUrl = v.slice(0, 2000);
    else throw new Error('Logo URL must start with /images/, http(s):// or be a PNG/JPEG/WebP data URL.');
  }
  if (raw.primaryColor !== undefined) {
    const v = String(raw.primaryColor || '').trim();
    if (!v) clear('primaryColor');
    else {
      const color = cleanHexColor(v);
      if (!color) throw new Error('Primary color must be a hex color like #4f46e5.');
      out.primaryColor = color;
    }
  }
  if (raw.accentColor !== undefined) {
    const v = String(raw.accentColor || '').trim();
    if (!v) clear('accentColor');
    else {
      const color = cleanHexColor(v);
      if (!color) throw new Error('Accent color must be a hex color like #7c3aed.');
      out.accentColor = color;
    }
  }
  if (raw.supportEmail !== undefined) {
    const v = String(raw.supportEmail || '').trim().toLowerCase().slice(0, 200);
    if (!v) clear('supportEmail');
    else if (!v.includes('@')) throw new Error('Support email must be a valid email address.');
    else out.supportEmail = v;
  }
  if (raw.hidePoweredBy !== undefined) out.hidePoweredBy = Boolean(raw.hidePoweredBy);
  return Object.keys(out).length ? out : undefined;
}

function normalizePortalSlug(value: string): string | undefined {
  const slug = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug.length >= 2 && slug.length <= 48 ? slug : undefined;
}

function publicBrandingForFlow(flow: Flow) {
  const team = store.getTeam(flow.teamId);
  if (!team) return undefined;
  const b = team.branding || {};
  return {
    brandName: b.brandName || team.name,
    ...(b.logoUrl ? { logoUrl: b.logoUrl } : {}),
    ...(b.primaryColor ? { primaryColor: b.primaryColor } : {}),
    ...(b.accentColor ? { accentColor: b.accentColor } : {}),
    ...(b.supportEmail ? { supportEmail: b.supportEmail } : {}),
    hidePoweredBy: Boolean(b.hidePoweredBy),
  };
}

function publicPortalPayload(team: Team) {
  const b = team.branding || {};
  return {
    slug: team.portalSlug || '',
    brandName: b.brandName || team.name,
    ...(b.logoUrl ? { logoUrl: b.logoUrl } : {}),
    ...(b.primaryColor ? { primaryColor: b.primaryColor } : {}),
    ...(b.accentColor ? { accentColor: b.accentColor } : {}),
    ...(b.supportEmail ? { supportEmail: b.supportEmail } : {}),
    hidePoweredBy: Boolean(b.hidePoweredBy),
  };
}

function publicFlow(flow: Flow, variant?: 'A' | 'B', personalization?: DemoPersonalization) {
  if (variant === 'B' && flow.ab?.enabled) flow = variantFlow(flow, variant);
  flow = personalizeFlow(flow, personalization);
  return {
    id: flow.id,
    token: flow.token,
    slug: flow.slug || null,
    name: flow.name,
    product: flow.product,
    goal: flow.goal,
    opening: flow.opening,
    headline: flow.headline,
    presenter: flow.presenter,
    language: flow.language,
    direction: directionForLanguage(flow.language),
    voiceProfileId: flow.voiceProfileId || null,
    pronunciations: flow.pronunciations || [],
    sttHotwords: flow.sttHotwords || [],
    askEmail: flow.askEmail,
    theme: flow.theme,
    ctaLabel: flow.ctaLabel,
    ctaUrl: flow.ctaUrl,
    agentMode: flow.agentMode || 'auto',
    maxMinutes: flow.maxMinutes,
    maxSessionsPerDay: flow.maxSessionsPerDay,
    status: flow.status,
    mode: flow.mode,
    starters: flow.sandbox?.starters || [],
    links: flow.links,
    branches: (flow.branches || []).map((b) => ({
      id: b.id,
      label: b.label,
      ...(b.description ? { description: b.description } : {}),
      ...(b.task ? { task: b.task } : {}),
    })),
    qualify: flow.qualify,
    screens: flow.mode === 'mapped' ? flow.screens : [],
    branding: publicBrandingForFlow(flow),
    ...(store.effectiveTeamPrivacy(flow.teamId).requireConsentForRecording
      ? {
          consent: {
            required: true,
            text: store.effectiveTeamPrivacy(flow.teamId).consentText,
            version: store.effectiveTeamPrivacy(flow.teamId).consentVersion,
          },
        }
      : {}),
  };
}

function sessionSummary(session: Session) {
  const flow = store.getFlow(session.flowId);
  const start = new Date(session.startedAt || session.createdAt).getTime();
  const length =
    session.durationSeconds ??
    (session.endedAt ? Math.max(0, Math.round((new Date(session.endedAt).getTime() - start) / 1000)) : Math.max(0, Math.round((Date.now() - start) / 1000)));
  return {
    id: session.id,
    demo: flow ? flow.slug || flow.token : session.flowId,
    demo_id: session.flowId,
    demo_name: flow?.name || null,
    status: session.status,
    start_time: session.startedAt || session.createdAt,
    length_seconds: length,
    visitor: session.visitor || null,
    visitor_email: session.visitor?.email || session.lead?.email || null,
    source: session.source || {},
    page: session.page || null,
    screens_reached: session.screensReached,
    screens_count: session.screensReached.length,
    summary: session.summary || null,
    rating: session.rating ?? null,
    completed: Boolean(session.completed),
    ready: session.ready ?? null,
    answers: session.answers || [],
    team: Boolean(session.team),
    language: session.language || null,
    branch: session.branch || null,
    branch_label: session.branchLabel || null,
    task: session.task || null,
    intelligence: sessionIntelligence(session),
    sandbox_lease: session.sandboxLease
      ? {
          key: session.sandboxLease.key,
          status: session.sandboxLease.status,
          external_id: session.sandboxLease.externalId || null,
          allocated_at: session.sandboxLease.allocatedAt,
          released_at: session.sandboxLease.releasedAt || null,
          ...(session.sandboxLease.error ? { error: session.sandboxLease.error } : {}),
        }
      : null,
    created_at: session.createdAt,
    ended_at: session.endedAt || null,
  };
}

function sessionFull(session: Session) {
  return {
    ...sessionSummary(session),
    conversation: session.transcript,
    lead: session.lead || null,
    recording: session.recording
      ? { ...session.recording, videoUrl: signMediaUrl(session.recording.videoUrl) || null }
      : null,
  };
}

function signSession(session: Session): Session {
  if (!session.recording?.videoUrl) return session;
  return {
    ...session,
    recording: { ...session.recording, videoUrl: signMediaUrl(session.recording.videoUrl) },
  };
}

function signJob<T extends { outputs?: Array<{ url: string }>; captionsUrl?: string }>(job: T): T {
  return {
    ...job,
    ...(job.outputs ? { outputs: job.outputs.map((o) => ({ ...o, url: signMediaUrl(o.url) || o.url })) } : {}),
    ...(job.captionsUrl ? { captionsUrl: signMediaUrl(job.captionsUrl) } : {}),
  };
}

function querySessions(query: any, teamId?: string, maxLimit = 1000): Session[] {
  const demoKey = query?.demo ? String(query.demo) : '';
  const demo = demoKey ? store.findFlow(demoKey, teamId) : undefined;
  if (demoKey && !demo) throw Object.assign(new Error('No demo with that id in your account.'), { statusCode: 404 });
  const since = query?.since ? new Date(String(query.since)).getTime() : null;
  const before = query?.before ? new Date(String(query.before)).getTime() : null;
  const visitor = query?.visitor ? String(query.visitor).toLowerCase() : '';
  const source = query?.source ? String(query.source) : '';
  const limit = Math.max(1, Math.min(Number(query?.limit) || 100, maxLimit));
  let sessions = [...store.allSessions(teamId)].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  if (demo) sessions = sessions.filter((s) => s.flowId === demo.id);
  if (since && Number.isFinite(since)) sessions = sessions.filter((s) => new Date(s.startedAt || s.createdAt).getTime() >= since);
  if (before && Number.isFinite(before)) sessions = sessions.filter((s) => new Date(s.startedAt || s.createdAt).getTime() <= before);
  if (visitor) {
    sessions = sessions.filter(
      (s) =>
        (s.visitor?.id || '').toLowerCase() === visitor ||
        (s.visitor?.email || s.lead?.email || '').toLowerCase() === visitor
    );
  }
  if (source) {
    sessions = sessions.filter((s) => (s.source?.utm_source || '') === source);
  }
  return sessions.slice(0, limit);
}

function csvCell(value: unknown): string {
  return `"${String(value ?? '').replace(/"/g, '""')}"`;
}

function sessionsExportForReq(teamId: string | undefined, query: any) {
  const format = String(query?.format || 'json').toLowerCase() === 'csv' ? 'csv' : 'json';
  const status = String(query?.status || '').trim().toLowerCase();
  const q = String(query?.q || '').trim().toLowerCase();
  const sort = ['newest', 'longest', 'rating'].includes(String(query?.sort)) ? String(query.sort) : 'newest';
  const includeTranscript = String(query?.include || '').toLowerCase() === 'transcript';
  const sourceSessions = querySessions(
    {
      ...query,
      since: query?.from || query?.since,
      before: query?.to || query?.before,
      limit: query?.limit || 5000,
    },
    teamId,
    5000
  );
  let sessions = [...sourceSessions];
  if (status === 'lead') sessions = sessions.filter((s) => Boolean(s.visitor?.email || s.lead?.email));
  else if (status === 'ready') sessions = sessions.filter((s) => Boolean(s.ready));
  else if (status === 'completed') sessions = sessions.filter((s) => Boolean(s.completed));
  else if (status === 'live' || status === 'active') sessions = sessions.filter((s) => s.status === 'active');
  if (q) {
    sessions = sessions.filter((s) => {
      const flow = store.getFlow(s.flowId);
      return [
        s.id,
        s.visitor?.id || '',
        s.visitor?.email || s.lead?.email || '',
        s.visitor?.name || s.lead?.name || '',
        s.visitor?.company || '',
        s.source?.utm_source || '',
        s.page || '',
        s.summary || '',
        s.branchLabel || s.branch || '',
        flow?.name || '',
        flow?.slug || '',
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }
  if (sort === 'longest') sessions.sort((a, b) => (b.durationSeconds || 0) - (a.durationSeconds || 0));
  else if (sort === 'rating') sessions.sort((a, b) => (b.rating || 0) - (a.rating || 0));
  else sessions.sort((a, b) => String(b.startedAt || b.createdAt).localeCompare(String(a.startedAt || a.createdAt)));

  const rows = sessions.map((s) => {
    const summary: any = sessionSummary(s);
    const intelligence = summary.intelligence || sessionIntelligence(s);
    return {
      id: summary.id,
      demo_id: summary.demo_id,
      demo: summary.demo,
      demo_name: summary.demo_name || '',
      status: summary.status,
      start_time: summary.start_time,
      length_seconds: summary.length_seconds,
      visitor_id: s.visitor?.id || '',
      visitor_email: summary.visitor_email || '',
      visitor_name: s.visitor?.name || s.lead?.name || '',
      company: s.visitor?.company || '',
      source: JSON.stringify(s.source || {}),
      page: summary.page || '',
      branch: summary.branch || '',
      branch_label: summary.branch_label || '',
      task: summary.task || '',
      language: summary.language || '',
      rating: summary.rating ?? '',
      completed: summary.completed ? 'yes' : 'no',
      ready: summary.ready === null || summary.ready === undefined ? '' : summary.ready ? 'yes' : 'no',
      intelligence_score: intelligence.score,
      intelligence_intent: intelligence.intent,
      summary: summary.summary || '',
    };
  });
  const columns = Object.keys(rows[0] || {
    id: '',
    demo_id: '',
    demo: '',
    demo_name: '',
    status: '',
    start_time: '',
    length_seconds: '',
    visitor_id: '',
    visitor_email: '',
    visitor_name: '',
    company: '',
    source: '',
    page: '',
    branch: '',
    branch_label: '',
    task: '',
    language: '',
    rating: '',
    completed: '',
    ready: '',
    intelligence_score: '',
    intelligence_intent: '',
    summary: '',
  });
  const csv = [columns.join(','), ...rows.map((row) => columns.map((col) => csvCell((row as any)[col])).join(','))].join('\n');
  const jsonSessions = sessions.map((s) => ({
    ...sessionSummary(s),
    ...(includeTranscript ? { conversation: s.transcript } : {}),
  }));
  return {
    format,
    count: sessions.length,
    columns,
    csv,
    json: {
      exportedAt: new Date().toISOString(),
      count: sessions.length,
      filters: {
        demo: query?.demo ? String(query.demo) : null,
        status: status || null,
        q: q || null,
        from: query?.from || null,
        to: query?.to || null,
        sort,
      },
      sessions: jsonSessions,
    },
  };
}

async function sendSessionExport(req: any, reply: any, query: any) {
  try {
    const result = sessionsExportForReq(teamIdFor(req), query);
    const fileName = `remona-sessions-${new Date().toISOString().slice(0, 10)}.${result.format}`;
    audit(req, 'sessions.exported', `${result.count} session(s) as ${result.format}`);
    if (result.format === 'csv') {
      return reply
        .header('Content-Type', 'text/csv; charset=utf-8')
        .header('Content-Disposition', `attachment; filename="${fileName}"`)
        .send(result.csv);
    }
    return reply
      .header('Content-Disposition', `attachment; filename="${fileName}"`)
      .send(result.json);
  } catch (err) {
    return reply.code((err as any).statusCode || 400).send({ error: (err as Error).message });
  }
}

function funnelsForReq(teamId: string | undefined, query: any) {
  const demoKey = query?.demo ? String(query.demo) : '';
  const demo = demoKey ? store.findFlow(demoKey, teamId) : undefined;
  if (demoKey && !demo) throw Object.assign(new Error('No demo with that id in your account.'), { statusCode: 404 });
  const daysRaw = Number(query?.days);
  const days = Number.isFinite(daysRaw) && daysRaw > 0 ? Math.min(3650, Math.round(daysRaw)) : 30;
  const cutoff = Date.now() - days * 86_400_000;
  const sessions = store
    .allSessions(teamId)
    .filter((s) => !s.team && (!demo || s.flowId === demo.id) && new Date(s.createdAt).getTime() >= cutoff);
  const groupBy = normalizeFunnelGroupBy(query?.groupBy);
  return {
    generatedAt: new Date().toISOString(),
    demo: demo?.slug || demo?.token || null,
    days,
    groupBy,
    totals: buildFunnel(sessions),
    cohorts: buildFunnelCohorts(sessions, groupBy),
  };
}

function buildInsights(query: any, teamId?: string) {
  const demoKey = query?.demo ? String(query.demo) : '';
  const demo = demoKey ? store.findFlow(demoKey, teamId) : undefined;
  if (demoKey && !demo) throw Object.assign(new Error('No demo with that id in your account.'), { statusCode: 404 });
  const daysRaw = Number(query?.days);
  const days = Number.isFinite(daysRaw) && daysRaw > 0 ? Math.min(3650, Math.round(daysRaw)) : 30;
  const cutoff = Date.now() - days * 86_400_000;
  const sessions = store
    .allSessions(teamId)
    .filter((s) => !s.team && (!demo || s.flowId === demo.id) && new Date(s.createdAt).getTime() >= cutoff);
  const completed = sessions.filter((s) => s.completed || s.status === 'ended');
  const totalSeconds = completed.reduce((a, s) => a + (s.durationSeconds || 0), 0);
  const emails = sessions.filter((s) => Boolean(s.visitor?.email || s.lead?.email)).length;
  const ready = sessions.filter((s) => Boolean(s.ready)).length;
  const rated = sessions.filter((s) => typeof s.rating === 'number');
  const ratingsDist: Record<string, number> = { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 };
  for (const s of rated) ratingsDist[String(Math.round(s.rating!))] = (ratingsDist[String(Math.round(s.rating!))] || 0) + 1;

  const dayKeys: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86_400_000);
    dayKeys.push(d.toISOString().slice(0, 10));
  }
  const byDayMap = new Map(dayKeys.map((k) => [k, { date: k, sessions: 0, minutes: 0, emails: 0 }]));
  for (const s of sessions) {
    const key = new Date(s.startedAt || s.createdAt).toISOString().slice(0, 10);
    const row = byDayMap.get(key);
    if (!row) continue;
    row.sessions += 1;
    row.minutes = Math.round((row.minutes + (s.durationSeconds || 0) / 60) * 10) / 10;
    if (s.visitor?.email || s.lead?.email) row.emails += 1;
  }

  const byDemoMap = new Map<string, any>();
  for (const s of sessions) {
    let row = byDemoMap.get(s.flowId);
    if (!row) {
      const f = store.getFlow(s.flowId, teamId);
      row = {
        demo_id: s.flowId,
        name: f?.name || s.flowId,
        sessions: 0,
        completed: 0,
        minutes: 0,
        emails: 0,
        ready: 0,
        ratings: [] as number[],
      };
      byDemoMap.set(s.flowId, row);
    }
    row.sessions += 1;
    if (s.completed || s.status === 'ended') row.completed += 1;
    row.minutes = Math.round((row.minutes + (s.durationSeconds || 0) / 60) * 10) / 10;
    if (s.visitor?.email || s.lead?.email) row.emails += 1;
    if (s.ready) row.ready += 1;
    if (typeof s.rating === 'number') row.ratings.push(s.rating);
  }
  const byDemo = [...byDemoMap.values()]
    .map((r) => {
      const { ratings, ...rest } = r;
      return {
        ...rest,
        avg_rating: ratings.length ? Math.round((ratings.reduce((a: number, b: number) => a + b, 0) / ratings.length) * 10) / 10 : null,
      };
    })
    .sort((a, b) => b.sessions - a.sessions);

  const bySourceMap = new Map<string, any>();
  for (const s of sessions) {
    const source =
      s.source?.utm_source ||
      s.source?.utm_medium ||
      s.source?.utm_campaign ||
      s.page ||
      'direct';
    let row = bySourceMap.get(source);
    if (!row) {
      row = { source, sessions: 0, completed: 0, minutes: 0, emails: 0 };
      bySourceMap.set(source, row);
    }
    row.sessions += 1;
    if (s.completed || s.status === 'ended') row.completed += 1;
    row.minutes = Math.round((row.minutes + (s.durationSeconds || 0) / 60) * 10) / 10;
    if (s.visitor?.email || s.lead?.email) row.emails += 1;
  }
  const bySource = [...bySourceMap.values()].sort((a, b) => b.sessions - a.sessions).slice(0, 20);

  const byPageMap = new Map<string, any>();
  for (const s of sessions) {
    const page = s.page || 'unknown';
    let row = byPageMap.get(page);
    if (!row) {
      row = { page, sessions: 0, completed: 0, minutes: 0, emails: 0 };
      byPageMap.set(page, row);
    }
    row.sessions += 1;
    if (s.completed || s.status === 'ended') row.completed += 1;
    row.minutes = Math.round((row.minutes + (s.durationSeconds || 0) / 60) * 10) / 10;
    if (s.visitor?.email || s.lead?.email) row.emails += 1;
  }
  const byPage = [...byPageMap.values()].sort((a, b) => b.sessions - a.sessions).slice(0, 20);

  const maxScreens = sessions.reduce((m, s) => Math.max(m, s.screensReached?.length || 0), 0);
  const dropoff = Array.from({ length: maxScreens }, (_, i) => ({
    step: i + 1,
    sessions: sessions.filter((s) => (s.screensReached?.length || 0) > i).length,
  }));
  const exitMap = new Map<string, number>();
  for (const s of sessions) {
    const list = s.screensReached || [];
    if (!list.length) continue;
    const last = list[list.length - 1];
    exitMap.set(last, (exitMap.get(last) || 0) + 1);
  }
  const exitScreens = [...exitMap.entries()]
    .map(([screen, sessions]) => ({ screen, sessions }))
    .sort((a, b) => b.sessions - a.sessions)
    .slice(0, 15);

  const findings = store
    .allFindings(teamId)
    .filter((f) => !f.mergedInto && (!demo || f.demoId === demo.id) && new Date(f.createdAt).getTime() >= cutoff);
  const recordings = sessions.filter((s) => s.recording?.status === 'ready').length;
  const avgScreens = completed.length
    ? Math.round((completed.reduce((a, s) => a + (s.screensReached?.length || 0), 0) / completed.length) * 10) / 10
    : 0;
  const variantRows = (['A', 'B'] as const).map((variant) => {
    const rows = sessions.filter((s) => s.variant === variant);
    const done = rows.filter((s) => s.completed || s.status === 'ended').length;
    const led = rows.filter((s) => Boolean(s.visitor?.email || s.lead?.email)).length;
    const ratedRows = rows.filter((s) => typeof s.rating === 'number');
    return {
      variant,
      sessions: rows.length,
      completed: done,
      minutes: Math.round((rows.reduce((a, s) => a + (s.durationSeconds || 0), 0) / 60) * 10) / 10,
      emails: led,
      completion_rate: rows.length ? Math.round((done / rows.length) * 1000) / 10 : 0,
      lead_rate: rows.length ? Math.round((led / rows.length) * 1000) / 10 : 0,
      average_rating: ratedRows.length
        ? Math.round((ratedRows.reduce((a, s) => a + (s.rating || 0), 0) / ratedRows.length) * 10) / 10
        : null,
      funnel: buildFunnel(rows),
    };
  });
  const byVariant = variantRows.filter((r) => r.sessions > 0);
  const sourceSessionRows = (label: string) =>
    sessions.filter(
      (s) =>
        (s.source?.utm_source || s.source?.utm_medium || s.source?.utm_campaign || s.page || 'direct') === label
    );
  const funnelBySource = bySource.slice(0, 5).map((row) => ({ source: row.source, ...buildFunnel(sourceSessionRows(row.source)) }));
  const abEvaluation = demo ? evaluateAbExperiment(demo, store.allSessions(teamId)) : null;

  return {
    demo: demo ? demo.slug || demo.token : null,
    days,
    sessions_started: sessions.length,
    sessions_completed: completed.length,
    minutes: Math.round((totalSeconds / 60) * 10) / 10,
    average_length_seconds: completed.length ? Math.round(totalSeconds / completed.length) : 0,
    emails_left: emails,
    qualifying: sessions.filter((s) => Array.isArray(s.answers) && s.answers.length > 0).length,
    ready,
    completion_rate: sessions.length ? Math.round((completed.length / sessions.length) * 1000) / 10 : 0,
    lead_rate: sessions.length ? Math.round((emails / sessions.length) * 1000) / 10 : 0,
    average_screens: avgScreens,
    recordings,
    average_rating: rated.length
      ? Math.round((rated.reduce((a, s) => a + (s.rating || 0), 0) / rated.length) * 10) / 10
      : null,
    rating_count: rated.length,
    ratings: ratingsDist,
    funnel: buildFunnel(sessions),
    funnel_by_variant: byVariant.map((row) => ({ variant: row.variant, ...row.funnel })),
    funnel_by_source: funnelBySource,
    ab: abEvaluation,
    by_day: [...byDayMap.values()],
    by_demo: byDemo,
    by_source: bySource,
    by_page: byPage,
    by_variant: byVariant,
    dropoff,
    exit_screens: exitScreens,
    findings: {
      total: findings.length,
      open: findings.filter((f) => !f.handled).length,
      handled: findings.filter((f) => f.handled).length,
    },
  };
}

function reportFrequencyPeriodMs(frequency: ReportFrequency | undefined): number {
  if (frequency === 'daily') return 86_400_000;
  if (frequency === 'monthly') return 30 * 86_400_000;
  return 7 * 86_400_000;
}

function reportDue(team: Team, now = Date.now()): boolean {
  const reporting = team.reporting;
  if (!reporting?.enabled) return false;
  const last = reporting.lastSentAt || reporting.lastAttemptAt;
  if (!last) return true;
  const at = new Date(last).getTime();
  if (!Number.isFinite(at)) return true;
  return now - at >= reportFrequencyPeriodMs(reporting.frequency);
}

function buildTeamReport(team: Team, days: number) {
  const insights = buildInsights({ days }, team.id);
  const openFindings = store.listFindings({ teamId: team.id, includeHandled: false }).slice(0, 5);
  return {
    generatedAt: new Date().toISOString(),
    team: { id: team.id, name: team.name, plan: team.plan },
    days,
    sessionsStarted: insights.sessions_started,
    sessionsCompleted: insights.sessions_completed,
    completionRate: insights.completion_rate,
    leadRate: insights.lead_rate,
    emailsCaptured: insights.emails_left,
    ready: insights.ready,
    averageRating: insights.average_rating,
    funnel: insights.funnel,
    byDemo: (insights.by_demo || []).slice(0, 5).map((row: any) => ({
      id: row.demo_id,
      name: row.name,
      sessions: row.sessions,
      completed: row.completed,
      emails: row.emails,
    })),
    bySource: (insights.by_source || []).slice(0, 5),
    openFindings: insights.findings?.open ?? 0,
    topFindings: openFindings.map((finding) => ({
      kind: finding.kind,
      text: finding.text,
      timesSeen: finding.timesSeen,
    })),
    ab: insights.ab
      ? { winner: insights.ab.winner, leader: insights.ab.leader, reason: insights.ab.reason }
      : null,
  };
}

function reportText(report: ReturnType<typeof buildTeamReport>, frequency: ReportFrequency): string {
  const funnel = report.funnel;
  const lines = [
    `Remona ${frequency} report — ${report.team.name}`,
    `Generated: ${report.generatedAt} · look-back: ${report.days} day(s)`,
    '',
    `Sessions: ${report.sessionsStarted} started, ${report.sessionsCompleted} completed (${report.completionRate}%)`,
    `Leads: ${report.leadRate}% lead capture (${report.emailsCaptured} emails) · ${report.ready} ready for a call`,
    `Average rating: ${report.averageRating !== null ? `${report.averageRating}★` : '—'}`,
    '',
    `Funnel: Started ${funnel.started} → Engaged ${funnel.engaged} → Completed ${funnel.completed} → Email ${funnel.email} → Ready ${funnel.ready}`,
    ...funnel.stages.map(
      (stage) => `  ${stage.label}: ${stage.count} (${stage.rate_from_start}% of started${stage.key === 'started' ? '' : `, ${stage.conversion_from_previous}% from previous, ${stage.dropoff} dropped`})`
    ),
    '',
    'Top demos:',
    ...(report.byDemo.length
      ? report.byDemo.map((row) => `  ${row.name}: ${row.sessions} session(s), ${row.completed} completed, ${row.emails} email(s)`)
      : ['  No demo sessions in this period.']),
    '',
    'Top sources:',
    ...(report.bySource.length
      ? report.bySource.map((row) => `  ${row.source}: ${row.sessions} session(s), ${row.completed} completed, ${row.emails} email(s)`)
      : ['  No source data in this period.']),
    '',
    `Open findings: ${report.openFindings}`,
    ...report.topFindings.map((finding) => `  - [${finding.kind}] ${finding.text.slice(0, 160)} (seen ${finding.timesSeen}×)`),
    ...(report.ab ? [`A/B: ${report.ab.reason}`] : []),
  ];
  return lines.join('\n');
}

async function sendTeamReport(
  team: Team,
  opts: { days?: number; trigger?: 'manual' | 'scheduled' } = {}
): Promise<{
  ok: boolean;
  report: ReturnType<typeof buildTeamReport>;
  deliveries: Array<{ provider: 'email' | 'webhook' | 'none'; ok: boolean; detail?: string }>;
  reporting: TeamReporting | undefined;
}> {
  const reporting = team.reporting || {};
  const frequency: ReportFrequency = reporting.frequency === 'daily' || reporting.frequency === 'monthly' ? reporting.frequency : 'weekly';
  const defaultDays = frequency === 'monthly' ? 30 : frequency === 'weekly' ? 7 : 1;
  const days = Math.max(1, Math.min(365, Math.round(Number(opts.days ?? reporting.days ?? defaultDays) || defaultDays)));
  const report = buildTeamReport(team, days);
  const subject = `Remona ${frequency} report — ${team.name}`;
  const text = reportText(report, frequency);
  const deliveries: Array<{ provider: 'email' | 'webhook' | 'none'; ok: boolean; detail?: string }> = [];

  if (reporting.email) {
    if (!emailConfigured()) {
      deliveries.push({ provider: 'email', ok: false, detail: 'Email is not configured (set RESEND_API_KEY and EMAIL_FROM).' });
    } else {
      const sent = await sendEmailDraft(
        { to: reporting.email, subject, body: text, createdAt: new Date().toISOString() },
        config.publicUrl || undefined
      );
      deliveries.push({ provider: 'email', ok: sent.ok, ...(sent.detail ? { detail: sent.detail } : {}) });
    }
  }
  if (reporting.webhookUrl) {
    if (config.offline) {
      deliveries.push({ provider: 'webhook', ok: false, detail: 'Offline mode blocks report webhooks.' });
    } else {
      try {
        const res = await fetch(reporting.webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ event: 'report', trigger: opts.trigger || 'manual', report }),
          signal: AbortSignal.timeout(8000),
        });
        if (res.ok) deliveries.push({ provider: 'webhook', ok: true, detail: `HTTP ${res.status}` });
        else {
          const body = await res.text().catch(() => '');
          deliveries.push({ provider: 'webhook', ok: false, detail: `HTTP ${res.status}: ${body.slice(0, 200)}` });
        }
      } catch (err) {
        deliveries.push({ provider: 'webhook', ok: false, detail: (err as Error).message || String(err) });
      }
    }
  }
  if (!reporting.email && !reporting.webhookUrl) {
    deliveries.push({ provider: 'none', ok: false, detail: 'No report destination configured (email or webhookUrl).' });
  }
  const ok = deliveries.some((delivery) => delivery.ok);
  const at = new Date().toISOString();
  const nextReporting: TeamReporting = {
    ...reporting,
    lastAttemptAt: at,
    ...(ok ? { lastSentAt: at, lastStatus: 'sent' as const, lastError: '' } : { lastStatus: 'failed' as const, lastError: deliveries.map((delivery) => `${delivery.provider}: ${delivery.detail || 'failed'}`).join('; ').slice(0, 400) }),
  };
  store.updateTeam(team.id, { reporting: nextReporting });
  store.addAudit(
    team.id,
    undefined,
    ok ? 'report.sent' : 'report.failed',
    `${frequency} · ${days}d · ${deliveries.map((delivery) => `${delivery.provider}:${delivery.ok ? 'ok' : 'failed'}`).join(', ')}`
  );
  return { ok, report, deliveries, reporting: store.getTeam(team.id)?.reporting };
}

async function runDueReports() {
  for (const team of store.listTeams()) {
    if (!reportDue(team)) continue;
    try {
      await sendTeamReport(team, { trigger: 'scheduled' });
    } catch (err) {
      app.log.error({ err, team: team.id }, 'scheduled report failed');
    }
  }
}

function maybeEvaluateAbWinner(flowId: string, teamId?: string) {
  const flow = store.getFlow(flowId, teamId);
  if (!flow?.ab?.enabled) return null;
  const sessions = store.allSessions(flow.teamId).filter((session) => session.flowId === flow.id);
  const evaluation = evaluateAbExperiment(flow, sessions);
  if (flow.ab.autoWinner && !flow.ab.winner && evaluation.ready && evaluation.leader) {
    const winnerAt = new Date().toISOString();
    const winnerReason = evaluation.reason;
    const updated = store.updateFlow(
      flow.id,
      { ab: { ...flow.ab, winner: evaluation.leader, winnerAt, winnerReason } },
      flow.teamId
    );
    if (updated) {
      return {
        flow: updated,
        applied: true,
        evaluation: { ...evaluation, winner: evaluation.leader, winnerAt, winnerReason },
      };
    }
  }
  return { flow, applied: false, evaluation };
}

function dealStage(value: any): DealStage {
  return value === 'won' ? 'won' : value === 'lost' ? 'lost' : 'open';
}

function dealInputFromBody(body: any, teamId: string | undefined) {
  const b = body || {};
  const session = b.sessionId ? store.getSession(String(b.sessionId), teamId) : undefined;
  if (b.sessionId && !session) throw Object.assign(new Error('session not found'), { statusCode: 404 });
  const flow = session ? store.getFlow(session.flowId, teamId) : b.demoId ? store.findFlow(String(b.demoId), teamId) : undefined;
  if (b.demoId && !flow) throw Object.assign(new Error('demo not found'), { statusCode: 404 });
  const amount = Number(b.amount);
  if (!Number.isFinite(amount) || amount < 0) throw Object.assign(new Error('amount must be a non-negative number'), { statusCode: 400 });
  const email = b.email || session?.visitor?.email || session?.lead?.email || undefined;
  const name = b.name || session?.visitor?.name || session?.lead?.name || undefined;
  const company = b.company || session?.visitor?.company || undefined;
  const derivedSource =
    session?.source?.utm_source || session?.source?.utm_campaign || session?.source?.utm_medium || undefined;
  return {
    teamId,
    ...(session ? { sessionId: session.id } : {}),
    ...(flow ? { demoId: flow.id } : {}),
    ...(session?.visitor?.id ? { visitorId: session.visitor.id } : {}),
    ...(email ? { email: String(email).trim() } : {}),
    ...(name ? { name: String(name).trim() } : {}),
    ...(company ? { company: String(company).trim() } : {}),
    amount,
    currency: String(b.currency || session?.source?.currency || 'USD').toUpperCase().slice(0, 8),
    stage: dealStage(b.stage),
    ...(b.source ? { source: String(b.source).slice(0, 120) } : derivedSource ? { source: String(derivedSource).slice(0, 120) } : {}),
    ...(session?.page ? { page: session.page } : b.page ? { page: String(b.page).slice(0, 300) } : {}),
    ...(session?.linkCode ? { linkCode: session.linkCode } : b.linkCode ? { linkCode: String(b.linkCode) } : {}),
    ...(b.note ? { note: String(b.note) } : {}),
  };
}

function attributionForReq(req: any, teamId: string | undefined, query: any) {
  const daysRaw = Number(query?.days);
  const days = Number.isFinite(daysRaw) && daysRaw > 0 ? Math.min(365, Math.round(daysRaw)) : 90;
  return buildRevenueAttribution(store.listDeals(teamId), store.listFlows(true, teamId), days);
}

function learningPlanForReq(req: any, teamId: string | undefined, query: any) {
  const demoKey = query?.demo ? String(query.demo) : '';
  const flow = demoKey ? store.findFlow(demoKey, teamId) : undefined;
  if (demoKey && !flow) throw Object.assign(new Error('No demo with that id in your account.'), { statusCode: 404 });
  const daysRaw = Number(query?.days);
  const days = Number.isFinite(daysRaw) && daysRaw > 0 ? Math.min(365, Math.round(daysRaw)) : 30;
  const sessions = store.allSessions(teamId);
  const findings = store.listFindings({ teamId, demoId: flow?.id, includeHandled: false });
  return buildLearningPlan(flow, sessions, findings, days);
}

function authorized(req: any, reply: any, required: 'read' | 'write' = 'read'): boolean {
  const header = String(req.headers?.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const key = store.findApiKey(token);
  const oauth = key ? undefined : store.findOAuthAccessToken(token);
  if (!key && !oauth) {
    if (String(req.url || '').startsWith('/mcp/dashboard')) {
      reply.header('WWW-Authenticate', `Bearer resource_metadata="${baseFor(req)}/.well-known/oauth-protected-resource/mcp/dashboard"`);
    } else if (String(req.url || '').startsWith('/mcp')) {
      reply.header('WWW-Authenticate', `Bearer resource_metadata="${baseFor(req)}/.well-known/oauth-protected-resource"`);
    }
    reply.code(401).send({ error: 'Authentication required: send an API key or an MCP OAuth access token as Bearer.' });
    return false;
  }
  (req as any).apiTeamId = key ? key.teamId : oauth!.teamId;
  (req as any).apiScope = key ? key.scope || 'write' : oauth!.scope;
  (req as any).apiAuthKind = key ? 'key' : 'oauth';
  (req as any).apiUserId = oauth?.userId;
  if (required === 'write' && ((req as any).apiScope || 'write') !== 'write') {
    reply.code(403).send({ error: 'This token is read-only.' });
    return false;
  }
  return true;
}

function bad(reply: any, message: string) {
  return reply.code(400).send({ error: message });
}

function mapSnakeToCamel(body: any): Record<string, any> {
  const map: Record<string, string> = {
    target_url: 'targetUrl',
    allowed_origins: 'allowedOrigins',
    knowledge_urls: 'knowledgeUrls',
    max_minutes: 'maxMinutes',
    voice_profile_id: 'voiceProfileId',
    stt_hotwords: 'sttHotwords',
    brand_color: 'brandColor',
    brand_accent: 'brandAccent',
    brand_tagline: 'brandTagline',
    brand_logo: 'brandLogo',
    video_template: 'videoTemplate',
    video_music: 'videoMusic',
    video_language: 'videoLanguage',
    max_sessions_per_day: 'maxSessionsPerDay',
    ask_email: 'askEmail',
    cta_label: 'ctaLabel',
    cta_url: 'ctaUrl',
    agent_mode: 'agentMode',
    listed: 'listed',
    golden_questions: 'goldenQuestions',
    self_heal: 'selfHeal',
  };
  const known = new Set([
    'name',
    'product',
    'audience',
    'goal',
    'opening',
    'headline',
    'presenter',
    'targetUrl',
    'allowedOrigins',
    'knowledge',
    'knowledgeUrls',
    'links',
    'steps',
    'branches',
    'mode',
    'status',
    'sandbox',
    'screens',
    'language',
    'voiceProfileId',
    'pronunciations',
    'sttHotwords',
    'brandColor',
    'brandAccent',
    'brandTagline',
    'brandLogo',
    'videoTemplate',
    'videoMusic',
    'videoLanguage',
    'maxMinutes',
    'maxSessionsPerDay',
    'askEmail',
    'theme',
    'ctaLabel',
    'ctaUrl',
    'ab',
    'agentMode',
    'listed',
    'goldenQuestions',
    'selfHeal',
    'marketplace',
    'qualify',
    'slug',
  ]);
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(body || {})) {
    const key = map[k] || k;
    if (known.has(key)) out[key] = v;
  }
  return out;
}

function validateFlowPatch(patch: Record<string, any>, teamId?: string): Record<string, any> {
  const out = { ...patch };
  const stringFields = ['name', 'product', 'audience', 'goal', 'opening', 'headline', 'presenter', 'language', 'theme', 'ctaLabel', 'ctaUrl', 'slug', 'targetUrl', 'brandColor', 'brandAccent', 'brandTagline', 'brandLogo', 'videoTemplate'];
  for (const f of stringFields) {
    if (out[f] !== undefined && typeof out[f] !== 'string') throw new Error(`${f} must be a string`);
  }
  if (out.targetUrl !== undefined) {
    try {
      const u = new URL(out.targetUrl);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('bad protocol');
    } catch {
      throw new Error('targetUrl must be a valid http(s) URL');
    }
  }
  if (out.knowledge !== undefined) {
    if (typeof out.knowledge !== 'string') throw new Error('knowledge must be text');
    if (out.knowledge.length > 60_000) throw new Error('knowledge must be 60,000 characters or fewer');
  }
  if (out.links !== undefined) {
    if (!Array.isArray(out.links)) throw new Error('links must be a list');
    if (out.links.length > 30) throw new Error('links may list at most 30 pages');
    out.links = out.links.map((l: any) => {
      if (!l || typeof l.label !== 'string' || typeof l.url !== 'string') {
        throw new Error('each link needs a label and a url');
      }
      return { label: l.label.trim(), url: l.url.trim() } satisfies LinkCard;
    });
  }
  if (out.screens !== undefined) {
    if (!Array.isArray(out.screens)) throw new Error('screens must be a list');
    if (out.screens.length > 60) throw new Error('screens may list at most 60 screens');
  }
  if (out.knowledgeUrls !== undefined) {
    if (!Array.isArray(out.knowledgeUrls)) throw new Error('knowledge_urls must be a list');
    if (out.knowledgeUrls.length > 8) throw new Error('knowledge_urls may list at most 8 pages');
    out.knowledgeUrls = out.knowledgeUrls.map((u: any) => String(u));
  }
  if (out.maxMinutes !== undefined) {
    const n = Number(out.maxMinutes);
    if (!Number.isInteger(n) || n < 1 || n > 20) throw new Error('max_minutes must be a whole number from 1 to 20');
    out.maxMinutes = n;
  }
  if (out.maxSessionsPerDay !== undefined) {
    const n = Number(out.maxSessionsPerDay);
    if (!Number.isInteger(n) || n < 1 || n > 500) {
      throw new Error('max_sessions_per_day must be a whole number from 1 to 500');
    }
    out.maxSessionsPerDay = n;
  }
  if (out.askEmail !== undefined) out.askEmail = Boolean(out.askEmail);
  if (out.listed !== undefined) out.listed = Boolean(out.listed);
  if (out.goldenQuestions !== undefined) {
    if (out.goldenQuestions === null) {
      out.goldenQuestions = undefined;
    } else if (!Array.isArray(out.goldenQuestions)) {
      throw new Error('goldenQuestions must be a list of { question, expected?, mustInclude?, mustNotInclude? }');
    } else {
      if (out.goldenQuestions.length > 50) throw new Error('goldenQuestions may list at most 50 questions');
      for (const item of out.goldenQuestions) {
        if (!item || typeof item !== 'object' || typeof item.question !== 'string' || !item.question.trim()) {
          throw new Error('Each golden question needs a non-empty question string');
        }
        if (item.expected !== undefined && typeof item.expected !== 'string') throw new Error('golden question expected must be a string');
        for (const key of ['mustInclude', 'mustNotInclude'] as const) {
          if (item[key] !== undefined && (!Array.isArray(item[key]) || item[key].some((v: any) => typeof v !== 'string'))) {
            throw new Error(`golden question ${key} must be a list of strings`);
          }
        }
      }
      out.goldenQuestions = normalizeGoldenQuestions(out.goldenQuestions);
    }
  }
  if (out.marketplace !== undefined && out.marketplace !== null) {
    if (typeof out.marketplace !== 'object' || Array.isArray(out.marketplace)) throw new Error('marketplace must be an object or null');
    const m = out.marketplace as any;
    const normalized: Record<string, any> = {};
    if (typeof m.category === 'string' && m.category.trim()) normalized.category = m.category.trim().slice(0, 40);
    if (typeof m.description === 'string' && m.description.trim()) normalized.description = m.description.trim().slice(0, 600);
    if (typeof m.author === 'string' && m.author.trim()) normalized.author = m.author.trim().slice(0, 120);
    if (m.tags !== undefined && !Array.isArray(m.tags)) throw new Error('marketplace.tags must be a list of strings');
    if (Array.isArray(m.tags)) {
      const tags = [...new Set(m.tags.map((tag: any) => String(tag || '').trim().slice(0, 30)).filter(Boolean))].slice(0, 10);
      if (tags.length) normalized.tags = tags;
    }
    if (m.featured !== undefined) normalized.featured = Boolean(m.featured);
    if (m.teamCatalog !== undefined) normalized.teamCatalog = Boolean(m.teamCatalog);
    if (m.installs !== undefined) {
      const installs = Number(m.installs);
      if (!Number.isFinite(installs) || installs < 0) throw new Error('marketplace.installs must be a non-negative number');
      normalized.installs = Math.round(installs);
    }
    if (Object.keys(normalized).length && normalized.installs === undefined) normalized.installs = 0;
    out.marketplace = Object.keys(normalized).length ? normalized : null;
  }
  if (out.selfHeal !== undefined) {
    if (out.selfHeal === null) {
      out.selfHeal = undefined;
    } else if (typeof out.selfHeal !== 'object' || Array.isArray(out.selfHeal)) {
      throw new Error('selfHeal must be an object or null');
    } else if (out.selfHeal.webhookUrl && !/^https?:\/\//i.test(String(out.selfHeal.webhookUrl))) {
      throw new Error('selfHeal.webhookUrl must be a valid http(s) URL');
    }
  }
  if (out.status !== undefined) {
    if (!['active', 'paused', 'archived'].includes(out.status)) {
      throw new Error('status must be active, paused or archived');
    }
  }
  if (out.mode !== undefined && !['live', 'mapped'].includes(out.mode)) {
    throw new Error('mode must be live or mapped');
  }
  if (out.theme !== undefined && !['light', 'dark'].includes(out.theme)) {
    throw new Error('theme must be light or dark');
  }
  if (out.videoTemplate !== undefined && !['clean', 'bold', 'minimal'].includes(out.videoTemplate)) {
    throw new Error('video_template must be clean, bold or minimal');
  }
  if (out.videoMusic !== undefined && !['none', 'soft', 'upbeat'].includes(out.videoMusic)) {
    throw new Error('video_music must be none, soft or upbeat');
  }
  if (out.videoLanguage !== undefined && typeof out.videoLanguage !== 'string') {
    throw new Error('video_language must be a string');
  }
  if (out.sandbox !== undefined && out.sandbox !== null) {
    if (typeof out.sandbox !== 'object' || Array.isArray(out.sandbox)) throw new Error('sandbox must be an object');
    out.sandbox = { ...(out.sandbox as SandboxSettings) };
    const sb = out.sandbox as SandboxSettings;
    if (sb.perVisitor !== undefined) sb.perVisitor = Boolean(sb.perVisitor);
    for (const [key, label] of [
      ['allocateUrl', 'Sandbox allocate URL'],
      ['releaseUrl', 'Sandbox release URL'],
    ] as const) {
      if (sb[key] === undefined) continue;
      const raw = String(sb[key] || '').trim();
      if (!raw) {
        delete sb[key];
        continue;
      }
      try {
        const parsed = new URL(raw);
        if (!/^https?:$/.test(parsed.protocol)) throw new Error('protocol');
        sb[key] = raw;
      } catch {
        throw new Error(`${label} must be a valid http(s) URL`);
      }
    }
  }
  if (out.qualify !== undefined && out.qualify !== null) {
    if (typeof out.qualify !== 'object' || Array.isArray(out.qualify)) throw new Error('qualify must be an object or null');
    const q = out.qualify as any;
    if (!Array.isArray(q.questions) || q.questions.length < 1 || q.questions.length > 5) {
      throw new Error('qualify.questions must hold 1 to 5 questions');
    }
  }
  if (out.agentMode !== undefined) {
    if (!['auto', 'llm', 'scripted', 'hybrid'].includes(String(out.agentMode))) {
      throw new Error('agentMode must be auto, llm, scripted or hybrid');
    }
  }
  if (out.ab !== undefined && out.ab !== null) {
    if (typeof out.ab !== 'object' || Array.isArray(out.ab)) throw new Error('ab must be an object or null');
    const a = out.ab as any;
    for (const key of ['openingB', 'ctaLabelB', 'ctaUrlB']) {
      if (a[key] !== undefined && typeof a[key] !== 'string') throw new Error(`ab.${key} must be a string`);
    }
    const url = String(a.ctaUrlB || '').trim();
    if (url) {
      try {
        const u = new URL(url);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('bad protocol');
      } catch {
        throw new Error('ab.ctaUrlB must be a valid http(s) URL');
      }
    }
    const nextAb: FlowAb = {
      enabled: Boolean(a.enabled),
      openingB: String(a.openingB || '').trim() || undefined,
      ctaLabelB: String(a.ctaLabelB || '').trim() || undefined,
      ctaUrlB: url || undefined,
    };
    if (a.autoWinner !== undefined) nextAb.autoWinner = Boolean(a.autoWinner);
    if (a.minSessions !== undefined && a.minSessions !== '') {
      const n = Number(a.minSessions);
      if (!Number.isFinite(n) || n < 2 || n > 1000) throw new Error('ab.minSessions must be between 2 and 1000');
      nextAb.minSessions = Math.round(n);
    }
    if (a.minLift !== undefined && a.minLift !== '') {
      const n = Number(a.minLift);
      if (!Number.isFinite(n) || n < 0 || n > 100) throw new Error('ab.minLift must be between 0 and 100');
      nextAb.minLift = Math.round(n);
    }
    if (a.metric !== undefined && a.metric !== '') {
      if (a.metric !== 'completion' && a.metric !== 'lead') throw new Error('ab.metric must be completion or lead');
      nextAb.metric = a.metric;
    }
    if (a.winner !== undefined) {
      if (a.winner !== null && a.winner !== 'A' && a.winner !== 'B') throw new Error('ab.winner must be A, B or null');
      nextAb.winner = a.winner;
    }
    if (a.winnerAt !== undefined) nextAb.winnerAt = String(a.winnerAt || '') || undefined;
    if (a.winnerReason !== undefined) nextAb.winnerReason = String(a.winnerReason || '').slice(0, 500) || undefined;
    if (a.startedAt !== undefined) nextAb.startedAt = String(a.startedAt || '') || undefined;
    if (nextAb.enabled && !nextAb.startedAt) nextAb.startedAt = new Date().toISOString();
    out.ab = nextAb;
  }
  if (out.pronunciations !== undefined && out.pronunciations !== null) {
    if (!Array.isArray(out.pronunciations)) throw new Error('pronunciations must be a list of {from,to}');
    if (out.pronunciations.length > 100) throw new Error('pronunciations may list at most 100 entries');
    out.pronunciations = out.pronunciations.map((p: any) => {
      if (!p || typeof p.from !== 'string' || typeof p.to !== 'string' || !p.from.trim() || !p.to.trim()) {
        throw new Error('each pronunciation needs non-empty from and to text');
      }
      return { from: p.from.trim().slice(0, 80), to: p.to.trim().slice(0, 160) };
    });
  }
  if (out.sttHotwords !== undefined && out.sttHotwords !== null) {
    if (!Array.isArray(out.sttHotwords)) throw new Error('stt_hotwords must be a list of words/phrases');
    if (out.sttHotwords.length > 50) throw new Error('stt_hotwords may list at most 50 entries');
    out.sttHotwords = out.sttHotwords
      .map((w: any) => String(w || '').trim().slice(0, 80))
      .filter(Boolean);
  }
  if (out.voiceProfileId !== undefined) {
    if (typeof out.voiceProfileId !== 'string') throw new Error('voice_profile_id must be a string');
    const id = out.voiceProfileId.trim();
    if (id && !store.getVoiceProfile(id, teamId)) throw new Error('voice profile not found');
    out.voiceProfileId = id || undefined;
  }
  if (out.steps !== undefined && !Array.isArray(out.steps)) throw new Error('steps must be a list');
  if (out.branches !== undefined) {
    if (!Array.isArray(out.branches)) throw new Error('branches must be a list');
    if (out.branches.length > 8) throw new Error('branches may list at most 8 paths');
    out.branches = out.branches
      .filter((b: any) => b && typeof b === 'object')
      .slice(0, 8)
      .map((b: any, i: number) => ({
        id: String(b.id || `branch-${i + 1}`).trim().slice(0, 40) || `branch-${i + 1}`,
        label: String(b.label || `Option ${i + 1}`).trim().slice(0, 120) || `Option ${i + 1}`,
        ...(b.description ? { description: String(b.description).trim().slice(0, 400) } : {}),
        ...(b.task ? { task: String(b.task).trim().slice(0, 200) } : {}),
        ...(b.opening ? { opening: String(b.opening).slice(0, 2000) } : {}),
        ...(Array.isArray(b.steps) ? { steps: b.steps } : {}),
        ...(b.screenId ? { screenId: String(b.screenId).trim().slice(0, 80) } : {}),
        ...(b.url && /^https?:\/\//i.test(String(b.url)) ? { url: String(b.url).trim().slice(0, 1000) } : {}),
      }));
  }
  return out;
}

async function readKnowledgeUrls(urls: string[]): Promise<{ text: string; urls: string[]; errors: string[] }> {
  const list = urls.map((u) => String(u).trim()).filter(Boolean);
  if (list.length > 8) throw new Error('knowledge_urls may list at most 8 pages');
  const results = await readUrlsText(list, 8);
  let text = '';
  const okUrls: string[] = [];
  const errors: string[] = [];
  for (const r of results) {
    if (r.error) {
      errors.push(`${r.url}: ${r.error}`);
      continue;
    }
    okUrls.push(r.url);
    text += `${text ? '\n\n' : ''}# ${r.url}\n${r.text}`;
  }
  return { text, urls: okUrls, errors };
}

async function applyKnowledgeUrls(flow: Flow, patch: Record<string, any>) {
  if (patch.knowledgeUrls === undefined) return patch;
  const urls = patch.knowledgeUrls as string[];
  if (!urls.length) return patch;
  const { text } = await readKnowledgeUrls(urls);
  const current = patch.knowledge !== undefined ? String(patch.knowledge) : flow.knowledge;
  const combined = `${current}${current && text ? '\n\n' : ''}${text}`;
  if (combined.length > 60_000) throw new Error('knowledge must be 60,000 characters or fewer');
  patch.knowledge = combined;
  const existing = new Set(flow.knowledgeUrls);
  patch.knowledgeUrls = [...new Set([...existing, ...urls])];
  return patch;
}

async function createFlowFromBody(body: any, teamId?: string): Promise<Flow> {
  const mapped = mapSnakeToCamel(body);
  if (!mapped.name) throw new Error('name is required');
  const sandboxUrl = mapped.sandbox && typeof mapped.sandbox === 'object' ? mapped.sandbox.url : undefined;
  const targetUrl = mapped.targetUrl || sandboxUrl;
  if (!targetUrl) throw new Error('targetUrl is required');
  const patch = validateFlowPatch({ ...mapped, targetUrl }, teamId);
  let knowledge = patch.knowledge || '';
  let knowledgeUrls: string[] = [];
  if (Array.isArray(patch.knowledgeUrls) && patch.knowledgeUrls.length) {
    const { text, urls } = await readKnowledgeUrls(patch.knowledgeUrls);
    knowledge += `${knowledge && text ? '\n\n' : ''}${text}`;
    knowledgeUrls = urls;
    if (knowledge.length > 60_000) throw new Error('knowledge must be 60,000 characters or fewer');
  }
  return store.createFlow({
    ...patch,
    teamId,
    name: patch.name,
    targetUrl,
    knowledge,
    knowledgeUrls,
    steps: Array.isArray(patch.steps) ? patch.steps : [],
  } as any);
}

async function updateFlowFromBody(flow: Flow, body: any, teamId?: string): Promise<Flow> {
  const mapped = mapSnakeToCamel(body);
  let patch = validateFlowPatch(mapped, teamId);
  if (patch.targetUrl) {
    if (patch.allowedOrigins === undefined) {
      try {
        patch.allowedOrigins = [new URL(patch.targetUrl).origin];
      } catch {
        /* validated above */
      }
    }
    if (patch.sandbox === undefined && flow.sandbox && (!flow.sandbox.url || flow.sandbox.url === flow.targetUrl)) {
      patch.sandbox = { ...flow.sandbox, url: patch.targetUrl };
    }
  }
  if (patch.sandbox === null) {
    patch = { ...patch, sandbox: { url: flow.sandbox?.url || flow.targetUrl }, mode: 'mapped' };
  }
  if (patch.marketplace !== undefined) {
    if (patch.marketplace === null) {
      patch.marketplace = undefined;
    } else {
      patch.marketplace = { ...(patch.marketplace as any), installs: flow.marketplace?.installs || 0 };
    }
  }
  if (patch.listed === true) patch.privateFork = false;
  if (patch.ab) {
    const prev = flow.ab;
    const next = { ...(patch.ab as FlowAb) };
    if (prev?.enabled && prev.startedAt) next.startedAt = prev.startedAt;
    else if (next.enabled && !next.startedAt) next.startedAt = new Date().toISOString();
    const experimentChanged =
      !prev ||
      prev.openingB !== next.openingB ||
      prev.ctaLabelB !== next.ctaLabelB ||
      prev.ctaUrlB !== next.ctaUrlB ||
      prev.metric !== next.metric ||
      prev.minSessions !== next.minSessions ||
      prev.minLift !== next.minLift;
    if (next.enabled && prev?.winner && !experimentChanged && next.winner === undefined) {
      next.winner = prev.winner;
      if (prev.winnerAt) next.winnerAt = prev.winnerAt;
      if (prev.winnerReason) next.winnerReason = prev.winnerReason;
    } else if (experimentChanged || !next.enabled) {
      if (next.winner === undefined) delete next.winner;
      delete next.winnerAt;
      delete next.winnerReason;
    }
    patch.ab = next;
  }
  patch = await applyKnowledgeUrls(flow, patch);
  const updated = store.updateFlow(flow.id, patch as any, teamId);
  if (!updated) throw new Error('flow not found');
  return updated;
}

function dailyLimitReached(flow: Flow): boolean {
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  const count = store
    .allSessions()
    .filter((s) => s.flowId === flow.id && new Date(s.createdAt).getTime() >= start.getTime()).length;
  return count >= flow.maxSessionsPerDay;
}

/* ------------------------------ config / health ------------------------------ */

app.get('/api/health', async (req) => ({
  ok: true,
  offline: config.offline,
  outbound: config.offline ? 'blocked' : 'allowed',
  llmConfigured: llmConfigured(),
  model: llmConfigured() ? config.llm.model : null,
  apiKeyConfigured: Boolean(config.apiKey) || store.listApiKeys(teamIdFor(req)).length > 0,
  demos: store.listFlows(true, teamIdFor(req)).length,
  tts: ttsInfo(),
  crm: {
    webhook: Boolean(config.leadWebhookUrl),
    changeWebhook: Boolean(config.changeWebhookUrl),
    hubspot: hubspotConfigured(),
    pipedrive: pipedriveConfigured(),
    salesforce: salesforceConfigured(),
    intercom: intercomConfigured(),
    monday: mondayConfigured(),
    email: Boolean(config.resendApiKey && config.emailFrom),
    slack: slackConfigured(),
  },
  auth: { required: store.authRequired(), users: store.listUsers().length },
  scim: { configured: Boolean(config.scimToken), teamId: scimTeam()?.id || null },
  postgres: store.postgresEnabled(),
  postgresSync: { intervalMs: config.pgSyncIntervalMs, ...store.postgresStats() },
  billing: {
    stripe: stripeConfigured(),
    metering: stripeMeteringConfigured(),
    meterEventName: config.stripeMeterEventName,
    tokenMetering: stripeTokenMeteringConfigured(),
    tokenMeterEventName: config.stripeTokenMeterEventName,
    seatMetering: stripeSeatSyncConfigured(),
  },
  stt: { configured: sttConfigured(), enabled: await sttAvailable(), engine: sttCloudInfo().configured ? 'cloud+whisper' : 'whisper', cloud: sttCloudInfo() },
  tracing: { requestIdHeader: 'x-request-id' },
  alerting: alertStats(),
  monitoring: {
    uptimeSeconds: Math.round(process.uptime()),
    memoryMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
    errorsTotal: store.listErrors(300).length,
    errors24h: store.listErrors(300).filter((e) => Date.now() - new Date(e.at).getTime() < 86_400_000).length,
  },
  retention: { days: config.retentionDays },
  reports: { intervalMs: config.reportIntervalMs },
  residency: { region: config.dataRegion },
  rateLimit: { enabled: config.rateLimitEnabled, backend: config.rateLimitBackend },
  queue: { video: videoQueueStatus() },
  meetingBot: {
    enabled: config.meetingBotEnabled,
    intervalMs: config.meetingBotIntervalMs,
    joinTimeoutMs: config.meetingBotJoinTimeoutMs,
    features: { chat: true, audio: true, screenShare: true, transcribe: sttConfigured() },
  },
  media: { objectStorage: objectStorageInfo() },
}));

app.get('/api/queue', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  return { video: videoQueueStatus() };
});

app.post('/api/stt', { bodyLimit: 12 * 1024 * 1024 }, async (req, reply) => {
  const body = (req.body || {}) as any;
  if (typeof body.audio !== 'string' || !body.audio) return bad(reply, 'audio (base64) is required');
  let audio: Buffer;
  try {
    audio = Buffer.from(body.audio, 'base64');
  } catch {
    return bad(reply, 'audio must be base64');
  }
  if (audio.length < 80) return bad(reply, 'audio is too short');
  if (audio.length > 8 * 1024 * 1024) return bad(reply, 'audio is too large (max 8 MB)');
  if (!(await sttAvailable())) {
    return reply.code(503).send({ error: 'Local Whisper STT is not reachable (start whisper-server on WHISPER_URL).' });
  }
  try {
    const flow = body.flow ? store.findFlow(String(body.flow)) : undefined;
    const hotwords = flow?.sttHotwords?.length ? flow.sttHotwords : config.sttHotwords;
    const result = await transcribeAudio(
      audio,
      String(body.mime || 'audio/webm'),
      body.language ? String(body.language) : undefined,
      hotwords
    );
    return { ok: true, text: result.text, language: result.language || null };
  } catch (err) {
    return reply.code(502).send({ error: (err as Error).message });
  }
});

const TRANSPARENT_GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64');

app.get('/api/track/open/:name', async (req, reply) => {
  const name = String((req.params as any).name || '');
  const token = name.replace(/\.gif$/i, '');
  const session = store.findSessionByTrackingToken(token);
  if (session) {
    store.recordEmailEvent(session.id, { type: 'open' });
  }
  return reply
    .header('Content-Type', 'image/gif')
    .header('Cache-Control', 'no-store')
    .send(TRANSPARENT_GIF);
});

app.get('/api/track/click/:token', async (req, reply) => {
  const token = String((req.params as any).token || '');
  const session = store.findSessionByTrackingToken(token);
  const target = String(((req.query || {}) as any).url || '');
  if (!/^https?:\/\//i.test(target)) return bad(reply, 'url must be http(s)');
  if (session) store.recordEmailEvent(session.id, { type: 'click', url: target });
  return reply.code(302).header('Location', target).send();
});

app.get('/api/track/unsubscribe/:token', async (req, reply) => {
  const token = String((req.params as any).token || '');
  const session = store.findSessionByTrackingToken(token);
  if (session) store.recordEmailEvent(session.id, { type: 'unsubscribe' });
  return reply
    .header('Content-Type', 'text/html; charset=utf-8')
    .send(
      '<!doctype html><html><body style="font-family:system-ui;padding:32px"><h1>Unsubscribed</h1><p>You will not receive further follow-up emails from this demo.</p></body></html>'
    );
});

/* ------------------------------ MCP OAuth 2.0 (authorization code + PKCE) ------------------------------ */

type PendingOAuth = {
  id: string;
  clientId: string;
  clientName: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  scope: 'read' | 'write';
  userId?: string;
  userName?: string;
  teamId: string;
  createdAt: number;
};
const pendingOAuth = new Map<string, PendingOAuth>();
const oauthSweep = setInterval(() => {
  for (const [id, req] of pendingOAuth) {
    if (Date.now() - req.createdAt > 15 * 60_000) pendingOAuth.delete(id);
  }
}, 60_000);
if (typeof oauthSweep.unref === 'function') oauthSweep.unref();

function h(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
function oauthUrl(req: any): string {
  return baseFor(req).replace(/\/$/, '');
}
function oauthScope(raw: unknown): 'read' | 'write' {
  const s = String(raw || '').toLowerCase();
  if (s === 'read' || s === 'readonly' || s === 'read-only') return 'read';
  return 'write';
}
function appendQuery(url: string, params: Record<string, string | undefined>): string {
  try {
    const u = new URL(url);
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== '') u.searchParams.set(k, v);
    }
    return u.toString();
  } catch {
    return url;
  }
}
function oauthError(reply: any, status: number, error: string, description: string) {
  return reply.code(status).header('Cache-Control', 'no-store').send({ error, error_description: description });
}
function oauthAuthPage(opts: {
  clientName: string;
  workspaceName: string;
  scope: 'read' | 'write';
  pendingId: string;
  needLogin: boolean;
  userName?: string;
  error?: string;
  email?: string;
}): string {
  const loginBlock = opts.needLogin
    ? `<form method="post" action="/oauth/authorize" class="oauth-form">
        <input type="hidden" name="request_id" value="${h(opts.pendingId)}" />
        <input type="hidden" name="action" value="login" />
        <label>Email<input type="email" name="email" required autocomplete="username" value="${h(opts.email || '')}" /></label>
        <label>Password<input type="password" name="password" required autocomplete="current-password" /></label>
        ${opts.error ? `<div class="oauth-err">${h(opts.error)}</div>` : ''}
        <button class="oauth-btn primary" type="submit">Continue</button>
      </form>`
    : `<div class="oauth-who">Signed in as <strong>${h(opts.userName || 'workspace owner')}</strong></div>
      <form method="post" action="/oauth/authorize" class="oauth-actions">
        <input type="hidden" name="request_id" value="${h(opts.pendingId)}" />
        <button class="oauth-btn primary" type="submit" name="action" value="approve">Authorize access</button>
        <button class="oauth-btn" type="submit" name="action" value="deny">Deny</button>
      </form>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Authorize MCP client — Remona</title><link rel="icon" href="/favicon.svg" type="image/svg+xml" /><link rel="stylesheet" href="/fonts/fonts.css" />
<style>
  body{margin:0;background:#f4f0e6;color:#1e211c;font-family:'IBM Plex Sans','Segoe UI',sans-serif;line-height:1.5}
  main{max-width:520px;margin:0 auto;padding:48px 22px 60px}
  .brand{display:flex;align-items:center;gap:9px;font-family:'Newsreader',Georgia,serif;font-size:24px;font-weight:600;letter-spacing:-.03em;margin-bottom:32px}
  .mark{width:10px;height:10px;border-radius:2px;background:#a84a24}
  .card{background:#fffdf7;border:1px solid rgba(30,33,28,.14);border-radius:6px;padding:28px}
  .kicker{font-family:'IBM Plex Mono',monospace;font-size:10px;text-transform:uppercase;letter-spacing:.1em;color:#a84a24;margin-bottom:10px}
  h1{font-family:'Newsreader',Georgia,serif;font-weight:500;font-size:34px;line-height:1.08;letter-spacing:-.03em;margin:0 0 12px}
  p{color:#3b3f37;font-size:14px;margin:0 0 12px}
  .scope{font-family:'IBM Plex Mono',monospace;font-size:11px;background:#ebe4d6;border:1px solid rgba(30,33,28,.12);border-radius:3px;padding:3px 6px}
  .oauth-form{display:flex;flex-direction:column;gap:13px;margin-top:18px}
  .oauth-form label{display:flex;flex-direction:column;gap:5px;font-family:'IBM Plex Mono',monospace;font-size:10px;text-transform:uppercase;letter-spacing:.06em;color:#64695e}
  .oauth-form input{font-family:'IBM Plex Sans',sans-serif;font-size:13.5px;padding:10px;border:1px solid rgba(30,33,28,.26);border-radius:4px;background:#fffdf7;color:#1e211c;outline:none}
  .oauth-form input:focus{border-color:#1e211c;box-shadow:0 0 0 2px rgba(30,33,28,.08)}
  .oauth-actions{display:flex;gap:9px;margin-top:20px}
  .oauth-btn{font-family:'IBM Plex Sans',sans-serif;font-size:13px;font-weight:500;border:1px solid rgba(30,33,28,.26);background:#fffdf7;color:#1e211c;border-radius:4px;padding:10px 16px;cursor:pointer}
  .oauth-btn:hover{background:#ebe4d6}
  .oauth-btn.primary{background:#1e211c;border-color:#1e211c;color:#f4f0e6}
  .oauth-btn.primary:hover{background:#30342c}
  .oauth-who{font-size:13px;color:#3b3f37;margin-top:14px}
  .oauth-err{background:#f6e4de;border:1px solid #dfb7ac;color:#8f2f1e;border-radius:4px;padding:8px 10px;font-size:12px}
  .fine{font-size:11px;color:#64695e;margin-top:18px}
</style></head><body><main>
  <div class="brand"><img src="/logo.svg" alt="Remona" style="height:24px;width:auto;display:block" /></div>
  <div class="card">
    <div class="kicker">MCP authorization</div>
    <h1>Authorize ${h(opts.clientName)}</h1>
    <p><strong>${h(opts.clientName)}</strong> wants to connect to Remona workspace <strong>${h(opts.workspaceName)}</strong> through MCP.</p>
    <p>Requested access: <span class="scope">${opts.scope === 'write' ? 'read + write (create/update demos, findings, links)' : 'read only'}</span></p>
    ${loginBlock}
    <p class="fine">You can revoke this connection later from the dashboard API keys / OAuth tokens, or by signing out. Remona never shares your password with the client.</p>
  </div>
</main></body></html>`;
}

app.get('/.well-known/oauth-authorization-server', async (req) => {
  const issuer = oauthUrl(req);
  return {
    issuer,
    authorization_endpoint: `${issuer}/oauth/authorize`,
    token_endpoint: `${issuer}/oauth/token`,
    registration_endpoint: `${issuer}/oauth/register`,
    revocation_endpoint: `${issuer}/oauth/revoke`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['none'],
    code_challenge_methods_supported: ['S256'],
    scopes_supported: ['read', 'write'],
    bearer_methods_supported: ['header'],
  };
});

const oauthProtectedResource = async (req: any) => {
  const issuer = oauthUrl(req);
  return {
    resource: `${issuer}/mcp`,
    authorization_servers: [issuer],
    scopes_supported: ['read', 'write'],
    bearer_methods_supported: ['header'],
  };
};
app.get('/.well-known/oauth-protected-resource', oauthProtectedResource);
app.get('/.well-known/oauth-protected-resource/mcp', oauthProtectedResource);
app.get('/.well-known/oauth-protected-resource/mcp/dashboard', async (req) => {
  const issuer = oauthUrl(req);
  return {
    resource: `${issuer}/mcp/dashboard`,
    authorization_servers: [issuer],
    scopes_supported: ['read', 'write'],
    bearer_methods_supported: ['header'],
  };
});

app.post('/oauth/register', async (req, reply) => {
  const body = (req.body || {}) as any;
  const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris.map((u: any) => String(u).trim()).filter(Boolean) : [];
  if (!uris.length) return oauthError(reply, 400, 'invalid_redirect_uri', 'redirect_uris must contain at least one URL.');
  if (uris.length > 20) return oauthError(reply, 400, 'invalid_redirect_uri', 'Too many redirect URIs.');
  for (const uri of uris) {
    try {
      const u = new URL(uri);
      if (!['http:', 'https:'].includes(u.protocol)) throw new Error('bad protocol');
    } catch {
      return oauthError(reply, 400, 'invalid_redirect_uri', `Invalid redirect URI: ${uri}`);
    }
  }
  if (body.token_endpoint_auth_method && body.token_endpoint_auth_method !== 'none') {
    return oauthError(reply, 400, 'invalid_client_metadata', 'Only public clients (token_endpoint_auth_method=none) are supported.');
  }
  const client = store.createOAuthClient(String(body.client_name || 'MCP client'), uris);
  return reply.code(201).send({
    client_id: client.id,
    client_name: client.name,
    redirect_uris: client.redirectUris,
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
    client_id_issued_at: Math.floor(new Date(client.createdAt).getTime() / 1000),
  });
});

app.get('/oauth/authorize', async (req, reply) => {
  const q = (req.query || {}) as any;
  const clientId = String(q.client_id || '');
  const client = store.getOAuthClient(clientId);
  if (!client) return reply.code(400).send({ error: 'invalid_client', error_description: 'Unknown OAuth client.' });
  const redirectUri = String(q.redirect_uri || '');
  if (!redirectUri || !client.redirectUris.includes(redirectUri)) {
    return reply.code(400).send({ error: 'invalid_redirect_uri', error_description: 'redirect_uri is not registered for this client.' });
  }
  const state = String(q.state || '');
  if (String(q.response_type || '') !== 'code') {
    return reply.redirect(appendQuery(redirectUri, { error: 'unsupported_response_type', state }));
  }
  const codeChallenge = String(q.code_challenge || '');
  if (!codeChallenge || String(q.code_challenge_method || '') !== 'S256') {
    return reply.redirect(appendQuery(redirectUri, { error: 'invalid_request', error_description: 'PKCE S256 is required', state }));
  }
  const scope = oauthScope(q.scope);
  const pendingId = randomBytes(18).toString('base64url');
  const authUser = (req as any).authUser as User | undefined;
  let userId = authUser?.id;
  let userName = authUser?.name;
  let teamId = authUser ? teamIdFor(req) : '';
  if (!store.authRequired()) {
    teamId = store.getTeam()?.id || 'team-default';
    userName = authUser?.name || store.getTeam()?.name || 'workspace owner';
  } else if (!authUser) {
    teamId = '';
  }
  pendingOAuth.set(pendingId, {
    id: pendingId,
    clientId: client.id,
    clientName: client.name,
    redirectUri,
    state,
    codeChallenge,
    scope,
    ...(userId ? { userId } : {}),
    ...(userName ? { userName } : {}),
    teamId,
    createdAt: Date.now(),
  });
  const needLogin = store.authRequired() && !userId;
  const workspaceName = teamId ? store.getTeam(teamId)?.name || 'Remona' : 'Remona';
  return reply.type('text/html; charset=utf-8').send(
    oauthAuthPage({
      clientName: client.name,
      workspaceName,
      scope,
      pendingId,
      needLogin,
      userName,
    })
  );
});

app.post('/oauth/authorize', async (req, reply) => {
  const body = (req.body || {}) as any;
  const pending = pendingOAuth.get(String(body.request_id || ''));
  if (!pending) return reply.code(400).send({ error: 'invalid_request', error_description: 'Authorization request expired. Restart the connection from your MCP client.' });
  const action = String(body.action || '');
  const client = store.getOAuthClient(pending.clientId);
  if (!client) return reply.code(400).send({ error: 'invalid_client' });
  const workspaceName = (pending.teamId ? store.getTeam(pending.teamId)?.name : store.getTeam()?.name) || 'Remona';
  if (action === 'login') {
    if (!store.authRequired()) {
      return reply.redirect('/oauth/authorize', 303);
    }
    const email = String(body.email || '').trim().toLowerCase();
    const user = store.findUserByEmail(email);
    if (!user || !verifyPassword(String(body.password || ''), user.passwordHash)) {
      return reply.type('text/html; charset=utf-8').send(
        oauthAuthPage({
          clientName: client.name,
          workspaceName,
          scope: pending.scope,
          pendingId: pending.id,
          needLogin: true,
          error: 'Email or password is incorrect.',
          email,
        })
      );
    }
    store.touchUserLogin(user.id);
    pending.userId = user.id;
    pending.userName = user.name;
    pending.teamId = user.teamId;
    const teamName = store.getTeam(user.teamId)?.name || 'Remona';
    return reply.type('text/html; charset=utf-8').send(
      oauthAuthPage({
        clientName: client.name,
        workspaceName: teamName,
        scope: pending.scope,
        pendingId: pending.id,
        needLogin: false,
        userName: user.name,
      })
    );
  }
  if (action === 'deny') {
    pendingOAuth.delete(pending.id);
    return reply.redirect(appendQuery(pending.redirectUri, { error: 'access_denied', state: pending.state }));
  }
  if (action !== 'approve') return reply.code(400).send({ error: 'invalid_request', error_description: 'Unknown action.' });
  if (store.authRequired() && !pending.userId) {
    return reply.type('text/html; charset=utf-8').send(
      oauthAuthPage({
        clientName: client.name,
        workspaceName,
        scope: pending.scope,
        pendingId: pending.id,
        needLogin: true,
        error: 'Sign in to authorize this connection.',
      })
    );
  }
  const teamId = pending.teamId || store.getTeam()?.id || 'team-default';
  const code = store.createOAuthCode({
    clientId: client.id,
    clientName: client.name,
    redirectUri: pending.redirectUri,
    codeChallenge: pending.codeChallenge,
    ...(pending.userId ? { userId: pending.userId } : {}),
    teamId,
    scope: pending.scope,
  });
  pendingOAuth.delete(pending.id);
  store.addAudit(teamId, pending.userId, 'mcp.oauth_authorized', client.name);
  return reply.redirect(appendQuery(pending.redirectUri, { code: code.code, state: pending.state }));
});

app.post('/oauth/token', async (req, reply) => {
  const body = (req.body || {}) as any;
  reply.header('Cache-Control', 'no-store').header('Pragma', 'no-cache');
  const grantType = String(body.grant_type || '');
  if (grantType === 'authorization_code') {
    const codeValue = String(body.code || '');
    const clientId = String(body.client_id || '');
    const redirectUri = String(body.redirect_uri || '');
    const verifier = String(body.code_verifier || '');
    const code = store.getOAuthCode(codeValue);
    if (!code) return oauthError(reply, 400, 'invalid_grant', 'Unknown authorization code.');
    if (code.usedAt) return oauthError(reply, 400, 'invalid_grant', 'Authorization code was already used.');
    if (new Date(code.expiresAt).getTime() <= Date.now()) return oauthError(reply, 400, 'invalid_grant', 'Authorization code expired.');
    if (code.clientId !== clientId) return oauthError(reply, 400, 'invalid_grant', 'Client does not match the authorization code.');
    if (code.redirectUri !== redirectUri) return oauthError(reply, 400, 'invalid_grant', 'redirect_uri does not match.');
    if (!verifier) return oauthError(reply, 400, 'invalid_request', 'code_verifier is required.');
    const computed = createHash('sha256').update(verifier).digest('base64url');
    if (computed !== code.codeChallenge) return oauthError(reply, 400, 'invalid_grant', 'PKCE verification failed.');
    store.markOAuthCodeUsed(code.code);
    const token = store.createOAuthToken({
      clientId: code.clientId,
      clientName: code.clientName,
      ...(code.userId ? { userId: code.userId } : {}),
      teamId: code.teamId,
      scope: code.scope,
    });
    return {
      access_token: token.accessToken,
      token_type: 'Bearer',
      expires_in: 30 * 86_400,
      refresh_token: token.refreshToken,
      scope: token.scope,
    };
  }
  if (grantType === 'refresh_token') {
    const refreshValue = String(body.refresh_token || '');
    const clientId = String(body.client_id || '');
    const existing = store.findOAuthRefreshToken(refreshValue);
    if (!existing) return oauthError(reply, 400, 'invalid_grant', 'Refresh token is not valid.');
    if (clientId && existing.clientId !== clientId) return oauthError(reply, 400, 'invalid_grant', 'Client does not match the refresh token.');
    store.revokeOAuthRefreshToken(refreshValue);
    const token = store.createOAuthToken({
      clientId: existing.clientId,
      clientName: existing.clientName,
      ...(existing.userId ? { userId: existing.userId } : {}),
      teamId: existing.teamId,
      scope: existing.scope,
    });
    store.addAudit(existing.teamId, existing.userId, 'mcp.oauth_refreshed', existing.clientName || existing.clientId);
    return {
      access_token: token.accessToken,
      token_type: 'Bearer',
      expires_in: 30 * 86_400,
      refresh_token: token.refreshToken,
      scope: token.scope,
    };
  }
  return oauthError(reply, 400, 'unsupported_grant_type', 'Supported grants: authorization_code, refresh_token.');
});

app.post('/oauth/revoke', async (req, reply) => {
  const body = (req.body || {}) as any;
  const token = String(body.token || '');
  if (!store.revokeOAuthAccessToken(token)) store.revokeOAuthRefreshToken(token);
  return reply.header('Cache-Control', 'no-store').send({});
});

/* ------------------------------ auth, team, usage & billing ------------------------------ */

function requireStaff(req: any, reply: any): boolean {
  if (!store.authRequired()) return true;
  const user = (req as any).authUser as User | undefined;
  if (!isStaff(user, reqRole(req))) {
    reply.code(403).send({ error: 'Owner or admin role required.' });
    return false;
  }
  return true;
}

app.get('/api/auth/me', async (req) => authPayload(req));

const pendingOidc = new Map<string, { nonce: string; redirectUri: string; createdAt: number; next: string }>();

app.get('/api/auth/oidc/start', async (req, reply) => {
  if (!oidcConfigured()) return reply.code(404).send({ error: 'OIDC is not configured.' });
  try {
    const discovery = await getOidcDiscovery();
    const state = randomBytes(24).toString('hex');
    const nonce = randomBytes(24).toString('hex');
    const redirectUri = `${baseFor(req)}/api/auth/oidc/callback`;
    const nextRaw = String((req.query as any)?.next || '/admin');
    const next = nextRaw.startsWith('/') && !nextRaw.startsWith('//') ? nextRaw : '/admin';
    for (const [key, value] of pendingOidc) {
      if (Date.now() - value.createdAt > 15 * 60_000) pendingOidc.delete(key);
    }
    pendingOidc.set(state, { nonce, redirectUri, createdAt: Date.now(), next });
    return reply.redirect(buildOidcAuthorizeUrl(discovery, { redirectUri, state, nonce }));
  } catch (err) {
    return reply.code(500).send({ error: `OIDC start failed: ${(err as Error).message}` });
  }
});

app.get('/api/auth/oidc/callback', async (req, reply) => {
  const q = (req.query || {}) as any;
  if (q.error) return reply.redirect('/admin?oidc_error=' + encodeURIComponent(String(q.error)));
  const state = String(q.state || '');
  const pending = state ? pendingOidc.get(state) : undefined;
  if (!pending) return reply.code(400).send({ error: 'OIDC state is invalid or expired.' });
  pendingOidc.delete(state);
  try {
    const discovery = await getOidcDiscovery();
    const claims = await exchangeOidcCode(discovery, {
      code: String(q.code || ''),
      redirectUri: pending.redirectUri,
      nonce: pending.nonce,
    });
    const email = String(claims.email || claims.preferred_username || '').trim().toLowerCase();
    if (!email.includes('@')) return reply.code(400).send({ error: 'OIDC provider did not return an email address.' });
    const domain = email.split('@')[1] || '';
    if (config.oidc.allowedDomains.length && !config.oidc.allowedDomains.includes(domain)) {
      return reply.code(403).send({ error: `Email domain ${domain} is not allowed for OIDC sign-in.` });
    }
    let user = store.findUserByEmail(email);
    if (!user) {
      if (!config.oidc.autoProvision) return reply.code(403).send({ error: 'No account exists for this email.' });
      const name = String(claims.name || claims.preferred_username || email.split('@')[0]).trim().slice(0, 120) || email.split('@')[0];
      const team = store.createTeam(`${name}'s workspace`);
      user = store.createUser({
        email,
        name,
        passwordHash: hashPassword(randomBytes(32).toString('hex')),
        role: 'owner',
        teamId: team.id,
      });
      store.addAudit(team.id, user.id, 'auth.oidc_signup', email);
    }
    const authSession = store.createAuthSession(user.id, 30, user.teamId);
    setAuthCookie(req, reply, authSession.token);
    store.addAudit(user.teamId, user.id, 'auth.oidc_login', email);
    return reply.redirect(pending.next || '/admin');
  } catch (err) {
    return reply.code(400).send({ error: `OIDC sign-in failed: ${(err as Error).message}` });
  }
});

app.post('/api/auth/setup', async (req, reply) => {
  if (store.listUsers().length > 0) {
    return reply.code(403).send({ error: 'Already set up — sign in instead.' });
  }
  const body = (req.body || {}) as any;
  const email = String(body.email || '').trim().toLowerCase();
  if (!email.includes('@')) return bad(reply, 'Valid email is required.');
  const problem = passwordProblem(String(body.password || ''));
  if (problem) return bad(reply, problem);
  const team = store.getTeam();
  if (!team) return reply.code(500).send({ error: 'Team not initialized' });
  if (body.teamName) store.updateTeam(team.id, { name: String(body.teamName).trim().slice(0, 120) });
  const user = store.createUser({
    email,
    name: String(body.name || '').trim() || email.split('@')[0],
    passwordHash: hashPassword(String(body.password)),
    role: 'owner',
    teamId: team.id,
  });
  const authSession = store.createAuthSession(user.id, 30, user.teamId);
  setAuthCookie(req, reply, authSession.token);
  store.addAudit(user.teamId, user.id, 'auth.setup', user.email);
  return reply.code(201).send({
    enabled: true,
    setupRequired: false,
    hasUsers: true,
    authenticated: true,
    user: publicUser(user),
    team: store.getTeam(user.teamId),
  });
});

app.post('/api/auth/signup', async (req, reply) => {
  if (!config.allowSignup) {
    return reply.code(403).send({ error: 'Open signup is disabled. Set REMONA_ALLOW_SIGNUP=on to enable it.' });
  }
  const body = (req.body || {}) as any;
  const email = String(body.email || '').trim().toLowerCase();
  if (!email.includes('@')) return bad(reply, 'Valid email is required.');
  const problem = passwordProblem(String(body.password || ''));
  if (problem) return bad(reply, problem);
  if (store.findUserByEmail(email)) return reply.code(409).send({ error: 'A user with that email already exists.' });
  const teamName = String(body.teamName || `${email.split('@')[0]}'s workspace`).trim().slice(0, 120);
  const team = store.createTeam(teamName);
  const user = store.createUser({
    email,
    name: String(body.name || '').trim() || email.split('@')[0],
    passwordHash: hashPassword(String(body.password)),
    role: 'owner',
    teamId: team.id,
  });
  const authSession = store.createAuthSession(user.id, 30, team.id);
  setAuthCookie(req, reply, authSession.token);
  store.addAudit(team.id, user.id, 'auth.signup', user.email);
  return reply.code(201).send({
    enabled: true,
    setupRequired: false,
    hasUsers: true,
    signupEnabled: true,
    authenticated: true,
    user: publicUser(user),
    team,
  });
});

app.post('/api/auth/login', async (req, reply) => {
  const body = (req.body || {}) as any;
  if (!store.listUsers().length) return reply.code(400).send({ error: 'Set up the owner account first.' });
  const user = store.findUserByEmail(String(body.email || ''));
  if (!user || !verifyPassword(String(body.password || ''), user.passwordHash)) {
    return reply.code(401).send({ error: 'Email or password is incorrect.' });
  }
  if (user.active === false) return reply.code(403).send({ error: 'This account is deactivated. Contact your workspace admin.' });
  store.touchUserLogin(user.id);
  const activeTeam = store.getTeamForUser(user.id);
  const authSession = store.createAuthSession(user.id, 30, activeTeam?.id || user.teamId);
  setAuthCookie(req, reply, authSession.token);
  (req as any).authUser = user;
  (req as any).authTeamId = authSession.activeTeamId || user.teamId;
  (req as any).authRole = store.getMembership(user.id, (req as any).authTeamId)?.role || user.role;
  store.addAudit((req as any).authTeamId, user.id, 'auth.login', user.email);
  return authPayload(req);
});

app.post('/api/auth/logout', async (req, reply) => {
  const token = parseCookies(req.headers?.cookie)[AUTH_COOKIE];
  if (token) store.deleteAuthSession(token);
  clearAuthCookie(reply);
  return { ok: true };
});

app.post('/api/auth/password-reset/request', async (req, reply) => {
  const body = (req.body || {}) as any;
  const email = String(body.email || '').trim().toLowerCase();
  if (!email.includes('@')) return bad(reply, 'Valid email is required.');
  const user = store.findUserByEmail(email);
  const canEmail = emailConfigured();
  if (user) {
    const reset = store.createPasswordReset(user.id, config.passwordResetTtlMinutes);
    const resetUrl = `${baseFor(req)}/admin?reset=${reset.token}`;
    const sent = canEmail ? await sendPasswordResetEmail(user.email, resetUrl, config.passwordResetTtlMinutes) : { ok: false, detail: 'email not configured' };
    store.addAudit(user.teamId, user.id, 'auth.password_reset_requested', sent.ok ? 'email' : 'not emailed');
  }
  // Always the same answer so this endpoint does not reveal which emails have accounts.
  return {
    ok: true,
    emailConfigured: canEmail,
    message: canEmail
      ? 'If an account exists for that email, a password reset link has been sent.'
      : 'Email is not configured on this server. Ask a workspace owner/admin to create a reset link from Team, or configure RESEND_API_KEY and EMAIL_FROM.',
  };
});

app.post('/api/auth/password-reset/confirm', async (req, reply) => {
  const body = (req.body || {}) as any;
  const token = String(body.token || '');
  const problem = passwordProblem(String(body.password || ''));
  if (problem) return bad(reply, problem);
  const user = store.consumePasswordReset(token, hashPassword(String(body.password)));
  if (!user) return reply.code(400).send({ error: 'This reset link is invalid or has expired.' });
  if (user.active === false) return reply.code(403).send({ error: 'This account is deactivated. Contact your workspace admin.' });
  const authSession = store.createAuthSession(user.id, 30, user.teamId);
  setAuthCookie(req, reply, authSession.token);
  (req as any).authUser = user;
  (req as any).authTeamId = authSession.activeTeamId || user.teamId;
  (req as any).authRole = store.getMembership(user.id, (req as any).authTeamId)?.role || user.role;
  store.addAudit(teamIdFor(req), user.id, 'auth.password_reset');
  return { ok: true, ...authPayload(req) };
});

app.post('/api/auth/switch-team', async (req, reply) => {
  const user = (req as any).authUser as User | undefined;
  if (!user) return reply.code(401).send({ error: 'Sign in required.' });
  const teamId = String(((req.body || {}) as any).teamId || '');
  const membership = store.getMembership(user.id, teamId);
  if (!membership) return reply.code(403).send({ error: 'You are not a member of that workspace.' });
  const token = parseCookies(req.headers?.cookie)[AUTH_COOKIE];
  if (!token || !store.setAuthSessionTeam(token, teamId)) {
    return reply.code(401).send({ error: 'Sign in required.' });
  }
  (req as any).authTeamId = teamId;
  (req as any).authRole = membership.role;
  store.addAudit(teamId, user.id, 'workspace.switched', teamId);
  return authPayload(req);
});

app.post('/api/workspaces', async (req, reply) => {
  const user = (req as any).authUser as User | undefined;
  if (!user) return reply.code(401).send({ error: 'Sign in required.' });
  const body = (req.body || {}) as any;
  const name = String(body.name || '').trim().slice(0, 120);
  if (!name) return bad(reply, 'Workspace name is required.');
  const team = store.createTeam(name);
  store.addUserToTeam(user.id, team.id, 'owner');
  const token = parseCookies(req.headers?.cookie)[AUTH_COOKIE];
  if (token) store.setAuthSessionTeam(token, team.id);
  (req as any).authTeamId = team.id;
  (req as any).authRole = 'owner';
  store.addAudit(team.id, user.id, 'workspace.created', name);
  return reply.code(201).send(authPayload(req));
});

app.post('/api/auth/password', async (req, reply) => {
  const user = (req as any).authUser as User | undefined;
  if (!user) return reply.code(401).send({ error: 'Sign in required.' });
  const body = (req.body || {}) as any;
  if (!verifyPassword(String(body.currentPassword || ''), user.passwordHash)) {
    return reply.code(401).send({ error: 'Current password is incorrect.' });
  }
  const problem = passwordProblem(String(body.newPassword || ''));
  if (problem) return bad(reply, problem);
  store.updateUser(user.id, { passwordHash: hashPassword(String(body.newPassword)) });
  store.deletePasswordResetsForUser(user.id);
  const token = parseCookies(req.headers?.cookie)[AUTH_COOKIE];
  store.deleteOtherAuthSessions(user.id, token);
  store.addAudit(teamIdFor(req), user.id, 'auth.password_changed');
  return { ok: true };
});

app.get('/api/team/invites', async (req, reply) => {
  if (!store.authRequired()) return reply.code(400).send({ error: 'Team login is not enabled.' });
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  return {
    invites: store.listTeamInvites(team.id).map((i) => ({
      ...i,
      expired: new Date(i.expiresAt).getTime() <= Date.now(),
      url: `${baseFor(req)}/admin?invite=${i.token}`,
    })),
  };
});

app.post('/api/team/invites', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const user = (req as any).authUser as User;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const body = (req.body || {}) as any;
  const email = body.email ? String(body.email).trim().toLowerCase() : undefined;
  if (email && !email.includes('@')) return bad(reply, 'Valid email is required.');
  const plan = planOf(team.plan);
  const pending = store.listTeamInvites(team.id).filter((i) => !i.usedAt && new Date(i.expiresAt).getTime() > Date.now()).length;
  if (store.listTeamUsers(team.id).length + pending >= plan.seatLimit) {
    return reply.code(402).send({ error: `Seat limit reached for the ${plan.name} plan (${plan.seatLimit}).` });
  }
  const invite = store.createTeamInvite(team.id, {
    email,
    role: invitableRole(body.role),
    createdBy: user.id,
  });
  store.addAudit(team.id, user.id, 'team.invite_created', email || invite.role);
  return reply.code(201).send({ invite, token: invite.token, url: `${baseFor(req)}/admin?invite=${invite.token}` });
});

app.delete('/api/team/invites/:id', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const ok = store.deleteTeamInvite(String((req.params as any).id), team.id);
  if (ok) audit(req, 'team.invite_deleted', String((req.params as any).id));
  return ok ? { ok: true } : reply.code(404).send({ error: 'invite not found' });
});

app.post('/api/auth/accept-invite', async (req, reply) => {
  const body = (req.body || {}) as any;
  const invite = store.findTeamInviteByToken(String(body.token || ''));
  if (!invite) return reply.code(404).send({ error: 'Invite not found.' });
  if (invite.usedAt) return reply.code(409).send({ error: 'Invite was already used.' });
  if (new Date(invite.expiresAt).getTime() <= Date.now()) return reply.code(410).send({ error: 'Invite has expired.' });
  const email = String(invite.email || body.email || '').trim().toLowerCase();
  if (!email.includes('@')) return bad(reply, 'Valid email is required.');
  if (invite.email && body.email && String(body.email).trim().toLowerCase() !== invite.email) {
    return bad(reply, 'This invite is for a different email address.');
  }
  const team = store.getTeam(invite.teamId);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const plan = planOf(team.plan);
  const existing = store.findUserByEmail(email);
  if (existing) {
    if (store.getMembership(existing.id, team.id)) {
      return reply.code(409).send({ error: 'You are already a member of this workspace.' });
    }
    const authed = (req as any).authUser as User | undefined;
    const sameUser = authed && authed.id === existing.id;
    if (!sameUser && !verifyPassword(String(body.password || ''), existing.passwordHash)) {
      return reply.code(409).send({
        error: 'A user with that email already exists. Sign in with this account password to join this workspace.',
      });
    }
    if (store.listTeamUsers(team.id).length >= plan.seatLimit) {
      return reply.code(402).send({ error: `Seat limit reached for the ${plan.name} plan (${plan.seatLimit})` });
    }
    store.addUserToTeam(existing.id, team.id, invite.role);
    store.markTeamInviteUsed(invite.token, existing.id);
    const cookieToken = parseCookies(req.headers?.cookie)[AUTH_COOKIE];
    if (!sameUser || !cookieToken || !store.getAuthSession(cookieToken)) {
      const authSession = store.createAuthSession(existing.id, 30, team.id);
      setAuthCookie(req, reply, authSession.token);
    } else {
      store.setAuthSessionTeam(cookieToken, team.id);
    }
    (req as any).authUser = existing;
    (req as any).authTeamId = team.id;
    (req as any).authRole = invite.role;
    store.addAudit(team.id, existing.id, 'team.invite_accepted', existing.email);
    await syncTeamSeats(store.getTeam(team.id) || team);
    return { ...authPayload(req), user: { ...publicUser(existing), role: invite.role }, team: store.getTeam(team.id) || team };
  }
  const problem = passwordProblem(String(body.password || ''));
  if (problem) return bad(reply, problem);
  if (store.listTeamUsers(team.id).length >= plan.seatLimit) {
    return reply.code(402).send({ error: `Seat limit reached for the ${plan.name} plan (${plan.seatLimit})` });
  }
  const user = store.createUser({
    email,
    name: String(body.name || '').trim() || email.split('@')[0],
    passwordHash: hashPassword(String(body.password)),
    role: invite.role,
    teamId: team.id,
  });
  store.markTeamInviteUsed(invite.token, user.id);
  const authSession = store.createAuthSession(user.id, 30, team.id);
  setAuthCookie(req, reply, authSession.token);
  (req as any).authUser = user;
  (req as any).authTeamId = team.id;
  (req as any).authRole = invite.role;
  store.addAudit(team.id, user.id, 'team.invite_accepted', user.email);
  await syncTeamSeats(store.getTeam(team.id) || team);
  return { ...authPayload(req), user: { ...publicUser(user), role: invite.role }, team: store.getTeam(team.id) || team };
});

app.get('/api/audit', async (req, reply) => {
  if (!store.authRequired()) return reply.code(400).send({ error: 'Audit log requires team login.' });
  const user = (req as any).authUser as User;
  const role = reqRole(req);
  if (!user || !(isStaffRole(role) || role === 'analyst')) {
    return reply.code(403).send({ error: 'Owner, admin or analyst role required.' });
  }
  const q = (req.query || {}) as any;
  return { events: store.listAudit(teamIdFor(req), Number(q.limit) || 100) };
});

app.get('/api/audit/export', async (req, reply) => {
  if (!store.authRequired()) return reply.code(400).send({ error: 'Audit export requires team login.' });
  const user = (req as any).authUser as User;
  const role = reqRole(req);
  if (!user || !(isStaffRole(role) || role === 'analyst')) {
    return reply.code(403).send({ error: 'Owner, admin or analyst role required.' });
  }
  const q = (req.query || {}) as any;
  const events = store.exportAudit(teamIdFor(req), {
    ...(q.from ? { from: String(q.from) } : {}),
    ...(q.to ? { to: String(q.to) } : {}),
    ...(q.action ? { action: String(q.action) } : {}),
  });
  const format = String(q.format || 'json').toLowerCase() === 'csv' ? 'csv' : 'json';
  const fileName = `remona-audit-${new Date().toISOString().slice(0, 10)}.${format}`;
  audit(req, 'audit.exported', `${events.length} event(s) as ${format}`);
  if (format === 'csv') {
    const cell = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`;
    const csv = ['at,userId,action,detail', ...events.map((event) => [event.at, event.userId || '', event.action, event.detail || ''].map(cell).join(','))].join('\n');
    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="${fileName}"`)
      .send(csv);
  }
  return reply
    .header('Content-Disposition', `attachment; filename="${fileName}"`)
    .send({ exportedAt: new Date().toISOString(), teamId: teamIdFor(req), count: events.length, events });
});

function cleanupSessionMedia(sessionIds: string[]) {
  if (!sessionIds.length) return;
  const ids = new Set(sessionIds);
  for (const id of sessionIds) {
    const safe = id.replace(/[^a-zA-Z0-9_-]/g, '');
    for (const name of [`${safe}.mp4`, `${safe}.video.mp4`, `${safe}.wav`]) {
      try {
        fs.unlinkSync(path.join(config.dataDir, 'recordings', name));
      } catch {
        /* ignore missing files */
      }
    }
  }
  try {
    for (const job of listVideoJobs()) {
      if (!job.sessionId || !ids.has(job.sessionId)) continue;
      const files = [...(job.outputs || []).map((o) => o.url), ...(job.captionsUrl ? [job.captionsUrl] : [])];
      for (const url of files) {
        try {
          fs.unlinkSync(path.join(config.dataDir, 'videos', path.basename(url)));
        } catch {
          /* ignore */
        }
      }
      try {
        fs.unlinkSync(path.join(config.dataDir, 'videos', `${job.id}.json`));
      } catch {
        /* ignore */
      }
    }
  } catch {
    /* ignore media cleanup failures */
  }
}

app.get('/api/errors', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const q = (req.query || {}) as any;
  return {
    errors: store.listErrors(Number(q.limit) || 100),
    monitoring: {
      uptimeSeconds: Math.round(process.uptime()),
      memoryMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
    },
  };
});

app.delete('/api/errors', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const cleared = store.clearErrors();
  audit(req, 'monitoring.errors_cleared', String(cleared));
  return { ok: true, cleared };
});

app.post('/api/retention/run', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const body = (req.body || {}) as any;
  const team = activeTeamFor(req);
  const fallbackDays = team?.dataRetentionDays !== undefined ? team.dataRetentionDays : config.retentionDays;
  const days = body.days !== undefined ? Number(body.days) : fallbackDays;
  if (!Number.isFinite(days) || days < 1) return bad(reply, 'days must be a number >= 1');
  const cutoff = new Date(Date.now() - days * 86_400_000).toISOString();
  const result = store.pruneSessionsBefore(cutoff, teamIdFor(req));
  cleanupSessionMedia(result.sessionIds);
  const consents = store.pruneConsentsBefore(cutoff, teamIdFor(req));
  audit(req, 'privacy.retention_run', `${result.sessions} sessions and ${consents} consent record(s) older than ${days}d`);
  return { ok: true, days, cutoff, sessions: result.sessions, consents };
});

app.get('/api/privacy/export', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const q = (req.query || {}) as any;
  const email = String(q.email || '').trim().toLowerCase();
  if (!email.includes('@')) return bad(reply, 'Valid email is required.');
  const data = store.exportSessionsByEmail(email, teamIdFor(req));
  const consents = store.consentsForEmail(email, teamIdFor(req));
  audit(req, 'privacy.exported', email);
  return {
    email,
    exportedAt: new Date().toISOString(),
    sessions: data.sessions,
    findings: data.findings,
    consents,
    redaction: store.redactionStats(teamIdFor(req)),
  };
});

app.post('/api/privacy/delete', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const body = (req.body || {}) as any;
  const email = String(body.email || '').trim().toLowerCase();
  if (!email.includes('@')) return bad(reply, 'Valid email is required.');
  const result = store.deleteSessionsByEmail(email, teamIdFor(req));
  cleanupSessionMedia(result.sessionIds);
  const consents = store.deleteConsentsByEmail(email, teamIdFor(req));
  audit(req, 'privacy.deleted', `${email} (${result.sessions} sessions, ${consents} consent record(s))`);
  return { ok: true, email, sessions: result.sessions, consents };
});

const CONSENT_PURPOSES = ['recording', 'transcript', 'ai_processing', 'marketing'] as const;

function privacySettingsPayload(team: Team) {
  return {
    redaction: store.effectiveTeamPrivacy(team.id),
    availableEntities: REDACTION_ENTITIES,
    consentStats: store.consentStats(team.id),
    redactionStats: store.redactionStats(team.id),
    effectiveRetentionDays: team.dataRetentionDays !== undefined ? team.dataRetentionDays : config.retentionDays,
  };
}

function cleanPrivacyEmail(value: unknown): string {
  const email = String(value || '').trim().toLowerCase();
  return email.length <= 240 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '';
}

app.get('/api/privacy/redaction', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  return privacySettingsPayload(team);
});

app.patch('/api/privacy/redaction', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const body = (req.body || {}) as any;
  const patch: any = {};
  for (const key of ['redactionEnabled', 'redactTranscripts', 'redactRecordings', 'requireConsentForRecording'] as const) {
    if (body[key] !== undefined) patch[key] = Boolean(body[key]);
  }
  if (body.redactionEntities !== undefined) {
    if (!Array.isArray(body.redactionEntities)) return bad(reply, 'redactionEntities must be an array.');
    patch.redactionEntities = normalizeRedactionEntities(body.redactionEntities);
  }
  if (body.consentText !== undefined) {
    const text = String(body.consentText || '').trim();
    if (text.length > 2000) return bad(reply, 'consentText must be 2,000 characters or fewer.');
    if (text) patch.consentText = text;
  }
  if (body.consentVersion !== undefined) {
    const version = String(body.consentVersion || '').trim().slice(0, 40);
    if (version) patch.consentVersion = version;
  }
  const updated = store.updateTeam(team.id, { privacy: { ...(team.privacy || {}), ...patch } });
  if (!updated) return reply.code(404).send({ error: 'team not found' });
  audit(
    req,
    'privacy.redaction_updated',
    `enabled=${Boolean(store.effectiveTeamPrivacy(team.id).redactionEnabled)} consentRequired=${Boolean(store.effectiveTeamPrivacy(team.id).requireConsentForRecording)}`
  );
  return privacySettingsPayload(updated);
});

app.post('/api/privacy/redact-sessions', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const sessions = store.allSessions(team.id);
  let redacted = 0;
  let total = 0;
  const entities: Record<string, number> = {};
  for (const session of sessions) {
    const result = store.redactSessionTranscript(session.id, team.id);
    if (!result) continue;
    redacted += 1;
    total += result.total;
    for (const [key, count] of Object.entries(result.counts)) entities[key] = (entities[key] || 0) + count;
  }
  audit(req, 'privacy.redaction_sweep', `${redacted} session(s), ${total} entity(ies)`);
  return { ok: true, sessions: redacted, total, entities, ...privacySettingsPayload(team) };
});

app.get('/api/privacy/consents', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const q = (req.query || {}) as any;
  return {
    consents: store.listConsents(team.id, {
      ...(q.email ? { email: String(q.email) } : {}),
      ...(q.purpose ? { purpose: String(q.purpose) } : {}),
      ...(q.status ? { status: String(q.status) } : {}),
      ...(q.q ? { q: String(q.q) } : {}),
      ...(q.limit ? { limit: Number(q.limit) } : {}),
    }),
    stats: store.consentStats(team.id),
  };
});

app.post('/api/privacy/consents', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const body = (req.body || {}) as any;
  const email = body.subjectEmail ? cleanPrivacyEmail(body.subjectEmail) : '';
  if (body.subjectEmail && !email) return bad(reply, 'Enter a valid subject email.');
  if (!email && !body.sessionId) return bad(reply, 'subjectEmail or sessionId is required.');
  const purpose = String(body.purpose || 'recording') as (typeof CONSENT_PURPOSES)[number];
  if (!CONSENT_PURPOSES.includes(purpose)) return bad(reply, 'purpose must be recording, transcript, ai_processing or marketing.');
  if (body.sessionId) {
    const session = store.getSession(String(body.sessionId), team.id);
    if (!session) return reply.code(404).send({ error: 'Session not found.' });
  }
  let expiresAt: string | undefined;
  if (body.expiresAt) {
    const date = new Date(String(body.expiresAt));
    if (!Number.isFinite(date.getTime())) return bad(reply, 'expiresAt must be a valid date.');
    expiresAt = date.toISOString();
  }
  const statement = body.statement !== undefined ? String(body.statement || '').trim() : undefined;
  if (statement !== undefined && statement.length > 2000) return bad(reply, 'statement must be 2,000 characters or fewer.');
  const record = store.createConsent({
    teamId: team.id,
    purpose,
    ...(body.status === 'revoked' ? { status: 'revoked' as const } : {}),
    ...(email ? { subjectEmail: email } : {}),
    ...(body.subjectName ? { subjectName: String(body.subjectName) } : {}),
    ...(body.subjectCompany ? { subjectCompany: String(body.subjectCompany) } : {}),
    ...(body.sessionId ? { sessionId: String(body.sessionId) } : {}),
    ...(body.demoId ? { demoId: String(body.demoId) } : {}),
    ...(statement ? { statement } : {}),
    ...(body.version ? { version: String(body.version) } : {}),
    method: ['web_form', 'api', 'imported', 'voice'].includes(body.method) ? body.method : 'imported',
    ...(expiresAt ? { expiresAt } : {}),
    ...(body.ip ? { ip: String(body.ip) } : {}),
    ...(body.userAgent ? { userAgent: String(body.userAgent) } : {}),
    ...(body.note ? { note: String(body.note) } : {}),
  });
  store.addAudit(team.id, (req as any).authUser?.id, 'privacy.consent_recorded', `${record.subjectEmail || record.sessionId || record.id} · ${record.purpose}`);
  return reply.code(201).send({ consent: record });
});

app.get('/api/privacy/consents/export', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const q = (req.query || {}) as any;
  const format = String(q.format || 'json').toLowerCase() === 'csv' ? 'csv' : 'json';
  const consents = store.listConsents(team.id, {
    ...(q.email ? { email: String(q.email) } : {}),
    ...(q.purpose ? { purpose: String(q.purpose) } : {}),
    ...(q.status ? { status: String(q.status) } : {}),
    ...(q.q ? { q: String(q.q) } : {}),
    limit: 2000,
  });
  store.addAudit(team.id, (req as any).authUser?.id, 'privacy.consents_exported', `${consents.length} record(s) as ${format}`);
  const fileName = `remona-consents-${new Date().toISOString().slice(0, 10)}.${format}`;
  if (format === 'csv') {
    const cell = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`;
    const header = ['id', 'purpose', 'status', 'subjectEmail', 'subjectName', 'subjectCompany', 'statement', 'version', 'method', 'grantedAt', 'revokedAt', 'expiresAt', 'proofHash', 'token', 'sessionId', 'demoId', 'note'];
    const csv = [
      header.join(','),
      ...consents.map((c) =>
        [c.id, c.purpose, c.status, c.subjectEmail || '', c.subjectName || '', c.subjectCompany || '', c.statement, c.version, c.method, c.grantedAt, c.revokedAt || '', c.expiresAt || '', c.proofHash, c.token, c.sessionId || '', c.demoId || '', c.note || '']
          .map(cell)
          .join(',')
      ),
    ].join('\n');
    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="${fileName}"`)
      .send(csv);
  }
  return reply
    .header('Content-Disposition', `attachment; filename="${fileName}"`)
    .send({ exportedAt: new Date().toISOString(), teamId: team.id, count: consents.length, consents });
});

app.post('/api/privacy/consents/:id/revoke', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const user = (req as any).authUser as User | undefined;
  const record = store.revokeConsent(team.id, String((req.params as any).id || ''), user?.email);
  if (!record) return reply.code(404).send({ error: 'Consent record not found.' });
  store.addAudit(team.id, user?.id, 'privacy.consent_revoked', `${record.subjectEmail || record.sessionId || record.id} · ${record.purpose}`);
  return { consent: record };
});

app.post('/api/sessions/:id/consent', async (req, reply) => {
  const session = store.getSession(String((req.params as any).id || ''));
  if (!session) return reply.code(404).send({ error: 'session not found' });
  const body = (req.body || {}) as any;
  const purpose = String(body.purpose || 'recording') as (typeof CONSENT_PURPOSES)[number];
  if (!CONSENT_PURPOSES.includes(purpose)) return bad(reply, 'purpose must be recording, transcript, ai_processing or marketing.');
  const providedEmail = body.email || body.subjectEmail;
  const email = providedEmail ? cleanPrivacyEmail(providedEmail) : String(session.visitor?.email || session.lead?.email || '').toLowerCase();
  if (providedEmail && !email) return bad(reply, 'Enter a valid email address.');
  const record = store.createConsent({
    teamId: session.teamId,
    purpose,
    subjectEmail: email || undefined,
    subjectName: String(body.name || body.subjectName || session.visitor?.name || session.lead?.name || '') || undefined,
    subjectCompany: String(body.company || body.subjectCompany || session.visitor?.company || '') || undefined,
    sessionId: session.id,
    demoId: session.flowId,
    ...(body.statement ? { statement: String(body.statement) } : {}),
    ...(body.version ? { version: String(body.version) } : {}),
    method: 'web_form',
    ip: String(req.ip || (req as any).socket?.remoteAddress || '').slice(0, 80),
    userAgent: String(req.headers?.['user-agent'] || '').slice(0, 300),
  });
  store.addAudit(session.teamId, undefined, 'privacy.consent_recorded', `${record.subjectEmail || session.id} · ${record.purpose}`);
  return reply.code(201).send({ consent: record, token: record.token });
});

app.get('/api/consents/verify/:token', async (req, reply) => {
  const record = store.findConsentByToken(String((req.params as any).token || ''));
  if (!record) return reply.code(404).send({ error: 'Consent record not found.' });
  const expired = Boolean(record.expiresAt && new Date(record.expiresAt).getTime() <= Date.now());
  return {
    valid: record.status === 'granted' && !expired,
    consent: {
      id: record.id,
      teamId: record.teamId,
      purpose: record.purpose,
      status: record.status,
      subjectEmail: record.subjectEmail || null,
      subjectName: record.subjectName || null,
      subjectCompany: record.subjectCompany || null,
      statement: record.statement,
      version: record.version,
      method: record.method,
      grantedAt: record.grantedAt,
      revokedAt: record.revokedAt || null,
      expiresAt: record.expiresAt || null,
      proofHash: record.proofHash,
      sessionId: record.sessionId || null,
      demoId: record.demoId || null,
    },
  };
});

app.get('/api/privacy/policy', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const effectiveDays = team.dataRetentionDays !== undefined ? team.dataRetentionDays : config.retentionDays;
  const subprocessors: Array<{ category: string; service: string; configured: boolean }> = [
    { category: 'LLM', service: config.llm.baseUrl ? 'OpenAI-compatible LLM endpoint' : 'not configured', configured: llmConfigured() },
    { category: 'Speech-to-text', service: 'Whisper (local or configured endpoint)', configured: sttConfigured() },
    { category: 'Text-to-speech', service: cloudTtsInfo().configured ? `${cloudTtsInfo().provider} cloud TTS` : 'local Kokoro/Piper/ZipVoice/RVC', configured: true },
    { category: 'Payments', service: 'Stripe', configured: stripeConfigured() },
    { category: 'Transactional email', service: 'Resend-compatible email API', configured: emailConfigured() },
    { category: 'Object storage', service: config.s3.endpoint ? 'S3-compatible storage' : 'local disk', configured: Boolean(config.s3.endpoint) },
    { category: 'CRM', service: 'HubSpot / Pipedrive / Salesforce / Intercom / monday.com / webhook', configured: hubspotConfigured() || pipedriveConfigured() || salesforceConfigured() || intercomConfigured() || mondayConfigured() || Boolean(config.leadWebhookUrl) },
    { category: 'Alerting', service: 'Slack incoming webhook', configured: slackConfigured() },
  ];
  return {
    generatedAt: new Date().toISOString(),
    workspace: { id: team.id, name: team.name, plan: team.plan },
    region: config.dataRegion,
    offline: config.offline,
    residency: {
      region: config.dataRegion,
      state: {
        provider: store.postgresEnabled() ? 'postgres' : 'local-json',
        region: config.dataRegion,
        note: store.postgresEnabled() ? 'State is stored in the configured Postgres database; choose a region-local database/endpoint.' : 'State is stored in DATA_DIR/db.json on this host; choose a host in your region.',
      },
      media: {
        ...objectStorageInfo(),
        localFallback: 'DATA_DIR recordings/images/audio',
      },
      processing: {
        offline: config.offline,
        llm: { configured: llmConfigured(), model: llmConfigured() ? config.llm.model : null, loopbackOnly: config.offline },
        tts: cloudTtsInfo(),
        stt: { configured: sttConfigured() },
      },
    },
    retention: {
      effectiveDays,
      defaultDays: config.retentionDays,
      workspaceOverrideDays: team.dataRetentionDays ?? null,
      semantic: 'days after creation; 0 means keep forever',
      intervalHours: Math.round((config.retentionIntervalMs / 3_600_000) * 10) / 10,
      scheduled: config.retentionDays > 0 || team.dataRetentionDays !== undefined,
      mediaCleanup: true,
    },
    subjectRights: {
      export: 'GET /api/privacy/export?email=<visitor-email>',
      delete: 'POST /api/privacy/delete { "email": "<visitor-email>" }',
      runRetention: 'POST /api/retention/run { "days": <optional> }',
      consents: 'GET /api/privacy/consents',
      consentExport: 'GET /api/privacy/consents/export?format=csv|json',
      verifyConsent: 'GET /api/consents/verify/<token>',
    },
    redaction: store.effectiveTeamPrivacy(team.id),
    redactionStats: store.redactionStats(team.id),
    consents: store.consentStats(team.id),
    consentPolicy: {
      requireConsentForRecording: store.effectiveTeamPrivacy(team.id).requireConsentForRecording,
      text: store.effectiveTeamPrivacy(team.id).consentText,
      version: store.effectiveTeamPrivacy(team.id).consentVersion,
    },
    audit: { read: '/api/audit', export: '/api/audit/export?format=csv|json' },
    subprocessors,
    documents: {
      dpa: '/legal/dpa',
      soc2: '/legal/soc2',
      subprocessors: '/legal/subprocessors',
      dataResidency: '/legal/data-residency',
    },
    trustCenter: (() => {
      const settings = store.getTrustSettings(team.id);
      return {
        enabled: settings.enabled,
        slug: settings.slug,
        publicUrl: settings.enabled ? `/trust/${settings.slug}` : null,
        api: `/api/trust/${settings.slug}`,
        documents: store.listTrustDocuments(team.id).length,
      };
    })(),
  };
});

const LEGAL_DOCS: Record<string, string> = {
  dpa: 'DPA.md',
  soc2: 'SOC2.md',
  subprocessors: 'SUBPROCESSORS.md',
  'data-residency': 'DATA-RESIDENCY.md',
};

app.get('/legal/:doc', async (req, reply) => {
  const file = LEGAL_DOCS[String((req.params as any).doc || '').toLowerCase()];
  if (!file) return reply.code(404).send({ error: 'document not found' });
  const docPath = path.resolve(process.cwd(), 'docs', file);
  if (!fs.existsSync(docPath)) return reply.code(404).send({ error: 'document not found' });
  return reply.type('text/markdown; charset=utf-8').send(fs.readFileSync(docPath, 'utf8'));
});

/* ------------------------------ Trust Center ------------------------------ */

function trustRequestMeta(req: any) {
  return {
    ip: String(req.ip || req.socket?.remoteAddress || req.raw?.socket?.remoteAddress || '').slice(0, 80),
    userAgent: String(req.headers?.['user-agent'] || '').slice(0, 300),
  };
}

function trustSlugInput(value: unknown): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

function trustSlugValid(slug: string): boolean {
  return /^[a-z0-9][a-z0-9-]{1,59}$/.test(slug);
}

function trustDocumentFields(body: any) {
  const out: any = {};
  if (body.title !== undefined) out.title = String(body.title || '').trim().slice(0, 200);
  if (body.slug !== undefined) out.slug = trustSlugInput(body.slug);
  if (body.description !== undefined) out.description = String(body.description || '').trim().slice(0, 1200);
  if (body.category !== undefined) out.category = String(body.category || '').trim().slice(0, 60);
  if (body.gate !== undefined) {
    const gate = String(body.gate || 'public').toLowerCase();
    if (!['public', 'email', 'nda'].includes(gate)) throw new Error('gate must be public, email or nda.');
    out.gate = gate;
  }
  if (body.content !== undefined) out.content = String(body.content || '').slice(0, 200_000);
  if (body.url !== undefined) {
    const url = String(body.url || '').trim();
    if (url && !/^https?:\/\//i.test(url) && !url.startsWith('/')) throw new Error('url must start with http(s):// or /.');
    out.url = url.slice(0, 2000);
  }
  if (body.ndaText !== undefined) out.ndaText = String(body.ndaText || '').slice(0, 20_000);
  return out;
}

function trustSettingsForPublic(slug: unknown) {
  const settings = store.findTrustSettingsBySlug(String(slug || ''));
  return settings && settings.enabled ? settings : undefined;
}

app.get('/api/trust/:slug', async (req, reply) => {
  const settings = trustSettingsForPublic((req.params as any).slug);
  if (!settings) return reply.code(404).send({ error: 'Trust Center not found.' });
  return { trust: trustPublicPayload(settings.teamId) };
});

app.post('/api/trust/:slug/ask', async (req, reply) => {
  const settings = trustSettingsForPublic((req.params as any).slug);
  if (!settings) return reply.code(404).send({ error: 'Trust Center not found.' });
  const body = (req.body || {}) as any;
  const question = cleanTrustText(body.question, 1000);
  if (!question) return bad(reply, 'question is required');
  const email = body.email ? cleanTrustEmail(body.email) : '';
  if (body.email && !email) return bad(reply, 'Enter a valid email address.');
  try {
    const result = await askTrustQuestion(
      settings,
      { question, ...(email ? { email } : {}), ...(body.name ? { name: body.name } : {}), ...(body.company ? { company: body.company } : {}) },
      trustRequestMeta(req)
    );
    store.addAudit(settings.teamId, undefined, 'trust.question_asked', `${email || 'anonymous'}: ${question.slice(0, 180)}`);
    return {
      question,
      answer: result.answer,
      answered: result.answered,
      usedLlm: result.usedLlm,
      requestId: result.event.id,
      contactEmail: settings.contactEmail || null,
    };
  } catch (err) {
    return bad(reply, (err as Error).message);
  }
});

app.post('/api/trust/:slug/documents/:docId/access', async (req, reply) => {
  const settings = trustSettingsForPublic((req.params as any).slug);
  if (!settings) return reply.code(404).send({ error: 'Trust Center not found.' });
  const doc = store.findTrustDocument(settings.teamId, String((req.params as any).docId || ''));
  if (!doc) return reply.code(404).send({ error: 'Document not found.' });
  const body = (req.body || {}) as any;
  const outcome = accessTrustDocument(
    settings,
    doc,
    {
      ...(body.email ? { email: body.email } : {}),
      ...(body.name ? { name: body.name } : {}),
      ...(body.company ? { company: body.company } : {}),
      ndaAccepted: body.ndaAccepted === true || body.ndaAccepted === 'true',
      ...(body.signerName ? { signerName: body.signerName } : {}),
      ...(body.note ? { note: body.note } : {}),
    },
    trustRequestMeta(req)
  );
  const who = body.email ? cleanTrustEmail(body.email) || 'invalid email' : 'anonymous';
  if (!outcome.ok) {
    if (outcome.event) store.addAudit(settings.teamId, undefined, 'trust.document_denied', `${who} · ${doc.title}`);
    return reply.code(outcome.status).send({
      error: outcome.error,
      ...(outcome.ndaText ? { ndaText: outcome.ndaText } : {}),
      ...(outcome.event ? { requestId: outcome.event.id } : {}),
    });
  }
  store.addAudit(settings.teamId, undefined, 'trust.document_viewed', `${who} · ${doc.title}`);
  return {
    ...outcome,
    document: outcome.document ? trustDocumentForClient(outcome.document) : null,
  };
});

app.get('/api/trust-center', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const settings = store.getTrustSettings(team.id);
  return {
    settings,
    documents: store.listTrustDocuments(team.id),
    stats: store.trustStats(team.id),
    publicUrl: `${baseFor(req)}/trust/${settings.slug}`,
    recentAccess: store.listTrustAccess(team.id, { limit: 20 }),
  };
});

app.patch('/api/trust-center', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const body = (req.body || {}) as any;
  const patch: any = {};
  if (body.enabled !== undefined) patch.enabled = Boolean(body.enabled);
  if (body.slug !== undefined) {
    const slug = trustSlugInput(body.slug);
    if (!trustSlugValid(slug)) return bad(reply, 'Slug must be 2-60 characters using letters, numbers and dashes.');
    if (store.trustSlugInUse(slug, team.id)) return reply.code(409).send({ error: 'That Trust Center slug is already in use.' });
    patch.slug = slug;
  }
  if (body.headline !== undefined) {
    const headline = String(body.headline || '').trim().slice(0, 160);
    if (!headline) return bad(reply, 'headline is required');
    patch.headline = headline;
  }
  if (body.intro !== undefined) patch.intro = String(body.intro || '').trim().slice(0, 2000);
  if (body.knowledge !== undefined) {
    const knowledge = String(body.knowledge || '');
    if (knowledge.length > 60_000) return bad(reply, 'knowledge must be 60,000 characters or fewer');
    patch.knowledge = knowledge;
  }
  if (body.contactEmail !== undefined) {
    const raw = String(body.contactEmail || '').trim();
    if (raw && !cleanTrustEmail(raw)) return bad(reply, 'Enter a valid contact email.');
    patch.contactEmail = raw.toLowerCase();
  }
  const user = (req as any).authUser as User | undefined;
  const settings = store.updateTrustSettings(team.id, { ...patch, ...(user?.email ? { updatedBy: user.email } : {}) });
  store.addAudit(team.id, user?.id, 'trust.settings_updated', patch.enabled === undefined ? 'settings' : `enabled=${Boolean(patch.enabled)}`);
  return { settings };
});

app.post('/api/trust-center/documents', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  let fields: any;
  try {
    fields = trustDocumentFields(req.body || {});
  } catch (err) {
    return bad(reply, (err as Error).message);
  }
  if (!fields.title) return bad(reply, 'title is required');
  if (!fields.content && !fields.url) return bad(reply, 'Add document content or a URL.');
  const slug = fields.slug || trustSlugInput(fields.title);
  if (!trustSlugValid(slug)) return bad(reply, 'Enter a valid document slug.');
  if (store.trustDocumentSlugInUse(team.id, slug)) return reply.code(409).send({ error: 'Another document already uses that slug.' });
  const doc = store.createTrustDocument({
    teamId: team.id,
    title: fields.title,
    slug,
    ...(fields.description !== undefined ? { description: fields.description } : {}),
    ...(fields.category !== undefined ? { category: fields.category } : {}),
    ...(fields.gate !== undefined ? { gate: fields.gate } : {}),
    ...(fields.content ? { content: fields.content } : {}),
    ...(fields.url ? { url: fields.url } : {}),
    ...(fields.ndaText ? { ndaText: fields.ndaText } : {}),
  });
  store.addAudit(team.id, (req as any).authUser?.id, 'trust.document_created', doc.title);
  return reply.code(201).send({ document: doc });
});

app.patch('/api/trust-center/documents/:id', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const existing = store.getTrustDocument(team.id, String((req.params as any).id || ''));
  if (!existing) return reply.code(404).send({ error: 'Document not found.' });
  let fields: any;
  try {
    fields = trustDocumentFields(req.body || {});
  } catch (err) {
    return bad(reply, (err as Error).message);
  }
  if (fields.title !== undefined && !fields.title) return bad(reply, 'title is required');
  if (fields.slug !== undefined) {
    if (!trustSlugValid(fields.slug)) return bad(reply, 'Enter a valid document slug.');
    if (store.trustDocumentSlugInUse(team.id, fields.slug, existing.id)) {
      return reply.code(409).send({ error: 'Another document already uses that slug.' });
    }
  }
  const nextContent = fields.content !== undefined ? fields.content : existing.content;
  const nextUrl = fields.url !== undefined ? fields.url : existing.url;
  if (!nextContent && !nextUrl) return bad(reply, 'Document needs content or a URL.');
  const updated = store.updateTrustDocument(team.id, existing.id, fields);
  store.addAudit(team.id, (req as any).authUser?.id, 'trust.document_updated', updated?.title || existing.title);
  return { document: updated };
});

app.delete('/api/trust-center/documents/:id', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const existing = store.getTrustDocument(team.id, String((req.params as any).id || ''));
  if (!existing) return reply.code(404).send({ error: 'Document not found.' });
  store.deleteTrustDocument(team.id, existing.id);
  store.addAudit(team.id, (req as any).authUser?.id, 'trust.document_deleted', existing.title);
  return { ok: true };
});

app.get('/api/trust-center/access', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const q = (req.query || {}) as any;
  return {
    events: store.listTrustAccess(team.id, {
      ...(q.kind ? { kind: String(q.kind) } : {}),
      ...(q.status ? { status: String(q.status) } : {}),
      ...(q.q ? { q: String(q.q) } : {}),
      ...(q.limit ? { limit: Number(q.limit) } : {}),
    }),
    stats: store.trustStats(team.id),
  };
});

app.patch('/api/trust-center/access/:id', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const body = (req.body || {}) as any;
  const event = store.updateTrustAccess(team.id, String((req.params as any).id || ''), {
    ...(body.status !== undefined ? { status: body.status === 'resolved' ? 'resolved' : 'open' } : {}),
    ...(body.note !== undefined ? { note: String(body.note || '') } : {}),
  });
  if (!event) return reply.code(404).send({ error: 'Trust access event not found.' });
  return { event };
});

app.get('/api/trust-center/access/export', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const q = (req.query || {}) as any;
  const format = String(q.format || 'json').toLowerCase() === 'csv' ? 'csv' : 'json';
  const events = store.listTrustAccess(team.id, {
    ...(q.kind ? { kind: String(q.kind) } : {}),
    ...(q.status ? { status: String(q.status) } : {}),
    ...(q.q ? { q: String(q.q) } : {}),
    limit: 2000,
  });
  store.addAudit(team.id, (req as any).authUser?.id, 'trust.access_exported', `${events.length} event(s) as ${format}`);
  const fileName = `remona-trust-access-${new Date().toISOString().slice(0, 10)}.${format}`;
  if (format === 'csv') {
    const cell = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`;
    const header = ['at', 'kind', 'email', 'name', 'company', 'document', 'gate', 'question', 'answer', 'answered', 'ndaAccepted', 'signerName', 'status', 'note', 'ip', 'userAgent'];
    const csv = [
      header.join(','),
      ...events.map((e) =>
        [
          e.at,
          e.kind,
          e.email || '',
          e.name || '',
          e.company || '',
          e.documentTitle || '',
          e.gate || '',
          e.question || '',
          e.answer || '',
          e.answered === undefined ? '' : e.answered,
          e.ndaAccepted === undefined ? '' : e.ndaAccepted,
          e.signerName || '',
          e.status || '',
          e.note || '',
          e.ip || '',
          e.userAgent || '',
        ]
          .map(cell)
          .join(',')
      ),
    ].join('\n');
    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="${fileName}"`)
      .send(csv);
  }
  return reply
    .header('Content-Disposition', `attachment; filename="${fileName}"`)
    .send({ exportedAt: new Date().toISOString(), teamId: team.id, count: events.length, events });
});

app.get('/api/reports/schedule', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  return {
    reporting: team.reporting || null,
    due: reportDue(team),
    intervalMs: config.reportIntervalMs,
    emailConfigured: emailConfigured(),
    defaults: { daily: 1, weekly: 7, monthly: 30 },
  };
});

app.patch('/api/reports/schedule', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const body = (req.body || {}) as any;
  const current = team.reporting || {};
  const next: any = { ...current };
  if (body.enabled !== undefined) next.enabled = Boolean(body.enabled);
  if (body.frequency !== undefined) {
    const frequency = String(body.frequency || '').toLowerCase();
    if (!['daily', 'weekly', 'monthly'].includes(frequency)) return bad(reply, 'frequency must be daily, weekly or monthly.');
    next.frequency = frequency;
  }
  if (body.email !== undefined) {
    const email = String(body.email || '').trim();
    if (email && !email.includes('@')) return bad(reply, 'Enter a valid report email address.');
    next.email = email;
  }
  if (body.webhookUrl !== undefined) {
    const url = String(body.webhookUrl || '').trim();
    if (url && !/^https?:\/\//i.test(url)) return bad(reply, 'Report webhook URL must start with http:// or https://.');
    next.webhookUrl = url;
  }
  if (body.days !== undefined) {
    const days = Number(body.days);
    if (!Number.isFinite(days) || days < 1 || days > 365) return bad(reply, 'Report look-back days must be between 1 and 365.');
    next.days = Math.round(days);
  }
  if (next.enabled && !next.email && !next.webhookUrl) {
    return bad(reply, 'Configure a report email or webhook URL before enabling scheduled reports.');
  }
  if (next.enabled && !current.enabled) {
    next.lastAttemptAt = '';
    next.lastSentAt = '';
    next.lastStatus = '';
    next.lastError = '';
  }
  const updated = store.updateTeam(team.id, { reporting: next });
  if (!updated) return reply.code(404).send({ error: 'team not found' });
  audit(req, 'reports.schedule_updated', `${next.enabled ? 'enabled' : 'disabled'} · ${next.frequency || 'weekly'} · ${next.email || next.webhookUrl || 'no destination'}`);
  return { reporting: updated.reporting || null, due: reportDue(updated), intervalMs: config.reportIntervalMs };
});

app.post('/api/reports/send', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const body = (req.body || {}) as any;
  let days: number | undefined;
  if (body.days !== undefined) {
    days = Number(body.days);
    if (!Number.isFinite(days) || days < 1 || days > 365) return bad(reply, 'Report look-back days must be between 1 and 365.');
    days = Math.round(days);
  }
  const result = await sendTeamReport(team, { ...(days !== undefined ? { days } : {}), trigger: 'manual' });
  audit(req, result.ok ? 'report.sent_manual' : 'report.failed_manual', `ok=${result.ok}`);
  return { ok: result.ok, deliveries: result.deliveries, report: result.report, reporting: result.reporting };
});

app.get('/api/team', async (req, reply) => {
  const user = (req as any).authUser as User | undefined;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const members = store.listTeamUsers(team.id).map((u) => publicUser(u));
  const activeRole = user ? reqRole(req) : undefined;
  return {
    team,
    members,
    roles: ALL_ROLES.map((id) => ({ id, description: ROLE_DESCRIPTIONS[id] })),
    authRequired: store.authRequired(),
    user: user ? { ...publicUser(user), role: activeRole || user.role } : null,
  };
});

app.post('/api/team/members', async (req, reply) => {
  const user = (req as any).authUser as User | undefined;
  if (!user) return reply.code(403).send({ error: 'Set up the owner account first.' });
  if (!isStaff(user, reqRole(req))) return reply.code(403).send({ error: 'Owner or admin role required.' });
  const body = (req.body || {}) as any;
  const email = String(body.email || '').trim().toLowerCase();
  if (!email.includes('@')) return bad(reply, 'Valid email is required.');
  const problem = passwordProblem(String(body.password || ''));
  if (problem) return bad(reply, problem);
  const team = activeTeamFor(req)!;
  const plan = planOf(team.plan);
  if (store.listTeamUsers(team.id).length >= plan.seatLimit) {
    return reply.code(402).send({ error: `Seat limit reached for the ${plan.name} plan (${plan.seatLimit}). Upgrade to add more people.` });
  }
  try {
    const created = store.createUser({
      email,
      name: String(body.name || '').trim(),
      passwordHash: hashPassword(String(body.password)),
      role: invitableRole(body.role),
      teamId: team.id,
    });
    audit(req, 'team.member_added', created.email);
    await syncTeamSeats(store.getTeam(team.id) || team);
    return reply.code(201).send({ member: publicUser(created) });
  } catch (err) {
    return bad(reply, (err as Error).message);
  }
});

app.patch('/api/team/members/:id', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const target = store.getUser(String((req.params as any).id));
  if (!target || !store.getMembership(target.id, team.id)) return reply.code(404).send({ error: 'member not found' });
  const currentRole = store.getMembership(target.id, team.id)?.role || target.role;
  const body = (req.body || {}) as any;
  if (currentRole === 'owner' && body.role && body.role !== 'owner') {
    const owners = store.listTeamUsers(team.id).filter((u) => u.role === 'owner').length;
    if (owners <= 1) return bad(reply, 'Keep at least one owner.');
  }
  const updatedName = body.name !== undefined ? { name: String(body.name) } : {};
  if (Object.keys(updatedName).length) store.updateUser(target.id, updatedName);
  let updated = store.getUser(target.id)!;
  if (body.role !== undefined) {
    if (!(ALL_ROLES as string[]).includes(String(body.role))) return bad(reply, 'Role must be owner, admin, editor, analyst, member or viewer.');
    updated = store.setMembershipRole(target.id, team.id, body.role as UserRole) || updated;
  }
  return { member: publicUser({ ...updated, role: store.getMembership(target.id, team.id)?.role || updated.role, teamId: team.id }) };
});

app.delete('/api/team/members/:id', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const user = (req as any).authUser as User | undefined;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const target = store.getUser(String((req.params as any).id));
  const membership = target ? store.getMembership(target.id, team.id) : undefined;
  if (!target || !membership) return reply.code(404).send({ error: 'member not found' });
  if (user && target.id === user.id) return bad(reply, 'You cannot remove your own account.');
  if (membership.role === 'owner') {
    const owners = store.listTeamUsers(team.id).filter((u) => u.role === 'owner').length;
    if (owners <= 1) return bad(reply, 'Keep at least one owner.');
  }
  store.removeUserFromTeam(target.id, team.id);
  audit(req, 'team.member_removed', target.email);
  await syncTeamSeats(store.getTeam(team.id) || team);
  return { ok: true };
});

app.post('/api/team/members/:id/password-reset', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const target = store.getUser(String((req.params as any).id));
  if (!target || !store.getMembership(target.id, team.id)) return reply.code(404).send({ error: 'member not found' });
  const reset = store.createPasswordReset(target.id, config.passwordResetTtlMinutes);
  const resetUrl = `${baseFor(req)}/admin?reset=${reset.token}`;
  store.addAudit(team.id, (req as any).authUser?.id, 'team.reset_link_created', target.email);
  return { resetUrl, expiresAt: reset.expiresAt };
});

app.patch('/api/team', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const user = (req as any).authUser as User | undefined;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const body = (req.body || {}) as any;
  let portalSlug: string | undefined;
  if (body.portalSlug !== undefined) {
    const rawSlug = String(body.portalSlug || '').trim();
    if (!rawSlug) {
      portalSlug = undefined;
    } else {
      portalSlug = normalizePortalSlug(rawSlug);
      if (!portalSlug) return bad(reply, 'Portal slug must be 2–48 lowercase letters, numbers or hyphens.');
      if (store.listTeams().some((t) => t.id !== team.id && t.portalSlug === portalSlug)) {
        return bad(reply, 'That portal slug is already used by another workspace.');
      }
    }
  }
  let branding: TeamBranding | undefined | null;
  if (body.branding !== undefined) {
    try {
      branding = cleanTeamBranding(body.branding, team.branding) ?? null;
    } catch (err) {
      return bad(reply, (err as Error).message);
    }
  }
  let dataRetentionDays: number | undefined | null;
  if (body.dataRetentionDays !== undefined) {
    if (body.dataRetentionDays === null || body.dataRetentionDays === '') dataRetentionDays = null;
    else {
      const days = Number(body.dataRetentionDays);
      if (!Number.isFinite(days) || days < 0 || days > 3650) return bad(reply, 'dataRetentionDays must be between 0 and 3650 (0 = keep forever).');
      dataRetentionDays = Math.round(days);
    }
  }
  let leadRouting: LeadRoutingSettings | undefined | null;
  if (body.leadRouting !== undefined) {
    if (body.leadRouting === null) leadRouting = null;
    else if (typeof body.leadRouting === 'object' && !Array.isArray(body.leadRouting)) {
      leadRouting = normalizeLeadRouting(body.leadRouting) ?? null;
    } else {
      return bad(reply, 'Lead routing must be an object.');
    }
  }
  const updated = store.updateTeam(team.id, {
    ...(body.name !== undefined ? { name: String(body.name).trim().slice(0, 120) } : {}),
    ...(body.billingEmail !== undefined ? { billingEmail: String(body.billingEmail).trim() } : {}),
    ...(body.portalSlug !== undefined ? { portalSlug: portalSlug || '' } : {}),
    ...(branding !== undefined ? { branding: branding || {} } : {}),
    ...(leadRouting !== undefined ? { leadRouting: (leadRouting || {}) as LeadRoutingSettings } : {}),
    ...(dataRetentionDays !== undefined ? { dataRetentionDays: (dataRetentionDays === null ? null : dataRetentionDays) as any } : {}),
  });
  if (body.portalSlug !== undefined || branding !== undefined) {
    audit(req, 'team.branding_updated', updated?.portalSlug || team.id);
  }
  if (leadRouting !== undefined) {
    audit(req, 'team.lead_routing_updated', `${(leadRouting?.rules || []).length} rule(s)`);
  }
  if (dataRetentionDays !== undefined) {
    audit(req, 'team.retention_updated', dataRetentionDays === null ? 'default' : `${dataRetentionDays}d`);
  }
  return { team: updated };
});

function meteringPayload(teamId?: string) {
  const usage = store.teamUsage(teamId);
  const team = usage.team;
  const current = Number(usage.usage.minutes || 0);
  const saved = team.metering && team.metering.periodStart === usage.periodStart ? team.metering : undefined;
  const reported = Math.max(0, Number(saved?.reportedMinutes || 0));
  const pending = Math.max(0, Math.round((current - reported) * 100) / 100);
  return {
    configured: stripeMeteringConfigured(),
    eventName: config.stripeMeterEventName,
    periodStart: usage.periodStart,
    currentMinutes: current,
    reportedMinutes: reported,
    pendingMinutes: pending,
    customerConfigured: Boolean(team.stripeCustomerId),
    lastReportedAt: saved?.lastReportedAt || null,
    lastEventId: saved?.lastEventId || null,
    lastError: saved?.lastError || null,
  };
}

function tokenMeteringPayload(teamId?: string) {
  const usage = store.teamUsage(teamId);
  const team = usage.team;
  const current = Math.max(0, Number(usage.usage.tokens.total || 0));
  const saved =
    team.tokenMetering && team.tokenMetering.periodStart === usage.periodStart ? team.tokenMetering : undefined;
  const reported = Math.max(0, Number(saved?.reportedTokens || 0));
  const pending = Math.max(0, Math.round(current - reported));
  return {
    configured: stripeTokenMeteringConfigured(),
    eventName: config.stripeTokenMeterEventName,
    periodStart: usage.periodStart,
    currentTokens: current,
    reportedTokens: reported,
    pendingTokens: pending,
    customerConfigured: Boolean(team.stripeCustomerId),
    lastReportedAt: saved?.lastReportedAt || null,
    lastEventId: saved?.lastEventId || null,
    lastError: saved?.lastError || null,
  };
}

function seatMeteringPayload(teamId?: string) {
  const usage = store.teamUsage(teamId);
  const team = usage.team;
  const current = Math.max(0, Number(usage.usage.seats || 0));
  const saved = team.seatMetering;
  return {
    configured: stripeSeatSyncConfigured(),
    currentSeats: current,
    seatLimit: usage.plan.seatLimit,
    lastSyncedSeats: saved ? saved.lastSyncedSeats : null,
    needsSync: Boolean(
      stripeSeatSyncConfigured() &&
        team.stripeSubscriptionId &&
        (!saved || saved.lastSyncedSeats !== current || !saved.subscriptionItemId)
    ),
    subscriptionConfigured: Boolean(team.stripeSubscriptionId),
    subscriptionItemId: saved?.subscriptionItemId || null,
    lastSyncedAt: saved?.lastSyncedAt || null,
    lastError: saved?.lastError || null,
  };
}

function usageLimits(usage: ReturnType<typeof store.teamUsage>) {
  const minutesUsed = Number(usage.usage.minutes || 0);
  const minutesLimit = Math.max(1, Number(usage.usage.monthlyMinutesLimit || 0));
  const seatsUsed = Number(usage.usage.seats || 0);
  const seatLimit = Math.max(1, Number(usage.usage.seatLimit || 0));
  const level = (used: number, limit: number) => {
    const percent = Math.round((used / limit) * 1000) / 10;
    return {
      used,
      limit,
      remaining: Math.max(0, Math.round((limit - used) * 10) / 10),
      percent,
      status: used >= limit ? 'over' : percent >= 80 ? 'warning' : 'ok',
    };
  };
  return {
    minutes: level(minutesUsed, minutesLimit),
    seats: level(seatsUsed, seatLimit),
  };
}

function billingWarnings(limits: ReturnType<typeof usageLimits>): string[] {
  const warnings: string[] = [];
  if (limits.minutes.status === 'over') warnings.push(`Monthly demo minute limit reached (${limits.minutes.used}/${limits.minutes.limit}); new sessions are blocked until the next period or a plan upgrade.`);
  else if (limits.minutes.status === 'warning') warnings.push(`${limits.minutes.percent}% of monthly demo minutes used (${limits.minutes.used}/${limits.minutes.limit}).`);
  if (limits.seats.status === 'over') warnings.push(`Seat limit reached (${limits.seats.used}/${limits.seats.limit}); adding members or pending invites is blocked.`);
  else if (limits.seats.status === 'warning') warnings.push(`${limits.seats.percent}% of seats used (${limits.seats.used}/${limits.seats.limit}).`);
  return warnings;
}

function billingEstimate(usage: ReturnType<typeof store.teamUsage>) {
  const plan = usage.plan;
  const minutes = Number(usage.usage.minutes || 0);
  return {
    plan: plan.id,
    planName: plan.name,
    monthlyPrice: plan.priceMonthly,
    currency: 'USD',
    periodStart: usage.periodStart,
    currentPeriodEnd: usage.team.currentPeriodEnd || null,
    includedMinutes: plan.monthlyMinutes,
    usedMinutes: minutes,
    overMinutes: Math.max(0, Math.round((minutes - plan.monthlyMinutes) * 10) / 10),
    seatsUsed: usage.usage.seats,
    seatLimit: plan.seatLimit,
    estimatedPlanTotal: plan.priceMonthly,
    note: 'Estimate covers the plan price; usage above included minutes is billed by the configured Stripe meter/plan.',
  };
}

function usageExportForReq(teamId?: string) {
  const usage = store.teamUsage(teamId);
  const limits = usageLimits(usage);
  const estimate = billingEstimate(usage);
  const periodStart = new Date(usage.periodStart).getTime();
  const sessions = store
    .allSessions(usage.team.id)
    .filter((s) => !s.team && new Date(s.startedAt || s.createdAt).getTime() >= periodStart);
  const byDemoMap = new Map<string, any>();
  for (const session of sessions) {
    let row = byDemoMap.get(session.flowId);
    if (!row) {
      const flow = store.getFlow(session.flowId);
      row = {
        demo_id: session.flowId,
        demo: flow?.slug || flow?.token || session.flowId,
        demo_name: flow?.name || session.flowId,
        sessions: 0,
        minutes: 0,
        emails: 0,
        ready: 0,
        completed: 0,
      };
      byDemoMap.set(session.flowId, row);
    }
    row.sessions += 1;
    row.minutes = Math.round((row.minutes + (session.durationSeconds || 0) / 60) * 100) / 100;
    if (session.visitor?.email || session.lead?.email) row.emails += 1;
    if (session.ready) row.ready += 1;
    if (session.completed || session.status === 'ended') row.completed += 1;
  }
  const byDemo = [...byDemoMap.values()].sort((a, b) => b.minutes - a.minutes || b.sessions - a.sessions);
  return {
    exportedAt: new Date().toISOString(),
    team: { id: usage.team.id, name: usage.team.name, plan: usage.team.plan },
    periodStart: usage.periodStart,
    usage: usage.usage,
    limits,
    warnings: billingWarnings(limits),
    estimate,
    tokenSources: usage.usage.tokenSources || {},
    byDemo,
  };
}

function usageExportCsv(data: ReturnType<typeof usageExportForReq>): string {
  const summary = [
    ['period_start', data.periodStart],
    ['team_id', data.team.id],
    ['team_name', data.team.name],
    ['plan', data.team.plan],
    ['minutes_used', data.usage.minutes],
    ['minutes_limit', data.usage.monthlyMinutesLimit],
    ['remaining_minutes', data.usage.remainingMinutes],
    ['seats_used', data.usage.seats],
    ['seat_limit', data.usage.seatLimit],
    ['sessions', data.usage.sessions],
    ['llm_tokens_total', data.usage.tokens?.total ?? 0],
    ['llm_requests', data.usage.tokens?.requests ?? 0],
    ['estimated_plan_total_usd', data.estimate.estimatedPlanTotal],
    ['current_period_end', data.estimate.currentPeriodEnd || ''],
  ];
  const header = ['record','period_start','team_id','plan','demo_id','demo_name','sessions','minutes','emails','ready','completed','minutes_used','minutes_limit','seats_used','seat_limit','token_total','token_requests','estimated_plan_total_usd'];
  const rows = byDemoCsvRows(data);
  return [header.join(','), ...rows.map((row) => header.map((key) => csvCell((row as any)[key])).join(','))].join('\n');
}

function byDemoCsvRows(data: ReturnType<typeof usageExportForReq>) {
  const summary = {
    record: 'summary',
    period_start: data.periodStart,
    team_id: data.team.id,
    plan: data.team.plan,
    demo_id: '',
    demo_name: '',
    sessions: data.usage.sessions,
    minutes: data.usage.minutes,
    emails: data.usage.emails,
    ready: data.usage.ready,
    completed: '',
    minutes_used: data.usage.minutes,
    minutes_limit: data.usage.monthlyMinutesLimit,
    seats_used: data.usage.seats,
    seat_limit: data.usage.seatLimit,
    token_total: data.usage.tokens?.total ?? 0,
    token_requests: data.usage.tokens?.requests ?? 0,
    estimated_plan_total_usd: data.estimate.estimatedPlanTotal,
  };
  return [
    summary,
    ...data.byDemo.map((row) => ({
      ...summary,
      record: 'demo',
      demo_id: row.demo_id,
      demo_name: row.demo_name,
      sessions: row.sessions,
      minutes: row.minutes,
      emails: row.emails,
      ready: row.ready,
      completed: row.completed,
    })),
  ];
}

function billingPayload(teamId?: string) {
  const usage = store.teamUsage(teamId);
  const limits = usageLimits(usage);
  return {
    ...usage,
    limits,
    warnings: billingWarnings(limits),
    estimate: billingEstimate(usage),
    plans: planList(),
    stripe: {
      configured: stripeConfigured(),
      secretConfigured: Boolean(config.stripeSecretKey),
      metering: stripeMeteringConfigured(),
      meterEventName: config.stripeMeterEventName,
      tokenMetering: stripeTokenMeteringConfigured(),
      tokenMeterEventName: config.stripeTokenMeterEventName,
      seatMetering: stripeSeatSyncConfigured(),
      seatSyncEnabled: config.stripeSeatSyncEnabled,
    },
    metering: meteringPayload(teamId),
    tokenMetering: tokenMeteringPayload(teamId),
    seatMetering: seatMeteringPayload(teamId),
    slack: { configured: slackConfigured() },
  };
}

async function reportTeamUsage(team: Team): Promise<{
  ok: boolean;
  statusCode?: number;
  reported?: boolean;
  minutes?: number;
  identifier?: string;
  detail?: string;
  metering: ReturnType<typeof meteringPayload>;
}> {
  const usage = store.teamUsage(team.id);
  const periodStart = usage.periodStart;
  const current = Number(usage.usage.minutes || 0);
  const prev = team.metering && team.metering.periodStart === periodStart ? team.metering : { periodStart, reportedMinutes: 0 };
  const baseReported = Math.max(0, Number(prev.reportedMinutes || 0));
  const pending = Math.max(0, Math.round((current - baseReported) * 100) / 100);
  if (!stripeMeteringConfigured()) {
    return {
      ok: false,
      statusCode: 400,
      detail: 'Stripe metering is not configured (set STRIPE_SECRET_KEY and STRIPE_METER_EVENT_NAME).',
      metering: meteringPayload(team.id),
    };
  }
  if (!team.stripeCustomerId) {
    return {
      ok: false,
      statusCode: 400,
      detail: 'No Stripe customer on this workspace yet — start a Stripe subscription first.',
      metering: meteringPayload(team.id),
    };
  }
  if (pending <= 0) {
    return { ok: true, reported: false, minutes: 0, metering: meteringPayload(team.id) };
  }
  const target = Math.round((baseReported + pending) * 100) / 100;
  const identifier = `remona-${team.id}-${periodStart.slice(0, 10)}-${target.toFixed(2)}`;
  const result = await reportStripeMeterEvent(team.stripeCustomerId, pending, identifier);
  if (!result.ok) {
    store.updateTeam(team.id, {
      metering: { ...prev, periodStart, lastError: (result.detail || 'Stripe meter event failed').slice(0, 400) },
    });
    return { ok: false, statusCode: 502, detail: result.detail || 'Stripe meter event failed', metering: meteringPayload(team.id) };
  }
  store.updateTeam(team.id, {
    metering: {
      periodStart,
      reportedMinutes: target,
      lastReportedAt: new Date().toISOString(),
      lastEventId: identifier,
    },
  });
  return {
    ok: true,
    reported: true,
    minutes: pending,
    identifier,
    metering: meteringPayload(team.id),
  };
}

async function reportTeamTokenUsage(team: Team): Promise<{
  ok: boolean;
  statusCode?: number;
  reported?: boolean;
  tokens?: number;
  identifier?: string;
  detail?: string;
  tokenMetering: ReturnType<typeof tokenMeteringPayload>;
}> {
  const usage = store.teamUsage(team.id);
  const periodStart = usage.periodStart;
  const current = Math.max(0, Number(usage.usage.tokens.total || 0));
  const prev =
    team.tokenMetering && team.tokenMetering.periodStart === periodStart
      ? team.tokenMetering
      : { periodStart, reportedTokens: 0 };
  const baseReported = Math.max(0, Number(prev.reportedTokens || 0));
  const pending = Math.max(0, Math.round(current - baseReported));
  if (!stripeTokenMeteringConfigured()) {
    return {
      ok: false,
      statusCode: 400,
      detail: 'Stripe token metering is not configured (set STRIPE_SECRET_KEY and STRIPE_TOKEN_METER_EVENT_NAME).',
      tokenMetering: tokenMeteringPayload(team.id),
    };
  }
  if (!team.stripeCustomerId) {
    return {
      ok: false,
      statusCode: 400,
      detail: 'No Stripe customer on this workspace yet — start a Stripe subscription first.',
      tokenMetering: tokenMeteringPayload(team.id),
    };
  }
  if (pending <= 0) {
    return { ok: true, reported: false, tokens: 0, tokenMetering: tokenMeteringPayload(team.id) };
  }
  const target = baseReported + pending;
  const identifier = `remona-tokens-${team.id}-${periodStart.slice(0, 10)}-${target}`;
  const result = await reportStripeTokenMeterEvent(team.stripeCustomerId, pending, identifier);
  if (!result.ok) {
    store.updateTeam(team.id, {
      tokenMetering: { ...prev, periodStart, lastError: (result.detail || 'Stripe token meter event failed').slice(0, 400) },
    });
    return {
      ok: false,
      statusCode: 502,
      detail: result.detail || 'Stripe token meter event failed',
      tokenMetering: tokenMeteringPayload(team.id),
    };
  }
  store.updateTeam(team.id, {
    tokenMetering: {
      periodStart,
      reportedTokens: target,
      lastReportedAt: new Date().toISOString(),
      lastEventId: identifier,
    },
  });
  return {
    ok: true,
    reported: true,
    tokens: pending,
    identifier,
    tokenMetering: tokenMeteringPayload(team.id),
  };
}

async function syncTeamSeats(team: Team): Promise<{
  ok: boolean;
  statusCode?: number;
  synced?: boolean;
  seats?: number;
  detail?: string;
  seatMetering: ReturnType<typeof seatMeteringPayload>;
}> {
  const usage = store.teamUsage(team.id);
  const seats = Math.max(0, Number(usage.usage.seats || 0));
  const current = store.getTeam(team.id) || team;
  if (!stripeSeatSyncConfigured()) {
    return {
      ok: false,
      statusCode: 400,
      detail: 'Stripe seat metering is not configured (set STRIPE_SECRET_KEY).',
      seatMetering: seatMeteringPayload(team.id),
    };
  }
  if (!current.stripeSubscriptionId) {
    return {
      ok: false,
      statusCode: 400,
      detail: 'No Stripe subscription on this workspace yet — start a Stripe subscription first.',
      seatMetering: seatMeteringPayload(team.id),
    };
  }
  if (current.seatMetering?.subscriptionItemId && current.seatMetering.lastSyncedSeats === seats) {
    return { ok: true, synced: false, seats, seatMetering: seatMeteringPayload(team.id) };
  }
  const saveFailure = (detail: string) => {
    const fresh = store.getTeam(team.id) || current;
    const prev = fresh.seatMetering;
    const itemId = prev?.subscriptionItemId;
    store.updateTeam(team.id, {
      seatMetering: {
        lastSyncedSeats: prev?.lastSyncedSeats ?? 0,
        ...(prev?.lastSyncedAt ? { lastSyncedAt: prev.lastSyncedAt } : {}),
        ...(itemId ? { subscriptionItemId: itemId } : {}),
        lastError: detail.slice(0, 400),
      },
    });
    return {
      ok: false,
      statusCode: 502,
      detail,
      seatMetering: seatMeteringPayload(team.id),
    };
  };
  let itemId = current.seatMetering?.subscriptionItemId;
  if (!itemId) {
    const lookup = await getStripeSubscriptionItem(current.stripeSubscriptionId);
    if (!lookup.ok || !lookup.itemId) {
      return saveFailure(lookup.detail || 'Stripe subscription lookup failed');
    }
    itemId = lookup.itemId;
  }
  const result = await updateStripeSubscriptionSeats(current.stripeSubscriptionId, itemId, seats);
  if (!result.ok) return saveFailure(result.detail || 'Stripe subscription update failed');
  store.updateTeam(team.id, {
    seatMetering: {
      lastSyncedSeats: seats,
      lastSyncedAt: new Date().toISOString(),
      subscriptionItemId: itemId,
    },
  });
  return { ok: true, synced: true, seats, seatMetering: seatMeteringPayload(team.id) };
}

async function reportAllTeamUsage() {
  for (const team of store.listTeams()) {
    if (!team.stripeCustomerId) continue;
    let fresh = store.getTeam(team.id) || team;
    if (stripeMeteringConfigured()) {
      const result = await reportTeamUsage(fresh);
      if (result.reported) app.log.info({ team: team.id, minutes: result.minutes }, 'usage reported to Stripe');
      else if (!result.ok && result.statusCode === 502)
        app.log.error({ team: team.id, detail: result.detail }, 'usage report failed');
    }
    if (stripeTokenMeteringConfigured()) {
      fresh = store.getTeam(team.id) || fresh;
      const tokenResult = await reportTeamTokenUsage(fresh);
      if (tokenResult.reported)
        app.log.info({ team: team.id, tokens: tokenResult.tokens }, 'token usage reported to Stripe');
      else if (!tokenResult.ok && tokenResult.statusCode === 502)
        app.log.error({ team: team.id, detail: tokenResult.detail }, 'token usage report failed');
    }
  }
}

app.get('/api/usage', async (req) => store.teamUsage(teamIdFor(req)));
app.get('/api/billing', async (req) => billingPayload(teamIdFor(req)));

app.get('/api/billing/usage/export', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const format = String((req.query as any)?.format || 'json').toLowerCase() === 'csv' ? 'csv' : 'json';
  const data = usageExportForReq(team.id);
  audit(req, 'billing.usage_exported', `${format} · ${data.periodStart}`);
  const fileName = `remona-usage-${data.periodStart.slice(0, 7)}.${format}`;
  if (format === 'csv') {
    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="${fileName}"`)
      .send(usageExportCsv(data));
  }
  return reply.header('Content-Disposition', `attachment; filename="${fileName}"`).send(data);
});

app.get('/api/v1/usage/export', async (req, reply) => {
  if (!authorized(req, reply)) return;
  const format = String((req.query as any)?.format || 'json').toLowerCase() === 'csv' ? 'csv' : 'json';
  const data = usageExportForReq(teamIdFor(req));
  if (format === 'csv') {
    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', 'attachment; filename="remona-usage.csv"')
      .send(usageExportCsv(data));
  }
  return reply.send(data);
});

app.get('/api/billing/invoices', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const limit = Math.max(1, Math.min(50, Number((req.query as any)?.limit) || 10));
  return listStripeInvoices(team, limit);
});

app.post('/api/billing/usage/report', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const result = await reportTeamUsage(team);
  if (!result.ok) {
    return reply.code(result.statusCode || 502).send({ error: result.detail, metering: result.metering });
  }
  if (result.reported) audit(req, 'billing.usage_reported', `${result.minutes} minutes`);
  return result;
});

app.post('/api/billing/tokens/report', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const result = await reportTeamTokenUsage(team);
  if (!result.ok) {
    return reply.code(result.statusCode || 502).send({ error: result.detail, tokenMetering: result.tokenMetering });
  }
  if (result.reported) audit(req, 'billing.tokens_reported', `${result.tokens} tokens`);
  return result;
});

app.post('/api/billing/seats/sync', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const result = await syncTeamSeats(team);
  if (!result.ok) {
    return reply.code(result.statusCode || 502).send({ error: result.detail, seatMetering: result.seatMetering });
  }
  if (result.synced) audit(req, 'billing.seats_synced', `${result.seats} seats`);
  return result;
});

app.post('/api/billing/plan', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const user = (req as any).authUser as User | undefined;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const requestedPlan = String(((req.body || {}) as any).plan || '');
  if (!planList().some((p) => p.id === requestedPlan)) return bad(reply, 'Unknown plan');
  store.updateTeam(team.id, { plan: planOf(requestedPlan).id });
  audit(req, 'billing.plan_changed', planOf(requestedPlan).id);
  return { ok: true, ...billingPayload(team.id) };
});

app.post('/api/billing/checkout', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const user = (req as any).authUser as User | undefined;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const result = await createCheckoutSession(team, user?.email, baseFor(req));
  if (!result.ok) return bad(reply, result.detail || 'checkout failed');
  return { ok: true, url: result.url, id: result.id };
});

app.post('/api/billing/portal', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const user = (req as any).authUser as User | undefined;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const result = await createPortalSession(team, baseFor(req));
  if (!result.ok) return bad(reply, result.detail || 'portal failed');
  return { ok: true, url: result.url };
});

app.post('/api/billing/webhook', async (req, reply) => {
  const raw = JSON.stringify(req.body || {});
  const signature = String(req.headers?.['stripe-signature'] || '');
  if (config.stripeWebhookSecret && !verifyStripeSignature(raw, signature, config.stripeWebhookSecret)) {
    return reply.code(400).send({ error: 'Invalid Stripe signature' });
  }
  const event = req.body as any;
  const type = String(event?.type || '');
  const object = event?.data?.object || {};
  const findTeam = (): Team | undefined => {
    const teamId = String(object.client_reference_id || object.metadata?.teamId || '');
    if (teamId) return store.getTeam(teamId);
    const customer = String(object.customer || '');
    return store.listTeams().find((t) => t.stripeCustomerId === customer);
  };
  if (type === 'checkout.session.completed') {
    const team = findTeam();
    if (team) {
      store.updateTeam(team.id, {
        plan: 'pro',
        ...(object.customer ? { stripeCustomerId: String(object.customer) } : {}),
        ...(object.subscription ? { stripeSubscriptionId: String(object.subscription) } : {}),
        ...(object.customer_details?.email ? { billingEmail: String(object.customer_details.email) } : {}),
        subscriptionStatus: 'active',
      });
    }
  } else if (type === 'customer.subscription.updated') {
    const team = findTeam();
    if (team) {
      store.updateTeam(team.id, {
        subscriptionStatus: String(object.status || 'active'),
        ...(object.current_period_end
          ? { currentPeriodEnd: new Date(Number(object.current_period_end) * 1000).toISOString() }
          : {}),
      });
    }
  } else if (type === 'customer.subscription.deleted') {
    const team = findTeam();
    if (team) store.updateTeam(team.id, { plan: 'free', subscriptionStatus: 'canceled' });
  }
  return { received: true };
});

app.post('/api/integrations/slack/test', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const delivery = await postSlack('Remona Slack integration is connected.');
  return reply.code(delivery.ok ? 200 : 400).send(delivery);
});

const activeMeetingBots = new Map<string, AbortController>();

function startMeetingBotFor(meeting: Meeting): Meeting | undefined {
  if (activeMeetingBots.has(meeting.id)) return store.getMeeting(meeting.id);
  const flow = store.getFlow(meeting.flowId);
  if (!flow) {
    return store.updateMeeting(meeting.id, {
      status: 'failed',
      error: 'Demo not found for meeting bot.',
      endedAt: new Date().toISOString(),
    });
  }
  const controller = new AbortController();
  activeMeetingBots.set(meeting.id, controller);
  const startedAtIso = new Date().toISOString();
  store.updateMeeting(meeting.id, {
    status: 'joining',
    startedAt: startedAtIso,
    joinedAt: undefined,
    endedAt: undefined,
    error: undefined,
    detail: undefined,
    ...(meeting.transcribe ? { transcript: { status: 'capturing' as const, updatedAt: startedAtIso } } : {}),
  });
  const audioChunks: Buffer[] = [];
  let audioMime = 'audio/webm';
  void (async () => {
    let audioFile: string | undefined;
    if (meeting.speakText) {
      const language = flow.language || 'en';
      if (!ttsAvailableFor(language, flow.voiceProfileId)) {
        store.updateMeeting(meeting.id, {
          botActions: {
            ...(meeting.botActions || {}),
            audio: { attempted: true, ok: false, error: `TTS is not available for ${language}.` },
          },
        });
      } else {
        try {
          const audio = await synthesize(meeting.speakText, language, flow.voiceProfileId);
          if (!audio) throw new Error('TTS returned no audio.');
          audioFile = audio.file;
        } catch (err) {
          store.updateMeeting(meeting.id, {
            botActions: {
              ...(meeting.botActions || {}),
              audio: { attempted: true, ok: false, error: (err as Error)?.message || String(err) },
            },
          });
        }
      }
    }
    return runMeetingBot({
      url: meeting.meetingUrl,
      platform: meeting.platform,
      displayName: meeting.displayName || flow.presenter || 'Remona',
      durationMinutes: meeting.durationMinutes,
      signal: controller.signal,
      chatMessage: meeting.chatMessage,
      audioFile,
      shareScreen: meeting.shareScreen,
      captureAudio: Boolean(meeting.transcribe),
      onAudioChunk: (chunk, mime) => {
        audioChunks.push(chunk);
        audioMime = mime || audioMime;
      },
      onJoined: (info) => {
        const current = store.getMeeting(meeting.id);
        if (!current || current.status === 'cancelled') return;
        const detail = [info.title ? `Joined: ${info.title}` : 'Joined meeting', info.url ? `URL: ${info.url}` : '']
          .filter(Boolean)
          .join(' · ')
          .slice(0, 500);
        store.updateMeeting(meeting.id, { status: 'joined', joinedAt: new Date().toISOString(), detail });
      },
      onAction: (type, state) => {
        const current = store.getMeeting(meeting.id);
        if (!current || current.status === 'cancelled') return;
        store.updateMeeting(meeting.id, { botActions: { ...(current.botActions || {}), [type]: state } });
      },
    });
  })()
    .then(async (result) => {
      const current = store.getMeeting(meeting.id);
      if (!current || current.status === 'cancelled') return;
      const nowIso = new Date().toISOString();
      if (result.joined) {
        store.updateMeeting(meeting.id, {
          status: 'ended',
          endedAt: nowIso,
          ...(result.stopped ? { detail: 'Left meeting (stopped by user).' } : {}),
        });
      } else if (result.stopped) {
        store.updateMeeting(meeting.id, {
          status: 'ended',
          endedAt: nowIso,
          detail: 'Stopped before joining.',
        });
      } else {
        store.updateMeeting(meeting.id, {
          status: 'failed',
          error: result.error || 'Meeting join failed.',
          endedAt: nowIso,
        });
      }
      if (!meeting.transcribe) return;
      if (!result.joined) {
        store.updateMeeting(meeting.id, {
          transcript: { status: 'unavailable', error: result.error || 'Bot did not join the meeting.', updatedAt: nowIso },
        });
        return;
      }
      const before = store.getMeeting(meeting.id);
      if (!before || before.status === 'cancelled') return;
      if (!audioChunks.length) {
        store.updateMeeting(meeting.id, {
          transcript: { status: 'unavailable', error: 'No meeting audio was captured. The meeting page may not use WebRTC audio.', updatedAt: new Date().toISOString() },
          botActions: { ...(before.botActions || {}), listen: { attempted: true, ok: false, error: 'No meeting audio was captured.' } },
        });
        return;
      }
      store.updateMeeting(meeting.id, {
        transcript: { status: 'transcribing', updatedAt: new Date().toISOString() },
        botActions: { ...(before.botActions || {}), listen: { attempted: true, ok: true } },
      });
      try {
        const language = flow.language || 'en';
        const hotwords = flow.sttHotwords?.length ? flow.sttHotwords : config.sttHotwords;
        const transcribed = await transcribeAudio(Buffer.concat(audioChunks), audioMime, language, hotwords);
        const text = transcribed.text.trim();
        if (!text) {
          store.updateMeeting(meeting.id, {
            transcript: { status: 'error', error: 'No speech was recognized in the meeting audio.', language, updatedAt: new Date().toISOString() },
            botActions: { ...(store.getMeeting(meeting.id)?.botActions || {}), listen: { attempted: true, ok: false, error: 'No speech was recognized.' } },
          });
          return;
        }
        const privacy = store.effectiveTeamPrivacy(meeting.teamId);
        let finalText = text;
        let redaction: any;
        if (privacy.redactionEnabled && privacy.redactTranscripts) {
          const redacted = redactText(text, privacy.redactionEntities);
          finalText = redacted.text;
          redaction = {
            at: new Date().toISOString(),
            transcripts: true,
            recording: false,
            entities: privacy.redactionEntities,
            counts: redacted.counts,
            total: redacted.total,
            recordingMode: 'none',
          };
        }
        const transcriptUpdatedAt = new Date().toISOString();
        const sentences = finalText
          .split(/(?<=[.!?])\s+/)
          .map((line) => line.trim())
          .filter(Boolean);
        const syntheticSession = {
          id: `meeting-${meeting.id}`,
          teamId: meeting.teamId,
          flowId: flow.id,
          status: 'ended',
          transcript: sentences.map((line) => ({ role: /[?]$/.test(line) ? 'user' : 'assistant', text: line, at: transcriptUpdatedAt })),
          visitor: meeting.note ? { name: meeting.note } : {},
          screensReached: [],
          summary: finalText.slice(0, 400),
          createdAt: meeting.createdAt,
          endedAt: transcriptUpdatedAt,
          durationSeconds: Math.max(0, Math.round((Date.now() - new Date(meeting.startedAt || meeting.createdAt).getTime()) / 1000)),
        } as any;
        const handoffSettings = store.getTeam(meeting.teamId)?.handoff;
        let summary = finalText.slice(0, 600);
        let handoffBrief: any;
        let deliveries: any[] = [];
        try {
          handoffBrief = await buildHandoffBrief(syntheticSession, flow, handoffSettings, { baseUrl: baseFor() });
          if (handoffBrief?.summary) summary = handoffBrief.summary;
          if (handoffSettings && handoffDestinations(handoffSettings).any) {
            deliveries = await deliverHandoff(syntheticSession, flow, handoffBrief, handoffSettings, {
              baseUrl: baseFor(),
              demoUrl: linkFor({}, flow),
              meetingHostUrl: `${baseFor()}/meet/${encodeURIComponent(flow.slug || flow.token)}`,
            });
          }
        } catch {
          /* summary/handoff is best effort; transcript stays available */
        }
        store.updateMeeting(meeting.id, {
          transcript: {
            status: 'ready',
            text: finalText.slice(0, 120_000),
            language: transcribed.language || language,
            ...(redaction ? { redaction } : {}),
            updatedAt: transcriptUpdatedAt,
          },
          summary,
          ...(handoffBrief ? { handoff: handoffBrief } : {}),
          ...(deliveries.length ? { handoffDeliveries: deliveries } : {}),
        });
      } catch (err) {
        const message = (err as Error)?.message || String(err);
        store.updateMeeting(meeting.id, {
          transcript: { status: 'error', error: message.slice(0, 500), updatedAt: new Date().toISOString() },
          botActions: { ...(store.getMeeting(meeting.id)?.botActions || {}), listen: { attempted: true, ok: false, error: message.slice(0, 500) } },
        });
      }
    })
    .catch((err) => {
      if (store.getMeeting(meeting.id)) {
        store.updateMeeting(meeting.id, {
          status: 'failed',
          error: (err as Error)?.message || String(err),
          endedAt: new Date().toISOString(),
        });
      }
    })
    .finally(() => {
      activeMeetingBots.delete(meeting.id);
    });
  return store.getMeeting(meeting.id);
}

async function checkDueMeetings(): Promise<void> {
  if (!config.meetingBotEnabled) return;
  const due = store
    .listMeetings()
    .filter((m) => m.status === 'scheduled' && new Date(m.scheduledAt).getTime() <= Date.now());
  for (const meeting of due) {
    if (activeMeetingBots.has(meeting.id)) continue;
    startMeetingBotFor(meeting);
  }
}

app.get('/api/meetings', async (req) => ({ meetings: store.listMeetings(teamIdFor(req)) }));

app.post('/api/meetings/schedule', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const body = (req.body || {}) as any;
  const flow = body.flowId ? teamFlow(req, String(body.flowId)) : undefined;
  if (!flow) return reply.code(404).send({ error: 'demo not found' });
  let meetingUrl: URL;
  try {
    meetingUrl = new URL(String(body.meetingUrl || '').trim());
    if (!/^https?:$/.test(meetingUrl.protocol)) throw new Error('protocol');
  } catch {
    return bad(reply, 'meetingUrl must be a valid http(s) URL.');
  }
  const when = body.scheduledAt ? new Date(String(body.scheduledAt)) : new Date();
  if (Number.isNaN(when.getTime())) return bad(reply, 'scheduledAt must be a valid date/time.');
  const platform = ['meet', 'zoom', 'teams', 'custom'].includes(body.platform) ? body.platform : 'meet';
  const durationMinutes = Math.max(1, Math.min(120, Number(body.durationMinutes) || 30));
  const displayName = String(body.displayName || flow.presenter || 'Remona').trim().slice(0, 80) || 'Remona';
  const chatMessage = body.chatMessage ? String(body.chatMessage).trim().slice(0, 1000) : undefined;
  const speakText = body.speakText ? String(body.speakText).trim().slice(0, 1000) : undefined;
  const shareScreen = body.shareScreen === true;
  const transcribe = body.transcribe === true;
  const consent = body.consent === true;
  if (transcribe && !consent) {
    return bad(reply, 'Confirm participant consent before enabling meeting transcription.');
  }
  const consentRecord = transcribe
    ? {
        confirmed: true,
        confirmedAt: new Date().toISOString(),
        confirmedBy: currentUser(req)?.email || 'workspace admin',
        statement: 'Meeting bot transcribes meeting audio with participant consent.',
        version: '1',
      }
    : undefined;
  const meeting = store.createMeeting({
    teamId: teamIdFor(req),
    flowId: flow.id,
    platform,
    meetingUrl: meetingUrl.toString(),
    scheduledAt: when.toISOString(),
    durationMinutes,
    displayName,
    ...(body.note ? { note: String(body.note) } : {}),
    ...(chatMessage ? { chatMessage } : {}),
    ...(speakText ? { speakText } : {}),
    ...(shareScreen ? { shareScreen: true } : {}),
    ...(transcribe ? { transcribe: true } : {}),
    ...(consentRecord ? { consent: consentRecord } : {}),
  });
  audit(req, 'meeting.scheduled', `${platform} ${meeting.scheduledAt}`);
  return reply.code(201).send({ meeting });
});

app.get('/api/meetings/:id', async (req, reply) => {
  const meeting = store.getMeeting(String((req.params as any).id), teamIdFor(req));
  if (!meeting) return reply.code(404).send({ error: 'meeting not found' });
  return { meeting, active: activeMeetingBots.has(meeting.id) };
});

app.post('/api/meetings/:id/join', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const meeting = store.getMeeting(String((req.params as any).id), teamIdFor(req));
  if (!meeting) return reply.code(404).send({ error: 'meeting not found' });
  if (meeting.status === 'cancelled') return bad(reply, 'Meeting is cancelled. Schedule a new one.');
  if (meeting.status === 'joining' || meeting.status === 'joined') {
    return reply.code(409).send({ error: 'Meeting bot is already active.' });
  }
  const updated = startMeetingBotFor(meeting);
  audit(req, 'meeting.bot_join', meeting.id);
  return reply.code(202).send({ meeting: updated });
});

app.post('/api/meetings/:id/stop', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const meeting = store.getMeeting(String((req.params as any).id), teamIdFor(req));
  if (!meeting) return reply.code(404).send({ error: 'meeting not found' });
  const controller = activeMeetingBots.get(meeting.id);
  if (!controller) return bad(reply, 'Meeting bot is not active.');
  controller.abort();
  return { ok: true, meeting: store.getMeeting(meeting.id) };
});

app.post('/api/meetings/:id/cancel', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const meeting = store.getMeeting(String((req.params as any).id), teamIdFor(req));
  if (!meeting) return reply.code(404).send({ error: 'meeting not found' });
  if (meeting.status !== 'scheduled') return bad(reply, 'Only a scheduled meeting can be cancelled.');
  activeMeetingBots.get(meeting.id)?.abort();
  const updated = store.updateMeeting(meeting.id, { status: 'cancelled', endedAt: new Date().toISOString(), detail: 'Cancelled' });
  return { meeting: updated };
});

app.delete('/api/meetings/:id', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const meeting = store.getMeeting(String((req.params as any).id), teamIdFor(req));
  if (!meeting) return reply.code(404).send({ error: 'meeting not found' });
  activeMeetingBots.get(meeting.id)?.abort();
  const ok = store.deleteMeeting(meeting.id, teamIdFor(req));
  return ok ? { ok: true } : reply.code(404).send({ error: 'meeting not found' });
});

app.post('/api/meetings', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const body = (req.body || {}) as any;
  const flow = body.flowId ? teamFlow(req, String(body.flowId)) : undefined;
  if (!flow) return reply.code(404).send({ error: 'demo not found' });
  const platform = ['meet', 'zoom', 'teams'].includes(body.platform) ? String(body.platform) : 'meet';
  const link = store.createShareLink(flow.id, `${platform}-call`, teamIdFor(req));
  const url = `${baseFor(req)}/l/${link.code}`;
  let slack = null;
  if (slackConfigured()) {
    slack = await postSlack(`Demo link ready for your ${platform} call: ${flow.name} — ${url}`);
  }
  return reply.code(201).send({ link, url, platform, slack });
});

/* ------------------------------ local TTS (Piper) ------------------------------ */

async function handleTts(reply: any, text: string, language: string, voiceProfileId?: string, flowKey?: string) {
  if (!text.trim()) return bad(reply, 'text is required');
  const flow = flowKey ? store.findFlow(String(flowKey)) : undefined;
  const speakText = applyPronunciations(text, flow?.pronunciations);
  const profileId = voiceProfileId || flow?.voiceProfileId;
  if (!ttsAvailableFor(language, profileId)) {
    return reply.code(404).send({
      error: 'TTS is not available for this language/voice profile. Check local voices or select another profile.',
    });
  }
  try {
    const audio = await synthesize(speakText, language, profileId);
    if (!audio) return bad(reply, 'Nothing to speak');
    const buf = fs.readFileSync(audio.file);
    const profile = store.getVoiceProfile(profileId);
    const voiceLabel =
      profile?.name ||
      audio.voice ||
      (audio.engine === 'kokoro'
        ? ttsInfo().voices?.en
        : audio.engine === 'piper'
          ? ttsInfo().voices?.sr
          : audio.engine) ||
      '';
    return reply
      .header('Content-Type', 'audio/wav')
      .header('Cache-Control', 'public, max-age=86400')
      .header('X-TTS-Engine', audio.engine)
      .header('X-TTS-Voice', voiceLabel)
      .header('X-TTS-Duration', String(audio.durationSeconds))
      .header('X-TTS-Url', audio.audioUrl)
      .send(buf);
  } catch (err) {
    return reply.code(500).send({ error: (err as Error).message });
  }
}

app.get('/api/tts', async (req, reply) => {
  const q = (req.query || {}) as any;
  return handleTts(
    reply,
    String(q.text || ''),
    String(q.language || q.lang || 'en'),
    q.voiceProfileId || q.profileId ? String(q.voiceProfileId || q.profileId) : undefined,
    q.flow ? String(q.flow) : undefined
  );
});

app.post('/api/tts', async (req, reply) => {
  const b = (req.body || {}) as any;
  return handleTts(
    reply,
    String(b.text || ''),
    String(b.language || 'en'),
    b.voiceProfileId || b.profileId ? String(b.voiceProfileId || b.profileId) : undefined,
    b.flow ? String(b.flow) : undefined
  );
});

function decodeReferenceAudio(base64: string): Buffer {
  const raw = String(base64 || '').replace(/^data:[^;]+;base64,/, '');
  const buf = Buffer.from(raw, 'base64');
  if (buf.length < 100) throw new Error('Reference audio is empty or too short');
  if (buf.length > 20 * 1024 * 1024) throw new Error('Reference audio is too large (max 20 MB)');
  try {
    return execFileSync(
      'ffmpeg',
      ['-v', 'error', '-i', 'pipe:0', '-ar', '16000', '-ac', '1', '-f', 'wav', 'pipe:1'],
      { input: buf, maxBuffer: 64 * 1024 * 1024, timeout: 30_000 }
    );
  } catch {
    if (buf.toString('ascii', 0, 4) === 'RIFF') return buf;
    throw new Error('Could not decode reference audio (use WAV, MP3, M4A, OGG or WebM)');
  }
}

function decodeModelUpload(base64: string, kind: string): Buffer {
  const raw = String(base64 || '').replace(/^data:[^;]+;base64,/, '');
  const buf = Buffer.from(raw, 'base64');
  if (!buf.length) throw new Error(`${kind} is empty`);
  const max = kind === 'RVC model' ? 120 * 1024 * 1024 : 20 * 1024 * 1024;
  if (buf.length > max) throw new Error(`${kind} is too large (max ${Math.round(max / 1024 / 1024)} MB)`);
  return buf;
}

function voiceEngines() {
  const cloud = cloudTtsInfo();
  return {
    kokoro: isKokoroAvailable(),
    piper: isPiperAvailable(),
    zipvoice: isZipVoiceAvailable(),
    rvc: isRvcAvailable(),
    elevenlabs: cloud.provider === 'elevenlabs',
    openai: cloud.provider === 'openai',
    cloud,
  };
}

async function mirrorVoiceFile(file: string) {
  const name = path.basename(file);
  await mirrorFileToS3(`voices/${name}`, file, name.endsWith('.wav') ? 'audio/wav' : 'application/octet-stream');
}

async function deleteVoiceAssetObjects(names: Array<string | undefined>) {
  for (const raw of names) {
    if (!raw) continue;
    await deleteObject(`voices/${path.basename(raw)}`);
  }
}

app.get('/api/voices', async (req) => ({
  profiles: store.listVoiceProfiles(teamIdFor(req)),
  engines: voiceEngines(),
  defaults: ttsInfo().voices || {},
}));

app.post('/api/voices', { bodyLimit: 140 * 1024 * 1024 }, async (req, reply) => {
  const body = (req.body || {}) as any;
  const teamId = teamIdFor(req);
  const engine = String(body.engine || 'kokoro');
  if (!['kokoro', 'piper', 'zipvoice', 'rvc'].includes(engine)) return bad(reply, 'engine must be kokoro, piper, zipvoice or rvc');
  const name = String(body.name || '').trim();
  if (!name) return bad(reply, 'name is required');
  const needsConsent = engine === 'zipvoice' || engine === 'rvc';
  const consentConfirmedBy = String(body.consentConfirmedBy || '').trim();
  if (needsConsent && (body.consent !== true || !consentConfirmedBy)) {
    return bad(reply, 'Voice cloning requires explicit consent: send consent: true and consentConfirmedBy (name or email of the person who gave permission).');
  }
  let referenceAudio: string | undefined;
  let rvcModel: string | undefined;
  let rvcIndex: string | undefined;
  let baseVoice: string | undefined;
  let rvcPitch: number | undefined;
  let sampleDurationSeconds: number | undefined;
  let sampleQuality: 'short' | 'ideal' | 'long' | undefined;
  const writtenFiles: string[] = [];
  try {
    if (engine === 'zipvoice') {
      if (!body.audio) return bad(reply, 'audio (base64 reference sample) is required for zipvoice');
      const referenceText = String(body.referenceText || '').trim();
      if (!referenceText) return bad(reply, 'referenceText (exact transcript) is required for zipvoice');
      const wav = decodeReferenceAudio(String(body.audio));
      sampleDurationSeconds = Math.round(wavDurationSeconds(wav) * 10) / 10;
      sampleQuality = sampleQualityFor(sampleDurationSeconds);
      fs.mkdirSync(config.tts.voicesDir, { recursive: true });
      const filename = `voice-${randomBytes(8).toString('hex')}.wav`;
      fs.writeFileSync(path.join(config.tts.voicesDir, filename), wav);
      writtenFiles.push(path.join(config.tts.voicesDir, filename));
      referenceAudio = filename;
    }
    if (engine === 'rvc') {
      if (!body.model) return bad(reply, 'model (base64 .pth file) is required for rvc');
      const pitch = body.pitch !== undefined ? Number(body.pitch) : 0;
      if (!Number.isFinite(pitch) || pitch < -24 || pitch > 24) return bad(reply, 'pitch must be between -24 and 24');
      fs.mkdirSync(config.tts.voicesDir, { recursive: true });
      const modelName = `rvc-model-${randomBytes(8).toString('hex')}.pth`;
      fs.writeFileSync(path.join(config.tts.voicesDir, modelName), decodeModelUpload(String(body.model), 'RVC model'));
      writtenFiles.push(path.join(config.tts.voicesDir, modelName));
      rvcModel = modelName;
      if (body.index) {
        const indexName = `rvc-index-${randomBytes(8).toString('hex')}.index`;
        fs.writeFileSync(path.join(config.tts.voicesDir, indexName), decodeModelUpload(String(body.index), 'RVC index'));
        writtenFiles.push(path.join(config.tts.voicesDir, indexName));
        rvcIndex = indexName;
      }
      baseVoice = String(body.baseVoice || 'af_heart').trim() || 'af_heart';
      rvcPitch = pitch;
    }
    const profile = store.createVoiceProfile({
      name,
      engine: engine as any,
      language: String(body.language || 'en'),
      voice: body.voice ? String(body.voice) : engine === 'kokoro' ? 'af_heart' : undefined,
      referenceAudio,
      referenceText: body.referenceText ? String(body.referenceText) : undefined,
      rvcModel,
      rvcIndex,
      baseVoice,
      rvcPitch,
      sampleDurationSeconds,
      sampleQuality,
      description: body.description ? String(body.description) : undefined,
      ...(needsConsent
        ? {
            consent: {
              confirmed: true,
              confirmedBy: consentConfirmedBy,
              confirmedAt: new Date().toISOString(),
              statement: String(body.consentStatement || 'I confirm I have permission to clone this voice for this workspace.').slice(0, 600),
            },
          }
        : {}),
      teamId,
    });
    for (const file of writtenFiles) await mirrorVoiceFile(file);
    audit(req, 'voice.created', profile.name);
    return reply.code(201).send({ profile, engines: voiceEngines() });
  } catch (err) {
    for (const file of writtenFiles) {
      try {
        fs.unlinkSync(file);
      } catch {
        /* ignore */
      }
    }
    return bad(reply, (err as Error).message);
  }
});

app.patch('/api/voices/:id', { bodyLimit: 140 * 1024 * 1024 }, async (req, reply) => {
  const existing = store.getVoiceProfile(String((req.params as any).id), teamIdFor(req));
  if (!existing) return reply.code(404).send({ error: 'voice profile not found' });
  const body = (req.body || {}) as any;
  let referenceAudio = existing.referenceAudio;
  let rvcModel = existing.rvcModel;
  let rvcIndex = existing.rvcIndex;
  let sampleDurationSeconds = existing.sampleDurationSeconds;
  let sampleQuality = existing.sampleQuality;
  const oldFiles: string[] = [];
  const newFiles: string[] = [];
  try {
    if (body.audio) {
      const wav = decodeReferenceAudio(String(body.audio));
      sampleDurationSeconds = Math.round(wavDurationSeconds(wav) * 10) / 10;
      sampleQuality = sampleQualityFor(sampleDurationSeconds);
      fs.mkdirSync(config.tts.voicesDir, { recursive: true });
      const filename = `voice-${randomBytes(8).toString('hex')}.wav`;
      newFiles.push(path.join(config.tts.voicesDir, filename));
      fs.writeFileSync(newFiles[newFiles.length - 1], wav);
      referenceAudio = filename;
      oldFiles.push(existing.referenceAudio ? path.join(config.tts.voicesDir, existing.referenceAudio) : '');
    }
    if (body.model) {
      fs.mkdirSync(config.tts.voicesDir, { recursive: true });
      const modelName = `rvc-model-${randomBytes(8).toString('hex')}.pth`;
      const file = path.join(config.tts.voicesDir, modelName);
      fs.writeFileSync(file, decodeModelUpload(String(body.model), 'RVC model'));
      newFiles.push(file);
      rvcModel = modelName;
      oldFiles.push(existing.rvcModel ? path.join(config.tts.voicesDir, existing.rvcModel) : '');
    }
    if (body.index) {
      fs.mkdirSync(config.tts.voicesDir, { recursive: true });
      const indexName = `rvc-index-${randomBytes(8).toString('hex')}.index`;
      const file = path.join(config.tts.voicesDir, indexName);
      fs.writeFileSync(file, decodeModelUpload(String(body.index), 'RVC index'));
      newFiles.push(file);
      rvcIndex = indexName;
      oldFiles.push(existing.rvcIndex ? path.join(config.tts.voicesDir, existing.rvcIndex) : '');
    }
    if (body.pitch !== undefined) {
      const pitch = Number(body.pitch);
      if (!Number.isFinite(pitch) || pitch < -24 || pitch > 24) return bad(reply, 'pitch must be between -24 and 24');
    }
    const updated = store.updateVoiceProfile(existing.id, {
      ...(body.name !== undefined ? { name: String(body.name) } : {}),
      ...(body.language !== undefined ? { language: String(body.language) } : {}),
      ...(body.voice !== undefined ? { voice: String(body.voice) } : {}),
      ...(body.referenceText !== undefined ? { referenceText: String(body.referenceText) } : {}),
      ...(body.description !== undefined ? { description: String(body.description) } : {}),
      ...(body.engine !== undefined ? { engine: body.engine } : {}),
      ...(body.baseVoice !== undefined ? { baseVoice: String(body.baseVoice) } : {}),
      ...(body.pitch !== undefined ? { rvcPitch: Number(body.pitch) } : {}),
      ...(referenceAudio !== existing.referenceAudio ? { referenceAudio } : {}),
      ...(rvcModel !== existing.rvcModel ? { rvcModel } : {}),
      ...(rvcIndex !== existing.rvcIndex ? { rvcIndex } : {}),
      ...(sampleDurationSeconds !== existing.sampleDurationSeconds ? { sampleDurationSeconds } : {}),
      ...(sampleQuality !== existing.sampleQuality ? { sampleQuality } : {}),
    }, teamIdFor(req));
    const removedFiles: string[] = [];
    for (const oldFile of oldFiles) {
      if (!oldFile || newFiles.includes(oldFile)) continue;
      try {
        fs.unlinkSync(oldFile);
      } catch {
        /* ignore */
      }
      removedFiles.push(oldFile);
    }
    for (const file of newFiles) await mirrorVoiceFile(file);
    await deleteVoiceAssetObjects(removedFiles);
    return { profile: updated };
  } catch (err) {
    for (const file of newFiles) {
      try {
        fs.unlinkSync(file);
      } catch {
        /* ignore */
      }
    }
    return bad(reply, (err as Error).message);
  }
});

app.delete('/api/voices/:id', async (req, reply) => {
  const existing = store.getVoiceProfile(String((req.params as any).id), teamIdFor(req));
  if (!existing) return reply.code(404).send({ error: 'voice profile not found' });
  store.deleteVoiceProfile(existing.id, teamIdFor(req));
  audit(req, 'voice.deleted', existing.name);
  for (const file of [existing.referenceAudio, existing.rvcModel, existing.rvcIndex]) {
    if (!file) continue;
    try {
      fs.unlinkSync(path.join(config.tts.voicesDir, path.basename(file)));
    } catch {
      /* ignore */
    }
  }
  await deleteVoiceAssetObjects([existing.referenceAudio, existing.rvcModel, existing.rvcIndex]);
  return { ok: true };
});

app.post('/api/voices/:id/consent/revoke', async (req, reply) => {
  const user = (req as any).authUser as User | undefined;
  const profile = store.revokeVoiceConsent(String((req.params as any).id), user?.email || 'workspace', teamIdFor(req));
  if (!profile) return reply.code(404).send({ error: 'voice profile not found' });
  audit(req, 'voice.consent_revoked', profile.name);
  return { profile };
});

/* ------------------------------ Voice Studio / brand voices ------------------------------ */

function brandVoicePronunciationsFrom(body: any): Pronunciation[] | undefined {
  let raw = body?.pronunciations;
  if (raw === undefined && typeof body?.pronunciationsText === 'string') {
    raw = String(body.pronunciationsText)
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const index = line.indexOf('=');
        if (index < 0) throw new Error('Each pronunciation line must use: written = spoken');
        return { from: line.slice(0, index).trim(), to: line.slice(index + 1).trim() };
      });
  }
  if (raw === undefined) return undefined;
  return normalizePronunciations(raw, { strict: true });
}

function validateBrandVoiceProfiles(teamId: string, voiceProfileId: string | undefined, variants: Array<{ voiceProfileId?: string }>): void {
  if (voiceProfileId && !store.getVoiceProfile(voiceProfileId, teamId)) throw new Error('voice profile not found');
  for (const variant of variants) {
    if (variant.voiceProfileId && !store.getVoiceProfile(variant.voiceProfileId, teamId)) {
      throw new Error('variant voice profile not found');
    }
  }
}

app.get('/api/brand-voices', async (req) => {
  const teamId = teamIdFor(req);
  return {
    voices: store.listBrandVoices(teamId),
    templates: BRAND_VOICE_TEMPLATES,
    languages: SUPPORTED_LANGUAGES,
  };
});

app.get('/api/brand-voices/:id', async (req, reply) => {
  const voice = store.getBrandVoice(teamIdFor(req), String((req.params as any).id));
  if (!voice) return reply.code(404).send({ error: 'brand voice preset not found' });
  return { voice };
});

app.post('/api/brand-voices', async (req, reply) => {
  const body = (req.body || {}) as any;
  const teamId = teamIdFor(req);
  const name = String(body.name || '').trim();
  if (!name) return bad(reply, 'name is required');
  const language = supportedLanguage(body.language || 'en');
  if (!language) return bad(reply, 'language is not supported');
  const voiceProfileId = body.voiceProfileId ? String(body.voiceProfileId).trim() : undefined;
  try {
    const variants = normalizeVariants(body.variants || [], { strict: true });
    validateBrandVoiceProfiles(teamId, voiceProfileId, variants);
    const pronunciations = brandVoicePronunciationsFrom(body) || [];
    const voice = store.createBrandVoice(teamId, {
      name,
      language,
      voiceProfileId,
      variants,
      pronunciations,
      description: body.description ? String(body.description) : undefined,
      tone: body.tone ? String(body.tone) : undefined,
      sampleText: body.sampleText ? String(body.sampleText) : undefined,
    });
    if (!voice) return reply.code(404).send({ error: 'team not found' });
    audit(req, 'brand_voice.created', `${voice.name} · ${voice.language} · ${pronunciations.length} pronunciation(s) · ${variants.length} variant(s)`);
    return reply.code(201).send({ voice, templates: BRAND_VOICE_TEMPLATES });
  } catch (err) {
    return bad(reply, (err as Error).message);
  }
});

app.patch('/api/brand-voices/:id', async (req, reply) => {
  const body = (req.body || {}) as any;
  const teamId = teamIdFor(req);
  const existing = store.getBrandVoice(teamId, String((req.params as any).id));
  if (!existing) return reply.code(404).send({ error: 'brand voice preset not found' });
  try {
    let language: string | undefined;
    if (body.language !== undefined) {
      language = supportedLanguage(body.language) || undefined;
      if (!language) return bad(reply, 'language is not supported');
    }
    const voiceProfileId = body.voiceProfileId !== undefined ? String(body.voiceProfileId || '').trim() : undefined;
    const variants = body.variants !== undefined ? normalizeVariants(body.variants, { strict: true }) : undefined;
    validateBrandVoiceProfiles(teamId, voiceProfileId || undefined, variants || []);
    const pronunciations = body.pronunciations !== undefined || body.pronunciationsText !== undefined ? brandVoicePronunciationsFrom(body) || [] : undefined;
    if (body.name !== undefined && !String(body.name || '').trim()) return bad(reply, 'name is required');
    const voice = store.updateBrandVoice(teamId, existing.id, {
      ...(body.name !== undefined ? { name: String(body.name) } : {}),
      ...(body.description !== undefined ? { description: String(body.description || '') } : {}),
      ...(language !== undefined ? { language } : {}),
      ...(voiceProfileId !== undefined ? { voiceProfileId: voiceProfileId || null } : {}),
      ...(body.tone !== undefined ? { tone: String(body.tone || '') } : {}),
      ...(body.sampleText !== undefined ? { sampleText: String(body.sampleText || '') } : {}),
      ...(pronunciations !== undefined ? { pronunciations } : {}),
      ...(variants !== undefined ? { variants } : {}),
    });
    if (!voice) return reply.code(404).send({ error: 'brand voice preset not found' });
    audit(req, 'brand_voice.updated', voice.name);
    return { voice };
  } catch (err) {
    return bad(reply, (err as Error).message);
  }
});

app.delete('/api/brand-voices/:id', async (req, reply) => {
  const teamId = teamIdFor(req);
  const existing = store.getBrandVoice(teamId, String((req.params as any).id));
  if (!existing) return reply.code(404).send({ error: 'brand voice preset not found' });
  store.deleteBrandVoice(teamId, existing.id);
  audit(req, 'brand_voice.deleted', existing.name);
  return { ok: true };
});

app.post('/api/brand-voices/:id/preview', async (req, reply) => {
  const teamId = teamIdFor(req);
  const voice = store.getBrandVoice(teamId, String((req.params as any).id));
  if (!voice) return reply.code(404).send({ error: 'brand voice preset not found' });
  const body = (req.body || {}) as any;
  const requested = supportedLanguage(body.language) || voice.language;
  const resolved = resolveBrandVoiceVariant(voice, requested);
  const profile = resolved.voiceProfileId ? store.getVoiceProfile(resolved.voiceProfileId, teamId) : undefined;
  if (resolved.voiceProfileId && !profile) return bad(reply, 'variant voice profile not found');
  const text = String(body.text || voice.sampleText || 'Hello, this is a short preview of our brand voice.').trim().slice(0, 1000);
  if (!text) return bad(reply, 'text is required');
  if (!ttsAvailableFor(resolved.language, profile?.id)) {
    return reply.code(404).send({ error: 'TTS is not available for this language/voice profile. Check local voices or select another profile.' });
  }
  try {
    const audio = await synthesize(applyPronunciations(text, voice.pronunciations), resolved.language, profile?.id);
    if (!audio) return bad(reply, 'Nothing to speak');
    const buf = fs.readFileSync(audio.file);
    return reply
      .header('Content-Type', 'audio/wav')
      .header('Cache-Control', 'public, max-age=86400')
      .header('X-Brand-Voice', voice.name)
      .header('X-Brand-Voice-Language', resolved.language)
      .header('X-TTS-Engine', audio.engine)
      .header('X-TTS-Voice', profile?.name || audio.voice || voice.name)
      .header('X-TTS-Duration', String(audio.durationSeconds))
      .send(buf);
  } catch (err) {
    return reply.code(500).send({ error: (err as Error).message });
  }
});

app.post('/api/brand-voices/:id/apply', async (req, reply) => {
  const teamId = teamIdFor(req);
  const voice = store.getBrandVoice(teamId, String((req.params as any).id));
  if (!voice) return reply.code(404).send({ error: 'brand voice preset not found' });
  const body = (req.body || {}) as any;
  const flow = teamFlow(req, String(body.flowId || ''));
  if (!flow) return reply.code(404).send({ error: 'demo not found' });
  const requested = supportedLanguage(body.language) || supportedLanguage(flow.language) || voice.language;
  const resolved = resolveBrandVoiceVariant(voice, requested);
  const profile = resolved.voiceProfileId ? store.getVoiceProfile(resolved.voiceProfileId, teamId) : undefined;
  if (resolved.voiceProfileId && !profile) {
    return bad(reply, 'variant voice profile not found');
  }
  if (profile?.consent?.revokedAt) {
    return reply.code(409).send({ error: 'This voice profile consent was revoked; pick another voice before applying the brand voice.' });
  }
  const updated = store.updateFlow(
    flow.id,
    {
      language: resolved.language,
      voiceProfileId: resolved.voiceProfileId,
      pronunciations: voice.pronunciations.map((p) => ({ ...p })),
    },
    teamId
  );
  if (!updated) return reply.code(404).send({ error: 'demo not found' });
  audit(req, 'brand_voice.applied', `${voice.name} → ${updated.name} (${resolved.language})`);
  return {
    ok: true,
    voice,
    applied: {
      language: resolved.language,
      voiceProfileId: resolved.voiceProfileId || null,
      pronunciations: voice.pronunciations,
    },
    flow: updated,
  };
});

app.get('/audio/:name', async (req, reply) => {
  const name = String((req.params as any).name || '');
  if (!/^[a-f0-9]{16,64}\.wav$/.test(name)) return reply.code(404).send({ error: 'not found' });
  const file = path.join(audioCacheDir(), name);
  return sendMediaFile(reply, file, `audio/${name}`, 'audio/wav', 'public, max-age=86400');
});

/* ------------------------------ legacy dashboard API ------------------------------ */

app.get('/api/flows', async (req) => ({ flows: store.listFlows(true, teamIdFor(req)) }));

app.post('/api/flows', async (req, reply) => {
  try {
    const flow = await createFlowFromBody(req.body || {}, teamIdFor(req));
    audit(req, 'flow.created', flow.name);
    return reply.code(201).send({ flow });
  } catch (err) {
    return bad(reply, (err as Error).message);
  }
});

function publicAuthorProfile(team: Team | undefined) {
  const author = team?.marketplaceAuthor;
  if (!author || (!author.displayName && !author.verified)) return null;
  return {
    displayName: author.displayName || team?.name || 'Remona author',
    verified: Boolean(author.verified),
    ...(author.website ? { website: author.website } : {}),
    ...(author.supportEmail ? { supportEmail: author.supportEmail } : {}),
    ...(author.verifiedAt ? { verifiedAt: author.verifiedAt } : {}),
  };
}

function publicReview(review: ReturnType<typeof store.listMarketplaceReviews>[number]) {
  return {
    id: review.id,
    flowId: review.flowId,
    authorName: review.authorName,
    rating: review.rating,
    ...(review.title ? { title: review.title } : {}),
    ...(review.body ? { body: review.body } : {}),
    ...(review.verifiedInstall ? { verifiedInstall: true } : {}),
    createdAt: review.createdAt,
    ...(review.updatedAt ? { updatedAt: review.updatedAt } : {}),
  };
}

function ratingSummary(flowId: string) {
  const reviews = store.listMarketplaceReviews(flowId);
  const count = reviews.length;
  const average = count ? Math.round((reviews.reduce((sum, review) => sum + review.rating, 0) / count) * 10) / 10 : 0;
  const distribution = [5, 4, 3, 2, 1].map((stars) => ({
    stars,
    count: reviews.filter((review) => review.rating === stars).length,
  }));
  return { average, count, distribution };
}

function publicGalleryDemo(req: any, flow: Flow) {
  const team = store.getTeam(flow.teamId);
  const portal = team?.portalSlug
    ? { slug: team.portalSlug, name: team.branding?.brandName || team.name }
    : null;
  return {
    id: flow.id,
    slug: flow.slug || flow.token,
    token: flow.token,
    name: flow.name,
    product: flow.product,
    goal: flow.goal,
    presenter: flow.presenter,
    mode: flow.mode,
    language: flow.language,
    screens: flow.screens.length,
    preview_image: flow.screens.find((s) => s && s.image)?.image || null,
    url: `${baseFor(req)}/d/${encodeURIComponent(flow.slug || flow.token)}`,
    portal,
    marketplace: flow.marketplace || null,
    author: publicAuthorProfile(team),
    rating: ratingSummary(flow.id),
    forked_from: flow.forkedFrom || null,
    updated_at: flow.updatedAt,
  };
}

function forkFlowForReq(req: any, flow: Flow, teamId?: string, opts: { incrementInstall?: boolean } = {}): Flow {
  const baseSlug = `${flow.slug || flow.token || 'demo'}-fork`;
  const forked = store.createFlow(
    {
      name: `${flow.name} (fork)`,
      product: flow.product,
      audience: flow.audience,
      goal: flow.goal,
      opening: flow.opening,
      headline: flow.headline,
      presenter: flow.presenter,
      targetUrl: flow.targetUrl,
      knowledge: flow.knowledge,
      knowledgeUrls: flow.knowledgeUrls,
      links: flow.links,
      allowedOrigins: flow.allowedOrigins,
      steps: flow.steps,
      branches: flow.branches,
      mode: flow.mode,
      status: 'paused',
      listed: false,
      privateFork: true,
      forkedFrom: {
        demoId: flow.id,
        name: flow.name,
        ...(flow.slug ? { slug: flow.slug } : {}),
        at: new Date().toISOString(),
      },
      sandbox: flow.sandbox,
      screens: flow.screens,
      language: flow.language,
      voiceProfileId: !teamId || teamId === flow.teamId ? flow.voiceProfileId : undefined,
      pronunciations: flow.pronunciations,
      sttHotwords: flow.sttHotwords,
      brandColor: flow.brandColor,
      brandAccent: flow.brandAccent,
      brandTagline: flow.brandTagline,
      brandLogo: flow.brandLogo,
      videoTemplate: flow.videoTemplate,
      videoMusic: flow.videoMusic,
      videoLanguage: flow.videoLanguage,
      maxMinutes: flow.maxMinutes,
      maxSessionsPerDay: flow.maxSessionsPerDay,
      askEmail: flow.askEmail,
      theme: flow.theme,
      ctaLabel: flow.ctaLabel,
      ctaUrl: flow.ctaUrl,
      ab: flow.ab,
      agentMode: flow.agentMode,
      qualify: flow.qualify,
      slug: baseSlug,
    },
    teamId
  );
  if (opts.incrementInstall) {
    const installs = (flow.marketplace?.installs || 0) + 1;
    store.updateFlow(flow.id, { marketplace: { ...(flow.marketplace || {}), installs } }, flow.teamId);
  }
  return forked;
}

app.get('/api/marketplace/templates', async (req) => {
  const q = (req.query || {}) as any;
  const search = String(q.q || '').trim().toLowerCase();
  const category = String(q.category || '').trim().toLowerCase();
  const tag = String(q.tag || '').trim().toLowerCase();
  const sort = ['popular', 'newest', 'name'].includes(String(q.sort)) ? String(q.sort) : 'popular';
  let flows = store.listFlows(true).filter((f) => f.listed && f.status === 'active');
  const categoryCounts = new Map<string, number>();
  const tagCounts = new Map<string, number>();
  for (const flow of flows) {
    const cat = flow.marketplace?.category || 'General';
    categoryCounts.set(cat, (categoryCounts.get(cat) || 0) + 1);
    for (const t of flow.marketplace?.tags || []) tagCounts.set(t, (tagCounts.get(t) || 0) + 1);
  }
  if (search) {
    flows = flows.filter((flow) =>
      [flow.name, flow.product, flow.goal, flow.marketplace?.description || '', flow.marketplace?.author || '', ...(flow.marketplace?.tags || [])]
        .join(' ')
        .toLowerCase()
        .includes(search)
    );
  }
  if (category) flows = flows.filter((flow) => (flow.marketplace?.category || 'general').toLowerCase() === category);
  if (tag) flows = flows.filter((flow) => (flow.marketplace?.tags || []).some((t) => t.toLowerCase() === tag));
  if (sort === 'popular') {
    flows.sort((a, b) => (b.marketplace?.installs || 0) - (a.marketplace?.installs || 0) || b.updatedAt.localeCompare(a.updatedAt));
  } else if (sort === 'name') {
    flows.sort((a, b) => a.name.localeCompare(b.name));
  } else {
    flows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  const total = flows.length;
  const limit = Math.max(1, Math.min(100, Number(q.limit) || 50));
  const offset = Math.max(0, Number(q.offset) || 0);
  return {
    templates: flows.slice(offset, offset + limit).map((flow) => publicGalleryDemo(req, flow)),
    total,
    limit,
    offset,
    categories: [...categoryCounts.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    tags: [...tagCounts.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    at: new Date().toISOString(),
  };
});

function marketplaceTemplateFor(key: string): Flow | undefined {
  return store
    .listFlows(true)
    .find((f) => f.listed && f.status === 'active' && (f.slug === key || f.token === key || f.id === key));
}

function authorVerificationHost(website: string | undefined): string | undefined {
  if (!website) return undefined;
  try {
    const hostname = new URL(website).hostname.toLowerCase().replace(/\.$/, '');
    return normalizeDomainHostname(hostname);
  } catch {
    return undefined;
  }
}

function authorVerificationInstructions(team: Team) {
  const author = team.marketplaceAuthor;
  const hostname = authorVerificationHost(author?.website);
  if (!author?.verificationToken || !hostname) return null;
  return {
    hostname,
    txtName: `_remona-author.${hostname}`,
    txtValue: `remona-author=${author.verificationToken}`,
    note: 'Publish this TXT record on your website domain, then verify. A verified author badge appears on every public template from this workspace.',
  };
}

async function verifyAuthorDns(website: string, token: string): Promise<{ ok: boolean; error?: string; detail?: string }> {
  const hostname = authorVerificationHost(website);
  if (!hostname) return { ok: false, error: 'Add a valid website URL first.' };
  const resolver = new Resolver({ timeout: 3000, tries: 1 });
  if (config.customDomainDnsServers.length) resolver.setServers(config.customDomainDnsServers);
  try {
    const records = await resolver.resolveTxt(`_remona-author.${hostname}`);
    const values = records.map((parts) => parts.join('')).map((value) => value.trim());
    if (values.some((value) => value.includes(token))) {
      return { ok: true, detail: `TXT record matched on _remona-author.${hostname}` };
    }
    return { ok: false, error: 'TXT record found but the author token did not match.' };
  } catch (err) {
    return { ok: false, error: `TXT lookup failed: ${(err as Error).message || String(err)}`.slice(0, 300) };
  }
}

app.get('/api/marketplace/author', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const author = team.marketplaceAuthor || {};
  return {
    author: {
      displayName: author.displayName || '',
      website: author.website || '',
      supportEmail: author.supportEmail || '',
      verified: Boolean(author.verified),
      verifiedAt: author.verifiedAt || null,
      requestedAt: author.requestedAt || null,
    },
    instructions: authorVerificationInstructions(team),
  };
});

app.patch('/api/marketplace/author', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const body = (req.body || {}) as any;
  const patch: Record<string, any> = {};
  if (body.displayName !== undefined) patch.displayName = String(body.displayName || '').trim().slice(0, 120);
  if (body.supportEmail !== undefined) patch.supportEmail = String(body.supportEmail || '').trim().slice(0, 200);
  if (body.website !== undefined) {
    const raw = String(body.website || '').trim();
    if (raw) {
      const hostname = authorVerificationHost(raw);
      if (!hostname) return bad(reply, 'Enter a valid website URL, e.g. https://yourcompany.com.');
    }
    patch.website = raw.slice(0, 300);
  }
  const websiteChanged = patch.website !== undefined && patch.website !== (team.marketplaceAuthor?.website || '');
  if (websiteChanged) {
    patch.verificationToken = '';
    patch.requestedAt = '';
    patch.verified = false;
    patch.verifiedAt = '';
  }
  const updated = store.updateTeam(team.id, { marketplaceAuthor: patch });
  if (!updated) return reply.code(500).send({ error: 'Could not update author profile.' });
  audit(req, 'marketplace.author_updated', updated.marketplaceAuthor?.displayName || '');
  return {
    author: {
      displayName: updated.marketplaceAuthor?.displayName || '',
      website: updated.marketplaceAuthor?.website || '',
      supportEmail: updated.marketplaceAuthor?.supportEmail || '',
      verified: Boolean(updated.marketplaceAuthor?.verified),
      verifiedAt: updated.marketplaceAuthor?.verifiedAt || null,
      requestedAt: updated.marketplaceAuthor?.requestedAt || null,
    },
    instructions: authorVerificationInstructions(updated),
  };
});

app.post('/api/marketplace/author/verify/request', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  if (!authorVerificationHost(team.marketplaceAuthor?.website)) {
    return bad(reply, 'Save a valid website URL before verifying your author profile.');
  }
  const token = team.marketplaceAuthor?.verificationToken || randomBytes(16).toString('hex');
  const updated = store.updateTeam(team.id, {
    marketplaceAuthor: {
      verificationToken: token,
      requestedAt: new Date().toISOString(),
    },
  });
  if (!updated) return reply.code(500).send({ error: 'Could not start verification.' });
  audit(req, 'marketplace.author_verification_requested', updated.marketplaceAuthor?.website || '');
  return { author: { verified: Boolean(updated.marketplaceAuthor?.verified) }, instructions: authorVerificationInstructions(updated) };
});

app.post('/api/marketplace/author/verify', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const token = team.marketplaceAuthor?.verificationToken;
  if (!token) return bad(reply, 'Request a verification token first.');
  const checked = await verifyAuthorDns(team.marketplaceAuthor?.website || '', token);
  if (!checked.ok) return reply.code(400).send({ error: checked.error || 'Author verification failed.' });
  const updated = store.updateTeam(team.id, {
    marketplaceAuthor: { verified: true, verifiedAt: new Date().toISOString() },
  });
  if (!updated) return reply.code(500).send({ error: 'Could not verify author.' });
  audit(req, 'marketplace.author_verified', updated.marketplaceAuthor?.website || '');
  return {
    author: {
      displayName: updated.marketplaceAuthor?.displayName || '',
      website: updated.marketplaceAuthor?.website || '',
      supportEmail: updated.marketplaceAuthor?.supportEmail || '',
      verified: true,
      verifiedAt: updated.marketplaceAuthor?.verifiedAt || null,
      requestedAt: updated.marketplaceAuthor?.requestedAt || null,
    },
    detail: checked.detail,
  };
});

app.get('/api/marketplace/templates/:slug/reviews', async (req, reply) => {
  const flow = marketplaceTemplateFor(String((req.params as any).slug || '').trim());
  if (!flow) return reply.code(404).send({ error: 'template not found' });
  return {
    reviews: store.listMarketplaceReviews(flow.id).map(publicReview),
    summary: ratingSummary(flow.id),
  };
});

app.post('/api/marketplace/templates/:slug/reviews', async (req, reply) => {
  const flow = marketplaceTemplateFor(String((req.params as any).slug || '').trim());
  if (!flow) return reply.code(404).send({ error: 'template not found' });
  const user = (req as any).authUser as User | undefined;
  if (user && isReadOnlyRole(reqRole(req))) {
    return reply.code(403).send({ error: `The ${reqRole(req)} role is read-only and cannot post reviews.` });
  }
  const reviewerTeamId = user ? teamIdFor(req) : undefined;
  if (reviewerTeamId && reviewerTeamId === flow.teamId) {
    return reply.code(403).send({ error: 'You cannot review your own template.' });
  }
  const body = (req.body || {}) as any;
  const authorName = String(body.authorName || '').trim().slice(0, 120);
  const rating = Number(body.rating);
  if (!authorName) return bad(reply, 'Enter your name.');
  if (!Number.isFinite(rating) || rating < 1 || rating > 5) return bad(reply, 'Rating must be between 1 and 5.');
  const email = String(body.email || '').trim().toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return bad(reply, 'Enter a valid email address or leave it empty.');
  const title = body.title !== undefined ? String(body.title || '').trim().slice(0, 160) : undefined;
  const reviewBody = body.body !== undefined ? String(body.body || '').trim().slice(0, 4000) : undefined;
  let verifiedInstall = false;
  if (reviewerTeamId) {
    verifiedInstall = store
      .listFlows(true, reviewerTeamId)
      .some((candidate) => candidate.forkedFrom?.demoId === flow.id);
  }
  const review = store.upsertMarketplaceReview({
    flowId: flow.id,
    ...(reviewerTeamId ? { teamId: reviewerTeamId } : {}),
    authorName,
    ...(email ? { email } : {}),
    rating,
    ...(title !== undefined ? { title } : {}),
    ...(reviewBody !== undefined ? { body: reviewBody } : {}),
    verifiedInstall,
  });
  if (!review) return reply.code(500).send({ error: 'Could not save review.' });
  audit(req, 'marketplace.review_saved', `${flow.name} (${rating}/5)`);
  return reply.code(201).send({ review: publicReview(review), summary: ratingSummary(flow.id) });
});

app.get('/api/flows/:id/reviews', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const flow = teamFlow(req, String((req.params as any).id));
  if (!flow) return reply.code(404).send({ error: 'flow not found' });
  return {
    reviews: store.listMarketplaceReviews(flow.id, { includeHidden: true }).map((review) => ({
      ...publicReview(review),
      ...(review.email ? { email: review.email } : {}),
      ...(review.hidden ? { hidden: true } : {}),
    })),
    summary: ratingSummary(flow.id),
  };
});

app.patch('/api/marketplace/reviews/:id', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const review = store.getMarketplaceReview(String((req.params as any).id || ''));
  if (!review) return reply.code(404).send({ error: 'review not found' });
  const flow = store.getFlow(review.flowId, teamIdFor(req));
  if (!flow) return reply.code(404).send({ error: 'review not found' });
  const body = (req.body || {}) as any;
  if (typeof body.hidden !== 'boolean') return bad(reply, 'hidden must be true or false.');
  const updated = store.setMarketplaceReviewHidden(review.id, body.hidden);
  if (!updated) return reply.code(500).send({ error: 'Could not update review.' });
  audit(req, body.hidden ? 'marketplace.review_hidden' : 'marketplace.review_restored', flow.name);
  return { review: { ...publicReview(updated), ...(updated.hidden ? { hidden: true } : {}) }, summary: ratingSummary(flow.id) };
});

app.delete('/api/marketplace/reviews/:id', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const review = store.getMarketplaceReview(String((req.params as any).id || ''));
  if (!review) return reply.code(404).send({ error: 'review not found' });
  const flow = store.getFlow(review.flowId, teamIdFor(req));
  if (!flow) return reply.code(404).send({ error: 'review not found' });
  const ok = store.deleteMarketplaceReview(review.id);
  if (ok) audit(req, 'marketplace.review_deleted', flow.name);
  return ok ? { ok: true } : reply.code(404).send({ error: 'review not found' });
});

app.get('/api/marketplace/collections', async (req) => {
  const collections = store.listMarketplaceCollections();
  return {
    collections: collections
      .map((collection) => {
        const templates = collection.templateIds
          .map((id) => store.getFlow(id))
          .filter((flow): flow is Flow => Boolean(flow && flow.listed && flow.status === 'active'))
          .map((flow) => publicGalleryDemo(req, flow));
        const { createdByTeamId: _createdByTeamId, ...publicCollection } = collection;
        return {
          ...publicCollection,
          templates,
        };
      })
      .filter((collection) => collection.templates.length > 0),
  };
});

app.post('/api/marketplace/collections', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const body = (req.body || {}) as any;
  const name = String(body.name || '').trim().slice(0, 120);
  if (!name) return bad(reply, 'Collection name is required.');
  if (body.templateIds !== undefined && !Array.isArray(body.templateIds)) return bad(reply, 'templateIds must be a list.');
  const templateIds = Array.isArray(body.templateIds)
    ? body.templateIds.map((id: any) => String(id)).filter((id: string) => Boolean(store.getFlow(id))).slice(0, 100)
    : [];
  if (!templateIds.length) return bad(reply, 'Select at least one existing template.');
  const collection = store.createMarketplaceCollection({
    name,
    ...(body.description ? { description: String(body.description).trim().slice(0, 600) } : {}),
    templateIds,
    featured: Boolean(body.featured),
    createdByTeamId: teamIdFor(req),
  });
  audit(req, 'marketplace.collection_created', collection.name);
  return reply.code(201).send({ collection });
});

app.patch('/api/marketplace/collections/:id', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const existing = store.getMarketplaceCollection(String((req.params as any).id || ''));
  if (!existing) return reply.code(404).send({ error: 'collection not found' });
  const body = (req.body || {}) as any;
  if (body.templateIds !== undefined && !Array.isArray(body.templateIds)) return bad(reply, 'templateIds must be a list.');
  const patch: Record<string, any> = {};
  if (body.name !== undefined) patch.name = String(body.name || '').trim().slice(0, 120);
  if (body.description !== undefined) patch.description = String(body.description || '').trim().slice(0, 600);
  if (body.templateIds !== undefined) {
    patch.templateIds = body.templateIds.map((id: any) => String(id)).filter((id: string) => Boolean(store.getFlow(id))).slice(0, 100);
    if (!patch.templateIds.length) return bad(reply, 'Select at least one existing template.');
  }
  if (body.featured !== undefined) patch.featured = Boolean(body.featured);
  const collection = store.updateMarketplaceCollection(existing.id, patch);
  if (!collection) return reply.code(404).send({ error: 'collection not found' });
  audit(req, 'marketplace.collection_updated', collection.name);
  return { collection };
});

app.delete('/api/marketplace/collections/:id', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const ok = store.deleteMarketplaceCollection(String((req.params as any).id || ''));
  if (ok) audit(req, 'marketplace.collection_deleted', String((req.params as any).id || ''));
  return ok ? { ok: true } : reply.code(404).send({ error: 'collection not found' });
});

app.get('/api/marketplace/private', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const demos = store
    .listFlows(true, team.id)
    .filter((flow) => flow.marketplace?.teamCatalog === true)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((flow) => publicGalleryDemo(req, flow));
  return { demos, teamId: team.id };
});

app.post('/api/marketplace/private/:id/fork', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const flow = teamFlow(req, String((req.params as any).id || ''));
  if (!flow || flow.marketplace?.teamCatalog !== true) return reply.code(404).send({ error: 'team catalog demo not found' });
  const forked = forkFlowForReq(req, flow, teamIdFor(req), { incrementInstall: true });
  audit(req, 'marketplace.private_installed', `${flow.name} -> ${forked.name}`);
  return reply.code(201).send({ flow: forked, template: publicGalleryDemo(req, flow) });
});

app.post('/api/marketplace/templates/:slug/fork', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const key = String((req.params as any).slug || '').trim();
  const flow = store
    .listFlows(true)
    .find((f) => f.listed && f.status === 'active' && (f.slug === key || f.token === key || f.id === key));
  if (!flow) return reply.code(404).send({ error: 'template not found' });
  const forked = forkFlowForReq(req, flow, teamIdFor(req), { incrementInstall: true });
  audit(req, 'marketplace.template_installed', `${flow.name} -> ${forked.name}`);
  return reply.code(201).send({ flow: forked, template: publicGalleryDemo(req, flow) });
});

app.get('/api/flows/:id/forks', async (req, reply) => {
  const flow = teamFlow(req, String((req.params as any).id));
  if (!flow) return reply.code(404).send({ error: 'flow not found' });
  const forks = store
    .listFlows(true, flow.teamId)
    .filter((f) => f.forkedFrom?.demoId === flow.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((f) => ({ id: f.id, name: f.name, slug: f.slug || null, status: f.status, listed: Boolean(f.listed), createdAt: f.createdAt, updatedAt: f.updatedAt }));
  return {
    source: { id: flow.id, name: flow.name, slug: flow.slug || null },
    forkedFrom: flow.forkedFrom || null,
    forks,
  };
});

app.get('/api/gallery', async (req) => {
  const demos = store
    .listFlows(true)
    .filter((f) => f.listed && f.status === 'active')
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((f) => publicGalleryDemo(req, f));
  return { demos };
});

app.get('/api/portal/:slug', async (req, reply) => {
  const slug = normalizePortalSlug(String((req.params as any).slug || ''));
  const team = slug ? store.listTeams().find((t) => t.portalSlug === slug) : undefined;
  if (!team) return reply.code(404).send({ error: 'portal not found' });
  const demos = store
    .listFlows(true, team.id)
    .filter((f) => f.listed && f.status === 'active')
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((f) => publicGalleryDemo(req, f));
  return { portal: publicPortalPayload(team), demos };
});

app.get('/api/domains', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  return {
    domains: (team.customDomains || []).map((domain) => ({ ...domain, instructions: domainInstructions(req, domain) })),
    dnsServers: config.customDomainDnsServers,
    publicHost: publicHost(req),
  };
});

app.post('/api/domains', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const body = (req.body || {}) as any;
  const hostname = normalizeDomainHostname(body.hostname);
  if (!hostname) return bad(reply, 'Enter a valid hostname, e.g. demo.yourcompany.com.');
  if (store.findCustomDomainByHostname(hostname)) {
    return reply.code(409).send({ error: 'That hostname is already attached to a workspace.' });
  }
  const demoId = body.demoId ? String(body.demoId) : undefined;
  if (demoId && !teamFlow(req, demoId)) return bad(reply, 'Demo not found in this workspace.');
  const domain = store.createCustomDomain(team.id, hostname, { demoId });
  if (!domain) return reply.code(500).send({ error: 'Could not add domain.' });
  audit(req, 'domain.added', hostname);
  return reply.code(201).send({ domain: { ...domain, instructions: domainInstructions(req, domain) } });
});

app.post('/api/domains/:id/verify', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const domain = store.getCustomDomain(team.id, String((req.params as any).id));
  if (!domain) return reply.code(404).send({ error: 'domain not found' });
  const checked = await verifyDomainDns(team, domain);
  const updated = store.updateCustomDomain(team.id, domain.id, {
    status: checked.ok ? 'verified' : 'failed',
    ...(checked.ok ? { verifiedAt: new Date().toISOString(), lastError: '' } : { verifiedAt: '', lastError: checked.error || 'Verification failed' }),
    lastCheckedAt: new Date().toISOString(),
  });
  if (!updated) return reply.code(404).send({ error: 'domain not found' });
  audit(req, updated.status === 'verified' ? 'domain.verified' : 'domain.verification_failed', `${updated.hostname}: ${checked.detail || checked.error || ''}`.slice(0, 300));
  return {
    ok: checked.ok,
    detail: checked.detail || checked.error || '',
    domain: { ...updated, instructions: domainInstructions(req, updated) },
  };
});

app.delete('/api/domains/:id', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const domain = store.getCustomDomain(team.id, String((req.params as any).id));
  if (!domain) return reply.code(404).send({ error: 'domain not found' });
  const ok = store.deleteCustomDomain(team.id, domain.id);
  if (ok) audit(req, 'domain.removed', domain.hostname);
  return ok ? { ok: true } : reply.code(404).send({ error: 'domain not found' });
});

app.get('/api/domains/resolve', async (req) => {
  const host = normalizeDomainHostname((req.query as any)?.host || requestHostname(req));
  if (!host) return { host: null, verified: false };
  const match = store.findVerifiedCustomDomain(host);
  if (!match) return { host, verified: false };
  const flow = match.domain.demoId ? store.getFlow(match.domain.demoId, match.team.id) : undefined;
  return {
    host,
    verified: true,
    teamName: match.team.branding?.brandName || match.team.name,
    demoSlug: flow && flow.status !== 'archived' ? flow.slug || flow.token : null,
    portalSlug: match.team.portalSlug || null,
  };
});

app.get('/api/flows/:id/share-kit', async (req, reply) => {
  const flow = teamFlow(req, String((req.params as any).id));
  if (!flow) return reply.code(404).send({ error: 'flow not found' });
  return shareKitFor(req, flow);
});

app.post('/api/flows/:id/fork', async (req, reply) => {
  const flow = teamFlow(req, String((req.params as any).id));
  if (!flow) return reply.code(404).send({ error: 'flow not found' });
  const forked = forkFlowForReq(req, flow, teamIdFor(req), { incrementInstall: Boolean(flow.listed) });
  audit(req, 'flow.forked', `${flow.name} -> ${forked.name}`);
  return reply.code(201).send({ flow: forked });
});

/** Fork any active public gallery template into the caller's workspace as a paused draft. */
app.post('/api/flows/from-template/:slug', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const key = String((req.params as any).slug || '').trim();
  const flow = store
    .listFlows(true)
    .find((f) => f.listed && f.status === 'active' && (f.slug === key || f.token === key));
  if (!flow) return reply.code(404).send({ error: 'template not found' });
  const forked = forkFlowForReq(req, flow, teamIdFor(req), { incrementInstall: true });
  audit(req, 'flow.forked_template', `${flow.name} -> ${forked.name}`);
  return reply.code(201).send({ flow: forked });
});

app.post('/api/flows/:id/personalize', async (req, reply) => {
  const flow = teamFlow(req, String((req.params as any).id));
  if (!flow) return reply.code(404).send({ error: 'flow not found' });
  const body = (req.body || {}) as any;
  const personalization = personalizationFromParts(body.visitor, body.source, body);
  if (!personalization) return bad(reply, 'Add at least one field: name, company, plan, goal or email.');
  const personalized = personalizeFlow(flow, personalization);
  return {
    url: personalizedLinkFor(req, flow, personalization),
    personalization,
    opening: personalized.opening,
    ctaLabel: personalized.ctaLabel,
  };
});

app.post('/api/v1/demos/:demo/personalize', async (req, reply) => {
  if (!authorized(req, reply)) return;
  const flow = store.findFlow((req.params as any).demo, teamIdFor(req));
  if (!flow) return reply.code(404).send({ error: 'No demo with that id in your account.' });
  const body = (req.body || {}) as any;
  const personalization = personalizationFromParts(body.visitor, body.source, body);
  if (!personalization) return reply.code(400).send({ error: 'Add at least one field: name, company, plan, goal or email.' });
  const personalized = personalizeFlow(flow, personalization);
  return {
    url: personalizedLinkFor(req, flow, personalization),
    personalization,
    opening: personalized.opening,
    ctaLabel: personalized.ctaLabel,
  };
});

app.post('/api/v1/demos/:demo/check', async (req, reply) => {
  if (!authorized(req, reply)) return;
  const flow = store.findFlow((req.params as any).demo, teamIdFor(req));
  if (!flow) return reply.code(404).send({ error: 'No demo with that id in your account.' });
  const body = (req.body || {}) as any;
  const deep = body.deep === true || body.deep === 'true' || (req.query as any)?.deep === '1' || (req.query as any)?.deep === 'true';
  return runDemoChecks(flow, { deep });
});

function goldenEvalPayload(flow: Flow) {
  return {
    demo: flow.slug || flow.token || flow.id,
    flowId: flow.id,
    goldenQuestions: flow.goldenQuestions || [],
    ...evaluateGoldenQuestions(flow),
  };
}

app.get('/api/flows/:id/evals', async (req, reply) => {
  const flow = teamFlow(req, String((req.params as any).id));
  if (!flow) return reply.code(404).send({ error: 'flow not found' });
  return goldenEvalPayload(flow);
});

app.post('/api/flows/:id/evals/run', async (req, reply) => {
  const flow = teamFlow(req, String((req.params as any).id));
  if (!flow) return reply.code(404).send({ error: 'flow not found' });
  const result = goldenEvalPayload(flow);
  audit(req, 'flow.evals_run', `${flow.name}: ${result.passed}/${result.total} passed (${result.score}%)`);
  return result;
});

app.get('/api/v1/demos/:demo/evals', async (req, reply) => {
  if (!authorized(req, reply)) return;
  const flow = store.findFlow((req.params as any).demo, teamIdFor(req));
  if (!flow) return reply.code(404).send({ error: 'No demo with that id in your account.' });
  return goldenEvalPayload(flow);
});


app.get('/api/v1/demos/:demo/help-docs', async (req, reply) => {
  if (!authorized(req, reply)) return;
  const flow = store.findFlow((req.params as any).demo, teamIdFor(req));
  if (!flow) return reply.code(404).send({ error: 'No demo with that id in your account.' });
  return helpDocsPayload(req, flow);
});

app.post('/api/v1/demos/:demo/help-docs/generate', async (req, reply) => {
  if (!authorized(req, reply, 'write')) return;
  const flow = store.findFlow((req.params as any).demo, teamIdFor(req));
  if (!flow) return reply.code(404).send({ error: 'No demo with that id in your account.' });
  const doc = generateHelpDocForFlow(req, flow, (req.body || {}) as any);
  audit(req, 'help_doc.generated', `${flow.name}: ${doc.title} (${doc.kind})`);
  return reply.code(201).send({ doc: helpDocPayload(req, doc), docs: helpDocsPayload(req, flow).docs });
});

app.post('/api/v1/demos/:demo/help-docs/:docId/publish', async (req, reply) => {
  if (!authorized(req, reply, 'write')) return;
  const flow = store.findFlow((req.params as any).demo, teamIdFor(req));
  if (!flow) return reply.code(404).send({ error: 'No demo with that id in your account.' });
  const doc = store.getHelpDoc(String((req.params as any).docId || ''), teamIdFor(req));
  if (!doc || doc.flowId !== flow.id) return reply.code(404).send({ error: 'help doc not found' });
  const updated = store.updateHelpDoc(doc.id, { status: 'published', publishedAt: doc.publishedAt || new Date().toISOString() }, teamIdFor(req));
  if (!updated) return reply.code(404).send({ error: 'help doc not found' });
  return { doc: helpDocPayload(req, updated) };
});

app.post('/api/v1/demos/:demo/help-docs/:docId/unpublish', async (req, reply) => {
  if (!authorized(req, reply, 'write')) return;
  const flow = store.findFlow((req.params as any).demo, teamIdFor(req));
  if (!flow) return reply.code(404).send({ error: 'No demo with that id in your account.' });
  const doc = store.getHelpDoc(String((req.params as any).docId || ''), teamIdFor(req));
  if (!doc || doc.flowId !== flow.id) return reply.code(404).send({ error: 'help doc not found' });
  const updated = store.updateHelpDoc(doc.id, { status: 'draft' }, teamIdFor(req));
  if (!updated) return reply.code(404).send({ error: 'help doc not found' });
  return { doc: helpDocPayload(req, updated) };
});

app.delete('/api/v1/demos/:demo/help-docs/:docId', async (req, reply) => {
  if (!authorized(req, reply, 'write')) return;
  const flow = store.findFlow((req.params as any).demo, teamIdFor(req));
  if (!flow) return reply.code(404).send({ error: 'No demo with that id in your account.' });
  const doc = store.getHelpDoc(String((req.params as any).docId || ''), teamIdFor(req));
  if (!doc || doc.flowId !== flow.id) return reply.code(404).send({ error: 'help doc not found' });
  store.deleteHelpDoc(doc.id, teamIdFor(req));
  return { ok: true };
});

app.get('/api/v1/demos/:demo/self-heal', async (req, reply) => {
  if (!authorized(req, reply)) return;
  const flow = store.findFlow((req.params as any).demo, teamIdFor(req));
  if (!flow) return reply.code(404).send({ error: 'No demo with that id in your account.' });
  return selfHealPayload(flow);
});

app.patch('/api/v1/demos/:demo/self-heal', async (req, reply) => {
  if (!authorized(req, reply, 'write')) return;
  const flow = store.findFlow((req.params as any).demo, teamIdFor(req));
  if (!flow) return reply.code(404).send({ error: 'No demo with that id in your account.' });
  try {
    const patch = selfHealPatchFromBody((req.body || {}) as any);
    const updated = store.updateFlow(flow.id, { selfHeal: { ...(flow.selfHeal || {}), ...patch } }, teamIdFor(req));
    if (!updated) return reply.code(404).send({ error: 'No demo with that id in your account.' });
    return { ...selfHealPayload(updated), flow: updated };
  } catch (err) {
    return reply.code((err as any)?.statusCode || 400).send({ error: (err as Error).message });
  }
});

app.post('/api/v1/demos/:demo/self-heal/run', async (req, reply) => {
  if (!authorized(req, reply, 'write')) return;
  const flow = store.findFlow((req.params as any).demo, teamIdFor(req));
  if (!flow) return reply.code(404).send({ error: 'No demo with that id in your account.' });
  const body = (req.body || {}) as any;
  try {
    const result = await runSelfHealWithAlerts(flow, {
      ...(body.deep !== undefined ? { deep: Boolean(body.deep) } : {}),
      ...(body.allowAutofix !== undefined ? { allowAutofix: Boolean(body.allowAutofix) } : {}),
      ...(body.allowRepair !== undefined ? { allowRepair: Boolean(body.allowRepair) } : {}),
      ...(body.allowRollback !== undefined ? { allowRollback: Boolean(body.allowRollback) } : {}),
      ...(body.captureSnapshot !== undefined ? { captureSnapshot: Boolean(body.captureSnapshot) } : {}),
      reason: typeof body.reason === 'string' ? body.reason.slice(0, 120) : 'manual self-heal run',
    });
    return selfHealRunPayload(result.flow, result);
  } catch (err) {
    return reply.code((err as any)?.statusCode || 400).send({ error: (err as Error).message });
  }
});

app.post('/api/v1/demos/:demo/self-heal/rollback', async (req, reply) => {
  if (!authorized(req, reply, 'write')) return;
  const flow = store.findFlow((req.params as any).demo, teamIdFor(req));
  if (!flow) return reply.code(404).send({ error: 'No demo with that id in your account.' });
  const body = (req.body || {}) as any;
  const snapshotId = String(body.snapshotId || '').trim();
  const snapshot = snapshotId
    ? store.getFlowSnapshot(snapshotId, flow.id, flow.teamId)
    : store.listFlowSnapshots(flow.id, flow.teamId, 1)[0];
  if (!snapshot) return reply.code(snapshotId ? 404 : 400).send({ error: snapshotId ? 'snapshot not found' : 'No healthy snapshot saved yet.' });
  const restored = store.restoreFlowSnapshot(flow.id, snapshot.id, flow.teamId);
  if (!restored) return reply.code(500).send({ error: 'Could not restore snapshot.' });
  const nowIso = new Date().toISOString();
  const updated = store.updateFlow(
    flow.id,
    {
      selfHeal: {
        ...(restored.selfHeal || {}),
        lastRunAt: nowIso,
        lastStatus: 'rolled_back',
        lastMessage: `Manually rolled back to snapshot ${snapshot.id}.`,
        lastAction: `rollback: ${snapshot.id}`,
        lastRollbackAt: nowIso,
      },
    },
    flow.teamId
  );
  const finalFlow = updated || restored;
  return {
    ...selfHealPayload(finalFlow),
    flow: finalFlow,
    rolledBackTo: snapshot.id,
    snapshot: selfHealSnapshotMeta(snapshot),
    report: await runDemoChecks(finalFlow, { deep: false }),
  };
});

function selfHealPayload(flow: Flow) {
  return {
    flowId: flow.id,
    demo: flow.slug || flow.token || flow.id,
    selfHeal: {
      enabled: false,
      autoRepair: true,
      autoRollback: true,
      ...(flow.selfHeal || {}),
    },
    snapshots: store.listFlowSnapshots(flow.id, flow.teamId, 10).map(selfHealSnapshotMeta),
    ...(flow.screenDrift ? { screenDrift: flow.screenDrift } : {}),
  };
}

function selfHealPatchFromBody(body: any): Record<string, any> {
  const patch: Record<string, any> = {};
  for (const key of ['enabled', 'autoRepair', 'autoRollback', 'slack'] as const) {
    if (body[key] !== undefined) patch[key] = Boolean(body[key]);
  }
  if (body.webhookUrl !== undefined) {
    const raw = String(body.webhookUrl || '').trim();
    if (raw) {
      let parsed: URL;
      try {
        parsed = new URL(raw);
      } catch {
        throw Object.assign(new Error('webhookUrl must be a valid http(s) URL'), { statusCode: 400 });
      }
      if (!/^https?:$/.test(parsed.protocol)) {
        throw Object.assign(new Error('webhookUrl must be a valid http(s) URL'), { statusCode: 400 });
      }
    }
    patch.webhookUrl = raw.slice(0, 500);
  }
  return patch;
}

async function notifySelfHealAlert(flow: Flow, result: SelfHealResult): Promise<SelfHealResult> {
  const settings = flow.selfHeal || {};
  const deliveries: string[] = [];
  let ok = false;
  const payload = {
    event: 'remona.self_heal',
    status: result.status,
    demoId: flow.id,
    demo: flow.slug || flow.token || flow.id,
    name: flow.name,
    message: result.message,
    actions: result.actions,
    health: result.report.health,
    checkedAt: result.report.checkedAt,
    at: new Date().toISOString(),
  };
  if (settings.webhookUrl) {
    if (config.offline) {
      deliveries.push('webhook skipped: offline mode');
    } else {
      try {
        const res = await fetch(settings.webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(6000),
        });
        if (res.ok) ok = true;
        deliveries.push(`webhook ${res.ok ? 'ok' : 'failed'}: HTTP ${res.status}`);
      } catch (err) {
        deliveries.push(`webhook failed: ${(err as Error)?.message || String(err)}`.slice(0, 200));
      }
    }
  }
  if (settings.slack) {
    if (slackConfigured()) {
      const delivery = await postSlack(`Remona self-heal ${result.status} · ${flow.name}: ${result.message}`);
      if (delivery.ok) ok = true;
      deliveries.push(`slack ${delivery.ok ? 'ok' : 'failed'}: ${delivery.detail || 'no detail'}`);
    } else {
      deliveries.push('slack failed: SLACK_WEBHOOK_URL is not configured');
    }
  }
  if (settings.webhookUrl || settings.slack) {
    const latest = store.getFlow(flow.id) || flow;
    const selfHeal = {
      ...(latest.selfHeal || {}),
      lastAlertAt: new Date().toISOString(),
      lastAlertOk: ok,
      lastAlertDetail: deliveries.join('; ').slice(0, 400),
    };
    const updated = store.updateFlow(flow.id, { selfHeal }, flow.teamId);
    if (updated) result = { ...result, flow: updated };
  }
  return result;
}

async function runSelfHealWithAlerts(flow: Flow, opts: Parameters<typeof runSelfHeal>[1] = {}): Promise<SelfHealResult> {
  const result = await runSelfHeal(flow, opts);
  const finalResult = result.alertNeeded ? await notifySelfHealAlert(result.flow, result) : result;
  return { ...finalResult, flow: store.getFlow(flow.id) || finalResult.flow };
}

function selfHealRunPayload(flow: Flow, result: SelfHealResult) {
  return {
    ...result,
    flow: result.flow,
    selfHeal: selfHealPayload(result.flow).selfHeal,
    snapshots: selfHealPayload(result.flow).snapshots,
  };
}

app.get('/api/flows/:id/self-heal', async (req, reply) => {
  const flow = teamFlow(req, String((req.params as any).id));
  if (!flow) return reply.code(404).send({ error: 'flow not found' });
  return selfHealPayload(flow);
});

app.patch('/api/flows/:id/self-heal', async (req, reply) => {
  const flow = teamFlow(req, String((req.params as any).id));
  if (!flow) return reply.code(404).send({ error: 'flow not found' });
  try {
    const patch = selfHealPatchFromBody((req.body || {}) as any);
    const updated = store.updateFlow(flow.id, { selfHeal: { ...(flow.selfHeal || {}), ...patch } }, teamIdFor(req));
    if (!updated) return reply.code(404).send({ error: 'flow not found' });
    audit(req, 'flow.self_heal_updated', `${updated.name}: ${Object.keys(patch).join(', ') || 'no changes'}`);
    return { ...selfHealPayload(updated), flow: updated };
  } catch (err) {
    return reply.code((err as any)?.statusCode || 400).send({ error: (err as Error).message });
  }
});

app.post('/api/flows/:id/self-heal/run', async (req, reply) => {
  const flow = teamFlow(req, String((req.params as any).id));
  if (!flow) return reply.code(404).send({ error: 'flow not found' });
  const body = (req.body || {}) as any;
  try {
    const result = await runSelfHealWithAlerts(flow, {
      ...(body.deep !== undefined ? { deep: Boolean(body.deep) } : {}),
      ...(body.allowAutofix !== undefined ? { allowAutofix: Boolean(body.allowAutofix) } : {}),
      ...(body.allowRepair !== undefined ? { allowRepair: Boolean(body.allowRepair) } : {}),
      ...(body.allowRollback !== undefined ? { allowRollback: Boolean(body.allowRollback) } : {}),
      ...(body.captureSnapshot !== undefined ? { captureSnapshot: Boolean(body.captureSnapshot) } : {}),
      reason: typeof body.reason === 'string' ? body.reason.slice(0, 120) : 'manual self-heal run',
    });
    audit(req, 'flow.self_heal_run', `${result.flow.name}: ${result.status}${result.actions.length ? ` (${result.actions.join('; ')})` : ''}`.slice(0, 400));
    return selfHealRunPayload(result.flow, result);
  } catch (err) {
    return reply.code((err as any)?.statusCode || 400).send({ error: (err as Error).message });
  }
});

app.post('/api/flows/:id/self-heal/snapshot', async (req, reply) => {
  const flow = teamFlow(req, String((req.params as any).id));
  if (!flow) return reply.code(404).send({ error: 'flow not found' });
  const body = (req.body || {}) as any;
  const reason = typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim().slice(0, 120) : 'manual snapshot';
  const captured = store.captureFlowSnapshot(flow, reason);
  audit(req, 'flow.self_heal_snapshot', `${flow.name}: ${captured.snapshot.id}${captured.created ? ' (created)' : ' (unchanged)'}`);
  return reply.code(captured.created ? 201 : 200).send({
    ...selfHealPayload(flow),
    snapshot: selfHealSnapshotMeta(captured.snapshot),
    created: captured.created,
  });
});

app.post('/api/flows/:id/self-heal/rollback', async (req, reply) => {
  const flow = teamFlow(req, String((req.params as any).id));
  if (!flow) return reply.code(404).send({ error: 'flow not found' });
  const body = (req.body || {}) as any;
  const snapshotId = String(body.snapshotId || '').trim();
  const snapshot = snapshotId
    ? store.getFlowSnapshot(snapshotId, flow.id, flow.teamId)
    : store.listFlowSnapshots(flow.id, flow.teamId, 1)[0];
  if (!snapshot) return reply.code(snapshotId ? 404 : 400).send({ error: snapshotId ? 'snapshot not found' : 'No healthy snapshot saved yet.' });
  const restored = store.restoreFlowSnapshot(flow.id, snapshot.id, flow.teamId);
  if (!restored) return reply.code(500).send({ error: 'Could not restore snapshot.' });
  const nowIso = new Date().toISOString();
  const updated = store.updateFlow(
    flow.id,
    {
      selfHeal: {
        ...(restored.selfHeal || {}),
        lastRunAt: nowIso,
        lastStatus: 'rolled_back',
        lastMessage: `Manually rolled back to snapshot ${snapshot.id}.`,
        lastAction: `rollback: ${snapshot.id}`,
        lastRollbackAt: nowIso,
      },
    },
    flow.teamId
  );
  const finalFlow = updated || restored;
  audit(req, 'flow.self_heal_rollback', `${finalFlow.name}: ${snapshot.id}`);
  return {
    ...selfHealPayload(finalFlow),
    flow: finalFlow,
    rolledBackTo: snapshot.id,
    snapshot: selfHealSnapshotMeta(snapshot),
    report: await runDemoChecks(finalFlow, { deep: false }),
  };
});

let selfHealSchedulerRunning = false;

async function runScheduledSelfHeal() {
  if (selfHealSchedulerRunning) return { busy: true, checked: 0, results: [] as Array<{ flowId: string; status: string }> };
  selfHealSchedulerRunning = true;
  const results: Array<{ flowId: string; status: string }> = [];
  try {
    for (const team of store.listTeams()) {
      for (const flow of store.listFlows(false, team.id)) {
        if (!flow.selfHeal?.enabled || flow.status !== 'active') continue;
        try {
          const fresh = store.getFlow(flow.id, team.id) || flow;
          const result = await runSelfHealWithAlerts(fresh, { deep: true, reason: 'scheduled self-heal' });
          results.push({ flowId: flow.id, status: result.status });
        } catch (err) {
          app.log.error({ err, flowId: flow.id }, 'self-heal scheduled check failed');
          const failed = store.updateFlow(
            flow.id,
            {
              selfHeal: {
                ...(flow.selfHeal || {}),
                lastRunAt: new Date().toISOString(),
                lastStatus: 'broken',
                lastMessage: `Scheduled self-heal failed: ${(err as Error)?.message || String(err)}`.slice(0, 400),
              },
            },
            team.id
          );
          if (failed) results.push({ flowId: flow.id, status: 'error' });
        }
      }
    }
  } finally {
    selfHealSchedulerRunning = false;
  }
  return { busy: false, checked: results.length, results };
}

app.get('/api/v1/demos/:demo/buyer-panel', async (req, reply) => {
  if (!authorized(req, reply)) return;
  const flow = store.findFlow((req.params as any).demo, teamIdFor(req));
  if (!flow) return reply.code(404).send({ error: 'No demo with that id in your account.' });
  return buyerPanelPayload(flow);
});

app.post('/api/v1/demos/:demo/buyer-panel/runs', async (req, reply) => {
  if (!authorized(req, reply, 'write')) return;
  const flow = store.findFlow((req.params as any).demo, teamIdFor(req));
  if (!flow) return reply.code(404).send({ error: 'No demo with that id in your account.' });
  return createBuyerPanelRun(req, reply, flow);
});

app.post('/api/v1/demos/:demo/buyer-panel/apply', async (req, reply) => {
  if (!authorized(req, reply, 'write')) return;
  const flow = store.findFlow((req.params as any).demo, teamIdFor(req));
  if (!flow) return reply.code(404).send({ error: 'No demo with that id in your account.' });
  return applyBuyerPanelRunQuestions(req, reply, flow);
});

function buyerPanelPayload(flow: Flow) {
  const runs = store.listBuyerPanelRuns(flow.id, flow.teamId, 10);
  return {
    demo: flow.slug || flow.token || flow.id,
    flowId: flow.id,
    personas: listBuyerPersonas(),
    runs,
    latest: runs[0] || null,
  };
}

async function createBuyerPanelRun(req: any, reply: any, flow: Flow) {
  const body = (req.body || {}) as any;
  const personaIds = Array.isArray(body.personaIds)
    ? body.personaIds.map((id: any) => String(id)).filter((id: string) => isBuyerPersonaId(id))
    : undefined;
  if (Array.isArray(body.personaIds) && body.personaIds.length && !(personaIds && personaIds.length)) {
    return bad(reply, 'Select at least one valid buyer persona.');
  }
  const run = await runBuyerPanel(flow, {
    ...(personaIds && personaIds.length ? { personaIds } : {}),
    useLlm: body.useLlm !== false,
    teamId: flow.teamId,
  });
  store.addBuyerPanelRun(run);
  audit(req, 'flow.buyer_panel_run', `${flow.name}: ${run.personas.length} personas, score ${run.score}%, ${run.gaps.length} gaps`);
  return reply.code(201).send({ run, panel: buyerPanelPayload(flow) });
}

async function applyBuyerPanelRunQuestions(req: any, reply: any, flow: Flow) {
  const body = (req.body || {}) as any;
  const runId = String(body.runId || '').trim();
  const run = runId ? store.getBuyerPanelRun(runId, flow.id) : store.listBuyerPanelRuns(flow.id, flow.teamId, 1)[0];
  if (!run) return reply.code(runId ? 404 : 400).send({ error: runId ? 'buyer panel run not found' : 'Run the buyer panel first.' });
  const includeGaps = Boolean(body.includeGaps);
  const result = applyBuyerPanelQuestions(flow, run, includeGaps);
  const updated = store.updateFlow(flow.id, { goldenQuestions: result.goldenQuestions }, flow.teamId);
  if (!updated) return reply.code(404).send({ error: 'flow not found' });
  audit(req, 'flow.buyer_panel_questions_applied', `${flow.name}: +${result.added} golden questions`);
  return {
    flow: updated,
    goldenQuestions: result.goldenQuestions,
    added: result.added,
    skipped: result.skipped,
    runId: run.id,
  };
}

app.get('/api/flows/:id/buyer-panel', async (req, reply) => {
  const flow = teamFlow(req, String((req.params as any).id));
  if (!flow) return reply.code(404).send({ error: 'flow not found' });
  return buyerPanelPayload(flow);
});

app.post('/api/flows/:id/buyer-panel/runs', async (req, reply) => {
  const flow = teamFlow(req, String((req.params as any).id));
  if (!flow) return reply.code(404).send({ error: 'flow not found' });
  return createBuyerPanelRun(req, reply, flow);
});

app.post('/api/flows/:id/buyer-panel/apply', async (req, reply) => {
  const flow = teamFlow(req, String((req.params as any).id));
  if (!flow) return reply.code(404).send({ error: 'flow not found' });
  return applyBuyerPanelRunQuestions(req, reply, flow);
});

async function applyAutofixForFlow(flow: Flow, teamId?: string, req?: any) {
  const result = applyDemoAutofixes(flow);
  if (!result.applied.length) {
    const report = await runDemoChecks(flow, { deep: false });
    return { flow, applied: [] as string[], report, message: 'Nothing safe to autofix — remaining items need a manual edit.' };
  }
  const fixed = result.flow;
  const updated = store.updateFlow(
    flow.id,
    {
      product: fixed.product,
      opening: fixed.opening,
      goal: fixed.goal,
      sandbox: fixed.sandbox,
      screens: fixed.screens,
      links: fixed.links,
      maxMinutes: fixed.maxMinutes,
      maxSessionsPerDay: fixed.maxSessionsPerDay,
      language: fixed.language,
    },
    teamId
  );
  if (!updated) throw Object.assign(new Error('flow not found'), { statusCode: 404 });
  if (req) audit(req, 'flow.autofixed', `${updated.name}: ${result.applied.join('; ')}`.slice(0, 300));
  const report = await runDemoChecks(updated, { deep: false });
  return { flow: updated, applied: result.applied, report, message: `Applied ${result.applied.length} safe fix(es).` };
}

app.post('/api/v1/demos/:demo/autofix', async (req, reply) => {
  if (!authorized(req, reply, 'write')) return;
  const flow = store.findFlow((req.params as any).demo, teamIdFor(req));
  if (!flow) return reply.code(404).send({ error: 'No demo with that id in your account.' });
  const result = await applyAutofixForFlow(flow, teamIdFor(req));
  return { ...result, demo: flowFull(req, result.flow, false) };
});

app.get('/api/demos/health', async (req) => {
  const flows = store.listFlows(false, teamIdFor(req));
  const demos = [];
  for (const flow of flows) {
    const report = await runDemoChecks(flow, { deep: false });
    demos.push({
      id: flow.id,
      name: flow.name,
      slug: flow.slug || null,
      token: flow.token,
      mode: flow.mode,
      status: flow.status,
      health: report.health,
      summary: report.summary,
      suggestions: report.suggestions.slice(0, 6),
      checkedAt: report.checkedAt,
    });
  }
  demos.sort((a, b) => a.health.score - b.health.score);
  const averageScore = demos.length
    ? Math.round(demos.reduce((sum, demo) => sum + demo.health.score, 0) / demos.length)
    : 100;
  return { at: new Date().toISOString(), averageScore, demos };
});

app.post('/api/flows/:id/check', async (req, reply) => {
  const flow = teamFlow(req, String((req.params as any).id));
  if (!flow) return reply.code(404).send({ error: 'flow not found' });
  const body = (req.body || {}) as any;
  const deep = body.deep === true || body.deep === 'true';
  const report = await runDemoChecks(flow, { deep });
  audit(req, 'flow.checked', `${flow.name}: health ${report.health.score} (${report.health.grade})`);
  return report;
});

app.post('/api/flows/:id/autofix', async (req, reply) => {
  const flow = teamFlow(req, String((req.params as any).id));
  if (!flow) return reply.code(404).send({ error: 'flow not found' });
  try {
    return await applyAutofixForFlow(flow, teamIdFor(req), req);
  } catch (err) {
    return reply.code((err as any).statusCode || 400).send({ error: (err as Error).message });
  }
});

app.post('/api/v1/demos/:demo/fork', async (req, reply) => {
  if (!authorized(req, reply, 'write')) return;
  const flow = store.findFlow((req.params as any).demo, teamIdFor(req));
  if (!flow) return reply.code(404).send({ error: 'No demo with that id in your account.' });
  const forked = forkFlowForReq(req, flow, teamIdFor(req));
  return reply.code(201).send({ demo: flowFull(req, forked, false) });
});

app.get('/api/v1/demos/:demo/learning', async (req, reply) => {
  if (!authorized(req, reply)) return;
  try {
    return learningPlanForReq(req, teamIdFor(req), { ...((req.query || {}) as any), demo: (req.params as any).demo });
  } catch (err) {
    return reply.code((err as any).statusCode || 400).send({ error: (err as Error).message });
  }
});

app.get('/api/v1/learning', async (req, reply) => {
  if (!authorized(req, reply)) return;
  try {
    return learningPlanForReq(req, teamIdFor(req), req.query);
  } catch (err) {
    return reply.code((err as any).statusCode || 400).send({ error: (err as Error).message });
  }
});

app.post('/api/flows/generate', async (req, reply) => {
  const body = (req.body || {}) as any;
  if (!body.targetUrl) return bad(reply, 'targetUrl is required');
  try {
    const result = await generateFlow({
      targetUrl: String(body.targetUrl),
      goal: body.goal ? String(body.goal) : undefined,
      notes: body.notes ? String(body.notes) : undefined,
      maxPages: body.maxPages ? Number(body.maxPages) : undefined,
      mode: body.mode === 'mapped' ? 'mapped' : 'live',
      teamId: teamIdFor(req),
    });
    if (result?.flow?.id && teamIdFor(req) !== 'team-default') {
      const assigned = store.updateFlow(result.flow.id, { teamId: teamIdFor(req) } as any);
      if (assigned) result.flow = assigned;
    }
    return reply.code(201).send(result);
  } catch (err) {
    return bad(reply, (err as Error).message);
  }
});

app.post('/api/flows/:id/screens/record', async (req, reply) => {
  const flow = teamFlow(req, String((req.params as any).id));
  if (!flow) return reply.code(404).send({ error: 'flow not found' });
  const body = (req.body || {}) as any;
  const privacy = store.effectiveTeamPrivacy(flow.teamId);
  try {
    const result = await recordScreens({
      startUrl: String(body.startUrl || flow.targetUrl),
      actions: body.actions,
      urls: body.urls,
      cookies: body.cookies,
      storageState: body.storageState,
      viewport: body.viewport,
      maxScreens: body.maxScreens,
      waitMs: body.waitMs,
      allowedOrigins: flow.allowedOrigins,
      redactPii: privacy.redactionEnabled && privacy.redactRecordings,
      redactionEntities: privacy.redactionEntities,
    });
    const patch: Record<string, unknown> = { screens: result.screens, mode: 'mapped' };
    if (body.setSteps !== false && result.screens.length) {
      patch.steps = mappedSteps(
        result.screens,
        flow.name,
        /^sr\b/i.test(flow.language || '') || /[čćžšđ]/i.test(result.screens[0]?.title || '')
      );
    }
    const updated = await updateFlowFromBody(flow, patch, teamIdFor(req));
    return reply.code(201).send({
      flow: updated,
      screens: result.screens,
      screenshots: result.screenshots,
      warnings: result.warnings,
    });
  } catch (err) {
    return bad(reply, (err as Error).message);
  }
});

app.post('/api/flows/:id/screens/check', async (req, reply) => {
  const flow = teamFlow(req, String((req.params as any).id));
  if (!flow) return reply.code(404).send({ error: 'flow not found' });
  if (!flow.screens?.length) return bad(reply, 'This demo has no recorded screens yet.');
  try {
    const report = await checkScreenDrift(flow);
    const updated = store.updateFlow(flow.id, { screenDrift: { at: report.checkedAt, results: report.results } }, teamIdFor(req));
    if (!updated) return reply.code(404).send({ error: 'flow not found' });
    audit(req, 'flow.screen_drift_checked', `${report.results.length} screens`);
    return { flow: updated, results: report.results, checkedAt: report.checkedAt };
  } catch (err) {
    return bad(reply, (err as Error).message);
  }
});

app.post('/api/flows/:id/video', async (req, reply) => {
  const flow = teamFlow(req, String((req.params as any).id));
  if (!flow) return reply.code(404).send({ error: 'flow not found' });
  try {
    const job = startVideoExport(flow.id, {
      formats: (req.body || {} as any).formats,
      useCaptions: (req.body || {} as any).useCaptions,
      template: (req.body || {} as any).template,
      music: (req.body || {} as any).music,
      language: (req.body || {} as any).language,
    });
    return reply.code(202).send({ job: signJob(job) });
  } catch (err) {
    return bad(reply, (err as Error).message);
  }
});

app.post('/api/videos/batch', async (req, reply) => {
  const teamId = teamIdFor(req);
  const body = (req.body || {}) as any;
  let flows: Flow[] = [];
  if (Array.isArray(body.flowIds) && body.flowIds.length) {
    for (const key of body.flowIds.slice(0, 50)) {
      const flow = store.getFlow(String(key), teamId) || store.findFlow(String(key), teamId);
      if (flow && !flows.some((f) => f.id === flow.id)) flows.push(flow);
    }
  } else {
    flows = store.listFlows(true, teamId).filter((f) => f.status !== 'archived');
  }
  if (!flows.length) return bad(reply, 'No demos selected or found for batch export.');
  const requestedTemplates = Array.isArray(body.templates) && body.templates.length ? body.templates : [];
  const templates = [...new Set(requestedTemplates.filter((t: any) => ['clean', 'bold', 'minimal'].includes(String(t))))] as string[];
  if (!templates.length) {
    for (const f of flows) {
      const t = f.videoTemplate || 'clean';
      if (!templates.includes(t)) templates.push(t);
    }
  }
  if (!templates.length) templates.push('clean');
  const jobs: VideoJob[] = [];
  const MAX_JOBS = 24;
  try {
    outer: for (const flow of flows) {
      for (const template of templates) {
        if (jobs.length >= MAX_JOBS) break outer;
        jobs.push(
          startVideoExport(flow.id, {
            formats: body.formats,
            useCaptions: body.useCaptions,
            template,
            music: body.music,
            language: body.language,
          })
        );
      }
    }
    audit(req, 'video.batch_started', `${jobs.length} jobs`);
    return reply.code(202).send({ jobs: jobs.map((j) => signJob(j)) });
  } catch (err) {
    return bad(reply, (err as Error).message);
  }
});

app.get('/api/flows/:id/videos', async (req, reply) => {
  const flow = teamFlow(req, String((req.params as any).id));
  if (!flow) return reply.code(404).send({ error: 'flow not found' });
  return { jobs: listVideoJobs(flow.id).map((j) => signJob(j)) };
});

app.get('/api/video-jobs/:id', async (req, reply) => {
  const job = getVideoJob(String((req.params as any).id));
  if (!job || !store.getFlow(job.flowId, teamIdFor(req))) return reply.code(404).send({ error: 'video job not found' });
  return { job: signJob(job) };
});

app.get('/api/flows/:id', async (req, reply) => {
  const flow = store.getFlow(String((req.params as any).id), teamIdFor(req));
  if (!flow) return reply.code(404).send({ error: 'flow not found' });
  return { flow };
});

app.patch('/api/flows/:id', async (req, reply) => {
  const flow = store.getFlow(String((req.params as any).id), teamIdFor(req));
  if (!flow) return reply.code(404).send({ error: 'flow not found' });
  try {
    const updated = await updateFlowFromBody(flow, req.body || {}, teamIdFor(req));
    audit(req, 'flow.updated', updated.name);
    return { flow: updated };
  } catch (err) {
    return bad(reply, (err as Error).message);
  }
});

app.delete('/api/flows/:id', async (req, reply) => {
  const ok = store.deleteFlow(String((req.params as any).id), teamIdFor(req));
  if (ok) audit(req, 'flow.deleted', String((req.params as any).id));
  return ok ? { ok: true } : reply.code(404).send({ error: 'flow not found' });
});

app.post('/api/flows/:id/sessions', async (req, reply) => {
  const flow = teamFlow(req, String((req.params as any).id));
  if (!flow) return reply.code(404).send({ error: 'flow not found' });
  if (flow.status !== 'active') return reply.code(409).send({ error: 'This demo is not active.' });
  if (dailyLimitReached(flow)) return reply.code(429).send({ error: 'This demo has reached its daily limit.' });
  if (store.teamUsage(flow.teamId).usage.overMinutes) {
    return reply.code(402).send({ error: 'Monthly demo minute limit reached. Upgrade the plan or wait for the next period.' });
  }
  const body = (req.body || {}) as any;
  const personalization = personalizationFromParts(body.visitor, body.source, body.personalization || body);
  const session = store.createSession(flow.id, {
    visitor: body.visitor,
    source: body.source,
    page: body.page,
    language: body.language,
    team: Boolean(body.team),
    variant: body.variant,
    personalization,
  });
  return reply.code(201).send({
    session,
    flow: publicFlow(flow, session.variant, personalization),
    wsUrl: `/ws?session=${session.id}`,
    demoUrl: `/demo/${flow.slug || flow.id}?session=${session.id}`,
  });
});

app.get('/api/sessions/export', async (req, reply) => {
  return sendSessionExport(req, reply, req.query as any);
});

app.get('/api/sessions', async (req) => {
  const raw = Number((req.query as any)?.limit) || 100;
  const limit = Math.max(1, Math.min(raw, 500));
  return { sessions: store.listSessions(limit, teamIdFor(req)).map(signSession) };
});

app.get('/api/sessions/:id', async (req, reply) => {
  const owned = teamSession(req, String((req.params as any).id));
  if (!owned) return reply.code(404).send({ error: 'session not found' });
  return { session: { ...signSession(owned.session), intelligence: sessionIntelligence(owned.session) }, flow: owned.flow };
});

async function applyLeadRouting(sessionId: string, demoUrl?: string): Promise<{
  routing?: Session['routing'];
  alerts: SessionAlert[];
}> {
  const session = store.getSession(sessionId);
  if (!session) return { alerts: [] };
  const flow = store.getFlow(session.flowId);
  if (!flow) return { alerts: [] };
  const team = store.getTeam(session.teamId);
  const settings = team?.leadRouting;
  if (!settings) {
    store.setSessionRouting(sessionId, undefined);
    return { alerts: [] };
  }
  const intelligence = sessionIntelligence(session);
  const score = Math.round(Number(intelligence.score) || 0);
  const routing = routeLead(session, flow, settings, score);
  store.setSessionRouting(sessionId, routing || undefined);
  const refreshed = store.getSession(sessionId) || session;
  const alertRouting = routing || { at: new Date().toISOString(), reason: 'No routing rule matched', score };
  const deliveries = await notifyLeadRouting(refreshed, flow, alertRouting, settings, score, demoUrl);
  const alerts: SessionAlert[] = deliveries.map((delivery) => ({
    kind: settings.alerts?.hotScore !== undefined && score >= settings.alerts.hotScore ? 'hot_lead' : 'rule',
    provider: delivery.provider,
    ok: delivery.ok,
    at: delivery.at,
    ...(delivery.detail ? { detail: delivery.detail } : {}),
    score,
    ...(routing?.assignee ? { assignee: routing.assignee } : {}),
  }));
  if (alerts.length) {
    const current = store.getSession(sessionId);
    store.setSessionCrmFields(sessionId, { alerts: [...(current?.alerts || []), ...alerts] });
  }
  return { routing: routing || undefined, alerts };
}

app.post('/api/sessions/:id/lead', async (req, reply) => {
  const body = (req.body || {}) as any;
  if (!body.email || !String(body.email).includes('@')) return bad(reply, 'valid email required');
  const session = store.setLead((req.params as any).id, {
    name: body.name ? String(body.name) : undefined,
    email: String(body.email),
    note: body.note ? String(body.note) : undefined,
  });
  if (!session) return reply.code(404).send({ error: 'session not found' });
  const updated = store.generateSessionOutreach(session.id) || session;
  const flow = store.getFlow(updated.flowId);
  let crm = updated.crm || [];
  let routing: Session['routing'];
  let alerts: SessionAlert[] = [];
  if (flow) {
    const demoUrl = `${baseFor(req)}/d/${flow.slug || flow.token}`;
    crm = await syncLead(updated, flow, demoUrl);
    const routed = await applyLeadRouting(session.id, demoUrl);
    routing = routed.routing;
    alerts = routed.alerts;
  }
  const latest = store.getSession(session.id) || updated;
  return {
    ok: true,
    lead: latest.lead,
    recap: latest.recap,
    followUp: latest.followUp,
    crm,
    routing: routing || null,
    alerts,
    crmContext: latest.crmContext || null,
  };
});

app.post('/api/sessions/:id/crm/sync', async (req, reply) => {
  const owned = teamSession(req, String((req.params as any).id));
  if (!owned) return reply.code(404).send({ error: 'session not found' });
  const session = owned.session;
  const flow = owned.flow;
  const updated = store.generateSessionOutreach(session.id) || session;
  const deliveries = await syncLead(updated, flow, `${baseFor(req)}/d/${flow.slug || flow.token}`);
  return { ok: true, crm: deliveries, session: store.getSession(session.id) };
});

app.post('/api/sessions/:id/crm/refresh', async (req, reply) => {
  const owned = teamSession(req, String((req.params as any).id));
  if (!owned) return reply.code(404).send({ error: 'session not found' });
  const body = (req.body || {}) as any;
  const result = await pullCrmContext(owned.session);
  for (const attempt of result.attempts) {
    store.addCrmDelivery(owned.session.id, {
      ...attempt,
      detail: attempt.ok ? `pull: ${attempt.detail || ''}`.slice(0, 400) : `pull failed: ${attempt.detail || ''}`.slice(0, 400),
    });
  }
  if (result.ok && result.context) store.setSessionCrmContext(owned.session.id, result.context);
  let routing: Session['routing'];
  let alerts: SessionAlert[] = [];
  if (body.reroute) {
    const mounted = await applyLeadRouting(owned.session.id, `${baseFor(req)}/d/${owned.flow.slug || owned.flow.token}`);
    routing = mounted.routing;
    alerts = mounted.alerts;
  }
  const session = store.getSession(owned.session.id);
  return {
    ok: result.ok,
    context: result.context || null,
    detail: result.detail || null,
    attempts: result.attempts,
    ...(routing ? { routing } : {}),
    alertCount: alerts.length,
    session,
  };
});

async function sendSessionDraft(req: any, reply: any, kind: 'recap' | 'followUp') {
  const owned = teamSession(req, String((req.params as any).id));
  if (!owned) return reply.code(404).send({ error: 'session not found' });
  const session = owned.session;
  const refreshed = store.generateSessionOutreach(session.id) || session;
  const draft = kind === 'recap' ? refreshed.recap : refreshed.followUp;
  if (!draft) return reply.code(400).send({ error: `no ${kind} draft for this session` });
  if (store.isEmailUnsubscribed(refreshed)) return reply.code(409).send({ error: 'This visitor unsubscribed from emails.' });
  const result = await sendEmailDraft(draft, baseFor(req));
  const nextDraft = {
    ...draft,
    ...(result.ok ? { sentAt: new Date().toISOString(), provider: result.provider || 'email', error: undefined } : { error: result.detail }),
  };
  if (kind === 'recap') store.setSessionRecap(session.id, nextDraft);
  else store.setSessionFollowUp(session.id, nextDraft);
  store.addCrmDelivery(session.id, {
    provider: 'email',
    ok: result.ok,
    at: new Date().toISOString(),
    detail: result.ok ? `${kind} sent` : result.detail || 'send failed',
  });
  return { ok: result.ok, kind, draft: nextDraft, error: result.ok ? undefined : result.detail };
}

app.post('/api/sessions/:id/recap/send', async (req, reply) => sendSessionDraft(req, reply, 'recap'));
app.post('/api/sessions/:id/follow-up/send', async (req, reply) => sendSessionDraft(req, reply, 'followUp'));

let followupRunning = false;

async function runDueFollowUps(opts: { teamId?: string; now?: number } = {}) {
  if (followupRunning) return { busy: true, configured: Boolean(config.resendApiKey && config.emailFrom), checked: 0, sent: 0, failed: 0, skipped: 0 };
  const configured = Boolean(config.resendApiKey && config.emailFrom);
  const now = opts.now ?? Date.now();
  const sessions = store.allSessions(opts.teamId);
  const due = sessions.filter((s) => {
    const d = s.followUp;
    if (!d || d.sentAt || d.canceledAt || !d.dueAt) return false;
    if (store.isEmailUnsubscribed(s)) return false;
    return new Date(d.dueAt).getTime() <= now;
  });
  if (!configured) return { configured: false, checked: sessions.length, due: due.length, sent: 0, failed: 0, skipped: due.length };
  followupRunning = true;
  let sent = 0;
  let failed = 0;
  let skipped = 0;
  try {
    for (const session of due) {
      const draft = session.followUp!;
      if (!draft.to) {
        skipped += 1;
        continue;
      }
      const result = await sendEmailDraft(draft, store.baseUrl());
      const nextDraft = {
        ...draft,
        ...(result.ok
          ? { sentAt: new Date().toISOString(), provider: result.provider || 'email', error: undefined }
          : { error: result.detail || 'send failed' }),
      };
      store.setSessionFollowUp(session.id, nextDraft);
      store.addCrmDelivery(session.id, {
        provider: 'email',
        ok: result.ok,
        at: new Date().toISOString(),
        detail: result.ok ? 'scheduled follow-up sent' : result.detail || 'follow-up failed',
      });
      if (result.ok) sent += 1;
      else failed += 1;
    }
  } finally {
    followupRunning = false;
  }
  return { configured: true, checked: sessions.length, due: due.length, sent, failed, skipped };
}

app.post('/api/follow-ups/run', async (req) => runDueFollowUps({ teamId: teamIdFor(req) }));

app.post('/api/sessions/:id/highlight', async (req, reply) => {
  const owned = teamSession(req, String((req.params as any).id));
  if (!owned) return reply.code(404).send({ error: 'session not found' });
  const body = (req.body || {}) as any;
  try {
    const job = startHighlightExport(owned.session.id, {
      formats: body.formats,
      startSeconds: body.startSeconds,
      durationSeconds: body.durationSeconds,
      template: body.template,
    });
    return reply.code(202).send({ job: signJob(job) });
  } catch (err) {
    return bad(reply, (err as Error).message);
  }
});

app.post('/api/sessions/:id/follow-up/cancel', async (req, reply) => {
  const owned = teamSession(req, String((req.params as any).id));
  if (!owned) return reply.code(404).send({ error: 'session not found' });
  const draft = owned.session.followUp;
  if (!draft) return bad(reply, 'no follow-up draft for this session');
  if (draft.sentAt) return bad(reply, 'follow-up was already sent');
  const next = { ...draft, canceledAt: new Date().toISOString() };
  store.setSessionFollowUp(owned.session.id, next);
  return { ok: true, followUp: next };
});

app.get('/api/change-requests', async (req) => ({ requests: store.listChangeRequests(teamIdFor(req)) }));

async function createChangeRequestFromBody(req: any, reply: any, demoIdOverride?: string) {
  const body = (req.body || {}) as any;
  const message = String(body.message || '').trim();
  if (!message) return bad(reply, 'message is required');
  if (message.length > 4000) return bad(reply, 'message is too long (max 4000 characters)');
  const demoId = demoIdOverride || (body.demoId ? String(body.demoId) : undefined);
  const flow = demoId ? store.getFlow(demoId, teamIdFor(req)) || store.findFlow(demoId, teamIdFor(req)) : undefined;
  const request = store.createChangeRequest({
    teamId: teamIdFor(req),
    demoId: flow?.id || demoId,
    sessionId: body.sessionId ? String(body.sessionId) : undefined,
    kind: ['change', 'demo', 'followup'].includes(body.kind) ? body.kind : 'change',
    name: body.name ? String(body.name) : undefined,
    email: body.email ? String(body.email) : undefined,
    message,
  });
  const delivery = await notifyChangeRequest(request, flow);
  return reply.code(201).send({ request, delivery });
}

app.post('/api/change-requests', async (req, reply) => createChangeRequestFromBody(req, reply));

app.post('/api/flows/:id/change-requests', async (req, reply) =>
  createChangeRequestFromBody(req, reply, String((req.params as any).id))
);

app.patch('/api/change-requests/:id', async (req, reply) => {
  const body = (req.body || {}) as any;
  const request = store.updateChangeRequest(String((req.params as any).id), {
    status: body.status === 'done' || body.status === 'open' ? body.status : undefined,
  }, teamIdFor(req));
  if (!request) return reply.code(404).send({ error: 'change request not found' });
  return { request };
});

app.post('/api/sessions/:id/visitor', async (req, reply) => {
  const session = store.getSession((req.params as any).id);
  if (!session) return reply.code(404).send({ error: 'session not found' });
  const body = (req.body || {}) as any;
  store.updateVisitor(session.id, {
    id: body.id ? String(body.id) : undefined,
    email: body.email ? String(body.email) : undefined,
    name: body.name ? String(body.name) : undefined,
    company: body.company ? String(body.company) : undefined,
  });
  return { ok: true };
});

function handoffSettingsView(team: Team | undefined) {
  const s = team?.handoff || {};
  return {
    enabled: s.enabled !== false,
    bookingUrl: s.bookingUrl || '',
    meetingUrl: s.meetingUrl || '',
    slackWebhookUrl: s.slackWebhookUrl || '',
    teamsWebhookUrl: s.teamsWebhookUrl || '',
    webhookUrl: s.webhookUrl || '',
    timezone: s.timezone || 'UTC',
    ownerName: s.ownerName || '',
    ownerEmail: s.ownerEmail || '',
  };
}

function handoffSettingsPayload(req: any, team: Team | undefined) {
  return {
    settings: handoffSettingsView(team),
    destinations: handoffDestinations(team?.handoff),
    defaults: {
      slack: Boolean(config.slackWebhookUrl),
      publicUrl: baseFor(req),
    },
  };
}

function handoffSessionPayload(session: Session) {
  return { ...signSession(session), intelligence: sessionIntelligence(session) };
}

async function runHandoffNotification(req: any, sessionId: string) {
  const session = store.getSession(sessionId);
  if (!session) return null;
  const flow = store.getFlow(session.flowId);
  if (!flow) return null;
  const team = store.getTeam(session.teamId);
  const settings = team?.handoff || {};
  const base = baseFor(req);
  const brief = await buildHandoffBrief(session, flow, settings, { baseUrl: base });
  const withBrief = store.setSessionHandoffBrief(session.id, brief) || session;
  const deliveries = await deliverHandoff(withBrief, flow, brief, settings, {
    baseUrl: base,
    demoUrl: `${base}/d/${flow.slug || flow.token}`,
    meetingHostUrl: brief.meetingUrl,
  });
  store.addSessionHandoffDeliveries(session.id, deliveries);
  const finalSession = store.getSession(session.id) || withBrief;
  return { session: finalSession, handoff: finalSession.handoff || null, brief, deliveries };
}

app.post('/api/sessions/:id/handoff', async (req, reply) => {
  const session = store.getSession(String((req.params as any).id));
  if (!session) return reply.code(404).send({ error: 'session not found' });
  const body = (req.body || {}) as any;
  const updated = store.requestSessionHandoff(session.id, body.reason ? String(body.reason) : 'visitor_clicked');
  const flow = store.getFlow(session.flowId);
  if (!flow) return { ok: true, handoff: updated?.handoff || null, ctaUrl: null };
  const result = await runHandoffNotification(req, session.id);
  return {
    ok: true,
    handoff: result?.handoff || updated?.handoff || null,
    brief: result?.brief || null,
    deliveries: result?.deliveries || [],
    ctaUrl: flow.ctaUrl || result?.brief?.bookingUrl || null,
    bookingUrl: result?.brief?.bookingUrl || null,
  };
});

app.get('/api/sessions/:id/handoff', async (req, reply) => {
  const owned = teamSession(req, String((req.params as any).id));
  if (!owned) return reply.code(404).send({ error: 'session not found' });
  const team = store.getTeam(owned.session.teamId);
  return {
    handoff: owned.session.handoff || null,
    destinations: handoffDestinations(team?.handoff),
  };
});

app.post('/api/sessions/:id/handoff/notify', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const owned = teamSession(req, String((req.params as any).id));
  if (!owned) return reply.code(404).send({ error: 'session not found' });
  const result = await runHandoffNotification(req, owned.session.id);
  if (!result) return reply.code(404).send({ error: 'demo not found' });
  audit(req, 'handoff.notified', `${owned.flow.name}: ${result.brief.visitor.email || result.brief.visitor.name || owned.session.id}`);
  return {
    ok: true,
    handoff: result.handoff,
    brief: result.brief,
    deliveries: result.deliveries,
    session: handoffSessionPayload(result.session),
  };
});

app.post('/api/sessions/:id/handoff/resolve', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const owned = teamSession(req, String((req.params as any).id));
  if (!owned) return reply.code(404).send({ error: 'session not found' });
  const updated = store.resolveSessionHandoff(owned.session.id);
  if (!updated) return reply.code(409).send({ error: 'This session has no handoff request to resolve.' });
  audit(req, 'handoff.resolved', `${owned.flow.name}: ${updated.handoff?.brief?.visitor.email || owned.session.id}`);
  return {
    ok: true,
    handoff: updated.handoff || null,
    session: handoffSessionPayload(updated),
  };
});

app.post('/api/sessions/:id/rating', async (req, reply) => {
  const session = store.getSession((req.params as any).id);
  if (!session) return reply.code(404).send({ error: 'session not found' });
  const rating = Number(((req.body || {}) as any).rating);
  if (!Number.isFinite(rating) || rating < 1 || rating > 5) return bad(reply, 'rating must be 1 to 5');
  store.addSessionRating(session.id, Math.round(rating));
  return { ok: true };
});

app.post('/api/sessions/:id/answers', async (req, reply) => {
  const session = store.getSession((req.params as any).id);
  if (!session) return reply.code(404).send({ error: 'session not found' });
  const body = (req.body || {}) as any;
  const answers = Array.isArray(body.answers) ? body.answers : [];
  store.setSessionAnswers(session.id, answers, Boolean(body.ready));
  return { ok: true };
});

/* ------------------------------ dashboard extras ------------------------------ */

app.get('/api/flows/:id/ab', async (req, reply) => {
  const flow = teamFlow(req, String((req.params as any).id));
  if (!flow) return reply.code(404).send({ error: 'flow not found' });
  const sessions = store.allSessions(flow.teamId).filter((session) => session.flowId === flow.id);
  return { ab: flow.ab || null, evaluation: evaluateAbExperiment(flow, sessions) };
});

app.post('/api/flows/:id/ab/evaluate', async (req, reply) => {
  const flow = teamFlow(req, String((req.params as any).id));
  if (!flow) return reply.code(404).send({ error: 'flow not found' });
  if (!flow.ab?.enabled) return bad(reply, 'A/B experiment is not enabled for this demo.');
  const sessions = store.allSessions(flow.teamId).filter((session) => session.flowId === flow.id);
  const evaluation = evaluateAbExperiment(flow, sessions);
  let updated = flow;
  let applied = false;
  if (evaluation.ready && evaluation.leader) {
    const winnerAt = new Date().toISOString();
    const winnerReason = evaluation.reason;
    const changed = flow.ab.winner !== evaluation.leader || !flow.ab.winnerAt;
    updated = store.updateFlow(
      flow.id,
      { ab: { ...flow.ab, winner: evaluation.leader, winnerAt, winnerReason } },
      teamIdFor(req)
    ) || flow;
    if (changed) {
      applied = true;
      audit(req, 'flow.ab_winner', `${flow.name}: variant ${evaluation.leader} (${evaluation.lift} pt lift)`);
    }
    evaluation.winner = evaluation.leader;
    evaluation.winnerAt = winnerAt;
    evaluation.winnerReason = winnerReason;
  }
  return {
    flow: updated,
    evaluation,
    applied,
    message: applied
      ? `Variant ${evaluation.leader} locked as the winner.`
      : evaluation.ready
        ? `Variant ${evaluation.leader} is already the locked winner.`
        : evaluation.reason,
  };
});

app.post('/api/flows/:id/ab/reset', async (req, reply) => {
  const flow = teamFlow(req, String((req.params as any).id));
  if (!flow) return reply.code(404).send({ error: 'flow not found' });
  if (!flow.ab) return bad(reply, 'A/B experiment is not configured for this demo.');
  const nextAb: FlowAb = { ...flow.ab, startedAt: new Date().toISOString() };
  delete nextAb.winner;
  delete nextAb.winnerAt;
  delete nextAb.winnerReason;
  const updated = store.updateFlow(flow.id, { ab: nextAb }, teamIdFor(req));
  if (!updated) return reply.code(404).send({ error: 'flow not found' });
  audit(req, 'flow.ab_reset', flow.name);
  const sessions = store.allSessions(updated.teamId).filter((session) => session.flowId === updated.id);
  return { flow: updated, evaluation: evaluateAbExperiment(updated, sessions), message: 'A/B experiment reset — new sessions start splitting again.' };
});

app.get('/api/dashboard/insights', async (req, reply) => {
  try {
    return buildInsights(req.query, teamIdFor(req));
  } catch (err) {
    return reply.code((err as any).statusCode || 400).send({ error: (err as Error).message });
  }
});

app.get('/api/deals', async (req) => {
  const q = (req.query || {}) as any;
  return {
    deals: store.listDeals(teamIdFor(req), {
      ...(q.demo ? { demoId: store.findFlow(String(q.demo), teamIdFor(req))?.id } : {}),
      ...(q.session ? { sessionId: String(q.session) } : {}),
      ...(q.email ? { email: String(q.email) } : {}),
    }),
  };
});

async function mirrorDealToCrm(deal: Deal) {
  if (!deal.sessionId) return null;
  const session = store.getSession(deal.sessionId, deal.teamId);
  if (!session) return null;
  const delivery = await pushDealToCrm(deal, session);
  if (!delivery) return null;
  store.addCrmDelivery(session.id, delivery);
  if (delivery.ok && session.crmContext) {
    store.setSessionCrmContext(session.id, {
      ...session.crmContext,
      dealStage: deal.stage,
      dealAmount: deal.amount,
      dealCurrency: deal.currency,
      updatedAt: new Date().toISOString(),
    });
  }
  return delivery;
}

app.post('/api/deals', async (req, reply) => {
  try {
    const deal = store.createDeal(dealInputFromBody(req.body || {}, teamIdFor(req)));
    audit(req, 'deal.created', `${deal.email || deal.company || 'deal'} · ${deal.currency} ${deal.amount}`);
    const crm = await mirrorDealToCrm(deal);
    return reply.code(201).send({ deal, ...(crm ? { crm } : {}) });
  } catch (err) {
    return reply.code((err as any).statusCode || 400).send({ error: (err as Error).message });
  }
});

app.patch('/api/deals/:id', async (req, reply) => {
  const body = (req.body || {}) as any;
  const deal = store.updateDeal(String((req.params as any).id), {
    ...(body.amount !== undefined ? { amount: Number(body.amount) } : {}),
    ...(body.currency !== undefined ? { currency: String(body.currency) } : {}),
    ...(body.stage !== undefined ? { stage: dealStage(body.stage) } : {}),
    ...(body.note !== undefined ? { note: String(body.note) } : {}),
    ...(body.email !== undefined ? { email: String(body.email) } : {}),
    ...(body.name !== undefined ? { name: String(body.name) } : {}),
    ...(body.company !== undefined ? { company: String(body.company) } : {}),
  }, teamIdFor(req));
  if (!deal) return reply.code(404).send({ error: 'deal not found' });
  const crm = await mirrorDealToCrm(deal);
  return { deal, ...(crm ? { crm } : {}) };
});

app.delete('/api/deals/:id', async (req, reply) => {
  const ok = store.deleteDeal(String((req.params as any).id), teamIdFor(req));
  return ok ? { ok: true } : reply.code(404).send({ error: 'deal not found' });
});

app.get('/api/attribution', async (req) => attributionForReq(req, teamIdFor(req), req.query));

app.get('/api/learning/plan', async (req, reply) => {
  try {
    return learningPlanForReq(req, teamIdFor(req), req.query);
  } catch (err) {
    return reply.code((err as any).statusCode || 400).send({ error: (err as Error).message });
  }
});

app.get('/api/findings', async (req) => {
  const q = req.query as any;
  const demoKey = q?.demo ? String(q.demo) : '';
  const demo = demoKey ? store.findFlow(demoKey, teamIdFor(req)) : undefined;
  return {
    findings: store.listFindings({
      teamId: teamIdFor(req),
      demoId: demo?.id,
      includeHandled: q?.handled === '1' || q?.handled === 'true',
    }),
  };
});

app.patch('/api/findings/:id', async (req, reply) => {
  const body = (req.body || {}) as any;
  const f = store.updateFinding((req.params as any).id, {
    handled: body.handled !== undefined ? Boolean(body.handled) : undefined,
    merge_into: body.merge_into ? String(body.merge_into) : undefined,
  }, teamIdFor(req));
  if (!f) return reply.code(404).send({ error: 'finding not found' });
  return { finding: f };
});

function templateFindingSuggestion(finding: Finding): string {
  if (finding.kind === 'unanswered') {
    const q = finding.text
      .replace(/^Could not answer:\s*/i, '')
      .replace(/^"|"$/g, '')
      .trim();
    return `Add a verified answer to the demo knowledge for: "${q}". Include the exact facts (pricing, availability, setup) approved by the team.`;
  }
  return `Clarify the step where visitors get stuck (${finding.text}). Add a short caption or scripted line explaining what to click next.`;
}

app.post('/api/findings/suggestions', async (req, reply) => {
  const body = (req.body || {}) as any;
  const teamId = teamIdFor(req);
  const demoKey = body.demo ? String(body.demo) : '';
  const demo = demoKey ? store.findFlow(demoKey, teamId) : undefined;
  if (demoKey && !demo) return reply.code(404).send({ error: 'demo not found' });
  const onlyIds = Array.isArray(body.ids) ? new Set(body.ids.map((x: any) => String(x))) : null;
  const all = store
    .listFindings({ teamId, demoId: demo?.id, includeHandled: false })
    .filter((f) => !onlyIds || onlyIds.has(f.id))
    .slice(0, 10);
  if (!all.length) return { updated: 0, findings: [], message: 'No open findings to suggest fixes for.' };
  const updated: Finding[] = [];
  for (const f of all) {
    const flow = store.getFlow(f.demoId, teamId);
    let suggestion = '';
    let source: 'llm' | 'template' = 'template';
    if (llmConfigured()) {
      try {
        const raw = await chat([
          {
            role: 'system',
            content:
              'You maintain the approved knowledge base for an AI product-demo agent. A visitor found a gap or got confused. ' +
              'Write one concise paragraph (max 500 characters) that the team can add to the demo knowledge to fix it. ' +
              'Use only facts implied by the existing knowledge; if a fact is missing (e.g. pricing), say what the team needs to verify. ' +
              'Plain text only, no markdown fences.',
          },
          {
            role: 'user',
            content:
              `Demo: ${flow?.name || f.demoId}\n` +
              `Existing knowledge (excerpt):\n${(flow?.knowledge || '').slice(0, 2500)}\n\n` +
              `Finding kind: ${f.kind}\nFinding: ${f.text}`,
          },
        ], { teamId, source: 'findings_suggestion' });
        const clean = raw
          .replace(/```[a-z]*/gi, '')
          .replace(/```/g, '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 900);
        if (clean) {
          suggestion = clean;
          source = 'llm';
        }
      } catch {
        /* fall back to the template suggestion */
      }
    }
    if (!suggestion) suggestion = templateFindingSuggestion(f);
    const next = store.updateFinding(
      f.id,
      { suggestion, suggestion_source: source, suggestion_at: new Date().toISOString() },
      teamId
    );
    if (next) updated.push(next);
  }
  audit(req, 'findings.suggestions', `${updated.length} findings`);
  return { updated: updated.length, findings: updated };
});

app.post('/api/findings/:id/suggestion/apply', async (req, reply) => {
  const teamId = teamIdFor(req);
  const finding = store
    .listFindings({ teamId, includeHandled: true })
    .find((f) => f.id === String((req.params as any).id));
  if (!finding) return reply.code(404).send({ error: 'finding not found' });
  if (!finding.suggestion) return bad(reply, 'Generate a suggestion first.');
  const flow = store.getFlow(finding.demoId, teamId);
  if (!flow) return reply.code(404).send({ error: 'demo not found' });
  const appended = `${flow.knowledge.trim()}${flow.knowledge.trim() ? '\n\n' : ''}${finding.suggestion}`.trim();
  const updatedFlow = await updateFlowFromBody(flow, { knowledge: appended }, teamId);
  const updatedFinding = store.updateFinding(finding.id, { handled: true }, teamId);
  audit(req, 'finding.suggestion_applied', finding.text.slice(0, 120));
  return { finding: updatedFinding, flow: { id: updatedFlow.id, knowledge_length: updatedFlow.knowledge.length } };
});

app.get('/api/keys', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  return { keys: store.listApiKeys(teamIdFor(req)) };
});

app.post('/api/keys', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const body = (req.body || {}) as any;
  const name = String(body.name || 'API key');
  const scope = body.scope === 'read' ? 'read' : 'write';
  const key = store.createApiKey(name, teamIdFor(req), scope);
  audit(req, 'api_key.created', `${name} (${scope})`);
  return reply.code(201).send({ key });
});

app.delete('/api/keys/:id', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const ok = store.deleteApiKey(String((req.params as any).id), teamIdFor(req));
  if (ok) audit(req, 'api_key.deleted', String((req.params as any).id));
  return ok ? { ok: true } : reply.code(404).send({ error: 'key not found' });
});

app.get('/api/flows/:id/links', async (req, reply) => {
  const flow = teamFlow(req, String((req.params as any).id));
  if (!flow) return reply.code(404).send({ error: 'flow not found' });
  return { links: store.listShareLinks(flow.id, teamIdFor(req)).map((l) => linkView(req, flow, l)) };
});

app.post('/api/flows/:id/links', async (req, reply) => {
  const flow = teamFlow(req, String((req.params as any).id));
  if (!flow) return reply.code(404).send({ error: 'flow not found' });
  const body = (req.body || {}) as any;
  const name = String(body.name || 'Shared link');
  let opts: { expiresAt?: string; signed?: boolean; language?: string };
  try {
    opts = linkAccessFromBody(body);
  } catch (err) {
    return bad(reply, (err as Error).message);
  }
  if (body.language !== undefined && body.language !== null && body.language !== '') {
    const language = supportedLanguage(body.language);
    if (!language) return bad(reply, 'language is not supported');
    opts.language = language;
  }
  if (opts.signed && !opts.expiresAt) opts.expiresAt = new Date(Date.now() + 7 * 86_400_000).toISOString();
  if (opts.expiresAt && new Date(opts.expiresAt).getTime() <= Date.now()) {
    return bad(reply, 'Link expiry must be in the future.');
  }
  const link = store.createShareLink(flow.id, name, teamIdFor(req), opts);
  audit(req, 'link.created', `${flow.name}: ${link.name}${link.signed ? ' (signed)' : ''}${link.expiresAt ? ` · expires ${link.expiresAt}` : ''}`);
  return reply.code(201).send({ link: linkView(req, flow, link), url: linkView(req, flow, link).url });
});

app.patch('/api/links/:id', async (req, reply) => {
  const body = (req.body || {}) as any;
  const existing = store.listShareLinks(undefined, teamIdFor(req)).find((l) => l.id === String((req.params as any).id));
  if (!existing) return reply.code(404).send({ error: 'link not found' });
  const name = body.name !== undefined ? String(body.name || '').trim() : undefined;
  if (body.name !== undefined && !name) return bad(reply, 'name is required');
  let access: { expiresAt?: string; signed?: boolean };
  try {
    access = linkAccessFromBody(body);
  } catch (err) {
    return bad(reply, (err as Error).message);
  }
  if (access.expiresAt && new Date(access.expiresAt).getTime() <= Date.now()) {
    return bad(reply, 'Link expiry must be in the future.');
  }
  const patch: { name?: string; expiresAt?: string | null; signed?: boolean; language?: string | null } = {};
  if (name !== undefined) patch.name = name;
  if (body.expiresAt !== undefined || body.ttlHours !== undefined) patch.expiresAt = access.expiresAt || null;
  if (body.signed !== undefined) patch.signed = Boolean(access.signed);
  if (body.language !== undefined) {
    if (body.language === null || body.language === '') patch.language = null;
    else {
      const language = supportedLanguage(body.language);
      if (!language) return bad(reply, 'language is not supported');
      patch.language = language;
    }
  }
  const link = store.updateShareLink(String((req.params as any).id), patch, teamIdFor(req));
  if (!link) return reply.code(404).send({ error: 'link not found' });
  const flow = store.getFlow(link.demoId, teamIdFor(req));
  return flow ? { link: linkView(req, flow, link) } : reply.code(404).send({ error: 'flow not found' });
});

app.delete('/api/links/:id', async (req, reply) => {
  const flow = store.getFlow(String((req.params as any).id), teamIdFor(req));
  const link = store.listShareLinks(undefined, teamIdFor(req)).find((l) => l.id === String((req.params as any).id));
  const ok = store.deleteShareLink(String((req.params as any).id), teamIdFor(req));
  return ok ? { ok: true } : reply.code(404).send({ error: 'link not found' });
});

/* ------------------------------ Localization Studio ------------------------------ */

function localizationLinks(req: any, flow: Flow, teamId: string) {
  return store
    .listShareLinks(flow.id, teamId)
    .filter((link) => Boolean(link.language))
    .map((link) => linkView(req, flow, link));
}

function localizationView(req: any, flow: Flow, loc: FlowLocalization, teamId: string) {
  return {
    ...loc,
    links: localizationLinks(req, flow, teamId).filter((link) => baseLanguage(link.language) === baseLanguage(loc.language)),
  };
}

function localizationScriptFromBody(body: any): ManualScript | undefined {
  const source = body?.script && typeof body.script === 'object' && !Array.isArray(body.script) ? body.script : {};
  const manual: ManualScript = {};
  for (const key of ['opening', 'headline', 'ctaLabel', 'steps', 'screens'] as const) {
    if (body?.[key] !== undefined) (manual as any)[key] = body[key];
    else if (source?.[key] !== undefined) (manual as any)[key] = source[key];
  }
  return Object.values(manual).some((value) => value !== undefined) ? manual : undefined;
}

function currentScript(loc: FlowLocalization): ScriptTranslation {
  return {
    opening: loc.opening,
    headline: loc.headline,
    ctaLabel: loc.ctaLabel,
    steps: loc.steps || [],
    screens: loc.screens || [],
    source: loc.translationSource,
  };
}

function saveLocalizations(flow: Flow, localizations: FlowLocalization[], teamId: string): Flow | undefined {
  return store.updateFlow(flow.id, { localizations }, teamId);
}

function findLocalizationOr404(req: any, reply: any, teamId: string): { flow: Flow; loc: FlowLocalization; index: number } | null {
  const flow = teamFlow(req, String((req.params as any).id));
  if (!flow) {
    reply.code(404).send({ error: 'flow not found' });
    return null;
  }
  const localizations = flow.localizations || [];
  const index = localizations.findIndex((loc) => loc.id === String((req.params as any).locId));
  if (index === -1) {
    reply.code(404).send({ error: 'localization not found' });
    return null;
  }
  return { flow, loc: localizations[index], index };
}

function normalizeLocalizationVoice(teamId: string, value: unknown): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const id = String(value).trim();
  if (!id) return undefined;
  if (!store.getVoiceProfile(id, teamId)) throw new Error('voice profile not found');
  return id;
}

app.get('/api/flows/:id/localizations', async (req, reply) => {
  const flow = teamFlow(req, String((req.params as any).id));
  if (!flow) return reply.code(404).send({ error: 'flow not found' });
  const teamId = teamIdFor(req);
  const tts = ttsInfo();
  return {
    localizations: (flow.localizations || []).map((loc) => localizationView(req, flow, loc, teamId)),
    languages: LOCALIZATION_LANGUAGES,
    baseLanguage: flow.language,
    tts: { enabled: Boolean(tts.enabled), languages: tts.languages || [], engines: tts.engines || [] },
  };
});

app.post('/api/flows/:id/localizations', async (req, reply) => {
  const flow = teamFlow(req, String((req.params as any).id));
  if (!flow) return reply.code(404).send({ error: 'flow not found' });
  const teamId = teamIdFor(req);
  const body = (req.body || {}) as any;
  const language = supportedLanguage(body.language);
  if (!language) return bad(reply, 'language is not supported');
  if (baseLanguage(language) === baseLanguage(flow.language)) {
    return bad(reply, 'That is already the demo base language.');
  }
  if ((flow.localizations || []).some((loc) => baseLanguage(loc.language) === baseLanguage(language))) {
    return reply.code(409).send({ error: 'A localization for this language already exists.' });
  }
  try {
    const voiceProfileId =
      normalizeLocalizationVoice(teamId, body.voiceProfileId) ||
      store
        .listVoiceProfiles(teamId)
        .find((profile) => baseLanguage(profile.language) === baseLanguage(language) && !profile.consent?.revokedAt)?.id;
    const manual = localizationScriptFromBody(body);
    const script = await translateFlowScript(flow, language, teamId, manual);
    const dir = directionForLanguage(language);
    let screens = script.screens;
    const warnings: string[] = [];
    if (body.screenshots !== false && script.source !== 'source') {
      const rendered = await generateLocalizedScreenshots(screens, dir);
      screens = rendered.screens;
      warnings.push(...rendered.warnings);
    }
    const nowIso = new Date().toISOString();
    let loc: FlowLocalization = {
      id: randomUUID().slice(0, 8),
      language,
      ...(body.label ? { label: String(body.label).trim().slice(0, 80) } : {}),
      dir,
      opening: script.opening,
      headline: script.headline,
      ctaLabel: script.ctaLabel,
      steps: script.steps,
      screens,
      ...(voiceProfileId ? { voiceProfileId } : {}),
      translationSource: script.source,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    loc.captionsUrl = await writeLocalizationCaptions(loc);
    let link: ReturnType<typeof store.createShareLink> | undefined;
    if (body.createLink !== false) {
      const opts: { expiresAt?: string; signed?: boolean; language?: string } = { language };
      try {
        Object.assign(opts, linkAccessFromBody(body));
      } catch (err) {
        return bad(reply, (err as Error).message);
      }
      if (opts.signed && !opts.expiresAt) opts.expiresAt = new Date(Date.now() + 7 * 86_400_000).toISOString();
      link = store.createShareLink(flow.id, `${flow.name} · ${language}`, teamId, { ...opts, language });
      loc.linkId = link.id;
    }
    const updated = saveLocalizations(flow, [...(flow.localizations || []), loc], teamId);
    if (!updated) return reply.code(404).send({ error: 'flow not found' });
    audit(req, 'flow.localization_created', `${flow.name} → ${language} (${script.source})`);
    return reply.code(201).send({
      localization: localizationView(req, updated, loc, teamId),
      link: link ? linkView(req, updated, link) : null,
      ...(script.source === 'source'
        ? { warning: 'LLM is not configured; source copy was created. Edit the translated script before publishing.' }
        : {}),
      warnings,
    });
  } catch (err) {
    return bad(reply, (err as Error).message);
  }
});

app.patch('/api/flows/:id/localizations/:locId', async (req, reply) => {
  const owned = findLocalizationOr404(req, reply, teamIdFor(req));
  if (!owned) return;
  const teamId = teamIdFor(req);
  const body = (req.body || {}) as any;
  try {
    const voiceProfileId = body.voiceProfileId !== undefined ? normalizeLocalizationVoice(teamId, body.voiceProfileId) : owned.loc.voiceProfileId;
    const manual = localizationScriptFromBody(body);
    let script = currentScript(owned.loc);
    if (manual) script = applyManualScript(owned.flow, manual, currentScript(owned.loc));
    const next: FlowLocalization = {
      ...owned.loc,
      ...(body.label !== undefined ? { ...(String(body.label || '').trim() ? { label: String(body.label).trim().slice(0, 80) } : {}) } : {}),
      ...(body.label !== undefined && !String(body.label || '').trim() ? { label: undefined } : {}),
      ...(manual
        ? {
            opening: script.opening,
            headline: script.headline,
            ctaLabel: script.ctaLabel,
            steps: script.steps,
            screens: script.screens,
            translationSource: 'manual' as const,
          }
        : {}),
      ...(body.voiceProfileId !== undefined ? { voiceProfileId } : {}),
      updatedAt: new Date().toISOString(),
    };
    if (next.label === undefined) delete next.label;
    if (body.voiceProfileId !== undefined && !voiceProfileId) delete next.voiceProfileId;
    if ((manual || body.screenshots === true) && body.screenshots !== false && next.screens.some((screen) => screen.image)) {
      const rendered = await generateLocalizedScreenshots(next.screens, next.dir);
      next.screens = rendered.screens;
    }
    next.captionsUrl = (await writeLocalizationCaptions(next)) || next.captionsUrl;
    const localizations = [...(owned.flow.localizations || [])];
    localizations[owned.index] = next;
    const updated = saveLocalizations(owned.flow, localizations, teamId);
    if (!updated) return reply.code(404).send({ error: 'flow not found' });
    audit(req, 'flow.localization_updated', `${owned.flow.name} → ${next.language}`);
    return { localization: localizationView(req, updated, next, teamId) };
  } catch (err) {
    return bad(reply, (err as Error).message);
  }
});

app.delete('/api/flows/:id/localizations/:locId', async (req, reply) => {
  const teamId = teamIdFor(req);
  const owned = findLocalizationOr404(req, reply, teamId);
  if (!owned) return;
  const localizations = (owned.flow.localizations || []).filter((loc) => loc.id !== owned.loc.id);
  const updated = saveLocalizations(owned.flow, localizations, teamId);
  if (!updated) return reply.code(404).send({ error: 'flow not found' });
  if (owned.loc.linkId) store.deleteShareLink(owned.loc.linkId, teamId);
  if (owned.loc.captionsUrl) {
    try {
      fs.unlinkSync(path.join(config.dataDir, 'captions', path.basename(owned.loc.captionsUrl)));
    } catch {
      /* ignore */
    }
  }
  audit(req, 'flow.localization_deleted', `${owned.flow.name} → ${owned.loc.language}`);
  return { ok: true };
});

app.post('/api/flows/:id/localizations/:locId/preview', async (req, reply) => {
  const owned = findLocalizationOr404(req, reply, teamIdFor(req));
  if (!owned) return;
  const body = (req.body || {}) as any;
  const profile = owned.loc.voiceProfileId ? store.getVoiceProfile(owned.loc.voiceProfileId, teamIdFor(req)) : undefined;
  const language = owned.loc.language;
  if (!ttsAvailableFor(language, profile?.id)) {
    return reply.code(404).send({ error: 'TTS is not available for this language/voice profile. Check local voices or select another profile.' });
  }
  const text = String(body.text || owned.loc.opening || owned.flow.opening || '').trim().slice(0, 2000);
  if (!text) return bad(reply, 'Nothing to preview');
  try {
    const audio = await synthesize(applyPronunciations(text, owned.flow.pronunciations), language, profile?.id);
    if (!audio) return bad(reply, 'Nothing to speak');
    const buf = fs.readFileSync(audio.file);
    const localizations = [...(owned.flow.localizations || [])];
    localizations[owned.index] = {
      ...owned.loc,
      ttsReady: true,
      ttsGeneratedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    saveLocalizations(owned.flow, localizations, teamIdFor(req));
    return reply
      .header('Content-Type', 'audio/wav')
      .header('Cache-Control', 'public, max-age=86400')
      .header('X-Localization-Language', language)
      .header('X-Localization-Direction', owned.loc.dir)
      .header('X-TTS-Engine', audio.engine)
      .header('X-TTS-Voice', profile?.name || audio.voice || language)
      .header('X-TTS-Duration', String(audio.durationSeconds))
      .send(buf);
  } catch (err) {
    return reply.code(500).send({ error: (err as Error).message });
  }
});

app.post('/api/flows/:id/localizations/:locId/link', async (req, reply) => {
  const teamId = teamIdFor(req);
  const owned = findLocalizationOr404(req, reply, teamId);
  if (!owned) return;
  const body = (req.body || {}) as any;
  let opts: { expiresAt?: string; signed?: boolean; language?: string };
  try {
    opts = linkAccessFromBody(body);
  } catch (err) {
    return bad(reply, (err as Error).message);
  }
  if (opts.signed && !opts.expiresAt) opts.expiresAt = new Date(Date.now() + 7 * 86_400_000).toISOString();
  if (opts.expiresAt && new Date(opts.expiresAt).getTime() <= Date.now()) return bad(reply, 'Link expiry must be in the future.');
  const link = store.createShareLink(
    owned.flow.id,
    String(body.name || `${owned.flow.name} · ${owned.loc.language}`).slice(0, 120),
    teamId,
    { ...opts, language: owned.loc.language }
  );
  const localizations = [...(owned.flow.localizations || [])];
  localizations[owned.index] = { ...owned.loc, linkId: link.id, updatedAt: new Date().toISOString() };
  const updated = saveLocalizations(owned.flow, localizations, teamId) || owned.flow;
  audit(req, 'flow.localization_link_created', `${owned.flow.name} → ${owned.loc.language}`);
  return reply.code(201).send({ link: linkView(req, updated, link), url: linkView(req, updated, link).url });
});

app.post('/api/flows/:id/localizations/:locId/video', async (req, reply) => {
  const teamId = teamIdFor(req);
  const owned = findLocalizationOr404(req, reply, teamId);
  if (!owned) return;
  const body = (req.body || {}) as any;
  try {
    const job = startVideoExport(owned.flow.id, {
      formats: body.formats,
      useCaptions: body.useCaptions,
      template: body.template,
      music: body.music,
      language: owned.loc.language,
      localizationLanguage: owned.loc.language,
    });
    const localizations = [...(owned.flow.localizations || [])];
    localizations[owned.index] = { ...owned.loc, videoJobId: job.id, updatedAt: new Date().toISOString() };
    saveLocalizations(owned.flow, localizations, teamId);
    audit(req, 'flow.localization_video_started', `${owned.flow.name} → ${owned.loc.language}`);
    return reply.code(202).send({ job: signJob(job) });
  } catch (err) {
    return bad(reply, (err as Error).message);
  }
});

app.get('/api/handoff/settings', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  return handoffSettingsPayload(req, team);
});

app.patch('/api/handoff/settings', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const body = (req.body || {}) as any;
  const next: Record<string, any> = { ...(team.handoff || {}) };
  if (body.enabled !== undefined) next.enabled = Boolean(body.enabled);
  for (const key of ['bookingUrl', 'meetingUrl', 'slackWebhookUrl', 'teamsWebhookUrl', 'webhookUrl'] as const) {
    if (body[key] === undefined) continue;
    const value = String(body[key] || '').trim();
    if (value && !/^https?:\/\//i.test(value)) return bad(reply, `${key} must start with http:// or https://.`);
    if (value) next[key] = value;
    else delete next[key];
  }
  if (body.timezone !== undefined) {
    const value = String(body.timezone || '').trim();
    if (value) {
      try {
        new Intl.DateTimeFormat('en-US', { timeZone: value }).format(new Date());
      } catch {
        return bad(reply, 'timezone must be a valid IANA timezone such as UTC or Europe/Belgrade.');
      }
      next.timezone = value;
    } else {
      delete next.timezone;
    }
  }
  if (body.ownerName !== undefined) {
    const value = String(body.ownerName || '').trim();
    if (value) next.ownerName = value;
    else delete next.ownerName;
  }
  if (body.ownerEmail !== undefined) {
    const value = String(body.ownerEmail || '').trim();
    if (value && !value.includes('@')) return bad(reply, 'ownerEmail must be a valid email address.');
    if (value) next.ownerEmail = value;
    else delete next.ownerEmail;
  }
  // Store normalization treats a missing field as "keep existing"; empty strings explicitly clear it.
  for (const key of ['bookingUrl', 'meetingUrl', 'slackWebhookUrl', 'teamsWebhookUrl', 'webhookUrl', 'timezone', 'ownerName', 'ownerEmail'] as const) {
    if (next[key] === undefined) next[key] = '';
  }
  const updated = store.updateTeam(team.id, { handoff: next });
  if (!updated) return reply.code(404).send({ error: 'team not found' });
  audit(req, 'handoff.settings_updated', `enabled=${updated.handoff?.enabled !== false} · ${handoffDestinations(updated.handoff).any ? 'destinations configured' : 'no destinations'}`);
  return handoffSettingsPayload(req, updated);
});

app.post('/api/links/:id/revoke', async (req, reply) => {
  const teamId = teamIdFor(req);
  const existing = store.listShareLinks(undefined, teamId).find((l) => l.id === String((req.params as any).id));
  if (!existing) return reply.code(404).send({ error: 'link not found' });
  const link = store.revokeShareLink(existing.id, teamId);
  if (!link) return reply.code(404).send({ error: 'link not found' });
  const flow = store.getFlow(link.demoId, teamId);
  if (!flow) return reply.code(404).send({ error: 'flow not found' });
  audit(req, 'link.revoked', `${flow.name}: ${link.name}`);
  return { link: linkView(req, flow, link) };
});

/* ------------------------------ CRM-triggered personalized demo links ------------------------------ */

function crmWebhookView(req: any, team: Team) {
  const cfg = team.crmWebhook || {};
  return {
    endpoint: `${baseFor(req)}/api/crm/events`,
    configured: Boolean(cfg.secretHash),
    enabled: Boolean(cfg.secretHash) && cfg.enabled !== false,
    prefix: cfg.secretPrefix || null,
    defaultFlowId: cfg.defaultFlowId || null,
    autoVideo: Boolean(cfg.autoVideo),
    defaultTtlHours: cfg.defaultTtlHours !== undefined ? cfg.defaultTtlHours : 168,
    lastReceivedAt: cfg.lastReceivedAt || null,
    updatedAt: cfg.updatedAt || null,
  };
}

function crmSecretFromRequest(req: any): string {
  const header = String(req.headers?.['x-remona-crm-secret'] || '').trim();
  if (header) return header;
  const auth = String(req.headers?.authorization || '');
  return auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
}

function pickCrmString(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return '';
}

function normalizeCrmEvent(raw: unknown): string | null {
  const event = String(raw || '').trim().toLowerCase().replace(/[_\s-]+/g, '.');
  if (/^(lead|contact)\.(created|captured|added)$/.test(event)) return 'lead.created';
  if (/^(lead|contact)\.updated$/.test(event)) return 'lead.updated';
  if (/^deal\.(created|added)$/.test(event)) return 'deal.created';
  if (/^deal\.(updated|stage\.changed|stage\.updated|moved|closed|won|lost)$/.test(event)) return 'deal.updated';
  return null;
}

function buildCrmDemoContext(body: any, cfg: any) {
  const record = body?.record && typeof body.record === 'object' ? body.record : {};
  const data = body?.data && typeof body.data === 'object' ? body.data : {};
  const lead = (body?.lead || body?.contact || body?.person || record.lead || record.contact || data.lead || data.contact || {}) as any;
  const deal = (body?.deal || record.deal || data.deal || {}) as any;
  const props = {
    ...(body?.properties && typeof body.properties === 'object' ? body.properties : {}),
    ...(lead?.properties && typeof lead.properties === 'object' ? lead.properties : {}),
    ...(deal?.properties && typeof deal.properties === 'object' ? deal.properties : {}),
    ...(record?.properties && typeof record.properties === 'object' ? record.properties : {}),
  } as Record<string, any>;
  const email = pickCrmString(body?.email, lead?.email, deal?.email, props.email, record.email, data.email);
  const first = pickCrmString(body?.firstname, body?.firstName, lead?.firstname, lead?.firstName, props.firstname, props.first_name, record.firstname);
  const last = pickCrmString(body?.lastname, body?.lastName, lead?.lastname, lead?.lastName, props.lastname, props.last_name, record.lastname);
  const name = pickCrmString(
    body?.name,
    body?.fullName,
    lead?.name,
    lead?.fullName,
    lead?.contactName,
    props.name,
    props.full_name,
    [first, last].filter(Boolean).join(' '),
    record.name
  );
  const company = pickCrmString(
    body?.company,
    body?.companyName,
    lead?.company,
    lead?.companyName,
    lead?.organization,
    deal?.company,
    props.company,
    props.company_name,
    record.company
  );
  const plan = pickCrmString(
    body?.plan,
    body?.interest,
    lead?.plan,
    lead?.interest,
    deal?.plan,
    props.plan,
    props.plan_name,
    props.tier,
    props.product
  );
  const goal = pickCrmString(
    body?.goal,
    lead?.goal,
    deal?.goal,
    props.goal,
    props.demo_goal,
    props.next_step,
    deal?.stage,
    deal?.stageName,
    record.goal
  );
  const contactId = pickCrmString(lead?.id, lead?.contactId, deal?.contactId, props.contact_id, record.contactId);
  const leadId = pickCrmString(lead?.id, lead?.leadId, props.lead_id, record.leadId);
  const dealId = pickCrmString(deal?.id, deal?.dealId, props.deal_id, record.dealId);
  const externalId = pickCrmString(body?.externalId, deal?.id, lead?.id, email, props.id, record.id, name, company);
  const amountRaw = Number(body?.amount ?? deal?.amount ?? props.amount);
  const amount = Number.isFinite(amountRaw) && amountRaw > 0 ? Math.round(amountRaw * 100) / 100 : undefined;
  const crm = {
    provider: pickCrmString(body?.provider, body?.source, body?.platform, 'generic').slice(0, 40).toLowerCase(),
    ...(contactId ? { contactId: contactId.slice(0, 200) } : {}),
    ...(leadId ? { leadId: leadId.slice(0, 200) } : {}),
    ...(dealId ? { dealId: dealId.slice(0, 200) } : {}),
    ...(pickCrmString(deal?.stage, deal?.stageName, props.dealstage, props.stage)
      ? { stage: pickCrmString(deal?.stage, deal?.stageName, props.dealstage, props.stage).slice(0, 120) }
      : {}),
    ...(pickCrmString(body?.owner, lead?.owner, deal?.owner, props.owner, props.hubspot_owner_id)
      ? { owner: pickCrmString(body?.owner, lead?.owner, deal?.owner, props.owner, props.hubspot_owner_id).slice(0, 160) }
      : {}),
    ...(amount ? { amount } : {}),
    ...(pickCrmString(body?.currency, deal?.currency, props.currency)
      ? { currency: pickCrmString(body?.currency, deal?.currency, props.currency).slice(0, 12).toUpperCase() }
      : {}),
    ...(externalId ? { externalId: externalId.slice(0, 200) } : {}),
  };
  const personalization = cleanPersonalization({
    uid: contactId || leadId || externalId || email,
    ...(name ? { name } : {}),
    ...(email ? { email } : {}),
    ...(company ? { company } : {}),
    ...(plan ? { plan } : {}),
    ...(goal ? { goal } : {}),
  });
  const label = name || company || email || pickCrmString(deal?.name, deal?.title, props.dealname) || 'Lead';
  return {
    personalization,
    crm,
    label: label.slice(0, 90),
    externalId,
    email,
    defaultTtlHours: cfg?.defaultTtlHours,
  };
}

app.get('/api/crm/webhook', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const links = store
    .listShareLinks(undefined, team.id)
    .filter((l) => l.crm)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 25)
    .map((link) => {
      const flow = store.getFlow(link.demoId, team.id);
      return flow ? { ...linkView(req, flow, link), demoName: flow.name } : null;
    })
    .filter(Boolean);
  return { webhook: crmWebhookView(req, team), links };
});

app.patch('/api/crm/webhook', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const body = (req.body || {}) as any;
  const patch: Record<string, any> = {};
  if (body.enabled !== undefined) patch.enabled = Boolean(body.enabled);
  if (body.autoVideo !== undefined) patch.autoVideo = Boolean(body.autoVideo);
  if (body.defaultFlowId !== undefined) {
    const raw = String(body.defaultFlowId || '').trim();
    if (raw) {
      const flow = store.getFlow(raw, team.id) || store.findFlow(raw, team.id);
      if (!flow) return bad(reply, 'defaultFlowId does not match a demo in this workspace.');
      patch.defaultFlowId = flow.id;
    } else {
      patch.defaultFlowId = '';
    }
  }
  if (body.defaultTtlHours !== undefined) {
    if (body.defaultTtlHours === null || body.defaultTtlHours === '') patch.defaultTtlHours = null;
    else {
      const hours = Number(body.defaultTtlHours);
      if (!Number.isFinite(hours) || hours < 0 || hours > 43800) return bad(reply, 'defaultTtlHours must be between 0 and 43800.');
      patch.defaultTtlHours = Math.round(hours);
    }
  }
  const updated = store.updateCrmWebhook(team.id, patch);
  if (!updated) return reply.code(400).send({ error: 'Could not save CRM webhook settings.' });
  audit(req, 'crm.webhook_updated', `autoVideo=${Boolean(updated.config.autoVideo)} · ttl=${updated.config.defaultTtlHours ?? 168}h`);
  return { webhook: crmWebhookView(req, updated.team) };
});

app.post('/api/crm/webhook/rotate', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const rotated = store.rotateCrmWebhookSecret(team.id);
  if (!rotated) return reply.code(404).send({ error: 'team not found' });
  audit(req, 'crm.webhook_secret_rotated', 'Webhook secret rotated; previous secret is now invalid.');
  return reply.code(201).send({
    secret: rotated.secret,
    secretShownOnce: true,
    webhook: crmWebhookView(req, rotated.team),
  });
});

app.post('/api/crm/events', async (req, reply) => {
  const team = store.findTeamByCrmSecret(crmSecretFromRequest(req));
  if (!team) return reply.code(401).send({ error: 'Invalid CRM webhook secret.' });
  const cfg = team.crmWebhook || {};
  if (cfg.enabled === false) return reply.code(403).send({ error: 'CRM webhook is paused for this workspace.' });
  const body = (req.body || {}) as any;
  const event = normalizeCrmEvent(body.event || body.type || body.action);
  if (!event) return bad(reply, 'Unsupported CRM event. Send lead.created, lead.updated, deal.created or deal.updated.');
  const demoKey = pickCrmString(body.demo, body.demoId, body.demoSlug, body.flow, body.flowId, cfg.defaultFlowId);
  const flow = demoKey
    ? store.findFlow(demoKey, team.id)
    : store.listFlows(false, team.id).find((f) => f.status === 'active');
  if (!flow || flow.status === 'archived') {
    return bad(reply, 'Choose an active demo for CRM links, or set defaultFlowId in the CRM webhook settings.');
  }
  const context = buildCrmDemoContext(body, cfg);
  if (!context.personalization || !context.externalId) {
    return bad(reply, 'CRM event needs at least a lead email, name or company so the demo can be personalized.');
  }
  const ttlRaw = body.ttlHours !== undefined ? body.ttlHours : (cfg.defaultTtlHours !== undefined ? cfg.defaultTtlHours : 168);
  const ttlHours = Number(ttlRaw);
  if (!Number.isFinite(ttlHours) || ttlHours < 0 || ttlHours > 43800) {
    return bad(reply, 'ttlHours must be between 0 and 43800.');
  }
  const expiresAt = ttlHours > 0 ? new Date(Date.now() + ttlHours * 3_600_000).toISOString() : undefined;
  const crm = { ...context.crm, event };
  const name = `CRM · ${context.label}`.slice(0, 120);
  const existing = store.findCrmShareLink(flow.id, team.id, crm.provider, context.externalId);
  const videoRequested = body.video === true || body.video === 'true' || (body.video === undefined && Boolean(cfg.autoVideo));
  let videoJob: VideoJob | undefined;
  let videoError = '';
  if (videoRequested) {
    try {
      const previous = existing?.videoJobId ? getVideoJob(existing.videoJobId) : undefined;
      if (previous && previous.status !== 'failed') videoJob = previous;
      else {
        videoJob = startVideoExport(flow.id, {
          personalization: context.personalization,
          language: pickCrmString(body.language, flow.videoLanguage, flow.language) || undefined,
          template: pickCrmString(body.template) || undefined,
        });
      }
    } catch (err) {
      videoError = (err as Error).message || String(err);
    }
  }
  let link = existing && !existing.removedAt
    ? store.updateShareLink(
        existing.id,
        {
          name,
          personalization: context.personalization,
          crm,
          expiresAt: expiresAt || null,
          signed: true,
          ...(videoJob ? { videoJobId: videoJob.id } : {}),
        },
        team.id
      )
    : undefined;
  const created = !link;
  if (!link) {
    link = store.createShareLink(flow.id, name, team.id, {
      expiresAt,
      signed: true,
      personalization: context.personalization,
      crm,
      ...(videoJob ? { videoJobId: videoJob.id } : {}),
      codeLength: 14,
    });
  }
  store.touchCrmWebhook(team.id);
  store.addAudit(team.id, undefined, 'crm.link_created', `${flow.name}: ${link.name} (${event})`);
  const view = linkView(req, flow, link);
  return reply.code(created ? 201 : 200).send({
    ok: true,
    event,
    link: view,
    url: view.url,
    ...(videoJob ? { video: signJob(videoJob) } : {}),
    ...(videoError ? { videoError } : {}),
  });
});

app.get('/api/oauth/tokens', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const clients = new Map(store.listOAuthTokens(team.id).map((t) => [t.clientId, t]));
  return {
    tokens: [...clients.values()].map((t) => ({
      client_id: t.clientId,
      client_name: t.clientName || 'MCP client',
      user_id: t.userId || null,
      scope: t.scope,
      created_at: t.createdAt,
      expires_at: t.expiresAt,
    })),
  };
});

app.delete('/api/oauth/tokens/:clientId', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  const team = activeTeamFor(req);
  if (!team) return reply.code(404).send({ error: 'team not found' });
  const revoked = store.revokeOAuthTokensForClient(String((req.params as any).clientId), team.id);
  return { ok: true, revoked };
});

/* ------------------------------ public demo API ------------------------------ */

app.get('/api/qr', async (req, reply) => {
  const query = (req.query || {}) as any;
  const text = String(query.text || '').slice(0, 2000);
  if (!text) return bad(reply, 'text is required');
  const size = Math.max(2, Math.min(12, Number(query.size) || 6));
  try {
    const svg = execFileSync('qrencode', ['-t', 'SVG', '-o', '-', '-s', String(size), '-m', '2', text], {
      timeout: 5000,
      maxBuffer: 2 * 1024 * 1024,
    });
    return reply
      .header('Content-Type', 'image/svg+xml; charset=utf-8')
      .header('Cache-Control', 'public, max-age=86400')
      .send(svg);
  } catch {
    return reply.code(503).send({ error: 'QR generation unavailable (install qrencode)' });
  }
});

app.get('/api/d/:key/calendar.ics', async (req, reply) => {
  const flow = store.findFlow((req.params as any).key);
  if (!flow || flow.status === 'archived') return reply.code(404).send({ error: 'demo not found' });
  const query = (req.query || {}) as any;
  const platform = ['meet', 'zoom', 'teams'].includes(String(query.platform)) ? String(query.platform) : 'meet';
  const joinUrl = trackedMeetingUrl(req, flow, platform);
  const parsedStart = query.start ? new Date(String(query.start)) : null;
  const start =
    parsedStart && !Number.isNaN(parsedStart.getTime())
      ? parsedStart
      : new Date(Date.now() + 5 * 60 * 1000);
  const end = new Date(start.getTime() + 30 * 60 * 1000);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Remona//Meeting Host//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${flow.id}-${platform}-${start.getTime()}@remona`,
    `DTSTAMP:${icsDate(new Date())}`,
    `DTSTART:${icsDate(start)}`,
    `DTEND:${icsDate(end)}`,
    `SUMMARY:${icsEscape(`${flow.name} — live product demo`)}`,
    `DESCRIPTION:${icsEscape(`Join the live demo: ${joinUrl}\n\nOpen the meeting host page and share the demo tab with the visitor.`)}`,
    `LOCATION:${icsEscape(joinUrl)}`,
    `URL:${joinUrl}`,
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ];
  return reply
    .header('Content-Type', 'text/calendar; charset=utf-8')
    .header('Content-Disposition', 'attachment; filename="remona-meeting.ics"')
    .send(lines.join('\r\n'));
});

function serveShowcaseFile(reply: any, name: string) {
  const safe = path.basename(name);
  if (!/^[A-Za-z0-9._-]+$/.test(safe)) return reply.code(404).send({ error: 'not found' });
  const file = path.join(config.root, 'showcase', safe);
  if (!fs.existsSync(file)) return reply.code(404).send({ error: 'not found' });
  const ext = path.extname(safe).toLowerCase();
  const type =
    ext === '.html'
      ? 'text/html; charset=utf-8'
      : ext === '.json'
        ? 'application/json; charset=utf-8'
        : ext === '.mp4'
          ? 'video/mp4'
          : ext === '.md'
            ? 'text/markdown; charset=utf-8'
            : ext === '.srt'
              ? 'text/plain; charset=utf-8'
              : ext === '.png'
                ? 'image/png'
                : ext === '.jpg' || ext === '.jpeg'
                  ? 'image/jpeg'
                  : 'application/octet-stream';
  return reply.header('Content-Type', type).send(fs.readFileSync(file));
}

app.get('/showcase', async (_req, reply) => serveShowcaseFile(reply, 'index.html'));
app.get('/showcase/:name', async (req, reply) => serveShowcaseFile(reply, String((req.params as any).name || '')));

function publicRequestLink(flow: Flow, values: Record<string, any>) {
  const raw = values?.remona_link || values?.linkCode;
  if (!raw) return undefined;
  const link = store.findShareLinkByCode(String(raw));
  if (!link || link.demoId !== flow.id) return undefined;
  if (shareLinkProblem(link, { exp: values?.exp, sig: values?.sig })) return undefined;
  return link;
}

app.get('/api/d/:key', async (req, reply) => {
  const flow = store.findFlow((req.params as any).key);
  if (!flow || flow.status === 'archived') return reply.code(404).send({ error: 'demo not found' });
  const q = (req.query || {}) as any;
  const stored = linkPersonalizationFor(flow, q);
  const fromQuery = cleanPersonalization({
    uid: q.uid,
    name: q.name,
    email: q.email,
    company: q.company,
    plan: q.plan || q.p_plan || q.pricing,
    goal: q.goal || q.brief || q.p_goal,
  });
  const personalization = cleanPersonalization({ ...(stored || {}), ...(fromQuery || {}) });
  const link = publicRequestLink(flow, q);
  const language = supportedLanguage(q.lang || q.language) || link?.language;
  return { flow: publicFlow(localizedFlow(flow, language), undefined, personalization) };
});

app.post('/api/d/:key/sessions', async (req, reply) => {
  const flow = store.findFlow((req.params as any).key);
  if (!flow || flow.status === 'archived') return reply.code(404).send({ error: 'demo not found' });
  if (flow.status !== 'active') return reply.code(409).send({ error: 'This demo is paused.' });
  if (dailyLimitReached(flow)) return reply.code(429).send({ error: 'This demo has reached its daily limit.' });
  if (store.teamUsage(flow.teamId).usage.overMinutes) {
    return reply.code(402).send({ error: 'Monthly demo minute limit reached. Upgrade the plan or wait for the next period.' });
  }
  const body = (req.body || {}) as any;
  const source = { ...(body.source || {}) } as Record<string, string>;
  const rawLinkCode = body.linkCode || source.remona_link;
  delete source.remona_link;
  const linkRecord = rawLinkCode ? store.findShareLinkByCode(String(rawLinkCode)) : undefined;
  if (linkRecord && linkRecord.demoId === flow.id) {
    const problem = shareLinkProblem(linkRecord, {
      exp: source.exp || body.exp,
      sig: source.sig || body.sig,
    });
    if (problem) return reply.code(problem.status).send({ error: problem.error });
  }
  const linkCode = linkRecord && linkRecord.demoId === flow.id ? linkRecord.code : undefined;
  const requestedPersonalization = personalizationFromParts(body.visitor, source, body.personalization || body);
  const personalization = linkRecord && linkRecord.demoId === flow.id
    ? cleanPersonalization({ ...(linkRecord.personalization || {}), ...(requestedPersonalization || {}) })
    : requestedPersonalization;
  const requestedLanguage =
    supportedLanguage(body.language) || source.lang || supportedLanguage(source.language) || linkRecord?.language || flow.language;
  const effectiveFlow = localizedFlow(flow, requestedLanguage);
  const session = store.createSession(flow.id, {
    visitor: body.visitor,
    source,
    page: body.page,
    language: effectiveFlow.language || flow.language,
    team: Boolean(body.team),
    variant: body.variant,
    linkCode,
    personalization,
  });
  return reply.code(201).send({
    session: { id: session.id, flowId: session.flowId, variant: session.variant, createdAt: session.createdAt },
    flow: publicFlow(effectiveFlow, session.variant, personalization),
    wsUrl: `/ws?session=${session.id}`,
    demoUrl: `/d/${flow.slug || flow.token}`,
  });
});

/* ------------------------------ share links ------------------------------ */

app.get('/l/:code', async (req, reply) => {
  const link = store.findShareLinkByCode((req.params as any).code);
  if (!link) return reply.code(404).send({ error: 'link not found' });
  const flow = store.getFlow(link.demoId);
  if (!flow) return reply.code(404).send({ error: 'demo not found' });
  const query = (req.query || {}) as Record<string, any>;
  const problem = shareLinkProblem(link, { exp: query.exp, sig: query.sig });
  if (problem) return reply.code(problem.status).send({ error: problem.error });
  const ua = String(req.headers['user-agent'] || '');
  if (!/bot|crawler|spider|preview|slackbot|facebookexternalhit|whatsapp|discord/i.test(ua)) {
    const key = String(query.uid || query.email || req.ip || 'anonymous');
    store.recordShareLinkClick(link.code, key);
  }
  const target = new URL(`${baseFor(req)}/d/${encodeURIComponent(flow.slug || flow.token)}`);
  target.searchParams.set('utm_source', link.name);
  target.searchParams.set('remona_link', link.code);
  if (link.language) target.searchParams.set('lang', link.language);
  for (const [k, v] of Object.entries(query)) {
    if (typeof v === 'string' && !target.searchParams.has(k)) target.searchParams.set(k, v);
  }
  if (!target.searchParams.has('page') && req.headers.referer) {
    try {
      const ref = new URL(String(req.headers.referer));
      target.searchParams.set('page', ref.origin + ref.pathname);
    } catch {
      /* ignore malformed referrer */
    }
  }
  return reply.code(302).header('Location', target.toString()).send();
});

/* ------------------------------ realtime ops ------------------------------ */

function opsOptionsFromQuery(query: any) {
  const num = (key: string, fallback: number, min: number, max: number) => {
    const value = Number(query?.[key]);
    return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
  };
  return {
    windowHours: num('windowHours', 24, 1, 720),
    baselineHours: num('baselineHours', 24, 1, 720),
    minSessions: Math.round(num('minSessions', 5, 1, 1000)),
    dropThreshold: num('dropThreshold', 0.15, 0.01, 1),
  };
}

function opsOverviewForReq(req: any) {
  const body = req.body || {};
  const query = { ...(req.query as any), ...(typeof body === 'object' ? body : {}) };
  return buildOpsOverview(teamIdFor(req), {
    ...opsOptionsFromQuery(query),
    liveLimit: Math.max(1, Math.min(100, Number(query.limit) || 50)),
  });
}

async function retryQueueVideoAction(req: any, reply: any) {
  const id = String((req.params as any).id || '');
  const job = getVideoJob(id);
  if (!job || !store.getFlow(job.flowId, teamIdFor(req))) return reply.code(404).send({ error: 'video job not found' });
  try {
    const fresh = retryVideoJob(id);
    audit(req, 'ops.video_retried', fresh.id);
    return reply.code(202).send({ job: signJob(fresh), queue: buildOpsQueue(teamIdFor(req)) });
  } catch (err) {
    return reply.code((err as any)?.statusCode || 400).send({ error: (err as Error).message });
  }
}

async function retryQueueEmailAction(req: any, reply: any) {
  const kind = String((req.params as any).kind || '');
  if (kind !== 'recap' && kind !== 'followUp') return bad(reply, 'kind must be recap or followUp');
  audit(req, 'ops.email_retried', `${String((req.params as any).id || '')}:${kind}`);
  return sendSessionDraft(req, reply, kind);
}

async function retryQueueCrmAction(req: any, reply: any) {
  const owned = teamSession(req, String((req.params as any).id || ''));
  if (!owned) return reply.code(404).send({ error: 'session not found' });
  const updated = store.generateSessionOutreach(owned.session.id) || owned.session;
  const flow = owned.flow;
  const deliveries = await syncLead(updated, flow, `${baseFor(req)}/d/${flow.slug || flow.token}`);
  audit(req, 'ops.crm_retried', `${flow.name} · ${deliveries.map((d) => `${d.provider}:${d.ok ? 'ok' : 'failed'}`).join(', ') || 'no providers configured'}`);
  return {
    ok: deliveries.length > 0 && deliveries.every((delivery) => delivery.ok),
    crm: deliveries,
    session: store.getSession(owned.session.id),
    queue: buildOpsQueue(teamIdFor(req)),
  };
}

app.get('/api/ops/overview', async (req) => opsOverviewForReq(req));
app.get('/api/ops/live', async (req) => buildLiveSessions(teamIdFor(req), { limit: Number((req.query as any)?.limit) || 50 }));
app.get('/api/ops/alerts', async (req) => buildConversionAlerts(teamIdFor(req), opsOptionsFromQuery(req.query)));
app.get('/api/ops/queue', async (req) => buildOpsQueue(teamIdFor(req)));

app.post('/api/ops/queue/video/:id/retry', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  return retryQueueVideoAction(req, reply);
});
app.post('/api/ops/queue/email/:id/:kind/retry', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  return retryQueueEmailAction(req, reply);
});
app.post('/api/ops/queue/crm/:id/retry', async (req, reply) => {
  if (!requireStaff(req, reply)) return;
  return retryQueueCrmAction(req, reply);
});

/* ------------------------------ help center docs ------------------------------ */

function helpDocPayload(req: any, doc: import('./types.js').HelpDoc) {
  const base = baseFor(req);
  return {
    ...doc,
    typeLabel: helpDocKindLabel(doc.kind),
    publicUrl: `${base}/help/${encodeURIComponent(doc.slug)}`,
    embedUrl: `${base}/help/${encodeURIComponent(doc.slug)}?embed=1`,
    embedSnippet: helpDocEmbedSnippet(base, doc.slug, doc.title),
  };
}

function helpDocsPayload(req: any, flow: Flow) {
  return {
    demo: flow.slug || flow.token || flow.id,
    flowId: flow.id,
    docs: store.listHelpDocs(flow.id, teamIdFor(req)).map((doc) => helpDocPayload(req, doc)),
  };
}

function generateHelpDocForFlow(req: any, flow: Flow, body: any) {
  const kind = normalizeHelpDocKind(body?.kind);
  const useTranscripts = body?.useTranscripts !== false;
  const sessions = useTranscripts
    ? store
        .allSessions(teamIdFor(req))
        .filter((session) => session.flowId === flow.id && !session.team)
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
        .slice(0, 200)
    : [];
  const generated = generateHelpDocContent(flow, {
    kind,
    ...(typeof body?.title === 'string' && body.title.trim() ? { title: body.title.trim().slice(0, 200) } : {}),
    useTranscripts,
    sessions,
  });
  const publish = body?.publish === true;
  const doc = store.createHelpDoc({
    flowId: flow.id,
    teamId: flow.teamId,
    title: generated.title,
    kind: generated.kind,
    summary: generated.summary,
    sections: generated.sections,
    steps: generated.steps,
    faq: generated.faq,
    ...(generated.language ? { language: generated.language } : {}),
    status: publish ? 'published' : 'draft',
    ...(publish ? { publishedAt: new Date().toISOString() } : {}),
    generatedFrom: generated.generatedFrom,
  });
  return doc;
}

app.get('/api/flows/:id/help-docs', async (req, reply) => {
  const flow = teamFlow(req, String((req.params as any).id));
  if (!flow) return reply.code(404).send({ error: 'flow not found' });
  return helpDocsPayload(req, flow);
});

app.post('/api/flows/:id/help-docs/generate', async (req, reply) => {
  const flow = teamFlow(req, String((req.params as any).id));
  if (!flow) return reply.code(404).send({ error: 'flow not found' });
  const doc = generateHelpDocForFlow(req, flow, (req.body || {}) as any);
  audit(req, 'help_doc.generated', `${flow.name}: ${doc.title} (${doc.kind}, ${doc.faq.length} FAQ)`);
  return reply.code(201).send({ doc: helpDocPayload(req, doc), docs: helpDocsPayload(req, flow).docs });
});

app.get('/api/help-docs/:id', async (req, reply) => {
  const doc = store.getHelpDoc(String((req.params as any).id || ''), teamIdFor(req));
  if (!doc) return reply.code(404).send({ error: 'help doc not found' });
  return { doc: helpDocPayload(req, doc) };
});

app.patch('/api/help-docs/:id', async (req, reply) => {
  const doc = store.getHelpDoc(String((req.params as any).id || ''), teamIdFor(req));
  if (!doc) return reply.code(404).send({ error: 'help doc not found' });
  const body = (req.body || {}) as any;
  const patch: Record<string, any> = {};
  if (body.title !== undefined) {
    const title = String(body.title || '').trim().slice(0, 200);
    if (!title) return bad(reply, 'title is required');
    patch.title = title;
  }
  if (body.kind !== undefined) patch.kind = normalizeHelpDocKind(body.kind);
  if (body.summary !== undefined) patch.summary = String(body.summary || '').slice(0, 1200);
  if (body.sections !== undefined) {
    if (!Array.isArray(body.sections)) return bad(reply, 'sections must be a list');
    patch.sections = body.sections;
  }
  if (body.steps !== undefined) {
    if (!Array.isArray(body.steps)) return bad(reply, 'steps must be a list');
    patch.steps = body.steps;
  }
  if (body.faq !== undefined) {
    if (!Array.isArray(body.faq)) return bad(reply, 'faq must be a list');
    patch.faq = body.faq;
  }
  if (body.language !== undefined) patch.language = String(body.language || '').slice(0, 20);
  const updated = store.updateHelpDoc(doc.id, patch, teamIdFor(req));
  if (!updated) return reply.code(404).send({ error: 'help doc not found' });
  audit(req, 'help_doc.updated', updated.title);
  return { doc: helpDocPayload(req, updated) };
});

app.delete('/api/help-docs/:id', async (req, reply) => {
  const doc = store.getHelpDoc(String((req.params as any).id || ''), teamIdFor(req));
  if (!doc) return reply.code(404).send({ error: 'help doc not found' });
  const ok = store.deleteHelpDoc(doc.id, teamIdFor(req));
  if (ok) audit(req, 'help_doc.deleted', doc.title);
  return ok ? { ok: true } : reply.code(404).send({ error: 'help doc not found' });
});

app.post('/api/help-docs/:id/publish', async (req, reply) => {
  const doc = store.getHelpDoc(String((req.params as any).id || ''), teamIdFor(req));
  if (!doc) return reply.code(404).send({ error: 'help doc not found' });
  const updated = store.updateHelpDoc(
    doc.id,
    { status: 'published', publishedAt: doc.publishedAt || new Date().toISOString() },
    teamIdFor(req)
  );
  if (!updated) return reply.code(404).send({ error: 'help doc not found' });
  audit(req, 'help_doc.published', updated.title);
  return { doc: helpDocPayload(req, updated) };
});

app.post('/api/help-docs/:id/unpublish', async (req, reply) => {
  const doc = store.getHelpDoc(String((req.params as any).id || ''), teamIdFor(req));
  if (!doc) return reply.code(404).send({ error: 'help doc not found' });
  const updated = store.updateHelpDoc(doc.id, { status: 'draft' }, teamIdFor(req));
  if (!updated) return reply.code(404).send({ error: 'help doc not found' });
  audit(req, 'help_doc.unpublished', updated.title);
  return { doc: helpDocPayload(req, updated) };
});

app.get('/api/public/help/:slug', async (req, reply) => {
  const doc = store.getHelpDocBySlug(String((req.params as any).slug || ''));
  if (!doc || doc.status !== 'published') return reply.code(404).send({ error: 'help doc not found' });
  const viewed = store.incrementHelpDocViews(doc.id) || doc;
  const flow = store.getFlow(doc.flowId);
  return {
    doc: publicHelpDoc(viewed),
    demo:
      flow && flow.status === 'active'
        ? { slug: flow.slug || flow.token, name: flow.name, product: flow.product || flow.name, url: `/d/${encodeURIComponent(flow.slug || flow.token)}` }
        : null,
  };
});

/* ------------------------------ API v1 ------------------------------ */

app.get('/api/v1/me', async (req, reply) => {
  if (!authorized(req, reply)) return;
  return {
    name: 'Remona',
    limits: {
      screens_per_demo: 60,
      knowledge_chars: 60_000,
      pages_per_request: 8,
      links_per_demo: 30,
      max_minutes_min: 1,
      max_minutes_max: 20,
      default_max_minutes: 8,
      max_sessions_per_day_max: 500,
      default_max_sessions_per_day: 100,
      image_bytes: 1_572_864,
    },
  };
});

app.get('/api/v1/demos', async (req, reply) => {
  if (!authorized(req, reply)) return;
  const includeArchived = (req.query as any)?.archived === '1' || (req.query as any)?.archived === 'true';
  const flows = store.listFlows(includeArchived, teamIdFor(req));
  return { demos: flows.map((f) => flowSummary(req, f)) };
});

app.post('/api/v1/demos', async (req, reply) => {
  if (!authorized(req, reply, 'write')) return;
  try {
    const flow = await createFlowFromBody(req.body || {}, teamIdFor(req));
    return reply.code(201).send({ demo: flowFull(req, flow, false) });
  } catch (err) {
    return reply.code(400).send({ error: (err as Error).message });
  }
});

app.get('/api/v1/demos/:demo', async (req, reply) => {
  if (!authorized(req, reply)) return;
  const flow = store.findFlow((req.params as any).demo, teamIdFor(req));
  if (!flow) return reply.code(404).send({ error: 'No demo with that id in your account.' });
  const withKnowledge = (req.query as any)?.knowledge === '1' || (req.query as any)?.knowledge === 'true';
  return { demo: flowFull(req, flow, withKnowledge) };
});

app.patch('/api/v1/demos/:demo', async (req, reply) => {
  if (!authorized(req, reply, 'write')) return;
  const flow = store.findFlow((req.params as any).demo, teamIdFor(req));
  if (!flow) return reply.code(404).send({ error: 'No demo with that id in your account.' });
  try {
    const updated = await updateFlowFromBody(flow, req.body || {}, teamIdFor(req));
    return { demo: flowFull(req, updated, false) };
  } catch (err) {
    return reply.code(400).send({ error: (err as Error).message });
  }
});

async function syncKnowledgeConnectorForFlow(flow: Flow, body: any, teamId?: string) {
  const result = await syncKnowledgeConnector(body || {});
  const base = body?.replace ? '' : flow.knowledge;
  const knowledge = `${base}${base && result.text ? '\n\n' : ''}${result.text}`.trim();
  if (knowledge.length > 60_000) throw Object.assign(new Error('knowledge must be 60,000 characters or fewer'), { statusCode: 400 });
  const sync = {
    provider: result.provider,
    source: result.source,
    at: new Date().toISOString(),
    pages: result.pages,
    chars: result.chars,
    ...(result.warnings.length ? { warnings: result.warnings } : {}),
    ...(result.truncated ? { truncated: true } : {}),
  };
  const updated = store.updateFlow(flow.id, { knowledge, knowledgeSyncs: [...(flow.knowledgeSyncs || []), sync].slice(-20) }, teamId);
  return {
    connector: result,
    sync,
    knowledge: updated?.knowledge || knowledge,
    knowledge_length: knowledge.length,
  };
}

app.post('/api/flows/:id/knowledge/connectors', async (req, reply) => {
  const flow = teamFlow(req, String((req.params as any).id));
  if (!flow) return reply.code(404).send({ error: 'flow not found' });
  try {
    const result = await syncKnowledgeConnectorForFlow(flow, req.body || {}, teamIdFor(req));
    audit(req, 'flow.knowledge_synced', `${result.connector.provider}: ${result.connector.source}`);
    return result;
  } catch (err) {
    return reply.code((err as any).statusCode || 400).send({ error: (err as Error).message });
  }
});

app.post('/api/v1/demos/:demo/knowledge/connectors', async (req, reply) => {
  if (!authorized(req, reply, 'write')) return;
  const flow = store.findFlow((req.params as any).demo, teamIdFor(req));
  if (!flow) return reply.code(404).send({ error: 'No demo with that id in your account.' });
  try {
    const result = await syncKnowledgeConnectorForFlow(flow, req.body || {}, teamIdFor(req));
    return { demo: flowFull(req, store.getFlow(flow.id, teamIdFor(req)) || flow, false), ...result };
  } catch (err) {
    return reply.code((err as any).statusCode || 400).send({ error: (err as Error).message });
  }
});

app.post('/api/v1/demos/:demo/knowledge', async (req, reply) => {
  if (!authorized(req, reply, 'write')) return;
  const flow = store.findFlow((req.params as any).demo, teamIdFor(req));
  if (!flow) return reply.code(404).send({ error: 'No demo with that id in your account.' });
  const body = (req.body || {}) as any;
  let knowledge = body.replace ? '' : flow.knowledge;
  let urls = body.replace ? [] : [...flow.knowledgeUrls];
  if (body.text !== undefined) {
    const text = String(body.text).trim();
    knowledge = `${knowledge}${knowledge && text ? '\n\n' : ''}${text}`;
  }
  const readErrors: string[] = [];
  if (Array.isArray(body.urls) && body.urls.length) {
    try {
      const res = await readKnowledgeUrls(body.urls);
      readErrors.push(...res.errors);
      if (res.text) knowledge = `${knowledge}${knowledge ? '\n\n' : ''}${res.text}`;
      urls = [...new Set([...urls, ...res.urls])];
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }
  }
  if (knowledge.length > 60_000) {
    return reply.code(400).send({ error: 'knowledge must be 60,000 characters or fewer' });
  }
  const updated = store.updateFlow(flow.id, { knowledge, knowledgeUrls: urls }, teamIdFor(req));
  return {
    demo: updated ? flowFull(req, updated, false) : null,
    knowledge_length: knowledge.length,
    errors: readErrors,
  };
});

async function sendMediaFile(
  reply: any,
  localPath: string,
  key: string,
  contentType: string,
  cacheControl?: string
) {
  if (!fs.existsSync(localPath) && objectStorageConfigured()) {
    const obj = await getObject(key);
    if (obj.ok && obj.body) {
      const res = reply.header('Content-Type', obj.contentType || contentType);
      if (cacheControl) res.header('Cache-Control', cacheControl);
      return res.send(obj.body);
    }
  }
  if (!fs.existsSync(localPath)) return reply.code(404).send({ error: 'not found' });
  const res = reply.header('Content-Type', contentType);
  if (cacheControl) res.header('Cache-Control', cacheControl);
  return res.send(fs.readFileSync(localPath));
}

app.get('/captions/:name', async (req, reply) => {
  const name = String((req.params as any).name || '');
  if (!/^[a-zA-Z0-9_.-]+\.srt$/.test(name)) return reply.code(404).send({ error: 'not found' });
  const file = path.join(config.dataDir, 'captions', path.basename(name));
  return sendMediaFile(reply, file, `captions/${path.basename(name)}`, 'text/plain; charset=utf-8', 'public, max-age=3600');
});

app.post('/api/v1/images', async (req, reply) => {
  if (!authorized(req, reply, 'write')) return;
  const buf = req.body as Buffer;
  if (!Buffer.isBuffer(buf) || !buf.length) return reply.code(400).send({ error: 'image body is required' });
  if (buf.length > 1_572_864) return reply.code(400).send({ error: 'image must be 1.5 MB or smaller' });
  const type = String(req.headers['content-type'] || '').toLowerCase();
  const ext = type.includes('png') ? 'png' : type.includes('webp') ? 'webp' : type.includes('jpeg') || type.includes('jpg') ? 'jpg' : '';
  if (!ext) return reply.code(400).send({ error: 'image must be PNG, JPEG or WebP' });
  const dir = path.join(config.dataDir, 'images');
  fs.mkdirSync(dir, { recursive: true });
  const name = `${randomBytes(10).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(dir, name), buf);
  await mirrorFileToS3(`images/${name}`, path.join(dir, name), type);
  return reply.code(201).send({ url: `${baseFor(req)}/images/${name}` });
});

app.get('/videos/:name', async (req, reply) => {
  const name = String((req.params as any).name || '');
  if (!/^[a-zA-Z0-9_.-]+\.(mp4|srt|json)$/.test(name)) return reply.code(404).send({ error: 'not found' });
  const q = (req.query || {}) as any;
  if (!verifyMediaRequest(`/videos/${name}`, q.exp, q.sig)) {
    return reply.code(403).send({ error: 'Signed media URL is required or has expired.' });
  }
  const file = path.join(config.dataDir, 'videos', name);
  const ext = path.extname(name).toLowerCase();
  const type = ext === '.mp4' ? 'video/mp4' : ext === '.srt' ? 'text/plain; charset=utf-8' : 'application/json';
  return sendMediaFile(reply, file, `videos/${name}`, type, 'private, max-age=3600');
});

app.get('/recordings/:name', async (req, reply) => {
  const name = String((req.params as any).name || '');
  if (!/^[a-zA-Z0-9_-]+\.mp4$/.test(name)) return reply.code(404).send({ error: 'not found' });
  const q = (req.query || {}) as any;
  if (!verifyMediaRequest(`/recordings/${name}`, q.exp, q.sig)) {
    return reply.code(403).send({ error: 'Signed media URL is required or has expired.' });
  }
  const file = path.join(config.dataDir, 'recordings', name);
  return sendMediaFile(reply, file, `recordings/${name}`, 'video/mp4', 'private, max-age=3600');
});

app.get('/images/:name', async (req, reply) => {
  const name = (req.params as any).name as string;
  if (!/^[a-z0-9_-]+\.(png|jpg|jpeg|webp)$/i.test(name)) return reply.code(404).send({ error: 'not found' });
  const file = path.join(config.dataDir, 'images', name);
  const ext = path.extname(name).toLowerCase();
  const type = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
  return sendMediaFile(reply, file, `images/${name}`, type);
});

app.post('/api/v1/demos/:demo/screens/import', async (req, reply) => {
  if (!authorized(req, reply, 'write')) return;
  const flow = store.findFlow((req.params as any).demo, teamIdFor(req));
  if (!flow) return reply.code(404).send({ error: 'No demo with that id in your account.' });
  const body = (req.body || {}) as any;
  const rawImage = String(body.image || body.dataUrl || body.imageBase64 || '');
  const match = rawImage.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) return bad(reply, 'image must be a data URL (data:image/jpeg;base64,...)');
  const mime = match[1] === 'image/jpg' ? 'image/jpeg' : match[1];
  const buf = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  if (buf.length < 200) return bad(reply, 'image is too small');
  if (buf.length > 6 * 1024 * 1024) return bad(reply, 'image is too large (max 6 MB)');
  const ext = mime === 'image/png' ? '.png' : mime === 'image/webp' ? '.webp' : '.jpg';
  const imagesDir = path.join(config.dataDir, 'images');
  fs.mkdirSync(imagesDir, { recursive: true });
  const file = `ext-${randomBytes(6).toString('hex')}${ext}`;
  fs.writeFileSync(path.join(imagesDir, file), buf);
  await mirrorFileToS3(`images/${file}`, path.join(imagesDir, file), mime);
  const hotspotsInput = Array.isArray(body.hotspots) ? body.hotspots.slice(0, 40) : [];
  const clamp01 = (v: unknown, fallback = 0) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(0, Math.min(1, Math.round(n * 1000) / 1000));
  };
  const existingIds = new Set((flow.screens || []).map((s) => s.id).filter(Boolean));
  let next = (flow.screens || []).length + 1;
  while (existingIds.has(`screen-${next}`)) next++;
  const screenId = body.id && !existingIds.has(String(body.id)) ? String(body.id).slice(0, 60) : `screen-${next}`;
  const hotspots = hotspotsInput.map((h: any, i: number) => {
    const x = clamp01(h?.x);
    const y = clamp01(h?.y);
    const w = Math.max(0.005, Math.min(1 - x, clamp01(h?.w, 0.05)));
    const hh = Math.max(0.005, Math.min(1 - y, clamp01(h?.h, 0.05)));
    const target = h?.target && existingIds.has(String(h.target)) ? String(h.target) : undefined;
    const targets = Array.isArray(h?.targets)
      ? h.targets.map((t: any) => String(t)).filter((t: string) => existingIds.has(t)).slice(0, 12)
      : [];
    return {
      id: String(h?.id || `h${i + 1}`).slice(0, 30),
      label: String(h?.label || '').replace(/\s+/g, ' ').trim().slice(0, 80) || `Hotspot ${i + 1}`,
      x,
      y,
      w,
      h: hh,
      ...(target ? { target } : {}),
      ...(targets.length ? { targets } : {}),
      ...(h?.tag ? { tag: String(h.tag).slice(0, 20) } : {}),
    };
  });
  const title = String(body.title || '').replace(/\s+/g, ' ').trim().slice(0, 100) || `Screen ${next}`;
  const caption = String(body.caption || '').replace(/\s+/g, ' ').trim().slice(0, 600);
  const text = String(body.text || '').replace(/\s+/g, ' ').trim().slice(0, 4000);
  const url = String(body.url || '').trim().slice(0, 1000);
  const screen = {
    id: screenId,
    title,
    image: `/images/${file}`,
    caption,
    text,
    ...(url ? { url } : {}),
    hotspots,
  };
  const patch: Record<string, unknown> = { screens: [...(flow.screens || []), screen], mode: 'mapped' as const };
  if (body.setSteps) {
    patch.steps = mappedSteps([screen], flow.name, /^sr\b/i.test(flow.language || '') || /[čćžšđ]/i.test(title));
  }
  const updated = await updateFlowFromBody(flow, patch, teamIdFor(req));
  store.addAudit(flow.teamId, undefined, 'screen.imported', `${flow.name}: ${title}`);
  return reply.code(201).send({
    ok: true,
    screen,
    demo: { id: updated.id, slug: updated.slug || null, token: updated.token, name: updated.name, screens_count: updated.screens.length },
  });
});

app.get('/api/v1/demos/:demo/map', async (req, reply) => {
  if (!authorized(req, reply)) return;
  const flow = store.findFlow((req.params as any).demo, teamIdFor(req));
  if (!flow) return reply.code(404).send({ error: 'No demo with that id in your account.' });
  const full = (req.query as any)?.full === '1' || (req.query as any)?.full === 'true';
  const base = {
    demo: flow.slug || flow.token,
    mode: flow.mode,
    url: flow.sandbox?.url || flow.targetUrl,
    places: flow.sandbox?.places || [],
    starters: flow.sandbox?.starters || [],
    greeting: flow.sandbox?.greeting || flow.opening || '',
  };
  if (full) return { ...base, sandbox: flow.sandbox, target_url: flow.targetUrl };
  return base;
});

app.get('/api/v1/sessions/export', async (req, reply) => {
  if (!authorized(req, reply)) return;
  return sendSessionExport(req, reply, req.query as any);
});

app.get('/api/v1/sessions', async (req, reply) => {
  if (!authorized(req, reply)) return;
  try {
    const sessions = querySessions(req.query, teamIdFor(req));
    return { sessions: sessions.map(sessionSummary) };
  } catch (err) {
    return reply.code((err as any).statusCode || 400).send({ error: (err as Error).message });
  }
});

app.get('/api/v1/sessions/:id', async (req, reply) => {
  if (!authorized(req, reply)) return;
  const session = store.getSession(String((req.params as any).id), teamIdFor(req));
  if (!session) return reply.code(404).send({ error: 'No session with that id in your account.' });
  return { session: sessionFull(session) };
});

app.get('/api/v1/insights', async (req, reply) => {
  if (!authorized(req, reply)) return;
  try {
    return buildInsights(req.query, teamIdFor(req));
  } catch (err) {
    return reply.code((err as any).statusCode || 400).send({ error: (err as Error).message });
  }
});

app.get('/api/analytics/funnels', async (req, reply) => {
  try {
    return funnelsForReq(teamIdFor(req), req.query as any);
  } catch (err) {
    return reply.code((err as any).statusCode || 400).send({ error: (err as Error).message });
  }
});

app.get('/api/v1/analytics/funnels', async (req, reply) => {
  if (!authorized(req, reply)) return;
  try {
    return funnelsForReq(teamIdFor(req), req.query as any);
  } catch (err) {
    return reply.code((err as any).statusCode || 400).send({ error: (err as Error).message });
  }
});


app.get('/api/v1/ops/overview', async (req, reply) => {
  if (!authorized(req, reply)) return;
  return opsOverviewForReq(req);
});

app.get('/api/v1/ops/live', async (req, reply) => {
  if (!authorized(req, reply)) return;
  return buildLiveSessions(teamIdFor(req), { limit: Number((req.query as any)?.limit) || 50 });
});

app.get('/api/v1/ops/alerts', async (req, reply) => {
  if (!authorized(req, reply)) return;
  return buildConversionAlerts(teamIdFor(req), opsOptionsFromQuery(req.query));
});

app.get('/api/v1/ops/queue', async (req, reply) => {
  if (!authorized(req, reply)) return;
  return buildOpsQueue(teamIdFor(req));
});

app.post('/api/v1/ops/queue/video/:id/retry', async (req, reply) => {
  if (!authorized(req, reply, 'write')) return;
  return retryQueueVideoAction(req, reply);
});

app.post('/api/v1/ops/queue/email/:id/:kind/retry', async (req, reply) => {
  if (!authorized(req, reply, 'write')) return;
  return retryQueueEmailAction(req, reply);
});

app.post('/api/v1/ops/queue/crm/:id/retry', async (req, reply) => {
  if (!authorized(req, reply, 'write')) return;
  return retryQueueCrmAction(req, reply);
});

app.get('/api/v1/deals', async (req, reply) => {
  if (!authorized(req, reply)) return;
  const q = (req.query || {}) as any;
  return {
    deals: store.listDeals(teamIdFor(req), {
      ...(q.demo ? { demoId: store.findFlow(String(q.demo), teamIdFor(req))?.id } : {}),
      ...(q.session ? { sessionId: String(q.session) } : {}),
      ...(q.email ? { email: String(q.email) } : {}),
    }),
  };
});

app.post('/api/v1/deals', async (req, reply) => {
  if (!authorized(req, reply, 'write')) return;
  try {
    const deal = store.createDeal(dealInputFromBody(req.body || {}, teamIdFor(req)));
    audit(req, 'deal.created', `${deal.email || deal.company || 'deal'} · ${deal.currency} ${deal.amount}`);
    return reply.code(201).send({ deal });
  } catch (err) {
    return reply.code((err as any).statusCode || 400).send({ error: (err as Error).message });
  }
});

app.patch('/api/v1/deals/:id', async (req, reply) => {
  if (!authorized(req, reply, 'write')) return;
  const body = (req.body || {}) as any;
  const deal = store.updateDeal(String((req.params as any).id), {
    ...(body.amount !== undefined ? { amount: Number(body.amount) } : {}),
    ...(body.currency !== undefined ? { currency: String(body.currency) } : {}),
    ...(body.stage !== undefined ? { stage: dealStage(body.stage) } : {}),
    ...(body.note !== undefined ? { note: String(body.note) } : {}),
    ...(body.email !== undefined ? { email: String(body.email) } : {}),
    ...(body.name !== undefined ? { name: String(body.name) } : {}),
    ...(body.company !== undefined ? { company: String(body.company) } : {}),
  }, teamIdFor(req));
  if (!deal) return reply.code(404).send({ error: 'deal not found' });
  return { deal };
});

app.delete('/api/v1/deals/:id', async (req, reply) => {
  if (!authorized(req, reply, 'write')) return;
  const ok = store.deleteDeal(String((req.params as any).id), teamIdFor(req));
  return ok ? { ok: true } : reply.code(404).send({ error: 'deal not found' });
});

app.get('/api/v1/attribution', async (req, reply) => {
  if (!authorized(req, reply)) return;
  return attributionForReq(req, teamIdFor(req), req.query);
});

app.get('/api/v1/findings', async (req, reply) => {
  if (!authorized(req, reply)) return;
  const q = req.query as any;
  const demoKey = q?.demo ? String(q.demo) : '';
  const demo = demoKey ? store.findFlow(demoKey, teamIdFor(req)) : undefined;
  if (demoKey && !demo) return reply.code(404).send({ error: 'No demo with that id in your account.' });
  return {
    findings: store.listFindings({
      teamId: teamIdFor(req),
      demoId: demo?.id,
      includeHandled: q?.handled === '1' || q?.handled === 'true',
    }),
  };
});

app.patch('/api/v1/findings/:id', async (req, reply) => {
  if (!authorized(req, reply, 'write')) return;
  const body = (req.body || {}) as any;
  const f = store.updateFinding((req.params as any).id, {
    handled: body.handled !== undefined ? Boolean(body.handled) : undefined,
    merge_into: body.merge_into ? String(body.merge_into) : undefined,
  }, teamIdFor(req));
  if (!f) return reply.code(404).send({ error: 'No finding with that id in your account.' });
  return { finding: f };
});

app.get('/api/v1/demos/:demo/links', async (req, reply) => {
  if (!authorized(req, reply)) return;
  const flow = store.findFlow((req.params as any).demo, teamIdFor(req));
  if (!flow) return reply.code(404).send({ error: 'No demo with that id in your account.' });
  return { links: store.listShareLinks(flow.id, teamIdFor(req)).map((l) => linkView(req, flow, l)) };
});

app.post('/api/v1/demos/:demo/links', async (req, reply) => {
  if (!authorized(req, reply, 'write')) return;
  const flow = store.findFlow((req.params as any).demo, teamIdFor(req));
  if (!flow) return reply.code(404).send({ error: 'No demo with that id in your account.' });
  const name = String(((req.body || {}) as any).name || 'Shared link');
  const link = store.createShareLink(flow.id, name, teamIdFor(req));
  return reply.code(201).send({ link: { ...link, url: `${baseFor(req)}/l/${link.code}` } });
});

/* ------------------------------ MCP ------------------------------ */

const MCP_UI_MIME = 'text/html;profile=mcp-app';
const MCP_UI_RESOURCE_URI = 'ui://remona/demo-app';

const MCP_AGENT_TOOLS = [
  {
    name: 'start_demo_conversation',
    description:
      'Start a text-only demo conversation from an AI assistant. Returns a conversation id, the opening line, script overview, suggested replies, demo URL and embed snippet. Then use send_demo_message with the conversation id.',
    inputSchema: {
      type: 'object',
      properties: {
        demo: { type: 'string' },
        visitor: {
          type: 'object',
          properties: { id: { type: 'string' }, email: { type: 'string' }, name: { type: 'string' }, company: { type: 'string' } },
          additionalProperties: true,
        },
        source: { type: 'object', additionalProperties: { type: 'string' } },
        page: { type: 'string' },
        language: { type: 'string' },
        branch: { type: 'string' },
        team: { type: 'boolean' },
        name: { type: 'string' },
        email: { type: 'string' },
        company: { type: 'string' },
        plan: { type: 'string' },
        goal: { type: 'string' },
      },
      required: ['demo'],
      additionalProperties: false,
    },
  },
  {
    name: 'send_demo_message',
    description:
      "Send the visitor's next message in an MCP demo conversation and get Remona's reply, action, screen, progress and updated transcript. Optionally identify the lead with email/name/company.",
    inputSchema: {
      type: 'object',
      properties: {
        conversation: { type: 'string' },
        message: { type: 'string' },
        visitor: {
          type: 'object',
          properties: { id: { type: 'string' }, email: { type: 'string' }, name: { type: 'string' }, company: { type: 'string' } },
          additionalProperties: true,
        },
        email: { type: 'string' },
        name: { type: 'string' },
        company: { type: 'string' },
        note: { type: 'string' },
      },
      required: ['conversation', 'message'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_demo_conversation',
    description: 'Read the state, transcript, progress, current screen and embed URL of an MCP demo conversation.',
    inputSchema: { type: 'object', properties: { conversation: { type: 'string' } }, required: ['conversation'], additionalProperties: false },
  },
  {
    name: 'end_demo_conversation',
    description:
      'Finish an MCP demo conversation, save its summary, recap and follow-up, and return the final transcript. Accepts an optional rating from 1 to 5.',
    inputSchema: {
      type: 'object',
      properties: { conversation: { type: 'string' }, rating: { type: 'number' }, completed: { type: 'boolean' } },
      required: ['conversation'],
      additionalProperties: false,
    },
  },
  {
    name: 'embed_demo',
    description:
      'Get the hosted demo URL, script and iframe embed snippets, Share Kit channels and the MCP App resource for embedding this demo as an interactive app.',
    inputSchema: { type: 'object', properties: { demo: { type: 'string' } }, required: ['demo'], additionalProperties: false },
    _meta: { ui: { resourceUri: MCP_UI_RESOURCE_URI } },
  },
];

const MCP_TOOLS = [
  { name: 'whoami', description: 'Who the API key belongs to and the account limits.', inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
  {
    name: 'list_demos',
    description: 'List demos with links, status, screens and recent sessions.',
    inputSchema: { type: 'object', properties: { archived: { type: 'boolean' } }, additionalProperties: false },
  },
  {
    name: 'get_demo',
    description: 'Read one demo. Add knowledge=true to read what the agent knows.',
    inputSchema: { type: 'object', properties: { demo: { type: 'string' }, knowledge: { type: 'boolean' } }, required: ['demo'], additionalProperties: false },
  },
  {
    name: 'create_demo',
    description: 'Create a demo. Fields match the API reference.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: true },
  },
  {
    name: 'update_demo',
    description: 'Change any field of a demo; send only what changes.',
    inputSchema: { type: 'object', properties: { demo: { type: 'string' } }, required: ['demo'], additionalProperties: true },
  },
  {
    name: 'add_knowledge',
    description: 'Add text and/or public pages to what the agent knows.',
    inputSchema: {
      type: 'object',
      properties: { demo: { type: 'string' }, text: { type: 'string' }, urls: { type: 'array', items: { type: 'string' } }, replace: { type: 'boolean' } },
      required: ['demo'],
      additionalProperties: false,
    },
  },
  {
    name: 'sync_knowledge_connector',
    description: 'Import approved knowledge from GitHub, Notion, Zendesk, Confluence or GitBook.',
    inputSchema: {
      type: 'object',
      properties: {
        demo: { type: 'string' },
        provider: { type: 'string', enum: ['github', 'notion', 'zendesk', 'confluence', 'gitbook'] },
        replace: { type: 'boolean' },
        maxPages: { type: 'number' },
        owner: { type: 'string' },
        repo: { type: 'string' },
        path: { type: 'string' },
        ref: { type: 'string' },
        token: { type: 'string' },
        pageIds: {},
        baseUrl: { type: 'string' },
        subdomain: { type: 'string' },
        spaceKey: { type: 'string' },
        email: { type: 'string' },
        locale: { type: 'string' },
        sitemapPath: { type: 'string' },
      },
      required: ['demo', 'provider'],
      additionalProperties: true,
    },
  },
  {
    name: 'add_image',
    description: 'Store an image for a screen (base64, PNG/JPEG/WebP, max 1.5 MB).',
    inputSchema: {
      type: 'object',
      properties: { data: { type: 'string' }, content_type: { type: 'string' } },
      required: ['data'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_live_map',
    description: 'Where a live demo opens and what the agent may do there.',
    inputSchema: { type: 'object', properties: { demo: { type: 'string' }, full: { type: 'boolean' } }, required: ['demo'], additionalProperties: false },
  },
  {
    name: 'list_sessions',
    description: 'Sessions, newest first, with visitor, source and one-line summary.',
    inputSchema: {
      type: 'object',
      properties: {
        demo: { type: 'string' },
        limit: { type: 'number' },
        since: { type: 'string' },
        before: { type: 'string' },
        visitor: { type: 'string' },
        source: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_session',
    description: 'One session in full, with the conversation word for word.',
    inputSchema: { type: 'object', properties: { session: { type: 'string' } }, required: ['session'], additionalProperties: false },
  },
  {
    name: 'get_insights',
    description: 'Totals over a period: sessions, minutes, average length, emails, qualifying.',
    inputSchema: { type: 'object', properties: { demo: { type: 'string' }, days: { type: 'number' } }, additionalProperties: false },
  },
  {
    name: 'list_deals',
    description: 'List attributed deals, optionally filtered by demo, session or email.',
    inputSchema: {
      type: 'object',
      properties: { demo: { type: 'string' }, session: { type: 'string' }, email: { type: 'string' } },
      additionalProperties: false,
    },
  },
  {
    name: 'create_deal',
    description: 'Record a deal attributed to a demo session or visitor (amount, currency, stage, note).',
    inputSchema: {
      type: 'object',
      properties: {
        sessionId: { type: 'string' },
        demoId: { type: 'string' },
        email: { type: 'string' },
        name: { type: 'string' },
        company: { type: 'string' },
        amount: { type: 'number' },
        currency: { type: 'string' },
        stage: { type: 'string', enum: ['open', 'won', 'lost'] },
        source: { type: 'string' },
        page: { type: 'string' },
        linkCode: { type: 'string' },
        note: { type: 'string' },
      },
      required: ['amount'],
      additionalProperties: false,
    },
  },
  {
    name: 'update_deal',
    description: 'Change a deal stage, amount or contact details.',
    inputSchema: {
      type: 'object',
      properties: {
        deal: { type: 'string' },
        amount: { type: 'number' },
        currency: { type: 'string' },
        stage: { type: 'string', enum: ['open', 'won', 'lost'] },
        note: { type: 'string' },
        email: { type: 'string' },
        name: { type: 'string' },
        company: { type: 'string' },
      },
      required: ['deal'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_attribution',
    description: 'Revenue attribution to demos, sources, pages and named links.',
    inputSchema: { type: 'object', properties: { days: { type: 'number' } }, additionalProperties: false },
  },
  {
    name: 'get_learning_plan',
    description: 'Turn recent sessions and open findings into a reviewable demo learning plan.',
    inputSchema: { type: 'object', properties: { demo: { type: 'string' }, days: { type: 'number' } }, additionalProperties: false },
  },
  {
    name: 'list_findings',
    description: 'What visitors ran into, most frequent first.',
    inputSchema: { type: 'object', properties: { demo: { type: 'string' }, handled: { type: 'boolean' } }, additionalProperties: false },
  },
  {
    name: 'update_finding',
    description: 'Mark a finding handled or merge it into another.',
    inputSchema: {
      type: 'object',
      properties: { finding: { type: 'string' }, handled: { type: 'boolean' }, merge_into: { type: 'string' } },
      required: ['finding'],
      additionalProperties: false,
    },
  },
  {
    name: 'list_links',
    description: 'Named share links of a demo with clicks.',
    inputSchema: { type: 'object', properties: { demo: { type: 'string' } }, required: ['demo'], additionalProperties: false },
  },
  {
    name: 'create_link',
    description: 'Make a named share link for a demo.',
    inputSchema: { type: 'object', properties: { demo: { type: 'string' }, name: { type: 'string' } }, required: ['demo', 'name'], additionalProperties: false },
  },
  {
    name: 'generate_demo',
    description: 'Create a demo from a public product URL (crawler + optional LLM) and return the new demo.',
    inputSchema: {
      type: 'object',
      properties: { url: { type: 'string' }, goal: { type: 'string' }, notes: { type: 'string' }, mode: { type: 'string', enum: ['live', 'mapped'] } },
      required: ['url'],
      additionalProperties: false,
    },
  },
  {
    name: 'check_demo',
    description: 'Run demo CI checks: configuration, knowledge, links, steps, hotspots and optional deep drift/reachability.',
    inputSchema: { type: 'object', properties: { demo: { type: 'string' }, deep: { type: 'boolean' } }, required: ['demo'], additionalProperties: false },
  },
  {
    name: 'autofix_demo',
    description: 'Apply deterministic safe fixes to a demo (default opening/goal, guardrails, hotspot bounds, invalid links, call limits) and re-run health checks.',
    inputSchema: { type: 'object', properties: { demo: { type: 'string' } }, required: ['demo'], additionalProperties: false },
  },
  {
    name: 'personalize_demo',
    description: 'Create a personalized demo link for a lead (name, company, plan, goal, email).',
    inputSchema: {
      type: 'object',
      properties: { demo: { type: 'string' }, name: { type: 'string' }, email: { type: 'string' }, company: { type: 'string' }, plan: { type: 'string' }, goal: { type: 'string' } },
      required: ['demo'],
      additionalProperties: false,
    },
  },
  {
    name: 'fork_demo',
    description: 'Fork a demo into a new paused draft copy in this workspace.',
    inputSchema: { type: 'object', properties: { demo: { type: 'string' } }, required: ['demo'], additionalProperties: false },
  },
  ...MCP_AGENT_TOOLS,
];

const MCP_DASHBOARD_TOOLS = [
  { name: 'whoami', description: 'Who is signed in, their workspaces and roles.', inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
  {
    name: 'list_demos',
    description: 'List the workspace demos with links, status, screens and recent sessions.',
    inputSchema: { type: 'object', properties: { archived: { type: 'boolean' } }, additionalProperties: false },
  },
  {
    name: 'get_demo_usage',
    description: 'How a demo is used over a period: sessions, minutes, average and median length, pages, screens and rating.',
    inputSchema: {
      type: 'object',
      properties: { demo: { type: 'string' }, days: { type: 'number' } },
      required: ['demo'],
      additionalProperties: false,
    },
  },
  {
    name: 'list_sessions',
    description: 'Sessions, newest first, with visitor, source and one-line summary.',
    inputSchema: {
      type: 'object',
      properties: {
        demo: { type: 'string' },
        limit: { type: 'number' },
        since: { type: 'string' },
        before: { type: 'string' },
        visitor: { type: 'string' },
        source: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_session',
    description: 'One session in full: transcript, summary, screens, answers and recording.',
    inputSchema: { type: 'object', properties: { session: { type: 'string' } }, required: ['session'], additionalProperties: false },
  },
  {
    name: 'list_links',
    description: 'Named share links of a demo with clicks, sessions, minutes and stars.',
    inputSchema: { type: 'object', properties: { demo: { type: 'string' } }, required: ['demo'], additionalProperties: false },
  },
  {
    name: 'create_link',
    description: 'Make a named share link for a demo and get its short address.',
    inputSchema: { type: 'object', properties: { demo: { type: 'string' }, name: { type: 'string' } }, required: ['demo', 'name'], additionalProperties: false },
  },
  {
    name: 'request_change',
    description: 'Ask the Remona team for a change to a demo.',
    inputSchema: {
      type: 'object',
      properties: { demo: { type: 'string' }, message: { type: 'string' } },
      required: ['message'],
      additionalProperties: false,
    },
  },
  {
    name: 'request_demo',
    description: 'Ask for a new demo of a product.',
    inputSchema: {
      type: 'object',
      properties: { message: { type: 'string' }, product_url: { type: 'string' } },
      required: ['message'],
      additionalProperties: false,
    },
  },
  { name: 'list_people', description: 'People in the workspace and pending invites.', inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
  {
    name: 'add_person',
    description: 'Invite a colleague to the workspace by email.',
    inputSchema: {
      type: 'object',
      properties: { email: { type: 'string' }, role: { type: 'string', enum: ['member', 'admin'] }, name: { type: 'string' } },
      required: ['email'],
      additionalProperties: false,
    },
  },
  {
    name: 'personalize_demo',
    description: 'Create a personalized demo link for a lead (name, company, plan, goal, email).',
    inputSchema: {
      type: 'object',
      properties: { demo: { type: 'string' }, name: { type: 'string' }, email: { type: 'string' }, company: { type: 'string' }, plan: { type: 'string' }, goal: { type: 'string' } },
      required: ['demo'],
      additionalProperties: false,
    },
  },
  {
    name: 'generate_demo',
    description: 'Create a demo from a public product URL (crawler + optional LLM) and return the new demo.',
    inputSchema: {
      type: 'object',
      properties: { url: { type: 'string' }, goal: { type: 'string' }, notes: { type: 'string' }, mode: { type: 'string', enum: ['live', 'mapped'] } },
      required: ['url'],
      additionalProperties: false,
    },
  },
  {
    name: 'list_deals',
    description: 'List attributed deals, optionally filtered by demo, session or email.',
    inputSchema: {
      type: 'object',
      properties: { demo: { type: 'string' }, session: { type: 'string' }, email: { type: 'string' } },
      additionalProperties: false,
    },
  },
  {
    name: 'create_deal',
    description: 'Record a deal attributed to a demo session or visitor (amount, currency, stage, note).',
    inputSchema: {
      type: 'object',
      properties: {
        sessionId: { type: 'string' },
        demoId: { type: 'string' },
        email: { type: 'string' },
        name: { type: 'string' },
        company: { type: 'string' },
        amount: { type: 'number' },
        currency: { type: 'string' },
        stage: { type: 'string', enum: ['open', 'won', 'lost'] },
        source: { type: 'string' },
        page: { type: 'string' },
        linkCode: { type: 'string' },
        note: { type: 'string' },
      },
      required: ['amount'],
      additionalProperties: false,
    },
  },
  {
    name: 'update_deal',
    description: 'Change a deal stage, amount or contact details.',
    inputSchema: {
      type: 'object',
      properties: {
        deal: { type: 'string' },
        amount: { type: 'number' },
        currency: { type: 'string' },
        stage: { type: 'string', enum: ['open', 'won', 'lost'] },
        note: { type: 'string' },
        email: { type: 'string' },
        name: { type: 'string' },
        company: { type: 'string' },
      },
      required: ['deal'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_attribution',
    description: 'Revenue attribution to demos, sources, pages and named links.',
    inputSchema: { type: 'object', properties: { days: { type: 'number' } }, additionalProperties: false },
  },
  {
    name: 'get_learning_plan',
    description: 'Turn recent sessions and open findings into a reviewable demo learning plan.',
    inputSchema: { type: 'object', properties: { demo: { type: 'string' }, days: { type: 'number' } }, additionalProperties: false },
  },
  {
    name: 'check_demo',
    description: 'Run demo CI checks: configuration, knowledge, links, steps, hotspots and optional deep drift/reachability.',
    inputSchema: { type: 'object', properties: { demo: { type: 'string' }, deep: { type: 'boolean' } }, required: ['demo'], additionalProperties: false },
  },
  {
    name: 'autofix_demo',
    description: 'Apply deterministic safe fixes to a demo (default opening/goal, guardrails, hotspot bounds, invalid links, call limits) and re-run health checks.',
    inputSchema: { type: 'object', properties: { demo: { type: 'string' } }, required: ['demo'], additionalProperties: false },
  },
  {
    name: 'fork_demo',
    description: 'Fork a demo into a new paused draft copy in this workspace.',
    inputSchema: { type: 'object', properties: { demo: { type: 'string' } }, required: ['demo'], additionalProperties: false },
  },
  ...MCP_AGENT_TOOLS,
];

function mcpUiResourceMeta(origin: string) {
  return {
    csp: {
      connectDomains: [origin],
      resourceDomains: [origin],
      frameDomains: [origin],
    },
    prefersBorder: true,
  };
}

function mcpResources(origin = baseFor()) {
  return [
    {
      uri: MCP_UI_RESOURCE_URI,
      name: 'remona_demo_app',
      description: 'Interactive Remona demo app: hosts a live demo page inside an MCP Apps iframe.',
      mimeType: MCP_UI_MIME,
      _meta: { ui: mcpUiResourceMeta(origin) },
    },
  ];
}

function mcpUiHtml(origin: string): string {
  const safeOrigin = JSON.stringify(origin);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Remona demo app</title>
<style>
  html, body { margin: 0; height: 100%; background: #0b0b12; color: #f5f5ff; font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
  #shell { display: flex; flex-direction: column; height: 100%; }
  #status { padding: 12px 16px; font-size: 13px; color: #c7c7d9; border-bottom: 1px solid rgba(255,255,255,.08); }
  #frame { flex: 1; width: 100%; border: 0; background: #fff; display: none; }
  #status.hidden { display: none; }
</style>
</head>
<body>
<div id="shell">
  <div id="status">Loading the Remona demo…</div>
  <iframe id="frame" title="Remona demo" allow="microphone; camera; clipboard-write"></iframe>
</div>
<script>
(function () {
  var origin = ${safeOrigin};
  var frame = document.getElementById('frame');
  var status = document.getElementById('status');
  function showDemo(url) {
    if (!url || typeof url !== 'string') return;
    try { url = new URL(url, origin).toString(); } catch (e) { return; }
    if (url.indexOf(origin) !== 0) return;
    if (frame.src === url) return;
    frame.src = url;
    frame.style.display = 'block';
    status.className = 'hidden';
  }
  function resultUrl(params) {
    if (!params || typeof params !== 'object') return '';
    var sc = params.structuredContent;
    if (sc && typeof sc === 'object') {
      if (typeof sc.demo_url === 'string') return sc.demo_url;
      if (typeof sc.url === 'string') return sc.url;
      if (sc.embed && typeof sc.embed === 'object' && typeof sc.embed.url === 'string') return sc.embed.url;
    }
    var content = params.content;
    if (Array.isArray(content)) {
      for (var i = 0; i < content.length; i++) {
        var item = content[i];
        if (item && item.type === 'text' && typeof item.text === 'string') {
          try {
            var parsed = JSON.parse(item.text);
            if (parsed && (typeof parsed.demo_url === 'string' || typeof parsed.url === 'string')) {
              return parsed.demo_url || parsed.url;
            }
          } catch (e) { /* not JSON */ }
        }
      }
    }
    return '';
  }
  window.addEventListener('message', function (event) {
    var msg = event.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.method === 'ui/notifications/tool-result') showDemo(resultUrl(msg.params));
    if (msg.method === 'ui/notifications/tool-input') {
      var args = msg.params && msg.params.arguments;
      if (args && typeof args.demo_url === 'string') showDemo(args.demo_url);
    }
    if (msg.method === 'ui/initialize' && msg.id !== undefined) {
      try {
        window.parent.postMessage({
          jsonrpc: '2.0',
          id: msg.id,
          result: {
            protocolVersion: '2025-06-18',
            hostCapabilities: { serverTools: {}, serverResources: {}, openLinks: {}, logging: {} },
            hostContext: { theme: 'dark', displayMode: 'inline' }
          }
        }, '*');
      } catch (e) { /* ignore */ }
    }
  });
  try {
    window.parent.postMessage({
      jsonrpc: '2.0',
      id: 'remona-init',
      method: 'ui/initialize',
      params: {
        appInfo: { name: 'Remona demo app', version: '0.1.0' },
        appCapabilities: { availableDisplayModes: ['inline', 'fullscreen'] }
      }
    }, '*');
    window.parent.postMessage({ jsonrpc: '2.0', method: 'ui/notifications/initialized' }, '*');
  } catch (e) { /* not running inside a host */ }
})();
</script>
</body>
</html>`;
}

function mcpReadResource(uri: string, origin = baseFor()) {
  if (uri !== MCP_UI_RESOURCE_URI) throw new Error('Unknown resource URI. Use resources/list to see available resources.');
  return {
    contents: [
      {
        uri,
        mimeType: MCP_UI_MIME,
        text: mcpUiHtml(origin),
        _meta: { ui: mcpUiResourceMeta(origin) },
      },
    ],
  };
}

function mcpServerCapabilities() {
  return {
    tools: {},
    resources: {},
    extensions: {
      'io.modelcontextprotocol/ui': { mimeTypes: [MCP_UI_MIME] },
    },
  };
}

app.get('/.well-known/mcp-tools.json', async (req) => ({
  tools: [...MCP_TOOLS, ...MCP_DASHBOARD_TOOLS.filter((t) => !MCP_TOOLS.some((x) => x.name === t.name))],
  dashboard_tools: MCP_DASHBOARD_TOOLS,
  resources: mcpResources(baseFor(req)),
  ui: { extension: 'io.modelcontextprotocol/ui', mimeType: MCP_UI_MIME, resource: MCP_UI_RESOURCE_URI },
}));

async function mcpCallTool(name: string, args: any, teamId?: string): Promise<any> {
  const originReq = { headers: { host: new URL(baseFor()).host }, protocol: new URL(baseFor()).protocol.replace(':', '') };
  switch (name) {
    case 'whoami':
      return {
        name: 'Remona',
        limits: { screens_per_demo: 60, knowledge_chars: 60_000, max_minutes_max: 20, max_sessions_per_day_max: 500 },
      };
    case 'list_demos':
      return {
        demos: store.listFlows(Boolean(args.archived), teamId).map((f) => flowSummary(originReq, f)),
      };
    case 'get_demo': {
      const flow = store.findFlow(String(args.demo || ''), teamId);
      if (!flow) throw new Error('No demo with that id in your account.');
      return { demo: flowFull(originReq, flow, Boolean(args.knowledge)) };
    }
    case 'create_demo': {
      const flow = await createFlowFromBody(args || {}, teamId);
      return { demo: flowFull(originReq, flow, false) };
    }
    case 'update_demo': {
      const flow = store.findFlow(String(args.demo || ''), teamId);
      if (!flow) throw new Error('No demo with that id in your account.');
      const { demo: _d, ...rest } = args || {};
      const updated = await updateFlowFromBody(flow, rest, teamId);
      return { demo: flowFull(originReq, updated, false) };
    }
    case 'add_knowledge': {
      const flow = store.findFlow(String(args.demo || ''), teamId);
      if (!flow) throw new Error('No demo with that id in your account.');
      let knowledge = args.replace ? '' : flow.knowledge;
      let urls = args.replace ? [] : [...flow.knowledgeUrls];
      if (args.text) knowledge = `${knowledge}${knowledge ? '\n\n' : ''}${String(args.text).trim()}`;
      if (Array.isArray(args.urls) && args.urls.length) {
        const res = await readKnowledgeUrls(args.urls);
        if (res.text) knowledge = `${knowledge}${knowledge ? '\n\n' : ''}${res.text}`;
        urls = [...new Set([...urls, ...res.urls])];
      }
      if (knowledge.length > 60_000) throw new Error('knowledge must be 60,000 characters or fewer');
      const updated = store.updateFlow(flow.id, { knowledge, knowledgeUrls: urls }, teamId);
      return { demo: flowFull(originReq, updated!, false), knowledge_length: knowledge.length };
    }
    case 'sync_knowledge_connector': {
      const flow = store.findFlow(String(args.demo || ''), teamId);
      if (!flow) throw new Error('No demo with that id in your account.');
      const result = await syncKnowledgeConnectorForFlow(flow, args, teamId);
      return { demo: flowFull(originReq, store.getFlow(flow.id, teamId) || flow, false), ...result };
    }
    case 'add_image': {
      const raw = String(args.data || '').replace(/^data:[^;]+;base64,/, '');
      const buf = Buffer.from(raw, 'base64');
      if (!buf.length) throw new Error('image data is required');
      if (buf.length > 1_572_864) throw new Error('image must be 1.5 MB or smaller');
      const type = String(args.content_type || 'image/png').toLowerCase();
      const ext = type.includes('png') ? 'png' : type.includes('webp') ? 'webp' : 'jpg';
      const dir = path.join(config.dataDir, 'images');
      fs.mkdirSync(dir, { recursive: true });
      const fileName = `${randomBytes(10).toString('hex')}.${ext}`;
      fs.writeFileSync(path.join(dir, fileName), buf);
      await mirrorFileToS3(`images/${fileName}`, path.join(dir, fileName), type);
      return { url: `${baseFor()}/images/${fileName}` };
    }
    case 'get_live_map': {
      const flow = store.findFlow(String(args.demo || ''), teamId);
      if (!flow) throw new Error('No demo with that id in your account.');
      const base = {
        demo: flow.slug || flow.token,
        mode: flow.mode,
        url: flow.sandbox?.url || flow.targetUrl,
        places: flow.sandbox?.places || [],
        starters: flow.sandbox?.starters || [],
        greeting: flow.sandbox?.greeting || flow.opening || '',
      };
      return args.full ? { ...base, sandbox: flow.sandbox, target_url: flow.targetUrl } : base;
    }
    case 'list_sessions':
      return { sessions: querySessions(args, teamId).map(sessionSummary) };
    case 'get_session': {
      const s = store.getSession(String(args.session || ''), teamId);
      if (!s) throw new Error('No session with that id in your account.');
      return { session: sessionFull(s) };
    }
    case 'get_insights':
      return buildInsights(args, teamId);
    case 'list_findings': {
      let demoId: string | undefined;
      if (args.demo) {
        const flow = store.findFlow(String(args.demo), teamId);
        if (!flow) throw new Error('No demo with that id in your account.');
        demoId = flow.id;
      }
      return { findings: store.listFindings({ demoId, includeHandled: Boolean(args.handled), teamId }) };
    }
    case 'update_finding': {
      const f = store.updateFinding(String(args.finding || ''), {
        handled: args.handled !== undefined ? Boolean(args.handled) : undefined,
        merge_into: args.merge_into ? String(args.merge_into) : undefined,
      }, teamId);
      if (!f) throw new Error('No finding with that id in your account.');
      return { finding: f };
    }
    case 'list_links': {
      const flow = store.findFlow(String(args.demo || ''), teamId);
      if (!flow) throw new Error('No demo with that id in your account.');
      return { links: store.listShareLinks(flow.id, teamId).map((l) => linkView(originReq, flow, l)) };
    }
    case 'create_link': {
      const flow = store.findFlow(String(args.demo || ''), teamId);
      if (!flow) throw new Error('No demo with that id in your account.');
      const link = store.createShareLink(flow.id, String(args.name || 'Shared link'), teamId);
      return { link: linkView(originReq, flow, link) };
    }
    case 'generate_demo': {
      if (!args.url) throw new Error('url is required');
      const result = await generateFlow({
        targetUrl: String(args.url),
        goal: args.goal ? String(args.goal) : undefined,
        notes: args.notes ? String(args.notes) : undefined,
        mode: args.mode === 'mapped' ? 'mapped' : 'live',
        teamId,
      });
      if (result?.flow?.id && teamId && teamId !== 'team-default') {
        const assigned = store.updateFlow(result.flow.id, { teamId } as any);
        if (assigned) result.flow = assigned;
      }
      return result;
    }
    case 'list_deals':
      return {
        deals: store.listDeals(teamId, {
          ...(args.demo ? { demoId: store.findFlow(String(args.demo), teamId)?.id } : {}),
          ...(args.session ? { sessionId: String(args.session) } : {}),
          ...(args.email ? { email: String(args.email) } : {}),
        }),
      };
    case 'create_deal':
      return { deal: store.createDeal(dealInputFromBody(args, teamId)) };
    case 'update_deal': {
      const dealId = String(args.deal || '');
      if (!dealId) throw new Error('deal is required');
      const deal = store.updateDeal(dealId, {
        ...(args.amount !== undefined ? { amount: Number(args.amount) } : {}),
        ...(args.currency !== undefined ? { currency: String(args.currency) } : {}),
        ...(args.stage !== undefined ? { stage: dealStage(args.stage) } : {}),
        ...(args.note !== undefined ? { note: String(args.note) } : {}),
        ...(args.email !== undefined ? { email: String(args.email) } : {}),
        ...(args.name !== undefined ? { name: String(args.name) } : {}),
        ...(args.company !== undefined ? { company: String(args.company) } : {}),
      }, teamId);
      if (!deal) throw new Error('deal not found');
      return { deal };
    }
    case 'get_attribution':
      return attributionForReq(originReq, teamId, args);
    case 'get_learning_plan':
      return learningPlanForReq(originReq, teamId, args);
    case 'check_demo': {
      const flow = store.findFlow(String(args.demo || ''), teamId);
      if (!flow) throw new Error('No demo with that id in your account.');
      return runDemoChecks(flow, { deep: Boolean(args.deep) });
    }
    case 'autofix_demo': {
      const flow = store.findFlow(String(args.demo || ''), teamId);
      if (!flow) throw new Error('No demo with that id in your account.');
      return applyAutofixForFlow(flow, teamId);
    }
    case 'personalize_demo': {
      const flow = store.findFlow(String(args.demo || ''), teamId);
      if (!flow) throw new Error('No demo with that id in your account.');
      const personalization = personalizationFromParts({}, {}, args);
      if (!personalization) throw new Error('Add at least one field: name, company, plan, goal or email.');
      const personalized = personalizeFlow(flow, personalization);
      return {
        url: personalizedLinkFor(originReq, flow, personalization),
        personalization,
        opening: personalized.opening,
        ctaLabel: personalized.ctaLabel,
      };
    }
    case 'fork_demo': {
      const flow = store.findFlow(String(args.demo || ''), teamId);
      if (!flow) throw new Error('No demo with that id in your account.');
      const forked = forkFlowForReq(originReq, flow, teamId);
      return { demo: flowFull(originReq, forked, false) };
    }
    case 'start_demo_conversation': {
      const flow = store.findFlow(String(args.demo || ''), teamId);
      if (!flow) throw new Error('No demo with that id in your account.');
      if (flow.status !== 'active') throw new Error('This demo is not active.');
      const started = startMcpConversation(flow, args);
      const demoUrl = linkFor(originReq, started.flow);
      const view = conversationView(started.session.id, teamId, { demoUrl });
      return {
        ...view,
        branch: started.branch?.id || null,
        share_url: demoUrl,
        embed: embedFor(originReq, started.flow),
        next: 'Call send_demo_message with this conversation id and the visitor message. Use end_demo_conversation when finished.',
      };
    }
    case 'send_demo_message': {
      const out = await sendMcpMessage(String(args.conversation || ''), teamId, {
        message: String(args.message || ''),
        ...(args.visitor ? { visitor: args.visitor } : {}),
        ...(args.email !== undefined ? { email: String(args.email) } : {}),
        ...(args.name !== undefined ? { name: String(args.name) } : {}),
        ...(args.company !== undefined ? { company: String(args.company) } : {}),
        ...(args.note !== undefined ? { note: String(args.note) } : {}),
      });
      const demoUrl = linkFor(originReq, out.flow);
      return conversationView(out.session.id, teamId, {
        reply: out.result.reply,
        usedLlm: out.result.usedLlm,
        ...(out.result.action ? { action: out.result.action } : {}),
        demoUrl,
      });
    }
    case 'get_demo_conversation': {
      const id = String(args.conversation || '');
      const session = store.getSession(id, teamId);
      if (!session) throw new Error('No conversation with that id in your account.');
      const flow = store.getFlow(session.flowId, teamId);
      if (!flow) throw new Error('No demo with that id in your account.');
      return conversationView(id, teamId, { demoUrl: linkFor(originReq, mcpFlowForSession(flow, session)) });
    }
    case 'end_demo_conversation': {
      const out = endMcpConversation(String(args.conversation || ''), teamId, {
        ...(args.rating !== undefined ? { rating: Number(args.rating) } : {}),
        ...(args.completed !== undefined ? { completed: Boolean(args.completed) } : {}),
      });
      maybeEvaluateAbWinner(out.flow.id, out.flow.teamId);
      const demoUrl = linkFor(originReq, out.flow);
      const view = conversationView(out.session.id, teamId, { demoUrl });
      return {
        ...view,
        summary: out.session.summary || null,
        recap: out.session.recap || null,
        followUp: out.session.followUp || null,
        recording: out.session.recording || null,
      };
    }
    case 'embed_demo': {
      const flow = store.findFlow(String(args.demo || ''), teamId);
      if (!flow) throw new Error('No demo with that id in your account.');
      const demoUrl = linkFor(originReq, flow);
      const kit = shareKitFor(originReq, flow);
      const title = String(flow.name || 'Remona demo').replace(/"/g, '&quot;');
      const base = baseFor(originReq);
      return {
        demo: kit.flow,
        demo_url: demoUrl,
        embed: {
          script: kit.channels.website,
          inline: kit.channels.inline,
          iframe: `<iframe src="${demoUrl}" title="${title}" style="width:100%;height:720px;border:0;border-radius:16px" allow="microphone; camera; clipboard-write"></iframe>`,
          sdk: `${base}/sdk/remona.js`,
        },
        channels: kit.channels,
        mcp_app: { uri: MCP_UI_RESOURCE_URI, mimeType: MCP_UI_MIME },
      };
    }
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

async function mcpDashboardCallTool(name: string, args: any, req: any, teamId: string | undefined, userId: string | undefined): Promise<any> {
  const originReq = { headers: { host: new URL(baseFor()).host }, protocol: new URL(baseFor()).protocol.replace(':', '') };
  const user = userId ? store.getUser(userId) : undefined;
  switch (name) {
    case 'whoami': {
      const memberships = user?.memberships || [];
      return {
        user: user ? { id: user.id, email: user.email, name: user.name } : null,
        organizations: memberships.map((m) => {
          const team = store.getTeam(m.teamId);
          return { id: m.teamId, name: team?.name || m.teamId, role: m.role };
        }),
      };
    }
    case 'get_demo_usage': {
      const flow = store.findFlow(String(args.demo || ''), teamId);
      if (!flow) throw new Error('No demo with that id in your account.');
      const usage = buildInsights({ demo: flow.id, days: args.days }, teamId);
      const { demo: _usageDemo, ...usageRest } = usage;
      const linked = store.allSessions(teamId).filter((x) => x.flowId === flow.id);
      const lengths = linked
        .map((x) => x.durationSeconds)
        .filter((x): x is number => typeof x === 'number')
        .sort((a, b) => a - b);
      const median = lengths.length ? lengths[Math.floor(lengths.length / 2)] : 0;
      return { demo: flow.slug || flow.token, ...usageRest, median_length_seconds: median };
    }
    case 'request_change':
    case 'request_demo': {
      const message = String(args.message || '').trim();
      if (!message) throw new Error('message is required');
      const kind = name === 'request_demo' ? 'demo' : 'change';
      const demoId = args.demo ? String(args.demo) : undefined;
      const flow = demoId ? store.findFlow(demoId, teamId) : undefined;
      const request = store.createChangeRequest({
        teamId: teamId || store.listTeams()[0]?.id || '',
        demoId: flow?.id || (name === 'request_change' ? demoId : undefined),
        kind,
        name: user?.name,
        email: user?.email,
        message: String(args.product_url ? `${message}\n\nProduct URL: ${args.product_url}` : message).slice(0, 4000),
      });
      const delivery = await notifyChangeRequest(request, flow);
      return { request, delivery };
    }
    case 'list_people': {
      const team = teamId ? store.getTeam(teamId) : undefined;
      if (!team) throw new Error('No workspace for this sign-in.');
      const members = store.listTeamUsers(team.id).map((u) => ({
        id: u.id,
        email: u.email,
        name: u.name,
        role: store.getMembership(u.id, team.id)?.role || u.role,
        last_login_at: u.lastLoginAt || null,
      }));
      const invites = store.listTeamInvites(team.id)
        .filter((i) => !i.usedAt && new Date(i.expiresAt).getTime() > Date.now())
        .map((i) => ({ id: i.id, email: i.email || null, role: i.role, expires_at: i.expiresAt }));
      return { members, invites };
    }
    case 'add_person': {
      const team = teamId ? store.getTeam(teamId) : undefined;
      if (!team) throw new Error('No workspace for this sign-in.');
      const email = String(args.email || '').trim().toLowerCase();
      if (!email.includes('@')) throw new Error('Valid email is required.');
      if (store.findUserByEmail(email)) throw new Error('A user with that email already exists.');
      const plan = planOf(team.plan);
      const pending = store.listTeamInvites(team.id).filter((i) => !i.usedAt && new Date(i.expiresAt).getTime() > Date.now()).length;
      if (store.listTeamUsers(team.id).length + pending >= plan.seatLimit) {
        throw new Error(`Seat limit reached for the ${plan.name} plan (${plan.seatLimit}).`);
      }
      const invite = store.createTeamInvite(team.id, {
        email,
        role: invitableRole(args.role),
        createdBy: user?.id || '',
      });
      store.addAudit(team.id, user?.id, 'team.invite_created', email);
      const url = `${baseFor(req)}/admin?invite=${invite.token}`;
      const delivery = await sendEmailDraft(
        {
          to: email,
          subject: `Join ${team.name} on Remona`,
          body: `You have been invited to join the ${team.name} workspace on Remona.\n\nOpen this link to accept the invite:\n${url}`,
          createdAt: new Date().toISOString(),
        },
        baseFor(req)
      );
      return { invite, url, email: delivery };
    }
    default:
      return mcpCallTool(name, args, teamId);
  }
}

app.post('/mcp/dashboard', async (req, reply) => {
  if (!authorized(req, reply)) return;
  if ((req as any).apiAuthKind !== 'oauth' || !(req as any).apiUserId) {
    return reply.code(403).send({ error: 'The dashboard connector requires a signed-in OAuth token, not an API key.' });
  }
  const body = (req.body || {}) as any;
  const id = body.id ?? null;
  const method = body.method;
  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: body.params?.protocolVersion || '2024-11-05',
        capabilities: mcpServerCapabilities(),
        serverInfo: { name: 'remona-dashboard', version: '0.1.0' },
      },
    };
  }
  if (method === 'notifications/initialized' || method === 'notifications/cancelled') return reply.code(202).send();
  if (method === 'ping') return { jsonrpc: '2.0', id, result: {} };
  if (method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: MCP_DASHBOARD_TOOLS } };
  if (method === 'resources/list') return { jsonrpc: '2.0', id, result: { resources: mcpResources() } };
  if (method === 'resources/read') {
    try {
      return { jsonrpc: '2.0', id, result: mcpReadResource(String(body.params?.uri || '')) };
    } catch (err) {
      return { jsonrpc: '2.0', id, error: { code: -32602, message: (err as Error).message } };
    }
  }
  if (method === 'tools/call') {
    const toolName = String(body.params?.name || '');
    const args = body.params?.arguments || {};
    const writeTools = new Set(['create_link', 'request_change', 'request_demo', 'add_person', 'generate_demo', 'create_deal', 'update_deal', 'fork_demo', 'sync_knowledge_connector', 'start_demo_conversation', 'send_demo_message', 'end_demo_conversation']);
    if (writeTools.has(toolName) && (req as any).apiScope === 'read') {
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32001, message: 'This OAuth token is read-only.' },
      };
    }
    try {
      const result = await mcpDashboardCallTool(toolName, args, req, (req as any).apiTeamId, (req as any).apiUserId);
      return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] } };
    } catch (err) {
      return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: (err as Error).message }], isError: true } };
    }
  }
  return { jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } };
});

app.post('/mcp', async (req, reply) => {
  if (!authorized(req, reply)) return;
  const body = (req.body || {}) as any;
  const id = body.id ?? null;
  const method = body.method;
  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: body.params?.protocolVersion || '2024-11-05',
        capabilities: mcpServerCapabilities(),
        serverInfo: { name: 'remona', version: '0.1.0' },
      },
    };
  }
  if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
    return reply.code(202).send();
  }
  if (method === 'ping') return { jsonrpc: '2.0', id, result: {} };
  if (method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } };
  if (method === 'resources/list') return { jsonrpc: '2.0', id, result: { resources: mcpResources() } };
  if (method === 'resources/read') {
    try {
      return { jsonrpc: '2.0', id, result: mcpReadResource(String(body.params?.uri || '')) };
    } catch (err) {
      return { jsonrpc: '2.0', id, error: { code: -32602, message: (err as Error).message } };
    }
  }
  if (method === 'tools/call') {
    const toolName = body.params?.name;
    const args = body.params?.arguments || {};
    const writeTools = new Set(['create_demo', 'update_demo', 'add_knowledge', 'add_image', 'update_finding', 'create_link', 'generate_demo', 'create_deal', 'update_deal', 'fork_demo', 'sync_knowledge_connector', 'start_demo_conversation', 'send_demo_message', 'end_demo_conversation']);
    if (writeTools.has(String(toolName)) && (req as any).apiScope === 'read') {
      return {
        jsonrpc: '2.0',
        id,
        result: { content: [{ type: 'text', text: 'This API key is read-only.' }], isError: true },
      };
    }
    try {
      const result = await mcpCallTool(String(toolName), args, teamIdFor(req));
      return {
        jsonrpc: '2.0',
        id,
        result: { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }], isError: false },
      };
    } catch (err) {
      return {
        jsonrpc: '2.0',
        id,
        result: { content: [{ type: 'text', text: (err as Error).message }], isError: true },
      };
    }
  }
  return { jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } };
});

/* ------------------------------ WebSocket agent ------------------------------ */

function sandboxLeaseBaseUrl(flow: Flow): string {
  return String(flow.sandbox?.url || flow.targetUrl || '');
}

function withSandboxKey(rawUrl: string, key: string): string {
  try {
    const url = new URL(rawUrl);
    url.searchParams.set('remona_sandbox', key);
    return url.toString();
  } catch {
    return rawUrl;
  }
}

function applySandboxLease(flow: Flow, lease?: SandboxLease): Flow {
  const url = lease && lease.status === 'active' ? lease.url : undefined;
  if (!url) return flow;
  return {
    ...flow,
    targetUrl: url,
    sandbox: { ...(flow.sandbox || {}), url },
  };
}

async function ensureSandboxLease(flow: Flow, session: Session): Promise<Flow> {
  if (flow.mode !== 'live' || !flow.sandbox?.perVisitor) return flow;
  const existing = session.sandboxLease;
  if (existing && existing.status === 'active') return applySandboxLease(flow, existing);
  const key = `sb_${randomBytes(12).toString('hex')}`;
  const allocatedAt = new Date().toISOString();
  let lease: SandboxLease = {
    key,
    url: withSandboxKey(sandboxLeaseBaseUrl(flow), key),
    status: 'active',
    allocatedAt,
  };
  const allocateUrl = String(flow.sandbox.allocateUrl || '').trim();
  if (allocateUrl) {
    try {
      const res = await fetch(allocateUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          key,
          demo: flow.slug || flow.token,
          flowId: flow.id,
          sessionId: session.id,
          visitor: session.visitor || null,
          personalization: session.personalization || null,
          email: session.visitor?.email || session.lead?.email || null,
        }),
        signal: AbortSignal.timeout(8000),
      });
      const text = await res.text();
      if (!res.ok) throw new Error(`HTTP ${res.status}${text ? `: ${text.slice(0, 180)}` : ''}`);
      const data = text ? JSON.parse(text) : {};
      const url = String(data?.url || '').trim();
      if (!url || !/^https?:\/\//i.test(url)) throw new Error('allocator did not return an http(s) url');
      lease = {
        ...lease,
        url,
        ...(data?.externalId ? { externalId: String(data.externalId) } : {}),
      };
    } catch (err) {
      lease = { ...lease, error: `Allocator failed: ${(err as Error).message}`.slice(0, 400) };
    }
  }
  store.setSandboxLease(session.id, lease);
  session.sandboxLease = lease;
  return applySandboxLease(flow, lease);
}

async function releaseSandboxLease(sessionId: string) {
  const session = store.getSession(sessionId);
  const lease = session?.sandboxLease;
  if (!session || !lease || lease.status === 'released') return;
  const flow = store.getFlow(session.flowId);
  const releaseUrl = String(flow?.sandbox?.releaseUrl || '').trim();
  let error = lease.error;
  if (releaseUrl) {
    try {
      const res = await fetch(releaseUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          key: lease.key,
          externalId: lease.externalId || null,
          demo: flow?.slug || flow?.token || null,
          flowId: flow?.id || session.flowId,
          sessionId: session.id,
          url: lease.url || null,
        }),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) error = `Release failed: HTTP ${res.status}`;
    } catch (err) {
      error = `Release failed: ${(err as Error).message}`.slice(0, 400);
    }
  }
  store.setSandboxLease(sessionId, {
    ...lease,
    status: 'released',
    releasedAt: new Date().toISOString(),
    ...(error ? { error } : {}),
  });
}

const agents = new Map<string, DemoAgent | MappedAgent>();

app.get('/ws', { websocket: true }, async (socket: any, req: any) => {
  const url = new URL(req.url || '', 'http://localhost');
  const sessionId = url.searchParams.get('session') || '';
  const session = store.getSession(sessionId);
  if (!session) {
    socket.send(JSON.stringify({ type: 'error', message: 'unknown session' }));
    socket.close();
    return;
  }
  const flow = store.getFlow(session.flowId);
  if (!flow) {
    socket.send(JSON.stringify({ type: 'error', message: 'unknown flow' }));
    socket.close();
    return;
  }
  if (flow.status !== 'active') {
    socket.send(JSON.stringify({ type: 'error', message: 'This demo is paused.' }));
    socket.close();
    return;
  }

  const send = (msg: unknown) => {
    try {
      if (socket.readyState === 1) socket.send(JSON.stringify(msg));
    } catch {
      /* ignore */
    }
  };

  let closedByClient = false;
  let maxTimer: NodeJS.Timeout | null = null;
  const localized = localizedFlow(variantFlow(flow, session.variant), session.language);
  let effectiveFlow = personalizeFlow(localized, session.personalization);
  send({ type: 'state', status: 'starting', flow: publicFlow(localized, undefined, session.personalization) });

  let leaseReleased = false;
  const releaseLease = async () => {
    if (leaseReleased) return;
    leaseReleased = true;
    await releaseSandboxLease(session.id);
  };
  if (effectiveFlow.mode === 'live' && effectiveFlow.sandbox?.perVisitor) {
    effectiveFlow = await ensureSandboxLease(effectiveFlow, session);
  }

  const useMapped = effectiveFlow.mode === 'mapped' && effectiveFlow.screens.some((s) => s && s.image);
  const agentPromise = (useMapped ? MappedAgent.create(session.id, effectiveFlow, send) : DemoAgent.create(session.id, effectiveFlow, send)).catch((err) => {
    send({ type: 'error', message: `Failed to start demo: ${(err as Error).message}` });
    return null;
  });

  agentPromise.then((agent) => {
    if (agent) {
      agents.set(session.id, agent);
      if (closedByClient) {
        void agent.close().then(() => releaseLease()).catch(() => {});
      }
    } else {
      void releaseLease();
    }
  });

  socket.on('message', async (raw: Buffer) => {
    let msg: any;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (msg.type === 'start') {
      if (!maxTimer) {
        maxTimer = setTimeout(() => {
          agentPromise.then(async (agent) => {
            await agent?.close();
            await releaseLease();
          }).catch(() => {});
        }, flow.maxMinutes * 60_000);
        if (typeof maxTimer.unref === 'function') maxTimer.unref();
      }
      const agent = await agentPromise;
      if (agent) agent.handleStart({ visitor: msg.visitor, language: msg.language, branch: msg.branch });
    } else if (msg.type === 'interrupt') {
      const agent = await agentPromise;
      if (agent) agent.interrupt();
    } else if (msg.type === 'user_message' && typeof msg.text === 'string') {
      const agent = await agentPromise;
      if (agent) {
        // Sending a message is a barge-in: cut the current spoken turn so
        // the queued user message is handled next.
        agent.interrupt();
        agent.handleUserMessage(msg.text);
      }
    } else if (msg.type === 'identify' && msg.visitor) {
      store.updateVisitor(session.id, msg.visitor);
    } else if (msg.type === 'language' && msg.language) {
      store.setSessionLanguage(session.id, String(msg.language));
      const agent = await agentPromise;
      agent?.setLanguage(String(msg.language));
    } else if (msg.type === 'pause') {
      const agent = await agentPromise;
      if (agent) agent.setPaused(Boolean(msg.paused));
    } else if (msg.type === 'hotspot' && typeof msg.id === 'string') {
      const agent = await agentPromise;
      if (agent && 'handleHotspot' in agent) await (agent as any).handleHotspot(msg.id);
    } else if (msg.type === 'visitor_click') {
      const agent = await agentPromise;
      if (agent) await agent.handleVisitorClick(Number(msg.x), Number(msg.y));
    } else if (msg.type === 'end') {
      const agent = await agentPromise;
      await agent?.close();
      await releaseLease();
      maybeEvaluateAbWinner(flow.id, flow.teamId);
    }
  });

  socket.on('close', async () => {
    closedByClient = true;
    if (maxTimer) clearTimeout(maxTimer);
    const agent = await agentPromise;
    if (agent) {
      await agent.close();
      agents.delete(session.id);
    }
    await releaseLease();
    maybeEvaluateAbWinner(flow.id, flow.teamId);
  });
});

/* ------------------------------ SCIM 2.0 provisioning ------------------------------ */

const SCIM_JSON = 'application/scim+json';
const SCIM_USER_SCHEMA = 'urn:ietf:params:scim:schemas:core:2.0:User';
const SCIM_GROUP_SCHEMA = 'urn:ietf:params:scim:schemas:core:2.0:Group';
const SCIM_LIST_SCHEMA = 'urn:ietf:params:scim:api:messages:2.0:ListResponse';
const SCIM_ERROR_SCHEMA = 'urn:ietf:params:scim:api:messages:2.0:Error';
const SCIM_PATCH_SCHEMA = 'urn:ietf:params:scim:api:messages:2.0:PatchOp';

function scimError(reply: any, status: number, detail: string, scimType?: string) {
  return reply
    .code(status)
    .type(SCIM_JSON)
    .send({
      schemas: [SCIM_ERROR_SCHEMA],
      detail,
      status: String(status),
      ...(scimType ? { scimType } : {}),
    });
}

function scimTeam(): Team | undefined {
  if (config.scimTeamId) {
    const configured = store.getTeam(config.scimTeamId);
    if (configured) return configured;
  }
  return store.listTeams()[0];
}

/** Verify the SCIM bearer token. Returns the target workspace, or null after replying with an error. */
function scimTeamFor(req: any, reply: any): Team | null {
  if (!config.scimToken) {
    scimError(reply, 503, 'SCIM provisioning is not configured (set REMONA_SCIM_TOKEN).');
    return null;
  }
  const header = String(req.headers?.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const expected = Buffer.from(config.scimToken);
  const actual = Buffer.from(token);
  if (!token || expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    scimError(reply, 401, 'Invalid SCIM bearer token.');
    return null;
  }
  const team = scimTeam();
  if (!team) {
    scimError(reply, 500, 'No workspace is available for SCIM provisioning.');
    return null;
  }
  return team;
}

function scimNameParts(name: string): { givenName?: string; familyName?: string; formatted?: string } {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return {};
  return {
    givenName: parts[0],
    ...(parts.length > 1 ? { familyName: parts.slice(1).join(' ') } : {}),
    formatted: parts.join(' '),
  };
}

function scimNameFromBody(body: any): string | undefined {
  if (typeof body?.displayName === 'string' && body.displayName.trim()) return body.displayName.trim().slice(0, 120);
  const name = body?.name;
  if (name && typeof name === 'object') {
    const formatted = typeof name.formatted === 'string' ? name.formatted.trim() : '';
    if (formatted) return formatted.slice(0, 120);
    const combined = [name.givenName, name.familyName].filter((part) => typeof part === 'string' && part.trim()).join(' ').trim();
    if (combined) return combined.slice(0, 120);
  }
  return undefined;
}

function scimEmailFromBody(body: any): string {
  const direct = typeof body?.userName === 'string' ? body.userName : '';
  if (direct.trim().includes('@')) return direct.trim().toLowerCase();
  const emails = Array.isArray(body?.emails) ? body.emails : [];
  const primary = emails.find((entry: any) => entry && entry.primary) || emails[0];
  const value = primary && typeof primary === 'object' ? primary.value : primary;
  return String(value || '').trim().toLowerCase();
}

function scimRoleFromValue(value: any): UserRole | undefined {
  const raw = Array.isArray(value)
    ? value[0] && typeof value[0] === 'object'
      ? value[0].value
      : value[0]
    : value && typeof value === 'object'
      ? value.value
      : value;
  if (!raw) return undefined;
  const stringValue = String(raw).trim().toLowerCase();
  if (!(ALL_ROLES as string[]).includes(stringValue)) return undefined;
  return stringValue as UserRole;
}

function scimUserResource(req: any, teamId: string, user: User) {
  const role = store.getMembership(user.id, teamId)?.role || user.role;
  const location = `${baseFor(req)}/scim/v2/Users/${encodeURIComponent(user.id)}`;
  const name = scimNameParts(user.name);
  return {
    schemas: [SCIM_USER_SCHEMA],
    id: user.id,
    userName: user.email,
    ...(user.name ? { displayName: user.name } : {}),
    name,
    emails: [{ value: user.email, type: 'work', primary: true }],
    active: user.active !== false,
    roles: [{ value: role, primary: true }],
    meta: {
      resourceType: 'User',
      created: user.createdAt,
      lastModified: user.lastLoginAt || user.createdAt,
      location,
    },
  };
}

function scimUserInTeam(teamId: string, id: string): User | undefined {
  const user = store.getUser(id);
  if (!user || !store.getMembership(user.id, teamId)) return undefined;
  return user;
}

function scimGroupResource(req: any, teamId: string, role: UserRole) {
  const base = baseFor(req);
  const members = store
    .listTeamUsers(teamId, { includeInactive: true })
    .filter((user) => (store.getMembership(user.id, teamId)?.role || user.role) === role)
    .map((user) => ({
      value: user.id,
      display: user.name,
      $ref: `${base}/scim/v2/Users/${encodeURIComponent(user.id)}`,
    }));
  return {
    schemas: [SCIM_GROUP_SCHEMA],
    id: `role:${role}`,
    displayName: `Remona ${role}`,
    members,
    meta: {
      resourceType: 'Group',
      location: `${base}/scim/v2/Groups/${encodeURIComponent(`role:${role}`)}`,
    },
  };
}

function scimGroupRole(idRaw: unknown): UserRole | undefined {
  const raw = String(idRaw || '').trim();
  const value = raw.startsWith('role:') ? raw.slice(5) : raw;
  const role = value.toLowerCase();
  return (ALL_ROLES as string[]).includes(role) ? (role as UserRole) : undefined;
}

app.get('/scim/v2/ServiceProviderConfig', async (req, reply) => {
  if (!scimTeamFor(req, reply)) return;
  return reply.type(SCIM_JSON).send({
    schemas: ['urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig'],
    documentationUri: `${baseFor(req)}/docs/SCIM.md`,
    patch: { supported: true },
    bulk: { supported: false, maxOperations: 0, maxPayloadSize: 0 },
    filter: { supported: true, maxResults: 200 },
    changePassword: { supported: false },
    sort: { supported: false },
    etag: { supported: false },
    authenticationSchemes: [
      {
        type: 'oauthbearertoken',
        name: 'Bearer token',
        description: 'Set REMONA_SCIM_TOKEN and send Authorization: Bearer <token>.',
        primary: true,
      },
    ],
    meta: {
      resourceType: 'ServiceProviderConfig',
      location: `${baseFor(req)}/scim/v2/ServiceProviderConfig`,
    },
  });
});

app.get('/scim/v2/ResourceTypes', async (req, reply) => {
  if (!scimTeamFor(req, reply)) return;
  const base = `${baseFor(req)}/scim/v2`;
  return reply.type(SCIM_JSON).send({
    schemas: [SCIM_LIST_SCHEMA],
    totalResults: 2,
    startIndex: 1,
    itemsPerPage: 2,
    Resources: [
      { schemas: ['urn:ietf:params:scim:schemas:core:2.0:ResourceType'], id: 'User', name: 'User', endpoint: '/Users', schema: SCIM_USER_SCHEMA, meta: { resourceType: 'ResourceType', location: `${base}/ResourceTypes/User` } },
      { schemas: ['urn:ietf:params:scim:schemas:core:2.0:ResourceType'], id: 'Group', name: 'Group', endpoint: '/Groups', schema: SCIM_GROUP_SCHEMA, meta: { resourceType: 'ResourceType', location: `${base}/ResourceTypes/Group` } },
    ],
  });
});

app.get('/scim/v2/Schemas', async (req, reply) => {
  if (!scimTeamFor(req, reply)) return;
  return reply.type(SCIM_JSON).send({
    schemas: [SCIM_LIST_SCHEMA],
    totalResults: 0,
    startIndex: 1,
    itemsPerPage: 0,
    Resources: [],
  });
});

app.get('/scim/v2/Users', async (req, reply) => {
  const team = scimTeamFor(req, reply);
  if (!team) return;
  const q = (req.query || {}) as any;
  let users = store.listTeamUsers(team.id, { includeInactive: true });
  const filter = String(q.filter || '').trim();
  if (filter) {
    const userMatch = filter.match(/^\s*(?:userName|emails\.value)\s+eq\s+"([^"]+)"\s*$/i);
    const activeMatch = filter.match(/^\s*active\s+eq\s+(true|false)\s*$/i);
    if (userMatch) {
      const needle = userMatch[1].toLowerCase();
      users = users.filter((user) => user.email.toLowerCase() === needle);
    } else if (activeMatch) {
      const wanted = activeMatch[1].toLowerCase() === 'true';
      users = users.filter((user) => (user.active !== false) === wanted);
    } else {
      return scimError(reply, 400, `Unsupported filter: ${filter}`, 'invalidFilter');
    }
  }
  const startIndex = Math.max(1, Number(q.startIndex) || 1);
  const count = q.count !== undefined ? Math.max(0, Math.min(200, Number(q.count) || 0)) : 100;
  const page = users.slice(startIndex - 1, startIndex - 1 + count);
  return reply.type(SCIM_JSON).send({
    schemas: [SCIM_LIST_SCHEMA],
    totalResults: users.length,
    startIndex,
    itemsPerPage: page.length,
    Resources: page.map((user) => scimUserResource(req, team.id, user)),
  });
});

app.get('/scim/v2/Users/:id', async (req, reply) => {
  const team = scimTeamFor(req, reply);
  if (!team) return;
  const user = scimUserInTeam(team.id, String((req.params as any).id));
  if (!user) return scimError(reply, 404, 'User not found.');
  return reply.type(SCIM_JSON).send(scimUserResource(req, team.id, user));
});

app.post('/scim/v2/Users', async (req, reply) => {
  const team = scimTeamFor(req, reply);
  if (!team) return;
  const body = (req.body || {}) as any;
  const email = scimEmailFromBody(body);
  if (!email.includes('@')) return scimError(reply, 400, 'userName or emails[0].value must be a valid email address.', 'invalidValue');
  const role = invitableRole(scimRoleFromValue(body.roles) || body.role, 'member');
  const active = body.active !== false;
  let user = store.findUserByEmail(email);
  if (user && store.getMembership(user.id, team.id)) {
    return scimError(reply, 409, 'A user with that userName already exists in this workspace.', 'uniqueness');
  }
  if (!user) {
    const plan = planOf(team.plan);
    if (store.listTeamUsers(team.id).length >= plan.seatLimit) {
      return scimError(reply, 402, `Seat limit reached for the ${plan.name} plan (${plan.seatLimit}).`);
    }
    user = store.createUser({
      email,
      name: scimNameFromBody(body) || email.split('@')[0],
      passwordHash: hashPassword(randomBytes(24).toString('hex')),
      role,
      teamId: team.id,
    });
  } else {
    store.addUserToTeam(user.id, team.id, role);
    store.setMembershipRole(user.id, team.id, role);
    if (scimNameFromBody(body)) store.updateUser(user.id, { name: scimNameFromBody(body) });
  }
  store.updateUser(user.id, active ? { active: true } : { active: false });
  const saved = store.getUser(user.id)!;
  store.addAudit(team.id, undefined, 'scim.user_created', `${email} (${role})`);
  await syncTeamSeats(store.getTeam(team.id) || team);
  return reply.code(201).type(SCIM_JSON).send(scimUserResource(req, team.id, saved));
});

function scimApplyPatchOperations(team: Team, user: User, operations: any[]): { user: User; error?: string } {
  let current = user;
  for (const operation of operations) {
    if (!operation || typeof operation !== 'object') continue;
    const op = String(operation.op || 'replace').toLowerCase();
    const path = String(operation.path || '').trim().toLowerCase();
    const value = operation.value;
    const applyObject = (object: any) => {
      if (!object || typeof object !== 'object' || Array.isArray(object)) return;
      if ('active' in object) current = store.updateUser(current.id, { active: Boolean(object.active) }) || current;
      const nextName = scimNameFromBody(object);
      if (nextName) current = store.updateUser(current.id, { name: nextName }) || current;
      if ('roles' in object || 'role' in object) {
        const nextRole = scimRoleFromValue(object.roles ?? object.role);
        if (nextRole) {
          if (current.role === 'owner' && nextRole !== 'owner') {
            const owners = store.listTeamUsers(team.id).filter((m) => m.role === 'owner').length;
            if (owners <= 1) throw new Error('Keep at least one owner.');
          }
          current = store.setMembershipRole(current.id, team.id, nextRole) || current;
        }
      }
    };
    if (!path) {
      applyObject(value);
      continue;
    }
    if (path === 'active') {
      const active = typeof value === 'boolean' ? value : String(value).toLowerCase() !== 'false';
      current = store.updateUser(current.id, { active }) || current;
    } else if (path === 'displayname' || path === 'name.formatted') {
      current = store.updateUser(current.id, { name: String(value || '').trim().slice(0, 120) }) || current;
    } else if (path === 'name.givenname' || path === 'name.familyname' || path === 'name') {
      let nextName = '';
      if (path === 'name') {
        nextName = scimNameFromBody({ name: value }) || '';
      } else {
        const parts = scimNameParts(current.name);
        const given = path === 'name.givenname' ? String(value || '').trim() : parts.givenName || '';
        const family = path === 'name.familyname' ? String(value || '').trim() : parts.familyName || '';
        nextName = [given, family].filter(Boolean).join(' ').trim();
      }
      if (nextName) current = store.updateUser(current.id, { name: nextName }) || current;
    } else if (path === 'roles' || path === 'role' || path.startsWith('roles[')) {
      const nextRole = scimRoleFromValue(value);
      if (nextRole) {
        if (current.role === 'owner' && nextRole !== 'owner') {
          const owners = store.listTeamUsers(team.id).filter((m) => m.role === 'owner').length;
          if (owners <= 1) throw new Error('Keep at least one owner.');
        }
        current = store.setMembershipRole(current.id, team.id, nextRole) || current;
      }
    } else if (path === 'username' || path === 'emails') {
      // Email changes are intentionally not applied by SCIM; the login identity stays stable.
    }
  }
  return { user: current };
}

app.patch('/scim/v2/Users/:id', async (req, reply) => {
  const team = scimTeamFor(req, reply);
  if (!team) return;
  const user = scimUserInTeam(team.id, String((req.params as any).id));
  if (!user) return scimError(reply, 404, 'User not found.');
  const body = (req.body || {}) as any;
  const operations = Array.isArray(body.Operations) ? body.Operations : null;
  if (!operations) return scimError(reply, 400, 'Operations must be an array.', 'invalidSyntax');
  try {
    const result = scimApplyPatchOperations(team, user, operations);
    store.addAudit(team.id, undefined, 'scim.user_updated', result.user.email);
    await syncTeamSeats(store.getTeam(team.id) || team);
    return reply.type(SCIM_JSON).send(scimUserResource(req, team.id, result.user));
  } catch (err) {
    return scimError(reply, 400, (err as Error).message, 'invalidValue');
  }
});

app.put('/scim/v2/Users/:id', async (req, reply) => {
  const team = scimTeamFor(req, reply);
  if (!team) return;
  const user = scimUserInTeam(team.id, String((req.params as any).id));
  if (!user) return scimError(reply, 404, 'User not found.');
  const body = (req.body || {}) as any;
  try {
    const operations: any[] = [];
    if ('active' in body) operations.push({ op: 'replace', path: 'active', value: body.active });
    const nextName = scimNameFromBody(body);
    if (nextName) operations.push({ op: 'replace', path: 'displayName', value: nextName });
    const nextRole = scimRoleFromValue(body.roles ?? body.role);
    if (nextRole) operations.push({ op: 'replace', path: 'roles', value: nextRole });
    const result = scimApplyPatchOperations(team, user, operations);
    store.addAudit(team.id, undefined, 'scim.user_updated', result.user.email);
    await syncTeamSeats(store.getTeam(team.id) || team);
    return reply.type(SCIM_JSON).send(scimUserResource(req, team.id, result.user));
  } catch (err) {
    return scimError(reply, 400, (err as Error).message, 'invalidValue');
  }
});

app.delete('/scim/v2/Users/:id', async (req, reply) => {
  const team = scimTeamFor(req, reply);
  if (!team) return;
  const user = scimUserInTeam(team.id, String((req.params as any).id));
  if (!user) return scimError(reply, 404, 'User not found.');
  if ((store.getMembership(user.id, team.id)?.role || user.role) === 'owner') {
    const owners = store.listTeamUsers(team.id).filter((m) => m.role === 'owner').length;
    if (owners <= 1) return scimError(reply, 400, 'Keep at least one owner.', 'invalidValue');
  }
  store.removeUserFromTeam(user.id, team.id);
  store.addAudit(team.id, undefined, 'scim.user_deleted', user.email);
  await syncTeamSeats(store.getTeam(team.id) || team);
  return reply.code(204).send();
});

app.get('/scim/v2/Groups', async (req, reply) => {
  const team = scimTeamFor(req, reply);
  if (!team) return;
  const resources = ALL_ROLES.map((role) => scimGroupResource(req, team.id, role));
  return reply.type(SCIM_JSON).send({
    schemas: [SCIM_LIST_SCHEMA],
    totalResults: resources.length,
    startIndex: 1,
    itemsPerPage: resources.length,
    Resources: resources,
  });
});

app.get('/scim/v2/Groups/:id', async (req, reply) => {
  const team = scimTeamFor(req, reply);
  if (!team) return;
  const role = scimGroupRole((req.params as any).id);
  if (!role) return scimError(reply, 404, 'Group not found.');
  return reply.type(SCIM_JSON).send(scimGroupResource(req, team.id, role));
});

app.patch('/scim/v2/Groups/:id', async (req, reply) => {
  const team = scimTeamFor(req, reply);
  if (!team) return;
  const role = scimGroupRole((req.params as any).id);
  if (!role) return scimError(reply, 404, 'Group not found.');
  const body = (req.body || {}) as any;
  const operations = Array.isArray(body.Operations) ? body.Operations : null;
  if (!operations) return scimError(reply, 400, 'Operations must be an array.', 'invalidSyntax');
  const memberIds = (value: any): string[] => {
    const entries = Array.isArray(value) ? value : value && typeof value === 'object' && Array.isArray(value.members) ? value.members : value ? [value] : [];
    return entries.map((entry: any) => String(entry && typeof entry === 'object' ? entry.value : entry || '')).filter(Boolean);
  };
  try {
    for (const operation of operations) {
      if (!operation || typeof operation !== 'object') continue;
      const op = String(operation.op || 'replace').toLowerCase();
      const ids = memberIds(operation.value);
      for (const id of ids) {
        const user = scimUserInTeam(team.id, id);
        if (!user) continue;
        if (op === 'remove') {
          if (role === 'owner') {
            const owners = store.listTeamUsers(team.id).filter((m) => m.role === 'owner').length;
            if (owners <= 1) throw new Error('Keep at least one owner.');
          }
          store.setMembershipRole(user.id, team.id, 'member');
        } else {
          if ((store.getMembership(user.id, team.id)?.role || user.role) === 'owner' && role !== 'owner') {
            const owners = store.listTeamUsers(team.id).filter((m) => m.role === 'owner').length;
            if (owners <= 1) throw new Error('Keep at least one owner.');
          }
          store.setMembershipRole(user.id, team.id, role);
        }
      }
    }
    store.addAudit(team.id, undefined, 'scim.group_updated', `role:${role}`);
    await syncTeamSeats(store.getTeam(team.id) || team);
    return reply.type(SCIM_JSON).send(scimGroupResource(req, team.id, role));
  } catch (err) {
    return scimError(reply, 400, (err as Error).message, 'invalidValue');
  }
});

/* ------------------------------ SDK assets ------------------------------ */

const sdkDir = fileURLToPath(new URL('../sdk', import.meta.url));

app.get('/sdk/*', async (req, reply) => {
  let rel = '';
  try {
    rel = decodeURIComponent(String((req.params as any)['*'] || ''));
  } catch {
    return reply.code(404).send({ error: 'not found' });
  }
  const full = path.resolve(sdkDir, rel);
  if (!full.startsWith(sdkDir + path.sep)) return reply.code(404).send({ error: 'not found' });
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) return reply.code(404).send({ error: 'not found' });
  const ext = path.extname(full).toLowerCase();
  const type =
    ext === '.js'
      ? 'text/javascript; charset=utf-8'
      : ext === '.md'
        ? 'text/markdown; charset=utf-8'
        : full.endsWith('.d.ts') || ext === '.tsx' || ext === '.ts'
          ? 'text/plain; charset=utf-8'
          : 'application/octet-stream';
  return reply.header('Cache-Control', 'public, max-age=300').type(type).send(fs.readFileSync(full));
});

/* ------------------------------ static frontend ------------------------------ */

if (fs.existsSync(config.webDist)) {
  await app.register(fastifyStatic, { root: config.webDist, prefix: '/', wildcard: true });
} else {
  app.log.warn('web/dist not found — run `pnpm build:web` first');
}

app.setNotFoundHandler((req, reply) => {
  if (
    req.method === 'GET' &&
    !req.url.startsWith('/api') &&
    !req.url.startsWith('/ws') &&
    !req.url.startsWith('/images') &&
    !req.url.startsWith('/audio') &&
    !req.url.startsWith('/demo-app') &&
    !req.url.startsWith('/embed.js')
  ) {
    if (fs.existsSync(config.webDist)) return reply.type('text/html').sendFile('index.html');
    return reply.type('text/html').send('<h1>Remona</h1><p>Run pnpm build:web first.</p>');
  }
  return reply.code(404).send({ error: 'not found' });
});

await store.initStore();

await app.listen({ port: config.port, host: config.host });
const resumedVideoJobs = resumeVideoJobs();
if (resumedVideoJobs) app.log.info({ jobs: resumedVideoJobs }, 'requeued unfinished video jobs');
if (store.postgresEnabled() && config.pgSyncIntervalMs > 0) {
  const pgTimer = setInterval(() => {
    void store
      .refreshStoreFromPostgres()
      .then((result) => {
        if (result.reloaded) app.log.info({ revision: result.revision }, 'state reloaded from Postgres');
      })
      .catch((err) => app.log.error({ err }, 'Postgres state refresh failed'));
  }, config.pgSyncIntervalMs);
  if (typeof pgTimer.unref === 'function') pgTimer.unref();
}
if (config.meetingBotEnabled) {
  void checkDueMeetings().catch((err) => app.log.error({ err }, 'meeting scheduler failed'));
  const meetingTimer = setInterval(() => {
    void checkDueMeetings().catch((err) => app.log.error({ err }, 'meeting scheduler failed'));
  }, config.meetingBotIntervalMs);
  if (typeof meetingTimer.unref === 'function') meetingTimer.unref();
}
if (config.usageReportIntervalMs > 0 && (stripeMeteringConfigured() || stripeTokenMeteringConfigured())) {
  const usageTimer = setInterval(() => {
    void reportAllTeamUsage().catch((err) => app.log.error({ err }, 'usage metering scheduler failed'));
  }, config.usageReportIntervalMs);
  if (typeof usageTimer.unref === 'function') usageTimer.unref();
}
const followupTimer = setInterval(() => {
  void runDueFollowUps().catch((err) => app.log.error({ err }, 'follow-up scheduler failed'));
}, config.followupIntervalMs);
if (typeof followupTimer.unref === 'function') followupTimer.unref();
void runDueReports().catch((err) => app.log.error({ err }, 'scheduled report startup check failed'));
const reportTimer = setInterval(() => {
  void runDueReports().catch((err) => app.log.error({ err }, 'scheduled report scheduler failed'));
}, config.reportIntervalMs);
if (typeof reportTimer.unref === 'function') reportTimer.unref();

const selfHealTimer = setInterval(() => {
  void runScheduledSelfHeal().catch((err) => app.log.error({ err }, 'self-heal scheduler failed'));
}, config.selfHealIntervalMs);
if (typeof selfHealTimer.unref === 'function') selfHealTimer.unref();
{
  const retentionTimer = setInterval(() => {
    try {
      let removed = 0;
      for (const team of store.listTeams()) {
        const days = team.dataRetentionDays !== undefined ? team.dataRetentionDays : config.retentionDays;
        if (days <= 0) continue;
        const cutoff = new Date(Date.now() - days * 86_400_000).toISOString();
        const result = store.pruneSessionsBefore(cutoff, team.id);
        removed += result.sessions;
        cleanupSessionMedia(result.sessionIds);
      }
      if (removed) app.log.info({ removed, defaultDays: config.retentionDays }, 'retention sweep');
    } catch (err) {
      app.log.error({ err }, 'retention sweep failed');
    }
  }, config.retentionIntervalMs);
  if (typeof retentionTimer.unref === 'function') retentionTimer.unref();
}
app.log.info(`Remona listening on http://${config.host}:${config.port}`);

let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  const force = setTimeout(() => process.exit(1), 4000);
  if (typeof force.unref === 'function') force.unref();
  try {
    await app.close();
    await store.flushStore();
  } catch {
    /* exit anyway */
  }
  clearTimeout(force);
  process.exit(0);
}
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
