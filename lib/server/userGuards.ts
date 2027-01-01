// Server-side enforcement helpers for admin moderation controls (wallet freeze, mute).
// Every money / messaging route MUST call these with the service-role client.
import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';

export const WALLET_FROZEN_MESSAGE =
  'Your wallet is temporarily frozen for security review. Contact horpalservice@gmail.com.';

export function walletFrozenResponse() {
  return NextResponse.json(
    { success: false, error: WALLET_FROZEN_MESSAGE, code: 'WALLET_FROZEN' },
    { status: 403 }
  );
}

/** Returns a 403 WALLET_FROZEN response when the user's wallet is frozen, otherwise null. */
export async function assertWalletNotFrozen(
  admin: SupabaseClient,
  userId: string
): Promise<NextResponse | null> {
  if (!userId) return null;
  const { data } = await admin
    .from('profiles')
    .select('wallet_frozen, is_wallet_frozen')
    .eq('id', userId)
    .maybeSingle();
  if (data && (data.wallet_frozen === true || data.is_wallet_frozen === true)) {
    return walletFrozenResponse();
  }
  return null;
}

export function mutedResponse(mutedUntil: string) {
  return NextResponse.json(
    {
      success: false,
      error: 'You are temporarily muted by a moderator and cannot send messages right now.',
      code: 'USER_MUTED',
      muted_until: mutedUntil,
    },
    { status: 403 }
  );
}

export function isMutedNow(mutedUntil?: string | null): boolean {
  if (!mutedUntil) return false;
  const t = new Date(mutedUntil).getTime();
  return Number.isFinite(t) && t > Date.now();
}

/** Returns a 403 USER_MUTED response while profiles.muted_until > now(), otherwise null. */
export async function assertNotMuted(
  admin: SupabaseClient,
  userId: string
): Promise<NextResponse | null> {
  if (!userId) return null;
  const { data } = await admin
    .from('profiles')
    .select('muted_until, shadow_muted_until')
    .eq('id', userId)
    .maybeSingle();
  const until = (data as any)?.muted_until || (data as any)?.shadow_muted_until || null;
  if (isMutedNow(until)) return mutedResponse(String(until));
  return null;
}

/** Fire-and-forget audit logger (never throws). */
export async function logAdminAudit(
  admin: SupabaseClient,
  row: {
    event_type: string;
    actor_email?: string | null;
    target_user?: string | null;
    summary: string;
    metadata?: Record<string, any>;
  }
) {
  try {
    await admin.from('admin_audit_logs').insert({
      event_type: row.event_type,
      actor_email: row.actor_email || 'Admin',
      target_user: row.target_user || null,
      summary: row.summary,
      metadata: row.metadata || {},
    });
  } catch (_) {}
}

/** Decode JWT issued-at (`iat`) in ms safely without trusting signatures (caller already verified token). */
export function decodeJwtIatMs(token: string): number | null {
  try {
    const parts = token.split('.');
    if (parts.length < 2) return null;
    const jsonStr = Buffer.from(parts[1], 'base64url').toString('utf8');
    const payload = JSON.parse(jsonStr);
    if (typeof payload?.iat === 'number' && Number.isFinite(payload.iat)) {
      return payload.iat * 1000;
    }
    return null;
  } catch {
    return null;
  }
}

/** Returns true if the verified token was issued before profiles.force_logout_at. */
export async function isSessionKicked(
  admin: SupabaseClient,
  token: string,
  userId: string
): Promise<boolean> {
  if (!token || !userId) return false;
  const iatMs = decodeJwtIatMs(token);
  if (!iatMs) return false;
  try {
    const { data } = await admin
      .from('profiles')
      .select('force_logout_at')
      .eq('id', userId)
      .maybeSingle();
    const forceAt = (data as any)?.force_logout_at;
    if (!forceAt) return false;
    const forceMs = new Date(forceAt).getTime();
    return Number.isFinite(forceMs) && forceMs > iatMs + 2000;
  } catch {
    return false;
  }
}

