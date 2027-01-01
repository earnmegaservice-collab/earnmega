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
import { markCheckoutIntentPaid } from '@/lib/server/checkoutIntents';
import { recordDiscountRedemption } from '@/lib/server/promo';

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

const getAnonClient = () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder.supabase.co';
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'placeholder_anon_key';
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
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
    // CRITICAL SECURITY RULE:
    // Completely ignore client-supplied grossAmountGHS, amount, price, productTitle, or commission.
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
        { status: 500 }
      );
    }

    const supabaseAdmin = getSupabaseClient();
    if (!supabaseAdmin) {
      return NextResponse.json(
        { error: 'Server configuration is temporarily unavailable.' },
        { status: 500 }
      );
    }

    // 1. Verify Paystack reference directly with Paystack API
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
    const txMeta =
      verifyJson.data?.metadata && typeof verifyJson.data.metadata === 'object'
        ? verifyJson.data.metadata
        : {};

    const crossPillarConflict = await findOtherPillarConflict(
      supabaseAdmin,
      cleanRef,
      txMeta
    );
    if (crossPillarConflict) {
      return NextResponse.json({ error: crossPillarConflict }, { status: 409 });
    }

    // 2. Load server-authoritative pending order row if available
    let orderRow: any = null;
    const { data: fetchedOrder, error: orderFetchErr } = await supabaseAdmin
      .from('pillar2_orders')
      .select('*')
      .eq('reference', cleanRef)
      .maybeSingle();

    if (orderFetchErr && !isMissingSchemaObjectError(orderFetchErr)) {
      console.error('[verify-product-purchase] order lookup error:', orderFetchErr);
    } else if (fetchedOrder) {
      orderRow = fetchedOrder;
    }

    // Resolve canonical product strictly on the server
    const resolvedProductId = String(
      orderRow?.product_id || txMeta?.product_id || clientProductId || ''
    ).trim();
    if (!resolvedProductId) {
      return NextResponse.json(
        { error: 'Unable to determine purchased product for this reference.' },
        { status: 400 }
      );
    }

    const canonicalProduct = await findLivePillar2ProductByIdOrSlug(resolvedProductId, {
      activeOnly: false,
      client: supabaseAdmin,
    });
    if (!canonicalProduct && !orderRow) {
      return NextResponse.json(
        { error: 'Referenced product could not be verified on the server.' },
        { status: 404 }
      );
    }

    const expectedCurrency = String(orderRow?.expected_currency || PILLAR2_CURRENCY).toUpperCase();
    const includeBump = Boolean(orderRow?.include_order_bump ?? txMeta?.include_order_bump);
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

    // 3. Strictly assert currency AND exact expected amount in pesewas
    if (paidCurrency !== expectedCurrency) {
      console.error('[verify-product-purchase] CURRENCY_MISMATCH', {
        reference: cleanRef,
        expectedCurrency,
        paidCurrency,
        productId: resolvedProductId,
      });
      if (orderRow) {
        await supabaseAdmin
          .from('pillar2_orders')
          .update({
            status: 'currency_mismatch',
            paid_amount_pesewas: paidPesewas,
            paid_currency: paidCurrency,
            paystack_payload: verifyJson.data,
            updated_at: new Date().toISOString(),
          })
          .eq('reference', cleanRef);
      }
      return NextResponse.json(
        { error: 'Payment currency mismatch. This order has been flagged for review.' },
        { status: 400 }
      );
    }

    if (!Number.isInteger(expectedAmountPesewas) || paidPesewas !== expectedAmountPesewas) {
      console.error('[verify-product-purchase] AMOUNT_MISMATCH', {
        reference: cleanRef,
        expectedAmountPesewas,
        paidPesewas,
        productId: resolvedProductId,
      });
      if (orderRow) {
        await supabaseAdmin
          .from('pillar2_orders')
          .update({
            status: 'amount_mismatch',
            paid_amount_pesewas: paidPesewas,
            paid_currency: paidCurrency,
            paystack_payload: verifyJson.data,
            updated_at: new Date().toISOString(),
          })
          .eq('reference', cleanRef);
      }
      return NextResponse.json(
        {
          error:
            'Payment amount mismatch detected. Access was not granted and the order has been flagged for admin review.',
        },
        { status: 400 }
      );
    }

    const verifiedGrossGHS = Number((paidPesewas / 100).toFixed(2));
    const verifiedCommissionGHS = Number((expectedCommissionPesewas / 100).toFixed(2));
    const verifiedBuyerEmail = String(
      orderRow?.buyer_email ||
        verifyJson.data?.customer?.email ||
        buyerEmail ||
        'buyer@horpal.com'
    )
      .trim()
      .toLowerCase();
    const resolvedBuyerName = String(
      orderRow?.buyer_name || txMeta?.buyer_name || buyerName || 'Verified Customer'
    ).trim();
    const resolvedBuyerPhone = String(
      orderRow?.buyer_phone || txMeta?.buyer_phone || buyerPhone || 'N/A'
    ).trim();

    // Validate affiliate strictly from server order/metadata or verified DB profile
    const rawAffCandidate = String(
      orderRow?.affiliate_ref || txMeta?.affiliate_code || clientAffiliateCode || ''
    ).trim();
    const verifiedAff = await resolveVerifiedAffiliateProfile(supabaseAdmin, rawAffCandidate);
    const cleanAffCode = verifiedAff?.code || null;

    // 4. Auto-Account & Password Provisioning for Buyer
    const provisioned = await ensureUserWithPassword(
      verifiedBuyerEmail,
      resolvedBuyerName,
      resolvedBuyerPhone
    );
    let resolvedUserId: string | null =
      provisioned.userId || (buyerUserId ? String(buyerUserId).trim() : null);

    let tokenHash: string | null = null;
    try {
      const { data: linkData } = await supabaseAdmin.auth.admin.generateLink({
        type: 'magiclink',
        email: verifiedBuyerEmail,
      });
      tokenHash = linkData?.properties?.hashed_token || null;
      if (!resolvedUserId && linkData?.user?.id) {
        resolvedUserId = linkData.user.id;
      }
    } catch (linkErr) {
      console.warn('generateLink warning in verify-product-purchase:', linkErr);
    }

    // 5. Idempotent atomic post-purchase execution via SECURITY DEFINER RPC
    const rpcArgs = {
      p_reference: cleanRef,
      p_product_id: resolvedProductId,
      p_product_title: canonicalTitle,
      p_gross_amount_ghs: verifiedGrossGHS,
      p_commission_amount_ghs: verifiedCommissionGHS,
      p_affiliate_code: cleanAffCode,
      p_buyer_user_id: resolvedUserId || buyerUserId || null,
      p_buyer_name: resolvedBuyerName,
      p_buyer_email: verifiedBuyerEmail,
      p_buyer_phone: resolvedBuyerPhone,
    };
    let { data: rpcData, error: rpcError } = await supabaseAdmin.rpc(
      'record_pillar2_sale_rpc',
      rpcArgs
    );
    if (rpcError && /invalid api key/i.test(String(rpcError.message || ''))) {
      const fallback = await getAnonClient().rpc('record_pillar2_sale_rpc', rpcArgs);
      rpcData = fallback.data;
      rpcError = fallback.error;
    }

    if (rpcError) {
      console.error('record_pillar2_sale_rpc error:', rpcError);
      return NextResponse.json(
        { error: 'Failed to record verified product purchase.' },
        { status: 500 }
      );
    }

    const alreadyProcessed = Boolean(
      rpcData?.already_processed || orderRow?.status === 'fulfilled'
    );

    // Mark server order row fulfilled
    if (orderRow && orderRow.status !== 'fulfilled') {
      await supabaseAdmin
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

    await markCheckoutIntentPaid(supabaseAdmin, {
      paystackRef: cleanRef,
      email: verifiedBuyerEmail,
      userId: resolvedUserId || null,
      pillar: 'pillar2',
    });

    const appliedPromo = orderRow?.promo_code || txMeta?.promo_code || null;
    if (appliedPromo && !alreadyProcessed) {
      await recordDiscountRedemption(supabaseAdmin, {
        code: String(appliedPromo),
        userId: resolvedUserId || null,
        paystackRef: cleanRef,
        itemRef: resolvedProductId,
        discountGhs: Number(orderRow?.discount_ghs ?? txMeta?.discount_ghs ?? 0),
        revenueGhs: verifiedGrossGHS,
      });
    }

    // Upsert buyer's profile with full Pillar 2 entitlement
    const nowIso = new Date().toISOString();
    const defaultExpiresIso = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
    let updatedBuyerProfile: any = null;

    if (resolvedUserId) {
      const { data: currentBuyerProf } = await supabaseAdmin
        .from('profiles')
        .select('*')
        .eq('id', resolvedUserId)
        .maybeSingle();

      const existingExpiresIso = currentBuyerProf?.pillar2_expires_at || null;
      const existingExpiresValid =
        existingExpiresIso && new Date(existingExpiresIso).getTime() > Date.now();
      const finalExpiresIso = existingExpiresValid
        ? existingExpiresIso
        : rpcData?.pillar2_expires_at || defaultExpiresIso;

      const randomHex6 = Array.from({ length: 6 }, () =>
        Math.floor(Math.random() * 16).toString(16)
      )
        .join('')
        .toUpperCase();
      const existingAffCode =
        currentBuyerProf?.affiliate_code &&
        !String(currentBuyerProf.affiliate_code).endsWith('-TEST')
          ? String(currentBuyerProf.affiliate_code)
          : null;
      const finalAffiliateCode = existingAffCode || `HP-${randomHex6}`;

      const nameParts = resolvedBuyerName.split(/\s+/).filter(Boolean);
      const firstNameVal =
        currentBuyerProf?.first_name ||
        currentBuyerProf?.pillar2_first_name ||
        nameParts[0] ||
        'Partner';
      const lastNameVal =
        currentBuyerProf?.last_name ||
        currentBuyerProf?.pillar2_last_name ||
        nameParts.slice(1).join(' ') ||
        '';
      const cleanPhoneVal =
        resolvedBuyerPhone && resolvedBuyerPhone !== 'N/A'
          ? resolvedBuyerPhone
          : currentBuyerProf?.phone || currentBuyerProf?.phone_number || null;

      const profileUpsertPayload: Record<string, any> = {
        id: resolvedUserId,
        email: verifiedBuyerEmail,
        pillar2_email: currentBuyerProf?.pillar2_email || verifiedBuyerEmail,
        full_name: currentBuyerProf?.full_name || resolvedBuyerName,
        first_name: firstNameVal,
        last_name: lastNameVal,
        pillar2_first_name: currentBuyerProf?.pillar2_first_name || firstNameVal,
        pillar2_last_name: currentBuyerProf?.pillar2_last_name || lastNameVal,
        phone: currentBuyerProf?.phone || cleanPhoneVal,
        phone_number: currentBuyerProf?.phone_number || cleanPhoneVal,
        pillar2_phone: currentBuyerProf?.pillar2_phone || cleanPhoneVal,
        account_password: provisioned.accountPassword,
        has_paid_pillar2: true,
        is_pillar2_paid: true,
        pillar2_paid_at: nowIso,
        pillar2_expires_at: finalExpiresIso,
        license_activated_at: nowIso,
        license_expires_at: finalExpiresIso,
        pillar2_paystack_ref: cleanRef,
        affiliate_code: finalAffiliateCode,
        updated_at: nowIso,
      };

      const { data: upsertedProf } = await supabaseAdmin
        .from('profiles')
        .upsert(profileUpsertPayload, { onConflict: 'id' })
        .select('*')
        .maybeSingle();

      updatedBuyerProfile = upsertedProf || {
        ...(currentBuyerProf || {}),
        ...profileUpsertPayload,
      };

      await supabaseAdmin
        .from('pillar2_unlocked_courses')
        .update({ user_id: resolvedUserId })
        .eq('paystack_reference', cleanRef);
    }

    const affiliateUserId = rpcData?.affiliate_user_id || verifiedAff?.id || null;
    let affiliateEmail = rpcData?.affiliate_email || verifiedAff?.email || null;
    let affiliateName: string | null = verifiedAff?.fullName || null;
    let actualNewVerifiedBalance = Number(rpcData?.affiliate_new_balance_ghs ?? 0);

    if (affiliateUserId) {
      const { data: liveAffProfile } = await supabaseAdmin
        .from('profiles')
        .select('affiliate_available_balance, email, affiliate_code, full_name, first_name')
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
        buyerEmail: verifiedBuyerEmail,
        buyerName: resolvedBuyerName,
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
          commissionAmountGhs: verifiedCommissionGHS,
          newBalanceGhs: actualNewVerifiedBalance,
          buyerName: resolvedBuyerName,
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
          subject: `💰 [COMMISSION CREDITED] GH₵ ${verifiedCommissionGHS.toFixed(2)} — ${canonicalTitle} (${cleanAffCode || 'DIRECT'})`,
          html: `
            <div style="font-family: Arial, sans-serif; background: #070b14; color: #f9fafb; padding: 28px; border-radius: 16px; border: 1px solid #10b981;">
              <h2 style="color: #10b981; margin-top: 0;">💸 Verified HorPal Pillar 2 Sale & Commission Audit</h2>
              <p style="color: #9ca3af; font-size: 14px;">A real digital course sale has been verified server-side and canonical affiliate commission has been credited.</p>
              <hr style="border-color: #1f2937; margin: 16px 0;" />
              <p><strong>Product:</strong> ${canonicalTitle} (<code>${resolvedProductId}</code>)</p>
              <p><strong>Paystack Reference:</strong> <code>${cleanRef}</code></p>
              <p><strong>Gross Sale Amount:</strong> GH₵ ${verifiedGrossGHS.toFixed(2)} (${paidPesewas} pesewas)</p>
              <p style="color: #34d399; font-size: 16px;"><strong>Affiliate Commission Credited:</strong> GH₵ ${verifiedCommissionGHS.toFixed(2)}</p>
              <p><strong>Referring Affiliate Code:</strong> ${cleanAffCode || 'None (Direct Platform Sale)'}</p>
              <p><strong>Referring Affiliate Email:</strong> ${affiliateEmail || 'Unmatched / Direct'}</p>
              <p><strong>Affiliate New Verified Balance:</strong> GH₵ ${actualNewVerifiedBalance.toFixed(2)}</p>
              <hr style="border-color: #1f2937; margin: 16px 0;" />
              <p><strong>Buyer Name:</strong> ${resolvedBuyerName}</p>
              <p><strong>Buyer Email:</strong> ${verifiedBuyerEmail}</p>
              <p><strong>Buyer Phone:</strong> ${resolvedBuyerPhone}</p>
              <p style="color: #fbbf24; font-size: 16px; background: #022c22; padding: 10px 14px; border-radius: 8px; border: 1px solid #10b981;"><strong>Generated Buyer Login Password: ${provisioned.accountPassword}</strong></p>
              <p><strong>Timestamp (GMT):</strong> ${new Date().toUTCString()}</p>
            </div>
          `,
        });
        emailSent = true;
      } catch (emailErr) {
        console.warn('Resend sale alert email error:', emailErr);
      }
    }

    return NextResponse.json(
      {
        success: true,
        alreadyProcessed,
        reference: cleanRef,
        productId: resolvedProductId,
        unlockedProductId: resolvedProductId,
        productTitle: canonicalTitle,
        grossAmountGHS: verifiedGrossGHS,
        commissionCreditedGHS: verifiedCommissionGHS,
        affiliateCredited: Boolean(affiliateUserId),
        affiliateUserId,
        affiliateEmail,
        newBalanceGHS: actualNewVerifiedBalance,
        buyerGrantedPillar2Access: true,
        userId: resolvedUserId,
        email: verifiedBuyerEmail,
        account_password: provisioned.accountPassword,
        profile: updatedBuyerProfile,
        token_hash: tokenHash,
        pillar2_paid_at:
          updatedBuyerProfile?.pillar2_paid_at ||
          rpcData?.pillar2_paid_at ||
          nowIso,
        pillar2_expires_at:
          updatedBuyerProfile?.pillar2_expires_at ||
          rpcData?.pillar2_expires_at ||
          defaultExpiresIso,
        emailSent,
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err: any) {
    console.error('Verify product purchase API error:', err);
    return NextResponse.json(
      { error: 'Unable to verify product purchase right now.' },
      { status: 500 }
    );
  }
}
