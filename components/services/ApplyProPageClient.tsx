'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  ArrowRight,
  CheckCircle2,
  Upload,
  Loader2,
  Globe,
  MapPin,
  Briefcase,
  ShieldCheck,
  ChevronDown,
  Search,
  X,
  Banknote,
  Sparkles,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { supabase } from '@/utils/supabase';
import { authFetch } from '@/utils/authFetch';
import {
  startGoogleOAuth,
  createOAuthSafetyTimeout,
  OAUTH_TIMEOUT_MESSAGE,
} from '@/utils/authHelpers';
import { compressImageFile } from '@/utils/imageCompress';
import { useCurrency } from '@/components/CurrencyProvider';
import { HumanVerifyWidget, HumanVerifyResult } from '@/components/HumanVerifyWidget';
import { GoogleLogoSvg } from '@/components/auth/PillarAuditBanner';
import { ServicesHeader } from './ServicesHeader';
import {
  CATEGORY_BOXES,
  CATEGORY_BOX_MAP,
  resolveCategoryGroup,
  type CategoryGroupId,
} from '@/lib/pillar4/categories';
import { SEED_SERVICES } from '@/lib/pillar4/seedData';
import {
  PRO_GLOBAL_MAX_USD,
  PRO_GLOBAL_MIN_USD,
  PRO_PAYOUT_METHODS,
  getServiceMonthlyPayUsd,
  type ProPayoutMethod,
} from '@/lib/pillar4/proSalaries';
import {
  P4_COUNTRY_OVERRIDE_KEY,
  flagForCountry,
  getSuggestedCurrencyClient,
  resolveCountryNameClient,
} from '@/lib/countryDisplay';
import type { Pillar4GeoSnapshot } from '@/lib/geo';

const APPLY_CURRENCIES = [
  { code: 'USD', flag: '🇺🇸', symbol: '$', label: 'USD $' },
  { code: 'GHS', flag: '🇬🇭', symbol: 'GH₵', label: 'GHS' },
  { code: 'NGN', flag: '🇳🇬', symbol: '₦', label: 'NGN' },
  { code: 'GBP', flag: '🇬🇧', symbol: '£', label: 'GBP' },
  { code: 'EUR', flag: '🇪🇺', symbol: '€', label: 'EUR' },
  { code: 'KES', flag: '🇰🇪', symbol: 'KSh', label: 'KES' },
  { code: 'ZAR', flag: '🇿🇦', symbol: 'R', label: 'ZAR' },
  { code: 'CAD', flag: '🇨🇦', symbol: 'CA$', label: 'CAD' },
] as const;

const FALLBACK_CATALOG_SERVICES = SEED_SERVICES.map((s) => ({
  id: s.slug,
  ...s,
  is_active: true,
}));

export default function ApplyProPageClient({
  initialGeo,
}: {
  initialGeo?: Pillar4GeoSnapshot;
}) {
  const searchParams = useSearchParams();
  const { currency, setCurrency, formatFromUsd } = useCurrency();

  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<any>(null);
  const [services, setServices] = useState<any[]>(FALLBACK_CATALOG_SERVICES);
  const [countries, setCountries] = useState<any[]>([]);
  const [applications, setApplications] = useState<any[]>([]);
  const [ordersCount, setOrdersCount] = useState(0);

  // Category filter for the 21-service salary directory
  const [directoryCategory, setDirectoryCategory] = useState<'all' | CategoryGroupId>('all');

  // Location detector & country override state
  const [countryCode, setCountryCode] = useState<string>(initialGeo?.countryCode || 'GH');
  const [detectedCity, setDetectedCity] = useState<string | null>(initialGeo?.city || null);
  const [detectedCountryRef, setDetectedCountryRef] = useState<string>(
    initialGeo?.countryCode || 'GH'
  );
  const [hasManualOverride, setHasManualOverride] = useState(false);
  const [showCountryPicker, setShowCountryPicker] = useState(false);
  const [countrySearch, setCountrySearch] = useState('');

  // Form state
  const [serviceSlug, setServiceSlug] = useState(
    searchParams.get('service') || FALLBACK_CATALOG_SERVICES[0]?.slug || 'nanny-childcare'
  );
  const [preferredPayoutMethod, setPreferredPayoutMethod] =
    useState<ProPayoutMethod>('Mobile Money');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phoneWhatsapp, setPhoneWhatsapp] = useState('');
  const [gender, setGender] = useState<'female' | 'male' | 'other'>('female');
  const [city, setCity] = useState(initialGeo?.city || '');
  const [yearsExperience, setYearsExperience] = useState('3');
  const [bio, setBio] = useState('');
  const [portfolioUrl, setPortfolioUrl] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [isOAuthLoading, setIsOAuthLoading] = useState(false);
  const [resetSignal, setResetSignal] = useState(0);
  const [humanCheck, setHumanCheck] = useState<HumanVerifyResult>({
    verified: false,
    passToken: null,
    turnstileToken: null,
    honeypot: '',
  });

  const loadData = useCallback(async () => {
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const activeUser = session?.user || null;
      setUser(activeUser);
      if (activeUser?.email) setEmail((v) => v || activeUser.email || '');
      if (activeUser?.user_metadata?.full_name) {
        setFullName((v) => v || activeUser.user_metadata.full_name || '');
      }

      const res = activeUser
        ? await authFetch('/api/pillar4/catalog')
        : await fetch('/api/pillar4/catalog', { cache: 'no-store' });
      const data = await res.json();
      if (data?.success) {
        const list = Array.isArray(data.services) && data.services.length > 0
          ? data.services
          : FALLBACK_CATALOG_SERVICES;
        setServices(list);
        setCountries(data.countries || []);
        setApplications(data.applications || []);
        setOrdersCount(Array.isArray(data.orders) ? data.orders.length : 0);

        const paramSlug = searchParams.get('service');
        if (paramSlug && list.some((s: any) => s.slug === paramSlug)) {
          setServiceSlug(paramSlug);
        } else if (!serviceSlug && list[0]?.slug) {
          setServiceSlug(list[0].slug);
        }

        if (data.detectedCountry?.code && data.detectedCountry.detected) {
          setDetectedCountryRef(data.detectedCountry.code);
          if (data.detectedCountry.city) {
            setDetectedCity((prev) => prev || data.detectedCountry.city);
            setCity((prev) => prev || data.detectedCountry.city);
          }
          if (!initialGeo?.detected) {
            try {
              const override = window.sessionStorage.getItem(P4_COUNTRY_OVERRIDE_KEY);
              if (!override) {
                setCountryCode(data.detectedCountry.code);
              }
            } catch {
              setCountryCode(data.detectedCountry.code);
            }
          }
        }
      }
    } catch {
      // Keep fallback 21-service catalog so monthly pay is always visible
    } finally {
      setLoading(false);
    }
  }, [searchParams, serviceSlug, initialGeo?.detected]);

  // Restore sessionStorage country override or fetch /api/pillar4/geo fallback
  useEffect(() => {
    let cancelled = false;
    try {
      const override = window.sessionStorage.getItem(P4_COUNTRY_OVERRIDE_KEY);
      if (override && /^[A-Z]{2}$/i.test(override.trim())) {
        const clean = override.trim().toUpperCase();
        setCountryCode(clean);
        setHasManualOverride(true);
        return;
      }
    } catch {}

    if (!initialGeo?.detected) {
      fetch('/api/pillar4/geo', { cache: 'no-store' })
        .then((res) => res.json())
        .then((json) => {
          if (cancelled || !json?.success || !json?.geo?.countryCode) return;
          if (json.geo.detected) {
            setCountryCode(json.geo.countryCode);
            setDetectedCountryRef(json.geo.countryCode);
            if (json.geo.city) {
              setDetectedCity(json.geo.city);
              setCity((prev) => prev || json.geo.city);
            }
          }
        })
        .catch(() => {});
    }

    return () => {
      cancelled = true;
    };
  }, [initialGeo?.detected]);

  useEffect(() => {
    void loadData();
    const { data: listener } = supabase.auth.onAuthStateChange(() => {
      void loadData();
    });
    return () => listener.subscription.unsubscribe();
  }, [loadData]);

  const activeService = useMemo(
    () => services.find((s) => s.slug === serviceSlug) || services[0] || FALLBACK_CATALOG_SERVICES[0],
    [services, serviceSlug]
  );

  const activeServicePay = useMemo(
    () => getServiceMonthlyPayUsd(activeService),
    [activeService]
  );

  const activeCountry = useMemo(() => {
    const found = countries.find((c) => c.country_code === countryCode);
    if (found) return found;
    const cc = (countryCode || initialGeo?.countryCode || 'GH').toUpperCase();
    const name =
      initialGeo && initialGeo.countryCode === cc
        ? initialGeo.countryName
        : resolveCountryNameClient(cc, 'Ghana');
    return {
      country_code: cc,
      country_name: name,
      flag_emoji: flagForCountry(cc),
      in_person_available: true,
    };
  }, [countries, countryCode, initialGeo]);

  const activeCity = useMemo(() => {
    if (hasManualOverride && activeCountry.country_code !== detectedCountryRef) {
      return null;
    }
    return activeCountry.country_code === detectedCountryRef ? detectedCity : null;
  }, [hasManualOverride, activeCountry.country_code, detectedCountryRef, detectedCity]);

  const hiringLocationLabel = useMemo(() => {
    const name = activeCountry.country_name || activeCountry.country_code;
    return activeCity ? `${activeCity}, ${name}` : name;
  }, [activeCity, activeCountry.country_name, activeCountry.country_code]);

  const filteredCountries = useMemo(() => {
    const q = countrySearch.trim().toLowerCase();
    if (!q) return countries;
    return countries.filter(
      (c) =>
        String(c.country_name || '').toLowerCase().includes(q) ||
        String(c.country_code || '').toLowerCase().includes(q)
    );
  }, [countries, countrySearch]);

  const groupedServices = useMemo(() => {
    const map: Record<CategoryGroupId, any[]> = {
      home_care: [],
      digital: [],
      trades: [],
      events_lifestyle: [],
    };
    const sorted = [...services].sort(
      (a, b) => Number(a.sort_order ?? 99) - Number(b.sort_order ?? 99)
    );
    for (const s of sorted) {
      map[resolveCategoryGroup(s)].push(s);
    }
    return map;
  }, [services]);

  const visibleDirectoryServices = useMemo(() => {
    const sorted = [...services].sort(
      (a, b) => Number(a.sort_order ?? 99) - Number(b.sort_order ?? 99)
    );
    if (directoryCategory === 'all') return sorted;
    return sorted.filter((s) => resolveCategoryGroup(s) === directoryCategory);
  }, [services, directoryCategory]);

  const formatMonthlyRange = useCallback(
    (minUsd: number, maxUsd: number) =>
      `${formatFromUsd(minUsd, { roundWhole: true })} – ${formatFromUsd(maxUsd, {
        roundWhole: true,
      })}`,
    [formatFromUsd]
  );

  const formatUsdRef = useCallback(
    (minUsd: number, maxUsd: number) =>
      `$${minUsd.toLocaleString('en-US')} – $${maxUsd.toLocaleString('en-US')} USD/mo`,
    []
  );

  const schemaQuestions: any[] = Array.isArray(activeService?.application_schema)
    ? activeService.application_schema
    : [];

  const handleSelectRoleAndScroll = (slug: string) => {
    setServiceSlug(slug);
    setAnswers({});
    setSubmitted(false);
    const el = document.getElementById('apply-form-section');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handlePhotoUpload = async (file: File | null) => {
    if (!file) return;
    if (!user?.id) {
      toast.error('Please sign in with Google first to upload a photo.');
      return;
    }
    setUploadingPhoto(true);
    try {
      const compressed = await compressImageFile(file, { maxDim: 720, quality: 0.82 });
      const path = `${user.id}/pro-${Date.now()}.${compressed.ext}`;
      const { error } = await supabase.storage
        .from('service-assets')
        .upload(path, compressed.blob, { contentType: compressed.mime, upsert: true });
      if (error) throw error;
      const { data: pub } = supabase.storage.from('service-assets').getPublicUrl(path);
      setAvatarUrl(pub.publicUrl);
      toast.success('Profile photo uploaded!');
    } catch {
      toast.error('Photo upload failed — you can still submit with a portfolio URL.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (isOAuthLoading) return;
    setIsOAuthLoading(true);
    const clearTimer = createOAuthSafetyTimeout(() => {
      setIsOAuthLoading(false);
      toast.error(OAUTH_TIMEOUT_MESSAGE);
    }, 8000);
    const { error } = await startGoogleOAuth('/services/apply');
    if (error) {
      clearTimer();
      toast.error(error);
      setIsOAuthLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      void handleGoogleSignIn();
      return;
    }
    if (!activeService) return;
    if (!fullName.trim() || !email.trim() || !phoneWhatsapp.trim() || !city.trim()) {
      toast.error('Please fill in your name, email, WhatsApp number, and city.');
      return;
    }
    if (bio.trim().length < 15) {
      toast.error('Please share at least 15 characters about your experience.');
      return;
    }
    if (!humanCheck.verified || !humanCheck.passToken) {
      toast.error('Please complete the human verification shield first.');
      return;
    }

    setSubmitting(true);
    try {
      const expectedPayText = `$${activeServicePay.minUsd.toLocaleString('en-US')} - $${activeServicePay.maxUsd.toLocaleString('en-US')} USD/month`;
      const res = await authFetch('/api/pillar4/applications', {
        method: 'POST',
        body: JSON.stringify({
          service_slug: activeService.slug,
          full_name: fullName.trim(),
          email: (email || user.email || '').trim(),
          phone_whatsapp: phoneWhatsapp.trim(),
          gender,
          country_code: activeCountry.country_code,
          country_name: activeCountry.country_name || 'Ghana',
          city: city.trim(),
          years_experience: Number(yearsExperience || 1),
          bio: bio.trim(),
          portfolio_or_id_url: portfolioUrl.trim() || null,
          avatar_url: avatarUrl || null,
          expected_monthly_pay_usd: expectedPayText,
          preferred_payout_method: preferredPayoutMethod,
          service_specific_answers: answers,
          human_pass_token: humanCheck.passToken,
          website_url: humanCheck.honeypot,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setResetSignal((s) => s + 1);
        throw new Error(data?.error || 'Could not submit application.');
      }
      setSubmitted(true);
      toast.success('Application submitted! Our vetting team has been notified.');
      void loadData();
    } catch (err: any) {
      toast.error(err?.message || 'Submission failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-[#050508] text-white pb-20">
      <ServicesHeader
        active="apply"
        user={user}
        ordersCount={ordersCount}
        onOpenAuth={() => void handleGoogleSignIn()}
      />

      {/* STICKY TOP LIVE CURRENCY CONVERTER BAR */}
      <div
        data-testid="apply-sticky-currency-bar"
        className="sticky top-[108px] lg:top-20 z-30 border-b border-[#E8BD54]/30 bg-[#07080D]/95 backdrop-blur-xl shadow-[0_8px_28px_rgba(0,0,0,0.55)]"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center justify-between sm:justify-start gap-2.5">
            <label
              htmlFor="apply-currency-select"
              className="text-xs sm:text-sm font-bold text-[#F6E3A1] flex items-center gap-1.5 whitespace-nowrap"
            >
              <span>🌍 View Monthly Salary In:</span>
            </label>
            <select
              id="apply-currency-select"
              data-testid="apply-currency-select"
              value={currency}
              onChange={(e) => {
                setCurrency(e.target.value);
                toast.success(`Showing monthly salary in ${e.target.value}`, { id: 'p4-currency-toast' });
              }}
              className="min-h-[36px] rounded-full bg-black/80 border border-[#E8BD54]/55 px-3 text-xs font-black text-white outline-none focus:border-[#F6E3A1] cursor-pointer"
            >
              {APPLY_CURRENCIES.map((c) => (
                <option key={c.code} value={c.code} className="bg-[#0B0B12]">
                  {c.flag} {c.label}
                </option>
              ))}
              {!APPLY_CURRENCIES.some((c) => c.code === currency) && (
                <option value={currency} className="bg-[#0B0B12]">
                  🌍 {currency}
                </option>
              )}
            </select>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 sm:pb-0">
            {APPLY_CURRENCIES.map((c) => {
              const isSelected = currency === c.code;
              return (
                <button
                  key={c.code}
                  type="button"
                  data-testid={`apply-currency-pill-${c.code}`}
                  onClick={() => setCurrency(c.code)}
                  className={`min-h-[32px] px-2.5 rounded-full text-[11px] font-bold whitespace-nowrap border transition cursor-pointer shrink-0 ${
                    isSelected
                      ? 'bg-[#E8BD54] text-black border-[#E8BD54]'
                      : 'bg-white/[0.04] border-white/15 text-zinc-300 hover:border-[#E8BD54]/50 hover:text-white'
                  }`}
                >
                  {c.flag} {c.code}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-12">
        {/* HERO STRIP + LIVE LOCATION DETECTOR */}
        <section className="space-y-6">
          {/* Compact Location Detector Banner */}
          <div
            data-testid="apply-location-detector"
            className="rounded-2xl border border-emerald-400/40 bg-gradient-to-r from-[#06241B] via-[#071B16] to-[#141008] px-4 py-3 flex flex-wrap items-center justify-between gap-2.5 shadow-[0_10px_28px_rgba(16,185,129,0.12)]"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="relative flex h-2.5 w-2.5 shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-400" />
              </span>
              <span className="text-xs sm:text-sm font-semibold text-emerald-100 leading-snug">
                📍 Now Hiring Verified Pros in{' '}
                <strong className="text-white">
                  {activeCountry.flag_emoji} {hiringLocationLabel}
                </strong>{' '}
                <span className="text-emerald-300 font-medium">
                  — $0 Application Fee • Get Paid a Monthly Salary via Escrow
                </span>
              </span>
            </div>
            <button
              type="button"
              data-testid="apply-change-location-btn"
              onClick={() => setShowCountryPicker(true)}
              className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 border border-[#E8BD54]/45 text-xs font-bold text-[#F6E3A1] cursor-pointer transition"
            >
              <span>Change</span>
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="text-center space-y-4 max-w-4xl mx-auto">
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#E8BD54]/12 border border-[#E8BD54]/35 text-xs sm:text-sm font-semibold text-[#F6E3A1]">
                <ShieldCheck className="w-4 h-4" />
                Zero Application Fee • 100% Free to Apply
              </span>
              <span
                data-testid="apply-top-earnings-highlight"
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-emerald-500/20 border border-emerald-400/50 text-xs sm:text-sm font-black text-emerald-300"
              >
                <Banknote className="w-4 h-4" />
                Monthly Salary: {formatFromUsd(PRO_GLOBAL_MIN_USD, { roundWhole: true })} –{' '}
                {formatFromUsd(PRO_GLOBAL_MAX_USD, { roundWhole: true })} / month
              </span>
            </div>

            <h1 className="text-3xl sm:text-5xl font-bold tracking-tight leading-[1.1] text-white">
              Work With HorPal — Earn a Monthly Salary Across 195+ Countries
            </h1>
            <p className="text-sm sm:text-lg text-zinc-300 max-w-2xl mx-auto leading-relaxed">
              Explore transparent monthly salaries paid to you across all {services.length || 21} vetted roles in{' '}
              <strong className="text-[#F6E3A1]">{currency}</strong> — 100% free to apply, $0 upfront fee. Switch currency above anytime to compare exact local or USD salaries.
            </p>
          </div>
        </section>

        {/* 4-CATEGORY INTERACTIVE SALARY DIRECTORY (ALL 21 SERVICES) */}
        <section id="open-roles" className="space-y-6">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="space-y-1.5">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-[11px] font-black uppercase tracking-wider text-emerald-300">
                <Sparkles className="w-3.5 h-3.5" />
                Open Roles &amp; Monthly Salary Directory
              </span>
              <h2 className="text-2xl sm:text-3xl font-bold text-white">
                All {services.length || 21} Open Roles &amp; Monthly Salaries (Free to Apply)
              </h2>
            </div>

            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
              <button
                type="button"
                data-testid="role-filter-all"
                onClick={() => setDirectoryCategory('all')}
                className={`min-h-[40px] px-4 rounded-full text-xs sm:text-sm font-bold whitespace-nowrap border transition cursor-pointer shrink-0 ${
                  directoryCategory === 'all'
                    ? 'bg-[#E8BD54] text-black border-[#E8BD54]'
                    : 'bg-[#0B0B12] border-white/15 text-zinc-200 hover:border-white/35'
                }`}
              >
                All {services.length || 21}
              </button>
              {CATEGORY_BOXES.map((box) => {
                const isActive = directoryCategory === box.id;
                const count = groupedServices[box.id].length;
                return (
                  <button
                    key={box.id}
                    type="button"
                    data-testid={`role-filter-${box.id}`}
                    onClick={() => setDirectoryCategory(box.id)}
                    className={`min-h-[40px] px-4 rounded-full text-xs sm:text-sm font-bold whitespace-nowrap border transition cursor-pointer shrink-0 ${
                      isActive
                        ? 'bg-[#E8BD54] text-black border-[#E8BD54]'
                        : 'bg-[#0B0B12] border-white/15 text-zinc-200 hover:border-white/35'
                    }`}
                  >
                    {box.emoji} {box.shortTitle} ({count})
                  </button>
                );
              })}
            </div>
          </div>

          <div
            data-testid="apply-roles-grid"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5"
          >
            {visibleDirectoryServices.map((svc) => {
              const pay = getServiceMonthlyPayUsd(svc);
              const catMeta = CATEGORY_BOX_MAP[resolveCategoryGroup(svc)];
              const isSelected = serviceSlug === svc.slug;
              const isDigital = svc.track === 'digital';
              return (
                <article
                  key={svc.slug}
                  data-testid={`role-card-${svc.slug}`}
                  className={`rounded-3xl border p-5 flex flex-col justify-between gap-4 transition ${
                    isSelected
                      ? 'border-[#E8BD54] bg-gradient-to-br from-[#191408] via-[#0E0D14] to-[#081A14] shadow-[0_12px_32px_rgba(232,189,84,0.16)]'
                      : 'border-white/12 bg-[#0B0B12] hover:border-[#E8BD54]/45'
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/[0.06] border border-white/10 text-[10px] font-bold text-zinc-200">
                        <span>{catMeta.emoji}</span>
                        <span>{catMeta.shortTitle}</span>
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                          isDigital
                            ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
                            : 'bg-[#E8BD54]/12 border-[#E8BD54]/35 text-[#F6E3A1]'
                        }`}
                      >
                        {isDigital ? (
                          <><Globe className="w-3 h-3" /> Remote</>
                        ) : (
                          <><MapPin className="w-3 h-3" /> Local</>
                        )}
                      </span>
                    </div>

                    <div>
                      <h3 className="text-base sm:text-lg font-bold text-white leading-snug">
                        {svc.title}
                      </h3>
                      <p className="text-xs text-zinc-400 mt-1 line-clamp-2 leading-relaxed">
                        {svc.tagline}
                      </p>
                    </div>

                    {/* Glowing Monthly Salary Box */}
                    <div className="rounded-2xl border border-emerald-400/40 bg-emerald-950/30 px-3.5 py-3 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="text-[10px] font-black uppercase tracking-wider text-emerald-200">
                          💼 MONTHLY SALARY (PAID TO YOU)
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/45 text-[9px] font-black uppercase tracking-wider text-emerald-300">
                          FREE TO APPLY
                        </span>
                      </div>
                      <div
                        data-testid={`role-pay-${svc.slug}`}
                        className="text-sm sm:text-base font-black text-emerald-300 leading-tight"
                      >
                        Salary: {formatMonthlyRange(pay.minUsd, pay.maxUsd)} / month
                      </div>
                      <div className="text-[11px] text-zinc-300 leading-snug">
                        ≈ {formatUsdRef(pay.minUsd, pay.maxUsd)} salary • Paid to you safely via HorPal Escrow • $0 application fee
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    data-testid={`apply-role-btn-${svc.slug}`}
                    onClick={() => handleSelectRoleAndScroll(svc.slug)}
                    className={`w-full min-h-[44px] px-4 rounded-2xl font-black text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 cursor-pointer transition ${
                      isSelected
                        ? 'bg-emerald-400 hover:bg-emerald-300 text-black'
                        : 'bg-gradient-to-r from-[#F6E3A1] to-[#E8BD54] hover:brightness-105 text-black'
                    }`}
                  >
                    <span>{isSelected ? 'Selected — Complete Form' : 'Apply for This Role'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </article>
              );
            })}
          </div>
        </section>

        {/* INTEGRATED APPLICATION FORM */}
        <section id="apply-form-section" className="scroll-mt-36 max-w-4xl mx-auto space-y-6">
          <div className="text-center space-y-2">
            <h2 className="text-2xl sm:text-3xl font-bold text-white">
              Submit Your Specialist Application
            </h2>
            <p className="text-sm sm:text-base text-zinc-400">
              Takes under 2 minutes. Zero upfront listing fee — get vetted and start receiving escrow-protected bookings.
            </p>
          </div>

          {!user && !loading && (
            <div className="rounded-3xl border border-[#E8BD54]/35 bg-[#0B0B12] p-5 sm:p-6 flex flex-col sm:flex-row items-center justify-between gap-4">
              <p className="text-sm sm:text-base text-zinc-200 text-center sm:text-left">
                Sign in free with Google so we can save your application and email vetting status updates.
              </p>
              <button
                type="button"
                disabled={isOAuthLoading}
                onClick={() => void handleGoogleSignIn()}
                className="min-h-[46px] px-6 rounded-2xl bg-white text-black font-bold text-sm inline-flex items-center gap-2.5 shrink-0 cursor-pointer disabled:opacity-60"
              >
                {isOAuthLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin text-black" />
                ) : (
                  <GoogleLogoSvg className="w-5 h-5" />
                )}
                <span>{isOAuthLoading ? 'Connecting...' : 'Sign In Free'}</span>
              </button>
            </div>
          )}

          {submitted ? (
            <div className="rounded-3xl border border-emerald-500/40 bg-emerald-950/20 p-10 sm:p-14 text-center space-y-5">
              <CheckCircle2 className="w-14 h-14 text-emerald-400 mx-auto" />
              <h3 className="text-3xl font-bold text-white">Application Received!</h3>
              <p className="text-base sm:text-lg text-zinc-200 max-w-lg mx-auto leading-relaxed">
                Our HorPal vetting team has received your specialist application for{' '}
                <strong className="text-[#F6E3A1]">{activeService?.title}</strong> (Monthly Salary:{' '}
                {formatMonthlyRange(activeServicePay.minUsd, activeServicePay.maxUsd)}/month). You will be emailed once reviewed.
              </p>
              <div className="flex flex-wrap justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setSubmitted(false);
                    setAnswers({});
                  }}
                  className="min-h-[48px] px-6 rounded-2xl bg-white/10 hover:bg-white/15 border border-white/15 text-base font-semibold text-white cursor-pointer"
                >
                  Apply for Another Role
                </button>
                <Link
                  href="/services"
                  className="min-h-[48px] px-6 rounded-2xl bg-[#E8BD54] text-black text-base font-bold inline-flex items-center"
                >
                  Browse Services
                </Link>
              </div>
            </div>
          ) : (
            <form
              onSubmit={handleSubmit}
              className="rounded-3xl border border-white/12 bg-[#0B0B12] p-5 sm:p-8 space-y-6"
            >
              {/* Choose Your Service Role Dropdown with Live Currency-Converted Pay */}
              <div className="space-y-4">
                <label className="space-y-2 block">
                  <span className="text-sm font-bold text-[#F6E3A1]">
                    Choose Your Service Role *
                  </span>
                  <select
                    data-testid="apply-role-select"
                    value={serviceSlug}
                    onChange={(e) => {
                      setServiceSlug(e.target.value);
                      setAnswers({});
                    }}
                    className="w-full min-h-[52px] rounded-xl bg-black/75 border border-[#E8BD54]/45 px-4 text-sm sm:text-base font-bold text-white outline-none focus:border-[#F6E3A1]"
                  >
                    {CATEGORY_BOXES.map((box) => (
                      <optgroup
                        key={box.id}
                        label={`${box.emoji} ${box.title}`}
                        className="bg-[#0B0B12] text-[#F6E3A1]"
                      >
                        {groupedServices[box.id].map((s) => {
                          const p = getServiceMonthlyPayUsd(s);
                          return (
                            <option
                              key={s.slug}
                              value={s.slug}
                              className="bg-[#0B0B12] text-white font-medium"
                            >
                              {s.title} — Monthly Salary: {formatMonthlyRange(p.minUsd, p.maxUsd)}/mo
                            </option>
                          );
                        })}
                      </optgroup>
                    ))}
                  </select>
                </label>

                {/* Highlighted Selected Role Compensation Box */}
                <div
                  data-testid="selected-role-comp-box"
                  className="rounded-2xl border border-emerald-400/50 bg-gradient-to-br from-[#06241B] via-[#071A15] to-[#151108] p-4 sm:p-5 space-y-2 shadow-[0_12px_32px_rgba(16,185,129,0.14)]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs sm:text-sm font-bold text-emerald-100">
                      Selected Role: <span className="text-white">{activeService?.title}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/45 text-[10px] font-black uppercase text-emerald-300">
                        FREE TO APPLY
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-[#E8BD54]/20 border border-[#E8BD54]/45 text-[10px] font-black uppercase text-[#F6E3A1]">
                        {activeService?.track === 'digital' ? 'Worldwide Remote' : 'Local In-Person'}
                      </span>
                    </div>
                  </div>
                  <div
                    data-testid="selected-role-pay-display"
                    className="text-xl sm:text-2xl font-black text-emerald-300 leading-tight"
                  >
                    💼 Your Monthly Salary Range:{' '}
                    {formatMonthlyRange(activeServicePay.minUsd, activeServicePay.maxUsd)} / month
                  </div>
                  {currency !== 'USD' && (
                    <div className="text-xs text-zinc-200 font-medium">
                      ≈ {formatUsdRef(activeServicePay.minUsd, activeServicePay.maxUsd)} salary • Paid safely via HorPal Escrow
                    </div>
                  )}
                  <p className="text-[11px] sm:text-xs text-emerald-200/90 font-medium leading-relaxed">
                    You earn this monthly — 100% free to apply, zero upfront payment required.
                  </p>
                </div>
              </div>

              {/* Personal & Location Fields */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5">
                <label className="space-y-1.5 block">
                  <span className="text-sm font-semibold text-zinc-300">Full Name *</span>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Your full legal name"
                    className="w-full min-h-[50px] rounded-xl bg-black/70 border border-white/15 px-4 text-sm sm:text-base text-white outline-none focus:border-[#E8BD54]"
                  />
                </label>
                <label className="space-y-1.5 block">
                  <span className="text-sm font-semibold text-zinc-300">Email Address *</span>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full min-h-[50px] rounded-xl bg-black/70 border border-white/15 px-4 text-sm sm:text-base text-white outline-none focus:border-[#E8BD54]"
                  />
                </label>
                <label className="space-y-1.5 block">
                  <span className="text-sm font-semibold text-zinc-300">WhatsApp Number *</span>
                  <input
                    type="tel"
                    required
                    value={phoneWhatsapp}
                    onChange={(e) => setPhoneWhatsapp(e.target.value)}
                    placeholder="+233..."
                    className="w-full min-h-[50px] rounded-xl bg-black/70 border border-white/15 px-4 text-sm sm:text-base text-white outline-none focus:border-[#E8BD54]"
                  />
                </label>
                <label className="space-y-1.5 block">
                  <span className="text-sm font-semibold text-zinc-300">Preferred Payout Method *</span>
                  <select
                    data-testid="apply-payout-method-select"
                    value={preferredPayoutMethod}
                    onChange={(e) => setPreferredPayoutMethod(e.target.value as ProPayoutMethod)}
                    className="w-full min-h-[50px] rounded-xl bg-black/70 border border-white/15 px-4 text-sm sm:text-base text-white outline-none focus:border-[#E8BD54]"
                  >
                    {PRO_PAYOUT_METHODS.map((method) => (
                      <option key={method} value={method} className="bg-[#0B0B12]">
                        {method}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1.5 block">
                  <span className="text-sm font-semibold text-zinc-300">Gender</span>
                  <select
                    value={gender}
                    onChange={(e) => setGender(e.target.value as any)}
                    className="w-full min-h-[50px] rounded-xl bg-black/70 border border-white/15 px-4 text-sm sm:text-base text-white outline-none"
                  >
                    <option value="female" className="bg-[#0B0B12]">Female</option>
                    <option value="male" className="bg-[#0B0B12]">Male</option>
                    <option value="other" className="bg-[#0B0B12]">Other / Prefer Not to Say</option>
                  </select>
                </label>
                <label className="space-y-1.5 block">
                  <span className="text-sm font-semibold text-zinc-300">Country *</span>
                  <select
                    data-testid="apply-country-select"
                    value={activeCountry.country_code}
                    onChange={(e) => {
                      const next = e.target.value.toUpperCase();
                      setCountryCode(next);
                      setHasManualOverride(true);
                      try {
                        window.sessionStorage.setItem(P4_COUNTRY_OVERRIDE_KEY, next);
                      } catch {}
                    }}
                    className="w-full min-h-[50px] rounded-xl bg-black/70 border border-white/15 px-4 text-sm sm:text-base text-white outline-none"
                  >
                    {countries.length > 0 ? (
                      countries.map((c) => (
                        <option key={c.country_code} value={c.country_code} className="bg-[#0B0B12]">
                          {c.flag_emoji} {c.country_name}
                        </option>
                      ))
                    ) : (
                      <option value={activeCountry.country_code} className="bg-[#0B0B12]">
                        {activeCountry.flag_emoji} {activeCountry.country_name}
                      </option>
                    )}
                  </select>
                </label>
                <label className="space-y-1.5 block">
                  <span className="text-sm font-semibold text-zinc-300">City *</span>
                  <input
                    type="text"
                    required
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="City"
                    className="w-full min-h-[50px] rounded-xl bg-black/70 border border-white/15 px-4 text-sm sm:text-base text-white outline-none focus:border-[#E8BD54]"
                  />
                </label>
                <label className="space-y-1.5 block">
                  <span className="text-sm font-semibold text-zinc-300">Years of Experience</span>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={yearsExperience}
                    onChange={(e) => setYearsExperience(e.target.value)}
                    className="w-full min-h-[50px] rounded-xl bg-black/70 border border-white/15 px-4 text-sm sm:text-base text-white outline-none focus:border-[#E8BD54]"
                  />
                </label>
              </div>

              <label className="space-y-1.5 block">
                <span className="text-sm font-semibold text-zinc-300">
                  Why are you exceptional at this craft? *
                </span>
                <textarea
                  rows={4}
                  required
                  minLength={15}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Summarize your skills, notable projects, and client approach (15+ characters)..."
                  className="w-full rounded-xl bg-black/70 border border-white/15 px-4 py-3 text-sm sm:text-base text-white outline-none focus:border-[#E8BD54]"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="space-y-1.5 block">
                  <span className="text-sm font-semibold text-zinc-300">Portfolio / ID URL (Optional)</span>
                  <input
                    type="url"
                    value={portfolioUrl}
                    onChange={(e) => setPortfolioUrl(e.target.value)}
                    placeholder="https://..."
                    className="w-full min-h-[50px] rounded-xl bg-black/70 border border-white/15 px-4 text-sm sm:text-base text-white outline-none focus:border-[#E8BD54]"
                  />
                </label>
                <div className="space-y-1.5">
                  <span className="text-sm font-semibold text-zinc-300 block">Profile Photo</span>
                  <label className="min-h-[50px] flex items-center justify-between gap-2 rounded-xl border border-dashed border-[#E8BD54]/45 bg-black/40 px-4 text-sm text-zinc-200 cursor-pointer">
                    <span className="truncate">
                      {uploadingPhoto ? 'Uploading...' : avatarUrl ? 'Photo uploaded' : 'Upload Photo (WebP)'}
                    </span>
                    <Upload className="w-5 h-5 text-[#E8BD54] shrink-0" />
                    <input
                      type="file"
                      accept="image/*"
                      className="sr-only"
                      onChange={(e) => void handlePhotoUpload(e.target.files?.[0] || null)}
                    />
                  </label>
                </div>
              </div>

              {/* Dynamic Craft-Specific Questions */}
              {schemaQuestions.length > 0 && (
                <div className="rounded-2xl border border-[#E8BD54]/25 bg-black/40 p-4 sm:p-6 space-y-4">
                  <div className="text-sm sm:text-base font-semibold text-[#F6E3A1]">
                    {activeService?.title} — Craft-Specific Questions
                  </div>
                  {schemaQuestions.map((q) => (
                    <label key={q.key} className="block space-y-1.5">
                      <span className="text-sm font-semibold text-zinc-200">
                        {q.label} {q.required ? '*' : ''}
                      </span>
                      {q.type === 'textarea' ? (
                        <textarea
                          rows={2}
                          required={Boolean(q.required)}
                          value={answers[q.key] || ''}
                          onChange={(e) => setAnswers((prev) => ({ ...prev, [q.key]: e.target.value }))}
                          placeholder={q.placeholder || ''}
                          className="w-full rounded-xl bg-black/70 border border-white/15 px-4 py-3 text-sm sm:text-base text-white outline-none focus:border-[#E8BD54]"
                        />
                      ) : q.type === 'select' ? (
                        <select
                          required={Boolean(q.required)}
                          value={answers[q.key] || ''}
                          onChange={(e) => setAnswers((prev) => ({ ...prev, [q.key]: e.target.value }))}
                          className="w-full min-h-[50px] rounded-xl bg-black/70 border border-white/15 px-4 text-sm sm:text-base text-white outline-none"
                        >
                          <option value="" className="bg-[#0B0B12]">Select an option...</option>
                          {(q.options || []).map((opt: string) => (
                            <option key={opt} value={opt} className="bg-[#0B0B12]">{opt}</option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type={q.type === 'number' ? 'number' : q.type === 'url' ? 'url' : 'text'}
                          required={Boolean(q.required)}
                          value={answers[q.key] || ''}
                          onChange={(e) => setAnswers((prev) => ({ ...prev, [q.key]: e.target.value }))}
                          placeholder={q.placeholder || ''}
                          className="w-full min-h-[50px] rounded-xl bg-black/70 border border-white/15 px-4 text-sm sm:text-base text-white outline-none focus:border-[#E8BD54]"
                        />
                      )}
                    </label>
                  ))}
                </div>
              )}

              <HumanVerifyWidget
                action="p4_application"
                email={email || user?.email || ''}
                resetSignal={resetSignal}
                onChange={setHumanCheck}
              />

              <button
                type="submit"
                disabled={submitting || !humanCheck.verified}
                className="w-full min-h-[54px] px-8 rounded-2xl bg-gradient-to-r from-[#F6E3A1] via-[#E8BD54] to-[#C8962E] text-black font-black text-sm sm:text-base inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 shadow-[0_10px_28px_rgba(232,189,84,0.3)]"
              >
                {submitting ? (
                  <><Loader2 className="w-5 h-5 animate-spin" /> Submitting...</>
                ) : !user ? (
                  'Sign In With Google to Submit'
                ) : (
                  `Submit Application for ${activeService?.title} →`
                )}
              </button>
            </form>
          )}
        </section>

        {/* Submitted Applications Tracker */}
        {user && applications.length > 0 && (
          <section className="max-w-4xl mx-auto rounded-3xl border border-white/10 bg-[#0B0B12] p-6 sm:p-8 space-y-4">
            <h2 className="text-xl sm:text-2xl font-semibold text-white flex items-center gap-2">
              <Briefcase className="w-5 h-5 text-[#E8BD54]" />
              My Submitted Applications
            </h2>
            <div className="space-y-3">
              {applications.map((a) => (
                <div
                  key={a.id}
                  className="rounded-2xl bg-black/50 border border-white/10 p-4 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="text-base font-semibold text-white">{a.service_title}</div>
                    <div className="text-sm text-zinc-400">
                      {a.city}, {a.country_name}
                    </div>
                    {(a.expected_monthly_pay_usd || a.preferred_payout_method) && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        {a.expected_monthly_pay_usd && (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-[11px] font-bold text-emerald-300">
                            {a.expected_monthly_pay_usd}
                          </span>
                        )}
                        {a.preferred_payout_method && (
                          <span className="px-2 py-0.5 rounded-full bg-[#E8BD54]/15 text-[11px] font-bold text-[#F6E3A1]">
                            {a.preferred_payout_method}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                  <span
                    className={`px-3 py-1 rounded-full font-bold uppercase text-xs ${
                      a.status === 'approved'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : a.status === 'rejected'
                        ? 'bg-rose-500/20 text-rose-300'
                        : 'bg-amber-500/20 text-amber-300'
                    }`}
                  >
                    {a.status}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>

      {/* SEARCHABLE COUNTRY PICKER MODAL */}
      {showCountryPicker && (
        <div className="fixed inset-0 z-[140] bg-black/85 backdrop-blur-xl flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl border border-[#E8BD54]/35 bg-[#0A0A12] overflow-hidden flex flex-col max-h-[80vh]">
            <div className="p-5 border-b border-white/10 flex items-center justify-between">
              <h3 className="font-semibold text-white text-lg">Select Your Country</h3>
              <button
                type="button"
                onClick={() => setShowCountryPicker(false)}
                className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 border-b border-white/10">
              <div className="relative">
                <Search className="w-4 h-4 text-[#E8BD54] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={countrySearch}
                  onChange={(e) => setCountrySearch(e.target.value)}
                  placeholder="Search countries..."
                  className="w-full min-h-[48px] rounded-xl bg-black/70 border border-white/15 pl-10 pr-4 text-base text-white outline-none focus:border-[#E8BD54]"
                />
              </div>
            </div>
            <div className="overflow-y-auto p-3 space-y-1">
              {filteredCountries.map((c) => (
                <button
                  key={c.country_code}
                  type="button"
                  onClick={() => {
                    const nextCode = String(c.country_code || 'GH').toUpperCase();
                    setCountryCode(nextCode);
                    setHasManualOverride(true);
                    try {
                      window.sessionStorage.setItem(P4_COUNTRY_OVERRIDE_KEY, nextCode);
                    } catch {}
                    const nextCurrency = getSuggestedCurrencyClient(nextCode);
                    if (nextCurrency) {
                      setCurrency(nextCurrency);
                    }
                    toast.success(`Location set to ${c.country_name} (${nextCurrency})`);
                    setShowCountryPicker(false);
                  }}
                  className="w-full min-h-[48px] px-4 rounded-xl hover:bg-white/5 flex items-center justify-between gap-2 text-base cursor-pointer"
                >
                  <span className="flex items-center gap-3 text-white font-medium truncate">
                    <span className="text-xl">{c.flag_emoji}</span>
                    {c.country_name}
                  </span>
                  <span className="px-2.5 py-1 rounded-full text-xs font-semibold shrink-0 bg-emerald-500/20 text-emerald-300">
                    Hiring
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
