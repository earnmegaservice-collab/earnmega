// Server-side checkout intent tracking for Abandoned Checkout Recovery Radar & Affiliate Funnel Analytics.
import type { SupabaseClient } from '@supabase/supabase-js';

export interface RecordCheckoutIntentInput {
  userId?: string | null;
  email?: string | null;
  fullName?: string | null;
  country?: string | null;
  pillar: string;
  itemId?: string | null;
  itemName?: string | null;
  amountGhs?: number | null;
  paystackRef?: string | null;
  promoCode?: string | null;
  affiliateCode?: string | null;
  checkoutUrl?: string | null;
}

export async function recordCheckoutIntent(
  admin: SupabaseClient,
  input: RecordCheckoutIntentInput
) {
  try {
    const cleanRef = input.paystackRef ? String(input.paystackRef).trim() : null;
    const row: Record<string, any> = {
      user_id: input.userId || null,
      email: input.email ? String(input.email).trim().toLowerCase() : null,
      full_name: input.fullName ? String(input.fullName).trim().slice(0, 120) : null,
      country: input.country ? String(input.country).trim().slice(0, 80) : null,
      pillar: String(input.pillar || 'unknown').trim().slice(0, 40),
      item_id: input.itemId ? String(input.itemId).trim().slice(0, 120) : null,
      item_name: input.itemName ? String(input.itemName).trim().slice(0, 180) : null,
      amount_ghs: Number.isFinite(Number(input.amountGhs)) ? Number(Number(input.amountGhs).toFixed(2)) : null,
      status: 'initiated',
      paystack_ref: cleanRef,
      promo_code: input.promoCode ? String(input.promoCode).trim().toUpperCase() : null,
      affiliate_code: input.affiliateCode ? String(input.affiliateCode).trim() : null,
      checkout_url: input.checkoutUrl ? String(input.checkoutUrl).trim().slice(0, 500) : null,
      updated_at: new Date().toISOString(),
    };

    if (cleanRef) {
      await admin.from('checkout_intents').upsert(row, { onConflict: 'paystack_ref' });
    } else {
      await admin.from('checkout_intents').insert(row);
    }
  } catch (err) {
    console.warn('[checkoutIntents] record warning:', err);
  }
}

export async function markCheckoutIntentPaid(
  admin: SupabaseClient,
  opts: {
    paystackRef?: string | null;
    email?: string | null;
    userId?: string | null;
    pillar?: string | null;
  }
) {
  try {
    const nowIso = new Date().toISOString();
    const cleanRef = opts.paystackRef ? String(opts.paystackRef).trim() : '';

    if (cleanRef) {
      const { data: existing } = await admin
        .from('checkout_intents')
        .select('id, recovery_sent_at')
        .eq('paystack_ref', cleanRef)
        .maybeSingle();

      if (existing?.id) {
        await admin
          .from('checkout_intents')
          .update({
            status: 'paid',
            paid_at: nowIso,
            recovered: Boolean(existing.recovery_sent_at),
            updated_at: nowIso,
          })
          .eq('id', existing.id);
        return;
      }
    }

    // Fallback: flip most recent initiated intent matching email/userId in last 7 days
    const sinceIso = new Date(Date.now() - 7 * 86400000).toISOString();
    let q = admin
      .from('checkout_intents')
      .select('id, recovery_sent_at')
      .in('status', ['initiated', 'abandoned', 'failed'])
      .gte('created_at', sinceIso)
      .order('created_at', { ascending: false })
      .limit(1);

    if (opts.userId) {
      q = q.eq('user_id', opts.userId);
    } else if (opts.email) {
      q = q.ilike('email', String(opts.email).trim());
    } else {
      return;
    }
    if (opts.pillar) {
      q = q.eq('pillar', opts.pillar);
    }

    const { data: rows } = await q;
    const match = rows?.[0];
    if (match?.id) {
      await admin
        .from('checkout_intents')
        .update({
          status: 'paid',
          paid_at: nowIso,
          paystack_ref: cleanRef || undefined,
          recovered: Boolean(match.recovery_sent_at),
          updated_at: nowIso,
        })
        .eq('id', match.id);
    }
  } catch (err) {
    console.warn('[checkoutIntents] markPaid warning:', err);
  }
}
