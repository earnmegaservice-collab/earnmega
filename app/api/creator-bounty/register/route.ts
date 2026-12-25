import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { getServiceRoleClient, tryGetAuthedUser } from '@/lib/server/safeSpace';
import { ALLOWED_PLATFORMS, BountyPlatform } from '@/lib/bounty/urlAndFraud';

export const dynamic = 'force-dynamic';

function generateCreatorCode(): string {
  const num = crypto.randomInt(1000, 9999);
  return `HP-CR-${num}`;
}

export async function POST(request: Request) {
  try {
    const admin = getServiceRoleClient();
    const user = await tryGetAuthedUser(request, admin);
    if (!user?.id) {
      return NextResponse.json(
        { success: false, error: 'Please sign in with Google or your HorPal account to register.' },
        { status: 401 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const fullName = String(body?.full_name || user.user_metadata?.full_name || '').trim();
    const phoneWhatsapp = String(body?.phone_whatsapp || '').trim();
    const primaryPlatform = String(body?.primary_platform || 'tiktok').trim().toLowerCase() as BountyPlatform;
    const handle = String(body?.handle || '').trim().replace(/^@+/, '');
    const countryName = String(body?.country_name || 'Ghana').trim();

    if (!fullName || fullName.length < 2) {
      return NextResponse.json({ success: false, error: 'Please enter your full name.' }, { status: 400 });
    }
    if (!phoneWhatsapp || phoneWhatsapp.replace(/[^\d]/g, '').length < 7) {
      return NextResponse.json({ success: false, error: 'Please enter a valid WhatsApp phone number.' }, { status: 400 });
    }
    if (!ALLOWED_PLATFORMS.includes(primaryPlatform)) {
      return NextResponse.json({ success: false, error: 'Please choose a supported social platform.' }, { status: 400 });
    }
    if (!handle) {
      return NextResponse.json({ success: false, error: 'Please enter your social media @handle.' }, { status: 400 });
    }

    // Check existing registration so we preserve the creator's unique code
    const { data: existing } = await admin
      .from('creator_bounty_registrations')
      .select('*')
      .eq('user_id', user.id)
      .maybeSingle();

    if (existing) {
      const { data: updated, error: upErr } = await admin
        .from('creator_bounty_registrations')
        .update({
          full_name: fullName,
          email: user.email || existing.email,
          phone_whatsapp: phoneWhatsapp,
          primary_platform: primaryPlatform,
          handle: `@${handle}`,
          country_name: countryName,
        })
        .eq('id', existing.id)
        .select('*')
        .single();

      if (upErr) throw upErr;
      return NextResponse.json({ success: true, registration: updated });
    }

    // Create new registration with unique HP-CR-XXXX code
    let created: any = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = generateCreatorCode();
      const { data, error } = await admin
        .from('creator_bounty_registrations')
        .insert({
          user_id: user.id,
          creator_code: code,
          full_name: fullName,
          email: user.email || '',
          phone_whatsapp: phoneWhatsapp,
          primary_platform: primaryPlatform,
          handle: `@${handle}`,
          country_name: countryName,
        })
        .select('*')
        .single();

      if (!error && data) {
        created = data;
        break;
      }
      if (error && !String(error.message || '').toLowerCase().includes('unique')) {
        throw error;
      }
    }

    if (!created) {
      return NextResponse.json(
        { success: false, error: 'Could not generate a unique creator code. Please try again.' },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, registration: created });
  } catch (err: any) {
    console.error('[/api/creator-bounty/register] Error:', err);
    return NextResponse.json(
      { success: false, error: 'Unable to complete creator registration right now. Please try again.' },
      { status: 500 }
    );
  }
}
