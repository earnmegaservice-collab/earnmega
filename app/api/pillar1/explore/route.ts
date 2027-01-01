import { after, NextResponse } from 'next/server';
import { z } from 'zod';
import { ADULT_OPEN_MAX, clampAgeRange } from '@/lib/ageTier';
import { flagForCountry } from '@/lib/geoDetect';
import {
  applyTierDbFilter,
  formatDiscoveryCard,
  getViewerAgeTier,
  isCandidateEligibleForTier,
  loadAdultLocationUnlocks,
  runDiscoveryProfileQuery,
  type EligibleCandidateResult,
} from '@/lib/pillar1/safeSpace';
import {
  buildDiscoverySessionSeed,
  rankExploreCandidates,
} from '@/lib/pillar1/discoveryRanking';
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
  creators: 'Creatives',
  travel: 'Travel',
  nightlife: 'Nightlife',
  fitness: 'Fitness',
  food: 'Foodies',
  foodies: 'Foodies',
  cinema: 'Cinema',
  gaming: 'Gaming',
  fashion: 'Fashion',
  luxury: 'Luxury',
  entrepreneurship: 'Entrepreneurship',
  business: 'Business',
  astrology: 'Astrology',
  arts: 'Arts',
};

const ExploreQuerySchema = z.object({
  category: z.string().max(60).optional(),
  country: z.string().max(4).optional(),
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
      country: url.searchParams.get('country') || undefined,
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

    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

    const [rowsRes, blocked, unlockMap, connRes, wavesRes] = await Promise.all([
      runDiscoveryProfileQuery(admin, (selectCols, includePersonaColumns) => {
        let q = admin
          .from('profiles')
          .select(selectCols)
          .neq('id', user.id)
          .eq('has_paid_global_chat', true)
          .limit(2000);
        q = applyTierDbFilter(q, tier, { includePersonaColumns });
        return q;
      }),
      loadBlockedIds(admin, user.id),
      loadAdultLocationUnlocks(admin, user.id, tier),
      admin
        .from('chat_requests')
        .select('sender_id, receiver_id, status')
        .or(`sender_id.eq.${user.id},receiver_id.eq.${user.id}`)
        .limit(1000)
        .then((r) => r.data || [], () => []),
      admin
        .from('profile_waves')
        .select('recipient_id')
        .eq('sender_id', user.id)
        .gte('created_at', since24h)
        .limit(500)
        .then((r) => r.data || [], () => []),
    ]);

    if (rowsRes.error) {
      console.error('[explore] query error:', rowsRes.error);
      throw new SafeSpaceError(500, 'DB_ERROR', 'Could not load Explore profiles.');
    }

    // Map connection status for badge display (NEVER hide connected/pending users on Explore!)
    const connectionStatusMap = new Map<string, 'connected' | 'pending' | 'incoming'>();
    for (const row of (connRes || []) as any[]) {
      const otherId = row.sender_id === user.id ? row.receiver_id : row.sender_id;
      if (!otherId) continue;
      if (row.status === 'accepted') {
        connectionStatusMap.set(otherId, 'connected');
      } else if (row.status === 'pending' && connectionStatusMap.get(otherId) !== 'connected') {
        connectionStatusMap.set(otherId, row.sender_id === user.id ? 'pending' : 'incoming');
      }
    }

    const wavedTodaySet = new Set<string>(
      ((wavesRes || []) as any[]).map((w) => String(w.recipient_id)).filter(Boolean)
    );

    // Strict Safe-Space Wall filter — ZERO hard age/gender/region/photo/verification traps on Explore!
    const allEligible: EligibleCandidateResult[] = [];
    for (const c of rowsRes.data || []) {
      try {
        const checked = isCandidateEligibleForTier(c, profile, tier, blocked, {
          allowNoPhotoHumans: true,
        });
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

    // Compute Live Country Hop Strip counts dynamically from eligible safe-space members
    const countryCountsMap = new Map<string, { code: string; name: string; flag: string; count: number }>();
    for (const item of allEligible) {
      const cc = item.raw.country_code ? String(item.raw.country_code).toUpperCase() : null;
      if (!cc || !/^[A-Z]{2}$/.test(cc)) continue;
      const existing = countryCountsMap.get(cc);
      if (existing) {
        existing.count += 1;
      } else {
        countryCountsMap.set(cc, {
          code: cc,
          name: String(item.raw.country_name || cc),
          flag: flagForCountry(cc) || '🌍',
          count: 1,
        });
      }
    }
    const countryCounts = Array.from(countryCountsMap.values())
      .sort((a, b) => {
        if (viewerCountry && a.code === viewerCountry) return -1;
        if (viewerCountry && b.code === viewerCountry) return 1;
        return b.count - a.count;
      })
      .slice(0, 20);

    const scoreCandidate = (item: EligibleCandidateResult): number => {
      const c = item.raw;
      const isHuman = !c.persona_kind && c.is_bot !== true;
      const subTier = String(c.subscription_tier || 'free').toLowerCase();
      const isPremiumOrVip =
        c.is_premium === true || c.is_vip === true || subTier === 'premium' || subTier === 'vip';

      let score = hourlyJitter(c.id);
      if (item.spotlightActive) score += 65;
      if (isHuman) score += 28;
      if (item.hasPhoto) score += 24; // No-photo humans still appear, ranked just below photo-complete profiles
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
      if (isPremiumOrVip) score += 26;
      if (item.photos.length >= 2) score += 4;
      if (c.voice_bio_url) score += 5;

      return score;
    };

    const formatItem = (item: EligibleCandidateResult) =>
      formatDiscoveryCard(item, tier, unlockMap, {
        connectionStatus: connectionStatusMap.get(item.raw.id) || 'none',
        wavedToday: wavedTodaySet.has(item.raw.id),
      });

    // Optional Category Hub filter — if 0 tagged members exist, return structured empty-hub metadata + suggestions
    let pool = allEligible;
    let hubIsEmpty = false;
    let categoryFallback = false;
    const resolvedCategory = parsed.category
      ? CATEGORY_MAP[parsed.category.toLowerCase()] || parsed.category
      : null;

    if (resolvedCategory) {
      const catNeedle = resolvedCategory.toLowerCase();
      const rawKey = parsed.category!.toLowerCase();
      const catMatches = allEligible.filter((item) =>
        item.hubs.some((h) => {
          const low = h.toLowerCase();
          return (
            low.includes(catNeedle) ||
            low.includes(rawKey) ||
            (rawKey === 'entrepreneurship' && (low.includes('business') || low.includes('startup'))) ||
            (rawKey === 'creatives' && (low.includes('creator') || low.includes('creative')))
          );
        })
      );
      if (catMatches.length > 0) {
        pool = catMatches;
      } else {
        hubIsEmpty = true;
        categoryFallback = true;
        pool = [];
      }
    }

    // Optional Country Hop filter
    const cleanCountryFilter = parsed.country ? parsed.country.trim().toUpperCase() : null;
    if (cleanCountryFilter && cleanCountryFilter !== 'ALL' && /^[A-Z]{2}$/.test(cleanCountryFilter)) {
      pool = pool.filter(
        (item) => String(item.raw.country_code || '').toUpperCase() === cleanCountryFilter
      );
    }

    // Apply Quick Explore Filter Pill
    if (parsed.filter === 'online') {
      const onlineOnly = pool.filter((item) => item.activeNow);
      pool = onlineOnly;
    } else if (parsed.filter === 'my_country' && viewerCountry) {
      pool = pool.filter((item) => item.distanceScope === 'country');
    } else if (parsed.filter === 'premium') {
      pool = pool.filter((item) => {
        const sub = String(item.raw.subscription_tier || 'free').toLowerCase();
        return (
          item.raw.is_premium === true ||
          item.raw.is_vip === true ||
          sub === 'premium' ||
          sub === 'vip'
        );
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

    const sessionSeed = buildDiscoverySessionSeed(
      user.id,
      'explore',
      url.searchParams.get('sessionSeed')
    );
    const baseScored = pool.map((item) => ({ item, score: scoreCandidate(item) }));
    const scored =
      tier === 'teen'
        ? parsed.filter === 'new'
          ? baseScored
          : [...baseScored].sort((a, b) => {
              const aPin = a.item.raw?.explore_pinned === true || a.item.raw?.is_pinned_explore === true ? 1 : 0;
              const bPin = b.item.raw?.explore_pinned === true || b.item.raw?.is_pinned_explore === true ? 1 : 0;
              if (aPin !== bPin) return bPin - aPin;
              return b.score - a.score;
            })
        : rankExploreCandidates(baseScored, sessionSeed, parsed.filter === 'new');

    const totalAvailable = scored.length;
    const sliced = scored.slice(parsed.offset, parsed.offset + parsed.limit);
    const cards: any[] = [];
    for (const { item } of sliced) {
      try {
        cards.push(formatItem(item));
      } catch (fmtErr: any) {
        console.warn('[explore] card format error:', item.raw?.id, fmtErr?.message);
      }
    }

    // Suggested Active Members when a specific Hub has 0 tagged members
    let suggestedProfiles: any[] = [];
    if (hubIsEmpty && allEligible.length > 0) {
      const baseSuggestions = allEligible.map((item) => ({ item, score: scoreCandidate(item) }));
      const rankedSuggestions = (
        tier === 'teen'
          ? baseSuggestions.sort((a, b) => b.score - a.score)
          : rankExploreCandidates(baseSuggestions, `${sessionSeed}:suggest`)
      ).slice(0, 12);
      for (const { item } of rankedSuggestions) {
        try {
          suggestedProfiles.push(formatItem(item));
        } catch {
          /* skip */
        }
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
      suggested_profiles: suggestedProfiles,
      meta: {
        viewer_tier: tier,
        viewer_country_code: viewerCountry,
        viewer_country_name: profile.country_name || null,
        online_count: onlineCount,
        total_safe_space_members: allEligible.length,
        total_available: totalAvailable,
        has_more: parsed.offset + cards.length < totalAvailable,
        offset: parsed.offset,
        limit: parsed.limit,
        filter: parsed.filter,
        category: parsed.category || null,
        country: cleanCountryFilter || null,
        hub_is_empty: hubIsEmpty,
        hub_label: resolvedCategory,
        category_fallback: categoryFallback,
        country_counts: countryCounts,
      },
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
