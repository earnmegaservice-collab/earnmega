import { NextResponse } from 'next/server';
import { loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';
import { broadcastToChannel } from '@/lib/server/persona/actions';

export const dynamic = 'force-dynamic';

/**
 * GET /api/pillar1/gifts/pending
 * Returns all unseen received gift animations (`animation_seen_at IS NULL`) for the current user
 * so offline/backgrounded gifts celebrate immediately upon opening or returning to HorPal.
 */
export async function GET(request: Request) {
  try {
    const { admin, user } = await loadMember(request, {
      requirePillar1: false,
      requireOnboarded: false,
    });

    const { data: rows, error } = await admin
      .from('pending_gift_animations')
      .select(
        'id, sender_id, sender_name, sender_avatar, gift_id, gift_name, gift_icon, gift_image, coin_value, message_id, source, created_at'
      )
      .eq('recipient_id', user.id)
      .is('animation_seen_at', null)
      .order('created_at', { ascending: true })
      .limit(20);

    if (error) {
      return NextResponse.json(
        { success: false, error: error.message || 'Could not load pending gifts' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      gifts: rows || [],
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}

/**
 * POST /api/pillar1/gifts/pending
 * - action: 'mark_seen' -> marks specific pending gift IDs (or messageIds) with animation_seen_at = now()
 * - action: 'say_thanks' -> sends a 1-tap thank-you DM to the gift sender and marks the pending gift seen
 */
export async function POST(request: Request) {
  try {
    const { admin, user, profile } = await loadMember(request, {
      requirePillar1: false,
      requireOnboarded: false,
    });
    const body = await request.json().catch(() => ({}));
    const action = String(body?.action || 'mark_seen');

    if (action === 'say_thanks') {
      const senderId = String(body?.senderId || '').trim();
      const giftName = String(body?.giftName || 'gift').trim().slice(0, 60);
      const pendingId = typeof body?.pendingId === 'string' ? body.pendingId : null;
      const customText =
        typeof body?.text === 'string' && body.text.trim()
          ? body.text.trim().slice(0, 200)
          : `Thank you so much for the ${giftName}! 💖`;

      if (!senderId || senderId === user.id) {
        return NextResponse.json({ success: false, error: 'Invalid senderId' }, { status: 400 });
      }

      const messageId = crypto.randomUUID();
      await admin.from('messages').insert({
        id: messageId,
        sender_id: user.id,
        receiver_id: senderId,
        content: customText,
        status: 'sent',
        is_read: false,
      });

      const senderName = profile.username || profile.full_name || 'Someone';
      await broadcastToChannel(admin, `user_inbox_${senderId}`, 'new_message', {
        messageId,
        senderId: user.id,
        senderName,
        senderAvatar: profile.avatar_url || '',
        receiverId: senderId,
        content: customText,
      }).catch(() => {});

      if (pendingId) {
        await admin
          .from('pending_gift_animations')
          .update({ animation_seen_at: new Date().toISOString() })
          .eq('id', pendingId)
          .eq('recipient_id', user.id)
          .is('animation_seen_at', null);
      }

      return NextResponse.json({ success: true, messageId, sent: true });
    }

    // Default action: mark_seen
    const ids: string[] = Array.isArray(body?.ids)
      ? body.ids.filter((v: any) => typeof v === 'string' && v.trim())
      : typeof body?.id === 'string' && body.id.trim()
      ? [body.id.trim()]
      : [];

    const messageIds: string[] = Array.isArray(body?.messageIds)
      ? body.messageIds.filter((v: any) => typeof v === 'string' && v.trim())
      : typeof body?.messageId === 'string' && body.messageId.trim()
      ? [body.messageId.trim()]
      : [];

    const nowIso = new Date().toISOString();

    if (ids.length > 0) {
      await admin
        .from('pending_gift_animations')
        .update({ animation_seen_at: nowIso })
        .eq('recipient_id', user.id)
        .in('id', ids)
        .is('animation_seen_at', null);
    }

    if (messageIds.length > 0) {
      await admin
        .from('pending_gift_animations')
        .update({ animation_seen_at: nowIso })
        .eq('recipient_id', user.id)
        .in('message_id', messageIds)
        .is('animation_seen_at', null);
    }

    return NextResponse.json({ success: true, markedAt: nowIso });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
