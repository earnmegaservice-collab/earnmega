'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { AlertTriangle, ArrowRight, Loader2, Lock, Mail, ShieldCheck } from 'lucide-react';
import toast from 'react-hot-toast';
import { createClient } from '@/utils/supabase/client';
import { startGoogleOAuth } from '@/utils/authHelpers';
import { GoogleLogoSvg } from '@/components/auth/PillarAuditBanner';

function LoginFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const kicked = searchParams.get('kicked') === '1';
  const nextPath = searchParams.get('next') || '/';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (kicked) {
      toast.error('Your session was ended by an administrator. Please sign in again.', {
        id: 'session-kicked-toast',
        duration: 7000,
      });
    }
  }, [kicked]);

  const handlePasswordSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setLoading(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });
      if (error) {
        setErrorMsg(error.message || 'Invalid email or password.');
        return;
      }
      toast.success('Signed in successfully!');
      router.replace(nextPath.startsWith('/') ? nextPath : '/');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to sign in right now.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setGoogleLoading(true);
    const { error } = await startGoogleOAuth(nextPath.startsWith('/') ? nextPath : '/');
    if (error) {
      setErrorMsg(error);
      setGoogleLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#050507] text-white flex items-center justify-center p-4">
      <div className="w-full max-w-md space-y-5">
        <div className="text-center space-y-2">
          <Link href="/" className="inline-flex items-center gap-2 text-amber-400 font-black tracking-[0.2em] uppercase text-sm">
            <ShieldCheck className="w-5 h-5" />
            HORPAL
          </Link>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
            Sign In to Your Account
          </h1>
          <p className="text-xs sm:text-sm text-zinc-400">
            Access Global Chat, Affiliate Marketing, HorPal AI, and Services securely.
          </p>
        </div>

        {kicked && (
          <div className="rounded-2xl border border-rose-500/50 bg-rose-950/50 p-4 flex items-start gap-3 text-rose-100 shadow-lg">
            <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
            <div className="text-xs sm:text-sm leading-relaxed">
              <strong className="block text-rose-200 font-black mb-0.5">Session Ended</strong>
              Your session was ended by an administrator. Please sign in again.
            </div>
          </div>
        )}

        <div className="rounded-3xl border border-white/10 bg-[#0B0B11] p-6 sm:p-7 space-y-5 shadow-2xl">
          <button
            type="button"
            disabled={googleLoading}
            onClick={() => void handleGoogleSignIn()}
            className="w-full min-h-[48px] px-4 rounded-2xl bg-white hover:bg-zinc-100 text-black font-bold text-sm flex items-center justify-center gap-2.5 transition disabled:opacity-60 cursor-pointer"
          >
            {googleLoading ? (
              <Loader2 className="w-4 h-4 animate-spin text-black" />
            ) : (
              <GoogleLogoSvg className="w-5 h-5" />
            )}
            <span>{googleLoading ? 'Connecting...' : 'Continue with Google'}</span>
          </button>

          <div className="flex items-center gap-3 text-[11px] uppercase tracking-widest text-zinc-500 font-bold">
            <div className="h-px flex-1 bg-white/10" />
            <span>or email &amp; password</span>
            <div className="h-px flex-1 bg-white/10" />
          </div>

          <form onSubmit={handlePasswordSignIn} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-bold uppercase tracking-wider text-zinc-400 block">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@gmail.com"
                  className="w-full bg-black/60 border border-white/15 focus:border-amber-400 rounded-xl pl-10 pr-4 py-3 text-sm text-white outline-none"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold uppercase tracking-wider text-zinc-400 block">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full bg-black/60 border border-white/15 focus:border-amber-400 rounded-xl pl-10 pr-4 py-3 text-sm text-white outline-none"
                />
              </div>
            </div>

            {errorMsg && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200 font-medium">
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[48px] rounded-2xl bg-gradient-to-r from-amber-400 to-yellow-500 hover:brightness-105 text-black font-black text-sm flex items-center justify-center gap-2 transition disabled:opacity-60 cursor-pointer"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
              <span>{loading ? 'Signing In...' : 'Sign In'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          <div className="text-center pt-1">
            <Link href="/" className="text-xs text-zinc-400 hover:text-amber-300 transition">
              ← Return to HorPal Home
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#050507]" />}>
      <LoginFormContent />
    </Suspense>
  );
}
