'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  Check,
  ShieldCheck,
  Lock,
  KeyRound,
  RefreshCw,
  Gift,
  Tag,
  Calendar,
  MapPin,
  Globe,
  Loader2,
  Sparkles,
  X,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { supabase } from '@/utils/supabase';
import { authFetch } from '@/utils/authFetch';
import {
  startGoogleOAuth,
  createOAuthSafetyTimeout,
  OAUTH_TIMEOUT_MESSAGE,
} from '@/utils/authHelpers';
import { useCurrency } from '@/components/CurrencyProvider';
import { GoogleLogoSvg } from '@/components/auth/PillarAuditBanner';
import { ServicesHeader } from './ServicesHeader';
import { ServiceMatchWizard } from './ServiceMatchWizard';
import { CATEGORY_BOX_MAP, resolveCategoryGroup } from '@/lib/pillar4/categories';

type GuaranteeKey = 'vetted' | 'escrow' | 'pin' | 'rematch';

const GUARANTEE_SHEETS: Record<
  GuaranteeKey,
  {
    title: string;
    subtitle: string;
    bullets: string[];
  }
> = {
  vetted: {
    title: 'Vetted HorPal Specialists',
    subtitle: 'Identity-checked, portfolio-audited professionals — zero random listings.',
    bullets: [
      'Every specialist completes manual ID verification and craft review before approval.',
      'Client ratings, completed jobs, and punctuality scores are tracked on every booking.',
      'Your personal contact details stay private until your order is securely confirmed.',
    ],
  },
  escrow: {
    title: '100% Escrow Protected',
    subtitle: 'Your payment is held safely by HorPal until your service is verified complete.',
    bullets: [
      'Funds are secured via encrypted Paystack settlement — specialists are never paid upfront.',
      'Payout is only released after your deliverables or on-site work match your selected package.',
      'Full dispute protection and dedicated HorPal concierge support throughout your booking.',
    ],
  },
  pin: {
    title: '4-Digit Safe-Handshake PIN',
    subtitle: 'Two-stage verification protects both arrival and final sign-off.',
    bullets: [
      'You receive a private Arrival PIN and Completion PIN inside your live Order Tracker.',
      'Share the Start PIN when your specialist arrives or kicks off your project.',
      'Release the Completion PIN only when you are 100% satisfied with the finished result.',
    ],
  },
  rematch: {
    title: 'Free Re-Match Guarantee',
    subtitle: 'Not thrilled with your assigned specialist? We re-match you free of charge.',
    bullets: [
      'Request an instant Free Re-Match right inside your Order Tracker with zero extra fees.',
      'Our dispatch team prioritizes pairing you with another top-rated vetted specialist fast.',
      'If we cannot fulfill your booking on time, your escrow payment is protected for refund.',
    ],
  },
};

export default function ServiceBookingPageClient({ slug }: { slug: string }) {
  const searchParams = useSearchParams();
  const { formatFromGhs, formatSettlementCaption, isForeign, formatGhs } = useCurrency();

  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<any>(null);
  const [service, setService] = useState<any | null>(null);
  const [countries, setCountries] = useState<any[]>([]);
  const [proMatchIndex, setProMatchIndex] = useState<any[]>([]);
  const [ordersCount, setOrdersCount] = useState(0);
  const [showGoogleGate, setShowGoogleGate] = useState(false);
  const [isOAuthLoading, setIsOAuthLoading] = useState(false);
  const [activeGuarantee, setActiveGuarantee] = useState<GuaranteeKey | null>(null);
  const [showTierCompare, setShowTierCompare] = useState(false);

  // Form state with URL prefill support (from Concierge drawer)
  const initialTierParam = searchParams.get('tier');
  const initialGenderParam = searchParams.get('gender');
  const [tier, setTier] = useState<'standard' | 'pro' | 'vip'>(
    initialTierParam === 'standard' || initialTierParam === 'vip' ? initialTierParam : 'pro'
  );
  const [frequency, setFrequency] = useState<'one_time' | 'weekly' | 'monthly'>('one_time');
  const [selectedAddonIds, setSelectedAddonIds] = useState<string[]>([]);
  const [preferredGender, setPreferredGender] = useState<'female' | 'male' | 'any'>(
    initialGenderParam === 'female' || initialGenderParam === 'male' ? initialGenderParam : 'any'
  );
  const [preferredLanguage, setPreferredLanguage] = useState('English');
  const [countryCode, setCountryCode] = useState(searchParams.get('country') || 'GH');
  const [city, setCity] = useState(searchParams.get('city') || '');
  const [preferredDate, setPreferredDate] = useState('');
  const [preferredTimeSlot, setPreferredTimeSlot] = useState('Morning (8am – 12pm)');
  const [urgency, setUrgency] = useState<'standard' | 'express'>('standard');
  const [projectNotes, setProjectNotes] = useState('');
  const [isGift, setIsGift] = useState(false);
  const [recipientName, setRecipientName] = useState('');
  const [recipientPhone, setRecipientPhone] = useState('');
  const [giftNote, setGiftNote] = useState('');

  const [promoInput, setPromoInput] = useState('');
  const [promoApplied, setPromoApplied] = useState<{
    code: string;
    percent: number;
    discountGhs: number;
  } | null>(null);
  const [validatingPromo, setValidatingPromo] = useState(false);
  const [checkingOut, setCheckingOut] = useState(false);

  const [waitlistEmail, setWaitlistEmail] = useState('');
  const [joiningWaitlist, setJoiningWaitlist] = useState(false);

  // Always reset checkout button if user navigates back from Paystack (bfcache)
  useEffect(() => {
    const onPageShow = () => setCheckingOut(false);
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, []);

  const loadData = useCallback(async () => {
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const activeUser = session?.user || null;
      setUser(activeUser);
      if (activeUser?.email) setWaitlistEmail((v) => v || activeUser.email || '');

      const res = activeUser
        ? await authFetch('/api/pillar4/catalog')
        : await fetch('/api/pillar4/catalog', { cache: 'no-store' });
      const data = await res.json();
      if (data?.success) {
        const list = data.services || [];
        const match = list.find((s: any) => s.slug === slug) || null;
        setService(match);
        setCountries(data.countries || []);
        setProMatchIndex(data.proMatchIndex || []);
        setOrdersCount(Array.isArray(data.orders) ? data.orders.length : 0);
        if (!searchParams.get('country') && data.detectedCountry?.code) {
          setCountryCode(data.detectedCountry.code);
        }
      }
    } catch (err) {
      console.error('[ServiceBookingPageClient] load error:', err);
    } finally {
      setLoading(false);
    }
  }, [slug, searchParams]);

  useEffect(() => {
    void loadData();
    const { data: listener } = supabase.auth.onAuthStateChange(() => {
      void loadData();
    });
    return () => listener.subscription.unsubscribe();
  }, [loadData]);

  const track: 'digital' | 'in_person' = service?.track === 'in_person' ? 'in_person' : 'digital';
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

  const baseGhs = useMemo(() => {
    if (!service) return 0;
    const raw =
      tier === 'standard'
        ? service.price_standard_ghs
        : tier === 'vip'
        ? service.price_vip_ghs
        : service.price_pro_ghs;
    let val = Number(raw || 0);
    if (service.supports_recurring && frequency === 'weekly') val = Math.round(val * 0.9);
    if (service.supports_recurring && frequency === 'monthly') val = Math.round(val * 0.85);
    return val;
  }, [service, tier, frequency]);

  const addonsList: any[] = useMemo(
    () => (Array.isArray(service?.addons) ? service.addons : []),
    [service]
  );

  const selectedAddons = useMemo(
    () => addonsList.filter((a) => selectedAddonIds.includes(a.id)),
    [addonsList, selectedAddonIds]
  );

  const addonsGhs = useMemo(
    () => selectedAddons.reduce((acc, a) => acc + Number(a.price_ghs || 0), 0),
    [selectedAddons]
  );

  const subtotalGhs = baseGhs + addonsGhs;
  const discountGhs = promoApplied ? Math.round((subtotalGhs * promoApplied.percent) / 100) : 0;
  const totalGhs = Math.max(1, subtotalGhs - discountGhs);

  const matchedProCount = useMemo(() => {
    if (!service?.slug) return 0;
    return proMatchIndex.filter((p) => {
      if (!p.service_slugs?.includes(service.slug)) return false;
      if (track === 'in_person' && p.country_code !== countryCode) return false;
      if (preferredGender !== 'any' && p.gender !== preferredGender) return false;
      return true;
    }).length;
  }, [proMatchIndex, service, track, countryCode, preferredGender]);

  const toggleAddon = (id: string) => {
    setSelectedAddonIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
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

  const handleJoinWaitlist = async (e: React.FormEvent) => {
    e.preventDefault();
    setJoiningWaitlist(true);
    try {
      const res = await authFetch('/api/pillar4/waitlist', {
        method: 'POST',
        body: JSON.stringify({
          email: waitlistEmail.trim(),
          country_code: activeCountry.country_code,
          country_name: activeCountry.country_name,
          service_slug: service?.slug || slug,
        }),
      });
      const data = await res.json();
      if (res.ok && data?.success) toast.success(data.message);
      else toast.error(data?.error || 'Could not join waitlist.');
    } finally {
      setJoiningWaitlist(false);
    }
  };

  const handleCheckout = async () => {
    if (!user) {
      setShowGoogleGate(true);
      return;
    }
    if (!service?.slug) {
      toast.error('Service details are still loading. Please try again.');
      return;
    }
    if (track === 'in_person' && activeCountry && activeCountry.in_person_available === false) {
      toast.error(`In-person specialists are expanding to ${activeCountry.country_name} soon.`);
      return;
    }
    setCheckingOut(true);
    let navigating = false;
    try {
      const res = await authFetch('/api/pillar4/orders/checkout', {
        method: 'POST',
        body: JSON.stringify({
          service_slug: service.slug,
          package_tier: tier,
          booking_frequency: frequency,
          selected_addon_ids: selectedAddonIds,
          preferred_gender: preferredGender,
          preferred_language: preferredLanguage,
          service_country_code: countryCode,
          service_country_name: activeCountry.country_name,
          service_city: city.trim() || null,
          preferred_date: preferredDate || null,
          preferred_time_slot: preferredTimeSlot,
          urgency,
          project_notes: projectNotes.trim() || null,
          is_gift_or_family_booking: isGift,
          recipient_name: isGift ? recipientName.trim() : null,
          recipient_phone: isGift ? recipientPhone.trim() : null,
          gift_note: isGift ? giftNote.trim() : null,
          promo_code: promoApplied?.code || null,
          customer_email: user.email || undefined,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success || !data?.authorization_url) {
        throw new Error(data?.error || 'Could not launch secure checkout. Please try again.');
      }
      navigating = true;
      window.location.href = data.authorization_url;
    } catch (err: any) {
      toast.error(err?.message || 'Checkout failed. Please try again.');
    } finally {
      // ALWAYS reset BOTH main button & sticky mobile bottom bar button if navigation did not start
      if (!navigating) {
        setCheckingOut(false);
      }
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#050508] text-white">
        <ServicesHeader active="services" user={user} ordersCount={ordersCount} />
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 flex justify-center">
          <Loader2 className="w-8 h-8 text-[#E8BD54] animate-spin" />
        </div>
      </div>
    );
  }

  if (!service) {
    return (
      <div className="min-h-screen bg-[#050508] text-white">
        <ServicesHeader active="services" user={user} ordersCount={ordersCount} />
        <div className="max-w-xl mx-auto px-4 py-20 text-center space-y-5">
          <h1 className="text-3xl font-bold">Service Not Found</h1>
          <p className="text-base text-zinc-400">
            This service may have moved or been updated. Explore all 21 flagship HorPal services below.
          </p>
          <Link
            href="/services"
            className="inline-flex items-center gap-2 min-h-[48px] px-7 rounded-2xl bg-[#E8BD54] text-black font-bold text-base"
          >
            <ArrowLeft className="w-4 h-4" /> Back to All Services
          </Link>
        </div>
      </div>
    );
  }

  const tiers = [
    {
      id: 'standard' as const,
      label: 'Standard',
      price: service.price_standard_ghs,
      turnaround: service.turnaround_standard,
      items: service.deliverables_standard || [],
    },
    {
      id: 'pro' as const,
      label: 'Pro',
      badge: 'Most Popular',
      price: service.price_pro_ghs,
      turnaround: service.turnaround_pro,
      items: service.deliverables_pro || [],
    },
    {
      id: 'vip' as const,
      label: 'VIP Express',
      badge: 'Priority',
      price: service.price_vip_ghs,
      turnaround: service.turnaround_vip,
      items: service.deliverables_vip || [],
    },
  ];

  const isUnavailableInPerson =
    track === 'in_person' && activeCountry && activeCountry.in_person_available === false;

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-[#050508] text-white pb-28 lg:pb-16">
      <ServicesHeader
        active="services"
        user={user}
        ordersCount={ordersCount}
        onOpenAuth={() => setShowGoogleGate(true)}
      />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-10">
        {/* Back Breadcrumb */}
        <Link
          href="/services"
          className="inline-flex items-center gap-2 text-base font-medium text-zinc-300 hover:text-white transition"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to All Services
        </Link>

        {/* Hero Banner */}
        <section className="rounded-3xl overflow-hidden border border-white/10 bg-[#0B0B12]">
          <div className="relative aspect-[16/9] max-h-[420px] w-full overflow-hidden bg-black">
            <img
              src={service.image_url}
              alt={service.title}
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0B0B12] via-[#0B0B12]/40 to-transparent" />
            <div className="absolute bottom-0 inset-x-0 p-6 sm:p-10 space-y-3">
              <span
                className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-bold border backdrop-blur-md ${
                  track === 'digital'
                    ? 'bg-emerald-950/75 border-emerald-400/40 text-emerald-200'
                    : 'bg-black/75 border-[#E8BD54]/45 text-[#F6E3A1]'
                }`}
              >
                {track === 'digital' ? (
                  <><Globe className="w-3.5 h-3.5" /> Worldwide Remote Digital</>
                ) : (
                  <><MapPin className="w-3.5 h-3.5" /> Local In-Person Specialist</>
                )}
              </span>
              <h1 className="text-3xl sm:text-5xl font-bold tracking-tight leading-[1.1] text-white">
                {service.title}
              </h1>
            </div>
          </div>

          <div className="p-6 sm:p-10 pt-4 space-y-6">
            <p className="text-base sm:text-lg text-zinc-300 leading-relaxed max-w-4xl">
              {service.description}
            </p>

            {/* Interactive Guarantee Strip (tap any badge for sleek explanation sheet) */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-2">
              {(
                [
                  { id: 'vetted', icon: ShieldCheck, label: 'Vetted Pros' },
                  { id: 'escrow', icon: Lock, label: 'Escrow Protected' },
                  { id: 'pin', icon: KeyRound, label: '4-Digit Safe PIN' },
                  { id: 'rematch', icon: RefreshCw, label: 'Free Re-Match' },
                ] as const
              ).map((g) => {
                const Icon = g.icon;
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => setActiveGuarantee(g.id)}
                    className="select-none cursor-pointer flex items-center justify-between gap-2 rounded-2xl border border-white/12 hover:border-[#E8BD54]/60 bg-white/5 hover:bg-[#E8BD54]/10 active:scale-[0.98] px-4 py-3 text-sm sm:text-base font-semibold text-white transition text-left"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon className="w-5 h-5 text-[#E8BD54] shrink-0" />
                      <span className="truncate">{g.label}</span>
                    </span>
                    <span className="text-[10px] font-black uppercase text-[#E8BD54]/80 shrink-0">
                      Info
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Interactive Tier Comparison Table + Embedded Concierge Match Wizard */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="text-[11px] font-black uppercase tracking-widest text-[#E8BD54]">
                {CATEGORY_BOX_MAP[resolveCategoryGroup(service)].emoji}{' '}
                {CATEGORY_BOX_MAP[resolveCategoryGroup(service)].title}
              </div>
              <h2 className="text-2xl sm:text-3xl font-semibold text-white">
                Customize Your Preferences &amp; Get Matched
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setShowTierCompare((v) => !v)}
              className="select-none cursor-pointer inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E8BD54]/40 bg-[#E8BD54]/10 hover:bg-[#E8BD54]/20 text-xs font-bold text-[#F6E3A1] transition"
            >
              <span>Compare Standard vs. Pro vs. VIP</span>
              {showTierCompare ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          </div>

          {showTierCompare && (
            <div className="rounded-3xl border border-[#E8BD54]/30 bg-[#0B0B12] overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-white/10 bg-white/[0.03]">
                      <th className="py-3.5 px-4 font-bold text-zinc-400">Feature</th>
                      <th className="py-3.5 px-4 font-bold text-white">Standard</th>
                      <th className="py-3.5 px-4 font-bold text-[#F6E3A1]">Pro ★</th>
                      <th className="py-3.5 px-4 font-bold text-amber-300">VIP Express</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.07]">
                    <tr>
                      <td className="py-3 px-4 text-zinc-400 font-medium">Price</td>
                      <td className="py-3 px-4 font-bold text-white">{formatFromGhs(service.price_standard_ghs)}</td>
                      <td className="py-3 px-4 font-bold text-[#F6E3A1]">{formatFromGhs(service.price_pro_ghs)}</td>
                      <td className="py-3 px-4 font-bold text-amber-300">{formatFromGhs(service.price_vip_ghs)}</td>
                    </tr>
                    <tr>
                      <td className="py-3 px-4 text-zinc-400 font-medium">Turnaround / Scope</td>
                      <td className="py-3 px-4 text-zinc-200">{service.turnaround_standard}</td>
                      <td className="py-3 px-4 text-zinc-200">{service.turnaround_pro}</td>
                      <td className="py-3 px-4 text-emerald-300 font-semibold">{service.turnaround_vip}</td>
                    </tr>
                    <tr>
                      <td className="py-3 px-4 text-zinc-400 font-medium">Core Deliverable</td>
                      <td className="py-3 px-4 text-zinc-300">{service.deliverables_standard?.[0] || 'Included'}</td>
                      <td className="py-3 px-4 text-zinc-200">{service.deliverables_pro?.[0] || 'Included'}</td>
                      <td className="py-3 px-4 text-white font-medium">{service.deliverables_vip?.[0] || 'Full Suite'}</td>
                    </tr>
                    <tr>
                      <td className="py-3 px-4 text-zinc-400 font-medium">Escrow + 4-Digit PIN</td>
                      <td className="py-3 px-4 text-emerald-400 font-bold">✓ Included</td>
                      <td className="py-3 px-4 text-emerald-400 font-bold">✓ Included</td>
                      <td className="py-3 px-4 text-emerald-400 font-bold">✓ Included</td>
                    </tr>
                    <tr>
                      <td className="py-3 px-4 text-zinc-400 font-medium">Free Re-Match</td>
                      <td className="py-3 px-4 text-emerald-400 font-bold">✓ Included</td>
                      <td className="py-3 px-4 text-emerald-400 font-bold">✓ Included</td>
                      <td className="py-3 px-4 text-emerald-400 font-bold">✓ Instant VIP Swap</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <ServiceMatchWizard
            mode="embedded"
            service={service}
            countries={countries}
            proMatchIndex={proMatchIndex}
            defaultCountryCode={countryCode}
            user={user}
            initialTier={
              initialTierParam === 'standard' || initialTierParam === 'vip'
                ? initialTierParam
                : undefined
            }
            initialGender={
              initialGenderParam === 'female' || initialGenderParam === 'male'
                ? initialGenderParam
                : undefined
            }
            initialCity={searchParams.get('city') || undefined}
            onRequireAuth={() => setShowGoogleGate(true)}
          />

          {isUnavailableInPerson && (
            <div className="rounded-3xl border border-amber-500/40 bg-amber-950/25 p-5 sm:p-6 space-y-3">
              <p className="text-base text-amber-200 font-semibold">
                In-person pros are expanding to {activeCountry.flag_emoji}{' '}
                {activeCountry.country_name} soon. Join our priority launch alert list:
              </p>
              <form onSubmit={handleJoinWaitlist} className="flex flex-col sm:flex-row gap-3">
                <input
                  type="email"
                  required
                  value={waitlistEmail}
                  onChange={(e) => setWaitlistEmail(e.target.value)}
                  placeholder="Your email for priority launch alert"
                  className="flex-1 min-h-[48px] rounded-xl bg-black/70 border border-white/20 px-4 text-base text-white outline-none"
                />
                <button
                  type="submit"
                  disabled={joiningWaitlist}
                  className="min-h-[48px] px-6 rounded-xl bg-amber-400 text-black font-bold text-base cursor-pointer"
                >
                  {joiningWaitlist ? 'Saving...' : 'Join Waitlist'}
                </button>
              </form>
            </div>
          )}
        </section>
      </main>

      {/* Free Google Sign-In Gate */}
      {showGoogleGate && (
        <div className="fixed inset-0 z-[150] bg-black/85 backdrop-blur-xl flex items-center justify-center p-4">
          <div className="relative w-full max-w-md rounded-3xl border border-[#E8BD54]/45 bg-[#0A0A12] p-8 text-center space-y-6">
            <button
              type="button"
              onClick={() => setShowGoogleGate(false)}
              className="absolute top-4 right-4 w-9 h-9 rounded-full bg-white/10 flex items-center justify-center text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
            <h2 className="text-2xl font-bold text-white">Sign In Free to Book</h2>
            <p className="text-base text-zinc-300 leading-relaxed">
              Sign in with Google for free to reserve <strong className="text-[#F6E3A1]">{service.title}</strong> and track your order live.
            </p>
            <button
              type="button"
              disabled={isOAuthLoading}
              onClick={async () => {
                if (isOAuthLoading) return;
                setIsOAuthLoading(true);
                const clearTimer = createOAuthSafetyTimeout(() => {
                  setIsOAuthLoading(false);
                  toast.error(OAUTH_TIMEOUT_MESSAGE);
                }, 8000);
                const { error } = await startGoogleOAuth(`/services/${slug}`);
                if (error) {
                  clearTimer();
                  toast.error(error);
                  setIsOAuthLoading(false);
                }
              }}
              className="w-full min-h-[52px] rounded-2xl bg-white text-black font-bold text-base inline-flex items-center justify-center gap-3 cursor-pointer disabled:opacity-60"
            >
              {isOAuthLoading ? (
                <Loader2 className="w-4 h-4 animate-spin text-black" />
              ) : (
                <GoogleLogoSvg className="w-5 h-5" />
              )}
              <span>{isOAuthLoading ? 'Connecting to Google...' : 'Continue Free with Google'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Interactive Dark-Gold Guarantee Explanation Sheet */}
      {activeGuarantee && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={GUARANTEE_SHEETS[activeGuarantee].title}
          onClick={() => setActiveGuarantee(null)}
          className="fixed inset-0 z-[160] bg-black/80 backdrop-blur-xl flex items-end sm:items-center justify-center p-3 sm:p-5"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl border border-[#E8BD54]/50 bg-gradient-to-b from-[#14110A] via-[#0B0B12] to-[#08080D] p-6 sm:p-7 space-y-5 shadow-[0_24px_80px_rgba(232,189,84,0.2)]"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-[#E8BD54]/15 border border-[#E8BD54]/45 flex items-center justify-center text-[#E8BD54] shrink-0">
                  {activeGuarantee === 'vetted' && <ShieldCheck className="w-5 h-5" />}
                  {activeGuarantee === 'escrow' && <Lock className="w-5 h-5" />}
                  {activeGuarantee === 'pin' && <KeyRound className="w-5 h-5" />}
                  {activeGuarantee === 'rematch' && <RefreshCw className="w-5 h-5" />}
                </div>
                <div>
                  <span className="text-[10px] font-black uppercase tracking-widest text-[#E8BD54]">
                    HorPal Protection Standard
                  </span>
                  <h3 className="text-lg font-bold text-white">
                    {GUARANTEE_SHEETS[activeGuarantee].title}
                  </h3>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close protection details"
                onClick={() => setActiveGuarantee(null)}
                className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-sm text-zinc-300 leading-relaxed">
              {GUARANTEE_SHEETS[activeGuarantee].subtitle}
            </p>

            <ul className="space-y-3 border-t border-white/10 pt-4">
              {GUARANTEE_SHEETS[activeGuarantee].bullets.map((line, i) => (
                <li key={i} className="flex items-start gap-2.5 text-sm text-zinc-200 leading-snug">
                  <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>{line}</span>
                </li>
              ))}
            </ul>

            <button
              type="button"
              onClick={() => setActiveGuarantee(null)}
              className="w-full min-h-[46px] rounded-2xl bg-gradient-to-r from-[#F6E3A1] to-[#E8BD54] text-black font-bold text-sm cursor-pointer hover:brightness-105 transition"
            >
              Got It — Continue Booking
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
