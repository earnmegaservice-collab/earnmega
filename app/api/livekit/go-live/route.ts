import { NextResponse } from 'next/server';
import { loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';
import {
  getEffectiveCoins,
  isServerProOrPremium,
  refundCoinsAtomicServer,
  resolveServerPlanTier,
  spendCoinsAtomicServer,
} from '@/lib/server/planTier';

export const dynamic = 'force-dynamic';

const GO_LIVE_FREE_PLAN_COST = 20;
const ACTIVE_SESSION_WINDOW_MS = 6 * 60 * 60 * 1000;

/**
 * POST /api/livekit/go-live
 * Enforces the server-side Go Live paywall BEFORE LiveKit host token issuance:
 * - Pro & Premium users: FREE (0 coins)
 * - Free plan users: 20 coins deducted atomically ONCE per active broadcast session
 *   (reconnecting to an already-paid active session never double-charges).
 * Also supports action: 'END' (closes session) and action: 'REFUND_ON_INIT_FAIL'.
 */
export async function POST(request: Request) {
  try {
    const { admin, user, profile } = await loadMember(request);
    const body = await request.json().catch(() => ({}));
    const action = String(body?.action || 'START').toUpperCase();
    const roomName = `live_${user.id}`;

    if (action === 'END') {
      await admin
        .from('live_host_sessions')
        .update({ ended_at: new Date().toISOString() })
        .eq('host_id', user.id)
        .eq('room_name', roomName)
        .is('ended_at', null);

      return NextResponse.json({ success: true, ended: true });
    }

    if (action === 'REFUND_ON_INIT_FAIL') {
      const sessionId = typeof body?.sessionId === 'string' ? body.sessionId : null;
      if (!sessionId) {
        return NextResponse.json({ success: false, error: 'Missing sessionId' }, { status: 400 });
      }
      // Only refund if session was created within the last 90 seconds and paid coins > 0
      const recentCutoff = new Date(Date.now() - 90_000).toISOString();
      const { data: sessionRow } = await admin
        .from('live_host_sessions')
        .select('id, coins_paid, ended_at, created_at')
        .eq('id', sessionId)
        .eq('host_id', user.id)
        .is('ended_at', null)
        .gte('created_at', recentCutoff)
        .maybeSingle();

      if (!sessionRow) {
        return NextResponse.json({ success: true, refunded: false });
      }

      const { data: closed } = await admin
        .from('live_host_sessions')
        .update({ ended_at: new Date().toISOString() })
        .eq('id', sessionRow.id)
        .is('ended_at', null)
        .select('id')
        .maybeSingle();

      if (closed && Number(sessionRow.coins_paid || 0) > 0) {
        const ref = await refundCoinsAtomicServer(
          admin,
          user.id,
          Number(sessionRow.coins_paid),
          'GO_LIVE_INIT_FAILED_REFUND'
        );
        return NextResponse.json({
          success: true,
          refunded: true,
          newBalance: ref.newBalance,
        });
      }
      return NextResponse.json({ success: true, refunded: false });
    }

    // 1. Check global admin live stream lock
    const { data: settings } = await admin
      .from('platform_settings')
      .select('disable_live_streams, lock_pillar1, maintenance_mode')
      .eq('id', 1)
      .maybeSingle();

    if (settings?.disable_live_streams || settings?.lock_pillar1 || settings?.maintenance_mode) {
      return NextResponse.json(
        {
          success: false,
          blocked: true,
          error: 'Live streaming is temporarily disabled by the Administrator.',
        },
        { status: 403 }
      );
    }

    const planTier = resolveServerPlanTier(profile);
    const isProOrPremium = isServerProOrPremium(profile);

    // 2. Pro & Premium users Go Live FREE (0 coins)
    if (isProOrPremium) {
      const { data: session } = await admin
        .from('live_host_sessions')
        .insert({
          host_id: user.id,
          room_name: roomName,
          coins_paid: 0,
          plan_tier: planTier,
        })
        .select('id')
        .single();

      return NextResponse.json({
        success: true,
        roomName,
        sessionId: session?.id || null,
        charged: 0,
        freeUnlimited: true,
        planTier,
        newBalance: getEffectiveCoins(profile),
      });
    }

    // 3. Free plan users: check for an existing active paid session so reconnects NEVER double-charge
    const activeWindowIso = new Date(Date.now() - ACTIVE_SESSION_WINDOW_MS).toISOString();
    const { data: existingSession } = await admin
      .from('live_host_sessions')
      .select('id, coins_paid, created_at')
      .eq('host_id', user.id)
      .eq('room_name', roomName)
      .is('ended_at', null)
      .gte('created_at', activeWindowIso)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (existingSession) {
      return NextResponse.json({
        success: true,
        roomName,
        sessionId: existingSession.id,
        charged: 0,
        reconnected: true,
        planTier,
        newBalance: getEffectiveCoins(profile),
      });
    }

    // 4. Atomic 20-coin deduction for Free plan user
    const spendResult = await spendCoinsAtomicServer(
      admin,
      user.id,
      GO_LIVE_FREE_PLAN_COST,
      'GO_LIVE'
    );

    if (!spendResult.success) {
      return NextResponse.json(
        {
          success: false,
          code: 'INSUFFICIENT_COINS',
          error: 'Going Live requires 20 coins, or upgrade to Pro/Premium for unlimited free Live.',
          requiredCoins: GO_LIVE_FREE_PLAN_COST,
          balance: spendResult.newBalance,
          planTier,
        },
        { status: 402 }
      );
    }

    const { data: createdSession, error: sessErr } = await admin
      .from('live_host_sessions')
      .insert({
        host_id: user.id,
        room_name: roomName,
        coins_paid: GO_LIVE_FREE_PLAN_COST,
        plan_tier: planTier,
      })
      .select('id')
      .single();

    if (sessErr || !createdSession) {
      await refundCoinsAtomicServer(admin, user.id, GO_LIVE_FREE_PLAN_COST, 'GO_LIVE_SESSION_INSERT_FAIL');
      return NextResponse.json(
        { success: false, error: 'Could not initialize live session. Your 20 coins were refunded.' },
        { status: 500 }
      );
    }

    try {
      await admin.from('notifications').insert({
        user_id: user.id,
        type: 'TRANSACTION',
        content: `🎥 Started HorPal Live broadcast (${GO_LIVE_FREE_PLAN_COST} coins).`,
      });
    } catch {}

    return NextResponse.json({
      success: true,
      roomName,
      sessionId: createdSession.id,
      charged: GO_LIVE_FREE_PLAN_COST,
      planTier,
      newBalance: spendResult.newBalance,
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
