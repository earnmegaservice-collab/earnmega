import { NextResponse } from 'next/server';
import { z } from 'zod';
import { flagForCountry } from '@/lib/geoDetect';
import { sendPush } from '@/lib/push/sendPush';
import {
  SafeSpaceError,
  checkSafeSpacePair,
  loadMember,
  safeSpaceErrorResponse,
} from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';

const StartCallSchema = z.object({
  calleeId: z.string().uuid(),
  callType: z.enum(['voice', 'audio', 'video']).default('video'),
  roomName: z.string().min(3).max(160).optional(),
  callId: z.string().uuid().optional(),
});

export async function POST(req: Request) {
  try {
    const { admin, user, profile } = await loadMember(req, { requirePillar1: true });
    const parsed = StartCallSchema.parse(await req.json());

    if (parsed.calleeId === user.id) {
      throw new SafeSpaceError(400, 'SELF_CALL', 'You cannot call yourself.');
    }

    // Strict Pillar 1 paid + !suspended + !blocked + SAME age_tier wall
    const calleeProfile = await checkSafeSpacePair(admin, profile, parsed.calleeId);

    const normalizedType: 'voice' | 'video' =
      parsed.callType === 'video' ? 'video' : 'voice';
    const legacyCallType: 'audio' | 'video' =
      normalizedType === 'video' ? 'video' : 'audio';

    const roomName =
      parsed.roomName ||
      `call_${[user.id, parsed.calleeId].sort().join('_').slice(0, 48)}_${Date.now()}`;
    const callId = parsed.callId || crypto.randomUUID();
    const callerName = profile.username || profile.full_name || 'HorPal Member';
    const callerAvatar = profile.avatar_url || '';
    const callerCountry = profile.country_name || '';
    const callerFlag = flagForCountry(profile.country_code);

    // Insert call_sessions row with compatibility columns for both new & legacy listeners
    const nowIso = new Date().toISOString();
    const insertPayload: Record<string, any> = {
      id: callId,
      caller_id: user.id,
      callee_id: parsed.calleeId,
      receiver_id: parsed.calleeId,
      caller_name: callerName,
      caller_avatar: callerAvatar,
      call_type: legacyCallType,
      room_name: roomName,
      room_id: roomName,
      status: 'ringing',
      is_group: false,
      participant_ids: [user.id, parsed.calleeId],
      active_participant_ids: [user.id],
      created_at: nowIso,
      updated_at: nowIso,
    };

    const { error: insertErr } = await admin.from('call_sessions').insert(insertPayload);
    if (insertErr) {
      // Fallback if callee_id / room_name columns are not migrated yet
      const { error: fallbackErr } = await admin.from('call_sessions').insert({
        id: callId,
        caller_id: user.id,
        receiver_id: parsed.calleeId,
        caller_name: callerName,
        caller_avatar: callerAvatar,
        call_type: legacyCallType,
        room_id: roomName,
        status: 'ringing',
        is_group: false,
        participant_ids: [user.id, parsed.calleeId],
        active_participant_ids: [user.id],
      });
      if (fallbackErr) {
        throw new SafeSpaceError(500, 'DB_ERROR', 'Could not start the call session.');
      }
    }

    // Immediate high-priority Web Push ring
    const pushResult = await sendPush({
      recipientId: parsed.calleeId,
      actorId: user.id,
      type: 'call',
      title: `Incoming ${normalizedType === 'video' ? 'Video' : 'Voice'} Call`,
      body: `${callerFlag ? `${callerFlag} ` : ''}${callerName} is calling you on HorPal`,
      icon: callerAvatar || '/icon-192x192.png',
      tag: `horpal-call-${callId}`,
      actionUrl: `/?incomingCallId=${encodeURIComponent(callId)}&roomId=${encodeURIComponent(roomName)}&callType=${normalizedType}&autoAnswer=1`,
      skipInbox: true,
      ignoreQuietHours: true,
      ttl: 45,
      data: {
        type: 'call',
        callId,
        roomId: roomName,
        roomName,
        callerId: user.id,
        callerName,
        callerAvatar,
        callerCountry,
        callerFlag,
        callType: normalizedType,
      },
    });

    return NextResponse.json({
      success: true,
      callId,
      roomName,
      callType: normalizedType,
      calleeName: calleeProfile?.username || calleeProfile?.full_name || 'Member',
      push: pushResult,
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
