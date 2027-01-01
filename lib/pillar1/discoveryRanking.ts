// Module 8: Explore & Find Discovery Ranking Engine (Supabase Bucket Users First).
// Reliably classifies candidates into Bucket Users, AI Personas, Relay Users, and Other Humans,
// guaranteeing Bucket-first top slots and Bucket-weighted interleaving while preserving Safe Space
// and active viewer filters.

import type { EligibleCandidateResult } from './safeSpace';

export type DiscoveryAccountClass = 'human' | 'bucket' | 'ai' | 'relay' | 'other';

const SUPABASE_STORAGE_RE = /\/storage\/v1\/object\/public\//i;
const BUCKET_AVATAR_PATH_RE =
  /\/storage\/v1\/object\/public\/(black-girls|black-boys|white-women|white-men)\//i;

function hash32(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Deterministic 0..1 rotation score stable within a session window for smooth pagination. */
export function sessionRotationScore(candidateId: string, seed: string): number {
  return (hash32(`${seed}:${candidateId}`) % 10000) / 10000;
}

export function buildDiscoverySessionSeed(
  viewerId: string,
  surface: 'explore' | 'find',
  clientSessionKey?: string | null
): string {
  const cleanClient = typeof clientSessionKey === 'string' ? clientSessionKey.trim().slice(0, 48) : '';
  if (cleanClient) {
    return `${surface}:${viewerId}:${cleanClient}`;
  }
  // Rotates every 30 minutes automatically so returning sessions see fresh top Bucket profiles
  const halfHourBucket = Math.floor(Date.now() / (30 * 60 * 1000));
  return `${surface}:${viewerId}:${halfHourBucket}`;
}

export function hasSupabaseBucketAvatar(raw: any, photos?: string[]): boolean {
  const primary = String(raw?.avatar_url || photos?.[0] || '').trim();
  if (primary && SUPABASE_STORAGE_RE.test(primary)) return true;
  if (Array.isArray(photos)) {
    return photos.some((p) => typeof p === 'string' && SUPABASE_STORAGE_RE.test(p));
  }
  return false;
}

/**
 * Authoritatively classify a discovery candidate into:
 * - 'human': Real non-persona user with valid real avatar
 * - 'bucket': Cloudflare/Supabase Storage Bucket Users (`cf_bucket` / `persona_bucket` / bucket path)
 * - 'ai': White US/EU AI Personas (`persona_kind === 'groq_ai'`)
 * - 'relay': Relay Users (`persona_kind === 'admin_relay'`)
 * - 'other': Remaining profiles
 */
export function classifyDiscoveryCandidate(
  raw: any,
  photos?: string[]
): DiscoveryAccountClass {
  const kind = String(raw?.persona_kind || '').trim().toLowerCase();
  const bucket = typeof raw?.persona_bucket === 'string' ? raw.persona_bucket.trim() : '';
  const primaryAvatar = String(raw?.avatar_url || photos?.[0] || '').trim();

  if (kind === 'cf_bucket' || Boolean(bucket) || BUCKET_AVATAR_PATH_RE.test(primaryAvatar)) {
    return 'bucket';
  }
  if (kind === 'groq_ai') {
    return 'ai';
  }
  if (kind === 'admin_relay') {
    return 'relay';
  }
  if (!kind && raw?.is_bot !== true) {
    return 'human';
  }
  return 'other';
}

export interface ScoredCandidate<T extends EligibleCandidateResult = EligibleCandidateResult> {
  item: T;
  score: number;
}

// 8:1:1 Bucket-dominant non-real repeating pattern (~80% cf_bucket + 10% groq_ai + 10% admin_relay!)
const BUCKET_DOMINANT_PATTERN: readonly DiscoveryAccountClass[] = [
  'bucket',
  'bucket',
  'bucket',
  'bucket',
  'ai',
  'bucket',
  'bucket',
  'bucket',
  'bucket',
  'relay',
];

function rankWithBucketFirstPattern<T extends EligibleCandidateResult>(
  scored: ScoredCandidate<T>[],
  opts: {
    topBucketSlots: number;
    pattern: readonly DiscoveryAccountClass[];
    seed: string;
    preserveExistingOrder?: boolean;
  }
): ScoredCandidate<T>[] {
  const pinned: ScoredCandidate<T>[] = [];
  const pools: Record<DiscoveryAccountClass, ScoredCandidate<T>[]> = {
    human: [],
    bucket: [],
    ai: [],
    relay: [],
    other: [],
  };

  for (const entry of scored) {
    if (entry.item.raw?.explore_pinned === true || entry.item.raw?.is_pinned_explore === true) {
      pinned.push(entry);
      continue;
    }
    const cls = classifyDiscoveryCandidate(entry.item.raw, entry.item.photos);
    pools[cls].push(entry);
  }

  pinned.sort((a, b) => {
    const aMs = a.item.raw?.explore_pinned_at ? new Date(a.item.raw.explore_pinned_at).getTime() : 0;
    const bMs = b.item.raw?.explore_pinned_at ? new Date(b.item.raw.explore_pinned_at).getTime() : 0;
    return bMs - aMs;
  });

  if (!opts.preserveExistingOrder) {
    const sortPool = (arr: ScoredCandidate<T>[], rotationWeight: number) => {
      arr.sort((a, b) => {
        const aVal = a.score + sessionRotationScore(a.item.raw.id, opts.seed) * rotationWeight;
        const bVal = b.score + sessionRotationScore(b.item.raw.id, opts.seed) * rotationWeight;
        return bVal - aVal;
      });
    };
    sortPool(pools.human, 22);
    // Higher session variance on Bucket pool so top slots stay fresh across visits
    sortPool(pools.bucket, 44);
    sortPool(pools.ai, 20);
    sortPool(pools.relay, 20);
    sortPool(pools.other, 18);
  }

  const out: ScoredCandidate<T>[] = [];
  const takeFrom = (preferred: DiscoveryAccountClass): ScoredCandidate<T> | undefined => {
    const order: DiscoveryAccountClass[] =
      preferred === 'bucket'
        ? ['bucket', 'human', 'other', 'ai', 'relay']
        : preferred === 'human'
        ? ['human', 'bucket', 'other', 'ai', 'relay']
        : preferred === 'ai'
        ? ['ai', 'bucket', 'human', 'relay', 'other']
        : preferred === 'relay'
        ? ['relay', 'bucket', 'human', 'ai', 'other']
        : ['other', 'bucket', 'human', 'ai', 'relay'];

    for (const key of order) {
      if (pools[key].length > 0) {
        return pools[key].shift();
      }
    }
    return undefined;
  };

  // Phase 1: Interleave active real humans right alongside Bucket Users in top slots,
  // ensuring top non-real cards are strictly cf_bucket FIRST (8 slots)!
  const topHumanTarget = Math.min(pools.human.length, 3);
  for (let i = 0; i < topHumanTarget; i++) {
    const h = pools.human.shift();
    if (h) out.push(h);
  }
  for (let i = 0; i < opts.topBucketSlots; i++) {
    if (pools.bucket.length > 0) {
      out.push(pools.bucket.shift()!);
    } else {
      break;
    }
  }

  // Phase 2: Weave remaining real humans upfront alongside the 8:1:1 Bucket-dominant pattern
  // Exhaust unseen cf_bucket users BEFORE flooding with groq_ai!
  let step = 0;
  const totalRemaining = () =>
    pools.human.length + pools.bucket.length + pools.ai.length + pools.relay.length + pools.other.length;

  while (totalRemaining() > 0) {
    if (pools.human.length > 0 && step % 3 === 0) {
      out.push(pools.human.shift()!);
    }
    const desired = opts.pattern[step % opts.pattern.length];
    const picked = takeFrom(desired);
    if (!picked) break;
    out.push(picked);
    step++;
  }

  return [...pinned, ...out];
}

/**
 * Explore Feed Ordering:
 * - Active real humans right alongside Bucket Users
 * - Non-real slots strictly 80% `cf_bucket` (8 Bucket -> 1 AI -> 1 Relay repeating), exhausting unseen Bucket Users first!
 */
export function rankExploreCandidates<T extends EligibleCandidateResult>(
  scored: ScoredCandidate<T>[],
  seed: string,
  preserveExistingOrder = false
): ScoredCandidate<T>[] {
  return rankWithBucketFirstPattern(scored, {
    topBucketSlots: 8,
    pattern: BUCKET_DOMINANT_PATTERN,
    seed,
    preserveExistingOrder,
  });
}

/**
 * Find Feed Ordering:
 * - Active real humans right alongside Bucket Users
 * - Non-real slots strictly 80% `cf_bucket` (8 Bucket -> 1 AI -> 1 Relay repeating), exhausting unseen Bucket Users first!
 */
export function rankFindCandidates<T extends EligibleCandidateResult>(
  scored: ScoredCandidate<T>[],
  seed: string
): ScoredCandidate<T>[] {
  return rankWithBucketFirstPattern(scored, {
    topBucketSlots: 8,
    pattern: BUCKET_DOMINANT_PATTERN,
    seed,
  });
}
