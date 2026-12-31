import { NextResponse } from 'next/server';
import { RoomServiceClient } from 'livekit-server-sdk';
import { loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';

const ALLOWED_SLOW_MODES = new Set([0, 5, 15, 30]);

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
 * GET /api/pillar1/live/moderation?streamId=...
 * Returns stream control state + caller's mute/block status.
 * If caller is the host, also returns full mutedUsers and blockedUsers lists.
 */
export async function GET(request: Request) {
  try {
    const { admin, user } = await loadMember(request);
    const { searchParams } = new URL(request.url);
    const streamId = searchParams.get('streamId')?.trim() || '';

    if (!streamId) {
      return NextResponse.json({ success: false, error: 'Missing streamId' }, { status: 400 });
    }

    const { data: stream, error: streamErr } = await admin
      .from('live_streams')
      .select(
        'id, host_id, is_chat_locked, pinned_message, pinned_comment, slow_mode_seconds, goal_title, gift_goal_title, goal_target, gift_goal_target, gift_goal_current'
      )
      .eq('id', streamId)
      .maybeSingle();

    if (streamErr || !stream) {
      return NextResponse.json({ success: false, error: 'Live stream not found.' }, { status: 404 });
    }

    const isHost = stream.host_id === user.id;

    const { data: myRows } = await admin
      .from('live_stream_moderation')
      .select('action')
      .eq('stream_id', streamId)
      .eq('user_id', user.id);

    const isMuted = (myRows || []).some((r: any) => r.action === 'mute');
    const isBlocked = (myRows || []).some((r: any) => r.action === 'block');

    let mutedUsers: any[] = [];
    let blockedUsers: any[] = [];

    if (isHost) {
      const { data: allRows } = await admin
        .from('live_stream_moderation')
        .select('id, user_id, action, username, avatar_url, created_at')
        .eq('stream_id', streamId)
        .order('created_at', { ascending: false });

      for (const row of allRows || []) {
        const item = {
          id: row.id,
          userId: row.user_id,
          username: row.username || 'Viewer',
          avatarUrl: row.avatar_url || null,
          createdAt: row.created_at,
        };
        if (row.action === 'mute') mutedUsers.push(item);
        else if (row.action === 'block') blockedUsers.push(item);
      }
    }

    return NextResponse.json({
      success: true,
      streamId: stream.id,
      isHost,
      isChatLocked: Boolean(stream.is_chat_locked),
      pinnedMessage: stream.pinned_message || stream.pinned_comment || null,
      slowModeSeconds: Number(stream.slow_mode_seconds || 0),
      goalTitle: stream.goal_title || stream.gift_goal_title || 'Live Gift Goal',
      goalTarget: Number(stream.goal_target || stream.gift_goal_target || 500),
      goalCurrent: Number(stream.gift_goal_current || 0),
      isMuted: isHost ? false : isMuted,
      isBlocked: isHost ? false : isBlocked,
      mutedUsers,
      blockedUsers,
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}

/**
 * POST /api/pillar1/live/moderation
 * Host-only live moderation & studio controls:
 * - MUTE / UNMUTE
 * - BLOCK / UNBLOCK (scoped strictly to this stream_id)
 * - LOCK_CHAT (viewers only — updates is_chat_locked, NEVER is_locked)
 * - PIN_MESSAGE
 * - SLOW_MODE (0 | 5 | 15 | 30 seconds)
 * - UPDATE_GOAL (title + target coins)
 */
export async function POST(request: Request) {
  try {
    const { admin, user } = await loadMember(request);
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
      .select('id, host_id, room_id, livekit_room_name')
      .eq('id', streamId)
      .maybeSingle();

    if (streamErr || !stream) {
      return NextResponse.json({ success: false, error: 'Live stream not found.' }, { status: 404 });
    }
    if (stream.host_id !== user.id) {
      return NextResponse.json(
        { success: false, error: 'Only the host can moderate this live stream.' },
        { status: 403 }
      );
    }

    if (action === 'MUTE' || action === 'UNMUTE' || action === 'BLOCK' || action === 'UNBLOCK') {
      const targetUserId = typeof body?.targetUserId === 'string' ? body.targetUserId.trim() : '';
      const targetUsername =
        typeof body?.targetUsername === 'string' ? body.targetUsername.trim().slice(0, 80) : null;
      const targetAvatar =
        typeof body?.targetAvatar === 'string' ? body.targetAvatar.trim() : null;
      const targetIdentity =
        typeof body?.targetIdentity === 'string' ? body.targetIdentity.trim() : null;

      if (!targetUserId || targetUserId === user.id) {
        return NextResponse.json(
          { success: false, error: 'Invalid target viewer.' },
          { status: 400 }
        );
      }

      const modAction: 'mute' | 'block' =
        action === 'MUTE' || action === 'UNMUTE' ? 'mute' : 'block';
      const isAdding = action === 'MUTE' || action === 'BLOCK';

      if (isAdding) {
        const { error: upsertErr } = await admin
          .from('live_stream_moderation')
          .upsert(
            {
              stream_id: streamId,
              user_id: targetUserId,
              action: modAction,
              username: targetUsername,
              avatar_url: targetAvatar,
              created_by: user.id,
            },
            { onConflict: 'stream_id,user_id,action' }
          );

        if (upsertErr) {
          return NextResponse.json(
            { success: false, error: upsertErr.message || 'Could not update moderation state.' },
            { status: 500 }
          );
        }

        // If blocking a viewer who may be publishing as a guest, revoke publish rights best-effort
        if (modAction === 'block') {
          try {
            const roomName = stream.livekit_room_name || stream.room_id || `live_${stream.host_id}`;
            const roomService = getRoomService();
            if (roomService && targetIdentity) {
              await roomService.updateParticipant(roomName, targetIdentity, undefined, {
                canPublish: false,
                canPublishData: true,
                canSubscribe: true,
              });
            }
          } catch {
            // Non-fatal if participant already disconnected or identity differs
          }

          await admin
            .from('live_streams')
            .update({
              active_guest_id: null,
              active_guest_username: null,
              active_guest_avatar: null,
            })
            .eq('id', streamId)
            .eq('active_guest_id', targetUserId);
        }
      } else {
        const { error: delErr } = await admin
          .from('live_stream_moderation')
          .delete()
          .eq('stream_id', streamId)
          .eq('user_id', targetUserId)
          .eq('action', modAction);

        if (delErr) {
          return NextResponse.json(
            { success: false, error: delErr.message || 'Could not remove moderation state.' },
            { status: 500 }
          );
        }
      }

      return NextResponse.json({
        success: true,
        action,
        targetUserId,
        targetUsername,
        modAction,
        active: isAdding,
      });
    }

    if (action === 'LOCK_CHAT') {
      const locked = Boolean(body?.locked);
      const { error } = await admin
        .from('live_streams')
        .update({ is_chat_locked: locked })
        .eq('id', streamId);

      if (error) {
        return NextResponse.json({ success: false, error: error.message }, { status: 500 });
      }
      return NextResponse.json({ success: true, isChatLocked: locked });
    }

    if (action === 'PIN_MESSAGE') {
      const raw = typeof body?.message === 'string' ? body.message.trim().slice(0, 220) : '';
      const nextVal = raw.length > 0 ? raw : null;
      const { error } = await admin
        .from('live_streams')
        .update({ pinned_message: nextVal, pinned_comment: nextVal })
        .eq('id', streamId);

      if (error) {
        return NextResponse.json({ success: false, error: error.message }, { status: 500 });
      }
      return NextResponse.json({ success: true, pinnedMessage: nextVal });
    }

    if (action === 'SLOW_MODE') {
      const seconds = Number(body?.seconds ?? 0);
      if (!ALLOWED_SLOW_MODES.has(seconds)) {
        return NextResponse.json(
          { success: false, error: 'Slow mode must be 0, 5, 15, or 30 seconds.' },
          { status: 400 }
        );
      }
      const { error } = await admin
        .from('live_streams')
        .update({ slow_mode_seconds: seconds })
        .eq('id', streamId);

      if (error) {
        return NextResponse.json({ success: false, error: error.message }, { status: 500 });
      }
      return NextResponse.json({ success: true, slowModeSeconds: seconds });
    }

    if (action === 'UPDATE_GOAL') {
      const title =
        typeof body?.title === 'string' && body.title.trim()
          ? body.title.trim().slice(0, 80)
          : 'Live Gift Goal';
      const targetNum = Math.round(Number(body?.target ?? 500));
      if (!Number.isFinite(targetNum) || targetNum < 10 || targetNum > 10_000_000) {
        return NextResponse.json(
          { success: false, error: 'Goal target must be between 10 and 10,000,000 coins.' },
          { status: 400 }
        );
      }
      const { error } = await admin
        .from('live_streams')
        .update({
          goal_title: title,
          gift_goal_title: title,
          goal_target: targetNum,
          gift_goal_target: targetNum,
        })
        .eq('id', streamId);

      if (error) {
        return NextResponse.json({ success: false, error: error.message }, { status: 500 });
      }
      return NextResponse.json({ success: true, goalTitle: title, goalTarget: targetNum });
    }

    return NextResponse.json({ success: false, error: 'Unsupported action.' }, { status: 400 });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
