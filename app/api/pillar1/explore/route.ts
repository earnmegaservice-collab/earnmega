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
  limit: z.coerce.number().int().min(1).max(50).default(20),
  seen: z.string().max(8000).optional(),
  scope: z.enum(['country_only', 'country_first', 'region', 'worldwide']).optional(),
  widenAge: z.enum(['1', 'true', '0', 'false']).optional(),
});

function validPhotos(c: any): string[] {
  const lists = [c?.profile_photos, c?.publicImages, c?.profile_images];
  for (const list of lists) {
    if (Array.isArray(list) && list.length > 0) {
      const clean = list
        .filter((u): u is string => typeof u === 'string' && /^https?:\/\//i.test(u.trim()))
        .map((u) => u.trim())
        .slice(0, 6);
      if (clean.length > 0) return clean;
    }
  }
  if (typeof c?.avatar_url === 'string' && /^https?:\/\//i.test(c.avatar_url.trim())) {
    return [c.avatar_url.trim()];
  }
  return [];
}

function shuffle<T>(arr: T[]): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function rankBucket(items: any[]) {
  const realVerified = shuffle(items.filter((i) => !i.raw?.persona_kind && i.is_face_verified === true));
  const realRegular = shuffle(items.filter((i) => !i.raw?.persona_kind && i.is_face_verified !== true));
  const personaVerified = shuffle(items.filter((i) => Boolean(i.raw?.persona_kind) && i.is_face_verified === true));
  const personaRegular = shuffle(items.filter((i) => Boolean(i.raw?.persona_kind) && i.is_face_verified !== true));
  const humans = [...realVerified, ...realRegular];
  const personas = [...personaVerified, ...personaRegular];

  // Blend naturally while prioritizing real active humans prominently across the feed
  const out: any[] = [];
  let hi = 0;
  let pi = 0;
  while (hi < humans.length || pi < personas.length) {
    if (hi < humans.length) out.push(humans[hi++]);
    if (hi < humans.length) out.push(humans[hi++]);
    if (pi < personas.length) out.push(personas[pi++]);
    if (hi >= humans.length && pi < personas.length) out.push(personas[pi++]);
  }
  return out;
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
    const parsed = ExploreQuerySchema.parse({
      category: url.searchParams.get('category') || undefined,
      limit: url.searchParams.get('limit') || undefined,
      seen: url.searchParams.get('seen') || undefined,
      scope: url.searchParams.get('scope') || undefined,
      widenAge: url.searchParams.get('widenAge') || undefined,
    });

    const widenAge = parsed.widenAge === '1' || parsed.widenAge === 'true';
    const scope = parsed.scope || (profile.preferred_region_scope as any) || 'country_first';
    const ageRange = widenAge
      ? TIER_RANGE[tier]
      : clampAgeRange(tier, profile.preferred_age_min, profile.preferred_age_max);

    const seenSet = new Set(
      (parsed.seen || '')
        .split(',')
        .map((s) => s.trim())
        .filter((s) => /^[0-9a-f-]{36}$/i.test(s))
        .slice(0, 200)
    );

    const buildBaseQuery = (includePersonas = true) => {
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

    const runQueryWithFallback = async (catName?: string) => {
      let q = buildBaseQuery(true);
      if (catName) q = q.contains('interests', [catName]);
      let res = await q;
      if (res.error && res.error.code === '42703') {
        let fb = buildBaseQuery(false);
        if (catName) fb = fb.contains('interests', [catName]);
        res = await fb;
      }
      return res;
    };

    let rows: any[] | null = null;
    let categoryFallback = false;

    if (parsed.category) {
      const catName = CATEGORY_MAP[parsed.category.toLowerCase()] || parsed.category;
      const catRes = await runQueryWithFallback(catName);
      if (!catRes.error && catRes.data && catRes.data.length > 0) {
        rows = catRes.data;
      } else {
        categoryFallback = true;
        const fallbackRes = await runQueryWithFallback();
        if (fallbackRes.error) {
          throw new SafeSpaceError(500, 'DB_ERROR', 'Could not load Explore profiles.');
        }
        rows = fallbackRes.data || [];
      }
    } else {
      const res = await runQueryWithFallback();
      if (res.error) {
        throw new SafeSpaceError(500, 'DB_ERROR', 'Could not load Explore profiles.');
      }
      rows = res.data || [];
    }

    const blocked = await loadBlockedIds(admin, user.id);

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

    const eligible: any[] = [];
    for (const c of rows || []) {
      if (!c?.id || c.id === user.id || seenSet.has(c.id) || blocked.has(c.id)) continue;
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

      const photos = validPhotos(c);
      if (photos.length === 0) continue;

      eligible.push({ raw: c, age: cAge, photos });
    }

    const viewerCountry = profile.country_code ? String(profile.country_code).toUpperCase() : null;
    const viewerRegion = profile.region_group ? String(profile.region_group) : null;

    const sameCountry: any[] = [];
    const sameRegion: any[] = [];
    const worldwide: any[] = [];

    for (const item of eligible) {
      const c = item.raw;
      const cc = c.country_code ? String(c.country_code).toUpperCase() : null;
      const rg = c.region_group ? String(c.region_group) : null;
      if (viewerCountry && cc === viewerCountry) {
        sameCountry.push({ ...item, distance_scope: 'country' });
      } else if (viewerRegion && rg === viewerRegion) {
        sameRegion.push({ ...item, distance_scope: 'region' });
      } else {
        worldwide.push({ ...item, distance_scope: 'worldwide' });
      }
    }

    const rankedCountry = rankBucket(
      sameCountry.map((x) => ({ ...x, is_face_verified: x.raw.is_face_verified === true }))
    );
    const rankedRegion = rankBucket(
      sameRegion.map((x) => ({ ...x, is_face_verified: x.raw.is_face_verified === true }))
    );
    const rankedWorld = rankBucket(
      worldwide.map((x) => ({ ...x, is_face_verified: x.raw.is_face_verified === true }))
    );

    let ordered: any[] = [];
    let expandedTo: 'region' | 'worldwide' | null = null;

    if (scope === 'country_only') {
      ordered = rankedCountry;
    } else if (scope === 'region') {
      ordered = [...rankedCountry, ...rankedRegion];
      if (rankedRegion.length > 0 && ordered.slice(0, parsed.limit).some((x) => x.distance_scope === 'region')) {
        expandedTo = 'region';
      }
    } else if (scope === 'worldwide') {
      ordered = rankBucket(
        [...sameCountry, ...sameRegion, ...worldwide].map((x) => ({
          ...x,
          is_face_verified: x.raw.is_face_verified === true,
        }))
      );
    } else {
      // country_first (default)
      ordered = [...rankedCountry];
      if (ordered.length < parsed.limit && rankedRegion.length > 0) {
        ordered = [...ordered, ...rankedRegion];
      }
      if (ordered.length < parsed.limit && rankedWorld.length > 0) {
        ordered = [...ordered, ...rankedWorld];
      }
      const sliced = ordered.slice(0, parsed.limit);
      if (sliced.some((x) => x.distance_scope === 'worldwide')) {
        expandedTo = 'worldwide';
      } else if (sliced.some((x) => x.distance_scope === 'region')) {
        expandedTo = 'region';
      }
    }

    const cards = ordered.slice(0, parsed.limit).map(({ raw: c, age, photos, distance_scope }) => {
      const unlock = tier === 'adult' ? unlockMap.get(c.id) : null;
      const revealedArea = unlock
        ? formatApproxArea({
            city: unlock.revealed_city,
            region: unlock.revealed_region,
            country: unlock.revealed_country,
          })
        : null;
      const subTier = String(c.subscription_tier || 'free').toLowerCase();
      const countryCode = c.country_code ? String(c.country_code).toUpperCase() : null;
      const countryName = c.country_name || null;

      return {
        id: c.id,
        kind: 'human' as const,
        username: c.username || c.full_name || 'Member',
        full_name: c.full_name || c.username || 'Member',
        name: c.full_name || c.username || 'Member',
        age,
        gender: c.gender || null,
        avatar_url: photos[0],
        profile_photos: photos,
        publicImages: photos,
        profile_images: photos,
        bio: c.bio || '',
        prompt_1_q: c.prompt_1_q || null,
        prompt_1_a: c.prompt_1_a || null,
        prompt_2_q: c.prompt_2_q || null,
        prompt_2_a: c.prompt_2_a || null,
        prompt_3_q: c.prompt_3_q || null,
        prompt_3_a: c.prompt_3_a || null,
        interests: Array.isArray(c.interests) ? c.interests : [],
        zodiac_sign: c.zodiac_sign || c.zodiac || null,
        job_title: c.job_title || c.job || null,
        education: c.education_level || c.education || null,
        height: c.height || null,
        intent: c.intent || c.looking_for || null,
        vibe: c.vibe || null,
        hobbies: c.hobbies || null,
        communication_style: c.communication_style || null,
        country_code: countryCode,
        country_name: countryName,
        country_flag: flagForCountry(countryCode),
        is_face_verified: c.is_face_verified === true,
        is_verified:
          c.is_face_verified === true || c.is_verified === true || c.facial_verified === true,
        is_vip: c.is_vip === true || subTier === 'vip',
        is_premium: c.is_premium === true || subTier === 'premium',
        subscription_tier: c.subscription_tier || 'free',
        coins_gifted: Number(c.coins_gifted || 0),
        created_at: c.created_at || null,
        distance_scope,
        location_locked: !revealedArea,
        revealed_location: revealedArea || null,
        location_find_available:
          tier === 'adult' &&
          c.allow_location_find === true &&
          Boolean(String(c.city || '').trim() || String(c.region_name || '').trim()),
      };
    });

    after(async () => {
      await triggerPiggybackPulse(admin);
    });

    return NextResponse.json({
      success: true,
      profiles: cards,
      meta: {
        viewer_tier: tier,
        viewer_country_code: viewerCountry,
        viewer_country_name: profile.country_name || null,
        viewer_region_group: viewerRegion,
        scope,
        expanded_to: expandedTo,
        category_fallback: categoryFallback,
        widen_age: widenAge,
        age_range: ageRange,
      },
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
