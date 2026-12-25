import { NextResponse } from 'next/server';
import { getServiceRoleClient, tryGetAuthedUser } from '@/lib/server/safeSpace';
import { sendPillar4RematchAlertEmail } from '@/lib/server/horpalEmails';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const admin = getServiceRoleClient();
    const user = await tryGetAuthedUser(request, admin);
    if (!user?.id) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });

    const body = await request.json().catch(() => ({}));
    const orderId = String(body?.order_id || '').trim();
    const reason = String(body?.reason || '').trim();
    if (!orderId || reason.length < 5) {
      return NextResponse.json({ success: false, error: 'Please share a brief reason for your re-match request.' }, { status: 400 });
    }

    const { data: order } = await admin
      .from('service_orders')
      .select('*')
      .eq('id', orderId)
      .eq('customer_id', user.id)
      .maybeSingle();
    if (!order) return NextResponse.json({ success: false, error: 'Order not found.' }, { status: 404 });

    const { data: updated, error } = await admin
      .from('service_orders')
      .update({
        rematch_requested: true,
        rematch_reason: reason.slice(0, 1000),
        updated_at: new Date().toISOString(),
      })
      .eq('id', orderId)
      .select('*')
      .single();

    if (error) throw error;

    await sendPillar4RematchAlertEmail({
      orderCode: order.order_code,
      serviceTitle: order.service_title,
      customerEmail: order.customer_email,
      reason,
    }).catch(() => {});

    return NextResponse.json({ success: true, order: updated });
  } catch (err: any) {
    console.error('[/api/pillar4/orders/rematch] Error:', err);
    return NextResponse.json({ success: false, error: 'Could not submit re-match request.' }, { status: 500 });
  }
}
