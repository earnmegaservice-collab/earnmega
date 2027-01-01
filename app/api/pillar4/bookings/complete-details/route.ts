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
    const orderId = String(body?.order_id || body?.booking_id || '').trim();
    const phoneWhatsapp = String(body?.contact_phone_whatsapp || body?.phone || '').trim();
    const contactChannel = String(body?.contact_channel || 'whatsapp').trim().toLowerCase();

    if (!orderId) {
      return NextResponse.json({ success: false, error: 'Order ID is required.' }, { status: 400 });
    }

    const { data: order } = await admin
      .from('service_orders')
      .select('*')
      .eq('id', orderId)
      .eq('customer_id', user.id)
      .maybeSingle();

    if (!order) {
      return NextResponse.json({ success: false, error: 'Booking order not found.' }, { status: 404 });
    }
    if (order.payment_status !== 'paid') {
      return NextResponse.json({ success: false, error: 'Please complete Escrow payment first.' }, { status: 400 });
    }

    const finalPhone = phoneWhatsapp || String(order.contact_phone_whatsapp || '').trim();
    if (!finalPhone) {
      return NextResponse.json(
        { success: false, error: 'Active WhatsApp or gate contact number is required so your specialist can reach you.' },
        { status: 400 }
      );
    }

    const exactAddress = body?.exact_address ?? body?.street_address ?? null;
    const cleanAddress = exactAddress ? String(exactAddress).trim().slice(0, 500) : null;
    const landmarkNotes = body?.landmark_notes ?? body?.digital_address_or_landmark ?? null;
    const cleanLandmark = landmarkNotes ? String(landmarkNotes).trim().slice(0, 500) : null;
    const arrivalInstructions = body?.arrival_instructions ? String(body.arrival_instructions).trim().slice(0, 500) : null;
    const emergencyContact = body?.emergency_contact ? String(body.emergency_contact).trim().slice(0, 120) : null;
    const prefStartDate = body?.preferred_start_date ?? body?.preferred_date ?? order.preferred_start_date ?? order.preferred_date ?? null;
    const cleanStartDate = prefStartDate ? String(prefStartDate).trim().slice(0, 60) : null;
    const prefTimeWindow = body?.preferred_time_window ?? body?.preferred_time_slot ?? order.preferred_time_window ?? order.preferred_time_slot ?? null;
    const cleanTimeWindow = prefTimeWindow ? String(prefTimeWindow).trim().slice(0, 80) : null;
    const referenceLinks = body?.reference_links ? String(body.reference_links).trim().slice(0, 1500) : null;

    if (order.track === 'in_person' && !cleanAddress) {
      return NextResponse.json(
        { success: false, error: 'Please enter your exact street address, house number, or estate for dispatch.' },
        { status: 400 }
      );
    }

    const { data: updated, error: upErr } = await admin
      .from('service_orders')
      .update({
        intake_completed: true,
        details_completed: true,
        contact_phone_whatsapp: finalPhone,
        contact_channel: contactChannel,
        exact_address: cleanAddress,
        street_address: cleanAddress,
        landmark_notes: cleanLandmark,
        digital_address_or_landmark: cleanLandmark,
        arrival_instructions: arrivalInstructions,
        emergency_contact: emergencyContact,
        preferred_start_date: cleanStartDate,
        preferred_date: cleanStartDate,
        preferred_time_window: cleanTimeWindow,
        preferred_time_slot: cleanTimeWindow,
        reference_links: referenceLinks,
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
        phone_whatsapp: finalPhone,
        saved_address: cleanAddress || undefined,
        last_active_at: new Date().toISOString(),
      })
      .eq('user_id', user.id);

    // Email full dispatch details (preferences + exact address + PIN) to horpalservice@gmail.com + client receipt
    await sendPillar4OrderPaidIntakeEmails(updated).catch(() => {});

    return NextResponse.json({ success: true, order: updated });
  } catch (err: any) {
    console.error('[/api/pillar4/bookings/complete-details] Error:', err);
    return NextResponse.json({ success: false, error: 'Could not save dispatch details.' }, { status: 500 });
  }
}
