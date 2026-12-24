import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getConnectedSameTierIds, sendPush, sendPushToMany } from '@/lib/push/sendPush';
import {
  SafeSpaceError,
  checkSafeSpacePair,
  isPlatformBot,
  loadMember,
  safeSpaceErrorResponse,
} from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';

const EventSchema = z.object({
  type: z.enum(['live', 'status', 'message', 'match', 'live_gift']),
  recipientId: z.string().uuid().optional(),
  title: z.string().max(140).optional(),
  body: z.string().max(320).optional(),
  actionUrl: z.string().max(300).optional(),
  streamId: z.string().max(140).optional(),
  giftName: z.string().max(80).optional(),
  giftCost: z.number().nonnegative().optional(),
  previewText: z.string().max(240).optional(),
});

export async function POST(req: Request) {
  try {
    const { admin, user, profile, tier } = await loadMember(req, { requirePillar1: true });
    const parsed = EventSchema.parse(await req.json());

    const actorName = profile.username || profile.full_name || 'HorPal Member';
    const actorAvatar = profile.avatar_url || '/icon-192x192.png';

    if (parsed.type === 'live') {
      const recipients = await getConnectedSameTierIds(user.id, tier);
      if (recipients.length === 0) {
        return NextResponse.json({ success: true, sent: 0, recipients: 0 });
      }
      const res = await sendPushToMany(recipients, {
        actorId: user.id,
        type: 'live',
        title: parsed.title || `🔴 ${actorName} is LIVE on HorPal!`,
        body: parsed.body || 'Tap to join the live stream right now.',
        icon: actorAvatar,
        tag: `horpal-live-${parsed.streamId || user.id}`,
        actionUrl: parsed.actionUrl || `/?tab=live${parsed.streamId ? `&streamId=${encodeURIComponent(parsed.streamId)}` : ''}`,
        metadata: { streamId: parsed.streamId || null, hostId: user.id, hostName: actorName },
        data: { hostName: actorName, hostAvatar: actorAvatar, streamId: parsed.streamId || '' },
      });
      return NextResponse.json({ success: true, recipients: recipients.length, ...res });
    }

    if (parsed.type === 'status') {
      const recipients = await getConnectedSameTierIds(user.id, tier);
      if (recipients.length === 0) {
        return NextResponse.json({ success: true, sent: 0, recipients: 0 });
      }
      const res = await sendPushToMany(recipients, {
        actorId: user.id,
        type: 'status',
        title: parsed.title || `✨ ${actorName} posted a new status`,
        body: parsed.body || 'Tap to view before it disappears.',
        icon: actorAvatar,
        tag: `horpal-status-${user.id}`,
        actionUrl: parsed.actionUrl || `/?tab=status&authorId=${encodeURIComponent(user.id)}`,
        metadata: { authorId: user.id, authorName: actorName },
        data: { authorName: actorName, authorAvatar: actorAvatar },
      });
      return NextResponse.json({ success: true, recipients: recipients.length, ...res });
    }

    if (!parsed.recipientId) {
      throw new SafeSpaceError(400, 'MISSING_RECIPIENT', 'Recipient ID is required.');
    }
    if (parsed.recipientId === user.id || isPlatformBot(parsed.recipientId)) {
      return NextResponse.json({ success: true, sent: 0 });
    }

    // Strict Safe-Space Wall: never send DM / match / gift push across Teen vs Adult or blocked users
    await checkSafeSpacePair(admin, profile, parsed.recipientId);

    if (parsed.type === 'live_gift') {
      const gName = parsed.giftName || 'a gift';
      const costText = parsed.giftCost ? ` (+${parsed.giftCost} Coins)` : '';
      const res = await sendPush({
        recipientId: parsed.recipientId,
        actorId: user.id,
        type: 'gift',
        title: parsed.title || `🎁 ${actorName} sent you ${gName}!`,
        body: parsed.body || `Your live room received ${gName}${costText}.`,
        icon: actorAvatar,
        tag: `horpal-live-gift-${Date.now()}`,
        actionUrl: parsed.actionUrl || `/?tab=live${parsed.streamId ? `&streamId=${encodeURIComponent(parsed.streamId)}` : ''}`,
        metadata: {
          gift_name: gName,
          gift_cost: parsed.giftCost || 0,
          sender_id: user.id,
          sender_name: actorName,
          stream_id: parsed.streamId || null,
        },
        data: {
          senderName: actorName,
          senderAvatar: actorAvatar,
          giftName: gName,
          giftCost: parsed.giftCost || 0,
        },
      });
      return NextResponse.json({ success: true, ...res });
    }

    if (parsed.type === 'match') {
      const res = await sendPush({
        recipientId: parsed.recipientId,
        actorId: user.id,
        type: 'match',
        title: parsed.title || `💫 It's a Match with ${actorName}!`,
        body: parsed.body || 'Tap to say hi and break the ice.',
        icon: actorAvatar,
        tag: `horpal-match-${user.id}`,
        actionUrl: parsed.actionUrl || `/?tab=chats&chatWith=${encodeURIComponent(user.id)}`,
        metadata: { actorId: user.id, actorName },
      });
      return NextResponse.json({ success: true, ...res });
    }

    // Default: 'message'
    const preview = (parsed.previewText || parsed.body || 'Sent you a message').trim();
    const res = await sendPush({
      recipientId: parsed.recipientId,
      actorId: user.id,
      type: 'message',
      title: parsed.title || `💬 ${actorName}`,
      body: preview,
      icon: actorAvatar,
      tag: `horpal-dm-${user.id}`,
      actionUrl: parsed.actionUrl || `/?tab=chats&chatWith=${encodeURIComponent(user.id)}`,
      metadata: { senderId: user.id, senderName: actorName },
    });
    return NextResponse.json({ success: true, ...res });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
