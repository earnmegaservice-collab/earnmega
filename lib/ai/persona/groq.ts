// Unified Persona LLM client supporting BOTH:
// - Cloudflare Workers AI primary routing (for `cf_bucket` Cloudflare Personas:
//   `@cf/meta/llama-4-scout-17b-16e-instruct` -> `@cf/google/gemma-4-26b-a4b-it` -> Groq failover ONLY on failure/10k quota)
// - Groq primary routing with automatic Cloudflare Workers AI failover (for `groq_ai` personas).
// 100% white-label: never leaks internal provider names into customer-facing strings.

import type { SupabaseClient } from '@supabase/supabase-js';
import {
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

export const CF_BUCKET_TEXT_MODELS = [
  '@cf/meta/llama-4-scout-17b-16e-instruct',
  '@cf/google/gemma-4-26b-a4b-it',
] as const;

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
  return (process.env.GROQ_MODEL || 'openai/gpt-oss-20b').trim();
}

async function callSingleGroqModel(
  apiKey: string,
  model: string,
  opts: GroqOptions
): Promise<string | null> {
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
        temperature: opts.temperature ?? 0.85,
        max_tokens: opts.maxTokens ?? 70,
        top_p: 0.92,
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.warn('[persona:groq] HTTP', res.status, model, errText.slice(0, 180));
      return null;
    }

    const data = await res.json().catch(() => null);
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content === 'string' && content.trim().length > 0) {
      return sanitizeWhiteLabelText(content.trim());
    }
    return null;
  } catch (err: any) {
    console.warn('[persona:groq] request error:', model, err?.message || err);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function callGroqChain(opts: GroqOptions): Promise<string | null> {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) return null;
  const primary = getGroqModel();
  const candidates = Array.from(new Set([primary, 'llama-3.3-70b-versatile']));
  for (const model of candidates) {
    const text = await callSingleGroqModel(apiKey, model, opts);
    if (text) return text;
  }
  return null;
}

async function callCloudflareChain(
  opts: GroqOptions,
  models: string[]
): Promise<{ content: string | null; quotaExceeded?: boolean }> {
  if (!isCloudflareAiConfigured()) return { content: null };
  const cfRes = await cfChatCompletion({
    messages: opts.messages,
    temperature: opts.temperature ?? 0.85,
    maxTokens: opts.maxTokens ?? 70,
    timeoutMs: opts.timeoutMs ?? 18000,
    models,
    adminClient: opts.adminClient,
  });
  if (cfRes.ok && cfRes.content) {
    return { content: sanitizeWhiteLabelText(cfRes.content) };
  }
  return { content: null, quotaExceeded: cfRes.quotaExceeded };
}

/**
 * Primary chat LLM dispatcher for autonomous personas.
 * - `provider === 'cloudflare'` (`cf_bucket`): Cloudflare Workers AI FIRST
 *   (`@cf/meta/llama-4-scout-17b-16e-instruct` -> `@cf/google/gemma-4-26b-a4b-it`),
 *   falling back to Groq ONLY if Cloudflare fails or hits its daily 10k Neuron limit.
 * - `provider === 'groq'` (default `groq_ai`): Groq FIRST, falling back to Cloudflare Workers AI.
 */
export async function callPersonaLlm(opts: GroqOptions): Promise<string | null> {
  if (opts.provider === 'cloudflare') {
    const cf = await callCloudflareChain(opts, [...CF_BUCKET_TEXT_MODELS]);
    if (cf.content) return cf.content;
    // Fallback to Groq ONLY when Cloudflare hits daily Neuron quota or fails
    return callGroqChain(opts);
  }

  const groqText = await callGroqChain(opts);
  if (groqText) return groqText;

  const cfFallback = await callCloudflareChain(opts, [
    '@cf/meta/llama-4-scout-17b-16e-instruct',
    '@cf/google/gemma-4-26b-a4b-it',
    '@cf/openai/gpt-oss-20b',
  ]);
  return cfFallback.content;
}

/** Backwards-compatible alias used by legacy callers. */
export async function callGroqChat(opts: GroqOptions): Promise<string | null> {
  return callPersonaLlm(opts);
}
