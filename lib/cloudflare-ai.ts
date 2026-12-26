// Cloudflare Workers AI REST client used as primary/automatic failover brain.
// Never exposes provider branding to end-user UI strings.

export interface CloudflareChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface CloudflareAiOptions {
  messages: CloudflareChatMessage[];
  model?: string;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
}

export const CLOUDFLARE_PRIMARY_MODEL = '@cf/meta/llama-4-scout-17b-16e-instruct';
export const CLOUDFLARE_FALLBACK_MODEL = '@cf/openai/gpt-oss-20b';
export const CLOUDFLARE_TERTIARY_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';

export function isCloudflareAiConfigured(): boolean {
  const accountId = (process.env.CLOUDFLARE_ACCOUNT_ID || '').trim();
  const apiToken = (process.env.CLOUDFLARE_API_TOKEN || '').trim();
  return accountId.length >= 8 && apiToken.length >= 10;
}

function extractCloudflareText(data: any): string | null {
  if (!data) return null;
  // OpenAI-compatible format (returned by gpt-oss-20b / llama-4-scout on newer Workers AI)
  const choiceContent =
    data?.result?.choices?.[0]?.message?.content ??
    data?.choices?.[0]?.message?.content;
  if (typeof choiceContent === 'string' && choiceContent.trim()) {
    return choiceContent.trim();
  }
  // Standard Workers AI text generation format
  const resultResponse = data?.result?.response ?? data?.response;
  if (typeof resultResponse === 'string' && resultResponse.trim()) {
    return resultResponse.trim();
  }
  if (Array.isArray(resultResponse)) {
    const joined = resultResponse
      .map((part) => (typeof part === 'string' ? part : part?.text || ''))
      .join(' ')
      .trim();
    if (joined) return joined;
  }
  // Responses API output array format
  const outputArr = data?.result?.output ?? data?.output;
  if (Array.isArray(outputArr)) {
    for (const item of outputArr) {
      if (item?.type === 'message' && Array.isArray(item.content)) {
        const text = item.content
          .map((c: any) => (typeof c?.text === 'string' ? c.text : ''))
          .join(' ')
          .trim();
        if (text) return text;
      }
    }
  }
  return null;
}

async function runSingleCloudflareModel(
  accountId: string,
  apiToken: string,
  model: string,
  opts: CloudflareAiOptions
): Promise<string | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), opts.timeoutMs ?? 18000);

  try {
    const endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${model}`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messages: opts.messages,
        temperature: opts.temperature ?? 0.85,
        max_tokens: opts.maxTokens ?? 260,
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.warn('[cloudflare-ai] HTTP', res.status, model, errText.slice(0, 180));
      return null;
    }

    const data = await res.json().catch(() => null);
    return extractCloudflareText(data);
  } catch (err: any) {
    console.warn('[cloudflare-ai] request error:', model, err?.message || err);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export async function callCloudflareAiChat(opts: CloudflareAiOptions): Promise<string | null> {
  const accountId = (process.env.CLOUDFLARE_ACCOUNT_ID || '').trim();
  const apiToken = (process.env.CLOUDFLARE_API_TOKEN || '').trim();
  if (!accountId || !apiToken) return null;

  const models = opts.model
    ? [opts.model]
    : [CLOUDFLARE_PRIMARY_MODEL, CLOUDFLARE_FALLBACK_MODEL, CLOUDFLARE_TERTIARY_MODEL];

  for (const model of models) {
    const text = await runSingleCloudflareModel(accountId, apiToken, model, opts);
    if (text) return text;
  }
  return null;
}
