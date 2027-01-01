'use client';

import React, { useState, useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import {
  ShieldCheck,
  Eye,
  Sparkles,
  Tv,
  Bot,
  Radar,
  Coins,
  PhoneCall,
  Globe,
  X,
  ArrowLeft,
  Mail,
  Lock,
  EyeOff,
  AlertTriangle,
  LogIn,
  ChevronDown,
  MapPin,
  Loader2,
} from 'lucide-react';
import { usePaystackPayment } from 'react-paystack';
import toast from 'react-hot-toast';
import { supabase } from '../../utils/supabase';
import { authFetch } from '../../utils/authFetch';
import { triggerActivatedCredentialsBanner } from './ActivatedCredentialsBanner';
import {
  auditAccount,
  EntitlementRow,
  getBounceBackWarningMessage,
  hasPillar1Access,
  purgeLegacyAccessFlags,
  savePhonePassport,
  startGoogleVerification,
  verifyPillarStatusFromServer,
} from '../../utils/pillarAccess';
import PillarAuditBanner, {
  GoogleLogoSvg,
  PhoneSessionHeaderBar,
  signOutToSwitchAccount,
} from './PillarAuditBanner';
import PaystackReferenceRecovery from './PaystackReferenceRecovery';
import LiveAppPreviewModal from './LiveAppPreviewModal';
import WorldwideCurrencyPicker from './WorldwideCurrencyPicker';
import {
  BASE_PASS_AMOUNT_GHS,
  detectCurrencyFromTimezone,
  fetchLiveGhsRates,
  formatConvertedPrice,
  getCurrencyMeta,
} from '../../utils/worldCurrencies';
import { useCurrency } from '../CurrencyProvider';
import {
  formatAuthError,
  resendConfirmationEmail,
  createOAuthSafetyTimeout,
  OAUTH_TIMEOUT_MESSAGE,
} from '../../utils/authHelpers';
import { PromoCodeInput, type AppliedPromoInfo } from '../checkout/PromoCodeInput';
import { trackCheckoutIntent } from '@/lib/client/checkoutIntent';

interface GlobalChatAccessGateProps {
  isOpen: boolean;
  onSuccess: (reference: string) => void;
  onLoginClick: () => void;
  onPaidLoginSuccess?: (user: any, profile: any) => void;
  onUnpaidDenied?: (email: string, entitlements?: EntitlementRow | null) => void;
  onClose?: () => void;
  currentUser?: any;
  currentProfile?: any;
  initialViewMode?: 'gate' | 'login';
  initialDeniedAudit?: { email: string; entitlements: EntitlementRow | null } | null;
}

const VIP_FEATURES = [
  {
    icon: Tv,
    color: 'from-amber-400 to-amber-600',
    title: '4K Ultra-HD Live Streaming Arena',
    desc: 'Broadcast to thousands or watch worldwide creators with zero lag and animated 3D gifts.',
  },
  {
    icon: Bot,
    color: 'from-fuchsia-400 to-purple-600',
    title: 'Next-Gen Neural AI Companions',
    desc: '24/7 Smart Personal AI Concierge & smart AI Friends answering anything with ultra accuracy.',
  },
  {
    icon: Radar,
    color: 'from-cyan-400 to-blue-600',
    title: 'Live Spatial GPS Radar',
    desc: 'Real-time nearby match discovery and interactive location proximity radar with privacy control.',
  },
  {
    icon: Coins,
    color: 'from-yellow-400 to-amber-500',
    title: 'Instant Coin-to-Cash Creator Vault',
    desc: 'Receive gifts in 1-on-1 DMs and Live Streams with instant local bank & mobile money cash-out.',
  },
  {
    icon: PhoneCall,
    color: 'from-emerald-400 to-teal-600',
    title: 'Encrypted HD Video & Voice Calling',
    desc: 'Crystal-clear peer-to-peer and group calls with state-of-the-art WebRTC audio/video relay.',
  },
  {
    icon: Globe,
    color: 'from-rose-400 to-red-600',
    title: 'Lifetime Verified Global Membership',
    desc: 'Verified badge, lifetime ecosystem access, zero ads, zero recurring entry fees forever.',
  },
];

export default function GlobalChatAccessGate({
  isOpen,
  onSuccess,
  onLoginClick,
  onPaidLoginSuccess,
  onUnpaidDenied,
  onClose,
  currentUser,
  currentProfile,
  initialViewMode = 'gate',
  initialDeniedAudit = null,
}: GlobalChatAccessGateProps) {
  const [viewMode, setViewMode] = useState<'gate' | 'login'>(initialViewMode);
  const [email, setEmail] = useState('');
  const [showPreview, setShowPreview] = useState(false);
  const [showFeatures, setShowFeatures] = useState(false);
  const [paymentConfig, setPaymentConfig] = useState<any>(null);
  const [isVerifying, setIsVerifying] = useState(false);

  // Inline Login State (zero z-index conflicts on iOS Safari & Android Chrome)
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [isOAuthLoading, setIsOAuthLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [deniedAudit, setDeniedAudit] = useState<{ email: string; entitlements: EntitlementRow | null } | null>(
    initialDeniedAudit
  );

  // Worldwide Currency Converter State (synced to global USD-first CurrencyProvider)
  const { currency: selectedCurrency, setCurrency: setSelectedCurrency, rates: globalRates } = useCurrency();
  const [liveRates, setLiveRates] = useState<Record<string, number> | null>(globalRates);
  const [detectedCurrency, setDetectedCurrency] = useState<string>('USD');
  const [isCurrencyPickerOpen, setIsCurrencyPickerOpen] = useState(false);
  const [isLoginUnconfirmed, setIsLoginUnconfirmed] = useState(false);
  const [isResendingEmail, setIsResendingEmail] = useState(false);
  const [appliedPromo, setAppliedPromo] = useState<AppliedPromoInfo | null>(null);

  const touchHandledRef = useRef(0);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const payButtonRef = useRef<HTMLDivElement | null>(null);

  const initializePayment = usePaystackPayment(
    paymentConfig || {
      publicKey: process.env.NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY || '',
      email: 'user@example.com',
      amount: 5000,
    }
  );

  const scrollToPayButton = () => {
    if (typeof window === 'undefined') return;
    window.setTimeout(() => {
      payButtonRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 150);
  };

  // Load live exchange rates + detect local timezone currency when gate opens
  useEffect(() => {
    if (!isOpen) return;
    purgeLegacyAccessFlags();
    let active = true;
    setDetectedCurrency(detectCurrencyFromTimezone());
    fetchLiveGhsRates().then((rates) => {
      if (active) setLiveRates(rates);
    });
    return () => {
      active = false;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    if (initialDeniedAudit) {
      setDeniedAudit(initialDeniedAudit);
      if (initialDeniedAudit.email) {
        setEmail((prev) => prev || initialDeniedAudit.email);
        setLoginEmail((prev) => prev || initialDeniedAudit.email);
      }
      setViewMode('gate');
      scrollToPayButton();
    } else if (initialViewMode === 'login') {
      setViewMode('login');
    }
  }, [isOpen, initialDeniedAudit, initialViewMode]);

  // Pre-fill email from active phone session so 1-Tap Upgrade binds directly to this account
  useEffect(() => {
    if (!isOpen) return;
    const uEmail = currentUser?.email || currentProfile?.email || '';
    if (uEmail) {
      setEmail(uEmail);
      setLoginEmail((prev) => prev || uEmail);
    }
  }, [isOpen, currentUser, currentProfile]);

  const makeSafeTap = (fn: () => void) => ({
    onMouseDown: (e: React.MouseEvent) => {
      e.preventDefault();
    },
    onTouchStart: (e: React.TouchEvent) => {
      const t = e.touches[0];
      if (t) touchStartRef.current = { x: t.clientX, y: t.clientY };
    },
    onTouchEnd: (e: React.TouchEvent) => {
      const start = touchStartRef.current;
      const t = e.changedTouches[0];
      touchStartRef.current = null;
      if (start && t && (Math.abs(t.clientX - start.x) > 10 || Math.abs(t.clientY - start.y) > 10)) {
        return;
      }
      e.stopPropagation();
      touchHandledRef.current = Date.now();
      fn();
    },
    onClick: (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (Date.now() - touchHandledRef.current < 450) return;
      fn();
    },
  });

  const handleOpenCurrencyPicker = () => {
    if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setIsCurrencyPickerOpen(true);
  };

  const clearDeniedBanner = () => {
    setDeniedAudit(null);
  };

  const selectedMeta = getCurrencyMeta(selectedCurrency);
  const isForeignCurrency = selectedMeta.code !== 'GHS';
  const convertedPrice = formatConvertedPrice(BASE_PASS_AMOUNT_GHS, selectedMeta.code, liveRates);
  const detectedMeta = getCurrencyMeta(detectedCurrency);
  const displayPrice = isForeignCurrency ? convertedPrice.formattedValue : 'GH₵ 50.00';
  const displayPriceWithCode = isForeignCurrency ? convertedPrice.formattedWithCode : 'GH₵ 50.00';
  const syncedPriceLabel = displayPrice;

  const triggerPayment = () => {
    const payEmail =
      email.trim() ||
      currentUser?.email ||
      deniedAudit?.email ||
      'guest_' + Date.now() + '@horpal.com';
    const reference = `pass_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const finalGhs = appliedPromo ? Math.max(1, Number(appliedPromo.finalGhs || 50)) : 50;
    const amountPesewas = Math.round(finalGhs * 100);

    trackCheckoutIntent({
      pillar: 'pillar1',
      itemId: 'pillar1_lifetime_pass',
      itemName: 'Pillar 1 Lifetime Global Access Pass',
      amountGhs: finalGhs,
      paystackRef: reference,
      promoCode: appliedPromo?.code || null,
      email: payEmail,
      checkoutUrl: typeof window !== 'undefined' ? window.location.href : 'https://www.horpal.com',
    });

    setPaymentConfig({
      reference,
      email: payEmail,
      amount: amountPesewas,
      currency: 'GHS',
      publicKey: process.env.NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY || '',
      metadata: {
        payment_type: 'GLOBAL_CHAT_PASS',
        target_pillar: '1',
        amount_ghs: finalGhs,
        promo_code: appliedPromo?.code || '',
        discount_ghs: appliedPromo?.discountGhs || 0,
        viewed_currency: selectedMeta.code,
        viewed_estimate: convertedPrice.formattedWithCode,
      },
    });
  };

  useEffect(() => {
    if (paymentConfig) {
      initializePayment({
        onSuccess: async (ref: any) => {
          setIsVerifying(true);
          try {
            const referenceId = ref.reference || paymentConfig.reference;
            const res = await authFetch('/api/paystack/verify-global-pass', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                reference: referenceId,
                email: paymentConfig.email,
              }),
            });
            const data = await res.json();
            if (data.success) {
              clearDeniedBanner();
              const resolvedMail = data.email || paymentConfig.email || currentUser?.email || '';
              if (data.account_password && resolvedMail) {
                triggerActivatedCredentialsBanner(resolvedMail, data.account_password, 1);
                if (!currentUser?.id) {
                  try {
                    await supabase.auth.signInWithPassword({
                      email: resolvedMail,
                      password: data.account_password,
                    });
                  } catch {}
                }
              }
              if (currentUser?.id || data.userId) {
                savePhonePassport(currentUser?.id || data.userId, {
                  email: resolvedMail,
                  pillar1Paid: true,
                  pillar2Paid: Boolean(currentProfile?.has_paid_pillar2),
                  pillar3Paid: Boolean(currentProfile?.has_paid_pillar3),
                  pillar2ExpiresAt: currentProfile?.pillar2_expires_at || null,
                  pillar3ExpiresAt: currentProfile?.pillar3_expires_at || null,
                  pillar3Tier: currentProfile?.pillar3_tier || 'none',
                });
              }
              toast.success('Payment Verified! ✅ Welcome to Global Chat.');
              onSuccess(referenceId);
            } else {
              toast.error(data.error || 'Verification failed. Please contact support.');
            }
          } catch (e: any) {
            console.error('Pass verification error:', e);
            toast.error('Payment verification failed.');
          } finally {
            setIsVerifying(false);
            setPaymentConfig(null);
          }
        },
        onClose: () => {
          setPaymentConfig(null);
        },
      });
    }
  }, [paymentConfig, initializePayment, onSuccess]);

  const verifyPaidPassOrSack = async (authUser: any, fallbackEmail?: string) => {
    const candidateEmail = authUser?.email || fallbackEmail || 'your account';
    let verified;
    try {
      verified = await verifyPillarStatusFromServer(authUser.id, 1, candidateEmail);
    } catch {
      setLoginError('Could not verify your access right now. Please try again.');
      return;
    }

    if (verified.allowed) {
      clearDeniedBanner();
      toast.success('✅ Lifetime Global Chat Pass verified! Entering now...');
      if (onPaidLoginSuccess) {
        onPaidLoginSuccess(authUser, verified.entitlementRow);
      } else {
        onLoginClick();
      }
      return;
    }

    // PHASE 3: Instant Bounce-Back to Payment Screen with Haptic Feedback + Loud Red Warning Banner
    if (typeof window !== 'undefined' && typeof navigator !== 'undefined') {
      try {
        navigator.vibrate?.([200, 100, 200]);
      } catch {}
    }

    const blockedEmail = verified.email || candidateEmail;
    setDeniedAudit({ email: blockedEmail, entitlements: verified.entitlementRow });
    if (blockedEmail) {
      setEmail(blockedEmail);
    }
    setLoginPassword('');
    setViewMode('gate');
    scrollToPayButton();
    onUnpaidDenied?.(blockedEmail, verified.entitlementRow);
    toast.error(getBounceBackWarningMessage(1, blockedEmail), {
      duration: 6000,
    });
  };

  const handleInlineLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    const trimmedEmail = loginEmail.trim();
    if (!trimmedEmail || !loginPassword) {
      setLoginError('Please enter both your email and password.');
      return;
    }

    setIsLoggingIn(true);
    try {
      const cleanPw = loginPassword.trim();
      let { data: authData, error: authErr } = await supabase.auth.signInWithPassword({
        email: trimmedEmail,
        password: cleanPw,
      });

      if ((authErr || !authData?.user) && /^hp-\d{6}$/i.test(cleanPw)) {
        const retry = await supabase.auth.signInWithPassword({
          email: trimmedEmail,
          password: cleanPw.toUpperCase(),
        });
        authData = retry.data;
        authErr = retry.error;
      }

      if (authErr || !authData?.user) {
        const formatted = formatAuthError(authErr);
        setLoginError(formatted.message);
        setIsLoginUnconfirmed(formatted.isUnconfirmedEmail);
        return;
      }

      setIsLoginUnconfirmed(false);
      await verifyPaidPassOrSack(authData.user, trimmedEmail);
    } catch (err: any) {
      const formatted = formatAuthError(err);
      setLoginError(formatted.message);
      setIsLoginUnconfirmed(formatted.isUnconfirmedEmail);
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (isOAuthLoading) return;
    setLoginError(null);
    setIsOAuthLoading(true);
    setIsLoggingIn(true);
    const clearTimer = createOAuthSafetyTimeout(() => {
      setIsOAuthLoading(false);
      setIsLoggingIn(false);
      setLoginError(OAUTH_TIMEOUT_MESSAGE);
    }, 8000);
    try {
      const { error } = await startGoogleVerification(1);
      if (error) {
        clearTimer();
        setLoginError(error);
        setIsOAuthLoading(false);
        setIsLoggingIn(false);
      }
    } catch (err: any) {
      clearTimer();
      setLoginError(err?.message || 'Google Sign-In failed.');
      setIsOAuthLoading(false);
      setIsLoggingIn(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[200] flex items-start sm:items-center justify-center py-6 px-3 sm:p-4 bg-black/90 backdrop-blur-xl overflow-y-auto overscroll-contain">
      {/* Background cinematic aura */}
      <div className="fixed inset-0 pointer-events-none bg-gradient-to-tr from-amber-500/10 via-purple-600/5 to-emerald-500/10" />

      {/* Main Gate Card */}
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 15 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95 }}
        className="relative w-full max-w-4xl bg-[#09090F] border border-amber-500/30 rounded-3xl p-5 sm:p-8 shadow-[0_0_80px_rgba(245,158,11,0.25)] text-white my-auto overflow-hidden z-10"
      >
        {/* Close Button if optional */}
        {onClose && (
          <button
            type="button"
            {...makeSafeTap(onClose)}
            aria-label="Close access gate"
            className="absolute top-4 right-4 z-30 w-11 h-11 min-w-[44px] min-h-[44px] rounded-full bg-white/10 hover:bg-white/20 text-white/80 hover:text-white flex items-center justify-center transition cursor-pointer touch-manipulation"
          >
            <X size={20} />
          </button>
        )}

        {viewMode === 'login' ? (
          /* ================= INLINE PAID ACCOUNT LOGIN VIEW ================= */
          <div className="max-w-md mx-auto py-1">
            <button
              type="button"
              {...makeSafeTap(() => {
                setLoginError(null);
                setViewMode('gate');
              })}
              className="min-h-[40px] px-3.5 py-1.5 mb-5 rounded-full bg-white/[0.06] hover:bg-white/[0.1] border border-white/15 text-zinc-200 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer touch-manipulation transition"
            >
              <ArrowLeft size={14} />
              <span>Back to Lifetime Pass ({displayPrice})</span>
            </button>

            <div className="mb-5">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/[0.05] border border-white/10 text-[#F5C451] text-[10px] font-semibold uppercase tracking-[0.16em] mb-2.5">
                <ShieldCheck size={13} />
                Global Chat • Member Sign In
              </div>
              <h2 className="text-2xl font-semibold tracking-tight text-white">
                Log In to Your Account
              </h2>
              <p className="text-xs sm:text-sm text-zinc-400 mt-1">
                Sign in with your verified Global Chat Lifetime Pass account.
              </p>
            </div>

            {loginError && (
              <div className="mb-4 p-3.5 rounded-2xl bg-rose-500/12 border border-rose-500/40 text-rose-200 text-xs sm:text-sm font-medium space-y-2">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle size={16} className="text-rose-400 shrink-0 mt-0.5" />
                  <span>{loginError}</span>
                </div>
                {isLoginUnconfirmed && (
                  <button
                    type="button"
                    disabled={isResendingEmail}
                    onClick={async () => {
                      setIsResendingEmail(true);
                      const r = await resendConfirmationEmail(loginEmail);
                      setIsResendingEmail(false);
                      if (r.ok) toast.success(r.message);
                      else toast.error(r.message);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {isResendingEmail ? 'Sending...' : 'Resend Confirmation Email'}
                  </button>
                )}
              </div>
            )}

            <button
              type="button"
              disabled={isOAuthLoading || isLoggingIn}
              {...makeSafeTap(handleGoogleSignIn)}
              data-testid="pillar1-google-verify-btn"
              className="w-full min-h-[48px] py-3 px-5 rounded-2xl bg-white text-black font-semibold text-sm hover:bg-zinc-100 active:scale-[0.98] disabled:opacity-60 transition flex items-center justify-center gap-3 cursor-pointer touch-manipulation shadow-lg mb-4"
            >
              {isOAuthLoading ? (
                <Loader2 className="w-4 h-4 animate-spin text-black" />
              ) : (
                <GoogleLogoSvg className="w-5 h-5 shrink-0" />
              )}
              <span>{isOAuthLoading ? 'Redirecting to Google...' : 'Continue with Google'}</span>
            </button>

            <div className="flex items-center gap-3 my-4">
              <div className="h-px flex-1 bg-white/10" />
              <span className="text-[10px] font-medium text-zinc-500 uppercase tracking-widest">OR</span>
              <div className="h-px flex-1 bg-white/10" />
            </div>

            <form onSubmit={handleInlineLoginSubmit} className="space-y-3.5">
              <div>
                <label className="block text-[11px] font-medium text-zinc-400 uppercase tracking-wider mb-1.5">
                  Email
                </label>
                <div className="relative">
                  <Mail size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500" />
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    placeholder="you@example.com"
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    className="w-full min-h-[46px] pl-10 pr-4 py-2.5 rounded-xl bg-black/70 border border-white/15 text-white placeholder-zinc-500 text-base sm:text-sm focus:outline-none focus:border-[#F5C451] transition"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-zinc-400 uppercase tracking-wider mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <Lock size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    placeholder="Enter your password"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    className="w-full min-h-[46px] pl-10 pr-12 py-2.5 rounded-xl bg-black/70 border border-white/15 text-white placeholder-zinc-500 text-base sm:text-sm focus:outline-none focus:border-[#F5C451] transition"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer touch-manipulation"
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              <div className="flex justify-end -mt-1">
                <button
                  type="button"
                  onClick={async () => {
                    if (!loginEmail.trim()) {
                      setLoginError('Enter your email above first to receive a password reset link.');
                      return;
                    }
                    const { error } = await supabase.auth.resetPasswordForEmail(loginEmail.trim(), {
                      redirectTo: `${window.location.origin}/reset-password`,
                    });
                    if (error) setLoginError(formatAuthError(error).message);
                    else toast.success('Password reset link sent! Check your inbox.');
                  }}
                  className="text-xs text-[#F5C451] hover:underline cursor-pointer"
                >
                  Forgot Password?
                </button>
              </div>

              <button
                type="submit"
                disabled={isLoggingIn}
                className="w-full min-h-[48px] py-3 px-6 rounded-2xl bg-gradient-to-r from-[#F6E3A1] via-[#F5C451] to-[#C8962E] text-black font-bold text-sm hover:brightness-105 active:scale-[0.98] disabled:opacity-60 transition flex items-center justify-center gap-2 cursor-pointer touch-manipulation"
              >
                <LogIn size={16} />
                <span>{isLoggingIn && !isOAuthLoading ? 'Verifying Access...' : 'Sign In & Enter Global Chat →'}</span>
              </button>
            </form>

            <PaystackReferenceRecovery
              pillar={1}
              onRecovered={(result) => {
                clearDeniedBanner();
                toast.success('Receipt verified! Entering Global Chat...');
                if (onPaidLoginSuccess && result.entitlements) {
                  onPaidLoginSuccess(currentUser || { id: '', email: result.email }, result.entitlements);
                } else {
                  onSuccess(result.reference);
                }
              }}
            />
          </div>
        ) : (
          /* ================= ACTION-FIRST LIFETIME PASS GATE ================= */
          <div className="max-w-lg mx-auto">
            {/* Compact Luxury Header */}
            <div className="pr-10 mb-4">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.05] border border-white/10 text-[#F5C451] text-[10px] font-semibold uppercase tracking-[0.16em]">
                  <ShieldCheck size={12} />
                  Global Chat • Pillar 1
                </span>

                <button
                  type="button"
                  {...makeSafeTap(handleOpenCurrencyPicker)}
                  className="min-h-[30px] px-2.5 py-1 rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-white/15 text-zinc-200 text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer touch-manipulation transition"
                >
                  <span>{selectedMeta.flag}</span>
                  <span>{selectedMeta.code}</span>
                  <ChevronDown size={12} className="text-zinc-400" />
                </button>
              </div>

              <div className="flex items-baseline justify-between gap-3 flex-wrap">
                <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
                  Global Chat
                </h1>
                <div className="text-right">
                  <span className="text-xl sm:text-2xl font-bold text-[#F5C451]">
                    {displayPrice}
                  </span>
                  <span className="text-xs text-zinc-400 ml-1.5">Lifetime</span>
                </div>
              </div>
              <p className="text-xs sm:text-sm text-zinc-400 mt-1">
                Pay once for verified global messaging, live video, voice calls, and social discovery.
              </p>
            </div>

            {/* Active Phone Session / Switcher */}
            {(currentUser?.email || deniedAudit?.email) && (
              <PhoneSessionHeaderBar
                targetPillar={1}
                activeEmail={currentUser?.email || deniedAudit?.email}
                entitlements={deniedAudit?.entitlements ?? currentProfile}
                onSwitchAccount={async () => {
                  await signOutToSwitchAccount();
                  clearDeniedBanner();
                  setEmail('');
                  setLoginEmail('');
                  setLoginPassword('');
                }}
                onSelectSavedAccount={(savedEmail) => {
                  setEmail(savedEmail);
                  setLoginEmail(savedEmail);
                  setViewMode('login');
                }}
              />
            )}

            {/* Bounce-Back Warning Banner */}
            {deniedAudit && (
              <PillarAuditBanner
                pillar={1}
                email={deniedAudit.email || currentUser?.email || email || 'unknown account'}
                entitlements={deniedAudit.entitlements ?? currentProfile}
                isBounceBack={true}
                onSwitchAccount={async () => {
                  await signOutToSwitchAccount();
                  clearDeniedBanner();
                  setEmail('');
                  setLoginEmail('');
                  setLoginPassword('');
                }}
              />
            )}

            {/* PRIMARY ACTION CARD — IMMEDIATELY ABOVE THE FOLD */}
            <div
              ref={payButtonRef}
              className="rounded-2xl border border-white/12 bg-white/[0.03] p-4 sm:p-5 space-y-3"
            >
              <div>
                <label className="block text-[10px] font-medium text-zinc-400 uppercase tracking-widest mb-1.5">
                  {currentUser?.email
                    ? 'Active Account Email'
                    : 'Your Email for Instant Activation'}
                </label>
                <div className="relative">
                  <Mail size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" />
                  <input
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    placeholder="you@example.com"
                    value={email}
                    readOnly={Boolean(currentUser?.email)}
                    onChange={(e) => setEmail(e.target.value)}
                    className={`w-full min-h-[46px] pl-10 pr-4 py-2.5 rounded-xl border text-white placeholder-zinc-500 text-base sm:text-sm focus:outline-none transition ${
                      currentUser?.email
                        ? 'bg-emerald-950/25 border-emerald-500/35 text-emerald-200 font-medium cursor-not-allowed'
                        : 'bg-black/70 border-white/15 focus:border-[#F5C451]'
                    }`}
                  />
                </div>
              </div>

              <PromoCodeInput
                scope="pillar1"
                subtotalGhs={50}
                onApply={setAppliedPromo}
                formatGhsAmount={(g) =>
                  isForeignCurrency
                    ? formatConvertedPrice(g, selectedMeta.code, liveRates).formattedWithCode
                    : `GH₵ ${Number(g).toFixed(2)}`
                }
              />

              <button
                type="button"
                disabled={isVerifying}
                {...makeSafeTap(triggerPayment)}
                className="w-full min-h-[50px] py-3 px-6 rounded-2xl bg-gradient-to-r from-[#F6E3A1] via-[#F5C451] to-[#C8962E] text-black font-bold text-sm tracking-wide shadow-[0_12px_35px_rgba(245,196,81,0.28)] hover:brightness-105 active:scale-[0.98] disabled:opacity-60 transition flex items-center justify-center gap-2 cursor-pointer touch-manipulation"
              >
                <ShieldCheck size={17} className="text-black shrink-0" />
                <span>
                  {isVerifying
                    ? 'Activating Access...'
                    : `Unlock Access — ${
                        appliedPromo
                          ? isForeignCurrency
                            ? formatConvertedPrice(appliedPromo.finalGhs, selectedMeta.code, liveRates).formattedWithCode
                            : `GH₵ ${appliedPromo.finalGhs.toFixed(2)}`
                          : displayPriceWithCode
                      }`}
                </span>
              </button>

              <button
                type="button"
                disabled={isOAuthLoading || isLoggingIn}
                {...makeSafeTap(handleGoogleSignIn)}
                data-testid="pillar1-google-gate-btn"
                className="w-full min-h-[46px] py-2.5 px-5 rounded-2xl bg-white hover:bg-zinc-100 text-black font-semibold text-sm active:scale-[0.98] disabled:opacity-60 transition flex items-center justify-center gap-2.5 cursor-pointer touch-manipulation"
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
                  {...makeSafeTap(() => {
                    setLoginError(null);
                    setViewMode('login');
                  })}
                  className="text-zinc-200 hover:text-white font-medium inline-flex items-center gap-1.5 cursor-pointer touch-manipulation"
                >
                  <LogIn size={13} className="text-[#F5C451]" />
                  <span>Already Have an Account? Log In →</span>
                </button>

                <button
                  type="button"
                  {...makeSafeTap(() => setShowPreview(true))}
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

            {detectedCurrency !== 'GHS' && selectedCurrency !== detectedCurrency && (
              <div className="mt-3 text-center">
                <button
                  type="button"
                  {...makeSafeTap(() => setSelectedCurrency(detectedCurrency))}
                  className="text-[11px] text-zinc-400 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                >
                  <MapPin size={12} />
                  <span>Switch to {detectedMeta.code} ({detectedMeta.symbol})</span>
                </button>
              </div>
            )}

            {/* BELOW THE FOLD: Collapsible What's Included Grid */}
            <div className="mt-4">
              <button
                type="button"
                {...makeSafeTap(() => setShowFeatures((v) => !v))}
                className="w-full py-2.5 px-4 rounded-xl border border-white/[0.08] hover:border-white/15 bg-white/[0.02] text-xs font-medium text-zinc-300 flex items-center justify-between cursor-pointer touch-manipulation transition"
              >
                <span>What&apos;s Included</span>
                <ChevronDown
                  size={15}
                  className={`text-zinc-400 transition-transform ${showFeatures ? 'rotate-180' : ''}`}
                />
              </button>

              {showFeatures && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-3">
                  {VIP_FEATURES.map((feat, idx) => {
                    const Icon = feat.icon;
                    return (
                      <div
                        key={idx}
                        className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/[0.08] flex items-start gap-3"
                      >
                        <div className="w-8 h-8 rounded-xl bg-white/[0.05] border border-white/10 flex items-center justify-center text-[#F5C451] shrink-0">
                          <Icon size={15} strokeWidth={1.6} />
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-xs font-semibold text-white leading-snug">{feat.title}</h3>
                          <p className="text-[11px] text-zinc-400 leading-relaxed mt-0.5">{feat.desc}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </motion.div>

      {/* ==================== SEARCHABLE WORLDWIDE CURRENCY PICKER ==================== */}
      <WorldwideCurrencyPicker
        isOpen={isCurrencyPickerOpen}
        onClose={() => setIsCurrencyPickerOpen(false)}
        selectedCode={selectedCurrency}
        onSelect={(code) => setSelectedCurrency(code)}
        liveRates={liveRates}
      />

      {/* ==================== HYPER-REALISTIC LIVE APP PREVIEW MODAL ==================== */}
      <LiveAppPreviewModal
        isOpen={showPreview}
        onClose={() => setShowPreview(false)}
        priceLabel={syncedPriceLabel}
        onUnlockCheckout={() => {
          setShowPreview(false);
          setViewMode('gate');
          triggerPayment();
        }}
      />
    </div>
  );
}
