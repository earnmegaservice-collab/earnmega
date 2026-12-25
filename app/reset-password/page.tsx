'use client';

import React, { useEffect, useState, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Lock, CheckCircle2, AlertTriangle, Loader2, Eye, EyeOff, ArrowLeft } from 'lucide-react';
import { supabase } from '@/utils/supabase';
import { formatAuthError } from '@/utils/authHelpers';

function ResetPasswordContent() {
  const searchParams = useSearchParams();
  const [ready, setReady] = useState(false);
  const [hasRecoverySession, setHasRecoverySession] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    let active = true;

    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === 'PASSWORD_RECOVERY' || (event === 'SIGNED_IN' && session?.user)) {
        setHasRecoverySession(true);
        setReady(true);
      }
    });

    const init = async () => {
      try {
        const code = searchParams.get('code');
        if (code) {
          await supabase.auth.exchangeCodeForSession(code).catch(() => {});
        }
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (active) {
          setHasRecoverySession(Boolean(session?.user));
          setReady(true);
        }
      } catch {
        if (active) setReady(true);
      }
    };

    void init();
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [searchParams]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match. Please re-enter carefully.');
      return;
    }

    setSubmitting(true);
    try {
      const { error: upErr } = await supabase.auth.updateUser({ password });
      if (upErr) throw upErr;
      setDone(true);
    } catch (err: any) {
      setError(formatAuthError(err).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-[#050508] text-white flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-3xl border border-[#E8BD54]/30 bg-[#0A0A12]/90 backdrop-blur-2xl p-8 shadow-[0_0_60px_rgba(232,189,84,0.12)]">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-bold text-zinc-400 hover:text-white mb-6"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to HorPal
        </Link>

        {done ? (
          <div className="text-center py-4">
            <div className="w-14 h-14 mx-auto mb-4 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center">
              <CheckCircle2 className="w-7 h-7 text-emerald-400" />
            </div>
            <h1 className="text-2xl font-black text-white mb-2">Password Updated!</h1>
            <p className="text-sm text-zinc-400 mb-6">
              Your new HorPal password is active immediately. You can now access your account across all 4 pillars.
            </p>
            <Link
              href="/"
              className="inline-flex items-center justify-center w-full py-3.5 rounded-xl bg-gradient-to-r from-[#E8BD54] to-[#A8741A] text-black font-black text-sm"
            >
              Continue to HorPal →
            </Link>
          </div>
        ) : !ready ? (
          <div className="py-10 text-center text-sm text-zinc-400 flex flex-col items-center gap-3">
            <Loader2 className="w-6 h-6 animate-spin text-[#E8BD54]" />
            Verifying your reset link...
          </div>
        ) : !hasRecoverySession ? (
          <div className="text-center py-4">
            <div className="w-14 h-14 mx-auto mb-4 rounded-2xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center">
              <AlertTriangle className="w-7 h-7 text-amber-400" />
            </div>
            <h1 className="text-xl font-black text-white mb-2">Reset Link Expired or Missing</h1>
            <p className="text-sm text-zinc-400 mb-6">
              Please open the newest password reset link from your email inbox, or request a fresh one from the Sign In screen.
            </p>
            <Link
              href="/"
              className="inline-flex items-center justify-center w-full py-3.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white font-bold text-sm"
            >
              Go to Sign In
            </Link>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-3 mb-5">
              <div className="w-11 h-11 rounded-2xl bg-[#E8BD54]/15 border border-[#E8BD54]/40 flex items-center justify-center">
                <Lock className="w-5 h-5 text-[#E8BD54]" />
              </div>
              <div>
                <h1 className="text-xl font-black text-white">Create New Password</h1>
                <p className="text-xs text-zinc-400">Choose a strong password for your HorPal account.</p>
              </div>
            </div>

            {error && (
              <div className="mb-4 p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs font-medium">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                  New Password
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 6 characters"
                    className="w-full rounded-xl bg-black/70 border border-white/15 focus:border-[#E8BD54] px-4 py-3 pr-11 text-sm text-white outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                  Confirm New Password
                </label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Repeat new password"
                  className="w-full rounded-xl bg-black/70 border border-white/15 focus:border-[#E8BD54] px-4 py-3 text-sm text-white outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3.5 rounded-xl bg-gradient-to-r from-[#F6E3A1] via-[#E8BD54] to-[#A8741A] text-black font-black text-sm shadow-[0_0_24px_rgba(232,189,84,0.35)] disabled:opacity-50 cursor-pointer"
              >
                {submitting ? 'Updating Password...' : 'Save New Password'}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#050508] text-[#E8BD54] flex items-center justify-center text-xs font-mono tracking-widest uppercase">
          Loading...
        </div>
      }
    >
      <ResetPasswordContent />
    </Suspense>
  );
}
