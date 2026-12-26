'use client';

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { ShieldCheck, ShieldAlert, RotateCcw, Loader2, MoveHorizontal } from 'lucide-react';

declare global {
  interface Window {
    turnstile?: {
      render: (container: HTMLElement, options: Record<string, any>) => string;
      reset: (widgetId: string) => void;
      remove: (widgetId: string) => void;
    };
  }
}

export interface HumanVerifyResult {
  verified: boolean;
  passToken: string | null;
  turnstileToken: string | null;
  honeypot: string;
}

interface HumanVerifyWidgetProps {
  action?: string;
  email?: string;
  resetSignal?: number;
  onChange: (result: HumanVerifyResult) => void;
  className?: string;
}

export function HumanVerifyWidget({
  action = 'auth',
  email = '',
  resetSignal = 0,
  onChange,
  className = '',
}: HumanVerifyWidgetProps) {
  const [mode, setMode] = useState<'loading' | 'turnstile' | 'horpal_shield' | 'error'>('loading');
  const [turnstileSiteKey, setTurnstileSiteKey] = useState<string | null>(null);
  const [challengeToken, setChallengeToken] = useState<string>('');
  const [targetPct, setTargetPct] = useState<number>(75);
  const [sliderPct, setSliderPct] = useState<number>(6);
  const [isDragging, setIsDragging] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [verified, setVerified] = useState(false);
  const [passToken, setPassToken] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [honeypot, setHoneypot] = useState('');

  const dragStartTimeRef = useRef<number>(0);
  const mountedAtRef = useRef<number>(Date.now());
  const trackRef = useRef<HTMLDivElement>(null);
  const turnstileContainerRef = useRef<HTMLDivElement>(null);
  const turnstileWidgetIdRef = useRef<string | null>(null);
  const latestOnChange = useRef(onChange);
  latestOnChange.current = onChange;

  const emitChange = useCallback(
    (next: { verified: boolean; passToken: string | null; turnstileToken: string | null; honeypot: string }) => {
      latestOnChange.current(next);
    },
    []
  );

  const loadChallenge = useCallback(async () => {
    setMode('loading');
    setVerified(false);
    setPassToken(null);
    setTurnstileToken(null);
    setErrorMsg(null);
    setSliderPct(6);
    dragStartTimeRef.current = 0;
    mountedAtRef.current = Date.now();
    emitChange({ verified: false, passToken: null, turnstileToken: null, honeypot });

    try {
      const res = await fetch('/api/auth/human-challenge', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Could not initialize security check.');
      }

      if (data.mode === 'turnstile' && data.turnstileSiteKey) {
        setTurnstileSiteKey(data.turnstileSiteKey);
        setChallengeToken(data.challengeToken || '');
        setMode('turnstile');
      } else {
        setChallengeToken(data.challengeToken);
        setTargetPct(typeof data.targetPct === 'number' ? data.targetPct : 75);
        setMode('horpal_shield');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Security check unavailable. Tap retry.');
      setMode('error');
    }
  }, [emitChange, honeypot]);

  useEffect(() => {
    void loadChallenge();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetSignal]);

  // Mount Cloudflare Turnstile if site key is configured
  useEffect(() => {
    if (mode !== 'turnstile' || !turnstileSiteKey || !turnstileContainerRef.current) return;

    let cancelled = false;
    const renderWidget = () => {
      if (cancelled || !window.turnstile || !turnstileContainerRef.current) return;
      if (turnstileWidgetIdRef.current) {
        try {
          window.turnstile.remove(turnstileWidgetIdRef.current);
        } catch {}
      }
      turnstileWidgetIdRef.current = window.turnstile.render(turnstileContainerRef.current, {
        sitekey: turnstileSiteKey,
        theme: 'dark',
        action,
        callback: async (token: string) => {
          setIsVerifying(true);
          setErrorMsg(null);
          try {
            const res = await fetch('/api/auth/verify-human', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                turnstileToken: token,
                website_url: honeypot,
                email,
                action,
              }),
            });
            const data = await res.json();
            if (!res.ok || !data?.success) {
              throw new Error(data?.error || 'Verification failed. Please retry.');
            }
            setVerified(true);
            setTurnstileToken(token);
            setPassToken(data.passToken);
            emitChange({
              verified: true,
              passToken: data.passToken,
              turnstileToken: token,
              honeypot,
            });
          } catch (err: any) {
            setErrorMsg(err?.message || 'Verification failed.');
            setVerified(false);
            emitChange({ verified: false, passToken: null, turnstileToken: null, honeypot });
          } finally {
            setIsVerifying(false);
          }
        },
        'expired-callback': () => {
          setVerified(false);
          setPassToken(null);
          setTurnstileToken(null);
          emitChange({ verified: false, passToken: null, turnstileToken: null, honeypot });
        },
      });
    };

    if (window.turnstile) {
      renderWidget();
    } else {
      const existing = document.querySelector('script[data-horpal-turnstile="1"]');
      if (!existing) {
        const script = document.createElement('script');
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.async = true;
        script.defer = true;
        script.setAttribute('data-horpal-turnstile', '1');
        script.onload = () => renderWidget();
        document.head.appendChild(script);
      } else {
        existing.addEventListener('load', renderWidget, { once: true });
      }
    }

    return () => {
      cancelled = true;
      if (turnstileWidgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(turnstileWidgetIdRef.current);
        } catch {}
        turnstileWidgetIdRef.current = null;
      }
    };
  }, [mode, turnstileSiteKey, action, email, honeypot, emitChange]);

  const submitSlider = useCallback(
    async (finalPct: number) => {
      if (verified || isVerifying || !challengeToken) return;
      const elapsed = Math.max(
        Date.now() - (dragStartTimeRef.current || mountedAtRef.current),
        Date.now() - mountedAtRef.current
      );

      setIsVerifying(true);
      setErrorMsg(null);
      try {
        const res = await fetch('/api/auth/verify-human', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            challengeToken,
            sliderPct: finalPct,
            durationMs: elapsed,
            website_url: honeypot,
            email,
            action,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data?.success) {
          throw new Error(data?.error || 'Please align the shield inside the gold zone.');
        }
        setVerified(true);
        setPassToken(data.passToken);
        setSliderPct(targetPct);
        emitChange({
          verified: true,
          passToken: data.passToken,
          turnstileToken: null,
          honeypot,
        });
      } catch (err: any) {
        setErrorMsg(err?.message || 'Verification failed. Please try again.');
        setTimeout(() => {
          void loadChallenge();
        }, 1200);
      } finally {
        setIsVerifying(false);
      }
    },
    [verified, isVerifying, challengeToken, honeypot, email, action, targetPct, emitChange, loadChallenge]
  );

  const updateFromClientX = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 6;
    const raw = ((clientX - rect.left) / rect.width) * 100;
    const clamped = Math.max(6, Math.min(94, raw));
    setSliderPct(clamped);
    return clamped;
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (verified || isVerifying || mode !== 'horpal_shield') return;
    if (!dragStartTimeRef.current) dragStartTimeRef.current = Date.now();
    setIsDragging(true);
    setErrorMsg(null);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    updateFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging || verified || isVerifying) return;
    updateFromClientX(e.clientX);
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (!isDragging) return;
    setIsDragging(false);
    const finalPct = updateFromClientX(e.clientX);
    if (Math.abs(finalPct - targetPct) <= 9) {
      void submitSlider(finalPct);
    } else if (finalPct > 20) {
      setErrorMsg('Slide directly into the glowing gold target zone.');
      setSliderPct(6);
    } else {
      setSliderPct(6);
    }
  };

  return (
    <div
      className={`relative rounded-2xl border p-3.5 transition-all ${
        verified
          ? 'border-emerald-500/50 bg-emerald-950/25'
          : errorMsg
          ? 'border-rose-500/45 bg-rose-950/20'
          : 'border-[#E8BD54]/30 bg-[#0A0A12]/90'
      } ${className}`}
    >
      {/* Hidden Honeypot Field (invisible to humans, catches automated bots) */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          left: '-9999px',
          width: '1px',
          height: '1px',
          overflow: 'hidden',
          opacity: 0,
          pointerEvents: 'none',
        }}
      >
        <label htmlFor={`hp_website_${action}`}>Website URL</label>
        <input
          id={`hp_website_${action}`}
          name="website_url"
          type="text"
          tabIndex={-1}
          autoComplete="off"
          value={honeypot}
          onChange={(e) => {
            const val = e.target.value;
            setHoneypot(val);
            emitChange({ verified: false, passToken: null, turnstileToken: null, honeypot: val });
          }}
        />
      </div>

      {/* Header Row */}
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <div className="flex items-center gap-2">
          {verified ? (
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : errorMsg ? (
            <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
          ) : (
            <ShieldCheck className="w-4 h-4 text-[#E8BD54] shrink-0" />
          )}
          <span
            className={`text-[11px] font-bold uppercase tracking-wider ${
              verified ? 'text-emerald-300' : 'text-[#F6E3A1]'
            }`}
          >
            {verified
              ? 'Verified Human • Protected'
              : isVerifying
              ? 'Verifying...'
              : 'Verify You’re Human'}
          </span>
        </div>

        {!verified && mode !== 'loading' && (
          <button
            type="button"
            onClick={() => void loadChallenge()}
            title="Refresh check"
            className="text-[10px] text-zinc-400 hover:text-white inline-flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            Refresh
          </button>
        )}
      </div>

      {mode === 'loading' && (
        <div className="h-12 flex items-center justify-center gap-2 text-xs text-zinc-400">
          <Loader2 className="w-4 h-4 animate-spin text-[#E8BD54]" />
          Loading HorPal Human Shield...
        </div>
      )}

      {mode === 'error' && (
        <div className="flex items-center justify-between gap-2 py-2">
          <span className="text-xs text-rose-300">{errorMsg}</span>
          <button
            type="button"
            onClick={() => void loadChallenge()}
            className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-bold text-white cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {mode === 'turnstile' && (
        <div className="min-h-[65px] flex items-center justify-center">
          <div ref={turnstileContainerRef} />
        </div>
      )}

      {mode === 'horpal_shield' && (
        <div className="space-y-2">
          <div
            ref={trackRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className="relative h-12 rounded-xl bg-black/70 border border-white/10 select-none touch-none overflow-hidden cursor-pointer"
          >
            {/* Glowing Progress Trail */}
            <div
              className={`absolute inset-y-0 left-0 transition-colors ${
                verified
                  ? 'bg-gradient-to-r from-emerald-600/35 to-emerald-400/25'
                  : 'bg-gradient-to-r from-[#E8BD54]/25 to-[#E8BD54]/10'
              }`}
              style={{ width: `${sliderPct}%` }}
            />

            {/* Target Alignment Zone */}
            {!verified && (
              <div
                aria-hidden="true"
                className="absolute top-1.5 bottom-1.5 w-11 -translate-x-1/2 rounded-lg border-2 border-dashed border-[#E8BD54]/80 bg-[#E8BD54]/15 shadow-[0_0_16px_rgba(232,189,84,0.35)] pointer-events-none flex items-center justify-center"
                style={{ left: `${targetPct}%` }}
              >
                <span className="w-2 h-2 rounded-full bg-[#E8BD54] animate-pulse" />
              </div>
            )}

            {/* Helper Instruction Text */}
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none px-12">
              <span
                className={`text-[11px] font-semibold tracking-wide ${
                  verified ? 'text-emerald-300' : 'text-zinc-400'
                }`}
              >
                {verified
                  ? 'HorPal Anti-Bot Shield Cleared'
                  : 'Drag gold shield into the glowing target →'}
              </span>
            </div>

            {/* Draggable Gold Shield Handle */}
            <div
              role="slider"
              aria-label="Slide gold shield into the glowing target zone to verify you are human"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(sliderPct)}
              tabIndex={verified ? -1 : 0}
              onKeyDown={(e) => {
                if (verified || isVerifying) return;
                if (!dragStartTimeRef.current) dragStartTimeRef.current = Date.now();
                if (e.key === 'ArrowRight') {
                  const next = Math.min(94, sliderPct + 5);
                  setSliderPct(next);
                  if (Math.abs(next - targetPct) <= 9) void submitSlider(next);
                } else if (e.key === 'ArrowLeft') {
                  setSliderPct((v) => Math.max(6, v - 5));
                }
              }}
              className={`absolute top-1 bottom-1 w-10 -translate-x-1/2 rounded-lg flex items-center justify-center shadow-lg transition-transform ${
                verified
                  ? 'bg-emerald-500 text-black'
                  : isDragging
                  ? 'bg-[#F6E3A1] text-black scale-105 shadow-[0_0_20px_rgba(232,189,84,0.65)]'
                  : 'bg-gradient-to-br from-[#F6E3A1] via-[#E8BD54] to-[#A8741A] text-black'
              }`}
              style={{ left: `${sliderPct}%` }}
            >
              {isVerifying ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : verified ? (
                <ShieldCheck className="w-5 h-5" />
              ) : (
                <MoveHorizontal className="w-4 h-4" />
              )}
            </div>
          </div>

          {errorMsg && <p className="text-[11px] text-rose-300 font-medium">{errorMsg}</p>}
          <p className="text-[10px] text-zinc-500 flex items-center justify-between">
            <span>HorPal Human Shield • Anti-bot &amp; replay protected</span>
            <span>Instant check</span>
          </p>
        </div>
      )}
    </div>
  );
}
