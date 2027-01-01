import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { getServiceRoleClient, tryGetAuthedUser } from '@/lib/server/safeSpace';
import { markCheckoutIntentPaid } from '@/lib/server/checkoutIntents';
import { recordDiscountRedemption } from '@/lib/server/promo';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const admin = getServiceRoleClient();
    const user = await tryGetAuthedUser(request, admin);
    if (!user?.id) {
      return NextResponse.json({ success: false, error: 'Authentication required.' }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const reference = String(body?.reference || '').trim();
    if (!reference) {
      return NextResponse.json({ success: false, error: 'Missing payment reference.' }, { status: 400 });
    }

    const paystackSecret = process.env.PAYSTACK_SECRET_KEY;
    if (!paystackSecret) {
      return NextResponse.json({ success: false, error: 'Payment gateway unavailable.' }, { status: 500 });
    }

    const { data: order } = await admin
      .from('service_orders')
      .select('*')
      .eq('paystack_reference', reference)
      .eq('customer_id', user.id)
      .maybeSingle();

    if (!order) {
      return NextResponse.json({ success: false, error: 'Booking order not found.' }, { status: 404 });
    }

    if (order.payment_status === 'paid') {
      return NextResponse.json({ success: true, order, alreadyVerified: true });
    }

    // Verify strictly against Paystack REST API
    const verifyRes = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
      {
        headers: { Authorization: `Bearer ${paystackSecret}` },
        cache: 'no-store',
      }
    );
    const verifyJson = await verifyRes.json();
    const tx = verifyJson?.data;

    if (!verifyRes.ok || !verifyJson?.status || tx?.status !== 'success') {
      return NextResponse.json(
        { success: false, error: 'Payment has not been completed yet.' },
        { status: 400 }
      );
    }

    const paidCurrency = String(tx.currency || '').toUpperCase();
    const paidPesewas = Number(tx.amount || 0);
    const expectedPesewas = Math.round(Number(order.total_ghs) * 100);

    if (paidCurrency !== 'GHS' || paidPesewas < expectedPesewas) {
      return NextResponse.json(
        { success: false, error: 'Verified payment amount or currency mismatch.' },
        { status: 400 }
      );
    }

    const startPin = order.start_pin || String(crypto.randomInt(1000, 9999));
    const completionPin = order.completion_pin || String(crypto.randomInt(1000, 9999));

    const { data: updated, error: upErr } = await admin
      .from('service_orders')
      .update({
        payment_status: 'paid',
        paid_at: tx.paid_at || new Date().toISOString(),
        fulfillment_status: order.intake_completed ? 'matching_pro' : 'awaiting_intake',
        start_pin: startPin,
        completion_pin: completionPin,
        updated_at: new Date().toISOString(),
      })
      .eq('id', order.id)
      .select('*')
      .single();

    if (upErr) throw upErr;

    await markCheckoutIntentPaid(admin, {
      paystackRef: reference,
      email: order.customer_email,
      userId: user.id,
      pillar: 'pillar4',
    });

    // Increment promo code usage once (both legacy service_promo_codes and unified promo_codes)
    if (order.promo_code) {
      const { data: p } = await admin
        .from('service_promo_codes')
        .select('current_uses')
        .eq('code', order.promo_code)
        .maybeSingle();
      if (p) {
        await admin
          .from('service_promo_codes')
          .update({ current_uses: Number(p.current_uses || 0) + 1 })
          .eq('code', order.promo_code);
      }
      await recordDiscountRedemption(admin, {
        code: order.promo_code,
        userId: user.id,
        paystackRef: reference,
        itemRef: order.service_slug || order.bundle_slug || 'pillar4_service',
        discountGhs: Number(order.discount_ghs || 0),
        revenueGhs: Number(order.total_ghs || 0),
      });
    }

    return NextResponse.json({ success: true, order: updated });
  } catch (err: any) {
    console.error('[/api/pillar4/orders/verify] Error:', err);
    return NextResponse.json(
      { success: false, error: 'Could not verify booking payment right now.' },
      { status: 500 }
    );
  }
}
