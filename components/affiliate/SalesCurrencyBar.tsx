'use client';

import React from 'react';
import { Globe } from 'lucide-react';
import { useCurrency } from '@/components/CurrencyProvider';

export const SALES_CURRENCIES = [
  { code: 'USD', flag: '🇺🇸', symbol: '$', label: 'USD $' },
  { code: 'GHS', flag: '🇬🇭', symbol: 'GH₵', label: 'GHS GH₵' },
  { code: 'NGN', flag: '🇳🇬', symbol: '₦', label: 'NGN ₦' },
  { code: 'GBP', flag: '🇬🇧', symbol: '£', label: 'GBP £' },
  { code: 'EUR', flag: '🇪🇺', symbol: '€', label: 'EUR €' },
  { code: 'KES', flag: '🇰🇪', symbol: 'KSh', label: 'KES KSh' },
  { code: 'ZAR', flag: '🇿🇦', symbol: 'R', label: 'ZAR R' },
  { code: 'CAD', flag: '🇨🇦', symbol: 'CA$', label: 'CAD CA$' },
] as const;

export function SalesCurrencyBar({
  onCurrencyChange,
  subtitle = 'Prices auto-convert live worldwide',
}: {
  onCurrencyChange?: (code: string) => void;
  subtitle?: string;
}) {
  const { currency, setCurrency } = useCurrency();

  const handleChange = (next: string) => {
    setCurrency(next);
    onCurrencyChange?.(next);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('currency', next);
      window.history.replaceState({}, '', url.toString());
    } catch {}
  };

  return (
    <div className="sticky top-0 z-40 w-full border-b border-amber-400/40 bg-[#07080D]/95 backdrop-blur-xl shadow-[0_6px_28px_rgba(0,0,0,0.55)]">
      <div className="max-w-5xl mx-auto px-3 sm:px-5 py-2.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <Globe className="w-4 h-4 text-amber-400 shrink-0" />
          <span className="text-xs font-black text-amber-200 truncate">
            Currency Converter
          </span>
          <span className="hidden sm:inline text-[11px] text-zinc-400 truncate">
            • {subtitle}
          </span>
        </div>

        <label className="flex items-center gap-2 shrink-0">
          <span className="text-[11px] font-bold text-zinc-300 hidden xs:inline">🌍 View in:</span>
          <select
            aria-label="Select display currency"
            value={SALES_CURRENCIES.some((c) => c.code === currency) ? currency : 'USD'}
            onChange={(e) => handleChange(e.target.value)}
            className="rounded-full border border-amber-400/60 bg-black px-3 py-1.5 text-xs font-black text-amber-200 outline-none cursor-pointer focus:border-amber-300"
          >
            {SALES_CURRENCIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.flag} {c.label}
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}

export function CompactCurrencyPill({
  onCurrencyChange,
}: {
  onCurrencyChange?: (code: string) => void;
}) {
  const { currency, setCurrency } = useCurrency();

  const handleChange = (next: string) => {
    setCurrency(next);
    onCurrencyChange?.(next);
  };

  return (
    <select
      aria-label="Switch price currency"
      value={SALES_CURRENCIES.some((c) => c.code === currency) ? currency : 'USD'}
      onChange={(e) => handleChange(e.target.value)}
      className="h-full min-h-[44px] rounded-xl border border-amber-400/50 bg-[#0E1018] px-2.5 text-xs font-black text-amber-200 outline-none cursor-pointer shrink-0"
    >
      {SALES_CURRENCIES.map((c) => (
        <option key={c.code} value={c.code}>
          {c.flag} {c.code} {c.symbol}
        </option>
      ))}
    </select>
  );
}
