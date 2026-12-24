import { NextResponse } from 'next/server';
import { z } from 'zod';
import { tierForDob } from '@/lib/ageTier';
import { countryLabel, formatApproxArea } from '@/lib/geoDetect';
import {
  LOCATION_UNLOCK_COST,
  SafeSpaceError,
  checkSafeSpacePair,
  loadMember,
  safeSpaceErrorResponse,
} from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';

const TargetSchema = z.object({
  targetId: z.string().uuid('Invalid profile ID.'),
}).strict();

export async function GET(request: Request) {
  try {
    const { admin, user, profile, tier } = await loadMember(request, { requirePillar1: true });
    const url = new URL(request.url);
    const { targetId } = TargetSchema.parse({ targetId: url.searchParams.get('targetId') });

    if (targetId === user.id) {
      const safeArea =
        tier === 'teen'
          ? null
          : formatApproxArea({
              city: profile.city,
              region: profile.region_name,
              country: profile.country_name,
            }) || null;
      return NextResponse.json({
        success: true,
        is_self: true,
        viewer_tier: tier,
        location_locked: false,
        revealed_location: safeArea,
        country_label: countryLabel(profile.country_code, profile.country_name),
        allow_location_find: profile.allow_location_find === true,
        cost: LOCATION_UNLOCK_COST,
      });
    }

    if (tier !== 'adult') {
      return NextResponse.json({
        success: true,
        location_locked: true,
        revealed_location: null,
        available: false,
        reason: 'MINOR_BLOCKED',
        cost: LOCATION_UNLOCK_COST,
      });
    }

    const target = await checkSafeSpacePair(admin, profile, targetId);
    if (!target || tierForDob(target.date_of_birth) !== 'adult') {
      return NextResponse.json({
        success: true,
        location_locked: true,
        revealed_location: null,
        available: false,
        reason: 'MINOR_BLOCKED',
        cost: LOCATION_UNLOCK_COST,
      });
    }

    const { data: existing } = await admin
      .from('location_unlocks')
      .select('revealed_country, revealed_region, revealed_city, unlocked_at')
      .eq('viewer_id', user.id)
      .eq('target_id', targetId)
      .maybeSingle();

    if (existing) {
      return NextResponse.json({
        success: true,
        location_locked: false,
        already_unlocked: true,
        available: true,
        cost: LOCATION_UNLOCK_COST,
        revealed_location: formatApproxArea({
          city: existing.revealed_city,
          region: existing.revealed_region,
          country: existing.revealed_country,
        }),
        revealed_city: existing.revealed_city || null,
        revealed_region: existing.revealed_region || null,
        revealed_country: existing.revealed_country || null,
        unlocked_at: existing.unlocked_at,
      });
    }

    const hasArea =
      target.allow_location_find === true &&
      Boolean(String(target.city || '').trim() || String(target.region_name || '').trim());

    // Strictly return NULL location while locked — zero city/region/neighborhood leakage.
    return NextResponse.json({
      success: true,
      location_locked: true,
      revealed_location: null,
      available: hasArea,
      reason: hasArea ? null : 'LOCATION_UNAVAILABLE',
      cost: LOCATION_UNLOCK_COST,
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}

export async function POST(request: Request) {
  try {
    const { admin, user, profile, tier } = await loadMember(request, { requirePillar1: true });
    const rawBody = await request.json().catch(() => null);
    const { targetId } = TargetSchema.parse(rawBody);

    if (targetId === user.id) {
      throw new SafeSpaceError(400, 'SELF_UNLOCK', 'You cannot unlock your own location.');
    }

    if (tier !== 'adult') {
      throw new SafeSpaceError(
        403,
        'MINOR_BLOCKED',
        'Location Find is only available for 18+ accounts.'
      );
    }

    const target = await checkSafeSpacePair(admin, profile, targetId);
    if (!target || tierForDob(target.date_of_birth) !== 'adult') {
      throw new SafeSpaceError(
        403,
        'MINOR_BLOCKED',
        'Location Find is not permitted for this account.'
      );
    }

    const { data: existing } = await admin
      .from('location_unlocks')
      .select('revealed_country, revealed_region, revealed_city, unlocked_at')
      .eq('viewer_id', user.id)
      .eq('target_id', targetId)
      .maybeSingle();

    if (existing) {
      return NextResponse.json({
        success: true,
        location_locked: false,
        already_unlocked: true,
        charged: 0,
        revealed_location: formatApproxArea({
          city: existing.revealed_city,
          region: existing.revealed_region,
          country: existing.revealed_country,
        }),
        revealed_city: existing.revealed_city || null,
        revealed_region: existing.revealed_region || null,
        revealed_country: existing.revealed_country || null,
        unlocked_at: existing.unlocked_at,
      });
    }

    const hasArea =
      target.allow_location_find === true &&
      Boolean(String(target.city || '').trim() || String(target.region_name || '').trim());
    if (!hasArea) {
      throw new SafeSpaceError(409, 'LOCATION_UNAVAILABLE', 'Location unavailable for this user.');
    }

    const { data: rpc, error } = await admin.rpc('unlock_location_atomic', {
      p_viewer: user.id,
      p_target: targetId,
      p_cost: LOCATION_UNLOCK_COST,
    });

    if (error) {
      console.error('[unlock-location] RPC error:', error.message);
      throw new SafeSpaceError(500, 'RPC_ERROR', 'Could not complete unlock. No coins were charged.');
    }

    if (!rpc?.ok) {
      const code = String(rpc?.code || 'UNLOCK_FAILED');
      if (code === 'INSUFFICIENT_COINS') {
        throw new SafeSpaceError(
          402,
          'INSUFFICIENT_COINS',
          `You need ${LOCATION_UNLOCK_COST} Coins to unlock approximate location.`,
          { balance: Number(rpc.balance || 0), required: Number(rpc.required || LOCATION_UNLOCK_COST) }
        );
      }
      if (code === 'MINOR_BLOCKED') {
        throw new SafeSpaceError(403, 'MINOR_BLOCKED', 'Location Find is not permitted for this account.');
      }
      if (code === 'LOCATION_UNAVAILABLE') {
        throw new SafeSpaceError(409, 'LOCATION_UNAVAILABLE', 'Location unavailable for this user.');
      }
      throw new SafeSpaceError(400, code, 'Could not unlock location. Please try again.');
    }

    const charged = Number(rpc.charged || 0);
    if (charged > 0) {
      try {
        await admin.from('wallet_transactions').insert({
          user_id: user.id,
          type: 'debit',
          amount: charged,
          currency: 'COINS',
          description: `Location Find unlock (${target.username || 'Member'})`,
        });
      } catch {
        /* ledger insert is best-effort */
      }
    }

    return NextResponse.json({
      success: true,
      location_locked: false,
      already_unlocked: Boolean(rpc.already_unlocked),
      charged,
      new_balance: rpc.new_balance ?? null,
      revealed_location: formatApproxArea({
        city: rpc.city,
        region: rpc.region,
        country: rpc.country,
      }),
      revealed_city: rpc.city || null,
      revealed_region: rpc.region || null,
      revealed_country: rpc.country || null,
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
