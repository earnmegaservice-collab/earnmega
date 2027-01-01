import { NextResponse } from 'next/server';
import {
  getCanonicalFixedPricing,
  getServerOrderTotalPesewas,
  PILLAR2_CURRENCY,
} from '@/lib/pricing/pillar2Pricing';
import {
  findLivePillar2ProductByIdOrSlug,
  getPillar2ServerSupabase,
  isMissingSchemaObjectError,
  resolveVerifiedAffiliateProfile,
} from '@/lib/server/pillar2Catalog';
import { validateDiscountPromo } from '@/lib/server/promo';
import { recordCheckoutIntent } from '@/lib/server/checkoutIntents';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

type Pillar2OrderType = 'product' | 'license' | 'renewal';

function resolveOrderType(body: any): Pillar2OrderType | null {
  const explicit = String(body?.order_type || body?.orderType || '').trim().toLowerCase();
  if (explicit === 'product' || explicit === 'license' || explicit === 'renewal') {
    return explicit;
  }

  const metaType = String(body?.metadata?.payment_type || '').trim().toUpperCase();
  if (metaType === 'PRODUCT_PURCHASE') return 'product';
  if (metaType.includes('RENEWAL')) return 'renewal';
  if (metaType === 'P2_LICENSE' || metaType.startsWith('PILLAR2')) return 'license';

  if (body?.product_id || body?.productId || body?.metadata?.product_id) {
    return 'product';
  }

  return null;
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));

    // CRITICAL SECURITY RULE:
    // Completely IGNORE any client-supplied amount, amountGhs, price, commission, or currency.
    const cleanEmail = String(body?.email || body?.metadata?.email || '')
      .trim()
      .toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      return NextResponse.json(
        { error: 'A valid buyer email address is required to initialize checkout.' },
        { status: 400 }
      );
    }

    const orderType = resolveOrderType(body);
    if (!orderType) {
      return NextResponse.json(
        { error: 'Missing or invalid order_type (expected product, license, or renewal).' },
        { status: 400 }
      );
    }

    const paystackSecret = process.env.PAYSTACK_SECRET_KEY;
    if (!paystackSecret) {
      return NextResponse.json(
        { error: 'Payment gateway is temporarily unavailable.' },
        { status: 500 }
      );
    }

    const dbClient = getPillar2ServerSupabase();
    if (!dbClient) {
      return NextResponse.json(
        { error: 'Server configuration is temporarily unavailable.' },
        { status: 500 }
      );
    }

    const buyerUserId = body?.user_id || body?.metadata?.user_id || null;
    const buyerName = String(body?.buyer_name || body?.metadata?.buyer_name || '').trim() || null;
    const buyerPhone = String(body?.buyer_phone || body?.metadata?.buyer_phone || '').trim() || null;
    const rawAffiliateRef = String(
      body?.affiliate_ref || body?.affiliate_code || body?.metadata?.affiliate_code || ''
    ).trim();

    let productId: string | null = null;
    let productTitle: string;
    let includeOrderBump = false;
    let expectedAmountPesewas: number;
    let expectedCommissionPesewas = 0;
    let expectedCommissionPercent = 0;
    let verifiedAffiliate: {
      id: string;
      code: string;
      email: string | null;
      fullName: string | null;
    } | null = null;

    if (orderType === 'product') {
      const requestedProductId = String(
        body?.product_id || body?.productId || body?.metadata?.product_id || ''
      ).trim();
      if (!requestedProductId) {
        return NextResponse.json(
          { error: 'A valid product_id is required to initialize product checkout.' },
          { status: 400 }
        );
      }

      const product = await findLivePillar2ProductByIdOrSlug(requestedProductId, {
        activeOnly: true,
        client: dbClient,
      });
      if (!product) {
        return NextResponse.json(
          { error: 'This product is unavailable or inactive.' },
          { status: 404 }
        );
      }
      if (!product.pricing.isValid) {
        return NextResponse.json(
          { error: 'This product does not have a valid configured price.' },
          { status: 400 }
        );
      }

      productId = product.id;
      productTitle = product.title;
      includeOrderBump = Boolean(body?.include_order_bump ?? body?.includeOrderBump);
      expectedAmountPesewas = getServerOrderTotalPesewas(product.pricing, includeOrderBump);
      expectedCommissionPesewas = product.pricing.commissionPesewas;
      expectedCommissionPercent = product.pricing.commissionPercent;

      // Validate affiliate referral code against a real active profile
      verifiedAffiliate = await resolveVerifiedAffiliateProfile(dbClient, rawAffiliateRef);
    } else if (orderType === 'license') {
      const licensePricing = getCanonicalFixedPricing('license');
      productId = 'pillar2_direct_90';
      productTitle = 'HorPal Official 1-Year Affiliate License';
      expectedAmountPesewas = licensePricing.amountPesewas;
    } else {
      const renewalPricing = getCanonicalFixedPricing('renewal');
      productId = 'pillar2_renewal_45';
      productTitle = 'HorPal 1-Year Affiliate License Renewal';
      expectedAmountPesewas = renewalPricing.amountPesewas;
    }

    // Optional server-side promo code validation
    let appliedPromoCode: string | null = null;
    let discountGhs = 0;
    const rawPromo = String(
      body?.promo_code || body?.promoCode || body?.metadata?.promo_code || ''
    )
      .trim()
      .toUpperCase();
    if (rawPromo) {
      const promoRes = await validateDiscountPromo(dbClient, {
        code: rawPromo,
        scope: 'pillar2',
        subtotalGhs: expectedAmountPesewas / 100,
      });
      if (!promoRes.valid || !promoRes.finalPesewas) {
        return NextResponse.json(
          { error: promoRes.error || 'Invalid or expired promo code.' },
          { status: 400 }
        );
      }
      appliedPromoCode = promoRes.code || rawPromo;
      discountGhs = Number(promoRes.discountGhs || 0);
      expectedAmountPesewas = promoRes.finalPesewas;
    }

    if (!Number.isInteger(expectedAmountPesewas) || expectedAmountPesewas < 100) {
      return NextResponse.json(
        { error: 'Unable to determine a valid checkout amount.' },
        { status: 400 }
      );
    }

    const prefix =
      orderType === 'license'
        ? 'HP_P2_LIC'
        : orderType === 'renewal'
        ? 'HP_P2_REN'
        : 'HP_P2_PRD';
    const txRef = `${prefix}_${Date.now()}_${Math.floor(10000 + Math.random() * 90000)}`;

    // Persist pending server-authoritative order BEFORE redirecting to Paystack
    const pendingOrder: Record<string, any> = {
      reference: txRef,
      order_type: orderType,
      product_id: productId,
      product_title: productTitle,
      include_order_bump: includeOrderBump,
      buyer_user_id: buyerUserId ? String(buyerUserId).trim() : null,
      buyer_email: cleanEmail,
      buyer_name: buyerName,
      buyer_phone: buyerPhone,
      affiliate_ref: verifiedAffiliate?.code || null,
      affiliate_user_id: verifiedAffiliate?.id || null,
      expected_amount_pesewas: expectedAmountPesewas,
      expected_currency: PILLAR2_CURRENCY,
      expected_commission_pesewas: expectedCommissionPesewas,
      expected_commission_percent: expectedCommissionPercent,
      promo_code: appliedPromoCode,
      discount_ghs: discountGhs,
      status: 'pending',
    };

    const { error: orderInsertErr } = await dbClient
      .from('pillar2_orders')
      .insert(pendingOrder);

    if (orderInsertErr) {
      if (isMissingSchemaObjectError(orderInsertErr)) {
        console.warn(
          '[paystack/initialize] pillar2_orders column/table mismatch; retrying minimal insert.'
        );
      } else {
        console.error('[paystack/initialize] failed to persist pending order:', orderInsertErr);
        return NextResponse.json(
          { error: 'Could not prepare checkout session. Please try again.' },
          { status: 500 }
        );
      }
    }

    const serverMetadata: Record<string, any> = {
      target_pillar: '2',
      order_type: orderType,
      payment_type:
        orderType === 'product'
          ? 'PRODUCT_PURCHASE'
          : orderType === 'license'
          ? 'P2_LICENSE'
          : 'P2_RENEWAL',
      product_id: productId,
      product_title: productTitle,
      include_order_bump: includeOrderBump,
      expected_amount_pesewas: expectedAmountPesewas,
      expected_currency: PILLAR2_CURRENCY,
      expected_commission_pesewas: expectedCommissionPesewas,
      affiliate_code: verifiedAffiliate?.code || '',
      promo_code: appliedPromoCode || '',
      discount_ghs: discountGhs,
      user_id: buyerUserId ? String(buyerUserId).trim() : '',
      email: cleanEmail,
      buyer_name: buyerName || '',
      buyer_phone: buyerPhone || '',
    };

    const payload: Record<string, any> = {
      email: cleanEmail,
      amount: expectedAmountPesewas,
      currency: PILLAR2_CURRENCY,
      reference: txRef,
      channels: ['card', 'mobile_money', 'bank', 'ussd', 'qr', 'bank_transfer'],
      metadata: serverMetadata,
    };

    if (body?.callback_url) {
      payload.callback_url = String(body.callback_url);
    }

    const initRes = await fetch('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${paystackSecret}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      cache: 'no-store',
    });

    const initJson = await initRes.json();

    if (!initRes.ok || !initJson?.status || !initJson?.data?.authorization_url) {
      await dbClient
        .from('pillar2_orders')
        .update({ status: 'failed', updated_at: new Date().toISOString() })
        .eq('reference', txRef);
      return NextResponse.json(
        {
          error:
            initJson?.message ||
            'Could not initialize Paystack checkout session. Please try again.',
        },
        { status: 400 }
      );
    }

    await recordCheckoutIntent(dbClient, {
      userId: buyerUserId ? String(buyerUserId).trim() : null,
      email: cleanEmail,
      fullName: buyerName,
      pillar: 'pillar2',
      itemId: productId,
      itemName: productTitle,
      amountGhs: expectedAmountPesewas / 100,
      paystackRef: initJson.data.reference || txRef,
      promoCode: appliedPromoCode,
      affiliateCode: verifiedAffiliate?.code || null,
      checkoutUrl:
        body?.callback_url ||
        (orderType === 'product' && productId
          ? `https://www.horpal.com/p/${encodeURIComponent(productId)}${verifiedAffiliate?.code ? `?ref=${encodeURIComponent(verifiedAffiliate.code)}` : ''}`
          : 'https://www.horpal.com/affiliate'),
    });

    return NextResponse.json(
      {
        success: true,
        authorization_url: initJson.data.authorization_url,
        access_code: initJson.data.access_code,
        reference: initJson.data.reference || txRef,
        expected_amount_pesewas: expectedAmountPesewas,
        expected_currency: PILLAR2_CURRENCY,
        promo_code: appliedPromoCode,
        discount_ghs: discountGhs,
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err: any) {
    console.error('[paystack/initialize] error:', err);
    return NextResponse.json(
      { error: 'Failed to initialize Paystack transaction.' },
      { status: 500 }
    );
  }
}
