// Global USD-first FX engine with live rate caching (6 hours) and rock-solid fallbacks.
// Safe to import in both Server Components / Route Handlers and Client Components.

export interface HeaderCurrencyMeta {
  code: string;
  flag: string;
  symbol: string;
  name: string;
  decimals: number;
}

export const DEFAULT_DISPLAY_CURRENCY = 'USD' as const;
export const DISPLAY_CURRENCY_STORAGE_KEY = 'horpal_manual_currency_v3';
export const LEGACY_CURRENCY_STORAGE_KEYS = [
  'horpal_display_currency',
  'horpal_currency',
  'currency',
  'horpal_manual_currency_v1',
  'horpal_manual_currency_v2',
] as const;
export const FX_CACHE_KEY = 'horpal_global_fx_rates_v2';
export const FX_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours

export const HEADER_CURRENCIES: HeaderCurrencyMeta[] = [
  { code: 'USD', flag: '🇺🇸', symbol: '$', name: 'US Dollar', decimals: 2 },
  { code: 'GHS', flag: '🇬🇭', symbol: 'GH₵', name: 'Ghanaian Cedi', decimals: 2 },
  { code: 'GBP', flag: '🇬🇧', symbol: '£', name: 'British Pound', decimals: 2 },
  { code: 'EUR', flag: '🇪🇺', symbol: '€', name: 'Euro', decimals: 2 },
  { code: 'NGN', flag: '🇳🇬', symbol: '₦', name: 'Nigerian Naira', decimals: 0 },
  { code: 'CAD', flag: '🇨🇦', symbol: 'CA$', name: 'Canadian Dollar', decimals: 2 },
  { code: 'ZAR', flag: '🇿🇦', symbol: 'R', name: 'South African Rand', decimals: 2 },
  { code: 'KES', flag: '🇰🇪', symbol: 'KSh', name: 'Kenyan Shilling', decimals: 0 },
  { code: 'AUD', flag: '🇦🇺', symbol: 'A$', name: 'Australian Dollar', decimals: 2 },
  { code: 'AED', flag: '🇦🇪', symbol: 'AED ', name: 'UAE Dirham', decimals: 2 },
];

/**
 * Validated fallback rates anchored to 1 GHS.
 */
export const FALLBACK_RATES_FROM_GHS: Record<string, number> = {
  GHS: 1,
  USD: 1 / 12.0243,
  GBP: 1 / 15.25,
  EUR: 1 / 13.05,
  NGN: 132,
  CAD: 1 / 8.75,
  ZAR: 1.52,
  KES: 10.75,
  AUD: 1 / 7.85,
  AED: 1 / 3.27,
  XOF: 50.25,
  XAF: 50.25,
  INR: 7.05,
  SAR: 0.312,
  JPY: 12.6,
  CHF: 0.073,
  BRL: 0.48,
  MXN: 1.65,
  JMD: 13.1,
  SGD: 0.111,
  PHP: 4.8,
};

const HEADER_META_MAP = new Map<string, HeaderCurrencyMeta>(
  HEADER_CURRENCIES.map((c) => [c.code, c])
);

const SYMBOL_MAP: Record<string, { symbol: string; decimals: number }> = {
  GHS: { symbol: 'GH₵', decimals: 2 },
  USD: { symbol: '$', decimals: 2 },
  GBP: { symbol: '£', decimals: 2 },
  EUR: { symbol: '€', decimals: 2 },
  NGN: { symbol: '₦', decimals: 0 },
  CAD: { symbol: 'CA$', decimals: 2 },
  ZAR: { symbol: 'R', decimals: 2 },
  KES: { symbol: 'KSh', decimals: 0 },
  AUD: { symbol: 'A$', decimals: 2 },
  AED: { symbol: 'AED ', decimals: 2 },
  XOF: { symbol: 'CFA ', decimals: 0 },
  XAF: { symbol: 'FCFA ', decimals: 0 },
  JPY: { symbol: '¥', decimals: 0 },
  KRW: { symbol: '₩', decimals: 0 },
  UGX: { symbol: 'USh ', decimals: 0 },
  TZS: { symbol: 'TSh ', decimals: 0 },
  RWF: { symbol: 'RF ', decimals: 0 },
  INR: { symbol: '₹', decimals: 2 },
  SAR: { symbol: 'SAR ', decimals: 2 },
  CHF: { symbol: 'CHF ', decimals: 2 },
  BRL: { symbol: 'R$', decimals: 2 },
  MXN: { symbol: 'MX$', decimals: 2 },
  SGD: { symbol: 'S$', decimals: 2 },
  PHP: { symbol: '₱', decimals: 2 },
};

export function getRateFromGhs(
  currencyCode: string,
  rates?: Record<string, number> | null
): number {
  const code = String(currencyCode || DEFAULT_DISPLAY_CURRENCY).toUpperCase();
  if (code === 'GHS') return 1;
  const live = rates?.[code];
  if (typeof live === 'number' && Number.isFinite(live) && live > 0) return live;
  const fallback = FALLBACK_RATES_FROM_GHS[code];
  if (typeof fallback === 'number' && Number.isFinite(fallback) && fallback > 0) return fallback;
  return FALLBACK_RATES_FROM_GHS.USD;
}

export function convertFromGhs(
  amountGhs: number,
  currencyCode: string = DEFAULT_DISPLAY_CURRENCY,
  rates?: Record<string, number> | null
): number {
  const safeGhs = Number(amountGhs);
  if (!Number.isFinite(safeGhs) || safeGhs <= 0) return 0;
  const code = String(currencyCode || DEFAULT_DISPLAY_CURRENCY).toUpperCase();
  if (code === 'GHS') return safeGhs;
  return safeGhs * getRateFromGhs(code, rates);
}

export function formatCurrency(
  amount: number,
  currencyCode: string = DEFAULT_DISPLAY_CURRENCY,
  opts?: { decimals?: number; includeCode?: boolean }
): string {
  const code = String(currencyCode || DEFAULT_DISPLAY_CURRENCY).toUpperCase();
  const meta = HEADER_META_MAP.get(code);
  const fallbackMeta = SYMBOL_MAP[code] || { symbol: `${code} `, decimals: 2 };
  const symbol = meta?.symbol ?? fallbackMeta.symbol;
  const decimals = opts?.decimals ?? meta?.decimals ?? fallbackMeta.decimals;
  const safe = Number.isFinite(amount) ? amount : 0;

  const formattedNum = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(safe);

  const prefix = code === 'GHS' ? 'GH₵ ' : symbol;
  const base = `${prefix}${formattedNum}`;
  return opts?.includeCode && code !== 'GHS' ? `${base} ${code}` : base;
}

export function formatPriceFromGhs(
  amountGhs: number,
  currencyCode: string = DEFAULT_DISPLAY_CURRENCY,
  rates?: Record<string, number> | null,
  opts?: { decimals?: number; includeCode?: boolean }
): string {
  const code = String(currencyCode || DEFAULT_DISPLAY_CURRENCY).toUpperCase();
  const converted = convertFromGhs(amountGhs, code, rates);
  return formatCurrency(converted, code, opts);
}

export function convertFromUsd(
  amountUsd: number,
  currencyCode: string = DEFAULT_DISPLAY_CURRENCY,
  rates?: Record<string, number> | null
): number {
  const safeUsd = Number(amountUsd);
  if (!Number.isFinite(safeUsd) || safeUsd <= 0) return 0;
  const code = String(currencyCode || DEFAULT_DISPLAY_CURRENCY).toUpperCase();
  if (code === 'USD') return safeUsd;
  const usdRateFromGhs = getRateFromGhs('USD', rates);
  const targetRateFromGhs = getRateFromGhs(code, rates);
  if (!Number.isFinite(usdRateFromGhs) || usdRateFromGhs <= 0) return safeUsd;
  return safeUsd * (targetRateFromGhs / usdRateFromGhs);
}

export function formatPriceFromUsd(
  amountUsd: number,
  currencyCode: string = DEFAULT_DISPLAY_CURRENCY,
  rates?: Record<string, number> | null,
  opts?: { decimals?: number; includeCode?: boolean; roundWhole?: boolean }
): string {
  const code = String(currencyCode || DEFAULT_DISPLAY_CURRENCY).toUpperCase();
  const rawConverted = convertFromUsd(amountUsd, code, rates);
  const converted = opts?.roundWhole ? Math.round(rawConverted) : rawConverted;
  const decimals = opts?.roundWhole ? 0 : opts?.decimals;
  return formatCurrency(converted, code, {
    decimals,
    includeCode: opts?.includeCode,
  });
}

export function formatGhsAmount(amountGhs: number): string {
  const safe = Number.isFinite(amountGhs) ? amountGhs : 0;
  return `GH₵ ${new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe)}`;
}

export function formatGhsSettlementCaption(amountGhs: number): string {
  return `Settled as ${formatGhsAmount(amountGhs)} via Paystack (Cards, MoMo & Apple Pay)`;
}

/**
 * Server-side live FX rate fetcher cached for 6 hours via Next.js fetch cache.
 */
export async function fetchServerFxRates(): Promise<{
  rates: Record<string, number>;
  source: 'live' | 'fallback';
  updatedAt: string;
}> {
  try {
    const res = await fetch('https://open.er-api.com/v6/latest/GHS', {
      next: { revalidate: 21600 },
      headers: { Accept: 'application/json' },
    });
    if (res.ok) {
      const json = await res.json();
      if (json?.result === 'success' && json?.rates && typeof json.rates.USD === 'number' && json.rates.USD > 0) {
        const merged: Record<string, number> = { ...FALLBACK_RATES_FROM_GHS };
        for (const [k, v] of Object.entries(json.rates)) {
          if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
            merged[k.toUpperCase()] = v;
          }
        }
        merged.GHS = 1;
        return {
          rates: merged,
          source: 'live',
          updatedAt: new Date().toISOString(),
        };
      }
    }
  } catch (err) {
    console.warn('[globalFx] Live FX fetch failed, using fallback rates:', err);
  }

  return {
    rates: { ...FALLBACK_RATES_FROM_GHS },
    source: 'fallback',
    updatedAt: new Date().toISOString(),
  };
}
