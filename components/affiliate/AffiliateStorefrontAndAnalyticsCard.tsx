'use client';

import React, { useEffect, useState } from 'react';
import { Store, Copy, ExternalLink, MousePointerClick, ShoppingCart, CheckCircle2, TrendingUp } from 'lucide-react';
import toast from 'react-hot-toast';
import { authFetch } from '@/utils/authFetch';

export function AffiliateStorefrontAndAnalyticsCard({
  affiliateCode,
  username,
  currency = 'USD',
}: {
  affiliateCode?: string | null;
  username?: string | null;
  currency?: string;
}) {
  const [data, setData] = useState<any>(null);

  useEffect(() => {
    let active = true;
    authFetch('/api/affiliate/analytics')
      .then((r) => r.json())
      .then((json) => {
        if (active && json?.success) setData(json);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const rawHandle = String(
    data?.storefrontHandle || username || affiliateCode || 'partner'
  )
    .trim()
    .replace(/^@+/, '');
  const storefrontUrl = `https://www.horpal.com/shop/@${rawHandle}?currency=${encodeURIComponent(currency || 'USD')}`;

  return (
    <div className="rounded-3xl border border-emerald-500/35 bg-gradient-to-br from-[#071512] via-[#0B0C12] to-[#110F08] p-5 sm:p-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-400/50 flex items-center justify-center shrink-0">
            <Store className="w-5 h-5 text-emerald-300" />
          </div>
          <div>
            <h3 className="text-base font-black text-white">
              🛍️ Your Personal Affiliate Storefront
            </h3>
            <p className="text-xs text-zinc-400">
              One link showcasing ALL products pre-tagged with your referral code &amp; selected currency
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              navigator.clipboard.writeText(storefrontUrl);
              toast.success('Personal Storefront link copied!');
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#F6E3A1] to-[#D4A644] px-3.5 py-2 text-xs font-black text-black cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" /> Copy Storefront Link
          </button>
          <a
            href={storefrontUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 px-3.5 py-2 text-xs font-bold text-white"
          >
            <ExternalLink className="w-3.5 h-3.5" /> Open Shop
          </a>
        </div>
      </div>

      <div className="rounded-xl border border-white/10 bg-black/50 px-3.5 py-2 font-mono text-xs text-amber-200 truncate">
        {storefrontUrl}
      </div>

      {/* Live Click-to-Sale Conversion Analytics */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5">
        <div className="rounded-xl border border-white/10 bg-black/40 p-3">
          <p className="text-[10px] font-bold uppercase text-zinc-400 flex items-center gap-1">
            <MousePointerClick className="w-3 h-3 text-cyan-400" /> Total Clicks
          </p>
          <p className="mt-1 text-lg font-black text-white tabular-nums">
            {data?.totalClicks ?? 0}
          </p>
        </div>
        <div className="rounded-xl border border-white/10 bg-black/40 p-3">
          <p className="text-[10px] font-bold uppercase text-zinc-400 flex items-center gap-1">
            <ShoppingCart className="w-3 h-3 text-amber-400" /> Checkout Starts
          </p>
          <p className="mt-1 text-lg font-black text-white tabular-nums">
            {data?.checkoutStarts ?? 0}
          </p>
        </div>
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3">
          <p className="text-[10px] font-bold uppercase text-emerald-300 flex items-center gap-1">
            <CheckCircle2 className="w-3 h-3" /> Verified Sales
          </p>
          <p className="mt-1 text-lg font-black text-white tabular-nums">
            {data?.verifiedSales ?? 0}
          </p>
        </div>
        <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-3">
          <p className="text-[10px] font-bold uppercase text-amber-300 flex items-center gap-1">
            <TrendingUp className="w-3 h-3" /> Conversion Rate
          </p>
          <p className="mt-1 text-lg font-black text-white tabular-nums">
            {data?.conversionRatePct ?? 0}%
          </p>
        </div>
        <div className="col-span-2 lg:col-span-1 rounded-xl border border-white/10 bg-black/40 p-3 min-w-0">
          <p className="text-[10px] font-bold uppercase text-zinc-400">Top Product</p>
          <p className="mt-1 text-xs font-black text-amber-200 truncate">
            {data?.topProduct?.title || '—'}
          </p>
        </div>
      </div>
    </div>
  );
}
