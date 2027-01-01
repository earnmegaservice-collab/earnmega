import { NextResponse } from 'next/server';
import { requireMasterAdmin } from '@/lib/server/adminAuth';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await requireMasterAdmin(request);
  if (!auth.ok || !auth.admin) return auth.response!;
  const { admin } = auth;

  const fifteenMinsAgoIso = new Date(Date.now() - 15 * 60 * 1000).toISOString();

  const [{ data: intents, error }, { data: promos }] = await Promise.all([
    admin
      .from('checkout_intents')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(250),
    admin
      .from('promo_codes')
      .select('id, code, discount_type, discount_value, scope, expires_at, max_uses, uses_count, is_active')
      .eq('kind', 'discount')
      .eq('is_active', true)
      .order('created_at', { ascending: false })
      .limit(50),
  ]);

  if (error) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }

  const nowMs = Date.now();
  const rows = intents || [];

  const abandoned = rows.filter((r: any) => {
    if (r.status === 'failed' || r.status === 'abandoned') return true;
    if (r.status === 'initiated' && r.created_at && r.created_at <= fifteenMinsAgoIso) return true;
    return false;
  });

  const recoveredRows = rows.filter((r: any) => r.status === 'paid' && r.recovered === true);
  const recoveredCount = recoveredRows.length;
  const recoveredRevenueGhs = Number(
    recoveredRows.reduce((sum: number, r: any) => sum + Number(r.amount_ghs || 0), 0).toFixed(2)
  );

  const activePromos = (promos || []).filter((p: any) => {
    if (p.expires_at && new Date(p.expires_at).getTime() < nowMs) return false;
    if (p.max_uses !== null && p.max_uses !== undefined && Number(p.uses_count || 0) >= Number(p.max_uses)) {
      return false;
    }
    return true;
  });

  return NextResponse.json({
    success: true,
    intents: abandoned,
    totalAbandoned: abandoned.length,
    recoveredCount,
    recoveredRevenueGhs,
    promos: activePromos,
  });
}
