'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Sparkles, X, Wand2 } from 'lucide-react';
import { authFetch } from '@/utils/authFetch';

interface ExploreAiProfileNudgeProps {
  onOpenAiProfile: () => void;
}

const ACTIVE_INTERACTION_WINDOW_MS = 30_000;

/**
 * Active-Only Explore AI Profile Alert (Strict 5-View Cap).
 * - Triggers ONLY when `has_created_ai_profile === false` AND `ai_profile_prompt_count < 5`.
 * - Triggers ONLY while the user is actively using the app (`document.visibilityState === 'visible'`
 *   AND a real pointer/touch/scroll/wheel interaction occurred within the last 30 seconds).
 * - NEVER triggers or increments while idle, backgrounded, or inactive.
 * - Increments `ai_profile_prompt_count` by 1 ONLY when actively rendered on screen.
 */
export default function ExploreAiProfileNudge({
  onOpenAiProfile,
}: ExploreAiProfileNudgeProps) {
  const [visible, setVisible] = useState(false);
  const [eligible, setEligible] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const lastInteractionAtRef = useRef<number>(0);
  const incrementedThisVisitRef = useRef<boolean>(false);

  // 1. Check server eligibility on Explore mount
  useEffect(() => {
    let cancelled = false;

    authFetch('/api/ai-profile/nudge', { method: 'GET' })
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        if (data?.success && data.shouldPrompt === true) {
          setEligible(true);
        } else {
          setEligible(false);
        }
      })
      .catch(() => {});

    const onProfileUpdated = (e: Event) => {
      const detail = (e as CustomEvent)?.detail || {};
      if (detail?.has_created_ai_profile === true || detail?.profile?.has_created_ai_profile === true) {
        setEligible(false);
        setVisible(false);
      }
    };
    window.addEventListener('horpal:profile-updated', onProfileUpdated);

    return () => {
      cancelled = true;
      window.removeEventListener('horpal:profile-updated', onProfileUpdated);
    };
  }, []);

  // 2. Track real active interactions & render ONLY when visible + active within 30s
  useEffect(() => {
    if (!eligible || dismissed || visible) return;

    const tryTriggerIfActive = () => {
      if (dismissed || incrementedThisVisitRef.current) return;
      if (typeof document === 'undefined' || document.visibilityState !== 'visible') return;
      const elapsed = Date.now() - lastInteractionAtRef.current;
      if (lastInteractionAtRef.current <= 0 || elapsed > ACTIVE_INTERACTION_WINDOW_MS) return;

      incrementedThisVisitRef.current = true;
      setVisible(true);

      // Increment persistent Supabase counter ONLY once actively rendered to user
      authFetch('/api/ai-profile/nudge', { method: 'POST' })
        .then((r) => r.json())
        .then((res) => {
          if (res && res.shouldPrompt === false) {
            setEligible(false);
          }
        })
        .catch(() => {});
    };

    const recordRealInteraction = () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      lastInteractionAtRef.current = Date.now();
      tryTriggerIfActive();
    };

    const events: Array<keyof WindowEventMap> = [
      'pointerdown',
      'touchstart',
      'scroll',
      'wheel',
      'keydown',
    ];
    events.forEach((ev) =>
      window.addEventListener(ev, recordRealInteraction, { passive: true, capture: true })
    );

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        tryTriggerIfActive();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      events.forEach((ev) =>
        window.removeEventListener(ev, recordRealInteraction, { capture: true } as any)
      );
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [eligible, dismissed, visible]);

  if (!visible || dismissed) return null;

  return (
    <div
      role="status"
      className="fixed bottom-24 sm:bottom-8 left-1/2 -translate-x-1/2 z-[9500] w-[94vw] max-w-md px-1 animate-in slide-in-from-bottom-4 fade-in duration-300"
    >
      <div className="relative overflow-hidden rounded-3xl border border-amber-400/55 bg-gradient-to-r from-[#191321]/95 via-[#12101a]/95 to-[#1a1510]/95 p-4 shadow-[0_20px_60px_rgba(0,0,0,0.9),0_0_30px_rgba(245,196,81,0.22)] backdrop-blur-2xl">
        <div className="pointer-events-none absolute -top-10 -right-10 h-28 w-28 rounded-full bg-amber-400/20 blur-2xl" />
        <div className="relative flex items-center gap-3.5">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-300 via-yellow-400 to-fuchsia-500 text-black shadow-[0_0_24px_rgba(245,196,81,0.5)]">
            <Sparkles className="h-6 w-6" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-amber-300">
              Stand Out On HorPal
            </p>
            <p className="text-sm font-black text-white leading-snug">
              Create your HD AI Profile photo in 5 seconds
            </p>
            <p className="text-[11px] text-zinc-300 mt-0.5">
              Boost matches &amp; replies with studio-grade portraits.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setDismissed(true)}
            aria-label="Dismiss AI Profile prompt"
            className="self-start w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/70 shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="mt-3 flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setDismissed(true);
              onOpenAiProfile();
            }}
            className="flex-1 py-2.5 px-4 rounded-2xl bg-gradient-to-r from-amber-400 via-yellow-400 to-fuchsia-500 text-black font-black text-xs uppercase tracking-wider shadow-[0_6px_20px_rgba(245,196,81,0.35)] hover:brightness-105 active:scale-[0.98] transition inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Wand2 className="w-3.5 h-3.5" />
            <span>Create AI Profile</span>
          </button>
          <button
            type="button"
            onClick={() => setDismissed(true)}
            className="py-2.5 px-3.5 rounded-2xl bg-white/10 hover:bg-white/15 text-xs font-bold text-zinc-300 transition cursor-pointer"
          >
            Later
          </button>
        </div>
      </div>
    </div>
  );
}
