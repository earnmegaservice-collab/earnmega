import { NextResponse } from 'next/server';
import { z } from 'zod';
import { broadcastMany, groupLiveChannelName } from '@/lib/server/persona/actions';
import { SafeSpaceError, loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const MetaActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('toggle_mute'),
    roomId: z.string().uuid(),
    muted: z.boolean(),
  }),
  z.object({
    action: z.literal('mark_read'),
    roomId: z.string().uuid(),
  }),
  z.object({
    action: z.literal('toggle_reaction'),
    roomId: z.string().uuid(),
    messageId: z.string().uuid(),
    emoji: z.string().trim().min(1).max(16),
  }),
]);

export async function POST(req: Request) {
  try {
    const { admin, user, profile } = await loadMember(req, {
      requirePillar1: false,
      requireOnboarded: false,
    });
    const parsed = MetaActionSchema.parse(await req.json());

    if (parsed.action === 'toggle_mute') {
      await admin
        .from('room_participants')
        .update({ is_muted: parsed.muted })
        .eq('room_id', parsed.roomId)
        .eq('user_id', user.id);

      const { data: room } = await admin
        .from('rooms')
        .select('muted_by')
        .eq('id', parsed.roomId)
        .maybeSingle();

      const currentMuted: string[] = Array.isArray(room?.muted_by)
        ? room.muted_by.map((x: any) => String(x))
        : [];
      const nextSet = new Set(currentMuted);
      if (parsed.muted) nextSet.add(user.id);
      else nextSet.delete(user.id);

      await admin
        .from('rooms')
        .update({ muted_by: Array.from(nextSet) })
        .eq('id', parsed.roomId);

      return NextResponse.json({ success: true, muted: parsed.muted });
    }

    if (parsed.action === 'mark_read') {
      const nowIso = new Date().toISOString();
      await admin
        .from('room_participants')
        .update({ last_read_at: nowIso })
        .eq('room_id', parsed.roomId)
        .eq('user_id', user.id);

      // Compute count of distinct members who have read recently (for Seen by N)
      const { data: readers } = await admin
        .from('room_participants')
        .select('user_id, last_read_at')
        .eq('room_id', parsed.roomId);

      const seenCount = (readers || []).filter(
        (r: any) => r.user_id !== user.id && r.last_read_at
      ).length + 1;

      await broadcastMany([
        {
          topic: groupLiveChannelName(parsed.roomId),
          event: 'group_read_receipt',
          payload: {
            roomId: parsed.roomId,
            userId: user.id,
            lastReadAt: nowIso,
            seenCount,
          },
        },
      ]).catch(() => {});

      return NextResponse.json({ success: true, lastReadAt: nowIso, seenCount });
    }

    if (parsed.action === 'toggle_reaction') {
      const { data: msg } = await admin
        .from('messages')
        .select('id, reactions')
        .eq('id', parsed.messageId)
        .eq('room_id', parsed.roomId)
        .maybeSingle();

      if (!msg) throw new SafeSpaceError(404, 'MESSAGE_NOT_FOUND', 'Message not found.');

      const current: Record<string, string[]> =
        msg.reactions && typeof msg.reactions === 'object' && !Array.isArray(msg.reactions)
          ? { ...(msg.reactions as Record<string, string[]>) }
          : {};

      const list = new Set<string>(
        Array.isArray(current[parsed.emoji]) ? current[parsed.emoji].map(String) : []
      );
      if (list.has(user.id)) list.delete(user.id);
      else list.add(user.id);

      if (list.size === 0) delete current[parsed.emoji];
      else current[parsed.emoji] = Array.from(list);

      await admin
        .from('messages')
        .update({ reactions: current })
        .eq('id', parsed.messageId);

      // Best-effort sync to legacy message_reactions table too
      if (list.has(user.id)) {
        await admin
          .from('message_reactions')
          .upsert({ message_id: parsed.messageId, user_id: user.id, emoji: parsed.emoji })
          .then(() => {}, () => {});
      } else {
        await admin
          .from('message_reactions')
          .delete()
          .eq('message_id', parsed.messageId)
          .eq('user_id', user.id)
          .eq('emoji', parsed.emoji)
          .then(() => {}, () => {});
      }

      await broadcastMany([
        {
          topic: groupLiveChannelName(parsed.roomId),
          event: 'message_reaction',
          payload: {
            roomId: parsed.roomId,
            messageId: parsed.messageId,
            reactions: current,
            emoji: parsed.emoji,
            userId: user.id,
            userName: profile.username || profile.full_name || 'Member',
          },
        },
      ]).catch(() => {});

      return NextResponse.json({ success: true, reactions: current });
    }

    return NextResponse.json({ success: false }, { status: 400 });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
