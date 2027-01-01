'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  X,
  Sparkles,
  ShieldCheck,
  Lock,
  Check,
  ArrowRight,
  ArrowLeft,
  Globe,
  MapPin,
  Loader2,
  Bookmark,
  Share2,
  Tag,
  Gift,
  KeyRound,
  RefreshCw,
  Star,
  Clock,
  CheckCircle2,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { authFetch } from '@/utils/authFetch';
import { useCurrency } from '@/components/CurrencyProvider';
import {
  CATEGORY_BOX_MAP,
  CONCIERGE_POWER_ADDONS,
  EXPERIENCE_LEVEL_OPTIONS,
  PREFERRED_AGE_OPTIONS,
  PREFERRED_LANGUAGE_OPTIONS,
  buildPreferenceSummaryChips,
  getArrangementOptions,
  getDutyChipsForService,
  resolveCategoryGroup,
  type CategoryGroupId,
  type ServiceMatchPreferences,
} from '@/lib/pillar4/categories';

export interface ServiceMatchWizardProps {
  mode: 'drawer' | 'embedded';
  service: any;
  countries: any[];
  proMatchIndex: Array<{ service_slugs: string[]; country_code: string; gender: string }>;
  defaultCountryCode?: string;
  user: any | null;
  isFavorited?: boolean;
  initialTier?: 'standard' | 'pro' | 'vip';
  initialGender?: 'female' | 'male' | 'any';
  initialCity?: string;
  onClose?: () => void;
  onRequireAuth: () => void;
  onToggleFavorite?: (slug: string) => void;
}

const MATCH_STAGES = [
  { label: 'Scanning vetted HorPal specialists in your category...' },
  { label: 'Filtering by your exact preferences & availability...' },
  { label: 'Verifying ID, background checks & live escrow readiness...' },
];

export function ServiceMatchWizard({
  mode,
  service,
  countries,
  proMatchIndex,
  defaultCountryCode = 'GH',
  user,
  isFavorited = false,
  initialTier,
  initialGender,
  initialCity,
  onClose,
  onRequireAuth,
  onToggleFavorite,
}: ServiceMatchWizardProps) {
  const { formatFromGhs, formatSettlementCaption, isForeign, formatGhs } = useCurrency();
  const topRef = useRef<HTMLDivElement>(null);

  const categoryGroup: CategoryGroupId = useMemo(
    () => resolveCategoryGroup(service),
    [service]
  );
  const categoryMeta = CATEGORY_BOX_MAP[categoryGroup];
  const track: 'digital' | 'in_person' = service?.track === 'in_person' ? 'in_person' : 'digital';
  const isPersonalOrHome = categoryGroup === 'home_care' || categoryGroup === 'events_lifestyle';
  const isDigital = categoryGroup === 'digital';
  const isTrades = categoryGroup === 'trades';

  const arrangementOptions = useMemo(
    () => getArrangementOptions(String(service?.slug || ''), categoryGroup),
    [service?.slug, categoryGroup]
  );
  const dutyChips = useMemo(
    () => getDutyChipsForService(String(service?.slug || ''), categoryGroup),
    [service?.slug, categoryGroup]
  );

  // Wizard Steps: 1 = Preferences, 2 = 100% Match Reveal, 3 = Details & Country -> Escrow
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [isMatching, setIsMatching] = useState(false);
  const [matchPhase, setMatchPhase] = useState(0);
  const [matchComplete, setMatchComplete] = useState(false);

  // Step 1 Preferences State
  const [tier, setTier] = useState<'standard' | 'pro' | 'vip'>(initialTier || 'pro');
  const [preferredGender, setPreferredGender] = useState<'female' | 'male' | 'any'>(
    initialGender || (service?.slug === 'nanny-childcare' ? 'female' : 'any')
  );
  const [ageRange, setAgeRange] = useState<string>('29 – 38 yrs');
  const [arrangementId, setArrangementId] = useState<string>(
    arrangementOptions.find((o) => o.id === 'live_out')?.id ||
      arrangementOptions[1]?.id ||
      arrangementOptions[0]?.id ||
      'one_time'
  );
  const [experienceLevel, setExperienceLevel] = useState<string>('senior');
  const [languages, setLanguages] = useState<string[]>(['English']);
  const [selectedDuties, setSelectedDuties] = useState<string[]>([]);
  const [turnaroundSpeed, setTurnaroundSpeed] = useState<'standard' | 'express'>('standard');
  const [propertyType, setPropertyType] = useState<string>('Apartment / Home');
  const [urgency, setUrgency] = useState<'standard' | 'express'>('standard');
  const [referenceUrl, setReferenceUrl] = useState<string>('');
  const [customBrief, setCustomBrief] = useState<string>('');
  const [frequency, setFrequency] = useState<'one_time' | 'weekly' | 'monthly'>('one_time');

  // Step 2 Add-Ons & Promo
  const [selectedAddonIds, setSelectedAddonIds] = useState<string[]>([]);
  const [promoInput, setPromoInput] = useState('');
  const [promoApplied, setPromoApplied] = useState<{
    code: string;
    percent: number;
    discountGhs: number;
  } | null>(null);
  const [validatingPromo, setValidatingPromo] = useState(false);

  // Step 3 Pre-Payment Contact & Country
  const [fullName, setFullName] = useState(user?.user_metadata?.full_name || '');
  const [email, setEmail] = useState(user?.email || '');
  const [phoneWhatsapp, setPhoneWhatsapp] = useState('');
  const [countryCode, setCountryCode] = useState(defaultCountryCode || 'GH');
  const [city, setCity] = useState(initialCity || '');
  const [isGift, setIsGift] = useState(false);
  const [recipientName, setRecipientName] = useState('');
  const [recipientPhone, setRecipientPhone] = useState('');
  const [giftNote, setGiftNote] = useState('');
  const [checkingOut, setCheckingOut] = useState(false);

  // Keep user details synced when Google login finishes
  useEffect(() => {
    if (user?.email) setEmail((v: string) => v || user.email);
    if (user?.user_metadata?.full_name) {
      setFullName((v: string) => v || user.user_metadata.full_name);
    }
  }, [user]);

  useEffect(() => {
    if (defaultCountryCode) setCountryCode(defaultCountryCode);
  }, [defaultCountryCode]);

  useEffect(() => {
    if (initialCity) setCity((prev: string) => prev || initialCity);
  }, [initialCity]);

  useEffect(() => {
    const onPageShow = () => setCheckingOut(false);
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, []);

  // Restore draft if user just returned from Google sign-in
  useEffect(() => {
    if (!service?.slug || typeof window === 'undefined') return;
    try {
      const key = `horpal_match_draft_${service.slug}`;
      const raw = window.sessionStorage.getItem(key);
      if (!raw) return;
      const d = JSON.parse(raw);
      if (d?.tier) setTier(d.tier);
      if (d?.preferredGender) setPreferredGender(d.preferredGender);
      if (d?.ageRange) setAgeRange(d.ageRange);
      if (d?.arrangementId) setArrangementId(d.arrangementId);
      if (d?.experienceLevel) setExperienceLevel(d.experienceLevel);
      if (Array.isArray(d?.languages) && d.languages.length > 0) setLanguages(d.languages);
      if (Array.isArray(d?.selectedDuties)) setSelectedDuties(d.selectedDuties);
      if (Array.isArray(d?.selectedAddonIds)) setSelectedAddonIds(d.selectedAddonIds);
      if (d?.customBrief) setCustomBrief(d.customBrief);
      if (d?.city) setCity(d.city);
      if (d?.countryCode) setCountryCode(d.countryCode);
      if (d?.phoneWhatsapp) setPhoneWhatsapp(d.phoneWhatsapp);
      if (d?.step === 2 || d?.step === 3) {
        setStep(d.step);
        setMatchComplete(true);
      }
      window.sessionStorage.removeItem(key);
    } catch {}
  }, [service?.slug]);

  const activeCountry = useMemo(
    () =>
      countries.find((c) => c.country_code === countryCode) ||
      countries[0] || {
        country_code: 'GH',
        country_name: 'Ghana',
        flag_emoji: '🇬🇭',
        in_person_available: true,
      },
    [countries, countryCode]
  );

  const selectedArrangement = useMemo(
    () => arrangementOptions.find((a) => a.id === arrangementId) || null,
    [arrangementOptions, arrangementId]
  );

  const effectiveTier: 'standard' | 'pro' | 'vip' = useMemo(() => {
    if (isPersonalOrHome && selectedArrangement) {
      return selectedArrangement.mappedTier;
    }
    return tier;
  }, [isPersonalOrHome, selectedArrangement, tier]);

  const baseGhs = useMemo(() => {
    if (!service) return 0;
    const raw =
      effectiveTier === 'standard'
        ? service.price_standard_ghs
        : effectiveTier === 'vip'
        ? service.price_vip_ghs
        : service.price_pro_ghs;
    let val = Number(raw || 0);
    if (service.supports_recurring && frequency === 'weekly') val = Math.round(val * 0.9);
    if (service.supports_recurring && frequency === 'monthly') val = Math.round(val * 0.85);
    return val;
  }, [service, effectiveTier, frequency]);

  const serviceAddons = useMemo(
    () => (Array.isArray(service?.addons) ? service.addons : []),
    [service?.addons]
  );

  const allAvailableAddons = useMemo(() => {
    const power = CONCIERGE_POWER_ADDONS.map((p) => ({
      ...p,
      isRecommended: Boolean(p.recommendedFor?.includes(categoryGroup)),
    }));
    const existingIds = new Set(power.map((p) => p.id));
    const extras = serviceAddons
      .filter((a: any) => !existingIds.has(String(a.id)))
      .map((a: any) => ({ ...a, emoji: '✨', isRecommended: false }));
    return [...power, ...extras];
  }, [serviceAddons, categoryGroup]);

  const selectedAddonObjects = useMemo(
    () => allAvailableAddons.filter((a) => selectedAddonIds.includes(String(a.id))),
    [allAvailableAddons, selectedAddonIds]
  );

  const addonsGhs = useMemo(
    () => selectedAddonObjects.reduce((sum, a) => sum + Number(a.price_ghs || 0), 0),
    [selectedAddonObjects]
  );

  const subtotalGhs = baseGhs + addonsGhs;
  const discountGhs = promoApplied ? Math.round((subtotalGhs * promoApplied.percent) / 100) : 0;
  const totalGhs = Math.max(1, subtotalGhs - discountGhs);

  const matchPreferences: ServiceMatchPreferences = useMemo(
    () => ({
      category_group: categoryGroup,
      preferred_gender: preferredGender,
      preferred_age_range: isPersonalOrHome ? ageRange : undefined,
      service_arrangement: isPersonalOrHome ? arrangementId : undefined,
      service_arrangement_label: isPersonalOrHome ? selectedArrangement?.label : undefined,
      experience_level: isPersonalOrHome ? experienceLevel : undefined,
      preferred_languages: isPersonalOrHome ? languages : undefined,
      special_duties: selectedDuties,
      property_type: isTrades ? propertyType : undefined,
      turnaround_speed: isDigital
        ? turnaroundSpeed === 'express'
          ? 'Express Priority (24–48 Hours)'
          : 'Standard (3–5 Days)'
        : undefined,
      urgency: isTrades ? urgency : turnaroundSpeed,
      reference_url: isDigital && referenceUrl.trim() ? referenceUrl.trim() : undefined,
      custom_brief: customBrief.trim() || undefined,
    }),
    [
      categoryGroup,
      preferredGender,
      isPersonalOrHome,
      ageRange,
      arrangementId,
      selectedArrangement,
      experienceLevel,
      languages,
      selectedDuties,
      isTrades,
      propertyType,
      isDigital,
      turnaroundSpeed,
      urgency,
      referenceUrl,
      customBrief,
    ]
  );

  const preferenceChips = useMemo(
    () => buildPreferenceSummaryChips(matchPreferences),
    [matchPreferences]
  );

  const realProCount = useMemo(() => {
    if (!service?.slug) return 0;
    return proMatchIndex.filter((p) => {
      if (!p.service_slugs?.includes(service.slug)) return false;
      if (track === 'in_person' && p.country_code !== countryCode) return false;
      if (preferredGender !== 'any' && p.gender !== preferredGender) return false;
      return true;
    }).length;
  }, [proMatchIndex, service?.slug, track, countryCode, preferredGender]);

  const scrollToWizardTop = () => {
    topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const toggleLanguage = (lang: string) => {
    setLanguages((prev) =>
      prev.includes(lang)
        ? prev.length > 1
          ? prev.filter((x) => x !== lang)
          : prev
        : [...prev, lang]
    );
  };

  const toggleDuty = (duty: string) => {
    setSelectedDuties((prev) =>
      prev.includes(duty) ? prev.filter((x) => x !== duty) : [...prev, duty]
    );
  };

  const toggleAddon = (id: string) => {
    setSelectedAddonIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleFindMatch = () => {
    setIsMatching(true);
    setMatchComplete(false);
    setMatchPhase(0);
    setStep(2);
    scrollToWizardTop();

    window.setTimeout(() => setMatchPhase(1), 600);
    window.setTimeout(() => setMatchPhase(2), 1200);
    window.setTimeout(() => {
      setIsMatching(false);
      setMatchComplete(true);
    }, 1800);
  };

  const handleShareQuote = async () => {
    const summaryText = [
      `HorPal Services — 100% Match Quote`,
      `Service: ${service.title}`,
      `Category: ${categoryMeta.title}`,
      `Preferences: ${preferenceChips.join(' • ')}`,
      `Estimated Escrow Total: ${formatFromGhs(totalGhs)} (${formatGhs(totalGhs)})`,
      `Protected by HorPal Escrow • 4-Digit Safe-Handshake PIN • Free Re-Match Guarantee`,
      `Book now: https://www.horpal.com/services/${service.slug}`,
    ].join('\n');

    try {
      await navigator.clipboard.writeText(summaryText);
      toast.success('Match quote copied! Share with family or partner.');
    } catch {
      toast.success('Saved! Review your match summary anytime.');
    }
    if (onToggleFavorite) {
      onToggleFavorite(service.slug);
    }
  };

  const handleApplyPromo = async () => {
    if (!promoInput.trim()) return;
    setValidatingPromo(true);
    try {
      const res = await fetch('/api/pillar4/validate-promo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: promoInput.trim(), subtotal_ghs: subtotalGhs }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setPromoApplied(null);
        toast.error(data?.error || 'Invalid promo code.');
        return;
      }
      setPromoApplied({
        code: data.code,
        percent: data.discount_percent,
        discountGhs: data.discount_ghs,
      });
      toast.success(`Promo ${data.code} applied (-${data.discount_percent}%)!`);
    } catch {
      toast.error('Could not check promo code.');
    } finally {
      setValidatingPromo(false);
    }
  };

  const saveDraftForAuth = () => {
    if (typeof window === 'undefined' || !service?.slug) return;
    try {
      window.sessionStorage.setItem(
        `horpal_match_draft_${service.slug}`,
        JSON.stringify({
          tier: effectiveTier,
          preferredGender,
          ageRange,
          arrangementId,
          experienceLevel,
          languages,
          selectedDuties,
          selectedAddonIds,
          customBrief,
          city,
          countryCode,
          phoneWhatsapp,
          step: 3,
        })
      );
    } catch {}
  };

  const handleEscrowCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      saveDraftForAuth();
      onRequireAuth();
      return;
    }
    if (!fullName.trim() || !phoneWhatsapp.trim()) {
      toast.error('Please enter your full name and WhatsApp / phone number.');
      return;
    }
    if (track === 'in_person' && activeCountry?.in_person_available === false) {
      toast.error(`In-person specialists are expanding to ${activeCountry.country_name} soon.`);
      return;
    }

    setCheckingOut(true);
    let navigating = false;
    try {
      const notesPieces: string[] = [];
      if (customBrief.trim()) notesPieces.push(customBrief.trim());
      if (referenceUrl.trim()) notesPieces.push(`Reference: ${referenceUrl.trim()}`);

      const res = await authFetch('/api/pillar4/orders/checkout', {
        method: 'POST',
        body: JSON.stringify({
          service_slug: service.slug,
          package_tier: effectiveTier,
          booking_frequency: frequency,
          selected_addon_ids: selectedAddonIds,
          preferred_gender: preferredGender,
          preferred_language: languages.join(', ') || 'English',
          service_country_code: countryCode,
          service_country_name: activeCountry.country_name,
          service_city: city.trim() || null,
          urgency: isTrades ? urgency : turnaroundSpeed,
          project_notes: notesPieces.join('\n') || null,
          match_preferences: matchPreferences,
          match_score: 100,
          customer_name: fullName.trim(),
          customer_email: email.trim() || user.email || undefined,
          contact_phone_whatsapp: phoneWhatsapp.trim(),
          is_gift_or_family_booking: isGift,
          recipient_name: isGift ? recipientName.trim() : null,
          recipient_phone: isGift ? recipientPhone.trim() : null,
          gift_note: isGift ? giftNote.trim() : null,
          promo_code: promoApplied?.code || null,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success || !data?.authorization_url) {
        throw new Error(data?.error || 'Could not launch secure escrow checkout.');
      }
      navigating = true;
      window.location.href = data.authorization_url;
    } catch (err: any) {
      toast.error(err?.message || 'Escrow checkout failed. Please retry.');
    } finally {
      if (!navigating) setCheckingOut(false);
    }
  };

  const tierCards = [
    {
      id: 'standard' as const,
      label: isDigital ? 'Starter' : 'Diagnostic / Single Fix',
      price: service.price_standard_ghs,
      turnaround: service.turnaround_standard,
      items: service.deliverables_standard || [],
    },
    {
      id: 'pro' as const,
      label: isDigital ? 'Executive Growth' : 'Multi-Point Service',
      badge: 'Most Popular',
      price: service.price_pro_ghs,
      turnaround: service.turnaround_pro,
      items: service.deliverables_pro || [],
    },
    {
      id: 'vip' as const,
      label: isDigital ? 'Luxury Enterprise' : 'Full Property / Urgent',
      badge: 'Priority',
      price: service.price_vip_ghs,
      turnaround: service.turnaround_vip,
      items: service.deliverables_vip || [],
    },
  ];

  const isUnavailableInPerson =
    track === 'in_person' && activeCountry && activeCountry.in_person_available === false;

  const wizardBody = (
    <div ref={topRef} className="space-y-5">
      {/* Progress Steps Bar */}
      <div className="grid grid-cols-3 gap-2">
        {[
          { n: 1, label: 'Preferences' },
          { n: 2, label: '100% Match' },
          { n: 3, label: 'Escrow Pay' },
        ].map((st) => {
          const done = step > st.n;
          const active = step === st.n;
          return (
            <button
              key={st.n}
              type="button"
              onClick={() => {
                if (st.n === 1) setStep(1);
                if (st.n === 2 && matchComplete) setStep(2);
              }}
              className={`text-left space-y-1.5 cursor-pointer disabled:cursor-default`}
              disabled={st.n > step && !(st.n === 2 && matchComplete)}
            >
              <div
                className={`h-1.5 rounded-full transition-all ${
                  active || done
                    ? 'bg-gradient-to-r from-[#F6E3A1] to-[#E8BD54]'
                    : 'bg-white/10'
                }`}
              />
              <div
                className={`text-[10px] sm:text-[11px] font-bold uppercase tracking-wider truncate ${
                  active ? 'text-[#F6E3A1]' : done ? 'text-emerald-300' : 'text-zinc-500'
                }`}
              >
                {done ? '✓ ' : `${st.n}. `}
                {st.label}
              </div>
            </button>
          );
        })}
      </div>

      {/* ================= STEP 1: PREFERENCE BUILDER ================= */}
      {step === 1 && (
        <div className="space-y-5">
          {/* Header summary */}
          <div className="rounded-2xl border border-[#E8BD54]/30 bg-gradient-to-r from-[#171208] via-[#0E0D14] to-[#091212] p-4 flex items-center gap-3.5">
            {service.image_url && (
              <img
                src={service.image_url}
                alt={service.title}
                className="w-16 h-16 rounded-xl object-cover shrink-0 border border-white/10"
              />
            )}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#F6E3A1]">
                <span>{categoryMeta.emoji} {categoryMeta.shortTitle}</span>
                <span className="text-zinc-500">•</span>
                <span className={track === 'digital' ? 'text-emerald-300' : 'text-amber-200'}>
                  {track === 'digital' ? 'Worldwide Digital' : 'Local In-Person'}
                </span>
              </div>
              <h3 className="text-base sm:text-lg font-bold text-white leading-snug mt-0.5 truncate">
                {service.title}
              </h3>
              <div className="text-xs text-zinc-400">
                Live estimate:{' '}
                <strong className="text-[#F6E3A1] text-sm">{formatFromGhs(subtotalGhs)}</strong>
              </div>
            </div>
          </div>

          {/* HOME CARE & PERSONAL / EVENTS PREFERENCES */}
          {isPersonalOrHome && (
            <>
              {/* Gender Preference */}
              <div className="space-y-2.5">
                <label className="block text-sm font-bold text-white">Preferred Gender</label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'female' as const, label: '👩 Female' },
                    { id: 'male' as const, label: '👨 Male' },
                    { id: 'any' as const, label: '✨ No Pref' },
                  ].map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => setPreferredGender(g.id)}
                      className={`min-h-[48px] px-2.5 rounded-2xl border text-xs sm:text-sm font-bold transition cursor-pointer ${
                        preferredGender === g.id
                          ? 'border-[#E8BD54] bg-[#E8BD54]/20 text-[#F6E3A1] shadow-[0_0_20px_rgba(232,189,84,0.18)]'
                          : 'border-white/12 bg-white/[0.03] text-zinc-200 hover:border-white/30'
                      }`}
                    >
                      {g.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Preferred Age Range */}
              <div className="space-y-2.5">
                <label className="block text-sm font-bold text-white">Preferred Age Range</label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {PREFERRED_AGE_OPTIONS.map((age) => (
                    <button
                      key={age}
                      type="button"
                      onClick={() => setAgeRange(age)}
                      className={`min-h-[44px] px-3 rounded-xl border text-xs font-bold transition cursor-pointer ${
                        ageRange === age
                          ? 'border-[#E8BD54] bg-[#E8BD54]/20 text-[#F6E3A1]'
                          : 'border-white/12 bg-white/[0.03] text-zinc-300 hover:border-white/30'
                      }`}
                    >
                      {age}
                    </button>
                  ))}
                </div>
              </div>

              {/* Service Arrangement (dynamically updates price!) */}
              {arrangementOptions.length > 0 && (
                <div className="space-y-2.5">
                  <label className="block text-sm font-bold text-white">
                    Service Arrangement <span className="text-xs font-normal text-zinc-400">(updates live price)</span>
                  </label>
                  <div className="grid grid-cols-2 gap-2.5">
                    {arrangementOptions.map((opt) => {
                      const optPrice =
                        opt.mappedTier === 'standard'
                          ? service.price_standard_ghs
                          : opt.mappedTier === 'vip'
                          ? service.price_vip_ghs
                          : service.price_pro_ghs;
                      const active = arrangementId === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setArrangementId(opt.id)}
                          className={`text-left rounded-2xl border p-3.5 transition cursor-pointer space-y-1 ${
                            active
                              ? 'border-[#E8BD54] bg-[#E8BD54]/15 shadow-[0_0_22px_rgba(232,189,84,0.16)]'
                              : 'border-white/12 bg-white/[0.03] hover:border-white/25'
                          }`}
                        >
                          <div className="text-xs sm:text-sm font-bold text-white leading-tight">
                            {opt.label}
                          </div>
                          <div className="text-[11px] text-zinc-400 leading-tight">
                            {opt.subtitle}
                          </div>
                          <div className="text-xs font-black text-[#F6E3A1] pt-1">
                            {formatFromGhs(optPrice)}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Experience Level */}
              <div className="space-y-2.5">
                <label className="block text-sm font-bold text-white">Experience &amp; Verification Level</label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {EXPERIENCE_LEVEL_OPTIONS.map((exp) => (
                    <button
                      key={exp.id}
                      type="button"
                      onClick={() => setExperienceLevel(exp.id)}
                      className={`text-left rounded-xl border p-3 transition cursor-pointer ${
                        experienceLevel === exp.id
                          ? 'border-emerald-400 bg-emerald-500/15 text-emerald-100'
                          : 'border-white/12 bg-white/[0.03] text-zinc-300 hover:border-white/25'
                      }`}
                    >
                      <div className="text-xs font-bold leading-snug">{exp.label}</div>
                      <div className="text-[10px] opacity-75 mt-0.5">{exp.note}</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Languages Multi-Select */}
              <div className="space-y-2.5">
                <label className="block text-sm font-bold text-white">Preferred Language(s)</label>
                <div className="flex flex-wrap gap-2">
                  {PREFERRED_LANGUAGE_OPTIONS.map((lang) => {
                    const active = languages.includes(lang);
                    return (
                      <button
                        key={lang}
                        type="button"
                        onClick={() => toggleLanguage(lang)}
                        className={`min-h-[38px] px-3.5 rounded-full border text-xs font-bold transition cursor-pointer ${
                          active
                            ? 'border-[#E8BD54] bg-[#E8BD54]/20 text-[#F6E3A1]'
                            : 'border-white/12 bg-white/[0.03] text-zinc-300 hover:border-white/30'
                        }`}
                      >
                        {active ? '✓ ' : ''}
                        {lang}
                      </button>
                    );
                  })}
                </div>
              </div>

              {service.supports_recurring && (
                <div className="space-y-2">
                  <label className="block text-sm font-bold text-white">
                    Booking Frequency <span className="text-xs font-normal text-emerald-300">(save on recurring!)</span>
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: 'one_time', label: 'One-Time' },
                      { id: 'weekly', label: 'Weekly -10%' },
                      { id: 'monthly', label: 'Monthly -15%' },
                    ].map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setFrequency(f.id as any)}
                        className={`min-h-[42px] px-2 rounded-xl border text-xs font-bold cursor-pointer ${
                          frequency === f.id
                            ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                            : 'border-white/12 bg-white/[0.03] text-zinc-300'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {/* DIGITAL & TECH / TRADES TIER PICKER */}
          {(isDigital || isTrades) && (
            <>
              <div className="space-y-2.5">
                <label className="block text-sm font-bold text-white">
                  {isDigital ? 'Choose Package Tier' : 'Choose Service Scope'}
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {tierCards.map((t) => {
                    const active = tier === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setTier(t.id)}
                        className={`text-left rounded-2xl border p-4 transition cursor-pointer flex flex-col justify-between gap-2 ${
                          active
                            ? 'border-[#E8BD54] bg-[#E8BD54]/14 shadow-[0_0_24px_rgba(232,189,84,0.16)]'
                            : 'border-white/12 bg-white/[0.03] hover:border-white/25'
                        }`}
                      >
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-xs sm:text-sm font-bold text-white">{t.label}</span>
                            {t.badge && (
                              <span className="px-1.5 py-0.5 rounded-full bg-[#E8BD54] text-black text-[9px] font-black shrink-0">
                                {t.badge}
                              </span>
                            )}
                          </div>
                          <div className="text-lg font-black text-[#F6E3A1]">
                            {formatFromGhs(t.price)}
                          </div>
                          <div className="text-[11px] text-zinc-400">{t.turnaround}</div>
                        </div>
                        <ul className="space-y-1 pt-2 border-t border-white/10">
                          {t.items.slice(0, 2).map((item: string, idx: number) => (
                            <li key={idx} className="text-[11px] text-zinc-300 flex items-start gap-1.5">
                              <Check className="w-3 h-3 text-emerald-400 shrink-0 mt-0.5" />
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                      </button>
                    );
                  })}
                </div>
              </div>

              {isDigital && (
                <>
                  <div className="space-y-2">
                    <label className="block text-sm font-bold text-white">Turnaround Speed</label>
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => setTurnaroundSpeed('standard')}
                        className={`min-h-[44px] px-3 rounded-xl border text-xs font-bold cursor-pointer ${
                          turnaroundSpeed === 'standard'
                            ? 'border-[#E8BD54] bg-[#E8BD54]/20 text-[#F6E3A1]'
                            : 'border-white/12 bg-white/[0.03] text-zinc-300'
                        }`}
                      >
                        Standard (3–5 Days)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setTurnaroundSpeed('express');
                          if (!selectedAddonIds.includes('express_24h_placement')) {
                            setSelectedAddonIds((prev) => [...prev, 'express_24h_placement']);
                          }
                        }}
                        className={`min-h-[44px] px-3 rounded-xl border text-xs font-bold cursor-pointer ${
                          turnaroundSpeed === 'express'
                            ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                            : 'border-white/12 bg-white/[0.03] text-zinc-300'
                        }`}
                      >
                        ⚡ Express (24–48 Hrs)
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="block text-sm font-bold text-white">
                      Specialist Preference <span className="text-xs font-normal text-zinc-400">(optional)</span>
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {[
                        { id: 'any' as const, label: '✨ No Pref' },
                        { id: 'female' as const, label: '👩 Female Pro' },
                        { id: 'male' as const, label: '👨 Male Pro' },
                      ].map((g) => (
                        <button
                          key={g.id}
                          type="button"
                          onClick={() => setPreferredGender(g.id)}
                          className={`min-h-[42px] px-2 rounded-xl border text-xs font-bold cursor-pointer ${
                            preferredGender === g.id
                              ? 'border-[#E8BD54] bg-[#E8BD54]/20 text-[#F6E3A1]'
                              : 'border-white/12 bg-white/[0.03] text-zinc-300'
                          }`}
                        >
                          {g.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="space-y-1.5 block">
                    <span className="text-sm font-bold text-white">Reference URL (optional)</span>
                    <input
                      type="url"
                      value={referenceUrl}
                      onChange={(e) => setReferenceUrl(e.target.value)}
                      placeholder="https://example.com or inspiration link"
                      className="w-full min-h-[44px] rounded-xl bg-black/70 border border-white/15 px-3.5 text-sm text-white outline-none focus:border-[#E8BD54]"
                    />
                  </label>
                </>
              )}

              {isTrades && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="block text-sm font-bold text-white">Property Type</label>
                    <div className="grid grid-cols-2 gap-2">
                      {['Apartment / Home', 'Office / Commercial'].map((pt) => (
                        <button
                          key={pt}
                          type="button"
                          onClick={() => setPropertyType(pt)}
                          className={`min-h-[44px] px-2.5 rounded-xl border text-xs font-bold cursor-pointer ${
                            propertyType === pt
                              ? 'border-[#E8BD54] bg-[#E8BD54]/20 text-[#F6E3A1]'
                              : 'border-white/12 bg-white/[0.03] text-zinc-300'
                          }`}
                        >
                          {pt}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-2">
                    <label className="block text-sm font-bold text-white">Urgency</label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setUrgency('standard')}
                        className={`min-h-[44px] px-2.5 rounded-xl border text-xs font-bold cursor-pointer ${
                          urgency === 'standard'
                            ? 'border-[#E8BD54] bg-[#E8BD54]/20 text-[#F6E3A1]'
                            : 'border-white/12 bg-white/[0.03] text-zinc-300'
                        }`}
                      >
                        Scheduled
                      </button>
                      <button
                        type="button"
                        onClick={() => setUrgency('express')}
                        className={`min-h-[44px] px-2.5 rounded-xl border text-xs font-bold cursor-pointer ${
                          urgency === 'express'
                            ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                            : 'border-white/12 bg-white/[0.03] text-zinc-300'
                        }`}
                      >
                        ⚡ Same-Day Urgent
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}

          {/* Special Requirements / Duties Chips */}
          {!isDigital && dutyChips.length > 0 && (
            <div className="space-y-2.5">
              <label className="block text-sm font-bold text-white">
                {isTrades ? 'Select Issue(s) / Tasks' : 'Special Requirements & Duties'}
              </label>
              <div className="flex flex-wrap gap-2">
                {dutyChips.map((duty) => {
                  const active = selectedDuties.includes(duty);
                  return (
                    <button
                      key={duty}
                      type="button"
                      onClick={() => toggleDuty(duty)}
                      className={`min-h-[38px] px-3 py-1.5 rounded-full border text-xs font-semibold transition cursor-pointer ${
                        active
                          ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                          : 'border-white/12 bg-white/[0.03] text-zinc-300 hover:border-white/30'
                      }`}
                    >
                      {active ? '✓ ' : '+ '}
                      {duty}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Custom Note / Vision */}
          <label className="space-y-2 block">
            <span className="text-sm font-bold text-white">
              {isDigital ? 'Project Vision & Notes' : 'Custom Request Note (optional)'}
            </span>
            <textarea
              rows={3}
              value={customBrief}
              onChange={(e) => setCustomBrief(e.target.value)}
              placeholder={
                isDigital
                  ? 'Describe your goals, brand vibe, target audience, or deliverables...'
                  : 'Tell us anything specific you want in your matched specialist...'
              }
              className="w-full rounded-2xl bg-black/70 border border-white/15 focus:border-[#E8BD54] px-4 py-3 text-sm text-white placeholder-zinc-500 outline-none"
            />
          </label>

          {/* Primary CTA */}
          <div className="pt-2 space-y-2">
            <button
              type="button"
              onClick={handleFindMatch}
              className="w-full min-h-[54px] px-6 rounded-2xl bg-gradient-to-r from-[#F6E3A1] via-[#E8BD54] to-[#C8962E] hover:brightness-105 text-black font-black text-sm sm:text-base flex items-center justify-center gap-2 cursor-pointer shadow-[0_0_30px_rgba(232,189,84,0.35)] transition active:scale-[0.99]"
            >
              <Sparkles className="w-5 h-5" />
              <span>Find My 100% Match ✨</span>
            </button>
            <p className="text-[11px] text-center text-zinc-400">
              Free instant match preview • Zero payment until you review your match
            </p>
          </div>
        </div>
      )}

      {/* ================= STEP 2: LIVE ANIMATION → "100% MATCH FOUND!" ================= */}
      {step === 2 && isMatching && (
        <div className="rounded-3xl border border-[#E8BD54]/45 bg-gradient-to-b from-[#151109] via-[#0B0B12] to-[#081312] p-8 sm:p-12 text-center space-y-6">
          <div className="relative w-20 h-20 mx-auto">
            <div className="absolute inset-0 rounded-full border-4 border-[#E8BD54]/20" />
            <div className="absolute inset-0 rounded-full border-4 border-transparent border-t-[#E8BD54] border-r-emerald-400 animate-spin" />
            <div className="absolute inset-0 flex items-center justify-center">
              <Sparkles className="w-8 h-8 text-[#F6E3A1] animate-pulse" />
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-black uppercase tracking-[0.2em] text-[#E8BD54]">
              HorPal Concierge Matching Engine
            </div>
            <h3 className="text-xl sm:text-2xl font-bold text-white transition-all">
              {MATCH_STAGES[matchPhase]?.label}
            </h3>
          </div>

          {preferenceChips.length > 0 && (
            <div className="flex flex-wrap justify-center gap-1.5 max-w-md mx-auto">
              {preferenceChips.slice(0, 5).map((chip, i) => (
                <span
                  key={i}
                  className="px-3 py-1 rounded-full bg-white/[0.06] border border-[#E8BD54]/30 text-[11px] font-semibold text-[#F6E3A1]"
                >
                  {chip}
                </span>
              ))}
            </div>
          )}

          <div className="max-w-xs mx-auto h-2 rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#F6E3A1] via-[#E8BD54] to-emerald-400 transition-all duration-500"
              style={{ width: matchPhase === 0 ? '34%' : matchPhase === 1 ? '72%' : '98%' }}
            />
          </div>
        </div>
      )}

      {step === 2 && !isMatching && (
        <div className="space-y-5">
          {/* Jaw-Dropping "100% Match Found!" Card */}
          <div className="relative overflow-hidden rounded-3xl border-2 border-[#E8BD54]/70 bg-gradient-to-br from-[#1A1408] via-[#0C0C14] to-[#071813] p-5 sm:p-6 shadow-[0_0_50px_rgba(232,189,84,0.22)] space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-emerald-500/20 border border-emerald-400/60 text-emerald-200 text-xs font-black uppercase tracking-wider shadow-[0_0_18px_rgba(16,185,129,0.28)]">
                <CheckCircle2 className="w-4 h-4 text-emerald-300" />
                100% MATCH CONFIRMED
              </span>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#E8BD54]/15 border border-[#E8BD54]/45 text-[#F6E3A1] text-[11px] font-bold">
                <ShieldCheck className="w-3.5 h-3.5" />
                Verified ID &amp; Background Checked
              </span>
            </div>

            <div className="space-y-1.5">
              <h3 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
                🎯 100% Match Found!
              </h3>
              <p className="text-xs sm:text-sm text-zinc-300">
                We matched an available <strong className="text-[#F6E3A1]">{service.title}</strong>{' '}
                specialist tailored to every choice you selected.
              </p>
            </div>

            {/* Matched Preference Summary Chips */}
            {preferenceChips.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {preferenceChips.map((chip, idx) => (
                  <span
                    key={idx}
                    className="px-3 py-1 rounded-full bg-black/55 border border-[#E8BD54]/35 text-[11px] font-bold text-[#F6E3A1]"
                  >
                    ✓ {chip}
                  </span>
                ))}
              </div>
            )}

            {/* Curated Specialist Teaser */}
            <div className="rounded-2xl border border-white/12 bg-black/50 p-4 flex items-start gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#F6E3A1] to-[#A8741A] text-black font-black text-lg flex items-center justify-center shrink-0 shadow-lg">
                {preferredGender === 'female' ? '👩' : preferredGender === 'male' ? '👨' : '⭐'}
              </div>
              <div className="min-w-0 space-y-1 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold text-white text-sm sm:text-base">
                    {experienceLevel === 'certified'
                      ? 'Certified Tier Specialist'
                      : experienceLevel === 'senior'
                      ? 'Senior Executive Pro'
                      : 'Vetted HorPal Specialist'}
                  </div>
                  <span className="inline-flex items-center gap-1 text-xs font-black text-[#F6E3A1]">
                    <Star className="w-3.5 h-3.5 fill-current" /> 4.9 / 5
                  </span>
                </div>
                <div className="text-xs text-zinc-300 flex flex-wrap gap-x-2.5 gap-y-1">
                  <span>
                    {experienceLevel === 'senior' ? '5+ yrs exp' : '2+ yrs vetted exp'}
                  </span>
                  <span>•</span>
                  <span>{languages.join(', ')}</span>
                  {realProCount > 0 && (
                    <>
                      <span>•</span>
                      <span className="text-emerald-300 font-semibold">
                        {realProCount} verified ready now
                      </span>
                    </>
                  )}
                </div>
                <p className="text-[11px] text-amber-200/85 pt-1 flex items-center gap-1.5">
                  <Lock className="w-3 h-3 shrink-0" />
                  Exact specialist profile &amp; direct phone contact unlock immediately after Escrow confirmation.
                </p>
              </div>
            </div>
          </div>

          {/* 1-Tap Power Add-Ons */}
          <div className="space-y-2.5">
            <h4 className="text-sm font-bold text-white">
              Optional Concierge Upgrades <span className="text-xs font-normal text-zinc-400">(1-tap add)</span>
            </h4>
            <div className="space-y-2">
              {allAvailableAddons.map((addon: any) => {
                const checked = selectedAddonIds.includes(String(addon.id));
                return (
                  <button
                    key={addon.id}
                    type="button"
                    onClick={() => toggleAddon(String(addon.id))}
                    className={`w-full rounded-2xl border p-3.5 flex items-center justify-between gap-3 text-left transition cursor-pointer ${
                      checked
                        ? 'border-[#E8BD54] bg-[#E8BD54]/14'
                        : 'border-white/12 bg-[#0B0B12] hover:border-white/25'
                    }`}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs sm:text-sm font-bold text-white">
                        <span>{addon.emoji || '✨'}</span>
                        <span>{addon.label}</span>
                        {addon.isRecommended && (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[9px] font-black uppercase">
                            Recommended
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-zinc-400 leading-snug">
                        {addon.description}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-xs sm:text-sm font-black text-[#F6E3A1]">
                        +{formatFromGhs(addon.price_ghs)}
                      </div>
                      <div className={`text-[10px] font-bold ${checked ? 'text-emerald-300' : 'text-zinc-500'}`}>
                        {checked ? '✓ Added' : 'Tap to add'}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Transparent Price Breakdown + Promo */}
          <div className="rounded-2xl border border-white/12 bg-[#0B0B12] p-4 space-y-3">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Tag className="w-3.5 h-3.5 text-[#E8BD54] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={promoInput}
                  onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                  placeholder="Promo code (e.g. HORPAL10)"
                  className="w-full min-h-[42px] rounded-xl bg-black/70 border border-white/15 pl-9 pr-3 text-xs text-white outline-none focus:border-[#E8BD54]"
                />
              </div>
              <button
                type="button"
                disabled={validatingPromo}
                onClick={() => void handleApplyPromo()}
                className="min-h-[42px] px-4 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-white cursor-pointer"
              >
                {validatingPromo ? '...' : 'Apply'}
              </button>
            </div>

            <div className="space-y-1.5 text-xs text-zinc-300 border-t border-white/10 pt-3">
              <div className="flex justify-between">
                <span>
                  {service.title} ({selectedArrangement?.label || effectiveTier.toUpperCase()})
                </span>
                <strong className="text-white">{formatFromGhs(baseGhs)}</strong>
              </div>
              {selectedAddonObjects.map((a: any) => (
                <div key={a.id} className="flex justify-between">
                  <span className="truncate pr-2">{a.label}</span>
                  <strong className="text-white shrink-0">+{formatFromGhs(a.price_ghs)}</strong>
                </div>
              ))}
              {promoApplied && (
                <div className="flex justify-between text-emerald-300">
                  <span>Promo {promoApplied.code} (-{promoApplied.percent}%)</span>
                  <strong>-{formatFromGhs(discountGhs)}</strong>
                </div>
              )}
              <div className="flex items-baseline justify-between border-t border-white/10 pt-2.5">
                <span className="text-sm font-bold text-white">Escrow Total</span>
                <div className="text-right">
                  <div className="text-xl font-black text-[#F6E3A1]">{formatFromGhs(totalGhs)}</div>
                  <div className="text-[10px] text-zinc-400">
                    {isForeign ? formatSettlementCaption(totalGhs) : `${formatGhs(totalGhs)} settled via Paystack`}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Zero-Risk Escrow Promise Bar */}
          <div className="rounded-2xl border border-emerald-400/30 bg-emerald-950/25 px-4 py-3 text-[11px] sm:text-xs font-semibold text-emerald-200 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-center">
            <span className="inline-flex items-center gap-1"><Lock className="w-3.5 h-3.5" /> 100% Held in HorPal Escrow</span>
            <span className="opacity-50">•</span>
            <span className="inline-flex items-center gap-1"><KeyRound className="w-3.5 h-3.5" /> 4-Digit Safe-Handshake PIN</span>
            <span className="opacity-50">•</span>
            <span className="inline-flex items-center gap-1"><RefreshCw className="w-3.5 h-3.5" /> Free Re-Match Guarantee</span>
          </div>

          {/* 2 Action Buttons */}
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => {
                setStep(3);
                scrollToWizardTop();
              }}
              className="w-full min-h-[54px] px-6 rounded-2xl bg-gradient-to-r from-[#F6E3A1] via-[#E8BD54] to-[#C8962E] hover:brightness-105 text-black font-black text-sm sm:text-base flex items-center justify-center gap-2 cursor-pointer shadow-[0_0_28px_rgba(232,189,84,0.32)] transition"
            >
              <span>Continue to Book My Match →</span>
            </button>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setStep(1);
                  scrollToWizardTop();
                }}
                className="min-h-[44px] px-4 rounded-xl border border-white/15 bg-white/[0.04] hover:bg-white/[0.08] text-xs font-bold text-zinc-200 inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Edit Preferences
              </button>
              <button
                type="button"
                onClick={() => void handleShareQuote()}
                className="min-h-[44px] px-4 rounded-xl border border-[#E8BD54]/35 bg-[#E8BD54]/10 hover:bg-[#E8BD54]/18 text-xs font-bold text-[#F6E3A1] inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {isFavorited ? <Bookmark className="w-3.5 h-3.5 fill-current" /> : <Share2 className="w-3.5 h-3.5" />}
                Save / Share Quote
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= STEP 3: DETAILS, COUNTRY & ESCROW PAYMENT ================= */}
      {step === 3 && (
        <form onSubmit={(e) => void handleEscrowCheckout(e)} className="space-y-4">
          <div className="rounded-2xl border border-[#E8BD54]/35 bg-[#E8BD54]/10 p-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[10px] font-black uppercase tracking-wider text-emerald-300">
                ✓ 100% Match Locked
              </div>
              <div className="text-sm font-bold text-white truncate">{service.title}</div>
            </div>
            <div className="text-right shrink-0">
              <div className="text-lg font-black text-[#F6E3A1]">{formatFromGhs(totalGhs)}</div>
              <div className="text-[10px] text-zinc-300">{formatGhs(totalGhs)}</div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <label className="space-y-1.5 block">
              <span className="text-xs font-bold text-zinc-300">Full Name *</span>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Your full name"
                className="w-full min-h-[46px] rounded-xl bg-black/70 border border-white/15 focus:border-[#E8BD54] px-3.5 text-sm text-white outline-none"
              />
            </label>
            <label className="space-y-1.5 block">
              <span className="text-xs font-bold text-zinc-300">WhatsApp / Phone Number *</span>
              <input
                type="tel"
                required
                value={phoneWhatsapp}
                onChange={(e) => setPhoneWhatsapp(e.target.value)}
                placeholder="+233 24 000 0000"
                className="w-full min-h-[46px] rounded-xl bg-black/70 border border-white/15 focus:border-[#E8BD54] px-3.5 text-sm text-white outline-none"
              />
            </label>
          </div>

          <label className="space-y-1.5 block">
            <span className="text-xs font-bold text-zinc-300">Email Address *</span>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full min-h-[46px] rounded-xl bg-black/70 border border-white/15 focus:border-[#E8BD54] px-3.5 text-sm text-white outline-none"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <label className="space-y-1.5 block">
              <span className="text-xs font-bold text-zinc-300 flex items-center gap-1.5">
                {track === 'digital' ? <Globe className="w-3.5 h-3.5 text-emerald-400" /> : <MapPin className="w-3.5 h-3.5 text-[#E8BD54]" />}
                Country
              </span>
              <select
                value={countryCode}
                onChange={(e) => setCountryCode(e.target.value)}
                className="w-full min-h-[46px] rounded-xl bg-black/70 border border-white/15 px-3.5 text-sm text-white outline-none focus:border-[#E8BD54]"
              >
                {countries.map((c) => (
                  <option key={c.country_code} value={c.country_code} className="bg-[#0B0B12]">
                    {c.flag_emoji} {c.country_name}
                    {track === 'in_person'
                      ? c.in_person_available
                        ? ' — Live'
                        : ' — Soon'
                      : ''}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1.5 block">
              <span className="text-xs font-bold text-zinc-300">City / Area</span>
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder={track === 'digital' ? 'Remote / Any City' : 'e.g. Accra — East Legon'}
                className="w-full min-h-[46px] rounded-xl bg-black/70 border border-white/15 focus:border-[#E8BD54] px-3.5 text-sm text-white outline-none"
              />
            </label>
          </div>

          {/* Explicit Post-Payment Privacy Note */}
          <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-[11px] text-zinc-300 flex items-start gap-2">
            <Clock className="w-4 h-4 text-[#E8BD54] shrink-0 mt-0.5" />
            <span>
              {track === 'in_person'
                ? 'Exact street address & arrival instructions are collected securely on the very next step right after escrow confirmation.'
                : 'Kickoff schedule & project asset links are collected securely on the very next step right after escrow confirmation.'}
            </span>
          </div>

          {/* Gift / Family Booking Option */}
          <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-3.5 space-y-3">
            <label className="flex items-center gap-2.5 cursor-pointer text-xs font-bold text-[#F6E3A1]">
              <input
                type="checkbox"
                checked={isGift}
                onChange={(e) => setIsGift(e.target.checked)}
                className="w-4 h-4 accent-[#E8BD54]"
              />
              <Gift className="w-4 h-4 text-[#E8BD54]" />
              <span>Book for Family / Loved One Back Home</span>
            </label>
            {isGift && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  placeholder="Recipient Full Name"
                  className="min-h-[42px] rounded-xl bg-black/70 border border-white/15 px-3 text-xs text-white outline-none"
                />
                <input
                  type="tel"
                  value={recipientPhone}
                  onChange={(e) => setRecipientPhone(e.target.value)}
                  placeholder="Recipient WhatsApp / Phone"
                  className="min-h-[42px] rounded-xl bg-black/70 border border-white/15 px-3 text-xs text-white outline-none"
                />
                <input
                  type="text"
                  value={giftNote}
                  onChange={(e) => setGiftNote(e.target.value)}
                  placeholder="Short note (optional)"
                  className="sm:col-span-2 min-h-[42px] rounded-xl bg-black/70 border border-white/15 px-3 text-xs text-white outline-none"
                />
              </div>
            )}
          </div>

          {isUnavailableInPerson && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-950/30 p-3 text-xs text-amber-200 font-semibold">
              In-person pros are expanding to {activeCountry.flag_emoji} {activeCountry.country_name} soon. Switch to a live market or explore Digital Pros (worldwide).
            </div>
          )}

          <div className="space-y-2.5 pt-1">
            <button
              type="submit"
              disabled={checkingOut || isUnavailableInPerson}
              className="w-full min-h-[54px] px-6 rounded-2xl bg-gradient-to-r from-[#F6E3A1] via-[#E8BD54] to-[#C8962E] hover:brightness-105 text-black font-black text-sm sm:text-base flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 shadow-[0_0_28px_rgba(232,189,84,0.32)]"
            >
              {checkingOut ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>Opening Secure Escrow...</span>
                </>
              ) : (
                <>
                  <Lock className="w-4 h-4" />
                  <span>
                    {user ? 'Lock Match & Pay Into Escrow' : 'Sign In Free & Pay Into Escrow'}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="text-xs font-bold text-zinc-400 hover:text-white inline-flex items-center gap-1 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Back to Match Summary
              </button>
              <span className="text-[10px] text-zinc-500">
                Card • MoMo • Bank via Paystack
              </span>
            </div>
          </div>
        </form>
      )}
    </div>
  );

  if (mode === 'embedded') {
    return (
      <div className="rounded-3xl border border-[#E8BD54]/30 bg-[#0B0B12] p-5 sm:p-8 shadow-[0_24px_70px_rgba(0,0,0,0.45)]">
        {wizardBody}
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-[135] bg-black/80 backdrop-blur-md flex justify-end"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl h-full bg-[#07070D] border-l border-[#E8BD54]/35 flex flex-col shadow-2xl"
      >
        <div className="sticky top-0 z-10 px-5 py-4 bg-[#07070D]/95 backdrop-blur-xl border-b border-white/10 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[10px] font-black uppercase tracking-widest text-[#E8BD54]">
              HorPal Concierge Matcher
            </div>
            <h2 className="text-base sm:text-lg font-bold text-white truncate">
              {service.title}
            </h2>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close match wizard"
              className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-5 pb-10">
          {wizardBody}
        </div>
      </div>
    </div>
  );
}
