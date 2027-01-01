'use client';

import React, { createContext, useContext, useEffect, useState, useCallback, useMemo } from 'react';
import {
  DEFAULT_DISPLAY_CURRENCY,
  DISPLAY_CURRENCY_STORAGE_KEY,
  FALLBACK_RATES_FROM_GHS,
  FX_CACHE_KEY,
  FX_TTL_MS,
  LEGACY_CURRENCY_STORAGE_KEYS,
  convertFromGhs,
  convertFromUsd,
  formatCurrency,
  formatGhsAmount,
  formatGhsSettlementCaption,
  formatPriceFromGhs,
  formatPriceFromUsd,
} from '@/lib/currency/globalFx';

export interface CurrencyContextValue {
  currency: string;
  setCurrency: (code: string) => void;
  setTransientCurrency: (code: string) => void;
  rates: Record<string, number>;
  ratesSource: 'live' | 'fallback';
  isLoadingRates: boolean;
  isForeign: boolean;
  convert: (amountGhs: number, code?: string) => number;
  convertFromUsd: (amountUsd: number, code?: string) => number;
  format: (amount: number, code?: string, opts?: { decimals?: number; includeCode?: boolean }) => string;
  formatFromGhs: (
    amountGhs: number,
    opts?: { decimals?: number; includeCode?: boolean; code?: string }
  ) => string;
  formatFromUsd: (
    amountUsd: number,
    opts?: { decimals?: number; includeCode?: boolean; code?: string; roundWhole?: boolean }
  ) => string;
  formatGhs: (amountGhs: number) => string;
  formatSettlementCaption: (amountGhs: number) => string;
}

const CurrencyContext = createContext<CurrencyContextValue>({
  currency: DEFAULT_DISPLAY_CURRENCY,
  setCurrency: () => {},
  setTransientCurrency: () => {},
  rates: FALLBACK_RATES_FROM_GHS,
  ratesSource: 'fallback',
  isLoadingRates: false,
  isForeign: true,
  convert: (ghs) => convertFromGhs(ghs, DEFAULT_DISPLAY_CURRENCY, FALLBACK_RATES_FROM_GHS),
  convertFromUsd: (usd) => convertFromUsd(usd, DEFAULT_DISPLAY_CURRENCY, FALLBACK_RATES_FROM_GHS),
  format: (amt, code, opts) => formatCurrency(amt, code || DEFAULT_DISPLAY_CURRENCY, opts),
  formatFromGhs: (ghs, opts) =>
    formatPriceFromGhs(ghs, opts?.code || DEFAULT_DISPLAY_CURRENCY, FALLBACK_RATES_FROM_GHS, opts),
  formatFromUsd: (usd, opts) =>
    formatPriceFromUsd(usd, opts?.code || DEFAULT_DISPLAY_CURRENCY, FALLBACK_RATES_FROM_GHS, opts),
  formatGhs: formatGhsAmount,
  formatSettlementCaption: formatGhsSettlementCaption,
});

export function CurrencyProvider({
  children,
  initialRates,
}: {
  children: React.ReactNode;
  initialRates?: Record<string, number>;
}) {
  // Strictly default to USD ($) on first visit globally
  const [currency, setCurrencyState] = useState<string>(DEFAULT_DISPLAY_CURRENCY);
  const [rates, setRates] = useState<Record<string, number>>(
    initialRates ? { ...FALLBACK_RATES_FROM_GHS, ...initialRates } : { ...FALLBACK_RATES_FROM_GHS }
  );
  const [ratesSource, setRatesSource] = useState<'live' | 'fallback'>(
    initialRates ? 'live' : 'fallback'
  );
  const [isLoadingRates, setIsLoadingRates] = useState(false);

  // Restore manual-only currency preference:
  // 1. Purge legacy auto-saved keys (e.g. horpal_display_currency) so returning devices reset cleanly to USD
  // 2. Explicit URL ?currency=XXX (in-memory only — NEVER writes localStorage)
  // 3. Explicit manual user selection in horpal_manual_currency_v3
  // 4. Default strictly to USD
  useEffect(() => {
    try {
      for (const k of LEGACY_CURRENCY_STORAGE_KEYS) {
        window.localStorage.removeItem(k);
      }
    } catch {}
    try {
      const urlParam = new URLSearchParams(window.location.search).get('currency');
      if (urlParam && /^[A-Z]{3}$/i.test(urlParam.trim())) {
        const clean = urlParam.trim().toUpperCase();
        setCurrencyState(clean);
        return;
      }
      const saved = window.localStorage.getItem(DISPLAY_CURRENCY_STORAGE_KEY);
      if (saved && /^[A-Z]{3}$/i.test(saved.trim())) {
        setCurrencyState(saved.trim().toUpperCase());
      }
    } catch {}
  }, []);

  // Load live cached FX rates from /api/fx/rates
  useEffect(() => {
    let active = true;

    const loadRates = async () => {
      try {
        const cachedRaw = window.localStorage.getItem(FX_CACHE_KEY);
        if (cachedRaw) {
          const parsed = JSON.parse(cachedRaw);
          if (
            parsed &&
            typeof parsed.timestamp === 'number' &&
            Date.now() - parsed.timestamp < FX_TTL_MS &&
            parsed.rates &&
            typeof parsed.rates.USD === 'number'
          ) {
            if (active) {
              setRates({ ...FALLBACK_RATES_FROM_GHS, ...parsed.rates, GHS: 1 });
              setRatesSource(parsed.source === 'live' ? 'live' : 'fallback');
            }
            return;
          }
        }
      } catch {}

      if (active) setIsLoadingRates(true);
      try {
        const res = await fetch('/api/fx/rates', { cache: 'default' });
        if (res.ok) {
          const json = await res.json();
          if (json?.rates && typeof json.rates.USD === 'number' && json.rates.USD > 0) {
            const merged = { ...FALLBACK_RATES_FROM_GHS, ...json.rates, GHS: 1 };
            if (active) {
              setRates(merged);
              setRatesSource(json.source === 'live' ? 'live' : 'fallback');
            }
            try {
              window.localStorage.setItem(
                FX_CACHE_KEY,
                JSON.stringify({ timestamp: Date.now(), source: json.source, rates: merged })
              );
            } catch {}
          }
        }
      } catch {
        // Keep reliable fallback rates silently
      } finally {
        if (active) setIsLoadingRates(false);
      }
    };

    void loadRates();
    return () => {
      active = false;
    };
  }, []);

  const setTransientCurrency = useCallback((code: string) => {
    const clean = String(code || DEFAULT_DISPLAY_CURRENCY).trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(clean)) return;
    setCurrencyState(clean);
  }, []);

  const setCurrency = useCallback((code: string) => {
    const clean = String(code || DEFAULT_DISPLAY_CURRENCY).trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(clean)) return;
    setCurrencyState(clean);
    try {
      window.localStorage.setItem(DISPLAY_CURRENCY_STORAGE_KEY, clean);
    } catch {}
    try {
      window.dispatchEvent(new CustomEvent('horpal:currency-changed', { detail: { currency: clean } }));
    } catch {}
  }, []);

  const value = useMemo<CurrencyContextValue>(
    () => ({
      currency,
      setCurrency,
      setTransientCurrency,
      rates,
      ratesSource,
      isLoadingRates,
      isForeign: currency !== 'GHS',
      convert: (amountGhs: number, code?: string) =>
        convertFromGhs(amountGhs, code || currency, rates),
      convertFromUsd: (amountUsd: number, code?: string) =>
        convertFromUsd(amountUsd, code || currency, rates),
      format: (amount: number, code?: string, opts?: { decimals?: number; includeCode?: boolean }) =>
        formatCurrency(amount, code || currency, opts),
      formatFromGhs: (
        amountGhs: number,
        opts?: { decimals?: number; includeCode?: boolean; code?: string }
      ) => formatPriceFromGhs(amountGhs, opts?.code || currency, rates, opts),
      formatFromUsd: (
        amountUsd: number,
        opts?: { decimals?: number; includeCode?: boolean; code?: string; roundWhole?: boolean }
      ) => formatPriceFromUsd(amountUsd, opts?.code || currency, rates, opts),
      formatGhs: formatGhsAmount,
      formatSettlementCaption: (amountGhs: number) =>
        currency === 'GHS'
          ? formatGhsSettlementCaption(amountGhs)
          : 'Visa, Mastercard, Apple Pay & Mobile Money • Instant Activation',
    }),
    [currency, setCurrency, setTransientCurrency, rates, ratesSource, isLoadingRates]
  );

  return <CurrencyContext.Provider value={value}>{children}</CurrencyContext.Provider>;
}

export function useCurrency() {
  return useContext(CurrencyContext);
}
