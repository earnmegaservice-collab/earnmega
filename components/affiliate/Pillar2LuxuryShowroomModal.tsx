'use client';

import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Sparkles,
  Crown,
  Trophy,
  Lock,
  Copy,
  ExternalLink,
  ArrowRight,
  Zap,
  ShieldCheck,
  TrendingUp,
  Wallet,
  Link2,
  GraduationCap,
  Award,
  CheckCircle2,
  X,
  Flame,
  Eye,
  DollarSign,
  Share2,
  CalendarClock,
} from 'lucide-react';
const safeTap = (fn: () => void) => ({
  onClick: (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    fn();
  },
});

interface Pillar2LuxuryShowroomModalProps {
  isOpen: boolean;
  onClose: () => void;
  onRegisterNow: (featureName?: string) => void;
}

import { useCurrency } from '../CurrencyProvider';

const LIVE_CONVERSION_EVENTS = [
  { prefix: 'Kwame A. just earned', ghs: 184, suffix: 'commission' },
  { prefix: 'Ama O. unlocked Gold Earner Trophy', ghs: 5200, suffix: 'earned' },
  { prefix: 'Kofi M. earned', ghs: 200, suffix: 'from AI Automation Blueprint' },
  { prefix: 'Abena S. received', ghs: 1420, suffix: 'Friday instant payout' },
  { prefix: 'Emmanuel T. earned', ghs: 160, suffix: 'via referral shortlink' },
  { prefix: 'Nana Y. closed 3 sales in 1 hour (+', ghs: 480, suffix: 'verified)' },
];

import {
  buildAffiliateProductUrl,
  CANONICAL_HORPAL_ORIGIN,
  formatCreatorAttribution,
  formatGhs,
  getCanonicalProductPricing,
} from '@/lib/pricing/pillar2Pricing';

interface LiveShowroomProduct {
  id: string;
  title: string;
  category: string;
  creatorName: string;
  basePriceGhs: number;
  formattedPriceGhs: string;
  commissionPercent: number;
  commissionGhs: number;
  formattedCommissionGhs: string;
  salesCountLabel: string;
  gradient: string;
}

const SHOWROOM_GRADIENTS = [
  'from-emerald-500/25 via-teal-500/15 to-amber-500/20',
  'from-amber-500/25 via-yellow-500/15 to-emerald-500/20',
  'from-emerald-500/25 via-green-500/15 to-teal-500/20',
  'from-amber-500/25 via-orange-500/15 to-emerald-500/20',
  'from-emerald-500/25 via-cyan-500/15 to-amber-500/20',
  'from-teal-500/25 via-emerald-500/15 to-amber-500/20',
];

const MILESTONE_TROPHIES = [
  {
    rank: 'Bronze Rising Star',
    reqGhs: 1000,
    rewardGhs: 0,
    rewardText: 'Verified Creator Badge + Priority Link Boost',
    status: 'UNLOCKED IN PREVIEW',
    color: 'from-amber-700/40 to-amber-500/20 border-amber-500/40 text-amber-300',
  },
  {
    rank: 'Gold Executive Earner',
    reqGhs: 10000,
    rewardGhs: 500,
    rewardText: 'Cash Bonus + VIP Gold Plaque',
    status: 'UNLOCKED IN PREVIEW',
    color: 'from-yellow-500/40 to-amber-400/20 border-yellow-400/50 text-yellow-200',
  },
  {
    rank: 'Diamond Sovereign Partner',
    reqGhs: 50000,
    rewardGhs: 15000,
    rewardText: 'Executive Grant + 85% Tier',
    status: 'TOP 1% TIER',
    color: 'from-emerald-400/40 to-cyan-400/20 border-emerald-400/60 text-emerald-200',
  },
];

export default function Pillar2LuxuryShowroomModal({
  isOpen,
  onClose,
  onRegisterNow,
}: Pillar2LuxuryShowroomModalProps) {
  const { formatFromGhs } = useCurrency();
  const [toastIndex, setToastIndex] = useState(0);
  const [interceptedFeature, setInterceptedFeature] = useState<string | null>(null);
  const [liveProducts, setLiveProducts] = useState<LiveShowroomProduct[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setLoadingProducts(true);
    fetch(`/api/admin/products?activeOnly=true&_t=${Date.now()}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!active || !Array.isArray(json?.products)) return;
        const mapped: LiveShowroomProduct[] = json.products
          .filter((row: any) => row?.is_active !== false)
          .map((row: any, idx: number) => {
            const pricing = getCanonicalProductPricing(row);
            return {
              id: String(row.id),
              title: String(row.title || 'HorPal Digital Program'),
              category: String(row.category || 'Digital Mastery'),
              creatorName: formatCreatorAttribution(row.creator_name),
              basePriceGhs: pricing.basePriceGhs,
              formattedPriceGhs: pricing.formattedPriceGhs,
              commissionPercent: pricing.commissionPercent,
              commissionGhs: pricing.commissionGhs,
              formattedCommissionGhs: pricing.formattedCommissionGhs,
              salesCountLabel: `${Number(row.total_sales || 0)} Verified Sales`,
              gradient: SHOWROOM_GRADIENTS[idx % SHOWROOM_GRADIENTS.length],
            };
          });
        setLiveProducts(mapped);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingProducts(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const interval = setInterval(() => {
      setToastIndex((prev) => (prev + 1) % LIVE_CONVERSION_EVENTS.length);
    }, 3600);
    return () => clearInterval(interval);
  }, [isOpen]);

  if (!isOpen) return null;

  const minCommGhs =
    liveProducts.length > 0 ? Math.min(...liveProducts.map((p) => p.commissionGhs)) : 0;
  const maxCommGhs =
    liveProducts.length > 0 ? Math.max(...liveProducts.map((p) => p.commissionGhs)) : 0;
  const previewUrl = buildAffiliateProductUrl(
    CANONICAL_HORPAL_ORIGIN,
    liveProducts[0]?.id || 'prod_faceless_ai',
    'VIP_EARNER'
  );

  const triggerIntercept = (featureLabel: string) => {
    setInterceptedFeature(featureLabel);
  };

  const confirmGoToPayment = () => {
    const label = interceptedFeature || 'Full Affiliate Hub Access';
    setInterceptedFeature(null);
    onRegisterNow(label);
  };

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-[150] bg-[#030706]/95 backdrop-blur-2xl overflow-y-auto overscroll-contain text-white"
      >
        {/* Ambient Emerald & Gold Luxury Auroras */}
        <div className="fixed inset-0 pointer-events-none overflow-hidden">
          <div className="absolute -top-28 left-1/4 w-[520px] h-[520px] bg-emerald-500/18 rounded-full blur-[150px]" />
          <div className="absolute top-1/3 -right-24 w-[460px] h-[460px] bg-amber-500/18 rounded-full blur-[150px]" />
          <div className="absolute -bottom-32 left-1/3 w-[520px] h-[520px] bg-teal-500/14 rounded-full blur-[150px]" />
        </div>

        {/* Sticky Top Showroom Bar + Live Conversion Ticker */}
        <div className="sticky top-0 z-40 bg-[#050C0A]/90 backdrop-blur-2xl border-b border-emerald-500/30 shadow-[0_10px_40px_rgba(0,0,0,0.8)]">
          <div className="max-w-6xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-gradient-to-r from-amber-500/25 to-emerald-500/25 border border-amber-400/50 text-amber-200 text-[11px] font-black uppercase tracking-widest shadow-[0_0_20px_rgba(245,158,11,0.25)]">
                <Eye size={13} className="text-amber-300" />
                👁️ Luxury Showroom Preview Mode
              </span>
              <span className="hidden md:inline-block text-xs text-zinc-400 font-medium">
                Explore every console & vault below — tap any button to activate your Affiliate License.
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                {...safeTap(() => onRegisterNow('Instant Affiliate Registration'))}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-400 via-amber-300 to-emerald-400 text-black font-black text-xs uppercase tracking-wider shadow-[0_0_25px_rgba(16,185,129,0.45)] hover:brightness-110 transition cursor-pointer touch-manipulation flex items-center gap-1.5"
              >
                <Crown size={14} />
                Register as an Affiliate ({formatFromGhs(90)})
              </button>
              <button
                type="button"
                {...safeTap(onClose)}
                className="min-h-[42px] px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-zinc-200 text-xs font-bold transition cursor-pointer touch-manipulation flex items-center gap-1"
              >
                <X size={15} />
                Exit View
              </button>
            </div>
          </div>

          {/* Animated Live Conversion Toast Strip */}
          <div className="bg-gradient-to-r from-emerald-950/90 via-amber-950/60 to-emerald-950/90 border-t border-emerald-500/25 py-2 px-4">
            <div className="max-w-6xl mx-auto flex items-center justify-between gap-3">
              <AnimatePresence mode="wait">
                <motion.div
                  key={toastIndex}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.25 }}
                  className="flex items-center gap-2 text-xs sm:text-sm font-black text-emerald-200"
                >
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping shrink-0" />
                  <span>
                    {LIVE_CONVERSION_EVENTS[toastIndex].prefix}{' '}
                    {formatFromGhs(LIVE_CONVERSION_EVENTS[toastIndex].ghs)}{' '}
                    {LIVE_CONVERSION_EVENTS[toastIndex].suffix}
                  </span>
                </motion.div>
              </AnimatePresence>
              <span className="text-[10px] font-black uppercase tracking-widest text-amber-300/90 shrink-0 hidden sm:inline">
                LIVE VERIFIED FEED
              </span>
            </div>
          </div>
        </div>

        {/* Main Showroom Container */}
        <div className="relative z-10 max-w-6xl mx-auto px-4 py-6 sm:py-10 space-y-8">
          {/* 1. Simulated Top Earner Executive Console */}
          <div className="relative rounded-3xl p-6 sm:p-8 bg-gradient-to-br from-[#071914]/95 via-[#0B1F1A]/90 to-[#1A1608]/90 border border-emerald-400/40 shadow-[0_25px_90px_rgba(16,185,129,0.22)] overflow-hidden">
            <div className="absolute -right-16 -top-16 w-64 h-64 bg-amber-400/15 rounded-full blur-3xl pointer-events-none" />

            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
              <div>
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-[11px] font-black uppercase tracking-widest mb-3">
                  <Crown size={13} className="text-amber-300" />
                  Top Earner Executive Console • Simulated Preview
                </div>
                <h1 className="text-2xl sm:text-4xl font-black tracking-tight text-white">
                  {formatFromGhs(18450)}{' '}
                  <span className="text-transparent bg-clip-text bg-gradient-to-r from-emerald-300 via-amber-200 to-amber-400">
                    Verified Commission This Month
                  </span>
                </h1>
                <p className="text-xs sm:text-sm text-zinc-300 mt-2 max-w-2xl leading-relaxed">
                  Every sale of HorPal Digital Academy courses pays you an instant{' '}
                  <strong className="text-emerald-300">50% direct commission</strong> straight into your verified
                  balance. Zero inventory, zero coding—just share your custom shortlink.
                </p>
              </div>

              <div className="flex flex-wrap sm:flex-nowrap gap-3">
                <button
                  type="button"
                  {...safeTap(() => triggerIntercept('Instant Payout Withdrawal'))}
                  className="w-full sm:w-auto min-h-[52px] px-5 py-3 rounded-2xl bg-gradient-to-r from-emerald-400 via-teal-300 to-amber-300 text-black font-black text-xs sm:text-sm uppercase tracking-wider shadow-[0_12px_35px_rgba(16,185,129,0.35)] flex items-center justify-center gap-2 cursor-pointer touch-manipulation"
                >
                  <Wallet size={17} />
                  Withdraw {formatFromGhs(18450)}
                </button>
                <button
                  type="button"
                  {...safeTap(() => triggerIntercept('Generate Affiliate Shortlink'))}
                  className="w-full sm:w-auto min-h-[52px] px-5 py-3 rounded-2xl bg-white/10 hover:bg-white/15 border border-amber-400/40 text-amber-200 font-black text-xs sm:text-sm uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer touch-manipulation"
                >
                  <Share2 size={16} />
                  Copy My 50% Referral Link
                </button>
              </div>
            </div>

            {/* Executive Metrics Grid */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 mt-6">
              {[
                {
                  label: 'Verified Commission (This Month)',
                  value: formatFromGhs(18450),
                  sub: '+34.8% vs last month',
                  accent: 'text-emerald-300 border-emerald-500/35 bg-emerald-500/10',
                },
                {
                  label: 'Lifetime Verified Payouts',
                  value: formatFromGhs(64920),
                  sub: 'Instant local bank & mobile money cash-out',
                  accent: 'text-amber-300 border-amber-500/35 bg-amber-500/10',
                },
                {
                  label: 'Closed Course Sales (50% Cut)',
                  value: '112 Verified Sales',
                  sub: `Avg. ${formatFromGhs(164.73)} per sale`,
                  accent: 'text-teal-200 border-teal-500/35 bg-teal-500/10',
                },
                {
                  label: 'Shortlink Conversion Rate',
                  value: '14.6% CVR',
                  sub: '768 High-Intent Clicks',
                  accent: 'text-yellow-200 border-yellow-500/35 bg-yellow-500/10',
                },
              ].map((stat) => (
                <div
                  key={stat.label}
                  {...safeTap(() => triggerIntercept(stat.label))}
                  className={`rounded-2xl p-4 border ${stat.accent} cursor-pointer transition hover:scale-[1.01]`}
                >
                  <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-300">{stat.label}</p>
                  <p className="text-xl sm:text-2xl font-black mt-1">{stat.value}</p>
                  <p className="text-[11px] text-zinc-400 mt-1 font-medium">{stat.sub}</p>
                </div>
              ))}
            </div>
          </div>

          {/* 2. Gold & Diamond Milestone Trophies */}
          <div className="rounded-3xl p-6 sm:p-7 bg-[#08120F]/90 border border-amber-400/30 shadow-2xl">
            <div className="flex items-center justify-between flex-wrap gap-3 mb-5">
              <div>
                <span className="text-[11px] font-black uppercase tracking-widest text-amber-300 flex items-center gap-1.5">
                  <Trophy size={14} /> Executive Hall of Fame
                </span>
                <h2 className="text-xl sm:text-2xl font-black text-white mt-0.5">
                  Gold &amp; Diamond Milestone Trophies
                </h2>
              </div>
              <button
                type="button"
                {...safeTap(() => triggerIntercept('Claim Milestone Trophy Rewards'))}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-amber-500/20 border border-amber-400/50 text-amber-200 text-xs font-black uppercase tracking-wider cursor-pointer touch-manipulation"
              >
                Claim Milestone Rewards →
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {MILESTONE_TROPHIES.map((t) => (
                <div
                  key={t.rank}
                  {...safeTap(() => triggerIntercept(t.rank))}
                  className={`rounded-2xl p-5 bg-gradient-to-br ${t.color} border cursor-pointer transition hover:scale-[1.01] flex flex-col justify-between`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <Award size={26} />
                      <span className="text-[10px] font-black uppercase tracking-widest px-2.5 py-1 rounded-full bg-black/40 border border-white/15">
                        {t.status}
                      </span>
                    </div>
                    <h3 className="text-lg font-black text-white">{t.rank}</h3>
                    <p className="text-xs font-bold opacity-90 mt-1">
                      {formatFromGhs(t.reqGhs, { decimals: 0 })}+ Verified Commissions
                    </p>
                    <p className="text-xs text-zinc-200/90 mt-2 leading-relaxed">
                      {t.rewardGhs > 0 ? `${formatFromGhs(t.rewardGhs, { decimals: 0 })} ` : ''}
                      {t.rewardText}
                    </p>
                  </div>
                  <div className="mt-4 pt-3 border-t border-white/10 flex items-center justify-between text-[11px] font-black uppercase tracking-wider">
                    <span>Tap to View Reward Vault</span>
                    <ArrowRight size={14} />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* 3. The 9 Digital Product Vault Cards */}
          <div className="rounded-3xl p-6 sm:p-7 bg-[#07110E]/95 border border-emerald-500/30 shadow-2xl">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-6">
              <div>
                <span className="text-[11px] font-black uppercase tracking-widest text-emerald-300 flex items-center gap-1.5">
                  <GraduationCap size={15} /> 9 High-Converting Digital Courses • 50% Commission Vault
                </span>
                <h2 className="text-xl sm:text-2xl font-black text-white mt-1">
                  The 9 Digital Product Vault Cards
                </h2>
                <p className="text-xs sm:text-sm text-zinc-400">
                  Tap any course below to promote for an instant 50% commission or open the 10-Module Academy Classroom.
                </p>
              </div>
              <span className="px-3.5 py-1.5 rounded-full bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 text-xs font-black">
                {liveProducts.length > 0
                  ? `Earn ${formatFromGhs(minCommGhs)} – ${formatFromGhs(maxCommGhs)} Per Sale`
                  : '50% Commission On Every Sale'}
              </span>
            </div>

            {loadingProducts && liveProducts.length === 0 ? (
              <div className="p-10 text-center text-sm text-zinc-400">
                Loading live HorPal digital offers...
              </div>
            ) : liveProducts.length === 0 ? (
              <div className="p-10 text-center text-sm text-zinc-400">
                Live digital offers are temporarily unavailable.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {liveProducts.map((product) => (
                  <div
                    key={product.id}
                    {...safeTap(() =>
                      triggerIntercept(
                        `Promote "${product.title}" (Earn ${formatFromGhs(product.commissionGhs)})`
                      )
                    )}
                    className={`rounded-2xl p-5 bg-gradient-to-br ${product.gradient} border border-white/15 hover:border-amber-400/60 transition cursor-pointer flex flex-col justify-between group`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-3">
                        <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full bg-black/50 text-amber-300 border border-amber-400/30">
                          {product.commissionPercent}% Commission
                        </span>
                        <span className="text-[11px] font-bold text-emerald-200">
                          {product.salesCountLabel}
                        </span>
                      </div>

                      <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-300">
                        {product.category}
                      </p>
                      <h3 className="text-base font-black text-white mt-1 group-hover:text-amber-200 transition">
                        {product.title}
                      </h3>
                      <p className="text-[11px] text-zinc-300 mt-1">
                        By {product.creatorName}
                      </p>

                      <div className="mt-4 p-3 rounded-xl bg-black/45 border border-white/10 flex items-center justify-between">
                        <div>
                          <p className="text-[10px] text-zinc-400 uppercase font-bold">Course Price</p>
                          <p className="text-sm font-black text-white">{formatFromGhs(product.basePriceGhs)}</p>
                        </div>
                        <div className="text-right">
                          <p className="text-[10px] text-emerald-300 uppercase font-black">
                            Your {product.commissionPercent}% Cut
                          </p>
                          <p className="text-base font-black text-emerald-300">
                            +{formatFromGhs(product.commissionGhs)}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        {...safeTap(() => triggerIntercept(`Copy Link for ${product.title}`))}
                        className="min-h-[40px] px-3 py-2 rounded-xl bg-emerald-400 text-black font-black text-[11px] uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer touch-manipulation"
                      >
                        <Copy size={13} />
                        Copy {product.commissionPercent}% Link
                      </button>
                      <button
                        type="button"
                        {...safeTap(() => triggerIntercept(`Open ${product.title} Classroom`))}
                        className="min-h-[40px] px-3 py-2 rounded-xl bg-white/10 border border-white/20 text-white font-bold text-[11px] uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer touch-manipulation"
                      >
                        <ExternalLink size={13} />
                        View Modules
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 4. Link Shortener Studio & 5. Friday Instant Paystack Payout Previews */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Link Shortener Studio Preview */}
            <div
              {...safeTap(() => triggerIntercept('Link Shortener & Viral Cloaker Studio'))}
              className="rounded-3xl p-6 bg-gradient-to-br from-[#071813] to-[#0D1614] border border-emerald-400/35 shadow-xl cursor-pointer"
            >
              <div className="flex items-center justify-between mb-4">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-[11px] font-black uppercase tracking-widest">
                  <Link2 size={13} /> Link Shortener Studio
                </span>
                <span className="text-xs font-bold text-amber-300">Sub-ID Tracking Active</span>
              </div>

              <h3 className="text-lg sm:text-xl font-black text-white">
                1-Click Branded Shortlinks for WhatsApp, TikTok & Instagram
              </h3>
              <p className="text-xs text-zinc-400 mt-1">
                Automatically embeds your Affiliate ID and tracks clicks, conversions, and payouts in real time.
              </p>

              <div className="mt-4 p-3.5 rounded-2xl bg-black/60 border border-emerald-500/30 flex items-center justify-between gap-2">
                <code className="text-xs sm:text-sm text-emerald-300 font-mono truncate">
                  {previewUrl}
                </code>
                <span className="px-3 py-1.5 rounded-lg bg-emerald-400 text-black font-black text-xs shrink-0">
                  Copy Shortlink
                </span>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-2.5 text-center">
                <div className="p-2.5 rounded-xl bg-white/5 border border-white/10">
                  <p className="text-[10px] text-zinc-400 font-bold uppercase">WhatsApp Ready</p>
                  <p className="text-xs font-black text-emerald-300 mt-0.5">Rich Preview</p>
                </div>
                <div className="p-2.5 rounded-xl bg-white/5 border border-white/10">
                  <p className="text-[10px] text-zinc-400 font-bold uppercase">Cookie Window</p>
                  <p className="text-xs font-black text-amber-300 mt-0.5">90-Day Attribution</p>
                </div>
                <div className="p-2.5 rounded-xl bg-white/5 border border-white/10">
                  <p className="text-[10px] text-zinc-400 font-bold uppercase">Commission Split</p>
                  <p className="text-xs font-black text-emerald-300 mt-0.5">50% Instant</p>
                </div>
              </div>
            </div>

            {/* Friday Instant Paystack Payout Preview */}
            <div
              {...safeTap(() => triggerIntercept('Friday Instant Paystack Payout Console'))}
              className="rounded-3xl p-6 bg-gradient-to-br from-[#191407] to-[#0B1712] border border-amber-400/40 shadow-xl cursor-pointer"
            >
              <div className="flex items-center justify-between mb-4">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-300 text-[11px] font-black uppercase tracking-widest">
                  <CalendarClock size={13} /> Friday Instant Paystack Payouts
                </span>
                <span className="text-xs font-bold text-emerald-300">MTN MoMo • Telecel • Bank</span>
              </div>

              <h3 className="text-lg sm:text-xl font-black text-white">
                Automated Friday Settlement to Mobile Money & Local Banks
              </h3>
              <p className="text-xs text-zinc-400 mt-1">
                Withdraw your verified commission balance every Friday with zero hidden delays.
              </p>

              <div className="mt-4 space-y-2">
                {[
                  { date: 'Last Friday • Settlement', amountGhs: 4820, method: 'Mobile Money • PAID' },
                  { date: 'Previous Friday • Settlement', amountGhs: 6150, method: 'Bank Transfer • PAID' },
                ].map((payout) => (
                  <div
                    key={payout.date}
                    className="p-3 rounded-xl bg-black/55 border border-white/10 flex items-center justify-between"
                  >
                    <div>
                      <p className="text-xs font-bold text-white">{payout.date}</p>
                      <p className="text-[11px] text-emerald-400 font-semibold">{payout.method}</p>
                    </div>
                    <span className="text-sm font-black text-amber-300">{formatFromGhs(payout.amountGhs)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Bottom High-Converting CTA Banner */}
          <div className="rounded-3xl p-6 sm:p-8 bg-gradient-to-r from-emerald-500/25 via-amber-500/20 to-emerald-500/25 border border-amber-400/50 text-center space-y-4">
            <h3 className="text-xl sm:text-3xl font-black text-white">
              Ready to Unlock Your Own 50% Commission Console?
            </h3>
            <p className="text-xs sm:text-sm text-zinc-300 max-w-xl mx-auto">
              Activate your official 1-Year HorPal Pillar 2 Affiliate License for just{' '}
              <strong className="text-amber-300">{formatFromGhs(90)}</strong> and start earning verified commissions today.
            </p>
            <button
              type="button"
              {...safeTap(() => onRegisterNow('Bottom Showroom CTA'))}
              className="min-h-[54px] px-8 py-4 rounded-2xl bg-gradient-to-r from-emerald-400 via-amber-300 to-emerald-400 text-black font-black text-sm uppercase tracking-wider shadow-[0_14px_40px_rgba(16,185,129,0.45)] hover:brightness-110 transition cursor-pointer touch-manipulation inline-flex items-center gap-2"
            >
              Register as an Affiliate ({formatFromGhs(90)}) to Unlock Full Access
              <ArrowRight size={18} />
            </button>
          </div>
        </div>

        {/* Strict Intercept Overlay whenever any button/card inside View Mode is tapped */}
        <AnimatePresence>
          {interceptedFeature && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-[200] bg-black/85 backdrop-blur-xl flex items-center justify-center p-4"
            >
              <motion.div
                initial={{ scale: 0.92, opacity: 0, y: 12 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                exit={{ scale: 0.92, opacity: 0, y: 12 }}
                className="w-full max-w-md rounded-3xl bg-gradient-to-b from-[#091A14] to-[#070B0E] border-2 border-amber-400/60 p-6 sm:p-7 shadow-[0_25px_90px_rgba(245,158,11,0.35)] text-center space-y-4"
              >
                <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-amber-400 to-emerald-400 text-black flex items-center justify-center mx-auto shadow-lg">
                  <Lock size={26} />
                </div>

                <span className="inline-block px-3 py-1 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-300 text-[10px] font-black uppercase tracking-widest">
                  Showroom Preview Intercepted • {interceptedFeature}
                </span>

                <h3 className="text-xl sm:text-2xl font-black text-white leading-tight">
                  Register as an Affiliate ({formatFromGhs(90)}) to Unlock Full Access
                </h3>

                <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed">
                  You are currently viewing the <strong className="text-emerald-300">Pillar 2 Luxury Showroom</strong>.
                  Activate your 1-Year Official Affiliate License ({formatFromGhs(90)}) to unlock live referral links, all 9
                  Digital Academy courses, and Friday instant payouts!
                </p>

                <div className="space-y-2.5 pt-2">
                  <button
                    type="button"
                    {...safeTap(confirmGoToPayment)}
                    className="w-full min-h-[52px] py-3.5 px-5 rounded-2xl bg-gradient-to-r from-emerald-400 via-amber-300 to-emerald-400 text-black font-black text-xs sm:text-sm uppercase tracking-wider shadow-[0_12px_35px_rgba(16,185,129,0.4)] hover:brightness-110 transition cursor-pointer touch-manipulation flex items-center justify-center gap-2"
                  >
                    Unlock Full Access ({formatFromGhs(90)})
                    <ArrowRight size={16} />
                  </button>

                  <button
                    type="button"
                    {...safeTap(() => setInterceptedFeature(null))}
                    className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-400 hover:text-white text-xs font-bold transition cursor-pointer touch-manipulation"
                  >
                    Continue Browsing Showroom Preview
                  </button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </AnimatePresence>
  );
}
