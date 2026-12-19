import { config } from './config.js';
import * as store from './store.js';
import { byoProviderOf, type ByoCredential } from './byo.js';

export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };
export type LlmUsageContext = { teamId?: string; source?: string };

type RawUsage = {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
  input_tokens?: number;
  output_tokens?: number;
};

type LlmCacheEntry = { value: string; at: number };
const llmResponseCache = new Map<string, LlmCacheEntry>();
const LLM_CACHE_TTL_MS = 5 * 60_000;
const LLM_CACHE_MAX = 200;
const llmCacheEnabled = !['0', 'false', 'off', 'no'].includes(String(process.env.LLM_CACHE || 'on').toLowerCase());

function llmCacheKey(messages: ChatMessage[]): string {
  return `${config.llm.baseUrl}|${config.llm.model}|${JSON.stringify(messages)}`;
}
function llmCacheGet(key: string): string | null {
  if (!llmCacheEnabled || !key) return null;
  const entry = llmResponseCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.at > LLM_CACHE_TTL_MS) {
    llmResponseCache.delete(key);
    return null;
  }
  return entry.value;
}
function llmCacheSet(key: string, value: string) {
  if (!llmCacheEnabled || !key || !value) return;
  if (llmResponseCache.size >= LLM_CACHE_MAX) {
    const oldest = llmResponseCache.keys().next().value;
    if (oldest) llmResponseCache.delete(oldest);
  }
  llmResponseCache.set(key, { value, at: Date.now() });
}

function isLoopback(baseUrl: string): boolean {
  try {
    const u = new URL(baseUrl);
    return ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(u.hostname);
  } catch {
    return false;
  }
}

type LlmEndpoint = { baseUrl: string; apiKey: string; model: string; jsonMode: boolean };

function llmEndpoint(credential?: ByoCredential): LlmEndpoint {
  if (credential?.apiKey && byoProviderOf(credential) === 'deepseek') {
    return {
      baseUrl: config.deepseek.baseUrl,
      apiKey: credential.apiKey,
      model: config.deepseek.model,
      jsonMode: config.llm.jsonMode,
    };
  }
  return {
    baseUrl: config.llm.baseUrl,
    apiKey: credential?.apiKey || config.llm.apiKey,
    model: config.llm.model,
    jsonMode: config.llm.jsonMode,
  };
}

/** Cloud LLMs need an API key; a local OpenAI-compatible server (llama.cpp) does not. */
export function llmConfigured(credential?: ByoCredential): boolean {
  if (credential?.apiKey) return Boolean(llmEndpoint(credential).baseUrl) && !config.offline;
  return Boolean(config.llm.apiKey) || isLoopback(config.llm.baseUrl);
}

function llmHeaders(credential?: ByoCredential): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const apiKey = llmEndpoint(credential).apiKey;
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  return headers;
}

function estimateTokens(textValue: string): number {
  return Math.max(1, Math.ceil(String(textValue || '').length / 4));
}

function recordUsage(
  ctx: LlmUsageContext | undefined,
  messages: ChatMessage[],
  content: string,
  raw?: RawUsage
): void {
  if (!ctx?.teamId) return;
  const promptRaw = Number(raw?.prompt_tokens ?? raw?.input_tokens);
  const completionRaw = Number(raw?.completion_tokens ?? raw?.output_tokens);
  const exact = Number.isFinite(promptRaw) && Number.isFinite(completionRaw) && (promptRaw > 0 || completionRaw > 0) && raw !== undefined;
  const promptTokens = exact ? Math.round(promptRaw) : estimateTokens(messages.map((m) => m.content).join('\n'));
  const completionTokens = exact ? Math.round(completionRaw) : estimateTokens(content);
  const totalRaw = Number(raw?.total_tokens);
  const totalTokens = Number.isFinite(totalRaw) && totalRaw > 0 ? Math.round(totalRaw) : promptTokens + completionTokens;
  try {
    store.recordTokenUsage(ctx.teamId, {
      promptTokens,
      completionTokens,
      totalTokens,
      estimated: !exact,
      source: ctx.source || 'llm',
    });
  } catch {
    /* usage accounting must never break an LLM call */
  }
}

export async function chat(messages: ChatMessage[], ctx?: LlmUsageContext, credential?: ByoCredential): Promise<string> {
  if (!llmConfigured(credential)) throw new Error('LLM_API_KEY is not set');
  const endpoint = llmEndpoint(credential);
  const cacheKey = credential ? '' : llmCacheKey(messages);
  const cached = llmCacheGet(cacheKey);
  if (cached) return cached;
  let lastError: Error | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(`${endpoint.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: llmHeaders(credential),
        body: JSON.stringify({
          model: endpoint.model,
          messages,
          temperature: 0.2,
          ...(endpoint.jsonMode ? { response_format: { type: 'json_object' } } : {}),
        }),
        signal: AbortSignal.timeout(60_000),
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        const err = new Error(`LLM HTTP ${res.status}: ${body.slice(0, 300)}`);
        if ((res.status >= 500 || res.status === 429) && attempt === 0) {
          lastError = err;
          await new Promise((r) => setTimeout(r, 350));
          continue;
        }
        throw err;
      }
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
        usage?: RawUsage;
      };
      const content = data.choices?.[0]?.message?.content;
      if (!content) throw new Error('LLM returned an empty response');
      recordUsage(ctx, messages, content, data.usage);
      llmCacheSet(cacheKey, content);
      return content;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 350));
        continue;
      }
    }
  }
  throw lastError || new Error('LLM request failed');
}

/**
 * Stream an OpenAI-compatible chat completion (SSE). Calls onDelta for every
 * content chunk and returns the full text. Falls back to the non-streaming
 * endpoint when the server does not speak SSE or streaming fails before any
 * content arrives.
 */
export async function chatStream(
  messages: ChatMessage[],
  onDelta?: (delta: string, full: string) => void,
  ctx?: LlmUsageContext,
  credential?: ByoCredential
): Promise<string> {
  if (!llmConfigured(credential)) throw new Error('LLM_API_KEY is not set');
  if (!onDelta) return chat(messages, ctx, credential);
  const endpoint = llmEndpoint(credential);
  const cacheKey = credential ? '' : llmCacheKey(messages);
  const cached = llmCacheGet(cacheKey);
  if (cached) {
    onDelta(cached, cached);
    return cached;
  }
  let full = '';
  let streamUsage: RawUsage | undefined;
  try {
    const res = await fetch(`${endpoint.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { ...llmHeaders(credential), Accept: 'text/event-stream' },
      body: JSON.stringify({
        model: endpoint.model,
        messages,
        temperature: 0.2,
        stream: true,
        ...(ctx?.teamId ? { stream_options: { include_usage: true } } : {}),
        ...(endpoint.jsonMode ? { response_format: { type: 'json_object' } } : {}),
      }),
      signal: AbortSignal.timeout(90_000),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`LLM HTTP ${res.status}: ${body.slice(0, 300)}`);
    }
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('text/event-stream') || !res.body) {
      const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }>; usage?: RawUsage };
      const content = data.choices?.[0]?.message?.content;
      if (!content) throw new Error('LLM returned an empty response');
      full = content;
      recordUsage(ctx, messages, content, data.usage);
      llmCacheSet(cacheKey, content);
      onDelta(full, full);
      return full;
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const handleLine = (line: string) => {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) return;
      const data = trimmed.slice(5).trim();
      if (!data || data === '[DONE]') return;
      try {
        const obj = JSON.parse(data) as {
          choices?: Array<{ delta?: { content?: string }; text?: string }>;
          usage?: RawUsage;
        };
        if (obj.usage) streamUsage = obj.usage;
        const delta = obj.choices?.[0]?.delta?.content ?? obj.choices?.[0]?.text ?? '';
        if (typeof delta === 'string' && delta) {
          full += delta;
          onDelta(delta, full);
        }
      } catch {
        /* ignore malformed SSE line */
      }
    };
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let index = buffer.indexOf('\n');
      while (index !== -1) {
        const line = buffer.slice(0, index);
        buffer = buffer.slice(index + 1);
        handleLine(line);
        index = buffer.indexOf('\n');
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) handleLine(buffer);
    if (full.trim()) {
      recordUsage(ctx, messages, full, streamUsage);
      llmCacheSet(cacheKey, full);
      return full;
    }
  } catch (err) {
    if (!full.trim()) {
      try {
        const content = await chat(messages, ctx, credential);
        llmCacheSet(cacheKey, content);
        onDelta(content, content);
        return content;
      } catch {
        throw err;
      }
    }
  }
  return full;
}
