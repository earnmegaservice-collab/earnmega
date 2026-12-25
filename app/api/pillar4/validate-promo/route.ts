import { NextResponse } from 'next/server';
import { getServiceRoleClient } from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const code = String(body?.code || '').trim().toUpperCase();
    const baseAmountGhs = Number(body?.subtotal_ghs || 0);

    if (!code) {
      return NextResponse.json({ success: false, error: 'Enter a promo code.' }, { status: 400 });
    }

    const admin = getServiceRoleClient();
    const { data: promo } = await admin
      .from('service_promo_codes')
      .select('*')
      .eq('code', code)
      .maybeSingle();

    if (!promo || !promo.is_active) {
      return NextResponse.json({ success: false, error: 'Invalid or inactive promo code.' }, { status: 404 });
    }

    if (promo.expires_at && new Date(promo.expires_at).getTime() < Date.now()) {
      return NextResponse.json({ success: false, error: 'This promo code has expired.' }, { status: 400 });
    }

    if (promo.max_uses && Number(promo.current_uses || 0) >= Number(promo.max_uses)) {
      return NextResponse.json({ success: false, error: 'This promo code has reached its usage limit.' }, { status: 400 });
    }

    const discountPercent = Math.min(80, Math.max(1, Number(promo.discount_percent || 0)));
    const discountGhs = baseAmountGhs > 0 ? Math.round((baseAmountGhs * discountPercent) / 100) : 0;

    return NextResponse.json({
      success: true,
      code: promo.code,
      discount_percent: discountPercent,
      discount_ghs: discountGhs,
    });
  } catch (err: any) {
    console.error('[/api/pillar4/validate-promo] Error:', err);
    return NextResponse.json({ success: false, error: 'Could not validate promo code.' }, { status: 500 });
  }
}
