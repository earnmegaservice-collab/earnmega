'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  Sparkles,
  ShieldCheck,
  Lock,
  RefreshCw,
  KeyRound,
  Globe,
  Heart,
  Search,
  CheckCircle2,
  Clock,
  Briefcase,
  Package,
  Copy,
  Check,
  X,
  Clapperboard,
  Send,
  Loader2,
  Award,
  Layers,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { supabase } from '@/utils/supabase';
import { authFetch } from '@/utils/authFetch';
import { startGoogleOAuth } from '@/utils/authHelpers';
import { useCurrency } from '@/components/CurrencyProvider';
import { GlobalCurrencySwitcher } from '@/components/GlobalCurrencySwitcher';
import { GoogleLogoSvg } from '@/components/auth/PillarAuditBanner';
import { BookingStudioModal } from './BookingStudioModal';
import { PostPaymentIntakeModal } from './PostPaymentIntakeModal';
import { OrderTrackerPanel } from './OrderTrackerPanel';
import { ProviderApplicationForm } from './ProviderApplicationForm';

type MarketTab = 'digital' | 'in_person' | 'bundles' | 'apply' | 'bookings';

export default function ServicesMarketplaceClient() {
  const searchParams = useSearchParams();
  const { formatFromGhs, currency } = useCurrency();

  const [tab, setTab] = useState<MarketTab>('digital');
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<any>(null);
  const [p4User, setP4User] = useState<any>(null);
  const [services, setServices] = useState<any[]>([]);
  const [bundles, setBundles] = useState<any[]>([]);
  const [countries, setCountries] = useState<any[]>([]);
  const [proCountsByService, setProCountsByService] = useState<Record<string, number>>({});
  const [proMatchIndex, setProMatchIndex] = useState<any[]>([]);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [applications, setApplications] = useState<any[]>([]);

  const [selectedCountryCode, setSelectedCountryCode] = useState('GH');
  const [countrySearch, setCountrySearch] = useState('');
  const [showCountryPicker, setShowCountryPicker] = useState(false);
  const [showOnlyFavorites, setShowOnlyFavorites] = useState(false);

  // Modals & gates
  const [showGoogleGate, setShowGoogleGate] = useState(false);
  const [showAssuranceModal, setShowAssuranceModal] = useState(false);
  const [showQuoteModal, setShowQuoteModal] = useState(false);
  const [bookingService, setBookingService] = useState<any | null>(null);
  const [bookingBundle, setBookingBundle] = useState<any | null>(null);
  const [bookingPrefill, setBookingPrefill] = useState<any>(null);
  const [applyInitialSlug, setApplyInitialSlug] = useState<string | undefined>(undefined);
  const [intakeOrder, setIntakeOrder] = useState<any | null>(null);

  // AI Smart Concierge
  const [conciergePrompt, setConciergePrompt] = useState('');
  const [conciergeLoading, setConciergeLoading] = useState(false);

  // Waitlist & Quotes
  const [waitlistEmail, setWaitlistEmail] = useState('');
  const [joiningWaitlist, setJoiningWaitlist] = useState(false);
  const [quoteName, setQuoteName] = useState('');
  const [quoteEmail, setQuoteEmail] = useState('');
  const [quotePhone, setQuotePhone] = useState('');
  const [quoteSummary, setQuoteSummary] = useState('');
  const [quoteBudget, setQuoteBudget] = useState('$500 – $2,000');
  const [sendingQuote, setSendingQuote] = useState(false);
  const [copiedRef, setCopiedRef] = useState(false);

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
        // Strictly isolated Pillar 4 user sync — NEVER touches Pillars 1, 2, or 3!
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
        setProCountsByService(data.proCountsByService || {});
        setProMatchIndex(data.proMatchIndex || []);
        setFavorites(data.favorites || []);
        setOrders(data.orders || []);
        setApplications(data.applications || []);
        setP4User(data.p4User || null);
        if (data.detectedCountry?.code) {
          setSelectedCountryCode((prev) => prev || data.detectedCountry.code);
        }
      }
    } catch (err) {
      console.error('[ServicesMarketplaceClient] load error:', err);
    } finally {
      setLoading(false);
    }
  }, [searchParams]);

  useEffect(() => {
    void loadCatalog();
    const { data: listener } = supabase.auth.onAuthStateChange(() => {
      void loadCatalog();
    });
    return () => listener.subscription.unsubscribe();
  }, [loadCatalog]);

  // Honor ?tab= query param & handle Paystack return verification (?p4_ref= or ?reference=)
  useEffect(() => {
    const t = searchParams.get('tab');
    if (t === 'digital' || t === 'in_person' || t === 'bundles' || t === 'apply' || t === 'bookings') {
      setTab(t);
    }

    const p4Ref = searchParams.get('p4_ref') || searchParams.get('reference');
    if (!p4Ref || !user?.id) return;

    let cancelled = false;
    (async () => {
      const res = await authFetch('/api/pillar4/orders/verify', {
        method: 'POST',
        body: JSON.stringify({ reference: p4Ref }),
      });
      const data = await res.json().catch(() => ({}));
      if (cancelled) return;
      if (res.ok && data?.success && data?.order) {
        toast.success(`Payment verified for ${data.order.order_code}!`);
        setTab('bookings');
        if (!data.order.intake_completed) {
          setIntakeOrder(data.order);
        }
        const url = new URL(window.location.href);
        url.searchParams.delete('p4_ref');
        url.searchParams.delete('reference');
        url.searchParams.delete('trxref');
        window.history.replaceState({}, '', url.pathname + url.search);
        void loadCatalog();
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [searchParams, user?.id, loadCatalog]);

  const activeCountry = useMemo(
    () =>
      countries.find((c) => c.country_code === selectedCountryCode) ||
      countries[0] || { country_code: 'GH', country_name: 'Ghana', flag_emoji: '🇬🇭', in_person_available: true, waitlist_count: 0 },
    [countries, selectedCountryCode]
  );

  const filteredCountries = useMemo(() => {
    const q = countrySearch.trim().toLowerCase();
    if (!q) return countries;
    return countries.filter(
      (c) =>
        c.country_name.toLowerCase().includes(q) ||
        c.country_code.toLowerCase().includes(q)
    );
  }, [countries, countrySearch]);

  const visibleServices = useMemo(() => {
    const targetTrack = tab === 'in_person' ? 'in_person' : 'digital';
    return services.filter((s) => {
      if (s.track !== targetTrack) return false;
      if (showOnlyFavorites && !favorites.includes(s.slug)) return false;
      return true;
    });
  }, [services, tab, showOnlyFavorites, favorites]);

  const requireGoogleGate = (action?: () => void) => {
    if (!user) {
      setShowGoogleGate(true);
      return;
    }
    action?.();
  };

  const handleGoogleEnter = async () => {
    const { error } = await startGoogleOAuth('/services');
    if (error) toast.error(error);
  };

  const handleToggleFavorite = async (slug: string) => {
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
      toast.success(data.favorited ? 'Saved to favorites ♥' : 'Removed from favorites');
    }
  };

  const handleConciergeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!conciergePrompt.trim()) return;
    setConciergeLoading(true);
    try {
      const res = await fetch('/api/pillar4/concierge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: conciergePrompt.trim() }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Could not match request.');
      const m = data.match;
      const svc = services.find((s) => s.slug === m.service_slug);
      if (svc) {
        if (m.country_code) setSelectedCountryCode(m.country_code);
        setTab(svc.track === 'in_person' ? 'in_person' : 'digital');
        toast.success(m.reason);
        if (!user) {
          setShowGoogleGate(true);
        } else {
          setBookingPrefill({
            tier: m.package_tier,
            gender: m.preferred_gender,
            countryCode: m.country_code || selectedCountryCode,
            city: m.city || '',
          });
          setBookingBundle(null);
          setBookingService(svc);
        }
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
        setShowQuoteModal(false);
        setQuoteSummary('');
      } else {
        toast.error(data?.error || 'Failed to send quote.');
      }
    } finally {
      setSendingQuote(false);
    }
  };

  const referralUrl = p4User?.referral_code
    ? `https://horpal.com/services?ref=${p4User.referral_code}`
    : 'https://horpal.com/services';

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-[#050508] text-white font-sans selection:bg-[#E8BD54]/30">
      {/* STICKY 2060 GLASS HEADER */}
      <header className="sticky top-0 z-40 h-16 bg-[#050508]/85 backdrop-blur-2xl border-b border-[#E8BD54]/20 px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-zinc-200 transition shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Hub</span>
          </Link>
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#F6E3A1] to-[#A8741A] flex items-center justify-center text-black font-black text-xs shrink-0">
              P4
            </div>
            <span className="font-black text-sm tracking-wide text-[#F6E3A1] truncate">
              HorPal Services
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <GlobalCurrencySwitcher compact />
          {!user ? (
            <button
              type="button"
              onClick={() => setShowGoogleGate(true)}
              className="px-3.5 py-1.5 rounded-full bg-gradient-to-r from-[#F6E3A1] to-[#E8BD54] text-black font-black text-xs cursor-pointer"
            >
              Free Entry
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setTab('bookings')}
              className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold text-white cursor-pointer"
            >
              <Package className="w-3.5 h-3.5 text-[#E8BD54]" />
              My Bookings ({orders.length})
            </button>
          )}
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-8">
        {/* CREATOR BOUNTY ANNOUNCEMENT BANNER */}
        <Link
          href="/creator-bounty"
          className="flex flex-wrap items-center justify-center gap-2 sm:gap-3 rounded-2xl border border-[#E8BD54]/45 bg-gradient-to-r from-[#1A1407] via-[#120F1A] to-[#081711] hover:border-[#E8BD54] px-4 py-2.5 text-center transition"
        >
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#E8BD54] text-black text-[10px] font-black uppercase">
            <Clapperboard className="w-3 h-3" /> Bounty
          </span>
          <span className="text-xs sm:text-sm font-bold text-white">
            🎬 Win{' '}
            <strong className="text-[#F6E3A1]">
              {currency === 'GHS' ? 'GH₵ 20,000' : `${formatFromGhs(20000, { decimals: 0 })} (GH₵ 20,000)`}
            </strong>{' '}
            — Hit 1M Views Promoting HorPal!
          </span>
          <span className="text-xs font-black text-emerald-300">Join Challenge →</span>
        </Link>

        {/* HERO + AI SMART CONCIERGE COMMAND BAR */}
        <section className="relative rounded-3xl border border-[#E8BD54]/35 bg-gradient-to-br from-[#14111B] via-[#09090F] to-[#060E10] p-6 sm:p-10 overflow-hidden shadow-[0_0_80px_rgba(232,189,84,0.12)]">
          <div className="absolute -top-24 -right-24 w-96 h-96 bg-[#E8BD54]/12 rounded-full blur-[110px] pointer-events-none" />
          <div className="relative z-10 max-w-3xl mx-auto text-center space-y-5">
            <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 text-[11px] font-black uppercase tracking-widest">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              PILLAR 4 • FREE GOOGLE ENTRY • 100% VETTED PROS
            </div>

            <h1 className="text-3xl sm:text-5xl font-black tracking-tight leading-[1.1]">
              Hire Elite Global &amp; Local Specialists.{' '}
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#FFF7D6] via-[#E8BD54] to-[#B8860B]">
                Protected by Escrow.
              </span>
            </h1>

            <p className="text-sm sm:text-base text-zinc-300 max-w-2xl mx-auto">
              16 flagship digital &amp; in-person services, 3 power bundles (-15%), gender preferences, diaspora gift bookings, and 4-digit Safe-Handshake PINs.
            </p>

            {/* AI Smart Concierge Command Bar */}
            <form
              onSubmit={handleConciergeSubmit}
              className="flex flex-col sm:flex-row gap-2 max-w-2xl mx-auto p-1.5 rounded-2xl border border-[#E8BD54]/45 bg-black/70 shadow-[0_0_32px_rgba(232,189,84,0.16)]"
            >
              <div className="flex items-center gap-2 flex-1 px-3">
                <Sparkles className="w-4 h-4 text-[#E8BD54] shrink-0" />
                <input
                  type="text"
                  value={conciergePrompt}
                  onChange={(e) => setConciergePrompt(e.target.value)}
                  placeholder="Describe what you need... e.g. 'Female event photographer in Accra'"
                  className="w-full py-2.5 bg-transparent text-sm text-white placeholder-zinc-500 outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={conciergeLoading}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#F6E3A1] via-[#E8BD54] to-[#A8741A] text-black font-black text-xs shrink-0 inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {conciergeLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                Match Pro
              </button>
            </form>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              {!user && (
                <button
                  type="button"
                  onClick={() => setShowGoogleGate(true)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-white text-black font-black text-xs cursor-pointer"
                >
                  <GoogleLogoSvg className="w-4 h-4" /> Enter Marketplace Free
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowAssuranceModal(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/5 hover:bg-white/10 border border-[#E8BD54]/30 text-xs font-bold text-[#F6E3A1] cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5" /> Why HorPal Pros Are Unmatched
              </button>
              <button
                type="button"
                onClick={() => setShowQuoteModal(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-bold text-zinc-200 cursor-pointer"
              >
                Request Custom VIP Quote
              </button>
            </div>
          </div>
        </section>

        {/* HORPAL IRONCLAD ASSURANCE VAULT */}
        <section className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          {[
            { icon: ShieldCheck, title: '100% Vetted Pros', sub: 'Personally screened by HorPal' },
            { icon: Lock, title: 'Escrow Shield', sub: 'Protected until completed' },
            { icon: RefreshCw, title: 'Free Re-Match', sub: 'Or money-back guarantee' },
            { icon: KeyRound, title: '4-Digit PINs', sub: 'Safe-Handshake protocol' },
            { icon: Globe, title: 'Diaspora-Trusted', sub: 'Book worldwide for family' },
          ].map((g, i) => {
            const Icon = g.icon;
            return (
              <button
                key={i}
                type="button"
                onClick={() => setShowAssuranceModal(true)}
                className="text-left rounded-2xl border border-white/10 hover:border-[#E8BD54]/40 bg-[#0B0B12] p-3.5 transition cursor-pointer"
              >
                <Icon className="w-4 h-4 text-[#E8BD54] mb-1.5" />
                <div className="text-xs font-black text-white">{g.title}</div>
                <div className="text-[10px] text-zinc-400">{g.sub}</div>
              </button>
            );
          })}
        </section>

        {/* 5 MARKETPLACE TABS + COUNTRY SELECTOR */}
        <section className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
            {[
              { id: 'digital', label: '🌐 Remote Digital' },
              { id: 'in_person', label: '📍 In-Person Local' },
              { id: 'bundles', label: '💎 Power Bundles (-15%)' },
              { id: 'apply', label: '✨ Apply as a Pro' },
              { id: 'bookings', label: `📦 My Bookings${orders.length ? ` (${orders.length})` : ''}` },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as MarketTab)}
                className={`px-4 py-2.5 rounded-xl text-xs font-black whitespace-nowrap border transition cursor-pointer ${
                  tab === t.id
                    ? 'bg-gradient-to-r from-[#F6E3A1] to-[#E8BD54] text-black border-[#E8BD54]'
                    : 'bg-[#0B0B12] border-white/10 text-zinc-300 hover:border-white/25'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            {(tab === 'digital' || tab === 'in_person') && (
              <button
                type="button"
                onClick={() => setShowOnlyFavorites((v) => !v)}
                className={`px-3 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                  showOnlyFavorites
                    ? 'bg-rose-500/20 border-rose-400/50 text-rose-200'
                    : 'bg-[#0B0B12] border-white/10 text-zinc-300'
                }`}
              >
                <Heart className={`w-3.5 h-3.5 ${showOnlyFavorites ? 'fill-current' : ''}`} />
                Saved
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowCountryPicker(true)}
              className="px-3.5 py-2 rounded-xl border border-[#E8BD54]/35 bg-[#0B0B12] hover:border-[#E8BD54] text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
            >
              <span>{activeCountry.flag_emoji}</span>
              <span className="truncate max-w-[120px]">{activeCountry.country_name}</span>
              <span
                className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase ${
                  tab === 'digital'
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : activeCountry.in_person_available
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-amber-500/20 text-amber-300'
                }`}
              >
                {tab === 'digital'
                  ? '● Worldwide'
                  : activeCountry.in_person_available
                  ? '● Live'
                  : '⏳ Soon'}
              </span>
            </button>
          </div>
        </section>

        {/* TAB 1 & 2: SERVICES GRID */}
        {(tab === 'digital' || tab === 'in_person') && (
          <section className="space-y-5">
            {tab === 'in_person' && !activeCountry.in_person_available && (
              <div className="rounded-3xl border border-amber-500/40 bg-amber-950/20 p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="text-xs font-black uppercase tracking-wider text-amber-300">
                    ⏳ Expanding to {activeCountry.flag_emoji} {activeCountry.country_name} Soon
                  </div>
                  <p className="text-sm text-zinc-200">
                    Remote Digital services are already live worldwide! Join the priority waitlist for in-person pros in {activeCountry.country_name} — or apply to become our first Founding Pro there.
                  </p>
                </div>
                <div className="flex flex-col sm:flex-row gap-2 shrink-0">
                  <form onSubmit={handleJoinWaitlist} className="flex gap-2">
                    <input
                      type="email"
                      required
                      value={waitlistEmail}
                      onChange={(e) => setWaitlistEmail(e.target.value)}
                      placeholder="Your email"
                      className="rounded-xl bg-black/70 border border-white/15 px-3 py-2 text-xs text-white outline-none"
                    />
                    <button
                      type="submit"
                      disabled={joiningWaitlist}
                      className="px-4 py-2 rounded-xl bg-amber-400 text-black font-black text-xs cursor-pointer whitespace-nowrap"
                    >
                      Notify Me
                    </button>
                  </form>
                  <button
                    type="button"
                    onClick={() => {
                      setApplyInitialSlug('event-photography');
                      setTab('apply');
                    }}
                    className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/20 text-xs font-bold text-white cursor-pointer whitespace-nowrap"
                  >
                    Apply as Founding Pro
                  </button>
                </div>
              </div>
            )}

            {loading ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div key={i} className="h-80 rounded-3xl bg-white/5 animate-pulse" />
                ))}
              </div>
            ) : visibleServices.length === 0 ? (
              <div className="rounded-3xl border border-white/10 bg-[#0B0B12] p-12 text-center text-sm text-zinc-400">
                No saved services match this view. Toggle &ldquo;Saved&rdquo; off to view all 16 services.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                {visibleServices.map((svc) => {
                  const isFav = favorites.includes(svc.slug);
                  const proCount = proCountsByService[svc.slug] || 0;
                  return (
                    <div
                      key={svc.slug}
                      className="group rounded-3xl border border-white/10 hover:border-[#E8BD54]/55 bg-[#0B0B12] overflow-hidden flex flex-col justify-between transition shadow-lg hover:shadow-[0_12px_40px_rgba(232,189,84,0.14)]"
                    >
                      <div>
                        <div className="relative aspect-[4/3] overflow-hidden bg-black">
                          <img
                            src={svc.image_url}
                            alt={svc.title}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                            loading="lazy"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-[#0B0B12] via-transparent to-transparent" />
                          <button
                            type="button"
                            onClick={() => void handleToggleFavorite(svc.slug)}
                            aria-label="Save service"
                            className={`absolute top-3 right-3 w-8 h-8 rounded-full backdrop-blur-md flex items-center justify-center border cursor-pointer transition ${
                              isFav
                                ? 'bg-rose-500 border-rose-400 text-white'
                                : 'bg-black/50 border-white/20 text-white/80 hover:text-white'
                            }`}
                          >
                            <Heart className={`w-4 h-4 ${isFav ? 'fill-current' : ''}`} />
                          </button>
                          <div className="absolute bottom-2.5 left-3 flex items-center gap-1.5">
                            <span className="px-2.5 py-0.5 rounded-full bg-black/70 backdrop-blur border border-[#E8BD54]/40 text-[10px] font-bold text-[#F6E3A1]">
                              {svc.turnaround_standard}
                            </span>
                            {proCount > 0 && (
                              <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-[10px] font-bold text-emerald-300">
                                {proCount} Pro{proCount > 1 ? 's' : ''}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="p-4 space-y-2">
                          <div className="text-[10px] font-bold uppercase tracking-wider text-[#E8BD54]">
                            {svc.category}
                          </div>
                          <h3 className="text-base font-black text-white leading-snug">
                            {svc.title}
                          </h3>
                          <p className="text-xs text-zinc-400 line-clamp-2">{svc.tagline}</p>
                        </div>
                      </div>

                      <div className="p-4 pt-2 space-y-2.5">
                        <div className="flex items-baseline justify-between border-t border-white/10 pt-3">
                          <span className="text-[10px] uppercase font-bold text-zinc-500">From</span>
                          <span className="text-lg font-black text-[#F6E3A1]">
                            {formatFromGhs(svc.price_standard_ghs)}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              requireGoogleGate(() => {
                                setBookingPrefill(null);
                                setBookingBundle(null);
                                setBookingService(svc);
                              })
                            }
                            className="py-2.5 px-2 rounded-xl bg-gradient-to-r from-[#F6E3A1] to-[#E8BD54] text-black font-black text-[11px] cursor-pointer hover:opacity-95"
                          >
                            Book Specialist
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              requireGoogleGate(() => {
                                setApplyInitialSlug(svc.slug);
                                setTab('apply');
                              })
                            }
                            className="py-2.5 px-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-white font-bold text-[11px] cursor-pointer"
                          >
                            Apply as Pro
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* TAB 3: POWER BUNDLES (-15%) */}
        {tab === 'bundles' && (
          <section className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {bundles.map((b) => (
              <div
                key={b.slug}
                className="rounded-3xl border border-[#E8BD54]/40 bg-gradient-to-b from-[#131118] to-[#08080D] overflow-hidden flex flex-col justify-between shadow-[0_0_40px_rgba(232,189,84,0.12)]"
              >
                <div>
                  <div className="relative aspect-[16/10] bg-black overflow-hidden">
                    {b.image_url && (
                      <img src={b.image_url} alt={b.title} className="w-full h-full object-cover" />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-[#131118] via-transparent to-transparent" />
                    <span className="absolute top-3 left-3 px-3 py-1 rounded-full bg-[#E8BD54] text-black text-[10px] font-black uppercase">
                      Save {b.discount_percent}%
                    </span>
                  </div>
                  <div className="p-6 space-y-3">
                    <h3 className="text-xl font-black text-white flex items-center gap-2">
                      <Layers className="w-5 h-5 text-[#E8BD54]" /> {b.title}
                    </h3>
                    <p className="text-xs text-zinc-300 leading-relaxed">{b.subtitle}</p>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {(b.included_service_slugs || []).map((sl: string) => {
                        const match = services.find((s) => s.slug === sl);
                        return (
                          <span key={sl} className="px-2.5 py-1 rounded-full bg-white/5 border border-white/10 text-[10px] font-bold text-[#F6E3A1]">
                            {match?.title || sl}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                </div>
                <div className="p-6 pt-0 space-y-3">
                  <div className="text-2xl font-black text-[#F6E3A1]">
                    {formatFromGhs(b.bundle_price_ghs)}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      requireGoogleGate(() => {
                        setBookingService(null);
                        setBookingPrefill(null);
                        setBookingBundle(b);
                      })
                    }
                    className="w-full py-3 rounded-xl bg-gradient-to-r from-[#F6E3A1] via-[#E8BD54] to-[#A8741A] text-black font-black text-sm cursor-pointer"
                  >
                    Book Power Bundle →
                  </button>
                </div>
              </div>
            ))}
          </section>
        )}

        {/* TAB 4: APPLY AS A PRO */}
        {tab === 'apply' && (
          <section className="space-y-6">
            <ProviderApplicationForm
              services={services}
              countries={countries}
              initialServiceSlug={applyInitialSlug}
              initialCountryCode={activeCountry.country_code}
              user={user}
              onRequireAuth={() => setShowGoogleGate(true)}
              onSuccess={() => void loadCatalog()}
            />

            {user && applications.length > 0 && (
              <div className="rounded-3xl border border-white/10 bg-[#0B0B12] p-6 space-y-3">
                <h3 className="text-lg font-black text-white flex items-center gap-2">
                  <Briefcase className="w-5 h-5 text-[#E8BD54]" /> My Pro Applications
                </h3>
                {applications.map((a) => (
                  <div key={a.id} className="rounded-xl bg-black/50 border border-white/10 p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <div className="font-bold text-white">{a.service_title}</div>
                      <div className="text-zinc-400">{a.city}, {a.country_name}</div>
                    </div>
                    <span className={`px-2.5 py-1 rounded-full font-black uppercase text-[10px] ${
                      a.status === 'approved'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : a.status === 'rejected'
                        ? 'bg-rose-500/20 text-rose-300'
                        : 'bg-amber-500/20 text-amber-300'
                    }`}>
                      {a.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* TAB 5: MY BOOKINGS */}
        {tab === 'bookings' && (
          <section className="space-y-6">
            {!user ? (
              <div className="rounded-3xl border border-[#E8BD54]/30 bg-[#0B0B12] p-12 text-center space-y-4">
                <Award className="w-10 h-10 text-[#E8BD54] mx-auto" />
                <h3 className="text-xl font-black text-white">Sign In to View Your Bookings</h3>
                <button
                  type="button"
                  onClick={() => void handleGoogleEnter()}
                  className="inline-flex items-center gap-2.5 px-6 py-3 rounded-xl bg-white text-black font-black text-sm cursor-pointer"
                >
                  <GoogleLogoSvg className="w-5 h-5" /> Free Entry with Google
                </button>
              </div>
            ) : (
              <>
                <OrderTrackerPanel
                  orders={orders}
                  onOpenIntake={(o) => setIntakeOrder(o)}
                  onRefresh={() => void loadCatalog()}
                />

                {/* Referral Link Card */}
                {p4User?.referral_code && (
                  <div className="rounded-2xl border border-[#E8BD54]/30 bg-[#E8BD54]/10 p-5 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-black uppercase tracking-wider text-[#F6E3A1]">
                        Share HorPal Services
                      </div>
                      <div className="text-xs text-zinc-200 mt-0.5 font-mono truncate max-w-md">{referralUrl}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(referralUrl);
                        setCopiedRef(true);
                        toast.success('Referral link copied!');
                        setTimeout(() => setCopiedRef(false), 1800);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#E8BD54] text-black font-black text-xs cursor-pointer"
                    >
                      {copiedRef ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      Copy Link
                    </button>
                  </div>
                )}
              </>
            )}
          </section>
        )}
      </main>

      {/* FREE GOOGLE SIGN-IN GATE */}
      {showGoogleGate && (
        <div className="fixed inset-0 z-[150] bg-black/85 backdrop-blur-xl flex items-center justify-center p-4">
          <div className="relative w-full max-w-md rounded-3xl border border-[#E8BD54]/45 bg-[#0A0A12] p-7 text-center space-y-5 shadow-[0_0_70px_rgba(232,189,84,0.2)]">
            <button type="button" onClick={() => setShowGoogleGate(false)} className="absolute top-4 right-4 w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-white cursor-pointer">
              <X className="w-4 h-4" />
            </button>
            <div className="w-14 h-14 mx-auto rounded-2xl bg-[#E8BD54]/15 border border-[#E8BD54]/40 flex items-center justify-center">
              <ShieldCheck className="w-7 h-7 text-[#E8BD54]" />
            </div>
            <div>
              <h2 className="text-2xl font-black text-white">Free Entry with Google</h2>
              <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed">
                Entering HorPal Services is <strong className="text-emerald-300">100% free</strong>. Sign in to book vetted specialists, save favorites, apply as a pro, or track live orders.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleGoogleEnter()}
              className="w-full py-3.5 px-5 rounded-2xl bg-white hover:bg-zinc-100 text-black font-black text-sm flex items-center justify-center gap-3 shadow-lg cursor-pointer"
            >
              <GoogleLogoSvg className="w-5 h-5" /> Continue Free with Google
            </button>
            <p className="text-[10px] text-zinc-500">
              Strictly isolated Pillar 4 marketplace access • Zero entry fee ever
            </p>
          </div>
        </div>
      )}

      {/* SEARCHABLE COUNTRY PICKER */}
      {showCountryPicker && (
        <div className="fixed inset-0 z-[140] bg-black/85 backdrop-blur-xl flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl border border-[#E8BD54]/35 bg-[#0A0A12] overflow-hidden flex flex-col max-h-[80vh]">
            <div className="p-4 border-b border-white/10 flex items-center justify-between">
              <h3 className="font-black text-white text-sm">Select Service Country</h3>
              <button type="button" onClick={() => setShowCountryPicker(false)} className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 border-b border-white/10">
              <div className="relative">
                <Search className="w-4 h-4 text-[#E8BD54] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={countrySearch}
                  onChange={(e) => setCountrySearch(e.target.value)}
                  placeholder="Search ~195 countries..."
                  className="w-full rounded-xl bg-black/70 border border-white/15 pl-9 pr-3 py-2 text-sm text-white outline-none focus:border-[#E8BD54]"
                />
              </div>
            </div>
            <div className="overflow-y-auto p-2 space-y-1">
              {filteredCountries.map((c) => (
                <button
                  key={c.country_code}
                  type="button"
                  onClick={() => {
                    setSelectedCountryCode(c.country_code);
                    setShowCountryPicker(false);
                  }}
                  className="w-full px-3 py-2.5 rounded-xl hover:bg-white/5 flex items-center justify-between gap-2 text-xs cursor-pointer"
                >
                  <span className="flex items-center gap-2 text-white font-semibold truncate">
                    <span className="text-lg">{c.flag_emoji}</span>
                    {c.country_name}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase shrink-0 ${
                      c.in_person_available ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'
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

      {/* WHY HORPAL PROS ARE UNMATCHED MODAL */}
      {showAssuranceModal && (
        <div className="fixed inset-0 z-[140] bg-black/85 backdrop-blur-xl flex items-center justify-center p-4">
          <div className="relative w-full max-w-lg rounded-3xl border border-[#E8BD54]/45 bg-[#0A0A12] p-6 sm:p-7 space-y-4">
            <button type="button" onClick={() => setShowAssuranceModal(false)} className="absolute top-4 right-4 w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-white cursor-pointer">
              <X className="w-4 h-4" />
            </button>
            <h3 className="text-xl font-black text-[#F6E3A1]">Why HorPal Pros Are Unmatched</h3>
            <ul className="space-y-3 text-xs text-zinc-200 leading-relaxed">
              <li className="flex gap-2.5"><CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" /> <span><strong>100% Personally Vetted:</strong> Zero unscreened strangers. Every specialist submits craft-specific credentials reviewed manually by HorPal.</span></li>
              <li className="flex gap-2.5"><Lock className="w-4 h-4 text-[#E8BD54] shrink-0 mt-0.5" /> <span><strong>Escrow Payment Shield:</strong> Payments are settled securely and tracked against Safe-Handshake milestones.</span></li>
              <li className="flex gap-2.5"><RefreshCw className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" /> <span><strong>Instant Free Re-Match or Refund:</strong> Not satisfied? We assign another top-rated pro at zero extra cost.</span></li>
              <li className="flex gap-2.5"><KeyRound className="w-4 h-4 text-purple-400 shrink-0 mt-0.5" /> <span><strong>4-Digit Safe-Handshake PINs:</strong> Share the Start PIN when work begins, and Completion PIN only when fully satisfied.</span></li>
              <li className="flex gap-2.5"><Clock className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" /> <span><strong>Diaspora-Trusted Booking:</strong> Pay from abroad in USD display for trusted family &amp; event services back home.</span></li>
            </ul>
          </div>
        </div>
      )}

      {/* CUSTOM CORPORATE / VIP QUOTE MODAL */}
      {showQuoteModal && (
        <div className="fixed inset-0 z-[140] bg-black/85 backdrop-blur-xl flex items-center justify-center p-4">
          <form onSubmit={handleSendQuote} className="relative w-full max-w-md rounded-3xl border border-[#E8BD54]/40 bg-[#0A0A12] p-6 space-y-3.5">
            <button type="button" onClick={() => setShowQuoteModal(false)} className="absolute top-4 right-4 w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-white cursor-pointer">
              <X className="w-4 h-4" />
            </button>
            <h3 className="text-xl font-black text-white">Custom Corporate / VIP Quote</h3>
            <input required value={quoteName} onChange={(e) => setQuoteName(e.target.value)} placeholder="Full Name" className="w-full rounded-xl bg-black/70 border border-white/15 px-3.5 py-2.5 text-sm text-white outline-none" />
            <input type="email" required value={quoteEmail} onChange={(e) => setQuoteEmail(e.target.value)} placeholder="Email Address" className="w-full rounded-xl bg-black/70 border border-white/15 px-3.5 py-2.5 text-sm text-white outline-none" />
            <input required value={quotePhone} onChange={(e) => setQuotePhone(e.target.value)} placeholder="WhatsApp Number" className="w-full rounded-xl bg-black/70 border border-white/15 px-3.5 py-2.5 text-sm text-white outline-none" />
            <select value={quoteBudget} onChange={(e) => setQuoteBudget(e.target.value)} className="w-full rounded-xl bg-black/70 border border-white/15 px-3.5 py-2.5 text-sm text-white outline-none">
              <option className="bg-[#0B0B12]">$250 – $500</option>
              <option className="bg-[#0B0B12]">$500 – $2,000</option>
              <option className="bg-[#0B0B12]">$2,000 – $10,000</option>
              <option className="bg-[#0B0B12]">$10,000+ Enterprise</option>
            </select>
            <textarea required rows={3} value={quoteSummary} onChange={(e) => setQuoteSummary(e.target.value)} placeholder="Describe your custom event, corporate retainer, or multi-service package..." className="w-full rounded-xl bg-black/70 border border-white/15 px-3.5 py-2.5 text-sm text-white outline-none" />
            <button type="submit" disabled={sendingQuote} className="w-full py-3 rounded-xl bg-gradient-to-r from-[#F6E3A1] to-[#E8BD54] text-black font-black text-sm cursor-pointer">
              {sendingQuote ? 'Sending...' : 'Request Concierge Quote →'}
            </button>
          </form>
        </div>
      )}

      {/* 3-STEP BOOKING STUDIO MODAL */}
      <BookingStudioModal
        isOpen={Boolean(bookingService || bookingBundle)}
        onClose={() => {
          setBookingService(null);
          setBookingBundle(null);
          setBookingPrefill(null);
        }}
        service={bookingService}
        bundle={bookingBundle}
        countries={countries}
        proMatchIndex={proMatchIndex}
        defaultCountryCode={activeCountry.country_code}
        initialPrefill={bookingPrefill || undefined}
        userEmail={user?.email || null}
      />

      {/* POST-PAYMENT INTAKE MODAL */}
      <PostPaymentIntakeModal
        order={intakeOrder}
        defaultWhatsapp={p4User?.phone_whatsapp || ''}
        defaultAddress={p4User?.saved_address || ''}
        onComplete={(updated) => {
          setIntakeOrder(null);
          setOrders((prev) => prev.map((o) => (o.id === updated.id ? { ...o, ...updated } : o)));
          void loadCatalog();
        }}
        onClose={() => setIntakeOrder(null)}
      />
    </div>
  );
}
