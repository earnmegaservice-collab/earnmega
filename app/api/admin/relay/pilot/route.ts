import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireMasterAdmin } from '@/lib/server/adminAuth';
import {
  broadcastToChannel,
  chatRoomChannelName,
  setAccountTypingAndPresence,
} from '@/lib/server/persona/actions';

export const dynamic = 'force-dynamic';

const PilotSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('typing'),
    relayId: z.string().uuid(),
    userId: z.string().uuid(),
    isTyping: z.boolean(),
  }),
  z.object({
    action: z.literal('presence'),
    relayId: z.string().uuid(),
    isOnline: z.boolean(),
  }),
  z.object({
    action: z.literal('react'),
    relayId: z.string().uuid(),
    userId: z.string().uuid(),
    messageId: z.string().uuid(),
    emoji: z.string().min(1).max(8),
  }),
  z.object({
    action: z.literal('save_note'),
    userId: z.string().uuid(),
    note: z.string().max(2000),
  }),
]);

export async function POST(req: Request) {
  const auth = await requireMasterAdmin(req);
  if (!auth.ok) return auth.response;
  const { admin } = auth;

  try {
    const parsed = PilotSchema.parse(await req.json());

    if (parsed.action === 'save_note') {
      const { data: existing } = await admin
        .from('admin_relay_notes')
        .select('id')
        .eq('user_id', parsed.userId)
        .maybeSingle();

      const nowIso = new Date().toISOString();
      if (existing?.id) {
        await admin
          .from('admin_relay_notes')
          .update({ note: parsed.note, updated_at: nowIso })
          .eq('id', existing.id);
      } else {
        await admin.from('admin_relay_notes').insert({
          user_id: parsed.userId,
          note: parsed.note,
          updated_at: nowIso,
        });
      }
      return NextResponse.json({ success: true, note: parsed.note });
    }

    // Verify relay account
    const { data: relay } = await admin
      .from('profiles')
      .select('id, persona_kind, email')
      .eq('id', parsed.relayId)
      .maybeSingle();

    const validRelay =
      relay &&
      (relay.persona_kind === 'admin_relay' ||
        String(relay.email || '').toLowerCase().endsWith('@relay.horpal.com'));
    if (!validRelay) {
      return NextResponse.json({ success: false, error: 'Invalid relay account.' }, { status: 400 });
    }

    if (parsed.action === 'typing') {
      await setAccountTypingAndPresence({
        admin,
        accountId: parsed.relayId,
        targetUserId: parsed.userId,
        isTyping: parsed.isTyping,
        durationMs: 7000,
        setOnline: true,
      });
      return NextResponse.json({ success: true, isTyping: parsed.isTyping });
    }

    if (parsed.action === 'presence') {
      const nowIso = new Date().toISOString();
      await admin
        .from('profiles')
        .update({
          is_online: parsed.isOnline,
          last_seen_at: nowIso,
          ...(parsed.isOnline ? {} : { typing_to_user_id: null, typing_until: null }),
        })
        .eq('id', parsed.relayId);

      return NextResponse.json({ success: true, isOnline: parsed.isOnline, last_seen_at: nowIso });
    }

    if (parsed.action === 'react') {
      await admin
        .from('message_reactions')
        .insert({
          message_id: parsed.messageId,
          user_id: parsed.relayId,
          emoji: parsed.emoji,
        })
        .then(() => {}, () => {});

      const payload = {
        messageId: parsed.messageId,
        userId: parsed.relayId,
        emoji: parsed.emoji,
      };
      await Promise.all([
        broadcastToChannel(admin, `user_inbox_${parsed.userId}`, 'message_reaction', payload),
        broadcastToChannel(admin, chatRoomChannelName(parsed.relayId, parsed.userId), 'message_reaction', payload),
      ]);
      return NextResponse.json({ success: true, emoji: parsed.emoji });
    }

    return NextResponse.json({ success: false, error: 'Unknown pilot action' }, { status: 400 });
  } catch (err: any) {
    console.error('[admin/relay/pilot] error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Relay pilot action failed.' },
      { status: 500 }
    );
  }
}
