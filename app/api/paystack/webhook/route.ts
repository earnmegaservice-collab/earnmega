import { NextResponse } from 'next/server';
import crypto from 'crypto';
import type { User } from '@supabase/supabase-js';
import {
  bindVerifiedPayment,
  ensureUserWithPassword,
  findOtherPillarConflict,
  getAdminClient,
  PaywallError,
  PaystackTx,
  PillarNumber,
  resolvePillarPriceWithPromo,
  sendBuyerCongratulationsAndAdminPasswordEmails,
} from '@/lib/server/paywall';
import { sendAffiliateCommissionEarnedGmail } from '@/lib/gmailSmtp';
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

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const reference = searchParams.get('reference') || searchParams.get('trxref');

  if (reference) {
    return NextResponse.redirect(new URL(`/?payment_ref=${reference}`, req.url));
  }

  return NextResponse.json({ status: 'ok' });
}

export async function POST(req: Request) {
  try {
    const rawBody = await req.text();
    const secret = process.env.PAYSTACK_SECRET_KEY || '';
    const signature = req.headers.get('x-paystack-signature');

    if (!secret || secret === 'sk_test_placeholder') {
      return NextResponse.json({ error: 'Paystack webhook secret not configured' }, { status: 503 });
    }

    const expectedHash = crypto.createHmac('sha512', secret).update(rawBody).digest('hex');
    const sigBuf = signature ? Buffer.from(signature, 'utf8') : null;
    const expBuf = Buffer.from(expectedHash, 'utf8');

    if (!sigBuf || sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return NextResponse.json({ error: 'Invalid Paystack signature' }, { status: 401 });
    }

    const admin = getAdminClient();
    const event = JSON.parse(rawBody);

    if (event.event === 'charge.success') {
      const data = event.data;
      if (data?.status && data.status !== 'success') {
        return NextResponse.json({ status: 'ignored_non_success' }, { status: 200 });
      }

      const reference = String(data.reference || '').trim();
      const paidPesewas = Number(data.amount || 0);
      const paidCurrency = String(data.currency || '').trim().toUpperCase();
      const amountGHS = Number((paidPesewas / 100).toFixed(2));
      const customerEmail = data.customer?.email
        ? String(data.customer.email).trim().toLowerCase()
        : '';
      const metadata =
        data.metadata && typeof data.metadata === 'object' ? data.metadata : {};

      const paymentType = String(metadata.payment_type || '').toUpperCase();
      const userId = metadata.user_id ? String(metadata.user_id).trim() : null;

      // STRICTLY ISOLATED PILLAR 4 (HorPal Services) webhook fulfillment
      if (metadata.pillar === 'pillar4_services' || paymentType === 'PILLAR4_SERVICE_ORDER') {
        const { data: p4Order } = await admin
          .from('service_orders')
          .select('*')
          .eq('paystack_reference', reference)
          .maybeSingle();

        if (!p4Order) {
          return NextResponse.json({ status: 'p4_order_not_found' }, { status: 200 });
        }
        if (p4Order.payment_status === 'paid') {
          return NextResponse.json({ status: 'p4_already_paid' }, { status: 200 });
        }

        const expectedPesewas = Math.round(Number(p4Order.total_ghs) * 100);
        if (paidCurrency !== 'GHS' || paidPesewas < expectedPesewas) {
          console.error('[webhook] P4 amount/currency mismatch', { reference, paidPesewas, expectedPesewas, paidCurrency });
          return NextResponse.json({ status: 'p4_mismatch' }, { status: 200 });
        }

        const startPin = p4Order.start_pin || String(crypto.randomInt(1000, 9999));
        const completionPin = p4Order.completion_pin || String(crypto.randomInt(1000, 9999));

        await admin
          .from('service_orders')
          .update({
            payment_status: 'paid',
            paid_at: data.paid_at || new Date().toISOString(),
            fulfillment_status: p4Order.intake_completed ? 'matching_pro' : 'awaiting_intake',
            start_pin: startPin,
            completion_pin: completionPin,
            updated_at: new Date().toISOString(),
          })
          .eq('id', p4Order.id);

        await markCheckoutIntentPaid(admin, {
          paystackRef: reference,
          email: p4Order.customer_email,
          userId: p4Order.customer_id,
          pillar: 'pillar4',
        });
        if (p4Order.promo_code) {
          await recordDiscountRedemption(admin, {
            code: p4Order.promo_code,
            userId: p4Order.customer_id,
            paystackRef: reference,
            itemRef: p4Order.service_slug || p4Order.bundle_slug || 'pillar4_service',
            discountGhs: Number(p4Order.discount_ghs || 0),
            revenueGhs: Number(p4Order.total_ghs || 0),
          });
        }

        return NextResponse.json({ status: 'p4_verified' }, { status: 200 });
      }

      // Check server-authoritative pillar2_orders row (if exists)
      let orderRow: any = null;
      const { data: fetchedOrder, error: orderFetchErr } = await admin
        .from('pillar2_orders')
        .select('*')
        .eq('reference', reference)
        .maybeSingle();
      if (orderFetchErr && !isMissingSchemaObjectError(orderFetchErr)) {
        console.error('[webhook] order lookup error:', orderFetchErr);
      } else if (fetchedOrder) {
        orderRow = fetchedOrder;
      }

      if (orderRow?.status === 'fulfilled') {
        return NextResponse.json({ status: 'already_processed' }, { status: 200 });
      }

      // Idempotency checks across existing ledgers
      const { data: existingTx } = await admin
        .from('wallet_transactions')
        .select('id')
        .eq('reference', reference)
        .in('status', ['completed', 'verified', 'VERIFIED'])
        .maybeSingle();

      if (existingTx) {
        return NextResponse.json({ status: 'already_processed' }, { status: 200 });
      }

      const { data: existingP2Sale } = await admin
        .from('pillar2_sales')
        .select('id')
        .eq('paystack_reference', reference)
        .maybeSingle();

      if (existingP2Sale) {
        return NextResponse.json({ status: 'already_processed' }, { status: 200 });
      }

      const { data: existingSale } = await admin
        .from('affiliate_sales')
        .select('id')
        .eq('paystack_reference', reference)
        .in('status', ['completed', 'verified', 'VERIFIED'])
        .maybeSingle();

      if (existingSale) {
        return NextResponse.json({ status: 'already_processed' }, { status: 200 });
      }

      const flagOrderMismatch = async (reason: 'amount_mismatch' | 'currency_mismatch') => {
        console.error(`[webhook] ${reason.toUpperCase()}`, {
          reference,
          expectedPesewas: orderRow?.expected_amount_pesewas,
          paidPesewas,
          expectedCurrency: orderRow?.expected_currency || PILLAR2_CURRENCY,
          paidCurrency,
        });
        if (orderRow) {
          await admin
            .from('pillar2_orders')
            .update({
              status: reason,
              paid_amount_pesewas: paidPesewas,
              paid_currency: paidCurrency,
              paystack_payload: data,
              updated_at: new Date().toISOString(),
            })
            .eq('reference', reference);
        }
      };

      const resolveVerifiedUser = async (): Promise<User | null> => {
        if (!userId) return null;
        const { data: profRow } = await admin
          .from('profiles')
          .select('id, email')
          .eq('id', userId)
          .maybeSingle();
        if (!profRow?.id) return null;
        return { id: profRow.id, email: profRow.email || customerEmail } as User;
      };

      const bindPillarWebhook = async (pillar: PillarNumber) => {
        if (pillar === 2 && orderRow) {
          const expectedCurrency = String(orderRow.expected_currency || PILLAR2_CURRENCY).toUpperCase();
          if (paidCurrency !== expectedCurrency) {
            await flagOrderMismatch('currency_mismatch');
            return;
          }
          if (paidPesewas !== Number(orderRow.expected_amount_pesewas)) {
            await flagOrderMismatch('amount_mismatch');
            return;
          }
        }

        const txFromWebhook: PaystackTx = {
          reference,
          amountPesewas: paidPesewas,
          currency: paidCurrency || 'GHS',
          email: customerEmail,
          metadata,
          paidAt: data.paid_at || null,
        };
        try {
          const { price, appliedPromoCode, discountGhs } = await resolvePillarPriceWithPromo(admin, pillar, txFromWebhook);
          const provisioned = await ensureUserWithPassword(
            customerEmail,
            metadata?.buyer_name || metadata?.full_name || null,
            metadata?.buyer_phone || metadata?.phone || null
          );
          const targetUser =
            (await resolveVerifiedUser()) ||
            (provisioned.userId
              ? ({ id: provisioned.userId, email: provisioned.email } as User)
              : null);
          await bindVerifiedPayment(admin, pillar, txFromWebhook, price, targetUser);
          await markCheckoutIntentPaid(admin, {
            paystackRef: reference,
            email: customerEmail,
            userId: targetUser?.id ?? null,
            pillar: `pillar${pillar}`,
          });
          if (appliedPromoCode) {
            await recordDiscountRedemption(admin, {
              code: appliedPromoCode,
              userId: targetUser?.id ?? null,
              paystackRef: reference,
              itemRef: `pillar${pillar}`,
              discountGhs,
              revenueGhs: price.amountGhs,
            });
          }

          if (pillar === 2 && orderRow) {
            await admin
              .from('pillar2_orders')
              .update({
                status: 'fulfilled',
                paid_amount_pesewas: paidPesewas,
                paid_currency: paidCurrency,
                paystack_payload: data,
                fulfilled_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              })
              .eq('reference', reference);
          }

          await sendBuyerCongratulationsAndAdminPasswordEmails({
            buyerEmail: provisioned.email || customerEmail,
            buyerName: metadata?.buyer_name || metadata?.full_name || null,
            accountPassword: provisioned.accountPassword,
            unlockedTitle:
              pillar === 1
                ? 'HorPal Global Chat & Live Arena Lifetime Pass'
                : pillar === 2
                ? price.amountGhs >= 90
                  ? 'HorPal Official 1-Year Affiliate License'
                  : 'HorPal 1-Year Affiliate License Renewal'
                : `HorPal AI Studio (${String(price.tier || 'Weekly').toUpperCase()} Pass)`,
            pillarLabel: `Pillar ${pillar}`,
            amountGHS: price.amountGhs,
            reference,
            sendAdminCopy: true,
          });
        } catch (err) {
          if (err instanceof PaywallError && err.status === 409) {
            console.warn('[webhook] pillar binding conflict ignored:', err.message);
            return;
          }
          throw err;
        }
      };

      // Fulfillment routing
      if (paymentType === 'P1_REGISTRATION' || paymentType === 'P1_UPGRADE') {
        const targetTier = String(metadata.target_tier || 'FREE').toUpperCase();
        const isPro = targetTier === 'PRO' || targetTier === 'PREMIUM';
        const isPremium = targetTier === 'PREMIUM';

        const now = new Date();
        let expiresAt: Date | null = null;
        if (targetTier === 'PRO') {
          expiresAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
        } else if (targetTier === 'PREMIUM') {
          expiresAt = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000);
        }

        const tierPayload = {
          subscription_tier: targetTier.toLowerCase(),
          is_pro: isPro,
          is_premium: isPremium,
          subscription_started_at: now.toISOString(),
          subscription_expires_at: expiresAt ? expiresAt.toISOString() : null,
        };

        if (userId) {
          const { error: upErr } = await admin.from('profiles').update(tierPayload).eq('id', userId);
          if (upErr) {
            await admin.from('profiles').update({ subscription_tier: targetTier.toLowerCase() }).eq('id', userId);
          }
        } else if (customerEmail) {
          const { error: upErr } = await admin.from('profiles').update(tierPayload).eq('email', customerEmail);
          if (upErr) {
            await admin.from('profiles').update({ subscription_tier: targetTier.toLowerCase() }).eq('email', customerEmail);
          }
        }
      }
      else if (paymentType === 'GLOBAL_CHAT_PASS' || paymentType === 'P1_LIFETIME_PASS') {
        await bindPillarWebhook(1);
      }
      else if (paymentType === 'COIN_PURCHASE') {
        if (userId) {
          const coinsAmount = Number(metadata.coins_amount || 0);
          const { data: prof } = await admin.from('profiles').select('coin_balance, coins').eq('id', userId).maybeSingle();
          if (prof) {
            const currentCoins = prof.coins || prof.coin_balance || 0;
            const newTotal = currentCoins + coinsAmount;
            const { error: coinErr } = await admin.from('profiles').update({ coin_balance: newTotal, coins: newTotal }).eq('id', userId);
            if (coinErr) {
              await admin.from('profiles').update({ coins: newTotal }).eq('id', userId);
            }
          }
        }
      }
      else if (
        orderRow?.order_type === 'license' ||
        orderRow?.order_type === 'renewal' ||
        paymentType === 'P2_LICENSE' ||
        paymentType === 'P2_RENEWAL' ||
        paymentType.startsWith('PILLAR2')
      ) {
        await bindPillarWebhook(2);
      }
      else if (paymentType.startsWith('PILLAR3') || paymentType.startsWith('P3_')) {
        await bindPillarWebhook(3);
      }
      else if (paymentType === 'WALLET_DEPOSIT') {
        if (userId) {
          const { data: prof } = await admin.from('profiles').select('affiliate_available_balance').eq('id', userId).maybeSingle();
          if (prof) {
            const currentBal = Number(prof.affiliate_available_balance || 0);
            const nextBal = Number((currentBal + amountGHS).toFixed(2));
            await admin.from('profiles').update({
              affiliate_available_balance: nextBal,
              updated_at: new Date().toISOString(),
            }).eq('id', userId);

            await admin.from('wallet_transactions').insert({
              user_id: userId,
              reference,
              type: 'deposit',
              amount: amountGHS,
              status: 'completed',
              created_at: new Date().toISOString(),
            });
          }
        }
      }
      else if (orderRow?.order_type === 'product' || paymentType === 'PRODUCT_PURCHASE') {
        const conflict = await findOtherPillarConflict(admin, reference, metadata);
        if (conflict) {
          return NextResponse.json({ status: 'cross_pillar_conflict' }, { status: 200 });
        }

        const resolvedProductId = String(orderRow?.product_id || metadata.product_id || '').trim();
        if (!resolvedProductId) {
          return NextResponse.json({ status: 'missing_product' }, { status: 200 });
        }

        const canonicalProduct = await findLivePillar2ProductByIdOrSlug(resolvedProductId, {
          activeOnly: false,
          client: admin,
        });
        if (!canonicalProduct && !orderRow) {
          console.error('[webhook] product not found:', resolvedProductId);
          return NextResponse.json({ status: 'product_not_found' }, { status: 200 });
        }

        const expectedCurrency = String(orderRow?.expected_currency || PILLAR2_CURRENCY).toUpperCase();
        const includeBump = Boolean(orderRow?.include_order_bump ?? metadata.include_order_bump);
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

        if (paidCurrency !== expectedCurrency) {
          await flagOrderMismatch('currency_mismatch');
          return NextResponse.json({ status: 'currency_mismatch_flagged' }, { status: 200 });
        }
        if (paidPesewas !== expectedAmountPesewas) {
          await flagOrderMismatch('amount_mismatch');
          return NextResponse.json({ status: 'amount_mismatch_flagged' }, { status: 200 });
        }

        const verifiedGrossGHS = Number((paidPesewas / 100).toFixed(2));
        const verifiedCommissionGHS = Number((expectedCommissionPesewas / 100).toFixed(2));
        const buyerEmail = String(orderRow?.buyer_email || customerEmail || 'buyer@horpal.com')
          .trim()
          .toLowerCase();
        const buyerName = String(
          orderRow?.buyer_name || metadata.buyer_name || 'Verified Customer'
        ).trim();
        const buyerPhone = String(orderRow?.buyer_phone || metadata.buyer_phone || 'N/A').trim();

        const verifiedAff = await resolveVerifiedAffiliateProfile(
          admin,
          orderRow?.affiliate_ref || metadata.affiliate_code || ''
        );

        const provisioned = await ensureUserWithPassword(buyerEmail, buyerName, buyerPhone);

        const { data: rpcData, error: rpcError } = await admin.rpc(
          'record_pillar2_sale_rpc',
          {
            p_reference: reference,
            p_product_id: resolvedProductId,
            p_product_title: canonicalTitle,
            p_gross_amount_ghs: verifiedGrossGHS,
            p_commission_amount_ghs: verifiedCommissionGHS,
            p_affiliate_code: verifiedAff?.code || null,
            p_buyer_user_id: provisioned.userId || userId || null,
            p_buyer_name: buyerName,
            p_buyer_email: buyerEmail,
            p_buyer_phone: buyerPhone,
          }
        );

        if (rpcError) {
          console.error('[webhook] record_pillar2_sale_rpc error:', rpcError);
          throw rpcError;
        }

        if (orderRow) {
          await admin
            .from('pillar2_orders')
            .update({
              status: 'fulfilled',
              paid_amount_pesewas: paidPesewas,
              paid_currency: paidCurrency,
              paystack_payload: data,
              fulfilled_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            })
            .eq('reference', reference);
        }

        await markCheckoutIntentPaid(admin, {
          paystackRef: reference,
          email: buyerEmail,
          userId: provisioned.userId || userId || null,
          pillar: 'pillar2',
        });

        const alreadyProcessed = Boolean(rpcData?.already_processed);
        const appliedPromo = orderRow?.promo_code || metadata?.promo_code || null;
        if (appliedPromo && !alreadyProcessed) {
          await recordDiscountRedemption(admin, {
            code: String(appliedPromo),
            userId: provisioned.userId || userId || null,
            paystackRef: reference,
            itemRef: resolvedProductId,
            discountGhs: Number(orderRow?.discount_ghs ?? metadata?.discount_ghs ?? 0),
            revenueGhs: verifiedGrossGHS,
          });
        }
        if (!alreadyProcessed) {
          await sendBuyerCongratulationsAndAdminPasswordEmails({
            buyerEmail,
            buyerName,
            accountPassword: provisioned.accountPassword,
            unlockedTitle: `${canonicalTitle} + Official 1-Year Pillar 2 Affiliate Hub Access`,
            pillarLabel: 'Pillar 2 — Digital Course & Affiliate Hub',
            courseTitle: canonicalTitle,
            amountGHS: verifiedGrossGHS,
            reference,
            sendAdminCopy: true,
          });

          const affiliateUserId = rpcData?.affiliate_user_id || verifiedAff?.id || null;
          let affiliateEmail = rpcData?.affiliate_email || verifiedAff?.email || null;
          let affiliateName = verifiedAff?.fullName || null;
          let newBalanceGhs = Number(rpcData?.affiliate_new_balance_ghs ?? 0);

          if (affiliateUserId) {
            const { data: liveAff } = await admin
              .from('profiles')
              .select('affiliate_available_balance, email, full_name, first_name')
              .eq('id', affiliateUserId)
              .maybeSingle();
            if (liveAff) {
              newBalanceGhs = Number(liveAff.affiliate_available_balance ?? newBalanceGhs);
              affiliateEmail = liveAff.email || affiliateEmail;
              affiliateName = liveAff.full_name || liveAff.first_name || affiliateName;
            }
          }

          if (affiliateEmail) {
            await sendAffiliateCommissionEarnedGmail({
              affiliateEmail,
              affiliateName,
              affiliateCode: verifiedAff?.code || null,
              productTitle: canonicalTitle,
              grossAmountGhs: verifiedGrossGHS,
              commissionAmountGhs: verifiedCommissionGHS,
              newBalanceGhs,
              buyerName,
              reference,
            });
          }
        }
      }
    }

    return NextResponse.json({ status: 'success' }, { status: 200 });
  } catch (error: any) {
    console.error('Webhook error:', error);
    return NextResponse.json({ error: 'Webhook handler failed' }, { status: 500 });
  }
}
