import { NextResponse } from 'next/server';
import { assertNotSuspendedForPillar, getServiceRoleClient, tryGetAuthedUser } from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const admin = getServiceRoleClient();
    const user = await tryGetAuthedUser(request, admin);
    if (!user?.id) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    const susp = await assertNotSuspendedForPillar(admin, user.id, 'pillar4');
    if (susp.blocked && susp.response) return susp.response;

    const body = await request.json().catch(() => ({}));
    const orderId = String(body?.order_id || '').trim();
    const rating = Math.min(5, Math.max(1, Math.round(Number(body?.rating || 0))));
    const comment = body?.comment ? String(body.comment).trim().slice(0, 1000) : null;

    if (!orderId || !rating) {
      return NextResponse.json({ success: false, error: 'Rating between 1 and 5 is required.' }, { status: 400 });
    }

    const { data: order } = await admin
      .from('service_orders')
      .select('*')
      .eq('id', orderId)
      .eq('customer_id', user.id)
      .maybeSingle();

    if (!order) return NextResponse.json({ success: false, error: 'Order not found.' }, { status: 404 });
    if (order.fulfillment_status !== 'completed') {
      return NextResponse.json({ success: false, error: 'Reviews unlock once your booking is completed.' }, { status: 400 });
    }

    const { data: review, error } = await admin
      .from('service_reviews')
      .upsert(
        {
          order_id: order.id,
          customer_id: user.id,
          provider_id: order.assigned_provider_id || null,
          service_slug: order.service_slug || null,
          rating,
          comment,
        },
        { onConflict: 'order_id' }
      )
      .select('*')
      .single();

    if (error) throw error;

    // Recompute provider average rating
    if (order.assigned_provider_id) {
      const { data: allRevs } = await admin
        .from('service_reviews')
        .select('rating')
        .eq('provider_id', order.assigned_provider_id);
      if (allRevs && allRevs.length > 0) {
        const avg = allRevs.reduce((acc, r) => acc + Number(r.rating || 5), 0) / allRevs.length;
        await admin
          .from('service_providers')
          .update({ rating_avg: Number(avg.toFixed(2)) })
          .eq('id', order.assigned_provider_id);
      }
    }

    return NextResponse.json({ success: true, review });
  } catch (err: any) {
    console.error('[/api/pillar4/reviews] Error:', err);
    return NextResponse.json({ success: false, error: 'Could not save review.' }, { status: 500 });
  }
}
