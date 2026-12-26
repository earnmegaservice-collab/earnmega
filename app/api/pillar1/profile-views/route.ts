import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  checkSafeSpacePair,
  loadBlockedIds,
  loadMember,
  safeSpaceErrorResponse,
} from '@/lib/server/safeSpace';
import { isServerPremium, isServerProOrPremium } from '@/lib/server/planTier';
import { flagForCountry } from '@/lib/geoDetect';
import { extractCandidatePhotos, getViewerAgeTier } from '@/lib/pillar1/safeSpace';

export const dynamic = 'force-dynamic';

const RecordViewSchema = z.object({
  targetId: z.string().uuid(),
});

/**
 * POST /api/pillar1/profile-views
 * Records a profile view unless the viewer is an active Premium VIP with Invisible Ghost Browse Mode enabled.
 */
export async function POST(request: Request) {
  try {
    const { admin, user, profile } = await loadMember(request, {
      requirePillar1: true,
      requireOnboarded: false,
    });

    const { targetId } = RecordViewSchema.parse(await request.json().catch(() => ({})));
    if (targetId === user.id) {
      return NextResponse.json({ success: true, skipped: 'self' });
    }

    // Premium Invisible Ghost Browse Mode: silently skip logging view!
    const isGhostActive =
      isServerPremium(profile) &&
      (profile.ghost_mode_enabled === true || profile.ghost_mode === true);
    if (isGhostActive) {
      return NextResponse.json({ success: true, skipped: 'ghost_mode' });
    }

    // Strict Safe-Space Wall check
    const target = await checkSafeSpacePair(admin, profile, targetId);
    if (!target) {
      return NextResponse.json({ success: true, skipped: 'unavailable' });
    }

    // Deduplicate to max 1 view log per viewer -> target every 6 hours
    const since6h = new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString();
    const { data: recent } = await admin
      .from('profile_views')
      .select('id')
      .eq('viewer_id', user.id)
      .eq('viewed_id', targetId)
      .gte('created_at', since6h)
      .limit(1)
      .maybeSingle();

    if (!recent?.id) {
      await admin.from('profile_views').insert({
        viewer_id: user.id,
        viewed_id: targetId,
      });
    }

    return NextResponse.json({ success: true, recorded: !recent?.id });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}

/**
 * GET /api/pillar1/profile-views
 * Returns people who viewed or waved at the current user (last 7 days).
 * Free Plan -> strictly blurred anonymized teasers (ZERO identity leak in JSON!).
 * Pro / Premium -> full unblurred visitor profiles ready to tap & message.
 */
export async function GET(request: Request) {
  try {
    const { admin, user, profile } = await loadMember(request, {
      requirePillar1: true,
      requireOnboarded: false,
    });

    const myAgeTier = getViewerAgeTier(profile);
    const unlocked = isServerProOrPremium(profile);
    const since7d = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

    const [viewsRes, wavesRes, blocked] = await Promise.all([
      admin
        .from('profile_views')
        .select('viewer_id, created_at')
        .eq('viewed_id', user.id)
        .gte('created_at', since7d)
        .order('created_at', { ascending: false })
        .limit(80)
        .then((r) => r.data || [], () => []),
      admin
        .from('profile_waves')
        .select('sender_id, created_at')
        .eq('recipient_id', user.id)
        .gte('created_at', since7d)
        .order('created_at', { ascending: false })
        .limit(80)
        .then((r) => r.data || [], () => []),
      loadBlockedIds(admin, user.id),
    ]);

    const activityMap = new Map<string, { id: string; kind: 'wave' | 'view'; at: string }>();
    for (const w of wavesRes as any[]) {
      if (!w.sender_id || w.sender_id === user.id || blocked.has(w.sender_id)) continue;
      if (!activityMap.has(w.sender_id)) {
        activityMap.set(w.sender_id, { id: w.sender_id, kind: 'wave', at: w.created_at });
      }
    }
    for (const v of viewsRes as any[]) {
      if (!v.viewer_id || v.viewer_id === user.id || blocked.has(v.viewer_id)) continue;
      if (!activityMap.has(v.viewer_id)) {
        activityMap.set(v.viewer_id, { id: v.viewer_id, kind: 'view', at: v.created_at });
      }
    }

    const visitorIds = Array.from(activityMap.keys()).slice(0, 30);
    if (visitorIds.length === 0) {
      return NextResponse.json({
        success: true,
        isLocked: !unlocked,
        totalCount: 0,
        visitors: [],
      });
    }

    const { data: profiles } = await admin
      .from('profiles')
      .select(
        'id, username, full_name, avatar_url, profile_photos, country_code, country_name, bio, vibe, age_tier, date_of_birth, is_online, is_face_verified, is_verified, is_bot, persona_kind, is_suspended, is_banned'
      )
      .in('id', visitorIds);

    // Strictly enforce 13-17 Teen Safe-Space Wall
    const safeVisitors = (profiles || []).filter((p: any) => {
      if (p.is_suspended || p.is_banned) return false;
      if (myAgeTier === 'teen') {
        return p.age_tier === 'teen' && !p.is_bot && !p.persona_kind;
      }
      return p.age_tier !== 'teen';
    });

    if (!unlocked) {
      // Free users receive strictly anonymized blurred teasers (no real names/IDs/avatars leaked)
      const teasers = safeVisitors.slice(0, 6).map((p: any, idx: number) => {
        const meta = activityMap.get(p.id);
        return {
          teaserId: `locked_${idx + 1}`,
          kind: meta?.kind || 'view',
          country_flag: flagForCountry(p.country_code) || '🌍',
          at: meta?.at || null,
          blurred: true,
        };
      });

      return NextResponse.json({
        success: true,
        isLocked: true,
        totalCount: safeVisitors.length,
        visitors: teasers,
      });
    }

    const fullVisitors = safeVisitors
      .map((p: any) => {
        const meta = activityMap.get(p.id);
        const photos = extractCandidatePhotos(p);
        return {
          id: p.id,
          username: p.username || 'member',
          full_name: p.full_name || p.username || 'HorPal Member',
          avatar_url: photos[0] || p.avatar_url || null,
          profile_photos: photos,
          country_code: p.country_code || null,
          country_name: p.country_name || null,
          country_flag: flagForCountry(p.country_code) || '🌍',
          bio: p.bio || '',
          vibe: p.vibe || null,
          is_online: Boolean(p.is_online),
          is_verified: Boolean(p.is_face_verified || p.is_verified),
          kind: meta?.kind || 'view',
          at: meta?.at || null,
          blurred: false,
        };
      })
      .sort((a, b) => new Date(b.at || 0).getTime() - new Date(a.at || 0).getTime());

    return NextResponse.json({
      success: true,
      isLocked: false,
      totalCount: fullVisitors.length,
      visitors: fullVisitors,
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
