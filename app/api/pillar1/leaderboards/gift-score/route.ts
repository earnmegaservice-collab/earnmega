import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentWeekWindowUtc } from '@/lib/pillar1/weekUtils';
import { getViewerAgeTier } from '@/lib/pillar1/safeSpace';
import { loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';

const GiftScoreSchema = z.object({
  coins: z.number().int().min(1).max(1000000),
});

export async function POST(request: Request) {
  try {
    const { admin, user, profile } = await loadMember(request, {
      requirePillar1: true,
      requireOnboarded: false,
    });
    const { coins } = GiftScoreSchema.parse(await request.json().catch(() => ({})));
    const { weekStartDate } = getCurrentWeekWindowUtc();
    const tier = getViewerAgeTier(profile) || 'adult';

    const { data: existing } = await admin
      .from('weekly_gift_scores')
      .select('id, total_coins, gifts_count')
      .eq('sender_id', user.id)
      .eq('week_start', weekStartDate)
      .maybeSingle();

    if (existing?.id) {
      await admin
        .from('weekly_gift_scores')
        .update({
          total_coins: Number(existing.total_coins || 0) + coins,
          gifts_count: Number(existing.gifts_count || 0) + 1,
          updated_at: new Date().toISOString(),
        })
        .eq('id', existing.id);
    } else {
      await admin.from('weekly_gift_scores').insert({
        sender_id: user.id,
        age_tier: tier,
        week_start: weekStartDate,
        total_coins: coins,
        gifts_count: 1,
      });
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
