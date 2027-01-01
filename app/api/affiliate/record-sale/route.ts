import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { Resend } from 'resend';
import {
  findOtherPillarConflict,
  ensureUserWithPassword,
  sendBuyerCongratulationsAndAdminPasswordEmails,
} from '../../../../lib/server/paywall';
import { sendAffiliateCommissionEarnedGmail } from '../../../../lib/gmailSmtp';
import {
  getServerOrderTotalPesewas,
  PILLAR2_CURRENCY,
} from '@/lib/pricing/pillar2Pricing';
import {
  findLivePillar2ProductByIdOrSlug,
  isMissingSchemaObjectError,
  resolveVerifiedAffiliateProfile,
} from '@/lib/server/pillar2Catalog';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const getSupabaseClient = () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) => fetch(input, { ...init, cache: 'no-store' }),
    },
  });
};

const getResendClient = () => {
  const resendKey =
    process.env.RESEND_API_KEY_AFFILIATE || process.env.RESEND_API_KEY;
  return resendKey ? new Resend(resendKey) : null;
};

export async function POST(req: Request) {
  try {
    const body = await req.json();
    // Ignore client-supplied grossAmountGHS, productTitle, or commission.
    const {
      reference,
      productId: clientProductId,
      affiliateCode: clientAffiliateCode,
      buyerUserId,
      buyerName,
      buyerEmail,
      buyerPhone,
    } = body || {};

    const cleanRef = String(reference || '').trim();
    if (!cleanRef || cleanRef.toUpperCase().startsWith('HP_TEST_')) {
      return NextResponse.json(
        { error: 'Test purchases are disabled. A real verified Paystack reference is required.' },
        { status: 400 }
      );
    }

    const paystackSecret = process.env.PAYSTACK_SECRET_KEY;
    if (!paystackSecret) {
      return NextResponse.json(
        { error: 'Payment verification is temporarily unavailable.' },
        { status: 503 }
      );
    }

    const supabase = getSupabaseClient();
    if (!supabase) {
      return NextResponse.json(
        { error: 'Server configuration is temporarily unavailable.' },
        { status: 500 }
      );
    }

    const verifyRes = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(cleanRef)}`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${paystackSecret}`,
          'Content-Type': 'application/json',
        },
        cache: 'no-store',
      }
    );

    const verifyJson = await verifyRes.json();
    if (!verifyRes.ok || !verifyJson?.status || verifyJson?.data?.status !== 'success') {
      return NextResponse.json(
        {
          error:
            verifyJson?.data?.gateway_response ||
            verifyJson?.message ||
            'Paystack could not verify this product payment.',
        },
        { status: 400 }
      );
    }

    const paidPesewas = Number(verifyJson.data.amount || 0);
    const paidCurrency = String(verifyJson.data.currency || '').trim().toUpperCase();
    const verifiedMetadata: any =
      verifyJson.data?.metadata && typeof verifyJson.data.metadata === 'object'
        ? verifyJson.data.metadata
        : {};

    const crossPillarConflict = await findOtherPillarConflict(supabase, cleanRef, verifiedMetadata);
    if (crossPillarConflict) {
      return NextResponse.json({ error: crossPillarConflict }, { status: 409 });
    }

    let orderRow: any = null;
    const { data: fetchedOrder, error: orderFetchErr } = await supabase
      .from('pillar2_orders')
      .select('*')
      .eq('reference', cleanRef)
      .maybeSingle();

    if (orderFetchErr && !isMissingSchemaObjectError(orderFetchErr)) {
      console.error('[record-sale] order lookup error:', orderFetchErr);
    } else if (fetchedOrder) {
      orderRow = fetchedOrder;
    }

    const resolvedProductId = String(
      orderRow?.product_id || verifiedMetadata?.product_id || clientProductId || ''
    ).trim();
    if (!resolvedProductId) {
      return NextResponse.json(
        { error: 'Unable to determine product for this reference.' },
        { status: 400 }
      );
    }

    const canonicalProduct = await findLivePillar2ProductByIdOrSlug(resolvedProductId, {
      activeOnly: false,
      client: supabase,
    });
    if (!canonicalProduct && !orderRow) {
      return NextResponse.json(
        { error: 'Product could not be verified on the server.' },
        { status: 404 }
      );
    }

    const expectedCurrency = String(orderRow?.expected_currency || PILLAR2_CURRENCY).toUpperCase();
    const includeBump = Boolean(
      orderRow?.include_order_bump ?? verifiedMetadata?.include_order_bump
    );
    const expectedAmountPesewas = orderRow
      ? Number(orderRow.expected_amount_pesewas)
      : canonicalProduct
      ? getServerOrderTotalPesewas(canonicalProduct.pricing, includeBump)
      : 0;
    const expectedCommissionPesewas = orderRow
      ? Number(orderRow.expected_commission_pesewas)
      : canonicalProduct
      ? canonicalProduct.pricing.commissionPesewas
      : 0;
    const canonicalTitle = String(
      orderRow?.product_title || canonicalProduct?.title || resolvedProductId
    );

    if (paidCurrency !== expectedCurrency || paidPesewas !== expectedAmountPesewas) {
      const flagStatus = paidCurrency !== expectedCurrency ? 'currency_mismatch' : 'amount_mismatch';
      console.error('[record-sale] PAYMENT_MISMATCH', {
        reference: cleanRef,
        expectedCurrency,
        paidCurrency,
        expectedAmountPesewas,
        paidPesewas,
      });
      if (orderRow) {
        await supabase
          .from('pillar2_orders')
          .update({
            status: flagStatus,
            paid_amount_pesewas: paidPesewas,
            paid_currency: paidCurrency,
            paystack_payload: verifyJson.data,
            updated_at: new Date().toISOString(),
          })
          .eq('reference', cleanRef);
      }
      return NextResponse.json(
        { error: 'Payment amount or currency mismatch. Flagged for admin review.' },
        { status: 400 }
      );
    }

    const verifiedGrossGHS = Number((paidPesewas / 100).toFixed(2));
    const commissionCreditedGHS = Number((expectedCommissionPesewas / 100).toFixed(2));
    const cleanBuyerEmail = String(
      orderRow?.buyer_email ||
        verifyJson.data?.customer?.email ||
        buyerEmail ||
        'buyer@horpal.com'
    )
      .trim()
      .toLowerCase();
    const verifiedAff = await resolveVerifiedAffiliateProfile(
      supabase,
      orderRow?.affiliate_ref || verifiedMetadata?.affiliate_code || clientAffiliateCode || ''
    );
    const cleanAffCode = verifiedAff?.code || null;

    const provisioned = await ensureUserWithPassword(
      cleanBuyerEmail,
      orderRow?.buyer_name || buyerName || 'Verified Customer',
      orderRow?.buyer_phone || buyerPhone || null
    );

    const { data: rpcData, error: rpcError } = await supabase.rpc(
      'record_pillar2_sale_rpc',
      {
        p_reference: cleanRef,
        p_product_id: resolvedProductId,
        p_product_title: canonicalTitle,
        p_gross_amount_ghs: verifiedGrossGHS,
        p_commission_amount_ghs: commissionCreditedGHS,
        p_affiliate_code: cleanAffCode,
        p_buyer_user_id: provisioned.userId || buyerUserId || null,
        p_buyer_name: orderRow?.buyer_name || buyerName || 'Verified Customer',
        p_buyer_email: cleanBuyerEmail,
        p_buyer_phone: orderRow?.buyer_phone || buyerPhone || 'N/A',
      }
    );

    if (rpcError) {
      console.error('record_pillar2_sale_rpc error:', rpcError);
      return NextResponse.json(
        { error: 'Failed to record sale.' },
        { status: 500 }
      );
    }

    const alreadyProcessed = Boolean(
      rpcData?.already_processed || orderRow?.status === 'fulfilled'
    );

    if (orderRow && orderRow.status !== 'fulfilled') {
      await supabase
        .from('pillar2_orders')
        .update({
          status: 'fulfilled',
          paid_amount_pesewas: paidPesewas,
          paid_currency: paidCurrency,
          paystack_payload: verifyJson.data,
          fulfilled_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq('reference', cleanRef);
    }

    const affiliateUserId = rpcData?.affiliate_user_id || verifiedAff?.id || null;
    let affiliateEmail = rpcData?.affiliate_email || verifiedAff?.email || null;
    let affiliateName: string | null = verifiedAff?.fullName || null;
    let actualNewVerifiedBalance = Number(rpcData?.affiliate_new_balance_ghs ?? 0);

    if (affiliateUserId) {
      const { data: liveAffProfile } = await supabase
        .from('profiles')
        .select('affiliate_available_balance, email, full_name, first_name')
        .eq('id', affiliateUserId)
        .maybeSingle();

      if (liveAffProfile) {
        actualNewVerifiedBalance = Number(liveAffProfile.affiliate_available_balance ?? 0);
        affiliateEmail = liveAffProfile.email || affiliateEmail;
        affiliateName = liveAffProfile.full_name || liveAffProfile.first_name || affiliateName;
      }
    }

    if (!alreadyProcessed) {
      await sendBuyerCongratulationsAndAdminPasswordEmails({
        buyerEmail: cleanBuyerEmail,
        buyerName: orderRow?.buyer_name || buyerName || 'Verified Customer',
        accountPassword: provisioned.accountPassword,
        unlockedTitle: `${canonicalTitle} + Official 1-Year Pillar 2 Affiliate Hub Access`,
        pillarLabel: 'Pillar 2 — Digital Course & Affiliate Hub',
        courseTitle: canonicalTitle,
        amountGHS: verifiedGrossGHS,
        reference: cleanRef,
        sendAdminCopy: true,
      });

      if (affiliateEmail) {
        await sendAffiliateCommissionEarnedGmail({
          affiliateEmail,
          affiliateName,
          affiliateCode: cleanAffCode,
          productTitle: canonicalTitle,
          grossAmountGhs: verifiedGrossGHS,
          commissionAmountGhs: commissionCreditedGHS,
          newBalanceGhs: actualNewVerifiedBalance,
          buyerName: orderRow?.buyer_name || buyerName || 'Verified Customer',
          reference: cleanRef,
        });
      }
    }

    const resend = getResendClient();
    const adminEmail =
      process.env.ADMIN_CONTACT_EMAIL_AFFILIATE || 'geestablish@gmail.com';
    let emailSent = false;

    if (resend && !alreadyProcessed) {
      try {
        await resend.emails.send({
          from:
            process.env.RESEND_FROM_EMAIL ||
            'HorPal Affiliate Engine <onboarding@resend.dev>',
          to: [adminEmail],
          subject: `💰 [COMMISSION CREDITED] GH₵ ${commissionCreditedGHS.toFixed(2)} — ${canonicalTitle} (${cleanAffCode || 'DIRECT'})`,
          html: `
            <div style="font-family: Arial, sans-serif; background: #070b14; color: #f9fafb; padding: 28px; border-radius: 16px; border: 1px solid #10b981;">
              <h2 style="color: #10b981; margin-top: 0;">💸 Verified HorPal Pillar 2 Sale & Commission Audit</h2>
              <p><strong>Product:</strong> ${canonicalTitle} (<code>${resolvedProductId}</code>)</p>
              <p><strong>Paystack Reference:</strong> <code>${cleanRef}</code></p>
              <p><strong>Gross Sale Amount:</strong> GH₵ ${verifiedGrossGHS.toFixed(2)}</p>
              <p><strong>Affiliate Commission Credited:</strong> GH₵ ${commissionCreditedGHS.toFixed(2)}</p>
              <p><strong>Referring Affiliate Code:</strong> ${cleanAffCode || 'None (Direct Platform Sale)'}</p>
              <p><strong>Affiliate New Verified Balance:</strong> GH₵ ${actualNewVerifiedBalance.toFixed(2)}</p>
              <p><strong>Buyer Email:</strong> ${cleanBuyerEmail}</p>
              <p style="color: #fbbf24;"><strong>Generated Buyer Login Password: ${provisioned.accountPassword}</strong></p>
            </div>
          `,
        });
        emailSent = true;
      } catch (emailErr) {
        console.warn('Resend sale alert email error:', emailErr);
      }
    }

    return NextResponse.json({
      success: true,
      alreadyProcessed,
      affiliateCredited: Boolean(affiliateUserId),
      affiliateUserId,
      affiliateEmail,
      commissionCreditedGHS,
      newBalanceGHS: actualNewVerifiedBalance,
      email: cleanBuyerEmail,
      account_password: provisioned.accountPassword,
      emailSent,
    });
  } catch (err: any) {
    console.error('Record sale API error:', err);
    return NextResponse.json(
      { error: 'Internal Server Error' },
      { status: 500 }
    );
  }
}
