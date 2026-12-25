'use client';

import React, { useState, useRef, useEffect } from 'react';
import { ChevronDown, Globe, Check } from 'lucide-react';
import { HEADER_CURRENCIES } from '@/lib/currency/globalFx';
import { useCurrency } from './CurrencyProvider';
import { getCurrencyMeta } from '@/utils/worldCurrencies';
import WorldwideCurrencyPicker from './auth/WorldwideCurrencyPicker';

interface GlobalCurrencySwitcherProps {
  compact?: boolean;
  className?: string;
}

export function GlobalCurrencySwitcher({ compact = false, className = '' }: GlobalCurrencySwitcherProps) {
  const { currency, setCurrency, rates } = useCurrency();
  const [open, setOpen] = useState(false);
  const [showFullPicker, setShowFullPicker] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  const activeHeader = HEADER_CURRENCIES.find((c) => c.code === currency);
  const fallbackMeta = !activeHeader ? getCurrencyMeta(currency) : null;
  const displayFlag = activeHeader?.flag ?? fallbackMeta?.flag ?? '🌍';
  const displayCode = currency || 'USD';

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onEsc);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className={`relative inline-block ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={`Select display currency (current: ${displayCode})`}
        aria-expanded={open}
        className={`inline-flex items-center gap-1.5 rounded-full border border-[#E8BD54]/35 bg-[#0C0C12]/90 hover:bg-[#161622] hover:border-[#E8BD54]/70 text-white font-bold transition shadow-[0_0_16px_rgba(232,189,84,0.12)] cursor-pointer ${
          compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3 py-1.5 text-xs'
        }`}
      >
        <span className="text-sm leading-none">{displayFlag}</span>
        <span className="tracking-wide text-[#F6E3A1]">{displayCode}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-[#E8BD54] transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 mt-2 w-60 rounded-2xl border border-[#E8BD54]/35 bg-[#0A0A10]/95 backdrop-blur-2xl shadow-[0_20px_60px_rgba(0,0,0,0.85)] overflow-hidden z-[90]"
        >
          <div className="px-3 py-2 border-b border-white/10 flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-widest text-[#E8BD54]">
              Display Currency
            </span>
            <span className="text-[10px] text-zinc-400">Live FX</span>
          </div>

          <div className="max-h-72 overflow-y-auto p-1.5 space-y-0.5">
            {HEADER_CURRENCIES.map((c) => {
              const isActive = c.code === displayCode;
              return (
                <button
                  key={c.code}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setCurrency(c.code);
                    setOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs transition cursor-pointer ${
                    isActive
                      ? 'bg-[#E8BD54]/20 text-[#F6E3A1] border border-[#E8BD54]/40 font-black'
                      : 'text-zinc-200 hover:bg-white/5 border border-transparent font-medium'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span className="text-base leading-none">{c.flag}</span>
                    <span className="font-bold text-white">{c.code}</span>
                    <span className="text-[11px] text-zinc-400 truncate">{c.name}</span>
                  </span>
                  {isActive && <Check className="w-3.5 h-3.5 text-[#E8BD54] shrink-0" />}
                </button>
              );
            })}
          </div>

          <div className="p-1.5 border-t border-white/10">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setShowFullPicker(true);
              }}
              className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-[11px] font-bold text-[#E8BD54] transition cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5" />
              More World Currencies (160+)
            </button>
          </div>
        </div>
      )}

      <WorldwideCurrencyPicker
        isOpen={showFullPicker}
        onClose={() => setShowFullPicker(false)}
        selectedCode={displayCode}
        onSelect={(code) => setCurrency(code)}
        liveRates={rates}
      />
    </div>
  );
}
