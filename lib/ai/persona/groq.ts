// Unified Persona LLM client with a rock-solid 4-Tier Live Failover Chain:
// - Tier 1: Primary fast non-reasoning model on persona's provider
// - Tier 2: Fast secondary model on same provider
// - Tier 3: Automatic cross-provider failover (Groq <-> Cloudflare Workers AI)
// - Tier 4: Returns structured diagnostics (never random canned filler) so the queue retries 60-90s later.
// 100% white-label: never leaks internal provider names into customer-facing strings.

import type { SupabaseClient } from '@supabase/supabase-js';
import {
  CF_CHAT_MODEL_CHAIN,
  cfChatCompletion,
  isCloudflareAiConfigured,
  sanitizeWhiteLabelText,
} from '../../cloudflare-ai';

export interface GroqMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface GroqOptions {
  messages: GroqMessage[];
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  /** 'cloudflare' routes primarily to Cloudflare Workers AI (cf_bucket); 'groq' uses Groq first. */
  provider?: 'groq' | 'cloudflare';
  /** Optional Supabase admin client for logging daily Cloudflare Neuron usage. */
  adminClient?: SupabaseClient | null;
}

export interface LlmAttemptDiagnostic {
  provider: 'groq' | 'cloudflare';
  model: string;
  status?: number;
  error: string;
}

export interface PersonaLlmDetailedResult {
  ok: boolean;
  content: string | null;
  providerUsed?: 'groq' | 'cloudflare';
  modelUsed?: string;
  attempts: LlmAttemptDiagnostic[];
  errorSummary?: string;
}

export const GROQ_CHAT_MODEL_CHAIN = [
  'llama-3.3-70b-versatile',
  'llama-3.1-8b-instant',
] as const;

export const CF_BUCKET_TEXT_MODELS = [...CF_CHAT_MODEL_CHAIN] as const;

const REASONING_MODEL_GUARD_RE = /(gpt-oss|deepseek-r1|qwq|\bo1\b|\bo3\b)/i;

export function isGroqConfigured(): boolean {
  return Boolean(process.env.GROQ_API_KEY && process.env.GROQ_API_KEY.trim().length > 10);
}

export function isAnyPersonaLlmConfigured(): boolean {
  return isGroqConfigured() || isCloudflareAiConfigured();
}

export function isPersonaChatConfigured(): boolean {
  return isGroqConfigured() || isCloudflareAiConfigured();
}

export { isCloudflareAiConfigured };

export function getGroqModel(): string {
  const configured = (process.env.GROQ_MODEL || '').trim();
  if (configured && !REASONING_MODEL_GUARD_RE.test(configured)) {
    return configured;
  }
  return GROQ_CHAT_MODEL_CHAIN[0];
}

function extractGroqContent(data: any): string {
  const raw = data?.choices?.[0]?.message?.content;
  if (typeof raw === 'string') return raw.trim();
  if (Array.isArray(raw)) {
    return raw
      .map((part: any) => {
        if (typeof part === 'string') return part;
        if (typeof part?.text === 'string') return part.text;
        if (typeof part?.content === 'string') return part.content;
        return '';
      })
      .join('')
      .trim();
  }
  return '';
}

async function callSingleGroqModel(
  apiKey: string,
  model: string,
  opts: GroqOptions
): Promise<{ content: string | null; status?: number; error?: string }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), opts.timeoutMs ?? 16000);

  try {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        messages: opts.messages,
        temperature: opts.temperature ?? 0.82,
        max_tokens: opts.maxTokens ?? 220,
        top_p: 0.92,
      }),
      signal: controller.signal,
      cache: 'no-store',
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      let msg = `HTTP ${res.status}`;
      try {
        const parsed = JSON.parse(errText);
        msg = String(parsed?.error?.message || msg);
      } catch {
        if (errText) msg = errText.slice(0, 180);
      }
      console.warn('[persona:groq] HTTP', res.status, model, msg.slice(0, 180));
      return { content: null, status: res.status, error: msg.slice(0, 200) };
    }

    const data = await res.json().catch(() => null);
    const extracted = extractGroqContent(data);
    if (extracted.length > 0) {
      return { content: sanitizeWhiteLabelText(extracted) };
    }
    return { content: null, status: res.status, error: 'Empty message.content' };
  } catch (err: any) {
    const msg = err?.name === 'AbortError' ? 'Request timed out' : String(err?.message || err);
    console.warn('[persona:groq] request error:', model, msg);
    return { content: null, error: msg.slice(0, 200) };
  } finally {
    clearTimeout(timeout);
  }
}

async function callGroqChainDetailed(opts: GroqOptions): Promise<{
  content: string | null;
  modelUsed?: string;
  attempts: LlmAttemptDiagnostic[];
}> {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) {
    return {
      content: null,
      attempts: [{ provider: 'groq', model: 'unconfigured', error: 'GROQ_API_KEY missing' }],
    };
  }

  const primary = getGroqModel();
  const candidates = Array.from(new Set([primary, ...GROQ_CHAT_MODEL_CHAIN]));
  const attempts: LlmAttemptDiagnostic[] = [];

  for (const model of candidates) {
    const r = await callSingleGroqModel(apiKey, model, opts);
    if (r.content) {
      return { content: r.content, modelUsed: model, attempts };
    }
    attempts.push({
      provider: 'groq',
      model,
      status: r.status,
      error: r.error || 'Unknown Groq failure',
    });
  }
  return { content: null, attempts };
}

async function callCloudflareChainDetailed(
  opts: GroqOptions,
  models: string[]
): Promise<{
  content: string | null;
  modelUsed?: string;
  quotaExceeded?: boolean;
  attempts: LlmAttemptDiagnostic[];
}> {
  if (!isCloudflareAiConfigured()) {
    return {
      content: null,
      attempts: [
        { provider: 'cloudflare', model: 'unconfigured', error: 'Cloudflare AI credentials missing' },
      ],
    };
  }

  const cfRes = await cfChatCompletion({
    messages: opts.messages,
    temperature: opts.temperature ?? 0.82,
    maxTokens: opts.maxTokens ?? 220,
    timeoutMs: opts.timeoutMs ?? 18000,
    models,
    adminClient: opts.adminClient,
  });

  if (cfRes.ok && cfRes.content) {
    return {
      content: sanitizeWhiteLabelText(cfRes.content),
      modelUsed: cfRes.modelUsed,
      attempts: [],
    };
  }

  return {
    content: null,
    quotaExceeded: cfRes.quotaExceeded,
    attempts: [
      {
        provider: 'cloudflare',
        model: models.join(','),
        status: cfRes.status,
        error: (cfRes.error || 'Cloudflare chat failed').slice(0, 320),
      },
    ],
  };
}

/**
 * Full 4-Tier live LLM failover dispatcher with structured diagnostics.
 * - `provider === 'cloudflare'` (`cf_bucket`): Cloudflare verified chain -> Groq verified chain.
 * - `provider === 'groq'` (default `groq_ai`): Groq verified chain -> Cloudflare verified chain.
 */
export async function callPersonaLlmDetailed(opts: GroqOptions): Promise<PersonaLlmDetailedResult> {
  const attempts: LlmAttemptDiagnostic[] = [];

  if (opts.provider === 'cloudflare') {
    const cf = await callCloudflareChainDetailed(opts, [...CF_BUCKET_TEXT_MODELS]);
    attempts.push(...cf.attempts);
    if (cf.content) {
      return {
        ok: true,
        content: cf.content,
        providerUsed: 'cloudflare',
        modelUsed: cf.modelUsed,
        attempts,
      };
    }

    const groq = await callGroqChainDetailed(opts);
    attempts.push(...groq.attempts);
    if (groq.content) {
      return {
        ok: true,
        content: groq.content,
        providerUsed: 'groq',
        modelUsed: groq.modelUsed,
        attempts,
      };
    }
  } else {
    const groq = await callGroqChainDetailed(opts);
    attempts.push(...groq.attempts);
    if (groq.content) {
      return {
        ok: true,
        content: groq.content,
        providerUsed: 'groq',
        modelUsed: groq.modelUsed,
        attempts,
      };
    }

    const cf = await callCloudflareChainDetailed(opts, [...CF_BUCKET_TEXT_MODELS]);
    attempts.push(...cf.attempts);
    if (cf.content) {
      return {
        ok: true,
        content: cf.content,
        providerUsed: 'cloudflare',
        modelUsed: cf.modelUsed,
        attempts,
      };
    }
  }

  const errorSummary = attempts
    .map((a) => `${a.provider}(${a.model})${a.status ? ` HTTP ${a.status}` : ''}: ${a.error}`)
    .join(' | ')
    .slice(0, 500);

  return {
    ok: false,
    content: null,
    attempts,
    errorSummary: errorSummary || 'All live LLM tiers failed',
  };
}

/**
 * Primary chat LLM dispatcher for autonomous personas and helper routes.
 * Preserves backwards-compatible `string | null` return shape.
 */
export async function callPersonaLlm(opts: GroqOptions): Promise<string | null> {
  const res = await callPersonaLlmDetailed(opts);
  return res.ok ? res.content : null;
}

/** Backwards-compatible alias used by legacy callers. */
export async function callGroqChat(opts: GroqOptions): Promise<string | null> {
  return callPersonaLlm(opts);
}
