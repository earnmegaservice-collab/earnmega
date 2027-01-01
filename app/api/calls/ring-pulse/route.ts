import { NextResponse } from 'next/server';
import { z } from 'zod';
import { flagForCountry } from '@/lib/geoDetect';
import { sendPush } from '@/lib/push/sendPush';
import { SafeSpaceError, loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';

const RingPulseSchema = z.object({
  callId: z.string().uuid(),
  pulse: z.number().int().min(1).max(4),
});

export async function POST(req: Request) {
  try {
    const { admin, user, profile } = await loadMember(req, { requirePillar1: true });
    const parsed = RingPulseSchema.parse(await req.json());

    const { data: sessionRow, error } = await admin
      .from('call_sessions')
      .select('*')
      .eq('id', parsed.callId)
      .maybeSingle();

    if (error || !sessionRow) {
      throw new SafeSpaceError(404, 'CALL_NOT_FOUND', 'Call session not found.');
    }

    if (sessionRow.caller_id !== user.id) {
      throw new SafeSpaceError(403, 'FORBIDDEN', 'Only the caller can send ring pulses.');
    }

    if (sessionRow.status !== 'ringing') {
      return NextResponse.json({ success: true, skipped: true, status: sessionRow.status });
    }

    const ageMs = Date.now() - new Date(sessionRow.created_at).getTime();
    if (ageMs > 36000) {
      return NextResponse.json({ success: true, skipped: true, status: 'expired' });
    }

    const isGroup = Boolean(sessionRow.is_group);
    const recipients: string[] = isGroup && Array.isArray(sessionRow.participant_ids)
      ? sessionRow.participant_ids.map(String).filter((id: string) => id && id !== user.id)
      : [String(sessionRow.callee_id || sessionRow.receiver_id || '')].filter(Boolean);

    if (recipients.length === 0) {
      return NextResponse.json({ success: true, skipped: true });
    }

    const normalizedType: 'voice' | 'video' =
      sessionRow.call_type === 'video' ? 'video' : 'voice';
    const roomName = sessionRow.room_name || sessionRow.room_id || '';
    const callerName = profile.username || profile.full_name || sessionRow.caller_name || 'HorPal Member';
    const callerAvatar = profile.avatar_url || sessionRow.caller_avatar || '';
    const callerFlag = flagForCountry(profile.country_code);

    const results = await Promise.allSettled(
      recipients.map((recipientId) =>
        sendPush({
          recipientId,
          actorId: user.id,
          type: 'call',
          title: isGroup
            ? `Ringing... Group ${normalizedType === 'video' ? 'Video' : 'Voice'} Call`
            : `Still calling... (${normalizedType === 'video' ? 'Video' : 'Voice'})`,
          body: isGroup
            ? `${callerName} is ringing ${sessionRow.group_name || 'your group'}`
            : `${callerFlag ? `${callerFlag} ` : ''}${callerName} is ringing you on HorPal`,
          icon: callerAvatar || '/icon-192x192.png',
          tag: `horpal-call-${parsed.callId}`,
          actionUrl: `/chat?incomingCall=${encodeURIComponent(parsed.callId)}&autoAnswer=1&roomId=${encodeURIComponent(roomName)}&callType=${normalizedType}`,
          skipInbox: true,
          ignoreQuietHours: true,
          ttl: 45,
          data: {
            type: 'incoming_call',
            pulse: parsed.pulse,
            callId: parsed.callId,
            roomId: roomName,
            roomName,
            callerId: user.id,
            callerName,
            callerAvatar,
            callerCountry: profile.country_name || '',
            callerFlag,
            callType: normalizedType,
            isGroup,
            groupId: sessionRow.group_id || '',
            groupName: sessionRow.group_name || '',
          },
        })
      )
    );

    const firstFulfilled = results.find((r) => r.status === 'fulfilled') as
      | PromiseFulfilledResult<any>
      | undefined;

    return NextResponse.json({
      success: true,
      pulse: parsed.pulse,
      push: firstFulfilled?.value || { sent: 0, skipped: 0, vapidReady: true },
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
