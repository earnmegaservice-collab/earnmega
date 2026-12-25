import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { getServiceRoleClient, tryGetAuthedUser } from '@/lib/server/safeSpace';
import { countryNameForCode } from '@/lib/geoDetect';

export const dynamic = 'force-dynamic';

// STRICT ISOLATION: Upserts ONLY public.pillar4_users.
// NEVER touches profiles, has_paid_global_chat, has_paid_pillar2, or has_paid_pillar3.
export async function POST(request: Request) {
  try {
    const admin = getServiceRoleClient();
    const user = await tryGetAuthedUser(request, admin);
    if (!user?.id) {
      return NextResponse.json({ success: false, error: 'Authentication required.' }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const headerCc = (request.headers.get('x-vercel-ip-country') || 'GH').toUpperCase();
    const cc = /^[A-Z]{2}$/.test(headerCc) ? headerCc : 'GH';
    const countryName = countryNameForCode(cc) || 'Ghana';
    const referredBy = body?.referred_by_code ? String(body.referred_by_code).trim().toUpperCase() : null;

    const { data: existing } = await admin
      .from('pillar4_users')
      .select('*')
      .eq('user_id', user.id)
      .maybeSingle();

    if (existing) {
      const { data: updated } = await admin
        .from('pillar4_users')
        .update({
          email: user.email || existing.email,
          full_name: user.user_metadata?.full_name || user.user_metadata?.name || existing.full_name,
          avatar_url: user.user_metadata?.avatar_url || user.user_metadata?.picture || existing.avatar_url,
          last_active_at: new Date().toISOString(),
        })
        .eq('user_id', user.id)
        .select('*')
        .maybeSingle();

      return NextResponse.json({ success: true, p4User: updated || existing });
    }

    const refCode = `HP4-${user.id.replace(/-/g, '').slice(0, 4).toUpperCase()}${crypto.randomInt(10, 99)}`;
    const { data: inserted, error } = await admin
      .from('pillar4_users')
      .insert({
        user_id: user.id,
        email: user.email || '',
        full_name: user.user_metadata?.full_name || user.user_metadata?.name || null,
        avatar_url: user.user_metadata?.avatar_url || user.user_metadata?.picture || null,
        detected_country_code: cc,
        detected_country_name: countryName,
        referral_code: refCode,
        referred_by_code: referredBy,
        is_approved_provider: false,
        is_suspended: false,
        last_active_at: new Date().toISOString(),
      })
      .select('*')
      .single();

    if (error) throw error;
    return NextResponse.json({ success: true, p4User: inserted });
  } catch (err: any) {
    console.error('[/api/pillar4/sync-user] Error:', err);
    return NextResponse.json({ success: false, error: 'Could not sync marketplace profile.' }, { status: 500 });
  }
}
