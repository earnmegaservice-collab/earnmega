import { NextResponse } from 'next/server';
import { requireMasterAdmin } from '@/lib/server/adminAuth';
import { logAdminAudit } from '@/lib/server/userGuards';

export const dynamic = 'force-dynamic';

/**
 * POST /api/admin/users/adjust-balance
 * Body: { userId, mode: 'add' | 'deduct' | 'set', amount, note? }
 *
 * Atomic (row-locked Postgres RPC, service_role only). Updates ONLY
 * profiles.affiliate_available_balance (clamped >= 0). Withdrawn / pending amounts are
 * separate columns and are NEVER added back. Every change is written to admin_wallet_ledger.
 */
export async function POST(request: Request) {
  const auth = await requireMasterAdmin(request);
  if (!auth.ok || !auth.admin || !auth.user) return auth.response!;
  const admin = auth.admin;

  const body = await request.json().catch(() => ({}));
  const userId = String(body?.userId || '').trim();
  const mode = String(body?.mode || '').trim().toLowerCase();
  const amount = Number(body?.amount);
  const note = typeof body?.note === 'string' ? body.note.slice(0, 300) : null;

  if (!/^[0-9a-fA-F-]{36}$/.test(userId)) {
    return NextResponse.json({ success: false, error: 'Invalid userId' }, { status: 400 });
  }
  if (!['add', 'deduct', 'set'].includes(mode)) {
    return NextResponse.json({ success: false, error: 'Invalid mode' }, { status: 400 });
  }
  if (!Number.isFinite(amount) || amount < 0 || amount > 1_000_000) {
    return NextResponse.json({ success: false, error: 'Invalid amount' }, { status: 400 });
  }

  const { data, error } = await admin.rpc('admin_adjust_affiliate_balance', {
    p_user_id: userId,
    p_mode: mode,
    p_amount: Number(amount.toFixed(2)),
    p_admin_email: auth.user.email || null,
    p_note: note,
  });
  if (error || !data?.success) {
    return NextResponse.json(
      { success: false, error: error?.message || data?.error || 'Balance update failed' },
      { status: 400 }
    );
  }

  const { data: profile } = await admin.from('profiles').select('*').eq('id', userId).maybeSingle();

  await logAdminAudit(admin, {
    event_type: 'BALANCE_OVERRIDE',
    actor_email: auth.user.email,
    target_user: profile?.email || userId,
    summary: `[GH₵ BALANCE ${mode.toUpperCase()}] ${amount.toFixed(2)} → GH₵ ${Number(data.balance_before).toFixed(2)} ⇒ GH₵ ${Number(data.balance_after).toFixed(2)} for @${profile?.username || profile?.email || userId}`,
    metadata: { mode, amount, balance_before: data.balance_before, balance_after: data.balance_after, note },
  });

  try {
    await admin.channel('horpal_godmode_command').send({
      type: 'broadcast',
      event: 'PILLAR_ACCESS_UPDATED',
      payload: { userId, profile, timestamp: Date.now() },
    });
  } catch (_) {}

  return NextResponse.json({
    success: true,
    balance_before: data.balance_before,
    balance_after: data.balance_after,
    affiliate_available_balance: data.balance_after,
    affiliate_total_withdrawn: data.affiliate_total_withdrawn,
    affiliate_pending_withdrawal: data.affiliate_pending_withdrawal,
    user: profile,
  });
}
