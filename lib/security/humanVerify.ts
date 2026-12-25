// Server-only multi-layer anti-bot human verification engine.
// Primary: Cloudflare Turnstile (when NEXT_PUBLIC_TURNSTILE_SITE_KEY + TURNSTILE_SECRET_KEY are set).
// Fallback (works day-1 zero-config): HMAC-SHA256 signed interactive slide-to-verify challenge
// + minimum human duration check + hidden honeypot + disposable email blocker + per-IP rate limiter.

import crypto from 'node:crypto';

const CHALLENGE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const PASS_TOKEN_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MIN_HUMAN_DURATION_MS = 1500;
const SLIDER_TOLERANCE_PCT = 9;

// In-memory single-use nonce store & per-IP rate limit buckets (bounded & auto-pruned)
const usedNonces = new Map<string, number>();
const rateBuckets = new Map<string, number[]>();

function getSigningSecret(): string {
  const raw =
    process.env.HUMAN_VERIFY_SECRET ||
    process.env.TURNSTILE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.PAYSTACK_SECRET_KEY ||
    'horpal-human-shield-v1-ephemeral';
  return crypto.createHash('sha256').update(`horpal-shield:${raw}`).digest('hex');
}

function b64urlEncode(input: string): string {
  return Buffer.from(input, 'utf8').toString('base64url');
}

function b64urlDecode(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf8');
}

function sign(payload: string): string {
  return crypto.createHmac('sha256', getSigningSecret()).update(payload).digest('base64url');
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function pruneMaps(now: number) {
  if (usedNonces.size > 5000) {
    for (const [k, exp] of usedNonces.entries()) {
      if (exp < now) usedNonces.delete(k);
    }
  }
  if (rateBuckets.size > 5000) {
    for (const [k, arr] of rateBuckets.entries()) {
      const fresh = arr.filter((t) => now - t < 15 * 60 * 1000);
      if (fresh.length === 0) rateBuckets.delete(k);
      else rateBuckets.set(k, fresh);
    }
  }
}

export function isTurnstileConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() &&
      process.env.TURNSTILE_SECRET_KEY?.trim()
  );
}

export function getClientIp(request: Request): string {
  const xff = request.headers.get('x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first;
  }
  return (
    request.headers.get('x-real-ip')?.trim() ||
    request.headers.get('cf-connecting-ip')?.trim() ||
    'unknown'
  );
}

export function checkRateLimit(
  ip: string,
  bucket: string,
  limit: number = 15,
  windowMs: number = 10 * 60 * 1000
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  pruneMaps(now);
  const key = `${bucket}:${ip || 'unknown'}`;
  const prev = (rateBuckets.get(key) || []).filter((ts) => now - ts < windowMs);
  if (prev.length >= limit) {
    const oldest = prev[0] || now;
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000)),
    };
  }
  prev.push(now);
  rateBuckets.set(key, prev);
  return { allowed: true, retryAfterSec: 0 };
}

const DISPOSABLE_EXACT = new Set([
  'mailinator.com',
  'mailinator.net',
  'mailinator2.com',
  'guerrillamail.com',
  'guerrillamail.net',
  'guerrillamail.org',
  'guerrillamail.biz',
  'guerrillamail.de',
  'guerrillamailblock.com',
  'grr.la',
  'sharklasers.com',
  'spam4.me',
  'yopmail.com',
  'yopmail.fr',
  'yopmail.net',
  'cool.fr.nf',
  'jetable.fr.nf',
  'nospam.ze.tc',
  'nomail.xl.cx',
  '10minutemail.com',
  '10minutemail.net',
  '10minemail.com',
  'minutemail.com',
  'temp-mail.org',
  'temp-mail.io',
  'tempmail.com',
  'tempmail.net',
  'tempmail.de',
  'tempmail.email',
  'tempmail.plus',
  'tempmailo.com',
  'tmpmail.org',
  'tmpmail.net',
  'throwaway.email',
  'throwawaymail.com',
  'trashmail.com',
  'trashmail.me',
  'trashmail.net',
  'trashmail.org',
  'trashmail.ws',
  'trash-mail.com',
  'getnada.com',
  'nada.email',
  'dispostable.com',
  'maildrop.cc',
  'fakeinbox.com',
  'mohmal.com',
  'burnermail.io',
  'mailnesia.com',
  'emailondeck.com',
  'inboxkitten.com',
  'mytemp.email',
  'tempinbox.com',
  'spamgourmet.com',
  'mailcatch.com',
  'generator.email',
  'crazymailing.com',
  'dropmail.me',
  'linshiyouxiang.net',
  'moakt.com',
  'mintemail.com',
  'nada.ltd',
  'spambox.us',
  'wegwerfmail.de',
]);

const DISPOSABLE_PREFIX_PATTERNS = [
  /^tempmail\./i,
  /^temp-mail\./i,
  /^tmpmail\./i,
  /^guerrillamail\./i,
  /^10minutemail\./i,
  /^trashmail\./i,
  /^yopmail\./i,
  /^mailinator\./i,
];

export function isDisposableEmail(email?: string | null): boolean {
  const clean = String(email || '').trim().toLowerCase();
  if (!clean || !clean.includes('@')) return false;
  const domain = clean.split('@').pop()?.trim() || '';
  if (!domain) return false;
  if (DISPOSABLE_EXACT.has(domain)) return true;
  if (DISPOSABLE_PREFIX_PATTERNS.some((re) => re.test(domain))) return true;
  // Check parent domain (e.g. sub.mailinator.com)
  const parts = domain.split('.');
  if (parts.length > 2) {
    const parent = parts.slice(-2).join('.');
    if (DISPOSABLE_EXACT.has(parent)) return true;
  }
  return false;
}

export interface HumanChallengePayload {
  nonce: string;
  targetPct: number;
  issuedAt: number;
  expiresAt: number;
}

export function createHumanChallenge(): {
  mode: 'turnstile' | 'horpal_shield';
  challengeToken: string;
  targetPct: number;
  expiresAt: number;
  turnstileSiteKey?: string;
} {
  const now = Date.now();
  const nonce = crypto.randomBytes(16).toString('hex');
  const targetPct = 62 + crypto.randomInt(0, 27); // 62..88 inclusive
  const expiresAt = now + CHALLENGE_TTL_MS;

  const payload: HumanChallengePayload = {
    nonce,
    targetPct,
    issuedAt: now,
    expiresAt,
  };
  const encoded = b64urlEncode(JSON.stringify(payload));
  const sig = sign(encoded);

  if (isTurnstileConfigured()) {
    return {
      mode: 'turnstile',
      challengeToken: `${encoded}.${sig}`,
      targetPct,
      expiresAt,
      turnstileSiteKey: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY!.trim(),
    };
  }

  return {
    mode: 'horpal_shield',
    challengeToken: `${encoded}.${sig}`,
    targetPct,
    expiresAt,
  };
}

export function issueHumanPassToken(mode: 'turnstile' | 'horpal_shield', ip: string): string {
  const now = Date.now();
  const payload = {
    v: 1,
    mode,
    ipHash: crypto.createHash('sha256').update(ip || 'unknown').digest('hex').slice(0, 16),
    nonce: crypto.randomBytes(10).toString('hex'),
    iat: now,
    exp: now + PASS_TOKEN_TTL_MS,
  };
  const encoded = b64urlEncode(JSON.stringify(payload));
  return `${encoded}.${sign(encoded)}`;
}

export function verifyHumanPassToken(token?: string | null): boolean {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return false;
  if (!timingSafeEqualStr(sig, sign(encoded))) return false;
  try {
    const parsed = JSON.parse(b64urlDecode(encoded));
    if (!parsed || typeof parsed.exp !== 'number') return false;
    return Date.now() <= parsed.exp;
  } catch {
    return false;
  }
}

async function verifyTurnstileTokenRemote(token: string, ip: string): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret || !token) return false;
  try {
    const body = new URLSearchParams();
    body.set('secret', secret);
    body.set('response', token);
    if (ip && ip !== 'unknown') body.set('remoteip', ip);

    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    if (!res.ok) return false;
    const json = await res.json();
    return Boolean(json?.success);
  } catch {
    return false;
  }
}

export interface VerifyHumanInput {
  ip: string;
  turnstileToken?: string | null;
  challengeToken?: string | null;
  sliderPct?: number | null;
  durationMs?: number | null;
  honeypot?: string | null;
  email?: string | null;
  action?: string;
}

export async function verifyHumanSubmission(input: VerifyHumanInput): Promise<{
  ok: boolean;
  error?: string;
  passToken?: string;
  mode?: 'turnstile' | 'horpal_shield';
  status?: number;
}> {
  const now = Date.now();
  pruneMaps(now);

  // 1. Per-IP rate limit
  const rl = checkRateLimit(input.ip, `verify_human:${input.action || 'default'}`, 25, 10 * 60 * 1000);
  if (!rl.allowed) {
    return {
      ok: false,
      status: 429,
      error: `Too many verification attempts. Please wait ${rl.retryAfterSec}s and try again.`,
    };
  }

  // 2. Hidden honeypot trap (reject silently with generic message)
  if (input.honeypot && String(input.honeypot).trim().length > 0) {
    return {
      ok: false,
      status: 400,
      error: 'Verification could not be completed. Please try again.',
    };
  }

  // 3. Disposable email blocker
  if (input.email && isDisposableEmail(input.email)) {
    return {
      ok: false,
      status: 400,
      error: 'Temporary or disposable email addresses are not allowed. Please use a real email address.',
    };
  }

  // 4. Primary Layer: Cloudflare Turnstile (if configured and token provided)
  if (isTurnstileConfigured() && input.turnstileToken) {
    const valid = await verifyTurnstileTokenRemote(String(input.turnstileToken), input.ip);
    if (!valid) {
      return {
        ok: false,
        status: 400,
        error: 'Human verification expired or failed. Please complete the check again.',
      };
    }
    return {
      ok: true,
      mode: 'turnstile',
      passToken: issueHumanPassToken('turnstile', input.ip),
    };
  }

  // 5. Fallback Layer: Built-in HorPal Human Shield (HMAC signed single-use slide challenge)
  if (!input.challengeToken || typeof input.challengeToken !== 'string') {
    return {
      ok: false,
      status: 400,
      error: 'Missing verification challenge. Please refresh and slide to verify.',
    };
  }

  const parts = input.challengeToken.split('.');
  if (parts.length !== 2) {
    return { ok: false, status: 400, error: 'Invalid verification challenge. Please try again.' };
  }
  const [encoded, sig] = parts;
  if (!encoded || !sig || !timingSafeEqualStr(sig, sign(encoded))) {
    return { ok: false, status: 400, error: 'Verification signature invalid. Please retry.' };
  }

  let payload: HumanChallengePayload;
  try {
    payload = JSON.parse(b64urlDecode(encoded));
  } catch {
    return { ok: false, status: 400, error: 'Corrupted verification challenge. Please retry.' };
  }

  if (!payload?.nonce || typeof payload.expiresAt !== 'number' || typeof payload.targetPct !== 'number') {
    return { ok: false, status: 400, error: 'Malformed verification challenge. Please retry.' };
  }

  if (now > payload.expiresAt) {
    return { ok: false, status: 400, error: 'Verification challenge expired. Please slide again.' };
  }

  if (usedNonces.has(payload.nonce)) {
    return { ok: false, status: 400, error: 'Challenge already used. Please request a fresh check.' };
  }

  const duration = Number(input.durationMs ?? 0);
  if (!Number.isFinite(duration) || duration < MIN_HUMAN_DURATION_MS) {
    return {
      ok: false,
      status: 400,
      error: 'Verification happened too quickly. Please slide smoothly onto the golden target.',
    };
  }

  const sliderPct = Number(input.sliderPct ?? -1);
  if (!Number.isFinite(sliderPct) || Math.abs(sliderPct - payload.targetPct) > SLIDER_TOLERANCE_PCT) {
    return {
      ok: false,
      status: 400,
      error: 'Align the gold shield inside the glowing target zone to verify.',
    };
  }

  // Mark nonce consumed to prevent replay attacks
  usedNonces.set(payload.nonce, payload.expiresAt + 60_000);

  return {
    ok: true,
    mode: 'horpal_shield',
    passToken: issueHumanPassToken('horpal_shield', input.ip),
  };
}
