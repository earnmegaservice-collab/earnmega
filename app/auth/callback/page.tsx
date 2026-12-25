'use client';

import React, { useEffect, useState, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { ShieldCheck, AlertTriangle, Loader2, ArrowLeft } from 'lucide-react';
import { supabase } from '@/utils/supabase';
import { OAUTH_NEXT_KEY, formatAuthError } from '@/utils/authHelpers';
import { verifyPillarStatusFromServer, PillarId } from '@/utils/pillarAccess';

function safeRelativePath(raw: string | null | undefined): string {
  if (!raw) return '/';
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return '/';
  return trimmed;
}

function AuthCallbackContent() {
  const searchParams = useSearchParams();
  const [error, setError] = useState<string | null>(null);
  const [retryHref, setRetryHref] = useState<string>('/');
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

    const warmEntitlementCache = async (userId: string, email: string, pillarParam: string | null) => {
      const pillar: PillarId =
        pillarParam === '2' ? 2 : pillarParam === '3' ? 3 : 1;
      try {
        await Promise.race([
          verifyPillarStatusFromServer(userId, pillar, email).then((verified) => {
            try {
              sessionStorage.setItem(
                `horpal_ent_cache_v1_${userId}`,
                JSON.stringify({
                  ts: Date.now(),
                  email: verified.email || email,
                  entitlementRow: verified.entitlementRow,
                  pillar1Paid: verified.pillar1Paid,
                  pillar2Paid: verified.pillar2Paid,
                  pillar3Paid: verified.pillar3Paid,
                })
              );
            } catch {}
          }),
          new Promise((resolve) => setTimeout(resolve, 800)),
        ]);
      } catch {}
    };

    const run = async () => {
      const destination = resolveDestination();
      const baseClean = safeRelativePath(searchParams.get('next') || destination.split('?')[0] || '/');
      if (active) setRetryHref(baseClean);

      try {
        const oauthError = searchParams.get('error') || searchParams.get('error_description');
        if (oauthError) {
          if (active) setError(formatAuthError(oauthError).message);
          return;
        }

        const code = searchParams.get('code');
        const verifyPillarParam = searchParams.get('verify_pillar');
        let activeUser: { id: string; email?: string } | null = null;

        // 1. Check if session is already established (e.g., detectSessionInUrl already consumed code)
        const {
          data: { session: existingSession },
        } = await supabase.auth.getSession();

        if (existingSession?.user) {
          activeUser = existingSession.user;
        } else if (code) {
          // 2. Exchange PKCE code cleanly on client (verifier lives in localStorage)
          if (active) setStatusText('Verifying encrypted sign-in...');
          const { data, error: exErr } = await supabase.auth.exchangeCodeForSession(code);
          if (exErr) {
            // Re-check session in case a concurrent tab/listener already exchanged the code
            const {
              data: { session: retrySession },
            } = await supabase.auth.getSession();
            if (retrySession?.user) {
              activeUser = retrySession.user;
            } else {
              if (active) setError(formatAuthError(exErr).message);
              return;
            }
          } else if (data?.session?.user) {
            activeUser = data.session.user;
          } else {
            const {
              data: { session: fallbackSession },
            } = await supabase.auth.getSession();
            if (fallbackSession?.user) {
              activeUser = fallbackSession.user;
            } else {
              if (active) setError('Could not finalize your session. Please try signing in again.');
              return;
            }
          }
        } else if (window.location.hash && window.location.hash.includes('access_token')) {
          await new Promise((resolve) => setTimeout(resolve, 600));
          const {
            data: { session: hashSession },
          } = await supabase.auth.getSession();
          if (hashSession?.user) {
            activeUser = hashSession.user;
          }
        }

        if (activeUser?.id) {
          if (active) setStatusText('Verified! Opening your workspace...');
          await warmEntitlementCache(activeUser.id, activeUser.email || '', verifyPillarParam);
        } else if (active) {
          setStatusText('Returning you to HorPal...');
        }

        window.location.replace(destination);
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
    <div className="min-h-screen w-full bg-[#050507] text-white flex items-center justify-center p-6">
      <div className="w-full max-w-md rounded-3xl border border-white/10 bg-[#0A0A10]/95 backdrop-blur-2xl p-8 text-center shadow-[0_24px_80px_rgba(0,0,0,0.85)]">
        {error ? (
          <>
            <div className="w-14 h-14 mx-auto mb-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-center">
              <AlertTriangle className="w-7 h-7 text-rose-400" strokeWidth={1.6} />
            </div>
            <h1 className="text-xl font-bold text-white mb-2">Sign-In Interrupted</h1>
            <p className="text-sm text-zinc-400 mb-6 leading-relaxed">{error}</p>
            <Link
              href={retryHref}
              className="inline-flex items-center justify-center gap-2 w-full min-h-[48px] px-5 rounded-2xl bg-white text-black font-bold text-sm hover:bg-zinc-100 transition"
            >
              <ArrowLeft className="w-4 h-4" />
              Return &amp; Try Again
            </Link>
          </>
        ) : (
          <>
            <div className="w-14 h-14 mx-auto mb-5 rounded-2xl bg-white/[0.05] border border-white/15 flex items-center justify-center">
              <ShieldCheck className="w-7 h-7 text-[#F5C451]" strokeWidth={1.6} />
            </div>
            <h1 className="text-xl font-bold text-white mb-2">Securing Your Session</h1>
            <p className="text-sm text-zinc-400 mb-5 flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-[#F5C451]" />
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
        <div className="min-h-screen bg-[#050507] text-zinc-400 flex items-center justify-center text-xs font-mono tracking-widest uppercase">
          Verifying Session...
        </div>
      }
    >
      <AuthCallbackContent />
    </Suspense>
  );
}
