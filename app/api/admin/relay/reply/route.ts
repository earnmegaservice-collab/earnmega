import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireMasterAdmin } from '@/lib/server/adminAuth';
import { markIncomingMessagesSeen, sendServerMessage } from '@/lib/server/persona/actions';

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
      .select('id, username, full_name, avatar_url, persona_kind, email')
      .eq('id', parsed.relayId)
      .maybeSingle();

    const isRelay =
      relayProfile &&
      (relayProfile.persona_kind === 'admin_relay' ||
        String(relayProfile.email || '').toLowerCase().endsWith('@relay.horpal.com'));

    if (error || !isRelay) {
      return NextResponse.json(
        { success: false, error: 'Selected account is not an admin relay account.' },
        { status: 400 }
      );
    }

    // Mark incoming messages from real user as read + broadcast Seen ✓✓ & Online
    await markIncomingMessagesSeen(admin, parsed.relayId, parsed.userId);

    // Send strictly as sender_id = relayId, clearing live typing & triggering Web Push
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
        status: 'delivered',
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
