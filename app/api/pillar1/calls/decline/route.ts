import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getAdminClient, getAuthedUser } from '@/lib/server/paywall';
import { sendPush } from '@/lib/push/sendPush';
import {
  broadcastMany,
  chatRoomChannelName,
  dmLiveChannelName,
} from '@/lib/server/persona/actions';

export const dynamic = 'force-dynamic';

const DeclineSchema = z.object({
  callId: z.string().uuid(),
});

/**
 * POST /api/pillar1/calls/decline
 * Handles Service Worker `Decline` button taps cleanly even when the app is closed.
 * Unauthenticated calls are strictly restricted to declining an actively `ringing` call.
 */
export async function POST(req: Request) {
  try {
    const parsed = DeclineSchema.parse(await req.json());
    const admin = getAdminClient();
    const authedUser = await getAuthedUser(req, admin).catch(() => null);

    const { data: sessionRow } = await admin
      .from('call_sessions')
      .select('*')
      .eq('id', parsed.callId)
      .maybeSingle();

    if (!sessionRow) {
      return NextResponse.json({ success: false, error: 'Call session not found.' }, { status: 404 });
    }

    if (!authedUser?.id && sessionRow.status !== 'ringing') {
      return NextResponse.json({ success: true, alreadyHandled: true, status: sessionRow.status });
    }

    const callerId = String(sessionRow.caller_id);
    const calleeId = String(sessionRow.callee_id || sessionRow.receiver_id || '');
    const isGroup = Boolean(sessionRow.is_group);
    const roomName = String(sessionRow.room_name || sessionRow.room_id || `call_${parsed.callId}`);
    const isVideo = sessionRow.call_type === 'video';
    const labelType = isVideo ? 'video' : 'voice';
    const wasTerminal = ['missed', 'declined', 'ended'].includes(String(sessionRow.status || ''));
    const nowIso = new Date().toISOString();

    await admin
      .from('call_sessions')
      .update({ status: 'declined', ended_at: nowIso, updated_at: nowIso })
      .eq('id', parsed.callId);

    const broadcasts: Array<{ topic: string; event: string; payload: Record<string, any> }> = [
      {
        topic: `user_calls:${callerId}`,
        event: 'call_declined',
        payload: {
          callId: parsed.callId,
          roomId: roomName,
          roomName,
          responderId: authedUser?.id || calleeId || null,
          isGroup,
          status: 'declined',
        },
      },
    ];

    if (!wasTerminal && !isGroup && callerId && calleeId) {
      const msgContent = isVideo ? '📹 Video call declined' : '📞 Voice call declined';
      const logMsgId = crypto.randomUUID();
      await admin.from('messages').insert({
        id: logMsgId,
        sender_id: callerId,
        receiver_id: calleeId,
        content: msgContent,
        message_type: 'missed_call',
        call_duration: 0,
        metadata: { callId: parsed.callId, callType: labelType, declined: true },
        status: 'sent',
        is_read: false,
        created_at: nowIso,
      });
      const payload = {
        id: logMsgId,
        messageId: logMsgId,
        senderId: callerId,
        sender_id: callerId,
        receiverId: calleeId,
        receiver_id: calleeId,
        content: msgContent,
        messageType: 'missed_call',
        message_type: 'missed_call',
        metadata: { callId: parsed.callId, callType: labelType, declined: true },
        status: 'sent',
        created_at: nowIso,
      };
      broadcasts.push(
        { topic: dmLiveChannelName(callerId, calleeId), event: 'new_message', payload },
        { topic: chatRoomChannelName(callerId, calleeId), event: 'new_message', payload },
        { topic: `user_inbox_${callerId}`, event: 'new_message', payload }
      );
    }

    await broadcastMany(broadcasts).catch(() => {});

    if (calleeId && !isGroup) {
      await sendPush({
        recipientId: calleeId,
        actorId: callerId,
        type: 'call_ended',
        title: 'Call declined',
        body: 'Call ended.',
        tag: `horpal-call-${parsed.callId}`,
        skipInbox: true,
        data: {
          type: 'call_ended',
          callId: parsed.callId,
          reason: 'declined',
        },
      }).catch(() => {});
    }

    return NextResponse.json({ success: true, callId: parsed.callId, status: 'declined' });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to decline call' },
      { status: 500 }
    );
  }
}
