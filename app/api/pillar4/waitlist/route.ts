import { NextResponse } from 'next/server';
import { getServiceRoleClient, tryGetAuthedUser } from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const admin = getServiceRoleClient();
    const user = await tryGetAuthedUser(request, admin);
    const body = await request.json().catch(() => ({}));

    const email = String(body?.email || user?.email || '').trim().toLowerCase();
    const countryCode = String(body?.country_code || '').trim().toUpperCase();
    const countryName = String(body?.country_name || countryCode).trim();
    const serviceSlug = String(body?.service_slug || 'all').trim();

    if (!email || !email.includes('@') || !countryCode) {
      return NextResponse.json({ success: false, error: 'Valid email and country are required.' }, { status: 400 });
    }

    const { error } = await admin
      .from('service_country_waitlist')
      .upsert(
        {
          user_id: user?.id || null,
          email,
          country_code: countryCode,
          country_name: countryName,
          service_slug: serviceSlug,
        },
        { onConflict: 'email,country_code,service_slug', ignoreDuplicates: true }
      );

    if (error) throw error;

    // Best-effort waitlist count increment
    const { data: cty } = await admin
      .from('service_countries')
      .select('waitlist_count')
      .eq('country_code', countryCode)
      .maybeSingle();
    if (cty) {
      await admin
        .from('service_countries')
        .update({ waitlist_count: Number(cty.waitlist_count || 0) + 1 })
        .eq('country_code', countryCode);
    }

    return NextResponse.json({
      success: true,
      message: `You're on the priority launch list for ${countryName}! We'll notify you the moment in-person pros go live.`,
    });
  } catch (err: any) {
    console.error('[/api/pillar4/waitlist] Error:', err);
    return NextResponse.json({ success: false, error: 'Could not join waitlist right now.' }, { status: 500 });
  }
}
