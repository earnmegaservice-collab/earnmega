import { NextResponse } from 'next/server';
import { z } from 'zod';
import { clampAgeRange } from '@/lib/ageTier';
import { detectGeo, flagForCountry } from '@/lib/geoDetect';
import {
  SafeSpaceError,
  loadMember,
  rejectProtectedFields,
  safeSpaceErrorResponse,
  upsertProfileSafe,
} from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';

const SettingsSchema = z
  .object({
    preferred_gender: z.enum(['female', 'male', 'all']).optional(),
    preferred_age_min: z.number().int().min(13).max(100).optional(),
    preferred_age_max: z.number().int().min(13).max(100).optional(),
    preferred_region_scope: z
      .enum(['country_only', 'country_first', 'region', 'worldwide'])
      .optional(),
    allow_location_find: z.boolean().optional(),
    ghost_mode_enabled: z.boolean().optional(),
  })
  .strict();

export async function POST(request: Request) {
  try {
    const { admin, user, profile, tier } = await loadMember(request, { requirePillar1: true });
    const rawBody = await request.json().catch(() => null);
    rejectProtectedFields(rawBody);
    const body = SettingsSchema.parse(rawBody);

    if (!tier) {
      throw new SafeSpaceError(
        403,
        'AGE_UNVERIFIED',
        'Please complete your Global Chat setup (date of birth) first.'
      );
    }

    if (tier === 'teen' && body.allow_location_find === true) {
      throw new SafeSpaceError(
        403,
        'MINOR_BLOCKED',
        'Location Find cannot be enabled for 13–17 Safe-Space accounts.'
      );
    }

    if (body.ghost_mode_enabled === true) {
      const { isServerPremium } = await import('@/lib/server/planTier');
      if (!isServerPremium(profile)) {
        throw new SafeSpaceError(
          403,
          'PREMIUM_REQUIRED',
          'Invisible Ghost Browse Mode is exclusive to Premium VIP members.'
        );
      }
    }

    const coreFields: Record<string, any> = { age_tier: tier };
    const optionalMirrors: Record<string, any> = {};

    if (body.ghost_mode_enabled !== undefined) {
      coreFields.ghost_mode_enabled = body.ghost_mode_enabled;
      optionalMirrors.ghost_mode = body.ghost_mode_enabled;
    }

    if (body.preferred_gender !== undefined) {
      coreFields.preferred_gender = body.preferred_gender;
    }

    if (body.preferred_age_min !== undefined || body.preferred_age_max !== undefined) {
      const clamped = clampAgeRange(
        tier,
        body.preferred_age_min ?? profile.preferred_age_min,
        body.preferred_age_max ?? profile.preferred_age_max
      );
      coreFields.preferred_age_min = clamped.min;
      coreFields.preferred_age_max = clamped.max;
      optionalMirrors.min_age = clamped.min;
      optionalMirrors.max_age = clamped.max;
    }

    if (body.preferred_region_scope !== undefined) {
      coreFields.preferred_region_scope = body.preferred_region_scope;
    }

    if (body.allow_location_find !== undefined) {
      if (tier === 'teen') {
        coreFields.allow_location_find = false;
        coreFields.city = null;
        coreFields.region_name = null;
      } else if (body.allow_location_find === false) {
        coreFields.allow_location_find = false;
        coreFields.city = null;
        coreFields.region_name = null;
      } else {
        coreFields.allow_location_find = true;
        if (!profile.city && !profile.region_name) {
          const detected = await detectGeo(request);
          if (detected) {
            coreFields.country_code = detected.country_code;
            coreFields.country_name = detected.country_name;
            coreFields.region_group = detected.region_group;
            coreFields.region_name = detected.region_name;
            coreFields.city = detected.city;
            coreFields.location_updated_at = new Date().toISOString();
            optionalMirrors.location = `${flagForCountry(detected.country_code)} ${detected.country_name}`.trim();
          }
        }
      }
    }

    const updated = await upsertProfileSafe(
      admin,
      user.id,
      coreFields,
      optionalMirrors,
      'pillar1/settings',
      'Could not save your settings. Please try again.'
    );

    return NextResponse.json({
      success: true,
      profile: updated,
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
