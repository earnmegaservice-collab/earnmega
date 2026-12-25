import { NextResponse } from 'next/server';
import { computeProfileCompleteness } from '@/lib/pillar1/weekUtils';
import { loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const { admin, user, profile } = await loadMember(request, {
      requirePillar1: true,
      requireOnboarded: false,
    });

    const completeness = computeProfileCompleteness(profile);
    let spotlightJustUnlocked = false;

    // Auto-grant one-time FREE 30-Min Explore & Find Spotlight Boost the moment user reaches 100%!
    if (completeness.isComplete && !completeness.spotlightRewardClaimed) {
      const until = new Date(Date.now() + 30 * 60 * 1000).toISOString();
      const { error } = await admin
        .from('profiles')
        .update({
          spotlight_until: until,
          spotlight_reward_claimed: true,
        })
        .eq('id', user.id);

      if (!error) {
        spotlightJustUnlocked = true;
        completeness.spotlightActive = true;
        completeness.spotlightUntil = until;
        completeness.spotlightRewardClaimed = true;
      }
    }

    return NextResponse.json({
      success: true,
      completeness,
      spotlightJustUnlocked,
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}

export async function POST(request: Request) {
  return GET(request);
}
