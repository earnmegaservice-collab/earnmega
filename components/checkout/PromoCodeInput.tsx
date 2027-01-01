'use client';

import React, { useState } from 'react';
import { Tag, CheckCircle2, X, Loader2 } from 'lucide-react';
import { useCurrency } from '@/components/CurrencyProvider';

export interface AppliedPromoInfo {
  code: string;
  discountGhs: number;
  finalGhs: number;
  discountType: 'percent' | 'flat';
  discountValue: number;
}

interface PromoCodeInputProps {
  scope: 'all' | 'pillar1' | 'pillar2' | 'pillar3' | 'pillar4';
  subtotalGhs: number;
  onApply: (promo: AppliedPromoInfo | null) => void;
  formatGhsAmount?: (amountGhs: number) => string;
  defaultOpen?: boolean;
  className?: string;
}

export function PromoCodeInput({
  scope,
  subtotalGhs,
  onApply,
  formatGhsAmount,
  defaultOpen = false,
  className = '',
}: PromoCodeInputProps) {
  const { formatFromGhs } = useCurrency();
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [applied, setApplied] = useState<AppliedPromoInfo | null>(null);

  const fmt = (val: number) =>
    formatGhsAmount ? formatGhsAmount(val) : formatFromGhs(Number(val || 0));

  const handleApply = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const clean = code.trim().toUpperCase();
    if (!clean) {
      setError('Enter a promo code');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/promo/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: clean, scope, subtotalGhs }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.valid) {
        setApplied(null);
        onApply(null);
        setError(data?.error || 'Invalid or expired promo code.');
        return;
      }
      const next: AppliedPromoInfo = {
        code: String(data.code || clean).toUpperCase(),
        discountGhs: Number(data.discountGhs ?? 0),
        finalGhs: Number(data.finalGhs ?? subtotalGhs),
        discountType: data.discountType === 'flat' ? 'flat' : 'percent',
        discountValue: Number(data.discountValue ?? 0),
      };
      setApplied(next);
      onApply(next);
    } catch {
      setError('Could not validate promo code right now.');
    } finally {
      setLoading(false);
    }
  };

  const handleClear = () => {
    setApplied(null);
    setCode('');
    setError(null);
    onApply(null);
  };

  if (applied) {
    const label =
      applied.discountType === 'flat'
        ? `-${fmt(applied.discountGhs)}`
        : `-${applied.discountValue}% (-${fmt(applied.discountGhs)})`;
    return (
      <div
        className={`flex items-center justify-between gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200 ${className}`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span className="font-bold truncate">
            {applied.code} <span className="font-semibold text-emerald-300">• {label}</span>
          </span>
        </div>
        <button
          type="button"
          onClick={handleClear}
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold text-emerald-200 hover:bg-emerald-500/20 transition cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" /> Remove
        </button>
      </div>
    );
  }

  if (!isOpen) {
    return (
      <div className={className}>
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300 hover:text-amber-200 transition cursor-pointer"
        >
          <Tag className="w-3.5 h-3.5" />
          Have a promo code?
        </button>
      </div>
    );
  }

  return (
    <div className={`space-y-1.5 ${className}`}>
      <div className="flex items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <Tag className="w-3.5 h-3.5 text-amber-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={code}
            onChange={(e) => {
              setCode(e.target.value.toUpperCase());
              if (error) setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleApply();
              }
            }}
            placeholder="Enter promo code (e.g. HORPAL20)"
            className="w-full rounded-xl bg-black/50 border border-amber-500/35 focus:border-amber-400 pl-8 pr-3 py-2 text-xs font-bold tracking-wide text-white placeholder:text-zinc-500 outline-none uppercase"
          />
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void handleApply()}
          className="shrink-0 rounded-xl bg-gradient-to-r from-[#F6E3A1] to-[#D4A644] px-3.5 py-2 text-xs font-black text-black hover:brightness-105 disabled:opacity-60 transition cursor-pointer inline-flex items-center gap-1"
        >
          {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Apply'}
        </button>
      </div>
      {error && <p className="text-[11px] font-semibold text-rose-400">{error}</p>}
    </div>
  );
}
