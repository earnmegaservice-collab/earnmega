import { NextResponse } from 'next/server';
import {
  DISCOVERY_PROFILE_SELECT,
  applyTierDbFilter,
  formatDiscoveryCard,
  getViewerAgeTier,
  isCandidateEligibleForTier,
  loadAdultLocationUnlocks,
  normalizeInterestList,
  type EligibleCandidateResult,
} from '@/lib/pillar1/safeSpace';
import {
  SafeSpaceError,
  loadBlockedIds,
  loadMember,
  safeSpaceErrorResponse,
} from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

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
    const rawQ = String(url.searchParams.get('q') || '').trim();
    const limit = Math.max(1, Math.min(50, Number(url.searchParams.get('limit') || 30)));

    // Sanitize PostgREST filter syntax characters
    const cleanQ = rawQ.replace(/[,()%*\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!cleanQ) {
      return NextResponse.json({
        success: true,
        query: '',
        profiles: [],
        meta: { viewer_tier: tier, total: 0 },
      });
    }

    // IMPORTANT: Never chain two .or() calls on the same PostgREST query!
    // Apply age_tier (+ strict teen isolation) in SQL without a second .or(), and enforce full
    // isCandidateEligibleForTier() checks in JS.
    const runSearch = async (includePersonaColumns: boolean, selectCols: string) => {
      let q = admin
        .from('profiles')
        .select(selectCols)
        .neq('id', user.id)
        .eq('has_paid_global_chat', true)
        .eq('age_tier', tier)
        .not('is_suspended', 'is', true)
        .not('is_banned', 'is', true)
        .or(
          `username.ilike.%${cleanQ}%,full_name.ilike.%${cleanQ}%,city.ilike.%${cleanQ}%,country_name.ilike.%${cleanQ}%`
        )
        .limit(200);

      if (tier === 'teen') {
        if (includePersonaColumns) q = q.is('persona_kind', null);
        q = q.not('is_bot', 'is', true);
      }
      return q;
    };

    const [primaryRes, blocked, unlockMap] = await Promise.all([
      (async () => {
        let res = await runSearch(true, DISCOVERY_PROFILE_SELECT);
        if (res.error && res.error.code === '42703') {
          res = await runSearch(true, '*');
        }
        if (res.error && res.error.code === '42703') {
          res = await runSearch(false, '*');
        }
        return res;
      })(),
      loadBlockedIds(admin, user.id),
      loadAdultLocationUnlocks(admin, user.id, tier),
    ]);

    if (primaryRes.error) {
      console.error('[explore/search] query error:', primaryRes.error);
      throw new SafeSpaceError(500, 'DB_ERROR', 'Search is temporarily unavailable.');
    }

    const needle = cleanQ.toLowerCase();
    const seenIds = new Set<string>();
    const candidates: EligibleCandidateResult[] = [];

    for (const row of primaryRes.data || []) {
      try {
        const eligible = isCandidateEligibleForTier(row, profile, tier, blocked);
        if (eligible && !seenIds.has(eligible.raw.id)) {
          seenIds.add(eligible.raw.id);
          candidates.push(eligible);
        }
      } catch (rowErr: any) {
        console.warn('[explore/search] skipping malformed row:', (row as any)?.id, rowErr?.message);
      }
    }

    // If few text matches, also search interests within the SAME strict Safe-Space tier
    if (candidates.length < limit) {
      let interestQuery = admin
        .from('profiles')
        .select(DISCOVERY_PROFILE_SELECT)
        .neq('id', user.id)
        .eq('has_paid_global_chat', true)
        .not('is_suspended', 'is', true)
        .not('is_banned', 'is', true)
        .limit(350);
      interestQuery = applyTierDbFilter(interestQuery, tier);
      let { data: extraRows, error: extraErr } = await interestQuery;
      if (extraErr && extraErr.code === '42703') {
        const fb = await admin
          .from('profiles')
          .select('*')
          .neq('id', user.id)
          .eq('has_paid_global_chat', true)
          .eq('age_tier', tier)
          .not('is_suspended', 'is', true)
          .not('is_banned', 'is', true)
          .limit(350);
        extraRows = fb.data as any;
        extraErr = fb.error;
      }
      if (!extraErr && Array.isArray(extraRows)) {
        for (const row of extraRows) {
          try {
            if (!row?.id || seenIds.has((row as any).id)) continue;
            const interestsArr = normalizeInterestList((row as any).interests);
            const hasInterestMatch = interestsArr.some((x) => x.toLowerCase().includes(needle));
            if (!hasInterestMatch) continue;
            const eligible = isCandidateEligibleForTier(row, profile, tier, blocked);
            if (eligible) {
              seenIds.add(eligible.raw.id);
              candidates.push(eligible);
            }
          } catch (rowErr: any) {
            console.warn('[explore/search] interest row error:', (row as any)?.id, rowErr?.message);
          }
        }
      }
    }

    // Rank: exact/prefix username or full_name first, then contains, then city/country/interest
    const scored = candidates.map((item) => {
      const c = item.raw;
      const u = String(c.username || '').toLowerCase();
      const fn = String(c.full_name || '').toLowerCase();
      const city = String(c.city || '').toLowerCase();
      const country = String(c.country_name || '').toLowerCase();

      let score = 0;
      if (u === needle || fn === needle) score += 200;
      else if (u.startsWith(needle) || fn.startsWith(needle)) score += 140;
      else if (u.includes(needle) || fn.includes(needle)) score += 100;
      else if (country.includes(needle) || city.includes(needle)) score += 60;
      else score += 30;

      if (!c.persona_kind) score += 20;
      if (item.activeNow) score += 15;
      if (item.faceVerified) score += 12;
      if (item.distanceScope === 'country') score += 8;

      return { item, score };
    });

    scored.sort((a, b) => b.score - a.score);
    const profiles: any[] = [];
    for (const { item } of scored.slice(0, limit)) {
      try {
        profiles.push(formatDiscoveryCard(item, tier, unlockMap));
      } catch (fmtErr: any) {
        console.warn('[explore/search] card format error:', item.raw?.id, fmtErr?.message);
      }
    }

    return NextResponse.json({
      success: true,
      query: rawQ,
      profiles,
      meta: {
        viewer_tier: tier,
        total: scored.length,
      },
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
