import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const homeDir = os.homedir();
const dataDir = process.env.DATA_DIR || path.join(root, 'data');

/** Private/offline appliance mode: block outbound cloud services, keep local models and loopback LLM. */
const offline = ['1', 'true', 'on', 'yes'].includes(String(process.env.REMONA_OFFLINE || process.env.OPENDEMO_OFFLINE || '').toLowerCase());
function isLoopbackUrl(baseUrl: string): boolean {
  try {
    const u = new URL(baseUrl);
    return ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(u.hostname);
  } catch {
    return false;
  }
}
const rawLlmBaseUrl = (process.env.LLM_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
const llmBaseUrl = offline && !isLoopbackUrl(rawLlmBaseUrl) ? '' : rawLlmBaseUrl;

/** One-line OIDC presets for the two most common dashboard identity providers. */
const oidcProviderRaw = String(process.env.REMONA_OIDC_PROVIDER || process.env.OIDC_PROVIDER || '').trim().toLowerCase();
const oidcProvider = oidcProviderRaw === 'google' || oidcProviderRaw === 'microsoft' ? oidcProviderRaw : '';
const oidcTenant = String(process.env.REMONA_OIDC_TENANT || 'common').trim() || 'common';
const oidcPreset =
  oidcProvider === 'google'
    ? { issuerUrl: 'https://accounts.google.com', label: 'Continue with Google' }
    : oidcProvider === 'microsoft'
      ? { issuerUrl: `https://login.microsoftonline.com/${oidcTenant}/v2.0`, label: 'Continue with Microsoft' }
      : undefined;
const rawOidcIssuerUrl = (process.env.REMONA_OIDC_ISSUER_URL || process.env.OIDC_ISSUER_URL || oidcPreset?.issuerUrl || '').replace(/\/$/, '');
const oidcIssuerUrl = offline && rawOidcIssuerUrl && !isLoopbackUrl(rawOidcIssuerUrl) ? '' : rawOidcIssuerUrl;
const rawS3Endpoint = (process.env.S3_ENDPOINT || process.env.R2_ENDPOINT || '').replace(/\/$/, '');
const s3Allowed = !offline || !rawS3Endpoint || isLoopbackUrl(rawS3Endpoint);
const s3Endpoint = s3Allowed ? rawS3Endpoint : '';
const s3AccessKeyId = s3Allowed ? process.env.S3_ACCESS_KEY_ID || process.env.R2_ACCESS_KEY_ID || '' : '';
const s3SecretAccessKey = s3Allowed ? process.env.S3_SECRET_ACCESS_KEY || process.env.R2_SECRET_ACCESS_KEY || '' : '';
const websiteUrl = String(process.env.REMONA_WEBSITE_URL || '').trim().replace(/\/$/, '');

export const config = {
  root,
  offline,
  /** Allow visitors to supply their own OpenAI-compatible key per demo session (memory only). */
  byoEnabled:
    !offline &&
    !['0', 'false', 'off', 'no'].includes(String(process.env.REMONA_BYO_ENABLED || 'on').toLowerCase()),
  /** Provider selected by default in the public lobby (openai or deepseek). */
  byoDefaultProvider: String(process.env.REMONA_BYO_DEFAULT_PROVIDER || 'openai').trim().toLowerCase() === 'deepseek'
    ? ('deepseek' as const)
    : ('openai' as const),
  port: Number(process.env.PORT || 8787),
  /** Canonical public site URL (for /showcase fallbacks and links when this app hosts only the product). */
  websiteUrl,
  /** Optional booking URL used in follow-up emails and the post-demo CTA; defaults to the website claim page. */
  bookingUrl: String(
    process.env.REMONA_BOOKING_URL || (websiteUrl ? `${websiteUrl}/claim` : '')
  )
    .trim()
    .replace(/\/$/, ''),
  /** Send the recap email automatically when a demo ends (or when an email lead arrives afterwards). */
  autoRecap: ['1', 'true', 'on', 'yes'].includes(String(process.env.REMONA_AUTO_RECAP || '').toLowerCase()),
  /** Optional external TTS worker HTTP service (see src/tts-worker.ts). */
  ttsWorkerUrl: String(process.env.REMONA_TTS_WORKER_URL || '').trim().replace(/\/$/, ''),
  ttsWorkerPort: Math.max(1, Math.min(65535, Number(process.env.REMONA_TTS_WORKER_PORT || 8797))),
  ttsWorkerHost: String(process.env.REMONA_TTS_WORKER_HOST || '127.0.0.1'),
  host: process.env.HOST || '127.0.0.1',
  dataDir,
  databaseUrl: process.env.DATABASE_URL || '',
  /** Fail startup if DATABASE_URL is configured but Postgres is unavailable instead of silently using local JSON. */
  pgRequired: ['1', 'true', 'on', 'yes'].includes(String(process.env.REMONA_PG_REQUIRED || '').toLowerCase()),
  /** Optional generic webhook (also Slack-compatible via `text`) notified on server 5xx errors. */
  alertWebhookUrl: offline ? '' : String(process.env.REMONA_ALERT_WEBHOOK_URL || '').trim(),
  alertMinIntervalMs: Math.max(1000, Number(process.env.REMONA_ALERT_MIN_INTERVAL_MS || 60_000)),
  /** Poll the shared Postgres state row for writes from other instances (0 = off). */
  pgSyncIntervalMs: Math.max(0, Number(process.env.REMONA_PG_SYNC_INTERVAL_MS || 5000)),
  whisperUrl: (process.env.WHISPER_URL || process.env.WHISPER_BASE_URL || 'http://127.0.0.1:8087').replace(/\/$/, ''),
  /** auto = local Whisper first with cloud fallback; local = only WHISPER_URL; openai = OpenAI transcription API first; off = local only. */
  sttCloudProvider: offline ? 'off' : String(process.env.STT_CLOUD_PROVIDER || 'auto').toLowerCase(),
  openaiSttApiKey: offline
    ? ''
    : process.env.OPENAI_STT_API_KEY ||
      (String(process.env.STT_CLOUD_PROVIDER || '').toLowerCase() === 'openai' ? process.env.OPENAI_API_KEY || '' : ''),
  openaiSttBaseUrl: (process.env.OPENAI_STT_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, ''),
  openaiSttModel: process.env.OPENAI_STT_MODEL || 'whisper-1',
  sttHotwords: String(process.env.STT_HOTWORDS || process.env.REMONA_STT_HOTWORDS || '')
    .split(/[,\n]/)
    .map((w) => w.trim())
    .filter(Boolean),
  webDist: path.join(root, 'web', 'dist'),
  chromiumPath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
  publicUrl: (process.env.PUBLIC_URL || '').replace(/\/$/, ''),
  llm: {
    baseUrl: llmBaseUrl,
    apiKey: offline ? '' : process.env.LLM_API_KEY || '',
    model: process.env.LLM_MODEL || 'gpt-4o-mini',
    jsonMode: ['1', 'true', 'on', 'yes'].includes(String(process.env.LLM_JSON_MODE || '').toLowerCase()),
  },
  /** Optional BYO DeepSeek provider (OpenAI-compatible chat completions; no TTS/STT). */
  deepseek: {
    baseUrl: offline ? '' : (process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').replace(/\/$/, ''),
    model: process.env.DEEPSEEK_MODEL || 'deepseek-flash',
  },
  leadWebhookUrl: offline ? '' : process.env.LEAD_WEBHOOK_URL || '',
  changeWebhookUrl: offline ? '' : process.env.CHANGE_WEBHOOK_URL || '',
  hubspotToken: offline ? '' : process.env.HUBSPOT_ACCESS_TOKEN || '',
  hubspotBaseUrl: (process.env.HUBSPOT_API_BASE || 'https://api.hubapi.com').replace(/\/$/, ''),
  pipedriveToken: offline ? '' : process.env.PIPEDRIVE_API_TOKEN || '',
  pipedriveBaseUrl: (
    process.env.PIPEDRIVE_API_BASE ||
    (process.env.PIPEDRIVE_COMPANY_DOMAIN ? `https://${process.env.PIPEDRIVE_COMPANY_DOMAIN}.pipedrive.com` : 'https://api.pipedrive.com')
  ).replace(/\/$/, ''),
  salesforceAccessToken: offline ? '' : process.env.SALESFORCE_ACCESS_TOKEN || '',
  salesforceBaseUrl: (process.env.SALESFORCE_INSTANCE_URL || process.env.SALESFORCE_API_BASE || '').replace(/\/$/, ''),
  salesforceApiVersion: process.env.SALESFORCE_API_VERSION || 'v60.0',
  intercomAccessToken: offline ? '' : process.env.INTERCOM_ACCESS_TOKEN || '',
  intercomBaseUrl: (process.env.INTERCOM_API_BASE || 'https://api.intercom.io').replace(/\/$/, ''),
  mondayApiToken: offline ? '' : process.env.MONDAY_API_TOKEN || '',
  mondayBoardId: process.env.MONDAY_BOARD_ID || '',
  mondayApiUrl: process.env.MONDAY_API_URL || 'https://api.monday.com/v2',
  mondayEmailColumnId: process.env.MONDAY_EMAIL_COLUMN_ID || '',
  authRequired: ['1', 'true', 'on', 'yes'].includes(String(process.env.REMONA_AUTH || process.env.OPENDEMO_AUTH || '').toLowerCase()),
  allowSignup: ['1', 'true', 'on', 'yes'].includes(String(process.env.REMONA_ALLOW_SIGNUP || process.env.OPENDEMO_ALLOW_SIGNUP || '').toLowerCase()),
  passwordResetTtlMinutes: Math.max(5, Number(process.env.REMONA_PASSWORD_RESET_TTL_MINUTES || 30)),
  /** Optional reverse-proxy SSO header (e.g. x-auth-request-email). Empty = off. */
  ssoEmailHeader: String(process.env.REMONA_SSO_EMAIL_HEADER || '').trim().toLowerCase(),
  ssoNameHeader: String(process.env.REMONA_SSO_NAME_HEADER || '').trim().toLowerCase(),
  ssoAutoProvision: ['1', 'true', 'on', 'yes'].includes(String(process.env.REMONA_SSO_AUTO_PROVISION || '').toLowerCase()),
  /** Optional OIDC login for the dashboard (Google, Microsoft, Keycloak, Auth0, etc.). */
  oidc: {
    provider: oidcProvider,
    issuerUrl: oidcIssuerUrl,
    clientId: process.env.REMONA_OIDC_CLIENT_ID || process.env.OIDC_CLIENT_ID || '',
    clientSecret: process.env.REMONA_OIDC_CLIENT_SECRET || process.env.OIDC_CLIENT_SECRET || '',
    label: process.env.REMONA_OIDC_LABEL || oidcPreset?.label || 'Continue with SSO',
    scopes: process.env.REMONA_OIDC_SCOPES || 'openid email profile',
    allowedDomains: String(process.env.REMONA_OIDC_ALLOWED_DOMAINS || '')
      .split(',')
      .map((d) => d.trim().toLowerCase())
      .filter(Boolean),
    autoProvision: !['0', 'false', 'off', 'no'].includes(String(process.env.REMONA_OIDC_AUTO_PROVISION || 'on').toLowerCase()),
  },
  meetingBotEnabled: !['0', 'false', 'off', 'no'].includes(String(process.env.REMONA_MEETING_BOT || 'on').toLowerCase()),
  meetingWorkerMode: String(process.env.REMONA_MEETING_WORKER || 'inline').toLowerCase() === 'external' ? 'external' : 'inline' as 'external' | 'inline',
  meetingWorkerPollMs: Math.max(500, Number(process.env.REMONA_MEETING_WORKER_POLL_MS || 2000)),
  meetingBotIntervalMs: Math.max(500, Number(process.env.REMONA_MEETING_SCHEDULER_INTERVAL_MS || 15_000)),
  meetingBotJoinTimeoutMs: Math.max(1000, Number(process.env.REMONA_MEETING_JOIN_TIMEOUT_MS || 20_000)),
  followupDelayDays: Number.isFinite(Number(process.env.FOLLOWUP_DELAY_DAYS))
    ? Math.max(0, Number(process.env.FOLLOWUP_DELAY_DAYS))
    : 3,
  followupIntervalMs: Math.max(1000, Number(process.env.FOLLOWUP_INTERVAL_MS || 60_000)),
  /** How often the scheduler checks due workspace reports (REMONA_REPORT_INTERVAL_MS, default 5 min). */
  reportIntervalMs: Math.max(1000, Number(process.env.REMONA_REPORT_INTERVAL_MS || 5 * 60_000)),
  /** Scheduled self-heal synthetic monitoring tick (enabled flows only). */
  selfHealIntervalMs: Math.max(1000, Number(process.env.REMONA_SELF_HEAL_INTERVAL_MS || 5 * 60_000)),
  /** Deployment region label used in residency/compliance reports (REMONA_DATA_REGION). */
  dataRegion: String(process.env.REMONA_DATA_REGION || process.env.DATA_REGION || 'self-hosted').trim().slice(0, 60) || 'self-hosted',
  /** SCIM 2.0 bearer token; empty disables SCIM provisioning. */
  scimToken: process.env.REMONA_SCIM_TOKEN || process.env.SCIM_TOKEN || '',
  /** Workspace SCIM provisions users into (defaults to the first workspace). */
  scimTeamId: process.env.REMONA_SCIM_TEAM_ID || '',
  /** Optional custom DNS resolvers (comma-separated host[:port]) for custom domain verification. */
  customDomainDnsServers: String(process.env.REMONA_DNS_SERVERS || '')
    .split(',')
    .map((server) => server.trim())
    .filter(Boolean),
  /** Delete sessions older than this many days (0 = keep forever). */
  retentionDays: Math.max(0, Number(process.env.REMONA_RETENTION_DAYS || process.env.RETENTION_DAYS || 0)),
  retentionIntervalMs: Math.max(60_000, Number(process.env.REMONA_RETENTION_INTERVAL_MS || 6 * 3_600_000)),
  rateLimitEnabled: !['0', 'false', 'off', 'no'].includes(String(process.env.RATE_LIMIT_ENABLED || 'on').toLowerCase()),
  rateLimitSessionsPerMin: Math.max(1, Number(process.env.RATE_LIMIT_SESSIONS_PER_MIN || 60)),
  rateLimitSttPerMin: Math.max(1, Number(process.env.RATE_LIMIT_STT_PER_MIN || 90)),
  rateLimitTtsPerMin: Math.max(1, Number(process.env.RATE_LIMIT_TTS_PER_MIN || 180)),
  rateLimitAuthPerMin: Math.max(1, Number(process.env.RATE_LIMIT_AUTH_PER_MIN || 20)),
  rateLimitLeadsPerMin: Math.max(1, Number(process.env.RATE_LIMIT_LEADS_PER_MIN || 60)),
  rateLimitReviewsPerMin: Math.max(1, Number(process.env.RATE_LIMIT_REVIEWS_PER_MIN || 20)),
  rateLimitPageviewsPerMin: Math.max(1, Number(process.env.RATE_LIMIT_PAGEVIEWS_PER_MIN || 240)),
  rateLimitBackend: String(process.env.RATE_LIMIT_BACKEND || 'memory').toLowerCase() === 'postgres' ? 'postgres' : 'memory',
  slackWebhookUrl: offline ? '' : process.env.SLACK_WEBHOOK_URL || '',
  stripeSecretKey: offline ? '' : process.env.STRIPE_SECRET_KEY || '',
  stripePriceId: offline ? '' : process.env.STRIPE_PRICE_ID || '',
  stripeWebhookSecret: offline ? '' : process.env.STRIPE_WEBHOOK_SECRET || '',
  stripeApiBase: (process.env.STRIPE_API_BASE || 'https://api.stripe.com').replace(/\/$/, ''),
  stripeMeterEventName: process.env.STRIPE_METER_EVENT_NAME || 'remona_demo_minutes',
  /** Separate meter for LLM tokens (sum of prompt + completion tokens across the period). */
  stripeTokenMeterEventName: process.env.STRIPE_TOKEN_METER_EVENT_NAME || 'remona_llm_tokens',
  /** Sync the active member count to the Stripe subscription item quantity. */
  stripeSeatSyncEnabled: !['0', 'false', 'off', 'no'].includes(String(process.env.REMONA_SEAT_SYNC || 'on').toLowerCase()),
  usageReportIntervalMs: Math.max(0, Number(process.env.REMONA_USAGE_REPORT_INTERVAL_MS || 0)),
  /** Optional S3-compatible media mirror/read-through (AWS S3, Cloudflare R2, MinIO). */
  s3: {
    endpoint: s3Endpoint,
    bucket: s3Allowed ? process.env.S3_BUCKET || process.env.R2_BUCKET || '' : '',
    region: process.env.S3_REGION || 'auto',
    accessKeyId: s3AccessKeyId,
    secretAccessKey: s3SecretAccessKey,
    forcePathStyle: !['0', 'false', 'off', 'no'].includes(String(process.env.S3_FORCE_PATH_STYLE || 'on').toLowerCase()),
  },
  resendApiKey: offline ? '' : process.env.RESEND_API_KEY || '',
  resendBaseUrl: (process.env.RESEND_API_BASE || 'https://api.resend.com').replace(/\/$/, ''),
  emailFrom: process.env.EMAIL_FROM || '',
  /** Static API key accepted by /api/v1 and /mcp in addition to keys created in the dashboard. */
  apiKey: process.env.REMONA_API_KEY || process.env.OPENDEMO_API_KEY || '',
  mediaSecret: process.env.REMONA_MEDIA_SECRET || process.env.OPENDEMO_MEDIA_SECRET || '',
  /** inline = render video jobs in the web process; external = only enqueue and let video-worker processes claim them. */
  videoWorkerMode: String(process.env.REMONA_VIDEO_WORKER || 'inline').toLowerCase() === 'external' ? 'external' : 'inline',
  videoWorkerPollMs: Math.max(200, Number(process.env.REMONA_VIDEO_WORKER_POLL_MS || 2000)),
  videoLockStaleMs: Math.max(30_000, Number(process.env.REMONA_VIDEO_LOCK_STALE_MS || 30 * 60_000)),
  /** Local open-source TTS (Piper). No cloud keys needed. */
  tts: {
    mode: (process.env.TTS_ENABLED || 'auto').toLowerCase(), // auto | off | on
    piperBin: process.env.TTS_PIPER_BIN || path.join(root, '.venv-tts', 'bin', 'piper'),
    modelSr:
      process.env.TTS_MODEL_SR ||
      path.join(root, 'models', 'piper', 'sr_RS-serbski_institut-medium.onnx'),
    // Kokoro-82M (Apache-2.0) — preferred English voice, runs through onnxruntime.
    python: process.env.TTS_PYTHON || path.join(root, '.venv-tts', 'bin', 'python'),
    kokoroScript: path.join(root, 'scripts', 'kokoro_tts.py'),
    kokoroModel:
      process.env.TTS_KOKORO_MODEL || path.join(root, 'models', 'kokoro', 'kokoro-v1.0.onnx'),
    kokoroVoices:
      process.env.TTS_KOKORO_VOICES || path.join(root, 'models', 'kokoro', 'voices-v1.0.bin'),
    kokoroVoice: process.env.TTS_ENGLISH_VOICE || 'af_heart',
    kokoroLang: process.env.TTS_ENGLISH_LANG || 'en-us',
    kokoroSpeed: Number(process.env.TTS_ENGLISH_SPEED || 1.0),
    /** Default Kokoro voice + espeak lang per supported language (override with TTS_KOKORO_VOICE_<LANG>). */
    kokoroLanguages: {
      en: { voice: process.env.TTS_ENGLISH_VOICE || 'af_heart', lang: process.env.TTS_ENGLISH_LANG || 'en-us' },
      es: { voice: process.env.TTS_KOKORO_VOICE_ES || 'ef_dora', lang: process.env.TTS_KOKORO_LANG_ES || 'es' },
      fr: { voice: process.env.TTS_KOKORO_VOICE_FR || 'ff_siwis', lang: process.env.TTS_KOKORO_LANG_FR || 'fr-fr' },
      hi: { voice: process.env.TTS_KOKORO_VOICE_HI || 'hf_alpha', lang: process.env.TTS_KOKORO_LANG_HI || 'hi' },
      it: { voice: process.env.TTS_KOKORO_VOICE_IT || 'if_sara', lang: process.env.TTS_KOKORO_LANG_IT || 'it' },
      ja: { voice: process.env.TTS_KOKORO_VOICE_JA || 'jf_alpha', lang: process.env.TTS_KOKORO_LANG_JA || 'ja' },
      pt: { voice: process.env.TTS_KOKORO_VOICE_PT || 'pf_dora', lang: process.env.TTS_KOKORO_LANG_PT || 'pt-br' },
      zh: { voice: process.env.TTS_KOKORO_VOICE_ZH || 'zf_xiaoxiao', lang: process.env.TTS_KOKORO_LANG_ZH || 'cmn' },
    },
    /** Optional cloud TTS for higher quality and wider language coverage. English remains the primary local voice. */
    cloudProvider: offline ? 'off' : (process.env.TTS_CLOUD_PROVIDER || 'auto').toLowerCase(), // auto | elevenlabs | openai | local | off
    cloudFirst: offline ? false : !['0', 'false', 'off', 'no'].includes(String(process.env.TTS_CLOUD_FIRST || 'on').toLowerCase()),
    elevenlabsApiKey: offline ? '' : process.env.ELEVENLABS_API_KEY || '',
    elevenlabsBaseUrl: (process.env.ELEVENLABS_API_BASE || 'https://api.elevenlabs.io').replace(/\/$/, ''),
    elevenlabsModel: process.env.ELEVENLABS_MODEL_ID || 'eleven_multilingual_v2',
    elevenlabsVoice: process.env.ELEVENLABS_VOICE_ID || '21m00Tcm4TlvDq8ikWAM',
    openaiTtsApiKey: offline
      ? ''
      : process.env.OPENAI_TTS_API_KEY ||
        (String(process.env.TTS_CLOUD_PROVIDER || '').toLowerCase() === 'openai' ? process.env.OPENAI_API_KEY || '' : ''),
    openaiTtsBaseUrl: (process.env.OPENAI_TTS_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, ''),
    openaiTtsModel: process.env.OPENAI_TTS_MODEL || 'gpt-4o-mini-tts',
    openaiTtsVoice: process.env.OPENAI_TTS_VOICE || 'alloy',
    openaiTtsInstructions: process.env.OPENAI_TTS_INSTRUCTIONS || '',
    speaker: Number(process.env.TTS_SPEAKER || 0),
    lengthScale: Number(process.env.TTS_LENGTH_SCALE || 0),
    noiseScale: Number(process.env.TTS_NOISE_SCALE || 0.5),
    noiseW: Number(process.env.TTS_NOISE_W_SCALE || 0.333),
    cacheDir: path.join(dataDir, 'audio'),
    voicesDir: path.join(dataDir, 'voices'),
    zipvoiceDir: process.env.ZIPVOICE_DIR || path.join(homeDir, 'projekti', 'zipvoice'),
    zipvoicePython: process.env.ZIPVOICE_PYTHON || path.join(process.env.ZIPVOICE_DIR || path.join(homeDir, 'projekti', 'zipvoice'), '.venv', 'bin', 'python'),
    zipvoiceScript: process.env.ZIPVOICE_SCRIPT || path.join(process.env.ZIPVOICE_DIR || path.join(homeDir, 'projekti', 'zipvoice'), 'run_sr.py'),
    zipvoiceModelDir:
      process.env.ZIPVOICE_MODEL_DIR ||
      path.join(process.env.ZIPVOICE_DIR || path.join(homeDir, 'projekti', 'zipvoice'), 'exp', 'zipvoice_distill_sr'),
    zipvoiceModelName: process.env.ZIPVOICE_MODEL_NAME || 'zipvoice_distill',
    zipvoiceThreads: Number(process.env.ZIPVOICE_THREADS || 4),
    zipvoiceSteps: Number(process.env.ZIPVOICE_STEPS || 4),
    zipvoiceGuidance: Number(process.env.ZIPVOICE_GUIDANCE || 3.0),
    // RVC voice conversion (Kokoro base voice -> uploaded RVC .pth model).
    rvcDir: process.env.RVC_DIR || path.join(homeDir, 'projekti', 'rvc'),
    rvcPython: process.env.RVC_PYTHON || path.join(process.env.RVC_DIR || path.join(homeDir, 'projekti', 'rvc'), '.venv', 'bin', 'python'),
    rvcScript: process.env.RVC_SCRIPT || path.join(process.env.RVC_DIR || path.join(homeDir, 'projekti', 'rvc'), 'infer', 'cli.py'),
    rvcF0Method: process.env.RVC_F0_METHOD || 'rmvpe',
    rvcIndexRate: Number(process.env.RVC_INDEX_RATE || 0.75),
  },
};
