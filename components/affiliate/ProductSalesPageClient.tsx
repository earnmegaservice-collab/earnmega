'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { ShieldCheck, CheckCircle2, ArrowRight, Sparkles, Lock, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { SalesCurrencyBar, CompactCurrencyPill } from './SalesCurrencyBar';
import { useCurrency } from '@/components/CurrencyProvider';
import { PromoCodeInput, type AppliedPromoInfo } from '@/components/checkout/PromoCodeInput';
import { formatPriceFromGhs } from '@/lib/currency/globalFx';

interface ProductSalesPageClientProps {
  product: any;
  initialRef?: string | null;
  initialCurrency?: string | null;
  initialRates?: Record<string, number>;
}

export function ProductSalesPageClient({
  product,
  initialRef,
  initialCurrency,
  initialRates,
}: ProductSalesPageClientProps) {
  const { currency, setTransientCurrency, rates } = useCurrency();
  const [buyerEmail, setBuyerEmail] = useState('');
  const [buyerName, setBuyerName] = useState('');
  const [buyerPhone, setBuyerPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const [appliedPromo, setAppliedPromo] = useState<AppliedPromoInfo | null>(null);

  const effectiveRates = rates || initialRates || {};
  const baseGhs = Number(product.price_ghs || 0);
  const anchorGhs = baseGhs * 2;
  const finalGhs = appliedPromo ? Math.max(1, appliedPromo.finalGhs) : baseGhs;

  const fmt = (ghs: number) =>
    formatPriceFromGhs(ghs, currency || 'USD', effectiveRates, { includeCode: true });

  // Apply ?currency= from link on mount (in-memory only, never persists to localStorage)
  useEffect(() => {
    if (initialCurrency && /^[A-Z]{3}$/i.test(initialCurrency.trim())) {
      setTransientCurrency(initialCurrency.trim().toUpperCase());
    }
  }, [initialCurrency, setTransientCurrency]);

  // Track real click once on mount if referral code exists
  useEffect(() => {
    if (!initialRef || !product?.id) return;
    fetch('/api/affiliate/track-click', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        productId: product.id,
        affiliateCode: initialRef,
        source: 'link',
      }),
    }).catch(() => {});
  }, [initialRef, product?.id]);

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = buyerEmail.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      toast.error('Please enter your valid email address for instant delivery.');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/paystack/initialize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          order_type: 'product',
          product_id: product.id,
          email: cleanEmail,
          buyer_name: buyerName.trim() || undefined,
          buyer_phone: buyerPhone.trim() || undefined,
          affiliate_ref: initialRef || undefined,
          promo_code: appliedPromo?.code || undefined,
          callback_url: `${window.location.origin}/affiliate?prod=${encodeURIComponent(product.id)}${initialRef ? `&ref=${encodeURIComponent(initialRef)}` : ''}`,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.authorization_url) {
        toast.error(json?.error || 'Could not start secure checkout.');
        return;
      }
      window.location.href = json.authorization_url;
    } catch {
      toast.error('Network error while starting checkout.');
    } finally {
      setLoading(false);
    }
  };

  const features: string[] = Array.isArray(product.features) && product.features.length > 0
    ? product.features
    : [
        'Complete step-by-step digital blueprint & resources',
        'Instant lifetime vault delivery upon verified payment',
        'Includes official Partner Resale License',
      ];

  return (
    <div className="min-h-screen bg-[#050507] text-white">
      <SalesCurrencyBar subtitle="Instant global pricing & fast checkout" />

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-10">
        <div className="flex items-center justify-between text-xs text-zinc-400">
          <Link href="/affiliate" className="hover:text-amber-300 font-semibold transition">
            ← Back to Catalog
          </Link>
          <span className="rounded-full bg-emerald-500/15 border border-emerald-500/35 px-3 py-1 font-bold text-emerald-300">
            Instant Digital Access
          </span>
        </div>

        <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left: Product Showcase */}
          <div className="lg:col-span-7 space-y-6">
            {product.cover_image_url && (
              <div className="overflow-hidden rounded-3xl border border-amber-500/25 bg-[#0B0C12] aspect-[16/10]">
                <img
                  src={product.cover_image_url}
                  alt={product.title}
                  className="w-full h-full object-cover"
                />
              </div>
            )}

            <div className="space-y-3">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 border border-amber-400/40 px-3 py-1 text-[11px] font-black uppercase tracking-wider text-amber-300">
                <Sparkles className="w-3.5 h-3.5" />
                {product.category || 'Digital Mastery'}
              </div>
              <h1 className="text-3xl sm:text-4xl font-black tracking-tight text-white leading-tight">
                {product.title}
              </h1>
              {product.subtitle && (
                <p className="text-base text-amber-200/90 font-semibold">{product.subtitle}</p>
              )}
              <p className="text-sm sm:text-base text-zinc-300 leading-relaxed">
                {product.description}
              </p>
            </div>

            <div className="rounded-2xl border border-white/10 bg-[#0B0C12] p-5 space-y-3">
              <h2 className="text-sm font-black uppercase tracking-wider text-amber-300">
                What&apos;s Included Inside
              </h2>
              <ul className="space-y-2.5">
                {features.map((f, idx) => (
                  <li key={idx} className="flex items-start gap-2.5 text-sm text-zinc-200">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Guarantee Box */}
            <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/[0.07] p-5 flex items-start gap-3">
              <ShieldCheck className="w-6 h-6 text-emerald-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h3 className="text-sm font-black text-emerald-200">
                  Verified Instant Delivery Guarantee — Value {fmt(baseGhs)}
                </h3>
                <p className="text-xs text-emerald-100/80 leading-relaxed">
                  Complete your one-time purchase of <strong>{fmt(finalGhs)}</strong> and receive instant lifetime access to your digital vault straight to your email.
                </p>
              </div>
            </div>
          </div>

          {/* Right: Sticky Checkout Card */}
          <div className="lg:col-span-5 lg:sticky lg:top-20">
            <form
              onSubmit={handleCheckout}
              className="rounded-3xl border border-amber-400/50 bg-[#0B0C12] p-6 space-y-4 shadow-[0_20px_60px_rgba(0,0,0,0.65)]"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-zinc-500 line-through">
                    {fmt(anchorGhs)}
                  </span>
                  <span className="rounded-full bg-rose-500/20 border border-rose-400/40 px-2 py-0.5 text-[10px] font-black text-rose-300">
                    SAVE 50%
                  </span>
                </div>
                <div className="text-3xl sm:text-4xl font-black text-amber-300 tabular-nums">
                  {fmt(finalGhs)}
                </div>
                <p className="text-[11px] text-zinc-400">
                  One-time payment • Lifetime access • Instant delivery
                </p>
              </div>

              <div className="space-y-3">
                <input
                  type="text"
                  value={buyerName}
                  onChange={(e) => setBuyerName(e.target.value)}
                  placeholder="Your Full Name"
                  className="w-full rounded-xl bg-black/60 border border-white/15 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 outline-none focus:border-amber-400"
                />
                <input
                  type="email"
                  required
                  value={buyerEmail}
                  onChange={(e) => setBuyerEmail(e.target.value)}
                  placeholder="Your Email Address (for delivery) *"
                  className="w-full rounded-xl bg-black/60 border border-white/15 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 outline-none focus:border-amber-400"
                />
                <input
                  type="tel"
                  value={buyerPhone}
                  onChange={(e) => setBuyerPhone(e.target.value)}
                  placeholder="Phone / WhatsApp (optional)"
                  className="w-full rounded-xl bg-black/60 border border-white/15 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 outline-none focus:border-amber-400"
                />
              </div>

              <PromoCodeInput
                scope="pillar2"
                subtotalGhs={baseGhs}
                onApply={setAppliedPromo}
                formatGhsAmount={(g) => fmt(g)}
              />

              {/* Main Buy Now + Compact Currency Pill side-by-side */}
              <div className="flex items-stretch gap-2">
                <button
                  type="submit"
                  disabled={loading}
                  className="flex-1 min-h-[52px] rounded-2xl bg-gradient-to-r from-[#F6E3A1] via-[#E8BD54] to-[#C8962E] px-4 py-3 text-sm font-black text-black hover:brightness-105 disabled:opacity-60 transition cursor-pointer flex items-center justify-center gap-2 shadow-[0_12px_32px_rgba(232,189,84,0.3)]"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" /> Opening Checkout…
                    </>
                  ) : (
                    <>
                      BUY NOW — {fmt(finalGhs)} <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
                <CompactCurrencyPill />
              </div>

              <div className="flex items-center justify-center gap-1.5 text-[11px] text-zinc-400 pt-1">
                <Lock className="w-3.5 h-3.5 text-emerald-400" />
                <span>256-bit Encrypted Checkout • Cards &amp; Mobile Money</span>
              </div>
            </form>
          </div>
        </section>
      </main>
    </div>
  );
}
