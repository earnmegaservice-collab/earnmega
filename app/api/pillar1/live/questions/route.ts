import { NextResponse } from 'next/server';
import { loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const { admin } = await loadMember(request);
    const { searchParams } = new URL(request.url);
    const streamId = searchParams.get('streamId')?.trim() || '';
    if (!streamId) {
      return NextResponse.json({ success: false, error: 'Missing streamId' }, { status: 400 });
    }

    const { data: questions, error } = await admin
      .from('live_stream_questions')
      .select('id, stream_id, user_id, username, avatar_url, question, is_spotlighted, is_answered, created_at')
      .eq('stream_id', streamId)
      .eq('is_answered', false)
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) {
      return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }

    const list = questions || [];
    const spotlight = list.find((q: any) => q.is_spotlighted) || null;
    return NextResponse.json({ success: true, questions: list, spotlight });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}

export async function POST(request: Request) {
  try {
    const { admin, user, profile } = await loadMember(request);
    const body = await request.json().catch(() => ({}));
    const action = String(body?.action || '').toUpperCase();
    const streamId = typeof body?.streamId === 'string' ? body.streamId.trim() : '';

    if (!streamId || !action) {
      return NextResponse.json(
        { success: false, error: 'Missing streamId or action' },
        { status: 400 }
      );
    }

    const { data: stream, error: streamErr } = await admin
      .from('live_streams')
      .select('id, host_id')
      .eq('id', streamId)
      .maybeSingle();

    if (streamErr || !stream) {
      return NextResponse.json({ success: false, error: 'Live stream not found.' }, { status: 404 });
    }
    const isHost = stream.host_id === user.id;

    if (action === 'ASK') {
      const questionText =
        typeof body?.question === 'string' ? body.question.trim().slice(0, 240) : '';
      if (!questionText) {
        return NextResponse.json(
          { success: false, error: 'Please enter a question.' },
          { status: 400 }
        );
      }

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
      }

      const firstPhoto =
        Array.isArray(profile?.profile_photos) && profile.profile_photos.length > 0
          ? String(profile.profile_photos[0])
          : null;
      const username =
        profile?.username || profile?.full_name || user.email?.split('@')[0] || 'Viewer';
      const avatarUrl = profile?.avatar_url || firstPhoto || null;

      const { data: row, error: insErr } = await admin
        .from('live_stream_questions')
        .insert({
          stream_id: streamId,
          user_id: user.id,
          username,
          avatar_url: avatarUrl,
          question: questionText,
          is_spotlighted: false,
          is_answered: false,
        })
        .select('*')
        .single();

      if (insErr) {
        return NextResponse.json({ success: false, error: insErr.message }, { status: 500 });
      }
      return NextResponse.json({ success: true, question: row });
    }

    if (!isHost) {
      return NextResponse.json(
        { success: false, error: 'Only the host can spotlight or dismiss questions.' },
        { status: 403 }
      );
    }

    const questionId = typeof body?.questionId === 'string' ? body.questionId.trim() : '';

    if (action === 'SPOTLIGHT') {
      if (!questionId) {
        return NextResponse.json({ success: false, error: 'Missing questionId' }, { status: 400 });
      }
      await admin
        .from('live_stream_questions')
        .update({ is_spotlighted: false })
        .eq('stream_id', streamId)
        .eq('is_spotlighted', true);

      const { data: updated, error: updErr } = await admin
        .from('live_stream_questions')
        .update({ is_spotlighted: true, is_answered: false })
        .eq('id', questionId)
        .eq('stream_id', streamId)
        .select('*')
        .single();

      if (updErr) {
        return NextResponse.json({ success: false, error: updErr.message }, { status: 500 });
      }
      return NextResponse.json({ success: true, spotlight: updated });
    }

    if (action === 'DISMISS') {
      if (questionId) {
        await admin
          .from('live_stream_questions')
          .update({ is_spotlighted: false, is_answered: true })
          .eq('id', questionId)
          .eq('stream_id', streamId);
      } else {
        await admin
          .from('live_stream_questions')
          .update({ is_spotlighted: false })
          .eq('stream_id', streamId)
          .eq('is_spotlighted', true);
      }
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ success: false, error: 'Unsupported action.' }, { status: 400 });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
