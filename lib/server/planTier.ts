// Server-only subscription tier resolver, atomic coin spend/refund wrappers,
// and AI usage telemetry logger.

import type { SupabaseClient } from '@supabase/supabase-js';

export type ServerPlanTier = 'free' | 'pro' | 'premium';

export function resolveServerPlanTier(profile: any): ServerPlanTier {
  if (!profile) return 'free';

  if (profile.subscription_expires_at) {
    const expMs = new Date(profile.subscription_expires_at).getTime();
    if (Number.isFinite(expMs) && expMs <= Date.now()) {
      return 'free';
    }
  }

  const planTier = String(profile.plan_tier || '').trim().toLowerCase();
  const subTier = String(profile.subscription_tier || '').trim().toLowerCase();

  if (
    profile.is_premium === true ||
    profile.is_vip === true ||
    planTier === 'premium' ||
    planTier === 'vip' ||
    subTier === 'premium' ||
    subTier === 'vip'
  ) {
    return 'premium';
  }

  if (profile.is_pro === true || planTier === 'pro' || subTier === 'pro') {
    return 'pro';
  }

  return 'free';
}

export function isServerProOrPremium(profile: any): boolean {
  const tier = resolveServerPlanTier(profile);
  return tier === 'pro' || tier === 'premium';
}

export function isServerPremium(profile: any): boolean {
  return resolveServerPlanTier(profile) === 'premium';
}

export function getEffectiveCoins(profile: any): number {
  if (!profile) return 0;
  const c1 = typeof profile.coins === 'number' ? profile.coins : 0;
  const c2 = typeof profile.coin_balance === 'number' ? profile.coin_balance : 0;
  return Math.max(0, c1, c2);
}

export async function spendCoinsAtomicServer(
  admin: SupabaseClient,
  userId: string,
  amount: number,
  reason: string
): Promise<{ success: boolean; newBalance: number; error?: string }> {
  const qty = Math.max(1, Math.floor(amount));
  const { data, error } = await admin.rpc('spend_coins_atomic', {
    p_user_id: userId,
    p_amount: qty,
    p_reason: reason,
  });

  if (!error && data && typeof data === 'object') {
    return {
      success: Boolean((data as any).success),
      newBalance: Number((data as any).new_balance ?? 0),
      error: (data as any).error ? String((data as any).error) : undefined,
    };
  }

  // Defensive fallback if RPC wasn't cached yet: conditional single-row update
  const { data: prof } = await admin
    .from('profiles')
    .select('coins, coin_balance')
    .eq('id', userId)
    .maybeSingle();

  const current = getEffectiveCoins(prof);
  if (current < qty) {
    return { success: false, newBalance: current, error: 'INSUFFICIENT_COINS' };
  }
  const next = current - qty;
  const { data: upd, error: updErr } = await admin
    .from('profiles')
    .update({ coins: next, coin_balance: next })
    .eq('id', userId)
    .gte('coins', qty)
    .select('coins')
    .maybeSingle();

  if (updErr || !upd) {
    return { success: false, newBalance: current, error: 'INSUFFICIENT_COINS' };
  }
  return { success: true, newBalance: Number(upd.coins ?? next) };
}

export async function refundCoinsAtomicServer(
  admin: SupabaseClient,
  userId: string,
  amount: number,
  reason: string
): Promise<{ success: boolean; newBalance: number }> {
  const qty = Math.max(1, Math.floor(amount));
  const { data, error } = await admin.rpc('refund_coins_atomic', {
    p_user_id: userId,
    p_amount: qty,
    p_reason: reason,
  });

  if (!error && data && typeof data === 'object') {
    return {
      success: Boolean((data as any).success),
      newBalance: Number((data as any).new_balance ?? 0),
    };
  }

  const { data: prof } = await admin
    .from('profiles')
    .select('coins, coin_balance')
    .eq('id', userId)
    .maybeSingle();
  const next = getEffectiveCoins(prof) + qty;
  await admin.from('profiles').update({ coins: next, coin_balance: next }).eq('id', userId);
  return { success: true, newBalance: next };
}

export async function logAiSupportUsage(
  admin: SupabaseClient | null | undefined,
  entry: {
    userId?: string | null;
    botType: string;
    coinsCharged?: number;
    providerUsed?: string;
    tokensEst?: number;
  }
): Promise<void> {
  if (!admin) return;
  try {
    await admin.from('ai_support_usage_logs').insert({
      user_id: entry.userId || null,
      bot_type: entry.botType,
      coins_charged: Math.max(0, Math.round(entry.coinsCharged || 0)),
      provider_used: entry.providerUsed || 'horpal_edge_ai',
      tokens_est: Math.max(0, Math.round(entry.tokensEst || 0)),
    });
  } catch {
    // Non-blocking telemetry
  }
}
