import { NextResponse } from 'next/server';
import { assertNotSuspendedForPillar, getServiceRoleClient, tryGetAuthedUser } from '@/lib/server/safeSpace';
import { sendPillar4CustomQuoteAlertEmail } from '@/lib/server/horpalEmails';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const admin = getServiceRoleClient();
    const user = await tryGetAuthedUser(request, admin);
    if (user?.id) {
      const susp = await assertNotSuspendedForPillar(admin, user.id, 'pillar4');
      if (susp.blocked && susp.response) return susp.response;
    }
    const body = await request.json().catch(() => ({}));

    const fullName = String(body?.full_name || user?.user_metadata?.full_name || '').trim();
    const email = String(body?.email || user?.email || '').trim().toLowerCase();
    const phoneWhatsapp = String(body?.phone_whatsapp || '').trim();
    const countryName = String(body?.country_name || 'Global').trim();
    const serviceSummary = String(body?.service_summary || '').trim();
    const budgetRange = String(body?.budget_range || '').trim() || null;

    if (!fullName || !email.includes('@') || !phoneWhatsapp || !serviceSummary) {
      return NextResponse.json(
        { success: false, error: 'Please fill in your name, email, WhatsApp, and project summary.' },
        { status: 400 }
      );
    }

    const { data: quote, error } = await admin
      .from('service_custom_quotes')
      .insert({
        user_id: user?.id || null,
        full_name: fullName,
        email,
        phone_whatsapp: phoneWhatsapp,
        country_name: countryName,
        service_summary: serviceSummary.slice(0, 2000),
        budget_range: budgetRange,
        status: 'open',
      })
      .select('*')
      .single();

    if (error) throw error;

    await sendPillar4CustomQuoteAlertEmail(quote).catch(() => {});

    return NextResponse.json({
      success: true,
      quote,
      message: 'Custom VIP quote received! Our concierge team will reach out shortly.',
    });
  } catch (err: any) {
    console.error('[/api/pillar4/quotes] Error:', err);
    return NextResponse.json({ success: false, error: 'Could not submit quote request.' }, { status: 500 });
  }
}
