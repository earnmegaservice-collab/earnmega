import { after, NextResponse } from 'next/server';
import { getAdminClient, getAuthedUser } from '@/lib/server/paywall';
import { deleteLiveKitRoomServer } from '@/lib/server/livekitToken';
import { broadcastMany } from '@/lib/server/persona/actions';
import { loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';

const HEARTBEAT_TIMEOUT_MS = 45 * 1000;

/**
 * GET /api/pillar1/live/active
 * Returns ONLY genuinely active live streams (heartbeat within last 45s) and automatically
 * reaps stale/ghost rows (`status = 'ended', is_live = false, ended_at = NOW()`), terminating
 * abandoned LiveKit rooms and broadcasting `stream_ended` to `live_arena_global`.
 */
export async function GET(req: Request) {
  try {
    const admin = getAdminClient();
    const authedUser = await getAuthedUser(req, admin).catch(() => null);

    let viewerId = authedUser?.id || '';
    let viewerTier: 'teen' | 'adult' = 'adult';

    if (viewerId) {
      const { data: viewerProfile } = await admin
        .from('profiles')
        .select('age_tier')
        .eq('id', viewerId)
        .maybeSingle();
      if (viewerProfile?.age_tier === 'teen') {
        viewerTier = 'teen';
      }
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const cutoffIso = new Date(nowMs - HEARTBEAT_TIMEOUT_MS).toISOString();

    // 1. Auto-reap any stale ghost rows (missing or expired heartbeat > 45s, or already marked ended_at)
    const { data: candidates } = await admin
      .from('live_streams')
      .select('id, host_id, room_id, livekit_room_name, status, is_live, ended_at, last_heartbeat_at, started_at, created_at')
      .or('status.eq.live,is_live.eq.true');

    const staleRows: any[] = [];
    for (const row of candidates || []) {
      const hbMs = row.last_heartbeat_at
        ? new Date(row.last_heartbeat_at).getTime()
        : row.started_at
        ? new Date(row.started_at).getTime()
        : row.created_at
        ? new Date(row.created_at).getTime()
        : 0;
      const isExpired = !Number.isFinite(hbMs) || hbMs <= nowMs - HEARTBEAT_TIMEOUT_MS;
      const alreadyHasEndedAt = Boolean(row.ended_at);
      if (isExpired || alreadyHasEndedAt) {
        staleRows.push(row);
      }
    }

    if (staleRows.length > 0) {
      const staleIds = staleRows.map((r) => r.id).filter(Boolean);
      const staleRooms = Array.from(
        new Set(
          staleRows
            .flatMap((r) => [r.room_id, r.livekit_room_name, r.host_id ? `live_${r.host_id}` : null])
            .filter(Boolean)
            .map(String)
        )
      );

      await admin
        .from('live_streams')
        .update({ status: 'ended', is_live: false, ended_at: nowIso })
        .in('id', staleIds);

      if (staleRooms.length > 0) {
        await admin
          .from('active_live_streams')
          .update({ is_live: false, ended_at: nowIso })
          .in('room_name', staleRooms);
      }

      after(async () => {
        const broadcasts = staleRows.map((r) => ({
          topic: 'live_arena_global',
          event: 'stream_ended',
          payload: {
            streamId: r.id,
            hostId: r.host_id,
            roomName: r.livekit_room_name || r.room_id || `live_${r.host_id}`,
            endedAt: nowIso,
            reaped: true,
          },
        }));
        await Promise.allSettled([
          broadcastMany(broadcasts),
          ...staleRooms.map((rn) => deleteLiveKitRoomServer(rn)),
        ]);
      });
    }

    // 2. Query strictly active live streams with recent heartbeat
    const { data: liveRows, error } = await admin
      .from('live_streams')
      .select('*')
      .eq('status', 'live')
      .eq('is_live', true)
      .is('ended_at', null)
      .gt('last_heartbeat_at', cutoffIso)
      .order('started_at', { ascending: false });

    if (error) {
      console.error('[live/active] query error:', error);
      return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }

    const validRows = liveRows || [];
    const hostIds = Array.from(new Set(validRows.map((s: any) => s.host_id).filter(Boolean)));
    const hostProfileMap: Record<
      string,
      { avatar?: string | null; age_tier?: string | null; is_bot?: boolean; persona_kind?: string | null }
    > = {};

    if (hostIds.length > 0) {
      const { data: profs } = await admin
        .from('profiles')
        .select('id, avatar_url, profile_photos, age_tier, is_bot, persona_kind')
        .in('id', hostIds);
      for (const p of profs || []) {
        const firstPhoto =
          Array.isArray(p.profile_photos) && p.profile_photos.length > 0
            ? String(p.profile_photos[0])
            : null;
        const cleanAvatar = p.avatar_url || firstPhoto || null;
        hostProfileMap[p.id] = {
          avatar:
            cleanAvatar && !/dicebear|bottts|robot/i.test(cleanAvatar) ? cleanAvatar : null,
          age_tier: p.age_tier || null,
          is_bot: Boolean(p.is_bot),
          persona_kind: p.persona_kind || null,
        };
      }
    }

    // 3. Enforce 13-17 Teen Safe-Space Wall
    const safeStreams = validRows
      .filter((s: any) => {
        if (viewerId && s.host_id === viewerId) return true;
        const hp = hostProfileMap[s.host_id];
        const hostTier = hp?.age_tier || s.host_age_tier || 'adult';
        if (viewerTier === 'teen') {
          return hostTier === 'teen' && !hp?.is_bot && !hp?.persona_kind;
        }
        return hostTier !== 'teen';
      })
      .map((s: any) => {
        const rawAvatar = s.host_avatar || hostProfileMap[s.host_id]?.avatar || null;
        const cleanAvatar =
          rawAvatar && !/dicebear|bottts|robot/i.test(String(rawAvatar))
            ? String(rawAvatar)
            : null;
        return {
          ...s,
          host_username: s.host_username || 'Creator',
          host_avatar: cleanAvatar,
          title: s.title || `${s.host_username || 'Creator'}'s VIP Live`,
          category: s.category || 'Just Chatting',
        };
      });

    return NextResponse.json(
      {
        success: true,
        streams: safeStreams,
        reapedCount: staleRows.length,
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load active streams' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/pillar1/live/active
 * Lightweight 15-second host heartbeat updating `public.live_streams.last_heartbeat_at`
 * AND `public.active_live_streams.last_heartbeat_at`.
 */
export async function POST(req: Request) {
  try {
    const { admin, user } = await loadMember(req, { requirePillar1: false, requireOnboarded: false });
    const body = await req.json().catch(() => ({}));
    const streamId = typeof body.streamId === 'string' ? body.streamId.trim() : '';
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(streamId);
    const roomName = typeof body.roomName === 'string' ? body.roomName.trim() : typeof body.room_name === 'string' ? body.room_name.trim() : `live_${user.id}`;
    const viewerCount = typeof body.viewerCount === 'number' ? Math.max(1, Math.floor(body.viewerCount)) : typeof body.viewer_count === 'number' ? Math.max(1, Math.floor(body.viewer_count)) : undefined;
    const coinsEarned = typeof body.coinsEarned === 'number' ? Math.max(0, Math.floor(body.coinsEarned)) : typeof body.coins_earned === 'number' ? Math.max(0, Math.floor(body.coins_earned)) : undefined;

    const nowIso = new Date().toISOString();

    // Check if Admin terminated this stream on either table
    const [{ data: radarRow }, { data: mainRow }] = await Promise.all([
      admin
        .from('active_live_streams')
        .select('is_live, admin_terminated, admin_warning_message')
        .eq('room_name', roomName)
        .maybeSingle(),
      isUuid
        ? admin
            .from('live_streams')
            .select('id, status, is_live, admin_terminated, admin_warning_message')
            .eq('id', streamId)
            .eq('host_id', user.id)
            .maybeSingle()
        : admin
            .from('live_streams')
            .select('id, status, is_live, admin_terminated, admin_warning_message')
            .eq('host_id', user.id)
            .order('started_at', { ascending: false })
            .limit(1)
            .maybeSingle(),
    ]);

    const terminated = Boolean(
      radarRow?.admin_terminated ||
        radarRow?.is_live === false ||
        mainRow?.admin_terminated ||
        mainRow?.status === 'ended' ||
        mainRow?.is_live === false
    );

    if (terminated) {
      return NextResponse.json({
        success: true,
        terminated: true,
        warningMessage: radarRow?.admin_warning_message || mainRow?.admin_warning_message || null,
      });
    }

    const lsPatch: Record<string, any> = { last_heartbeat_at: nowIso };
    if (viewerCount !== undefined) lsPatch.viewer_count = viewerCount;
    if (coinsEarned !== undefined) lsPatch.total_coins_earned = coinsEarned;

    const radarPatch: Record<string, any> = { last_heartbeat_at: nowIso, is_live: true };
    if (viewerCount !== undefined) radarPatch.viewer_count = viewerCount;
    if (coinsEarned !== undefined) radarPatch.coins_earned = coinsEarned;

    await Promise.allSettled([
      isUuid
        ? admin.from('live_streams').update(lsPatch).eq('id', streamId).eq('host_id', user.id)
        : admin
            .from('live_streams')
            .update(lsPatch)
            .eq('host_id', user.id)
            .eq('is_live', true),
      admin.from('active_live_streams').update(radarPatch).eq('room_name', roomName),
    ]);

    return NextResponse.json({
      success: true,
      terminated: false,
      warningMessage: radarRow?.admin_warning_message || mainRow?.admin_warning_message || null,
      heartbeatAt: nowIso,
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
