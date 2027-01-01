// Canonical Pillar 1 Safe-Space & Discovery helper shared by Explore, Explore Search, and Find.
// Enforces the STRICT 13–17 Teen Safe-Space Wall vs 18+ Adult Wall at every query and row level.
import type { SupabaseClient } from '@supabase/supabase-js';
import { calcAge, tierForAge, type AgeTier } from '@/lib/ageTier';
import { flagForCountry, formatApproxArea } from '@/lib/geoDetect';
import { profileHasPillar } from '@/lib/server/paywall';
import { isLegacyPlatformBot } from '@/lib/server/safeSpace';

const PLACEHOLDER_HOST_RE = /unsplash\.com|pexels\.com|ui-avatars\.com|dicebear\.com|bottts|robot|\.svg(\?|$)/i;

/**
 * Lightweight column projection for Explore, Search & Find (excludes huge persona_voice_profile JSONB).
 * Optional/newer columns (is_vip, is_banned, hubs, voice_bio_url, spotlight_until) are handled gracefully
 * via resilient fallback if a database has not applied the newest migration yet.
 */
export const DISCOVERY_PROFILE_SELECT =
  'id, username, full_name, gender, date_of_birth, age_tier, bio, avatar_url, profile_photos, prompt_1_q, prompt_1_a, prompt_2_q, prompt_2_a, prompt_3_q, prompt_3_a, interests, hubs, intent, looking_for, vibe, hobbies, communication_style, zodiac_sign, education_level, job_title, height, country_code, country_name, region_name, city, region_group, allow_location_find, has_paid_global_chat, is_paid, is_online, is_face_verified, is_verified, is_vip, is_premium, subscription_tier, plan_tier, is_suspended, is_banned, ghost_mode, ghost_mode_enabled, is_bot, persona_kind, persona_bucket, persona_is_ready, coins_gifted, voice_bio_url, voice_bio_transcript, spotlight_until, explore_pinned, explore_pinned_at, is_pinned_explore, created_at, last_seen_at, updated_at';

/** Core safe select guaranteed to exist even before newer columns are migrated. */
export const DISCOVERY_PROFILE_SELECT_SAFE = '*';

/** Derive exact age tier from authoritative date_of_birth (13..17 -> 'teen', 18+ -> 'adult'). */
export function getViewerAgeTier(profile: any): AgeTier | null {
  if (!profile) return null;
  try {
    const age = calcAge(profile.date_of_birth);
    const derived = tierForAge(age);
    if (derived) return derived;
  } catch {
    /* ignore malformed DOB */
  }
  // If DOB is present and did not resolve to 13..17 or 18+, fail closed (underage / invalid).
  if (profile.date_of_birth) return null;

  // NEVER return 'teen' without a verified 13..17 DOB.
  if (profile.age_tier === 'teen') return null;

  // Legacy fallback: allow paid Pillar 1 adult accounts with NULL DOB and age_tier IS DISTINCT FROM 'teen'.
  if (profile.age_tier === 'adult' || profile.has_paid_global_chat === true) {
    return 'adult';
  }
  return null;
}

function isValidAvatarOrPhotoUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);base64,/i.test(trimmed)) {
    return trimmed;
  }
  if (!/^https?:\/\//i.test(trimmed)) return null;
  if (PLACEHOLDER_HOST_RE.test(trimmed)) return null;
  return trimmed;
}

function coercePhotoList(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    }
    return [trimmed];
  }
  return [];
}

/** Extract up to 6 valid photo URLs from profile_photos / publicImages / profile_images / avatar_url. */
export function extractCandidatePhotos(c: any): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const pushUrl = (val: unknown) => {
    const candidate =
      typeof val === 'object' && val !== null && 'url' in val ? (val as any).url : val;
    const valid = isValidAvatarOrPhotoUrl(candidate);
    if (valid && !seen.has(valid)) {
      seen.add(valid);
      out.push(valid);
    }
  };
  for (const field of [c?.profile_photos, c?.publicImages, c?.profile_images]) {
    for (const item of coercePhotoList(field)) {
      pushUrl(item);
    }
  }
  pushUrl(c?.avatar_url);
  return out.slice(0, 6);
}

export function normalizeInterestList(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw
      .map((x) => (typeof x === 'string' ? x.trim() : ''))
      .filter(Boolean)
      .slice(0, 24);
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          return parsed
            .map((x) => (typeof x === 'string' ? x.trim() : ''))
            .filter(Boolean)
            .slice(0, 24);
        }
      } catch {
        /* fall through to comma split */
      }
    }
    return trimmed
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 24);
  }
  return [];
}

export function normalizeHubsList(c: any): string[] {
  const combined = [
    ...normalizeInterestList(c?.hubs),
    ...normalizeInterestList(c?.interests),
  ];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of combined) {
    const key = item.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(item);
    }
  }
  return out.slice(0, 24);
}

export function isRecentlyActive(c: any): boolean {
  if (c?.is_online === true) return true;
  const ts = c?.last_seen_at || c?.last_active_at || c?.updated_at;
  if (!ts) return false;
  const parsedMs = new Date(ts).getTime();
  if (!Number.isFinite(parsedMs)) return false;
  const diffMs = Date.now() - parsedMs;
  return diffMs >= 0 && diffMs <= 15 * 60 * 1000;
}

export function isSpotlightActive(c: any): boolean {
  if (!c?.spotlight_until) return false;
  const ms = new Date(c.spotlight_until).getTime();
  return Number.isFinite(ms) && ms > Date.now();
}

/**
 * Apply SQL-level Safe-Space & suspension filtering without chaining multiple `.or()` calls
 * (PostgREST overwrites earlier `.or()` calls if chained!).
 *
 * - Always uses `.or('is_suspended.is.null,is_suspended.eq.false')` so rows with `is_suspended IS NULL`
 *   are NEVER silently dropped!
 * - For Teens (13-17): hard-locks to `age_tier = 'teen'` and `persona_kind IS NULL` and excludes bots.
 * - For Adults (18+): includes `age_tier = 'adult'` AND legacy paid Pillar 1 rows where `age_tier IS NULL`
 *   (strictly excluding any `teen` row in JS via `isCandidateEligibleForTier()`).
 */
export function applyTierDbFilter<T extends { eq: any; is: any; or: any; not: any }>(
  query: T,
  viewerTier: AgeTier,
  opts: { includePersonaColumns?: boolean; skipSuspendedOr?: boolean } = {}
): T {
  const includePersonaColumns = opts.includePersonaColumns !== false;
  let q = query;

  if (!opts.skipSuspendedOr) {
    // Matches both FALSE and NULL without consuming the single PostgREST `.or()` slot
    q = q.not('is_suspended', 'is', true);
  }

  if (viewerTier === 'teen') {
    q = q.eq('age_tier', 'teen');
    if (includePersonaColumns) {
      q = q.is('persona_kind', null);
    }
    q = q.not('is_bot', 'is', true);
    return q;
  }

  // Adults: include real users (`persona_kind IS NULL`) and ready AI/bucket/relay personas only.
  // Filters unready personas (e.g. pending portraits) directly inside Postgres via composite index.
  if (includePersonaColumns) {
    q = q.or('persona_kind.is.null,persona_is_ready.eq.true');
  }
  return q;
}

/** Resilient profile query helper that survives missing optional columns (42703 / PGRST204). */
export async function runDiscoveryProfileQuery(
  admin: SupabaseClient,
  buildQuery: (selectCols: string, includePersonaColumns: boolean) => any
): Promise<{ data: any[] | null; error: any }> {
  let res = await buildQuery(DISCOVERY_PROFILE_SELECT, true);
  if (res.error && (res.error.code === '42703' || res.error.code === 'PGRST204')) {
    res = await buildQuery(DISCOVERY_PROFILE_SELECT_SAFE, true);
  }
  if (res.error && (res.error.code === '42703' || res.error.code === 'PGRST204')) {
    res = await buildQuery(DISCOVERY_PROFILE_SELECT_SAFE, false);
  }
  return res;
}

export interface EligibleCandidateResult {
  raw: any;
  age: number | null;
  photos: string[];
  hasPhoto: boolean;
  activeNow: boolean;
  faceVerified: boolean;
  spotlightActive: boolean;
  distanceScope: 'country' | 'region' | 'worldwide';
  sharedInterests: string[];
  interests: string[];
  hubs: string[];
  compatibilityScore: number;
  vibeMatchReasons: string[];
}

export function computeVibeMatchReasons(
  viewer: any,
  candidate: any,
  sharedInterests: string[],
  distanceScope: 'country' | 'region' | 'worldwide',
  activeNow: boolean
): string[] {
  const reasons: string[] = [];
  if (distanceScope === 'country' && candidate?.country_name) {
    reasons.push(`Same country (${candidate.country_name})`);
  } else if (distanceScope === 'region') {
    reasons.push('Same region');
  }
  if (sharedInterests.length > 0) {
    reasons.push(`Shared: ${sharedInterests.slice(0, 2).join(' & ')}`);
  }
  if (
    viewer?.vibe &&
    candidate?.vibe &&
    String(viewer.vibe).toLowerCase() === String(candidate.vibe).toLowerCase()
  ) {
    reasons.push(`Matching vibe: ${candidate.vibe}`);
  } else if (candidate?.vibe) {
    reasons.push(`${candidate.vibe} energy`);
  }
  if (
    reasons.length < 3 &&
    viewer?.intent &&
    candidate?.intent &&
    String(viewer.intent).toLowerCase() === String(candidate.intent).toLowerCase()
  ) {
    reasons.push(`Same goal: ${candidate.intent}`);
  }
  if (reasons.length < 2 && activeNow) {
    reasons.push('Active right now');
  }
  if (reasons.length < 2 && candidate?.voice_bio_url) {
    reasons.push('Has Voice Bio');
  }
  return reasons.slice(0, 3);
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
  blockedIds: Set<string>,
  opts: { allowNoPhotoHumans?: boolean } = {}
): EligibleCandidateResult | null {
  const allowNoPhotoHumans = opts.allowNoPhotoHumans !== false;

  if (!c?.id || c.id === viewer?.id || blockedIds.has(c.id)) return null;
  if (
    c.is_suspended === true ||
    c.is_banned === true ||
    c.ghost_mode === true ||
    c.ghost_mode_enabled === true
  ) {
    return null;
  }
  if (isLegacyPlatformBot(c.id, c)) return null;

  const isPersonaOrRelay = c.is_bot === true || Boolean(c.persona_kind);

  // HARD WALL: 13-17 Teen Safe Space NEVER sees any persona, relay account, or bot
  if (viewerTier === 'teen' && isPersonaOrRelay) return null;

  // For Adults, only show ready AI personas (`groq_ai`, `cf_bucket`) and ready Relay accounts
  if (isPersonaOrRelay) {
    if (c.persona_is_ready !== true) return null;
    if (
      c.persona_kind &&
      c.persona_kind !== 'groq_ai' &&
      c.persona_kind !== 'cf_bucket' &&
      c.persona_kind !== 'admin_relay'
    ) {
      return null;
    }
  }

  // Require Pillar 1 entitlement (real paid Pillar 1 members or seeded community members)
  if (!profileHasPillar(1, c) && c.has_paid_global_chat !== true) return null;

  // STRICT AGE-TIER WALL (computed dynamically from date_of_birth)
  const cAge = calcAge(c.date_of_birth);
  const cTier = tierForAge(cAge);

  if (viewerTier === 'teen') {
    if (cAge === null || cTier !== 'teen') return null;
    if (cAge < 13 || cAge > 17) return null;
    if (c.age_tier && c.age_tier !== 'teen') return null;
  } else {
    if (c.age_tier === 'teen') return null;
    if (cAge !== null) {
      if (cTier !== 'adult' || cAge < 18) return null;
    } else if (c.date_of_birth) {
      return null;
    } else {
      if (isPersonaOrRelay && c.age_tier !== 'adult') return null;
    }
  }

  const photos = extractCandidatePhotos(c);
  const hasPhoto = photos.length > 0;
  if (!hasPhoto) {
    if (isPersonaOrRelay) return null;
    if (!allowNoPhotoHumans) return null;
  }

  const viewerCountry = viewer?.country_code ? String(viewer.country_code).toUpperCase() : null;
  const viewerRegion = viewer?.region_group ? String(viewer.region_group) : null;
  const cCountry = c.country_code ? String(c.country_code).toUpperCase() : null;
  const cRegion = c.region_group ? String(c.region_group) : null;

  let distanceScope: 'country' | 'region' | 'worldwide' = 'worldwide';
  if (viewerCountry && cCountry === viewerCountry) distanceScope = 'country';
  else if (viewerRegion && cRegion === viewerRegion) distanceScope = 'region';

  const viewerInterestSet = new Set(
    normalizeHubsList(viewer).map((i) => i.toLowerCase())
  );
  const interests = normalizeInterestList(c.interests);
  const hubs = normalizeHubsList(c);
  const sharedInterests = hubs.filter((i) => viewerInterestSet.has(i.toLowerCase()));
  const activeNow = isRecentlyActive(c);

  return {
    raw: c,
    age: cAge,
    photos,
    hasPhoto,
    activeNow,
    faceVerified: c.is_face_verified === true,
    spotlightActive: isSpotlightActive(c),
    distanceScope,
    sharedInterests,
    interests,
    hubs,
    compatibilityScore: computeCompatibility(viewer, c, sharedInterests.length, distanceScope),
    vibeMatchReasons: computeVibeMatchReasons(viewer, c, sharedInterests, distanceScope, activeNow),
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

export interface DiscoveryCardExtras {
  connectionStatus?: 'connected' | 'pending' | 'incoming' | 'none';
  wavedToday?: boolean;
}

/** Format a safe public discovery card. NEVER exposes is_bot, persona_kind, or internal keys. */
export function formatDiscoveryCard(
  item: EligibleCandidateResult,
  viewerTier: AgeTier,
  unlockMap: Map<string, any>,
  extras: DiscoveryCardExtras = {}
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
  const subTier = String(c.plan_tier || c.subscription_tier || 'free').toLowerCase();
  const countryCode = c.country_code ? String(c.country_code).toUpperCase() : null;
  const displayName =
    (typeof c.full_name === 'string' && c.full_name.trim()) ||
    (typeof c.username === 'string' && c.username.trim()) ||
    'HorPal Member';
  const username =
    (typeof c.username === 'string' && c.username.trim()) ||
    displayName.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 20) ||
    'member';

  return {
    id: c.id,
    username,
    full_name: displayName,
    name: displayName,
    age: item.age,
    gender: c.gender || null,
    avatar_url: item.photos[0] || null,
    profile_photos: item.photos,
    publicImages: item.photos,
    explore_pinned: Boolean(c.explore_pinned || c.is_pinned_explore),
    profile_images: item.photos,
    has_photo: item.hasPhoto,
    bio: typeof c.bio === 'string' ? c.bio.trim() : '',
    voice_bio_url: typeof c.voice_bio_url === 'string' && c.voice_bio_url.trim() ? c.voice_bio_url.trim() : null,
    voice_bio_transcript: typeof c.voice_bio_transcript === 'string' && c.voice_bio_transcript.trim() ? c.voice_bio_transcript.trim() : null,
    spotlight_active: item.spotlightActive,
    prompt_1_q: c.prompt_1_q || null,
    prompt_1_a: c.prompt_1_a || null,
    prompt_2_q: c.prompt_2_q || null,
    prompt_2_a: c.prompt_2_a || null,
    prompt_3_q: c.prompt_3_q || null,
    prompt_3_a: c.prompt_3_a || null,
    interests: item.interests,
    hubs: item.hubs,
    shared_interests: item.sharedInterests,
    compatibility_score: item.compatibilityScore,
    vibe_match_reasons: item.vibeMatchReasons,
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
    is_vip: c.is_vip === true || subTier === 'vip' || subTier === 'premium',
    is_premium: c.is_premium === true || subTier === 'premium' || subTier === 'vip',
    subscription_tier: c.plan_tier || c.subscription_tier || 'free',
    coins_gifted: Number(c.coins_gifted || 0),
    created_at: c.created_at || null,
    distance_scope: item.distanceScope,
    location_locked: !revealedArea,
    revealed_location: revealedArea || null,
    location_find_available:
      viewerTier === 'adult' &&
      c.allow_location_find === true &&
      Boolean(String(c.city || '').trim() || String(c.region_name || '').trim()),
    connection_status: extras.connectionStatus || 'none',
    waved_today: Boolean(extras.wavedToday),
  };
}
