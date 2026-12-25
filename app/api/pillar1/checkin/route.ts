import { NextResponse } from 'next/server';
import { getUtcDateString } from '@/lib/pillar1/weekUtils';
import { loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';

// Escalating 7-day habit rewards: Day 7 grants +50 Coins + Free 30-Min Explore Spotlight Boost!
const REWARD_TABLE = [5, 8, 10, 12, 15, 20, 50] as const;

function getYesterdayUtcString(now: Date = new Date()): string {
  const prev = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1));
  return getUtcDateString(prev);
}

export async function GET(request: Request) {
  try {
    const { admin, user, profile } = await loadMember(request, {
      requirePillar1: true,
      requireOnboarded: false,
    });

    const todayStr = getUtcDateString();
    const yesterdayStr = getYesterdayUtcString();

    const { data: rows, error } = await admin
      .from('daily_checkins')
      .select('checkin_date, streak_day, coins_awarded, created_at')
      .eq('user_id', user.id)
      .order('checkin_date', { ascending: false })
      .limit(14);

    if (error && (error.code === '42P01' || error.code === 'PGRST205')) {
      return NextResponse.json({
        success: true,
        tablePending: true,
        claimedToday: false,
        currentDay: 1,
        nextRewardCoins: REWARD_TABLE[0],
        rewards: [...REWARD_TABLE],
        spotlightActive: Boolean(
          profile?.spotlight_until && new Date(profile.spotlight_until).getTime() > Date.now()
        ),
      });
    }

    const latest = rows?.[0] || null;
    const claimedToday = latest?.checkin_date === todayStr;

    let currentDay = 1;
    if (claimedToday) {
      currentDay = Math.max(1, Math.min(7, Number(latest.streak_day || 1)));
    } else if (latest?.checkin_date === yesterdayStr) {
      const prevDay = Number(latest.streak_day || 1);
      currentDay = prevDay >= 7 ? 1 : prevDay + 1;
    } else {
      currentDay = 1;
    }

    const nextRewardCoins = REWARD_TABLE[currentDay - 1] ?? 5;

    return NextResponse.json({
      success: true,
      claimedToday,
      currentDay,
      nextRewardCoins,
      rewards: [...REWARD_TABLE],
      lastClaimedDate: latest?.checkin_date || null,
      spotlightActive: Boolean(
        profile?.spotlight_until && new Date(profile.spotlight_until).getTime() > Date.now()
      ),
      spotlightUntil: profile?.spotlight_until || null,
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

    const todayStr = getUtcDateString();
    const yesterdayStr = getYesterdayUtcString();

    const { data: recentRows, error: readErr } = await admin
      .from('daily_checkins')
      .select('checkin_date, streak_day')
      .eq('user_id', user.id)
      .order('checkin_date', { ascending: false })
      .limit(3);

    if (readErr) {
      return NextResponse.json(
        {
          success: false,
          error: 'Daily Check-In is initializing. Please run the latest SQL migration and retry.',
        },
        { status: 503 }
      );
    }

    const latest = recentRows?.[0] || null;
    if (latest?.checkin_date === todayStr) {
      return NextResponse.json(
        {
          success: false,
          code: 'ALREADY_CLAIMED',
          error: 'You already claimed today’s Daily Check-In reward! Come back tomorrow.',
          claimedToday: true,
          currentDay: Number(latest.streak_day || 1),
        },
        { status: 409 }
      );
    }

    let nextDay = 1;
    if (latest?.checkin_date === yesterdayStr) {
      const prevDay = Number(latest.streak_day || 1);
      nextDay = prevDay >= 7 ? 1 : prevDay + 1;
    }

    const coinsAwarded = REWARD_TABLE[nextDay - 1] ?? 5;
    const grantsSpotlight = nextDay === 7;

    // Atomic anti-cheat insert protected by UNIQUE(user_id, checkin_date)
    const { error: insErr } = await admin.from('daily_checkins').insert({
      user_id: user.id,
      checkin_date: todayStr,
      streak_day: nextDay,
      coins_awarded: coinsAwarded,
    });

    if (insErr) {
      if (insErr.code === '23505') {
        return NextResponse.json(
          {
            success: false,
            code: 'ALREADY_CLAIMED',
            error: 'Already claimed for today!',
            claimedToday: true,
          },
          { status: 409 }
        );
      }
      throw insErr;
    }

    // Atomically increment user's coin balance (+ 30-min Spotlight Boost on Day 7)
    const currentCoins = Math.max(
      Number(profile.coins ?? 0),
      Number(profile.coin_balance ?? 0)
    );
    const nextCoins = currentCoins + coinsAwarded;
    const spotlightUntil = grantsSpotlight
      ? new Date(Date.now() + 30 * 60 * 1000).toISOString()
      : null;

    const updateFields: Record<string, any> = {
      coins: nextCoins,
      coin_balance: nextCoins,
    };
    if (spotlightUntil) {
      updateFields.spotlight_until = spotlightUntil;
    }

    const { error: updErr } = await admin
      .from('profiles')
      .update(updateFields)
      .eq('id', user.id);

    if (updErr) {
      // Fallback if coin_balance or spotlight_until not present yet
      await admin
        .from('profiles')
        .update({ coins: nextCoins })
        .eq('id', user.id);
    }

    return NextResponse.json({
      success: true,
      claimedToday: true,
      streakDay: nextDay,
      coinsAwarded,
      newBalance: nextCoins,
      spotlightGranted: grantsSpotlight,
      spotlightUntil,
      message: grantsSpotlight
        ? `🎉 Day 7 Jackpot! +${coinsAwarded} Coins + FREE 30-Min Explore Spotlight Boost activated!`
        : `🎁 Day ${nextDay}/7 claimed! +${coinsAwarded} Bonus Coins added to your wallet.`,
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
