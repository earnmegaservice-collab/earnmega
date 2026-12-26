import { NextResponse } from 'next/server';
import { requireMasterAdmin } from '@/lib/server/adminAuth';
import { flagForCountry } from '@/lib/geoDetect';
import { fetchReconciledConnectionsForTargets } from '@/lib/server/persona/connectionRequests';

export const dynamic = 'force-dynamic';

function computeAgeFromProfile(p: any): number | null {
  if (p?.date_of_birth && /^\d{4}-\d{2}-\d{2}/.test(String(p.date_of_birth))) {
    const dob = String(p.date_of_birth);
    const y = Number(dob.slice(0, 4));
    const m = Number(dob.slice(5, 7));
    const d = Number(dob.slice(8, 10));
    const now = new Date();
    let age = now.getUTCFullYear() - y;
    if (now.getUTCMonth() + 1 < m || (now.getUTCMonth() + 1 === m && now.getUTCDate() < d)) age -= 1;
    if (Number.isFinite(age) && age >= 13 && age <= 110) return age;
  }
  const parsed = Number(p?.age);
  return Number.isFinite(parsed) && parsed >= 13 && parsed <= 110 ? parsed : null;
}

export async function GET(req: Request) {
  const auth = await requireMasterAdmin(req);
  if (!auth.ok) return auth.response;
  const { admin } = auth;

  try {
    const url = new URL(req.url);
    const selectedRelayId = url.searchParams.get('relayId') || '';
    const selectedUserId = url.searchParams.get('userId') || '';

    const { data: relays, error: relayErr } = await admin
      .from('profiles')
      .select('id, username, full_name, avatar_url, country_code, country_name, city, persona_seed_key, is_online, last_seen_at, email')
      .or('persona_kind.eq.admin_relay,email.ilike.%@relay.horpal.com')
      .order('persona_seed_key', { ascending: true })
      .limit(200);

    if (relayErr) {
      if (relayErr.code === '42703') {
        return NextResponse.json({
          success: true,
          migrationPending: true,
          threads: [],
          pendingRequests: [],
          messages: [],
          adminNote: '',
          unreadTotal: 0,
          pendingCount: 0,
        });
      }
      return NextResponse.json({ success: false, error: relayErr.message }, { status: 500 });
    }

    const relayList = relays || [];
    if (relayList.length === 0) {
      return NextResponse.json({
        success: true,
        threads: [],
        pendingRequests: [],
        messages: [],
        adminNote: '',
        unreadTotal: 0,
        pendingCount: 0,
      });
    }

    const relayMap = new Map<string, any>();
    const relayIds: string[] = [];
    for (const r of relayList) {
      relayMap.set(r.id, {
        ...r,
        is_online: Boolean(r.is_online),
        country_flag: flagForCountry(r.country_code),
      });
      relayIds.push(r.id);
    }

    // Fetch ALL DM messages AND unified reconciled pending/accepted requests across `messages` & optional `chat_requests`
    const [inMsgsRes, outMsgsRes, reconciled] = await Promise.all([
      admin
        .from('messages')
        .select('id, sender_id, receiver_id, content, message_type, is_read, status, created_at')
        .in('receiver_id', relayIds)
        .order('created_at', { ascending: false })
        .limit(500),
      admin
        .from('messages')
        .select('id, sender_id, receiver_id, content, message_type, is_read, status, created_at')
        .in('sender_id', relayIds)
        .order('created_at', { ascending: false })
        .limit(500),
      fetchReconciledConnectionsForTargets(admin, relayIds),
    ]);

    const allMsgs = [...(inMsgsRes.data || []), ...(outMsgsRes.data || [])]
      .filter((m) => typeof m?.content === 'string' && !m.content.startsWith('[CONNECTION_REQUEST:'))
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    // Build unique threads keyed by `${relayId}:${userId}`
    const threadMap = new Map<
      string,
      {
        key: string;
        relayId: string;
        userId: string;
        lastMessage: string;
        lastMessageAt: string;
        lastSenderIsRelay: boolean;
        unreadCount: number;
      }
    >();
    const otherUserIds = new Set<string>();

    for (const m of allMsgs) {
      const fromRelay = relayMap.has(m.sender_id);
      const toRelay = relayMap.has(m.receiver_id);
      if (fromRelay && toRelay) continue;
      const relayId = fromRelay ? m.sender_id : m.receiver_id;
      const userId = fromRelay ? m.receiver_id : m.sender_id;
      if (!relayId || !userId) continue;

      otherUserIds.add(userId);
      const key = `${relayId}:${userId}`;
      const existing = threadMap.get(key);
      const isUnread = !fromRelay && m.is_read === false && m.status !== 'read';
      if (!existing) {
        threadMap.set(key, {
          key,
          relayId,
          userId,
          lastMessage: m.content.startsWith('[GIFT:')
            ? m.content.replace(/^\[GIFT:[^\]]+\]\s*/, '🎁 ')
            : m.content,
          lastMessageAt: m.created_at,
          lastSenderIsRelay: fromRelay,
          unreadCount: isUnread ? 1 : 0,
        });
      } else if (isUnread) {
        existing.unreadCount += 1;
      }
    }

    // Also include freshly accepted relay connections even before the first DM is sent
    for (const pair of reconciled.acceptedPairs) {
      const key = `${pair.target_id}:${pair.user_id}`;
      otherUserIds.add(pair.user_id);
      if (!threadMap.has(key)) {
        threadMap.set(key, {
          key,
          relayId: pair.target_id,
          userId: pair.user_id,
          lastMessage: 'Connected — tap to send first message',
          lastMessageAt: pair.accepted_at,
          lastSenderIsRelay: false,
          unreadCount: 0,
        });
      }
    }

    const pendingReqsRaw = reconciled.pendingRequests;
    for (const r of pendingReqsRaw) {
      if (r.sender_id) otherUserIds.add(r.sender_id);
    }

    const userMap = new Map<string, any>();
    const userIdArr = Array.from(otherUserIds);
    if (userIdArr.length > 0) {
      const { data: users } = await admin
        .from('profiles')
        .select('id, username, full_name, avatar_url, country_code, country_name, city, age, date_of_birth, is_online, last_seen_at')
        .in('id', userIdArr.slice(0, 300));
      for (const u of users || []) {
        userMap.set(u.id, {
          ...u,
          age: computeAgeFromProfile(u),
          country_flag: flagForCountry(u.country_code),
        });
      }
    }

    const threads = Array.from(threadMap.values())
      .map((t) => ({
        ...t,
        relay: relayMap.get(t.relayId) || { id: t.relayId, username: 'relay' },
        user: userMap.get(t.userId) || { id: t.userId, username: 'User', full_name: 'Member' },
      }))
      .sort((a, b) => new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime());

    const pendingRequests = pendingReqsRaw.map((r) => ({
      id: r.id,
      sender_id: r.sender_id,
      receiver_id: r.receiver_id,
      is_spark: Boolean(r.is_spark),
      created_at: r.created_at,
      sender: userMap.get(r.sender_id) || { id: r.sender_id, username: 'User', full_name: 'Member' },
      relay: relayMap.get(r.receiver_id) || { id: r.receiver_id, username: 'relay' },
    }));

    let threadMessages: any[] = [];
    let adminNote = '';
    if (
      selectedRelayId &&
      selectedUserId &&
      relayMap.has(selectedRelayId) &&
      /^[0-9a-f-]{36}$/i.test(selectedUserId)
    ) {
      const [{ data: msgs }, { data: noteRow }] = await Promise.all([
        admin
          .from('messages')
          .select('id, sender_id, receiver_id, content, message_type, is_read, status, created_at')
          .or(
            `and(sender_id.eq.${selectedUserId},receiver_id.eq.${selectedRelayId}),and(sender_id.eq.${selectedRelayId},receiver_id.eq.${selectedUserId})`
          )
          .order('created_at', { ascending: true })
          .limit(150),
        admin
          .from('admin_relay_notes')
          .select('note')
          .eq('user_id', selectedUserId)
          .maybeSingle(),
      ]);

      threadMessages = (msgs || []).filter(
        (m) => typeof m?.content === 'string' && !m.content.startsWith('[CONNECTION_REQUEST:')
      );
      adminNote = String(noteRow?.note || '');

      // Mark incoming messages from real user to relay as read
      await admin
        .from('messages')
        .update({ is_read: true, status: 'read' })
        .eq('sender_id', selectedUserId)
        .eq('receiver_id', selectedRelayId)
        .eq('is_read', false);
    }

    const unreadTotal = threads.reduce((s, t) => s + t.unreadCount, 0);

    return NextResponse.json({
      success: true,
      threads,
      pendingRequests,
      messages: threadMessages,
      adminNote,
      unreadTotal,
      pendingCount: pendingRequests.length,
    });
  } catch (err: any) {
    console.error('[admin/relay/inbox] error:', err);
    return NextResponse.json({ success: false, error: err?.message || 'Failed to load inbox.' }, { status: 500 });
  }
}
