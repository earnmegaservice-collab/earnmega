import { NextResponse } from 'next/server';
import {
  getEffectiveCoins,
  isServerProOrPremium,
  resolveServerPlanTier,
  spendCoinsAtomicServer,
  type ServerPlanTier,
} from '@/lib/server/planTier';
import { getServiceRoleClient, resolveAuthedUser, safeSpaceErrorResponse } from '@/lib/server/safeSpace';
import { assertWalletNotFrozen } from '@/lib/server/userGuards';

export const dynamic = 'force-dynamic';

export type NormalizedTier = ServerPlanTier;

// Server-authoritative actions that are FREE (0 coins) for Pro & Premium plan users
const PRO_AND_PREMIUM_FREE_ACTIONS = new Set([
  'STATUS_VIEW',
  'GO_LIVE',
  'WATCH_LIVE',
]);

export async function POST(request: Request) {
  try {
    const admin = getServiceRoleClient();
    const body = await request.json();
    const {
      action,
      actionName,
      requiredCoins,
      bypassTiers = [],
      receiverId,
      metadata = {},
    } = body;

    const actionCode = String(action || '').trim().toUpperCase();
    const coinsToSpend = Math.max(0, Math.floor(Number(requiredCoins || 0)));

    // Strictly verify acting user via Bearer token or auth cookie (never trust client bodyUserId)
    const user = await resolveAuthedUser(request, admin);
    const userId = user.id;

    const frozenResp = await assertWalletNotFrozen(admin, userId);
    if (frozenResp) return frozenResp;

    const { data: profile, error: profileError } = await admin
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle();

    if (profileError || !profile) {
      return NextResponse.json(
        { error: 'User profile not found', code: 'PROFILE_NOT_FOUND' },
        { status: 404 }
      );
    }

    // Module 9 hard guard: AI personas, Relay accounts, and Bucket profiles NEVER send gifts
    if (receiverId && (profile.persona_kind || profile.is_bot === true)) {
      return NextResponse.json(
        {
          success: false,
          code: 'GIFTING_DISABLED',
          error: 'This account type cannot send gifts.',
        },
        { status: 403 }
      );
    }

    const activeTier = resolveServerPlanTier(profile);
    const currentCoins = getEffectiveCoins(profile);

    // Pro & Premium users get FREE unlimited Statuses, Go Live, and Watch Live
    const normalizedBypassTiers: ServerPlanTier[] = Array.isArray(bypassTiers)
      ? bypassTiers
          .map((t: string) => String(t).toLowerCase() as ServerPlanTier)
          .filter((t): t is ServerPlanTier => t === 'pro' || t === 'premium')
      : [];

    const isFreeActionForTier =
      !receiverId &&
      (isServerProOrPremium(profile) && PRO_AND_PREMIUM_FREE_ACTIONS.has(actionCode)
        ? true
        : normalizedBypassTiers.includes(activeTier));

    if (isFreeActionForTier || coinsToSpend === 0) {
      return NextResponse.json({
        success: true,
        bypassed: true,
        tier: activeTier,
        deducted: 0,
        balance: currentCoins,
        action: actionCode || action,
      });
    }

    // Atomic Postgres RPC deduction (prevents double-spend race conditions)
    const spendResult = await spendCoinsAtomicServer(
      admin,
      userId,
      coinsToSpend,
      actionCode || actionName || 'PILLAR1_SPEND'
    );

    if (!spendResult.success) {
      return NextResponse.json(
        {
          success: false,
          code: 'INSUFFICIENT_COINS',
          error: `You need ${coinsToSpend} Coins to ${actionName || 'unlock this feature'}. Top up or Go Pro!`,
          requiredCoins: coinsToSpend,
          balance: spendResult.newBalance,
          tier: activeTier,
        },
        { status: 402 }
      );
    }

    // Credit receiver if transferring coins directly (1-on-1 gift fallback)
    let receiverNewBalance: number | null = null;
    if (receiverId && coinsToSpend > 0) {
      const { data: receiverProfile } = await admin
        .from('profiles')
        .select('id, coins, coin_balance, coins_gifted')
        .eq('id', receiverId)
        .maybeSingle();

      if (receiverProfile) {
        const currentReceiverCoins = getEffectiveCoins(receiverProfile);
        receiverNewBalance = currentReceiverCoins + coinsToSpend;
        await admin
          .from('profiles')
          .update({
            coins: receiverNewBalance,
            coin_balance: receiverNewBalance,
            coins_gifted: (Number(receiverProfile.coins_gifted) || 0) + coinsToSpend,
          })
          .eq('id', receiverId);
      }
    }

    // Record durable server-side status unlock if action is STATUS_VIEW
    if (actionCode === 'STATUS_VIEW' && metadata?.statusOwnerId) {
      try {
        const todayKey = new Date().toISOString().slice(0, 10);
        await admin.from('status_unlocks').upsert(
          {
            user_id: userId,
            status_owner_id: String(metadata.statusOwnerId),
            status_id: metadata.statusId ? String(metadata.statusId) : null,
            unlocked_date: todayKey,
            coins_paid: coinsToSpend,
          },
          { onConflict: 'user_id,status_owner_id,unlocked_date' }
        );
      } catch {
        /* non-blocking */
      }
    }

    return NextResponse.json({
      success: true,
      bypassed: false,
      deducted: coinsToSpend,
      balance: spendResult.newBalance,
      receiverBalance: receiverNewBalance,
      tier: activeTier,
      action: actionCode || action,
      metadata,
    });
  } catch (error) {
    return safeSpaceErrorResponse(error);
  }
}
