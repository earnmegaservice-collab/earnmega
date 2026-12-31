import { NextResponse } from 'next/server';
import { getChatListContacts } from '@/lib/server/chatContacts';
import { loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';

/**
 * GET /api/pillar1/chats
 * Canonical server-side Chat List endpoint returning all 1-on-1 DM threads
 * (strictly obeying blocks & the 13-17 Teen Safe-Space Wall) with latest preview & unread count.
 */
export async function GET(req: Request) {
  try {
    const { admin, user, tier } = await loadMember(req, {
      requirePillar1: false,
      requireOnboarded: false,
    });

    const [contacts, recentRes] = await Promise.all([
      getChatListContacts(admin, user.id, tier),
      admin
        .from('messages')
        .select('id, sender_id, receiver_id, content, message_type, status, is_read, created_at')
        .or(`sender_id.eq.${user.id},receiver_id.eq.${user.id}`)
        .is('room_id', null)
        .is('group_id', null)
        .order('created_at', { ascending: false })
        .limit(500),
    ]);

    const stats = new Map<
      string,
      { lastMessageText: string; lastMessageTime: number; isFromMe: boolean; unreadCount: number }
    >();

    for (const m of (recentRes.data || []) as any[]) {
      const content = typeof m.content === 'string' ? m.content : '';
      if (content.startsWith('[CONNECTION_REQUEST:')) continue;
      const partnerId = m.sender_id === user.id ? m.receiver_id : m.sender_id;
      if (!partnerId) continue;

      const timeMs = new Date(m.created_at || 0).getTime();
      const existing = stats.get(partnerId) || {
        lastMessageText: '',
        lastMessageTime: 0,
        isFromMe: false,
        unreadCount: 0,
      };

      if (timeMs >= existing.lastMessageTime) {
        const cleanPreview = content.startsWith('[GIFT:')
          ? content.replace(/^\[GIFT:[^\]]+\]\s*/, '🎁 ')
          : content.replace(/^\[REPLY:[\s\S]*?\]\n\n/, '');
        existing.lastMessageText =
          cleanPreview ||
          (m.message_type === 'missed_call' || m.message_type === 'call_missed'
            ? '📞 Missed call'
            : 'Media message');
        existing.lastMessageTime = timeMs;
        existing.isFromMe = m.sender_id === user.id;
      }

      if (m.receiver_id === user.id && m.sender_id === partnerId && m.is_read === false && m.status !== 'read') {
        existing.unreadCount += 1;
      }

      stats.set(partnerId, existing);
    }

    const chats = contacts
      .map((c) => {
        const st = stats.get(c.id);
        return {
          ...c,
          lastMessageText: st?.lastMessageText || '',
          lastMessageTime: st?.lastMessageTime || 0,
          isFromMe: st?.isFromMe || false,
          unreadCount: st?.unreadCount || 0,
        };
      })
      .sort((a, b) => (b.lastMessageTime || 0) - (a.lastMessageTime || 0));

    return NextResponse.json(
      { success: true, count: chats.length, chats },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
