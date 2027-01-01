// Single Source of Truth for Pillar 2 (Affiliate Marketing) pricing,
// commissions, currency formatting, and clean affiliate product links.
// Safe for both Server Components / Route Handlers and Client Components.

export const PILLAR2_CURRENCY = 'GHS' as const;
export const PILLAR2_LICENSE_PRICE_GHS = 90.0;
export const PILLAR2_LICENSE_PRICE_PESEWAS = Math.round(PILLAR2_LICENSE_PRICE_GHS * 100);
export const PILLAR2_RENEWAL_PRICE_GHS = 45.0;
export const PILLAR2_RENEWAL_PRICE_PESEWAS = Math.round(PILLAR2_RENEWAL_PRICE_GHS * 100);
export const PILLAR2_ORDER_BUMP_PRICE_GHS = 80.0;
export const PILLAR2_ORDER_BUMP_PRICE_PESEWAS = Math.round(PILLAR2_ORDER_BUMP_PRICE_GHS * 100);
export const CANONICAL_HORPAL_ORIGIN = 'https://www.horpal.com';

export interface RawPillar2ProductPricingInput {
  price_ghs?: number | string | null;
  priceGHS?: number | string | null;
  priceGhs?: number | string | null;
  commission_rate?: number | string | null;
  commission_percent?: number | string | null;
  commissionPercent?: number | string | null;
}

export interface CanonicalProductPricing {
  basePriceGhs: number;
  amountPesewas: number;
  formattedPriceGhs: string;
  commissionPercent: number;
  commissionRate: number;
  commissionPesewas: number;
  commissionGhs: number;
  formattedCommissionGhs: string;
  currency: 'GHS';
  isValid: boolean;
}

/**
 * Normalizes a GHS amount to 2 decimal places safely.
 * Returns 0 for NaN/null/undefined/negative/non-finite inputs.
 */
export function normalizeGhsAmount(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Number(n.toFixed(2));
}

/**
 * Converts a GHS amount to exact integer pesewas for Paystack.
 * Example: 75.00 -> 7500.
 */
export function ghsToPesewas(amountGhs: number): number {
  const safe = normalizeGhsAmount(amountGhs);
  return Math.round(safe * 100);
}

/**
 * Unified GHS price formatter used across Marketplace cards, Copy-Link previews,
 * Sales pages, Admin Control Centre, and checkout summaries.
 * Example: 90 -> "GH₵ 90.00", 1250.5 -> "GH₵ 1,250.50".
 */
export function formatGhs(amountGhs: number): string {
  const n = Number(amountGhs);
  const safe = Number.isFinite(n) && n >= 0 ? n : 0;
  return `GH₵ ${safe.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Normalizes commission percentage from either `commission_percent` (0-100)
 * or `commission_rate` (0-1 decimal; values > 1 treated as percentage).
 * Defaults to 50 only when both fields are absent/null.
 */
export function normalizeCommissionPercent(
  input: Pick<
    RawPillar2ProductPricingInput,
    'commission_rate' | 'commission_percent' | 'commissionPercent'
  >
): number {
  const explicitPct = input.commission_percent ?? input.commissionPercent;
  if (explicitPct !== undefined && explicitPct !== null && explicitPct !== '') {
    const pct = Number(explicitPct);
    if (Number.isFinite(pct) && pct >= 0 && pct <= 100) {
      return Number(pct.toFixed(2));
    }
  }

  const rawRate = input.commission_rate;
  if (rawRate !== undefined && rawRate !== null && rawRate !== '') {
    const rate = Number(rawRate);
    if (Number.isFinite(rate) && rate >= 0) {
      const pct = rate <= 1 ? rate * 100 : rate;
      if (pct <= 100) {
        return Number(pct.toFixed(2));
      }
    }
  }

  return 50;
}

/**
 * Single canonical pricing calculator for every Pillar 2 product surface
 * (Marketplace cards, Copy-link preview, Sales Page, Admin editor, Paystack server routes).
 */
export function getCanonicalProductPricing(
  product: RawPillar2ProductPricingInput | null | undefined
): CanonicalProductPricing {
  const rawPrice = product?.price_ghs ?? product?.priceGHS ?? product?.priceGhs;
  const basePriceGhs = normalizeGhsAmount(rawPrice);
  const amountPesewas = ghsToPesewas(basePriceGhs);
  const isValid = basePriceGhs > 0 && amountPesewas >= 100;

  const commissionPercent = normalizeCommissionPercent(product || {});
  const commissionRate = Number((commissionPercent / 100).toFixed(4));
  const commissionPesewas = isValid ? Math.round(amountPesewas * commissionRate) : 0;
  const commissionGhs = Number((commissionPesewas / 100).toFixed(2));

  return {
    basePriceGhs,
    amountPesewas,
    formattedPriceGhs: formatGhs(basePriceGhs),
    commissionPercent,
    commissionRate,
    commissionPesewas,
    commissionGhs,
    formattedCommissionGhs: formatGhs(commissionGhs),
    currency: PILLAR2_CURRENCY,
    isValid,
  };
}

/**
 * Canonical pricing for fixed Pillar 2 license / annual renewal flows.
 */
export function getCanonicalFixedPricing(
  type: 'license' | 'renewal'
): CanonicalProductPricing {
  const basePriceGhs =
    type === 'renewal' ? PILLAR2_RENEWAL_PRICE_GHS : PILLAR2_LICENSE_PRICE_GHS;
  const amountPesewas = Math.round(basePriceGhs * 100);
  return {
    basePriceGhs,
    amountPesewas,
    formattedPriceGhs: formatGhs(basePriceGhs),
    commissionPercent: 0,
    commissionRate: 0,
    commissionPesewas: 0,
    commissionGhs: 0,
    formattedCommissionGhs: formatGhs(0),
    currency: PILLAR2_CURRENCY,
    isValid: true,
  };
}

/**
 * Computes exact server-authoritative Paystack charge in pesewas for a Pillar 2 product order.
 * Affiliate commission is always anchored strictly to the canonical base product price.
 */
export function getServerOrderTotalPesewas(
  pricing: CanonicalProductPricing,
  includeOrderBump = false
): number {
  if (!pricing.isValid || pricing.amountPesewas < 100) return 0;
  return pricing.amountPesewas + (includeOrderBump ? PILLAR2_ORDER_BUMP_PRICE_PESEWAS : 0);
}

/**
 * Builds a clean, tamper-free affiliate product URL containing ONLY the product
 * identifier and referral code (?ref=<code>).
 * NEVER appends ?price=, ?amount=, ?commission=, or discount parameters.
 */
export function buildAffiliateProductUrl(
  originOrBase: string | null | undefined,
  productSlugOrId: string,
  affiliateCode?: string | null,
  currency?: string | null
): string {
  const rawOrigin = String(originOrBase || '').trim() || CANONICAL_HORPAL_ORIGIN;
  const cleanOrigin = rawOrigin.replace(/\/+$/, '');
  const cleanProductId = String(productSlugOrId || '').trim();
  const cleanCode = String(affiliateCode || '').trim();
  const cleanCurrency = String(currency || '').trim().toUpperCase();

  const params = new URLSearchParams();
  if (cleanProductId) {
    params.set('prod', cleanProductId);
  }
  if (cleanCode) {
    params.set('ref', cleanCode);
  }
  if (/^[A-Z]{3}$/.test(cleanCurrency)) {
    params.set('currency', cleanCurrency);
  }

  const query = params.toString();
  return `${cleanOrigin}/affiliate${query ? `?${query}` : ''}`;
}

/**
 * Formats creator attribution cleanly while preserving the exact creator name.
 */
export function formatCreatorAttribution(creatorName?: string | null): string {
  const raw = String(creatorName || '').trim();
  if (!raw) return 'HorPal Verified Creator';
  if (raw.includes('(')) return raw;
  return raw.toLowerCase().includes('moses')
    ? `${raw} (Product Creator)`
    : `${raw} (Creator)`;
}
