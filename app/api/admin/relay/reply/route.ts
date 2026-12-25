import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireMasterAdmin } from '@/lib/server/adminAuth';
import { sendServerMessage } from '@/lib/server/persona/actions';

export const dynamic = 'force-dynamic';

const ReplySchema = z.object({
  relayId: z.string().uuid(),
  userId: z.string().uuid(),
  content: z.string().min(1).max(2000),
});

export async function POST(req: Request) {
  const auth = await requireMasterAdmin(req);
  if (!auth.ok) return auth.response;
  const { admin } = auth;

  try {
    const parsed = ReplySchema.parse(await req.json());
    const { data: relayProfile, error } = await admin
      .from('profiles')
      .select('id, username, full_name, avatar_url, persona_kind')
      .eq('id', parsed.relayId)
      .maybeSingle();

    if (error || !relayProfile || relayProfile.persona_kind !== 'admin_relay') {
      return NextResponse.json(
        { success: false, error: 'Selected account is not an admin relay account.' },
        { status: 400 }
      );
    }

    // Mark incoming messages read before replying
    await admin
      .from('messages')
      .update({ is_read: true, status: 'read' })
      .eq('sender_id', parsed.userId)
      .eq('receiver_id', parsed.relayId)
      .eq('is_read', false);

    const { messageId } = await sendServerMessage({
      admin,
      senderProfile: relayProfile,
      receiverId: parsed.userId,
      text: parsed.content.trim(),
      simulateTyping: false,
    });

    return NextResponse.json({
      success: true,
      message: {
        id: messageId,
        sender_id: parsed.relayId,
        receiver_id: parsed.userId,
        content: parsed.content.trim(),
        status: 'sent',
        is_read: false,
        created_at: new Date().toISOString(),
      },
    });
  } catch (err: any) {
    console.error('[admin/relay/reply] error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Could not send reply.' },
      { status: 500 }
    );
  }
}
