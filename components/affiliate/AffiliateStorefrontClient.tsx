'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { BadgeCheck, ShoppingBag, ArrowRight } from 'lucide-react';
import { SalesCurrencyBar } from './SalesCurrencyBar';
import { useCurrency } from '@/components/CurrencyProvider';
import { formatPriceFromGhs } from '@/lib/currency/globalFx';
import type { AffiliateTierInfo } from '@/lib/affiliate/tiers';

export function AffiliateStorefrontClient({
  affiliate,
  products,
  tier,
  initialCurrency,
  initialRates,
}: {
  affiliate: any;
  products: any[];
  tier: AffiliateTierInfo;
  initialCurrency?: string | null;
  initialRates?: Record<string, number>;
}) {
  const { currency, setTransientCurrency, rates } = useCurrency();
  const effectiveRates = rates || initialRates || {};
  const affCode = String(affiliate.affiliate_code || affiliate.username || '').trim();
  const displayName = affiliate.full_name || affiliate.first_name || affiliate.username || 'HorPal Partner';

  useEffect(() => {
    if (initialCurrency && /^[A-Z]{3}$/i.test(initialCurrency.trim())) {
      setTransientCurrency(initialCurrency.trim().toUpperCase());
    }
  }, [initialCurrency, setTransientCurrency]);

  useEffect(() => {
    if (!affCode) return;
    fetch('/api/affiliate/track-click', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ affiliateCode: affCode, source: 'storefront' }),
    }).catch(() => {});
  }, [affCode]);

  const handleProductClick = (productId: string) => {
    fetch('/api/affiliate/track-click', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        productId,
        affiliateCode: affCode,
        source: 'storefront',
      }),
    }).catch(() => {});
  };

  return (
    <div className="min-h-screen bg-[#050507] text-white">
      <SalesCurrencyBar subtitle={`Curated by ${displayName}`} />

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-8">
        {/* Storefront Header */}
        <section className="rounded-3xl border border-amber-500/35 bg-gradient-to-br from-[#12100A] via-[#0B0C12] to-[#081210] p-6 sm:p-8 flex flex-col sm:flex-row items-center sm:items-start gap-5 text-center sm:text-left">
          <img
            src={
              affiliate.avatar_url ||
              `https://ui-avatars.com/api/?name=${encodeURIComponent(displayName)}&background=E8BD54&color=000`
            }
            alt={displayName}
            className="w-20 h-20 rounded-full object-cover border-2 border-amber-400 shadow-lg shrink-0"
          />
          <div className="space-y-2 flex-1 min-w-0">
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
              <h1 className="text-2xl sm:text-3xl font-black text-white">{displayName}</h1>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 border border-emerald-400/50 px-2.5 py-0.5 text-[11px] font-black text-emerald-300">
                <BadgeCheck className="w-3.5 h-3.5" /> Verified Partner
              </span>
              <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-black ${tier.colorClass}`}>
                {tier.badge}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-zinc-400">
              Official curated digital vault • @{affiliate.username || affCode} • Instant worldwide delivery
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs font-bold text-amber-200 bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 shrink-0">
            <ShoppingBag className="w-4 h-4 text-amber-400" />
            {products.length} Products
          </div>
        </section>

        {/* Product Grid */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {products.map((prod) => {
            const href = `/p/${encodeURIComponent(prod.id)}?ref=${encodeURIComponent(affCode)}&currency=${encodeURIComponent(currency || 'USD')}`;
            const priceLabel = formatPriceFromGhs(Number(prod.price_ghs || 0), currency || 'USD', effectiveRates, { includeCode: true });
            return (
              <Link
                key={prod.id}
                href={href}
                onClick={() => handleProductClick(String(prod.id))}
                className="group rounded-2xl border border-white/10 hover:border-amber-400/55 bg-[#0B0C12] overflow-hidden flex flex-col transition hover:-translate-y-0.5"
              >
                <div className="aspect-[16/10] bg-black/50 overflow-hidden">
                  {prod.cover_image_url ? (
                    <img
                      src={prod.cover_image_url}
                      alt={prod.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-amber-400 font-black text-xl">
                      {prod.title?.slice(0, 1)}
                    </div>
                  )}
                </div>
                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div className="space-y-1.5">
                    <span className="text-[10px] font-black uppercase tracking-wider text-amber-300">
                      {prod.category || 'Digital Mastery'}
                    </span>
                    <h2 className="text-base font-black text-white leading-snug line-clamp-2">
                      {prod.title}
                    </h2>
                    <p className="text-xs text-zinc-400 line-clamp-2">
                      {prod.subtitle || prod.description}
                    </p>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-white/10">
                    <span className="text-lg font-black text-amber-300 tabular-nums">
                      {priceLabel}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-400 px-3 py-1.5 text-[11px] font-black text-black">
                      View <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </div>
              </Link>
            );
          })}
        </section>
      </main>
    </div>
  );
}
