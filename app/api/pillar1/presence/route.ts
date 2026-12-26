import { NextResponse } from 'next/server';
import { getServiceRoleClient, resolveAuthedUser } from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';

/**
 * GET /api/pillar1/presence?partnerIds=uuid1,uuid2&activePartnerId=uuid
 * Lightweight 3-second mobile fallback sync returning fresh Online/Offline, Last Seen,
 * live `typing_to_user_id`/`typing_until`, plus active-thread message & read-receipt status.
 */
export async function GET(req: Request) {
  try {
    const admin = getServiceRoleClient();
    const user = await resolveAuthedUser(req, admin);
    const url = new URL(req.url);
    const rawIds = (url.searchParams.get('partnerIds') || '')
      .split(',')
      .map((s) => s.trim())
      .filter((s) => /^[0-9a-f-]{36}$/i.test(s))
      .slice(0, 60);
    const activePartnerId = (url.searchParams.get('activePartnerId') || '').trim();
    const validActivePartner = /^[0-9a-f-]{36}$/i.test(activePartnerId) ? activePartnerId : null;

    if (validActivePartner && !rawIds.includes(validActivePartner)) {
      rawIds.push(validActivePartner);
    }

    const nowMs = Date.now();
    const presence: Record<
      string,
      {
        is_online: boolean;
        last_seen_at: string | null;
        ghost_mode: boolean;
        is_typing: boolean;
        typing_until: string | null;
      }
    > = {};

    if (rawIds.length > 0) {
      const { data: rows } = await admin
        .from('profiles')
        .select('id, is_online, last_seen_at, ghost_mode, ghost_mode_enabled, typing_to_user_id, typing_until, persona_kind')
        .in('id', rawIds);

      for (const r of rows || []) {
        const ghost = Boolean(r.ghost_mode || r.ghost_mode_enabled);
        const lastSeenMs = r.last_seen_at ? new Date(r.last_seen_at).getTime() : 0;
        const recentActivity = Number.isFinite(lastSeenMs) && nowMs - lastSeenMs <= 2 * 60 * 1000;
        const online = !ghost && (Boolean(r.is_online) || (!r.persona_kind && recentActivity));
        const typingUntilMs = r.typing_until ? new Date(r.typing_until).getTime() : 0;
        const isTyping =
          r.typing_to_user_id === user.id &&
          Number.isFinite(typingUntilMs) &&
          typingUntilMs > nowMs;

        presence[r.id] = {
          is_online: online,
          last_seen_at: ghost ? null : r.last_seen_at || null,
          ghost_mode: ghost,
          is_typing: isTyping,
          typing_until: isTyping ? r.typing_until : null,
        };
      }
    }

    let recentMessages: any[] = [];
    if (validActivePartner) {
      const { data: msgs } = await admin
        .from('messages')
        .select('id, sender_id, receiver_id, content, image_url, audio_url, message_type, status, is_read, reply_to_id, created_at')
        .or(
          `and(sender_id.eq.${user.id},receiver_id.eq.${validActivePartner}),and(sender_id.eq.${validActivePartner},receiver_id.eq.${user.id})`
        )
        .order('created_at', { ascending: false })
        .limit(20);

      recentMessages = (msgs || [])
        .reverse()
        .filter((m) => typeof m?.content !== 'string' || !m.content.startsWith('[CONNECTION_REQUEST:'));
    }

    return NextResponse.json(
      { success: true, presence, recentMessages },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch {
    return NextResponse.json({ success: false }, { status: 401 });
  }
}

/**
 * POST /api/pillar1/presence
 * Accepts normal fetch AND `navigator.sendBeacon` (text/plain or application/json)
 * to mark the authenticated user Online on focus/activity and Offline on visibilitychange/pagehide.
 */
export async function POST(req: Request) {
  try {
    const admin = getServiceRoleClient();
    const rawText = await req.text().catch(() => '');
    let body: any = {};
    if (rawText) {
      try {
        body = JSON.parse(rawText);
      } catch {
        body = {};
      }
    }

    let userId: string | null = null;
    try {
      const authed = await resolveAuthedUser(req, admin);
      userId = authed.id;
    } catch {
      // Fallback for sendBeacon with explicit access_token in body
      if (typeof body?.accessToken === 'string' && body.accessToken.length > 20) {
        const { data } = await admin.auth.getUser(body.accessToken);
        if (data?.user?.id) userId = data.user.id;
      }
    }

    if (!userId) {
      return NextResponse.json({ success: false }, { status: 401 });
    }

    const isOnline = body?.isOnline !== false;
    const nowIso = new Date().toISOString();
    const updatePayload: Record<string, any> = {
      is_online: isOnline,
      last_seen_at: nowIso,
    };

    if (typeof body?.typingToUserId === 'string' && /^[0-9a-f-]{36}$/i.test(body.typingToUserId)) {
      if (body.isTyping) {
        updatePayload.typing_to_user_id = body.typingToUserId;
        updatePayload.typing_until = new Date(Date.now() + 5500).toISOString();
      } else {
        updatePayload.typing_to_user_id = null;
        updatePayload.typing_until = null;
      }
    } else if (!isOnline) {
      updatePayload.typing_to_user_id = null;
      updatePayload.typing_until = null;
    }

    await admin.from('profiles').update(updatePayload).eq('id', userId);
    return NextResponse.json({ success: true, is_online: isOnline, last_seen_at: nowIso });
  } catch {
    return NextResponse.json({ success: false }, { status: 500 });
  }
}
