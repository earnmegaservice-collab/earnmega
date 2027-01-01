// Server-only helpers shared by every Pillar 1 "safe space" route
// (onboarding, explore, location find, safety, connect/DM/call pre-checks).
//
// Everything here runs with the server service-role key after the caller has been
// authenticated from a verified Bearer token (or auth cookie) - never from a body-supplied user id.
import { NextResponse } from 'next/server';
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import { ZodError } from 'zod';
import { getAuthedUser, profileHasPillar, PaywallError } from './paywall';
import { tierForDob, type AgeTier } from '../ageTier';
import { isValidPaystackRef } from '../../utils/pillarAccess';
import { checkPillarSuspension, type ConcretePillarKey } from '../suspension';

export async function assertNotSuspendedForPillar(
  admin: SupabaseClient,
  userId: string,
  pillarKey: ConcretePillarKey
): Promise<{ blocked: boolean; response?: NextResponse }> {
  const { data: prof } = await admin
    .from('profiles')
    .select('id, is_suspended, is_banned, status, suspended_pillars, suspension_reason, suspended_at')
    .eq('id', userId)
    .maybeSingle();

  const check = checkPillarSuspension(prof, pillarKey);
  if (check.blocked) {
    return {
      blocked: true,
      response: NextResponse.json(
        {
          success: false,
          code: 'PILLAR_SUSPENDED',
          pillar: pillarKey,
          reason: check.reason,
          error: `Your access to ${check.pillarLabel} has been suspended.`,
        },
        { status: 403 }
      ),
    };
  }
  return { blocked: false };
}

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
    const cleanMsg = String(err.message || '').replace(/supabase/gi, 'database');
    return NextResponse.json({ success: false, error: cleanMsg, code: 'AUTH' }, { status: err.status });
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
 * Create a strict server-only service-role client. Never falls back to the anon key so
 * privileged profile writes cannot silently hit RLS rejections.
 */
export function getServiceRoleClient(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
  if (!url || !serviceKey) {
    console.error('[safeSpace] Missing server configuration:', {
      hasUrl: Boolean(url),
      hasServiceRoleKey: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY),
      hasServiceKeyAlias: Boolean(process.env.SUPABASE_SERVICE_KEY),
    });
    throw new SafeSpaceError(
      503,
      'SERVER_CONFIG',
      'Server configuration is incomplete. Please contact support.'
    );
  }
  return createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function extractAccessTokenFromCookies(request: Request): string | null {
  const cookieHeader = request.headers.get('cookie') || '';
  if (!cookieHeader) return null;

  const parts = cookieHeader.split(';');
  const chunks = new Map<string, Map<number, string>>();
  const singles = new Map<string, string>();

  for (const part of parts) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const rawName = part.slice(0, eq).trim();
    const rawVal = part.slice(eq + 1).trim();
    if (!rawName.startsWith('sb-') || !rawName.includes('-auth-token')) continue;

    const chunkMatch = /^(sb-[^-]+-auth-token)\.(\d+)$/.exec(rawName);
    if (chunkMatch) {
      const base = chunkMatch[1];
      const idx = Number(chunkMatch[2]);
      if (!chunks.has(base)) chunks.set(base, new Map());
      chunks.get(base)!.set(idx, rawVal);
    } else if (/^sb-[^-]+-auth-token$/.test(rawName)) {
      singles.set(rawName, rawVal);
    }
  }

  const candidates: string[] = [];
  for (const val of singles.values()) {
    candidates.push(val);
  }
  for (const map of chunks.values()) {
    const joined = Array.from(map.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([, v]) => v)
      .join('');
    if (joined) candidates.push(joined);
  }

  for (const raw of candidates) {
    try {
      let decoded = decodeURIComponent(raw);
      if (decoded.startsWith('base64-')) {
        decoded = Buffer.from(decoded.slice(7), 'base64url').toString('utf8');
      }
      const parsed = JSON.parse(decoded);
      if (Array.isArray(parsed) && typeof parsed[0] === 'string' && parsed[0].length > 20) {
        return parsed[0];
      }
      if (parsed && typeof parsed === 'object' && typeof parsed.access_token === 'string') {
        return parsed.access_token;
      }
    } catch {
      /* ignore malformed cookie */
    }
  }

  return null;
}

/** Resolve caller via `Authorization: Bearer <jwt>`, falling back to auth cookie if absent. */
export async function resolveAuthedUser(request: Request, admin: SupabaseClient): Promise<User> {
  const bearerUser = await getAuthedUser(request, admin);
  if (bearerUser) return bearerUser;

  const cookieToken = extractAccessTokenFromCookies(request);
  if (cookieToken) {
    const { data, error } = await admin.auth.getUser(cookieToken);
    if (!error && data?.user) {
      const { isSessionKicked } = await import('./userGuards');
      if (await isSessionKicked(admin, cookieToken, data.user.id)) {
        throw new SafeSpaceError(401, 'SESSION_KICKED', 'Your session was ended by an administrator. Please sign in again.');
      }
      return data.user;
    }
  }

  throw new SafeSpaceError(401, 'AUTH_REQUIRED', 'Please sign in to your account first, then try again.');
}

export async function tryGetAuthedUser(
  request: Request,
  admin: SupabaseClient
): Promise<User | null> {
  try {
    return await resolveAuthedUser(request, admin);
  } catch {
    return null;
  }
}

/** Log the exact database error server-side and map it to a clean, user-safe error message. */
export function sanitizeDbError(
  error: any,
  fallbackMessage: string,
  context = 'db'
): SafeSpaceError {
  const code = String(error?.code || '');
  const message = String(error?.message || '');
  console.error(`[safeSpace:${context}] DB error:`, {
    code,
    message,
    details: error?.details || null,
    hint: error?.hint || null,
  });

  if (code === 'PGRST204' || code === '42703') {
    return new SafeSpaceError(
      500,
      'SCHEMA_OUT_OF_SYNC',
      'Profile setup requires the latest database update before saving. Please run the latest SQL migration and try again.'
    );
  }
  if (code === '23514') {
    return new SafeSpaceError(
      400,
      'CONSTRAINT_VIOLATION',
      'One of the selected profile options is not accepted yet. Please refresh or apply the latest database migration.'
    );
  }
  if (code === '23505') {
    return new SafeSpaceError(
      409,
      'DUPLICATE_VALUE',
      'That username or email is already in use by another account.'
    );
  }
  if (code === '42501') {
    if (/date of birth is locked/i.test(message)) {
      return new SafeSpaceError(
        409,
        'DOB_LOCKED',
        'Date of birth is locked once saved for community safety.'
      );
    }
    return new SafeSpaceError(
      403,
      'WRITE_FORBIDDEN',
      'Could not authorize saving your profile. Please sign in again.'
    );
  }
  if (code === '22007' || code === '22008') {
    return new SafeSpaceError(400, 'INVALID_DOB', 'Please enter a valid date of birth.');
  }

  return new SafeSpaceError(500, 'DB_ERROR', fallbackMessage);
}

/**
 * Safely upsert core fields into `public.profiles` (creating the row if missing),
 * then apply optional/legacy mirror columns best-effort so missing legacy columns
 * never abort the primary save.
 */
export async function upsertProfileSafe(
  admin: SupabaseClient,
  userId: string,
  coreFields: Record<string, any>,
  optionalMirrors: Record<string, any> = {},
  label = 'profiles',
  fallbackMessage = 'Could not save your details. Please try again.'
): Promise<any> {
  const payload = { id: userId, ...coreFields };

  let { data, error } = await admin
    .from('profiles')
    .upsert(payload, { onConflict: 'id' })
    .select('*')
    .maybeSingle();

  // If the table has an unexpected NOT NULL column without a default, retry as UPDATE on existing row
  if (error && error.code === '23502') {
    console.warn(`[safeSpace:${label}] upsert hit 23502, retrying update:`, error.message);
    const retry = await admin
      .from('profiles')
      .update(coreFields)
      .eq('id', userId)
      .select('*')
      .maybeSingle();
    data = retry.data;
    error = retry.error;
  }

  if (error) {
    throw sanitizeDbError(error, fallbackMessage, label);
  }

  const mirrorEntries = Object.entries(optionalMirrors).filter(([, v]) => v !== undefined);
  if (mirrorEntries.length > 0) {
    const mirrorObj = Object.fromEntries(mirrorEntries);
    const { data: mirrored, error: mirrorErr } = await admin
      .from('profiles')
      .update(mirrorObj)
      .eq('id', userId)
      .select('*')
      .maybeSingle();

    if (!mirrorErr && mirrored) {
      data = mirrored;
    } else if (mirrorErr) {
      console.warn(`[safeSpace:${label}] batch mirror warning (retrying individually):`, {
        code: mirrorErr.code,
        message: mirrorErr.message,
      });
      for (const [k, v] of mirrorEntries) {
        const { data: singleData, error: singleErr } = await admin
          .from('profiles')
          .update({ [k]: v })
          .eq('id', userId)
          .select('*')
          .maybeSingle();
        if (singleErr) {
          console.warn(`[safeSpace:${label}] mirror column "${k}" skipped:`, {
            code: singleErr.code,
            message: singleErr.message,
          });
        } else if (singleData) {
          data = singleData;
        }
      }
    }
  }

  return data;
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
  const admin = getServiceRoleClient();
  const user = await resolveAuthedUser(request, admin);
  const userEmail = String(user.email || '').trim().toLowerCase();

  let { data: profile, error } = await admin.from('profiles').select('*').eq('id', user.id).maybeSingle();
  if (error) {
    throw sanitizeDbError(error, 'We could not load your profile. Please try again.', 'loadMember');
  }

  // Self-heal missing profile row for authenticated users
  if (!profile) {
    const seed: Record<string, any> = { id: user.id };
    if (userEmail) seed.email = userEmail;
    const { data: created, error: createErr } = await admin
      .from('profiles')
      .upsert(seed, { onConflict: 'id' })
      .select('*')
      .maybeSingle();
    if (createErr) {
      throw sanitizeDbError(createErr, 'We could not prepare your profile. Please sign in again.', 'loadMember:seed');
    }
    profile = created || seed;
  }

  const p1Suspension = checkPillarSuspension(profile, 'pillar1');
  if (p1Suspension.blocked) {
    throw new SafeSpaceError(403, 'PILLAR_SUSPENDED', p1Suspension.reason, {
      pillar: 'pillar1',
      reason: p1Suspension.reason,
    });
  }

  // Self-heal Pillar 1 pass claim if user has a paid pass in global_chat_passes not yet copied onto profiles
  if (opts.requirePillar1 && !profileHasPillar(1, profile) && userEmail) {
    try {
      const { data: p1Pass } = await admin
        .from('global_chat_passes')
        .select('paystack_reference')
        .ilike('email', userEmail)
        .or(`claimed_by_user_id.is.null,claimed_by_user_id.eq.${user.id}`)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (p1Pass && isValidPaystackRef(p1Pass.paystack_reference)) {
        await admin
          .from('global_chat_passes')
          .update({ claimed_by_user_id: user.id })
          .eq('paystack_reference', p1Pass.paystack_reference);

        const healed = await upsertProfileSafe(
          admin,
          user.id,
          {
            email: userEmail,
            has_paid_global_chat: true,
            global_chat_paystack_ref: p1Pass.paystack_reference,
          },
          {},
          'loadMember:claimP1'
        );
        if (healed) profile = healed;
      }
    } catch (claimErr) {
      console.warn('[safeSpace:loadMember] P1 pass self-heal warning:', claimErr);
    }
  }

  if (opts.requirePillar1 && !profileHasPillar(1, profile)) {
    throw new SafeSpaceError(403, 'PILLAR1_LOCKED', 'Global Chat (Pillar 1) is not active on this account.');
  }
  if (opts.requireOnboarded && profile.onboarding_completed !== true) {
    throw new SafeSpaceError(403, 'ONBOARDING_REQUIRED', 'Please finish your Global Chat setup first.');
  }
  const resolvedTier: AgeTier | null =
    tierForDob(profile.date_of_birth) ||
    (!profile.date_of_birth &&
    profile.age_tier !== 'teen' &&
    (profile.age_tier === 'adult' || profile.has_paid_global_chat === true)
      ? 'adult'
      : null);

  return { admin, user, profile, tier: resolvedTier };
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

/** True only for legacy system bots (AI Friends / Support), NOT seeded community personas or relay accounts. */
export function isLegacyPlatformBot(id: string | null | undefined, profile?: any) {
  return (
    id === AI_FRIENDS_BOT_ID ||
    id === SUPPORT_BOT_ID ||
    (profile?.is_bot === true && !profile?.persona_kind)
  );
}

function resolvePairAgeTier(p: any): AgeTier | null {
  if (!p) return null;
  const fromDob = tierForDob(p.date_of_birth);
  if (fromDob) return fromDob;
  if (p.date_of_birth) return null;
  if (p.age_tier === 'teen') return null;
  if (p.age_tier === 'adult' || p.has_paid_global_chat === true) return 'adult';
  return null;
}

/**
 * Mirrors public.assert_pillar1_safe_space_pair() (SQL): both people must be paid Pillar 1,
 * in the SAME age tier (13-17 strictly isolated from 18+ and AI/Relay), not suspended, and not blocked.
 */
export async function checkSafeSpacePair(admin: SupabaseClient, viewer: any, targetId: string) {
  if (!targetId || targetId === viewer.id) return;
  if (isLegacyPlatformBot(targetId)) return;
  const { data: target } = await admin.from('profiles').select('*').eq('id', targetId).maybeSingle();
  if (!target) throw new SafeSpaceError(404, 'TARGET_NOT_FOUND', 'That person could not be found.');
  if (isLegacyPlatformBot(targetId, target)) return;
  if (target.is_suspended === true || target.is_banned === true) {
    throw new SafeSpaceError(403, 'TARGET_UNAVAILABLE', 'That person is not available.');
  }
  if (!profileHasPillar(1, target) && target.has_paid_global_chat !== true) {
    throw new SafeSpaceError(403, 'TARGET_NOT_PILLAR1', 'That person is not available in Global Chat.');
  }
  const viewerTier = resolvePairAgeTier(viewer);
  const targetTier = resolvePairAgeTier(target);
  if (!viewerTier || !targetTier) {
    throw new SafeSpaceError(403, 'AGE_UNVERIFIED', 'Both people must finish Global Chat setup (date of birth) first.');
  }
  // Strict Teen wall: 13-17 can NEVER interact with any AI persona, Relay account, or 18+ adult
  if (viewerTier === 'teen' && (target.is_bot === true || Boolean(target.persona_kind))) {
    throw new SafeSpaceError(403, 'AGE_TIER_MISMATCH', 'You can only connect with people in your own age group.');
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
