import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getViewerAgeTier } from '@/lib/pillar1/safeSpace';
import { broadcastMany, groupLiveChannelName } from '@/lib/server/persona/actions';
import { SafeSpaceError, loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

function generateInviteCode(): string {
  return crypto.randomBytes(6).toString('base64url').replace(/[^a-zA-Z0-9]/g, '').slice(0, 10);
}

function buildInviteUrl(code: string): string {
  return `https://www.horpal.com/chat?joinGroup=${encodeURIComponent(code)}`;
}

async function assertRoomAccess(admin: any, roomId: string, userId: string) {
  const [rpRes, rmRes, gmRes] = await Promise.all([
    admin
      .from('room_participants')
      .select('role, is_deleted')
      .eq('room_id', roomId)
      .eq('user_id', userId)
      .maybeSingle(),
    admin.from('rooms').select('id, name, avatar_url, created_by, invite_code').eq('id', roomId).maybeSingle(),
    admin.from('group_members').select('role').eq('group_id', roomId).eq('user_id', userId).maybeSingle(),
  ]);
  const rm = rmRes.data;
  if (!rm) throw new SafeSpaceError(404, 'ROOM_NOT_FOUND', 'Group not found.');
  const roleStr = String(rpRes.data?.role || gmRes.data?.role || '').toLowerCase();
  const isAdmin = rm.created_by === userId || roleStr === 'admin' || roleStr === 'owner';
  const isMember = isAdmin || (rpRes.data && rpRes.data.is_deleted !== true) || Boolean(gmRes.data);
  return { rm, isAdmin, isMember };
}

/** GET ?roomId=... -> return or initialize invite_code & shareable horpal.com link */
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

    const { rm, isMember } = await assertRoomAccess(admin, roomId, user.id);
    if (!isMember) {
      throw new SafeSpaceError(403, 'NOT_GROUP_MEMBER', 'You are not a member of this group.');
    }

    let code = rm.invite_code ? String(rm.invite_code).trim() : '';
    if (!code) {
      code = generateInviteCode();
      await admin.from('rooms').update({ invite_code: code }).eq('id', roomId);
      await admin.from('chat_groups').update({ invite_code: code }).eq('id', roomId).then(() => {}, () => {});
    }

    return NextResponse.json({
      success: true,
      inviteCode: code,
      inviteUrl: buildInviteUrl(code),
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}

/** POST { roomId } -> Admin resets invite_code */
export async function POST(req: Request) {
  try {
    const { admin, user, profile } = await loadMember(req, {
      requirePillar1: false,
      requireOnboarded: false,
    });
    const { roomId } = z.object({ roomId: z.string().uuid() }).parse(await req.json());
    const { isAdmin } = await assertRoomAccess(admin, roomId, user.id);
    if (!isAdmin) {
      throw new SafeSpaceError(403, 'ADMIN_ONLY', 'Only group admins can reset the invite link.');
    }

    const newCode = generateInviteCode();
    await admin.from('rooms').update({ invite_code: newCode }).eq('id', roomId);
    await admin.from('chat_groups').update({ invite_code: newCode }).eq('id', roomId).then(() => {}, () => {});
    await admin
      .from('group_invites')
      .insert({
        group_id: roomId,
        code: newCode,
        created_by: user.id,
        is_active: true,
      })
      .then(() => {}, () => {});

    const actorName = profile.username || profile.full_name || 'Admin';
    await admin.from('messages').insert({
      room_id: roomId,
      sender_id: user.id,
      content: `${actorName} reset the group invite link`,
      message_type: 'system',
      is_system_message: true,
      system_event_type: 'invite_reset',
    }).then(() => {}, () => {});

    return NextResponse.json({
      success: true,
      inviteCode: newCode,
      inviteUrl: buildInviteUrl(newCode),
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}

/** PUT { inviteCode } -> Join group by invite code with strict Teen Safe-Space Wall check */
export async function PUT(req: Request) {
  try {
    const { admin, user, profile } = await loadMember(req, {
      requirePillar1: false,
      requireOnboarded: false,
    });
    const { inviteCode } = z
      .object({ inviteCode: z.string().trim().min(4).max(64) })
      .parse(await req.json());

    let { data: room } = await admin
      .from('rooms')
      .select('id, name, avatar_url, bio, description, created_by, invite_code')
      .eq('invite_code', inviteCode)
      .maybeSingle();

    if (!room) {
      // Fallback: check legacy group_invites / chat_groups
      const { data: legacyInv } = await admin
        .from('group_invites')
        .select('group_id')
        .eq('code', inviteCode)
        .eq('is_active', true)
        .maybeSingle();
      if (legacyInv?.group_id) {
        const { data: found } = await admin
          .from('rooms')
          .select('id, name, avatar_url, bio, description, created_by, invite_code')
          .eq('id', legacyInv.group_id)
          .maybeSingle();
        room = found;
      }
    }

    if (!room) {
      throw new SafeSpaceError(404, 'INVITE_INVALID', 'This invite link is invalid or expired.');
    }

    // Strict Teen Safe-Space Wall: never allow 13-17 teens to join adult groups or vice versa
    const viewerTier = getViewerAgeTier(profile);
    if (viewerTier && room.created_by) {
      const { data: ownerProf } = await admin
        .from('profiles')
        .select('id, age_tier, date_of_birth, is_bot, persona_kind')
        .eq('id', room.created_by)
        .maybeSingle();
      if (ownerProf) {
        const ownerTier = getViewerAgeTier(ownerProf);
        const ownerIsPersona = Boolean(ownerProf.persona_kind) || ownerProf.is_bot === true;
        if (viewerTier === 'teen' && (ownerTier === 'adult' || ownerIsPersona)) {
          throw new SafeSpaceError(
            403,
            'SAFE_SPACE_BLOCK',
            'This group is restricted to a different age space.'
          );
        }
        if (viewerTier === 'adult' && ownerTier === 'teen') {
          throw new SafeSpaceError(
            403,
            'SAFE_SPACE_BLOCK',
            'This group is restricted to a different age space.'
          );
        }
      }
    }

    const { data: existing } = await admin
      .from('room_participants')
      .select('id, is_deleted')
      .eq('room_id', room.id)
      .eq('user_id', user.id)
      .maybeSingle();

    const alreadyMember = Boolean(existing && existing.is_deleted !== true);

    if (!alreadyMember) {
      await admin
        .from('room_participants')
        .upsert(
          { room_id: room.id, user_id: user.id, role: 'member', is_deleted: false },
          { onConflict: 'room_id,user_id' }
        )
        .then(
          async (r: any) => {
            if (r?.error) {
              await admin
                .from('room_participants')
                .insert({ room_id: room.id, user_id: user.id, role: 'member' });
            }
          },
          async () => {
            await admin
              .from('room_participants')
              .insert({ room_id: room.id, user_id: user.id, role: 'member' });
          }
        );

      await admin
        .from('group_members')
        .upsert({ group_id: room.id, user_id: user.id, role: 'member', status: 'active' })
        .then(() => {}, () => {});

      const actorName = profile.username || profile.full_name || 'Member';
      const nowIso = new Date().toISOString();
      const sysId = crypto.randomUUID();
      await admin.from('messages').insert({
        id: sysId,
        room_id: room.id,
        sender_id: user.id,
        content: `${actorName} joined using the invite link`,
        message_type: 'system',
        is_system_message: true,
        system_event_type: 'member_joined_link',
        created_at: nowIso,
      }).then(() => {}, () => {});

      await broadcastMany([
        {
          topic: groupLiveChannelName(room.id),
          event: 'new_message',
          payload: {
            id: sysId,
            roomId: room.id,
            room_id: room.id,
            senderId: user.id,
            sender_id: user.id,
            content: `${actorName} joined using the invite link`,
            text: `${actorName} joined using the invite link`,
            messageType: 'system',
            message_type: 'system',
            is_system_message: true,
            created_at: nowIso,
          },
        },
      ]).catch(() => {});
    }

    return NextResponse.json({
      success: true,
      alreadyMember,
      room,
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
