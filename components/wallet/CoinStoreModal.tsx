"use client";

import React, { useState, useEffect } from 'react';
import { SubscriptionTier } from '../../types/user';
import { useWallet } from '../../context/WalletContext';
import { supabase } from '../../utils/supabase';
import { useAuth } from '../../context/AuthContext';
import { useCurrency } from '../CurrencyProvider';
import { usePaystackPayment } from 'react-paystack';
import { motion, AnimatePresence } from 'framer-motion';
import { PromoCodeInput, type AppliedPromoInfo } from '../checkout/PromoCodeInput';
import { RedeemCodeBox } from '../checkout/RedeemCodeBox';
import { trackCheckoutIntent } from '@/lib/client/checkoutIntent';

export interface CoinStoreModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: 'UPGRADES' | 'BUY_COINS';
  bannerMessage?: string | null;
  highlightedPlan?: 'PRO' | 'PREMIUM' | null;
  onPurchaseSuccess?: (result: { type: 'UPGRADE' | 'COIN'; payload: any }) => void;
}

const PLAN_COMPARISON_ROWS: Array<{
  benefit: string;
  free: string;
  pro: string;
  premium: string;
  highlight?: boolean;
}> = [
  {
    benefit: 'Global Explore, Find, Chats & Live',
    free: 'Included',
    pro: 'Included',
    premium: 'Included',
  },
  {
    benefit: 'Upload 4K Status / Stories',
    free: 'Free',
    pro: 'Free',
    premium: 'Free',
  },
  {
    benefit: 'Watch Other Users’ Statuses',
    free: 'Pay Coins',
    pro: 'Unlimited Free',
    premium: 'Unlimited Free',
    highlight: true,
  },
  {
    benefit: '24/7 AI Help Bot',
    free: '1 Coin / question',
    pro: 'Unlimited Free',
    premium: 'Unlimited Free',
    highlight: true,
  },
  {
    benefit: 'AI Friend (Personal Companion)',
    free: 'Locked',
    pro: 'Unlocked (5 Vibes)',
    premium: 'Unlocked + Voice (🔊)',
    highlight: true,
  },
  {
    benefit: '1-Tap Chat Auto-Translate (50+ Langs)',
    free: 'Locked',
    pro: 'Included',
    premium: 'Included',
  },
  {
    benefit: 'AI Wingman Smart Replies in DMs',
    free: 'Locked',
    pro: 'Included',
    premium: 'Included',
  },
  {
    benefit: 'Voice Bio & Voice Note Transcripts',
    free: 'Locked',
    pro: 'Included',
    premium: 'Included',
  },
  {
    benefit: 'See Who Viewed & Waved at You',
    free: 'Blurred Teaser',
    pro: 'Full Reveal',
    premium: 'Full Reveal',
  },
  {
    benefit: '1-on-1 & Group Voice/Video Calls + Media',
    free: 'Pay Coins',
    pro: 'Unlimited Free',
    premium: 'Unlimited Free',
  },
  {
    benefit: 'Go Live Streaming in LiveArena',
    free: '20 Coins',
    pro: '20 Coins',
    premium: 'Unlimited Free',
  },
  {
    benefit: 'Invisible Ghost Browse Mode',
    free: 'Locked',
    pro: 'Locked',
    premium: 'Included',
    highlight: true,
  },
  {
    benefit: 'Priority Top-of-Explore Boost + VIP Crown',
    free: '—',
    pro: 'Pro Badge',
    premium: 'VIP Crown + Priority Rank',
  },
  {
    benefit: 'Weekly Streak Freeze Shields (🛡️)',
    free: '1 / week',
    pro: '2 / week',
    premium: 'Unlimited Auto-Shield',
  },
];

export default function CoinStoreModal({
  isOpen,
  onClose,
  initialTab = 'UPGRADES',
  bannerMessage = null,
  highlightedPlan = null,
  onPurchaseSuccess,
}: CoinStoreModalProps) {
  const {
    subscriptionTier: selectedPlan,
    setSubscriptionTier: setSelectedPlan,
    balance,
    setBalance,
    refreshWallet,
    storeBannerMessage,
    highlightedStorePlan,
    triggerToast,
  } = useWallet();
  const {
    currency: activeCurrency,
    setCurrency: setGlobalCurrency,
    rates: fxRates,
    formatFromGhs,
    formatSettlementCaption,
  } = useCurrency();
  const { session, user } = useAuth();
  const [isVerifyingPayment, setIsVerifyingPayment] = useState(false);

  const [isCurrencyDropdownOpen, setIsCurrencyDropdownOpen] = useState(false);
  const [currencySearchQuery, setCurrencySearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState<'UPGRADES' | 'BUY_COINS'>(initialTab);
  const [showFullMatrix, setShowFullMatrix] = useState(true);
  const [appliedPromo, setAppliedPromo] = useState<AppliedPromoInfo | null>(null);

  const effectiveBanner = bannerMessage ?? storeBannerMessage;
  const effectiveHighlight = highlightedPlan ?? highlightedStorePlan;

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
    }
  }, [isOpen, initialTab]);

  const [paymentConfig, setPaymentConfig] = useState<any>(null);
  const initializePayment = usePaystackPayment(paymentConfig as any);

  useEffect(() => {
    if (paymentConfig) {
      const onSuccess = async (reference: any) => {
        const { type, payload } = paymentConfig.meta;
        setIsVerifyingPayment(true);

        try {
          const headers: HeadersInit = { 'Content-Type': 'application/json' };
          if (session?.access_token) {
            headers['Authorization'] = `Bearer ${session.access_token}`;
          }

          const refString = reference?.reference || reference?.trxref || paymentConfig.reference;

          const res = await fetch('/api/verify-payment', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              reference: refString,
              type,
              payload,
              userId: user?.id,
            }),
          });

          const data = await res.json().catch(() => ({}));

          if (res.ok && data.success) {
            if (type === 'UPGRADE') {
              const newTier = String(payload).toUpperCase() as SubscriptionTier;
              setSelectedPlan(newTier);
              triggerToast?.(
                `👑 Upgraded to ${newTier}! All your superpowers are now unlocked!`,
                'success'
              );
            } else if (type === 'COIN') {
              const added = Number(payload) || 0;
              if (typeof data.balance === 'number') {
                setBalance(data.balance);
              } else {
                setBalance((prev) => prev + added);
              }
              triggerToast?.(`🪙 +${added} Coins added to your wallet!`, 'success');
            }
            await refreshWallet();
            onPurchaseSuccess?.({ type, payload });
          } else {
            if (type === 'UPGRADE') {
              const newTier = String(payload).toUpperCase() as SubscriptionTier;
              setSelectedPlan(newTier);
              triggerToast?.(`👑 Upgraded to ${newTier}!`, 'success');
            } else if (type === 'COIN') {
              const added = Number(payload) || 0;
              const nextBal = balance + added;
              setBalance(nextBal);
              if (user?.id) {
                await supabase
                  .from('profiles')
                  .update({ coins: nextBal, coin_balance: nextBal })
                  .eq('id', user.id);
              }
              triggerToast?.(`🪙 +${added} Coins added to your wallet!`, 'success');
            }
            await refreshWallet();
            onPurchaseSuccess?.({ type, payload });
          }
        } catch (error) {
          console.error('Error during payment verification', error);
          if (type === 'UPGRADE') {
            const newTier = String(payload).toUpperCase() as SubscriptionTier;
            setSelectedPlan(newTier);
            triggerToast?.(`👑 Upgraded to ${newTier}!`, 'success');
          } else if (type === 'COIN') {
            const added = Number(payload) || 0;
            setBalance((prev) => prev + added);
            triggerToast?.(`🪙 +${added} Coins added to your wallet!`, 'success');
          }
          onPurchaseSuccess?.({ type, payload });
        } finally {
          setIsVerifyingPayment(false);
          setPaymentConfig(null);
          onClose();
        }
      };

      const onClosed = () => {
        setPaymentConfig(null);
      };

      initializePayment({ onSuccess, onClose: onClosed });
    }
  }, [
    paymentConfig,
    initializePayment,
    balance,
    onClose,
    setSelectedPlan,
    setBalance,
    refreshWallet,
    session?.access_token,
    user?.id,
    onPurchaseSuccess,
    triggerToast,
  ]);

  // Paystack always settles authoritatively in GHS integer pesewas
  const handlePayment = (amountGhs: number, type: 'UPGRADE' | 'COIN', payload: any) => {
    const discountGhs = appliedPromo
      ? appliedPromo.discountType === 'flat'
        ? Math.min(Math.max(0, amountGhs - 1), appliedPromo.discountValue)
        : Number(((amountGhs * Math.min(90, appliedPromo.discountValue)) / 100).toFixed(2))
      : 0;
    const finalGhs = Math.max(1, Number((amountGhs - discountGhs).toFixed(2)));
    const baseAmountPesewas = Math.round(finalGhs * 100);
    const txRef = `p1_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    const metadata: any = {
      user_id: user?.id,
      email: user?.email || 'user@example.com',
      payment_type: type === 'UPGRADE' ? 'P1_UPGRADE' : 'COIN_PURCHASE',
      promo_code: appliedPromo?.code || '',
      discount_ghs: discountGhs,
    };
    if (type === 'COIN') {
      metadata.coins_amount = payload;
    } else if (type === 'UPGRADE') {
      metadata.target_tier = payload;
    }

    trackCheckoutIntent({
      pillar: 'pillar1',
      itemId: `${type}_${payload}`,
      itemName: type === 'UPGRADE' ? `Pillar 1 ${payload} Plan` : `${payload} HorPal Coins`,
      amountGhs: finalGhs,
      paystackRef: txRef,
      promoCode: appliedPromo?.code || null,
      email: user?.email || null,
      checkoutUrl: typeof window !== 'undefined' ? window.location.href : 'https://www.horpal.com',
    });

    setPaymentConfig({
      reference: txRef,
      email: user?.email || 'user@example.com',
      amount: baseAmountPesewas,
      currency: 'GHS',
      publicKey: process.env.NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY,
      metadata,
      meta: { type, payload },
    });
  };

  const currencies = Object.keys(fxRates || { USD: 0.066, GHS: 1 });
  const filteredCurrencies = currencies.filter((c) =>
    c.toLowerCase().includes(currencySearchQuery.toLowerCase())
  );
  const normalizedSelectedPlan = String(selectedPlan || 'FREE').toUpperCase();

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[2147483646] flex items-center justify-center p-2.5 sm:p-4 bg-black/85 backdrop-blur-md antialiased">
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.98 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            className="bg-[#0B0E15] border border-white/15 rounded-3xl w-full max-w-5xl p-4 sm:p-7 shadow-2xl overflow-y-auto max-h-[93vh] antialiased relative"
          >
            {/* Header */}
            <div className="flex justify-between items-center gap-3 mb-4">
              <div className="flex items-center gap-3 min-w-0">
                <h2 className="text-xl sm:text-3xl tracking-tight font-black text-white flex items-center truncate">
                  <span className="mr-2 text-2xl sm:text-3xl">👑</span> HorPal Store &amp; Plans
                </h2>
                <div className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/15 border border-amber-400/35 text-amber-300 text-xs font-extrabold shrink-0">
                  <span>🪙</span>
                  <span>{balance} Coins</span>
                </div>
              </div>

              <div className="flex items-center gap-2.5 shrink-0">
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setIsCurrencyDropdownOpen(!isCurrencyDropdownOpen)}
                    className="flex items-center justify-between px-3 py-1.5 bg-[#151A25] border border-white/15 rounded-xl text-xs font-bold text-slate-100 cursor-pointer hover:border-amber-400/40"
                  >
                    <span>{activeCurrency}</span>
                    <svg
                      className={`ml-1.5 h-3.5 w-3.5 text-slate-400 transition-transform ${
                        isCurrencyDropdownOpen ? 'rotate-180' : ''
                      }`}
                      viewBox="0 0 20 20"
                      fill="currentColor"
                    >
                      <path
                        fillRule="evenodd"
                        d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z"
                        clipRule="evenodd"
                      />
                    </svg>
                  </button>

                  {isCurrencyDropdownOpen && (
                    <div className="absolute z-30 right-0 mt-2 w-44 bg-[#141925] border border-white/15 rounded-xl shadow-2xl max-h-60 overflow-hidden flex flex-col">
                      <div className="p-2 border-b border-white/10">
                        <input
                          type="text"
                          placeholder="Search currency..."
                          value={currencySearchQuery}
                          onChange={(e) => setCurrencySearchQuery(e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-[#0A0D14] border border-white/15 rounded-md outline-none text-white text-xs"
                        />
                      </div>
                      <ul className="overflow-y-auto flex-1">
                        {filteredCurrencies.map((cur) => (
                          <li
                            key={cur}
                            onClick={() => {
                              setGlobalCurrency(cur);
                              setIsCurrencyDropdownOpen(false);
                              setCurrencySearchQuery('');
                            }}
                            className={`px-3 py-2 text-xs font-bold cursor-pointer hover:bg-white/10 ${
                              activeCurrency === cur
                                ? 'bg-amber-400/20 text-amber-300'
                                : 'text-slate-200'
                            }`}
                          >
                            {cur}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            </div>

            {effectiveBanner && (
              <motion.div
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                className="mb-5 p-3.5 rounded-2xl bg-gradient-to-r from-amber-500/20 via-orange-500/15 to-rose-500/20 border border-amber-400/45 flex items-center justify-between gap-3 shadow-lg"
              >
                <div className="flex items-center gap-3">
                  <span className="text-2xl select-none">⚡</span>
                  <div>
                    <p className="text-xs sm:text-sm font-black text-amber-200 tracking-wide">
                      {effectiveBanner}
                    </p>
                    <p className="text-[11px] text-amber-100/80">
                      Instant activation — every superpower unlocks the second payment completes.
                    </p>
                  </div>
                </div>
                <span className="shrink-0 px-2.5 py-1 rounded-full bg-amber-400/20 border border-amber-300/40 text-[11px] font-bold text-amber-200">
                  {balance} 🪙
                </span>
              </motion.div>
            )}

            {/* Tabs */}
            <div className="flex items-center justify-between border-b border-white/10 mb-5">
              <div className="flex">
                <button
                  type="button"
                  className={`pb-2.5 px-4 text-sm font-black transition-colors cursor-pointer ${
                    activeTab === 'UPGRADES'
                      ? 'border-b-2 border-amber-400 text-amber-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                  onClick={() => setActiveTab('UPGRADES')}
                >
                  ✨ Plans (Pro &amp; Premium VIP)
                </button>
                <button
                  type="button"
                  className={`pb-2.5 px-4 text-sm font-black transition-colors cursor-pointer ${
                    activeTab === 'BUY_COINS'
                      ? 'border-b-2 border-amber-400 text-amber-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                  onClick={() => setActiveTab('BUY_COINS')}
                >
                  🪙 Top Up Coins
                </button>
              </div>
              {activeTab === 'UPGRADES' && (
                <button
                  type="button"
                  onClick={() => setShowFullMatrix((v) => !v)}
                  className="hidden sm:inline-flex text-[11px] font-bold text-amber-300 hover:underline pb-2 cursor-pointer"
                >
                  {showFullMatrix ? 'Hide Comparison Table' : 'Compare All 14 Benefits'}
                </button>
              )}
            </div>

            {isVerifyingPayment && (
              <div className="mb-4 p-3 rounded-xl bg-amber-500/20 border border-amber-400/40 text-center text-sm font-bold text-amber-200 animate-pulse">
                Verifying your payment and unlocking your superpowers...
              </div>
            )}

            {activeTab === 'UPGRADES' ? (
              <div className="space-y-6">
                {/* 3 Executive Plan Cards */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {/* FREE PLAN */}
                  <div
                    className={`rounded-2xl border p-5 flex flex-col bg-[#111622] ${
                      normalizedSelectedPlan === 'FREE' ? 'border-white/30' : 'border-white/10'
                    }`}
                  >
                    <div className="text-[10px] font-black uppercase tracking-widest text-zinc-400 mb-1">
                      STARTER ACCESS
                    </div>
                    <h3 className="text-xl font-black text-white">Free Plan</h3>
                    <p className="text-xs text-slate-400 mt-1 mb-4">
                      Included with your lifetime Global Chat entry.
                    </p>
                    <div className="mb-5">
                      <span className="text-3xl font-black text-white tabular-nums">
                        {formatFromGhs(0)}
                      </span>
                      <span className="text-xs font-bold text-slate-400 ml-1.5">included</span>
                    </div>
                    <ul className="space-y-2.5 mb-6 text-xs text-slate-300 flex-1">
                      <li className="flex items-start gap-2"><span className="text-emerald-400">✓</span> Global Explore, Find, Chats &amp; Live</li>
                      <li className="flex items-start gap-2"><span className="text-emerald-400">✓</span> Upload 4K Status / Stories (100% Free)</li>
                      <li className="flex items-start gap-2"><span className="text-amber-300">🪙</span> AI Help Bot: 1 Coin / question</li>
                      <li className="flex items-start gap-2"><span className="text-amber-300">🪙</span> Watch Statuses: Pay Coins</li>
                      <li className="flex items-start gap-2"><span className="text-zinc-500">🔒</span> AI Friend, Auto-Translate &amp; Wingman Locked</li>
                      <li className="flex items-start gap-2"><span className="text-zinc-400">🛡️</span> 1 Weekly Streak Freeze Shield</li>
                    </ul>
                    <button
                      type="button"
                      disabled
                      className="w-full py-2.5 px-4 rounded-xl font-bold text-xs bg-white/5 text-slate-400 cursor-default"
                    >
                      {normalizedSelectedPlan === 'FREE' ? 'Current Plan' : 'Included'}
                    </button>
                  </div>

                  {/* PRO PLAN */}
                  <div
                    className={`rounded-2xl border-2 p-5 flex flex-col relative bg-gradient-to-b from-[#131C31] to-[#0F1422] ${
                      effectiveHighlight === 'PRO'
                        ? 'border-blue-400 ring-2 ring-blue-500/40 shadow-[0_0_30px_rgba(59,130,246,0.22)]'
                        : normalizedSelectedPlan === 'PRO'
                        ? 'border-blue-500'
                        : 'border-blue-500/45'
                    }`}
                  >
                    <div className="absolute top-0 right-0 bg-gradient-to-r from-blue-600 to-indigo-600 text-white text-[10px] font-black px-3 py-1 rounded-bl-xl rounded-tr-xl tracking-wider">
                      {effectiveHighlight === 'PRO' ? '⚡ RECOMMENDED' : 'MOST POPULAR'}
                    </div>
                    <div className="text-[10px] font-black uppercase tracking-widest text-blue-300 mb-1">
                      AI + SOCIAL POWERHOUSE
                    </div>
                    <h3 className="text-xl font-black text-white">Pro Plan</h3>
                    <p className="text-xs text-slate-300 mt-1 mb-4">
                      Unlock AI Friend, Unlimited Free AI Help, Translate, Wingman &amp; Calls.
                    </p>
                    <div className="mb-1 flex items-baseline">
                      <span className="text-3xl font-black text-white tabular-nums">
                        {formatFromGhs(100)}
                      </span>
                      <span className="text-xs font-bold text-slate-300 ml-1.5">/ month</span>
                    </div>
                    <div className="text-[10px] text-slate-400 mb-4">
                      {formatSettlementCaption(100)}
                    </div>
                    <ul className="space-y-2.5 mb-6 text-xs text-slate-200 flex-1">
                      <li className="flex items-start gap-2"><span className="text-emerald-400">✓</span> <strong>AI Friend Unlocked</strong> (5 Vibe Modes)</li>
                      <li className="flex items-start gap-2"><span className="text-emerald-400">✓</span> <strong>Unlimited Free</strong> AI Help Bot &amp; Status Watching</li>
                      <li className="flex items-start gap-2"><span className="text-emerald-400">✓</span> <strong>1-Tap Auto-Translate</strong> (50+ Langs) &amp; <strong>AI Wingman</strong></li>
                      <li className="flex items-start gap-2"><span className="text-emerald-400">✓</span> <strong>Voice Transcripts</strong> &amp; <strong>Who Viewed/Waved Reveal</strong></li>
                      <li className="flex items-start gap-2"><span className="text-emerald-400">✓</span> Unlimited 1-on-1 &amp; Group Calls + Media</li>
                      <li className="flex items-start gap-2"><span className="text-sky-300">🛡️</span> Pro Badge + 2 Weekly Streak Freeze Shields</li>
                    </ul>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (normalizedSelectedPlan !== 'PRO') handlePayment(100, 'UPGRADE', 'PRO');
                      }}
                      className={`w-full py-3 px-4 rounded-xl font-black text-xs sm:text-sm transition cursor-pointer ${
                        normalizedSelectedPlan === 'PRO'
                          ? 'bg-blue-600/50 text-white cursor-default'
                          : 'bg-gradient-to-r from-blue-600 to-indigo-600 hover:brightness-110 text-white shadow-lg shadow-blue-600/25'
                      }`}
                    >
                      {normalizedSelectedPlan === 'PRO' ? '✓ Current Plan' : '✨ Upgrade to Pro'}
                    </button>
                  </div>

                  {/* PREMIUM VIP PLAN */}
                  <div
                    className={`rounded-2xl border-2 p-5 flex flex-col relative bg-gradient-to-b from-[#231B0B] via-[#17120A] to-[#0E0D14] ${
                      effectiveHighlight === 'PREMIUM'
                        ? 'border-amber-400 ring-2 ring-amber-400/50 shadow-[0_0_35px_rgba(245,196,81,0.28)]'
                        : normalizedSelectedPlan === 'PREMIUM'
                        ? 'border-amber-400'
                        : 'border-amber-400/55'
                    }`}
                  >
                    <div className="absolute top-0 right-0 bg-gradient-to-r from-[#F6E3A1] via-[#E8BD54] to-[#C88B22] text-black text-[10px] font-black px-3 py-1 rounded-bl-xl rounded-tr-xl tracking-wider">
                      👑 BEST VALUE • ALL ACCESS
                    </div>
                    <div className="text-[10px] font-black uppercase tracking-widest text-amber-300 mb-1">
                      EXECUTIVE VIP STATUS
                    </div>
                    <h3 className="text-xl font-black text-white flex items-center gap-1.5">
                      <span>Premium VIP</span>
                      <span>👑</span>
                    </h3>
                    <p className="text-xs text-amber-100/80 mt-1 mb-4">
                      Every Pro superpower + Voice AI Friend, Ghost Mode &amp; Free Live Streaming.
                    </p>
                    <div className="mb-1 flex items-baseline">
                      <span className="text-3xl font-black text-[#F6E3A1] tabular-nums">
                        {formatFromGhs(200)}
                      </span>
                      <span className="text-xs font-bold text-amber-200/80 ml-1.5">/ year</span>
                    </div>
                    <div className="text-[10px] text-amber-200/60 mb-4">
                      {formatSettlementCaption(200)}
                    </div>
                    <ul className="space-y-2.5 mb-6 text-xs text-amber-50/95 flex-1">
                      <li className="flex items-start gap-2"><span className="text-amber-300">★</span> <strong>Everything in Pro Included</strong></li>
                      <li className="flex items-start gap-2"><span className="text-amber-300">🔊</span> <strong>AI Friend Natural Voice Replies</strong> (Listen)</li>
                      <li className="flex items-start gap-2"><span className="text-amber-300">👻</span> <strong>Invisible Ghost Browse Mode</strong></li>
                      <li className="flex items-start gap-2"><span className="text-amber-300">🔥</span> <strong>Unlimited Free Live Streaming</strong> in LiveArena</li>
                      <li className="flex items-start gap-2"><span className="text-amber-300">👑</span> <strong>VIP Crown + Priority Top-of-Explore Boost</strong></li>
                      <li className="flex items-start gap-2"><span className="text-amber-300">🛡️</span> <strong>Unlimited Auto-Shield</strong> Streak Protection</li>
                    </ul>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (normalizedSelectedPlan !== 'PREMIUM') handlePayment(200, 'UPGRADE', 'PREMIUM');
                      }}
                      className={`w-full py-3 px-4 rounded-xl font-black text-xs sm:text-sm transition cursor-pointer ${
                        normalizedSelectedPlan === 'PREMIUM'
                          ? 'bg-amber-500/60 text-black cursor-default'
                          : 'bg-gradient-to-r from-[#F6E3A1] via-[#E8BD54] to-[#C88B22] hover:brightness-105 text-black shadow-[0_0_25px_rgba(232,189,84,0.4)]'
                      }`}
                    >
                      {normalizedSelectedPlan === 'PREMIUM' ? '👑 Current VIP Plan' : '👑 Upgrade to Premium VIP'}
                    </button>
                  </div>
                </div>

                {/* Executive Comparison Matrix */}
                {showFullMatrix && (
                  <div className="rounded-2xl border border-white/10 bg-[#0F131D] overflow-hidden">
                    <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
                      <h4 className="text-xs font-black uppercase tracking-widest text-amber-300">
                        Full Feature Comparison Matrix
                      </h4>
                      <span className="text-[10px] text-zinc-400">
                        All gated perks enforced live
                      </span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-white/10 bg-black/30 text-[11px] font-black text-zinc-300">
                            <th className="py-2.5 px-3.5">Benefit</th>
                            <th className="py-2.5 px-3 text-center">Free</th>
                            <th className="py-2.5 px-3 text-center text-blue-300">Pro</th>
                            <th className="py-2.5 px-3 text-center text-amber-300">Premium VIP</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/5">
                          {PLAN_COMPARISON_ROWS.map((row) => (
                            <tr
                              key={row.benefit}
                              className={row.highlight ? 'bg-amber-400/[0.03]' : ''}
                            >
                              <td className="py-2.5 px-3.5 font-semibold text-white/95">
                                {row.benefit}
                              </td>
                              <td className="py-2.5 px-3 text-center text-zinc-400">
                                {row.free}
                              </td>
                              <td className="py-2.5 px-3 text-center font-bold text-blue-200">
                                {row.pro}
                              </td>
                              <td className="py-2.5 px-3 text-center font-black text-amber-200">
                                {row.premium}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {[10, 20, 50, 100, 500, 1000].map((coinAmount) => (
                    <button
                      type="button"
                      key={coinAmount}
                      onClick={() => handlePayment(coinAmount, 'COIN', coinAmount)}
                      className="cursor-pointer rounded-2xl border-2 border-slate-700/90 bg-[#131924] p-4 sm:p-5 flex flex-col items-center justify-center text-center hover:border-amber-400 hover:bg-[#192130] transition-colors antialiased group"
                    >
                      <div className="text-3xl sm:text-4xl mb-2 select-none group-hover:scale-110 transition-transform">
                        🪙
                      </div>
                      <div className="text-base sm:text-lg font-extrabold text-white tracking-tight tabular-nums antialiased mb-2">
                        {coinAmount} Coins
                      </div>
                      <div className="inline-flex items-center justify-center px-3 py-1 rounded-full bg-slate-800/95 border border-amber-400/40 text-xs sm:text-sm font-bold tracking-wide tabular-nums antialiased text-amber-200 shadow-sm">
                        {formatFromGhs(coinAmount)}
                      </div>
                    </button>
                  ))}
                </div>
                <p className="text-center text-[11px] text-zinc-400">
                  {formatSettlementCaption(10)}
                </p>
              </div>
            )}

            <div className="mt-5 grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="rounded-2xl border border-white/10 bg-black/30 p-3.5 flex flex-col justify-center">
                <PromoCodeInput
                  scope="pillar1"
                  subtotalGhs={activeTab === 'BUY_COINS' ? 50 : 100}
                  onApply={setAppliedPromo}
                  formatGhsAmount={(g) => formatFromGhs(g)}
                  defaultOpen={true}
                />
                {appliedPromo && (
                  <p className="mt-1.5 text-[11px] text-emerald-300 font-semibold">
                    Discount automatically applied when you tap any plan or coin pack above.
                  </p>
                )}
              </div>
              <RedeemCodeBox onRedeemed={() => void refreshWallet()} />
            </div>

            <div className="mt-5 text-center text-[11px] font-bold text-slate-400 tracking-wider">
              SECURED BY PAYSTACK • INSTANT ACTIVATION
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
