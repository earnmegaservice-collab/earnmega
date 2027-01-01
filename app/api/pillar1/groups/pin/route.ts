import { NextResponse } from 'next/server';
import { z } from 'zod';
import { broadcastMany, groupLiveChannelName } from '@/lib/server/persona/actions';
import { SafeSpaceError, loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const PinSchema = z.object({
  roomId: z.string().uuid(),
  messageId: z.string().uuid().nullable(),
});

export async function POST(req: Request) {
  try {
    const { admin, user, profile } = await loadMember(req, {
      requirePillar1: false,
      requireOnboarded: false,
    });
    const parsed = PinSchema.parse(await req.json());

    const [rpRes, rmRes, gmRes] = await Promise.all([
      admin
        .from('room_participants')
        .select('role, is_deleted')
        .eq('room_id', parsed.roomId)
        .eq('user_id', user.id)
        .maybeSingle(),
      admin.from('rooms').select('id, created_by, pinned_message_id').eq('id', parsed.roomId).maybeSingle(),
      admin.from('group_members').select('role').eq('group_id', parsed.roomId).eq('user_id', user.id).maybeSingle(),
    ]);

    const rm = rmRes.data;
    if (!rm) throw new SafeSpaceError(404, 'ROOM_NOT_FOUND', 'Group not found.');

    const roleStr = String(rpRes.data?.role || gmRes.data?.role || '').toLowerCase();
    const isAdmin =
      rm.created_by === user.id || roleStr === 'admin' || roleStr === 'owner';
    if (!isAdmin) {
      throw new SafeSpaceError(403, 'ADMIN_ONLY', 'Only group admins can pin or unpin messages.');
    }

    let pinnedMessage: any = null;
    if (parsed.messageId) {
      const { data: msg } = await admin
        .from('messages')
        .select('id, content, sender_id, sender_name, image_url, audio_url, message_type, created_at')
        .eq('id', parsed.messageId)
        .eq('room_id', parsed.roomId)
        .maybeSingle();
      if (!msg) {
        throw new SafeSpaceError(404, 'MESSAGE_NOT_FOUND', 'Message not found in this group.');
      }
      pinnedMessage = msg;
    }

    // Clear previous pinned flags cleanly
    if (rm.pinned_message_id && rm.pinned_message_id !== parsed.messageId) {
      await admin
        .from('messages')
        .update({ is_pinned: false })
        .eq('id', rm.pinned_message_id)
        .then(() => {}, () => {});
    }

    await admin
      .from('rooms')
      .update({ pinned_message_id: parsed.messageId })
      .eq('id', parsed.roomId);

    if (parsed.messageId) {
      await admin
        .from('messages')
        .update({ is_pinned: true })
        .eq('id', parsed.messageId)
        .then(() => {}, () => {});
    }

    const actorName = profile.username || profile.full_name || 'Admin';

    await broadcastMany([
      {
        topic: groupLiveChannelName(parsed.roomId),
        event: 'pinned_message_updated',
        payload: {
          roomId: parsed.roomId,
          pinnedMessageId: parsed.messageId,
          pinnedMessage,
          updatedBy: user.id,
          updatedByName: actorName,
        },
      },
    ]).catch(() => {});

    return NextResponse.json({
      success: true,
      pinnedMessageId: parsed.messageId,
      pinnedMessage,
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
