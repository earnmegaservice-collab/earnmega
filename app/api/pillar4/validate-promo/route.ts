import { NextResponse } from 'next/server';
import { getServiceRoleClient } from '@/lib/server/safeSpace';
import { validateDiscountPromo } from '@/lib/server/promo';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const code = String(body?.code || '').trim().toUpperCase();
    const baseAmountGhs = Number(body?.subtotal_ghs ?? body?.subtotalGhs ?? 0);

    if (!code) {
      return NextResponse.json({ success: false, error: 'Enter a promo code.' }, { status: 400 });
    }

    const admin = getServiceRoleClient();
    const result = await validateDiscountPromo(admin, {
      code,
      scope: 'pillar4',
      subtotalGhs: baseAmountGhs,
    });

    if (!result.valid) {
      return NextResponse.json(
        { success: false, error: result.error || 'Invalid or inactive promo code.' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      code: result.code,
      discount_type: result.discountType,
      discount_value: result.discountValue,
      discount_percent: result.discountType === 'percent' ? result.discountValue : 0,
      discount_ghs: result.discountGhs,
      final_ghs: result.finalGhs,
    });
  } catch (err: any) {
    console.error('[/api/pillar4/validate-promo] Error:', err);
    return NextResponse.json({ success: false, error: 'Could not validate promo code.' }, { status: 500 });
  }
}
