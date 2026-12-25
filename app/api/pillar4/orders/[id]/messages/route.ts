import { NextResponse } from 'next/server';
import { getServiceRoleClient, tryGetAuthedUser } from '@/lib/server/safeSpace';
import { isMasterAdminEmail } from '@/lib/server/adminAuth';

export const dynamic = 'force-dynamic';

async function resolveRole(admin: any, order: any, user: any): Promise<'customer' | 'provider' | 'admin' | null> {
  if (isMasterAdminEmail(user.email)) return 'admin';
  if (order.customer_id === user.id) return 'customer';
  if (order.assigned_provider_id) {
    const { data: prov } = await admin
      .from('service_providers')
      .select('user_id')
      .eq('id', order.assigned_provider_id)
      .maybeSingle();
    if (prov?.user_id === user.id) return 'provider';
  }
  return null;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id: orderId } = await context.params;
    const admin = getServiceRoleClient();
    const user = await tryGetAuthedUser(request, admin);
    if (!user?.id) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });

    const { data: order } = await admin.from('service_orders').select('*').eq('id', orderId).maybeSingle();
    if (!order) return NextResponse.json({ success: false, error: 'Order not found' }, { status: 404 });

    const role = await resolveRole(admin, order, user);
    if (!role) return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });

    const { data: messages } = await admin
      .from('service_order_messages')
      .select('*')
      .eq('order_id', orderId)
      .order('created_at', { ascending: true });

    return NextResponse.json({ success: true, messages: messages || [] });
  } catch (err: any) {
    console.error('[/api/pillar4/orders/[id]/messages GET] Error:', err);
    return NextResponse.json({ success: false, error: 'Failed to load messages.' }, { status: 500 });
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id: orderId } = await context.params;
    const admin = getServiceRoleClient();
    const user = await tryGetAuthedUser(request, admin);
    if (!user?.id) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });

    const { data: order } = await admin.from('service_orders').select('*').eq('id', orderId).maybeSingle();
    if (!order) return NextResponse.json({ success: false, error: 'Order not found' }, { status: 404 });

    const role = await resolveRole(admin, order, user);
    if (!role) return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });

    const body = await request.json().catch(() => ({}));
    const messageBody = String(body?.body || '').trim();
    if (!messageBody) {
      return NextResponse.json({ success: false, error: 'Message cannot be empty.' }, { status: 400 });
    }

    const { data: inserted, error } = await admin
      .from('service_order_messages')
      .insert({
        order_id: orderId,
        sender_id: user.id,
        sender_role: role,
        body: messageBody.slice(0, 2000),
        attachment_url: body?.attachment_url ? String(body.attachment_url).trim() : null,
      })
      .select('*')
      .single();

    if (error) throw error;
    return NextResponse.json({ success: true, message: inserted });
  } catch (err: any) {
    console.error('[/api/pillar4/orders/[id]/messages POST] Error:', err);
    return NextResponse.json({ success: false, error: 'Failed to send message.' }, { status: 500 });
  }
}
