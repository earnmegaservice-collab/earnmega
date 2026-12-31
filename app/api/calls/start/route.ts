import { after, NextResponse } from 'next/server';
import { z } from 'zod';
import { flagForCountry } from '@/lib/geoDetect';
import { sendPush } from '@/lib/push/sendPush';
import { broadcastToChannel } from '@/lib/server/persona/actions';
import { processDueQueue, scheduleCallTextback } from '@/lib/server/persona/queue';
import {
  SafeSpaceError,
  checkSafeSpacePair,
  loadMember,
  safeSpaceErrorResponse,
} from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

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

    // Immediate server-side Realtime broadcast to receiver's dedicated call channel (<100ms delivery)
    const callBroadcastPromise = broadcastToChannel(admin, `user_calls:${parsed.calleeId}`, 'incoming_call', {
      callId,
      roomName,
      roomId: roomName,
      livekit_room_id: roomName,
      callType: normalizedType,
      callerId: user.id,
      callerName,
      callerAvatar,
      receiverId: parsed.calleeId,
      calleeId: parsed.calleeId,
      isGroup: false,
      created_at: nowIso,
    }).catch(() => {});

    // Immediate high-priority Web Push ring (in parallel with broadcast)
    const [, pushResult] = await Promise.all([
      callBroadcastPromise,
      sendPush({
        recipientId: parsed.calleeId,
        actorId: user.id,
        type: 'call',
        title: `Incoming ${normalizedType === 'video' ? 'Video' : 'Voice'} Call`,
        body: `${callerFlag ? `${callerFlag} ` : ''}${callerName} is calling you on HorPal`,
        icon: callerAvatar || '/icon-192x192.png',
        tag: `horpal-call-${callId}`,
        actionUrl: `/?incomingCallId=${encodeURIComponent(callId)}&roomId=${encodeURIComponent(roomName)}&callType=${normalizedType}&action=answer`,
        skipInbox: true,
        ignoreQuietHours: true,
        ttl: 60,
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
      }),
    ]);

    // Realistic Call Handling for Autonomous AI Personas (`groq_ai` & `cf_bucket`, Adult 18+ only — NEVER teens or admin_relay):
    // Let it ring naturally for 8-12 seconds, end as missed/busy, and queue a realistic DM 20-40s later.
    if (
      (calleeProfile?.persona_kind === 'groq_ai' || calleeProfile?.persona_kind === 'cf_bucket') &&
      profile?.age_tier !== 'teen'
    ) {
      after(async () => {
        try {
          const ringMs = 8000 + Math.floor(Math.random() * 4000);
          await new Promise((r) => setTimeout(r, ringMs));

          await admin
            .from('call_sessions')
            .update({ status: 'missed', updated_at: new Date().toISOString() })
            .eq('id', callId)
            .eq('status', 'ringing');

          await Promise.allSettled([
            broadcastToChannel(admin, `user_calls:${user.id}`, 'call_missed', {
              callId,
              roomId: roomName,
              calleeId: parsed.calleeId,
              callType: normalizedType,
            }),
            broadcastToChannel(admin, `user_inbox_${user.id}`, 'call_missed', {
              callId,
              calleeId: parsed.calleeId,
              callType: normalizedType,
            }),
          ]);

          const { jobId, delayMs } = await scheduleCallTextback(admin, {
            persona: calleeProfile,
            userId: user.id,
            callType: normalizedType,
            callId,
          });
          if (jobId && delayMs <= 42000) {
            await new Promise((r) => setTimeout(r, delayMs));
            await processDueQueue(admin, { jobId, limit: 1 });
          }
        } catch (err) {
          console.warn('[calls/start] persona missed-call textback warning:', err);
        }
      });
    }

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
