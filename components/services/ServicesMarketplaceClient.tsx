'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Sparkles,
  ShieldCheck,
  Lock,
  KeyRound,
  Heart,
  Search,
  CheckCircle2,
  X,
  Clapperboard,
  Send,
  Loader2,
  Layers,
  MessageCircle,
  ArrowRight,
  Globe,
  MapPin,
  ChevronDown,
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
import { EdgeLitVideoShowcase, EdgeLitMediaSlide } from '@/components/EdgeLitVideoShowcase';
import { ServicesHeader } from './ServicesHeader';
import { BookingStudioModal } from './BookingStudioModal';
import { ServiceMatchWizard } from './ServiceMatchWizard';
import { HorPalSupportChatBody } from '@/components/support/HorPalSupportWidget';
import {
  CATEGORY_BOXES,
  CATEGORY_BOX_MAP,
  resolveCategoryGroup,
  type CategoryGroupId,
} from '@/lib/pillar4/categories';
import { PRO_GLOBAL_MAX_USD, PRO_GLOBAL_MIN_USD } from '@/lib/pillar4/proSalaries';
import {
  P4_COUNTRY_OVERRIDE_KEY,
  flagForCountry,
  getSuggestedCurrencyClient,
  resolveCountryNameClient,
} from '@/lib/countryDisplay';
import type { Pillar4GeoSnapshot } from '@/lib/geo';

const HORPAL_SERVICES_VIDEO_SLIDES: EdgeLitMediaSlide[] = [
  {
    id: 'horpal-services-1',
    type: 'video',
    src: 'https://rbyoqehpntitdjztnmbe.supabase.co/storage/v1/object/public/site-videos/horpalservices.mp4',
    title: 'HorPal Services Marketplace',
    caption: 'Hire vetted global digital pros & trusted local specialists',
  },
  {
    id: 'horpal-services-2',
    type: 'video',
    src: 'https://rbyoqehpntitdjztnmbe.supabase.co/storage/v1/object/public/site-videos/gemini_generated_video_104ed541.mp4',
    title: 'Escrow & Safe-Handshake Protection',
    caption: '4-digit arrival & completion PIN protection on every booking',
  },
];

export default function ServicesMarketplaceClient({
  initialGeo,
}: {
  initialGeo?: Pillar4GeoSnapshot;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { currency, setCurrency, formatFromGhs, formatFromUsd } = useCurrency();

  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<any>(null);
  const [services, setServices] = useState<any[]>([]);
  const [bundles, setBundles] = useState<any[]>([]);
  const [countries, setCountries] = useState<any[]>([]);
  const [proMatchIndex, setProMatchIndex] = useState<any[]>([]);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [ordersCount, setOrdersCount] = useState(0);

  // Category-First Browse Hub state (null = show 4 Category Boxes!)
  const [activeCategoryBox, setActiveCategoryBox] = useState<CategoryGroupId | null>(null);
  const [categorySearch, setCategorySearch] = useState('');
  const [selectedCountryCode, setSelectedCountryCode] = useState<string>(
    initialGeo?.countryCode || 'GH'
  );
  const [detectedCity, setDetectedCity] = useState<string | null>(initialGeo?.city || null);
  const [detectedCountryCodeRef, setDetectedCountryCodeRef] = useState<string>(
    initialGeo?.countryCode || 'GH'
  );
  const [hasManualOverride, setHasManualOverride] = useState(false);
  const heroCardRef = useRef<HTMLDivElement | null>(null);
  const [heroInView, setHeroInView] = useState(true);
  const [countrySearch, setCountrySearch] = useState('');
  const [showCountryPicker, setShowCountryPicker] = useState(false);
  const [showOnlyFavorites, setShowOnlyFavorites] = useState(false);

  // Modals & Wizard Drawer
  const [showGoogleGate, setShowGoogleGate] = useState(false);
  const [isOAuthLoading, setIsOAuthLoading] = useState(false);
  const [bookingBundle, setBookingBundle] = useState<any | null>(null);
  const [wizardService, setWizardService] = useState<any | null>(null);

  // Floating Concierge Drawer
  const [conciergeOpen, setConciergeOpen] = useState(false);
  const [conciergeTab, setConciergeTab] = useState<'ai' | 'support'>('ai');
  const [conciergePrompt, setConciergePrompt] = useState('');
  const [conciergeLoading, setConciergeLoading] = useState(false);
  const [conciergeMatch, setConciergeMatch] = useState<any | null>(null);

  // Support / VIP Quote form inside drawer
  const [quoteName, setQuoteName] = useState('');
  const [quoteEmail, setQuoteEmail] = useState('');
  const [quotePhone, setQuotePhone] = useState('');
  const [quoteSummary, setQuoteSummary] = useState('');
  const [quoteBudget, setQuoteBudget] = useState('$500 – $2,000');
  const [sendingQuote, setSendingQuote] = useState(false);

  // Country waitlist inside Local In-Person notice
  const [waitlistEmail, setWaitlistEmail] = useState('');
  const [joiningWaitlist, setJoiningWaitlist] = useState(false);

  const activeTabParam = searchParams.get('tab');

  // Redirect legacy ?tab=apply and ?tab=bookings cleanly to dedicated routes
  useEffect(() => {
    if (activeTabParam === 'apply') {
      router.replace('/services/apply');
      return;
    }
    const p4Ref = searchParams.get('p4_ref') || searchParams.get('reference');
    if (p4Ref) {
      router.replace(`/services/bookings?p4_ref=${encodeURIComponent(p4Ref)}`);
      return;
    }
    if (activeTabParam === 'bookings') {
      router.replace('/services/bookings');
      return;
    }
    if (activeTabParam === 'bundles') {
      const el = document.getElementById('bundles');
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [activeTabParam, router, searchParams]);

  const loadCatalog = useCallback(async () => {
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const activeUser = session?.user || null;
      setUser(activeUser);
      if (activeUser?.email) {
        setWaitlistEmail((v) => v || activeUser.email || '');
        setQuoteEmail((v) => v || activeUser.email || '');
      }
      if (activeUser?.user_metadata?.full_name) {
        setQuoteName((v) => v || activeUser.user_metadata.full_name);
      }

      if (activeUser) {
        await authFetch('/api/pillar4/sync-user', {
          method: 'POST',
          body: JSON.stringify({
            referred_by_code: searchParams.get('ref') || null,
          }),
        }).catch(() => {});
      }

      const res = activeUser
        ? await authFetch('/api/pillar4/catalog')
        : await fetch('/api/pillar4/catalog', { cache: 'no-store' });
      const data = await res.json();
      if (data?.success) {
        setServices(data.services || []);
        setBundles(data.bundles || []);
        setCountries(data.countries || []);
        setProMatchIndex(data.proMatchIndex || []);
        setFavorites(data.favorites || []);
        setOrdersCount(Array.isArray(data.orders) ? data.orders.length : 0);
        if (data.detectedCountry?.code && data.detectedCountry.detected) {
          setDetectedCountryCodeRef(data.detectedCountry.code);
          if (data.detectedCountry.city) {
            setDetectedCity((prev) => prev || data.detectedCountry.city);
          }
          if (!initialGeo?.detected) {
            setSelectedCountryCode((prev) => {
              try {
                const override = window.sessionStorage.getItem(P4_COUNTRY_OVERRIDE_KEY);
                if (override && /^[A-Z]{2}$/i.test(override)) return override.toUpperCase();
              } catch {}
              return data.detectedCountry.code || prev;
            });
          }
        }
      }
    } catch (err) {
      console.error('[ServicesMarketplaceClient] load error:', err);
    } finally {
      setLoading(false);
    }
  }, [searchParams, initialGeo?.detected]);

  // Track hero card visibility so the floating help pill never overlaps the hero card on mobile
  useEffect(() => {
    const el = heroCardRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      ([entry]) => {
        setHeroInView(entry.isIntersecting);
      },
      { threshold: 0.05 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  // Restore manual country override from sessionStorage; otherwise call /api/pillar4/geo only if SSR had no edge headers
  useEffect(() => {
    let cancelled = false;
    try {
      const override = window.sessionStorage.getItem(P4_COUNTRY_OVERRIDE_KEY);
      if (override && /^[A-Z]{2}$/i.test(override.trim())) {
        const clean = override.trim().toUpperCase();
        setSelectedCountryCode(clean);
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
            setSelectedCountryCode(json.geo.countryCode);
            setDetectedCountryCodeRef(json.geo.countryCode);
            if (json.geo.city) setDetectedCity(json.geo.city);
          }
        })
        .catch(() => {});
    }

    return () => {
      cancelled = true;
    };
  }, [initialGeo?.detected]);

  useEffect(() => {
    void loadCatalog();
    const { data: listener } = supabase.auth.onAuthStateChange(() => {
      void loadCatalog();
    });
    return () => listener.subscription.unsubscribe();
  }, [loadCatalog]);

  const activeCountry = useMemo(() => {
    const found = countries.find((c) => c.country_code === selectedCountryCode);
    if (found) return found;
    const cc = (selectedCountryCode || initialGeo?.countryCode || 'GH').toUpperCase();
    const fallbackName =
      initialGeo && initialGeo.countryCode === cc
        ? initialGeo.countryName
        : resolveCountryNameClient(cc, 'Ghana');
    return {
      country_code: cc,
      country_name: fallbackName,
      flag_emoji: flagForCountry(cc),
      in_person_available: true,
      waitlist_count: 0,
    };
  }, [countries, selectedCountryCode, initialGeo]);

  const activeCity = useMemo(() => {
    if (hasManualOverride && activeCountry.country_code !== detectedCountryCodeRef) {
      return null;
    }
    return activeCountry.country_code === detectedCountryCodeRef ? detectedCity : null;
  }, [hasManualOverride, activeCountry.country_code, detectedCountryCodeRef, detectedCity]);

  const suggestedCurrency = useMemo(
    () => getSuggestedCurrencyClient(activeCountry.country_code),
    [activeCountry.country_code]
  );

  const locationDisplayText = useMemo(() => {
    const name = activeCountry.country_name || activeCountry.country_code;
    return activeCity ? `${activeCity}, ${name}` : name;
  }, [activeCity, activeCountry.country_name, activeCountry.country_code]);

  const filteredCountries = useMemo(() => {
    const q = countrySearch.trim().toLowerCase();
    if (!q) return countries;
    return countries.filter(
      (c) =>
        c.country_name.toLowerCase().includes(q) ||
        c.country_code.toLowerCase().includes(q)
    );
  }, [countries, countrySearch]);

  const categoryCounts = useMemo(() => {
    const counts: Record<CategoryGroupId, number> = {
      home_care: 0,
      digital: 0,
      trades: 0,
      events_lifestyle: 0,
    };
    for (const s of services) {
      counts[resolveCategoryGroup(s)] += 1;
    }
    return counts;
  }, [services]);

  const visibleServices = useMemo(() => {
    const q = categorySearch.trim().toLowerCase();
    return services
      .filter((s) => {
        if (showOnlyFavorites && !favorites.includes(s.slug)) return false;
        if (activeCategoryBox && resolveCategoryGroup(s) !== activeCategoryBox) return false;
        if (q) {
          const hay = `${s.title || ''} ${s.tagline || ''} ${s.category || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => Number(a.sort_order ?? 99) - Number(b.sort_order ?? 99));
  }, [services, activeCategoryBox, categorySearch, showOnlyFavorites, favorites]);

  const scrollToCategories = useCallback((cat: CategoryGroupId | null = null) => {
    setActiveCategoryBox(cat);
    setShowOnlyFavorites(false);
    setCategorySearch('');
    const el = document.getElementById('catalog');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  const handleGoogleEnter = async () => {
    if (isOAuthLoading) return;
    setIsOAuthLoading(true);
    const clearTimer = createOAuthSafetyTimeout(() => {
      setIsOAuthLoading(false);
      toast.error(OAUTH_TIMEOUT_MESSAGE);
    }, 8000);
    const { error } = await startGoogleOAuth('/services');
    if (error) {
      clearTimer();
      toast.error(error);
      setIsOAuthLoading(false);
    }
  };

  const handleToggleFavorite = async (slug: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!user) {
      setShowGoogleGate(true);
      return;
    }
    const res = await authFetch('/api/pillar4/favorites', {
      method: 'POST',
      body: JSON.stringify({ service_slug: slug }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.success) {
      setFavorites((prev) =>
        data.favorited ? [...prev, slug] : prev.filter((x) => x !== slug)
      );
      toast.success(data.favorited ? 'Saved to favorites' : 'Removed from favorites');
    }
  };

  const handleConciergeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!conciergePrompt.trim()) return;
    setConciergeLoading(true);
    setConciergeMatch(null);
    try {
      const res = await fetch('/api/pillar4/ai-match', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: conciergePrompt.trim(),
          countryCode: activeCountry.country_code,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Could not match request.');
      const m = data.match;
      const svc =
        services.find((s) => s.slug === m.service_slug) ||
        (Array.isArray(m.services) && m.services.length > 0 ? m.services[0] : null);
      if (svc || m.bundle) {
        setConciergeMatch({ ...m, service: svc });
      } else {
        toast.error('No direct match found — try messaging our team.');
      }
    } catch (err: any) {
      toast.error(err?.message || 'Match failed.');
    } finally {
      setConciergeLoading(false);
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
          service_slug: 'all',
        }),
      });
      const data = await res.json();
      if (res.ok && data?.success) toast.success(data.message);
      else toast.error(data?.error || 'Could not join waitlist.');
    } finally {
      setJoiningWaitlist(false);
    }
  };

  const handleSendQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendingQuote(true);
    try {
      const res = await authFetch('/api/pillar4/quotes', {
        method: 'POST',
        body: JSON.stringify({
          full_name: quoteName.trim(),
          email: quoteEmail.trim(),
          phone_whatsapp: quotePhone.trim(),
          country_name: activeCountry.country_name,
          service_summary: quoteSummary.trim(),
          budget_range: quoteBudget,
        }),
      });
      const data = await res.json();
      if (res.ok && data?.success) {
        toast.success(data.message);
        setQuoteSummary('');
        setConciergeOpen(false);
      } else {
        toast.error(data?.error || 'Failed to send message.');
      }
    } finally {
      setSendingQuote(false);
    }
  };

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-[#050508] text-white font-sans selection:bg-[#E8BD54]/30">
      <ServicesHeader
        active={activeTabParam === 'bundles' ? 'bundles' : 'services'}
        user={user}
        ordersCount={ordersCount}
        onOpenAuth={() => setShowGoogleGate(true)}
      />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-24 sm:pb-16">
        {/* FEATURE 7: TOP OBSIDIAN-GOLD AI CONCIERGE SERVICE MATCHER BAR */}
        <section className="pt-5 sm:pt-7">
          <div className="rounded-3xl border border-[#E8BD54]/45 bg-gradient-to-r from-[#161108] via-[#0E0D15] to-[#0A0A10] p-4 sm:p-5 shadow-[0_12px_40px_rgba(232,189,84,0.12)] space-y-4">
            <form onSubmit={handleConciergeSubmit} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <div className="flex items-center gap-2.5 flex-1 min-w-0 bg-black/65 border border-white/15 focus-within:border-[#E8BD54] rounded-2xl px-3.5 py-2.5">
                <Sparkles className="w-5 h-5 text-[#E8BD54] shrink-0" />
                <input
                  type="text"
                  value={conciergePrompt}
                  onChange={(e) => setConciergePrompt(e.target.value)}
                  placeholder="Tell HorPal AI what you need (e.g. 'I need a logo and website for my shop' or 'deep cleaning in Accra this weekend')..."
                  className="flex-1 bg-transparent text-sm text-white placeholder-zinc-400 outline-none min-w-0"
                />
              </div>
              <button
                type="submit"
                disabled={conciergeLoading || !conciergePrompt.trim()}
                className="min-h-[46px] px-5 rounded-2xl bg-gradient-to-r from-[#F6E3A1] via-[#E8BD54] to-[#C8962E] hover:brightness-105 text-black font-black text-xs sm:text-sm inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-50 shadow-[0_0_20px_rgba(232,189,84,0.3)]"
              >
                {conciergeLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                <span>{conciergeLoading ? 'Matching...' : 'Match With AI →'}</span>
              </button>
            </form>

            {conciergeMatch && (
              <div className="rounded-2xl border border-[#E8BD54]/35 bg-black/55 p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-black uppercase tracking-wider text-[#F6E3A1]">
                      ⚡ HorPal AI Instant Recommendation
                    </div>
                    <p className="text-xs sm:text-sm text-zinc-200 mt-0.5">{conciergeMatch.reason}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setConciergeMatch(null)}
                    className="p-1 rounded-full bg-white/10 hover:bg-white/20 text-zinc-300 cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {conciergeMatch.bundle && (
                    <div className="rounded-2xl border border-emerald-400/45 bg-emerald-950/25 p-3.5 flex flex-col justify-between gap-2.5">
                      <div>
                        <span className="inline-block px-2 py-0.5 rounded-full bg-emerald-400/20 text-emerald-300 text-[10px] font-black uppercase">
                          🎁 {conciergeMatch.bundle.discount_pct}% OFF Power Bundle
                        </span>
                        <h4 className="text-sm font-black text-white mt-1.5">{conciergeMatch.bundle.title}</h4>
                        <p className="text-[11px] text-zinc-300 mt-0.5">{conciergeMatch.bundle.tagline}</p>
                      </div>
                      <div className="flex items-center justify-between pt-1">
                        <span className="text-base font-black text-[#F6E3A1]">
                          {formatFromGhs(conciergeMatch.bundle.bundle_price_ghs)}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            const found = bundles.find((b) => b.slug === conciergeMatch.bundle.slug);
                            if (found) setBookingBundle(found);
                          }}
                          className="px-3 py-1.5 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-black font-black text-xs cursor-pointer"
                        >
                          Book Bundle →
                        </button>
                      </div>
                    </div>
                  )}

                  {(Array.isArray(conciergeMatch.services) && conciergeMatch.services.length > 0
                    ? conciergeMatch.services
                    : conciergeMatch.service
                    ? [conciergeMatch.service]
                    : []
                  ).map((ms: any) => (
                    <div
                      key={ms.slug}
                      className="rounded-2xl border border-white/15 bg-white/[0.04] p-3.5 flex flex-col justify-between gap-2.5"
                    >
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
                          {ms.track === 'digital' ? '🌍 Worldwide Digital Pro' : '📍 Local In-Person Pro'}
                        </span>
                        <h4 className="text-sm font-black text-white mt-1">{ms.title}</h4>
                        <p className="text-[11px] text-zinc-400 mt-0.5 line-clamp-2">{ms.tagline}</p>
                      </div>
                      <div className="flex items-center justify-between pt-1">
                        <span className="text-base font-black text-white">
                          From {formatFromGhs(ms.price_standard_ghs || 150)}
                        </span>
                        <Link
                          href={`/services/${ms.slug}?tier=${encodeURIComponent(
                            conciergeMatch.package_tier || 'pro'
                          )}&gender=${encodeURIComponent(
                            conciergeMatch.preferred_gender || 'any'
                          )}&country=${encodeURIComponent(
                            conciergeMatch.country_code || activeCountry.country_code
                          )}${conciergeMatch.city ? `&city=${encodeURIComponent(conciergeMatch.city)}` : ''}`}
                          className="px-3 py-1.5 rounded-xl bg-[#E8BD54] hover:brightness-105 text-black font-black text-xs inline-flex items-center gap-1"
                        >
                          Book Now →
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>

        {/* EDGE-LIT VIDEO SHOWCASE + ACTION-FIRST ENTRY / SIGN-IN */}
        <section className="py-6 sm:py-10 lg:py-12">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-center">
            {/* Animated Multi-Color Edge-Lit Video Showcase */}
            <div className="lg:col-span-7">
              <EdgeLitVideoShowcase
                slides={HORPAL_SERVICES_VIDEO_SLIDES}
                heightClassName="h-[34vh] sm:h-[42vh] lg:h-[430px]"
                muteStorageKey="horpal_services_muted"
                ariaLabel="HorPal Services Showcase"
              />
            </div>

            {/* Action-First Entry & Sign-In Card */}
            <div ref={heroCardRef} className="lg:col-span-5">
              <div className="rounded-3xl border border-white/12 bg-[#0B0B10]/95 backdrop-blur-2xl p-5 sm:p-7 space-y-5 shadow-[0_24px_70px_rgba(0,0,0,0.65)]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/[0.05] border border-white/10 text-[#F5C451] text-[10px] font-semibold uppercase tracking-[0.16em]">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    HorPal Services • Free Entry
                  </span>
                </div>

                <div className="space-y-2.5">
                  <h1 className="text-2xl sm:text-3xl lg:text-4xl font-semibold tracking-tight leading-[1.12] text-white">
                    Hire Verified Global &amp; Local Specialists.
                  </h1>
                  <p className="text-sm sm:text-[15px] text-zinc-400 leading-relaxed">
                    {services.length || 21} vetted services across 4 luxury categories—nannies, house help, digital pros, repairs &amp; VIP events—protected by escrow and 4-digit Safe-Handshake PINs.
                  </p>
                </div>

                {/* Prominent Live Location Detector & Availability Banner */}
                <div
                  data-testid="hero-location-detector"
                  className="rounded-2xl border border-emerald-400/40 bg-gradient-to-br from-[#06241B] via-[#071B16] to-[#141008] p-3.5 sm:p-4 space-y-2.5 shadow-[0_10px_28px_rgba(16,185,129,0.12)]"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="relative flex h-2.5 w-2.5 shrink-0">
                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                          <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-400" />
                        </span>
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-300">
                          📍 Detected Location
                        </span>
                      </div>
                      <button
                        type="button"
                        data-testid="change-location-btn"
                        onClick={() => setShowCountryPicker(true)}
                        className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 border border-[#E8BD54]/45 text-[11px] font-bold text-[#F6E3A1] cursor-pointer transition whitespace-nowrap"
                      >
                        <span>Change</span>
                        <ChevronDown className="w-3 h-3" />
                      </button>
                    </div>
                    <div className="text-sm sm:text-base font-black text-white leading-snug">
                      {activeCountry.flag_emoji} {locationDisplayText}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <p
                      data-testid="hero-availability-badge"
                      className="text-xs sm:text-sm font-black text-emerald-300 leading-snug"
                    >
                      ✅ All {services.length || 21} HorPal Services are available in {activeCountry.country_name}
                    </p>
                    <p className="text-[10px] sm:text-[11px] text-zinc-300 leading-snug">
                      Verified Local In-Person Pros &amp; Worldwide Digital Specialists • Escrow Protected
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    {suggestedCurrency !== currency ? (
                      <button
                        type="button"
                        data-testid="hero-currency-sync-btn"
                        onClick={() => {
                          setCurrency(suggestedCurrency);
                          toast.success(`Prices updated to ${suggestedCurrency}`, { id: 'p4-currency-toast' });
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#E8BD54]/15 hover:bg-[#E8BD54]/25 border border-[#E8BD54]/40 text-[10px] sm:text-[11px] font-bold text-[#F6E3A1] cursor-pointer transition"
                      >
                        💱 Show prices in {suggestedCurrency}
                      </button>
                    ) : currency !== 'USD' ? (
                      <button
                        type="button"
                        data-testid="hero-currency-sync-btn"
                        onClick={() => {
                          setCurrency('USD');
                          toast.success('Prices updated to USD', { id: 'p4-currency-toast' });
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 text-[10px] sm:text-[11px] font-bold text-zinc-200 cursor-pointer transition"
                      >
                        💱 Show prices in USD
                      </button>
                    ) : null}
                  </div>
                </div>

                {user ? (
                  <div className="space-y-3">
                    <div className="px-3.5 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-200 flex items-center justify-between gap-2">
                      <span className="truncate font-medium">Signed in as {user.email}</span>
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => scrollToCategories(null)}
                        className="min-h-[48px] px-5 rounded-2xl bg-gradient-to-r from-[#F6E3A1] via-[#F5C451] to-[#C8962E] text-black font-bold text-sm inline-flex items-center justify-center gap-2 hover:brightness-105 transition cursor-pointer"
                      >
                        Browse Services
                        <ArrowRight className="w-4 h-4" />
                      </button>
                      <Link
                        href="/services/apply"
                        className="min-h-[48px] px-5 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-400 hover:brightness-105 text-black font-black text-sm inline-flex items-center justify-center gap-2 transition shadow-[0_8px_24px_rgba(16,185,129,0.28)]"
                      >
                        💼 Work With HorPal (Apply)
                      </Link>
                    </div>
                    <Link
                      href="/services/bookings"
                      className="w-full min-h-[42px] px-5 rounded-2xl border border-white/15 bg-white/[0.05] hover:bg-white/[0.1] text-white font-semibold text-xs inline-flex items-center justify-center gap-2 transition"
                    >
                      My Bookings{ordersCount > 0 ? ` (${ordersCount})` : ''}
                    </Link>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <button
                      type="button"
                      disabled={isOAuthLoading}
                      onClick={() => void handleGoogleEnter()}
                      className="w-full min-h-[50px] px-5 rounded-2xl bg-white hover:bg-zinc-100 text-black font-semibold text-sm flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-60 transition shadow-lg"
                    >
                      {isOAuthLoading ? (
                        <Loader2 className="w-4 h-4 animate-spin text-black" />
                      ) : (
                        <GoogleLogoSvg className="w-5 h-5 shrink-0" />
                      )}
                      <span>
                        {isOAuthLoading ? 'Connecting to Google...' : 'Continue with Google — Free Entry'}
                      </span>
                    </button>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => scrollToCategories(null)}
                        className="min-h-[46px] px-5 rounded-2xl bg-gradient-to-r from-[#F6E3A1] via-[#F5C451] to-[#C8962E] text-black font-bold text-sm inline-flex items-center justify-center gap-2 hover:brightness-105 transition cursor-pointer"
                      >
                        Browse Services
                        <ArrowRight className="w-4 h-4" />
                      </button>
                      <Link
                        href="/services/apply"
                        className="min-h-[46px] px-5 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-400 hover:brightness-105 text-black font-black text-sm inline-flex items-center justify-center gap-2 transition shadow-[0_8px_24px_rgba(16,185,129,0.28)]"
                      >
                        💼 Work With HorPal (Apply)
                      </Link>
                    </div>
                  </div>
                )}

                <div
                  data-testid="hero-creator-challenge-row"
                  className="pt-3 border-t border-white/[0.08] flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between text-xs text-zinc-400"
                >
                  <div className="flex flex-col items-start gap-1">
                    <Link
                      href="/creator-bounty"
                      className="inline-flex items-center gap-1.5 text-[#F5C451] hover:text-white font-medium transition"
                    >
                      <Clapperboard className="w-3.5 h-3.5 shrink-0" />
                      <span>Creator Challenge: {formatFromGhs(20000, { decimals: 0 })}</span>
                    </Link>
                    <span className="text-[11px] text-zinc-500 sm:hidden">
                      {activeCountry.in_person_available ? 'Local & Digital Live' : 'Digital Live Worldwide'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setConciergeOpen(true)}
                    className="sm:hidden inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#E8BD54]/15 border border-[#E8BD54]/45 text-[#F6E3A1] font-bold text-xs cursor-pointer"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>Need Help Choosing?</span>
                  </button>
                  <span className="hidden sm:inline text-[11px] text-zinc-500">
                    {activeCountry.in_person_available ? 'Local & Digital Live' : 'Digital Live Worldwide'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* VERIFIED LIVE HORPAL SERVICE METRICS STRIP */}
        <section className="pb-8 sm:pb-10" aria-label="HorPal Service Metrics">
          <div className="rounded-2xl border border-[#E8BD54]/25 bg-gradient-to-r from-[#0E0D14] via-[#0B0B12] to-[#081314] px-4 sm:px-6 py-4 grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 shadow-[0_10px_35px_rgba(0,0,0,0.45)]">
            <div className="flex items-center gap-3 rounded-xl bg-white/[0.03] border border-white/[0.06] px-3.5 py-2.5">
              <Layers className="w-5 h-5 text-[#E8BD54] shrink-0" />
              <div className="min-w-0">
                <div className="text-sm sm:text-base font-black text-white leading-tight">
                  4 Categories • {services.length || 21} Services
                </div>
                <div className="text-[11px] text-zinc-400 truncate">Digital &amp; Local Pros</div>
              </div>
            </div>
            <div className="flex items-center gap-3 rounded-xl bg-white/[0.03] border border-white/[0.06] px-3.5 py-2.5">
              <Globe className="w-5 h-5 text-emerald-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-sm sm:text-base font-black text-white leading-tight">
                  {countries.length || 195} Digital Countries
                </div>
                <div className="text-[11px] text-zinc-400 truncate">100% Worldwide Remote</div>
              </div>
            </div>
            <div className="flex items-center gap-3 rounded-xl bg-white/[0.03] border border-white/[0.06] px-3.5 py-2.5">
              <MapPin className="w-5 h-5 text-sky-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-sm sm:text-base font-black text-white leading-tight">
                  {(() => {
                    const liveLocal = countries.filter((c) => c.in_person_available).length;
                    const pct = countries.length > 0 ? Math.round((liveLocal / countries.length) * 100) : 50;
                    return `${pct}/${100 - pct} Live Local`;
                  })()}
                </div>
                <div className="text-[11px] text-zinc-400 truncate">
                  {countries.filter((c) => c.in_person_available).length || 98} Live In-Person Markets
                </div>
              </div>
            </div>
            <div className="flex items-center gap-3 rounded-xl bg-white/[0.03] border border-white/[0.06] px-3.5 py-2.5">
              <Lock className="w-5 h-5 text-[#F6E3A1] shrink-0" />
              <div className="min-w-0">
                <div className="text-sm sm:text-base font-black text-white leading-tight">
                  100% Escrow Protected
                </div>
                <div className="text-[11px] text-zinc-400 truncate">4-Digit Safe-Handshake PIN</div>
              </div>
            </div>
          </div>
        </section>

        {/* HOW HORPAL SERVICES WORKS (3-STEP VISUAL STRIP) */}
        <section className="py-10 sm:py-12 border-y border-white/10">
          <div className="text-center mb-10 space-y-2">
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
              How HorPal Services Works
            </h2>
            <p className="text-base text-zinc-400">
              Effortless, transparent, and protected from booking to handoff.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 lg:gap-8">
            {[
              {
                num: '01',
                icon: Sparkles,
                title: 'Pick Service & Pro Gender',
                body: 'Choose your package tier, preferred specialist gender, and location worldwide or in-person.',
              },
              {
                num: '02',
                icon: Lock,
                title: 'Pay Securely via Escrow',
                body: 'Your funds stay protected until your specialist is assigned and milestones are delivered.',
              },
              {
                num: '03',
                icon: KeyRound,
                title: 'Verify with 4-Digit PIN',
                body: 'Share your Start PIN when work begins, and release the Completion PIN only when delighted.',
              },
            ].map((step) => {
              const Icon = step.icon;
              return (
                <div
                  key={step.num}
                  className="rounded-3xl border border-white/10 bg-[#0B0B12] p-6 sm:p-7 space-y-4"
                >
                  <div className="flex items-center justify-between">
                    <div className="w-12 h-12 rounded-2xl bg-[#E8BD54]/12 border border-[#E8BD54]/30 flex items-center justify-center">
                      <Icon className="w-6 h-6 text-[#E8BD54]" />
                    </div>
                    <span className="text-sm font-bold text-zinc-500 font-mono">{step.num}</span>
                  </div>
                  <h3 className="text-xl sm:text-2xl font-semibold text-white">{step.title}</h3>
                  <p className="text-base text-zinc-300 leading-relaxed">{step.body}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* CATEGORY-FIRST BROWSE HUB (4 VISUAL BOXES -> CLEAN DRILL-DOWN) */}
        <section id="catalog" className="py-12 sm:py-16 space-y-8 scroll-mt-24">
          {!activeCategoryBox && !showOnlyFavorites ? (
            <>
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div className="space-y-2">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#E8BD54]/12 border border-[#E8BD54]/35 text-[11px] font-bold uppercase tracking-wider text-[#F6E3A1]">
                    <Layers className="w-3.5 h-3.5" />
                    Step 1 • Pick a Category
                  </span>
                  <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
                    Choose a Service Category
                  </h2>
                  <p className="text-sm sm:text-base text-zinc-400">
                    Tap any category below to explore vetted specialists and launch your instant 100% match.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setShowOnlyFavorites(true);
                    setActiveCategoryBox(null);
                  }}
                  className="self-start sm:self-auto min-h-[44px] px-4 rounded-full border border-white/15 bg-white/5 hover:bg-white/10 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer transition text-zinc-200"
                >
                  <Heart className="w-4 h-4 text-rose-400" />
                  Saved ({favorites.length})
                </button>
              </div>

              {/* 4 Rich Obsidian-and-Gold Interactive Category Boxes (2x2 on Mobile & Desktop!) */}
              <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:gap-6">
                {CATEGORY_BOXES.map((box) => {
                  const count = categoryCounts[box.id] || box.slugs.length;
                  return (
                    <button
                      key={box.id}
                      type="button"
                      data-testid={`category-box-${box.id}`}
                      onClick={() => {
                        setActiveCategoryBox(box.id);
                        setCategorySearch('');
                        const el = document.getElementById('catalog');
                        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }}
                      className={`group relative text-left rounded-2xl sm:rounded-3xl border bg-gradient-to-br ${box.accentGradient} ${box.borderClass} overflow-hidden flex flex-col justify-between transition-all duration-300 hover:-translate-y-0.5 active:scale-[0.99] cursor-pointer shadow-[0_14px_40px_rgba(0,0,0,0.45)]`}
                    >
                      {/* Cover Imagery */}
                      <div className="relative h-24 sm:h-40 lg:h-44 w-full overflow-hidden bg-black">
                        <img
                          src={box.coverImage}
                          alt={box.title}
                          className="w-full h-full object-cover opacity-80 group-hover:opacity-100 group-hover:scale-105 transition-all duration-500"
                          loading="lazy"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-[#0B0B12] via-[#0B0B12]/40 to-transparent" />
                        <span className="absolute top-2.5 right-2.5 sm:top-3.5 sm:right-3.5 px-2 sm:px-3 py-0.5 sm:py-1 rounded-full bg-black/75 backdrop-blur-md border border-[#E8BD54]/45 text-[10px] sm:text-xs font-black text-[#F6E3A1]">
                          {count} Services
                        </span>
                        <span className="absolute bottom-2 left-2.5 sm:bottom-3 sm:left-4 text-xl sm:text-3xl drop-shadow-lg">
                          {box.emoji}
                        </span>
                      </div>

                      {/* Box Copy + Explore Pill */}
                      <div className="p-3 sm:p-5 lg:p-6 flex flex-col justify-between flex-1 gap-2.5 sm:gap-4">
                        <div className="space-y-1 sm:space-y-1.5">
                          <h3 className="text-sm sm:text-xl lg:text-2xl font-bold text-white leading-tight">
                            {box.title}
                          </h3>
                          <p className="text-[10px] sm:text-xs font-semibold text-[#F6E3A1]/90 leading-snug line-clamp-2">
                            {box.badge}
                          </p>
                          <p className="hidden sm:block text-xs sm:text-sm text-zinc-300 leading-relaxed line-clamp-2 pt-0.5">
                            {box.tagline}
                          </p>
                        </div>

                        <div className="pt-1">
                          <span className="inline-flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-full bg-[#E8BD54]/15 group-hover:bg-[#E8BD54] border border-[#E8BD54]/45 text-[10px] sm:text-xs font-black text-[#F6E3A1] group-hover:text-black transition-all whitespace-nowrap">
                            <span>Explore Category</span>
                            <ArrowRight className="w-3 h-3 sm:w-3.5 sm:h-3.5 group-hover:translate-x-0.5 transition-transform" />
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* High-Impact Work With HorPal Recruitment Banner */}
              <div className="mt-6 rounded-3xl border border-amber-400/50 bg-gradient-to-r from-[#06231B] via-[#0A1F1A] to-[#1A1508] p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-5 shadow-[0_18px_50px_rgba(16,185,129,0.16)]">
                <div className="space-y-2 max-w-2xl">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 border border-emerald-400/50 px-3 py-1 text-[11px] font-black uppercase tracking-wider text-emerald-300">
                      Open Worldwide · Free 2-Minute Application
                    </span>
                    <span
                      data-testid="services-recruitment-pay-pill"
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#E8BD54]/20 border border-[#E8BD54]/50 px-3 py-1 text-[11px] font-black text-[#F6E3A1]"
                    >
                      💼 Monthly Salary: {formatFromUsd(PRO_GLOBAL_MIN_USD, { roundWhole: true })} –{' '}
                      {formatFromUsd(PRO_GLOBAL_MAX_USD, { roundWhole: true })}/mo • $0 Fee
                    </span>
                  </div>
                  <h3 className="text-xl sm:text-2xl font-black text-white leading-tight">
                    💼 Work With HorPal — Earn a Monthly Salary of{' '}
                    {formatFromUsd(PRO_GLOBAL_MIN_USD, { roundWhole: true })} –{' '}
                    {formatFromUsd(PRO_GLOBAL_MAX_USD, { roundWhole: true })}/mo (Free to Apply)
                  </h3>
                  <p className="text-sm text-zinc-300 leading-relaxed">
                    Nannies, House Helps, Cleaners, Developers, Designers, Chefs, Technicians &amp; Coaches across 195+ countries — 100% free to apply ($0 fee), paid safely via HorPal Escrow.
                  </p>
                </div>
                <Link
                  href="/services/apply"
                  className="shrink-0 min-h-[52px] px-7 rounded-2xl bg-gradient-to-r from-[#F6E3A1] via-[#E8BD54] to-[#C8962E] hover:brightness-105 text-black font-black text-sm inline-flex items-center justify-center gap-2 shadow-[0_10px_28px_rgba(232,189,84,0.35)] transition whitespace-nowrap"
                >
                  Apply to Work With HorPal →
                </Link>
              </div>
            </>
          ) : (
            /* CLEAN CATEGORY DRILL-DOWN VIEW */
            <div className="space-y-6">
              {/* Top Drill-Down Controls: Back + Title + Search + Saved */}
              <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
                <div className="space-y-2.5">
                  <button
                    type="button"
                    data-testid="back-to-categories-btn"
                    onClick={() => {
                      setActiveCategoryBox(null);
                      setShowOnlyFavorites(false);
                      setCategorySearch('');
                    }}
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-xs sm:text-sm font-bold text-[#F6E3A1] cursor-pointer transition"
                  >
                    ← All Categories
                  </button>
                  <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
                    {showOnlyFavorites
                      ? `Saved Services (${favorites.length})`
                      : activeCategoryBox
                      ? `${CATEGORY_BOX_MAP[activeCategoryBox].emoji} ${CATEGORY_BOX_MAP[activeCategoryBox].title}`
                      : 'Services'}
                  </h2>
                  {activeCategoryBox && !showOnlyFavorites && (
                    <p className="text-sm text-zinc-400">
                      {CATEGORY_BOX_MAP[activeCategoryBox].badge}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="relative flex-1 min-w-[180px] sm:w-64">
                    <Search className="w-4 h-4 text-[#E8BD54] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={categorySearch}
                      onChange={(e) => setCategorySearch(e.target.value)}
                      placeholder="Search in category..."
                      className="w-full min-h-[44px] rounded-full bg-black/70 border border-white/15 pl-10 pr-4 text-xs sm:text-sm text-white placeholder-zinc-500 outline-none focus:border-[#E8BD54]"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowOnlyFavorites((v) => !v)}
                    className={`min-h-[44px] px-4 rounded-full border text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer transition ${
                      showOnlyFavorites
                        ? 'bg-rose-500/20 border-rose-400/50 text-rose-200'
                        : 'bg-white/5 border-white/15 text-zinc-200 hover:bg-white/10'
                    }`}
                  >
                    <Heart className={`w-4 h-4 ${showOnlyFavorites ? 'fill-current' : ''}`} />
                    Saved ({favorites.length})
                  </button>
                </div>
              </div>

              {/* Instant 4-Category Switcher Tabs */}
              <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
                {CATEGORY_BOXES.map((box) => {
                  const active = !showOnlyFavorites && activeCategoryBox === box.id;
                  return (
                    <button
                      key={box.id}
                      type="button"
                      onClick={() => {
                        setShowOnlyFavorites(false);
                        setActiveCategoryBox(box.id);
                      }}
                      className={`min-h-[42px] px-4 rounded-full text-xs sm:text-sm font-bold whitespace-nowrap border transition cursor-pointer shrink-0 ${
                        active
                          ? 'bg-[#E8BD54] text-black border-[#E8BD54]'
                          : 'bg-[#0B0B12] border-white/12 text-zinc-200 hover:border-white/30'
                      }`}
                    >
                      {box.emoji} {box.shortTitle} ({categoryCounts[box.id] || box.slugs.length})
                    </button>
                  );
                })}
              </div>

              {/* In-Person Expansion Waitlist Notice when browsing local categories in Soon countries */}
              {activeCategoryBox && activeCategoryBox !== 'digital' && !activeCountry.in_person_available && (
                <div className="rounded-3xl border border-amber-500/35 bg-amber-950/20 p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-1.5 max-w-2xl">
                    <h3 className="text-lg font-semibold text-amber-200">
                      Expanding In-Person Pros to {activeCountry.flag_emoji} {activeCountry.country_name}
                    </h3>
                    <p className="text-sm text-zinc-200 leading-relaxed">
                      All Remote Digital services are live worldwide today. Leave your email for priority local access in {activeCountry.country_name}.
                    </p>
                  </div>
                  <form onSubmit={handleJoinWaitlist} className="flex flex-col sm:flex-row gap-2.5 shrink-0">
                    <input
                      type="email"
                      required
                      value={waitlistEmail}
                      onChange={(e) => setWaitlistEmail(e.target.value)}
                      placeholder="Enter your email"
                      className="min-h-[44px] rounded-xl bg-black/70 border border-white/20 px-4 text-sm text-white outline-none focus:border-[#E8BD54]"
                    />
                    <button
                      type="submit"
                      disabled={joiningWaitlist}
                      className="min-h-[44px] px-5 rounded-xl bg-amber-400 text-black font-bold text-sm cursor-pointer whitespace-nowrap"
                    >
                      {joiningWaitlist ? 'Saving...' : 'Notify Me'}
                    </button>
                  </form>
                </div>
              )}

              {/* Curated Service Cards ONLY for the Selected Category */}
              {loading ? (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {Array.from({ length: 3 }).map((_, i) => (
                    <div key={i} className="h-[420px] rounded-3xl bg-white/5 animate-pulse" />
                  ))}
                </div>
              ) : visibleServices.length === 0 ? (
                <div className="rounded-3xl border border-white/10 bg-[#0B0B12] p-10 text-center space-y-4">
                  <p className="text-base sm:text-lg font-semibold text-white">
                    {showOnlyFavorites ? 'You have not saved any services yet.' : 'No services match your search.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveCategoryBox(null);
                      setShowOnlyFavorites(false);
                      setCategorySearch('');
                    }}
                    className="min-h-[46px] px-6 rounded-xl bg-[#E8BD54] text-black font-bold text-sm cursor-pointer"
                  >
                    ← Back to All Categories
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
                  {visibleServices.map((svc) => {
                    const isFav = favorites.includes(svc.slug);
                    const isDigital = svc.track === 'digital';
                    return (
                      <article
                        key={svc.slug}
                        data-testid={`service-card-${svc.slug}`}
                        className="group rounded-3xl border border-white/10 hover:border-[#E8BD54]/55 bg-[#0B0B12] overflow-hidden flex flex-col justify-between transition shadow-lg"
                      >
                        <div>
                          <div className="relative aspect-[16/10] overflow-hidden bg-black">
                            <img
                              src={svc.image_url}
                              alt={svc.title}
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                              loading="lazy"
                            />
                            <div className="absolute inset-0 bg-gradient-to-t from-[#0B0B12]/80 via-transparent to-transparent" />
                            <span
                              className={`absolute top-3.5 left-3.5 inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold backdrop-blur-md border ${
                                isDigital
                                  ? 'bg-emerald-950/75 border-emerald-400/40 text-emerald-200'
                                  : 'bg-black/75 border-[#E8BD54]/45 text-[#F6E3A1]'
                              }`}
                            >
                              {isDigital ? (
                                <><Globe className="w-3 h-3" /> Worldwide Digital</>
                              ) : (
                                <><MapPin className="w-3 h-3" /> Local In-Person</>
                              )}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => void handleToggleFavorite(svc.slug, e)}
                              aria-label={isFav ? 'Remove from saved' : 'Save service'}
                              className={`absolute top-3.5 right-3.5 w-9 h-9 rounded-full backdrop-blur-md flex items-center justify-center border cursor-pointer transition ${
                                isFav
                                  ? 'bg-rose-500 border-rose-400 text-white'
                                  : 'bg-black/55 border-white/20 text-white/85 hover:text-white'
                              }`}
                            >
                              <Heart className={`w-4 h-4 ${isFav ? 'fill-current' : ''}`} />
                            </button>
                          </div>

                          <div className="p-5 sm:p-6 pb-3 space-y-2.5">
                            <h3 className="text-lg sm:text-xl font-bold text-white leading-snug">
                              {svc.title}
                            </h3>
                            <p className="text-sm text-zinc-300 leading-relaxed line-clamp-2">
                              {svc.tagline}
                            </p>
                            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-300">
                              <ShieldCheck className="w-3.5 h-3.5" />
                              Verified Escrow &amp; 4-Digit Safe PIN
                            </div>
                          </div>
                        </div>

                        <div className="p-5 sm:p-6 pt-2 space-y-4">
                          <div className="flex items-baseline justify-between border-t border-white/10 pt-4">
                            <span className="text-xs font-medium text-zinc-400">Starting at</span>
                            <span className="text-xl font-bold text-[#F6E3A1]">
                              {formatFromGhs(svc.price_standard_ghs)}
                            </span>
                          </div>

                          <div className="space-y-2">
                            <button
                              type="button"
                              data-testid={`customize-match-${svc.slug}`}
                              onClick={() => setWizardService(svc)}
                              className="w-full min-h-[48px] px-4 rounded-2xl bg-gradient-to-r from-[#F6E3A1] to-[#E8BD54] hover:brightness-105 text-black font-black text-sm inline-flex items-center justify-center gap-2 transition cursor-pointer"
                            >
                              Customize &amp; Match
                              <ArrowRight className="w-4 h-4" />
                            </button>
                            <Link
                              href={`/services/${svc.slug}?country=${encodeURIComponent(
                                activeCountry.country_code
                              )}${activeCity ? `&city=${encodeURIComponent(activeCity)}` : ''}`}
                              className="block text-center text-[11px] font-semibold text-zinc-400 hover:text-[#F6E3A1] transition"
                            >
                              Open full service page →
                            </Link>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>

        {/* POWER BUNDLES SECTION */}
        {bundles.length > 0 && (
          <section id="bundles" className="py-12 sm:py-16 border-t border-white/10 space-y-8 scroll-mt-24">
            <div className="space-y-2">
              <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
                Power Bundles — Save 15%
              </h2>
              <p className="text-base text-zinc-400">
                Curated multi-service suites for launches, events, and VIP arrivals.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 lg:gap-8">
              {bundles.map((b) => (
                <article
                  key={b.slug}
                  className="rounded-3xl border border-[#E8BD54]/35 bg-gradient-to-b from-[#131118] to-[#08080D] overflow-hidden flex flex-col justify-between"
                >
                  <div>
                    <div className="relative aspect-[16/10] bg-black overflow-hidden">
                      {b.image_url && (
                        <img
                          src={b.image_url}
                          alt={b.title}
                          className="w-full h-full object-cover"
                        />
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-[#131118] via-transparent to-transparent" />
                      <span className="absolute top-4 left-4 px-3.5 py-1.5 rounded-full bg-[#E8BD54] text-black text-xs font-bold">
                        Save {b.discount_percent}%
                      </span>
                    </div>
                    <div className="p-6 sm:p-7 space-y-4">
                      <h3 className="text-xl sm:text-2xl font-semibold text-white flex items-center gap-2.5">
                        <Layers className="w-5 h-5 text-[#E8BD54] shrink-0" />
                        <span>{b.title}</span>
                      </h3>
                      <p className="text-base text-zinc-300 leading-relaxed">{b.subtitle}</p>
                    </div>
                  </div>
                  <div className="p-6 sm:p-7 pt-0 space-y-5">
                    <div className="text-2xl font-bold text-[#F6E3A1] border-t border-white/10 pt-5">
                      {formatFromGhs(b.bundle_price_ghs)}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (!user) {
                          setShowGoogleGate(true);
                          return;
                        }
                        setBookingBundle(b);
                      }}
                      className="w-full min-h-[50px] rounded-2xl bg-gradient-to-r from-[#F6E3A1] via-[#E8BD54] to-[#C8962E] text-black font-bold text-base cursor-pointer hover:brightness-105 transition"
                    >
                      Reserve Bundle →
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {/* STANDALONE BOTTOM LUXURY BANNER FOR PROVIDER APPLICATIONS */}
        <section className="py-12 sm:py-16">
          <div className="rounded-3xl border border-[#E8BD54]/40 bg-gradient-to-br from-[#171209] via-[#0E0C14] to-[#081410] p-8 sm:p-12 lg:p-16 text-center space-y-6">
            <span className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-[#E8BD54]/15 border border-[#E8BD54]/35 text-sm font-semibold text-[#F6E3A1]">
              <ShieldCheck className="w-4 h-4" />
              HorPal Specialist Network
            </span>
            <h2 className="text-2xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-white max-w-3xl mx-auto leading-tight">
              Are You an Elite Specialist? Join HorPal Pros &amp; Earn Globally
            </h2>
            <p className="text-base sm:text-lg text-zinc-300 max-w-2xl mx-auto leading-relaxed">
              Apply in 3 simple steps with zero listing fee. Once vetted by HorPal, receive escrow-protected bookings from clients worldwide.
            </p>
            <div className="pt-2">
              <Link
                href="/services/apply"
                className="inline-flex items-center justify-center gap-2 min-h-[54px] px-9 rounded-2xl bg-white hover:bg-zinc-100 text-black font-bold text-base transition shadow-xl"
              >
                Apply to Become a Pro
                <ArrowRight className="w-5 h-5" />
              </Link>
            </div>
          </div>
        </section>
      </main>

      {/* FLOATING CONCIERGE HELP BUTTON (cleanly hidden over hero on mobile & hidden when modals/drawers are open) */}
      {!wizardService && !conciergeOpen && !bookingBundle && !showGoogleGate && !showCountryPicker && (
        <button
          type="button"
          data-testid="floating-need-help-btn"
          onClick={() => setConciergeOpen(true)}
          className={`${
            heroInView ? 'hidden sm:inline-flex' : 'inline-flex'
          } fixed bottom-4 right-4 z-30 min-h-[40px] px-3.5 py-2 sm:min-h-[46px] sm:px-5 rounded-full bg-gradient-to-r from-[#F6E3A1] to-[#E8BD54] text-black font-bold text-xs sm:text-sm shadow-[0_10px_30px_rgba(232,189,84,0.32)] items-center gap-1.5 sm:gap-2 cursor-pointer hover:scale-[1.02] transition`}
        >
          <MessageCircle className="w-4 h-4 sm:w-5 sm:h-5" />
          <span>Need Help Choosing?</span>
        </button>
      )}

      {/* CONCIERGE QUICK-GUIDE DRAWER */}
      {conciergeOpen && (
        <div
          className="fixed inset-0 z-[130] bg-black/75 backdrop-blur-md flex justify-end"
          onClick={() => setConciergeOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md h-full bg-[#0A0A12] border-l border-[#E8BD54]/30 p-6 sm:p-7 flex flex-col gap-6 overflow-y-auto shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-xl font-semibold text-white">HorPal Concierge</h3>
                <p className="text-sm text-zinc-400">Find the right pro or message our team</p>
              </div>
              <button
                type="button"
                onClick={() => setConciergeOpen(false)}
                className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-black/50 border border-white/10">
              <button
                type="button"
                onClick={() => setConciergeTab('ai')}
                className={`min-h-[44px] rounded-xl text-sm font-semibold cursor-pointer transition ${
                  conciergeTab === 'ai' ? 'bg-[#E8BD54] text-black' : 'text-zinc-300'
                }`}
              >
                Smart Match
              </button>
              <button
                type="button"
                onClick={() => setConciergeTab('support')}
                className={`min-h-[44px] rounded-xl text-sm font-semibold cursor-pointer transition ${
                  conciergeTab === 'support' ? 'bg-[#E8BD54] text-black' : 'text-zinc-300'
                }`}
              >
                Message Support
              </button>
            </div>

            {conciergeTab === 'ai' ? (
              <div className="space-y-5">
                <form onSubmit={handleConciergeSubmit} className="space-y-3">
                  <label className="block text-base text-zinc-200 leading-relaxed">
                    Tell us what you need and we&apos;ll point you straight to the best service.
                  </label>
                  <textarea
                    rows={3}
                    value={conciergePrompt}
                    onChange={(e) => setConciergePrompt(e.target.value)}
                    placeholder="e.g. I need a female event photographer in Accra for a birthday dinner"
                    className="w-full rounded-2xl bg-black/70 border border-white/15 px-4 py-3 text-base text-white placeholder-zinc-500 outline-none focus:border-[#E8BD54]"
                  />
                  <button
                    type="submit"
                    disabled={conciergeLoading}
                    className="w-full min-h-[48px] rounded-2xl bg-gradient-to-r from-[#F6E3A1] to-[#E8BD54] text-black font-bold text-base inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {conciergeLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    Find My Service
                  </button>
                </form>

                {conciergeMatch?.service && (
                  <div className="rounded-2xl border border-[#E8BD54]/40 bg-[#E8BD54]/10 p-5 space-y-3">
                    <div className="text-sm font-semibold text-[#F6E3A1]">Recommended Match</div>
                    <h4 className="text-xl font-semibold text-white">{conciergeMatch.service.title}</h4>
                    <p className="text-base text-zinc-200 leading-relaxed">{conciergeMatch.reason}</p>
                    <Link
                      href={`/services/${conciergeMatch.service.slug}?tier=${encodeURIComponent(
                        conciergeMatch.package_tier || 'pro'
                      )}&gender=${encodeURIComponent(
                        conciergeMatch.preferred_gender || 'any'
                      )}&country=${encodeURIComponent(
                        conciergeMatch.country_code || activeCountry.country_code
                      )}${conciergeMatch.city ? `&city=${encodeURIComponent(conciergeMatch.city)}` : ''}`}
                      onClick={() => setConciergeOpen(false)}
                      className="w-full min-h-[48px] rounded-xl bg-white text-black font-bold text-base inline-flex items-center justify-center gap-2"
                    >
                      Open Service Page <ArrowRight className="w-4 h-4" />
                    </Link>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-5">
                <div className="rounded-2xl border border-[#E8BD54]/30 bg-black/50 overflow-hidden">
                  <div className="px-3.5 py-2.5 border-b border-white/10 text-xs font-black text-[#F6E3A1] flex items-center justify-between">
                    <span>⚡ Instant AI Support Q&amp;A</span>
                    <span className="text-[10px] text-emerald-400">Online 24/7</span>
                  </div>
                  <HorPalSupportChatBody context="services" />
                </div>

                <form onSubmit={handleSendQuote} className="space-y-3.5 pt-2 border-t border-white/10">
                  <p className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                    Or Request a Custom VIP / Corporate Quote
                  </p>
                <input
                  required
                  value={quoteName}
                  onChange={(e) => setQuoteName(e.target.value)}
                  placeholder="Full Name"
                  className="w-full min-h-[48px] rounded-xl bg-black/70 border border-white/15 px-4 text-base text-white outline-none focus:border-[#E8BD54]"
                />
                <input
                  type="email"
                  required
                  value={quoteEmail}
                  onChange={(e) => setQuoteEmail(e.target.value)}
                  placeholder="Email Address"
                  className="w-full min-h-[48px] rounded-xl bg-black/70 border border-white/15 px-4 text-base text-white outline-none focus:border-[#E8BD54]"
                />
                <input
                  required
                  value={quotePhone}
                  onChange={(e) => setQuotePhone(e.target.value)}
                  placeholder="WhatsApp Number"
                  className="w-full min-h-[48px] rounded-xl bg-black/70 border border-white/15 px-4 text-base text-white outline-none focus:border-[#E8BD54]"
                />
                <select
                  value={quoteBudget}
                  onChange={(e) => setQuoteBudget(e.target.value)}
                  className="w-full min-h-[48px] rounded-xl bg-black/70 border border-white/15 px-4 text-base text-white outline-none"
                >
                  <option className="bg-[#0B0B12]">$250 – $500</option>
                  <option className="bg-[#0B0B12]">$500 – $2,000</option>
                  <option className="bg-[#0B0B12]">$2,000 – $10,000</option>
                  <option className="bg-[#0B0B12]">$10,000+ Enterprise</option>
                </select>
                <textarea
                  required
                  rows={3}
                  value={quoteSummary}
                  onChange={(e) => setQuoteSummary(e.target.value)}
                  placeholder="How can we help?"
                  className="w-full rounded-xl bg-black/70 border border-white/15 px-4 py-3 text-base text-white outline-none focus:border-[#E8BD54]"
                />
                <button
                  type="submit"
                  disabled={sendingQuote}
                  className="w-full min-h-[50px] rounded-2xl bg-gradient-to-r from-[#F6E3A1] to-[#E8BD54] text-black font-bold text-base cursor-pointer"
                >
                  {sendingQuote ? 'Sending...' : 'Send Message →'}
                </button>
              </form>
              </div>
            )}
          </div>
        </div>
      )}

      {/* FREE GOOGLE SIGN-IN GATE */}
      {showGoogleGate && (
        <div className="fixed inset-0 z-[150] bg-black/85 backdrop-blur-xl flex items-center justify-center p-4 overflow-y-auto">
          <div className="relative w-full max-w-md rounded-3xl border border-white/15 bg-[#0A0A10] p-6 sm:p-7 text-center space-y-5 shadow-2xl my-auto">
            <button
              type="button"
              onClick={() => setShowGoogleGate(false)}
              className="absolute top-3.5 right-3.5 z-30 w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <EdgeLitVideoShowcase
              slides={HORPAL_SERVICES_VIDEO_SLIDES}
              heightClassName="h-44"
              compact
              muteStorageKey="horpal_services_muted"
              ariaLabel="HorPal Services Preview"
            />

            <div className="space-y-1.5">
              <h2 className="text-xl sm:text-2xl font-semibold text-white">Free Entry with Google</h2>
              <p className="text-sm text-zinc-400 leading-relaxed">
                Sign in free to save favorites, book vetted specialists, and track your orders.
              </p>
            </div>
            <button
              type="button"
              disabled={isOAuthLoading}
              onClick={() => void handleGoogleEnter()}
              className="w-full min-h-[50px] px-5 rounded-2xl bg-white hover:bg-zinc-100 text-black font-semibold text-sm flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-60 transition"
            >
              {isOAuthLoading ? (
                <Loader2 className="w-4 h-4 animate-spin text-black" />
              ) : (
                <GoogleLogoSvg className="w-5 h-5 shrink-0" />
              )}
              <span>{isOAuthLoading ? 'Connecting to Google...' : 'Continue with Google — Free Entry'}</span>
            </button>
          </div>
        </div>
      )}

      {/* SEARCHABLE COUNTRY PICKER */}
      {showCountryPicker && (
        <div className="fixed inset-0 z-[140] bg-black/85 backdrop-blur-xl flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl border border-[#E8BD54]/35 bg-[#0A0A12] overflow-hidden flex flex-col max-h-[80vh]">
            <div className="p-5 border-b border-white/10 flex items-center justify-between">
              <h3 className="font-semibold text-white text-lg">Select Service Country</h3>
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
                    setSelectedCountryCode(nextCode);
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
                  <span
                    className={`px-2.5 py-1 rounded-full text-xs font-semibold shrink-0 ${
                      c.in_person_available
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-amber-500/20 text-amber-300'
                    }`}
                  >
                    {c.in_person_available ? 'Live' : 'Soon'}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* BUNDLE CHECKOUT MODAL */}
      <BookingStudioModal
        isOpen={Boolean(bookingBundle)}
        onClose={() => setBookingBundle(null)}
        service={null}
        bundle={bookingBundle}
        countries={countries}
        proMatchIndex={proMatchIndex}
        defaultCountryCode={activeCountry.country_code}
        initialPrefill={{
          countryCode: activeCountry.country_code,
          city: activeCity || undefined,
        }}
        userEmail={user?.email || null}
      />

      {/* INTERACTIVE PREFERENCE BUILDER -> 100% MATCH FOUND -> ESCROW WIZARD DRAWER */}
      {wizardService && (
        <ServiceMatchWizard
          mode="drawer"
          service={wizardService}
          countries={countries}
          proMatchIndex={proMatchIndex}
          defaultCountryCode={activeCountry.country_code}
          initialCity={activeCity || undefined}
          user={user}
          isFavorited={favorites.includes(wizardService.slug)}
          onClose={() => setWizardService(null)}
          onRequireAuth={() => setShowGoogleGate(true)}
          onToggleFavorite={(slug) => {
            if (user) {
              void authFetch('/api/pillar4/favorites', {
                method: 'POST',
                body: JSON.stringify({ service_slug: slug }),
              }).then(async (res) => {
                const d = await res.json().catch(() => ({}));
                if (res.ok && d?.success) {
                  setFavorites((prev) =>
                    d.favorited ? (prev.includes(slug) ? prev : [...prev, slug]) : prev.filter((x) => x !== slug)
                  );
                }
              });
            }
          }}
        />
      )}
    </div>
  );
}
