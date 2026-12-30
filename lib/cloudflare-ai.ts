// Unified server-only Cloudflare Workers AI engine for HorPal.
// Pure fetch, strict timeouts, structured error parsing, daily Neuron tracking,
// and strict white-label scrubbing (never leaks internal provider names to users).

import type { SupabaseClient } from '@supabase/supabase-js';
import sharp from 'sharp';

export interface CfChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface CfChatOptions {
  systemPrompt?: string;
  messages: CfChatMessage[];
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  rejectIfBusy?: boolean;
  models?: string[];
  adminClient?: SupabaseClient | null;
}

export interface CfChatResult {
  ok: boolean;
  content: string | null;
  modelUsed?: string;
  tokensEst?: number;
  neuronsEst?: number;
  rateLimited?: boolean;
  quotaExceeded?: boolean;
  busy?: boolean;
  status?: number;
  error?: string;
}

export interface CfImageOptions {
  prompt: string;
  steps?: number;
  timeoutMs?: number;
  outputFormat?: 'webp' | 'jpeg';
  width?: number;
  adminClient?: SupabaseClient | null;
}

export interface CfImageResult {
  ok: boolean;
  buffer?: Buffer;
  contentType?: string;
  extension?: 'webp' | 'jpg' | 'png';
  modelUsed?: string;
  neuronsEst?: number;
  rateLimited?: boolean;
  quotaExceeded?: boolean;
  status?: number;
  error?: string;
}

export interface CfTranscribeResult {
  ok: boolean;
  text: string | null;
  rateLimited?: boolean;
  quotaExceeded?: boolean;
  status?: number;
  error?: string;
}

export interface CfTtsResult {
  ok: boolean;
  buffer?: Buffer;
  contentType?: string;
  rateLimited?: boolean;
  quotaExceeded?: boolean;
  status?: number;
  error?: string;
}

export const CF_CHAT_MODEL_CHAIN = [
  '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
  '@cf/meta/llama-4-scout-17b-16e-instruct',
  '@cf/meta/llama-3.1-8b-instruct-fast',
  '@cf/google/gemma-4-26b-a4b-it',
] as const;

export const CF_FLUX_MODEL = '@cf/black-forest-labs/flux-1-schnell';
export const CF_SDXL_FALLBACK_MODEL = '@cf/stabilityai/stable-diffusion-xl-base-1.0';
export const CF_WHISPER_MODEL = '@cf/openai/whisper';
export const CF_TTS_MODEL = '@cf/deepgram/aura-1';

// Estimated daily free tier budget on Cloudflare Workers AI
export const CF_DAILY_FREE_NEURONS = 10000;
export const CF_EST_NEURONS_PER_PORTRAIT = 48; // ~4-step FLUX.1 schnell (~200 portraits/day in 10k neurons)

export function getCloudflareCredentials(): { accountId: string; apiToken: string } | null {
  const accountId = (process.env.CLOUDFLARE_ACCOUNT_ID || '').trim();
  const apiToken = (process.env.CLOUDFLARE_API_TOKEN || '').trim();
  if (!accountId || !apiToken) return null;
  return { accountId, apiToken };
}

export function isCloudflareAiConfigured(): boolean {
  return getCloudflareCredentials() !== null;
}

/**
 * Scrub internal vendor/infrastructure names so customer-facing AI replies remain 100% white-label.
 */
export function sanitizeWhiteLabelText(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/\b(cloudflare\s+workers\s+ai|workers\s+ai|cloudflare)\b/gi, 'HorPal Intelligence')
    .replace(/\b(flux\.?1(\s*\[?schnell\]?)?|magic\s+hour)\b/gi, 'HorPal Visual Engine')
    .replace(/\b(groq|openai|whisper|deepgram|livekit|supabase|vercel)\b/gi, 'HorPal')
    .trim();
}

function parseCloudflareError(status: number, rawBody: string): {
  message: string;
  rateLimited: boolean;
  quotaExceeded: boolean;
} {
  let message = `HTTP ${status}`;
  try {
    const parsed = JSON.parse(rawBody);
    const firstErr = Array.isArray(parsed?.errors) ? parsed.errors[0] : null;
    if (firstErr?.message) {
      message = String(firstErr.message);
    } else if (parsed?.error?.message) {
      message = String(parsed.error.message);
    } else if (typeof parsed?.error === 'string') {
      message = parsed.error;
    } else if (rawBody) {
      message = rawBody.slice(0, 220);
    }
  } catch {
    if (rawBody) message = rawBody.slice(0, 220);
  }

  const lower = message.toLowerCase();
  const quotaExceeded =
    status === 402 ||
    (status === 429 && (lower.includes('neuron') || lower.includes('daily') || lower.includes('quota') || lower.includes('limit'))) ||
    lower.includes('daily free allocation') ||
    lower.includes('free tier limit') ||
    lower.includes('neurons exceeded') ||
    lower.includes('quota exceeded');

  const rateLimited = status === 429 || lower.includes('rate limit') || lower.includes('too many requests');

  return { message, rateLimited, quotaExceeded };
}

export async function logCloudflareNeurons(
  admin: SupabaseClient | null | undefined,
  delta: { neurons?: number; portraits?: number; textRequests?: number }
): Promise<void> {
  if (!admin) return;
  try {
    await admin.rpc('log_cloudflare_neurons_atomic', {
      p_neurons: Math.max(0, Math.round(delta.neurons || 0)),
      p_portraits: Math.max(0, Math.round(delta.portraits || 0)),
      p_text_requests: Math.max(0, Math.round(delta.textRequests || 0)),
    });
  } catch {
    // Non-blocking telemetry
  }
}

export async function getCloudflareDailyNeuronStats(
  admin: SupabaseClient
): Promise<{
  day: string;
  estimatedNeurons: number;
  portraitsGenerated: number;
  textRequests: number;
  dailyFreeLimit: number;
  remainingNeurons: number;
}> {
  const todayUtc = new Date().toISOString().slice(0, 10);
  try {
    const { data } = await admin
      .from('cloudflare_neuron_daily_log')
      .select('day, estimated_neurons, portraits_generated, text_requests')
      .eq('day', todayUtc)
      .maybeSingle();

    const estimatedNeurons = Number(data?.estimated_neurons || 0);
    return {
      day: data?.day || todayUtc,
      estimatedNeurons,
      portraitsGenerated: Number(data?.portraits_generated || 0),
      textRequests: Number(data?.text_requests || 0),
      dailyFreeLimit: CF_DAILY_FREE_NEURONS,
      remainingNeurons: Math.max(0, CF_DAILY_FREE_NEURONS - estimatedNeurons),
    };
  } catch {
    return {
      day: todayUtc,
      estimatedNeurons: 0,
      portraitsGenerated: 0,
      textRequests: 0,
      dailyFreeLimit: CF_DAILY_FREE_NEURONS,
      remainingNeurons: CF_DAILY_FREE_NEURONS,
    };
  }
}

function extractTextFromContentField(rawContent: any): string {
  if (typeof rawContent === 'string') return rawContent.trim();
  if (Array.isArray(rawContent)) {
    return rawContent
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

/**
 * Cleanly extracts text from BOTH Cloudflare OpenAI-compatible (`/ai/v1/chat/completions`)
 * and native Workers AI (`/ai/run/<model>`) payloads without falsely returning "".
 */
export function extractCfChatText(data: any): string {
  if (!data) return '';
  const candidates = [
    data?.choices?.[0]?.message?.content,
    data?.result?.choices?.[0]?.message?.content,
    data?.result?.response,
    data?.response,
    data?.result?.text,
  ];
  for (const candidate of candidates) {
    const extracted = extractTextFromContentField(candidate);
    if (extracted) return extracted;
  }
  return '';
}

/**
 * 1. Text Chat Completion via OpenAI-compatible Workers AI endpoint with `/ai/run/<model>` fallback
 *    and automatic model failover across the verified non-reasoning chain.
 */
export async function cfChatCompletion(opts: CfChatOptions): Promise<CfChatResult> {
  const creds = getCloudflareCredentials();
  if (!creds) {
    return {
      ok: false,
      content: null,
      error: 'AI service credentials are not configured.',
    };
  }

  const openaiEndpoint = `https://api.cloudflare.com/client/v4/accounts/${creds.accountId}/ai/v1/chat/completions`;
  const models = opts.models && opts.models.length > 0 ? opts.models : [...CF_CHAT_MODEL_CHAIN];
  const fullMessages: CfChatMessage[] = [];
  if (opts.systemPrompt && opts.systemPrompt.trim()) {
    fullMessages.push({ role: 'system', content: opts.systemPrompt.trim() });
  }
  for (const m of opts.messages) {
    if (!m || typeof m.content !== 'string') continue;
    fullMessages.push({
      role: m.role === 'assistant' ? 'assistant' : m.role === 'system' ? 'system' : 'user',
      content: m.content,
    });
  }

  const maxTokens = opts.maxTokens ?? 220;
  const temperature = opts.temperature ?? 0.72;
  const timeoutMs = opts.timeoutMs ?? 22000;

  let lastError = 'AI request failed.';
  let lastStatus: number | undefined;
  let sawQuota = false;
  let sawRateLimit = false;
  const diagnostics: string[] = [];

  for (const model of models) {
    const nativeEndpoint = `https://api.cloudflare.com/client/v4/accounts/${creds.accountId}/ai/run/${model}`;
    const attempts: Array<{ url: string; label: string; body: Record<string, any> }> = [
      {
        url: openaiEndpoint,
        label: 'v1/chat',
        body: { model, messages: fullMessages, max_tokens: maxTokens, temperature },
      },
      {
        url: nativeEndpoint,
        label: 'ai/run',
        body: { messages: fullMessages, max_tokens: maxTokens, temperature },
      },
    ];

    for (const attempt of attempts) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetch(attempt.url, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${creds.apiToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(attempt.body),
          signal: controller.signal,
          cache: 'no-store',
        });

        if (!res.ok) {
          const rawErr = await res.text().catch(() => '');
          const parsed = parseCloudflareError(res.status, rawErr);
          lastError = `[${model} ${attempt.label} HTTP ${res.status}] ${parsed.message}`;
          lastStatus = res.status;
          diagnostics.push(lastError);
          if (parsed.quotaExceeded) sawQuota = true;
          if (parsed.rateLimited) sawRateLimit = true;

          if (opts.rejectIfBusy && (res.status === 429 || res.status === 503)) {
            return {
              ok: false,
              content: null,
              busy: true,
              rateLimited: parsed.rateLimited,
              quotaExceeded: parsed.quotaExceeded,
              status: res.status,
              error: parsed.message,
            };
          }
          if (parsed.quotaExceeded) {
            return {
              ok: false,
              content: null,
              quotaExceeded: true,
              rateLimited: true,
              status: res.status,
              error: diagnostics.join(' | ').slice(0, 400),
            };
          }
          // Try native `/ai/run` or next model on non-quota error
          continue;
        }

        const data = await res.json().catch(() => null);
        const textContent = extractCfChatText(data);

        if (!textContent) {
          lastError = `[${model} ${attempt.label}] Empty response content`;
          diagnostics.push(lastError);
          continue;
        }

        const totalTokens =
          Number(data?.usage?.total_tokens ?? data?.result?.usage?.total_tokens) ||
          Math.max(
            40,
            Math.ceil((fullMessages.reduce((s, m) => s + m.content.length, 0) + textContent.length) / 4)
          );
        const neuronsEst = Math.max(4, Math.ceil(totalTokens / 85));

        void logCloudflareNeurons(opts.adminClient, {
          neurons: neuronsEst,
          textRequests: 1,
        });

        return {
          ok: true,
          content: textContent,
          modelUsed: model,
          tokensEst: totalTokens,
          neuronsEst,
        };
      } catch (err: any) {
        const msg = err?.name === 'AbortError' ? 'Request timed out' : String(err?.message || err);
        lastError = `[${model} ${attempt.label}] ${msg}`;
        diagnostics.push(lastError);
      } finally {
        clearTimeout(timeout);
      }
    }
  }

  return {
    ok: false,
    content: null,
    status: lastStatus,
    rateLimited: sawRateLimit,
    quotaExceeded: sawQuota,
    error: diagnostics.length > 0 ? diagnostics.slice(-4).join(' | ').slice(0, 450) : lastError,
  };
}

async function invokeCfImageModel(
  creds: { accountId: string; apiToken: string },
  model: string,
  payload: Record<string, any>,
  timeoutMs: number
): Promise<{
  ok: boolean;
  rawBuf?: Buffer;
  status?: number;
  rateLimited?: boolean;
  quotaExceeded?: boolean;
  error?: string;
}> {
  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${creds.accountId}/ai/run/${model}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${creds.apiToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
      cache: 'no-store',
    });

    if (!res.ok) {
      const rawErr = await res.text().catch(() => '');
      const parsed = parseCloudflareError(res.status, rawErr);
      return {
        ok: false,
        status: res.status,
        rateLimited: parsed.rateLimited,
        quotaExceeded: parsed.quotaExceeded,
        error: parsed.message,
      };
    }

    const ct = (res.headers.get('content-type') || '').toLowerCase();
    let rawBuf: Buffer | null = null;

    if (ct.startsWith('image/') || ct.includes('octet-stream')) {
      rawBuf = Buffer.from(await res.arrayBuffer());
    } else {
      const json = await res.json().catch(() => null);
      const b64 = json?.result?.image ?? json?.image ?? null;
      if (typeof b64 === 'string' && b64.trim().length > 100) {
        const cleaned = b64
          .trim()
          .replace(/^data:image\/[a-z0-9.+-]+;base64,/i, '')
          .replace(/\s+/g, '');
        rawBuf = Buffer.from(cleaned, 'base64');
      } else {
        const errMsg =
          json?.errors?.[0]?.message || 'Image response did not contain valid image bytes.';
        const lower = String(errMsg).toLowerCase();
        return {
          ok: false,
          quotaExceeded: lower.includes('quota') || lower.includes('neuron') || lower.includes('limit'),
          error: String(errMsg),
        };
      }
    }

    if (!rawBuf || rawBuf.byteLength < 256) {
      return { ok: false, error: 'Generated image buffer was empty.' };
    }
    return { ok: true, rawBuf };
  } catch (err: any) {
    return {
      ok: false,
      error: err?.name === 'AbortError' ? 'Image generation timed out' : String(err?.message || err),
    };
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * 2. Photorealistic Image Generation via FLUX.1 [schnell] with automatic fallback to SDXL Base 1.0.
 */
export async function cfGenerateImage(opts: CfImageOptions): Promise<CfImageResult> {
  const creds = getCloudflareCredentials();
  if (!creds) {
    return {
      ok: false,
      error: 'Image generation credentials are not configured.',
    };
  }

  const trimmedPrompt = String(opts.prompt ?? '').trim();
  if (!trimmedPrompt) {
    return {
      ok: false,
      error: 'Image prompt cannot be empty.',
    };
  }

  const steps =
    typeof opts.steps === 'number' && Number.isFinite(opts.steps) ? opts.steps : undefined;
  const timeoutMs = opts.timeoutMs ?? 40000;

  // Primary: @cf/black-forest-labs/flux-1-schnell (strictly accepts prompt & steps only)
  const fluxPayload = {
    prompt: trimmedPrompt.slice(0, 2000),
    steps: Math.min(8, Math.max(1, Math.round(steps ?? 4))),
  };
  let modelUsed: string = CF_FLUX_MODEL;
  let attempt = await invokeCfImageModel(creds, CF_FLUX_MODEL, fluxPayload, timeoutMs);

  // Automatic clean fallback to @cf/stabilityai/stable-diffusion-xl-base-1.0 when FLUX fails (unless hard quota exhausted)
  if ((!attempt.ok || !attempt.rawBuf) && !attempt.quotaExceeded) {
    console.warn('[cloudflare-ai] FLUX.1 schnell failed, falling back to SDXL:', attempt.error);
    modelUsed = CF_SDXL_FALLBACK_MODEL;
    attempt = await invokeCfImageModel(
      creds,
      CF_SDXL_FALLBACK_MODEL,
      {
        prompt: trimmedPrompt.slice(0, 2000),
        num_steps: 20,
      },
      timeoutMs
    );
  }

  if (!attempt.ok || !attempt.rawBuf) {
    return {
      ok: false,
      modelUsed,
      status: attempt.status,
      rateLimited: attempt.rateLimited,
      quotaExceeded: attempt.quotaExceeded,
      error: attempt.error || 'Image generation failed.',
    };
  }

  const rawBuf = attempt.rawBuf;
  const isJpeg =
    rawBuf.byteLength >= 3 && rawBuf[0] === 0xff && rawBuf[1] === 0xd8 && rawBuf[2] === 0xff;
  const isWebp =
    rawBuf.byteLength >= 12 &&
    rawBuf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    rawBuf.subarray(8, 12).toString('ascii') === 'WEBP';
  const isPng =
    rawBuf.byteLength >= 4 &&
    rawBuf[0] === 0x89 &&
    rawBuf[1] === 0x50 &&
    rawBuf[2] === 0x4e &&
    rawBuf[3] === 0x47;

  if (!isJpeg && !isWebp && !isPng) {
    return {
      ok: false,
      modelUsed,
      error: 'Decoded image bytes were not a valid JPEG, WebP, or PNG image.',
    };
  }

  const targetWidth = opts.width ?? 900;
  const format = opts.outputFormat ?? 'webp';
  let processedBuf: Buffer;
  let contentType: string = format === 'jpeg' ? 'image/jpeg' : 'image/webp';
  let extension: 'webp' | 'jpg' | 'png' = format === 'jpeg' ? 'jpg' : 'webp';

  try {
    const pipeline = sharp(rawBuf).resize({ width: targetWidth, withoutEnlargement: true });
    processedBuf =
      format === 'jpeg'
        ? await pipeline.jpeg({ quality: 86, mozjpeg: true }).toBuffer()
        : await pipeline.webp({ quality: 84 }).toBuffer();
  } catch {
    processedBuf = rawBuf;
    if (isWebp) {
      contentType = 'image/webp';
      extension = 'webp';
    } else if (isPng) {
      contentType = 'image/png';
      extension = 'png';
    } else {
      contentType = 'image/jpeg';
      extension = 'jpg';
    }
  }

  void logCloudflareNeurons(opts.adminClient, {
    neurons: CF_EST_NEURONS_PER_PORTRAIT,
    portraits: 1,
  });

  return {
    ok: true,
    buffer: processedBuf,
    contentType,
    extension,
    modelUsed,
    neuronsEst: CF_EST_NEURONS_PER_PORTRAIT,
  };
}

/**
 * 3. Speech-to-Text via @cf/openai/whisper for Voice Bios & DM Voice Notes.
 */
export async function cfTranscribeAudio(opts: {
  audioBuffer: Buffer | Uint8Array;
  mimeType?: string;
  timeoutMs?: number;
  adminClient?: SupabaseClient | null;
}): Promise<CfTranscribeResult> {
  const creds = getCloudflareCredentials();
  if (!creds) {
    return { ok: false, text: null, error: 'Speech transcription service not configured.' };
  }

  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${creds.accountId}/ai/run/${CF_WHISPER_MODEL}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), opts.timeoutMs ?? 30000);

  try {
    const audioBlob = new Blob([new Uint8Array(opts.audioBuffer)], {
      type: opts.mimeType || 'application/octet-stream',
    });
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${creds.apiToken}`,
        'Content-Type': 'application/octet-stream',
      },
      body: audioBlob,
      signal: controller.signal,
      cache: 'no-store',
    });

    if (!res.ok) {
      const rawErr = await res.text().catch(() => '');
      const parsed = parseCloudflareError(res.status, rawErr);
      return {
        ok: false,
        text: null,
        status: res.status,
        rateLimited: parsed.rateLimited,
        quotaExceeded: parsed.quotaExceeded,
        error: parsed.message,
      };
    }

    const data = await res.json().catch(() => null);
    const text = String(data?.result?.text || data?.text || '').trim();
    if (!text) {
      return { ok: false, text: null, error: 'No speech detected in audio.' };
    }

    void logCloudflareNeurons(opts.adminClient, { neurons: 18, textRequests: 1 });
    return { ok: true, text };
  } catch (err: any) {
    return {
      ok: false,
      text: null,
      error: err?.name === 'AbortError' ? 'Transcription timed out' : String(err?.message || err),
    };
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * 4. Natural Voice Synthesis via @cf/deepgram/aura-1 for Premium AI Friend voice playback.
 */
export async function cfTextToSpeech(opts: {
  text: string;
  speaker?: 'asteria' | 'luna' | 'stella' | 'athena' | 'hera' | 'orion' | 'arcas' | 'perseus' | 'angus' | 'orpheus' | 'helios' | 'zeus';
  timeoutMs?: number;
  adminClient?: SupabaseClient | null;
}): Promise<CfTtsResult> {
  const creds = getCloudflareCredentials();
  if (!creds) {
    return { ok: false, error: 'Voice synthesis service not configured.' };
  }

  const cleanText = sanitizeWhiteLabelText(opts.text).slice(0, 650).trim();
  if (!cleanText) {
    return { ok: false, error: 'Nothing to speak.' };
  }

  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${creds.accountId}/ai/run/${CF_TTS_MODEL}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), opts.timeoutMs ?? 25000);

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${creds.apiToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        text: cleanText,
        speaker: opts.speaker || 'asteria',
      }),
      signal: controller.signal,
      cache: 'no-store',
    });

    if (!res.ok) {
      const rawErr = await res.text().catch(() => '');
      const parsed = parseCloudflareError(res.status, rawErr);
      return {
        ok: false,
        status: res.status,
        rateLimited: parsed.rateLimited,
        quotaExceeded: parsed.quotaExceeded,
        error: parsed.message,
      };
    }

    const ct = res.headers.get('content-type') || 'audio/mpeg';
    let audioBuf: Buffer;
    if (ct.includes('application/json')) {
      const json = await res.json().catch(() => null);
      const b64 = json?.result?.audio || json?.audio || '';
      if (!b64) {
        return { ok: false, error: 'Empty audio response.' };
      }
      audioBuf = Buffer.from(b64, 'base64');
    } else {
      audioBuf = Buffer.from(await res.arrayBuffer());
    }

    if (!audioBuf || audioBuf.byteLength < 100) {
      return { ok: false, error: 'Generated audio was empty.' };
    }

    void logCloudflareNeurons(opts.adminClient, { neurons: 15, textRequests: 1 });
    return {
      ok: true,
      buffer: audioBuf,
      contentType: ct.includes('audio/') ? ct : 'audio/mpeg',
    };
  } catch (err: any) {
    return {
      ok: false,
      error: err?.name === 'AbortError' ? 'Voice synthesis timed out' : String(err?.message || err),
    };
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Admin telemetry helper: fetch live Magic Hour account credits (GET /v1/account).
 */
export async function getMagicHourAccountStatus(): Promise<{
  configured: boolean;
  ok: boolean;
  credits: number | null;
  detail: string;
}> {
  const apiKey = process.env.MAGIC_HOUR_API_KEY?.trim();
  if (!apiKey) {
    return { configured: false, ok: false, credits: null, detail: 'Not configured' };
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch('https://api.magichour.ai/v1/account', {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: controller.signal,
      cache: 'no-store',
    });
    if (!res.ok) {
      return { configured: true, ok: false, credits: null, detail: `HTTP ${res.status}` };
    }
    const json = await res.json().catch(() => ({}));
    const credits =
      typeof json?.credits === 'number'
        ? json.credits
        : typeof json?.available_credits === 'number'
        ? json.available_credits
        : typeof json?.balance === 'number'
        ? json.balance
        : null;
    return {
      configured: true,
      ok: true,
      credits,
      detail: credits !== null ? `${credits.toLocaleString()} credits` : 'Connected',
    };
  } catch (err: any) {
    return {
      configured: true,
      ok: false,
      credits: null,
      detail: err?.name === 'AbortError' ? 'Timed out' : 'Unreachable',
    };
  } finally {
    clearTimeout(timeout);
  }
}
