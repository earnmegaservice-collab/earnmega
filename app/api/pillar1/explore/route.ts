import { after, NextResponse } from 'next/server';
import { z } from 'zod';
import { ADULT_OPEN_MAX, clampAgeRange } from '@/lib/ageTier';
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

const CATEGORY_MAP: Record<string, string> = {
  creatives: 'Creatives',
  travel: 'Travel',
  nightlife: 'Nightlife',
  fitness: 'Fitness',
  food: 'Foodies',
  cinema: 'Cinema',
  gaming: 'Gaming',
  fashion: 'Fashion',
  luxury: 'Luxury',
  entrepreneurship: 'Entrepreneurship',
  astrology: 'Astrology',
  arts: 'Arts',
};

const ExploreQuerySchema = z.object({
  category: z.string().max(60).optional(),
  filter: z.enum(['all', 'online', 'new', 'my_country', 'premium']).default('all'),
  limit: z.coerce.number().int().min(1).max(60).default(24),
  offset: z.coerce.number().int().min(0).max(2000).default(0),
  seen: z.string().max(12000).optional(),
});

function hourlyJitter(seed: string): number {
  const bucket = Math.floor(Date.now() / (1000 * 60 * 60));
  const key = `${seed}:${bucket}`;
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 100; // 0..9.99 stable within the hour for smooth pagination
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
    const parsed = ExploreQuerySchema.parse({
      category: url.searchParams.get('category') || undefined,
      filter: url.searchParams.get('filter') || 'all',
      limit: url.searchParams.get('limit') || undefined,
      offset: url.searchParams.get('offset') || undefined,
      seen: url.searchParams.get('seen') || undefined,
    });

    const seenSet = new Set(
      (parsed.seen || '')
        .split(',')
        .map((s) => s.trim())
        .filter((s) => /^[0-9a-f-]{36}$/i.test(s))
        .slice(0, 300)
    );

    const buildBaseQuery = (includePersonaColumns: boolean, selectCols: string) => {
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

    const [rowsRes, blocked, unlockMap] = await Promise.all([
      (async () => {
        let res = await buildBaseQuery(true, DISCOVERY_PROFILE_SELECT);
        if (res.error && res.error.code === '42703') {
          res = await buildBaseQuery(true, '*');
        }
        if (res.error && res.error.code === '42703') {
          res = await buildBaseQuery(false, '*');
        }
        return res;
      })(),
      loadBlockedIds(admin, user.id),
      loadAdultLocationUnlocks(admin, user.id, tier),
    ]);

    if (rowsRes.error) {
      console.error('[explore] query error:', rowsRes.error);
      throw new SafeSpaceError(500, 'DB_ERROR', 'Could not load Explore profiles.');
    }

    // Strict Safe-Space Wall filter — ZERO hard age/gender/region traps on Explore!
    const allEligible: EligibleCandidateResult[] = [];
    for (const c of rowsRes.data || []) {
      try {
        const checked = isCandidateEligibleForTier(c, profile, tier, blocked);
        if (checked) allEligible.push(checked);
      } catch (rowErr: any) {
        console.warn('[explore] skipping malformed row:', (c as any)?.id, rowErr?.message);
      }
    }

    const onlineCount = allEligible.filter((item) => item.activeNow).length;
    const viewerCountry = profile.country_code ? String(profile.country_code).toUpperCase() : null;
    const preferredGender =
      profile.preferred_gender === 'female' || profile.preferred_gender === 'male'
        ? profile.preferred_gender
        : null;
    const preferredAgeRange = clampAgeRange(
      tier,
      profile.preferred_age_min ?? profile.min_age,
      profile.preferred_age_max ?? profile.max_age
    );

    // Optional category hub filter with graceful fallback so Explore is NEVER empty
    let pool = allEligible;
    let categoryFallback = false;
    const resolvedCategory = parsed.category
      ? CATEGORY_MAP[parsed.category.toLowerCase()] || parsed.category
      : null;

    if (resolvedCategory) {
      const catNeedle = resolvedCategory.toLowerCase();
      const catMatches = allEligible.filter((item) =>
        item.interests.some((int) => int.toLowerCase().includes(catNeedle))
      );
      if (catMatches.length > 0) {
        pool = catMatches;
      } else {
        categoryFallback = true;
      }
    }

    // Apply Quick Explore Filter Pill
    if (parsed.filter === 'online') {
      const onlineOnly = pool.filter((item) => item.activeNow);
      if (onlineOnly.length > 0) pool = onlineOnly;
    } else if (parsed.filter === 'my_country' && viewerCountry) {
      pool = pool.filter((item) => item.distanceScope === 'country');
    } else if (parsed.filter === 'premium') {
      pool = pool.filter((item) => {
        const sub = String(item.raw.subscription_tier || 'free').toLowerCase();
        return item.raw.is_premium === true || item.raw.is_vip === true || sub === 'premium' || sub === 'vip';
      });
    } else if (parsed.filter === 'new') {
      pool = [...pool].sort(
        (a, b) =>
          new Date(b.raw.created_at || 0).getTime() - new Date(a.raw.created_at || 0).getTime()
      );
    }

    // Exclude already-seen IDs if provided
    if (seenSet.size > 0) {
      pool = pool.filter((item) => !seenSet.has(item.raw.id));
    }

    // Smart Soft-Ranking (unless explicitly sorted by newest)
    const scored = pool.map((item) => {
      const c = item.raw;
      const isHuman = !c.persona_kind;
      const subTier = String(c.subscription_tier || 'free').toLowerCase();
      const isPremiumOrVip =
        c.is_premium === true || c.is_vip === true || subTier === 'premium' || subTier === 'vip';

      let score = hourlyJitter(c.id);
      if (isHuman) score += 25;
      if (item.activeNow) score += 35;
      if (item.faceVerified) score += 20;
      if (item.distanceScope === 'country') score += 28;
      else if (item.distanceScope === 'region') score += 12;
      if (preferredGender && String(c.gender || '').toLowerCase() === preferredGender) {
        score += 18;
      }
      if (item.age !== null) {
        const withinMin = item.age >= preferredAgeRange.min;
        const withinMax =
          (tier === 'adult' && preferredAgeRange.max >= ADULT_OPEN_MAX) ||
          item.age <= preferredAgeRange.max;
        if (withinMin && withinMax) score += 14;
      }
      score += Math.min(item.sharedInterests.length * 5, 25);
      if (isPremiumOrVip) score += 6;
      if (item.photos.length >= 2) score += 4;

      return { item, score };
    });

    if (parsed.filter !== 'new') {
      scored.sort((a, b) => b.score - a.score);
    }

    const totalAvailable = scored.length;
    const sliced = scored.slice(parsed.offset, parsed.offset + parsed.limit);
    const cards: any[] = [];
    for (const { item } of sliced) {
      try {
        cards.push(formatDiscoveryCard(item, tier, unlockMap));
      } catch (fmtErr: any) {
        console.warn('[explore] card format error:', item.raw?.id, fmtErr?.message);
      }
    }

    after(async () => {
      try {
        await triggerPiggybackPulse(admin);
      } catch (pulseErr: any) {
        console.warn('[explore] piggyback pulse warning:', pulseErr?.message);
      }
    });

    return NextResponse.json({
      success: true,
      profiles: cards,
      meta: {
        viewer_tier: tier,
        viewer_country_code: viewerCountry,
        viewer_country_name: profile.country_name || null,
        online_count: onlineCount,
        total_available: totalAvailable,
        has_more: parsed.offset + cards.length < totalAvailable,
        offset: parsed.offset,
        limit: parsed.limit,
        filter: parsed.filter,
        category: parsed.category || null,
        category_fallback: categoryFallback,
      },
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
