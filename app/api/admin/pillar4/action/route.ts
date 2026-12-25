import { NextResponse } from 'next/server';
import { requireMasterAdmin } from '@/lib/server/adminAuth';
import {
  sendPillar4ProAssignedEmail,
  sendProviderApprovedEmail,
} from '@/lib/server/horpalEmails';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const auth = await requireMasterAdmin(request);
  if (!auth.ok || !auth.admin) return auth.response!;
  const admin = auth.admin;

  try {
    const body = await request.json().catch(() => ({}));
    const action = String(body?.action || '').trim();

    if (action === 'APPROVE_APPLICATION') {
      const { application_id, service_slugs, badges, display_title } = body;
      const { data: app } = await admin
        .from('service_applications')
        .select('*')
        .eq('id', application_id)
        .single();
      if (!app) return NextResponse.json({ success: false, error: 'Application not found.' }, { status: 404 });

      const slugs: string[] = Array.isArray(service_slugs) && service_slugs.length > 0 ? service_slugs : [app.service_slug];
      const badgeList: string[] = Array.isArray(badges) && badges.length > 0 ? badges : ['ID Verified', 'HorPal Certified'];

      const { data: provider, error: provErr } = await admin
        .from('service_providers')
        .insert({
          user_id: app.user_id,
          application_id: app.id,
          full_name: app.full_name,
          display_title: display_title || app.service_title,
          gender: app.gender,
          avatar_url: app.avatar_url,
          bio: app.bio,
          country_code: app.country_code,
          country_name: app.country_name,
          city: app.city,
          phone_whatsapp: app.phone_whatsapp,
          email: app.email,
          service_slugs: slugs,
          badges: badgeList,
          portfolio_urls: app.portfolio_or_id_url ? [app.portfolio_or_id_url] : [],
          is_available: true,
          is_active: true,
        })
        .select('*')
        .single();
      if (provErr) throw provErr;

      await admin
        .from('service_applications')
        .update({ status: 'approved', reviewed_at: new Date().toISOString() })
        .eq('id', app.id);

      await admin
        .from('pillar4_users')
        .update({ is_approved_provider: true })
        .eq('user_id', app.user_id);

      await sendProviderApprovedEmail({
        email: app.email,
        fullName: app.full_name,
        serviceTitles: slugs,
      }).catch(() => {});

      return NextResponse.json({ success: true, provider });
    }

    if (action === 'REJECT_APPLICATION') {
      const { application_id, admin_notes } = body;
      await admin
        .from('service_applications')
        .update({
          status: 'rejected',
          admin_notes: admin_notes || null,
          reviewed_at: new Date().toISOString(),
        })
        .eq('id', application_id);
      return NextResponse.json({ success: true });
    }

    if (action === 'ADD_PROVIDER_MANUAL') {
      const { full_name, display_title, gender, country_code, country_name, city, phone_whatsapp, email, service_slugs, badges, bio } = body;
      const { data: provider, error } = await admin
        .from('service_providers')
        .insert({
          full_name: String(full_name || '').trim(),
          display_title: String(display_title || 'Verified Specialist').trim(),
          gender: gender === 'female' || gender === 'male' ? gender : 'other',
          country_code: String(country_code || 'GH').trim().toUpperCase(),
          country_name: String(country_name || 'Ghana').trim(),
          city: String(city || '').trim(),
          phone_whatsapp: String(phone_whatsapp || '').trim() || null,
          email: String(email || '').trim() || null,
          service_slugs: Array.isArray(service_slugs) ? service_slugs : [],
          badges: Array.isArray(badges) ? badges : ['ID Verified'],
          bio: String(bio || '').trim() || null,
          is_available: true,
          is_active: true,
        })
        .select('*')
        .single();
      if (error) throw error;
      return NextResponse.json({ success: true, provider });
    }

    if (action === 'TOGGLE_PROVIDER') {
      const { provider_id, is_available, is_active } = body;
      const patch: any = {};
      if (typeof is_available === 'boolean') patch.is_available = is_available;
      if (typeof is_active === 'boolean') patch.is_active = is_active;
      await admin.from('service_providers').update(patch).eq('id', provider_id);
      return NextResponse.json({ success: true });
    }

    if (action === 'ASSIGN_ORDER_PROVIDER') {
      const { order_id, provider_id, fulfillment_status } = body;
      const { data: order } = await admin.from('service_orders').select('*').eq('id', order_id).single();
      if (!order) return NextResponse.json({ success: false, error: 'Order not found.' }, { status: 404 });

      const { data: provider } = await admin.from('service_providers').select('*').eq('id', provider_id).single();
      if (!provider) return NextResponse.json({ success: false, error: 'Specialist not found.' }, { status: 404 });

      const nextStatus = fulfillment_status || 'pro_assigned';
      const { data: updated, error } = await admin
        .from('service_orders')
        .update({
          assigned_provider_id: provider_id,
          fulfillment_status: nextStatus,
          rematch_requested: false,
          updated_at: new Date().toISOString(),
        })
        .eq('id', order_id)
        .select('*')
        .single();
      if (error) throw error;

      await sendPillar4ProAssignedEmail({
        customerEmail: order.customer_email,
        customerName: order.customer_name,
        orderCode: order.order_code,
        serviceTitle: order.service_title,
        providerName: provider.full_name,
        providerTitle: provider.display_title,
        startPin: order.start_pin,
        completionPin: order.completion_pin,
      }).catch(() => {});

      return NextResponse.json({ success: true, order: updated, provider });
    }

    if (action === 'UPDATE_ORDER_STATUS') {
      const { order_id, fulfillment_status } = body;
      const { data: updated, error } = await admin
        .from('service_orders')
        .update({ fulfillment_status, updated_at: new Date().toISOString() })
        .eq('id', order_id)
        .select('*')
        .single();
      if (error) throw error;

      if (fulfillment_status === 'completed' && updated?.assigned_provider_id) {
        const { data: prov } = await admin
          .from('service_providers')
          .select('completed_jobs')
          .eq('id', updated.assigned_provider_id)
          .maybeSingle();
        if (prov) {
          await admin
            .from('service_providers')
            .update({ completed_jobs: Number(prov.completed_jobs || 0) + 1 })
            .eq('id', updated.assigned_provider_id);
        }
      }
      return NextResponse.json({ success: true, order: updated });
    }

    if (action === 'TOGGLE_COUNTRY') {
      const { country_code, in_person_available } = body;
      await admin
        .from('service_countries')
        .update({ in_person_available: Boolean(in_person_available) })
        .eq('country_code', String(country_code).toUpperCase());
      return NextResponse.json({ success: true });
    }

    if (action === 'UPDATE_SERVICE_PRICE') {
      const { slug, price_standard_ghs, price_pro_ghs, price_vip_ghs, turnaround_standard } = body;
      const patch: any = {};
      if (Number(price_standard_ghs) > 0) patch.price_standard_ghs = Math.round(Number(price_standard_ghs));
      if (Number(price_pro_ghs) > 0) patch.price_pro_ghs = Math.round(Number(price_pro_ghs));
      if (Number(price_vip_ghs) > 0) patch.price_vip_ghs = Math.round(Number(price_vip_ghs));
      if (turnaround_standard) patch.turnaround_standard = String(turnaround_standard).trim();
      await admin.from('service_catalog').update(patch).eq('slug', slug);
      return NextResponse.json({ success: true });
    }

    if (action === 'UPDATE_BUNDLE_PRICE') {
      const { slug, bundle_price_ghs } = body;
      if (Number(bundle_price_ghs) > 0) {
        await admin
          .from('service_bundles')
          .update({ bundle_price_ghs: Math.round(Number(bundle_price_ghs)) })
          .eq('slug', slug);
      }
      return NextResponse.json({ success: true });
    }

    if (action === 'UPSERT_PROMO') {
      const { code, discount_percent, max_uses, is_active } = body;
      const cleanCode = String(code || '').trim().toUpperCase();
      if (!cleanCode) return NextResponse.json({ success: false, error: 'Promo code required.' }, { status: 400 });
      await admin.from('service_promo_codes').upsert(
        {
          code: cleanCode,
          discount_percent: Math.min(80, Math.max(1, Number(discount_percent || 10))),
          max_uses: max_uses ? Number(max_uses) : null,
          is_active: is_active !== false,
        },
        { onConflict: 'code' }
      );
      return NextResponse.json({ success: true });
    }

    if (action === 'TOGGLE_P4_USER_SUSPEND') {
      const { user_id, is_suspended } = body;
      await admin
        .from('pillar4_users')
        .update({ is_suspended: Boolean(is_suspended) })
        .eq('user_id', user_id);
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ success: false, error: `Unknown action: ${action}` }, { status: 400 });
  } catch (err: any) {
    console.error('[/api/admin/pillar4/action] Error:', err);
    return NextResponse.json({ success: false, error: err?.message || 'Admin action failed.' }, { status: 500 });
  }
}
