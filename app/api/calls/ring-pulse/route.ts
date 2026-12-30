import { NextResponse } from 'next/server';
import { z } from 'zod';
import { flagForCountry } from '@/lib/geoDetect';
import { sendPush } from '@/lib/push/sendPush';
import { SafeSpaceError, loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';

const RingPulseSchema = z.object({
  callId: z.string().uuid(),
  pulse: z.number().int().min(1).max(2),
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
    if (ageMs > 34000) {
      return NextResponse.json({ success: true, skipped: true, status: 'expired' });
    }

    const calleeId = sessionRow.callee_id || sessionRow.receiver_id;
    if (!calleeId) {
      return NextResponse.json({ success: true, skipped: true });
    }

    const normalizedType: 'voice' | 'video' =
      sessionRow.call_type === 'video' ? 'video' : 'voice';
    const roomName = sessionRow.room_name || sessionRow.room_id || '';
    const callerName = profile.username || profile.full_name || sessionRow.caller_name || 'HorPal Member';
    const callerAvatar = profile.avatar_url || sessionRow.caller_avatar || '';
    const callerFlag = flagForCountry(profile.country_code);

    const pushResult = await sendPush({
      recipientId: String(calleeId),
      actorId: user.id,
      type: 'call',
      title: `Still calling... (${normalizedType === 'video' ? 'Video' : 'Voice'})`,
      body: `${callerFlag ? `${callerFlag} ` : ''}${callerName} is ringing you on HorPal`,
      icon: callerAvatar || '/icon-192x192.png',
      tag: `horpal-call-${parsed.callId}`,
      actionUrl: `/?incomingCallId=${encodeURIComponent(parsed.callId)}&roomId=${encodeURIComponent(roomName)}&callType=${normalizedType}&action=answer`,
      skipInbox: true,
      ignoreQuietHours: true,
      ttl: 60,
      data: {
        type: 'call',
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
      },
    });

    return NextResponse.json({ success: true, pulse: parsed.pulse, push: pushResult });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
