// Module 8: Explore & Find Discovery Ranking Engine (Supabase Bucket Users First).
// Reliably classifies candidates into Bucket Users, AI Personas, Relay Users, and Other Humans,
// guaranteeing Bucket-first top slots and Bucket-weighted interleaving while preserving Safe Space
// and active viewer filters.

import type { EligibleCandidateResult } from './safeSpace';

export type DiscoveryAccountClass = 'bucket' | 'ai' | 'relay' | 'other';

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
 * - 'bucket': Supabase Storage Bucket Users (`cf_bucket` / `persona_bucket` / bucket URL,
 *             or real non-persona users whose avatar lives in Supabase Storage).
 * - 'ai': AI Personas (`persona_kind === 'groq_ai'`).
 * - 'relay': Relay Users (`persona_kind === 'admin_relay'`).
 * - 'other': Remaining profiles without a Supabase Storage avatar.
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
  if (!kind && raw?.is_bot !== true && hasSupabaseBucketAvatar(raw, photos)) {
    return 'bucket';
  }
  return 'other';
}

export interface ScoredCandidate<T extends EligibleCandidateResult = EligibleCandidateResult> {
  item: T;
  score: number;
}

// Explore Position 7+ repeating pattern:
// 2 Bucket -> 1 AI Persona -> 1 Relay -> 2 Bucket -> 1 AI Persona -> 1 Bucket
const EXPLORE_INTERLEAVE_PATTERN: readonly DiscoveryAccountClass[] = [
  'bucket',
  'bucket',
  'ai',
  'relay',
  'bucket',
  'bucket',
  'ai',
  'bucket',
];

// Find Position 6+ repeating pattern (strongly Bucket-weighted mix of Bucket, AI, Relay):
// 2 Bucket -> 1 AI Persona -> 1 Relay -> 1 Bucket -> 1 AI Persona -> 1 Bucket
const FIND_INTERLEAVE_PATTERN: readonly DiscoveryAccountClass[] = [
  'bucket',
  'bucket',
  'ai',
  'relay',
  'bucket',
  'ai',
  'bucket',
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
  const pools: Record<DiscoveryAccountClass, ScoredCandidate<T>[]> = {
    bucket: [],
    ai: [],
    relay: [],
    other: [],
  };

  for (const entry of scored) {
    const cls = classifyDiscoveryCandidate(entry.item.raw, entry.item.photos);
    pools[cls].push(entry);
  }

  // Sort each pool intelligently with session rotation so returning users see fresh top Bucket users
  if (!opts.preserveExistingOrder) {
    const sortPool = (arr: ScoredCandidate<T>[], rotationWeight: number) => {
      arr.sort((a, b) => {
        const aVal = a.score + sessionRotationScore(a.item.raw.id, opts.seed) * rotationWeight;
        const bVal = b.score + sessionRotationScore(b.item.raw.id, opts.seed) * rotationWeight;
        return bVal - aVal;
      });
    };
    // Give Bucket pool higher session-rotation variance so top 6 / top 5 stay fresh across sessions
    sortPool(pools.bucket, 42);
    sortPool(pools.ai, 24);
    sortPool(pools.relay, 24);
    sortPool(pools.other, 20);
  }

  const out: ScoredCandidate<T>[] = [];
  const takeFrom = (preferred: DiscoveryAccountClass): ScoredCandidate<T> | undefined => {
    const order: DiscoveryAccountClass[] =
      preferred === 'bucket'
        ? ['bucket', 'other', 'ai', 'relay']
        : preferred === 'ai'
        ? ['ai', 'bucket', 'relay', 'other']
        : preferred === 'relay'
        ? ['relay', 'bucket', 'ai', 'other']
        : ['other', 'bucket', 'ai', 'relay'];

    for (const key of order) {
      if (pools[key].length > 0) {
        return pools[key].shift();
      }
    }
    return undefined;
  };

  // Phase 1: Strictly fill top N slots with Supabase Bucket Users first
  for (let i = 0; i < opts.topBucketSlots; i++) {
    if (pools.bucket.length > 0) {
      out.push(pools.bucket.shift()!);
    } else {
      break;
    }
  }

  // Phase 2: Weighted repeating interleave until all candidates are placed
  let step = 0;
  const totalRemaining = () =>
    pools.bucket.length + pools.ai.length + pools.relay.length + pools.other.length;

  while (totalRemaining() > 0) {
    const desired = opts.pattern[step % opts.pattern.length];
    const picked = takeFrom(desired);
    if (!picked) break;
    out.push(picked);
    step++;
  }

  return out;
}

/**
 * Module 8 — Explore Feed Ordering:
 * - Positions 1–6: Strictly Supabase Bucket Users (session-rotated).
 * - Position 7+: Repeating weighted pattern (2 Bucket -> 1 AI -> 1 Relay -> 2 Bucket -> 1 AI -> 1 Bucket).
 */
export function rankExploreCandidates<T extends EligibleCandidateResult>(
  scored: ScoredCandidate<T>[],
  seed: string,
  preserveExistingOrder = false
): ScoredCandidate<T>[] {
  return rankWithBucketFirstPattern(scored, {
    topBucketSlots: 6,
    pattern: EXPLORE_INTERLEAVE_PATTERN,
    seed,
    preserveExistingOrder,
  });
}

/**
 * Module 8 — Find Feed Ordering:
 * - Positions 1–5: Strictly Supabase Bucket Users (session-rotated).
 * - Position 6+: Repeating Bucket-weighted mix of Bucket Users, AI Personas, and Relay Users.
 */
export function rankFindCandidates<T extends EligibleCandidateResult>(
  scored: ScoredCandidate<T>[],
  seed: string
): ScoredCandidate<T>[] {
  return rankWithBucketFirstPattern(scored, {
    topBucketSlots: 5,
    pattern: FIND_INTERLEAVE_PATTERN,
    seed,
  });
}
