'use client';

import React, { useState, useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import {
  Sparkles,
  ShieldCheck,
  Eye,
  EyeOff,
  X,
  ArrowLeft,
  Mail,
  Lock,
  AlertTriangle,
  LogIn,
  ChevronDown,
  MapPin,
  Zap,
  Rocket,
  Crown,
  Check,
  User,
  Clock,
  Loader2,
} from 'lucide-react';
import { usePaystackPayment } from 'react-paystack';
import toast from 'react-hot-toast';
import { supabase } from '../../utils/supabase';
import { triggerActivatedCredentialsBanner } from './ActivatedCredentialsBanner';
import WorldwideCurrencyPicker from './WorldwideCurrencyPicker';
import Pillar3ShowroomModal from './Pillar3ShowroomModal';
import {
  detectCurrencyFromTimezone,
  fetchLiveGhsRates,
  formatConvertedPrice,
  getCurrencyMeta,
} from '../../utils/worldCurrencies';
import { syncAuthenticatedUserProfile } from './HorPalAuthGate';
import { hasActivePillar3Access } from '../../utils/pillar3Access';
import { authFetch } from '../../utils/authFetch';
import {
  auditAccount,
  EntitlementRow,
  getBounceBackWarningMessage,
  hasPillar3Access,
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
import { useCurrency } from '../CurrencyProvider';
import { HumanVerifyWidget, HumanVerifyResult } from '../HumanVerifyWidget';
import {
  formatAuthError,
  resendConfirmationEmail,
  createOAuthSafetyTimeout,
  OAUTH_TIMEOUT_MESSAGE,
} from '../../utils/authHelpers';
import { PromoCodeInput, type AppliedPromoInfo } from '../checkout/PromoCodeInput';
import { trackCheckoutIntent } from '@/lib/client/checkoutIntent';

export type Pillar3TierId = 'weekly' | 'pro' | 'premium';

export interface Pillar3TierOption {
  id: Pillar3TierId;
  name: string;
  shortLabel: string;
  amountGhs: number;
  pesewas: number;
  durationDays: number;
  periodLabel: string;
  badge: string;
  ribbon?: string;
  accentBorder: string;
  selectedBg: string;
  perks: string[];
}

export const PILLAR3_TIER_OPTIONS: Pillar3TierOption[] = [
  {
    id: 'weekly',
    name: 'Starter Weekly',
    shortLabel: '7 Days',
    amountGhs: 50,
    pesewas: 5000,
    durationDays: 7,
    periodLabel: '7 Days',
    badge: 'QUICK ACCESS • 7 DAYS',
    accentBorder: 'border-cyan-400/50 shadow-[0_0_30px_rgba(34,211,238,0.2)]',
    selectedBg: 'from-cyan-950/60 via-[#0B0D18] to-[#090A12]',
    perks: [
      'Full Instant Access to HorPal AI Studio for 7 Days',
      '24/7 Ultra-Fast Neural Chat & Question Answering',
      'Smart Code Generator, Essay Writer & Business Copywriter',
      'Real-Time 7-Day Countdown Timer',
    ],
  },
  {
    id: 'pro',
    name: 'Pro Monthly',
    shortLabel: '30 Days',
    amountGhs: 100,
    pesewas: 10000,
    durationDays: 30,
    periodLabel: '30 Days',
    badge: 'PRO STUDIO • 30 DAYS',
    ribbon: 'MOST POPULAR • SAVE 50%',
    accentBorder: 'border-cyan-400 ring-2 ring-amber-400/40 shadow-[0_0_45px_rgba(34,211,238,0.35)]',
    selectedBg: 'from-cyan-950/80 via-indigo-950/60 to-amber-950/30',
    perks: [
      'Everything in Weekly for a Full 30 Days',
      'Deep Reasoning & Advanced Math/Coding Architecture Mode',
      'Multi-Format Document, Exam & Strategy Breakdown',
      'Priority Zero-Queue Neural Response Speed',
      'Pro AI Studio Badge + 30-Day Live Countdown Timer',
    ],
  },
  {
    id: 'premium',
    name: 'Annual VIP',
    shortLabel: '365 Days',
    amountGhs: 200,
    pesewas: 20000,
    durationDays: 365,
    periodLabel: '365 Days',
    badge: 'VIP CROWN • 365 DAYS',
    ribbon: 'BEST VALUE • SAVE 92%',
    accentBorder: 'border-amber-400 ring-2 ring-amber-400/40 shadow-[0_0_45px_rgba(245,158,11,0.35)]',
    selectedBg: 'from-amber-950/80 via-purple-950/50 to-[#090A12]',
    perks: [
      'Unlimited Full-Year Access (365 Days) to HorPal AI Studio',
      'Executive AI Persona Switcher (Software Architect, Wealth Strategist, Business Analyst, Marketing Director)',
      'One-Click Export Responses to Clean Markdown / Code / Study Sheets',
      'VIP Gold Crown Status & Priority Access to All New AI Models',
      '365-Day Live Countdown Timer',
    ],
  },
];

const QUICK_CURRENCY_CHIPS = [
  { code: 'GHS', flag: '🇬🇭' },
  { code: 'USD', flag: '🇺🇸' },
  { code: 'NGN', flag: '🇳🇬' },
  { code: 'GBP', flag: '🇬🇧' },
  { code: 'EUR', flag: '🇪🇺' },
  { code: 'KES', flag: '🇰🇪' },
  { code: 'ZAR', flag: '🇿🇦' },
  { code: 'XOF', flag: '🇨🇮' },
  { code: 'CAD', flag: '🇨🇦' },
];

export { hasActivePillar3Access };

interface DeniedAuditState {
  email: string;
  entitlements: EntitlementRow | null;
}

interface Pillar3AccessGateProps {
  isOpen: boolean;
  onClose?: () => void;
  currentUser?: any;
  currentProfile?: any;
  currentEntitlements?: EntitlementRow | null;
  initialDeniedAudit?: DeniedAuditState | null;
  expiredMessage?: string | null;
  isUpgradeMode?: boolean;
  onAccessGranted: (user: any, updatedProfile: any) => void;
}

export default function Pillar3AccessGate({
  isOpen,
  onClose,
  currentUser,
  currentProfile,
  currentEntitlements,
  initialDeniedAudit,
  expiredMessage,
  isUpgradeMode = false,
  onAccessGranted,
}: Pillar3AccessGateProps) {
  const [viewMode, setViewMode] = useState<'gate' | 'login' | 'setup_account'>('gate');
  const [selectedTier, setSelectedTier] = useState<Pillar3TierId>('pro');
  const [email, setEmail] = useState('');
  const [showShowroom, setShowShowroom] = useState(false);
  const [showPlans, setShowPlans] = useState(false);
  const [paymentConfig, setPaymentConfig] = useState<any>(null);
  const [isVerifying, setIsVerifying] = useState(false);

  // Verified Pass State for Post-Payment Account Binding (when user pays before logging in)
  const [verifiedPassReceipt, setVerifiedPassReceipt] = useState<{
    reference: string;
    email: string;
    planTier: Pillar3TierId;
    amountGhs: number;
    durationDays: number;
  } | null>(null);

  // Post-Payment Setup Form State
  const [setupMode, setSetupMode] = useState<'signup' | 'existing_login'>('signup');
  const [setupFirstName, setSetupFirstName] = useState('');
  const [setupLastName, setSetupLastName] = useState('');
  const [setupUsername, setSetupUsername] = useState('');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupError, setSetupError] = useState<string | null>(null);
  const [isBindingAccount, setIsBindingAccount] = useState(false);

  // Inline Login State
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [isOAuthLoading, setIsOAuthLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [appliedPromo, setAppliedPromo] = useState<AppliedPromoInfo | null>(null);

  // Forensic 3-Pillar Audit State (Phase 5)
  const [deniedAudit, setDeniedAudit] = useState<DeniedAuditState | null>(null);

  // Worldwide Currency Converter State (synced to global USD-first CurrencyProvider)
  const { currency: selectedCurrency, setCurrency: setSelectedCurrency, rates: globalRates } = useCurrency();
  const [liveRates, setLiveRates] = useState<Record<string, number> | null>(globalRates);
  const [detectedCurrency, setDetectedCurrency] = useState<string>('USD');
  const [isCurrencyPickerOpen, setIsCurrencyPickerOpen] = useState(false);
  const [isLoginUnconfirmed, setIsLoginUnconfirmed] = useState(false);
  const [humanCheck, setHumanCheck] = useState<HumanVerifyResult>({
    verified: false,
    passToken: null,
    turnstileToken: null,
    honeypot: '',
  });
  const [shieldResetSignal, setShieldResetSignal] = useState(0);

  const paySectionRef = useRef<HTMLDivElement | null>(null);
  const touchHandledRef = useRef(0);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const initializePayment = usePaystackPayment(
    paymentConfig || {
      publicKey: process.env.NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY || '',
      email: 'user@horpal.com',
      amount: 10000,
    }
  );

  const scrollToPaySection = () => {
    setTimeout(() => {
      paySectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 120);
  };

  // Pre-fill email & audit badge if user is already logged in without Pillar 3 access
  useEffect(() => {
    if (!isOpen) return;
    purgeLegacyAccessFlags();

    const uEmail =
      initialDeniedAudit?.email || currentUser?.email || currentProfile?.email || '';
    if (uEmail) {
      setEmail((prev) => prev || uEmail);
      setLoginEmail((prev) => prev || uEmail);
    }

    if (!isUpgradeMode) {
      const liveEnt = (currentEntitlements || currentProfile) as EntitlementRow | null;
      if (initialDeniedAudit && !hasPillar3Access(initialDeniedAudit.entitlements)) {
        setDeniedAudit(initialDeniedAudit);
      } else if (currentUser && !hasPillar3Access(liveEnt)) {
        setDeniedAudit({
          email: uEmail || 'your account',
          entitlements: liveEnt || null,
        });
      }
    }
  }, [
    isOpen,
    currentUser,
    currentProfile,
    currentEntitlements,
    initialDeniedAudit,
    isUpgradeMode,
  ]);

  // Load live exchange rates + detect local currency
  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setDetectedCurrency(detectCurrencyFromTimezone());
    fetchLiveGhsRates().then((rates) => {
      if (active) setLiveRates(rates);
    });
    return () => {
      active = false;
    };
  }, [isOpen]);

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

  const clearDeniedAudit = () => {
    setDeniedAudit(null);
  };

  const activeTierObj =
    PILLAR3_TIER_OPTIONS.find((t) => t.id === selectedTier) || PILLAR3_TIER_OPTIONS[1];
  const selectedMeta = getCurrencyMeta(selectedCurrency);
  const isForeignCurrency = selectedMeta.code !== 'GHS';
  const activeTierConverted = formatConvertedPrice(
    activeTierObj.amountGhs,
    selectedMeta.code,
    liveRates
  );
  const detectedMeta = getCurrencyMeta(detectedCurrency);

  const triggerPayment = () => {
    const payEmail =
      email.trim() ||
      currentUser?.email ||
      deniedAudit?.email ||
      `ai_member_${Date.now()}@horpal.com`;

    if (!email.trim() && !currentUser?.email) {
      toast.error('Please enter your Email (Gmail) address for instant pass activation.');
      return;
    }

    const reference = `p3_${selectedTier}_${Date.now()}_${Math.random()
      .toString(36)
      .substring(2, 7)}`;
    const finalGhs = appliedPromo
      ? Math.max(1, Number(appliedPromo.finalGhs || activeTierObj.amountGhs))
      : activeTierObj.amountGhs;
    const amountPesewas = Math.round(finalGhs * 100);

    trackCheckoutIntent({
      pillar: 'pillar3',
      itemId: `pillar3_${selectedTier}`,
      itemName: `HorPal AI Studio — ${activeTierObj.name}`,
      amountGhs: finalGhs,
      paystackRef: reference,
      promoCode: appliedPromo?.code || null,
      email: payEmail,
      checkoutUrl: typeof window !== 'undefined' ? window.location.href : 'https://www.horpal.com/horpal-ai',
    });

    setPaymentConfig({
      reference,
      email: payEmail,
      amount: amountPesewas,
      currency: 'GHS',
      publicKey: process.env.NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY || '',
      metadata: {
        payment_type: 'PILLAR3_AI_STUDIO_PASS',
        target_pillar: '3',
        plan_tier: selectedTier,
        amount_ghs: finalGhs,
        promo_code: appliedPromo?.code || '',
        discount_ghs: appliedPromo?.discountGhs || 0,
        duration_days: activeTierObj.durationDays,
        viewed_currency: selectedMeta.code,
        viewed_estimate: activeTierConverted.formattedWithCode,
      },
    });
  };

  useEffect(() => {
    if (!paymentConfig) return;

    initializePayment({
      onSuccess: async (ref: any) => {
        setIsVerifying(true);
        try {
          const referenceId = ref?.reference || paymentConfig.reference;
          const res = await authFetch('/api/pillar3/verify-pass', {
            method: 'POST',
            body: JSON.stringify({
              reference: referenceId,
              email: paymentConfig.email,
              planTier: selectedTier,
            }),
          });
          const data = await res.json();

          if (!res.ok || !data.success) {
            toast.error(data.error || 'Payment verification failed. Please contact support.');
            return;
          }

          clearDeniedAudit();
          const resolvedEmail = data.email || paymentConfig.email || currentUser?.email || '';
          if (data.account_password && resolvedEmail) {
            triggerActivatedCredentialsBanner(resolvedEmail, data.account_password, 3);
          }

          // Case 1: User is already logged in -> audit live Supabase DB & enter Pillar 3 ONLY if verified
          if (currentUser?.id) {
            const liveEnt = await auditAccount(currentUser.id, resolvedEmail).catch(
              () => null
            );
            const liveProfile = liveEnt
              ? { ...(currentProfile || {}), ...liveEnt, account_password: data.account_password || (currentProfile as any)?.account_password }
              : currentProfile;

            if (!hasPillar3Access(liveEnt) && !data.has_paid_pillar3) {
              toast.error('Payment recorded — finalizing your HorPal access now...');
              return;
            }

            toast.success(
              `🎉 ${activeTierObj.name} Activated! Welcome to HorPal AI Studio.`
            );
            onAccessGranted(currentUser, liveProfile);
          } else if (data.account_password && resolvedEmail) {
            // Auto-sign-in with the newly generated/synced account_password so buyer enters Pillar 3 immediately!
            const { data: signInData, error: signInErr } =
              await supabase.auth.signInWithPassword({
                email: resolvedEmail,
                password: data.account_password,
              });
            if (!signInErr && signInData?.user) {
              const liveEnt = await auditAccount(signInData.user.id, resolvedEmail).catch(
                () => null
              );
              onAccessGranted(signInData.user, {
                ...(liveEnt || {}),
                id: signInData.user.id,
                email: resolvedEmail,
                account_password: data.account_password,
                has_paid_pillar3: true,
                pillar3_tier: data.pillar3_tier || selectedTier,
                pillar3_expires_at: data.pillar3_expires_at,
                pillar3_paystack_ref: referenceId,
              });
              return;
            }
            setVerifiedPassReceipt({
              reference: referenceId,
              email: paymentConfig.email,
              planTier: selectedTier,
              amountGhs: activeTierObj.amountGhs,
              durationDays: activeTierObj.durationDays,
            });
            setEmail(paymentConfig.email);
            setSetupPassword(data.account_password);
            setViewMode('setup_account');
          } else {
            // Case 2: User is not logged in yet -> show inline Create Account / Complete Setup form
            setVerifiedPassReceipt({
              reference: referenceId,
              email: paymentConfig.email,
              planTier: selectedTier,
              amountGhs: activeTierObj.amountGhs,
              durationDays: activeTierObj.durationDays,
            });
            setEmail(paymentConfig.email);
            setViewMode('setup_account');
            toast.success(
              '✅ Payment Verified! Complete your quick account setup below to enter HorPal AI Studio.'
            );
          }
        } catch (err: any) {
          console.error('Pillar 3 pass verification error:', err);
          toast.error('Unable to verify payment right now.');
        } finally {
          setIsVerifying(false);
          setPaymentConfig(null);
        }
      },
      onClose: () => {
        setPaymentConfig(null);
      },
    });
  }, [
    paymentConfig,
    initializePayment,
    currentUser,
    currentProfile,
    selectedTier,
    activeTierObj,
    onAccessGranted,
  ]);

  const verifyPillar3LoginOrSack = async (authUser: any, fallbackEmail?: string) => {
    const cleanEmail = (authUser?.email || fallbackEmail || '').trim();
    const verified = await verifyPillarStatusFromServer(authUser.id, 3, cleanEmail);

    if (verified.allowed) {
      clearDeniedAudit();
      toast.success('✅ Pillar 3 AI Studio Pass verified! Entering now...');
      onAccessGranted(authUser, verified.entitlementRow);
      return;
    }

    // PHASE 3: Instant Bounce-Back to Payment Screen with Haptic Feedback + Loud Red Warning Banner
    if (typeof window !== 'undefined' && typeof navigator !== 'undefined') {
      try {
        navigator.vibrate?.([200, 100, 200]);
      } catch {}
    }

    const resolvedEmail = verified.email || cleanEmail || 'your account';
    setDeniedAudit({
      email: resolvedEmail,
      entitlements: verified.entitlementRow,
    });
    if (resolvedEmail) setEmail(resolvedEmail);
    setLoginPassword('');
    setViewMode('gate');
    toast.error(getBounceBackWarningMessage(3, resolvedEmail), { duration: 6000 });
    scrollToPaySection();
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
      await syncAuthenticatedUserProfile(authData.user);
      await verifyPillar3LoginOrSack(authData.user, trimmedEmail);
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
      const { error } = await startGoogleVerification(3);
      if (error) throw error;
    } catch (err: any) {
      clearTimer();
      setLoginError(formatAuthError(err).message);
      setIsOAuthLoading(false);
      setIsLoggingIn(false);
    }
  };

  const handlePostPaymentBindSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifiedPassReceipt) return;
    setSetupError(null);
    setIsBindingAccount(true);

    try {
      const targetEmail = (email.trim() || verifiedPassReceipt.email).toLowerCase();
      let authedUser: any = null;

      if (setupMode === 'signup') {
        const cleanFirst = setupFirstName.trim();
        const cleanLast = setupLastName.trim();
        const cleanUsername =
          setupUsername.trim().replace(/^@+/, '') || targetEmail.split('@')[0];

        if (!cleanFirst || !cleanLast) {
          throw new Error('Please enter your First Name and Last Name.');
        }
        if (setupPassword.length < 6) {
          throw new Error('Password must be at least 6 characters.');
        }
        if (!humanCheck.verified || !humanCheck.passToken) {
          throw new Error('Please complete the human verification shield before creating your account.');
        }

        const checkRes = await fetch('/api/auth/signup-check', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'p3_signup',
            email: targetEmail,
            humanPassToken: humanCheck.passToken,
            website_url: humanCheck.honeypot,
          }),
        });
        const checkData = await checkRes.json().catch(() => ({}));
        if (!checkRes.ok || !checkData?.success) {
          setShieldResetSignal((s) => s + 1);
          throw new Error(checkData?.error || 'Security verification failed. Please retry.');
        }

        const fullName = `${cleanFirst} ${cleanLast}`.trim();
        const { data: signUpData, error: signUpErr } = await supabase.auth.signUp({
          email: targetEmail,
          password: setupPassword,
          options: {
            emailRedirectTo: `${window.location.origin}/auth/callback?next=/horpal-ai`,
            captchaToken: humanCheck.turnstileToken || undefined,
            data: {
              full_name: fullName,
              first_name: cleanFirst,
              last_name: cleanLast,
              username: cleanUsername,
              profile_completed: true,
            },
          },
        });

        if (signUpErr) {
          // If user already exists, try signing in directly
          if (signUpErr.message?.toLowerCase().includes('already registered')) {
            const { data: signInData, error: signInErr } =
              await supabase.auth.signInWithPassword({
                email: targetEmail,
                password: setupPassword,
              });
            if (signInErr || !signInData?.user) {
              setSetupMode('existing_login');
              throw new Error(
                'This email already has an account. Enter your existing account password to bind your new Pillar 3 pass.'
              );
            }
            authedUser = signInData.user;
          } else {
            throw signUpErr;
          }
        } else {
          authedUser = signUpData?.user;
          if (!signUpData?.session) {
            const { data: autoLogin } = await supabase.auth.signInWithPassword({
              email: targetEmail,
              password: setupPassword,
            });
            if (autoLogin?.user) authedUser = autoLogin.user;
          }
        }
      } else {
        const { data: signInData, error: signInErr } = await supabase.auth.signInWithPassword({
          email: targetEmail,
          password: setupPassword,
        });
        if (signInErr || !signInData?.user) {
          throw new Error(signInErr?.message || 'Invalid email or password.');
        }
        authedUser = signInData.user;
      }

      if (!authedUser?.id) {
        throw new Error('Could not establish authenticated session. Please sign in.');
      }

      await syncAuthenticatedUserProfile(authedUser);

      // Bind the verified Pillar 3 pass strictly to Pillar 3 via hardened server API
      const bindRes = await authFetch('/api/pillar3/verify-pass', {
        method: 'POST',
        body: JSON.stringify({
          reference: verifiedPassReceipt.reference,
          email: targetEmail,
          planTier: verifiedPassReceipt.planTier,
        }),
      });
      await bindRes.json().catch(() => ({}));

      const liveEnt = await auditAccount(authedUser.id, targetEmail).catch(() => null);
      if (!hasPillar3Access(liveEnt)) {
        throw new Error('Pass verified, please use Paystack Reference Recovery below to bind your receipt.');
      }

      toast.success('🚀 Account bound & Pillar 3 AI Studio unlocked!');
      onAccessGranted(authedUser, liveEnt);
    } catch (err: any) {
      setSetupError(err?.message || 'Failed to complete setup.');
    } finally {
      setIsBindingAccount(false);
    }
  };

  if (!isOpen) return null;

  const activeTierPrice = isForeignCurrency
    ? activeTierConverted.formattedValue
    : `GH₵ ${activeTierObj.amountGhs.toFixed(2)}`;
  const activeTierPriceWithCode = isForeignCurrency
    ? activeTierConverted.formattedWithCode
    : `GH₵ ${activeTierObj.amountGhs.toFixed(2)}`;
  const ctaButtonText = `Unlock HorPal AI — ${activeTierPriceWithCode}`;

  return (
    <div className="fixed inset-0 z-[210] flex items-start sm:items-center justify-center py-4 px-3 sm:p-5 bg-black/92 backdrop-blur-2xl overflow-y-auto overscroll-contain">
      {/* Ambient Neural Glows */}
      <div className="fixed inset-0 pointer-events-none bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-cyan-500/10 via-purple-600/6 to-transparent" />

      <motion.div
        initial={{ opacity: 0, scale: 0.97, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96 }}
        className={`relative w-full ${
          showPlans && viewMode === 'gate' ? 'max-w-4xl' : 'max-w-lg'
        } bg-[#07080E] border border-cyan-500/25 rounded-3xl p-5 sm:p-7 shadow-[0_24px_90px_rgba(0,0,0,0.9)] text-white my-auto overflow-hidden z-10 transition-all duration-200`}
      >
        {/* Optional Close Button */}
        {onClose && (
          <button
            type="button"
            {...makeSafeTap(onClose)}
            aria-label="Close Pillar 3 gate"
            className="absolute top-4 right-4 z-30 w-10 h-10 min-w-[40px] min-h-[40px] rounded-full bg-white/[0.08] hover:bg-white/15 text-white/80 hover:text-white flex items-center justify-center transition cursor-pointer touch-manipulation"
          >
            <X size={18} />
          </button>
        )}

        {viewMode === 'setup_account' && verifiedPassReceipt ? (
          /* ================= POST-PAYMENT INLINE ACCOUNT BINDING VIEW ================= */
          <div className="max-w-md mx-auto py-2">
            <div className="mb-5 text-center">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 text-[11px] font-semibold uppercase tracking-wider mb-3">
                <ShieldCheck size={14} className="text-emerald-400" />
                Payment Confirmed • Ref #{verifiedPassReceipt.reference.slice(-8)}
              </div>
              <h2 className="text-2xl font-semibold text-white mb-1.5">
                Complete Setup for HorPal AI
              </h2>
              <p className="text-xs sm:text-sm text-zinc-400">
                Your{' '}
                <span className="text-amber-300 font-semibold uppercase">
                  {verifiedPassReceipt.planTier} Pass ({verifiedPassReceipt.durationDays} Days)
                </span>{' '}
                is verified. Create your login or bind to your existing account below.
              </p>
            </div>

            <div className="flex w-full bg-white/5 p-1 rounded-xl mb-5 border border-white/10">
              <button
                type="button"
                onClick={() => {
                  setSetupMode('signup');
                  setSetupError(null);
                }}
                className={`flex-1 py-2 text-xs font-semibold rounded-lg transition cursor-pointer ${
                  setupMode === 'signup'
                    ? 'bg-cyan-400 text-black shadow'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                Create New Account
              </button>
              <button
                type="button"
                onClick={() => {
                  setSetupMode('existing_login');
                  setSetupError(null);
                }}
                className={`flex-1 py-2 text-xs font-semibold rounded-lg transition cursor-pointer ${
                  setupMode === 'existing_login'
                    ? 'bg-cyan-400 text-black shadow'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                Use Existing Account
              </button>
            </div>

            {setupError && (
              <div className="mb-4 p-3.5 rounded-2xl bg-rose-500/12 border border-rose-500/40 text-rose-200 text-xs sm:text-sm font-medium flex items-start gap-2.5">
                <AlertTriangle size={16} className="text-rose-400 shrink-0 mt-0.5" />
                <span>{setupError}</span>
              </div>
            )}

            <form onSubmit={handlePostPaymentBindSubmit} className="space-y-3.5">
              {setupMode === 'signup' && (
                <>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[10px] font-medium text-zinc-400 uppercase mb-1">
                        First Name
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="First Name"
                        value={setupFirstName}
                        onChange={(e) => setSetupFirstName(e.target.value)}
                        className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-black/70 border border-white/15 text-white text-base sm:text-sm focus:outline-none focus:border-cyan-400"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-medium text-zinc-400 uppercase mb-1">
                        Last Name
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="Last Name"
                        value={setupLastName}
                        onChange={(e) => setSetupLastName(e.target.value)}
                        className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-black/70 border border-white/15 text-white text-base sm:text-sm focus:outline-none focus:border-cyan-400"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[10px] font-medium text-zinc-400 uppercase mb-1">
                      Username (@handle)
                    </label>
                    <div className="relative">
                      <User
                        size={15}
                        className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400"
                      />
                      <input
                        type="text"
                        required
                        placeholder="yourhandle"
                        value={setupUsername}
                        onChange={(e) => setSetupUsername(e.target.value)}
                        className="w-full min-h-[44px] pl-9 pr-4 py-2 rounded-xl bg-black/70 border border-white/15 text-white text-base sm:text-sm focus:outline-none focus:border-cyan-400"
                      />
                    </div>
                  </div>
                </>
              )}

              <div>
                <label className="block text-[10px] font-medium text-zinc-400 uppercase mb-1">
                  Verified Pass Email
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-black/70 border border-white/15 text-white text-base sm:text-sm focus:outline-none focus:border-cyan-400"
                />
              </div>

              <div>
                <label className="block text-[10px] font-medium text-zinc-400 uppercase mb-1">
                  {setupMode === 'signup' ? 'Create Password (min 6 chars)' : 'Account Password'}
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  placeholder="••••••••"
                  value={setupPassword}
                  onChange={(e) => setSetupPassword(e.target.value)}
                  className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-black/70 border border-white/15 text-white text-base sm:text-sm focus:outline-none focus:border-cyan-400"
                />
              </div>

              {setupMode === 'signup' && (
                <HumanVerifyWidget
                  action="p3_signup"
                  email={email}
                  resetSignal={shieldResetSignal}
                  onChange={setHumanCheck}
                />
              )}

              <button
                type="submit"
                disabled={isBindingAccount || (setupMode === 'signup' && !humanCheck.verified)}
                className="w-full min-h-[48px] py-3 px-6 rounded-2xl bg-gradient-to-r from-cyan-400 via-blue-500 to-cyan-400 text-black font-bold text-sm tracking-wide hover:brightness-105 active:scale-[0.98] disabled:opacity-60 transition cursor-pointer"
              >
                {isBindingAccount
                  ? 'Activating HorPal AI...'
                  : 'Complete Setup & Enter HorPal AI →'}
              </button>
            </form>
          </div>
        ) : viewMode === 'login' ? (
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
              <span>Back to HorPal AI Plans</span>
            </button>

            <div className="mb-5">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/[0.05] border border-white/10 text-cyan-300 text-[10px] font-semibold uppercase tracking-[0.16em] mb-2.5">
                <ShieldCheck size={13} />
                HorPal AI • Member Sign In
              </div>
              <h2 className="text-2xl font-semibold tracking-tight text-white">
                Log In to HorPal AI
              </h2>
              <p className="text-xs sm:text-sm text-zinc-400 mt-1">
                Sign in with your active HorPal AI account to continue.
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
                    onClick={async () => {
                      const r = await resendConfirmationEmail(loginEmail);
                      if (r.ok) toast.success(r.message);
                      else toast.error(r.message);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-amber-500/20 border border-amber-400/40 text-amber-200 text-[11px] font-semibold cursor-pointer"
                  >
                    Resend Confirmation Email
                  </button>
                )}
              </div>
            )}

            <button
              type="button"
              disabled={isOAuthLoading || isLoggingIn}
              {...makeSafeTap(handleGoogleSignIn)}
              data-testid="pillar3-google-verify-btn"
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
                    className="w-full min-h-[46px] pl-10 pr-4 py-2.5 rounded-xl bg-black/70 border border-white/15 text-white placeholder-zinc-500 text-base sm:text-sm focus:outline-none focus:border-cyan-400 transition"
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
                    className="w-full min-h-[46px] pl-10 pr-12 py-2.5 rounded-xl bg-black/70 border border-white/15 text-white placeholder-zinc-500 text-base sm:text-sm focus:outline-none focus:border-cyan-400 transition"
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

              <button
                type="submit"
                disabled={isLoggingIn}
                className="w-full min-h-[48px] py-3 px-6 rounded-2xl bg-gradient-to-r from-cyan-400 to-blue-500 text-black font-bold text-sm tracking-wide hover:brightness-105 active:scale-[0.98] disabled:opacity-60 transition flex items-center justify-center gap-2 cursor-pointer touch-manipulation"
              >
                <LogIn size={16} />
                <span>
                  {isLoggingIn && !isOAuthLoading ? 'Verifying Access...' : 'Sign In & Enter HorPal AI →'}
                </span>
              </button>
            </form>

            <PaystackReferenceRecovery
              pillar={3}
              onRecovered={async (res) => {
                if (res.entitlements && hasPillar3Access(res.entitlements)) {
                  const { data: sessData } = await supabase.auth.getSession();
                  if (sessData?.session?.user) {
                    clearDeniedAudit();
                    toast.success('Receipt verified! Unlocking HorPal AI...');
                    onAccessGranted(sessData.session.user, res.entitlements);
                  }
                }
              }}
            />
          </div>
        ) : (
          /* ================= ACTION-FIRST HORPAL AI GATE ================= */
          <div className="space-y-4">
            {/* Compact Header */}
            <div className="pr-10 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-cyan-500/10 border border-cyan-400/25 text-cyan-300 text-[10px] font-semibold uppercase tracking-[0.16em]">
                  <Sparkles size={12} />
                  HorPal AI • Pillar 3
                </span>

                <button
                  type="button"
                  {...makeSafeTap(handleOpenCurrencyPicker)}
                  className="h-8 px-2.5 rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-white/15 text-zinc-200 text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer touch-manipulation transition"
                >
                  <span>{selectedMeta.flag}</span>
                  <span>{selectedMeta.code}</span>
                  <ChevronDown size={12} className="text-zinc-400" />
                </button>
              </div>

              <div className="flex items-baseline justify-between gap-3 flex-wrap pt-0.5">
                <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
                  {isUpgradeMode ? 'Extend HorPal AI' : 'HorPal AI'}
                </h1>
                <div className="text-right">
                  <span className="text-xl sm:text-2xl font-bold text-cyan-300">
                    {activeTierPrice}
                  </span>
                  <span className="text-xs text-zinc-400 ml-1">/ {activeTierObj.shortLabel}</span>
                </div>
              </div>
              <p className="text-xs sm:text-sm text-zinc-400">
                Next-gen reasoning, code architecture, business strategy, and creative AI studio.
              </p>
            </div>

            {/* Auto-Expiry Alert Banner */}
            {expiredMessage && (
              <div className="p-3.5 rounded-2xl bg-amber-950/80 border border-amber-400/60 text-amber-100 flex items-start gap-2.5">
                <Clock size={18} className="text-amber-400 shrink-0 mt-0.5" />
                <div className="text-xs font-medium leading-relaxed">{expiredMessage}</div>
              </div>
            )}

            {/* Smart Time-Stacking Banner when Extending/Upgrading */}
            {isUpgradeMode && (
              <div className="p-3 rounded-2xl bg-emerald-950/60 border border-emerald-400/35 text-emerald-100 text-xs font-medium flex items-center gap-2">
                <Zap size={15} className="text-emerald-400 shrink-0" />
                <span>Adding a plan stacks directly onto your remaining active time.</span>
              </div>
            )}

            {/* Active Phone Session / Switcher */}
            {(currentUser?.email || deniedAudit?.email) && !isUpgradeMode && (
              <PhoneSessionHeaderBar
                targetPillar={3}
                activeEmail={currentUser?.email || deniedAudit?.email}
                entitlements={deniedAudit?.entitlements ?? currentProfile}
                onSwitchAccount={async () => {
                  await signOutToSwitchAccount();
                  clearDeniedAudit();
                  setEmail('');
                  setLoginEmail('');
                  toast.success('Signed out. Enter or choose another account.');
                }}
                onSelectSavedAccount={(savedEmail) => {
                  setEmail(savedEmail);
                  setLoginEmail(savedEmail);
                  setViewMode('login');
                }}
              />
            )}

            {/* Bounce-Back Warning Banner */}
            {deniedAudit && !isUpgradeMode && (
              <PillarAuditBanner
                pillar={3}
                email={deniedAudit.email}
                entitlements={deniedAudit.entitlements}
                isBounceBack={true}
                onSwitchAccount={async () => {
                  await signOutToSwitchAccount();
                  clearDeniedAudit();
                  setEmail('');
                  setLoginEmail('');
                  toast.success('Signed out. Enter or choose another account.');
                }}
              />
            )}

            {/* COMPACT 3-TIER SEGMENTED PICKER — PURE ACTIVE CURRENCY */}
            <div className="grid grid-cols-3 gap-2">
              {PILLAR3_TIER_OPTIONS.map((tier) => {
                const isSelected = selectedTier === tier.id;
                const converted = formatConvertedPrice(tier.amountGhs, selectedMeta.code, liveRates);
                const tierPrice = isForeignCurrency
                  ? converted.formattedValue
                  : `GH₵ ${tier.amountGhs.toFixed(0)}`;
                return (
                  <button
                    key={tier.id}
                    type="button"
                    {...makeSafeTap(() => setSelectedTier(tier.id))}
                    className={`relative rounded-2xl p-2.5 sm:p-3 text-center border transition cursor-pointer touch-manipulation ${
                      isSelected
                        ? 'bg-cyan-500/15 border-cyan-400 shadow-[0_0_20px_rgba(34,211,238,0.18)]'
                        : 'bg-white/[0.03] border-white/10 hover:border-white/25'
                    }`}
                  >
                    {tier.id === 'pro' && (
                      <span className="absolute -top-2 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full bg-cyan-400 text-black text-[9px] font-bold uppercase tracking-wider whitespace-nowrap">
                        Popular
                      </span>
                    )}
                    {tier.id === 'premium' && (
                      <span className="absolute -top-2 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full bg-[#F5C451] text-black text-[9px] font-bold uppercase tracking-wider whitespace-nowrap">
                        Best Value
                      </span>
                    )}
                    <div className="text-[11px] font-semibold text-white mt-0.5">
                      {tier.id === 'weekly' ? 'Starter' : tier.id === 'pro' ? 'Pro' : 'Annual'}
                    </div>
                    <div className="text-sm sm:text-base font-bold text-cyan-300 mt-0.5">
                      {tierPrice}
                    </div>
                    <div className="text-[10px] text-zinc-400">{tier.shortLabel}</div>
                  </button>
                );
              })}
            </div>

            {/* PRIMARY ACTION CARD — IMMEDIATELY ABOVE THE FOLD */}
            <div
              ref={paySectionRef}
              className="rounded-2xl border border-white/12 bg-white/[0.03] p-4 sm:p-5 space-y-3"
            >
              <div>
                <label className="block text-[10px] font-medium text-zinc-400 uppercase tracking-widest mb-1.5">
                  {currentUser?.email ? 'Active Account Email' : 'Your Email for Instant Activation'}
                </label>
                <div className="relative">
                  <Mail size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" />
                  <input
                    type="email"
                    placeholder="you@example.com"
                    value={email}
                    readOnly={Boolean(currentUser?.email)}
                    onChange={(e) => setEmail(e.target.value)}
                    className={`w-full min-h-[46px] pl-10 pr-4 py-2.5 rounded-xl border text-white placeholder-zinc-500 text-base sm:text-sm focus:outline-none transition ${
                      currentUser?.email
                        ? 'bg-emerald-950/25 border-emerald-500/35 text-emerald-200 font-medium cursor-not-allowed'
                        : 'bg-black/70 border-white/15 focus:border-cyan-400'
                    }`}
                  />
                </div>
              </div>

              <PromoCodeInput
                scope="pillar3"
                subtotalGhs={activeTierObj.amountGhs}
                onApply={setAppliedPromo}
                formatGhsAmount={(g) =>
                  selectedMeta.code === 'GHS'
                    ? `GH₵ ${Number(g).toFixed(2)}`
                    : formatConvertedPrice(g, selectedMeta.code, liveRates).formattedWithCode
                }
              />

              <button
                type="button"
                disabled={isVerifying}
                {...makeSafeTap(triggerPayment)}
                className="w-full min-h-[50px] py-3 px-6 rounded-2xl bg-gradient-to-r from-cyan-400 via-[#00E5FF] to-amber-300 text-black font-bold text-sm tracking-wide shadow-[0_12px_35px_rgba(0,229,255,0.22)] hover:brightness-105 active:scale-[0.98] disabled:opacity-60 transition flex items-center justify-center gap-2 cursor-pointer touch-manipulation"
              >
                <ShieldCheck size={17} className="text-black shrink-0" />
                <span>
                  {isVerifying
                    ? 'Activating Pass...'
                    : appliedPromo
                    ? `Unlock with ${appliedPromo.code} — ${
                        selectedMeta.code === 'GHS'
                          ? `GH₵ ${appliedPromo.finalGhs.toFixed(2)}`
                          : formatConvertedPrice(appliedPromo.finalGhs, selectedMeta.code, liveRates).formattedWithCode
                      }`
                    : ctaButtonText}
                </span>
              </button>

              {!isUpgradeMode && (
                <>
                  <button
                    type="button"
                    disabled={isOAuthLoading || isLoggingIn}
                    {...makeSafeTap(handleGoogleSignIn)}
                    data-testid="pillar3-google-gate-btn"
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
                      <LogIn size={13} className="text-cyan-400" />
                      <span>Already Have an Account? Log In →</span>
                    </button>

                    <button
                      type="button"
                      {...makeSafeTap(() => setShowShowroom(true))}
                      className="text-zinc-400 hover:text-white font-medium inline-flex items-center gap-1 cursor-pointer touch-manipulation shrink-0"
                    >
                      <Eye size={13} />
                      <span>Preview</span>
                    </button>
                  </div>
                </>
              )}

              <p className="text-[11px] text-zinc-500 text-center pt-1 border-t border-white/[0.06]">
                Visa, Mastercard, Apple Pay &amp; Mobile Money • Instant Activation
              </p>
            </div>

            {detectedCurrency !== 'GHS' && selectedCurrency !== detectedCurrency && (
              <div className="text-center">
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

            {/* BELOW THE FOLD: Collapsible Plan Comparison */}
            <div>
              <button
                type="button"
                {...makeSafeTap(() => setShowPlans((v) => !v))}
                className="w-full py-2.5 px-4 rounded-xl border border-white/[0.08] hover:border-white/15 bg-white/[0.02] text-xs font-medium text-zinc-300 flex items-center justify-between cursor-pointer touch-manipulation transition"
              >
                <span>Compare Plans &amp; Features</span>
                <ChevronDown
                  size={15}
                  className={`text-zinc-400 transition-transform ${showPlans ? 'rotate-180' : ''}`}
                />
              </button>

              {showPlans && (
                <div className="mt-3 space-y-4">
                  <div className="flex flex-wrap items-center justify-center gap-1.5">
                    {QUICK_CURRENCY_CHIPS.map((chip) => {
                      const isSelected = selectedCurrency === chip.code;
                      return (
                        <button
                          key={chip.code}
                          type="button"
                          {...makeSafeTap(() => setSelectedCurrency(chip.code))}
                          className={`min-h-[30px] px-2.5 py-1 rounded-full text-[10px] font-bold flex items-center gap-1 border transition cursor-pointer touch-manipulation ${
                            isSelected
                              ? 'bg-cyan-400 text-black border-cyan-300'
                              : 'bg-white/5 text-zinc-300 border-white/10 hover:bg-white/10'
                          }`}
                        >
                          <span>{chip.flag}</span>
                          <span>{chip.code}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                    {PILLAR3_TIER_OPTIONS.map((tier) => {
                      const isSelected = selectedTier === tier.id;
                      const converted = formatConvertedPrice(tier.amountGhs, selectedMeta.code, liveRates);
                      const TierIcon = tier.id === 'weekly' ? Zap : tier.id === 'pro' ? Rocket : Crown;
                      const tierPrice = isForeignCurrency
                        ? converted.formattedWithCode
                        : `GH₵ ${tier.amountGhs.toFixed(2)}`;

                      return (
                        <div
                          key={tier.id}
                          {...makeSafeTap(() => setSelectedTier(tier.id))}
                          className={`rounded-2xl p-4 flex flex-col justify-between cursor-pointer border transition ${
                            isSelected
                              ? 'bg-cyan-500/10 border-cyan-400/60'
                              : 'bg-white/[0.02] border-white/[0.08] hover:border-white/20'
                          }`}
                        >
                          <div>
                            <div className="flex items-center justify-between gap-2 mb-2">
                              <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-cyan-300">
                                <TierIcon size={12} />
                                {tier.badge}
                              </span>
                              {isSelected && <Check size={14} className="text-cyan-300" />}
                            </div>
                            <h3 className="text-sm font-semibold text-white">{tier.name}</h3>
                            <div className="text-lg font-bold text-white mt-1 mb-3">
                              {tierPrice}{' '}
                              <span className="text-[11px] font-normal text-zinc-400">
                                / {tier.periodLabel}
                              </span>
                            </div>
                            <ul className="space-y-1.5 text-[11px] text-zinc-300">
                              {tier.perks.map((perk, idx) => (
                                <li key={idx} className="flex items-start gap-2">
                                  <Check size={12} className="text-emerald-400 shrink-0 mt-0.5" />
                                  <span>{perk}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </motion.div>

      {/* SEARCHABLE 160+ WORLDWIDE CURRENCY PICKER (NO AUTOFOCUS) */}
      <WorldwideCurrencyPicker
        isOpen={isCurrencyPickerOpen}
        onClose={() => setIsCurrencyPickerOpen(false)}
        selectedCode={selectedCurrency}
        onSelect={(code) => setSelectedCurrency(code)}
        liveRates={liveRates}
        baseAmountGhs={activeTierObj.amountGhs}
      />

      {/* PHASE 5: ULTRA-FUTURISTIC "👁️ VIEW AI STUDIO" CURIOSITY SHOWROOM MODAL */}
      <Pillar3ShowroomModal
        isOpen={showShowroom}
        onClose={() => setShowShowroom(false)}
        onSelectPlanAndUnlock={(preferredTier) => {
          if (preferredTier) setSelectedTier(preferredTier);
          setShowShowroom(false);
          setViewMode('gate');
        }}
      />
    </div>
  );
}
