import { NextResponse } from 'next/server';
import { requireMasterAdmin } from '@/lib/server/adminAuth';
import { logAdminAudit } from '@/lib/server/userGuards';
import { sendPayoutSettledGmail, sendPayoutRejectedRefundedGmail } from '@/lib/gmailSmtp';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await requireMasterAdmin(request);
  if (!auth.ok || !auth.admin) return auth.response!;
  const { admin } = auth;

  const safe = async <T,>(p: PromiseLike<{ data: T | null }>): Promise<T | []> => {
    try {
      const r = await p;
      return r?.data ?? ([] as any);
    } catch {
      return [];
    }
  };

  const [p1Passes, p2Passes, p3Passes, p4Orders, allRequests, p2Sales] = await Promise.all([
    safe(admin.from('global_chat_passes').select('amount_ghs')),
    safe(admin.from('pillar2_passes').select('amount_ghs')),
    safe(admin.from('pillar3_passes').select('amount_ghs')),
    safe(admin.from('service_orders').select('total_ghs, payment_status').eq('payment_status', 'paid')),
    safe(admin.from('pillar2_payout_requests').select('*').order('created_at', { ascending: false }).limit(200)),
    safe(admin.from('pillar2_sales').select('affiliate_user_id, commission_ghs, commission_amount_ghs')),
  ]);

  const totalVerifiedRevenueGhs = Number(
    (
      (p1Passes as any[]).reduce((s, r) => s + Number(r.amount_ghs || 0), 0) +
      (p2Passes as any[]).reduce((s, r) => s + Number(r.amount_ghs || 0), 0) +
      (p3Passes as any[]).reduce((s, r) => s + Number(r.amount_ghs || 0), 0) +
      (p4Orders as any[]).reduce((s, r) => s + Number(r.total_ghs || 0), 0)
    ).toFixed(2)
  );

  const reqs = allRequests as any[];
  const pendingReqs = reqs.filter((r) => r.status === 'pending' || r.status === 'processing');
  const paidReqs = reqs.filter((r) => r.status === 'paid');
  const totalPendingWithdrawalsGhs = Number(
    pendingReqs.reduce((s, r) => s + Number(r.amount_ghs || 0), 0).toFixed(2)
  );
  const totalPaidWithdrawalsGhs = Number(
    paidReqs.reduce((s, r) => s + Number(r.amount_ghs || 0), 0).toFixed(2)
  );

  const userIds = Array.from(new Set(reqs.map((r) => r.user_id).filter(Boolean)));
  const profileMap = new Map<string, any>();
  if (userIds.length > 0) {
    const { data: profs } = await admin
      .from('profiles')
      .select('id, email, full_name, username, affiliate_available_balance, affiliate_total_withdrawn, affiliate_pending_withdrawal, affiliate_lifetime_earned, wallet_frozen, wallet_frozen_reason')
      .in('id', userIds);
    for (const p of profs || []) profileMap.set(String(p.id), p);
  }

  const verifiedCommByUser = new Map<string, number>();
  for (const s of p2Sales as any[]) {
    if (!s.affiliate_user_id) continue;
    const prev = verifiedCommByUser.get(String(s.affiliate_user_id)) || 0;
    verifiedCommByUser.set(String(s.affiliate_user_id), prev + Number(s.commission_ghs ?? s.commission_amount_ghs ?? 0));
  }

  const recent24hCounts = new Map<string, number>();
  const cutoff24h = Date.now() - 24 * 3600 * 1000;
  for (const r of reqs) {
    if (!r.user_id) continue;
    if (r.created_at && new Date(r.created_at).getTime() >= cutoff24h) {
      recent24hCounts.set(String(r.user_id), (recent24hCounts.get(String(r.user_id)) || 0) + 1);
    }
  }

  const enriched = reqs
    .filter((r) => r.status === 'pending' || r.status === 'processing' || r.flagged_fraud)
    .map((r) => {
      const prof = r.user_id ? profileMap.get(String(r.user_id)) : null;
      const acctName = String(r.account_name || '').trim();
      const acctNum = String(r.account_number || '').trim();
      const method = String(r.payout_method || '');
      const isCrypto = /usdt|bep20|crypto/i.test(method) || /^0x[0-9a-f]{20,}$/i.test(acctNum);
      const amt = Number(r.amount_ghs || 0);
      const verifiedComm = Number((verifiedCommByUser.get(String(r.user_id)) || 0).toFixed(2));
      const lifetime = Number(prof?.affiliate_lifetime_earned || 0);
      const anomalies: string[] = [];

      if (r.flagged_fraud) anomalies.push(r.flag_reason || 'FLAGGED_FRAUD');
      if (acctName.length < 2) anomalies.push('BLANK_ACCOUNT_HOLDER_NAME');
      else if (acctName.length < 4) anomalies.push('SHORT_ACCOUNT_HOLDER_NAME');
      if (isCrypto && amt > Math.max(verifiedComm, lifetime)) {
        anomalies.push('CRYPTO_EXCEEDS_VERIFIED_COMMISSIONS');
      }
      if ((recent24hCounts.get(String(r.user_id)) || 0) >= 3) {
        anomalies.push('RAPID_MULTI_REQUESTS');
      }

      return {
        ...r,
        isCrypto,
        isSuspicious: Boolean(r.flagged_fraud) || anomalies.length > 0,
        anomalies: Array.from(new Set(anomalies)),
        verifiedCommissionsGhs: verifiedComm,
        userProfile: prof || null,
      };
    })
    .sort((a, b) => {
      if (a.isSuspicious !== b.isSuspicious) return a.isSuspicious ? -1 : 1;
      return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
    });

  return NextResponse.json({
    success: true,
    summary: {
      totalVerifiedRevenueGhs,
      totalPendingWithdrawalsGhs,
      totalPaidWithdrawalsGhs,
      netTreasuryHeadroomGhs: Number((totalVerifiedRevenueGhs - totalPendingWithdrawalsGhs - totalPaidWithdrawalsGhs).toFixed(2)),
      flaggedCount: enriched.filter((r) => r.isSuspicious).length,
      pendingCount: pendingReqs.length,
    },
    requests: enriched,
  });
}

export async function POST(request: Request) {
  const auth = await requireMasterAdmin(request);
  if (!auth.ok || !auth.admin || !auth.user) return auth.response!;
  const { admin, user: adminUser } = auth;

  const body = await request.json().catch(() => ({}));
  const requestId = String(body?.requestId || '').trim();
  const action = String(body?.action || '').trim();
  const note = typeof body?.note === 'string' && body.note.trim() ? body.note.trim() : null;

  if (!requestId || !['approve_paid', 'reject_refund', 'reject_confiscate_freeze'].includes(action)) {
    return NextResponse.json({ success: false, error: 'Invalid fraud-shield action' }, { status: 400 });
  }

  const nextStatus = action === 'approve_paid' ? 'paid' : 'rejected';
  const rejectMode = action === 'reject_confiscate_freeze' ? 'confiscate' : 'refund';

  const { data: rpcData, error: rpcErr } = await admin.rpc('admin_update_pillar2_payout_rpc', {
    p_request_id: requestId,
    p_next_status: nextStatus,
    p_admin_note: note,
    p_reject_mode: rejectMode,
  });

  if (rpcErr || !rpcData?.success) {
    return NextResponse.json(
      { success: false, error: rpcErr?.message || rpcData?.error || 'Could not resolve withdrawal' },
      { status: 400 }
    );
  }

  const reqRow = rpcData.request;

  // Explicitly ensure wallet freeze on confiscate + audit
  if (action === 'reject_confiscate_freeze' && reqRow?.user_id) {
    await admin
      .from('profiles')
      .update({
        wallet_frozen: true,
        is_wallet_frozen: true,
        wallet_frozen_reason: note || 'Withdrawal rejected by Fraud Shield',
        updated_at: new Date().toISOString(),
      })
      .eq('id', reqRow.user_id);
  }

  await logAdminAudit(admin, {
    event_type: `FRAUD_SHIELD_${action.toUpperCase()}`,
    actor_email: adminUser.email || 'Admin',
    target_user: reqRow?.affiliate_email || reqRow?.user_id || requestId,
    summary: `[FRAUD SHIELD: ${action}] GH₵ ${Number(reqRow?.amount_ghs || 0).toFixed(2)} (${reqRow?.affiliate_email || requestId})`,
    metadata: { requestId, action, note },
  });

  // Notify only on paid or non-fraud refund (never claim refund on confiscation!)
  if (reqRow?.affiliate_email) {
    const emailPayload = {
      affiliateEmail: String(reqRow.affiliate_email),
      affiliateName: String(reqRow.affiliate_name || 'Affiliate'),
      amountGhs: Number(reqRow.amount_ghs || 0),
      payoutMethod: String(reqRow.payout_method || ''),
      accountNumber: String(reqRow.account_number || ''),
      accountName: String(reqRow.account_name || ''),
      balanceAfterGhs: Number(rpcData.affiliate_available_balance ?? 0),
      adminStatusNote: reqRow.admin_status_note || note,
      timestampGmt: new Date().toUTCString(),
      requestId,
    };
    if (action === 'approve_paid') {
      await sendPayoutSettledGmail(emailPayload).catch(() => {});
    } else if (action === 'reject_refund') {
      await sendPayoutRejectedRefundedGmail(emailPayload).catch(() => {});
    }
  }

  return NextResponse.json({ success: true, request: reqRow, action });
}
