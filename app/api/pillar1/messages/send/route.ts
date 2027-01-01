import { after, NextResponse } from 'next/server';
import { z } from 'zod';
import { sendPush } from '@/lib/push/sendPush';
import {
  broadcastMany,
  chatRoomChannelName,
  dmLiveChannelName,
  groupLiveChannelName,
} from '@/lib/server/persona/actions';
import { assertNotMuted } from '@/lib/server/userGuards';
import {
  SafeSpaceError,
  checkSafeSpacePair,
  isLegacyPlatformBot,
  loadMember,
  safeSpaceErrorResponse,
} from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const SendMessageSchema = z.object({
  id: z.string().uuid().optional(),
  clientTempId: z.string().max(120).optional(),
  receiverId: z.string().uuid().optional().nullable(),
  roomId: z.string().uuid().optional().nullable(),
  content: z.string().max(8000).optional().default(''),
  messageType: z.string().max(60).optional().default('text'),
  replyToId: z.string().uuid().optional().nullable(),
  imageUrl: z.string().max(2000).optional().nullable(),
  audioUrl: z.string().max(2000).optional().nullable(),
  isViewOnce: z.boolean().optional().default(false),
  metadata: z.record(z.string(), z.any()).optional().default({}),
});

export async function POST(req: Request) {
  try {
    const { admin, user, profile } = await loadMember(req, {
      requirePillar1: false,
      requireOnboarded: false,
    });

    const mutedResp = await assertNotMuted(admin, user.id);
    if (mutedResp) return mutedResp;

    const parsed = SendMessageSchema.parse(await req.json());
    const isGroup = Boolean(parsed.roomId);
    const receiverId = isGroup ? null : parsed.receiverId || null;
    const roomId = isGroup ? parsed.roomId || null : null;

    if (!isGroup && !receiverId) {
      throw new SafeSpaceError(400, 'MISSING_TARGET', 'Either receiverId or roomId is required.');
    }

    const hasBody =
      Boolean(parsed.content && parsed.content.trim().length > 0) ||
      Boolean(parsed.imageUrl) ||
      Boolean(parsed.audioUrl);
    if (!hasBody) {
      throw new SafeSpaceError(400, 'EMPTY_MESSAGE', 'Message content cannot be empty.');
    }

    let recipientProfile: any = null;
    if (!isGroup && receiverId) {
      recipientProfile = await checkSafeSpacePair(admin, profile, receiverId);
    } else if (isGroup && roomId) {
      const [rpRes, rmRes, gmRes, grpRes] = await Promise.allSettled([
        admin
          .from('room_participants')
          .select('room_id, role, is_deleted')
          .eq('room_id', roomId)
          .eq('user_id', user.id)
          .maybeSingle(),
        admin
          .from('rooms')
          .select('id, created_by, is_locked, only_admins_can_send, only_admins_message')
          .eq('id', roomId)
          .maybeSingle(),
        admin
          .from('group_members')
          .select('group_id, role')
          .eq('group_id', roomId)
          .eq('user_id', user.id)
          .maybeSingle(),
        admin
          .from('groups')
          .select('id, created_by')
          .eq('id', roomId)
          .maybeSingle(),
      ]);

      const rp = rpRes.status === 'fulfilled' ? rpRes.value.data : null;
      const rm = rmRes.status === 'fulfilled' ? rmRes.value.data : null;
      const gm = gmRes.status === 'fulfilled' ? gmRes.value.data : null;
      const grp = grpRes.status === 'fulfilled' ? grpRes.value.data : null;

      const isCreator =
        (rm && rm.created_by === user.id) || (grp && grp.created_by === user.id);
      const isMember =
        isCreator ||
        (rp && rp.is_deleted !== true) ||
        Boolean(gm);

      if (!isMember) {
        throw new SafeSpaceError(403, 'NOT_GROUP_MEMBER', 'You are not a member of this group.');
      }

      const roleStr = String(rp?.role || gm?.role || '').toLowerCase();
      const isAdminRole = isCreator || roleStr === 'admin' || roleStr === 'owner';
      const isLocked = Boolean(rm?.is_locked);
      const onlyAdmins = Boolean(rm?.only_admins_can_send || rm?.only_admins_message);

      if ((isLocked || onlyAdmins) && !isAdminRole) {
        throw new SafeSpaceError(403, 'GROUP_LOCKED', 'Only admins can send messages to this group.');
      }
    }

    const msgId = parsed.id || crypto.randomUUID();
    const clientTempId = parsed.clientTempId || msgId;
    const nowIso = new Date().toISOString();
    const senderName = profile.username || profile.full_name || 'HorPal Member';
    const senderAvatar = profile.avatar_url || null;

    const insertRow: Record<string, any> = {
      id: msgId,
      sender_id: user.id,
      receiver_id: receiverId,
      room_id: roomId,
      content: parsed.content,
      message_type: parsed.messageType || 'text',
      status: 'sent',
      is_read: false,
      reply_to_id: parsed.replyToId || null,
      image_url: parsed.imageUrl || null,
      audio_url: parsed.audioUrl || null,
      is_view_once: Boolean(parsed.isViewOnce),
      metadata: parsed.metadata || {},
      client_temp_id: clientTempId,
      sender_name: senderName,
      sender_avatar: senderAvatar,
      created_at: nowIso,
    };

    let { data: inserted, error: insertErr } = await admin
      .from('messages')
      .insert(insertRow)
      .select('*')
      .single();

    if (insertErr && (insertErr.code === '42703' || insertErr.code === 'PGRST204')) {
      // Resilient fallback if an optional column is not in cache
      const coreRow: Record<string, any> = {
        id: msgId,
        sender_id: user.id,
        receiver_id: receiverId,
        room_id: roomId,
        content: parsed.content,
        message_type: parsed.messageType || 'text',
        status: 'sent',
        is_read: false,
        reply_to_id: parsed.replyToId || null,
        image_url: parsed.imageUrl || null,
        audio_url: parsed.audioUrl || null,
        metadata: parsed.metadata || {},
        created_at: nowIso,
      };
      const retry = await admin.from('messages').insert(coreRow).select('*').single();
      inserted = retry.data;
      insertErr = retry.error;
    }

    if (insertErr || !inserted) {
      console.error('[messages/send] insert error:', insertErr);
      throw new SafeSpaceError(500, 'DB_ERROR', 'Could not send message. Please try again.');
    }

    const broadcastPayload: Record<string, any> = {
      id: inserted.id,
      messageId: inserted.id,
      clientTempId,
      client_temp_id: clientTempId,
      senderId: user.id,
      sender_id: user.id,
      senderName,
      sender_name: senderName,
      senderAvatar,
      sender_avatar: senderAvatar,
      receiverId,
      receiver_id: receiverId,
      roomId,
      room_id: roomId,
      content: inserted.content,
      text: inserted.content,
      messageType: inserted.message_type,
      message_type: inserted.message_type,
      replyToId: inserted.reply_to_id || null,
      reply_to_id: inserted.reply_to_id || null,
      imageUrl: inserted.image_url || null,
      image_url: inserted.image_url || null,
      audioUrl: inserted.audio_url || null,
      audio_url: inserted.audio_url || null,
      isViewOnce: Boolean(inserted.is_view_once),
      is_view_once: Boolean(inserted.is_view_once),
      metadata: inserted.metadata || {},
      status: inserted.status || 'sent',
      created_at: inserted.created_at || nowIso,
    };

    // Single fast HTTP REST Broadcast (~30ms) to all active room channels + receiver inbox
    const topics = isGroup && roomId
      ? [{ topic: groupLiveChannelName(roomId), event: 'new_message', payload: broadcastPayload }]
      : receiverId
      ? [
          { topic: dmLiveChannelName(user.id, receiverId), event: 'new_message', payload: broadcastPayload },
          { topic: chatRoomChannelName(user.id, receiverId), event: 'new_message', payload: broadcastPayload },
          { topic: `user_inbox_${receiverId}`, event: 'new_message', payload: broadcastPayload },
        ]
      : [];

    if (topics.length > 0) {
      await broadcastMany(topics).catch(() => {});
    }

    // Background non-blocking push notification for human 1-on-1 DMs
    if (!isGroup && receiverId && !isLegacyPlatformBot(receiverId, recipientProfile) && !recipientProfile?.persona_kind) {
      after(async () => {
        try {
          const previewText = String(inserted.content || '')
            .replace(/^\[REPLY:[\s\S]*?\]\n\n/, '')
            .slice(0, 140) || (inserted.image_url ? 'Sent a photo' : inserted.audio_url ? 'Sent a voice note' : 'Sent a message');
          await sendPush({
            recipientId: receiverId,
            actorId: user.id,
            type: 'message',
            title: senderName,
            body: previewText,
            icon: senderAvatar || '/icon-192x192.png',
            tag: `horpal-dm-${user.id}`,
            actionUrl: `/?tab=chats&chatWith=${encodeURIComponent(user.id)}`,
            metadata: { message_id: inserted.id, sender_id: user.id },
          });
        } catch {}
      });
    } else if (isGroup && roomId && typeof inserted.content === 'string' && inserted.content.includes('@')) {
      // Background non-blocking @mention notifications for group chats
      after(async () => {
        try {
          const cleanText = String(inserted.content || '').replace(/^\[REPLY:[\s\S]*?\]\n\n/, '');
          const mentionMatches = Array.from(cleanText.matchAll(/@([a-zA-Z0-9_.-]+)/g)).map((m) =>
            m[1].toLowerCase()
          );
          if (mentionMatches.length === 0) return;

          const hasEveryone = mentionMatches.includes('everyone');
          const { data: roomInfo } = await admin
            .from('rooms')
            .select('name, muted_by')
            .eq('id', roomId)
            .maybeSingle();
          const mutedSet = new Set<string>(
            Array.isArray(roomInfo?.muted_by) ? roomInfo.muted_by.map(String) : []
          );

          const { data: members } = await admin
            .from('room_participants')
            .select('user_id, is_muted, is_deleted')
            .eq('room_id', roomId)
            .neq('user_id', user.id);

          const memberIds = (members || [])
            .filter((m: any) => m.is_deleted !== true && m.is_muted !== true && !mutedSet.has(String(m.user_id)))
            .map((m: any) => String(m.user_id));
          if (memberIds.length === 0) return;

          const { data: profs } = await admin
            .from('profiles')
            .select('id, username, is_bot, persona_kind')
            .in('id', memberIds);

          const mentionSet = new Set(mentionMatches);
          const targets = (profs || []).filter((p: any) => {
            if (isLegacyPlatformBot(p.id, p) || Boolean(p.persona_kind)) return false;
            if (hasEveryone) return true;
            const uname = String(p.username || '').toLowerCase();
            return uname && mentionSet.has(uname);
          });

          const groupTitle = roomInfo?.name || 'Group Chat';
          const preview = cleanText.slice(0, 140);
          await Promise.allSettled(
            targets.map(async (t: any) => {
              await admin
                .from('notifications')
                .insert({
                  recipient_id: t.id,
                  sender_id: user.id,
                  type: 'GROUP_MENTION',
                  message: `${senderName} mentioned you in ${groupTitle}: ${preview}`,
                  is_read: false,
                })
                .then(() => {}, () => {});

              await sendPush({
                recipientId: t.id,
                actorId: user.id,
                type: 'message',
                title: `${senderName} in ${groupTitle}`,
                body: hasEveryone ? `@everyone: ${preview}` : preview,
                icon: senderAvatar || '/icon-192x192.png',
                tag: `horpal-group-${roomId}`,
                actionUrl: `/?tab=chats&groupId=${encodeURIComponent(roomId)}`,
                metadata: { message_id: inserted.id, room_id: roomId, mention: true },
              });
            })
          );
        } catch {}
      });
    }

    return NextResponse.json({
      success: true,
      message: inserted,
      clientTempId,
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
