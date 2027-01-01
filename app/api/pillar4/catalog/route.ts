import { NextResponse } from 'next/server';
import { getServiceRoleClient, tryGetAuthedUser } from '@/lib/server/safeSpace';
import {
  SEED_BUNDLES,
  SEED_SERVICES,
  buildWorldCountriesList,
} from '@/lib/pillar4/seedData';
import { countryNameForCode } from '@/lib/geoDetect';

import { getEdgeGeoFromHeaders } from '@/lib/geo';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(request: Request) {
  try {
    const admin = getServiceRoleClient();
    const user = await tryGetAuthedUser(request, admin);

    const edgeGeo = getEdgeGeoFromHeaders(request.headers);
    const detectedCountryCode = edgeGeo.countryCode || 'GH';
    const detectedCountryName = edgeGeo.countryName || countryNameForCode(detectedCountryCode) || 'Ghana';

    // Load live catalog, bundles, countries, and anonymized provider counts
    const [svcRes, bunRes, ctyRes, provRes] = await Promise.all([
      admin.from('service_catalog').select('*').eq('is_active', true).order('sort_order', { ascending: true }),
      admin.from('service_bundles').select('*').eq('is_active', true).order('created_at', { ascending: true }),
      admin.from('service_countries').select('*').order('in_person_available', { ascending: false }).order('country_name', { ascending: true }),
      admin
        .from('service_providers')
        .select('id, country_code, service_slugs, gender, is_available')
        .eq('is_active', true),
    ]);

    const services = svcRes.data && svcRes.data.length > 0 ? svcRes.data : SEED_SERVICES.map((s) => ({ id: s.slug, ...s, is_active: true }));
    const bundles = bunRes.data && bunRes.data.length > 0 ? bunRes.data : SEED_BUNDLES.map((b) => ({ id: b.slug, ...b }));
    const countries = ctyRes.data && ctyRes.data.length > 0 ? ctyRes.data : buildWorldCountriesList().map((c) => ({ ...c, waitlist_count: 0 }));

    // Public anonymized provider counts only (ZERO phone/email leaked!)
    const proCountsByService: Record<string, number> = {};
    const proCountsByCountry: Record<string, number> = {};
    const proDetailsIndex: { service_slugs: string[]; country_code: string; gender: string }[] = [];

    for (const p of provRes.data || []) {
      const cc = String(p.country_code || '').toUpperCase();
      if (cc) proCountsByCountry[cc] = (proCountsByCountry[cc] || 0) + 1;
      const slugs: string[] = Array.isArray(p.service_slugs) ? p.service_slugs : [];
      for (const sl of slugs) {
        proCountsByService[sl] = (proCountsByService[sl] || 0) + 1;
      }
      proDetailsIndex.push({
        service_slugs: slugs,
        country_code: cc,
        gender: p.gender || 'other',
      });
    }

    // Authenticated user data (strictly isolated pillar4 tables ONLY)
    let p4User: any = null;
    let favorites: string[] = [];
    let orders: any[] = [];
    let applications: any[] = [];
    let reviewsByOrder: Record<string, any> = {};

    if (user?.id) {
      const [uRes, fRes, oRes, aRes, rRes] = await Promise.all([
        admin.from('pillar4_users').select('*').eq('user_id', user.id).maybeSingle(),
        admin.from('service_favorites').select('service_slug').eq('user_id', user.id),
        admin
          .from('service_orders')
          .select('*')
          .eq('customer_id', user.id)
          .order('created_at', { ascending: false }),
        admin
          .from('service_applications')
          .select('id, service_slug, service_title, track, country_name, city, status, admin_notes, expected_monthly_pay_usd, preferred_payout_method, created_at')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false }),
        admin.from('service_reviews').select('*').eq('customer_id', user.id),
      ]);

      p4User = uRes.data || null;
      favorites = (fRes.data || []).map((f: any) => f.service_slug);
      applications = aRes.data || [];

      for (const rv of rRes.data || []) {
        reviewsByOrder[rv.order_id] = rv;
      }

      const rawOrders = oRes.data || [];
      const assignedIds = Array.from(
        new Set(
          rawOrders
            .filter((o: any) => o.payment_status === 'paid' && o.assigned_provider_id)
            .map((o: any) => o.assigned_provider_id)
        )
      );

      let assignedMap = new Map<string, any>();
      if (assignedIds.length > 0) {
        // ONLY return assigned specialist phone_whatsapp/contact for PAID orders belonging to this customer
        const { data: assignedPros } = await admin
          .from('service_providers')
          .select('id, full_name, display_title, gender, avatar_url, bio, country_name, city, phone_whatsapp, badges, rating_avg, completed_jobs')
          .in('id', assignedIds);
        for (const pro of assignedPros || []) {
          assignedMap.set(pro.id, pro);
        }
      }

      orders = rawOrders.map((o: any) => ({
        ...o,
        assigned_provider:
          o.payment_status === 'paid' && o.assigned_provider_id
            ? assignedMap.get(o.assigned_provider_id) || null
            : null,
        review: reviewsByOrder[o.id] || null,
      }));
    }

    return NextResponse.json(
      {
        success: true,
        authenticated: Boolean(user?.id),
        user: user ? { id: user.id, email: user.email, name: user.user_metadata?.full_name || null } : null,
        p4User,
        detectedCountry: {
          code: detectedCountryCode,
          name: detectedCountryName,
          flag: edgeGeo.flag,
          city: edgeGeo.city,
          suggestedCurrency: edgeGeo.suggestedCurrency,
          detected: edgeGeo.source !== 'none',
        },
        services,
        bundles,
        countries,
        proCountsByService,
        proCountsByCountry,
        proMatchIndex: proDetailsIndex,
        favorites,
        orders,
        applications,
        setupPending: Boolean(svcRes.error || bunRes.error || ctyRes.error),
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err: any) {
    console.error('[/api/pillar4/catalog] Error:', err);
    const fallbackGeo = getEdgeGeoFromHeaders(request.headers);
    return NextResponse.json(
      {
        success: true,
        authenticated: false,
        services: SEED_SERVICES.map((s) => ({ id: s.slug, ...s, is_active: true })),
        bundles: SEED_BUNDLES.map((b) => ({ id: b.slug, ...b })),
        countries: buildWorldCountriesList().map((c) => ({ ...c, waitlist_count: 0 })),
        proCountsByService: {},
        proCountsByCountry: {},
        proMatchIndex: [],
        favorites: [],
        orders: [],
        applications: [],
        detectedCountry: {
          code: fallbackGeo.countryCode || 'GH',
          name: fallbackGeo.countryName || 'Ghana',
          flag: fallbackGeo.flag,
          city: fallbackGeo.city,
          suggestedCurrency: fallbackGeo.suggestedCurrency,
          detected: fallbackGeo.source !== 'none',
        },
        setupPending: true,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
