import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getAdminClient, getAuthedUser } from '@/lib/server/paywall';
import { sendPush } from '@/lib/push/sendPush';
import { mintLiveKitTokenPayload } from '@/lib/server/livekitToken';
import {
  broadcastMany,
  chatRoomChannelName,
  dmLiveChannelName,
  groupLiveChannelName,
} from '@/lib/server/persona/actions';

export const dynamic = 'force-dynamic';

const RespondSchema = z.object({
  callId: z.string().uuid(),
  action: z.enum(['answer', 'accept', 'decline', 'end', 'miss', 'cancel', 'quick_reply']),
  quickReplyText: z.string().max(240).optional(),
  durationSeconds: z.number().int().min(0).max(86400).optional(),
});

function formatCallDuration(secs: number): string {
  const safe = Math.max(0, Math.floor(secs || 0));
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return `${mins.toString().padStart(2, '0')}:${rem.toString().padStart(2, '0')}`;
}

export async function POST(req: Request) {
  try {
    const parsed = RespondSchema.parse(await req.json());
    const admin = getAdminClient();
    const authedUser = await getAuthedUser(req, admin).catch(() => null);

    const { data: sessionRow, error } = await admin
      .from('call_sessions')
      .select('*')
      .eq('id', parsed.callId)
      .maybeSingle();

    if (error || !sessionRow) {
      return NextResponse.json({ success: false, error: 'Call session not found.' }, { status: 404 });
    }

    const callerId = String(sessionRow.caller_id);
    const calleeId = String(sessionRow.callee_id || sessionRow.receiver_id || '');
    const isGroup = Boolean(sessionRow.is_group);
    const groupId = sessionRow.group_id ? String(sessionRow.group_id) : null;
    const roomName = String(sessionRow.room_name || sessionRow.room_id || `call_${parsed.callId}`);
    const participantIds: string[] = Array.isArray(sessionRow.participant_ids)
      ? sessionRow.participant_ids.map(String)
      : [];

    // Service Worker decline notifications may fire without Authorization header when app is closed.
    // Restrict unauthenticated calls strictly to 'decline' on an actively ringing session.
    if (!authedUser?.id) {
      if (parsed.action !== 'decline' || sessionRow.status !== 'ringing') {
        return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
      }
    } else if (
      authedUser.id !== callerId &&
      authedUser.id !== calleeId &&
      !participantIds.includes(authedUser.id) &&
      !isGroup
    ) {
      return NextResponse.json({ success: false, error: 'Not a participant in this call.' }, { status: 403 });
    }

    const prevStatus = String(sessionRow.status || '');
    const wasTerminal = ['missed', 'declined', 'ended'].includes(prevStatus);
    const nowIso = new Date().toISOString();
    const isVideo = sessionRow.call_type === 'video';
    const labelType = isVideo ? 'video' : 'voice';

    let nextStatus = prevStatus;
    const patch: Record<string, any> = { updated_at: nowIso };

    if (parsed.action === 'answer' || parsed.action === 'accept') {
      nextStatus = 'accepted';
      patch.status = 'accepted';
      patch.answered_at = sessionRow.answered_at || nowIso;
    } else if (parsed.action === 'decline' || parsed.action === 'quick_reply') {
      nextStatus = 'declined';
      patch.status = 'declined';
      patch.ended_at = nowIso;
    } else if (parsed.action === 'miss' || parsed.action === 'cancel') {
      if (prevStatus === 'ringing') {
        nextStatus = 'missed';
        patch.status = 'missed';
        patch.ended_at = nowIso;
      } else {
        nextStatus = 'ended';
        patch.status = 'ended';
        patch.ended_at = nowIso;
      }
    } else if (parsed.action === 'end') {
      nextStatus = 'ended';
      patch.status = 'ended';
      patch.ended_at = nowIso;
    }

    await admin.from('call_sessions').update(patch).eq('id', parsed.callId);

    // Mint LiveKit token directly inside accept response to eliminate an extra HTTP round-trip!
    let tokenPayload: { token: string; wsUrl: string } | null = null;
    if ((parsed.action === 'answer' || parsed.action === 'accept') && authedUser?.id) {
      const { data: responderProf } = await admin
        .from('profiles')
        .select('username, full_name, avatar_url')
        .eq('id', authedUser.id)
        .maybeSingle();

      const minted = await mintLiveKitTokenPayload({
        room: roomName,
        username: responderProf?.username || responderProf?.full_name || 'Member',
        userId: authedUser.id,
        avatar: responderProf?.avatar_url || '',
        canPublishOverride: true,
      });
      if (minted) {
        tokenPayload = { token: minted.token, wsUrl: minted.wsUrl };
      }
    }

    // Immediate REST Broadcast to all call participants
    const signalTargets = new Set<string>([callerId]);
    if (calleeId) signalTargets.add(calleeId);
    participantIds.forEach((id) => {
      if (id) signalTargets.add(id);
    });
    if (authedUser?.id) signalTargets.delete(authedUser.id);

    const signalEvent =
      nextStatus === 'accepted'
        ? 'call_accepted'
        : nextStatus === 'declined'
        ? 'call_declined'
        : nextStatus === 'missed'
        ? 'call_missed'
        : 'call_ended';

    const broadcastList: Array<{ topic: string; event: string; payload: Record<string, any> }> = [];
    signalTargets.forEach((uid) => {
      broadcastList.push({
        topic: `user_calls:${uid}`,
        event: signalEvent,
        payload: {
          callId: parsed.callId,
          roomId: roomName,
          roomName,
          responderId: authedUser?.id || null,
          isGroup,
          status: nextStatus,
        },
      });
    });

    // Authoritative idempotent call-log / missed-call bubble (inserted ONCE when transitioning from non-terminal!)
    let callLogMessage: any = null;
    if (!wasTerminal && !isGroup && callerId && calleeId) {
      let msgContent = '';
      let msgType = '';
      let durationSec = 0;
      const meta: Record<string, any> = { callId: parsed.callId, callType: labelType };

      if (nextStatus === 'missed') {
        msgContent = isVideo ? '📹 Missed video call' : '📞 Missed voice call';
        msgType = 'missed_call';
      } else if (nextStatus === 'declined') {
        msgContent = isVideo ? '📹 Video call declined' : '📞 Voice call declined';
        msgType = 'missed_call';
        meta.declined = true;
      } else if (nextStatus === 'ended' && prevStatus === 'accepted') {
        durationSec = Math.max(0, parsed.durationSeconds || 0);
        if (!durationSec && sessionRow.answered_at) {
          durationSec = Math.max(
            0,
            Math.floor((Date.now() - new Date(sessionRow.answered_at).getTime()) / 1000)
          );
        }
        const durationText = formatCallDuration(durationSec);
        msgContent = isVideo ? `📹 Video call • ${durationText}` : `📞 Voice call • ${durationText}`;
        msgType = 'completed_call';
        meta.durationText = durationText;
        meta.durationSeconds = durationSec;
      }

      if (msgContent && msgType) {
        const logMsgId = crypto.randomUUID();
        const { data: insertedLog } = await admin
          .from('messages')
          .insert({
            id: logMsgId,
            sender_id: callerId,
            receiver_id: calleeId,
            content: msgContent,
            message_type: msgType,
            call_duration: durationSec,
            metadata: meta,
            status: 'sent',
            is_read: false,
            created_at: nowIso,
          })
          .select('*')
          .single();

        callLogMessage = insertedLog || {
          id: logMsgId,
          sender_id: callerId,
          receiver_id: calleeId,
          content: msgContent,
          message_type: msgType,
          call_duration: durationSec,
          metadata: meta,
          status: 'sent',
          created_at: nowIso,
        };

        const msgBroadcastPayload = {
          id: callLogMessage.id,
          messageId: callLogMessage.id,
          senderId: callerId,
          sender_id: callerId,
          receiverId: calleeId,
          receiver_id: calleeId,
          content: msgContent,
          text: msgContent,
          messageType: msgType,
          message_type: msgType,
          call_duration: durationSec,
          metadata: meta,
          status: 'sent',
          created_at: callLogMessage.created_at || nowIso,
        };

        broadcastList.push(
          { topic: dmLiveChannelName(callerId, calleeId), event: 'new_message', payload: msgBroadcastPayload },
          { topic: chatRoomChannelName(callerId, calleeId), event: 'new_message', payload: msgBroadcastPayload },
          { topic: `user_inbox_${callerId}`, event: 'new_message', payload: msgBroadcastPayload },
          { topic: `user_inbox_${calleeId}`, event: 'new_message', payload: msgBroadcastPayload }
        );
      }
    } else if (!wasTerminal && isGroup && groupId && nextStatus === 'ended' && prevStatus === 'accepted') {
      const durationSec = Math.max(0, parsed.durationSeconds || 0);
      const durationText = formatCallDuration(durationSec);
      const msgContent = isVideo ? `📹 Group video call ended • ${durationText}` : `📞 Group voice call ended • ${durationText}`;
      const logMsgId = crypto.randomUUID();
      const { data: insertedLog } = await admin
        .from('messages')
        .insert({
          id: logMsgId,
          sender_id: callerId,
          room_id: groupId,
          content: msgContent,
          message_type: 'completed_call',
          call_duration: durationSec,
          metadata: { callId: parsed.callId, callType: labelType, durationText, isGroup: true },
          status: 'sent',
          created_at: nowIso,
        })
        .select('*')
        .single();
      callLogMessage = insertedLog;
      if (insertedLog) {
        broadcastList.push({
          topic: groupLiveChannelName(groupId),
          event: 'new_message',
          payload: {
            id: insertedLog.id,
            messageId: insertedLog.id,
            senderId: callerId,
            sender_id: callerId,
            roomId: groupId,
            room_id: groupId,
            content: msgContent,
            messageType: 'completed_call',
            message_type: 'completed_call',
            metadata: insertedLog.metadata,
            created_at: insertedLog.created_at || nowIso,
          },
        });
      }
    }

    if (broadcastList.length > 0) {
      await broadcastMany(broadcastList).catch(() => {});
    }

    // Send call_ended push to dismiss ringing notification cleanly (non-fatal)
    if (calleeId && !isGroup && (nextStatus === 'missed' || nextStatus === 'declined' || nextStatus === 'ended' || nextStatus === 'accepted')) {
      try {
        const { data: callerProf } = await admin
          .from('profiles')
          .select('username, full_name, avatar_url')
          .eq('id', callerId)
          .maybeSingle();

        const callerName = callerProf?.username || callerProf?.full_name || sessionRow.caller_name || 'Someone';
        const callerAvatar = callerProf?.avatar_url || sessionRow.caller_avatar || '/icon-192x192.png';

        await sendPush({
          recipientId: calleeId,
          actorId: callerId,
          type: 'call_ended',
          title: `Missed ${labelType} call from ${callerName}`,
          body: `Tap to call ${callerName} back on HorPal.`,
          icon: callerAvatar,
          tag: `horpal-call-${parsed.callId}`,
          actionUrl: `/?tab=chats&chatWith=${encodeURIComponent(callerId)}`,
          skipInbox: nextStatus !== 'missed',
          inboxType: 'call_missed',
          metadata: {
            callId: parsed.callId,
            callType: labelType,
            callerId,
            callerName,
          },
          data: {
            type: 'call_ended',
            callId: parsed.callId,
            reason: nextStatus,
            callerName,
            callerAvatar,
          },
        });
      } catch (pushErr) {
        console.warn('[calls/respond] call_ended push warning (non-fatal):', pushErr);
      }
    }

    // Quick-reply chip ("Can't talk now, message me")
    if (parsed.action === 'quick_reply' && calleeId && callerId) {
      const replyText = (parsed.quickReplyText || "Can't talk right now, message me 💬").trim();
      const qrId = crypto.randomUUID();
      await admin.from('messages').insert({
        id: qrId,
        sender_id: calleeId,
        receiver_id: callerId,
        content: replyText,
        status: 'sent',
        is_read: false,
        created_at: nowIso,
      });
      await broadcastMany([
        {
          topic: dmLiveChannelName(callerId, calleeId),
          event: 'new_message',
          payload: {
            id: qrId,
            messageId: qrId,
            senderId: calleeId,
            receiverId: callerId,
            content: replyText,
            messageType: 'text',
            created_at: nowIso,
          },
        },
        {
          topic: chatRoomChannelName(callerId, calleeId),
          event: 'new_message',
          payload: {
            id: qrId,
            messageId: qrId,
            senderId: calleeId,
            receiverId: callerId,
            content: replyText,
            messageType: 'text',
            created_at: nowIso,
          },
        },
      ]).catch(() => {});
      try {
        const { data: calleeProf } = await admin
          .from('profiles')
          .select('username, full_name, avatar_url')
          .eq('id', calleeId)
          .maybeSingle();
        const calleeName = calleeProf?.username || calleeProf?.full_name || 'Someone';
        await sendPush({
          recipientId: callerId,
          actorId: calleeId,
          type: 'message',
          title: `${calleeName} replied to your call`,
          body: replyText,
          icon: calleeProf?.avatar_url || '/icon-192x192.png',
          actionUrl: `/?tab=chats&chatWith=${encodeURIComponent(calleeId)}`,
        });
      } catch {}
    }

    return NextResponse.json({
      success: true,
      callId: parsed.callId,
      status: nextStatus,
      token: tokenPayload?.token || null,
      wsUrl: tokenPayload?.wsUrl || null,
      callLogMessage,
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Failed to respond to call' }, { status: 500 });
  }
}
