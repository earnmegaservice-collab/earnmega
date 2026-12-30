import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireMasterAdmin } from '@/lib/server/adminAuth';
import { generateAdminRelayDraft, type ChatTurn } from '@/lib/ai/personaEngine';

export const dynamic = 'force-dynamic';

const DraftSchema = z.object({
  relayId: z.string().uuid(),
  userId: z.string().uuid(),
  mode: z.enum(['normal', 'gift_nudge', 'gift_excuse']).optional().default('normal'),
});

export async function POST(req: Request) {
  const auth = await requireMasterAdmin(req);
  if (!auth.ok) return auth.response;
  const { admin } = auth;

  try {
    const parsed = DraftSchema.parse(await req.json());
    const [relayRes, userRes, msgsRes] = await Promise.all([
      admin.from('profiles').select('*').eq('id', parsed.relayId).maybeSingle(),
      admin
        .from('profiles')
        .select('id, full_name, username, city, country_name, bio, interests, age_tier, intent')
        .eq('id', parsed.userId)
        .maybeSingle(),
      admin
        .from('messages')
        .select('sender_id, content, created_at')
        .or(
          `and(sender_id.eq.${parsed.userId},receiver_id.eq.${parsed.relayId}),and(sender_id.eq.${parsed.relayId},receiver_id.eq.${parsed.userId})`
        )
        .order('created_at', { ascending: false })
        .limit(14),
    ]);

    if (!relayRes.data || relayRes.data.persona_kind !== 'admin_relay') {
      return NextResponse.json({ success: false, error: 'Relay account not found.' }, { status: 404 });
    }

    const history: ChatTurn[] = [...(msgsRes.data || [])]
      .reverse()
      .filter((m) => typeof m.content === 'string' && !m.content.startsWith('[CONNECTION_REQUEST:'))
      .map((m) => ({
        role: m.sender_id === parsed.relayId ? 'assistant' : 'user',
        content: m.content,
      }));

    const draft = await generateAdminRelayDraft({
      relayProfile: relayRes.data,
      userProfile: userRes.data || { id: parsed.userId },
      history,
      mode: parsed.mode,
    });

    return NextResponse.json({ success: true, draft });
  } catch (err: any) {
    console.error('[admin/relay/draft] error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Could not generate draft.' },
      { status: 500 }
    );
  }
}
