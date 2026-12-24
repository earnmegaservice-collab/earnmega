import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getAdminClient, getAuthedUser } from '@/lib/server/paywall';
import { sendPush } from '@/lib/push/sendPush';

export const dynamic = 'force-dynamic';

const RespondSchema = z.object({
  callId: z.string().uuid(),
  action: z.enum(['answer', 'accept', 'decline', 'end', 'miss', 'cancel', 'quick_reply']),
  quickReplyText: z.string().max(240).optional(),
});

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

    // Service Worker decline notifications may fire without Authorization header when app is closed.
    // Restrict unauthenticated calls strictly to 'decline' on an actively ringing session.
    if (!authedUser?.id) {
      if (parsed.action !== 'decline' || sessionRow.status !== 'ringing') {
        return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
      }
    } else if (
      authedUser.id !== callerId &&
      authedUser.id !== calleeId &&
      !(Array.isArray(sessionRow.participant_ids) && sessionRow.participant_ids.includes(authedUser.id))
    ) {
      return NextResponse.json({ success: false, error: 'Not a participant in this call.' }, { status: 403 });
    }

    const nowIso = new Date().toISOString();
    const isVideo = sessionRow.call_type === 'video';
    const labelType = isVideo ? 'video' : 'voice';

    let nextStatus = sessionRow.status;
    const patch: Record<string, any> = { updated_at: nowIso };

    if (parsed.action === 'answer' || parsed.action === 'accept') {
      nextStatus = 'accepted';
      patch.status = 'accepted';
      patch.answered_at = nowIso;
    } else if (parsed.action === 'decline' || parsed.action === 'quick_reply') {
      nextStatus = 'declined';
      patch.status = 'declined';
      patch.ended_at = nowIso;
    } else if (parsed.action === 'miss' || parsed.action === 'cancel') {
      if (sessionRow.status === 'ringing') {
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

    // Send call_ended push to dismiss ringing notification cleanly
    if (calleeId && (nextStatus === 'missed' || nextStatus === 'declined' || nextStatus === 'ended' || nextStatus === 'accepted')) {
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
    }

    // Insert clickable missed call card into DM thread on missed call
    if (nextStatus === 'missed' && callerId && calleeId) {
      const msgContent = `📞 Missed ${labelType} call`;
      const { error: msgErr } = await admin.from('messages').insert({
        id: crypto.randomUUID(),
        sender_id: callerId,
        receiver_id: calleeId,
        content: msgContent,
        message_type: 'call_missed',
        status: 'sent',
        is_read: false,
      });
      if (msgErr) {
        await admin.from('messages').insert({
          id: crypto.randomUUID(),
          sender_id: callerId,
          receiver_id: calleeId,
          content: msgContent,
          status: 'sent',
        });
      }
    }

    // Quick-reply chip ("Can't talk now, message me")
    if (parsed.action === 'quick_reply' && calleeId && callerId) {
      const replyText = (parsed.quickReplyText || "Can't talk right now, message me 💬").trim();
      await admin.from('messages').insert({
        id: crypto.randomUUID(),
        sender_id: calleeId,
        receiver_id: callerId,
        content: replyText,
        status: 'sent',
        is_read: false,
      });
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
    }

    return NextResponse.json({ success: true, callId: parsed.callId, status: nextStatus });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Failed to respond to call' }, { status: 500 });
  }
}
