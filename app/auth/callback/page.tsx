'use client';

import React, { useEffect, useState, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { ShieldCheck, AlertTriangle, Loader2, ArrowLeft } from 'lucide-react';
import { supabase } from '@/utils/supabase';
import { OAUTH_NEXT_KEY, formatAuthError } from '@/utils/authHelpers';

function safeRelativePath(raw: string | null | undefined): string {
  if (!raw) return '/';
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return '/';
  return trimmed;
}

function AuthCallbackContent() {
  const searchParams = useSearchParams();
  const [error, setError] = useState<string | null>(null);
  const [statusText, setStatusText] = useState('Completing secure HorPal sign-in...');

  useEffect(() => {
    let active = true;

    const resolveDestination = (): string => {
      const fromParam = searchParams.get('next');
      let storedNext: string | null = null;
      try {
        storedNext = sessionStorage.getItem(OAUTH_NEXT_KEY);
        sessionStorage.removeItem(OAUTH_NEXT_KEY);
      } catch {}

      const basePath = safeRelativePath(fromParam || storedNext || '/');
      const verifyPillar = searchParams.get('verify_pillar');

      if (verifyPillar === '1' || verifyPillar === '2' || verifyPillar === '3') {
        const url = new URL(basePath, window.location.origin);
        if (!url.searchParams.has('verify_pillar')) {
          url.searchParams.set('verify_pillar', verifyPillar);
        }
        return `${url.pathname}${url.search}${url.hash}`;
      }
      return basePath;
    };

    const run = async () => {
      try {
        const oauthError = searchParams.get('error') || searchParams.get('error_description');
        if (oauthError) {
          if (active) setError(formatAuthError(oauthError).message);
          return;
        }

        const code = searchParams.get('code');

        // 1. Check if session is already established (e.g., detectSessionInUrl already consumed code)
        const {
          data: { session: existingSession },
        } = await supabase.auth.getSession();

        if (existingSession?.user) {
          if (active) setStatusText('Verified! Redirecting you now...');
          window.location.replace(resolveDestination());
          return;
        }

        // 2. Exchange PKCE code cleanly on client (verifier lives in localStorage)
        if (code) {
          if (active) setStatusText('Exchanging encrypted session key...');
          const { data, error: exErr } = await supabase.auth.exchangeCodeForSession(code);
          if (exErr) {
            // Re-check session in case a concurrent tab/listener already exchanged the code
            const {
              data: { session: retrySession },
            } = await supabase.auth.getSession();
            if (!retrySession?.user) {
              if (active) setError(formatAuthError(exErr).message);
              return;
            }
          } else if (!data?.session) {
            const {
              data: { session: fallbackSession },
            } = await supabase.auth.getSession();
            if (!fallbackSession?.user) {
              if (active) setError('Could not finalize your session. Please try signing in again.');
              return;
            }
          }
        } else {
          // Wait briefly for hash-token implicit flow if present
          if (window.location.hash && window.location.hash.includes('access_token')) {
            await new Promise((resolve) => setTimeout(resolve, 600));
            const {
              data: { session: hashSession },
            } = await supabase.auth.getSession();
            if (hashSession?.user) {
              window.location.replace(resolveDestination());
              return;
            }
          }
        }

        if (active) setStatusText('Redirecting you back to HorPal...');
        window.location.replace(resolveDestination());
      } catch (err: any) {
        if (active) setError(formatAuthError(err).message);
      }
    };

    void run();
    return () => {
      active = false;
    };
  }, [searchParams]);

  return (
    <div className="min-h-screen w-full bg-[#050508] text-white flex items-center justify-center p-6">
      <div className="w-full max-w-md rounded-3xl border border-[#E8BD54]/30 bg-[#0A0A12]/90 backdrop-blur-2xl p-8 text-center shadow-[0_0_60px_rgba(232,189,84,0.12)]">
        {error ? (
          <>
            <div className="w-14 h-14 mx-auto mb-4 rounded-2xl bg-rose-500/15 border border-rose-500/40 flex items-center justify-center">
              <AlertTriangle className="w-7 h-7 text-rose-400" />
            </div>
            <h1 className="text-xl font-black text-white mb-2">Sign-In Interrupted</h1>
            <p className="text-sm text-zinc-300 mb-6 leading-relaxed">{error}</p>
            <Link
              href="/"
              className="inline-flex items-center justify-center gap-2 w-full py-3.5 px-5 rounded-xl bg-gradient-to-r from-[#E8BD54] to-[#A8741A] text-black font-black text-sm hover:opacity-95 transition"
            >
              <ArrowLeft className="w-4 h-4" />
              Return to HorPal &amp; Retry
            </Link>
          </>
        ) : (
          <>
            <div className="w-14 h-14 mx-auto mb-5 rounded-2xl bg-[#E8BD54]/15 border border-[#E8BD54]/40 flex items-center justify-center">
              <ShieldCheck className="w-7 h-7 text-[#E8BD54]" />
            </div>
            <h1 className="text-xl font-black text-white mb-2">Securing Your Session</h1>
            <p className="text-sm text-zinc-400 mb-5 flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-[#E8BD54]" />
              {statusText}
            </p>
            <p className="text-[11px] text-zinc-500">HorPal Encrypted Single Sign-On</p>
          </>
        )}
      </div>
    </div>
  );
}

export default function AuthCallbackPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#050508] text-[#E8BD54] flex items-center justify-center text-xs font-mono tracking-widest uppercase">
          Verifying Session...
        </div>
      }
    >
      <AuthCallbackContent />
    </Suspense>
  );
}
