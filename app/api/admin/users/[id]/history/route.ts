import { NextResponse } from 'next/server';
import { requireMasterAdmin } from '@/lib/server/adminAuth';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireMasterAdmin(request);
  if (!auth.ok || !auth.admin) return auth.response!;
  const { admin } = auth;
  const { id } = await params;
  const userId = String(id || '').trim();
  if (!userId) {
    return NextResponse.json({ success: false, error: 'Missing user id' }, { status: 400 });
  }

  const { data: profile } = await admin
    .from('profiles')
    .select('id, email, full_name, username, affiliate_code, affiliate_available_balance, affiliate_total_withdrawn, affiliate_pending_withdrawal, affiliate_lifetime_earned, coins, coin_balance, wallet_frozen, wallet_frozen_reason, muted_until, explore_pinned, is_suspended, suspended_pillars, suspension_reason, last_seen_at, created_at')
    .eq('id', userId)
    .maybeSingle();

  if (!profile) {
    return NextResponse.json({ success: false, error: 'User not found' }, { status: 404 });
  }

  const email = String(profile.email || '').trim();
  const safe = async <T,>(promise: PromiseLike<{ data: T | null; error?: any }>): Promise<T | []> => {
    try {
      const r = await promise;
      return r?.data ?? ([] as any);
    } catch {
      return [];
    }
  };

  const [
    p1Passes,
    p2Passes,
    p3Passes,
    p4Orders,
    deposits,
    p2Sales,
    affSales,
    walletLedger,
    p2Withdrawals,
    p1Withdrawals,
    grantedCourses,
    auditLogs,
    authUserRes,
  ] = await Promise.all([
    safe(admin.from('global_chat_passes').select('*').eq('claimed_by_user_id', userId).order('created_at', { ascending: false }).limit(50)),
    safe(admin.from('pillar2_passes').select('*').eq('claimed_by_user_id', userId).order('created_at', { ascending: false }).limit(50)),
    safe(admin.from('pillar3_passes').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(50)),
    safe(admin.from('service_orders').select('id, order_code, service_title, total_ghs, payment_status, fulfillment_status, paystack_reference, created_at').eq('customer_id', userId).order('created_at', { ascending: false }).limit(50)),
    safe(admin.from('wallet_deposits').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(50)),
    safe(admin.from('pillar2_sales').select('*').eq('affiliate_user_id', userId).order('created_at', { ascending: false }).limit(50)),
    safe(admin.from('affiliate_sales').select('*').eq('affiliate_id', userId).order('created_at', { ascending: false }).limit(50)),
    safe(admin.from('admin_wallet_ledger').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(100)),
    safe(admin.from('pillar2_payout_requests').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(50)),
    safe(admin.from('payout_requests').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(50)),
    safe(admin.from('user_product_access').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(50)),
    safe(
      email
        ? admin.from('admin_audit_logs').select('*').or(`target_user.eq.${userId},target_user.ilike.${email}`).order('created_at', { ascending: false }).limit(100)
        : admin.from('admin_audit_logs').select('*').eq('target_user', userId).order('created_at', { ascending: false }).limit(100)
    ),
    admin.auth.admin.getUserById(userId).catch(() => ({ data: { user: null } })),
  ]);

  const authMeta = (authUserRes as any)?.data?.user || null;

  const payments = [
    ...(p1Passes as any[]).map((r) => ({ id: `p1_${r.id || r.paystack_reference}`, pillar: 'Pillar 1', label: 'Global Chat Pass', amount_ghs: Number(r.amount_ghs || 0), reference: r.paystack_reference, created_at: r.created_at })),
    ...(p2Passes as any[]).map((r) => ({ id: `p2_${r.id || r.paystack_reference}`, pillar: 'Pillar 2', label: r.pass_type || 'Affiliate Pass', amount_ghs: Number(r.amount_ghs || 0), reference: r.paystack_reference, created_at: r.created_at })),
    ...(p3Passes as any[]).map((r) => ({ id: `p3_${r.id || r.paystack_reference}`, pillar: 'Pillar 3', label: `AI ${r.plan_tier || 'Pass'}`, amount_ghs: Number(r.amount_ghs || 0), reference: r.paystack_reference, created_at: r.created_at })),
    ...(p4Orders as any[]).map((r) => ({ id: `p4_${r.id}`, pillar: 'Pillar 4', label: `${r.service_title || 'Service'} (${r.payment_status})`, amount_ghs: Number(r.total_ghs || 0), reference: r.paystack_reference || r.order_code, created_at: r.created_at })),
    ...(deposits as any[]).map((r) => ({ id: `dep_${r.id}`, pillar: 'Deposit', label: `Wallet Deposit (${r.status || 'verified'})`, amount_ghs: Number(r.amount_ghs || r.amount || 0), reference: r.reference, created_at: r.created_at })),
  ].sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());

  const commissionsMap = new Map<string, any>();
  for (const s of [...(p2Sales as any[]), ...(affSales as any[])]) {
    const key = String(s.paystack_reference || s.reference || s.id);
    if (!commissionsMap.has(key)) {
      commissionsMap.set(key, {
        id: s.id,
        product: s.product_title || s.product_id || 'Digital Product',
        gross_ghs: Number(s.amount_ghs || s.gross_amount_ghs || 0),
        commission_ghs: Number(s.commission_ghs || s.commission_amount_ghs || 0),
        buyer_email: s.buyer_email || null,
        reference: key,
        created_at: s.created_at,
      });
    }
  }
  const commissions = Array.from(commissionsMap.values()).sort(
    (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
  );

  const withdrawals = [
    ...(p2Withdrawals as any[]).map((r) => ({ ...r, source: 'Pillar 2' })),
    ...(p1Withdrawals as any[]).map((r) => ({ ...r, source: 'Pillar 1' })),
  ].sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());

  const timeline: any[] = [];
  for (const p of payments) {
    timeline.push({ kind: 'payment', title: `${p.pillar}: ${p.label}`, detail: `GH₵ ${p.amount_ghs.toFixed(2)} • ${p.reference || '—'}`, created_at: p.created_at });
  }
  for (const c of commissions) {
    timeline.push({ kind: 'commission', title: `Commission: +GH₵ ${c.commission_ghs.toFixed(2)}`, detail: `${c.product} (Gross GH₵ ${c.gross_ghs.toFixed(2)})`, created_at: c.created_at });
  }
  for (const l of walletLedger as any[]) {
    timeline.push({ kind: 'adjustment', title: `Admin Adjust (${String(l.mode).toUpperCase()} GH₵ ${Number(l.amount).toFixed(2)})`, detail: `GH₵ ${Number(l.balance_before).toFixed(2)} → GH₵ ${Number(l.balance_after).toFixed(2)}${l.note ? ` • ${l.note}` : ''}`, created_at: l.created_at });
  }
  for (const w of withdrawals) {
    timeline.push({ kind: 'withdrawal', title: `${w.source} Withdrawal: GH₵ ${Number(w.amount_ghs || w.amount || 0).toFixed(2)} (${w.status})`, detail: `${w.payout_method || w.network || ''} • ${w.account_number || ''}${w.flagged_fraud ? ' • ⚠ FLAGGED FRAUD' : ''}`, created_at: w.created_at });
  }
  for (const g of grantedCourses as any[]) {
    timeline.push({ kind: 'course', title: `Course Granted: ${g.product_id}`, detail: `Source: ${g.source || 'admin_grant'}`, created_at: g.created_at });
  }
  for (const a of auditLogs as any[]) {
    timeline.push({ kind: 'audit', title: a.event_type || 'ADMIN_EVENT', detail: `${a.summary || ''} (${a.actor_email || 'Admin'})`, created_at: a.created_at });
  }
  if (authMeta?.last_sign_in_at) {
    timeline.push({ kind: 'login', title: 'Last Sign-In', detail: authMeta.email || email, created_at: authMeta.last_sign_in_at });
  }
  timeline.sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());

  return NextResponse.json({
    success: true,
    profile,
    lastSignInAt: authMeta?.last_sign_in_at || null,
    payments,
    commissions,
    adjustments: walletLedger,
    withdrawals,
    grantedCourses,
    auditLogs,
    timeline: timeline.slice(0, 150),
  });
}
