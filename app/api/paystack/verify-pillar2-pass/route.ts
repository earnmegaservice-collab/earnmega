import { NextResponse } from 'next/server';
import {
  fetchPaystackTransaction,
  getAdminClient,
  paywallErrorResponse,
  processPillarPayment,
} from '../../../../lib/server/paywall';
import { isMissingSchemaObjectError } from '@/lib/server/pillar2Catalog';
import { PILLAR2_CURRENCY } from '@/lib/pricing/pillar2Pricing';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

// Pillar 2 (Affiliate & Creator Hub, GH₵ 90.00 / GH₵ 45.00 renewal).
// Verified live against Paystack + server-locked pillar2_orders row BEFORE binding; fails closed.
export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const cleanRef = String(body?.reference || '').trim();
    const admin = getAdminClient();

    let orderRow: any = null;
    if (cleanRef) {
      const { data, error } = await admin
        .from('pillar2_orders')
        .select('*')
        .eq('reference', cleanRef)
        .maybeSingle();
      if (error && !isMissingSchemaObjectError(error)) {
        console.error('[verify-pillar2-pass] order lookup warning:', error);
      } else if (data) {
        orderRow = data;
      }
    }

    // Strict pre-bind verification against server-locked pillar2_orders row (when present)
    if (orderRow) {
      const tx = await fetchPaystackTransaction(cleanRef);
      const expectedCurrency = String(orderRow.expected_currency || PILLAR2_CURRENCY).toUpperCase();
      const expectedPesewas = Number(orderRow.expected_amount_pesewas);

      if (tx.currency !== expectedCurrency || tx.amountPesewas !== expectedPesewas) {
        const flagStatus = tx.currency !== expectedCurrency ? 'currency_mismatch' : 'amount_mismatch';
        console.error(`[verify-pillar2-pass] ${flagStatus.toUpperCase()}`, {
          reference: cleanRef,
          expectedCurrency,
          paidCurrency: tx.currency,
          expectedPesewas,
          paidPesewas: tx.amountPesewas,
        });
        await admin
          .from('pillar2_orders')
          .update({
            status: flagStatus,
            paid_amount_pesewas: tx.amountPesewas,
            paid_currency: tx.currency,
            updated_at: new Date().toISOString(),
          })
          .eq('reference', cleanRef);
        return NextResponse.json(
          {
            success: false,
            error:
              'Payment amount or currency mismatch detected. Access was not granted and the order has been flagged for review.',
          },
          { status: 400 }
        );
      }
    }

    const result = await processPillarPayment({
      request,
      pillar: 2,
      reference: cleanRef,
      fallbackEmail: orderRow?.buyer_email || body?.email,
      buyerName: orderRow?.buyer_name || body?.buyerName || body?.name,
      buyerPhone: orderRow?.buyer_phone || body?.buyerPhone || body?.phone,
    });

    if (orderRow && orderRow.status !== 'fulfilled') {
      await admin
        .from('pillar2_orders')
        .update({
          status: 'fulfilled',
          paid_amount_pesewas: Math.round(Number(result.amountGhs || 0) * 100),
          paid_currency: PILLAR2_CURRENCY,
          fulfilled_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq('reference', cleanRef);
    }

    const e: any = result.entitlements || {};
    return NextResponse.json(
      {
        ...result,
        has_paid_pillar2: Boolean(e.has_paid_pillar2 ?? true),
        pillar2_paid_at: new Date().toISOString(),
        pillar2_expires_at: e.pillar2_expires_at || null,
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err) {
    return paywallErrorResponse(err);
  }
}
