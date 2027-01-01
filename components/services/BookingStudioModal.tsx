'use client';

import React, { useState, useMemo, useEffect } from 'react';
import {
  X,
  Check,
  ShieldCheck,
  Gift,
  Tag,
  ArrowRight,
  ArrowLeft,
  Loader2,
  Sparkles,
  Calendar,
  MapPin,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { authFetch } from '@/utils/authFetch';
import { useCurrency } from '@/components/CurrencyProvider';

interface BookingStudioModalProps {
  isOpen: boolean;
  onClose: () => void;
  service: any | null;
  bundle: any | null;
  countries: any[];
  proMatchIndex: { service_slugs: string[]; country_code: string; gender: string }[];
  defaultCountryCode: string;
  initialPrefill?: {
    tier?: 'standard' | 'pro' | 'vip';
    gender?: 'male' | 'female' | 'any';
    countryCode?: string;
    city?: string;
  };
  userEmail?: string | null;
}

export function BookingStudioModal({
  isOpen,
  onClose,
  service,
  bundle,
  countries,
  proMatchIndex,
  defaultCountryCode,
  initialPrefill,
  userEmail,
}: BookingStudioModalProps) {
  const { formatFromGhs, formatSettlementCaption, isForeign, formatGhs } = useCurrency();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [tier, setTier] = useState<'standard' | 'pro' | 'vip'>(initialPrefill?.tier || 'pro');
  const [frequency, setFrequency] = useState<'one_time' | 'weekly' | 'monthly'>('one_time');
  const [selectedAddonIds, setSelectedAddonIds] = useState<string[]>([]);
  const [preferredGender, setPreferredGender] = useState<'female' | 'male' | 'any'>(
    initialPrefill?.gender || 'any'
  );
  const [preferredLanguage, setPreferredLanguage] = useState('English');
  const [countryCode, setCountryCode] = useState(initialPrefill?.countryCode || defaultCountryCode || 'GH');
  const [city, setCity] = useState(initialPrefill?.city || '');
  const [preferredDate, setPreferredDate] = useState('');
  const [preferredTimeSlot, setPreferredTimeSlot] = useState('Morning (8am – 12pm)');
  const [urgency, setUrgency] = useState<'standard' | 'express'>('standard');
  const [projectNotes, setProjectNotes] = useState('');
  const [isGift, setIsGift] = useState(false);
  const [recipientName, setRecipientName] = useState('');
  const [recipientPhone, setRecipientPhone] = useState('');
  const [giftNote, setGiftNote] = useState('');
  const [promoInput, setPromoInput] = useState('');
  const [promoApplied, setPromoApplied] = useState<{ code: string; percent: number; discountGhs: number } | null>(null);
  const [validatingPromo, setValidatingPromo] = useState(false);
  const [checkingOut, setCheckingOut] = useState(false);

  useEffect(() => {
    const nextCode = initialPrefill?.countryCode || defaultCountryCode;
    if (nextCode) setCountryCode(nextCode);
  }, [initialPrefill?.countryCode, defaultCountryCode]);

  useEffect(() => {
    if (initialPrefill?.city) setCity((prev) => prev || initialPrefill.city || '');
  }, [initialPrefill?.city]);

  const isBundle = Boolean(bundle && !service);
  const track: 'digital' | 'in_person' = isBundle
    ? bundle?.slug === 'startup-launch-suite'
      ? 'digital'
      : 'in_person'
    : service?.track || 'digital';

  const activeCountry = useMemo(
    () => countries.find((c) => c.country_code === countryCode) || countries[0],
    [countries, countryCode]
  );

  const baseGhs = useMemo(() => {
    if (isBundle) return Number(bundle?.bundle_price_ghs || 0);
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
  }, [isBundle, bundle, service, tier, frequency]);

  const addonsGhs = useMemo(() => {
    if (!service || !Array.isArray(service.addons)) return 0;
    return service.addons
      .filter((a: any) => selectedAddonIds.includes(a.id))
      .reduce((acc: number, a: any) => acc + Number(a.price_ghs || 0), 0);
  }, [service, selectedAddonIds]);

  const subtotalGhs = baseGhs + addonsGhs;
  const discountGhs = promoApplied ? Math.round((subtotalGhs * promoApplied.percent) / 100) : 0;
  const totalGhs = Math.max(1, subtotalGhs - discountGhs);

  const matchedProCount = useMemo(() => {
    if (!service?.slug) return 0;
    return proMatchIndex.filter((p) => {
      if (!p.service_slugs.includes(service.slug)) return false;
      if (track === 'in_person' && p.country_code !== countryCode) return false;
      if (preferredGender !== 'any' && p.gender !== preferredGender) return false;
      return true;
    }).length;
  }, [proMatchIndex, service, track, countryCode, preferredGender]);

  if (!isOpen || (!service && !bundle)) return null;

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

  const handlePaystackCheckout = async () => {
    if (track === 'in_person' && activeCountry && !activeCountry.in_person_available) {
      toast.error(`In-person pros are expanding to ${activeCountry.country_name} soon.`);
      return;
    }

    setCheckingOut(true);
    let navigating = false;
    try {
      const res = await authFetch('/api/pillar4/orders/checkout', {
        method: 'POST',
        body: JSON.stringify({
          service_slug: service?.slug || null,
          bundle_slug: isBundle ? bundle.slug : null,
          package_tier: tier,
          booking_frequency: frequency,
          selected_addon_ids: selectedAddonIds,
          preferred_gender: preferredGender,
          preferred_language: preferredLanguage,
          service_country_code: countryCode,
          service_country_name: activeCountry?.country_name || 'Ghana',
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
          customer_email: userEmail || undefined,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success || !data?.authorization_url) {
        throw new Error(data?.error || 'Could not launch secure checkout.');
      }
      navigating = true;
      window.location.href = data.authorization_url;
    } catch (err: any) {
      toast.error(err?.message || 'Checkout failed. Please try again.');
    } finally {
      if (!navigating) {
        setCheckingOut(false);
      }
    }
  };

  const tiers = service
    ? [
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
      ]
    : [];

  return (
    <div className="fixed inset-0 z-[120] flex items-start sm:items-center justify-center bg-black/85 backdrop-blur-xl p-3 sm:p-5 overflow-y-auto">
      <div className="relative w-full max-w-3xl rounded-3xl border border-[#E8BD54]/40 bg-[#0A0A12] shadow-[0_24px_80px_rgba(0,0,0,0.9)] overflow-hidden my-auto">
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/10 bg-[#0E0E18] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <span className="text-[10px] font-black uppercase tracking-widest text-[#E8BD54]">
              {isBundle ? 'Power Bundle (-15%)' : track === 'digital' ? 'Remote Digital • Worldwide' : 'In-Person Local'} • Step {step} of 3
            </span>
            <h2 className="text-lg sm:text-xl font-black text-white truncate">
              {isBundle ? bundle.title : service.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close booking studio"
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Step Indicator */}
        <div className="grid grid-cols-3 border-b border-white/10 bg-black/40 text-[11px] font-bold">
          {[
            { n: 1, label: '1. Tier & Add-Ons' },
            { n: 2, label: '2. Preferences' },
            { n: 3, label: '3. Escrow Pay' },
          ].map((s) => (
            <button
              key={s.n}
              type="button"
              onClick={() => setStep(s.n as 1 | 2 | 3)}
              className={`py-2.5 text-center transition cursor-pointer ${
                step === s.n
                  ? 'bg-[#E8BD54]/15 text-[#F6E3A1] border-b-2 border-[#E8BD54]'
                  : 'text-zinc-500 hover:text-zinc-300'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 max-h-[65vh] overflow-y-auto space-y-5">
          {step === 1 && (
            <>
              {isBundle ? (
                <div className="rounded-2xl border border-[#E8BD54]/45 bg-[#E8BD54]/10 p-5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-black text-white text-lg">{bundle.title}</span>
                    <span className="px-2.5 py-1 rounded-full bg-[#E8BD54] text-black text-[10px] font-black uppercase">
                      Save {bundle.discount_percent}%
                    </span>
                  </div>
                  <p className="text-sm text-zinc-200">{bundle.subtitle}</p>
                  <div className="text-2xl font-black text-[#F6E3A1] pt-1">
                    {formatFromGhs(bundle.bundle_price_ghs)}
                  </div>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {tiers.map((t) => {
                      const active = tier === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setTier(t.id)}
                          className={`text-left rounded-2xl border p-4 transition cursor-pointer flex flex-col justify-between ${
                            active
                              ? 'border-[#E8BD54] bg-[#E8BD54]/12 shadow-[0_0_24px_rgba(232,189,84,0.18)]'
                              : 'border-white/10 bg-black/50 hover:border-white/25'
                          }`}
                        >
                          <div>
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <span className="text-xs font-black uppercase text-white">{t.label}</span>
                              {t.badge && (
                                <span className="px-2 py-0.5 rounded-full bg-[#E8BD54] text-black text-[9px] font-black uppercase">
                                  {t.badge}
                                </span>
                              )}
                            </div>
                            <div className="text-xl font-black text-[#F6E3A1] mb-1">
                              {formatFromGhs(t.price)}
                            </div>
                            <div className="text-[10px] text-zinc-400 font-mono mb-3">
                              {t.turnaround}
                            </div>
                            <ul className="space-y-1.5">
                              {t.items.map((item: string, i: number) => (
                                <li key={i} className="text-[11px] text-zinc-200 flex items-start gap-1.5">
                                  <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                                  <span>{item}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {service.supports_recurring && (
                    <div className="space-y-2">
                      <label className="text-xs font-bold uppercase tracking-wider text-zinc-400 block">
                        Booking Frequency (Recurring Savings)
                      </label>
                      <div className="grid grid-cols-3 gap-2">
                        {[
                          { id: 'one_time', label: 'One-Time' },
                          { id: 'weekly', label: 'Weekly (-10%)' },
                          { id: 'monthly', label: 'Monthly (-15%)' },
                        ].map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => setFrequency(f.id as any)}
                            className={`py-2.5 px-3 rounded-xl text-xs font-bold border transition cursor-pointer ${
                              frequency === f.id
                                ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                                : 'border-white/10 bg-black/40 text-zinc-300'
                            }`}
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {Array.isArray(service.addons) && service.addons.length > 0 && (
                    <div className="space-y-2">
                      <label className="text-xs font-bold uppercase tracking-wider text-zinc-400 block">
                        Optional Power Add-Ons
                      </label>
                      <div className="space-y-2">
                        {service.addons.map((a: any) => {
                          const checked = selectedAddonIds.includes(a.id);
                          return (
                            <button
                              key={a.id}
                              type="button"
                              onClick={() => toggleAddon(a.id)}
                              className={`w-full rounded-xl border px-4 py-3 flex items-center justify-between gap-3 text-left transition cursor-pointer ${
                                checked
                                  ? 'border-[#E8BD54] bg-[#E8BD54]/12'
                                  : 'border-white/10 bg-black/40 hover:border-white/25'
                              }`}
                            >
                              <div>
                                <div className="text-xs font-bold text-white">{a.label}</div>
                                <div className="text-[11px] text-zinc-400">{a.description}</div>
                              </div>
                              <span className="text-xs font-black text-[#F6E3A1] shrink-0">
                                +{formatFromGhs(a.price_ghs)}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              )}
            </>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-zinc-400 mb-2">
                  Preferred Specialist Gender
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {[
                    { id: 'female', label: '👩 Female (Girl / Woman)' },
                    { id: 'male', label: '👨 Male (Boy / Man)' },
                    { id: 'any', label: '✨ Any Top-Rated Pro' },
                  ].map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => setPreferredGender(g.id as any)}
                      className={`py-2.5 px-3 rounded-xl text-xs font-bold border transition cursor-pointer ${
                        preferredGender === g.id
                          ? 'border-[#E8BD54] bg-[#E8BD54]/20 text-[#F6E3A1]'
                          : 'border-white/10 bg-black/40 text-zinc-300'
                      }`}
                    >
                      {g.label}
                    </button>
                  ))}
                </div>
                {matchedProCount > 0 && (
                  <p className="mt-1.5 text-[11px] text-emerald-300 flex items-center gap-1">
                    <Sparkles className="w-3 h-3" /> {matchedProCount} vetted matching specialist{matchedProCount > 1 ? 's' : ''} ready!
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1 flex items-center gap-1">
                    <MapPin className="w-3 h-3 text-[#E8BD54]" /> Country
                  </label>
                  <select
                    value={countryCode}
                    onChange={(e) => setCountryCode(e.target.value)}
                    className="w-full rounded-xl bg-black/70 border border-white/15 px-3 py-2.5 text-sm text-white outline-none focus:border-[#E8BD54]"
                  >
                    {countries.map((c) => (
                      <option key={c.country_code} value={c.country_code} className="bg-[#0B0B12]">
                        {c.flag_emoji} {c.country_name}
                        {track === 'in_person' ? (c.in_person_available ? ' (LIVE)' : ' (Expanding Soon)') : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1">
                    City / Area
                  </label>
                  <input
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder={track === 'digital' ? 'Remote / Any City' : 'e.g. East Legon, Accra'}
                    className="w-full rounded-xl bg-black/70 border border-white/15 px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#E8BD54]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1 flex items-center gap-1">
                    <Calendar className="w-3 h-3 text-[#E8BD54]" /> Preferred Date
                  </label>
                  <input
                    type="date"
                    value={preferredDate}
                    onChange={(e) => setPreferredDate(e.target.value)}
                    className="w-full rounded-xl bg-black/70 border border-white/15 px-3 py-2.5 text-sm text-white outline-none focus:border-[#E8BD54]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1">Time Window</label>
                  <select
                    value={preferredTimeSlot}
                    onChange={(e) => setPreferredTimeSlot(e.target.value)}
                    className="w-full rounded-xl bg-black/70 border border-white/15 px-3 py-2.5 text-sm text-white outline-none"
                  >
                    <option className="bg-[#0B0B12]">Morning (8am – 12pm)</option>
                    <option className="bg-[#0B0B12]">Afternoon (12pm – 4pm)</option>
                    <option className="bg-[#0B0B12]">Evening (4pm – 8pm)</option>
                    <option className="bg-[#0B0B12]">Flexible / Remote</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1">Language</label>
                  <input
                    type="text"
                    value={preferredLanguage}
                    onChange={(e) => setPreferredLanguage(e.target.value)}
                    className="w-full rounded-xl bg-black/70 border border-white/15 px-3.5 py-2.5 text-sm text-white outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1">
                  Urgency &amp; Special Project Brief
                </label>
                <div className="flex gap-2 mb-2">
                  <button
                    type="button"
                    onClick={() => setUrgency('standard')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
                      urgency === 'standard' ? 'border-[#E8BD54] bg-[#E8BD54]/20 text-[#F6E3A1]' : 'border-white/10 text-zinc-400'
                    }`}
                  >
                    Standard Pace
                  </button>
                  <button
                    type="button"
                    onClick={() => setUrgency('express')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
                      urgency === 'express' ? 'border-amber-400 bg-amber-500/20 text-amber-200' : 'border-white/10 text-zinc-400'
                    }`}
                  >
                    ⚡ Urgent / ASAP
                  </button>
                </div>
                <textarea
                  rows={3}
                  value={projectNotes}
                  onChange={(e) => setProjectNotes(e.target.value)}
                  placeholder="Share goals, style references, room count, event vibe, or anything your specialist should know..."
                  className="w-full rounded-xl bg-black/70 border border-white/15 px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#E8BD54]"
                />
              </div>

              {/* Diaspora / Gift Booking Toggle */}
              <div className="rounded-2xl border border-[#E8BD54]/30 bg-[#E8BD54]/5 p-4 space-y-3">
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isGift}
                    onChange={(e) => setIsGift(e.target.checked)}
                    className="accent-[#E8BD54]"
                  />
                  <Gift className="w-4 h-4 text-[#E8BD54]" />
                  <span className="text-xs font-bold text-[#F6E3A1]">
                    Booking for Someone Else / Family Back Home?
                  </span>
                </label>

                {isGift && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                    <input
                      type="text"
                      value={recipientName}
                      onChange={(e) => setRecipientName(e.target.value)}
                      placeholder="Recipient Full Name"
                      className="rounded-xl bg-black/70 border border-white/15 px-3 py-2 text-xs text-white outline-none"
                    />
                    <input
                      type="tel"
                      value={recipientPhone}
                      onChange={(e) => setRecipientPhone(e.target.value)}
                      placeholder="Recipient WhatsApp / Phone"
                      className="rounded-xl bg-black/70 border border-white/15 px-3 py-2 text-xs text-white outline-none"
                    />
                    <input
                      type="text"
                      value={giftNote}
                      onChange={(e) => setGiftNote(e.target.value)}
                      placeholder="Personal gift note (optional)"
                      className="sm:col-span-2 rounded-xl bg-black/70 border border-white/15 px-3 py-2 text-xs text-white outline-none"
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              {/* Promo Code */}
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Tag className="w-4 h-4 text-[#E8BD54] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={promoInput}
                    onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                    placeholder="Promo code (e.g. HORPAL10)"
                    className="w-full rounded-xl bg-black/70 border border-white/15 pl-9 pr-3 py-2.5 text-sm text-white uppercase outline-none focus:border-[#E8BD54]"
                  />
                </div>
                <button
                  type="button"
                  disabled={validatingPromo}
                  onClick={() => void handleApplyPromo()}
                  className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold text-white cursor-pointer"
                >
                  {validatingPromo ? '...' : 'Apply'}
                </button>
              </div>

              {/* Order Summary */}
              <div className="rounded-2xl border border-white/10 bg-black/50 p-4 space-y-2 text-sm">
                <div className="flex justify-between text-zinc-300">
                  <span>{isBundle ? bundle.title : `${service.title} (${tier.toUpperCase()})`}</span>
                  <span className="font-bold text-white">{formatFromGhs(baseGhs)}</span>
                </div>
                {addonsGhs > 0 && (
                  <div className="flex justify-between text-zinc-400 text-xs">
                    <span>Selected Add-Ons ({selectedAddonIds.length})</span>
                    <span>+{formatFromGhs(addonsGhs)}</span>
                  </div>
                )}
                {promoApplied && (
                  <div className="flex justify-between text-emerald-300 text-xs font-bold">
                    <span>Promo ({promoApplied.code} • -{promoApplied.percent}%)</span>
                    <span>-{formatFromGhs(discountGhs)}</span>
                  </div>
                )}
                <div className="pt-2 border-t border-white/10 flex justify-between items-baseline">
                  <span className="font-black text-white">Total Due</span>
                  <div className="text-right">
                    <div className="text-2xl font-black text-[#F6E3A1]">
                      {formatFromGhs(totalGhs)}
                    </div>
                    <div className="text-[11px] text-zinc-400">
                      {isForeign
                        ? formatSettlementCaption(totalGhs)
                        : `Paid as ${formatGhs(totalGhs)} via Paystack (MoMo, Cards & Apple Pay)`}
                    </div>
                  </div>
                </div>
              </div>

              {/* Guarantee Seal */}
              <div className="rounded-2xl border border-emerald-500/35 bg-emerald-950/20 p-3.5 flex items-start gap-2.5 text-xs text-emerald-200">
                <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <strong>HorPal Ironclad Escrow Shield:</strong> Protected with 4-digit Safe-Handshake Arrival &amp; Completion PINs + Free Instant Re-Match Guarantee.
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer Controls */}
        <div className="px-5 py-4 border-t border-white/10 bg-[#0E0E18] flex items-center justify-between gap-3">
          {step > 1 ? (
            <button
              type="button"
              onClick={() => setStep((s) => (s - 1) as 1 | 2 | 3)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-white cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back
            </button>
          ) : (
            <div className="text-xs font-bold text-zinc-400">
              Est. Total: <strong className="text-[#F6E3A1]">{formatFromGhs(totalGhs)}</strong>
            </div>
          )}

          {step < 3 ? (
            <button
              type="button"
              onClick={() => setStep((s) => (s + 1) as 1 | 2 | 3)}
              className="inline-flex items-center gap-1.5 px-6 py-2.5 rounded-xl bg-gradient-to-r from-[#F6E3A1] via-[#E8BD54] to-[#A8741A] text-black font-black text-xs cursor-pointer"
            >
              Continue <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              disabled={checkingOut}
              onClick={() => void handlePaystackCheckout()}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-gradient-to-r from-[#F6E3A1] via-[#E8BD54] to-[#A8741A] text-black font-black text-sm shadow-[0_0_24px_rgba(232,189,84,0.4)] cursor-pointer disabled:opacity-50"
            >
              {checkingOut ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> Launching Secure Pay...
                </>
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4" /> Pay {formatFromGhs(totalGhs)} Securely
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
