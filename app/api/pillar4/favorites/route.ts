import { NextResponse } from 'next/server';
import {
  assertNotSuspendedForPillar,
  getServiceRoleClient,
  tryGetAuthedUser,
} from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const admin = getServiceRoleClient();
    const user = await tryGetAuthedUser(request, admin);
    if (!user?.id) return NextResponse.json({ success: false, error: 'Sign in with Google to save favorites.' }, { status: 401 });
    const susp = await assertNotSuspendedForPillar(admin, user.id, 'pillar4');
    if (susp.blocked && susp.response) return susp.response;

    const body = await request.json().catch(() => ({}));
    const serviceSlug = String(body?.service_slug || '').trim();
    if (!serviceSlug) return NextResponse.json({ success: false, error: 'Missing service slug.' }, { status: 400 });

    const { data: existing } = await admin
      .from('service_favorites')
      .select('id')
      .eq('user_id', user.id)
      .eq('service_slug', serviceSlug)
      .maybeSingle();

    if (existing) {
      await admin.from('service_favorites').delete().eq('id', existing.id);
      return NextResponse.json({ success: true, favorited: false });
    }

    await admin.from('service_favorites').insert({ user_id: user.id, service_slug: serviceSlug });
    return NextResponse.json({ success: true, favorited: true });
  } catch (err: any) {
    console.error('[/api/pillar4/favorites] Error:', err);
    return NextResponse.json({ success: false, error: 'Could not update favorite.' }, { status: 500 });
  }
}
