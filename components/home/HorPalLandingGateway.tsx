'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import {
  MessageSquare,
  TrendingUp,
  Sparkles,
  Briefcase,
  ArrowRight,
  ShieldCheck,
  Globe,
  Cpu,
  Users,
  Radio,
  LogOut,
  ChevronDown,
  Trophy,
  Lock,
  Smartphone,
  RefreshCw,
  X,
  Loader2,
  UserCheck,
  Mail,
} from 'lucide-react';
import { GoogleLogoSvg, signOutToSwitchAccount } from '../auth/PillarAuditBanner';
import { getSavedPhoneAccounts, SavedPhoneAccount } from '../../utils/pillarAccess';
import { startGoogleOAuth } from '../../utils/authHelpers';
import { GlobalCurrencySwitcher } from '../GlobalCurrencySwitcher';
import { useCurrency } from '../CurrencyProvider';
import { EdgeLitVideoShowcase, EdgeLitMediaSlide } from '../EdgeLitVideoShowcase';
import HorPalSupportWidget from '../support/HorPalSupportWidget';

interface HorPalLandingGatewayProps {
  onEnterPillar1: () => void;
  onEnterPillar2?: () => void;
  onEnterPillar3?: () => void;
  onOpenSignIn?: () => void;
  activeEmail?: string | null;
  pillar1Unlocked?: boolean;
  pillar2Unlocked?: boolean;
  pillar3Unlocked?: boolean;
  onSwitchAccount?: () => void | Promise<void>;
}

const promoSlides: EdgeLitMediaSlide[] = [
  {
    id: 1,
    type: 'video',
    src: 'https://rbyoqehpntitdjztnmbe.supabase.co/storage/v1/object/public/public-assets/gemini_generated_video_d176d608.mp4',
    title: 'HorPal Global Ecosystem',
    caption: 'Four flagship pillars unified in one private-grade platform',
  },
  {
    id: 2,
    type: 'video',
    src: 'https://rbyoqehpntitdjztnmbe.supabase.co/storage/v1/object/public/public-assets/gemini_generated_video_88322b33.mp4',
    title: 'Live Creator Arena & Discovery',
    caption: 'HD streaming, real-time messaging & verified global connections',
  },
  {
    id: 3,
    type: 'video',
    src: 'https://rbyoqehpntitdjztnmbe.supabase.co/storage/v1/object/public/public-assets/gemini_generated_video_74257962.mp4',
    title: 'AI Studio & Partner Commerce',
    caption: 'High-commission affiliate tools & next-gen reasoning intelligence',
  },
  {
    id: 4,
    type: 'image',
    src: 'https://rbyoqehpntitdjztnmbe.supabase.co/storage/v1/object/public/public-assets/1793877659965.jpg',
    title: 'Verified Worldwide Access',
    caption: 'Encrypted global payments and dedicated 24/7 support',
  },
  {
    id: 5,
    type: 'image',
    src: 'https://rbyoqehpntitdjztnmbe.supabase.co/storage/v1/object/public/public-assets/1793877634662.jpg',
    title: 'HorPal Services Marketplace',
    caption: 'Digital pros & on-demand local specialists protected by escrow',
  },
];

export const promoTextBlocks = [
  {
    label: 'Global Chat',
    headline: 'Verified Connections Without the Noise',
    subtitle: 'Private messaging, voice & HD video calling, live streaming, and smart discovery built for real people worldwide.',
  },
  {
    label: 'Affiliate Marketing',
    headline: 'High-Commission Partner Commerce',
    subtitle: 'Curated digital products, automated tracking links, real-time analytics, and scheduled global payouts.',
  },
  {
    label: 'HorPal AI',
    headline: 'Executive Reasoning & Creative Studio',
    subtitle: 'Software architecture, strategy blueprints, research, academic tutoring, and studio-grade creative workflows.',
  },
  {
    label: 'HorPal Services',
    headline: 'Escrow-Protected Specialists On Demand',
    subtitle: 'Hire vetted global digital professionals and trusted local specialists secured by 4-digit Safe-Handshake PINs.',
  },
];

export const HorPalLandingGateway: React.FC<HorPalLandingGatewayProps> = ({
  onEnterPillar1,
  onEnterPillar2,
  onEnterPillar3,
  onOpenSignIn,
  activeEmail,
  pillar1Unlocked,
  pillar2Unlocked,
  pillar3Unlocked,
  onSwitchAccount,
}) => {
  const { formatFromGhs } = useCurrency();
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [manageModalOpen, setManageModalOpen] = useState(false);
  const [savedAccounts, setSavedAccounts] = useState<SavedPhoneAccount[]>([]);
  const [isSwitchingGoogle, setIsSwitchingGoogle] = useState(false);
  const [switchError, setSwitchError] = useState<string | null>(null);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const menuRef = useRef<HTMLDivElement>(null);
  const googleTimerRef = useRef<number | null>(null);

  const p1Paid = Boolean(pillar1Unlocked);
  const p2Paid = Boolean(pillar2Unlocked);
  const p3Paid = Boolean(pillar3Unlocked);

  useEffect(() => {
    if (manageModalOpen) {
      setSavedAccounts(getSavedPhoneAccounts());
      setSwitchError(null);
    }
  }, [manageModalOpen, activeEmail]);

  useEffect(() => {
    const onPageShow = () => {
      setIsSwitchingGoogle(false);
      if (googleTimerRef.current) {
        window.clearTimeout(googleTimerRef.current);
        googleTimerRef.current = null;
      }
    };
    window.addEventListener('pageshow', onPageShow);
    return () => {
      window.removeEventListener('pageshow', onPageShow);
      if (googleTimerRef.current) {
        window.clearTimeout(googleTimerRef.current);
        googleTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!accountMenuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAccountMenuOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [accountMenuOpen]);

  useEffect(() => {
    if (!manageModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setManageModalOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [manageModalOpen]);

  const handlePillar3 = () => {
    setAccountMenuOpen(false);
    if (onEnterPillar3) onEnterPillar3();
    else window.location.href = '/horpal-ai';
  };

  const handleSignOut = async () => {
    if (isSigningOut) return;
    setIsSigningOut(true);
    setAccountMenuOpen(false);
    try {
      if (onSwitchAccount) await onSwitchAccount();
      else await signOutToSwitchAccount();
      setManageModalOpen(false);
    } finally {
      setIsSigningOut(false);
    }
  };

  const handleSwitchGoogleAccount = async () => {
    if (isSwitchingGoogle) return;
    setSwitchError(null);
    setIsSwitchingGoogle(true);
    if (googleTimerRef.current) window.clearTimeout(googleTimerRef.current);
    googleTimerRef.current = window.setTimeout(() => {
      setIsSwitchingGoogle(false);
      setSwitchError("Google sign-in took too long to redirect. Tap 'Switch Google Account' to retry.");
      googleTimerRef.current = null;
    }, 8000);

    const { error } = await startGoogleOAuth('/');
    if (error) {
      if (googleTimerRef.current) {
        window.clearTimeout(googleTimerRef.current);
        googleTimerRef.current = null;
      }
      setSwitchError(error);
      setIsSwitchingGoogle(false);
    }
  };

  const handleSwitchToEmailSignIn = async () => {
    setAccountMenuOpen(false);
    setManageModalOpen(false);
    if (onSwitchAccount) await onSwitchAccount();
    else await signOutToSwitchAccount();
    onOpenSignIn?.();
  };

  const avatarInitial = activeEmail ? activeEmail.trim().charAt(0).toUpperCase() : 'H';

  const pillars = [
    {
      id: 'p1',
      title: 'Global Chat',
      subtitle: 'Messaging, live video & verified connections',
      icon: MessageSquare,
      unlocked: p1Paid,
      isFree: false,
      borderClass: 'border-[#E9B949]/45 hover:border-[#E9B949] shadow-[0_0_22px_rgba(233,185,73,0.14)] hover:shadow-[0_0_32px_rgba(233,185,73,0.28)]',
      medallionClass: 'border-[#E9B949]/50 bg-[#E9B949]/15 text-[#F5C451] shadow-[0_0_16px_rgba(233,185,73,0.25)]',
      onClick: () => {
        setAccountMenuOpen(false);
        onEnterPillar1();
      },
    },
    {
      id: 'p2',
      title: 'Affiliate Marketing',
      subtitle: 'Digital products, high-commission partner hub',
      icon: TrendingUp,
      unlocked: p2Paid,
      isFree: false,
      href: '/affiliate',
      borderClass: 'border-emerald-500/45 hover:border-emerald-400 shadow-[0_0_22px_rgba(16,185,129,0.14)] hover:shadow-[0_0_32px_rgba(16,185,129,0.28)]',
      medallionClass: 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300 shadow-[0_0_16px_rgba(16,185,129,0.25)]',
    },
    {
      id: 'p3',
      title: 'horpal.ai',
      subtitle: 'Next-gen creative & reasoning AI studio',
      icon: Sparkles,
      unlocked: p3Paid,
      isFree: false,
      href: p3Paid ? '/horpal-ai' : undefined,
      borderClass: 'border-purple-500/45 hover:border-purple-400 shadow-[0_0_22px_rgba(168,85,247,0.16)] hover:shadow-[0_0_32px_rgba(168,85,247,0.3)]',
      medallionClass: 'border-purple-400/50 bg-purple-500/15 text-purple-300 shadow-[0_0_16px_rgba(168,85,247,0.28)]',
      onClick: handlePillar3,
    },
    {
      id: 'p4',
      title: 'HorPal Services',
      subtitle: 'Verified global digital & local on-demand pros',
      icon: Briefcase,
      unlocked: Boolean(activeEmail),
      isFree: true,
      href: '/services',
      borderClass: 'bg-gradient-to-br from-[#17130A] via-[#0B0B12] to-[#081312] border-[#E8BD54]/60 hover:border-[#F6E3A1] shadow-[0_0_24px_rgba(232,189,84,0.18)] hover:shadow-[0_0_34px_rgba(232,189,84,0.32)]',
      medallionClass: 'border-[#E8BD54]/55 bg-[#E8BD54]/18 text-[#F6E3A1] shadow-[0_0_16px_rgba(232,189,84,0.28)]',
    },
  ];

  const faqs = [
    {
      q: 'What is included inside HorPal?',
      a: 'HorPal brings together four distinct platforms: Global Chat for verified messaging and live streaming, Affiliate Marketing for high-commission digital commerce, HorPal AI for creative and reasoning workflows, and HorPal Services for escrow-protected digital and local specialists.',
    },
    {
      q: 'How do pricing and currencies work?',
      a: 'All pricing displays in USD by default. Use the currency switcher in the top bar anytime to preview exact prices in your local currency. Each pillar is independent — simply tap any pillar to view its tailored entry details.',
    },
    {
      q: 'Are all four pillars live right now?',
      a: 'Yes. Global Chat, Affiliate Marketing, HorPal AI, and HorPal Services are all live worldwide. Payments are encrypted and access activates immediately after confirmation.',
    },
  ];

  return (
    <div className="min-h-screen bg-[#050507] text-white overflow-x-hidden selection:bg-[#F5C451]/25 relative">
      {/* Ultra-subtle radial obsidian ambient lighting */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden z-0"
      >
        <div className="absolute -top-40 left-1/2 -translate-x-1/2 w-[900px] h-[460px] rounded-full bg-[radial-gradient(ellipse_at_center,rgba(255,30,66,0.08),rgba(245,196,81,0.04)_45%,transparent_75%)] blur-3xl" />
        <div className="absolute bottom-0 right-0 w-[600px] h-[400px] rounded-full bg-[radial-gradient(ellipse_at_center,rgba(0,229,255,0.05),transparent_70%)] blur-3xl" />
      </div>

      {/* 1. STICKY EXECUTIVE TOP BAR */}
      <header className="sticky top-0 left-0 right-0 h-16 sm:h-[72px] bg-[#050507]/85 backdrop-blur-2xl border-b border-white/[0.08] z-50">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3">
          {/* Left: Wordmark + subtle live dot */}
          <div className="flex items-center gap-3 min-w-0">
            <Link href="/" className="flex items-center gap-2.5 shrink-0">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-white/[0.14] to-white/[0.04] border border-white/15 flex items-center justify-center shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]">
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                  aria-hidden="true"
                >
                  <path
                    d="M5 4V20M19 4V20M5 12H19"
                    stroke="url(#horpal-mark)"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                  />
                  <defs>
                    <linearGradient id="horpal-mark" x1="5" y1="4" x2="19" y2="20" gradientUnits="userSpaceOnUse">
                      <stop stopColor="#FFFFFF" />
                      <stop offset="0.6" stopColor="#F5C451" />
                      <stop offset="1" stopColor="#FF1E42" />
                    </linearGradient>
                  </defs>
                </svg>
              </div>
              <span className="text-base sm:text-lg font-semibold tracking-[0.14em] text-white">
                HORPAL
              </span>
            </Link>
            <div className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.03] border border-white/[0.08]">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <span className="text-[10px] font-medium tracking-[0.14em] uppercase text-zinc-400">
                Live Global Network
              </span>
            </div>
          </div>

          {/* Center nav links on large screens */}
          <nav className="hidden lg:flex items-center gap-6 text-[13px] font-medium text-zinc-400">
            <a href="#pillars" className="hover:text-white transition-colors">Pillars</a>
            <Link href="/services" className="hover:text-white transition-colors">Services</Link>
            <Link href="/creator-bounty" className="hover:text-white transition-colors">Creator Challenge</Link>
            <a href="#faq" className="hover:text-white transition-colors">FAQ</a>
          </nav>

          {/* Right: Currency switcher + Sign In or Quick-Jump Avatar Menu */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <GlobalCurrencySwitcher compact />

            {activeEmail ? (
              <div ref={menuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setAccountMenuOpen((v) => !v)}
                  aria-expanded={accountMenuOpen}
                  className="inline-flex items-center gap-2 h-9 pl-1 pr-2.5 rounded-full bg-white/[0.06] hover:bg-white/[0.11] border border-white/15 transition cursor-pointer"
                >
                  <span className="w-7 h-7 rounded-full bg-gradient-to-br from-[#F5C451] to-[#A8741A] text-black font-bold text-xs flex items-center justify-center">
                    {avatarInitial}
                  </span>
                  <span className="hidden md:inline text-xs font-medium text-zinc-200 max-w-[140px] truncate">
                    {activeEmail}
                  </span>
                  <ChevronDown className={`w-3.5 h-3.5 text-zinc-400 transition-transform ${accountMenuOpen ? 'rotate-180' : ''}`} />
                </button>

                {accountMenuOpen && (
                  <div className="absolute right-0 mt-2 w-64 rounded-2xl border border-white/12 bg-[#0A0A0F]/95 backdrop-blur-2xl shadow-[0_24px_70px_rgba(0,0,0,0.9)] overflow-hidden z-[90]">
                    <div className="px-4 py-3 border-b border-white/[0.08]">
                      <p className="text-[10px] font-medium uppercase tracking-widest text-zinc-500">
                        Signed In
                      </p>
                      <p className="text-xs font-semibold text-white truncate mt-0.5">
                        {activeEmail}
                      </p>
                    </div>
                    <div className="p-1.5 space-y-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          onEnterPillar1();
                        }}
                        className="w-full px-3 py-2.5 rounded-xl hover:bg-white/[0.06] text-left text-xs font-medium text-zinc-200 flex items-center justify-between cursor-pointer"
                      >
                        <span className="flex items-center gap-2.5">
                          <MessageSquare className="w-3.5 h-3.5 text-zinc-400" strokeWidth={1.6} />
                          Global Chat
                        </span>
                        {p1Paid && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />}
                      </button>
                      <Link
                        href="/affiliate"
                        onClick={() => setAccountMenuOpen(false)}
                        className="w-full px-3 py-2.5 rounded-xl hover:bg-white/[0.06] text-left text-xs font-medium text-zinc-200 flex items-center justify-between"
                      >
                        <span className="flex items-center gap-2.5">
                          <TrendingUp className="w-3.5 h-3.5 text-emerald-400" strokeWidth={1.6} />
                          Affiliate Marketing
                        </span>
                        {p2Paid && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />}
                      </Link>
                      {p3Paid ? (
                        <Link
                          href="/horpal-ai"
                          onClick={() => setAccountMenuOpen(false)}
                          className="w-full px-3 py-2.5 rounded-xl hover:bg-white/[0.06] text-left text-xs font-medium text-zinc-200 flex items-center justify-between"
                        >
                          <span className="flex items-center gap-2.5">
                            <Sparkles className="w-3.5 h-3.5 text-purple-400" strokeWidth={1.6} />
                            horpal.ai
                          </span>
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                        </Link>
                      ) : (
                        <button
                          type="button"
                          onClick={handlePillar3}
                          className="w-full px-3 py-2.5 rounded-xl hover:bg-white/[0.06] text-left text-xs font-medium text-zinc-200 flex items-center justify-between cursor-pointer"
                        >
                          <span className="flex items-center gap-2.5">
                            <Sparkles className="w-3.5 h-3.5 text-purple-400" strokeWidth={1.6} />
                            horpal.ai
                          </span>
                        </button>
                      )}
                      <Link
                        href="/services"
                        onClick={() => setAccountMenuOpen(false)}
                        className="w-full px-3 py-2.5 rounded-xl hover:bg-white/[0.06] text-left text-xs font-medium text-zinc-200 flex items-center justify-between"
                      >
                        <span className="flex items-center gap-2.5">
                          <Briefcase className="w-3.5 h-3.5 text-[#F5C451]" strokeWidth={1.6} />
                          HorPal Services
                        </span>
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                      </Link>
                    </div>
                    <div className="p-1.5 border-t border-white/[0.08] space-y-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          setManageModalOpen(true);
                        }}
                        className="w-full px-3 py-2 rounded-xl hover:bg-white/[0.06] text-left text-xs font-medium text-emerald-300 flex items-center gap-2.5 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.6} />
                        Switch / Manage Account
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSignOut()}
                        className="w-full px-3 py-2 rounded-xl hover:bg-rose-500/10 text-left text-xs font-medium text-rose-300 flex items-center gap-2.5 cursor-pointer"
                      >
                        <LogOut className="w-3.5 h-3.5" strokeWidth={1.6} />
                        Sign Out
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={onOpenSignIn || onEnterPillar1}
                className="h-9 px-4 rounded-full bg-white hover:bg-zinc-100 text-black text-xs font-semibold tracking-wide transition cursor-pointer whitespace-nowrap"
              >
                Sign In
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* 1.5 BOLD LUMINOUS CREATOR CHALLENGE HERO BANNER (TOP OF HOMEPAGE) */}
        <section className="pt-4 sm:pt-5 pb-1 relative z-20" aria-label="Official HorPal Creator Challenge">
          <Link
            href="/creator-bounty"
            data-testid="home-creator-bounty-banner"
            className="group relative block rounded-[24px] p-[2px] horpal-bounty-border shadow-[0_14px_50px_rgba(236,72,153,0.22),0_0_40px_rgba(245,196,81,0.18)] hover:shadow-[0_18px_60px_rgba(139,92,246,0.34),0_0_52px_rgba(16,185,129,0.25)] transition-all duration-300 hover:-translate-y-0.5 active:scale-[0.995]"
          >
            <div className="relative overflow-hidden rounded-[22px] bg-[linear-gradient(125deg,rgba(26,18,8,0.96)_0%,rgba(28,10,28,0.95)_38%,rgba(16,11,34,0.96)_72%,rgba(7,25,22,0.96)_100%)] backdrop-blur-2xl px-4 sm:px-7 py-4 sm:py-5">
              {/* Ambient multi-color radial glow orbs */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -left-16 -top-16 w-56 h-56 rounded-full bg-[#F5C451]/20 blur-3xl"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute left-1/3 -bottom-20 w-64 h-56 rounded-full bg-[#EC4899]/20 blur-3xl"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -right-12 -top-12 w-56 h-56 rounded-full bg-[#10B981]/20 blur-3xl"
              />
              {/* Subtle executive light-sweep shimmer */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/[0.11] to-transparent horpal-bounty-sweep"
              />

              <div className="relative z-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                <div className="space-y-2 min-w-0">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-gradient-to-r from-[#F5C451]/20 via-[#EC4899]/20 to-[#8B5CF6]/25 border border-[#F5C451]/50 text-[10px] sm:text-[11px] font-black uppercase tracking-[0.14em] text-[#FDE68A] shadow-[0_0_20px_rgba(245,196,81,0.25)]">
                    <Trophy className="w-3.5 h-3.5 text-[#F5C451] shrink-0" />
                    🔥 OFFICIAL VIRAL BOUNTY • ANY SOCIAL PLATFORM
                  </span>

                  <h2 className="text-xl sm:text-2xl lg:text-[28px] font-black tracking-tight leading-tight text-white">
                    Win{' '}
                    <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#FDE68A] via-[#F5C451] via-[#F472B6] to-[#34D399]">
                      {formatFromGhs(20000, { decimals: 0 })}
                    </span>{' '}
                    Cash — Hit 1M Views Promoting HorPal!
                  </h2>

                  <p className="text-xs sm:text-[13px] font-semibold text-zinc-200/90 flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-[#F5C451]">TikTok</span>
                    <span className="text-zinc-500">•</span>
                    <span className="text-[#F472B6]">Instagram Reels</span>
                    <span className="text-zinc-500">•</span>
                    <span className="text-[#C4B5FD]">YouTube Shorts</span>
                    <span className="text-zinc-500">•</span>
                    <span className="text-sky-300">Facebook</span>
                    <span className="text-zinc-500">•</span>
                    <span className="text-emerald-300">X</span>
                  </p>
                </div>

                <div className="w-full md:w-auto shrink-0">
                  <span className="w-full md:w-auto inline-flex items-center justify-center gap-2 min-h-[46px] px-6 rounded-2xl bg-gradient-to-r from-[#F5C451] via-[#FACC15] to-[#10B981] text-black font-black text-sm tracking-wide shadow-[0_0_28px_rgba(245,196,81,0.45)] group-hover:brightness-110 transition">
                    <span>Join Challenge</span>
                    <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" strokeWidth={2.5} />
                  </span>
                </div>
              </div>
            </div>
          </Link>
        </section>

        {/* 2. EDGE-LIT LUXURY VIDEO SHOWCASE */}
        <section className="pt-4 sm:pt-5 pb-5 relative z-10">
          <EdgeLitVideoShowcase
            slides={promoSlides}
            heightClassName="h-[44vh] sm:h-[52vh] max-h-[560px]"
            muteStorageKey="horpal_hero_muted"
            ariaLabel="HorPal Platform Showcase"
          />
        </section>

        {/* 2.5 RESTORED "SIGNED IN ON THIS PHONE" + SWITCH / MANAGE ACCOUNT CARD */}
        {activeEmail && (
          <section className="pb-4 relative z-20">
            <div className="max-w-3xl mx-auto rounded-2xl border border-emerald-500/35 bg-gradient-to-r from-[#071525]/95 via-[#081A22]/95 to-[#071525]/95 backdrop-blur-xl px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row items-center justify-between gap-3 shadow-[0_12px_40px_rgba(16,185,129,0.12)]">
              <div className="flex items-center gap-3 min-w-0 w-full sm:w-auto">
                <span className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-400/40 flex items-center justify-center shrink-0 shadow-[0_0_16px_rgba(16,185,129,0.2)]">
                  <Smartphone className="w-4 h-4 text-emerald-300" />
                </span>
                <div className="min-w-0 text-left">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                    📱 Signed in on this phone
                  </p>
                  <p className="text-xs sm:text-sm font-extrabold text-white truncate">
                    {activeEmail}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setManageModalOpen(true)}
                data-testid="home-switch-manage-account-btn"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/18 border border-emerald-400/40 text-xs font-black text-white transition active:scale-[0.98] cursor-pointer whitespace-nowrap shadow-[0_0_16px_rgba(16,185,129,0.18)]"
              >
                <span>→ 🔄 Switch / Manage Account</span>
              </button>
            </div>
          </section>
        )}

        {/* 3. AUTHORITATIVE BRAND HEADING + 4 INDEPENDENT PILLARS */}
        <section id="pillars" className="py-3 sm:py-5 scroll-mt-24 relative z-20 space-y-5">
          <div className="text-center max-w-3xl mx-auto space-y-2 px-2">
            <h1 className="text-3xl sm:text-4xl lg:text-5xl font-black tracking-tight text-white">
              HorPal
            </h1>
            <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed">
              The official global platform uniting <strong className="text-zinc-200">Global Chat</strong>,{' '}
              <strong className="text-zinc-200">Affiliate Marketing</strong>,{' '}
              <strong className="text-zinc-200">HorPal AI</strong>, and escrow-protected{' '}
              <strong className="text-zinc-200">HorPal Services</strong>.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-4xl mx-auto">
            {pillars.map((pillar) => {
              const Icon = pillar.icon;

              let pillLabel = 'Tap to Explore & Unlock →';
              let pillClass =
                'bg-white/[0.06] border border-white/15 text-zinc-200 group-hover:bg-white/[0.1] group-hover:border-white/25';

              if (pillar.isFree) {
                if (activeEmail) {
                  pillLabel = '🟢 FREE ENTRY — Tap to Enter Directly';
                  pillClass =
                    'bg-emerald-500/20 border border-emerald-400/60 text-emerald-300 shadow-[0_0_18px_rgba(16,185,129,0.35)]';
                } else {
                  pillLabel = 'Free Google Entry — Tap to Explore';
                  pillClass =
                    'bg-[#E8BD54]/15 border border-[#E8BD54]/45 text-[#F6E3A1]';
                }
              } else if (pillar.unlocked) {
                pillLabel = '🟢 UNLOCKED ON THIS PHONE — Tap to Enter Directly';
                pillClass =
                  'bg-emerald-500/20 border border-emerald-400/60 text-emerald-300 shadow-[0_0_18px_rgba(16,185,129,0.35)]';
              }

              const cardContent = (
                <>
                  <div className="flex items-center justify-center gap-3">
                    <div
                      className={`w-10 h-10 rounded-full border flex items-center justify-center shrink-0 transition-transform duration-300 group-hover:scale-105 ${pillar.medallionClass}`}
                    >
                      <Icon className="w-5 h-5" strokeWidth={1.8} />
                    </div>
                    <h2 className="text-lg sm:text-xl font-extrabold tracking-tight text-white">
                      {pillar.title}
                    </h2>
                  </div>

                  <p className="text-xs sm:text-[13px] text-zinc-400 leading-snug max-w-xs">
                    {pillar.subtitle}
                  </p>

                  <span
                    className={`mt-1 inline-flex items-center justify-center px-3.5 py-1.5 rounded-full text-[11px] font-black tracking-wide leading-tight transition-all ${pillClass}`}
                  >
                    {pillLabel}
                  </span>
                </>
              );

              const cardClass = `group relative w-full min-h-[136px] rounded-2xl bg-[#0A0A0F]/92 hover:bg-[#101018] backdrop-blur-xl border ${pillar.borderClass} px-5 py-5 flex flex-col items-center justify-center text-center gap-2.5 transition-all duration-300 hover:-translate-y-0.5 active:scale-[0.98] cursor-pointer`;

              if (pillar.id === 'p4' && pillar.href) {
                return (
                  <div
                    key={pillar.id}
                    data-testid={`home-pillar-${pillar.id}`}
                    className={`group relative w-full min-h-[136px] rounded-2xl bg-[#0A0A0F]/92 hover:bg-[#101018] backdrop-blur-xl border ${pillar.borderClass} px-5 py-5 flex flex-col items-center justify-center text-center gap-2.5 transition-all duration-300 hover:-translate-y-0.5`}
                  >
                    <Link
                      href={pillar.href}
                      prefetch={true}
                      className="flex flex-col items-center justify-center text-center gap-2.5 w-full"
                    >
                      {cardContent}
                    </Link>
                    <Link
                      href="/services/apply"
                      prefetch={true}
                      className="mt-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-full bg-gradient-to-r from-emerald-500/20 to-amber-500/20 hover:from-emerald-500/35 hover:to-amber-500/35 border border-emerald-400/55 text-emerald-200 text-[11px] font-black tracking-wide transition"
                    >
                      💼 Work With HorPal →
                    </Link>
                  </div>
                );
              }

              if (pillar.href) {
                return (
                  <Link
                    key={pillar.id}
                    href={pillar.href}
                    prefetch={true}
                    data-testid={`home-pillar-${pillar.id}`}
                    className={cardClass}
                  >
                    {cardContent}
                  </Link>
                );
              }
              return (
                <button
                  key={pillar.id}
                  type="button"
                  onClick={pillar.onClick}
                  data-testid={`home-pillar-${pillar.id}`}
                  className={cardClass}
                >
                  {cardContent}
                </button>
              );
            })}
          </div>
        </section>

        {/* 4. COMPACT TRUST STRIP */}
        <section className="py-4 sm:py-5">
          <div className="max-w-4xl mx-auto rounded-2xl border border-white/[0.08] bg-white/[0.02] px-5 py-3.5 flex flex-wrap items-center justify-center gap-x-8 gap-y-2 text-xs text-zinc-300 font-medium">
            <span className="inline-flex items-center gap-2">
              <Globe className="w-3.5 h-3.5 text-emerald-400" strokeWidth={1.6} />
              Verified Worldwide Access
            </span>
            <span className="inline-flex items-center gap-2">
              <Lock className="w-3.5 h-3.5 text-[#F5C451]" strokeWidth={1.6} />
              Encrypted Global Payments
            </span>
            <span className="inline-flex items-center gap-2">
              <ShieldCheck className="w-3.5 h-3.5 text-sky-400" strokeWidth={1.6} />
              Independent 4-Pillar Security
            </span>
          </div>
        </section>

        {/* 5. EXECUTIVE ECOSYSTEM OVERVIEW */}
        <section id="why" className="py-16 sm:py-24 border-t border-white/[0.07]">
          <div className="max-w-2xl mb-12">
            <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-zinc-500 mb-3">
              The HorPal Standard
            </p>
            <h2 className="text-2xl sm:text-4xl font-semibold tracking-tight text-white leading-tight">
              Built for real people, dedicated intelligence, and private-grade trust.
            </h2>
            <p className="text-sm sm:text-base text-zinc-400 mt-4 leading-relaxed">
              Every pillar operates independently on one unified account, delivering ad-free quality, verified participants, and transparent global infrastructure.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              {
                icon: Cpu,
                title: 'Commercial AI Infrastructure',
                desc: 'High-speed reasoning, writing, code architecture, and creative workflows available around the clock.',
              },
              {
                icon: Users,
                title: 'Dedicated Human Operations',
                desc: 'Real verification reviewers, safety moderators, and responsive support specialists operating 24/7.',
              },
              {
                icon: Radio,
                title: 'Global Real-Time Media',
                desc: 'Low-latency live video, encrypted voice and video calls, and instant cloud media delivery worldwide.',
              },
              {
                icon: ShieldCheck,
                title: 'Bot-Free Verified Access',
                desc: 'Strict anti-bot shielding and independent pillar verification keep spam and fake accounts out.',
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="rounded-2xl bg-[#0A0A0F] border border-white/[0.08] p-6 space-y-3"
                >
                  <div className="w-10 h-10 rounded-xl bg-white/[0.04] border border-white/10 flex items-center justify-center text-zinc-200">
                    <Icon className="w-4.5 h-4.5" strokeWidth={1.6} />
                  </div>
                  <h3 className="text-sm font-semibold text-white">{item.title}</h3>
                  <p className="text-[13px] text-zinc-400 leading-relaxed">{item.desc}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* 6. FOUR PILLARS IN BRIEF */}
        <section className="py-12 sm:py-16 border-t border-white/[0.07]">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {promoTextBlocks.map((block) => (
              <div
                key={block.label}
                className="rounded-2xl bg-[#0A0A0F] border border-white/[0.08] hover:border-white/15 p-7 transition"
              >
                <span className="text-[11px] font-medium uppercase tracking-[0.18em] text-[#F5C451]/90">
                  {block.label}
                </span>
                <h3 className="text-lg sm:text-xl font-semibold text-white mt-2.5 tracking-tight">
                  {block.headline}
                </h3>
                <p className="text-sm text-zinc-400 mt-2 leading-relaxed">
                  {block.subtitle}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* 7. FAQ ACCORDION */}
        <section id="faq" className="py-16 sm:py-20 border-t border-white/[0.07] max-w-3xl mx-auto">
          <div className="text-center mb-10">
            <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-zinc-500 mb-2">
              Questions
            </p>
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
              Frequently Asked
            </h2>
          </div>

          <div className="space-y-3">
            {faqs.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div
                  key={item.q}
                  className="rounded-2xl border border-white/[0.08] bg-[#0A0A0F] overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="w-full px-6 py-4 text-left flex items-center justify-between gap-4 cursor-pointer"
                  >
                    <span className="text-sm sm:text-[15px] font-medium text-white">
                      {item.q}
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-zinc-400 shrink-0 transition-transform ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                      strokeWidth={1.6}
                    />
                  </button>
                  {isOpen && (
                    <div className="px-6 pb-5 text-sm text-zinc-400 leading-relaxed">
                      {item.a}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </main>

      <footer className="relative z-10 border-t border-white/[0.08] py-8 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-zinc-500">
          <p>&copy; {new Date().getFullYear()} HorPal. All rights reserved.</p>
          <div className="flex items-center gap-5">
            <Link href="/affiliate" className="hover:text-zinc-300 transition">Affiliate Marketing</Link>
            <Link href="/horpal-ai" className="hover:text-zinc-300 transition">HorPal AI</Link>
            <Link href="/services" className="hover:text-zinc-300 transition">HorPal Services</Link>
            <Link href="/creator-bounty" className="hover:text-zinc-300 transition">Creator Challenge</Link>
          </div>
        </div>
      </footer>

      {/* SWITCH / MANAGE ACCOUNT MODAL */}
      {manageModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Switch or Manage Account"
          className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/80 backdrop-blur-xl"
          onClick={() => setManageModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-3xl border border-emerald-500/30 bg-[#0A0D14]/95 shadow-[0_28px_90px_rgba(0,0,0,0.9)] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-xl bg-emerald-500/15 border border-emerald-400/40 flex items-center justify-center">
                  <Smartphone className="w-4 h-4 text-emerald-300" />
                </span>
                <div>
                  <h3 className="text-sm font-extrabold text-white">Switch / Manage Account</h3>
                  <p className="text-[11px] text-zinc-400">Active session on this device</p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setManageModalOpen(false)}
                className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-zinc-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-5">
              {activeEmail && (
                <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/[0.08] p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-black uppercase tracking-wider text-emerald-300">
                      Signed In Now
                    </span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                      Active
                    </span>
                  </div>
                  <p className="mt-1.5 text-sm font-extrabold text-white truncate">{activeEmail}</p>
                  <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[10px] font-bold">
                    <span className={p1Paid ? 'text-emerald-300' : 'text-zinc-500'}>
                      P1 Chat: {p1Paid ? '🟢 Unlocked' : 'Locked'}
                    </span>
                    <span className={p2Paid ? 'text-emerald-300' : 'text-zinc-500'}>
                      P2 Affiliate: {p2Paid ? '🟢 Unlocked' : 'Locked'}
                    </span>
                    <span className={p3Paid ? 'text-emerald-300' : 'text-zinc-500'}>
                      P3 AI: {p3Paid ? '🟢 Unlocked' : 'Locked'}
                    </span>
                  </div>
                </div>
              )}

              {savedAccounts.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-500">
                    Saved Accounts on This Phone ({savedAccounts.length})
                  </p>
                  <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                    {savedAccounts.map((acc) => {
                      const isCurrent =
                        Boolean(activeEmail) &&
                        acc.email.toLowerCase() === activeEmail!.toLowerCase();
                      return (
                        <div
                          key={acc.email}
                          className={`rounded-xl border px-3 py-2.5 text-xs ${
                            isCurrent
                              ? 'border-emerald-500/35 bg-emerald-500/10 text-white'
                              : 'border-white/10 bg-white/[0.03] text-zinc-300'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold truncate flex items-center gap-1.5">
                              <UserCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                              <span className="truncate">{acc.email}</span>
                            </span>
                            {isCurrent && (
                              <span className="text-[9px] font-black uppercase text-emerald-300 shrink-0">
                                Current
                              </span>
                            )}
                          </div>
                          <div className="mt-1 flex items-center gap-3 text-[10px] text-zinc-400">
                            <span className={acc.pillar1Paid ? 'text-emerald-300 font-bold' : ''}>
                              P1: {acc.pillar1Paid ? '🟢' : '🔒'}
                            </span>
                            <span className={acc.pillar2Paid ? 'text-emerald-300 font-bold' : ''}>
                              P2: {acc.pillar2Paid ? '🟢' : '🔒'}
                            </span>
                            <span className={acc.pillar3Paid ? 'text-emerald-300 font-bold' : ''}>
                              P3: {acc.pillar3Paid ? '🟢' : '🔒'}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {switchError && (
                <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200 font-medium">
                  {switchError}
                </div>
              )}

              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={isSwitchingGoogle}
                  onClick={() => void handleSwitchGoogleAccount()}
                  className="w-full min-h-[46px] px-4 rounded-xl bg-white hover:bg-zinc-100 text-black text-xs font-extrabold flex items-center justify-center gap-2.5 transition cursor-pointer disabled:opacity-60"
                >
                  {isSwitchingGoogle ? (
                    <Loader2 className="w-4 h-4 animate-spin text-black" />
                  ) : (
                    <GoogleLogoSvg className="w-4 h-4 shrink-0" />
                  )}
                  <span>
                    {isSwitchingGoogle ? 'Opening Google...' : 'Switch Google Account'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleSwitchToEmailSignIn()}
                  className="w-full min-h-[44px] px-4 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/15 text-white text-xs font-bold flex items-center justify-center gap-2 transition cursor-pointer"
                >
                  <Mail className="w-4 h-4 text-[#F5C451]" />
                  <span>Sign In with Another Email / Password</span>
                </button>

                <button
                  type="button"
                  disabled={isSigningOut}
                  onClick={() => void handleSignOut()}
                  className="w-full min-h-[44px] px-4 rounded-xl bg-rose-500/12 hover:bg-rose-500/20 border border-rose-500/30 text-rose-300 text-xs font-bold flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-60"
                >
                  {isSigningOut ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <LogOut className="w-4 h-4" />
                  )}
                  <span>{isSigningOut ? 'Signing Out...' : 'Sign Out on This Phone'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      <HorPalSupportWidget context="homepage" />
    </div>
  );
};
