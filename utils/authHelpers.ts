// Shared client-side authentication helpers: friendly error parsing,
// PKCE-safe Google OAuth redirect, and 1-tap confirmation email resend.

import { supabase } from './supabase';
import { VERIFY_TARGET_KEY, PillarId } from './pillarAccess';

export const OAUTH_NEXT_KEY = 'horpal_oauth_next';

export interface FormattedAuthError {
  message: string;
  isUnconfirmedEmail: boolean;
  isInvalidCredentials: boolean;
  isSuspended: boolean;
}

export function formatAuthError(err: unknown): FormattedAuthError {
  const raw =
    typeof err === 'string'
      ? err
      : String((err as any)?.message || (err as any)?.error_description || '');
  const lower = raw.toLowerCase();

  if (lower.includes('email not confirmed') || lower.includes('confirm your email')) {
    return {
      message: 'Your email address is not confirmed yet. Tap below to resend your verification link.',
      isUnconfirmedEmail: true,
      isInvalidCredentials: false,
      isSuspended: false,
    };
  }

  if (lower.includes('invalid login credentials') || lower.includes('invalid email or password')) {
    return {
      message: 'Incorrect email or password. Double-check your details or tap Forgot Password.',
      isUnconfirmedEmail: false,
      isInvalidCredentials: true,
      isSuspended: false,
    };
  }

  if (lower.includes('suspended') || lower.includes('banned') || lower.includes('user is banned')) {
    return {
      message: 'This account is currently suspended. Please contact support at horpalservice@gmail.com.',
      isUnconfirmedEmail: false,
      isInvalidCredentials: false,
      isSuspended: true,
    };
  }

  if (lower.includes('already registered') || lower.includes('already exists')) {
    return {
      message: 'An account with this email already exists. Switch to Sign In instead.',
      isUnconfirmedEmail: false,
      isInvalidCredentials: false,
      isSuspended: false,
    };
  }

  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return {
      message: 'Too many attempts. Please wait a minute and try again.',
      isUnconfirmedEmail: false,
      isInvalidCredentials: false,
      isSuspended: false,
    };
  }

  // Strip any accidental backend platform names
  const sanitized = raw
    .replace(/supabase/gi, 'HorPal Auth')
    .replace(/gotrue/gi, 'HorPal Auth')
    .trim();

  return {
    message: sanitized || 'Authentication failed. Please verify your details and try again.',
    isUnconfirmedEmail: false,
    isInvalidCredentials: false,
    isSuspended: false,
  };
}

export const OAUTH_TIMEOUT_MESSAGE =
  "Google sign-in took too long to redirect. Tap 'Continue with Google' to retry.";

export function createOAuthSafetyTimeout(onTimeout: () => void, ms = 8000): () => void {
  if (typeof window === 'undefined') return () => {};
  const timer = window.setTimeout(() => {
    oauthInFlight = false;
    onTimeout();
  }, ms);
  return () => {
    window.clearTimeout(timer);
  };
}

let oauthInFlight = false;
let oauthResetTimer: number | null = null;
let oauthFallbackRedirectTimer: number | null = null;

function clearOAuthTimers() {
  if (oauthResetTimer) {
    window.clearTimeout(oauthResetTimer);
    oauthResetTimer = null;
  }
  if (oauthFallbackRedirectTimer) {
    window.clearTimeout(oauthFallbackRedirectTimer);
    oauthFallbackRedirectTimer = null;
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('pageshow', () => {
    oauthInFlight = false;
    clearOAuthTimers();
  });
}

export function isOAuthInFlight(): boolean {
  return oauthInFlight;
}

export async function startGoogleOAuth(
  nextPath: string = '/',
  verifyPillar?: PillarId
): Promise<{ error?: string; url?: string }> {
  if (typeof window === 'undefined') return { error: 'Browser context required.' };
  if (oauthInFlight) return {};

  oauthInFlight = true;
  clearOAuthTimers();
  oauthResetTimer = window.setTimeout(() => {
    oauthInFlight = false;
    clearOAuthTimers();
  }, 8000);

  const safeNext = nextPath.startsWith('/') && !nextPath.startsWith('//') ? nextPath : '/';

  try {
    sessionStorage.setItem(OAUTH_NEXT_KEY, safeNext);
    if (verifyPillar === 1 || verifyPillar === 2 || verifyPillar === 3) {
      sessionStorage.setItem(VERIFY_TARGET_KEY, `pillar${verifyPillar}`);
    } else {
      // Strictly never set Pillar 1/2/3 verification flags for Pillar 4 (/services) or /creator-bounty
      sessionStorage.removeItem(VERIFY_TARGET_KEY);
    }
  } catch {}

  const callbackUrl = new URL('/auth/callback', window.location.origin);
  callbackUrl.searchParams.set('next', safeNext);
  if (verifyPillar === 1 || verifyPillar === 2 || verifyPillar === 3) {
    callbackUrl.searchParams.set('verify_pillar', String(verifyPillar));
  }

  try {
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: callbackUrl.toString(),
        queryParams: { prompt: 'select_account' },
      },
    });

    if (error) {
      oauthInFlight = false;
      clearOAuthTimers();
      try {
        sessionStorage.removeItem(OAUTH_NEXT_KEY);
        sessionStorage.removeItem(VERIFY_TARGET_KEY);
      } catch {}
      return { error: formatAuthError(error).message };
    }

    if (data?.url) {
      const targetUrl = data.url;
      oauthFallbackRedirectTimer = window.setTimeout(() => {
        try {
          window.location.assign(targetUrl);
        } catch {}
      }, 300);
      return { url: targetUrl };
    }

    return {};
  } catch (err) {
    oauthInFlight = false;
    clearOAuthTimers();
    return { error: formatAuthError(err).message };
  }
}

export async function resendConfirmationEmail(
  email: string
): Promise<{ ok: boolean; message: string }> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return { ok: false, message: 'Enter your email address first.' };
  }

  const redirectTo =
    typeof window !== 'undefined' ? `${window.location.origin}/auth/callback?next=/` : undefined;

  const { error } = await supabase.auth.resend({
    type: 'signup',
    email: cleanEmail,
    options: redirectTo ? { emailRedirectTo: redirectTo } : undefined,
  });

  if (error) {
    return { ok: false, message: formatAuthError(error).message };
  }

  return {
    ok: true,
    message: `Confirmation email sent to ${cleanEmail}! Check your inbox and spam folder.`,
  };
}
