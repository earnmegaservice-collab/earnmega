import { NextResponse } from 'next/server';
import { getAdminClient, getAuthedUser } from '@/lib/server/paywall';
import { deleteLiveKitRoomServer } from '@/lib/server/livekitToken';
import { broadcastMany } from '@/lib/server/persona/actions';

export const dynamic = 'force-dynamic';

/**
 * POST /api/pillar1/live/end
 * Atomically terminates a live broadcast:
 * 1) Marks public.live_streams, public.active_live_streams, and public.live_host_sessions ended
 * 2) Terminates the LiveKit room server-side via RoomServiceClient.deleteRoom
 * 3) Broadcasts `stream_ended` onto `live_arena_global` and `HOST_ENDED_LIVE` onto the room channel
 *    so every viewer removes the card and transitions to Stream Ended in <500ms.
 *
 * Supports both authenticated JSON fetch AND navigator.sendBeacon (text/plain or application/json).
 */
export async function POST(req: Request) {
  try {
    const admin = getAdminClient();
    const authedUser = await getAuthedUser(req, admin).catch(() => null);

    let body: Record<string, any> = {};
    const contentType = req.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      body = await req.json().catch(() => ({}));
    } else {
      const rawText = await req.text().catch(() => '');
      if (rawText) {
        try {
          body = JSON.parse(rawText);
        } catch {
          body = {};
        }
      }
    }

    const rawStreamId = typeof body.streamId === 'string' ? body.streamId.trim() : typeof body.stream_id === 'string' ? body.stream_id.trim() : '';
    const isUuidStreamId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawStreamId);
    const bodyHostId = typeof body.hostId === 'string' ? body.hostId.trim() : typeof body.host_id === 'string' ? body.host_id.trim() : '';
    const rawRoomName = typeof body.roomName === 'string' ? body.roomName.trim() : typeof body.room_name === 'string' ? body.room_name.trim() : '';
    const durationSeconds = Number.isFinite(Number(body.durationSeconds)) ? Math.max(0, Math.floor(Number(body.durationSeconds))) : undefined;
    const peakViewers = Number.isFinite(Number(body.peakViewers)) ? Math.max(1, Math.floor(Number(body.peakViewers))) : undefined;

    const effectiveHostId = authedUser?.id || bodyHostId;
    if (!effectiveHostId && !isUuidStreamId && !rawRoomName) {
      return NextResponse.json({ success: false, error: 'Missing stream identifier' }, { status: 400 });
    }

    // Locate matching live stream row(s) to verify ownership (required for sendBeacon without auth header)
    let matchedRows: any[] = [];
    if (isUuidStreamId) {
      const { data } = await admin
        .from('live_streams')
        .select('id, host_id, room_id, livekit_room_name, started_at, duration_seconds, peak_viewers')
        .eq('id', rawStreamId);
      if (Array.isArray(data)) matchedRows = data;
    }

    if (matchedRows.length === 0 && rawRoomName) {
      const { data } = await admin
        .from('live_streams')
        .select('id, host_id, room_id, livekit_room_name, started_at, duration_seconds, peak_viewers')
        .or(`room_id.eq.${rawRoomName},livekit_room_name.eq.${rawRoomName}`)
        .or('status.eq.live,is_live.eq.true');
      if (Array.isArray(data)) matchedRows = data;
    }

    if (matchedRows.length === 0 && effectiveHostId) {
      const { data } = await admin
        .from('live_streams')
        .select('id, host_id, room_id, livekit_room_name, started_at, duration_seconds, peak_viewers')
        .eq('host_id', effectiveHostId)
        .or('status.eq.live,is_live.eq.true');
      if (Array.isArray(data)) matchedRows = data;
    }

    // Authorization check: if authed, must be host (or admin); if unauthed sendBeacon, require matching hostId + streamId/roomName
    if (authedUser?.id) {
      const isAnyForeign = matchedRows.some((r) => r.host_id && r.host_id !== authedUser.id);
      if (isAnyForeign) {
        const { data: prof } = await admin
          .from('profiles')
          .select('role, is_admin, email')
          .eq('id', authedUser.id)
          .maybeSingle();
        const role = String(prof?.role || '').toLowerCase();
        const email = String(authedUser.email || prof?.email || '').toLowerCase();
        const isAdmin =
          role === 'admin' ||
          role === 'superadmin' ||
          prof?.is_admin === true ||
          email === 'horpalservice@gmail.com' ||
          email === 'earnmegaservice@gmail.com';
        if (!isAdmin) {
          return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
        }
      }
    } else {
      // Unauthenticated navigator.sendBeacon MUST provide matching hostId alongside streamId or roomName
      if (!bodyHostId || (!isUuidStreamId && !rawRoomName)) {
        return NextResponse.json({ success: false, error: 'Unauthorized beacon' }, { status: 401 });
      }
      matchedRows = matchedRows.filter((r) => String(r.host_id) === bodyHostId);
      if (matchedRows.length === 0) {
        return NextResponse.json({ success: true, alreadyEnded: true });
      }
    }

    const nowIso = new Date().toISOString();
    const resolvedHostId = effectiveHostId || matchedRows[0]?.host_id || '';
    const roomNamesToClose = new Set<string>();
    const streamIdsToEnd = new Set<string>();

    if (rawRoomName) roomNamesToClose.add(rawRoomName);
    if (resolvedHostId) roomNamesToClose.add(`live_${resolvedHostId}`);
    if (isUuidStreamId) streamIdsToEnd.add(rawStreamId);

    for (const r of matchedRows) {
      if (r.id) streamIdsToEnd.add(String(r.id));
      if (r.room_id) roomNamesToClose.add(String(r.room_id));
      if (r.livekit_room_name) roomNamesToClose.add(String(r.livekit_room_name));
    }

    const updatePayload: Record<string, any> = {
      status: 'ended',
      is_live: false,
      ended_at: nowIso,
    };
    if (durationSeconds !== undefined) updatePayload.duration_seconds = durationSeconds;
    if (peakViewers !== undefined) updatePayload.peak_viewers = peakViewers;

    const dbTasks: PromiseLike<any>[] = [];
    if (streamIdsToEnd.size > 0) {
      dbTasks.push(
        admin.from('live_streams').update(updatePayload).in('id', Array.from(streamIdsToEnd))
      );
    }
    if (resolvedHostId) {
      dbTasks.push(
        admin
          .from('live_streams')
          .update(updatePayload)
          .eq('host_id', resolvedHostId)
          .or('status.eq.live,is_live.eq.true')
      );
      dbTasks.push(
        admin
          .from('active_live_streams')
          .update({ is_live: false, ended_at: nowIso })
          .eq('host_user_id', resolvedHostId)
          .eq('is_live', true)
      );
      dbTasks.push(
        admin
          .from('live_host_sessions')
          .update({ ended_at: nowIso })
          .eq('host_id', resolvedHostId)
          .is('ended_at', null)
      );
    }
    for (const rn of roomNamesToClose) {
      dbTasks.push(
        admin
          .from('active_live_streams')
          .update({ is_live: false, ended_at: nowIso })
          .eq('room_name', rn)
      );
      dbTasks.push(
        admin
          .from('live_host_sessions')
          .update({ ended_at: nowIso })
          .eq('room_name', rn)
          .is('ended_at', null)
      );
    }

    // Build instant broadcast payloads for Live Arena grid + active stream viewers
    const primaryStreamId = Array.from(streamIdsToEnd)[0] || rawStreamId || null;
    const primaryRoomName = Array.from(roomNamesToClose)[0] || `live_${resolvedHostId}`;

    const broadcasts: Array<{ topic: string; event: string; payload: Record<string, any> }> = [
      {
        topic: 'live_arena_global',
        event: 'stream_ended',
        payload: {
          streamId: primaryStreamId,
          streamIds: Array.from(streamIdsToEnd),
          hostId: resolvedHostId,
          roomName: primaryRoomName,
          endedAt: nowIso,
        },
      },
    ];

    for (const sid of streamIdsToEnd) {
      broadcasts.push({
        topic: `live_arena_${sid}`,
        event: 'HOST_ENDED_LIVE',
        payload: {
          type: 'HOST_ENDED_LIVE',
          streamId: sid,
          hostId: resolvedHostId,
          durationSeconds: durationSeconds ?? 0,
          peakViewers: peakViewers ?? 1,
          endedAt: nowIso,
        },
      });
    }
    for (const rn of roomNamesToClose) {
      broadcasts.push({
        topic: `live_arena_${rn}`,
        event: 'HOST_ENDED_LIVE',
        payload: {
          type: 'HOST_ENDED_LIVE',
          streamId: primaryStreamId,
          hostId: resolvedHostId,
          durationSeconds: durationSeconds ?? 0,
          peakViewers: peakViewers ?? 1,
          endedAt: nowIso,
        },
      });
    }

    // Execute DB update, LiveKit room deletion, and Realtime broadcasts in parallel for <500ms removal!
    await Promise.allSettled([
      ...dbTasks,
      broadcastMany(broadcasts),
      ...Array.from(roomNamesToClose).map((rn) => deleteLiveKitRoomServer(rn)),
    ]);

    return NextResponse.json({
      success: true,
      ended: true,
      streamId: primaryStreamId,
      hostId: resolvedHostId,
      roomName: primaryRoomName,
    });
  } catch (err: any) {
    console.error('[live/end] error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to end live stream' },
      { status: 500 }
    );
  }
}
