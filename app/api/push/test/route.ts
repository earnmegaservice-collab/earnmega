import { NextResponse } from 'next/server';
import { sendPush, isVapidConfigured } from '@/lib/push/sendPush';
import { loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const { user, profile } = await loadMember(req);
    const body = await req.json().catch(() => ({}));
    const mode = body?.mode === 'call' ? 'call' : 'alert';

    const displayName = profile.username || profile.full_name || 'HorPal';

    if (mode === 'call') {
      const testCallId = `test-${Date.now()}`;
      const res = await sendPush({
        recipientId: user.id,
        actorId: user.id,
        type: 'call',
        title: 'Test Ring — HorPal Calls',
        body: 'Background call ringing is active on this device!',
        icon: profile.avatar_url || '/icon-192x192.png',
        tag: `horpal-call-${testCallId}`,
        actionUrl: '/?tab=chats',
        skipInbox: true,
        ignoreQuietHours: true,
        ttl: 30,
        data: {
          type: 'call',
          callId: testCallId,
          roomId: testCallId,
          roomName: testCallId,
          callerId: user.id,
          callerName: `${displayName} (Test Ring)`,
          callerAvatar: profile.avatar_url || '/icon-192x192.png',
          callType: 'video',
          isTest: true,
        },
      });
      return NextResponse.json({ success: true, vapidReady: isVapidConfigured(), ...res });
    }

    const res = await sendPush({
      recipientId: user.id,
      actorId: user.id,
      type: 'gift',
      title: '✨ HorPal Alerts Active!',
      body: 'Calls, Live alerts, Statuses, Gifts & DMs are ready to reach you outside the app.',
      icon: profile.avatar_url || '/icon-192x192.png',
      tag: `horpal-test-${Date.now()}`,
      actionUrl: '/?tab=chats',
      ignoreQuietHours: true,
      metadata: { isTest: true },
    });

    return NextResponse.json({ success: true, vapidReady: isVapidConfigured(), ...res });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
