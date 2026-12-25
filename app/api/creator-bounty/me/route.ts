import { NextResponse } from 'next/server';
import { getServiceRoleClient, tryGetAuthedUser } from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(request: Request) {
  try {
    const admin = getServiceRoleClient();
    const user = await tryGetAuthedUser(request, admin);

    // Public Verified Winners Hall of Fame — strictly real status='paid' rows, zero private payout fields!
    let winners: any[] = [];
    const { data: winnerRows } = await admin
      .from('creator_bounty_claims')
      .select('id, platform, creator_handle, reported_views, milestone_tier, reward_amount_ghs, paid_at, video_url')
      .eq('status', 'paid')
      .order('paid_at', { ascending: false })
      .limit(20);
    if (winnerRows) winners = winnerRows;

    if (!user?.id) {
      return NextResponse.json(
        {
          success: true,
          authenticated: false,
          registration: null,
          claims: [],
          winners,
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const [{ data: reg }, { data: claimRows }] = await Promise.all([
      admin
        .from('creator_bounty_registrations')
        .select('id, creator_code, full_name, email, phone_whatsapp, primary_platform, handle, country_name, created_at')
        .eq('user_id', user.id)
        .maybeSingle(),
      admin
        .from('creator_bounty_claims')
        .select(
          'id, creator_code, platform, video_url, creator_handle, reported_views, reported_likes, reported_comments, milestone_tier, reward_amount_ghs, payout_method, video_published_at, ownership_code_confirmed, status, admin_notes, payout_reference, reviewed_at, paid_at, created_at'
        )
        .eq('user_id', user.id)
        .order('created_at', { ascending: false }),
    ]);

    return NextResponse.json(
      {
        success: true,
        authenticated: true,
        registration: reg || null,
        claims: claimRows || [],
        winners,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err: any) {
    console.error('[/api/creator-bounty/me] Error:', err);
    return NextResponse.json(
      { success: true, authenticated: false, registration: null, claims: [], winners: [], setupPending: true },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
