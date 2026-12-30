import { NextRequest, NextResponse } from 'next/server';
import { getAdminClient, getAuthedUser, profileHasPillar } from '@/lib/server/paywall';
import { tierForDob } from '@/lib/ageTier';
import { checkSafeSpacePair, isPlatformBot, safeSpaceErrorResponse } from '@/lib/server/safeSpace';
import { sendPush } from '@/lib/push/sendPush';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const admin = getAdminClient();
    const body = await req.json();
    const {
      callId,
      roomId,
      callerId,
      callerName,
      callerAvatar,
      callType = 'audio',
      isGroup = false,
      groupId,
      groupName,
      participantIds = [],
    } = body;

    const targetIds: string[] = Array.isArray(participantIds)
      ? participantIds.filter((id: string) => id && id !== callerId)
      : [];

    if (targetIds.length === 0) {
      return NextResponse.json({ success: true, sent: 0 });
    }

    // Enforce Pillar 1 safe-space age-tier/block wall for 1:1 calls
    if (!isGroup && targetIds.length === 1) {
      const targetId = String(targetIds[0]);
      if (!isPlatformBot(callerId) && !isPlatformBot(targetId)) {
        const authed = await getAuthedUser(req, admin).catch(() => null);
        const actingId = authed?.id || (callerId ? String(callerId) : null);
        if (actingId) {
          const { data: callerProf } = await admin
            .from('profiles')
            .select('*')
            .eq('id', actingId)
            .maybeSingle();
          if (callerProf) {
            try {
              if (!profileHasPillar(1, callerProf)) {
                return NextResponse.json(
                  { success: false, error: 'Global Chat (Pillar 1) is not active on this account.' },
                  { status: 403 }
                );
              }
              await checkSafeSpacePair(admin, callerProf, targetId);
            } catch (err) {
              return safeSpaceErrorResponse(err);
            }
          } else if (targetId) {
            const { data: targetProf } = await admin
              .from('profiles')
              .select('date_of_birth, has_paid_global_chat, global_chat_paystack_ref')
              .eq('id', targetId)
              .maybeSingle();
            if (targetProf && (!profileHasPillar(1, targetProf) || !tierForDob(targetProf.date_of_birth))) {
              return NextResponse.json(
                { success: false, error: 'That person is not available in Global Chat.' },
                { status: 403 }
              );
            }
          }
        }
      }
    }

    const normalizedCallType = callType === 'video' ? 'video' : 'voice';
    const resolvedCallId = callId || roomId || '';

    let sentCount = 0;
    await Promise.allSettled(
      targetIds.map(async (recipientId) => {
        const result = await sendPush({
          recipientId,
          actorId: callerId || null,
          type: 'call',
          title: `Incoming ${normalizedCallType === 'video' ? 'Video' : 'Voice'} Call`,
          body: `${callerName || 'HorPal Member'} is calling you on HorPal`,
          icon: callerAvatar || '/icon-192x192.png',
          tag: resolvedCallId ? `horpal-call-${resolvedCallId}` : 'horpal-call-active',
          actionUrl: resolvedCallId
            ? `/?incomingCallId=${encodeURIComponent(resolvedCallId)}&roomId=${encodeURIComponent(roomId || '')}&callType=${normalizedCallType}&action=answer`
            : '/?tab=chats&action=answer',
          skipInbox: true,
          ignoreQuietHours: true,
          ttl: 60,
          data: {
            type: 'call',
            callId: resolvedCallId,
            roomId: roomId || '',
            roomName: roomId || '',
            callerId: callerId || '',
            callerName: callerName || 'HorPal Member',
            callerAvatar: callerAvatar || '',
            callType: normalizedCallType,
            isGroup: Boolean(isGroup),
            groupId: groupId || '',
            groupName: groupName || '',
          },
        });
        sentCount += result.sent;
      })
    );

    return NextResponse.json({ success: true, sent: sentCount });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Push call dispatch error' }, { status: 500 });
  }
}
