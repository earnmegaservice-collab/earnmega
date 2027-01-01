import { NextResponse } from 'next/server';
import { requireMasterAdmin } from '@/lib/server/adminAuth';
import { logAdminAudit } from '@/lib/server/userGuards';
import { renderHorPalEmailHtml } from '@/lib/server/emailBranding';
import { sendHorPalEmail } from '@/lib/server/emailSender';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const auth = await requireMasterAdmin(request);
  if (!auth.ok || !auth.admin || !auth.user) return auth.response!;
  const { admin, user: adminUser } = auth;

  const body = await request.json().catch(() => ({}));
  const intentId = String(body?.intentId || '').trim();
  const rawPromo = body?.promoCode ? String(body.promoCode).trim().toUpperCase() : '';

  if (!intentId) {
    return NextResponse.json({ success: false, error: 'Missing intentId' }, { status: 400 });
  }

  const { data: intent, error: fetchErr } = await admin
    .from('checkout_intents')
    .select('*')
    .eq('id', intentId)
    .maybeSingle();

  if (fetchErr || !intent) {
    return NextResponse.json({ success: false, error: 'Checkout intent not found' }, { status: 404 });
  }

  const recipientEmail = String(intent.email || '').trim().toLowerCase();
  if (!recipientEmail || !recipientEmail.includes('@')) {
    return NextResponse.json({ success: false, error: 'This checkout has no valid email address.' }, { status: 400 });
  }

  let promoLine = '';
  let appliedCode: string | null = null;
  if (rawPromo) {
    const { data: promo } = await admin
      .from('promo_codes')
      .select('code, discount_type, discount_value, is_active')
      .ilike('code', rawPromo)
      .eq('kind', 'discount')
      .maybeSingle();

    if (promo && promo.is_active) {
      appliedCode = String(promo.code).toUpperCase();
      const label =
        promo.discount_type === 'flat'
          ? `GH₵ ${Number(promo.discount_value || 0).toFixed(2)} OFF`
          : `${Number(promo.discount_value || 0)}% OFF`;
      promoLine = `\n\n🎁 Special Gift Just For You: Use promo code ${appliedCode} at checkout for ${label}!`;
    } else {
      appliedCode = rawPromo;
      promoLine = `\n\n🎁 Use promo code ${rawPromo} at checkout if still active!`;
    }
  }

  const firstName = String(intent.full_name || '').trim().split(/\s+/)[0] || 'there';
  const itemName = String(intent.item_name || 'your HorPal upgrade').trim();
  const amountNum = Number(intent.amount_ghs || 0);
  const amountLine = amountNum > 0 ? ` (GH₵ ${amountNum.toFixed(2)})` : '';
  const ctaUrl = String(intent.checkout_url || 'https://www.horpal.com').trim() || 'https://www.horpal.com';

  const html = renderHorPalEmailHtml({
    badge: 'COMPLETE YOUR ORDER',
    title: 'Still thinking about {{first_name}}’s order?',
    firstName,
    body: `Hi {{first_name}},\n\nWe noticed you didn’t finish checking out for "${itemName}"${amountLine}.\n\nYour spot is still waiting—it only takes 30 seconds to complete and unlock instant access.${promoLine}\n\nIf you ran into any payment issue or have a question, just reply to this email and our team will help you right away.`,
    ctaLabel: 'Complete My Checkout →',
    ctaUrl,
  });

  const emailRes = await sendHorPalEmail({
    to: recipientEmail,
    subject: appliedCode
      ? `🎁 Complete "${itemName}" with code ${appliedCode}`
      : `You left "${itemName}" in checkout — finish in 30s`,
    html,
  });

  if (!emailRes.sent) {
    return NextResponse.json(
      { success: false, error: emailRes.error || 'Could not send recovery email.' },
      { status: 500 }
    );
  }

  const nowIso = new Date().toISOString();
  const nextStatus = intent.status === 'initiated' ? 'abandoned' : intent.status;
  const { data: updated } = await admin
    .from('checkout_intents')
    .update({
      recovery_sent_at: nowIso,
      recovery_count: Number(intent.recovery_count || 0) + 1,
      recovery_promo_code: appliedCode,
      status: nextStatus,
      updated_at: nowIso,
    })
    .eq('id', intentId)
    .select('*')
    .single();

  await logAdminAudit(admin, {
    event_type: 'RECOVERY_EMAIL_SENT',
    actor_email: adminUser.email || 'Admin',
    target_user: recipientEmail,
    summary: `[RECOVERY EMAIL] ${itemName} → ${recipientEmail}${appliedCode ? ` (code: ${appliedCode})` : ''} via ${emailRes.provider}`,
    metadata: { intentId, promoCode: appliedCode, provider: emailRes.provider },
  });

  return NextResponse.json({
    success: true,
    provider: emailRes.provider,
    intent: updated,
  });
}
