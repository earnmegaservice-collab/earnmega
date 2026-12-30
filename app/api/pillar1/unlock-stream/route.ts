import { NextResponse } from 'next/server';
import { checkSafeSpacePair, loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';
import {
  getEffectiveCoins,
  isServerProOrPremium,
  resolveServerPlanTier,
  spendCoinsAtomicServer,
} from '@/lib/server/planTier';

export const dynamic = 'force-dynamic';

const STREAM_VIEW_COST = 10;

export async function POST(request: Request) {
  try {
    const { admin, user, profile: userProfile } = await loadMember(request);
    const body = await request.json().catch(() => ({}));
    const streamId = String(body?.streamId || '').trim();

    if (!streamId) {
      return NextResponse.json({ success: false, error: 'Missing streamId' }, { status: 400 });
    }

    // 1. Verify stream exists and is live
    const { data: streamRecord } = await admin
      .from('live_streams')
      .select('id, host_id, is_live, status, host_age_tier')
      .eq('id', streamId)
      .maybeSingle();

    if (!streamRecord || streamRecord.is_live === false || streamRecord.status === 'ended') {
      return NextResponse.json(
        { success: false, error: 'This live stream has already ended.', code: 'STREAM_ENDED' },
        { status: 410 }
      );
    }

    const hostId = streamRecord.host_id;

    // 2. Host watches own stream for free
    if (hostId && hostId === user.id) {
      return NextResponse.json({
        success: true,
        isHost: true,
        unlocked: true,
        charged: 0,
      });
    }

    // 3. Enforce Safe Space (13-17 vs 18+) isolation
    if (hostId) {
      await checkSafeSpacePair(admin, userProfile, hostId);
    }

    const planTier = resolveServerPlanTier(userProfile);

    // 4. Pro & Premium users watch Live completely FREE (0 coins)
    if (isServerProOrPremium(userProfile)) {
      return NextResponse.json({
        success: true,
        isPro: planTier === 'pro',
        isPremium: planTier === 'premium',
        isProOrPremium: true,
        planTier,
        unlocked: true,
        charged: 0,
        newBalance: getEffectiveCoins(userProfile),
      });
    }

    // 5. Check if already unlocked for this stream session (never double-charge)
    const { data: existingUnlock } = await admin
      .from('live_stream_unlocks')
      .select('id')
      .eq('user_id', user.id)
      .eq('stream_id', streamId)
      .maybeSingle();

    if (existingUnlock) {
      return NextResponse.json({
        success: true,
        alreadyUnlocked: true,
        unlocked: true,
        charged: 0,
        planTier,
        newBalance: getEffectiveCoins(userProfile),
      });
    }

    // 6. Free plan user: deduct 10 coins atomically
    const spend = await spendCoinsAtomicServer(
      admin,
      user.id,
      STREAM_VIEW_COST,
      `WATCH_LIVE:${streamId}`
    );

    if (!spend.success) {
      return NextResponse.json(
        {
          success: false,
          error: 'Insufficient coins',
          code: 'INSUFFICIENT_COINS',
          requiredCoins: STREAM_VIEW_COST,
          balance: spend.newBalance,
          planTier,
        },
        { status: 402 }
      );
    }

    // Record unlock in live_stream_unlocks
    await admin.from('live_stream_unlocks').upsert(
      {
        user_id: user.id,
        stream_id: streamId,
        coins_paid: STREAM_VIEW_COST,
      },
      { onConflict: 'user_id,stream_id' }
    );

    try {
      await admin.from('notifications').insert({
        user_id: user.id,
        type: 'TRANSACTION',
        content: `🔴 Unlocked Live Stream access for ${STREAM_VIEW_COST} coins.`,
      });
    } catch {}

    return NextResponse.json({
      success: true,
      newBalance: spend.newBalance,
      charged: STREAM_VIEW_COST,
      planTier,
      unlocked: true,
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const streamId = String(searchParams.get('streamId') || '').trim();
    if (!streamId) {
      return NextResponse.json({ unlocked: false });
    }

    const { admin, user, profile: viewerProfile } = await loadMember(request);

    // Verify stream exists and is live
    const { data: streamRecord } = await admin
      .from('live_streams')
      .select('id, host_id, is_live, status, host_age_tier')
      .eq('id', streamId)
      .maybeSingle();

    if (!streamRecord || streamRecord.is_live === false || streamRecord.status === 'ended') {
      return NextResponse.json({ unlocked: false, ended: true });
    }

    const hostId = streamRecord.host_id;
    if (hostId && hostId === user.id) {
      return NextResponse.json({ unlocked: true, isHost: true });
    }

    if (hostId) {
      try {
        await checkSafeSpacePair(admin, viewerProfile, hostId);
      } catch {
        return NextResponse.json({ unlocked: false, blocked: true });
      }
    }

    const planTier = resolveServerPlanTier(viewerProfile);
    if (isServerProOrPremium(viewerProfile)) {
      return NextResponse.json({
        unlocked: true,
        isPro: planTier === 'pro',
        isPremium: planTier === 'premium',
        isProOrPremium: true,
        planTier,
      });
    }

    const { data: existingUnlock } = await admin
      .from('live_stream_unlocks')
      .select('id')
      .eq('user_id', user.id)
      .eq('stream_id', streamId)
      .maybeSingle();

    return NextResponse.json({
      unlocked: Boolean(existingUnlock),
      planTier,
      requiredCoins: STREAM_VIEW_COST,
    });
  } catch {
    return NextResponse.json({ unlocked: false });
  }
}
