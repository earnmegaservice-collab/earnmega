'use client';

import React, { useState, useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import {
  ShieldCheck,
  Sparkles,
  CheckCircle2,
  Eye,
  CreditCard,
  Mail,
  ArrowRight,
  LogIn,
  Globe,
  Crown,
  ChevronDown,
  RefreshCw,
  AlertTriangle,
  Loader2,
  X,
} from 'lucide-react';
import { supabase } from '../../utils/supabase';
import { authFetch } from '../../utils/authFetch';
import { triggerActivatedCredentialsBanner } from '../auth/ActivatedCredentialsBanner';
import {
  auditAccount,
  EntitlementRow,
  getBounceBackWarningMessage,
  hasPillar2Access,
  purgeLegacyAccessFlags,
  savePhonePassport,
  startGoogleVerification,
  verifyPillarStatusFromServer,
} from '../../utils/pillarAccess';
import PillarAuditBanner, {
  GoogleLogoSvg,
  PhoneSessionHeaderBar,
  signOutToSwitchAccount,
} from '../auth/PillarAuditBanner';
import PaystackReferenceRecovery from '../auth/PaystackReferenceRecovery';
import {
  ALL_WORLD_CURRENCIES,
  POPULAR_CURRENCY_CODES,
  getCurrencyMeta,
  fetchLiveGhsRates,
  formatConvertedPrice,
} from '../../utils/worldCurrencies';
import WorldwideCurrencyPicker from '../auth/WorldwideCurrencyPicker';
import Pillar2LuxuryShowroomModal from './Pillar2LuxuryShowroomModal';
import {
  formatGhs,
  PILLAR2_LICENSE_PRICE_GHS,
  PILLAR2_LICENSE_PRICE_PESEWAS,
} from '@/lib/pricing/pillar2Pricing';
import { useCurrency } from '../CurrencyProvider';
import {
  formatAuthError,
  resendConfirmationEmail,
  createOAuthSafetyTimeout,
  OAUTH_TIMEOUT_MESSAGE,
} from '../../utils/authHelpers';
import { PromoCodeInput, type AppliedPromoInfo } from '../checkout/PromoCodeInput';
import { trackCheckoutIntent } from '@/lib/client/checkoutIntent';

const safeTap = (fn: () => void) => ({
  onClick: (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    fn();
  },
});

export const PILLAR2_LICENSE_AMOUNT_GHS = PILLAR2_LICENSE_PRICE_GHS;
export const PILLAR2_LICENSE_AMOUNT_PESEWAS = PILLAR2_LICENSE_PRICE_PESEWAS;

export interface PaidPillar2PassData {
  paid: boolean;
  reference: string;
  email: string;
  paidAt: string;
  expiresAt: string;
  amountGhs: number;
}

interface Pillar2AccessGateProps {
  initialEmail?: string;
  currentUserId?: string;
  currentEntitlements?: EntitlementRow | null;
  initialDeniedAudit?: { email: string; entitlements: EntitlementRow | null } | null;
  sackedNotice?: string | null;
  onPassVerified: (passData: PaidPillar2PassData) => void;
  onAlreadyPaidLoginVerified: (user: any, profile: any) => void;
  onBackToHome?: () => void;
}

export default function Pillar2AccessGate({
  initialEmail = '',
  currentUserId,
  currentEntitlements = null,
  initialDeniedAudit = null,
  sackedNotice = null,
  onPassVerified,
  onAlreadyPaidLoginVerified,
  onBackToHome,
}: Pillar2AccessGateProps) {
  const [email, setEmail] = useState(initialEmail);
  const [error, setError] = useState(sackedNotice || '');
  const [loadingPaystack, setLoadingPaystack] = useState(false);
  const [verifyingServer, setVerifyingServer] = useState(false);

  // Luxury Showroom View Mode state
  const [showroomOpen, setShowroomOpen] = useState(false);
  const [showFeatures, setShowFeatures] = useState(false);
  const [interceptBanner, setInterceptBanner] = useState<string | null>(null);
  const [deniedAudit, setDeniedAudit] = useState<{ email: string; entitlements: EntitlementRow | null } | null>(
    initialDeniedAudit
  );
  const emailInputRef = useRef<HTMLInputElement | null>(null);
  const paySectionRef = useRef<HTMLDivElement | null>(null);
  const isDismissingRef = useRef(false);

  const handleBackToHome = () => {
    if (isDismissingRef.current) return;
    isDismissingRef.current = true;
    onBackToHome?.();
  };

  // Inline Login Mode ("Already Paid for Pillar 2? Log In →")
  const [showInlineLogin, setShowInlineLogin] = useState(false);
  const [loginEmail, setLoginEmail] = useState(initialEmail);
  const [loginPassword, setLoginPassword] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);
  const [isOAuthLoading, setIsOAuthLoading] = useState(false);

  // Worldwide Currency Converter State (synced to global USD-first CurrencyProvider)
  const { currency: selectedCurrency, setCurrency: setSelectedCurrency, rates: globalRates } = useCurrency();
  const [liveRates, setLiveRates] = useState<Record<string, number> | null>(globalRates);
  const [currencyModalOpen, setCurrencyModalOpen] = useState<boolean>(false);
  const [isLoginUnconfirmed, setIsLoginUnconfirmed] = useState<boolean>(false);
  const [appliedPromo, setAppliedPromo] = useState<AppliedPromoInfo | null>(null);

  const scrollToPaySection = () => {
    if (typeof window === 'undefined') return;
    window.setTimeout(() => {
      paySectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 150);
  };

  useEffect(() => {
    purgeLegacyAccessFlags();
  }, []);

  useEffect(() => {
    if (initialDeniedAudit) {
      setDeniedAudit(initialDeniedAudit);
      if (initialDeniedAudit.email) {
        setEmail((prev) => prev || initialDeniedAudit.email);
        setLoginEmail((prev) => prev || initialDeniedAudit.email);
      }
      setShowInlineLogin(false);
      scrollToPaySection();
    }
  }, [initialDeniedAudit]);

  useEffect(() => {
    if (initialEmail && !email) {
      setEmail(initialEmail);
      setLoginEmail(initialEmail);
    }
  }, [initialEmail]);

  useEffect(() => {
    if (sackedNotice) {
      setError(sackedNotice);
    }
  }, [sackedNotice]);

  useEffect(() => {
    let mounted = true;
    fetchLiveGhsRates().then((rates) => {
      if (!mounted) return;
      setLiveRates(rates);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const selectedMeta = getCurrencyMeta(selectedCurrency);
  const isGhs = selectedCurrency === 'GHS';
  const convertedDisplay = formatConvertedPrice(PILLAR2_LICENSE_AMOUNT_GHS, selectedCurrency, liveRates);
  const renewalConverted = formatConvertedPrice(45, selectedCurrency, liveRates);
  const displayPrice = isGhs ? 'GH₵ 90.00' : convertedDisplay.formattedValue;
  const displayPriceWithCode = isGhs ? 'GH₵ 90.00' : convertedDisplay.formattedWithCode;
  const displayRenewal = isGhs ? 'GH₵ 45.00' : renewalConverted.formattedValue;

  // Preload Paystack Inline SDK
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if ((window as any).PaystackPop) return;

    const existingScript = document.querySelector('script[src="https://js.paystack.co/v1/inline.js"]');
    if (existingScript) return;

    const script = document.createElement('script');
    script.src = 'https://js.paystack.co/v1/inline.js';
    script.async = true;
    document.body.appendChild(script);
  }, []);

  const verifyAndPersistPillar2Pass = async (reference: string, payerEmail: string) => {
    setVerifyingServer(true);
    setError('');
    try {
      const cleanEmail = payerEmail.trim().toLowerCase();
      const res = await authFetch('/api/paystack/verify-pillar2-pass', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reference,
          email: cleanEmail,
          passType: 'registration_1yr',
        }),
      });

      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Could not verify Pillar 2 Affiliate License payment.');
      }

      if (data.account_password) {
        triggerActivatedCredentialsBanner(data.email || cleanEmail, data.account_password, 2);
        if (!currentUserId) {
          try {
            await supabase.auth.signInWithPassword({
              email: data.email || cleanEmail,
              password: data.account_password,
            });
          } catch {}
        }
      }

      const nowIso = data.pillar2_paid_at || new Date().toISOString();
      const expiresIso =
        data.pillar2_expires_at || new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();

      const passData: PaidPillar2PassData = {
        paid: true,
        reference,
        email: cleanEmail,
        paidAt: nowIso,
        expiresAt: expiresIso,
        amountGhs: PILLAR2_LICENSE_AMOUNT_GHS,
      };

      if (currentUserId) {
        savePhonePassport(currentUserId, {
          email: cleanEmail,
          pillar1Paid: Boolean(currentEntitlements?.has_paid_global_chat),
          pillar2Paid: true,
          pillar3Paid: Boolean(currentEntitlements?.has_paid_pillar3),
          pillar2ExpiresAt: expiresIso,
          pillar3ExpiresAt: currentEntitlements?.pillar3_expires_at || null,
          pillar3Tier: currentEntitlements?.pillar3_tier || 'none',
        });
      }

      setDeniedAudit(null);
      onPassVerified(passData);
    } catch (err: any) {
      setError(err?.message || 'Payment verification failed. Please contact support with your reference.');
    } finally {
      setVerifyingServer(false);
      setLoadingPaystack(false);
    }
  };

  // Handle return redirect from server-initialized Paystack Standard Checkout
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const returnedRef = params.get('reference') || params.get('trxref');
    if (!returnedRef || returnedRef.toUpperCase().startsWith('HP_TEST_')) return;

    let savedEmail = '';
    try {
      const raw = sessionStorage.getItem('horpal_pending_p2_license');
      if (raw) {
        sessionStorage.removeItem('horpal_pending_p2_license');
        const parsed = JSON.parse(raw);
        if (parsed?.email) savedEmail = String(parsed.email);
      }
    } catch {}

    if (savedEmail || initialEmail) {
      const cleanedUrl = new URL(window.location.href);
      cleanedUrl.searchParams.delete('reference');
      cleanedUrl.searchParams.delete('trxref');
      window.history.replaceState({}, '', cleanedUrl.toString());
      void verifyAndPersistPillar2Pass(returnedRef, savedEmail || initialEmail);
    }
  }, []);

  const handlePayGhs90 = async () => {
    setError('');
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@') || !cleanEmail.includes('.')) {
      setError('Please enter your active email address so we can bind your 1-Year Affiliate License to your account.');
      emailInputRef.current?.focus();
      return;
    }

    setLoadingPaystack(true);

    try {
      const callbackUrl =
        typeof window !== 'undefined'
          ? `${window.location.origin}/affiliate`
          : undefined;

      const initRes = await fetch('/api/paystack/initialize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          order_type: 'license',
          email: cleanEmail,
          user_id: currentUserId || undefined,
          promo_code: appliedPromo?.code || undefined,
          callback_url: callbackUrl,
        }),
      });

      const initData = await initRes.json().catch(() => ({}));
      if (!initRes.ok || !initData?.authorization_url) {
        throw new Error(
          initData?.error || 'Could not start secure Paystack checkout. Please try again.'
        );
      }

      try {
        sessionStorage.setItem(
          'horpal_pending_p2_license',
          JSON.stringify({ email: cleanEmail, reference: initData.reference })
        );
      } catch {}

      window.location.href = initData.authorization_url;
    } catch (err: any) {
      console.error('Paystack launch error:', err);
      setLoadingPaystack(false);
      setError(
        err?.message ||
          'Unable to open Paystack checkout window. Please check your connection and try again.'
      );
    }
  };

  const handleInlineLoginCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const cleanEmail = loginEmail.trim().toLowerCase();
    if (!cleanEmail || !loginPassword) {
      setError('Please enter both your email and password to verify your Pillar 2 Affiliate License.');
      return;
    }

    setLoginLoading(true);
    try {
      const cleanPw = loginPassword.trim();
      let { data: signInData, error: signInErr } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password: cleanPw,
      });

      if ((signInErr || !signInData?.user) && /^hp-\d{6}$/i.test(cleanPw)) {
        const retry = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password: cleanPw.toUpperCase(),
        });
        signInData = retry.data;
        signInErr = retry.error;
      }

      if (signInErr || !signInData?.user) {
        const formatted = formatAuthError(signInErr);
        setIsLoginUnconfirmed(formatted.isUnconfirmedEmail);
        throw new Error(formatted.message);
      }
      setIsLoginUnconfirmed(false);

      const verified = await verifyPillarStatusFromServer(signInData.user.id, 2, cleanEmail);

      // STRICT PILLAR 2 CHECK (Phase 3): requires paid flag, receipt ref, and unexpired timestamp
      if (!verified.allowed) {
        if (typeof window !== 'undefined' && typeof navigator !== 'undefined') {
          try {
            navigator.vibrate?.([200, 100, 200]);
          } catch {}
        }
        const verifiedEmail = verified.email || signInData.user.email || cleanEmail;
        setEmail(verifiedEmail);
        setLoginPassword('');
        setDeniedAudit({ email: verifiedEmail, entitlements: verified.entitlementRow });
        setError(getBounceBackWarningMessage(2, verifiedEmail));
        setShowInlineLogin(false);
        scrollToPaySection();
        return;
      }

      const { data: profile } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', signInData.user.id)
        .maybeSingle();

      setDeniedAudit(null);
      onAlreadyPaidLoginVerified(signInData.user, {
        ...(profile || {}),
        ...(verified.entitlementRow || {}),
      });
    } catch (err: any) {
      setError(err?.message || 'Could not verify account.');
    } finally {
      setLoginLoading(false);
    }
  };

  const handleGoogleVerify = async () => {
    if (isOAuthLoading) return;
    setError('');
    setIsOAuthLoading(true);
    setLoginLoading(true);
    const clearTimer = createOAuthSafetyTimeout(() => {
      setIsOAuthLoading(false);
      setLoginLoading(false);
      setError(OAUTH_TIMEOUT_MESSAGE);
    }, 8000);
    const { error: oauthErr } = await startGoogleVerification(2);
    if (oauthErr) {
      clearTimer();
      setError(oauthErr);
      setIsOAuthLoading(false);
      setLoginLoading(false);
    }
  };

  return (
    <>
      <div className="min-h-screen w-full bg-[#040806] text-white flex items-center justify-center p-4 sm:p-6 relative overflow-x-hidden">
        <div className="fixed inset-0 pointer-events-none overflow-hidden">
          <div className="absolute -top-24 -left-24 w-96 h-96 bg-emerald-500/20 rounded-full blur-[130px]" />
          <div className="absolute top-1/3 -right-24 w-96 h-96 bg-amber-500/18 rounded-full blur-[130px]" />
          <div className="absolute -bottom-24 left-1/3 w-96 h-96 bg-teal-500/15 rounded-full blur-[130px]" />
        </div>

        <motion.div
          initial={{ scale: 0.97, opacity: 0, y: 12 }}
          animate={{ scale: 1, opacity: 1, y: 0 }}
          transition={{ duration: 0.25 }}
          className="relative z-10 w-full max-w-lg rounded-3xl bg-[#090B0A]/95 border border-emerald-500/25 shadow-[0_24px_90px_rgba(0,0,0,0.9)] overflow-hidden p-5 sm:p-7 space-y-4"
        >
          {/* Compact Luxury Header */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {onBackToHome && (
                  <button
                    type="button"
                    {...safeTap(handleBackToHome)}
                    className="h-8 px-3 rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-zinc-300 hover:text-white text-xs font-medium transition cursor-pointer shrink-0"
                  >
                    ← Hub
                  </button>
                )}
                <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-emerald-300 bg-emerald-500/10 border border-emerald-400/25 px-2.5 py-1 rounded-full">
                  <Crown size={11} /> Affiliate Marketing
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  {...safeTap(() => setCurrencyModalOpen(true))}
                  aria-label="Open country and currency selector"
                  className="h-8 px-2.5 rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-white/15 text-zinc-200 text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer touch-manipulation transition"
                >
                  <span>{selectedMeta.flag}</span>
                  <span>{selectedMeta.code}</span>
                  <ChevronDown size={12} className="text-zinc-400" />
                </button>
                {onBackToHome && (
                  <button
                    type="button"
                    {...safeTap(handleBackToHome)}
                    aria-label="Close Pillar 2 gate"
                    data-testid="pillar2-gate-close-btn"
                    className="w-9 h-9 min-w-[36px] min-h-[36px] rounded-full bg-white/[0.08] hover:bg-white/15 text-white/80 hover:text-white flex items-center justify-center transition cursor-pointer touch-manipulation shrink-0"
                  >
                    <X size={16} />
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-baseline justify-between gap-3 flex-wrap pt-1">
              <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
                Affiliate Marketing
              </h1>
              <div className="text-right">
                <span className="text-xl sm:text-2xl font-bold text-emerald-300">
                  {displayPrice}
                </span>
                <span className="text-xs text-zinc-400 ml-1">/ Year</span>
              </div>
            </div>
            <p className="text-xs sm:text-sm text-zinc-400">
              High-converting digital products, automated tracking links, and 50% partner commissions.
            </p>
          </div>

          {interceptBanner && (
            <div className="p-3 rounded-2xl bg-amber-500/12 border border-amber-400/35 text-amber-200 text-xs font-medium flex items-center gap-2">
              <Sparkles size={14} className="text-amber-300 shrink-0" />
              <span>
                Unlock your <strong className="text-white">1-Year License ({displayPrice})</strong> to access{' '}
                <strong className="text-white">{interceptBanner}</strong>.
              </span>
            </div>
          )}

          {/* Active Phone Session / Switcher */}
          {(initialEmail || deniedAudit?.email) && (
            <PhoneSessionHeaderBar
              targetPillar={2}
              activeEmail={initialEmail || deniedAudit?.email}
              entitlements={deniedAudit?.entitlements ?? currentEntitlements}
              onSwitchAccount={async () => {
                await signOutToSwitchAccount();
                setDeniedAudit(null);
                setError('');
                setEmail('');
                setLoginEmail('');
                setLoginPassword('');
              }}
              onSelectSavedAccount={(savedEmail) => {
                setEmail(savedEmail);
                setLoginEmail(savedEmail);
                setShowInlineLogin(true);
              }}
            />
          )}

          {/* Bounce-Back Warning Banner */}
          {deniedAudit && (
            <PillarAuditBanner
              pillar={2}
              email={deniedAudit.email || initialEmail || email || 'unknown account'}
              entitlements={deniedAudit.entitlements ?? currentEntitlements}
              isBounceBack={true}
              onSwitchAccount={async () => {
                await signOutToSwitchAccount();
                setDeniedAudit(null);
                setError('');
                setEmail('');
                setLoginEmail('');
                setLoginPassword('');
              }}
            />
          )}

          {error && (
            <div className="p-3.5 rounded-2xl bg-rose-500/12 border border-rose-500/40 text-rose-200 text-xs sm:text-sm font-medium leading-relaxed flex items-start gap-2.5">
              <AlertTriangle size={16} className="text-rose-400 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* PRIMARY ACTION CARD — IMMEDIATELY ABOVE THE FOLD */}
          {!showInlineLogin ? (
            <div
              ref={paySectionRef}
              className="rounded-2xl border border-white/12 bg-white/[0.03] p-4 sm:p-5 space-y-3"
            >
              <div>
                <label className="block text-[10px] font-medium uppercase tracking-widest text-zinc-400 mb-1.5">
                  {currentUserId && initialEmail
                    ? 'Active Account Email'
                    : 'Your Email for License Activation'}
                </label>
                <div className="relative flex items-center">
                  <Mail size={15} className="absolute left-3.5 text-zinc-500 pointer-events-none" />
                  <input
                    ref={emailInputRef}
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    value={email}
                    readOnly={Boolean(currentUserId && initialEmail)}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className={`w-full min-h-[46px] pl-10 pr-4 py-2.5 rounded-xl border text-white placeholder-zinc-500 text-base sm:text-sm leading-normal focus:outline-none transition ${
                      currentUserId && initialEmail
                        ? 'bg-emerald-950/25 border-emerald-500/35 text-emerald-200 font-medium cursor-not-allowed'
                        : 'bg-black/70 border-white/15 focus:border-emerald-400'
                    }`}
                  />
                </div>
              </div>

              <PromoCodeInput
                scope="pillar2"
                subtotalGhs={PILLAR2_LICENSE_AMOUNT_GHS}
                onApply={setAppliedPromo}
                formatGhsAmount={(g) =>
                  isGhs
                    ? `GH₵ ${Number(g).toFixed(2)}`
                    : formatConvertedPrice(g, selectedCurrency, liveRates).formattedWithCode
                }
              />

              <button
                type="button"
                disabled={loadingPaystack || verifyingServer}
                {...safeTap(handlePayGhs90)}
                className="w-full min-h-[50px] py-3 px-5 rounded-2xl bg-gradient-to-r from-emerald-400 via-teal-300 to-emerald-400 text-black font-bold text-sm tracking-wide shadow-[0_12px_35px_rgba(16,185,129,0.28)] hover:brightness-105 active:scale-[0.98] transition flex items-center justify-center gap-2 cursor-pointer touch-manipulation disabled:opacity-60"
              >
                <CreditCard size={17} />
                <span>
                  {verifyingServer
                    ? 'Activating License...'
                    : loadingPaystack
                    ? 'Opening Checkout...'
                    : `Unlock Access — ${
                        appliedPromo
                          ? isGhs
                            ? `GH₵ ${appliedPromo.finalGhs.toFixed(2)}`
                            : formatConvertedPrice(appliedPromo.finalGhs, selectedCurrency, liveRates).formattedWithCode
                          : displayPriceWithCode
                      }`}
                </span>
                <ArrowRight size={15} />
              </button>

              <button
                type="button"
                disabled={isOAuthLoading || loginLoading}
                onClick={() => void handleGoogleVerify()}
                data-testid="pillar2-google-gate-btn"
                className="w-full min-h-[46px] py-2.5 px-4 rounded-2xl bg-white hover:bg-zinc-100 text-black font-semibold text-sm transition flex items-center justify-center gap-2.5 cursor-pointer touch-manipulation disabled:opacity-60"
              >
                {isOAuthLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin text-black" />
                ) : (
                  <GoogleLogoSvg className="w-4.5 h-4.5 shrink-0" />
                )}
                <span>{isOAuthLoading ? 'Connecting to Google...' : 'Continue with Google'}</span>
              </button>

              <div className="flex items-center justify-between gap-2 pt-1 text-xs">
                <button
                  type="button"
                  {...safeTap(() => {
                    setError('');
                    setShowInlineLogin(true);
                  })}
                  className="text-zinc-200 hover:text-white font-medium inline-flex items-center gap-1.5 cursor-pointer touch-manipulation"
                >
                  <LogIn size={13} className="text-emerald-400" />
                  <span>Already Have an Account? Log In →</span>
                </button>

                <button
                  type="button"
                  {...safeTap(() => setShowroomOpen(true))}
                  className="text-zinc-400 hover:text-white font-medium inline-flex items-center gap-1 cursor-pointer touch-manipulation shrink-0"
                >
                  <Eye size={13} />
                  <span>Preview</span>
                </button>
              </div>

              <p className="text-[11px] text-zinc-500 text-center pt-1 border-t border-white/[0.06]">
                Visa, Mastercard, Apple Pay &amp; Mobile Money • Instant Activation
              </p>
            </div>
          ) : (
            <div className="p-4 sm:p-5 rounded-2xl bg-white/[0.03] border border-emerald-500/25 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-emerald-300">
                  Log In to Your Affiliate Account
                </span>
                <button
                  type="button"
                  {...safeTap(() => setShowInlineLogin(false))}
                  className="px-3 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.1] border border-white/15 text-[11px] text-white font-medium cursor-pointer"
                >
                  ← Back ({displayPrice})
                </button>
              </div>

              <button
                type="button"
                disabled={isOAuthLoading || loginLoading}
                onClick={() => void handleGoogleVerify()}
                data-testid="pillar2-google-verify-btn"
                className="w-full min-h-[46px] py-2.5 px-4 rounded-xl bg-white hover:bg-zinc-100 text-black font-semibold text-sm transition flex items-center justify-center gap-2.5 cursor-pointer touch-manipulation disabled:opacity-60"
              >
                {isOAuthLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin text-black" />
                ) : (
                  <GoogleLogoSvg className="w-4.5 h-4.5 shrink-0" />
                )}
                <span>{isOAuthLoading ? 'Connecting to Google...' : 'Continue with Google'}</span>
              </button>

              <div className="flex items-center gap-3 py-0.5">
                <div className="h-px flex-1 bg-white/10" />
                <span className="text-[10px] font-medium text-zinc-500 uppercase tracking-widest">OR</span>
                <div className="h-px flex-1 bg-white/10" />
              </div>

              <form onSubmit={handleInlineLoginCheck} className="space-y-3">
                <input
                  type="email"
                  required
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  placeholder="Your registered email"
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-black/80 border border-white/15 text-white text-sm focus:outline-none focus:border-emerald-400"
                />
                <input
                  type="password"
                  required
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="Your account password"
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-black/80 border border-white/15 text-white text-sm focus:outline-none focus:border-emerald-400"
                />

                <div className="flex items-center justify-between gap-2 -mt-1">
                  {isLoginUnconfirmed ? (
                    <button
                      type="button"
                      onClick={async () => {
                        const r = await resendConfirmationEmail(loginEmail);
                        setError(r.message);
                      }}
                      className="text-[11px] font-medium text-amber-300 hover:underline cursor-pointer"
                    >
                      Resend Confirmation Email
                    </button>
                  ) : (
                    <span />
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      if (!loginEmail.trim()) {
                        setError('Enter your email above first to receive a password reset link.');
                        return;
                      }
                      const { error: resetErr } = await supabase.auth.resetPasswordForEmail(loginEmail.trim(), {
                        redirectTo: `${window.location.origin}/reset-password`,
                      });
                      setError(
                        resetErr
                          ? formatAuthError(resetErr).message
                          : 'Password reset link sent! Check your email inbox.'
                      );
                    }}
                    className="text-[11px] text-emerald-300 hover:underline cursor-pointer"
                  >
                    Forgot Password?
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={loginLoading}
                  className="w-full min-h-[46px] py-2.5 px-4 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-black font-bold text-xs uppercase tracking-wider transition cursor-pointer disabled:opacity-60"
                >
                  {loginLoading && !isOAuthLoading ? 'Verifying Access...' : 'Sign In & Enter Affiliate Hub →'}
                </button>
              </form>

              <PaystackReferenceRecovery
                pillar={2}
                onRecovered={(result) => {
                  setDeniedAudit(null);
                  setError('');
                  onPassVerified({
                    paid: true,
                    reference: result.reference,
                    email: result.email || loginEmail || email,
                    paidAt: new Date().toISOString(),
                    expiresAt:
                      result.entitlements?.pillar2_expires_at ||
                      new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(),
                    amountGhs: result.amountGhs || PILLAR2_LICENSE_AMOUNT_GHS,
                  });
                }}
              />
            </div>
          )}

          {/* BELOW THE FOLD: Expandable What's Included */}
          <div>
            <button
              type="button"
              {...safeTap(() => setShowFeatures((v) => !v))}
              className="w-full py-2.5 px-4 rounded-xl border border-white/[0.08] hover:border-white/15 bg-white/[0.02] text-xs font-medium text-zinc-300 flex items-center justify-between cursor-pointer touch-manipulation transition"
            >
              <span>What&apos;s Included</span>
              <ChevronDown
                size={15}
                className={`text-zinc-400 transition-transform ${showFeatures ? 'rotate-180' : ''}`}
              />
            </button>

            {showFeatures && (
              <div className="mt-3 p-4 rounded-2xl bg-white/[0.02] border border-white/[0.08] space-y-3">
                <ul className="space-y-2 text-xs text-zinc-300">
                  <li className="flex items-center gap-2">
                    <CheckCircle2 size={14} className="text-emerald-400 shrink-0" />
                    <span>Earn 50% instant commission on every verified digital product sale</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 size={14} className="text-emerald-400 shrink-0" />
                    <span>Full access to Digital Product Vaults, Shortlink Studio &amp; Academy Exams</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 size={14} className="text-emerald-400 shrink-0" />
                    <span>Automated Friday instant local bank &amp; mobile money cash-out</span>
                  </li>
                </ul>
                <div className="pt-2 border-t border-white/[0.06] flex items-center justify-between text-[11px] text-zinc-400">
                  <span>365 Days Active</span>
                  <span>Renews at 50% off ({displayRenewal}) after 1 year</span>
                </div>
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
                  {POPULAR_CURRENCY_CODES.map((code) => {
                    const active = selectedCurrency === code;
                    const currObj = ALL_WORLD_CURRENCIES.find((c) => c.code === code);
                    return (
                      <button
                        key={code}
                        type="button"
                        {...safeTap(() => setSelectedCurrency(code))}
                        className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider transition shrink-0 cursor-pointer touch-manipulation ${
                          active
                            ? 'bg-emerald-400 text-black'
                            : 'bg-white/5 hover:bg-white/10 text-zinc-300 border border-white/10'
                        }`}
                      >
                        {currObj?.flag} {code}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </motion.div>
      </div>

      {/* 160+ Worldwide Currency Picker Modal (Base: GH₵ 90.00) */}
      <WorldwideCurrencyPicker
        isOpen={currencyModalOpen}
        selectedCode={selectedCurrency}
        liveRates={liveRates}
        baseAmountGhs={PILLAR2_LICENSE_AMOUNT_GHS}
        onSelect={(code) => setSelectedCurrency(code)}
        onClose={() => setCurrencyModalOpen(false)}
      />

      {/* Dedicated Pillar 2 Luxury Curiosity Showroom Modal */}
      <Pillar2LuxuryShowroomModal
        isOpen={showroomOpen}
        onClose={() => setShowroomOpen(false)}
        onRegisterNow={(featureName) => {
          setShowroomOpen(false);
          setInterceptBanner(featureName || 'Full Affiliate Hub Access');
          setTimeout(() => {
            emailInputRef.current?.focus();
          }, 150);
        }}
      />
    </>
  );
}
