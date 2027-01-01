import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { getServiceRoleClient } from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const rawCode = String(body?.affiliateCode || body?.ref || '').trim();
    const productId = body?.productId ? String(body.productId).trim().slice(0, 120) : null;
    const source = body?.source === 'storefront' ? 'storefront' : 'link';

    if (!rawCode || rawCode.toUpperCase() === 'DIRECT') {
      return NextResponse.json({ success: true, ignored: true });
    }

    const admin = getServiceRoleClient();
    const { data: prof } = await admin
      .from('profiles')
      .select('id, affiliate_code')
      .ilike('affiliate_code', rawCode)
      .limit(1)
      .maybeSingle();

    const countryCode =
      request.headers.get('x-vercel-ip-country') ||
      request.headers.get('cf-ipcountry') ||
      null;
    const ip =
      request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      request.headers.get('x-real-ip') ||
      'unknown';
    const ua = request.headers.get('user-agent') || '';
    const visitorHash = crypto
      .createHash('sha256')
      .update(`${ip}|${ua}|${new Date().toISOString().slice(0, 10)}`)
      .digest('hex')
      .slice(0, 24);

    await admin.from('affiliate_link_clicks').insert({
      product_id: productId,
      affiliate_id: prof?.id || null,
      affiliate_code: prof?.affiliate_code || rawCode,
      country_code: countryCode ? countryCode.slice(0, 8).toUpperCase() : null,
      visitor_hash: visitorHash,
      source,
    });

    return NextResponse.json({ success: true });
  } catch (err: any) {
    console.warn('[/api/affiliate/track-click] warning:', err?.message || err);
    return NextResponse.json({ success: false }, { status: 200 });
  }
}
