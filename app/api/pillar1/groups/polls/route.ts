import { NextResponse } from 'next/server';
import { z } from 'zod';
import { broadcastMany, groupLiveChannelName } from '@/lib/server/persona/actions';
import { SafeSpaceError, loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const CreatePollSchema = z.object({
  roomId: z.string().uuid(),
  question: z.string().trim().min(2).max(240),
  options: z.array(z.string().trim().min(1).max(120)).min(2).max(8),
  allowMultiple: z.boolean().optional().default(false),
});

const VotePollSchema = z.object({
  pollId: z.string().uuid(),
  roomId: z.string().uuid(),
  optionIndex: z.number().int().min(0).max(7),
});

async function assertGroupMember(admin: any, roomId: string, userId: string) {
  const [rpRes, rmRes, gmRes] = await Promise.all([
    admin
      .from('room_participants')
      .select('role, is_deleted')
      .eq('room_id', roomId)
      .eq('user_id', userId)
      .maybeSingle(),
    admin.from('rooms').select('id, created_by, is_locked, only_admins_can_send').eq('id', roomId).maybeSingle(),
    admin.from('group_members').select('role').eq('group_id', roomId).eq('user_id', userId).maybeSingle(),
  ]);
  const rm = rmRes.data;
  const rp = rpRes.data;
  const gm = gmRes.data;
  const isCreator = rm && rm.created_by === userId;
  const isMember = isCreator || (rp && rp.is_deleted !== true) || Boolean(gm);
  if (!isMember) {
    throw new SafeSpaceError(403, 'NOT_GROUP_MEMBER', 'You are not a member of this group.');
  }
  const roleStr = String(rp?.role || gm?.role || '').toLowerCase();
  const isAdmin = isCreator || roleStr === 'admin' || roleStr === 'owner';
  return { rm, isAdmin };
}

function hydratePoll(poll: any, votes: any[], currentUserId: string) {
  const opts: string[] = Array.isArray(poll.options) ? poll.options : [];
  const counts = opts.map(() => 0);
  const myVotes: number[] = [];
  const votersByOption: string[][] = opts.map(() => []);

  for (const v of votes) {
    const idx = Number(v.option_index);
    if (idx >= 0 && idx < counts.length) {
      counts[idx] += 1;
      votersByOption[idx].push(String(v.user_id));
      if (String(v.user_id) === currentUserId) myVotes.push(idx);
    }
  }

  return {
    id: poll.id,
    room_id: poll.room_id,
    message_id: poll.message_id,
    created_by: poll.created_by,
    question: poll.question,
    options: opts,
    allow_multiple: Boolean(poll.allow_multiple),
    is_closed: Boolean(poll.is_closed),
    created_at: poll.created_at,
    counts,
    total_votes: votes.length,
    my_votes: myVotes,
    voters_by_option: votersByOption,
  };
}

export async function GET(req: Request) {
  try {
    const { admin, user } = await loadMember(req, {
      requirePillar1: false,
      requireOnboarded: false,
    });
    const url = new URL(req.url);
    const roomId = url.searchParams.get('roomId') || '';
    if (!/^[0-9a-f-]{36}$/i.test(roomId)) {
      throw new SafeSpaceError(400, 'INVALID_ROOM', 'Valid roomId is required.');
    }

    await assertGroupMember(admin, roomId, user.id);

    const { data: polls, error } = await admin
      .from('group_polls')
      .select('*')
      .eq('room_id', roomId)
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) throw new SafeSpaceError(500, 'DB_ERROR', 'Could not load polls.');
    const pollIds = (polls || []).map((p: any) => p.id);
    const { data: votes } = pollIds.length
      ? await admin.from('group_poll_votes').select('*').in('poll_id', pollIds)
      : { data: [] };

    const votesByPoll = new Map<string, any[]>();
    for (const v of votes || []) {
      const pid = String((v as any).poll_id);
      const list = votesByPoll.get(pid) || [];
      list.push(v);
      votesByPoll.set(pid, list);
    }

    const hydrated = (polls || []).map((p: any) =>
      hydratePoll(p, votesByPoll.get(String(p.id)) || [], user.id)
    );

    return NextResponse.json({ success: true, polls: hydrated });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}

export async function POST(req: Request) {
  try {
    const { admin, user, profile } = await loadMember(req, {
      requirePillar1: false,
      requireOnboarded: false,
    });
    const parsed = CreatePollSchema.parse(await req.json());
    const { rm, isAdmin } = await assertGroupMember(admin, parsed.roomId, user.id);
    if ((rm?.is_locked || rm?.only_admins_can_send) && !isAdmin) {
      throw new SafeSpaceError(403, 'GROUP_LOCKED', 'Only admins can post polls right now.');
    }

    const msgId = crypto.randomUUID();
    const pollId = crypto.randomUUID();
    const nowIso = new Date().toISOString();
    const senderName = profile.username || profile.full_name || 'Member';
    const senderAvatar = profile.avatar_url || null;

    const cleanOptions = parsed.options.map((o) => o.trim()).filter(Boolean);
    const pollMetadata = {
      poll_id: pollId,
      question: parsed.question,
      options: cleanOptions,
      allow_multiple: parsed.allowMultiple,
    };

    const { error: msgErr } = await admin.from('messages').insert({
      id: msgId,
      room_id: parsed.roomId,
      sender_id: user.id,
      receiver_id: null,
      content: parsed.question,
      message_type: 'poll',
      status: 'sent',
      is_read: false,
      metadata: pollMetadata,
      sender_name: senderName,
      sender_avatar: senderAvatar,
      created_at: nowIso,
    });

    if (msgErr) {
      console.error('[groups/polls] message insert error:', msgErr);
      throw new SafeSpaceError(500, 'DB_ERROR', 'Could not create poll message.');
    }

    const { data: pollRow, error: pollErr } = await admin
      .from('group_polls')
      .insert({
        id: pollId,
        room_id: parsed.roomId,
        message_id: msgId,
        created_by: user.id,
        question: parsed.question,
        options: cleanOptions,
        allow_multiple: parsed.allowMultiple,
        is_closed: false,
        created_at: nowIso,
      })
      .select('*')
      .single();

    if (pollErr || !pollRow) {
      console.error('[groups/polls] poll insert error:', pollErr);
      throw new SafeSpaceError(500, 'DB_ERROR', 'Could not save poll.');
    }

    const hydrated = hydratePoll(pollRow, [], user.id);

    const broadcastPayload = {
      id: msgId,
      messageId: msgId,
      roomId: parsed.roomId,
      room_id: parsed.roomId,
      senderId: user.id,
      sender_id: user.id,
      senderName,
      sender_name: senderName,
      senderAvatar,
      sender_avatar: senderAvatar,
      content: parsed.question,
      text: parsed.question,
      messageType: 'poll',
      message_type: 'poll',
      metadata: pollMetadata,
      poll: hydrated,
      created_at: nowIso,
      status: 'sent',
    };

    await broadcastMany([
      {
        topic: groupLiveChannelName(parsed.roomId),
        event: 'new_message',
        payload: broadcastPayload,
      },
      {
        topic: groupLiveChannelName(parsed.roomId),
        event: 'poll_updated',
        payload: { poll: hydrated, roomId: parsed.roomId },
      },
    ]).catch(() => {});

    return NextResponse.json({ success: true, poll: hydrated, messageId: msgId });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const { admin, user } = await loadMember(req, {
      requirePillar1: false,
      requireOnboarded: false,
    });
    const parsed = VotePollSchema.parse(await req.json());
    await assertGroupMember(admin, parsed.roomId, user.id);

    const { data: pollRow, error: pollFetchErr } = await admin
      .from('group_polls')
      .select('*')
      .eq('id', parsed.pollId)
      .eq('room_id', parsed.roomId)
      .maybeSingle();

    if (pollFetchErr || !pollRow) {
      throw new SafeSpaceError(404, 'POLL_NOT_FOUND', 'Poll not found.');
    }
    if (pollRow.is_closed) {
      throw new SafeSpaceError(400, 'POLL_CLOSED', 'This poll is closed.');
    }
    const opts = Array.isArray(pollRow.options) ? pollRow.options : [];
    if (parsed.optionIndex < 0 || parsed.optionIndex >= opts.length) {
      throw new SafeSpaceError(400, 'INVALID_OPTION', 'Invalid poll option.');
    }

    const { data: existingMyVotes } = await admin
      .from('group_poll_votes')
      .select('id, option_index')
      .eq('poll_id', parsed.pollId)
      .eq('user_id', user.id);

    const existingSame = (existingMyVotes || []).find(
      (v: any) => Number(v.option_index) === parsed.optionIndex
    );

    if (existingSame) {
      // Toggle off vote
      await admin.from('group_poll_votes').delete().eq('id', existingSame.id);
    } else {
      if (!pollRow.allow_multiple) {
        await admin
          .from('group_poll_votes')
          .delete()
          .eq('poll_id', parsed.pollId)
          .eq('user_id', user.id);
      }
      await admin.from('group_poll_votes').insert({
        poll_id: parsed.pollId,
        user_id: user.id,
        option_index: parsed.optionIndex,
      });
    }

    const { data: allVotes } = await admin
      .from('group_poll_votes')
      .select('*')
      .eq('poll_id', parsed.pollId);

    const hydrated = hydratePoll(pollRow, allVotes || [], user.id);

    // Broadcast updated vote totals (no per-user my_votes leak; receivers recompute from voters_by_option)
    await broadcastMany([
      {
        topic: groupLiveChannelName(parsed.roomId),
        event: 'poll_updated',
        payload: { poll: hydrated, roomId: parsed.roomId },
      },
    ]).catch(() => {});

    return NextResponse.json({ success: true, poll: hydrated });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
