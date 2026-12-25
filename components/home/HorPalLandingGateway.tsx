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
} from 'lucide-react';
import { signOutToSwitchAccount } from '../auth/PillarAuditBanner';
import { GlobalCurrencySwitcher } from '../GlobalCurrencySwitcher';
import { useCurrency } from '../CurrencyProvider';
import { EdgeLitVideoShowcase, EdgeLitMediaSlide } from '../EdgeLitVideoShowcase';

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
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const menuRef = useRef<HTMLDivElement>(null);

  const p1Paid = Boolean(pillar1Unlocked);
  const p2Paid = Boolean(pillar2Unlocked);
  const p3Paid = Boolean(pillar3Unlocked);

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

  const handlePillar2 = () => {
    setAccountMenuOpen(false);
    if (onEnterPillar2) onEnterPillar2();
    else window.location.href = '/affiliate';
  };

  const handlePillar3 = () => {
    setAccountMenuOpen(false);
    if (onEnterPillar3) onEnterPillar3();
    else window.location.href = '/horpal-ai';
  };

  const handleSignOut = async () => {
    setAccountMenuOpen(false);
    if (onSwitchAccount) await onSwitchAccount();
    else await signOutToSwitchAccount();
  };

  const avatarInitial = activeEmail ? activeEmail.trim().charAt(0).toUpperCase() : 'H';

  const pillars = [
    {
      id: 'p1',
      title: 'Global Chat',
      subtitle: 'Global messaging, live video & verified connections',
      icon: MessageSquare,
      unlocked: p1Paid,
      accentRing: 'group-hover:border-[#F5C451]/45 group-hover:text-[#F5C451]',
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
      accentRing: 'group-hover:border-emerald-400/45 group-hover:text-emerald-300',
      onClick: handlePillar2,
    },
    {
      id: 'p3',
      title: 'HorPal AI',
      subtitle: 'Next-gen creative & reasoning AI studio',
      icon: Sparkles,
      unlocked: p3Paid,
      accentRing: 'group-hover:border-[#00E5FF]/45 group-hover:text-[#00E5FF]',
      onClick: handlePillar3,
    },
    {
      id: 'p4',
      title: 'HorPal Services',
      subtitle: 'Verified global digital & local on-demand pros',
      icon: Briefcase,
      unlocked: false,
      href: '/services',
      accentRing: 'group-hover:border-[#F5C451]/45 group-hover:text-[#F5C451]',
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
                      <button
                        type="button"
                        onClick={handlePillar2}
                        className="w-full px-3 py-2.5 rounded-xl hover:bg-white/[0.06] text-left text-xs font-medium text-zinc-200 flex items-center justify-between cursor-pointer"
                      >
                        <span className="flex items-center gap-2.5">
                          <TrendingUp className="w-3.5 h-3.5 text-zinc-400" strokeWidth={1.6} />
                          Affiliate Marketing
                        </span>
                        {p2Paid && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />}
                      </button>
                      <button
                        type="button"
                        onClick={handlePillar3}
                        className="w-full px-3 py-2.5 rounded-xl hover:bg-white/[0.06] text-left text-xs font-medium text-zinc-200 flex items-center justify-between cursor-pointer"
                      >
                        <span className="flex items-center gap-2.5">
                          <Sparkles className="w-3.5 h-3.5 text-zinc-400" strokeWidth={1.6} />
                          HorPal AI
                        </span>
                        {p3Paid && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />}
                      </button>
                      <Link
                        href="/services"
                        onClick={() => setAccountMenuOpen(false)}
                        className="w-full px-3 py-2.5 rounded-xl hover:bg-white/[0.06] text-left text-xs font-medium text-zinc-200 flex items-center justify-between"
                      >
                        <span className="flex items-center gap-2.5">
                          <Briefcase className="w-3.5 h-3.5 text-zinc-400" strokeWidth={1.6} />
                          HorPal Services
                        </span>
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                      </Link>
                    </div>
                    <div className="p-1.5 border-t border-white/[0.08]">
                      <button
                        type="button"
                        onClick={() => void handleSignOut()}
                        className="w-full px-3 py-2 rounded-xl hover:bg-rose-500/10 text-left text-xs font-medium text-rose-300 flex items-center gap-2.5 cursor-pointer"
                      >
                        <LogOut className="w-3.5 h-3.5" strokeWidth={1.6} />
                        Sign Out / Switch Account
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
        {/* 2. EDGE-LIT LUXURY VIDEO SHOWCASE */}
        <section className="pt-5 sm:pt-7 pb-6">
          <EdgeLitVideoShowcase
            slides={promoSlides}
            heightClassName="h-[44vh] sm:h-[52vh] max-h-[560px]"
            muteStorageKey="horpal_hero_muted"
            ariaLabel="HorPal Platform Showcase"
          />
        </section>

        {/* 3. FOUR FLAGSHIP PILLAR CARDS (CLEAN, EXECUTIVE, ZERO LOCKED PRICE PILLS) */}
        <section id="pillars" className="py-4 sm:py-6 scroll-mt-24">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
            {pillars.map((pillar) => {
              const Icon = pillar.icon;
              const cardContent = (
                <>
                  <div className="flex items-start justify-between gap-3">
                    <div
                      className={`w-11 h-11 rounded-2xl bg-white/[0.04] border border-white/10 flex items-center justify-center text-zinc-200 transition-colors duration-300 ${pillar.accentRing}`}
                    >
                      <Icon className="w-5 h-5" strokeWidth={1.6} />
                    </div>
                    <div className="flex items-center gap-2 pt-1">
                      {pillar.unlocked && (
                        <span className="inline-flex items-center gap-1.5 text-[10px] font-medium tracking-wider uppercase text-emerald-300">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                          Active
                        </span>
                      )}
                      <ArrowRight
                        className="w-4 h-4 text-zinc-500 group-hover:text-white group-hover:translate-x-0.5 transition-all"
                        strokeWidth={1.6}
                      />
                    </div>
                  </div>
                  <div className="mt-5">
                    <h2 className="text-[15px] sm:text-base font-semibold tracking-tight text-white">
                      {pillar.title}
                    </h2>
                    <p className="text-[13px] text-zinc-400 leading-snug mt-1">
                      {pillar.subtitle}
                    </p>
                  </div>
                </>
              );

              const cardClass =
                'group relative w-full text-left rounded-2xl bg-[#0B0B10]/90 hover:bg-[#101017] backdrop-blur-xl border border-white/10 hover:border-white/25 p-5 sm:p-6 flex flex-col justify-between transition-all duration-300 hover:-translate-y-0.5 shadow-[0_12px_40px_rgba(0,0,0,0.45)] cursor-pointer';

              if (pillar.href) {
                return (
                  <Link key={pillar.id} href={pillar.href} className={cardClass}>
                    {cardContent}
                  </Link>
                );
              }
              return (
                <button key={pillar.id} type="button" onClick={pillar.onClick} className={cardClass}>
                  {cardContent}
                </button>
              );
            })}
          </div>
        </section>

        {/* 4. COMPACT TRUST & CREATOR CHALLENGE STRIP */}
        <section className="py-4 sm:py-5">
          <div className="rounded-2xl border border-white/[0.08] bg-white/[0.02] px-5 py-4 flex flex-col md:flex-row items-center justify-between gap-4 text-xs">
            <div className="flex flex-wrap items-center justify-center md:justify-start gap-x-6 gap-y-2 text-zinc-300 font-medium">
              <span className="inline-flex items-center gap-2">
                <Globe className="w-3.5 h-3.5 text-zinc-400" strokeWidth={1.6} />
                Verified Worldwide Access
              </span>
              <span className="inline-flex items-center gap-2">
                <Lock className="w-3.5 h-3.5 text-zinc-400" strokeWidth={1.6} />
                Encrypted Global Payments
              </span>
            </div>
            <Link
              href="/creator-bounty"
              className="group inline-flex items-center gap-2 text-zinc-200 hover:text-white font-medium transition"
            >
              <Trophy className="w-3.5 h-3.5 text-[#F5C451]" strokeWidth={1.7} />
              <span>
                Creator Challenge: Win{' '}
                <strong className="text-white font-semibold">
                  {formatFromGhs(20000, { decimals: 0 })}
                </strong>{' '}
                at 1M views
              </span>
              <ArrowRight className="w-3.5 h-3.5 text-zinc-400 group-hover:translate-x-0.5 transition-transform" strokeWidth={1.7} />
            </Link>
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
    </div>
  );
};
