import { NextResponse } from 'next/server';
import { loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';

const ALLOWED_DURATIONS = new Set([30, 60, 120]);

async function buildPollResponse(admin: any, poll: any, viewerUserId: string) {
  const { data: votes } = await admin
    .from('live_stream_poll_votes')
    .select('option_id, user_id')
    .eq('poll_id', poll.id);

  const counts: Record<string, number> = {};
  const options = Array.isArray(poll.options) ? poll.options : [];
  for (const opt of options) {
    if (opt?.id) counts[String(opt.id)] = 0;
  }

  let votedOptionId: string | null = null;
  let totalVotes = 0;
  for (const v of votes || []) {
    const optId = String(v.option_id || '');
    if (optId) {
      counts[optId] = (counts[optId] || 0) + 1;
      totalVotes += 1;
    }
    if (v.user_id === viewerUserId) {
      votedOptionId = optId;
    }
  }

  const ended = !poll.is_active || new Date(poll.ends_at).getTime() <= Date.now();
  return {
    id: poll.id,
    streamId: poll.stream_id,
    question: poll.question,
    options,
    durationSeconds: poll.duration_seconds,
    endsAt: poll.ends_at,
    isActive: !ended,
    counts,
    totalVotes,
    votedOptionId,
  };
}

export async function GET(request: Request) {
  try {
    const { admin, user } = await loadMember(request);
    const { searchParams } = new URL(request.url);
    const streamId = searchParams.get('streamId')?.trim() || '';
    if (!streamId) {
      return NextResponse.json({ success: false, error: 'Missing streamId' }, { status: 400 });
    }

    const { data: poll } = await admin
      .from('live_stream_polls')
      .select('*')
      .eq('stream_id', streamId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!poll) {
      return NextResponse.json({ success: true, poll: null });
    }

    const summary = await buildPollResponse(admin, poll, user.id);
    return NextResponse.json({ success: true, poll: summary });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}

export async function POST(request: Request) {
  try {
    const { admin, user } = await loadMember(request);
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

    if (action === 'CREATE') {
      if (!isHost) {
        return NextResponse.json(
          { success: false, error: 'Only the host can launch a poll.' },
          { status: 403 }
        );
      }

      const question = typeof body?.question === 'string' ? body.question.trim().slice(0, 140) : '';
      const rawOptions = Array.isArray(body?.options) ? body.options : [];
      const cleanOptions = rawOptions
        .map((o: any, idx: number) => ({
          id: `opt_${idx + 1}`,
          text: String(typeof o === 'string' ? o : o?.text || '').trim().slice(0, 80),
        }))
        .filter((o: any) => o.text.length > 0)
        .slice(0, 4);

      if (!question || cleanOptions.length < 2) {
        return NextResponse.json(
          { success: false, error: 'Please provide a question and at least 2 options.' },
          { status: 400 }
        );
      }

      const durationSeconds = ALLOWED_DURATIONS.has(Number(body?.durationSeconds))
        ? Number(body.durationSeconds)
        : 60;
      const endsAt = new Date(Date.now() + durationSeconds * 1000).toISOString();

      await admin
        .from('live_stream_polls')
        .update({ is_active: false })
        .eq('stream_id', streamId)
        .eq('is_active', true);

      const { data: inserted, error: insErr } = await admin
        .from('live_stream_polls')
        .insert({
          stream_id: streamId,
          host_id: user.id,
          question,
          options: cleanOptions,
          duration_seconds: durationSeconds,
          ends_at: endsAt,
          is_active: true,
        })
        .select('*')
        .single();

      if (insErr || !inserted) {
        return NextResponse.json(
          { success: false, error: insErr?.message || 'Could not launch poll.' },
          { status: 500 }
        );
      }

      const summary = await buildPollResponse(admin, inserted, user.id);
      return NextResponse.json({ success: true, poll: summary });
    }

    if (action === 'VOTE') {
      const pollId = typeof body?.pollId === 'string' ? body.pollId.trim() : '';
      const optionId = typeof body?.optionId === 'string' ? body.optionId.trim() : '';
      if (!pollId || !optionId) {
        return NextResponse.json(
          { success: false, error: 'Missing pollId or optionId.' },
          { status: 400 }
        );
      }

      if (!isHost) {
        const { data: blockRow } = await admin
          .from('live_stream_moderation')
          .select('id')
          .eq('stream_id', streamId)
          .eq('user_id', user.id)
          .eq('action', 'block')
          .maybeSingle();

        if (blockRow) {
          return NextResponse.json(
            {
              success: false,
              code: 'BLOCKED_FROM_LIVE',
              error: "You've been blocked by the host from this live.",
            },
            { status: 403 }
          );
        }
      }

      const { data: poll } = await admin
        .from('live_stream_polls')
        .select('*')
        .eq('id', pollId)
        .eq('stream_id', streamId)
        .maybeSingle();

      if (!poll) {
        return NextResponse.json({ success: false, error: 'Poll not found.' }, { status: 404 });
      }
      if (!poll.is_active || new Date(poll.ends_at).getTime() <= Date.now()) {
        return NextResponse.json({ success: false, error: 'This poll has ended.' }, { status: 410 });
      }

      const validOpt = (Array.isArray(poll.options) ? poll.options : []).some(
        (o: any) => String(o?.id) === optionId
      );
      if (!validOpt) {
        return NextResponse.json({ success: false, error: 'Invalid poll option.' }, { status: 400 });
      }

      const { error: voteErr } = await admin.from('live_stream_poll_votes').insert({
        poll_id: pollId,
        stream_id: streamId,
        user_id: user.id,
        option_id: optionId,
      });

      if (voteErr) {
        if (voteErr.code === '23505') {
          const summary = await buildPollResponse(admin, poll, user.id);
          return NextResponse.json(
            { success: false, code: 'ALREADY_VOTED', error: 'You already voted in this poll.', poll: summary },
            { status: 409 }
          );
        }
        return NextResponse.json({ success: false, error: voteErr.message }, { status: 500 });
      }

      const summary = await buildPollResponse(admin, poll, user.id);
      return NextResponse.json({ success: true, poll: summary });
    }

    if (action === 'CLOSE') {
      if (!isHost) {
        return NextResponse.json(
          { success: false, error: 'Only the host can close a poll.' },
          { status: 403 }
        );
      }
      const pollId = typeof body?.pollId === 'string' ? body.pollId.trim() : '';
      let q = admin
        .from('live_stream_polls')
        .update({ is_active: false })
        .eq('stream_id', streamId);
      if (pollId) q = q.eq('id', pollId);
      await q;

      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ success: false, error: 'Unsupported action.' }, { status: 400 });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
