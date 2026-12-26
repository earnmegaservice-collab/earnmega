'use client';

import React, { useEffect, useState } from 'react';
import { ShieldAlert, Send, Mail, ArrowLeft, CheckCircle2, RefreshCw } from 'lucide-react';
import toast from 'react-hot-toast';
import { authFetch } from '@/utils/authFetch';
import { ConcretePillarKey, PILLAR_DISPLAY_LABELS } from '@/lib/suspension';

export interface PillarSuspendedScreenProps {
  pillarKey: ConcretePillarKey;
  pillarLabel?: string;
  reason?: string | null;
  suspendedAt?: string | null;
  userEmail?: string | null;
  fullName?: string | null;
  isFullAccount?: boolean;
  onReturnHome?: () => void;
}

export default function PillarSuspendedScreen({
  pillarKey,
  pillarLabel,
  reason,
  suspendedAt,
  userEmail,
  fullName,
  isFullAccount = false,
  onReturnHome,
}: PillarSuspendedScreenProps) {
  const [appealMessage, setAppealMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [existingPending, setExistingPending] = useState<string | null>(null);

  const resolvedPillarLabel = isFullAccount
    ? 'HorPal (All Pillars)'
    : pillarLabel || PILLAR_DISPLAY_LABELS[pillarKey] || 'this HorPal Pillar';

  const resolvedReason =
    (reason && reason.trim()) ||
    'Your access has been suspended due to a community or platform policy review.';

  useEffect(() => {
    let active = true;
    authFetch('/api/appeals/submit')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !Array.isArray(data?.appeals)) return;
        const hit = data.appeals.find(
          (a: any) =>
            a.status === 'pending' &&
            (a.pillar === pillarKey || a.pillar === 'all' || isFullAccount)
        );
        if (hit) {
          setExistingPending(hit.created_at || 'recently');
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [pillarKey, isFullAccount]);

  const handleSubmitAppeal = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = appealMessage.trim();
    if (clean.length < 10) {
      toast.error('Please write a brief explanation (at least 10 characters) for our review team.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await authFetch('/api/appeals/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pillar: isFullAccount ? 'all' : pillarKey,
          appealMessage: clean,
          suspensionReason: resolvedReason,
          fullName: fullName || undefined,
          userEmail: userEmail || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        toast.error(data?.error || 'Could not submit appeal. Please try the direct email button.');
        return;
      }
      setSubmitted(true);
      setAppealMessage('');
      toast.success('Appeal sent to horpalservice@gmail.com!');
    } catch (err: any) {
      toast.error(err?.message || 'Network error while submitting appeal.');
    } finally {
      setSubmitting(false);
    }
  };

  const mailtoHref = `mailto:horpalservice@gmail.com?subject=${encodeURIComponent(
    `HorPal Suspension Appeal — ${resolvedPillarLabel}`
  )}&body=${encodeURIComponent(
    `Hello HorPal Review Team,\n\nAccount Email: ${userEmail || '(enter your email)'}\nSuspended Access: ${resolvedPillarLabel}\nReason Shown: ${resolvedReason}\n\nWhy my access should be restored:\n`
  )}`;

  const handleGoHome = () => {
    if (onReturnHome) {
      onReturnHome();
      return;
    }
    if (typeof window !== 'undefined') {
      window.location.href = '/?hub=1';
    }
  };

  return (
    <div className="fixed inset-0 z-[999999] bg-gradient-to-b from-[#1e0308] via-[#0c0205] to-[#050507] flex items-center justify-center p-4 sm:p-6 overflow-y-auto">
      <div className="w-full max-w-lg my-auto rounded-3xl border border-amber-400/40 bg-gradient-to-b from-[#1a070b]/95 via-[#100408]/95 to-[#09080d]/95 p-6 sm:p-8 shadow-[0_0_90px_rgba(220,38,38,0.35)] backdrop-blur-2xl text-white space-y-5">
        {/* Emblem & Badge */}
        <div className="text-center space-y-3">
          <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-rose-500/25 to-amber-500/15 border border-rose-500/60 flex items-center justify-center mx-auto shadow-[0_0_30px_rgba(244,63,94,0.35)]">
            <ShieldAlert className="w-9 h-9 text-rose-400" />
          </div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-rose-500/20 border border-rose-400/45 text-rose-200 text-[10px] font-black uppercase tracking-[0.18em]">
            <span className="w-2 h-2 rounded-full bg-rose-400 animate-ping" />
            Access Suspended
          </div>
          <h1 className="text-xl sm:text-2xl font-black tracking-tight text-white leading-snug">
            Your access to{' '}
            <span className="bg-gradient-to-r from-amber-300 via-yellow-400 to-rose-300 bg-clip-text text-transparent">
              {resolvedPillarLabel}
            </span>{' '}
            has been suspended
          </h1>
        </div>

        {/* Reason & Metadata Box */}
        <div className="rounded-2xl bg-black/55 border border-rose-500/35 p-4 space-y-2 text-left">
          <div className="flex items-center justify-between gap-2 text-[10px] font-black uppercase tracking-widest text-amber-300">
            <span>Suspension Notice</span>
            {suspendedAt && (
              <span className="text-zinc-400 font-mono">
                {new Date(suspendedAt).toLocaleDateString([], {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                })}
              </span>
            )}
          </div>
          <p className="text-xs sm:text-sm text-rose-100 leading-relaxed font-medium">
            {resolvedReason}
          </p>
          {userEmail && (
            <div className="pt-2 border-t border-white/10 text-[11px] font-mono text-zinc-400">
              Account: <span className="text-zinc-100">{userEmail}</span>
            </div>
          )}
        </div>

        {/* Built-In Appeal Form or Confirmation */}
        {submitted || existingPending ? (
          <div className="rounded-2xl bg-emerald-950/40 border border-emerald-400/45 p-4 space-y-2 text-left">
            <div className="flex items-center gap-2 text-emerald-300 font-black text-xs uppercase tracking-wider">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Appeal Submitted for Review</span>
            </div>
            <p className="text-xs sm:text-sm text-emerald-100/90 leading-relaxed">
              Appeal sent to <strong className="text-amber-300">horpalservice@gmail.com</strong> — our
              review team will respond by email.
            </p>
            {existingPending && !submitted && (
              <button
                type="button"
                onClick={() => setExistingPending(null)}
                className="text-[11px] font-bold text-amber-300 hover:underline pt-1"
              >
                Add another appeal update →
              </button>
            )}
          </div>
        ) : (
          <form onSubmit={handleSubmitAppeal} className="space-y-3 text-left">
            <div>
              <label className="block text-[11px] font-black uppercase tracking-wider text-amber-200 mb-1.5">
                Submit an Appeal to HorPal Review
              </label>
              <textarea
                rows={4}
                value={appealMessage}
                onChange={(e) => setAppealMessage(e.target.value)}
                placeholder="Explain why your access should be restored..."
                maxLength={2000}
                className="w-full rounded-xl bg-black/65 border border-white/15 focus:border-amber-400 px-3.5 py-2.5 text-xs sm:text-sm text-white placeholder:text-zinc-500 outline-none resize-none"
                required
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-amber-400 via-yellow-400 to-amber-500 hover:brightness-110 text-black font-black text-xs sm:text-sm uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg shadow-amber-500/25 transition disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
              <span>{submitting ? 'Sending Appeal...' : '📨 Submit Appeal to HorPal Review'}</span>
            </button>
          </form>
        )}

        {/* Backup Direct Email & Return to Homepage */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
          <a
            href={mailtoHref}
            className="py-2.5 px-3.5 rounded-xl bg-white/8 hover:bg-white/15 border border-amber-400/35 text-amber-200 text-xs font-bold flex items-center justify-center gap-1.5 transition text-center"
          >
            <Mail className="w-3.5 h-3.5 shrink-0" />
            <span>✉️ Email horpalservice@gmail.com</span>
          </a>
          <button
            type="button"
            onClick={handleGoHome}
            className="py-2.5 px-3.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition"
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
            <span>← Return to Homepage</span>
          </button>
        </div>

        <div className="text-[10px] text-zinc-400 flex items-center justify-center gap-1.5 pt-1">
          <RefreshCw className="w-3 h-3 animate-spin text-amber-400/80 shrink-0" />
          <span>Live sync active — access unlocks automatically as soon as your appeal is approved.</span>
        </div>
      </div>
    </div>
  );
}
