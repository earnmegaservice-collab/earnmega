// Server-only helpers shared by every Pillar 1 "safe space" route
// (onboarding, explore, location find, safety, connect/DM/call pre-checks).
//
// Everything here runs with the Supabase SERVICE ROLE key after the caller has been
// authenticated from a verified Bearer token - never from a body-supplied user id.
import { NextResponse } from 'next/server';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { ZodError } from 'zod';
import { getAdminClient, requireAuthedUser, profileHasPillar, PaywallError } from './paywall';
import { tierForDob, type AgeTier } from '../ageTier';

export const LOCATION_UNLOCK_COST = 10;
export const AI_FRIENDS_BOT_ID = '00000000-0000-0000-0000-000000000001';
export const SUPPORT_BOT_ID = '00000000-0000-0000-0000-000000000002';

export class SafeSpaceError extends Error {
  status: number;
  code: string;
  extra?: Record<string, any>;
  constructor(status: number, code: string, message: string, extra?: Record<string, any>) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export function safeSpaceErrorResponse(err: unknown) {
  if (err instanceof SafeSpaceError) {
    return NextResponse.json(
      { success: false, error: err.message, code: err.code, ...(err.extra || {}) },
      { status: err.status }
    );
  }
  if (err instanceof PaywallError) {
    return NextResponse.json({ success: false, error: err.message, code: 'AUTH' }, { status: err.status });
  }
  if (err instanceof ZodError) {
    return NextResponse.json(
      {
        success: false,
        error: err.issues?.[0]?.message ? `Invalid request: ${err.issues[0].message}` : 'Invalid request.',
        code: 'BAD_REQUEST',
      },
      { status: 400 }
    );
  }
  console.error('[safeSpace] unexpected error:', err);
  return NextResponse.json(
    { success: false, error: 'Something went wrong. Please try again.', code: 'INTERNAL' },
    { status: 500 }
  );
}

/**
 * Profile columns that can ONLY be written by trusted server routes. Any client-supplied
 * profile-update payload containing one of these keys is rejected outright.
 */
export const PROTECTED_PROFILE_FIELDS = [
  'country_code',
  'country_name',
  'region_name',
  'city',
  'region_group',
  'location_source',
  'location_updated_at',
  'location_timezone_mismatch',
  'age_tier',
  'date_of_birth',
  'is_face_verified',
  'face_verification_status',
  'face_verified_at',
  'face_verification_selfie_path',
  'onboarding_completed',
] as const;

export function rejectProtectedFields(body: unknown, allow: string[] = []) {
  if (!body || typeof body !== 'object') return;
  const hit = PROTECTED_PROFILE_FIELDS.filter((k) => !allow.includes(k) && k in (body as Record<string, unknown>));
  if (hit.length > 0) {
    throw new SafeSpaceError(
      400,
      'PROTECTED_FIELD',
      `These fields are set automatically and cannot be edited: ${hit.join(', ')}.`
    );
  }
}

export interface Member {
  admin: SupabaseClient;
  user: User;
  profile: any;
  tier: AgeTier | null;
}

export async function loadMember(
  request: Request,
  opts: { requirePillar1?: boolean; requireOnboarded?: boolean } = {}
): Promise<Member> {
  const admin = getAdminClient();
  const user = await requireAuthedUser(request, admin);
  const { data: profile, error } = await admin.from('profiles').select('*').eq('id', user.id).maybeSingle();
  if (error || !profile) {
    throw new SafeSpaceError(404, 'PROFILE_NOT_FOUND', 'We could not find your profile. Please sign in again.');
  }
  if (profile.is_suspended === true || profile.is_banned === true) {
    throw new SafeSpaceError(403, 'SUSPENDED', 'This account is suspended.');
  }
  if (opts.requirePillar1 && !profileHasPillar(1, profile)) {
    throw new SafeSpaceError(403, 'PILLAR1_LOCKED', 'Global Chat (Pillar 1) is not active on this account.');
  }
  if (opts.requireOnboarded && profile.onboarding_completed !== true) {
    throw new SafeSpaceError(403, 'ONBOARDING_REQUIRED', 'Please finish your Global Chat setup first.');
  }
  return { admin, user, profile, tier: tierForDob(profile.date_of_birth) };
}

/** Ids the viewer blocked OR who blocked the viewer (both directions, new + legacy table). */
export async function loadBlockedIds(admin: SupabaseClient, viewerId: string): Promise<Set<string>> {
  const out = new Set<string>();
  const add = (rows: any[] | null | undefined) => {
    for (const r of rows || []) {
      if (r.blocker_id && r.blocker_id !== viewerId) out.add(r.blocker_id);
      if (r.blocked_id && r.blocked_id !== viewerId) out.add(r.blocked_id);
    }
  };
  for (const table of ['user_blocks', 'blocked_users']) {
    try {
      const { data } = await admin
        .from(table)
        .select('blocker_id, blocked_id')
        .or(`blocker_id.eq.${viewerId},blocked_id.eq.${viewerId}`)
        .limit(5000);
      add(data);
    } catch {
      /* table may not exist on an older database */
    }
  }
  return out;
}

export function isPlatformBot(id: string | null | undefined, profile?: any) {
  return id === AI_FRIENDS_BOT_ID || id === SUPPORT_BOT_ID || profile?.is_bot === true;
}

/**
 * Mirrors public.assert_pillar1_safe_space_pair() (SQL): both people must be paid Pillar 1,
 * onboarded-by-DOB, not suspended, not blocked, and in the SAME age tier. Throws 403 otherwise.
 */
export async function checkSafeSpacePair(admin: SupabaseClient, viewer: any, targetId: string) {
  if (!targetId || targetId === viewer.id) return;
  if (isPlatformBot(targetId)) return;
  const { data: target } = await admin.from('profiles').select('*').eq('id', targetId).maybeSingle();
  if (!target) throw new SafeSpaceError(404, 'TARGET_NOT_FOUND', 'That person could not be found.');
  if (isPlatformBot(targetId, target)) return;
  if (target.is_suspended === true || target.is_banned === true) {
    throw new SafeSpaceError(403, 'TARGET_UNAVAILABLE', 'That person is not available.');
  }
  if (!profileHasPillar(1, target)) {
    throw new SafeSpaceError(403, 'TARGET_NOT_PILLAR1', 'That person is not available in Global Chat.');
  }
  const viewerTier = tierForDob(viewer.date_of_birth);
  const targetTier = tierForDob(target.date_of_birth);
  if (!viewerTier || !targetTier) {
    throw new SafeSpaceError(403, 'AGE_UNVERIFIED', 'Both people must finish Global Chat setup (date of birth) first.');
  }
  if (viewerTier !== targetTier) {
    throw new SafeSpaceError(403, 'AGE_TIER_MISMATCH', 'You can only connect with people in your own age group.');
  }
  const blocked = await loadBlockedIds(admin, viewer.id);
  if (blocked.has(targetId)) {
    throw new SafeSpaceError(403, 'BLOCKED', 'You cannot connect with this person.');
  }
  return target;
}
