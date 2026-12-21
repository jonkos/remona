import React from 'react';
import { Orb } from './Orb';

type PublicFlow = {
  id: string;
  token: string;
  slug?: string | null;
  name: string;
  product: string;
  goal?: string;
  opening?: string;
  headline?: string;
  presenter?: string;
  language?: string;
  direction?: 'ltr' | 'rtl';
  askEmail?: boolean;
  theme?: string;
  ctaLabel?: string;
  ctaUrl?: string;
  bookingUrl?: string;
  maxMinutes?: number;
  status?: string;
  mode?: string;
  starters?: string[];
  links?: { label: string; url: string }[];
  branches?: { id: string; label: string; description?: string; task?: string }[];
  qualify?: { questions: string[]; ready_when?: string; ready_link?: string; other_link?: string } | null;
  consent?: { required: boolean; text: string; version: string };
  branding?: {
    brandName?: string;
    logoUrl?: string;
    primaryColor?: string;
    accentColor?: string;
    supportEmail?: string;
    hidePoweredBy?: boolean;
  };
};

type ChatMsg = { role: 'user' | 'assistant'; text: string };

type ByoProvider = 'openai' | 'deepseek';
type ByoProviderInfo = {
  id: ByoProvider;
  label: string;
  llm?: boolean;
  tts?: boolean;
  stt?: boolean;
  note?: string;
};

type AgentStatus = 'starting' | 'ready' | 'thinking' | 'paused' | 'ended' | 'error';

function BrandMark({ branding }: { branding?: PublicFlow['branding'] }) {
  if (branding?.logoUrl) {
    return (
      <>
        <img className="od-brand-logo" src={branding.logoUrl} alt="" />
        <span>{branding.brandName || 'Remona'}</span>
      </>
    );
  }
  if (branding?.brandName && branding.brandName !== 'Remona') {
    return (
      <>
        <span className="od-logo-dot" />
        <span>{branding.brandName}</span>
      </>
    );
  }
  return <img className="od-logo-img" src="/logo.svg" alt="Remona" />;
}

const LANGUAGES: { code: string; label: string; speech: string }[] = [
  { code: 'en', label: 'English', speech: 'en-US' },
  { code: 'sr', label: 'Srpski', speech: 'sr-RS' },
  { code: 'de', label: 'Deutsch', speech: 'de-DE' },
  { code: 'fr', label: 'Français', speech: 'fr-FR' },
  { code: 'es', label: 'Español', speech: 'es-ES' },
  { code: 'it', label: 'Italiano', speech: 'it-IT' },
  { code: 'pt', label: 'Português', speech: 'pt-PT' },
  { code: 'nl', label: 'Nederlands', speech: 'nl-NL' },
  { code: 'pl', label: 'Polski', speech: 'pl-PL' },
  { code: 'cs', label: 'Čeština', speech: 'cs-CZ' },
  { code: 'sk', label: 'Slovenčina', speech: 'sk-SK' },
  { code: 'hu', label: 'Magyar', speech: 'hu-HU' },
  { code: 'ro', label: 'Română', speech: 'ro-RO' },
  { code: 'bg', label: 'Български', speech: 'bg-BG' },
  { code: 'hr', label: 'Hrvatski', speech: 'hr-HR' },
  { code: 'sl', label: 'Slovenščina', speech: 'sl-SI' },
  { code: 'ru', label: 'Русский', speech: 'ru-RU' },
  { code: 'uk', label: 'Українська', speech: 'uk-UA' },
  { code: 'tr', label: 'Türkçe', speech: 'tr-TR' },
  { code: 'el', label: 'Ελληνικά', speech: 'el-GR' },
  { code: 'he', label: 'עברית', speech: 'he-IL' },
  { code: 'ar', label: 'العربية', speech: 'ar-SA' },
  { code: 'hi', label: 'हिन्दी', speech: 'hi-IN' },
  { code: 'ja', label: '日本語', speech: 'ja-JP' },
  { code: 'ko', label: '한국어', speech: 'ko-KR' },
  { code: 'zh', label: '中文', speech: 'zh-CN' },
  { code: 'sv', label: 'Svenska', speech: 'sv-SE' },
  { code: 'da', label: 'Dansk', speech: 'da-DK' },
  { code: 'fi', label: 'Suomi', speech: 'fi-FI' },
  { code: 'no', label: 'Norsk', speech: 'nb-NO' },
  { code: 'id', label: 'Bahasa Indonesia', speech: 'id-ID' },
  { code: 'vi', label: 'Tiếng Việt', speech: 'vi-VN' },
  { code: 'th', label: 'ไทย', speech: 'th-TH' },
];

function speechLocale(code: string): string {
  return LANGUAGES.find((l) => l.code === code)?.speech || code || 'en-US';
}

function baseLang(code: string): string {
  return (code || 'en').toLowerCase().replace('_', '-').split('-')[0];
}

function langShort(code: string): string {
  return (code || 'en').toUpperCase();
}

type UrlContext = {
  embed: boolean;
  askEmail: boolean;
  visitor: { id?: string; email?: string; name?: string; company?: string };
  source: Record<string, string>;
  page: string;
  linkCode: string;
  team: boolean;
  language: string;
};

function readUrlContext(): UrlContext {
  const params = new URLSearchParams(window.location.search);
  const embed = params.get('embed') === '1';
  const visitor: UrlContext['visitor'] = {};
  const uid = params.get('uid');
  const email = params.get('email');
  const name = params.get('name');
  const company = params.get('company');
  if (uid) visitor.id = uid;
  if (email) visitor.email = email;
  if (name) visitor.name = name;
  if (company) visitor.company = company;
  const linkCode = params.get('remona_link') || '';
  const team = params.get('team') === '1';
  const language = params.get('lang') || params.get('language') || '';
  const reserved = new Set(['embed', 'ask_email', 'uid', 'email', 'name', 'company', 'page', 'remona_link', 'team', 'lang', 'language']);
  const source: Record<string, string> = {};
  params.forEach((value, key) => {
    if (reserved.has(key)) return;
    if (key.startsWith('tag_')) {
      source[key.slice(4)] = value;
    } else {
      source[key] = value;
    }
  });
  const page = params.get('page') || (embed ? '' : document.referrer || '');
  return { embed, askEmail: params.get('ask_email') === '1', visitor, source, page, linkCode, team, language };
}

function wsBase() {
  return `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}`;
}

function formatTime(sec: number) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const value = String(reader.result || '');
      const comma = value.indexOf(',');
      resolve(comma >= 0 ? value.slice(comma + 1) : value);
    };
    reader.onerror = () => reject(reader.error || new Error('Could not read audio'));
    reader.readAsDataURL(blob);
  });
}

export function Widget({ flowKey }: { flowKey: string }) {
  const urlCtxRef = React.useRef<UrlContext | null>(null);
  if (!urlCtxRef.current) urlCtxRef.current = readUrlContext();
  const urlCtx = urlCtxRef.current;

  const [flow, setFlow] = React.useState<PublicFlow | null>(null);
  const [sessionId, setSessionId] = React.useState('');
  const [phase, setPhase] = React.useState<'lobby' | 'call' | 'done'>('lobby');
  const [selectedBranch, setSelectedBranch] = React.useState('');
  const [frame, setFrame] = React.useState('');
  const [hotspots, setHotspots] = React.useState<Array<{ id: string; label: string; x: number; y: number; w: number; h: number }>>([]);
  const [messages, setMessages] = React.useState<ChatMsg[]>([]);
  const [agentStatus, setAgentStatus] = React.useState<AgentStatus>('starting');
  const [errorMsg, setErrorMsg] = React.useState('');
  const [fatal, setFatal] = React.useState('');
  const [input, setInput] = React.useState('');
  const [listening, setListening] = React.useState(false);
  const [transcribing, setTranscribing] = React.useState(false);
  const [sttEnabled, setSttEnabled] = React.useState(false);
  const [streamingText, setStreamingText] = React.useState('');
  const [interimText, setInterimText] = React.useState('');
  const [speaking, setSpeaking] = React.useState(false);
  const [muted, setMuted] = React.useState(false);
  const [paused, setPaused] = React.useState(false);
  const [handoffBusy, setHandoffBusy] = React.useState(false);
  const [handoffSent, setHandoffSent] = React.useState(false);
  const [handoffBookingUrl, setHandoffBookingUrl] = React.useState('');
  const [language, setLanguage] = React.useState('en');
  const [byoKey, setByoKey] = React.useState('');
  const [byoProvider, setByoProvider] = React.useState<ByoProvider>('openai');
  const [byoProviders, setByoProviders] = React.useState<ByoProviderInfo[]>([]);
  const [byoEnabled, setByoEnabled] = React.useState(false);
  const [email, setEmail] = React.useState(urlCtx.visitor.email || '');
  const [emailError, setEmailError] = React.useState('');
  const [consentGiven, setConsentGiven] = React.useState(false);
  const [elapsed, setElapsed] = React.useState(0);
  const [callStartedAt, setCallStartedAt] = React.useState<number | null>(null);
  const [cursor, setCursor] = React.useState<{ x: number; y: number; click: boolean; at: number } | null>(null);
  const [wsReady, setWsReady] = React.useState(false);
  const [fontScale, setFontScale] = React.useState(1);
  const [pttMode, setPttMode] = React.useState(() => {
    try {
      return window.localStorage.getItem('remona_ptt') === '1';
    } catch {
      return false;
    }
  });
  const [vadSensitivity, setVadSensitivity] = React.useState<'low' | 'normal' | 'high'>(() => {
    try {
      const v = window.localStorage.getItem('remona_vad');
      return v === 'low' || v === 'high' ? v : 'normal';
    } catch {
      return 'normal';
    }
  });
  const [rating, setRating] = React.useState(0);
  const [ratingSent, setRatingSent] = React.useState(false);
  const [answers, setAnswers] = React.useState<Record<number, string>>({});
  const [answersSent, setAnswersSent] = React.useState(false);
  const [wasReady, setWasReady] = React.useState(false);
  const [leadForm, setLeadForm] = React.useState({
    name: urlCtx.visitor.name || '',
    email: urlCtx.visitor.email || '',
    note: '',
  });
  const [leadSent, setLeadSent] = React.useState(false);
  const [leadError, setLeadError] = React.useState('');
  const [ttsInfo, setTtsInfo] = React.useState<{
    enabled?: boolean;
    engine?: string;
    engines?: string[];
    languages?: string[];
    voices?: Record<string, string>;
    voice?: string;
    cloud?: { provider?: string | null; configured?: boolean };
  } | null>(null);

  const flowRef = React.useRef<PublicFlow | null>(null);
  const audioRef = React.useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = React.useRef<AudioContext | null>(null);
  const levelRafRef = React.useRef<number | null>(null);
  const audioLevelRef = React.useRef(0);
  const speakSeqRef = React.useRef(0);
  const sayIdRef = React.useRef('');
  const lastSpeechTextRef = React.useRef('');
  const audioQueueRef = React.useRef<Array<{ url: string; objectUrl?: string }>>([]);
  const audioDoneRef = React.useRef(true);
  const ttsInfoRef = React.useRef<{ enabled?: boolean; languages?: string[]; voice?: string } | null>(null);
  const sttInfoRef = React.useRef<{ enabled?: boolean; configured?: boolean; engine?: string } | null>(null);
  const wsRef = React.useRef<WebSocket | null>(null);
  const recRef = React.useRef<any>(null);
  const micModeRef = React.useRef<'browser' | 'whisper' | null>(null);
  const micStreamRef = React.useRef<MediaStream | null>(null);
  const micCtxRef = React.useRef<AudioContext | null>(null);
  const micAnalyserRef = React.useRef<AnalyserNode | null>(null);
  const vadRafRef = React.useRef<number | null>(null);
  const vadDataRef = React.useRef<Uint8Array | null>(null);
  const micRecorderRef = React.useRef<MediaRecorder | null>(null);
  const micChunksRef = React.useRef<Blob[]>([]);
  const micRecordingRef = React.useRef(false);
  const micActiveRef = React.useRef(false);
  const speechStartedAtRef = React.useRef(0);
  const lastSpeechAtRef = React.useRef(0);
  const bargeInSentRef = React.useRef(false);
  const transcribingRef = React.useRef(false);
  const partialTimerRef = React.useRef<number | null>(null);
  const partialBusyRef = React.useRef(false);
  const lastPartialTextRef = React.useRef('');
  const sessionIdRef = React.useRef('');
  const byoKeyRef = React.useRef('');
  const byoProviderRef = React.useRef<ByoProvider>('openai');
  const visitorRef = React.useRef(urlCtx.visitor);
  const languageRef = React.useRef('en');
  const mutedRef = React.useRef(false);
  const pausedRef = React.useRef(false);
  const speakingRef = React.useRef(false);
  const agentStatusRef = React.useRef<AgentStatus>('starting');
  const phaseRef = React.useRef<'lobby' | 'call' | 'done'>('lobby');
  const callStartedAtRef = React.useRef<number | null>(null);
  const shellRef = React.useRef<HTMLDivElement | null>(null);
  const imgWrapRef = React.useRef<HTMLDivElement | null>(null);
  const bottomRef = React.useRef<HTMLDivElement | null>(null);
  const startCallRef = React.useRef<(withMic: boolean) => void | Promise<void>>(() => {});
  const endCallRef = React.useRef<() => void>(() => {});
  const sendMessageRef = React.useRef<(text: string) => void>(() => {});
  const cursorTimerRef = React.useRef<number | null>(null);
  const pttModeRef = React.useRef(false);
  const pttHoldingRef = React.useRef(false);
  const vadSensitivityRef = React.useRef<'low' | 'normal' | 'high'>('normal');

  React.useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);
  React.useEffect(() => {
    byoKeyRef.current = byoKey;
  }, [byoKey]);
  React.useEffect(() => {
    byoProviderRef.current = byoProvider;
  }, [byoProvider]);
  React.useEffect(() => {
    if (phase === 'done') {
      byoKeyRef.current = '';
      setByoKey('');
    }
  }, [phase]);
  React.useEffect(() => {
    languageRef.current = language;
  }, [language]);
  React.useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);
  React.useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);
  React.useEffect(() => {
    speakingRef.current = speaking;
  }, [speaking]);
  React.useEffect(() => {
    agentStatusRef.current = agentStatus;
  }, [agentStatus]);

  const stopListening = React.useCallback(() => {
    try {
      recRef.current?.stop?.();
    } catch {
      /* ignore */
    }
    recRef.current = null;
    if (vadRafRef.current !== null) {
      cancelAnimationFrame(vadRafRef.current);
      vadRafRef.current = null;
    }
    try {
      const rec = micRecorderRef.current;
      if (rec) {
        rec.ondataavailable = null;
        rec.onstop = null;
        if (rec.state !== 'inactive') rec.stop();
      }
    } catch {
      /* ignore */
    }
    micRecorderRef.current = null;
    micRecordingRef.current = false;
    micChunksRef.current = [];
    try {
      micStreamRef.current?.getTracks().forEach((t) => t.stop());
    } catch {
      /* ignore */
    }
    micStreamRef.current = null;
    try {
      void micCtxRef.current?.close?.();
    } catch {
      /* ignore */
    }
    micCtxRef.current = null;
    micAnalyserRef.current = null;
    if (partialTimerRef.current !== null) {
      window.clearInterval(partialTimerRef.current);
      partialTimerRef.current = null;
    }
    partialBusyRef.current = false;
    lastPartialTextRef.current = '';
    micActiveRef.current = false;
    micModeRef.current = null;
    transcribingRef.current = false;
    setTranscribing(false);
    setInterimText('');
    setListening(false);
  }, []);

  React.useEffect(() => {
    pttModeRef.current = pttMode;
    try {
      window.localStorage.setItem('remona_ptt', pttMode ? '1' : '0');
    } catch {
      /* ignore */
    }
    if (pttMode) stopListening();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pttMode]);

  React.useEffect(() => {
    vadSensitivityRef.current = vadSensitivity;
    try {
      window.localStorage.setItem('remona_vad', vadSensitivity);
    } catch {
      /* ignore */
    }
  }, [vadSensitivity]);

  const stopLevelLoop = React.useCallback(() => {
    if (levelRafRef.current !== null) {
      cancelAnimationFrame(levelRafRef.current);
      levelRafRef.current = null;
    }
    audioLevelRef.current = 0;
  }, []);

  const ensureAudioContext = React.useCallback(() => {
    const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!AC) return null;
    try {
      if (!audioCtxRef.current) audioCtxRef.current = new AC();
      void audioCtxRef.current.resume?.().catch(() => {});
      return audioCtxRef.current;
    } catch {
      return null;
    }
  }, []);

  const startLevelLoop = React.useCallback((audio: HTMLAudioElement) => {
    try {
      const ctx = ensureAudioContext();
      if (!ctx) return;
      // createMediaElementSource may only be called once per audio element.
      const source = ctx.createMediaElementSource(audio);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;
      source.connect(analyser);
      analyser.connect(ctx.destination);
      const data = new Uint8Array(analyser.frequencyBinCount);
      if (levelRafRef.current !== null) cancelAnimationFrame(levelRafRef.current);
      const loop = () => {
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        audioLevelRef.current = Math.min(1, (sum / data.length / 255) * 2.4);
        if (audioRef.current === audio) {
          levelRafRef.current = requestAnimationFrame(loop);
        } else {
          levelRafRef.current = null;
          audioLevelRef.current = 0;
        }
      };
      levelRafRef.current = requestAnimationFrame(loop);
    } catch {
      /* fall back to the orb's synthetic voice movement */
    }
  }, [ensureAudioContext]);

  const stopSpeaking = React.useCallback(() => {
    speakSeqRef.current += 1;
    sayIdRef.current = '';
    audioQueueRef.current.forEach((item) => {
      if (item.objectUrl) URL.revokeObjectURL(item.objectUrl);
    });
    audioQueueRef.current = [];
    audioDoneRef.current = true;
    const audio = audioRef.current;
    audioRef.current = null;
    if (audio) {
      try {
        audio.onended = null;
        audio.onerror = null;
        audio.onplay = null;
        audio.pause();
        audio.src = '';
      } catch {
        /* ignore */
      }
    }
    stopLevelLoop();
    try {
      window.speechSynthesis?.cancel();
    } catch {
      /* ignore */
    }
    setSpeaking(false);
  }, [stopLevelLoop]);

  const speakBrowser = React.useCallback((text: string, langBase: string) => {
    if (mutedRef.current || !('speechSynthesis' in window)) return;
    const synth = window.speechSynthesis;
    const voices = synth.getVoices?.() || [];
    const wanted = speechLocale(languageRef.current).toLowerCase();
    const norm = (v: SpeechSynthesisVoice) => (v.lang || '').toLowerCase().replace('_', '-');
    const sameLang = voices.filter((v) => norm(v).startsWith(langBase));
    let voice = sameLang.find((v) => norm(v) === wanted) || sameLang[0];
    if (!voice && langBase === 'en') {
      voice = voices.find((v) => norm(v).startsWith('en'));
    }
    // Never read Serbian (or another non-English language) with an English voice.
    if (!voice) return;
    try {
      synth.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.voice = voice;
      u.lang = voice.lang;
      u.onstart = () => setSpeaking(true);
      u.onend = () => setSpeaking(false);
      u.onerror = () => setSpeaking(false);
      synth.speak(u);
    } catch {
      /* ignore */
    }
  }, []);

  const playNext = (seq: number) => {
      if (seq !== speakSeqRef.current) return;
      if (mutedRef.current || phaseRef.current !== 'call') {
        audioQueueRef.current = [];
        setSpeaking(false);
        return;
      }
      const next = audioQueueRef.current.shift();
      if (!next) {
        stopLevelLoop();
        setSpeaking(false);
        return;
      }
      try {
        const audio = new Audio(next.url);
        audioRef.current = audio;
        audio.onplay = () => setSpeaking(true);
        const finish = () => {
          if (next.objectUrl) URL.revokeObjectURL(next.objectUrl);
          if (audioRef.current === audio) {
            audioRef.current = null;
            if (seq === speakSeqRef.current) playNext(seq);
          }
        };
        audio.onended = finish;
        audio.onerror = finish;
        startLevelLoop(audio);
        void audio.play().catch(finish);
      } catch {
        if (next.objectUrl) URL.revokeObjectURL(next.objectUrl);
        if (seq === speakSeqRef.current) playNext(seq);
      }
  };

  const beginSpeech = React.useCallback(
    (text: string, sayId: string, audioUrl?: string) => {
      if (mutedRef.current) return;
      speakSeqRef.current += 1;
      const seq = speakSeqRef.current;
      sayIdRef.current = sayId;
      audioQueueRef.current.forEach((item) => {
        if (item.objectUrl) URL.revokeObjectURL(item.objectUrl);
      });
      audioQueueRef.current = [];
      audioDoneRef.current = !audioUrl;
      const current = audioRef.current;
      audioRef.current = null;
      if (current) {
        try {
          current.onended = null;
          current.onerror = null;
          current.onplay = null;
          current.pause();
          current.src = '';
        } catch {
          /* ignore */
        }
      }
      stopLevelLoop();
      try {
        window.speechSynthesis?.cancel();
      } catch {
        /* ignore */
      }
      setSpeaking(false);

      const langBase = baseLang(languageRef.current);
      const tts = ttsInfoRef.current;
      if (!audioUrl) {
        if (!(tts?.languages || []).includes(langBase)) {
          speakBrowser(text, langBase);
          return;
        }
        // Server-side TTS is available but this message arrived without audio
        // (synthesis failed). Fall back to one browser request for the text.
        const run = async () => {
          try {
            const res = await fetch('/api/tts', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                text,
                language: languageRef.current,
                flow: flowKey,
                ...(byoKeyRef.current.trim()
                  ? { byoKey: byoKeyRef.current.trim(), byoProvider: byoProviderRef.current }
                  : {}),
              }),
            });
            if (!res.ok) throw new Error(`TTS ${res.status}`);
            const blob = await res.blob();
            const objectUrl = URL.createObjectURL(blob);
            if (seq !== speakSeqRef.current || mutedRef.current) {
              URL.revokeObjectURL(objectUrl);
              return;
            }
            audioQueueRef.current.push({ url: objectUrl, objectUrl });
            playNext(seq);
          } catch {
            if (seq === speakSeqRef.current && !mutedRef.current) speakBrowser(text, langBase);
          }
        };
        void run();
        return;
      }
      audioQueueRef.current.push({ url: audioUrl });
      playNext(seq);
    },
    [playNext, speakBrowser, stopLevelLoop]
  );

  const speak = React.useCallback(
    (text: string, sayId: string, audioUrl?: string) => {
      beginSpeech(text, sayId, audioUrl);
    },
    [beginSpeech]
  );

  React.useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((h) => {
        const t = h?.tts || null;
        ttsInfoRef.current = t;
        setTtsInfo(t);
        const stt = h?.stt || null;
        sttInfoRef.current = stt;
        setSttEnabled(Boolean(stt?.enabled));
        setByoEnabled(Boolean(h?.byo?.enabled));
        const providers: ByoProviderInfo[] = Array.isArray(h?.byo?.providers)
          ? h.byo.providers.filter((p: any) => p && (p.id === 'openai' || p.id === 'deepseek'))
          : [];
        setByoProviders(providers);
        const defaultProvider: ByoProvider =
          providers.find((p) => p.id === h?.byo?.defaultProvider)?.id ||
          providers.find((p) => p.id === h?.byo?.provider)?.id ||
          providers[0]?.id ||
          'openai';
        setByoProvider(defaultProvider);
        byoProviderRef.current = defaultProvider;
      })
      .catch(() => {
        /* keep browser voice */
      });
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    setFatal('');
    setErrorMsg('');
    setMessages([]);
    setStreamingText('');
    setFrame('');
    setHotspots([]);
    setPhase('lobby');
    phaseRef.current = 'lobby';
    setSelectedBranch('');
    setConsentGiven(false);
    setByoKey('');
    byoKeyRef.current = '';
    setAgentStatus('starting');

    (async () => {
      try {
        const infoParams = new URLSearchParams();
        if (urlCtx.language) infoParams.set('lang', urlCtx.language);
        if (urlCtx.linkCode) infoParams.set('remona_link', urlCtx.linkCode);
        if (urlCtx.source.exp) infoParams.set('exp', urlCtx.source.exp);
        if (urlCtx.source.sig) infoParams.set('sig', urlCtx.source.sig);
        const infoQuery = infoParams.toString();
        const infoRes = await fetch(`/api/d/${encodeURIComponent(flowKey)}${infoQuery ? `?${infoQuery}` : ''}`);
        const info = await infoRes.json();
        if (!infoRes.ok) throw new Error(info.error || `HTTP ${infoRes.status}`);
        if (cancelled) return;
        const f = info.flow as PublicFlow;
        setFlow(f);
        flowRef.current = f;
        const lang = f.language || urlCtx.language || 'en';
        setLanguage(lang);
        languageRef.current = lang;

        const sessionRes = await fetch(`/api/d/${encodeURIComponent(flowKey)}/sessions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            visitor: visitorRef.current,
            source: urlCtx.source,
            page: urlCtx.page,
            language: lang,
            linkCode: urlCtx.linkCode,
            team: urlCtx.team,
          }),
        });
        const sessionData = await sessionRes.json();
        if (!sessionRes.ok) throw new Error(sessionData.error || `HTTP ${sessionRes.status}`);
        if (cancelled) return;
        setSessionId(sessionData.session.id);
        sessionIdRef.current = sessionData.session.id;
        if (sessionData.flow) {
          const variantFlowData = sessionData.flow as PublicFlow;
          setFlow(variantFlowData);
          flowRef.current = variantFlowData;
        }

        const ws = new WebSocket(`${wsBase()}${sessionData.wsUrl}`);
        wsRef.current = ws;
        ws.onopen = () => setWsReady(true);
        ws.onmessage = (ev) => {
          let msg: any;
          try {
            msg = JSON.parse(ev.data);
          } catch {
            return;
          }
          if (msg.type === 'frame' && typeof msg.data === 'string') {
            setFrame(`data:${msg.mime || 'image/jpeg'};base64,${msg.data}`);
            setHotspots(Array.isArray(msg.hotspots) ? msg.hotspots : []);
          } else if (msg.type === 'cursor' && typeof msg.x === 'number') {
            setCursor({ x: msg.x, y: msg.y, click: Boolean(msg.click), at: Date.now() });
            if (cursorTimerRef.current) window.clearTimeout(cursorTimerRef.current);
            cursorTimerRef.current = window.setTimeout(() => setCursor(null), 2200);
          } else if (msg.type === 'state') {
            const st = String(msg.status || '');
            if (st === 'starting') setAgentStatus('starting');
            else if (st === 'ready') {
              setAgentStatus('ready');
              setStreamingText('');
            } else if (st === 'thinking') setAgentStatus('thinking');
            else if (st === 'paused') setAgentStatus('paused');
            else if (st === 'ended') {
              setAgentStatus('ended');
              setStreamingText('');
              setPhase('done');
              phaseRef.current = 'done';
              stopListening();
              setPaused(false);
              stopSpeaking();
            } else if (st === 'error') {
              setAgentStatus('error');
              setStreamingText('');
              setErrorMsg(String(msg.message || 'Agent error'));
            }
          } else if (msg.type === 'assistant_delta' && typeof msg.text === 'string') {
            setStreamingText(msg.text);
            setInterimText('');
          } else if (msg.type === 'assistant_message' && typeof msg.text === 'string') {
            const text = msg.text;
            const sayId = typeof msg.sayId === 'string' ? msg.sayId : '';
            lastSpeechTextRef.current = text;
            setStreamingText('');
            setInterimText('');
            setMessages((prev) => [...prev, { role: 'assistant', text }]);
            if (micModeRef.current === 'whisper') cancelMicUtterance();
            else stopListening();
            speak(text, sayId, msg.audioUrl);
          } else if (msg.type === 'audio_part' && typeof msg.url === 'string') {
            if (String(msg.sayId || '') === sayIdRef.current && !mutedRef.current) {
              audioQueueRef.current.push({ url: msg.url });
              if (!audioRef.current) playNext(speakSeqRef.current);
            }
          } else if (msg.type === 'audio_done') {
            if (String(msg.sayId || '') === sayIdRef.current) {
              audioDoneRef.current = true;
              if (speakSeqRef.current > 0 && !audioRef.current && audioQueueRef.current.length === 0) {
                setSpeaking(false);
              }
            }
          } else if (msg.type === 'error') {
            setAgentStatus('error');
            setErrorMsg(String(msg.message || 'Error'));
          }
        };
        ws.onclose = () => {
          setWsReady(false);
          if (phaseRef.current === 'call') {
            setPhase('done');
            phaseRef.current = 'done';
          }
          stopSpeaking();
          setAgentStatus((s) => (s === 'error' ? 'error' : 'ended'));
        };
        ws.onerror = () => {
          setErrorMsg('Connection to the agent was lost.');
        };
      } catch (err) {
        if (!cancelled) setFatal(String((err as Error)?.message || err));
      }
    })();

    return () => {
      cancelled = true;
      stopListening();
      stopSpeaking();
      try {
        wsRef.current?.send(JSON.stringify({ type: 'end' }));
      } catch {
        /* ignore */
      }
      try {
        wsRef.current?.close();
      } catch {
        /* ignore */
      }
      wsRef.current = null;
      if (cursorTimerRef.current) window.clearTimeout(cursorTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flowKey]);

  React.useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, agentStatus]);

  // Tell a parent page which phase the demo is in (embed protocol).
  React.useEffect(() => {
    if (!window.parent || window.parent === window) return;
    try {
      window.parent.postMessage({ remona: 'phase', phase }, '*');
      window.parent.postMessage({ opendemo: 'phase', phase }, '*');
      window.parent.postMessage({ cedric: 'phase', phase }, '*');
    } catch {
      /* ignore */
    }
  }, [phase]);

  const transcribePartial = async (blob: Blob) => {
    if (!blob || blob.size < 300 || partialBusyRef.current) return;
    partialBusyRef.current = true;
    try {
      const base64 = await blobToBase64(blob);
      const res = await fetch('/api/stt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audio: base64,
          mime: blob.type || 'audio/webm',
          language: languageRef.current,
          flow: flowKey,
          ...(byoKeyRef.current.trim()
            ? { byoKey: byoKeyRef.current.trim(), byoProvider: byoProviderRef.current }
            : {}),
        }),
      });
      if (!res.ok) return;
      const data = await res.json();
      const text = String(data.text || '').trim();
      if (text && micRecordingRef.current) {
        lastPartialTextRef.current = text;
        setInterimText(text);
      }
    } catch {
      /* partial transcripts are best-effort */
    } finally {
      partialBusyRef.current = false;
    }
  };

  const transcribeBlob = async (blob: Blob) => {
    if (!blob || blob.size < 300 || transcribingRef.current) return;
    transcribingRef.current = true;
    setTranscribing(true);
    setErrorMsg('');
    try {
      const base64 = await blobToBase64(blob);
      const res = await fetch('/api/stt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audio: base64,
          mime: blob.type || 'audio/webm',
          language: languageRef.current,
          flow: flowKey,
          ...(byoKeyRef.current.trim()
            ? { byoKey: byoKeyRef.current.trim(), byoProvider: byoProviderRef.current }
            : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `STT ${res.status}`);
      const text = String(data.text || '').trim();
      if (text) {
        lastPartialTextRef.current = '';
        setInterimText('');
        sendMessageRef.current(text);
      } else {
        setErrorMsg('I did not catch that — please try again.');
      }
    } catch (err) {
      if (lastPartialTextRef.current) {
        const fallback = lastPartialTextRef.current;
        lastPartialTextRef.current = '';
        setInterimText('');
        sendMessageRef.current(fallback);
      } else {
        setInterimText('');
        setErrorMsg(`Transcription failed: ${(err as Error).message}`);
      }
    } finally {
      transcribingRef.current = false;
      setTranscribing(false);
    }
  };

  const cancelMicUtterance = React.useCallback(() => {
    const rec = micRecorderRef.current;
    if (rec) {
      try {
        rec.ondataavailable = null;
        rec.onstop = null;
        if (rec.state !== 'inactive') rec.stop();
      } catch {
        /* ignore */
      }
    }
    if (partialTimerRef.current !== null) {
      window.clearInterval(partialTimerRef.current);
      partialTimerRef.current = null;
    }
    partialBusyRef.current = false;
    lastPartialTextRef.current = '';
    micRecorderRef.current = null;
    micRecordingRef.current = false;
    micChunksRef.current = [];
    speechStartedAtRef.current = 0;
    lastSpeechAtRef.current = 0;
    bargeInSentRef.current = false;
    setInterimText('');
    if (!micActiveRef.current) setListening(false);
  }, []);

  const startWhisperUtterance = () => {
    if (micRecordingRef.current || !micStreamRef.current) return;
    const MR = (window as any).MediaRecorder;
    if (!MR) return;
    const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
    const mimeType = candidates.find((m) => !MR.isTypeSupported || MR.isTypeSupported(m)) || '';
    let rec: MediaRecorder;
    try {
      rec = mimeType ? new MR(micStreamRef.current, { mimeType }) : new MR(micStreamRef.current);
    } catch {
      return;
    }
    micChunksRef.current = [];
    rec.ondataavailable = (e: BlobEvent) => {
      if (e.data && e.data.size) micChunksRef.current.push(e.data);
    };
    rec.onstop = () => {
      if (partialTimerRef.current !== null) {
        window.clearInterval(partialTimerRef.current);
        partialTimerRef.current = null;
      }
      const chunks = micChunksRef.current;
      micChunksRef.current = [];
      const blob = new Blob(chunks, { type: rec.mimeType || mimeType || 'audio/webm' });
      micRecorderRef.current = null;
      micRecordingRef.current = false;
      speechStartedAtRef.current = 0;
      lastSpeechAtRef.current = 0;
      bargeInSentRef.current = false;
      if (blob.size > 300) void transcribeBlob(blob);
    };
    micRecorderRef.current = rec;
    micRecordingRef.current = true;
    lastPartialTextRef.current = '';
    setInterimText('');
    try {
      rec.start();
    } catch {
      micRecordingRef.current = false;
      micRecorderRef.current = null;
      return;
    }
    if (partialTimerRef.current !== null) window.clearInterval(partialTimerRef.current);
    partialTimerRef.current = window.setInterval(() => {
      if (!micRecordingRef.current || !micChunksRef.current.length || partialBusyRef.current) return;
      const live = new Blob([...micChunksRef.current], {
        type: micRecorderRef.current?.mimeType || mimeType || 'audio/webm',
      });
      if (live.size > 300) void transcribePartial(live);
    }, 1200);
  };

  const processVad = () => {
    const analyser = micAnalyserRef.current;
    const data = vadDataRef.current;
    if (!analyser || !data || !micActiveRef.current || micModeRef.current !== 'whisper') return;
    if (pausedRef.current || phaseRef.current !== 'call') return;
    analyser.getByteTimeDomainData(data);
    let sum = 0;
    for (let i = 0; i < data.length; i++) {
      const v = (data[i] - 128) / 128;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / data.length);
    const now = Date.now();
    const agentBusy = speakingRef.current || agentStatusRef.current === 'thinking';
    const sensitivity = vadSensitivityRef.current;
    const mult = sensitivity === 'high' ? 0.58 : sensitivity === 'low' ? 1.65 : 1;
    const threshold = (agentBusy ? 0.065 : 0.03) * mult;
    const isSpeech = rms > threshold;
    if (isSpeech) {
      lastSpeechAtRef.current = now;
      if (!speechStartedAtRef.current) speechStartedAtRef.current = now;
      if (agentBusy && !bargeInSentRef.current && now - speechStartedAtRef.current >= 280) {
        // Automatic voice barge-in: stop the current spoken turn before the
        // utterance is even transcribed, then let the recorder capture it.
        bargeInSentRef.current = true;
        stopSpeaking();
        try {
          wsRef.current?.send(JSON.stringify({ type: 'interrupt' }));
        } catch {
          /* ignore */
        }
      }
      if (!micRecordingRef.current && now - speechStartedAtRef.current >= 70) {
        startWhisperUtterance();
      }
    } else if (micRecordingRef.current && lastSpeechAtRef.current) {
      if (pttModeRef.current) return;
      const speechDuration = now - speechStartedAtRef.current;
      // Adaptive end-of-speech: a longer utterance can finish a bit quicker,
      // while short commands get a little more room for natural pauses.
      const silenceLimit = speechDuration > 2500 ? 700 : 1050;
      if (now - lastSpeechAtRef.current > silenceLimit) {
        const rec = micRecorderRef.current;
        if (rec && rec.state !== 'inactive') {
          try {
            rec.stop();
          } catch {
            /* ignore */
          }
        }
      }
    }
  };

  const startWhisperMic = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (phaseRef.current !== 'call' || pausedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      micStreamRef.current = stream;
      micActiveRef.current = true;
      micModeRef.current = 'whisper';
      speechStartedAtRef.current = 0;
      lastSpeechAtRef.current = 0;
      bargeInSentRef.current = false;
      setListening(true);
      setErrorMsg('');
      const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
      if (AC) {
        const ctx = new AC();
        micCtxRef.current = ctx;
        void ctx.resume?.().catch(() => {});
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        analyser.smoothingTimeConstant = 0.6;
        source.connect(analyser);
        micAnalyserRef.current = analyser;
        vadDataRef.current = new Uint8Array(analyser.fftSize);
        const loop = () => {
          if (!micActiveRef.current || micModeRef.current !== 'whisper') return;
          processVad();
          vadRafRef.current = requestAnimationFrame(loop);
        };
        vadRafRef.current = requestAnimationFrame(loop);
      } else {
        // No WebAudio analyser: still record short chunks? fall back to browser mic.
        stopListening();
        startListening();
      }
    } catch (err) {
      micActiveRef.current = false;
      micModeRef.current = null;
      setListening(false);
      setErrorMsg(`Microphone is not available (${(err as Error)?.message || err}). You can type your replies.`);
    }
  };

  const startMic = async () => {
    if (phaseRef.current !== 'call' || pausedRef.current) return;
    if (micActiveRef.current || recRef.current) return;
    ensureAudioContext();
    const providerInfo = byoProviders.find((p) => p.id === byoProvider);
    if (
      (sttInfoRef.current?.enabled || Boolean(byoEnabled && byoKey.trim() && providerInfo?.stt)) &&
      navigator.mediaDevices?.getUserMedia &&
      typeof (window as any).MediaRecorder !== 'undefined'
    ) {
      await startWhisperMic();
      return;
    }
    startListening();
  };

  const startPushToTalk = async () => {
    if (!pttModeRef.current) return;
    pttHoldingRef.current = true;
    if (!micActiveRef.current && !recRef.current) await startMic();
  };

  const releasePushToTalk = () => {
    if (!pttModeRef.current && !pttHoldingRef.current) return;
    pttHoldingRef.current = false;
    if (vadRafRef.current !== null) {
      cancelAnimationFrame(vadRafRef.current);
      vadRafRef.current = null;
    }
    const rec = micRecorderRef.current;
    if (micModeRef.current === 'whisper' && rec && micRecordingRef.current) {
      if (partialTimerRef.current !== null) {
        window.clearInterval(partialTimerRef.current);
        partialTimerRef.current = null;
      }
      try {
        if (rec.state !== 'inactive') rec.stop();
      } catch {
        /* ignore */
      }
      // Let MediaRecorder deliver data/onstop, then release the microphone hardware.
      window.setTimeout(() => {
        try {
          micStreamRef.current?.getTracks().forEach((t) => t.stop());
        } catch {
          /* ignore */
        }
        micStreamRef.current = null;
        try {
          void micCtxRef.current?.close?.();
        } catch {
          /* ignore */
        }
        micCtxRef.current = null;
        micAnalyserRef.current = null;
        vadDataRef.current = null;
        micActiveRef.current = false;
        micModeRef.current = null;
        setListening(false);
      }, 150);
      return;
    }
    stopListening();
  };

  const startListening = React.useCallback(() => {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      setErrorMsg('This browser does not support the microphone. You can type your replies.');
      return;
    }
    if (recRef.current) {
      try {
        recRef.current.stop?.();
      } catch {
        /* ignore */
      }
    }
    try {
      const rec = new SR();
      rec.lang = speechLocale(languageRef.current);
      rec.interimResults = false;
      rec.continuous = false;
      rec.maxAlternatives = 1;
      rec.onresult = (e: any) => {
        let text = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          text += e.results[i][0].transcript;
        }
        text = text.trim();
        if (text) {
          sendMessageRef.current(text);
          setInput('');
        }
      };
      rec.onend = () => {
        setListening(false);
        recRef.current = null;
      };
      rec.onerror = () => {
        setListening(false);
        recRef.current = null;
      };
      recRef.current = rec;
      micModeRef.current = 'browser';
      rec.start();
      setListening(true);
      setErrorMsg('');
    } catch (err) {
      setListening(false);
      setErrorMsg(String((err as Error)?.message || err));
    }
  }, []);

  const sendMessage = (raw: string) => {
    const text = raw.trim();
    if (!text) return;
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    // Barge-in: if the agent is speaking/thinking, stop local playback and
    // interrupt the current turn before queuing the visitor's message.
    if (speakingRef.current || agentStatusRef.current === 'thinking') {
      stopSpeaking();
      try {
        ws.send(JSON.stringify({ type: 'interrupt' }));
      } catch {
        /* ignore */
      }
    }
    setMessages((prev) => [...prev, { role: 'user', text }]);
    ws.send(JSON.stringify({ type: 'user_message', text }));
    setInput('');
  };
  sendMessageRef.current = sendMessage;

  const postParentEvent = (event: string, payload: Record<string, unknown> = {}) => {
    if (!window.parent || window.parent === window) return;
    try {
      window.parent.postMessage(
        { remona: 'event', opendemo: 'event', event, ...payload },
        '*'
      );
    } catch {
      /* ignore */
    }
  };

  const startCall = async (withMic: boolean) => {
    const f = flowRef.current;
    const ws = wsRef.current;
    if (!f || !ws || ws.readyState !== WebSocket.OPEN) {
      setErrorMsg('The demo is not ready yet — one moment.');
      return;
    }
    if (f.consent?.required && !consentGiven) {
      setErrorMsg('Please confirm the recording consent to start the demo.');
      return;
    }
    const typedEmail = email.trim();
    if ((f.askEmail || urlCtx.askEmail) && !visitorRef.current.email && !typedEmail) {
      setEmailError('Enter your email before starting the demo.');
      return;
    }
    if (typedEmail && typedEmail !== visitorRef.current.email) {
      visitorRef.current = { ...visitorRef.current, email: typedEmail };
    }
    setEmailError('');
    const trimmedByoKey = byoKey.trim();
    const providerLabel =
      byoProviders.find((p) => p.id === byoProvider)?.label ||
      (byoProvider === 'deepseek' ? 'DeepSeek' : 'OpenAI');
    if (
      trimmedByoKey &&
      (!byoEnabled || trimmedByoKey.length < 8 || trimmedByoKey.length > 512 || /\s/.test(trimmedByoKey))
    ) {
      setErrorMsg(`Enter a valid ${providerLabel} API key, or leave it empty for the scripted demo.`);
      return;
    }
    if (f.consent?.required && sessionIdRef.current) {
      try {
        const res = await fetch(`/api/sessions/${encodeURIComponent(sessionIdRef.current)}/consent`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            purpose: 'recording',
            ...(visitorRef.current.email ? { email: visitorRef.current.email } : {}),
            ...(visitorRef.current.name ? { name: visitorRef.current.name } : {}),
            ...(visitorRef.current.company ? { company: visitorRef.current.company } : {}),
            statement: f.consent.text,
            version: f.consent.version,
          }),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          setErrorMsg(data.error || 'Could not record your consent. Please try again.');
          return;
        }
      } catch {
        setErrorMsg('Could not record your consent. Please try again.');
        return;
      }
      if (ws.readyState !== WebSocket.OPEN) {
        setErrorMsg('The demo disconnected while recording consent. Reload and try again.');
        return;
      }
    }
    // Unlock audio + create the analyser context inside the Start click gesture.
    ensureAudioContext();
    const now = Date.now();
    callStartedAtRef.current = now;
    setCallStartedAt(now);
    setElapsed(0);
    setPhase('call');
    phaseRef.current = 'call';
    setPaused(false);
    pausedRef.current = false;
    const branch = selectedBranch || f.branches?.[0]?.id || '';
    ws.send(
      JSON.stringify({
        type: 'start',
        visitor: visitorRef.current,
        language: languageRef.current,
        ...(branch ? { branch } : {}),
        ...(trimmedByoKey ? { byoKey: trimmedByoKey, byoProvider } : {}),
      })
    );
    if (withMic) void startMic();
  };
  startCallRef.current = startCall;

  const requestHandoff = async () => {
    if (!sessionId || handoffBusy || handoffSent) return;
    setHandoffBusy(true);
    setErrorMsg('');
    try {
      const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/handoff`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'visitor_clicked' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setHandoffSent(true);
      setHandoffBookingUrl(String(data.bookingUrl || data.brief?.bookingUrl || ''));
      postParentEvent('handoff.requested', { reason: 'visitor_clicked' });
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: data.bookingUrl || data.brief?.bookingUrl
            ? 'I have notified the team. Someone will pick this up and follow up with you — the conversation is saved so you do not need to repeat it. You can also book a time that works for you below.'
            : 'I have notified the team. Someone will pick this up and follow up with you — the conversation is saved so you do not need to repeat it.',
        },
      ]);
    } catch (err) {
      setErrorMsg(String((err as Error)?.message || err));
    } finally {
      setHandoffBusy(false);
    }
  };

  const endCall = () => {
    stopListening();
    stopSpeaking();
    setPaused(false);
    pausedRef.current = false;
    byoKeyRef.current = '';
    setByoKey('');
    try {
      wsRef.current?.send(JSON.stringify({ type: 'end' }));
    } catch {
      /* ignore */
    }
  };
  endCallRef.current = endCall;

  // Parent page can start or identify the visitor (embed protocol).
  React.useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      const d = ev.data || {};
      if (d.remona === 'identify' || d.opendemo === 'identify' || d.cedric === 'identify') {
        const u = d.user || {};
        visitorRef.current = {
          ...visitorRef.current,
          ...(u.uid ? { id: String(u.uid) } : {}),
          ...(u.email ? { email: String(u.email) } : {}),
          ...(u.name ? { name: String(u.name) } : {}),
          ...(u.company ? { company: String(u.company) } : {}),
        };
        if (u.email) setEmail(String(u.email));
        if (wsRef.current?.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'identify', visitor: visitorRef.current }));
        }
      } else if (d.remona === 'start' || d.opendemo === 'start' || d.cedric === 'start') {
        startCallRef.current(false);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  React.useEffect(() => {
    if (phase !== 'call' || !callStartedAt) return;
    const timer = window.setInterval(() => {
      const started = callStartedAtRef.current;
      if (!started) return;
      const e = Math.floor((Date.now() - started) / 1000);
      setElapsed(e);
      const f = flowRef.current;
      if (f && e >= (f.maxMinutes || 8) * 60) {
        endCallRef.current();
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase, callStartedAt]);

  const toggleMic = () => {
    if (phaseRef.current !== 'call' || pausedRef.current) return;
    if (micActiveRef.current || recRef.current) {
      stopListening();
      return;
    }
    if (speakingRef.current || agentStatusRef.current === 'thinking') {
      stopSpeaking();
      try {
        wsRef.current?.send(JSON.stringify({ type: 'interrupt' }));
      } catch {
        /* ignore */
      }
    }
    void startMic();
  };

  const togglePause = () => {
    if (phaseRef.current !== 'call') return;
    const next = !pausedRef.current;
    pausedRef.current = next;
    setPaused(next);
    if (next) {
      stopListening();
      stopSpeaking();
    }
    try {
      wsRef.current?.send(JSON.stringify({ type: 'pause', paused: next }));
    } catch {
      /* ignore */
    }
  };

  const toggleMute = () => {
    const next = !mutedRef.current;
    mutedRef.current = next;
    setMuted(next);
    if (next) stopSpeaking();
  };

  const onFullscreen = () => {
    try {
      if (document.fullscreenElement) {
        void document.exitFullscreen();
      } else if (shellRef.current) {
        void shellRef.current.requestFullscreen();
      }
    } catch {
      /* ignore */
    }
  };

  const onFrameClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (phase !== 'call' || !frame) return;
    const el = e.currentTarget;
    const rect = el.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;
    if (x < 0 || x > 1 || y < 0 || y > 1) return;
    setCursor({ x, y, click: true, at: Date.now() });
    try {
      wsRef.current?.send(JSON.stringify({ type: 'visitor_click', x, y }));
    } catch {
      /* ignore */
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (listening) stopListening();
    sendMessage(input);
  };

  const submitRating = async (value: number) => {
    setRating(value);
    setRatingSent(true);
    try {
      const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/rating`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rating: value }),
      });
      if (res.ok) postParentEvent('rating.submitted', { rating: value });
    } catch {
      /* ignore */
    }
  };

  const submitLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!leadForm.email.includes('@')) {
      setLeadError('Enter a valid email.');
      return;
    }
    setLeadError('');
    try {
      const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/lead`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(leadForm),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      visitorRef.current = { ...visitorRef.current, email: leadForm.email, name: leadForm.name || undefined };
      setLeadSent(true);
      postParentEvent('lead.submitted', {
        lead: {
          email: leadForm.email,
          ...(leadForm.name ? { name: leadForm.name } : {}),
          ...(leadForm.note ? { note: leadForm.note } : {}),
        },
      });
    } catch (err) {
      setLeadError(String((err as Error)?.message || err));
    }
  };

  const submitAnswers = async (e: React.FormEvent) => {
    e.preventDefault();
    const questions = flow?.qualify?.questions || [];
    const list = questions.map((question, i) => ({ question, answer: (answers[i] || '').trim() }));
    if (list.some((a) => !a.answer)) return;
    const numbers = list
      .flatMap((a) => (a.answer.match(/\d[\d.,]*/g) || []).map((n) => Number(n.replace(/[.,]/g, ''))))
      .filter((n) => Number.isFinite(n));
    const ruleNums = (flow?.qualify?.ready_when || '').match(/\d[\d.,]*/g)?.map((n) => Number(n.replace(/[.,]/g, ''))) || [];
    const threshold = ruleNums.length ? Math.max(...ruleNums) : null;
    const ready = threshold !== null ? numbers.some((n) => n >= threshold) : list.every((a) => a.answer.length > 0);
    try {
      await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/answers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answers: list, ready }),
      });
    } catch {
      /* ignore */
    }
    setWasReady(ready);
    setAnswersSent(true);
  };

  const readyLinkLabel = flow?.qualify?.ready_link || '';
  const otherLinkLabel = flow?.qualify?.other_link || '';

  const branding = flow?.branding;
  const brandStyle = {
    fontSize: `${fontScale}em`,
    ...(branding?.primaryColor ? { '--accent': branding.primaryColor, '--accent-hover': branding.primaryColor } : {}),
    ...(branding?.accentColor ? { '--od-accent': branding.accentColor, '--od-accent-2': branding.accentColor } : {}),
  } as React.CSSProperties;

  if (fatal) {
    return (
      <div className="od-page od-error-page" style={brandStyle}>
        <div className="od-glass od-error-card">
          <div className="od-logo">
            <BrandMark branding={branding} />
          </div>
          <h1>Demo is temporarily unavailable</h1>
          <p>{fatal}</p>
        </div>
      </div>
    );
  }

  const agentReady = wsReady && agentStatus === 'ready';
  const activeByoProvider = byoProviders.find((p) => p.id === byoProvider);
  const activeByoLabel = activeByoProvider?.label || (byoProvider === 'deepseek' ? 'DeepSeek' : 'OpenAI');
  const activeByoNote =
    activeByoProvider?.note ||
    'Held in memory only for this session; never saved or logged. Leave empty to use the zero-cost scripted demo.';
  const sttAvailableNow =
    sttEnabled || Boolean(byoEnabled && byoKey.trim() && activeByoProvider?.stt);
  const primaryCtaHref = flow?.ctaUrl || flow?.bookingUrl || '';
  const primaryCtaLabel = flow?.ctaLabel || (primaryCtaHref ? 'Book a time' : '');
  const statusLabel = paused
    ? 'Paused'
    : transcribing
      ? 'Transcribing…'
      : agentStatus === 'starting'
        ? 'Starting…'
        : speaking
          ? 'Speaking'
          : listening
            ? 'Listening…'
            : agentStatus === 'thinking'
              ? 'Thinking…'
              : 'Ready';
  const orbState: 'idle' | 'speaking' | 'thinking' | 'listening' | 'paused' = paused
    ? 'paused'
    : speaking
      ? 'speaking'
      : agentStatus === 'thinking'
        ? 'thinking'
        : listening
          ? 'listening'
          : 'idle';

  const latestAssistant = [...messages].reverse().find((m) => m.role === 'assistant')?.text || '';

  const rtl = ['ar', 'he', 'fa', 'ur', 'yi'].includes(baseLang(language));
  return (
    <div className={`od-page od-phase-${phase} ${urlCtx.embed ? 'od-embedded' : ''}`} style={brandStyle} dir={rtl ? 'rtl' : 'ltr'} lang={language}>
      {phase === 'lobby' && (
        <div className="od-lobby">
          <div className="od-lobby-top">
            <div className="od-logo">
              <BrandMark branding={branding} />
            </div>
            <LanguageSelect
              value={language}
              onChange={(v) => {
                setLanguage(v);
                languageRef.current = v;
                if (wsRef.current?.readyState === WebSocket.OPEN) {
                  wsRef.current.send(JSON.stringify({ type: 'language', language: v }));
                }
              }}
            />
          </div>
          <div className="od-lobby-card od-glass">
            <Orb state={orbState} size="lg" levelRef={audioLevelRef} />
            <div className="od-kicker">{flow?.presenter || 'Remona agent'}</div>
            <h1>
              {flow?.headline ||
                `Let ${flow?.presenter || 'the demo agent'} show you around ${flow?.product || flow?.name || 'the product'}`}
            </h1>
            {flow?.product && <p className="od-product">{flow.product}</p>}
            {flow?.branches && flow.branches.length > 0 && (
              <div className="od-branches" role="radiogroup" aria-label="Choose what the demo should show">
                {flow.branches.map((branch) => {
                  const active = (selectedBranch || flow.branches?.[0]?.id) === branch.id;
                  return (
                    <button
                      key={branch.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      className={`od-branch ${active ? 'on' : ''}`}
                      onClick={() => setSelectedBranch(branch.id)}
                    >
                      <span className="od-branch-label">{branch.label}</span>
                      {branch.description && <span className="od-branch-desc">{branch.description}</span>}
                      {branch.task && <span className="od-branch-task">{branch.task}</span>}
                    </button>
                  );
                })}
              </div>
            )}
            <div className="od-lobby-visual">
              {frame ? (
                <img src={frame} alt="Product preview" />
              ) : (
                <div className="od-lobby-loading">
                  <span className="od-spinner" />
                  {agentStatus === 'starting' ? 'Preparing the live browser and product…' : 'Browser is ready'}
                </div>
              )}
            </div>
            {errorMsg && <div className="od-inline-error">{errorMsg}</div>}
            {(flow?.askEmail || urlCtx.askEmail) && !visitorRef.current.email && (
              <div className="od-email-row">
                <input
                  type="email"
                  autoComplete="email"
                  placeholder="Work email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setEmailError('');
                  }}
                  aria-label="Email"
                />
                {emailError && <div className="od-inline-error">{emailError}</div>}
              </div>
            )}
            {flow?.consent?.required && (
              <label className="od-consent">
                <input
                  type="checkbox"
                  checked={consentGiven}
                  onChange={(e) => {
                    setConsentGiven(e.target.checked);
                    if (e.target.checked) setErrorMsg('');
                  }}
                />
                <span>{flow.consent.text}</span>
              </label>
            )}
            {byoEnabled && (
              <div className="od-byo-row">
                {byoProviders.length > 1 && (
                  <div className="od-byo-provider">
                    <label htmlFor="od-byo-provider">API provider</label>
                    <select
                      id="od-byo-provider"
                      value={byoProvider}
                      onChange={(e) => {
                        const next: ByoProvider = e.target.value === 'deepseek' ? 'deepseek' : 'openai';
                        setByoProvider(next);
                        byoProviderRef.current = next;
                        setByoKey('');
                        byoKeyRef.current = '';
                        if (errorMsg && /API key/i.test(errorMsg)) setErrorMsg('');
                      }}
                    >
                      {byoProviders.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label} — {p.tts && p.stt ? 'LLM + cloud voice' : 'LLM + browser voice'}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <label htmlFor="od-byo-key">
                  Bring your own {activeByoLabel} API key <span>(optional, this session only)</span>
                </label>
                <input
                  id="od-byo-key"
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="sk-…"
                  value={byoKey}
                  onChange={(e) => {
                    setByoKey(e.target.value);
                    byoKeyRef.current = e.target.value;
                    if (errorMsg && /API key/i.test(errorMsg)) setErrorMsg('');
                  }}
                />
                <p>
                  {activeByoNote} Held in memory only for this session; never saved or logged. Leave empty to use
                  the zero-cost scripted demo.
                </p>
              </div>
            )}
            <div className="od-lobby-actions">
              <button
                type="button"
                className="od-btn od-btn-primary"
                disabled={!agentReady || Boolean(flow?.consent?.required && !consentGiven)}
                onClick={() => void startCall(true)}
              >
                {agentReady ? '▶ Start the demo' : 'Preparing demo…'}
              </button>
              <button
                type="button"
                className="od-btn od-btn-ghost"
                disabled={!agentReady || Boolean(flow?.consent?.required && !consentGiven)}
                onClick={() => void startCall(false)}
              >
                Start without a microphone
              </button>
            </div>
            <p className="od-disclosure">
              {flow?.presenter || 'The demo agent'} is an AI agent. Your microphone is used for the call, and the
              conversation is saved as text so the team can follow up.
              {ttsInfo?.languages?.includes(baseLang(language))
                ? ` · Voice: local neural TTS (${
                    baseLang(language) === 'en' && ttsInfo.engines?.includes('kokoro')
                      ? 'Kokoro'
                      : 'Piper'
                  }, ${ttsInfo.voices?.[baseLang(language)] || ttsInfo.voice || ''})`
                : ttsInfo?.cloud?.configured
                  ? ` · Voice: cloud TTS (${ttsInfo.cloud.provider})`
                  : ' · Voice: browser'}
            </p>
            {(branding?.supportEmail || !branding?.hidePoweredBy) && (
              <p className="od-powered">
                {branding?.supportEmail && (
                  <>
                    Questions? <a href={`mailto:${branding.supportEmail}`}>{branding.supportEmail}</a>
                  </>
                )}
                {branding?.supportEmail && !branding?.hidePoweredBy ? ' · ' : ''}
                {!branding?.hidePoweredBy ? 'Powered by Remona' : ''}
              </p>
            )}
          </div>
        </div>
      )}

      {phase === 'call' && (
        <div className="od-call">
          <div className="od-call-top">
            <div className="od-logo">
              <BrandMark branding={branding} />
            </div>
            <div className="od-call-top-right">
              <span className="od-call-title">{flow?.product || flow?.name}</span>
              <LanguageSelect
                value={language}
                compact
                onChange={(v) => {
                  setLanguage(v);
                  languageRef.current = v;
                  try {
                    wsRef.current?.send(JSON.stringify({ type: 'language', language: v }));
                  } catch {
                    /* ignore */
                  }
                }}
              />
            </div>
          </div>
          <div className="od-call-grid" ref={shellRef}>
            <div className="od-screen-card od-glass">
              <div className="od-screen" ref={imgWrapRef} onClick={onFrameClick} title="Click in the product to help him">
                {frame ? (
                  <img src={frame} alt="Live product screen" draggable={false} />
                ) : (
                  <div className="od-screen-placeholder">
                    <span className="od-spinner" />
                    <span>Loading the live screen…</span>
                  </div>
                )}
                {hotspots.map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    className="od-hotspot"
                    title={h.label}
                    aria-label={h.label}
                    style={{
                      left: `${h.x * 100}%`,
                      top: `${h.y * 100}%`,
                      width: `${h.w * 100}%`,
                      height: `${h.h * 100}%`,
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      try {
                        wsRef.current?.send(JSON.stringify({ type: 'hotspot', id: h.id }));
                      } catch {
                        /* ignore */
                      }
                    }}
                  />
                ))}
                {cursor && (
                  <div
                    className={`od-cursor ${cursor.click ? 'click' : ''}`}
                    style={{ left: `${cursor.x * 100}%`, top: `${cursor.y * 100}%` }}
                    key={cursor.at}
                  >
                    <span />
                  </div>
                )}
                <div className="od-screen-hint">You can click in the product too — he picks up from there.</div>
              </div>
            </div>

            <aside className="od-panel od-glass">
              <div className="od-panel-head">
                <Orb state={orbState} size="sm" levelRef={audioLevelRef} />
                <div className="od-panel-id">
                  <div className="od-panel-name">{flow?.presenter || 'Remona'}</div>
                  <div
                    className={`od-panel-status ${agentStatus === 'thinking' || transcribing ? 't-shimmer' : ''}`}
                    data-text={statusLabel}
                  >
                    {statusLabel}
                  </div>
                </div>
                <div className="od-panel-tools">
                  <span className="od-timer">{formatTime(elapsed)}</span>
                  <button type="button" className="od-icon-btn" title="Full screen" onClick={onFullscreen}>
                    ⛶
                  </button>
                </div>
              </div>

              <div className="od-log">
                {messages.length === 0 && (
                  <div className="od-typing-note">
                    {agentStatus === 'thinking' ? (
                      <span className="t-shimmer" data-text="Working on it…">Working on it…</span>
                    ) : (
                      'Say or type what you want to see.'
                    )}
                  </div>
                )}
                {messages.map((m, i) => (
                  <div key={i} className={`od-bubble ${m.role}`}>
                    {m.role === 'assistant' && i === 0 ? (
                      <div className="od-voice-card">
                        <div className="od-voice-who">
                          {flow?.presenter || 'Agent'}
                          {speaking ? ' · Speaking' : ''}
                        </div>
                        <div className="od-voice-text">{m.text}</div>
                      </div>
                    ) : (
                      <div>{m.text}</div>
                    )}
                  </div>
                ))}
                {agentStatus === 'thinking' && streamingText && (
                  <div className="od-bubble assistant od-streaming">{streamingText}</div>
                )}
                {agentStatus === 'thinking' && !streamingText && (
                  <div className="od-bubble assistant od-thinking">
                    <span className="od-dots">
                      <i />
                      <i />
                      <i />
                    </span>
                  </div>
                )}
                {messages.length <= 1 && (flow?.starters || []).length > 0 && agentStatus === 'ready' && !paused && (
                  <div className="od-starters">
                    {flow!.starters!.map((s) => (
                      <button
                        key={s}
                        type="button"
                        className="od-starter"
                        onClick={() => {
                          if (listening) stopListening();
                          sendMessage(s);
                        }}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                )}
                {transcribing && (
                  <div className="od-listening-note">
                    <span className="od-pulse-dot" /> Transcribing speech…
                  </div>
                )}
                {listening && !transcribing && (
                  <div className="od-listening-note">
                    <span className="od-pulse-dot" />{' '}
                    {interimText
                      ? `I hear: ${interimText}`
                      : `Listening — speak, or click “Type instead” below and type.${
                          sttAvailableNow ? ' (Whisper prepoznaje govor)' : ''
                        }`}
                  </div>
                )}
                {errorMsg && <div className="od-inline-error">{errorMsg}</div>}
                <div ref={bottomRef} />
              </div>

              {paused && (
                <div className="od-paused-banner">
                  Paused — click ▶ in the bar below to continue.
                </div>
              )}
            </aside>
          </div>

          <div className="od-mic-wrap">
            {latestAssistant && <div className="od-now-saying">{latestAssistant}</div>}
            <form className="od-mic-pill" onSubmit={submit}>
              <input
                value={input}
                onChange={(e) => {
                  if (listening) stopListening();
                  setInput(e.target.value);
                }}
                placeholder={
                  transcribing
                    ? 'Transcribing…'
                    : pttMode
                      ? 'Hold the microphone button to talk, or type here'
                      : listening
                        ? 'Listening… or type here'
                        : 'Type to reply'
                }
                aria-label="Type to reply"
                disabled={agentStatus === 'ended'}
              />
              <button type="submit" className="od-mic-btn od-send-btn" title="Send" aria-label="Send" disabled={!input.trim()}>
                ↑
              </button>
              <button
                type="button"
                className={`od-mic-btn ${listening || (pttMode && pttHoldingRef.current) ? 'od-active' : ''}`}
                title={pttMode ? 'Hold to talk (push-to-talk)' : listening ? 'Stop microphone' : 'Talk to the agent'}
                aria-label="Microphone"
                onClick={pttMode ? undefined : toggleMic}
                onPointerDown={
                  pttMode
                    ? (e) => {
                        e.preventDefault();
                        void startPushToTalk();
                      }
                    : undefined
                }
                onPointerUp={
                  pttMode
                    ? (e) => {
                        e.preventDefault();
                        releasePushToTalk();
                      }
                    : undefined
                }
                onPointerLeave={pttMode ? () => { if (pttHoldingRef.current) releasePushToTalk(); } : undefined}
                onPointerCancel={pttMode ? () => { if (pttHoldingRef.current) releasePushToTalk(); } : undefined}
                disabled={paused}
              >
                🎤
              </button>
              <button
                type="button"
                className={`od-mic-btn ${listening ? 'od-active' : ''}`}
                title="Type instead"
                aria-label="Type instead"
                onClick={() => {
                  stopListening();
                  document.querySelector<HTMLInputElement>('.od-mic-pill input')?.focus();
                }}
              >
                ⌨
              </button>
              <button
                type="button"
                className={`od-mic-btn ${paused ? 'od-active' : ''}`}
                title={paused ? 'Resume the demo' : 'Pause the demo'}
                aria-label="Pause the demo"
                onClick={togglePause}
              >
                {paused ? '▶' : '⏸'}
              </button>
              <button
                type="button"
                className={`od-mic-btn ${muted ? 'od-active' : ''}`}
                title={muted ? 'Unmute' : 'Mute'}
                aria-label="Mute"
                onClick={toggleMute}
              >
                {muted ? '🔇' : '🔊'}
              </button>
              <button type="button" className="od-mic-btn od-end-btn" title="End" aria-label="End" onClick={endCall}>
                ✕
              </button>
            </form>
            <div className="od-mic-sub">
              <button
                type="button"
                className="od-text-btn"
                onClick={() => void requestHandoff()}
                disabled={handoffBusy || handoffSent}
                title="Ask a person from the team to join or follow up"
              >
                {handoffSent ? 'Human notified ✓' : handoffBusy ? 'Notifying…' : 'Talk to a human'}
              </button>
              {handoffSent && handoffBookingUrl && (
                <a className="od-text-btn" href={handoffBookingUrl} target="_blank" rel="noreferrer">
                  Book a time ↗
                </a>
              )}
              <button
                type="button"
                className="od-text-btn"
                onClick={() => {
                  setFontScale((f) => (f >= 1.3 ? 1 : Math.round((f + 0.1) * 10) / 10));
                }}
                title="Change text size"
              >
                Aa
              </button>
              <button
                type="button"
                className="od-text-btn"
                onClick={() =>
                  setVadSensitivity((v) => (v === 'normal' ? 'high' : v === 'high' ? 'low' : 'normal'))
                }
                title="Voice activity detection sensitivity (high = quieter speech, low = noisy room)"
              >
                VAD: {vadSensitivity}
              </button>
              <button
                type="button"
                className={`od-text-btn ${pttMode ? 'od-active' : ''}`}
                onClick={() => setPttMode((v) => !v)}
                title="Push-to-talk: hold the microphone button to speak"
              >
                PTT: {pttMode ? 'on' : 'off'}
              </button>
              <span className="od-mic-hint">AI agent · {sttAvailableNow ? 'Whisper STT' : 'browser voice'} · conversation saved as text</span>
            </div>
          </div>
        </div>
      )}

      {phase === 'done' && (
        <div className="od-done">
          <div className="od-done-card od-glass">
            <div className="od-logo">
              <BrandMark branding={branding} />
            </div>
            <div className="od-done-icon">✓</div>
            <h1>Thanks for watching the demo</h1>
            <p className="od-done-sub">
              {flow?.presenter || 'The agent'} has ended the call
              {elapsed > 0 ? ` (${formatTime(elapsed)})` : ''}. The conversation is saved.
            </p>

            {!visitorRef.current.email && !leadSent && (
              <form className="od-lead-form" onSubmit={submitLead}>
                <div className="od-done-title">Leave your details so we can follow up</div>
                <div className="od-lead-row">
                  <input
                    placeholder="Name"
                    value={leadForm.name}
                    onChange={(e) => setLeadForm({ ...leadForm, name: e.target.value })}
                  />
                  <input
                    required
                    type="email"
                    placeholder="you@company.com"
                    value={leadForm.email}
                    onChange={(e) => setLeadForm({ ...leadForm, email: e.target.value })}
                  />
                </div>
                <input
                  placeholder="What are you interested in? (optional)"
                  value={leadForm.note}
                  onChange={(e) => setLeadForm({ ...leadForm, note: e.target.value })}
                />
                {leadError && <div className="od-inline-error">{leadError}</div>}
                <button className="od-btn od-btn-primary" type="submit">
                  Send
                </button>
              </form>
            )}
            {visitorRef.current.email && (
              <div className="od-lead-ok">
                CONTACT: {visitorRef.current.email}
              </div>
            )}

            {flow?.qualify?.questions?.length ? (
              !answersSent ? (
                <form className="od-qualify" onSubmit={submitAnswers}>
                  <div className="od-done-title">A few more questions</div>
                  {flow.qualify.questions.map((q, i) => (
                    <label key={i} className="od-qualify-row">
                      <span>{q}</span>
                      <input
                        required
                        value={answers[i] || ''}
                        onChange={(e) => setAnswers({ ...answers, [i]: e.target.value })}
                      />
                    </label>
                  ))}
                  <button className="od-btn od-btn-ghost" type="submit">
                    Send answers
                  </button>
                </form>
              ) : (
                <div className="od-lead-ok">Thanks for the answers!</div>
              )
            ) : null}

            <div className="od-rating">
              <div className="od-done-title">How was the demo?</div>
              <div className="od-stars" role="group" aria-label="Rating">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    className={`od-star ${rating >= n ? 'on' : ''}`}
                    onClick={() => void submitRating(n)}
                    aria-label={`${n} star${n > 1 ? 's' : ''}`}
                  >
                    ★
                  </button>
                ))}
              </div>
              {ratingSent && <div className="od-muted-note">Thanks for the rating!</div>}
            </div>

            <div className="od-done-actions">
              {primaryCtaLabel && primaryCtaHref && (
                <a className="od-btn od-btn-primary" href={primaryCtaHref} target="_blank" rel="noreferrer">
                  {primaryCtaLabel}
                </a>
              )}
              {!(primaryCtaLabel && primaryCtaHref) &&
                (flow?.links || []).map((l) => (
                  <a
                    key={l.url + l.label}
                    className={`od-btn ${l.label === readyLinkLabel && wasReady ? 'od-btn-primary' : 'od-btn-ghost'}`}
                    href={l.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {l.label}
                  </a>
                ))}
              {primaryCtaLabel &&
                (flow?.links || [])
                  .filter((l) => l.label !== primaryCtaLabel && l.url !== primaryCtaHref)
                  .map((l) => (
                    <a key={l.url + l.label} className="od-btn od-btn-ghost" href={l.url} target="_blank" rel="noreferrer">
                      {l.label}
                    </a>
                  ))}
              {otherLinkLabel && !wasReady && flow?.qualify && (
                <div className="od-muted-note">For your case, the best next step is: {otherLinkLabel}</div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function LanguageSelect({
  value,
  onChange,
  compact,
}: {
  value: string;
  onChange: (v: string) => void;
  compact?: boolean;
}) {
  return (
    <label className={`od-lang ${compact ? 'od-lang-compact' : ''}`} title="Language">
      <span className="od-lang-globe">◎</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} aria-label="Language">
        {LANGUAGES.map((l) => (
          <option key={l.code} value={l.code}>
            {compact ? l.code.toUpperCase() : `${l.code.toUpperCase()} — ${l.label}`}
          </option>
        ))}
      </select>
    </label>
  );
}
