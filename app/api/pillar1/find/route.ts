import { after, NextResponse } from 'next/server';
import { z } from 'zod';
import { ADULT_OPEN_MAX, TIER_RANGE, clampAgeRange } from '@/lib/ageTier';
import {
  DISCOVERY_PROFILE_SELECT,
  applyTierDbFilter,
  formatDiscoveryCard,
  getViewerAgeTier,
  isCandidateEligibleForTier,
  loadAdultLocationUnlocks,
  type EligibleCandidateResult,
} from '@/lib/pillar1/safeSpace';
import { triggerPiggybackPulse } from '@/lib/server/persona/pulse';
import {
  SafeSpaceError,
  loadBlockedIds,
  loadMember,
  safeSpaceErrorResponse,
} from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const FindQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(40).default(20),
  scope: z.enum(['country_only', 'country_first', 'region', 'worldwide']).optional(),
  widenAge: z.enum(['1', 'true', '0', 'false']).optional(),
});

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
    const parsed = FindQuerySchema.parse({
      limit: url.searchParams.get('limit') || undefined,
      scope: url.searchParams.get('scope') || undefined,
      widenAge: url.searchParams.get('widenAge') || undefined,
    });

    const widenAge = parsed.widenAge === '1' || parsed.widenAge === 'true';
    const rawScope = parsed.scope || profile.preferred_region_scope || 'country_first';
    const scope: 'country_only' | 'country_first' | 'region' | 'worldwide' =
      rawScope === 'country_only' || rawScope === 'region' || rawScope === 'worldwide'
        ? rawScope
        : 'country_first';

    const preferredGender: 'female' | 'male' | 'all' =
      profile.preferred_gender === 'female' || profile.preferred_gender === 'male'
        ? profile.preferred_gender
        : 'all';

    const ageRange = widenAge
      ? TIER_RANGE[tier]
      : clampAgeRange(
          tier,
          profile.preferred_age_min ?? profile.min_age,
          profile.preferred_age_max ?? profile.max_age
        );

    const buildFindQuery = (includePersonaColumns: boolean, selectCols: string) => {
      let q = admin
        .from('profiles')
        .select(selectCols)
        .neq('id', user.id)
        .eq('has_paid_global_chat', true)
        .not('is_suspended', 'is', true)
        .not('is_banned', 'is', true)
        .limit(700);

      if (includePersonaColumns) {
        q = applyTierDbFilter(q, tier);
      } else {
        q = q.eq('age_tier', tier).not('is_bot', 'is', true);
      }
      return q;
    };

    const [rowsRes, blocked, swipesRes, unlockMap] = await Promise.all([
      (async () => {
        let res = await buildFindQuery(true, DISCOVERY_PROFILE_SELECT);
        if (res.error && res.error.code === '42703') {
          res = await buildFindQuery(true, '*');
        }
        if (res.error && res.error.code === '42703') {
          res = await buildFindQuery(false, '*');
        }
        return res;
      })(),
      loadBlockedIds(admin, user.id),
      admin
        .from('find_swipes')
        .select('target_id, action')
        .eq('viewer_id', user.id)
        .limit(3000),
      loadAdultLocationUnlocks(admin, user.id, tier),
    ]);

    if (rowsRes.error) {
      console.error('[find] query error:', rowsRes.error);
      throw new SafeSpaceError(500, 'DB_ERROR', 'Could not load discovery deck right now.');
    }

    const swipedIds = new Set<string>();
    const passedIds = new Set<string>();
    if (!swipesRes.error && Array.isArray(swipesRes.data)) {
      for (const s of swipesRes.data) {
        if (!s?.target_id) continue;
        const idStr = String(s.target_id);
        swipedIds.add(idStr);
        if (s.action === 'pass') passedIds.add(idStr);
      }
    }

    // Strict Safe-Space Wall: compute tier-locked pool once for accurate expansion counts
    const allTierEligible: EligibleCandidateResult[] = [];
    for (const c of rowsRes.data || []) {
      try {
        const checked = isCandidateEligibleForTier(c, profile, tier, blocked);
        if (checked) allTierEligible.push(checked);
      } catch (rowErr: any) {
        console.warn('[find] skipping malformed row:', (c as any)?.id, rowErr?.message);
      }
    }

    const passedCount = allTierEligible.filter((item) => passedIds.has(item.raw.id)).length;
    const unswipedTier = allTierEligible.filter((item) => !swipedIds.has(item.raw.id));

    const matchesGender = (item: EligibleCandidateResult) => {
      if (preferredGender === 'all') return true;
      return String(item.raw.gender || '').toLowerCase() === preferredGender;
    };

    const matchesAge = (item: EligibleCandidateResult) => {
      if (item.age === null) {
        // Only allow legacy null-DOB adult inside wide range
        return tier === 'adult' && ageRange.max >= ADULT_OPEN_MAX;
      }
      if (item.age < ageRange.min) return false;
      if (!(tier === 'adult' && ageRange.max >= ADULT_OPEN_MAX) && item.age > ageRange.max) {
        return false;
      }
      return true;
    };

    const matchesScope = (item: EligibleCandidateResult) => {
      if (scope === 'country_only') return item.distanceScope === 'country';
      if (scope === 'region') return item.distanceScope !== 'worldwide';
      return true;
    };

    const genderMatched = unswipedTier.filter(matchesGender);
    const widenAgeCount = genderMatched.filter(matchesScope).length;
    const worldwideCount = genderMatched.filter(matchesAge).length;
    const strictMatches = genderMatched.filter((item) => matchesAge(item) && matchesScope(item));

    const ranked = strictMatches
      .map((item) => {
        const c = item.raw;
        let score = Math.random() * 6;
        if (!c.persona_kind) score += 22;
        if (item.activeNow) score += 40;
        if (item.faceVerified) score += 30;
        score += Math.min(item.sharedInterests.length * 15, 60);
        if (scope === 'country_first') {
          if (item.distanceScope === 'country') score += 35;
          else if (item.distanceScope === 'region') score += 16;
        } else {
          if (item.distanceScope === 'country') score += 18;
          else if (item.distanceScope === 'region') score += 10;
        }
        if (typeof c.bio === 'string' && c.bio.trim().length > 10) score += 8;
        if (item.photos.length >= 2) score += 5;
        return { item, score };
      })
      .sort((a, b) => b.score - a.score);

    after(async () => {
      try {
        await triggerPiggybackPulse(admin);
      } catch (pulseErr: any) {
        console.warn('[find] piggyback pulse warning:', pulseErr?.message);
      }
    });

    const profiles: any[] = [];
    for (const { item } of ranked.slice(0, parsed.limit)) {
      try {
        profiles.push(formatDiscoveryCard(item, tier, unlockMap));
      } catch (fmtErr: any) {
        console.warn('[find] card format error:', item.raw?.id, fmtErr?.message);
      }
    }

    return NextResponse.json({
      success: true,
      profiles,
      meta: {
        viewer_tier: tier,
        scope,
        widen_age: widenAge,
        total_eligible: strictMatches.length,
        age_range: ageRange,
        active_filters: {
          preferred_gender: preferredGender,
          preferred_age_min: ageRange.min,
          preferred_age_max: ageRange.max,
          preferred_region_scope: scope,
        },
        expansion_counts: {
          widen_age_count: widenAgeCount,
          worldwide_count: worldwideCount,
          passed_count: passedCount,
        },
      },
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
