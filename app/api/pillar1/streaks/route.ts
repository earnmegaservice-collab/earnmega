import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getUtcDateString } from '@/lib/pillar1/weekUtils';
import { sendPush } from '@/lib/push/sendPush';
import {
  SafeSpaceError,
  checkSafeSpacePair,
  loadMember,
  safeSpaceErrorResponse,
} from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';

const StreakActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('touch'),
    partnerId: z.string().uuid(),
  }),
  z.object({
    action: z.literal('refill'),
  }),
]);

const REFILL_COST_COINS = 25;

function diffUtcDays(olderDateStr: string, newerDateStr: string): number {
  const a = Date.parse(`${olderDateStr}T00:00:00Z`);
  const b = Date.parse(`${newerDateStr}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 999;
  return Math.round((b - a) / (24 * 60 * 60 * 1000));
}

export async function GET(request: Request) {
  try {
    const { admin, user, profile } = await loadMember(request, {
      requirePillar1: true,
      requireOnboarded: false,
    });

    const todayStr = getUtcDateString();
    const { data: rows, error } = await admin
      .from('chat_streaks')
      .select('id, user_a, user_b, streak_days, last_message_date, freeze_shields_used, updated_at')
      .or(`user_a.eq.${user.id},user_b.eq.${user.id}`)
      .order('streak_days', { ascending: false })
      .limit(100);

    if (error && (error.code === '42P01' || error.code === 'PGRST205')) {
      return NextResponse.json({
        success: true,
        freezesRemaining: Number(profile.streak_freezes_remaining ?? 1),
        streaks: [],
      });
    }

    const streaks = (rows || []).map((r: any) => {
      const partnerId = r.user_a === user.id ? r.user_b : r.user_a;
      const gap = r.last_message_date ? diffUtcDays(String(r.last_message_date), todayStr) : 99;
      return {
        id: r.id,
        partnerId,
        streakDays: Number(r.streak_days || 0),
        lastMessageDate: r.last_message_date,
        freezeShieldsUsed: Number(r.freeze_shields_used || 0),
        atRisk: Number(r.streak_days || 0) >= 3 && gap === 1,
      };
    });

    return NextResponse.json({
      success: true,
      freezesRemaining: Number(profile.streak_freezes_remaining ?? 1),
      streaks,
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}

export async function POST(request: Request) {
  try {
    const { admin, user, profile } = await loadMember(request, {
      requirePillar1: true,
      requireOnboarded: false,
    });

    const body = StreakActionSchema.parse(await request.json().catch(() => ({})));

    if (body.action === 'refill') {
      const currentCoins = Math.max(Number(profile.coins ?? 0), Number(profile.coin_balance ?? 0));
      if (currentCoins < REFILL_COST_COINS) {
        return NextResponse.json(
          {
            success: false,
            code: 'INSUFFICIENT_COINS',
            error: `You need ${REFILL_COST_COINS} Coins to refill a Streak Freeze Shield.`,
            requiredCoins: REFILL_COST_COINS,
            balance: currentCoins,
          },
          { status: 402 }
        );
      }
      const nextCoins = currentCoins - REFILL_COST_COINS;
      const nextFreezes = Number(profile.streak_freezes_remaining ?? 0) + 1;
      await admin
        .from('profiles')
        .update({
          coins: nextCoins,
          coin_balance: nextCoins,
          streak_freezes_remaining: nextFreezes,
        })
        .eq('id', user.id);

      return NextResponse.json({
        success: true,
        freezesRemaining: nextFreezes,
        newBalance: nextCoins,
        message: '🛡️ +1 Streak Freeze Shield added to your account!',
      });
    }

    // action === 'touch'
    const targetProfile = await checkSafeSpacePair(admin, profile, body.partnerId);
    if (!targetProfile) {
      return NextResponse.json({ success: true, skipped: true });
    }

    const [userA, userB] = [user.id, body.partnerId].sort();
    const todayStr = getUtcDateString();

    const { data: existing, error: selErr } = await admin
      .from('chat_streaks')
      .select('*')
      .eq('user_a', userA)
      .eq('user_b', userB)
      .maybeSingle();

    if (selErr && (selErr.code === '42P01' || selErr.code === 'PGRST205')) {
      return NextResponse.json({ success: true, tablePending: true });
    }

    if (!existing) {
      await admin.from('chat_streaks').insert({
        user_a: userA,
        user_b: userB,
        streak_days: 1,
        last_message_date: todayStr,
        freeze_shields_used: 0,
      });
      return NextResponse.json({
        success: true,
        streakDays: 1,
        freezeUsed: false,
      });
    }

    const lastDate = String(existing.last_message_date || '');
    const gap = lastDate ? diffUtcDays(lastDate, todayStr) : 99;
    const prevDays = Number(existing.streak_days || 1);

    if (gap <= 0) {
      return NextResponse.json({
        success: true,
        streakDays: prevDays,
        freezeUsed: false,
      });
    }

    let nextDays = 1;
    let freezeUsed = false;
    let nextShieldsUsed = Number(existing.freeze_shields_used || 0);

    if (gap === 1) {
      nextDays = prevDays + 1;
    } else if (gap === 2 && prevDays >= 3) {
      const { isServerPremium } = await import('@/lib/server/planTier');
      const myUnlimited = isServerPremium(profile);
      const partnerUnlimited = isServerPremium(targetProfile);
      const myFreezes = Number(profile.streak_freezes_remaining ?? 0);
      const partnerFreezes = Number(targetProfile.streak_freezes_remaining ?? 0);

      if (myUnlimited || partnerUnlimited) {
        // Premium VIP Unlimited Auto-Shield saves the streak at 0 shield cost!
        nextDays = prevDays + 1;
        nextShieldsUsed += 1;
        freezeUsed = true;
      } else if (myFreezes >= 1) {
        await admin
          .from('profiles')
          .update({ streak_freezes_remaining: myFreezes - 1 })
          .eq('id', user.id);
        nextDays = prevDays + 1;
        nextShieldsUsed += 1;
        freezeUsed = true;

        const partnerName = targetProfile.username || targetProfile.full_name || 'your friend';
        await sendPush({
          recipientId: user.id,
          actorId: body.partnerId,
          type: 'streak',
          inboxType: 'streak',
          title: '🛡️ Streak Freeze Activated!',
          body: `🛡️ Your Streak Freeze saved your ${prevDays}-day streak with ${partnerName}!`,
          actionUrl: `/?tab=chats&chatWith=${encodeURIComponent(body.partnerId)}`,
        }).catch(() => {});
      } else if (partnerFreezes >= 1) {
        await admin
          .from('profiles')
          .update({ streak_freezes_remaining: partnerFreezes - 1 })
          .eq('id', body.partnerId);
        nextDays = prevDays + 1;
        nextShieldsUsed += 1;
        freezeUsed = true;

        const myName = profile.username || profile.full_name || 'your friend';
        await sendPush({
          recipientId: body.partnerId,
          actorId: user.id,
          type: 'streak',
          inboxType: 'streak',
          title: '🛡️ Streak Freeze Activated!',
          body: `🛡️ Your Streak Freeze saved your ${prevDays}-day streak with ${myName}!`,
          actionUrl: `/?tab=chats&chatWith=${encodeURIComponent(user.id)}`,
        }).catch(() => {});
      } else {
        nextDays = 1;
      }
    } else {
      nextDays = 1;
    }

    await admin
      .from('chat_streaks')
      .update({
        streak_days: nextDays,
        last_message_date: todayStr,
        freeze_shields_used: nextShieldsUsed,
        updated_at: new Date().toISOString(),
      })
      .eq('id', existing.id);

    return NextResponse.json({
      success: true,
      streakDays: nextDays,
      freezeUsed,
      freezeShieldsUsed: nextShieldsUsed,
    });
  } catch (err) {
    if (err instanceof SafeSpaceError) return safeSpaceErrorResponse(err);
    return safeSpaceErrorResponse(err);
  }
}
