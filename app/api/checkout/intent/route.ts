import { NextResponse } from 'next/server';
import { getServiceRoleClient, tryGetAuthedUser } from '@/lib/server/safeSpace';
import { recordCheckoutIntent } from '@/lib/server/checkoutIntents';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const admin = getServiceRoleClient();
    const user = await tryGetAuthedUser(request, admin).catch(() => null);
    const body = await request.json().catch(() => ({}));

    const pillar = String(body?.pillar || '').trim();
    if (!pillar) {
      return NextResponse.json({ success: false, error: 'Missing pillar' }, { status: 400 });
    }

    const email = String(body?.email || user?.email || '').trim().toLowerCase() || null;
    const fullName =
      String(body?.fullName || body?.full_name || user?.user_metadata?.full_name || '').trim() ||
      null;
    const country = String(body?.country || '').trim() || null;

    await recordCheckoutIntent(admin, {
      userId: user?.id || (body?.userId ? String(body.userId) : null),
      email,
      fullName,
      country,
      pillar,
      itemId: body?.itemId ?? body?.item_id ?? null,
      itemName: body?.itemName ?? body?.item_name ?? null,
      amountGhs: body?.amountGhs ?? body?.amount_ghs ?? null,
      paystackRef: body?.paystackRef ?? body?.paystack_ref ?? null,
      promoCode: body?.promoCode ?? body?.promo_code ?? null,
      affiliateCode: body?.affiliateCode ?? body?.affiliate_code ?? null,
      checkoutUrl: body?.checkoutUrl ?? body?.checkout_url ?? null,
    });

    return NextResponse.json({ success: true });
  } catch (err: any) {
    console.warn('[/api/checkout/intent] warning:', err?.message || err);
    return NextResponse.json({ success: false, error: 'Could not record intent' }, { status: 500 });
  }
}
