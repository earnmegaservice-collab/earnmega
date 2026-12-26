'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Trophy,
  Award,
  Sparkles,
  Copy,
  Check,
  ShieldCheck,
  Upload,
  ExternalLink,
  ChevronDown,
  Loader2,
  Download,
  Clapperboard,
  BadgeCheck,
  Clock,
  AlertTriangle,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import toast from 'react-hot-toast';
import HorPalSupportWidget from '../support/HorPalSupportWidget';
import { supabase } from '@/utils/supabase';
import { authFetch } from '@/utils/authFetch';
import {
  startGoogleOAuth,
  createOAuthSafetyTimeout,
  OAUTH_TIMEOUT_MESSAGE,
} from '@/utils/authHelpers';
import { useCurrency } from '@/components/CurrencyProvider';
import { GlobalCurrencySwitcher } from '@/components/GlobalCurrencySwitcher';
import { HumanVerifyWidget, HumanVerifyResult } from '@/components/HumanVerifyWidget';
import { GoogleLogoSvg } from '@/components/auth/PillarAuditBanner';

const PLATFORMS = [
  { id: 'tiktok', label: 'TikTok', icon: '🎵' },
  { id: 'instagram', label: 'Instagram Reels', icon: '📸' },
  { id: 'youtube', label: 'YouTube Shorts', icon: '▶️' },
  { id: 'facebook', label: 'Facebook Reels', icon: '📘' },
  { id: 'x', label: 'X (Twitter)', icon: '𝕏' },
] as const;

const VIRAL_HOOKS = [
  {
    title: 'Hook 1 — The 4-Worlds Reveal',
    script:
      '"This Ghana-built app literally has 4 worlds inside ONE platform: live social chat, affiliate income, AI studio, AND an on-demand global services marketplace. Look at this..."',
  },
  {
    title: 'Hook 2 — Diaspora Lifesaver',
    script:
      '"POV: You live in the US/UK and need a trusted photographer, cleaner, or event chef for your family in Accra without getting scammed. I just found horpal.com..."',
  },
  {
    title: 'Hook 3 — Creator Cash Challenge',
    script:
      '"If your video promoting HorPal hits 1,000,000 organic views on TikTok, Reels, or Shorts, they pay out a massive cash bounty straight to MoMo, bank, or Wise. Here is how to lock your code..."',
  },
  {
    title: 'Hook 4 — Hire Vetted Pros in 60s',
    script:
      '"Stop hiring random unscreened people from comment sections! Watch me use HorPal Services to book a vetted specialist with 4-digit Safe-Handshake PIN protection."',
  },
  {
    title: 'Hook 5 — Side-Hustle Spotlight',
    script:
      '"3 ways creators and skilled workers are earning from horpal.com this year — even if you’re starting from zero. Save this before it blows up."',
  },
];

const OFFICIAL_RULES = [
  {
    q: 'Who can participate?',
    a: 'Anyone worldwide! Simply sign in free with Google or your HorPal account, register your social handle, and receive your unique Creator Tracking Code (HP-CR-XXXX).',
  },
  {
    q: 'How do you prove ownership of the viral video?',
    a: 'Put your unique code (e.g. HP-CR-XXXX) and #HorPal in the video caption or pinned comment, AND upload a clear Creator Studio analytics screenshot or short screen-recording showing your account dashboard and organic traffic breakdown.',
  },
  {
    q: 'Are botted, boosted, or paid views allowed?',
    a: 'NO. Views must be 100% organic, authentic, and real. Our automated audit engine flags suspicious engagement ratios (e.g. unusually low likes/comments vs. views) and videos posted under 72 hours ago. Fraudulent or stolen submissions are permanently disqualified.',
  },
  {
    q: 'How long must the video stay public?',
    a: 'Your video must be original, showcase HorPal accurately and positively, and remain public and live for at least 72 hours before payout approval.',
  },
  {
    q: 'How many prizes can one video win?',
    a: 'Strictly 1 grand prize per unique viral video URL. Our system canonicalizes links automatically to block duplicates or reposted URLs.',
  },
  {
    q: 'How is the Grand Prize cash bounty paid out?',
    a: 'Once verified (48–72h audit), we pay directly via Mobile Money, Local Bank Transfer, or International Wise / Wire Transfer in your preferred payout currency.',
  },
];

export default function CreatorBountyHub() {
  const { formatFromGhs, currency } = useCurrency();
  const [user, setUser] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [registration, setRegistration] = useState<any>(null);
  const [claims, setClaims] = useState<any[]>([]);
  const [winners, setWinners] = useState<any[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [openRule, setOpenRule] = useState<number | null>(0);
  // Feature 10: Viral Views-to-Reward Calculator & Shareable Challenge Card PNG
  const [calcViews, setCalcViews] = useState<number>(1000000);
  const [downloadingCard, setDownloadingCard] = useState(false);

  // Step 1 Registration State
  const [regName, setRegName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regPlatform, setRegPlatform] = useState<string>('tiktok');
  const [regHandle, setRegHandle] = useState('');
  const [regCountry, setRegCountry] = useState('Ghana');
  const [regSaving, setRegSaving] = useState(false);
  const [isOAuthLoading, setIsOAuthLoading] = useState(false);

  // Step 2 Claim Submission State
  const [claimPlatform, setClaimPlatform] = useState<string>('tiktok');
  const [videoUrl, setVideoUrl] = useState('');
  const [claimHandle, setClaimHandle] = useState('');
  const [reportedViews, setReportedViews] = useState('1000000');
  const [reportedLikes, setReportedLikes] = useState('');
  const [reportedComments, setReportedComments] = useState('');
  const [videoPublishedAt, setVideoPublishedAt] = useState('');
  const [ownershipConfirmed, setOwnershipConfirmed] = useState(false);
  const [payoutMethod, setPayoutMethod] = useState<'momo' | 'bank_transfer' | 'wise_international'>('momo');
  const [payoutDetails, setPayoutDetails] = useState('');
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [claimSubmitting, setClaimSubmitting] = useState(false);
  const [humanCheck, setHumanCheck] = useState<HumanVerifyResult>({
    verified: false,
    passToken: null,
    turnstileToken: null,
    honeypot: '',
  });
  const [shieldResetSignal, setShieldResetSignal] = useState(0);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      setUser(session?.user || null);
      if (session?.user?.user_metadata?.full_name) {
        setRegName((prev) => prev || session.user.user_metadata.full_name);
      }

      const res = session?.user
        ? await authFetch('/api/creator-bounty/me')
        : await fetch('/api/creator-bounty/me', { cache: 'no-store' });
      const data = await res.json();
      if (data?.success) {
        setRegistration(data.registration || null);
        setClaims(Array.isArray(data.claims) ? data.claims : []);
        setWinners(Array.isArray(data.winners) ? data.winners : []);
        if (data.registration) {
          setRegName(data.registration.full_name || '');
          setRegPhone(data.registration.phone_whatsapp || '');
          setRegPlatform(data.registration.primary_platform || 'tiktok');
          setRegHandle(String(data.registration.handle || '').replace(/^@+/, ''));
          setRegCountry(data.registration.country_name || 'Ghana');
          setClaimPlatform(data.registration.primary_platform || 'tiktok');
          setClaimHandle(data.registration.handle || '');
        }
      }
    } catch (err) {
      console.error('[CreatorBountyHub] load error:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
    const { data: listener } = supabase.auth.onAuthStateChange(() => {
      void loadData();
    });
    return () => listener.subscription.unsubscribe();
  }, [loadData]);

  const copyText = (text: string, key: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedKey(key);
    toast.success('Copied to clipboard!');
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleGoogleEnter = async () => {
    if (isOAuthLoading) return;
    setIsOAuthLoading(true);
    const clearTimer = createOAuthSafetyTimeout(() => {
      setIsOAuthLoading(false);
      toast.error(OAUTH_TIMEOUT_MESSAGE);
    }, 8000);
    const { error } = await startGoogleOAuth('/creator-bounty');
    if (error) {
      clearTimer();
      toast.error(error);
      setIsOAuthLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      await handleGoogleEnter();
      return;
    }
    setRegSaving(true);
    try {
      const res = await authFetch('/api/creator-bounty/register', {
        method: 'POST',
        body: JSON.stringify({
          full_name: regName,
          phone_whatsapp: regPhone,
          primary_platform: regPlatform,
          handle: regHandle,
          country_name: regCountry,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Could not register creator code.');
      }
      setRegistration(data.registration);
      setClaimHandle(data.registration.handle || '');
      setClaimPlatform(data.registration.primary_platform || 'tiktok');
      toast.success(`🎉 Your Creator Code ${data.registration.creator_code} is ready!`);
    } catch (err: any) {
      toast.error(err?.message || 'Registration failed.');
    } finally {
      setRegSaving(false);
    }
  };

  const handleSubmitClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      await handleGoogleEnter();
      return;
    }
    if (!registration?.creator_code) {
      toast.error('Complete Step 1 first to generate your unique Creator Tracking Code.');
      return;
    }
    if (!proofFile) {
      toast.error('Please upload your Creator Studio analytics screenshot or screen-recording.');
      return;
    }
    if (!humanCheck.verified || !humanCheck.passToken) {
      toast.error('Please complete the human verification shield before submitting.');
      return;
    }

    setClaimSubmitting(true);
    try {
      const fd = new FormData();
      fd.set('platform', claimPlatform);
      fd.set('video_url', videoUrl);
      fd.set('creator_handle', claimHandle);
      fd.set('reported_views', reportedViews);
      fd.set('reported_likes', reportedLikes || '0');
      fd.set('reported_comments', reportedComments || '0');
      fd.set('video_published_at', videoPublishedAt);
      fd.set('ownership_code_confirmed', ownershipConfirmed ? 'true' : 'false');
      fd.set('payout_method', payoutMethod);
      fd.set('payout_details', payoutDetails);
      fd.set('human_pass_token', humanCheck.passToken);
      fd.set('website_url', humanCheck.honeypot);
      fd.set('analytics_proof', proofFile);

      const {
        data: { session },
      } = await supabase.auth.getSession();

      const res = await fetch('/api/creator-bounty/claim', {
        method: 'POST',
        headers: session?.access_token
          ? { Authorization: `Bearer ${session.access_token}` }
          : undefined,
        body: fd,
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setShieldResetSignal((s) => s + 1);
        throw new Error(data?.error || 'Could not submit claim.');
      }

      toast.success('✅ Claim submitted! 48–72h organic audit has begun.');
      setVideoUrl('');
      setReportedLikes('');
      setReportedComments('');
      setPayoutDetails('');
      setProofFile(null);
      setOwnershipConfirmed(false);
      setShieldResetSignal((s) => s + 1);
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || 'Claim submission failed.');
    } finally {
      setClaimSubmitting(false);
    }
  };

  const bountyConverted = formatFromGhs(20000, { decimals: currency === 'GHS' ? 2 : 0 });
  const grandPrizeClean = formatFromGhs(20000, { decimals: 0 });
  const captionSnippet = registration?.creator_code
    ? `Check out horpal.com 🔥 #HorPal #HorPalChallenge ${registration.creator_code}`
    : 'Check out horpal.com 🔥 #HorPal #HorPalChallenge [HP-CR-XXXX]';

  // Feature 10: 1-Tap Downloadable PNG Challenge Card Generator (1080x1350 for TikTok/IG Stories)
  const handleDownloadChallengeCard = async () => {
    if (downloadingCard || typeof document === 'undefined') return;
    setDownloadingCard(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 1080;
      canvas.height = 1350;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');

      // Deep luxury obsidian background
      const bgGrad = ctx.createLinearGradient(0, 0, 1080, 1350);
      bgGrad.addColorStop(0, '#07060d');
      bgGrad.addColorStop(0.5, '#120e1c');
      bgGrad.addColorStop(1, '#050508');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, 1080, 1350);

      // Ambient gold & magenta radial glows
      const glow1 = ctx.createRadialGradient(540, 260, 20, 540, 260, 520);
      glow1.addColorStop(0, 'rgba(245, 196, 81, 0.30)');
      glow1.addColorStop(1, 'rgba(245, 196, 81, 0)');
      ctx.fillStyle = glow1;
      ctx.fillRect(0, 0, 1080, 1350);

      const glow2 = ctx.createRadialGradient(880, 1050, 20, 880, 1050, 420);
      glow2.addColorStop(0, 'rgba(236, 72, 153, 0.22)');
      glow2.addColorStop(1, 'rgba(236, 72, 153, 0)');
      ctx.fillStyle = glow2;
      ctx.fillRect(0, 0, 1080, 1350);

      // Multi-color luminous outer frame
      const borderGrad = ctx.createLinearGradient(0, 0, 1080, 1350);
      borderGrad.addColorStop(0, '#F5C451');
      borderGrad.addColorStop(0.35, '#EC4899');
      borderGrad.addColorStop(0.7, '#8B5CF6');
      borderGrad.addColorStop(1, '#10B981');
      ctx.strokeStyle = borderGrad;
      ctx.lineWidth = 14;
      ctx.strokeRect(42, 42, 996, 1266);

      // HorPal Dark-Gold Emblem Circle
      ctx.save();
      ctx.beginPath();
      ctx.arc(540, 200, 74, 0, Math.PI * 2);
      const emblemGrad = ctx.createLinearGradient(466, 126, 614, 274);
      emblemGrad.addColorStop(0, '#FFF7D6');
      emblemGrad.addColorStop(0.5, '#F5C451');
      emblemGrad.addColorStop(1, '#B8860B');
      ctx.fillStyle = emblemGrad;
      ctx.fill();
      ctx.fillStyle = '#07070c';
      ctx.font = '900 56px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('HP', 540, 204);
      ctx.restore();

      // Top Badge Pill
      ctx.fillStyle = 'rgba(245, 196, 81, 0.16)';
      ctx.strokeStyle = 'rgba(245, 196, 81, 0.7)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(210, 315, 660, 58, 29);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#F6E3A1';
      ctx.font = '800 24px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🔥 OFFICIAL HORPAL VIRAL BOUNTY', 540, 353);

      // Main Headline
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '900 72px system-ui, -apple-system, sans-serif';
      ctx.fillText('1M VIEWS =', 540, 485);

      const prizeGrad = ctx.createLinearGradient(180, 510, 900, 620);
      prizeGrad.addColorStop(0, '#6EE7B7');
      prizeGrad.addColorStop(0.5, '#F5C451');
      prizeGrad.addColorStop(1, '#FBBF24');
      ctx.fillStyle = prizeGrad;
      ctx.font = '900 108px system-ui, -apple-system, sans-serif';
      ctx.fillText(`${grandPrizeClean} CASH`, 540, 608);

      ctx.fillStyle = '#E4E4E7';
      ctx.font = '800 44px system-ui, -apple-system, sans-serif';
      ctx.fillText('CHALLENGE', 540, 685);

      // Subheadline
      ctx.fillStyle = '#A1A1AA';
      ctx.font = '600 30px system-ui, -apple-system, sans-serif';
      ctx.fillText('Promote horpal.com on any platform:', 540, 775);
      ctx.fillStyle = '#F4F4F5';
      ctx.font = '700 27px system-ui, -apple-system, sans-serif';
      ctx.fillText('TikTok  •  IG Reels  •  YouTube Shorts  •  Facebook  •  X', 540, 825);

      // Creator Tracking Code Box
      ctx.fillStyle = 'rgba(16, 185, 129, 0.14)';
      ctx.strokeStyle = 'rgba(16, 185, 129, 0.75)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.roundRect(140, 905, 800, 210, 32);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#6EE7B7';
      ctx.font = '800 24px system-ui, -apple-system, sans-serif';
      ctx.fillText('MY OFFICIAL CREATOR TRACKING CODE', 540, 960);

      const codeText = registration?.creator_code || 'HP-CR-XXXX';
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '900 76px monospace';
      ctx.fillText(codeText, 540, 1052);

      // Footer Callout
      ctx.fillStyle = '#F5C451';
      ctx.font = '900 34px system-ui, -apple-system, sans-serif';
      ctx.fillText('horpal.com/creator-bounty', 540, 1205);

      ctx.fillStyle = '#71717A';
      ctx.font = '600 22px system-ui, -apple-system, sans-serif';
      ctx.fillText('Global Payouts via Mobile Money, Bank Transfer & Wise', 540, 1255);

      const link = document.createElement('a');
      link.download = `horpal-challenge-${codeText.toLowerCase()}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
      toast.success('🎨 Challenge Card PNG downloaded! Ready for TikTok & IG Stories.');
    } catch (err: any) {
      toast.error(err?.message || 'Could not generate Challenge Card PNG.');
    } finally {
      setDownloadingCard(false);
    }
  };

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-[#050508] text-white font-sans">
      {/* STICKY HEADER */}
      <header className="sticky top-0 z-40 h-16 bg-[#050508]/85 backdrop-blur-2xl border-b border-[#E8BD54]/20 px-4 md:px-8 flex items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-zinc-200 transition shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">HorPal Hub</span>
          </Link>
          <span className="font-black text-sm tracking-wide text-[#F6E3A1] truncate">
            🎬 Creator Bounty
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <GlobalCurrencySwitcher compact />
          <Link
            href="/services"
            className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-bold text-white transition"
          >
            HorPal Services →
          </Link>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 md:px-8 py-10 space-y-12">
        {/* HERO PRIZE SHOWCASE */}
        <section className="relative rounded-3xl border border-[#E8BD54]/40 bg-gradient-to-br from-[#12101A] via-[#09090F] to-[#050508] p-6 sm:p-10 md:p-12 overflow-hidden shadow-[0_0_80px_rgba(232,189,84,0.14)] text-center">
          <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-[520px] h-[280px] bg-[#E8BD54]/15 rounded-full blur-[100px] pointer-events-none" />

          <div className="relative z-10 max-w-3xl mx-auto space-y-5">
            <span className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-[#E8BD54]/15 border border-[#E8BD54]/45 text-[#F6E3A1] text-[11px] font-black uppercase tracking-widest">
              <BadgeCheck className="w-4 h-4 text-[#E8BD54]" />
              VERIFIED CASH BOUNTY • ANY SOCIAL PLATFORM
            </span>

            <h1 className="text-4xl sm:text-6xl font-black tracking-tight leading-[1.08]">
              Hit <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#FFF7D6] via-[#E8BD54] to-[#B8860B]">1,000,000 Views</span>.
              <br />
              Win{' '}
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-emerald-300 via-[#E8BD54] to-amber-300">
                {grandPrizeClean}
              </span>{' '}
              Cash.
            </h1>

            <p className="text-sm sm:text-base text-zinc-300 font-medium">
              Official Grand Prize Pool:{' '}
              <strong className="text-white">{bountyConverted}</strong>{' '}
              paid globally via Mobile Money, Local Bank Transfer, or Wise / International Wire.
            </p>

            {/* Supported Platforms Strip */}
            <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
              {PLATFORMS.map((p) => (
                <span
                  key={p.id}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/5 border border-white/10 text-xs font-bold text-zinc-200"
                >
                  <span>{p.icon}</span>
                  {p.label}
                </span>
              ))}
            </div>

            {!user && (
              <div className="pt-3 flex flex-col sm:flex-row items-center justify-center gap-3">
                <button
                  type="button"
                  disabled={isOAuthLoading}
                  onClick={() => void handleGoogleEnter()}
                  className="inline-flex items-center justify-center gap-3 px-7 py-3.5 rounded-2xl bg-white hover:bg-zinc-100 text-black font-black text-sm shadow-xl transition cursor-pointer disabled:opacity-60"
                >
                  {isOAuthLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin text-black" />
                  ) : (
                    <GoogleLogoSvg className="w-5 h-5" />
                  )}
                  <span>
                    {isOAuthLoading
                      ? 'Connecting to Google...'
                      : 'Join Free With Google & Get Your Code'}
                  </span>
                </button>
              </div>
            )}
          </div>
        </section>

        {/* FEATURE 10: INTERACTIVE VIRAL CALCULATOR & SHAREABLE CHALLENGE CARD GENERATOR */}
        <section className="rounded-3xl border border-[#E8BD54]/35 bg-gradient-to-br from-[#12101A] via-[#0A0A11] to-[#06060A] p-6 sm:p-8 shadow-[0_14px_60px_rgba(0,0,0,0.65)] space-y-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <span className="text-[11px] font-black uppercase tracking-widest text-amber-300">
                ⚡ Interactive Viral Estimator
              </span>
              <h2 className="text-2xl sm:text-3xl font-black text-white mt-1">
                Views-to-Reward Calculator &amp; Shareable Card
              </h2>
              <p className="text-xs sm:text-sm text-zinc-400 mt-1">
                Slide to preview milestone unlocks in your live currency and download your custom TikTok/IG Story Challenge Card.
              </p>
            </div>
            <button
              type="button"
              disabled={downloadingCard}
              onClick={() => void handleDownloadChallengeCard()}
              className="inline-flex items-center justify-center gap-2 min-h-[46px] px-5 rounded-2xl bg-gradient-to-r from-[#F5C451] via-[#E8BD54] to-emerald-400 text-black font-black text-xs sm:text-sm uppercase tracking-wider shadow-[0_0_28px_rgba(245,196,81,0.35)] hover:brightness-105 transition cursor-pointer shrink-0 disabled:opacity-60"
            >
              {downloadingCard ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              <span>Download My Challenge Card</span>
            </button>
          </div>

          <div className="rounded-2xl border border-white/10 bg-black/50 p-5 space-y-4">
            <div className="flex items-end justify-between gap-3 flex-wrap">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                  Projected Organic Views
                </p>
                <p className="text-3xl sm:text-4xl font-black text-white tabular-nums">
                  {calcViews.toLocaleString()} <span className="text-base font-bold text-amber-300">Views</span>
                </p>
              </div>
              <div className="text-right">
                <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                  Unlocked Bounty Tier
                </p>
                <p className="text-xl sm:text-2xl font-black text-emerald-300">
                  {calcViews >= 1_000_000
                    ? `🏆 ${grandPrizeClean} Grand Cash Prize!`
                    : calcViews >= 500_000
                    ? '✨ Homepage Spotlight + VIP Credit'
                    : calcViews >= 100_000
                    ? '🎖️ Verified HorPal Creator Badge'
                    : '🚀 Warm-Up Momentum (Aim for 100K+)'}
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <input
                type="range"
                min={50000}
                max={1500000}
                step={25000}
                value={calcViews}
                onChange={(e) => setCalcViews(Number(e.target.value))}
                aria-label="Projected organic video views"
                className="w-full h-2.5 rounded-full appearance-none cursor-pointer accent-[#E8BD54] bg-zinc-800"
              />
              <div className="flex justify-between text-[11px] font-mono text-zinc-400">
                <span>50K</span>
                <span className={calcViews >= 100_000 ? 'text-blue-300 font-bold' : ''}>100K</span>
                <span className={calcViews >= 500_000 ? 'text-purple-300 font-bold' : ''}>500K</span>
                <span className={calcViews >= 1_000_000 ? 'text-amber-300 font-black' : ''}>1M+ ({grandPrizeClean})</span>
                <span>1.5M</span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
              {[
                {
                  threshold: 100_000,
                  title: '100K Views',
                  reward: 'Verified Creator Badge + Community Feature',
                },
                {
                  threshold: 500_000,
                  title: '500K Views',
                  reward: 'Homepage Spotlight + VIP Service Credit',
                },
                {
                  threshold: 1_000_000,
                  title: '1M+ Views',
                  reward: `${grandPrizeClean} Cash Payout (MoMo / Bank / Wise)`,
                },
              ].map((m) => {
                const unlocked = calcViews >= m.threshold;
                return (
                  <div
                    key={m.threshold}
                    className={`rounded-xl border px-3.5 py-2.5 transition ${
                      unlocked
                        ? 'border-emerald-400/50 bg-emerald-500/12 text-emerald-100'
                        : 'border-white/10 bg-white/[0.02] text-zinc-400'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs font-black">
                      <span>{m.title}</span>
                      <span>{unlocked ? '✅ UNLOCKED' : 'LOCKED'}</span>
                    </div>
                    <p className="text-[11px] mt-1 opacity-90">{m.reward}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* 3-STEP MILESTONE LADDER */}
        <section>
          <div className="text-center mb-6">
            <h2 className="text-2xl sm:text-3xl font-black text-white">3-Step Milestone Ladder</h2>
            <p className="text-xs sm:text-sm text-zinc-400 mt-1">
              Every milestone counts — build momentum on your way to the grand prize.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div className="rounded-2xl border border-white/10 bg-[#0B0B12] p-6 space-y-2.5">
              <div className="w-10 h-10 rounded-xl bg-blue-500/15 border border-blue-400/35 flex items-center justify-center text-blue-300">
                <Award className="w-5 h-5" />
              </div>
              <div className="text-xs font-mono uppercase tracking-wider text-blue-300">Milestone 1</div>
              <div className="text-2xl font-black text-white">100,000 Views</div>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Verified HorPal Creator Badge + Priority Feature inside our official community showcase.
              </p>
            </div>

            <div className="rounded-2xl border border-purple-400/35 bg-[#0D0A16] p-6 space-y-2.5">
              <div className="w-10 h-10 rounded-xl bg-purple-500/20 border border-purple-400/40 flex items-center justify-center text-purple-300">
                <Sparkles className="w-5 h-5" />
              </div>
              <div className="text-xs font-mono uppercase tracking-wider text-purple-300">Milestone 2</div>
              <div className="text-2xl font-black text-white">500,000 Views</div>
              <p className="text-xs text-zinc-300 leading-relaxed">
                Homepage Spotlight feature + Free VIP Service Credit inside HorPal Services Marketplace.
              </p>
            </div>

            <div className="rounded-2xl border-2 border-[#E8BD54] bg-gradient-to-br from-[#1C1608] via-[#0E0C0A] to-[#08080D] p-6 space-y-2.5 shadow-[0_0_40px_rgba(232,189,84,0.2)]">
              <div className="w-10 h-10 rounded-xl bg-[#E8BD54]/20 border border-[#E8BD54]/50 flex items-center justify-center text-[#E8BD54]">
                <Trophy className="w-5 h-5" />
              </div>
              <div className="text-xs font-mono uppercase tracking-wider text-[#F6E3A1]">Grand Prize</div>
              <div className="text-2xl font-black text-[#F6E3A1]">1,000,000+ Views</div>
              <p className="text-xs text-zinc-200 leading-relaxed">
                <strong>{grandPrizeClean} Direct Cash Payout</strong> via Mobile Money, Local Bank, or International Wise/Wire.
              </p>
            </div>
          </div>
        </section>

        {/* STEP 1 + MEDIA KIT */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Step 1: Ownership Code Registration */}
          <div className="rounded-3xl border border-[#E8BD54]/30 bg-[#0B0B12] p-6 sm:p-7 space-y-5">
            <div>
              <span className="text-[11px] font-black uppercase tracking-widest text-[#E8BD54]">Step 1</span>
              <h2 className="text-xl sm:text-2xl font-black text-white mt-1">
                Get Your Unique Ownership Code
              </h2>
              <p className="text-xs text-zinc-400 mt-1">
                Place your code + <code className="text-[#F6E3A1]">#HorPal</code> in your caption or pinned comment to prove video ownership.
              </p>
            </div>

            {registration?.creator_code && (
              <div className="rounded-2xl border border-emerald-500/40 bg-emerald-950/25 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                      Your Active Tracking Code
                    </div>
                    <div className="text-2xl font-mono font-black text-white tracking-wider">
                      {registration.creator_code}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyText(registration.creator_code, 'code')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-xs font-bold text-emerald-200 cursor-pointer"
                  >
                    {copiedKey === 'code' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    Copy
                  </button>
                </div>

                <div className="rounded-xl bg-black/50 border border-white/10 p-3 flex items-center justify-between gap-2">
                  <span className="text-[11px] text-zinc-200 truncate">{captionSnippet}</span>
                  <button
                    type="button"
                    onClick={() => copyText(captionSnippet, 'caption')}
                    className="px-2.5 py-1.5 rounded-lg bg-[#E8BD54]/20 hover:bg-[#E8BD54]/30 text-[11px] font-bold text-[#F6E3A1] shrink-0 cursor-pointer"
                  >
                    {copiedKey === 'caption' ? 'Copied!' : 'Copy Caption'}
                  </button>
                </div>
              </div>
            )}

            <form onSubmit={handleRegister} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  placeholder="Full Name"
                  className="rounded-xl bg-black/70 border border-white/15 focus:border-[#E8BD54] px-3.5 py-2.5 text-sm text-white outline-none"
                />
                <input
                  type="tel"
                  required
                  value={regPhone}
                  onChange={(e) => setRegPhone(e.target.value)}
                  placeholder="WhatsApp (+233...)"
                  className="rounded-xl bg-black/70 border border-white/15 focus:border-[#E8BD54] px-3.5 py-2.5 text-sm text-white outline-none"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <select
                  value={regPlatform}
                  onChange={(e) => setRegPlatform(e.target.value)}
                  className="rounded-xl bg-black/70 border border-white/15 focus:border-[#E8BD54] px-3 py-2.5 text-sm text-white outline-none"
                >
                  {PLATFORMS.map((p) => (
                    <option key={p.id} value={p.id} className="bg-[#0B0B12]">
                      {p.label}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  value={regHandle}
                  onChange={(e) => setRegHandle(e.target.value)}
                  placeholder="@yourhandle"
                  className="rounded-xl bg-black/70 border border-white/15 focus:border-[#E8BD54] px-3.5 py-2.5 text-sm text-white outline-none"
                />
                <input
                  type="text"
                  value={regCountry}
                  onChange={(e) => setRegCountry(e.target.value)}
                  placeholder="Country"
                  className="rounded-xl bg-black/70 border border-white/15 focus:border-[#E8BD54] px-3.5 py-2.5 text-sm text-white outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={regSaving}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-[#F6E3A1] via-[#E8BD54] to-[#A8741A] text-black font-black text-sm shadow-[0_0_24px_rgba(232,189,84,0.3)] hover:opacity-95 transition cursor-pointer disabled:opacity-50"
              >
                {!user
                  ? 'Sign In Free With Google to Get Code'
                  : regSaving
                  ? 'Saving...'
                  : registration?.creator_code
                  ? 'Update Creator Details'
                  : 'Generate My Tracking Code (HP-CR-XXXX)'}
              </button>
            </form>
          </div>

          {/* Ready-to-Film Creator Media Kit */}
          <div className="rounded-3xl border border-white/10 bg-[#0B0B12] p-6 sm:p-7 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="text-[11px] font-black uppercase tracking-widest text-purple-300">
                  Media Kit
                </span>
                <h2 className="text-xl sm:text-2xl font-black text-white mt-1 flex items-center gap-2">
                  <Clapperboard className="w-5 h-5 text-[#E8BD54]" />
                  Ready-to-Film Creator Kit
                </h2>
              </div>
              <a
                href="/icon-512x512.png"
                download="horpal-logo-512.png"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-bold text-[#F6E3A1] shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Logo Pack
              </a>
            </div>

            <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
              {VIRAL_HOOKS.map((hook, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-white/10 bg-black/50 p-3.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#F6E3A1]">{hook.title}</span>
                    <button
                      type="button"
                      onClick={() => copyText(hook.script, `hook_${idx}`)}
                      className="text-[10px] font-bold text-zinc-400 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedKey === `hook_${idx}` ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                      Copy
                    </button>
                  </div>
                  <p className="text-[11px] text-zinc-300 leading-relaxed">{hook.script}</p>
                </div>
              ))}
            </div>

            <div className="rounded-xl bg-[#E8BD54]/10 border border-[#E8BD54]/25 p-3 text-[11px] text-zinc-200 leading-relaxed">
              <strong className="text-[#F6E3A1]">Key Talking Points:</strong> 4 Pillars in one platform (Global Chat &amp; Live Arena, Affiliate Hub, AI Studio, and HorPal Services with 4-digit Safe-Handshake PINs &amp; worldwide USD pricing). Mention <strong>horpal.com</strong> clearly!
            </div>
          </div>
        </section>

        {/* STEP 2: CLAIM SUBMISSION */}
        <section className="rounded-3xl border border-[#E8BD54]/30 bg-[#0B0B12] p-6 sm:p-8 space-y-5">
          <div>
            <span className="text-[11px] font-black uppercase tracking-widest text-[#E8BD54]">Step 2</span>
            <h2 className="text-2xl font-black text-white mt-1">
              Submit Your Viral Video Claim (100K – 1M+ Views)
            </h2>
            <p className="text-xs text-zinc-400 mt-1">
              Protected by HorPal Anti-Fraud Verification. Duplicate or stolen links are blocked automatically.
            </p>
          </div>

          <form onSubmit={handleSubmitClaim} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <select
                value={claimPlatform}
                onChange={(e) => setClaimPlatform(e.target.value)}
                className="rounded-xl bg-black/70 border border-white/15 focus:border-[#E8BD54] px-3.5 py-3 text-sm text-white outline-none"
              >
                {PLATFORMS.map((p) => (
                  <option key={p.id} value={p.id} className="bg-[#0B0B12]">
                    {p.icon} {p.label}
                  </option>
                ))}
              </select>
              <input
                type="url"
                required
                value={videoUrl}
                onChange={(e) => setVideoUrl(e.target.value)}
                placeholder="Public Video URL (https://...)"
                className="sm:col-span-2 rounded-xl bg-black/70 border border-white/15 focus:border-[#E8BD54] px-3.5 py-3 text-sm text-white outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <input
                type="text"
                required
                value={claimHandle}
                onChange={(e) => setClaimHandle(e.target.value)}
                placeholder="@creatorhandle"
                className="rounded-xl bg-black/70 border border-white/15 focus:border-[#E8BD54] px-3.5 py-3 text-sm text-white outline-none"
              />
              <input
                type="number"
                required
                min={100000}
                value={reportedViews}
                onChange={(e) => setReportedViews(e.target.value)}
                placeholder="Total Views (min 100k)"
                className="rounded-xl bg-black/70 border border-white/15 focus:border-[#E8BD54] px-3.5 py-3 text-sm text-white outline-none"
              />
              <input
                type="number"
                min={0}
                value={reportedLikes}
                onChange={(e) => setReportedLikes(e.target.value)}
                placeholder="Total Likes"
                className="rounded-xl bg-black/70 border border-white/15 focus:border-[#E8BD54] px-3.5 py-3 text-sm text-white outline-none"
              />
              <input
                type="number"
                min={0}
                value={reportedComments}
                onChange={(e) => setReportedComments(e.target.value)}
                placeholder="Total Comments"
                className="rounded-xl bg-black/70 border border-white/15 focus:border-[#E8BD54] px-3.5 py-3 text-sm text-white outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-zinc-400 mb-1">
                  Video Publish Date
                </label>
                <input
                  type="date"
                  required
                  value={videoPublishedAt}
                  onChange={(e) => setVideoPublishedAt(e.target.value)}
                  className="w-full rounded-xl bg-black/70 border border-white/15 focus:border-[#E8BD54] px-3.5 py-2.5 text-sm text-white outline-none"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-zinc-400 mb-1">
                  Payout Method
                </label>
                <select
                  value={payoutMethod}
                  onChange={(e) => setPayoutMethod(e.target.value as any)}
                  className="w-full rounded-xl bg-black/70 border border-white/15 focus:border-[#E8BD54] px-3.5 py-2.5 text-sm text-white outline-none"
                >
                  <option value="momo" className="bg-[#0B0B12]">Mobile Money (MTN / Telecel / AT)</option>
                  <option value="bank_transfer" className="bg-[#0B0B12]">Local Bank Transfer</option>
                  <option value="wise_international" className="bg-[#0B0B12]">Wise / International Wire</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-zinc-400 mb-1">
                  Private Payout Details (Admin-Only)
                </label>
                <input
                  type="text"
                  required
                  value={payoutDetails}
                  onChange={(e) => setPayoutDetails(e.target.value)}
                  placeholder="Account Name + Number / Wise Tag"
                  className="w-full rounded-xl bg-black/70 border border-white/15 focus:border-[#E8BD54] px-3.5 py-2.5 text-sm text-white outline-none"
                />
              </div>
            </div>

            {/* Analytics Screenshot / Recording Upload */}
            <label className="flex flex-col sm:flex-row items-center justify-between gap-3 rounded-2xl border-2 border-dashed border-[#E8BD54]/35 hover:border-[#E8BD54]/70 bg-black/40 p-5 cursor-pointer transition">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-[#E8BD54]/15 flex items-center justify-center text-[#E8BD54] shrink-0">
                  <Upload className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-sm font-bold text-white">
                    {proofFile ? proofFile.name : 'Upload Creator Studio Analytics Screenshot or Screen-Recording'}
                  </div>
                  <div className="text-[11px] text-zinc-400">
                    Stored in private encrypted vault (Admin audit only). Shows ownership &amp; organic views. Max 25 MB.
                  </div>
                </div>
              </div>
              <input
                type="file"
                accept="image/*,video/*"
                className="sr-only"
                onChange={(e) => setProofFile(e.target.files?.[0] || null)}
              />
              <span className="px-4 py-2 rounded-xl bg-white/10 text-xs font-bold text-white shrink-0">
                {proofFile ? 'Change File' : 'Choose File'}
              </span>
            </label>

            <label className="flex items-start gap-2.5 text-xs text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={ownershipConfirmed}
                onChange={(e) => setOwnershipConfirmed(e.target.checked)}
                className="mt-0.5 accent-[#E8BD54]"
              />
              <span>
                I confirm this video is original, contains 100% organic views, and displays my Creator Tracking Code{' '}
                <strong className="text-[#F6E3A1]">{registration?.creator_code || 'HP-CR-XXXX'}</strong> and{' '}
                <strong className="text-[#F6E3A1]">#HorPal</strong> in the caption or pinned comment.
              </span>
            </label>

            <HumanVerifyWidget
              action="bounty_claim"
              email={user?.email || ''}
              resetSignal={shieldResetSignal}
              onChange={setHumanCheck}
            />

            <button
              type="submit"
              disabled={claimSubmitting || !humanCheck.verified}
              className="w-full py-4 rounded-2xl bg-gradient-to-r from-[#F6E3A1] via-[#E8BD54] to-[#A8741A] text-black font-black text-sm shadow-[0_0_30px_rgba(232,189,84,0.35)] hover:opacity-95 transition cursor-pointer disabled:opacity-50"
            >
              {!user
                ? 'Sign In With Google to Submit Claim'
                : claimSubmitting
                ? 'Uploading Proof & Running Anti-Fraud Checks...'
                : 'Submit Official Bounty Claim →'}
            </button>
          </form>
        </section>

        {/* USER'S LIVE CLAIM TRACKER */}
        {user && (
          <section className="rounded-3xl border border-white/10 bg-[#0B0B12] p-6 space-y-4">
            <h2 className="text-xl font-black text-white flex items-center gap-2">
              <Clock className="w-5 h-5 text-[#E8BD54]" />
              My Submitted Claims
            </h2>
            {loading ? (
              <div className="py-6 text-center text-zinc-400 text-sm flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-[#E8BD54]" /> Loading your claims...
              </div>
            ) : claims.length === 0 ? (
              <p className="text-sm text-zinc-400">
                No claims submitted yet. Once your video hits 100K+ views, submit it above to track live audit progress here.
              </p>
            ) : (
              <div className="space-y-3">
                {claims.map((c) => {
                  const statusStyle =
                    c.status === 'paid'
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
                      : c.status === 'verified_winner'
                      ? 'bg-[#E8BD54]/20 text-[#F6E3A1] border-[#E8BD54]/50'
                      : c.status === 'rejected'
                      ? 'bg-rose-500/20 text-rose-300 border-rose-400/40'
                      : 'bg-blue-500/15 text-blue-300 border-blue-400/35';
                  return (
                    <div
                      key={c.id}
                      className="rounded-2xl border border-white/10 bg-black/50 p-4 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold text-[#F6E3A1]">{c.creator_code}</span>
                          <span className="text-xs uppercase font-bold text-zinc-400">{c.platform}</span>
                          <span className="text-sm font-black text-white">
                            {Number(c.reported_views || 0).toLocaleString()} views
                          </span>
                        </div>
                        <a
                          href={c.video_url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-xs text-[#E8BD54] hover:underline inline-flex items-center gap-1 truncate max-w-md"
                        >
                          {c.video_url} <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                        {c.admin_notes && <p className="text-[11px] text-zinc-300">Note: {c.admin_notes}</p>}
                        {c.payout_reference && (
                          <p className="text-[11px] text-emerald-300 font-bold">
                            Payout Ref: {c.payout_reference}
                          </p>
                        )}
                      </div>
                      <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[11px] font-black uppercase ${statusStyle}`}>
                        {c.status === 'paid' ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : c.status === 'rejected' ? (
                          <XCircle className="w-3.5 h-3.5" />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5" />
                        )}
                        {String(c.status).replace(/_/g, ' ')}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* HONEST VERIFIED WINNERS HALL OF FAME */}
        <section className="rounded-3xl border border-[#E8BD54]/30 bg-gradient-to-br from-[#0F0D09] to-[#08080E] p-6 sm:p-8 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-2xl font-black text-white flex items-center gap-2">
                <Trophy className="w-6 h-6 text-[#E8BD54]" />
                Verified Winners Hall of Fame
              </h2>
              <p className="text-xs text-zinc-400">100% real paid winners pulled live from our verified ledger.</p>
            </div>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-[11px] font-bold text-emerald-300">
              <ShieldCheck className="w-3.5 h-3.5" /> Zero Fake Winners Policy
            </span>
          </div>

          {winners.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#E8BD54]/35 bg-black/40 p-8 text-center space-y-2">
              <div className="text-3xl">👑</div>
              <h3 className="text-lg font-black text-[#F6E3A1]">
                Be Among Our First Official {formatFromGhs(20000, { decimals: 0 })} Winners!
              </h3>
              <p className="text-xs text-zinc-400 max-w-lg mx-auto">
                We never fabricate fake payouts or actors. The moment our first 1,000,000-view creator passes organic verification and gets paid, their verified badge and video link will appear right here.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {winners.map((w) => (
                <a
                  key={w.id}
                  href={w.video_url}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-2xl border border-[#E8BD54]/35 bg-black/60 hover:border-[#E8BD54] p-4 space-y-2 transition"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-black text-white">{w.creator_handle}</span>
                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-black uppercase">
                      Paid
                    </span>
                  </div>
                  <div className="text-xs text-zinc-400 uppercase">{w.platform} • {Number(w.reported_views || 0).toLocaleString()} views</div>
                  <div className="text-lg font-black text-[#F6E3A1]">
                    {formatFromGhs(Number(w.reward_amount_ghs || 20000), { decimals: 0 })}
                  </div>
                </a>
              ))}
            </div>
          )}
        </section>

        {/* OFFICIAL CHALLENGE RULES ACCORDION */}
        <section className="space-y-3">
          <h2 className="text-2xl font-black text-white">Official Challenge Rules &amp; Guarantee</h2>
          <div className="space-y-2.5">
            {OFFICIAL_RULES.map((rule, idx) => {
              const isOpen = openRule === idx;
              return (
                <div
                  key={idx}
                  className="rounded-2xl border border-white/10 bg-[#0B0B12] overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => setOpenRule(isOpen ? null : idx)}
                    className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left font-bold text-sm text-white cursor-pointer"
                  >
                    <span>{rule.q}</span>
                    <ChevronDown
                      className={`w-4 h-4 text-[#E8BD54] shrink-0 transition-transform ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <div className="px-5 pb-4 text-xs text-zinc-300 leading-relaxed border-t border-white/5 pt-3">
                      {rule.a}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </main>
      <HorPalSupportWidget context="bounty" />
    </div>
  );
}
