// Canonical Pillar 1 Safe-Space & Discovery helper shared by Explore, Explore Search, and Find.
// Enforces the STRICT 13–17 Teen Safe-Space Wall vs 18+ Adult Wall at every query and row level.
import type { SupabaseClient } from '@supabase/supabase-js';
import { calcAge, tierForAge, type AgeTier } from '@/lib/ageTier';
import { flagForCountry, formatApproxArea } from '@/lib/geoDetect';
import { profileHasPillar } from '@/lib/server/paywall';
import { isLegacyPlatformBot } from '@/lib/server/safeSpace';

const PLACEHOLDER_HOST_RE = /unsplash\.com|pexels\.com|ui-avatars\.com|dicebear\.com/i;

/** Derive exact age tier from authoritative date_of_birth (13..17 -> 'teen', 18+ -> 'adult'). */
export function getViewerAgeTier(profile: any): AgeTier | null {
  if (!profile) return null;
  const age = calcAge(profile.date_of_birth);
  const derived = tierForAge(age);
  if (derived) return derived;
  return null;
}

/** Extract up to 6 valid http(s) photos from profile_photos / publicImages / profile_images / avatar_url. */
export function extractCandidatePhotos(c: any): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const pushUrl = (val: unknown) => {
    if (typeof val !== 'string') return;
    const trimmed = val.trim();
    if (!/^https?:\/\//i.test(trimmed)) return;
    if (PLACEHOLDER_HOST_RE.test(trimmed)) return;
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

export function normalizeInterestList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((x) => (typeof x === 'string' ? x.trim() : ''))
    .filter(Boolean)
    .slice(0, 20);
}

export function isRecentlyActive(c: any): boolean {
  if (c?.is_online === true) return true;
  const ts = c?.last_seen_at || c?.last_active_at || c?.updated_at;
  if (!ts) return false;
  const diffMs = Date.now() - new Date(ts).getTime();
  return Number.isFinite(diffMs) && diffMs >= 0 && diffMs <= 15 * 60 * 1000;
}

export function applyTierDbFilter<T extends { eq: any; is: any; or: any }>(
  query: T,
  viewerTier: AgeTier
): T {
  if (viewerTier === 'teen') {
    return query
      .eq('age_tier', 'teen')
      .is('persona_kind', null)
      .or('is_bot.is.null,is_bot.eq.false');
  }
  return query
    .eq('age_tier', 'adult')
    .or('is_bot.is.null,is_bot.eq.false,persona_is_ready.eq.true');
}

export interface EligibleCandidateResult {
  raw: any;
  age: number | null;
  photos: string[];
  activeNow: boolean;
  faceVerified: boolean;
  distanceScope: 'country' | 'region' | 'worldwide';
  sharedInterests: string[];
  interests: string[];
  compatibilityScore: number;
}

export function computeCompatibility(
  viewer: any,
  candidate: any,
  sharedCount: number,
  distanceScope: 'country' | 'region' | 'worldwide'
): number {
  const seedStr = `${viewer?.id || ''}:${candidate?.id || ''}`;
  let hash = 0;
  for (let i = 0; i < seedStr.length; i++) {
    hash = (hash * 31 + seedStr.charCodeAt(i)) >>> 0;
  }
  let score = 72 + (hash % 12);
  score += Math.min(sharedCount * 4, 12);
  if (distanceScope === 'country') score += 5;
  else if (distanceScope === 'region') score += 3;
  if (
    viewer?.intent &&
    candidate?.intent &&
    String(viewer.intent).toLowerCase() === String(candidate.intent).toLowerCase()
  ) {
    score += 4;
  }
  if (
    viewer?.vibe &&
    candidate?.vibe &&
    String(viewer.vibe).toLowerCase() === String(candidate.vibe).toLowerCase()
  ) {
    score += 3;
  }
  return Math.min(98, Math.max(72, score));
}

export function isCandidateEligibleForTier(
  c: any,
  viewer: any,
  viewerTier: AgeTier,
  blockedIds: Set<string>
): EligibleCandidateResult | null {
  if (!c?.id || c.id === viewer?.id || blockedIds.has(c.id)) return null;
  if (c.is_suspended === true || c.is_banned === true || c.ghost_mode === true) return null;
  if (isLegacyPlatformBot(c.id, c)) return null;

  const isPersonaOrRelay = c.is_bot === true || Boolean(c.persona_kind);

  // HARD WALL: 13-17 Teen Safe Space NEVER sees any persona/relay account or bot
  if (viewerTier === 'teen' && isPersonaOrRelay) return null;

  // For Adults, only show ready personas/relays (must have uploaded avatar/portrait)
  if (isPersonaOrRelay && c.persona_is_ready !== true) return null;

  // Require Pillar 1 entitlement (real users or seeded community members)
  if (!profileHasPillar(1, c) && c.has_paid_global_chat !== true) return null;

  // STRICT AGE-TIER WALL (computed dynamically from date_of_birth)
  const cAge = calcAge(c.date_of_birth);
  const cTier = tierForAge(cAge);

  if (viewerTier === 'teen') {
    // Teens: MUST have valid DOB with exact age 13..17
    if (cAge === null || cTier !== 'teen') return null;
    if (cAge < 13 || cAge > 17) return null;
  } else {
    // Adults: if DOB exists, MUST be exact age >= 18; never show any minor!
    if (cAge !== null) {
      if (cTier !== 'adult' || cAge < 18) return null;
    } else {
      // Legacy paid adult fallback ONLY if age_tier is explicitly 'adult' and real human
      if (c.age_tier !== 'adult' || isPersonaOrRelay) return null;
    }
  }

  // Verification is a trust badge & ranking boost — NEVER a hard hide filter!
  // Accept either profile_photos or valid avatar_url.
  const photos = extractCandidatePhotos(c);
  if (photos.length === 0) return null;

  const viewerCountry = viewer?.country_code ? String(viewer.country_code).toUpperCase() : null;
  const viewerRegion = viewer?.region_group ? String(viewer.region_group) : null;
  const cCountry = c.country_code ? String(c.country_code).toUpperCase() : null;
  const cRegion = c.region_group ? String(c.region_group) : null;

  let distanceScope: 'country' | 'region' | 'worldwide' = 'worldwide';
  if (viewerCountry && cCountry === viewerCountry) distanceScope = 'country';
  else if (viewerRegion && cRegion === viewerRegion) distanceScope = 'region';

  const viewerInterestSet = new Set(
    normalizeInterestList(viewer?.interests).map((i) => i.toLowerCase())
  );
  const interests = normalizeInterestList(c.interests);
  const sharedInterests = interests.filter((i) => viewerInterestSet.has(i.toLowerCase()));

  return {
    raw: c,
    age: cAge,
    photos,
    activeNow: isRecentlyActive(c),
    faceVerified: c.is_face_verified === true,
    distanceScope,
    sharedInterests,
    interests,
    compatibilityScore: computeCompatibility(viewer, c, sharedInterests.length, distanceScope),
  };
}

export async function loadAdultLocationUnlocks(
  admin: SupabaseClient,
  viewerId: string,
  viewerTier: AgeTier
): Promise<Map<string, any>> {
  const unlockMap = new Map<string, any>();
  if (viewerTier !== 'adult') return unlockMap;
  try {
    const { data: unlocks } = await admin
      .from('location_unlocks')
      .select('target_id, revealed_country, revealed_region, revealed_city')
      .eq('viewer_id', viewerId);
    for (const u of unlocks || []) {
      unlockMap.set(u.target_id, u);
    }
  } catch {
    /* optional table */
  }
  return unlockMap;
}

/** Format a safe public discovery card. NEVER exposes is_bot, persona_kind, or internal keys. */
export function formatDiscoveryCard(
  item: EligibleCandidateResult,
  viewerTier: AgeTier,
  unlockMap: Map<string, any>
) {
  const c = item.raw;
  const unlock = viewerTier === 'adult' ? unlockMap.get(c.id) : null;
  const revealedArea = unlock
    ? formatApproxArea({
        city: unlock.revealed_city,
        region: unlock.revealed_region,
        country: unlock.revealed_country,
      })
    : null;
  const subTier = String(c.subscription_tier || 'free').toLowerCase();
  const countryCode = c.country_code ? String(c.country_code).toUpperCase() : null;

  return {
    id: c.id,
    username: c.username || c.full_name || 'Member',
    full_name: c.full_name || c.username || 'Member',
    name: c.full_name || c.username || 'Member',
    age: item.age,
    gender: c.gender || null,
    avatar_url: item.photos[0],
    profile_photos: item.photos,
    publicImages: item.photos,
    profile_images: item.photos,
    bio: typeof c.bio === 'string' ? c.bio.trim() : '',
    prompt_1_q: c.prompt_1_q || null,
    prompt_1_a: c.prompt_1_a || null,
    prompt_2_q: c.prompt_2_q || null,
    prompt_2_a: c.prompt_2_a || null,
    prompt_3_q: c.prompt_3_q || null,
    prompt_3_a: c.prompt_3_a || null,
    interests: item.interests,
    shared_interests: item.sharedInterests,
    compatibility_score: item.compatibilityScore,
    zodiac_sign: c.zodiac_sign || c.zodiac || null,
    job_title: c.job_title || c.job || null,
    education: c.education_level || c.education || null,
    height: c.height || null,
    intent: typeof c.intent === 'string' && c.intent.trim() ? c.intent.trim() : c.looking_for || null,
    vibe: c.vibe || null,
    hobbies: c.hobbies || null,
    communication_style: c.communication_style || null,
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
    coins_gifted: Number(c.coins_gifted || 0),
    created_at: c.created_at || null,
    distance_scope: item.distanceScope,
    location_locked: !revealedArea,
    revealed_location: revealedArea || null,
    location_find_available:
      viewerTier === 'adult' &&
      c.allow_location_find === true &&
      Boolean(String(c.city || '').trim() || String(c.region_name || '').trim()),
  };
}
