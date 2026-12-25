import { NextResponse } from 'next/server';
import { getCurrentWeekWindowUtc } from '@/lib/pillar1/weekUtils';
import {
  extractCandidatePhotos,
  getViewerAgeTier,
  isCandidateEligibleForTier,
} from '@/lib/pillar1/safeSpace';
import { flagForCountry } from '@/lib/geoDetect';
import {
  SafeSpaceError,
  loadBlockedIds,
  loadMember,
  safeSpaceErrorResponse,
} from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';

type BoardTab = 'gifters' | 'streaks' | 'stars';

interface BoardEntry {
  userId: string;
  username: string;
  fullName: string;
  avatarUrl: string | null;
  countryFlag: string | null;
  isVerified: boolean;
  score: number;
  scoreLabel: string;
  rank: number;
}

export async function GET(request: Request) {
  try {
    const { admin, user, profile } = await loadMember(request, {
      requirePillar1: true,
      requireOnboarded: false,
    });

    const tier = getViewerAgeTier(profile);
    if (!tier) {
      throw new SafeSpaceError(
        403,
        'AGE_UNVERIFIED',
        'Please complete your date of birth in Global Chat setup first.'
      );
    }

    const url = new URL(request.url);
    const rawTab = String(url.searchParams.get('tab') || 'gifters').toLowerCase();
    const tab: BoardTab =
      rawTab === 'streaks' || rawTab === 'stars' ? rawTab : 'gifters';

    const { weekStartIso, weekStartDate, nextResetIso } = getCurrentWeekWindowUtc();
    const blocked = await loadBlockedIds(admin, user.id);

    // Helper: load profile map & strictly filter to viewer's OWN safe-space tier (ZERO teen/adult mixing!)
    const loadSafeProfiles = async (ids: string[]) => {
      const uniqueIds = Array.from(new Set([...ids, user.id])).slice(0, 300);
      if (uniqueIds.length === 0) return new Map<string, any>();

      const { data: profs } = await admin
        .from('profiles')
        .select('*')
        .in('id', uniqueIds);

      const map = new Map<string, any>();
      for (const p of profs || []) {
        if (!p?.id) continue;
        if (p.id === user.id) {
          map.set(p.id, p);
          continue;
        }
        const checked = isCandidateEligibleForTier(p, profile, tier, blocked, {
          allowNoPhotoHumans: true,
        });
        if (checked) {
          map.set(p.id, p);
        }
      }
      return map;
    };

    const scoreMap = new Map<string, number>();

    if (tab === 'gifters') {
      // 1. Primary: weekly_gift_scores table (strictly scoped by week_start & age_tier)
      const { data: scoreRows, error: scoreErr } = await admin
        .from('weekly_gift_scores')
        .select('sender_id, total_coins')
        .eq('week_start', weekStartDate)
        .eq('age_tier', tier)
        .order('total_coins', { ascending: false })
        .limit(100);

      if (!scoreErr && Array.isArray(scoreRows) && scoreRows.length > 0) {
        for (const row of scoreRows) {
          if (!row?.sender_id) continue;
          scoreMap.set(
            row.sender_id,
            (scoreMap.get(row.sender_id) || 0) + Number(row.total_coins || 0)
          );
        }
      } else {
        // Fallback: aggregate this week's gift messages & live_gifts cleanly
        const [dmGiftsRes, liveGiftsRes] = await Promise.all([
          admin
            .from('messages')
            .select('sender_id, content')
            .eq('message_type', 'gift')
            .gte('created_at', weekStartIso)
            .limit(800)
            .then((r) => r.data || [], () => []),
          admin
            .from('live_gifts')
            .select('sender_id, coin_value')
            .gte('created_at', weekStartIso)
            .limit(800)
            .then((r) => r.data || [], () => []),
        ]);

        for (const m of dmGiftsRes as any[]) {
          if (!m?.sender_id) continue;
          const match = /\[GIFT:[^:]+:[^:]+:(\d+)\]/.exec(String(m.content || ''));
          const coins = match ? Number(match[1]) : 10;
          scoreMap.set(m.sender_id, (scoreMap.get(m.sender_id) || 0) + coins);
        }
        for (const g of liveGiftsRes as any[]) {
          if (!g?.sender_id) continue;
          scoreMap.set(
            g.sender_id,
            (scoreMap.get(g.sender_id) || 0) + Number(g.coin_value || 0)
          );
        }
      }
    } else if (tab === 'streaks') {
      const { data: streakRows } = await admin
        .from('chat_streaks')
        .select('user_a, user_b, streak_days')
        .order('streak_days', { ascending: false })
        .limit(200)
        .then((r) => r, () => ({ data: [] as any[] }));

      for (const s of (streakRows || []) as any[]) {
        const days = Number(s.streak_days || 0);
        if (days <= 0) continue;
        if (s.user_a) scoreMap.set(s.user_a, Math.max(scoreMap.get(s.user_a) || 0, days));
        if (s.user_b) scoreMap.set(s.user_b, Math.max(scoreMap.get(s.user_b) || 0, days));
      }
    } else {
      // 'stars' — Rising Stars: weekly waves received * 10 + weekly check-ins * 15 + active/verified boost
      const [wavesRes, checkinsRes] = await Promise.all([
        admin
          .from('profile_waves')
          .select('recipient_id')
          .gte('created_at', weekStartIso)
          .limit(1000)
          .then((r) => r.data || [], () => []),
        admin
          .from('daily_checkins')
          .select('user_id, streak_day')
          .gte('checkin_date', weekStartDate)
          .limit(1000)
          .then((r) => r.data || [], () => []),
      ]);

      for (const w of wavesRes as any[]) {
        if (!w?.recipient_id) continue;
        scoreMap.set(w.recipient_id, (scoreMap.get(w.recipient_id) || 0) + 10);
      }
      for (const c of checkinsRes as any[]) {
        if (!c?.user_id) continue;
        scoreMap.set(
          c.user_id,
          (scoreMap.get(c.user_id) || 0) + 15 + Number(c.streak_day || 1) * 3
        );
      }

      // Seed active verified safe-space members so Rising Stars always feels vibrant on Monday morning
      if (scoreMap.size < 10) {
        let q: any = admin
          .from('profiles')
          .select('id, coins_gifted, is_face_verified')
          .eq('has_paid_global_chat', true)
          .or('is_suspended.is.null,is_suspended.eq.false')
          .order('last_seen_at', { ascending: false })
          .limit(50);
        if (tier === 'teen') {
          q = q.eq('age_tier', 'teen').is('persona_kind', null).not('is_bot', 'is', true);
        }
        const { data: activeRows } = await q;
        for (const r of (activeRows || []) as any[]) {
          if (!r?.id) continue;
          const base =
            (r.is_face_verified ? 25 : 10) +
            Math.min(50, Math.floor(Number(r.coins_gifted || 0) / 20));
          scoreMap.set(r.id, (scoreMap.get(r.id) || 0) + base);
        }
      }
    }

    const candidateIds = Array.from(scoreMap.keys());
    const safeProfileMap = await loadSafeProfiles(candidateIds);

    const formatScoreLabel = (score: number): string => {
      if (tab === 'gifters') return `${score.toLocaleString()} Coins`;
      if (tab === 'streaks') return `${score}d Flame`;
      return `${score.toLocaleString()} Star Pts`;
    };

    const rankedAll: BoardEntry[] = [];
    for (const [uid, score] of scoreMap.entries()) {
      const p = safeProfileMap.get(uid);
      if (!p || score <= 0) continue;
      const photos = extractCandidatePhotos(p);
      rankedAll.push({
        userId: p.id,
        username: p.username || p.full_name || 'Member',
        fullName: p.full_name || p.username || 'Member',
        avatarUrl: photos[0] || null,
        countryFlag: flagForCountry(p.country_code) || null,
        isVerified: Boolean(p.is_face_verified || p.is_verified),
        score,
        scoreLabel: formatScoreLabel(score),
        rank: 0,
      });
    }

    rankedAll.sort((a, b) => b.score - a.score);
    rankedAll.forEach((entry, idx) => {
      entry.rank = idx + 1;
    });

    const myEntry = rankedAll.find((e) => e.userId === user.id) || {
      userId: user.id,
      username: profile.username || profile.full_name || 'You',
      fullName: profile.full_name || profile.username || 'You',
      avatarUrl: extractCandidatePhotos(profile)[0] || null,
      countryFlag: flagForCountry(profile.country_code) || null,
      isVerified: Boolean(profile.is_face_verified || profile.is_verified),
      score: scoreMap.get(user.id) || 0,
      scoreLabel: formatScoreLabel(scoreMap.get(user.id) || 0),
      rank: rankedAll.length + 1,
    };

    return NextResponse.json({
      success: true,
      tab,
      viewerTier: tier,
      weekStartDate,
      nextResetIso,
      podium: rankedAll.slice(0, 3),
      entries: rankedAll.slice(0, 25),
      myRank: myEntry,
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
