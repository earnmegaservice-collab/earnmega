// Lightweight Groq Chat Completions client with instant automatic failover
// to Cloudflare Workers AI (`lib/cloudflare-ai.ts`).
// Never leaks provider names into customer-facing strings.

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
}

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
  const timeout = setTimeout(() => controller.abort(), opts.timeoutMs ?? 18000);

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
        temperature: opts.temperature ?? 0.88,
        max_tokens: opts.maxTokens ?? 260,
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

export async function callGroqChat(opts: GroqOptions): Promise<string | null> {
  const apiKey = process.env.GROQ_API_KEY?.trim();

  if (apiKey) {
    const primary = getGroqModel();
    const candidates = Array.from(new Set([primary, 'llama-3.3-70b-versatile']));
    for (const model of candidates) {
      const text = await callSingleGroqModel(apiKey, model, opts);
      if (text) return text;
    }
  }

  // Automatic Failover -> Cloudflare Workers AI
  if (isCloudflareAiConfigured()) {
    const cfRes = await cfChatCompletion({
      messages: opts.messages,
      temperature: opts.temperature ?? 0.85,
      maxTokens: opts.maxTokens ?? 260,
      timeoutMs: opts.timeoutMs ?? 20000,
      models: [
        '@cf/openai/gpt-oss-20b',
        '@cf/meta/llama-4-scout-17b-16e-instruct',
        '@cf/google/gemma-4-26b-a4b-it',
      ],
    });
    if (cfRes.ok && cfRes.content) {
      return sanitizeWhiteLabelText(cfRes.content);
    }
  }

  return null;
}
