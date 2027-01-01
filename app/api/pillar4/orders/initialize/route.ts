import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { getServiceRoleClient, tryGetAuthedUser } from '@/lib/server/safeSpace';
import { SEED_BUNDLES, SEED_SERVICES } from '@/lib/pillar4/seedData';
import { CONCIERGE_POWER_ADDONS } from '@/lib/pillar4/categories';
import { validateDiscountPromo } from '@/lib/server/promo';
import { recordCheckoutIntent } from '@/lib/server/checkoutIntents';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const admin = getServiceRoleClient();
    const user = await tryGetAuthedUser(request, admin);
    if (!user?.id) {
      return NextResponse.json(
        { success: false, error: 'Please sign in free with Google to book a specialist.' },
        { status: 401 }
      );
    }

    const paystackSecret = process.env.PAYSTACK_SECRET_KEY;
    if (!paystackSecret) {
      return NextResponse.json(
        { success: false, error: 'Payment gateway is temporarily unavailable.' },
        { status: 500 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const bundleSlug = body?.bundle_slug ? String(body.bundle_slug).trim() : null;
    const serviceSlug = body?.service_slug ? String(body.service_slug).trim() : null;
    const packageTier: 'standard' | 'pro' | 'vip' =
      body?.package_tier === 'standard' || body?.package_tier === 'vip' ? body.package_tier : 'pro';
    const bookingFrequency: 'one_time' | 'weekly' | 'monthly' =
      body?.booking_frequency === 'weekly' || body?.booking_frequency === 'monthly'
        ? body.booking_frequency
        : 'one_time';
    const selectedAddonIds: string[] = Array.isArray(body?.selected_addon_ids)
      ? Array.from(new Set(body.selected_addon_ids.map((x: any) => String(x))))
      : [];

    // Authoritative server-side price calculation (NEVER trust client total!)
    let subtotalGhs = 0;
    let serviceTitle = '';
    let track: 'digital' | 'in_person' = 'digital';
    let verifiedAddons: { id: string; label: string; price_ghs: number }[] = [];

    if (bundleSlug) {
      const { data: bun } = await admin
        .from('service_bundles')
        .select('*')
        .eq('slug', bundleSlug)
        .eq('is_active', true)
        .maybeSingle();
      const bundleRow = bun || SEED_BUNDLES.find((b) => b.slug === bundleSlug);
      if (!bundleRow) {
        return NextResponse.json({ success: false, error: 'Selected bundle not found.' }, { status: 404 });
      }
      subtotalGhs = Number(bundleRow.bundle_price_ghs || 0);
      serviceTitle = bundleRow.title;
      track = bundleSlug === 'startup-launch-suite' ? 'digital' : 'in_person';
    } else if (serviceSlug) {
      const { data: svc } = await admin
        .from('service_catalog')
        .select('*')
        .eq('slug', serviceSlug)
        .eq('is_active', true)
        .maybeSingle();
      const svcRow = svc || SEED_SERVICES.find((s) => s.slug === serviceSlug);
      if (!svcRow) {
        return NextResponse.json({ success: false, error: 'Selected service not found.' }, { status: 404 });
      }
      serviceTitle = svcRow.title;
      track = svcRow.track === 'in_person' ? 'in_person' : 'digital';
      const tierPrice =
        packageTier === 'standard'
          ? Number(svcRow.price_standard_ghs)
          : packageTier === 'vip'
          ? Number(svcRow.price_vip_ghs)
          : Number(svcRow.price_pro_ghs);
      subtotalGhs = tierPrice;

      // Apply recurring discount strictly if service supports recurring
      if (svcRow.supports_recurring && bookingFrequency === 'weekly') {
        subtotalGhs = Math.round(subtotalGhs * 0.9);
      } else if (svcRow.supports_recurring && bookingFrequency === 'monthly') {
        subtotalGhs = Math.round(subtotalGhs * 0.85);
      }

      // Add server-validated add-ons (service-specific + global concierge power add-ons)
      const catalogAddons: any[] = [
        ...(Array.isArray(svcRow.addons) ? svcRow.addons : []),
        ...CONCIERGE_POWER_ADDONS,
      ];
      const seenAddonIds = new Set<string>();
      for (const id of selectedAddonIds) {
        if (seenAddonIds.has(id)) continue;
        const match = catalogAddons.find((a) => String(a.id) === id);
        if (match && Number(match.price_ghs) > 0) {
          seenAddonIds.add(id);
          verifiedAddons.push({
            id: String(match.id),
            label: String(match.label),
            price_ghs: Number(match.price_ghs),
          });
          subtotalGhs += Number(match.price_ghs);
        }
      }
    } else {
      return NextResponse.json({ success: false, error: 'Choose a service or bundle to book.' }, { status: 400 });
    }

    // Validate in-person country availability strictly server-side
    const serviceCountryCode = body?.service_country_code
      ? String(body.service_country_code).trim().toUpperCase()
      : 'GH';
    const serviceCountryName = String(body?.service_country_name || 'Ghana').trim();
    if (track === 'in_person') {
      const { data: ctyRow } = await admin
        .from('service_countries')
        .select('in_person_available')
        .eq('country_code', serviceCountryCode)
        .maybeSingle();
      if (ctyRow && ctyRow.in_person_available === false) {
        return NextResponse.json(
          {
            success: false,
            error: `In-person specialists are expanding to ${serviceCountryName} soon. Join the waitlist or book a Remote Digital service!`,
          },
          { status: 400 }
        );
      }
    }

    // Server-side promo code discount (unified promo_codes + legacy service_promo_codes)
    let appliedPromoCode: string | null = null;
    let discountGhs = 0;
    const rawPromo = body?.promo_code ? String(body.promo_code).trim().toUpperCase() : '';
    if (rawPromo) {
      const promoRes = await validateDiscountPromo(admin, {
        code: rawPromo,
        scope: 'pillar4',
        subtotalGhs,
      });
      if (promoRes.valid && promoRes.code) {
        appliedPromoCode = promoRes.code;
        discountGhs = Number(promoRes.discountGhs || 0);
      }
    }

    const totalGhs = Math.max(1, Math.round(subtotalGhs - discountGhs));
    const amountPesewas = totalGhs * 100; // Authoritative GHS integer pesewas

    const orderCode = `HP-SRV-${crypto.randomInt(1000, 9999)}${crypto.randomInt(10, 99)}`;
    const paystackRef = `p4_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const customerEmail =
      String(user.email || body?.customer_email || '').trim().toLowerCase() || 'client@horpal.com';
    const customerName =
      String(user.user_metadata?.full_name || body?.customer_name || '').trim() || null;

    // Best-effort sync strictly isolated pillar4_users profile before creating order
    try {
      await admin.from('pillar4_users').upsert(
        {
          user_id: user.id,
          email: customerEmail,
          full_name: customerName,
          avatar_url: user.user_metadata?.avatar_url || null,
          detected_country_code: serviceCountryCode,
          detected_country_name: serviceCountryName,
          last_active_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' }
      );
    } catch {
      /* non-fatal if pillar4_users row already exists or optional */
    }

    const preferredGender =
      body?.preferred_gender === 'male' || body?.preferred_gender === 'female'
        ? body.preferred_gender
        : 'any';

    const rawPrefs =
      body?.match_preferences && typeof body.match_preferences === 'object'
        ? body.match_preferences
        : {};
    const sanitizedPreferences: Record<string, any> = {
      ...rawPrefs,
      preferred_gender: preferredGender,
    };
    const matchScoreRaw = Number(body?.match_score ?? 100);
    const matchScore = Number.isFinite(matchScoreRaw)
      ? Math.min(100, Math.max(85, Math.round(matchScoreRaw)))
      : 100;
    const contactPhone = body?.contact_phone_whatsapp
      ? String(body.contact_phone_whatsapp).trim().slice(0, 60)
      : null;
    const prefStartDate = body?.preferred_start_date || body?.preferred_date || null;
    const prefTimeWindow = body?.preferred_time_window || body?.preferred_time_slot || null;

    const { data: order, error: insErr } = await admin
      .from('service_orders')
      .insert({
        order_code: orderCode,
        customer_id: user.id,
        customer_email: customerEmail,
        customer_name: customerName,
        service_slug: serviceSlug,
        service_title: serviceTitle,
        bundle_slug: bundleSlug,
        track,
        package_tier: packageTier,
        booking_frequency: bookingFrequency,
        selected_addons: verifiedAddons,
        match_preferences: sanitizedPreferences,
        match_score: matchScore,
        contact_phone_whatsapp: contactPhone,
        preferred_gender: preferredGender,
        preferred_language: String(body?.preferred_language || 'English').trim(),
        service_country_code: track === 'digital' ? 'GL' : serviceCountryCode,
        service_country_name: track === 'digital' ? 'Worldwide (Remote)' : serviceCountryName,
        service_city: body?.service_city ? String(body.service_city).trim() : null,
        preferred_date: prefStartDate ? String(prefStartDate).trim() : null,
        preferred_start_date: prefStartDate ? String(prefStartDate).trim() : null,
        preferred_time_slot: prefTimeWindow ? String(prefTimeWindow).trim() : null,
        preferred_time_window: prefTimeWindow ? String(prefTimeWindow).trim() : null,
        urgency: body?.urgency === 'express' ? 'express' : 'standard',
        project_notes: body?.project_notes ? String(body.project_notes).trim().slice(0, 2000) : null,
        is_gift_or_family_booking: Boolean(body?.is_gift_or_family_booking),
        recipient_name: body?.recipient_name ? String(body.recipient_name).trim() : null,
        recipient_phone: body?.recipient_phone ? String(body.recipient_phone).trim() : null,
        gift_note: body?.gift_note ? String(body.gift_note).trim() : null,
        promo_code: appliedPromoCode,
        discount_ghs: discountGhs,
        total_ghs: totalGhs,
        paystack_reference: paystackRef,
        payment_status: 'pending',
        fulfillment_status: 'awaiting_payment',
      })
      .select('*')
      .single();

    if (insErr) {
      console.error('[/api/pillar4/orders/initialize] service_orders insert error:', insErr);
      const code = String(insErr.code || '');
      if (code === '42P01' || code === 'PGRST205') {
        return NextResponse.json(
          {
            success: false,
            code: 'SERVICE_TABLES_NOT_READY',
            error: 'Booking system setup is still initializing. Please try again shortly or contact support.',
          },
          { status: 503 }
        );
      }
      if (code === 'PGRST204' || code === '42703') {
        return NextResponse.json(
          {
            success: false,
            code: 'SCHEMA_SYNC_REQUIRED',
            error: 'Booking system schema needs a quick refresh. Please try again in a moment.',
          },
          { status: 503 }
        );
      }
      return NextResponse.json(
        {
          success: false,
          code: code || 'ORDER_CREATE_FAILED',
          error: `Could not create your booking order (${code || 'DB'}). Please check your details and try again.`,
        },
        { status: 500 }
      );
    }

    const origin =
      body?.callback_url
        ? String(body.callback_url)
        : `${new URL(request.url).origin}/services/bookings?p4_ref=${encodeURIComponent(paystackRef)}`;

    const initRes = await fetch('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${paystackSecret}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: customerEmail,
        amount: amountPesewas,
        currency: 'GHS',
        reference: paystackRef,
        callback_url: origin,
        channels: ['card', 'mobile_money', 'bank', 'ussd', 'qr', 'bank_transfer'],
        metadata: {
          pillar: 'pillar4_services',
          payment_type: 'PILLAR4_SERVICE_ORDER',
          order_id: order.id,
          order_code: order.order_code,
          customer_id: user.id,
          service_title: order.service_title,
          total_ghs: totalGhs,
        },
      }),
      cache: 'no-store',
    });

    const initJson = await initRes.json().catch(() => null);
    if (!initRes.ok || !initJson?.status || !initJson?.data?.authorization_url) {
      await admin
        .from('service_orders')
        .update({ payment_status: 'failed', updated_at: new Date().toISOString() })
        .eq('id', order.id);
      return NextResponse.json(
        {
          success: false,
          code: 'PAYSTACK_INIT_FAILED',
          error: initJson?.message || 'Payment gateway declined checkout initialization. Please retry.',
        },
        { status: 400 }
      );
    }

    await recordCheckoutIntent(admin, {
      userId: user.id,
      email: customerEmail,
      fullName: customerName,
      country: serviceCountryName,
      pillar: 'pillar4',
      itemId: serviceSlug || bundleSlug || null,
      itemName: serviceTitle,
      amountGhs: totalGhs,
      paystackRef,
      promoCode: appliedPromoCode,
      checkoutUrl: 'https://www.horpal.com/services',
    });

    return NextResponse.json({
      success: true,
      order_id: order.id,
      order_code: order.order_code,
      reference: paystackRef,
      total_ghs: totalGhs,
      discount_ghs: discountGhs,
      authorization_url: initJson.data.authorization_url,
    });
  } catch (err: any) {
    console.error('[/api/pillar4/orders/initialize] Error:', err);
    const cleanReason = String(err?.message || '')
      .replace(/supabase/gi, 'database')
      .slice(0, 180);
    return NextResponse.json(
      {
        success: false,
        code: 'CHECKOUT_ERROR',
        error: cleanReason || 'Could not initialize service booking checkout. Please try again.',
      },
      { status: 500 }
    );
  }
}
