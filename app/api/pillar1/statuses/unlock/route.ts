import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getUtcDailyKey } from '@/lib/server/persona/dailyStatus';
import {
  getEffectiveCoins,
  isServerProOrPremium,
  resolveServerPlanTier,
  spendCoinsAtomicServer,
} from '@/lib/server/planTier';
import { checkSafeSpacePair, loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';

const UnlockStatusSchema = z.object({
  statusOwnerId: z.string().uuid(),
  statusId: z.string().uuid().optional().nullable(),
});

const STATUS_UNLOCK_COST = 10;

export async function POST(request: Request) {
  try {
    const { admin, user, profile } = await loadMember(request, {
      requirePillar1: true,
      requireOnboarded: false,
    });

    const parsed = UnlockStatusSchema.parse(await request.json());
    const ownerId = parsed.statusOwnerId;
    const planTier = resolveServerPlanTier(profile);
    const currentBalance = getEffectiveCoins(profile);

    // 1. Own status is always free
    if (ownerId === user.id) {
      return NextResponse.json({
        success: true,
        unlocked: true,
        charged: 0,
        freeUnlimited: true,
        planTier,
        newBalance: currentBalance,
      });
    }

    // 2. Enforce Safe Space isolation
    await checkSafeSpacePair(admin, profile, ownerId);

    // 3. Pro & Premium plan users view ALL statuses completely FREE (0 coins, no deduction)
    if (isServerProOrPremium(profile)) {
      return NextResponse.json({
        success: true,
        unlocked: true,
        charged: 0,
        freeUnlimited: true,
        planTier,
        newBalance: currentBalance,
      });
    }

    // 4. Free plan users: check if already unlocked for this owner today
    const todayKey = getUtcDailyKey();
    const { data: existing } = await admin
      .from('status_unlocks')
      .select('id')
      .eq('user_id', user.id)
      .eq('status_owner_id', ownerId)
      .eq('unlocked_date', todayKey)
      .maybeSingle();

    if (existing) {
      return NextResponse.json({
        success: true,
        unlocked: true,
        alreadyUnlocked: true,
        charged: 0,
        planTier,
        newBalance: currentBalance,
      });
    }

    // 5. Deduct 10 coins atomically via Postgres RPC
    const spend = await spendCoinsAtomicServer(
      admin,
      user.id,
      STATUS_UNLOCK_COST,
      `STATUS_VIEW:${ownerId}`
    );

    if (!spend.success) {
      return NextResponse.json(
        {
          success: false,
          code: 'INSUFFICIENT_COINS',
          error: `You need ${STATUS_UNLOCK_COST} Coins to unlock this status, or Go Pro for unlimited free statuses.`,
          requiredCoins: STATUS_UNLOCK_COST,
          balance: spend.newBalance,
          planTier,
        },
        { status: 402 }
      );
    }

    // 6. Record durable server-side unlock
    await admin.from('status_unlocks').upsert(
      {
        user_id: user.id,
        status_owner_id: ownerId,
        status_id: parsed.statusId || null,
        unlocked_date: todayKey,
        coins_paid: STATUS_UNLOCK_COST,
      },
      { onConflict: 'user_id,status_owner_id,unlocked_date' }
    );

    return NextResponse.json({
      success: true,
      unlocked: true,
      charged: STATUS_UNLOCK_COST,
      planTier,
      newBalance: spend.newBalance,
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
