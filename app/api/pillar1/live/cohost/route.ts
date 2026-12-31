import { NextResponse } from 'next/server';
import { RoomServiceClient } from 'livekit-server-sdk';
import { loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';

function getRoomService(): RoomServiceClient | null {
  const apiKey = process.env.LIVEKIT_API_KEY?.trim();
  const apiSecret = process.env.LIVEKIT_API_SECRET?.trim();
  const rawUrl = (process.env.NEXT_PUBLIC_LIVEKIT_URL || process.env.LIVEKIT_URL || '').trim();
  if (!apiKey || !apiSecret || !rawUrl) return null;
  const httpUrl = rawUrl.replace(/^wss:\/\//i, 'https://').replace(/^ws:\/\//i, 'http://');
  try {
    return new RoomServiceClient(httpUrl, apiKey, apiSecret);
  } catch {
    return null;
  }
}

/**
 * POST /api/pillar1/live/cohost
 * Manages Live Guest Mic & Split-Screen Video Co-Host requests + LiveKit permissions.
 */
export async function POST(request: Request) {
  try {
    const { admin, user, profile } = await loadMember(request);
    const body = await request.json().catch(() => ({}));
    const streamId = typeof body?.streamId === 'string' ? body.streamId.trim() : '';
    const action = String(body?.action || '').toUpperCase();

    if (!streamId || !action) {
      return NextResponse.json(
        { success: false, error: 'Missing streamId or action' },
        { status: 400 }
      );
    }

    const { data: stream, error: streamErr } = await admin
      .from('live_streams')
      .select('id, host_id, room_id, livekit_room_name, is_live, status')
      .eq('id', streamId)
      .maybeSingle();

    if (streamErr || !stream) {
      return NextResponse.json({ success: false, error: 'Live stream not found.' }, { status: 404 });
    }

    const roomName = stream.livekit_room_name || stream.room_id || `live_${stream.host_id}`;
    const isHost = stream.host_id === user.id;

    if (action === 'REQUEST') {
      const mode: 'audio' | 'video' = body?.mode === 'video' ? 'video' : 'audio';

      // Verify caller is not blocked or muted
      const { data: modRows } = await admin
        .from('live_stream_moderation')
        .select('action')
        .eq('stream_id', streamId)
        .eq('user_id', user.id);

      const hasBlock = (modRows || []).some((r: any) => r.action === 'block');
      if (hasBlock) {
        return NextResponse.json(
          {
            success: false,
            code: 'BLOCKED_FROM_LIVE',
            error: "You've been blocked by the host from this live.",
          },
          { status: 403 }
        );
      }
      const hasMute = (modRows || []).some((r: any) => r.action === 'mute');
      if (hasMute) {
        return NextResponse.json(
          {
            success: false,
            code: 'MUTED_IN_LIVE',
            error: 'You are muted by the host and cannot request the mic.',
          },
          { status: 403 }
        );
      }

      const firstPhoto =
        Array.isArray(profile?.profile_photos) && profile.profile_photos.length > 0
          ? String(profile.profile_photos[0])
          : null;
      const username =
        profile?.username || profile?.full_name || user.email?.split('@')[0] || 'Guest';
      const avatarUrl = profile?.avatar_url || firstPhoto || null;

      await admin
        .from('live_guest_requests')
        .delete()
        .eq('stream_id', streamId)
        .eq('user_id', user.id);

      const { data: reqRow, error: insErr } = await admin
        .from('live_guest_requests')
        .insert({
          stream_id: streamId,
          user_id: user.id,
          username,
          avatar_url: avatarUrl,
          request_type: mode,
          status: 'pending',
        })
        .select('*')
        .single();

      if (insErr) {
        return NextResponse.json(
          { success: false, error: insErr.message || 'Could not send guest request.' },
          { status: 500 }
        );
      }

      return NextResponse.json({ success: true, request: reqRow, mode });
    }

    if (action === 'CANCEL') {
      await admin
        .from('live_guest_requests')
        .delete()
        .eq('stream_id', streamId)
        .eq('user_id', user.id);

      return NextResponse.json({ success: true });
    }

    // Host-only actions below
    if (!isHost) {
      return NextResponse.json(
        { success: false, error: 'Only the host can manage guests.' },
        { status: 403 }
      );
    }

    const targetUserId = typeof body?.targetUserId === 'string' ? body.targetUserId.trim() : '';
    const targetUsername =
      typeof body?.targetUsername === 'string' ? body.targetUsername.trim().slice(0, 80) : null;
    const targetAvatar =
      typeof body?.targetAvatar === 'string' ? body.targetAvatar.trim() : null;
    const targetIdentity =
      typeof body?.targetIdentity === 'string' ? body.targetIdentity.trim() : '';
    const mode: 'audio' | 'video' = body?.mode === 'video' ? 'video' : 'audio';

    if (!targetUserId) {
      return NextResponse.json({ success: false, error: 'Missing targetUserId' }, { status: 400 });
    }

    if (action === 'APPROVE') {
      // Ensure target isn't blocked
      const { data: blockRow } = await admin
        .from('live_stream_moderation')
        .select('id')
        .eq('stream_id', streamId)
        .eq('user_id', targetUserId)
        .eq('action', 'block')
        .maybeSingle();

      if (blockRow) {
        return NextResponse.json(
          { success: false, error: 'Unblock this user first before inviting them live.' },
          { status: 409 }
        );
      }

      await admin
        .from('live_guest_requests')
        .delete()
        .eq('stream_id', streamId)
        .eq('user_id', targetUserId);

      await admin.from('live_guest_requests').insert({
        stream_id: streamId,
        user_id: targetUserId,
        username: targetUsername || 'Guest',
        avatar_url: targetAvatar,
        request_type: mode,
        status: 'accepted',
      });

      await admin
        .from('live_streams')
        .update({
          active_guest_id: targetUserId,
          active_guest_username: targetUsername || 'Guest',
          active_guest_avatar: targetAvatar,
        })
        .eq('id', streamId);

      // Upgrade LiveKit participant permission immediately (best-effort; viewer also refreshes token)
      let permissionUpgraded = false;
      try {
        const roomService = getRoomService();
        if (roomService && targetIdentity) {
          await roomService.updateParticipant(roomName, targetIdentity, undefined, {
            canPublish: true,
            canPublishData: true,
            canSubscribe: true,
          });
          permissionUpgraded = true;
        }
      } catch {
        // Non-fatal: viewer client will also refresh cohost JWT via /api/livekit/token
      }

      return NextResponse.json({
        success: true,
        action: 'APPROVE',
        targetUserId,
        mode,
        permissionUpgraded,
      });
    }

    if (action === 'DECLINE') {
      await admin
        .from('live_guest_requests')
        .update({ status: 'declined' })
        .eq('stream_id', streamId)
        .eq('user_id', targetUserId);

      return NextResponse.json({ success: true, action: 'DECLINE', targetUserId });
    }

    if (action === 'MUTE_GUEST') {
      try {
        const roomService = getRoomService();
        if (roomService && targetIdentity) {
          const info = await roomService.getParticipant(roomName, targetIdentity);
          const audioTracks = (info?.tracks || []).filter((t: any) => t.type === 0 || t.source === 2);
          for (const t of audioTracks) {
            if (t.sid) {
              await roomService.mutePublishedTrack(roomName, targetIdentity, t.sid, true);
            }
          }
        }
      } catch {
        // Best-effort; broadcast packet handles client mute state too
      }
      return NextResponse.json({ success: true, action: 'MUTE_GUEST', targetUserId });
    }

    if (action === 'REMOVE') {
      await admin
        .from('live_guest_requests')
        .update({ status: 'ended' })
        .eq('stream_id', streamId)
        .eq('user_id', targetUserId);

      await admin
        .from('live_streams')
        .update({
          active_guest_id: null,
          active_guest_username: null,
          active_guest_avatar: null,
        })
        .eq('id', streamId)
        .eq('active_guest_id', targetUserId);

      try {
        const roomService = getRoomService();
        if (roomService && targetIdentity) {
          await roomService.updateParticipant(roomName, targetIdentity, undefined, {
            canPublish: false,
            canPublishData: true,
            canSubscribe: true,
          });
        }
      } catch {
        // Best-effort
      }

      return NextResponse.json({ success: true, action: 'REMOVE', targetUserId });
    }

    return NextResponse.json({ success: false, error: 'Unsupported action.' }, { status: 400 });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
