import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireMasterAdmin } from '@/lib/server/adminAuth';
import { acceptChatRequestAsAccount, broadcastToChannel } from '@/lib/server/persona/actions';

export const dynamic = 'force-dynamic';

const RequestSchema = z.object({
  action: z.enum(['accept', 'decline', 'accept_all']),
  requestId: z.string().uuid().optional(),
  relayId: z.string().uuid().optional(),
  requesterId: z.string().uuid().optional(),
});

export async function POST(req: Request) {
  const auth = await requireMasterAdmin(req);
  if (!auth.ok) return auth.response;
  const { admin } = auth;

  try {
    const parsed = RequestSchema.parse(await req.json());

    if (parsed.action === 'accept_all') {
      const { data: relays } = await admin
        .from('profiles')
        .select('id, username, full_name, avatar_url, persona_kind')
        .eq('persona_kind', 'admin_relay')
        .limit(200);

      const relayMap = new Map((relays || []).map((r) => [r.id, r]));
      const relayIds = Array.from(relayMap.keys());
      if (relayIds.length === 0) {
        return NextResponse.json({ success: true, accepted: 0 });
      }

      const { data: pending } = await admin
        .from('chat_requests')
        .select('id, sender_id, receiver_id')
        .eq('status', 'pending')
        .in('receiver_id', relayIds)
        .limit(100);

      let accepted = 0;
      for (const row of pending || []) {
        const relayProfile = relayMap.get(row.receiver_id);
        if (!relayProfile) continue;
        await acceptChatRequestAsAccount({
          admin,
          accepterProfile: relayProfile,
          requesterId: row.sender_id,
          isMutualMatch: false,
          sendOpener: false,
        });
        accepted += 1;
      }
      return NextResponse.json({ success: true, accepted });
    }

    if (!parsed.relayId || !parsed.requesterId) {
      return NextResponse.json(
        { success: false, error: 'relayId and requesterId are required.' },
        { status: 400 }
      );
    }

    const { data: relayProfile } = await admin
      .from('profiles')
      .select('id, username, full_name, avatar_url, persona_kind')
      .eq('id', parsed.relayId)
      .maybeSingle();

    if (!relayProfile || relayProfile.persona_kind !== 'admin_relay') {
      return NextResponse.json({ success: false, error: 'Invalid relay account.' }, { status: 400 });
    }

    if (parsed.action === 'accept') {
      await acceptChatRequestAsAccount({
        admin,
        accepterProfile: relayProfile,
        requesterId: parsed.requesterId,
        isMutualMatch: false,
        sendOpener: false,
      });
      return NextResponse.json({ success: true, status: 'accepted' });
    }

    // decline
    const q = admin
      .from('chat_requests')
      .update({ status: 'declined', updated_at: new Date().toISOString() })
      .eq('sender_id', parsed.requesterId)
      .eq('receiver_id', parsed.relayId);
    await (parsed.requestId ? q.eq('id', parsed.requestId) : q);

    await broadcastToChannel(admin, `user_inbox_${parsed.requesterId}`, 'connection_declined', {
      sender_id: parsed.requesterId,
      receiver_id: parsed.relayId,
    });

    return NextResponse.json({ success: true, status: 'declined' });
  } catch (err: any) {
    console.error('[admin/relay/request] error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Request action failed.' },
      { status: 500 }
    );
  }
}
