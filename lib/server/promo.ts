// Server-side promo code validation and atomic redemption recording across all 4 pillars.
import type { SupabaseClient } from '@supabase/supabase-js';

export type PromoScope = 'all' | 'pillar1' | 'pillar2' | 'pillar3' | 'pillar4';

export interface ValidatedPromoResult {
  valid: boolean;
  code?: string;
  discountType?: 'percent' | 'flat';
  discountValue?: number;
  discountGhs?: number;
  finalGhs?: number;
  finalPesewas?: number;
  scope?: string;
  sourceTable?: 'promo_codes' | 'service_promo_codes';
  error?: string;
}

export async function validateDiscountPromo(
  admin: SupabaseClient,
  opts: {
    code: string;
    scope: Exclude<PromoScope, 'all'> | 'all';
    subtotalGhs: number;
  }
): Promise<ValidatedPromoResult> {
  const cleanCode = String(opts.code || '').trim().toUpperCase();
  const subtotal = Math.max(0, Number(opts.subtotalGhs || 0));

  if (!cleanCode) {
    return { valid: false, error: 'Please enter a promo code.' };
  }

  // 1. Check unified promo_codes table first (kind = 'discount')
  const { data: promo } = await admin
    .from('promo_codes')
    .select('*')
    .ilike('code', cleanCode)
    .eq('kind', 'discount')
    .maybeSingle();

  if (promo) {
    if (promo.is_active !== true) {
      return { valid: false, error: 'This promo code is currently paused.' };
    }
    if (promo.expires_at && new Date(promo.expires_at).getTime() < Date.now()) {
      return { valid: false, error: 'This promo code has expired.' };
    }
    if (promo.max_uses !== null && promo.max_uses !== undefined && Number(promo.uses_count || 0) >= Number(promo.max_uses)) {
      return { valid: false, error: 'This promo code has reached its usage limit.' };
    }
    const pScope = String(promo.scope || 'all').toLowerCase();
    if (opts.scope !== 'all' && pScope !== 'all' && pScope !== opts.scope) {
      return { valid: false, error: `This promo code applies only to ${pScope.toUpperCase()}.` };
    }

    const discountType = promo.discount_type === 'flat' ? 'flat' : 'percent';
    const rawVal = Number(promo.discount_value || 0);
    let discountGhs = 0;
    if (discountType === 'percent') {
      const pct = Math.min(90, Math.max(0, rawVal));
      discountGhs = subtotal > 0 ? Number(((subtotal * pct) / 100).toFixed(2)) : 0;
    } else {
      discountGhs = subtotal > 0 ? Number(Math.min(Math.max(0, subtotal - 1), Math.max(0, rawVal)).toFixed(2)) : 0;
    }
    const finalGhs = subtotal > 0 ? Number(Math.max(1, subtotal - discountGhs).toFixed(2)) : 0;
    const finalPesewas = Math.round(finalGhs * 100);

    return {
      valid: true,
      code: String(promo.code).toUpperCase(),
      discountType,
      discountValue: rawVal,
      discountGhs,
      finalGhs,
      finalPesewas,
      scope: pScope,
      sourceTable: 'promo_codes',
    };
  }

  // 2. Fallback to Pillar 4 legacy service_promo_codes table when scope is pillar4
  if (opts.scope === 'pillar4') {
    const { data: svcPromo } = await admin
      .from('service_promo_codes')
      .select('*')
      .ilike('code', cleanCode)
      .maybeSingle();

    if (svcPromo) {
      if (!svcPromo.is_active) {
        return { valid: false, error: 'This promo code is currently inactive.' };
      }
      if (svcPromo.expires_at && new Date(svcPromo.expires_at).getTime() < Date.now()) {
        return { valid: false, error: 'This promo code has expired.' };
      }
      if (svcPromo.max_uses && Number(svcPromo.current_uses || 0) >= Number(svcPromo.max_uses)) {
        return { valid: false, error: 'This promo code has reached its usage limit.' };
      }
      const pct = Math.min(80, Math.max(1, Number(svcPromo.discount_percent || 0)));
      const discountGhs = subtotal > 0 ? Math.round((subtotal * pct) / 100) : 0;
      const finalGhs = subtotal > 0 ? Math.max(1, Math.round(subtotal - discountGhs)) : 0;
      return {
        valid: true,
        code: String(svcPromo.code).toUpperCase(),
        discountType: 'percent',
        discountValue: pct,
        discountGhs,
        finalGhs,
        finalPesewas: Math.round(finalGhs * 100),
        scope: 'pillar4',
        sourceTable: 'service_promo_codes',
      };
    }
  }

  return { valid: false, error: 'Invalid or expired promo code.' };
}

export async function recordDiscountRedemption(
  admin: SupabaseClient,
  opts: {
    code?: string | null;
    userId?: string | null;
    paystackRef?: string | null;
    itemRef?: string | null;
    discountGhs?: number;
    revenueGhs?: number;
  }
) {
  const cleanCode = String(opts.code || '').trim().toUpperCase();
  const cleanRef = String(opts.paystackRef || '').trim();
  if (!cleanCode || !cleanRef) return;
  try {
    await admin.rpc('record_promo_discount_redemption', {
      p_code: cleanCode,
      p_user_id: opts.userId || null,
      p_paystack_ref: cleanRef,
      p_item_ref: opts.itemRef || null,
      p_discount_ghs: Number(opts.discountGhs || 0),
      p_revenue_ghs: Number(opts.revenueGhs || 0),
    });
  } catch (err) {
    console.warn('[promo] recordDiscountRedemption warning:', err);
  }
}
