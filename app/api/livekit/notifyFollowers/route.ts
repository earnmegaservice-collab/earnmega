import { NextResponse } from 'next/server';
import { getConnectedSameTierIds, sendPushToMany } from '@/lib/push/sendPush';
import { loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const { user, profile, tier } = await loadMember(req, { requirePillar1: true });
    const body = await req.json().catch(() => ({}));
    const hostId = body?.hostId || user.id;

    if (hostId !== user.id) {
      return NextResponse.json({ error: 'Unauthorized to dispatch for this host' }, { status: 403 });
    }

    const hostName = body?.hostName || profile.username || profile.full_name || 'A creator';
    const streamId = body?.streamId ? String(body.streamId) : undefined;
    const recipientIds = await getConnectedSameTierIds(user.id, tier);

    if (recipientIds.length === 0) {
      return NextResponse.json({ success: true, sent: 0, recipients: 0 });
    }

    const res = await sendPushToMany(recipientIds, {
      actorId: user.id,
      type: 'live',
      title: `🔴 ${hostName} is LIVE on HorPal!`,
      body: 'Tap to join the live room right now.',
      icon: profile.avatar_url || '/icon-192x192.png',
      tag: `horpal-live-${streamId || user.id}`,
      actionUrl: `/?tab=live${streamId ? `&streamId=${encodeURIComponent(streamId)}` : ''}`,
      metadata: { hostId: user.id, hostName, streamId: streamId || null },
      data: { hostName, hostAvatar: profile.avatar_url || '', streamId: streamId || '' },
    });

    return NextResponse.json({ success: true, recipients: recipientIds.length, ...res });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
