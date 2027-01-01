import { NextResponse } from 'next/server';
import { getServiceRoleClient } from '@/lib/server/safeSpace';
import { validateDiscountPromo } from '@/lib/server/promo';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const code = String(body?.code || '').trim().toUpperCase();
    const rawScope = String(body?.scope || 'all').toLowerCase();
    const scope = ['all', 'pillar1', 'pillar2', 'pillar3', 'pillar4'].includes(rawScope)
      ? (rawScope as 'all' | 'pillar1' | 'pillar2' | 'pillar3' | 'pillar4')
      : 'all';
    const subtotalGhs = Number(body?.subtotalGhs ?? body?.subtotal_ghs ?? 0);

    const admin = getServiceRoleClient();
    const res = await validateDiscountPromo(admin, { code, scope, subtotalGhs });
    if (!res.valid) {
      return NextResponse.json({ success: false, error: res.error || 'Invalid promo code.' }, { status: 400 });
    }

    return NextResponse.json({
      success: true,
      ...res,
    });
  } catch (err: any) {
    console.error('[/api/promo/validate] error:', err);
    return NextResponse.json({ success: false, error: 'Could not validate promo code.' }, { status: 500 });
  }
}
