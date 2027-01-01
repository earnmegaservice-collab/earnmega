import { NextResponse } from 'next/server';
import { loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';
import { assertNotMuted } from '@/lib/server/userGuards';

export const dynamic = 'force-dynamic';

const MAX_COMMENT_LENGTH = 400;

/**
 * POST /api/pillar1/live/messages
 * Server-enforced live chat sender:
 * - Host is NEVER blocked by Lock Chat, Slow Mode, Mute, or Block.
 * - Viewers are checked against live_stream_moderation (block / mute),
 *   live_streams.is_chat_locked, and live_streams.slow_mode_seconds.
 */
export async function POST(request: Request) {
  try {
    const { admin, user, profile } = await loadMember(request);
    const mutedResp = await assertNotMuted(admin, user.id);
    if (mutedResp) return mutedResp;
    const body = await request.json().catch(() => ({}));
    const streamId = typeof body?.streamId === 'string' ? body.streamId.trim() : '';
    const content = typeof body?.content === 'string' ? body.content.trim() : '';

    if (!streamId) {
      return NextResponse.json({ success: false, error: 'Missing streamId' }, { status: 400 });
    }
    if (!content) {
      return NextResponse.json({ success: false, error: 'Message cannot be empty' }, { status: 400 });
    }
    if (content.length > MAX_COMMENT_LENGTH) {
      return NextResponse.json(
        { success: false, error: `Message must be ${MAX_COMMENT_LENGTH} characters or fewer.` },
        { status: 400 }
      );
    }

    const { data: stream, error: streamErr } = await admin
      .from('live_streams')
      .select('id, host_id, is_chat_locked, slow_mode_seconds, is_live, status')
      .eq('id', streamId)
      .maybeSingle();

    if (streamErr || !stream) {
      return NextResponse.json({ success: false, error: 'Live stream not found.' }, { status: 404 });
    }
    if (stream.is_live === false || stream.status === 'ended') {
      return NextResponse.json({ success: false, error: 'This live stream has ended.' }, { status: 410 });
    }

    const isHost = stream.host_id === user.id;

    // Non-host enforcement: Block -> Mute -> Viewers-Only Chat Lock -> Slow Mode
    if (!isHost) {
      const { data: modRows } = await admin
        .from('live_stream_moderation')
        .select('action')
        .eq('stream_id', streamId)
        .eq('user_id', user.id);

      const hasBlock = (modRows || []).some((r: any) => r.action === 'block');
      if (hasBlock) {
        return NextResponse.json(
          {
            success: false,
            code: 'BLOCKED_FROM_LIVE',
            error: "You've been blocked by the host from this live.",
          },
          { status: 403 }
        );
      }

      const hasMute = (modRows || []).some((r: any) => r.action === 'mute');
      if (hasMute) {
        return NextResponse.json(
          {
            success: false,
            code: 'MUTED_IN_LIVE',
            error: 'You are muted by the host in this live.',
          },
          { status: 403 }
        );
      }

      if (stream.is_chat_locked === true) {
        return NextResponse.json(
          {
            success: false,
            code: 'CHAT_LOCKED',
            error: 'Chat is locked by the host.',
          },
          { status: 403 }
        );
      }

      const slowSeconds = Number(stream.slow_mode_seconds || 0);
      if (slowSeconds > 0) {
        const { data: lastComment } = await admin
          .from('live_comments')
          .select('created_at')
          .eq('stream_id', streamId)
          .eq('user_id', user.id)
          .eq('is_system', false)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (lastComment?.created_at) {
          const elapsedSec = (Date.now() - new Date(lastComment.created_at).getTime()) / 1000;
          if (elapsedSec < slowSeconds) {
            const retryAfterSeconds = Math.max(1, Math.ceil(slowSeconds - elapsedSec));
            return NextResponse.json(
              {
                success: false,
                code: 'SLOW_MODE',
                retryAfterSeconds,
                error: `Slow mode is active. Wait ${retryAfterSeconds}s before chatting again.`,
              },
              { status: 429 }
            );
          }
        }
      }
    }

    const firstPhoto =
      Array.isArray(profile?.profile_photos) && profile.profile_photos.length > 0
        ? String(profile.profile_photos[0])
        : null;
    const username =
      profile?.username || profile?.full_name || user.email?.split('@')[0] || 'Member';
    const avatarUrl = profile?.avatar_url || firstPhoto || null;
    const isVip = Boolean(
      profile?.is_vip || String(profile?.subscription_tier || '').toLowerCase() === 'premium'
    );

    const { data: comment, error: insertErr } = await admin
      .from('live_comments')
      .insert({
        stream_id: streamId,
        user_id: user.id,
        username,
        avatar_url: avatarUrl,
        content,
        is_system: false,
        is_vip: isVip,
      })
      .select('*')
      .single();

    if (insertErr) {
      return NextResponse.json(
        { success: false, error: insertErr.message || 'Could not send message.' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      comment,
      isHost,
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
