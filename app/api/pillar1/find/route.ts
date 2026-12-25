import { after, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  ADULT_OPEN_MAX,
  TIER_RANGE,
  calcAge,
  clampAgeRange,
  tierForAge,
} from '@/lib/ageTier';
import { flagForCountry, formatApproxArea } from '@/lib/geoDetect';
import { profileHasPillar } from '@/lib/server/paywall';
import { triggerPiggybackPulse } from '@/lib/server/persona/pulse';
import {
  SafeSpaceError,
  isLegacyPlatformBot,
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

function extractValidPhotos(c: any): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const pushUrl = (val: unknown) => {
    if (typeof val !== 'string') return;
    const trimmed = val.trim();
    if (!/^https?:\/\//i.test(trimmed)) return;
    // Reject obvious placeholder/stock fallback hosts
    if (/unsplash\.com|pexels\.com|ui-avatars\.com|dicebear\.com/i.test(trimmed)) return;
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  };
  for (const list of [c?.profile_photos, c?.publicImages, c?.profile_images]) {
    if (Array.isArray(list)) {
      for (const item of list) pushUrl(item);
    }
  }
  pushUrl(c?.avatar_url);
  return out.slice(0, 6);
}

function normalizeInterestList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((x) => (typeof x === 'string' ? x.trim() : ''))
    .filter(Boolean)
    .slice(0, 20);
}

function isRecentlyActive(c: any): boolean {
  if (c?.is_online === true) return true;
  const ts = c?.last_seen_at || c?.last_active_at || c?.updated_at;
  if (!ts) return false;
  const diffMs = Date.now() - new Date(ts).getTime();
  return Number.isFinite(diffMs) && diffMs >= 0 && diffMs <= 15 * 60 * 1000;
}

export async function GET(request: Request) {
  try {
    const { admin, user, profile, tier } = await loadMember(request, {
      requirePillar1: true,
      requireOnboarded: true,
    });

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
    const scope = parsed.scope || (profile.preferred_region_scope as any) || 'country_first';
    const ageRange = widenAge
      ? TIER_RANGE[tier]
      : clampAgeRange(tier, profile.preferred_age_min, profile.preferred_age_max);

    const buildFindQuery = (includePersonas = true) => {
      let q = admin
        .from('profiles')
        .select('*')
        .neq('id', user.id)
        .eq('has_paid_global_chat', true)
        .not('global_chat_paystack_ref', 'is', null)
        .eq('onboarding_completed', true)
        .eq('age_tier', tier)
        .not('is_suspended', 'is', true)
        .not('is_banned', 'is', true)
        .limit(450);

      q = includePersonas
        ? q.or('is_bot.is.null,is_bot.eq.false,persona_is_ready.eq.true')
        : q.not('is_bot', 'is', true);

      if (profile.preferred_gender === 'female' || profile.preferred_gender === 'male') {
        q = q.eq('gender', profile.preferred_gender);
      }
      return q;
    };

    let [rowsRes, blocked, swipesRes] = await Promise.all([
      buildFindQuery(true),
      loadBlockedIds(admin, user.id),
      admin
        .from('find_swipes')
        .select('target_id')
        .eq('viewer_id', user.id)
        .limit(2000),
    ]);

    if (rowsRes.error && rowsRes.error.code === '42703') {
      rowsRes = await buildFindQuery(false);
    }

    if (rowsRes.error) {
      throw new SafeSpaceError(500, 'DB_ERROR', 'Could not load discovery deck right now.');
    }

    const swipedIds = new Set<string>();
    if (!swipesRes.error && Array.isArray(swipesRes.data)) {
      for (const s of swipesRes.data) {
        if (s?.target_id) swipedIds.add(String(s.target_id));
      }
    }

    const unlockMap = new Map<string, any>();
    if (tier === 'adult') {
      const { data: unlocks } = await admin
        .from('location_unlocks')
        .select('target_id, revealed_country, revealed_region, revealed_city')
        .eq('viewer_id', user.id);
      for (const u of unlocks || []) {
        unlockMap.set(u.target_id, u);
      }
    }

    const viewerInterests = normalizeInterestList(profile.interests);
    const viewerInterestSet = new Set(viewerInterests.map((i) => i.toLowerCase()));
    const viewerCountry = profile.country_code ? String(profile.country_code).toUpperCase() : null;
    const viewerRegion = profile.region_group ? String(profile.region_group) : null;

    const candidates: any[] = [];

    for (const c of rowsRes.data || []) {
      if (!c?.id || c.id === user.id) continue;
      if (blocked.has(c.id) || swipedIds.has(c.id)) continue;
      if (!profileHasPillar(1, c)) continue;
      if (c.onboarding_completed !== true) continue;
      if (c.is_suspended === true || c.is_banned === true || c.ghost_mode === true) continue;
      if (isLegacyPlatformBot(c.id, c)) continue;
      if (c.is_bot === true && c.persona_is_ready !== true) continue;

      const cAge = calcAge(c.date_of_birth);
      const cTier = tierForAge(cAge);
      if (cAge === null || cTier !== tier) continue;
      if (cAge < ageRange.min) continue;
      if (!(tier === 'adult' && ageRange.max >= ADULT_OPEN_MAX) && cAge > ageRange.max) continue;

      const photos = extractValidPhotos(c);
      if (photos.length === 0) continue;

      const cCountry = c.country_code ? String(c.country_code).toUpperCase() : null;
      const cRegion = c.region_group ? String(c.region_group) : null;

      let distanceScope: 'country' | 'region' | 'worldwide' = 'worldwide';
      if (viewerCountry && cCountry === viewerCountry) {
        distanceScope = 'country';
      } else if (viewerRegion && cRegion === viewerRegion) {
        distanceScope = 'region';
      }

      if (scope === 'country_only' && distanceScope !== 'country') continue;
      if (scope === 'region' && distanceScope === 'worldwide') continue;

      const candidateInterests = normalizeInterestList(c.interests);
      const sharedInterests = candidateInterests.filter((i) =>
        viewerInterestSet.has(i.toLowerCase())
      );

      const activeNow = isRecentlyActive(c);
      const faceVerified = c.is_face_verified === true;

      // Priority scoring: Real humans prioritized + Active Recently + Face Verified + shared interests + proximity
      let score = Math.random() * 6;
      if (!c.persona_kind) score += 22;
      if (activeNow) score += 40;
      if (faceVerified) score += 30;
      score += Math.min(sharedInterests.length * 15, 60);
      if (distanceScope === 'country') score += 25;
      else if (distanceScope === 'region') score += 12;
      if (typeof c.bio === 'string' && c.bio.trim().length > 10) score += 8;
      if (photos.length >= 2) score += 5;

      candidates.push({
        raw: c,
        age: cAge,
        photos,
        distanceScope,
        sharedInterests,
        interests: candidateInterests,
        activeNow,
        faceVerified,
        score,
      });
    }

    candidates.sort((a, b) => b.score - a.score);

    after(async () => {
      await triggerPiggybackPulse(admin);
    });

    const sliced = candidates.slice(0, parsed.limit);
    const profiles = sliced.map((item) => {
      const c = item.raw;
      const unlock = tier === 'adult' ? unlockMap.get(c.id) : null;
      const revealedArea = unlock
        ? formatApproxArea({
            city: unlock.revealed_city,
            region: unlock.revealed_region,
            country: unlock.revealed_country,
          })
        : null;
      const countryCode = c.country_code ? String(c.country_code).toUpperCase() : null;
      const subTier = String(c.subscription_tier || 'free').toLowerCase();

      return {
        id: c.id,
        username: c.username || c.full_name || 'Member',
        full_name: c.full_name || c.username || 'Member',
        name: c.full_name || c.username || 'Member',
        age: item.age,
        gender: c.gender || null,
        avatar_url: item.photos[0],
        profile_photos: item.photos,
        bio: typeof c.bio === 'string' ? c.bio.trim() : '',
        interests: item.interests,
        shared_interests: item.sharedInterests,
        intent: typeof c.intent === 'string' && c.intent.trim() ? c.intent.trim() : null,
        country_code: countryCode,
        country_name: c.country_name || null,
        country_flag: flagForCountry(countryCode),
        is_online: item.activeNow,
        is_face_verified: item.faceVerified,
        is_verified:
          item.faceVerified || c.is_verified === true || c.facial_verified === true,
        is_vip: c.is_vip === true || subTier === 'vip',
        is_premium: c.is_premium === true || subTier === 'premium',
        subscription_tier: c.subscription_tier || 'free',
        distance_scope: item.distanceScope,
        location_locked: !revealedArea,
        revealed_location: revealedArea || null,
        location_find_available:
          tier === 'adult' &&
          c.allow_location_find === true &&
          Boolean(String(c.city || '').trim() || String(c.region_name || '').trim()),
      };
    });

    return NextResponse.json({
      success: true,
      profiles,
      meta: {
        viewer_tier: tier,
        scope,
        widen_age: widenAge,
        total_eligible: candidates.length,
        age_range: ageRange,
      },
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
