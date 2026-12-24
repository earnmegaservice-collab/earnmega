import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  MIN_PLATFORM_AGE,
  calcAge,
  clampAgeRange,
  tierForAge,
  tierForDob,
} from '@/lib/ageTier';
import {
  SafeSpaceError,
  loadMember,
  safeSpaceErrorResponse,
  upsertProfileSafe,
} from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';

function normalizeGenderInput(val: unknown): unknown {
  if (typeof val !== 'string') return val;
  const s = val.trim().toLowerCase();
  if (s === 'woman' || s === 'female' || s === 'f') return 'female';
  if (s === 'man' || s === 'male' || s === 'm') return 'male';
  if (s === 'other' || s === 'non-binary' || s === 'nonbinary' || s === 'prefer not to say') return 'other';
  return s;
}

function normalizePreferredGenderInput(val: unknown): unknown {
  if (typeof val !== 'string') return val;
  const s = val.trim().toLowerCase();
  if (s === 'women' || s === 'woman' || s === 'female' || s === 'f') return 'female';
  if (s === 'men' || s === 'man' || s === 'male' || s === 'm') return 'male';
  if (s === 'everyone' || s === 'all' || s === 'both') return 'all';
  return s;
}

function normalizeScopeInput(val: unknown): unknown {
  if (typeof val !== 'string') return val;
  const s = val.trim().toLowerCase();
  if (s === 'my country only' || s === 'country_only' || s === 'country only') return 'country_only';
  if (s === 'my country first' || s === 'country_first' || s === 'country first') return 'country_first';
  if (s === 'my region' || s === 'region') return 'region';
  if (s === 'worldwide' || s === 'global') return 'worldwide';
  return s;
}

const OnboardingSchema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('save_about'),
      gender: z.preprocess(normalizeGenderInput, z.enum(['female', 'male', 'other'])),
      date_of_birth: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Please choose a valid date of birth.'),
      preferred_gender: z.preprocess(normalizePreferredGenderInput, z.enum(['female', 'male', 'all'])),
      preferred_age_min: z.coerce.number().int().min(13).max(100),
      preferred_age_max: z.coerce.number().int().min(13).max(100),
      preferred_region_scope: z.preprocess(
        normalizeScopeInput,
        z.enum(['country_only', 'country_first', 'region', 'worldwide'])
      ),
    })
    .strict(),
  z
    .object({
      action: z.literal('complete'),
    })
    .strict(),
]);

function extractHttpPhotos(profile: any): string[] {
  const lists = [profile?.profile_photos, profile?.publicImages, profile?.profile_images];
  for (const list of lists) {
    if (Array.isArray(list) && list.length > 0) {
      const valid = list
        .filter((u): u is string => typeof u === 'string' && /^https?:\/\//i.test(u.trim()))
        .map((u) => u.trim())
        .slice(0, 6);
      if (valid.length > 0) return valid;
    }
  }
  if (typeof profile?.avatar_url === 'string' && /^https?:\/\//i.test(profile.avatar_url.trim())) {
    return [profile.avatar_url.trim()];
  }
  return [];
}

export async function POST(request: Request) {
  try {
    const { admin, user, profile } = await loadMember(request, { requirePillar1: true });
    const rawBody = await request.json().catch(() => null);
    const body = OnboardingSchema.parse(rawBody);

    if (body.action === 'save_about') {
      const age = calcAge(body.date_of_birth);
      if (age === null) {
        throw new SafeSpaceError(400, 'INVALID_DOB', 'Please enter a valid date of birth.');
      }
      if (age < MIN_PLATFORM_AGE) {
        throw new SafeSpaceError(
          403,
          'UNDER_AGE',
          'HorPal is only available to people aged 13 and older.'
        );
      }

      const existingDob = profile.date_of_birth ? String(profile.date_of_birth).slice(0, 10) : null;
      if (existingDob && existingDob !== body.date_of_birth) {
        throw new SafeSpaceError(
          409,
          'DOB_LOCKED',
          'Date of birth is locked once saved for community safety.'
        );
      }

      const tier = tierForAge(age);
      if (!tier) {
        throw new SafeSpaceError(
          403,
          'UNDER_AGE',
          'HorPal is only available to people aged 13 and older.'
        );
      }

      const clamped = clampAgeRange(tier, body.preferred_age_min, body.preferred_age_max);
      const coreFields: Record<string, any> = {
        gender: body.gender,
        date_of_birth: existingDob || body.date_of_birth,
        age_tier: tier,
        preferred_gender: body.preferred_gender,
        preferred_age_min: clamped.min,
        preferred_age_max: clamped.max,
        preferred_region_scope: body.preferred_region_scope,
      };
      const resolvedEmail = String(profile?.email || user.email || '').trim().toLowerCase();
      if (resolvedEmail && !profile?.email) {
        coreFields.email = resolvedEmail;
      }
      if (tier === 'teen') {
        coreFields.allow_location_find = false;
        coreFields.city = null;
        coreFields.region_name = null;
      }

      // Legacy mirror columns kept out of the primary upsert so missing min_age/max_age never break onboarding
      const optionalMirrors: Record<string, any> = {
        min_age: clamped.min,
        max_age: clamped.max,
      };

      await upsertProfileSafe(
        admin,
        user.id,
        coreFields,
        optionalMirrors,
        'pillar1/onboarding:save_about',
        'Could not save your details. Please try again.'
      );

      return NextResponse.json({
        success: true,
        age_tier: tier,
        age,
        preferred_age_min: clamped.min,
        preferred_age_max: clamped.max,
      });
    }

    // action === 'complete'
    const missing: string[] = [];
    if (!String(profile.full_name || '').trim()) missing.push('full_name');
    if (!String(profile.username || '').trim()) missing.push('username');
    if (!['female', 'male', 'other'].includes(String(profile.gender || '').toLowerCase())) {
      missing.push('gender');
    }
    const tier = tierForDob(profile.date_of_birth);
    if (!tier) {
      missing.push('date_of_birth');
    }
    const photos = extractHttpPhotos(profile);
    if (photos.length === 0) {
      missing.push('photos');
    }
    const faceOk =
      profile.is_face_verified === true ||
      profile.face_verification_status === 'verified' ||
      profile.face_verification_status === 'pending_review';
    if (!faceOk) {
      missing.push('face_verification');
    }

    if (missing.length > 0) {
      throw new SafeSpaceError(
        409,
        'INCOMPLETE_ONBOARDING',
        'Please complete every required setup step before continuing.',
        { missing }
      );
    }

    const completeCore: Record<string, any> = {
      onboarding_completed: true,
      age_tier: tier,
      profile_photos: photos,
      avatar_url: photos[0],
    };
    if (tier === 'teen') {
      completeCore.allow_location_find = false;
      completeCore.city = null;
      completeCore.region_name = null;
    }

    const completeMirrors: Record<string, any> = {
      publicImages: photos,
      profile_images: photos,
    };

    await upsertProfileSafe(
      admin,
      user.id,
      completeCore,
      completeMirrors,
      'pillar1/onboarding:complete',
      'Could not finalize your setup. Please try again.'
    );

    return NextResponse.json({
      success: true,
      onboarding_completed: true,
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
