import { NextResponse } from 'next/server';
import { getServiceRoleClient, tryGetAuthedUser } from '@/lib/server/safeSpace';
import { sendPillar4OrderPaidIntakeEmails } from '@/lib/server/horpalEmails';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const admin = getServiceRoleClient();
    const user = await tryGetAuthedUser(request, admin);
    if (!user?.id) {
      return NextResponse.json({ success: false, error: 'Authentication required.' }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const orderId = String(body?.order_id || '').trim();
    const phoneWhatsapp = String(body?.contact_phone_whatsapp || '').trim();
    const contactChannel = String(body?.contact_channel || 'whatsapp').trim().toLowerCase();

    if (!orderId || !phoneWhatsapp) {
      return NextResponse.json(
        { success: false, error: 'Active WhatsApp / phone number is required so your specialist can connect.' },
        { status: 400 }
      );
    }

    const { data: order } = await admin
      .from('service_orders')
      .select('*')
      .eq('id', orderId)
      .eq('customer_id', user.id)
      .maybeSingle();

    if (!order) {
      return NextResponse.json({ success: false, error: 'Order not found.' }, { status: 404 });
    }
    if (order.payment_status !== 'paid') {
      return NextResponse.json({ success: false, error: 'Please complete payment first.' }, { status: 400 });
    }

    const { data: updated, error: upErr } = await admin
      .from('service_orders')
      .update({
        intake_completed: true,
        contact_phone_whatsapp: phoneWhatsapp,
        contact_channel: contactChannel,
        street_address: body?.street_address ? String(body.street_address).trim() : null,
        digital_address_or_landmark: body?.digital_address_or_landmark
          ? String(body.digital_address_or_landmark).trim()
          : null,
        arrival_instructions: body?.arrival_instructions ? String(body.arrival_instructions).trim() : null,
        emergency_contact: body?.emergency_contact ? String(body.emergency_contact).trim() : null,
        reference_links: body?.reference_links ? String(body.reference_links).trim() : null,
        fulfillment_status:
          order.fulfillment_status === 'awaiting_intake' ? 'matching_pro' : order.fulfillment_status,
        updated_at: new Date().toISOString(),
      })
      .eq('id', order.id)
      .select('*')
      .single();

    if (upErr) throw upErr;

    // Save contact defaults inside isolated pillar4_users table only
    await admin
      .from('pillar4_users')
      .update({
        phone_whatsapp: phoneWhatsapp,
        saved_address: body?.street_address ? String(body.street_address).trim() : undefined,
        last_active_at: new Date().toISOString(),
      })
      .eq('user_id', user.id);

    // Send customer receipt (+PINs) & founder dispatch alert to horpalservice@gmail.com
    await sendPillar4OrderPaidIntakeEmails(updated).catch(() => {});

    return NextResponse.json({ success: true, order: updated });
  } catch (err: any) {
    console.error('[/api/pillar4/orders/intake] Error:', err);
    return NextResponse.json({ success: false, error: 'Could not save booking details.' }, { status: 500 });
  }
}
