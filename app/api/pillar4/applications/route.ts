import { NextResponse } from 'next/server';
import { assertNotSuspendedForPillar, getServiceRoleClient, tryGetAuthedUser } from '@/lib/server/safeSpace';
import { checkRateLimit, getClientIp, isDisposableEmail, verifyHumanPassToken } from '@/lib/security/humanVerify';
import { sendProviderApplicationEmails } from '@/lib/server/horpalEmails';
import { SEED_SERVICES } from '@/lib/pillar4/seedData';
import { getServiceMonthlyPayUsd, sanitizePayoutMethod } from '@/lib/pillar4/proSalaries';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);
    const rl = checkRateLimit(ip, 'p4_application', 10, 15 * 60 * 1000);
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: `Too many applications. Please wait ${rl.retryAfterSec}s.` },
        { status: 429 }
      );
    }

    const admin = getServiceRoleClient();
    const user = await tryGetAuthedUser(request, admin);
    if (!user?.id) {
      return NextResponse.json(
        { success: false, error: 'Please sign in free with Google to submit a specialist application.' },
        { status: 401 }
      );
    }
    const susp = await assertNotSuspendedForPillar(admin, user.id, 'pillar4');
    if (susp.blocked && susp.response) return susp.response;

    const body = await request.json().catch(() => ({}));

    if (body?.website_url && String(body.website_url).trim()) {
      return NextResponse.json({ success: false, error: 'Could not verify submission.' }, { status: 400 });
    }

    if (!verifyHumanPassToken(body?.human_pass_token)) {
      return NextResponse.json(
        { success: false, error: 'Please complete the human verification shield before applying.' },
        { status: 400 }
      );
    }

    const email = String(body?.email || user.email || '').trim().toLowerCase();
    if (!email || !email.includes('@') || isDisposableEmail(email)) {
      return NextResponse.json(
        { success: false, error: 'Please use a valid, non-disposable email address.' },
        { status: 400 }
      );
    }

    const serviceSlug = String(body?.service_slug || '').trim();
    const svc = SEED_SERVICES.find((s) => s.slug === serviceSlug);
    if (!svc) {
      return NextResponse.json({ success: false, error: 'Please select a valid service.' }, { status: 400 });
    }

    const fullName = String(body?.full_name || '').trim();
    const phoneWhatsapp = String(body?.phone_whatsapp || '').trim();
    const gender = body?.gender === 'female' || body?.gender === 'male' ? body.gender : 'other';
    const countryCode = String(body?.country_code || 'GH').trim().toUpperCase();
    const countryName = String(body?.country_name || 'Ghana').trim();
    const city = String(body?.city || '').trim();
    const yearsExperience = Math.max(0, Math.min(60, Math.round(Number(body?.years_experience || 1))));
    const bio = String(body?.bio || '').trim();
    const payRange = getServiceMonthlyPayUsd(svc);
    const defaultPayText = `$${payRange.minUsd.toLocaleString('en-US')} - $${payRange.maxUsd.toLocaleString('en-US')} USD/month`;
    const expectedMonthlyPayUsd = String(body?.expected_monthly_pay_usd || defaultPayText)
      .trim()
      .slice(0, 100);
    const preferredPayoutMethod = sanitizePayoutMethod(body?.preferred_payout_method);

    if (!fullName || !phoneWhatsapp || !city || bio.length < 15) {
      return NextResponse.json(
        { success: false, error: 'Please complete your name, WhatsApp, city, and a short bio (15+ chars).' },
        { status: 400 }
      );
    }

    // Silent Edge AI Safety Guardian for public specialist listings
    const { screenUserContentSafety } = await import('@/lib/server/safetyGuardian');
    const safety = await screenUserContentSafety({
      admin,
      userId: user.id,
      contentType: 'service_application',
      text: `${fullName} — ${bio}`,
      ageTier: 'adult',
    });
    if (!safety.allowed) {
      return NextResponse.json(
        {
          success: false,
          error:
            safety.reason ||
            'Your specialist bio could not be submitted under HorPal Community Safety Guidelines.',
        },
        { status: 422 }
      );
    }

    const answers =
      body?.service_specific_answers && typeof body.service_specific_answers === 'object'
        ? body.service_specific_answers
        : {};

    const { data: app, error } = await admin
      .from('service_applications')
      .insert({
        user_id: user.id,
        service_slug: svc.slug,
        service_title: svc.title,
        track: svc.track,
        full_name: fullName,
        email,
        phone_whatsapp: phoneWhatsapp,
        gender,
        country_code: countryCode,
        country_name: countryName,
        city,
        years_experience: yearsExperience,
        bio: bio.slice(0, 2000),
        portfolio_or_id_url: body?.portfolio_or_id_url ? String(body.portfolio_or_id_url).trim() : null,
        avatar_url: body?.avatar_url ? String(body.avatar_url).trim() : null,
        expected_monthly_pay_usd: expectedMonthlyPayUsd,
        preferred_payout_method: preferredPayoutMethod,
        service_specific_answers: answers,
        status: 'pending',
      })
      .select('*')
      .single();

    if (error) throw error;

    await sendProviderApplicationEmails(app).catch(() => {});

    return NextResponse.json({
      success: true,
      application: app,
      message: 'Application submitted! Our vetting team has received it and will review shortly.',
    });
  } catch (err: any) {
    console.error('[/api/pillar4/applications] Error:', err);
    return NextResponse.json(
      { success: false, error: 'Could not submit application right now. Please try again.' },
      { status: 500 }
    );
  }
}
