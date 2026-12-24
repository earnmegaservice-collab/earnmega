import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  detectGeo,
  flagForCountry,
  formatApproxArea,
  isTimezoneMismatch,
  reverseGeocode,
} from '@/lib/geoDetect';
import { tierForDob } from '@/lib/ageTier';
import { loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';

const GeoSyncSchema = z
  .object({
    timezone: z.string().max(100).optional(),
    gps: z
      .object({
        lat: z.number().min(-90).max(90),
        lon: z.number().min(-180).max(180),
        accuracy: z.number().min(0).max(100000).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

function buildProfileLocationPayload(profile: any) {
  const tier = tierForDob(profile.date_of_birth);
  const countryCode = profile.country_code || null;
  const countryName = profile.country_name || null;
  const safeCity = tier === 'teen' ? null : profile.city || null;
  const safeRegion = tier === 'teen' ? null : profile.region_name || null;
  return {
    country_code: countryCode,
    country_name: countryName,
    flag: flagForCountry(countryCode),
    region_group: profile.region_group || null,
    region_name: safeRegion,
    city: safeCity,
    location_source: profile.location_source || 'ip_auto',
    label:
      formatApproxArea({
        city: safeCity,
        region: safeRegion,
        country: countryName,
      }) ||
      countryName ||
      null,
  };
}

export async function POST(request: Request) {
  try {
    const { admin, user, profile, tier } = await loadMember(request, {});
    const rawBody = await request.json().catch(() => ({}));
    const body = GeoSyncSchema.parse(rawBody);

    const detected = await detectGeo(request);
    if (!detected) {
      return NextResponse.json({
        success: true,
        detected: false,
        ...buildProfileLocationPayload(profile),
      });
    }

    const countryCode = detected.country_code;
    const countryName = detected.country_name;
    const regionGroup = detected.region_group;
    let regionName: string | null = detected.region_name;
    let city: string | null = detected.city;
    let source: 'ip_auto' | 'gps_verified' = 'ip_auto';

    let mismatch = body.timezone
      ? isTimezoneMismatch(countryCode, body.timezone)
      : Boolean(profile.location_timezone_mismatch);

    if (body.gps) {
      const rev = await reverseGeocode(body.gps.lat, body.gps.lon);
      if (rev && rev.country_code === countryCode) {
        city = rev.city || city;
        regionName = rev.region_name || regionName;
        source = 'gps_verified';
      } else if (rev && rev.country_code !== countryCode) {
        mismatch = true;
      }
    } else if (profile.location_source === 'gps_verified' && profile.country_code === countryCode) {
      city = profile.city || city;
      regionName = profile.region_name || regionName;
      source = 'gps_verified';
    }

    if (tier === 'teen' || profile.allow_location_find === false) {
      city = null;
      regionName = null;
    }

    const flag = flagForCountry(countryCode);
    const legacyLocation = `${flag} ${countryName}`.trim();
    const updatedAtMs = profile.location_updated_at ? new Date(profile.location_updated_at).getTime() : 0;
    const isFresh = updatedAtMs > 0 && Date.now() - updatedAtMs < 60 * 60 * 1000;

    const unchanged =
      (profile.country_code || null) === countryCode &&
      (profile.region_name || null) === (regionName || null) &&
      (profile.city || null) === (city || null) &&
      (profile.location_source || 'ip_auto') === source &&
      Boolean(profile.location_timezone_mismatch) === mismatch &&
      ((tier === null) || profile.age_tier === tier) &&
      (profile.location || null) === legacyLocation;

    if (!unchanged || !isFresh) {
      const updates: Record<string, any> = {
        country_code: countryCode,
        country_name: countryName,
        region_group: regionGroup,
        region_name: regionName,
        city,
        location_source: source,
        location_timezone_mismatch: mismatch,
        location_updated_at: new Date().toISOString(),
        location: legacyLocation,
      };
      if (tier !== null && profile.age_tier !== tier) {
        updates.age_tier = tier;
      }
      if (tier === 'teen') {
        updates.allow_location_find = false;
      }
      if (source === 'gps_verified' && tier !== 'teen') {
        updates.is_location_active = true;
      }

      const { error } = await admin.from('profiles').update(updates).eq('id', user.id);
      if (error) {
        console.error('[geo/sync] update failed:', error.message);
        return NextResponse.json(
          { success: false, error: 'Could not sync detected location.' },
          { status: 500 }
        );
      }
    }

    const safeCity = tier === 'teen' ? null : city;
    const safeRegion = tier === 'teen' ? null : regionName;

    return NextResponse.json({
      success: true,
      detected: true,
      country_code: countryCode,
      country_name: countryName,
      flag,
      region_group: regionGroup,
      region_name: safeRegion,
      city: safeCity,
      location_source: source,
      label:
        formatApproxArea({
          city: safeCity,
          region: safeRegion,
          country: countryName,
        }) || countryName,
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
