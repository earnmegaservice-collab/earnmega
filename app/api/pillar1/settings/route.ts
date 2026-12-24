import { NextResponse } from 'next/server';
import { z } from 'zod';
import { clampAgeRange } from '@/lib/ageTier';
import { detectGeo, flagForCountry } from '@/lib/geoDetect';
import {
  SafeSpaceError,
  loadMember,
  rejectProtectedFields,
  safeSpaceErrorResponse,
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

    const updates: Record<string, any> = { age_tier: tier };

    if (body.preferred_gender !== undefined) {
      updates.preferred_gender = body.preferred_gender;
    }

    if (body.preferred_age_min !== undefined || body.preferred_age_max !== undefined) {
      const clamped = clampAgeRange(
        tier,
        body.preferred_age_min ?? profile.preferred_age_min,
        body.preferred_age_max ?? profile.preferred_age_max
      );
      updates.preferred_age_min = clamped.min;
      updates.preferred_age_max = clamped.max;
      updates.min_age = clamped.min;
      updates.max_age = clamped.max;
    }

    if (body.preferred_region_scope !== undefined) {
      updates.preferred_region_scope = body.preferred_region_scope;
    }

    if (body.allow_location_find !== undefined) {
      if (tier === 'teen') {
        updates.allow_location_find = false;
        updates.city = null;
        updates.region_name = null;
      } else if (body.allow_location_find === false) {
        updates.allow_location_find = false;
        updates.city = null;
        updates.region_name = null;
      } else {
        updates.allow_location_find = true;
        if (!profile.city && !profile.region_name) {
          const detected = await detectGeo(request);
          if (detected) {
            updates.country_code = detected.country_code;
            updates.country_name = detected.country_name;
            updates.region_group = detected.region_group;
            updates.region_name = detected.region_name;
            updates.city = detected.city;
            updates.location_updated_at = new Date().toISOString();
            updates.location = `${flagForCountry(detected.country_code)} ${detected.country_name}`.trim();
          }
        }
      }
    }

    const { data: updated, error } = await admin
      .from('profiles')
      .update(updates)
      .eq('id', user.id)
      .select('*')
      .single();

    if (error) {
      console.error('[pillar1/settings] update failed:', error.message);
      throw new SafeSpaceError(500, 'DB_ERROR', 'Could not save your settings.');
    }

    return NextResponse.json({
      success: true,
      profile: updated,
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
