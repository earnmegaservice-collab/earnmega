import { after, NextResponse } from 'next/server';
import { z } from 'zod';
import { flagForCountry } from '@/lib/geoDetect';
import { sendPush } from '@/lib/push/sendPush';
import { mintLiveKitTokenPayload } from '@/lib/server/livekitToken';
import {
  broadcastMany,
  broadcastToChannel,
  chatRoomChannelName,
  dmLiveChannelName,
  groupLiveChannelName,
} from '@/lib/server/persona/actions';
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
  calleeId: z.string().uuid().optional(),
  groupId: z.string().uuid().optional(),
  groupName: z.string().max(160).optional(),
  isGroup: z.boolean().optional().default(false),
  participantIds: z.array(z.string().uuid()).max(100).optional(),
  callType: z.enum(['voice', 'audio', 'video']).default('video'),
  roomName: z.string().min(3).max(160).optional(),
  callId: z.string().uuid().optional(),
});

export async function POST(req: Request) {
  try {
    const { admin, user, profile } = await loadMember(req, { requirePillar1: true });
    const parsed = StartCallSchema.parse(await req.json());

    const normalizedType: 'voice' | 'video' =
      parsed.callType === 'video' ? 'video' : 'voice';
    const legacyCallType: 'audio' | 'video' =
      normalizedType === 'video' ? 'video' : 'audio';

    const callerName = profile.username || profile.full_name || 'HorPal Member';
    const callerAvatar = profile.avatar_url || '';
    const callerCountry = profile.country_name || '';
    const callerFlag = flagForCountry(profile.country_code);
    const nowIso = new Date().toISOString();

    // ─────────────────────────────────────────────────────────────────────────
    // GROUP CALL PATH (Fast 1-Request Start / Join + REST Broadcast + Web Push)
    // ─────────────────────────────────────────────────────────────────────────
    if (parsed.isGroup) {
      const groupId = parsed.groupId || parsed.calleeId;
      if (!groupId) {
        throw new SafeSpaceError(400, 'MISSING_GROUP', 'Group ID is required for a group call.');
      }

      // Verify caller belongs to this group
      const [rpRes, rmRes, gmRes, grpRes] = await Promise.allSettled([
        admin.from('room_participants').select('user_id').eq('room_id', groupId),
        admin.from('rooms').select('id, name, created_by').eq('id', groupId).maybeSingle(),
        admin.from('group_members').select('user_id').eq('group_id', groupId),
        admin.from('groups').select('id, name, created_by').eq('id', groupId).maybeSingle(),
      ]);

      const rm = rmRes.status === 'fulfilled' ? rmRes.value.data : null;
      const grp = grpRes.status === 'fulfilled' ? grpRes.value.data : null;
      const rpList = rpRes.status === 'fulfilled' && Array.isArray(rpRes.value.data) ? rpRes.value.data : [];
      const gmList = gmRes.status === 'fulfilled' && Array.isArray(gmRes.value.data) ? gmRes.value.data : [];

      const memberSet = new Set<string>(
        (parsed.participantIds || []).filter((id) => id && id !== user.id)
      );
      rpList.forEach((m: any) => {
        if (m.user_id && m.user_id !== user.id) memberSet.add(String(m.user_id));
      });
      gmList.forEach((m: any) => {
        if (m.user_id && m.user_id !== user.id) memberSet.add(String(m.user_id));
      });
      if (rm?.created_by && rm.created_by !== user.id) memberSet.add(String(rm.created_by));
      if (grp?.created_by && grp.created_by !== user.id) memberSet.add(String(grp.created_by));

      const isCallerMember =
        rm?.created_by === user.id ||
        grp?.created_by === user.id ||
        rpList.some((m: any) => m.user_id === user.id) ||
        gmList.some((m: any) => m.user_id === user.id);

      if (!isCallerMember) {
        throw new SafeSpaceError(403, 'NOT_GROUP_MEMBER', 'You are not a member of this group.');
      }

      const resolvedGroupName = parsed.groupName || rm?.name || grp?.name || 'Group Call';
      const roomName = `call_group_${groupId}`;
      const targetParticipantIds = Array.from(memberSet);

      // Check for existing active group call within 60s
      const sixtySecAgo = new Date(Date.now() - 60000).toISOString();
      const { data: existingSession } = await admin
        .from('call_sessions')
        .select('*')
        .eq('room_id', roomName)
        .in('status', ['ringing', 'accepted'])
        .gt('updated_at', sixtySecAgo)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (existingSession && existingSession.caller_id !== user.id) {
        await admin
          .from('call_sessions')
          .update({
            status: 'accepted',
            updated_at: nowIso,
            answered_at: existingSession.answered_at || nowIso,
          })
          .eq('id', existingSession.id);

        const tokenPayload = await mintLiveKitTokenPayload({
          room: existingSession.room_name || existingSession.room_id || roomName,
          username: callerName,
          userId: user.id,
          avatar: callerAvatar,
          canPublishOverride: true,
        });

        await broadcastMany([
          {
            topic: `user_calls:${existingSession.caller_id}`,
            event: 'call_accepted',
            payload: {
              callId: existingSession.id,
              roomId: existingSession.room_id || roomName,
              roomName: existingSession.room_name || roomName,
              responderId: user.id,
              responderName: callerName,
              isGroup: true,
            },
          },
        ]).catch(() => {});

        return NextResponse.json({
          success: true,
          joinedExisting: true,
          callId: existingSession.id,
          roomName: existingSession.room_name || existingSession.room_id || roomName,
          callType: existingSession.call_type === 'video' ? 'video' : 'voice',
          groupName: existingSession.group_name || resolvedGroupName,
          participantIds: existingSession.participant_ids || targetParticipantIds,
          token: tokenPayload?.token || null,
          wsUrl: tokenPayload?.wsUrl || null,
        });
      }

      const callId = parsed.callId || crypto.randomUUID();

      const { error: groupInsertErr } = await admin.from('call_sessions').insert({
        id: callId,
        room_id: roomName,
        room_name: roomName,
        caller_id: user.id,
        caller_name: callerName,
        caller_avatar: callerAvatar,
        receiver_id: null,
        callee_id: null,
        group_id: groupId,
        group_name: resolvedGroupName,
        is_group: true,
        call_type: legacyCallType,
        status: 'ringing',
        participant_ids: targetParticipantIds,
        active_participant_ids: [user.id],
        created_at: nowIso,
        updated_at: nowIso,
      });

      if (groupInsertErr) {
        console.error('[calls/start] group insert error:', groupInsertErr);
        throw new SafeSpaceError(500, 'DB_ERROR', 'Could not start the group call.');
      }

      // Insert call_started log into group chat + broadcast immediately
      const startMsgId = crypto.randomUUID();
      const startContent = `${callerName} started a Group ${normalizedType === 'video' ? 'Video' : 'Voice'} Call`;
      const callStartMsgPromise = admin
        .from('messages')
        .insert({
          id: startMsgId,
          sender_id: user.id,
          room_id: groupId,
          content: startContent,
          message_type: 'call_started',
          metadata: { callId, callType: normalizedType, isGroup: true },
          sender_name: callerName,
          sender_avatar: callerAvatar || null,
          status: 'sent',
          created_at: nowIso,
        })
        .select('*')
        .single()
        .then(
          (r) => r.data,
          () => null
        );

      // Mint caller token + broadcast to all group members in parallel
      const groupInviteBase = {
        callId,
        roomName,
        roomId: roomName,
        livekit_room_id: roomName,
        callType: normalizedType,
        callerId: user.id,
        callerName,
        callerAvatar,
        groupId,
        groupName: resolvedGroupName,
        isGroup: true,
        participantIds: targetParticipantIds,
        created_at: nowIso,
      };

      const [tokenPayload, callStartMsg] = await Promise.all([
        mintLiveKitTokenPayload({
          room: roomName,
          username: callerName,
          userId: user.id,
          avatar: callerAvatar,
          canPublishOverride: true,
        }),
        callStartMsgPromise,
      ]);

      const broadcastMsgs: Array<{ topic: string; event: string; payload: Record<string, any> }> =
        targetParticipantIds.map((memberId) => ({
          topic: `user_calls:${memberId}`,
          event: 'incoming_call',
          payload: { ...groupInviteBase, receiverId: memberId, calleeId: memberId },
        }));

      broadcastMsgs.push({
        topic: groupLiveChannelName(groupId),
        event: 'new_message',
        payload: {
          id: callStartMsg?.id || startMsgId,
          messageId: callStartMsg?.id || startMsgId,
          senderId: user.id,
          sender_id: user.id,
          senderName: callerName,
          senderAvatar: callerAvatar || null,
          roomId: groupId,
          room_id: groupId,
          content: startContent,
          messageType: 'call_started',
          message_type: 'call_started',
          metadata: { callId, callType: normalizedType, isGroup: true },
          created_at: callStartMsg?.created_at || nowIso,
        },
      });

      await broadcastMany(broadcastMsgs).catch(() => {});

      // High-priority Web Push + Multi-Ring Pulse (every 6.5s while status === 'ringing')
      after(async () => {
        const dispatchGroupRing = async (pulse: number) => {
          await Promise.allSettled(
            targetParticipantIds.map((memberId) =>
              sendPush({
                recipientId: memberId,
                actorId: user.id,
                type: 'call',
                title: pulse === 0
                  ? `Incoming Group ${normalizedType === 'video' ? 'Video' : 'Voice'} Call`
                  : `Ringing... Group ${normalizedType === 'video' ? 'Video' : 'Voice'} Call`,
                body: `${callerName} started a call in ${resolvedGroupName}`,
                icon: callerAvatar || '/icon-192x192.png',
                tag: `horpal-call-${callId}`,
                actionUrl: `/chat?incomingCall=${encodeURIComponent(callId)}&autoAnswer=1&roomId=${encodeURIComponent(roomName)}&callType=${normalizedType}`,
                skipInbox: true,
                ignoreQuietHours: true,
                ttl: 45,
                data: {
                  type: 'incoming_call',
                  pulse,
                  callId,
                  roomId: roomName,
                  roomName,
                  callerId: user.id,
                  callerName,
                  callerAvatar,
                  callType: normalizedType,
                  isGroup: true,
                  groupId,
                  groupName: resolvedGroupName,
                },
              }).catch(() => {})
            )
          );
        };

        await dispatchGroupRing(0);
        for (let pulse = 1; pulse <= 3; pulse++) {
          await new Promise((r) => setTimeout(r, 6500));
          const { data: chk } = await admin
            .from('call_sessions')
            .select('status')
            .eq('id', callId)
            .maybeSingle();
          if (!chk || chk.status !== 'ringing') break;
          await dispatchGroupRing(pulse);
        }
      });

      return NextResponse.json({
        success: true,
        callId,
        roomName,
        callType: normalizedType,
        groupName: resolvedGroupName,
        participantIds: targetParticipantIds,
        token: tokenPayload?.token || null,
        wsUrl: tokenPayload?.wsUrl || null,
      });
    }

    // ─────────────────────────────────────────────────────────────────────────
    // 1-ON-1 CALL PATH (Safe-Space Wall + Single-Request Token + Push at t=0ms)
    // ─────────────────────────────────────────────────────────────────────────
    if (!parsed.calleeId) {
      throw new SafeSpaceError(400, 'MISSING_CALLEE', 'Recipient ID is required.');
    }

    if (parsed.calleeId === user.id) {
      throw new SafeSpaceError(400, 'SELF_CALL', 'You cannot call yourself.');
    }

    // Strict Pillar 1 paid + !suspended + !blocked + SAME age_tier wall
    const calleeProfile = await checkSafeSpacePair(admin, profile, parsed.calleeId);

    const callId = parsed.callId || crypto.randomUUID();
    const roomName = parsed.roomName || `call_${callId}`;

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

    const invitePayload = {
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
    };

    // Run LiveKit token minting, instant REST Broadcast, and high-priority Web Push in parallel!
    // Push errors are strictly caught so they NEVER fail call initiation.
    const [tokenPayload, , pushResult] = await Promise.all([
      mintLiveKitTokenPayload({
        room: roomName,
        username: callerName,
        userId: user.id,
        avatar: callerAvatar,
        canPublishOverride: true,
      }),
      broadcastMany([
        { topic: `user_calls:${parsed.calleeId}`, event: 'incoming_call', payload: invitePayload },
      ]).catch(() => false),
      sendPush({
        recipientId: parsed.calleeId,
        actorId: user.id,
        type: 'call',
        title: `Incoming ${normalizedType === 'video' ? 'Video' : 'Voice'} Call`,
        body: `${callerFlag ? `${callerFlag} ` : ''}${callerName} is calling you on HorPal`,
        icon: callerAvatar || '/icon-192x192.png',
        tag: `horpal-call-${callId}`,
        actionUrl: `/chat?incomingCall=${encodeURIComponent(callId)}&autoAnswer=1&roomId=${encodeURIComponent(roomName)}&callType=${normalizedType}`,
        skipInbox: true,
        ignoreQuietHours: true,
        ttl: 45,
        data: {
          type: 'incoming_call',
          pulse: 0,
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
      }).catch((pushErr) => {
        console.warn('[calls/start] push dispatch warning (non-fatal):', pushErr);
        return { sent: 0, skipped: 0, vapidReady: false };
      }),
    ]);

    // Multi-ring push pulse for real human callees (every 6.5s up to 3 follow-up rings, aborts if status !== 'ringing')
    const isAiPersonaCallee =
      (calleeProfile?.persona_kind === 'groq_ai' || calleeProfile?.persona_kind === 'cf_bucket') &&
      profile?.age_tier !== 'teen';

    if (!isAiPersonaCallee && parsed.calleeId) {
      const targetCalleeId = parsed.calleeId;
      after(async () => {
        for (let pulse = 1; pulse <= 3; pulse++) {
          await new Promise((r) => setTimeout(r, 6500));
          const { data: chk } = await admin
            .from('call_sessions')
            .select('status')
            .eq('id', callId)
            .maybeSingle();
          if (!chk || chk.status !== 'ringing') break;
          await sendPush({
            recipientId: targetCalleeId,
            actorId: user.id,
            type: 'call',
            title: `Ringing... (${normalizedType === 'video' ? 'Video' : 'Voice'} Call)`,
            body: `${callerFlag ? `${callerFlag} ` : ''}${callerName} is calling you on HorPal`,
            icon: callerAvatar || '/icon-192x192.png',
            tag: `horpal-call-${callId}`,
            actionUrl: `/chat?incomingCall=${encodeURIComponent(callId)}&autoAnswer=1&roomId=${encodeURIComponent(roomName)}&callType=${normalizedType}`,
            skipInbox: true,
            ignoreQuietHours: true,
            ttl: 45,
            data: {
              type: 'incoming_call',
              pulse,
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
          }).catch(() => {});
        }
      });
    }

    // Realistic Call Handling for Autonomous AI Personas (`groq_ai` & `cf_bucket`, Adult 18+ only — NEVER teens or real users):
    if (isAiPersonaCallee) {
      after(async () => {
        try {
          const ringMs = 8000 + Math.floor(Math.random() * 4000);
          await new Promise((r) => setTimeout(r, ringMs));

          const { data: updatedRow } = await admin
            .from('call_sessions')
            .update({
              status: 'missed',
              updated_at: new Date().toISOString(),
              ended_at: new Date().toISOString(),
            })
            .eq('id', callId)
            .eq('status', 'ringing')
            .select('id')
            .maybeSingle();

          if (!updatedRow) return; // Caller already hung up

          const missedId = crypto.randomUUID();
          const missedContent = normalizedType === 'video' ? '📹 Missed video call' : '📞 Missed voice call';
          const missedAt = new Date().toISOString();
          const { data: missedMsg } = await admin
            .from('messages')
            .insert({
              id: missedId,
              sender_id: user.id,
              receiver_id: parsed.calleeId,
              content: missedContent,
              message_type: 'missed_call',
              metadata: { callId, callType: normalizedType },
              status: 'sent',
              is_read: false,
              created_at: missedAt,
            })
            .select('*')
            .single();

          const msgPayload = {
            id: missedMsg?.id || missedId,
            messageId: missedMsg?.id || missedId,
            senderId: user.id,
            sender_id: user.id,
            receiverId: parsed.calleeId,
            receiver_id: parsed.calleeId,
            content: missedContent,
            messageType: 'missed_call',
            message_type: 'missed_call',
            metadata: { callId, callType: normalizedType },
            created_at: missedMsg?.created_at || missedAt,
          };

          await broadcastMany([
            {
              topic: `user_calls:${user.id}`,
              event: 'call_missed',
              payload: { callId, roomId: roomName, calleeId: parsed.calleeId, callType: normalizedType },
            },
            { topic: dmLiveChannelName(user.id, parsed.calleeId!), event: 'new_message', payload: msgPayload },
            { topic: chatRoomChannelName(user.id, parsed.calleeId!), event: 'new_message', payload: msgPayload },
            { topic: `user_inbox_${user.id}`, event: 'call_missed', payload: { callId, calleeId: parsed.calleeId, callType: normalizedType } },
          ]).catch(() => {});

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
      token: tokenPayload?.token || null,
      wsUrl: tokenPayload?.wsUrl || null,
      push: pushResult,
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
