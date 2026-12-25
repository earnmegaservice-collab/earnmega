import { NextResponse } from 'next/server';
import { requireMasterAdmin } from '@/lib/server/adminAuth';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(request: Request) {
  const auth = await requireMasterAdmin(request);
  if (!auth.ok || !auth.admin) return auth.response!;
  const admin = auth.admin;

  try {
    const [appsRes, prosRes, ordersRes, countriesRes, servicesRes, bundlesRes, promosRes, quotesRes, usersRes] =
      await Promise.all([
        admin.from('service_applications').select('*').order('created_at', { ascending: false }),
        admin.from('service_providers').select('*').order('created_at', { ascending: false }),
        admin.from('service_orders').select('*').order('created_at', { ascending: false }),
        admin.from('service_countries').select('*').order('in_person_available', { ascending: false }).order('country_name', { ascending: true }),
        admin.from('service_catalog').select('*').order('sort_order', { ascending: true }),
        admin.from('service_bundles').select('*').order('created_at', { ascending: true }),
        admin.from('service_promo_codes').select('*').order('created_at', { ascending: false }),
        admin.from('service_custom_quotes').select('*').order('created_at', { ascending: false }),
        admin.from('pillar4_users').select('*').order('created_at', { ascending: false }),
      ]);

    return NextResponse.json(
      {
        success: true,
        applications: appsRes.data || [],
        providers: prosRes.data || [],
        orders: ordersRes.data || [],
        countries: countriesRes.data || [],
        services: servicesRes.data || [],
        bundles: bundlesRes.data || [],
        promoCodes: promosRes.data || [],
        quotes: quotesRes.data || [],
        users: usersRes.data || [],
        setupPending: Boolean(servicesRes.error || appsRes.error),
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err: any) {
    console.error('[/api/admin/pillar4/overview] Error:', err);
    return NextResponse.json({ success: false, error: err?.message || 'Failed to load Pillar 4 overview.' }, { status: 500 });
  }
}
