import { NextResponse } from 'next/server';
import { requireMasterAdmin } from '@/lib/server/adminAuth';

export const dynamic = 'force-dynamic';

function isRealProfile(p: any): boolean {
  if (!p) return false;
  if (p.is_bot === true || Boolean(p.persona_kind)) return false;
  const email = String(p.email || '').toLowerCase();
  if (
    email.includes('@cfpersonas.horpal.com') ||
    email.includes('@relay.horpal.com') ||
    email.includes('@ai.horpal.com') ||
    email.includes('@personas.horpal.com')
  ) {
    return false;
  }
  return true;
}

export async function GET(request: Request) {
  const auth = await requireMasterAdmin(request);
  if (!auth.ok || !auth.admin) return auth.response!;
  const { admin } = auth;

  const startOfDayUtc = new Date();
  startOfDayUtc.setUTCHours(0, 0, 0, 0);
  const todayIso = startOfDayUtc.toISOString();
  const onlineCutoffIso = new Date(Date.now() - 5 * 60 * 1000).toISOString();

  const safe = async <T,>(p: PromiseLike<{ data: T | null }>): Promise<T | []> => {
    try {
      const r = await p;
      return r?.data ?? ([] as any);
    } catch {
      return [];
    }
  };

  const [
    p1Passes,
    deposits,
    p2Passes,
    p2Sales,
    affSales,
    p3Passes,
    p4Orders,
    pendingP2Withdrawals,
    pendingP1Withdrawals,
    onlineProfiles,
  ] = await Promise.all([
    safe(admin.from('global_chat_passes').select('amount_ghs, created_at')),
    safe(admin.from('wallet_deposits').select('amount_ghs, amount, status, created_at')),
    safe(admin.from('pillar2_passes').select('amount_ghs, paystack_reference, created_at')),
    safe(admin.from('pillar2_sales').select('amount_ghs, gross_amount_ghs, paystack_reference, reference, created_at')),
    safe(admin.from('affiliate_sales').select('amount_ghs, amount, paystack_reference, reference, created_at')),
    safe(admin.from('pillar3_passes').select('amount_ghs, created_at')),
    safe(admin.from('service_orders').select('total_ghs, payment_status, fulfillment_status, paid_at, created_at')),
    safe(admin.from('pillar2_payout_requests').select('amount_ghs, status, flagged_fraud').in('status', ['pending', 'processing'])),
    safe(admin.from('payout_requests').select('amount_ghs, amount, status').in('status', ['pending', 'processing'])),
    safe(admin.from('profiles').select('id, email, is_bot, persona_kind, last_seen_at').gte('last_seen_at', onlineCutoffIso).limit(500)),
  ]);

  const isToday = (iso?: string | null) => Boolean(iso && String(iso) >= todayIso);

  const sumPair = (rows: any[], amountFn: (r: any) => number, dateFn: (r: any) => string | null = (r) => r.created_at) => {
    let today = 0;
    let total = 0;
    for (const r of rows) {
      const v = Number(amountFn(r) || 0);
      if (!Number.isFinite(v) || v <= 0) continue;
      total += v;
      if (isToday(dateFn(r))) today += v;
    }
    return { today: Number(today.toFixed(2)), total: Number(total.toFixed(2)) };
  };

  const p1PassRev = sumPair(p1Passes as any[], (r) => r.amount_ghs ?? 50);
  const depRev = sumPair(
    (deposits as any[]).filter((d) => !d.status || /verif|compl|paid/i.test(String(d.status))),
    (r) => r.amount_ghs ?? r.amount ?? 0
  );
  const pillar1 = {
    today: Number((p1PassRev.today + depRev.today).toFixed(2)),
    total: Number((p1PassRev.total + depRev.total).toFixed(2)),
  };

  // Deduplicate P2 passes + sales by reference
  const seenP2Refs = new Set<string>();
  const dedupedP2: Array<{ amount: number; created_at: string | null }> = [];
  for (const r of p2Passes as any[]) {
    const key = String(r.paystack_reference || Math.random());
    if (!seenP2Refs.has(key)) {
      seenP2Refs.add(key);
      dedupedP2.push({ amount: Number(r.amount_ghs || 0), created_at: r.created_at || null });
    }
  }
  for (const s of [...(p2Sales as any[]), ...(affSales as any[])]) {
    const key = String(s.paystack_reference || s.reference || Math.random());
    if (!seenP2Refs.has(key)) {
      seenP2Refs.add(key);
      dedupedP2.push({ amount: Number(s.amount_ghs || s.gross_amount_ghs || s.amount || 0), created_at: s.created_at || null });
    }
  }
  const pillar2 = sumPair(dedupedP2, (r) => r.amount);

  const pillar3 = sumPair(p3Passes as any[], (r) => r.amount_ghs ?? 0);

  const paidP4 = (p4Orders as any[]).filter((o) => o.payment_status === 'paid');
  const pillar4 = sumPair(paidP4, (r) => r.total_ghs ?? 0, (r) => r.paid_at || r.created_at);

  const pendingServiceBookings = paidP4.filter(
    (o) => !['completed', 'cancelled', 'refunded'].includes(String(o.fulfillment_status || '').toLowerCase())
  ).length;

  const pendingP2Rows = pendingP2Withdrawals as any[];
  const pendingP1Rows = pendingP1Withdrawals as any[];
  const pendingWithdrawalsCount = pendingP2Rows.length + pendingP1Rows.length;
  const pendingWithdrawalsGhs = Number(
    (
      pendingP2Rows.reduce((s, r) => s + Number(r.amount_ghs || 0), 0) +
      pendingP1Rows.reduce((s, r) => s + Number(r.amount_ghs || r.amount || 0), 0)
    ).toFixed(2)
  );
  const flaggedWithdrawalsCount = pendingP2Rows.filter((r) => Boolean(r.flagged_fraud)).length;

  const onlineRealUsers = (onlineProfiles as any[]).filter(isRealProfile).length;

  return NextResponse.json({
    success: true,
    todayTotalGhs: Number((pillar1.today + pillar2.today + pillar3.today + pillar4.today).toFixed(2)),
    allTimeTotalGhs: Number((pillar1.total + pillar2.total + pillar3.total + pillar4.total).toFixed(2)),
    pillars: { pillar1, pillar2, pillar3, pillar4 },
    onlineRealUsers,
    pendingWithdrawalsCount,
    pendingWithdrawalsGhs,
    flaggedWithdrawalsCount,
    pendingServiceBookings,
    updatedAt: new Date().toISOString(),
  });
}
