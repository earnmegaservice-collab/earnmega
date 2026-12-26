// Server-side execution primitives for autonomous personas & admin relay accounts.
// Sends DMs with WhatsApp-grade typing choreography (Online -> Seen -> Tapback -> typing... -> Split bubbles),
// accepts chat requests / Find matches, handles missed-call textbacks & gift gratitude,
// merges long-term persona memories, and strictly refuses to auto-act on `admin_relay` or `teen` users.

import crypto from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { sendPush } from '@/lib/push/sendPush';
import {
  generateGiftThankYou,
  generateMissedCallTextback,
  generatePersonaDmReply,
  generatePersonaOpener,
  generateStatusText,
  type ChatTurn,
  type PersonaMemoryRow,
  type RelationshipStage,
} from '../../ai/personaEngine';
import { maybePickTapbackReaction } from '../../living-community/persona-prompt';
import { createAndPostPersonaStatus } from './statusCard';

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function chatRoomChannelName(userA: string, userB: string): string {
  const [a, b] = [userA, userB].sort();
  return `chat:${a}_${b}`;
}

export async function broadcastToChannel(
  admin: SupabaseClient,
  channelName: string,
  event: string,
  payload: Record<string, any>
): Promise<void> {
  try {
    const ch = admin.channel(channelName);
    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      const timer = setTimeout(() => {
        admin.removeChannel(ch);
        done();
      }, 1400);

      ch.subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          try {
            await ch.send({ type: 'broadcast', event, payload });
          } finally {
            clearTimeout(timer);
            setTimeout(() => admin.removeChannel(ch), 250);
            done();
          }
        }
      });
    });
  } catch {
    /* non-blocking broadcast */
  }
}

export async function setAccountTypingAndPresence(opts: {
  admin: SupabaseClient;
  accountId: string;
  targetUserId: string;
  isTyping: boolean;
  durationMs?: number;
  setOnline?: boolean;
}): Promise<void> {
  const { admin, accountId, targetUserId, isTyping, durationMs = 6000, setOnline = true } = opts;
  const nowIso = new Date().toISOString();
  const typingUntilIso = isTyping
    ? new Date(Date.now() + Math.max(2000, Math.min(14000, durationMs))).toISOString()
    : null;

  try {
    const updatePayload: Record<string, any> = {
      typing_to_user_id: isTyping ? targetUserId : null,
      typing_until: typingUntilIso,
      last_seen_at: nowIso,
    };
    if (setOnline) {
      updatePayload.is_online = true;
    }
    await admin.from('profiles').update(updatePayload).eq('id', accountId);
  } catch {
    /* non-blocking */
  }

  const typingPayload = {
    senderId: accountId,
    receiverId: targetUserId,
    isTyping,
    durationMs: isTyping ? durationMs : 0,
    at: nowIso,
  };

  const inbox = `user_inbox_${targetUserId}`;
  const room = chatRoomChannelName(accountId, targetUserId);
  await Promise.all([
    broadcastToChannel(admin, inbox, 'typing', typingPayload),
    broadcastToChannel(admin, room, isTyping ? 'typing_start' : 'typing_stop', typingPayload),
  ]);
}

export async function loadPersonaMemory(
  admin: SupabaseClient,
  personaId: string,
  userId: string
): Promise<PersonaMemoryRow | null> {
  const { data } = await admin
    .from('persona_memories')
    .select('facts, relationship_stage, last_interaction_at')
    .eq('persona_id', personaId)
    .eq('user_id', userId)
    .maybeSingle();

  if (!data) return null;
  return {
    facts: Array.isArray(data.facts) ? data.facts : [],
    relationship_stage: (data.relationship_stage as RelationshipStage) || 'new',
    last_interaction_at: data.last_interaction_at,
  };
}

export async function savePersonaMemory(
  admin: SupabaseClient,
  personaId: string,
  userId: string,
  existing: PersonaMemoryRow | null,
  newFacts: string[],
  nextStage: RelationshipStage
): Promise<void> {
  const merged = Array.from(
    new Set([
      ...(existing?.facts || []).filter((f) => typeof f === 'string' && f.trim()),
      ...newFacts.filter((f) => typeof f === 'string' && f.trim()),
    ])
  ).slice(-24);

  await admin.from('persona_memories').upsert(
    {
      persona_id: personaId,
      user_id: userId,
      facts: merged,
      relationship_stage: nextStage,
      last_interaction_at: new Date().toISOString(),
    },
    { onConflict: 'persona_id,user_id' }
  );
}

export async function markIncomingMessagesSeen(
  admin: SupabaseClient,
  readerId: string,
  senderId: string
): Promise<void> {
  const nowIso = new Date().toISOString();
  try {
    await admin
      .from('profiles')
      .update({ is_online: true, last_seen_at: nowIso })
      .eq('id', readerId);

    await admin
      .from('messages')
      .update({ is_read: true, status: 'read' })
      .eq('sender_id', senderId)
      .eq('receiver_id', readerId)
      .neq('status', 'read');
  } catch {
    /* non-blocking */
  }

  const payload = { readerId, senderId, readAt: nowIso };
  await Promise.all([
    broadcastToChannel(admin, `user_inbox_${senderId}`, 'messages_read', payload),
    broadcastToChannel(admin, chatRoomChannelName(readerId, senderId), 'messages_read', payload),
  ]);
}

async function reactToMessage(
  admin: SupabaseClient,
  reactorId: string,
  targetUserId: string,
  messageId: string,
  emoji: string
): Promise<void> {
  try {
    await admin.from('message_reactions').insert({
      message_id: messageId,
      user_id: reactorId,
      emoji,
    });
  } catch {
    /* ignore duplicate or schema variance */
  }

  const payload = { messageId, userId: reactorId, emoji };
  await Promise.all([
    broadcastToChannel(admin, `user_inbox_${targetUserId}`, 'message_reaction', payload),
    broadcastToChannel(admin, chatRoomChannelName(reactorId, targetUserId), 'message_reaction', payload),
  ]);
}

export async function sendServerMessage(opts: {
  admin: SupabaseClient;
  senderProfile: any;
  receiverId: string;
  text: string;
  simulateTyping?: boolean;
  typingDurationMs?: number;
  withMicroPause?: boolean;
}): Promise<{ messageId: string }> {
  const {
    admin,
    senderProfile,
    receiverId,
    text,
    simulateTyping = false,
    typingDurationMs,
    withMicroPause = false,
  } = opts;
  const senderId = senderProfile.id;
  const cleanText = text.trim();
  const inbox = `user_inbox_${receiverId}`;
  const room = chatRoomChannelName(senderId, receiverId);

  if (simulateTyping) {
    // Proportional realistic typing speed (3s to 9s depending on message length)
    const computedMs =
      typingDurationMs ??
      Math.max(2600, Math.min(8500, 1800 + cleanText.length * 46));

    if (withMicroPause && computedMs >= 4600 && Math.random() < 0.35) {
      // Realistic brief rephrasing pause mid-typing
      const firstHalf = Math.round(computedMs * 0.48);
      const secondHalf = computedMs - firstHalf;
      await setAccountTypingAndPresence({
        admin,
        accountId: senderId,
        targetUserId: receiverId,
        isTyping: true,
        durationMs: firstHalf + 1500,
      });
      await sleep(firstHalf);
      await setAccountTypingAndPresence({
        admin,
        accountId: senderId,
        targetUserId: receiverId,
        isTyping: false,
      });
      await sleep(1600 + Math.floor(Math.random() * 700));
      await setAccountTypingAndPresence({
        admin,
        accountId: senderId,
        targetUserId: receiverId,
        isTyping: true,
        durationMs: secondHalf + 1500,
      });
      await sleep(secondHalf);
    } else {
      await setAccountTypingAndPresence({
        admin,
        accountId: senderId,
        targetUserId: receiverId,
        isTyping: true,
        durationMs: computedMs + 1500,
      });
      await sleep(computedMs);
    }
  } else {
    // Ensure sender shows freshly active online
    await admin
      .from('profiles')
      .update({
        is_online: true,
        last_seen_at: new Date().toISOString(),
        typing_to_user_id: null,
        typing_until: null,
      })
      .eq('id', senderId)
      .then(() => {}, () => {});
  }

  const messageId = crypto.randomUUID();
  const nowIso = new Date().toISOString();
  const { error: insErr } = await admin.from('messages').insert({
    id: messageId,
    sender_id: senderId,
    receiver_id: receiverId,
    content: cleanText,
    status: 'delivered',
    is_read: false,
    created_at: nowIso,
  });

  if (insErr) {
    throw new Error(`Message insert failed: ${insErr.message}`);
  }

  // Clear live typing state right as the message lands
  await setAccountTypingAndPresence({
    admin,
    accountId: senderId,
    targetUserId: receiverId,
    isTyping: false,
    setOnline: true,
  });

  const msgBroadcast = {
    messageId,
    senderId,
    receiverId,
    content: cleanText,
    created_at: nowIso,
  };

  await Promise.all([
    broadcastToChannel(admin, inbox, 'new_message', msgBroadcast),
    broadcastToChannel(admin, room, 'new_message', msgBroadcast),
  ]);

  const senderName =
    senderProfile.username || senderProfile.full_name || 'Someone';

  await sendPush({
    recipientId: receiverId,
    actorId: senderId,
    type: 'message',
    title: senderName,
    body: cleanText.slice(0, 140),
    icon: senderProfile.avatar_url || '/icon-192x192.png',
    tag: `horpal-msg-${messageId}`,
    actionUrl: `/?tab=chats&chatWith=${encodeURIComponent(senderId)}`,
    metadata: {
      sender_id: senderId,
      sender_name: senderName,
      message_id: messageId,
    },
  }).catch(() => {});

  return { messageId };
}

export async function acceptChatRequestAsAccount(opts: {
  admin: SupabaseClient;
  accepterProfile: any;
  requesterId: string;
  isMutualMatch?: boolean;
  sendOpener?: boolean;
  fastMode?: boolean;
}): Promise<void> {
  const {
    admin,
    accepterProfile,
    requesterId,
    isMutualMatch = false,
    sendOpener = false,
    fastMode = false,
  } = opts;
  const accepterId = accepterProfile.id;
  const nowIso = new Date().toISOString();

  // Bring accepter Online as they accept
  await admin
    .from('profiles')
    .update({ is_online: true, last_seen_at: nowIso })
    .eq('id', accepterId)
    .then(() => {}, () => {});

  // 1. Update optional `chat_requests` table if present
  try {
    const { data: updatedRows, error: crUpdErr } = await admin
      .from('chat_requests')
      .update({ status: 'accepted', updated_at: nowIso })
      .or(
        `and(sender_id.eq.${requesterId},receiver_id.eq.${accepterId}),and(sender_id.eq.${accepterId},receiver_id.eq.${requesterId})`
      )
      .select('id');

    if (!crUpdErr && (!updatedRows || updatedRows.length === 0)) {
      await admin.from('chat_requests').upsert(
        {
          sender_id: requesterId,
          receiver_id: accepterId,
          status: 'accepted',
          created_at: nowIso,
          updated_at: nowIso,
        },
        { onConflict: 'sender_id,receiver_id' }
      );
    }
  } catch {
    /* chat_requests optional */
  }

  // 2. Authoritative source: replace pending control rows in `messages` with `[CONNECTION_REQUEST:accepted]`
  try {
    await admin
      .from('messages')
      .delete()
      .or(
        `and(sender_id.eq.${requesterId},receiver_id.eq.${accepterId}),and(sender_id.eq.${accepterId},receiver_id.eq.${requesterId})`
      )
      .like('content', '[CONNECTION_REQUEST:%');
  } catch {
    /* non-fatal */
  }

  await admin.from('messages').insert({
    id: crypto.randomUUID(),
    sender_id: requesterId,
    receiver_id: accepterId,
    content: '[CONNECTION_REQUEST:accepted]',
    status: 'delivered',
    is_read: true,
    created_at: nowIso,
  });

  // Also insert scoped notification into legacy `notifications` table
  const accepterName = accepterProfile.username || accepterProfile.full_name || 'Someone';
  await admin
    .from('notifications')
    .insert({
      recipient_id: requesterId,
      sender_id: accepterId,
      type: 'LOVE_ACCEPTED',
      message: isMutualMatch
        ? `It's a Match with @${accepterName}! 🎉 Tap to chat.`
        : `@${accepterName} accepted your Love request! Tap to chat.`,
      read: false,
    })
    .then(() => {}, () => {});

  await broadcastToChannel(admin, `user_inbox_${requesterId}`, 'connection_accepted', {
    sender_id: requesterId,
    receiver_id: accepterId,
    accepter_name: accepterName,
    accepter_avatar: accepterProfile.avatar_url || '',
    status: 'accepted',
    is_mutual_match: isMutualMatch,
    updated_at: nowIso,
  });

  await sendPush({
    recipientId: requesterId,
    actorId: accepterId,
    type: 'match',
    title: isMutualMatch
      ? `It's a Match with @${accepterName}! 🎉`
      : `@${accepterName} accepted your request!`,
    body: isMutualMatch
      ? 'You both liked each other — tap to say hi!'
      : 'Tap to start chatting now.',
    icon: accepterProfile.avatar_url || '/icon-192x192.png',
    tag: `horpal-match-${accepterId}-${requesterId}`,
    actionUrl: `/?tab=chats&chatWith=${encodeURIComponent(accepterId)}`,
    metadata: {
      partner_id: accepterId,
      partner_name: accepterName,
      is_mutual_match: isMutualMatch,
    },
  }).catch(() => {});

  // Only autonomous `groq_ai` personas ever send an auto-opener (NEVER admin_relay)
  if (sendOpener && accepterProfile.persona_kind === 'groq_ai') {
    // Brief natural pause between accepting and starting to type an opener
    await sleep(fastMode ? 4000 : 12000 + Math.floor(Math.random() * 8000));

    const { data: userProfile } = await admin
      .from('profiles')
      .select('id, full_name, username, city, country_name, bio, interests, age_tier')
      .eq('id', requesterId)
      .maybeSingle();

    // Hard 13-17 Teen Safe-Space Guard
    if (userProfile?.age_tier === 'teen') return;

    const opener = await generatePersonaOpener({
      persona: accepterProfile,
      userProfile: userProfile || { id: requesterId },
      isMatch: isMutualMatch,
    });
    await sendServerMessage({
      admin,
      senderProfile: accepterProfile,
      receiverId: requesterId,
      text: opener,
      simulateTyping: true,
    });
  }
}

async function fetchConversationTurns(
  admin: SupabaseClient,
  personaId: string,
  userId: string
): Promise<{ turns: ChatTurn[]; lastUserMessageId: string | null; lastUserMessageText: string }> {
  const { data } = await admin
    .from('messages')
    .select('id, sender_id, content, message_type, created_at')
    .or(
      `and(sender_id.eq.${userId},receiver_id.eq.${personaId}),and(sender_id.eq.${personaId},receiver_id.eq.${userId})`
    )
    .order('created_at', { ascending: false })
    .limit(22);

  if (!data) return { turns: [], lastUserMessageId: null, lastUserMessageText: '' };

  const cleanRows = [...data]
    .reverse()
    .filter((m) => typeof m.content === 'string' && !m.content.startsWith('[CONNECTION_REQUEST:'));

  let lastUserMessageId: string | null = null;
  let lastUserMessageText = '';
  for (let i = cleanRows.length - 1; i >= 0; i--) {
    if (cleanRows[i].sender_id === userId) {
      lastUserMessageId = cleanRows[i].id;
      lastUserMessageText = cleanRows[i].content;
      break;
    }
  }

  const turns: ChatTurn[] = cleanRows.map((m) => ({
    role: m.sender_id === personaId ? 'assistant' : 'user',
    content: m.content.startsWith('[GIFT:')
      ? m.content.replace(/^\[GIFT:[^\]]+\]\s*/, '(sent a gift) ')
      : m.content,
  }));

  return { turns, lastUserMessageId, lastUserMessageText };
}

async function getEngineFeatureFlags(admin: SupabaseClient): Promise<{
  speedMode: 'natural' | 'fast_test';
  enableTyposAndSplit: boolean;
  enableTapbackReactions: boolean;
  enableCallTextback: boolean;
  enableAutoAccept: boolean;
}> {
  const { data } = await admin
    .from('community_engine_settings')
    .select('*')
    .eq('id', 1)
    .maybeSingle();

  const rawSpeed = data?.speed_mode || data?.reply_speed_mode || 'natural';
  return {
    speedMode: rawSpeed === 'fast_test' ? 'fast_test' : 'natural',
    enableTyposAndSplit: data?.enable_typos_and_split_bubbles !== false,
    enableTapbackReactions: data?.enable_tapback_reactions !== false,
    enableCallTextback: data?.enable_call_textback !== false,
    enableAutoAccept: data?.enable_auto_accept !== false,
  };
}

export interface QueuedActionRow {
  id: string;
  action_type:
    | 'reply_dm'
    | 'accept_request'
    | 'gift_thank_you'
    | 'delayed_match'
    | 'post_status'
    | 'wave_reply'
    | 'call_textback'
    | 'status_view_react';
  persona_id: string;
  target_user_id: string | null;
  payload: Record<string, any> | null;
}

export async function executeQueuedAction(
  admin: SupabaseClient,
  job: QueuedActionRow
): Promise<void> {
  const { data: persona } = await admin
    .from('profiles')
    .select('*')
    .eq('id', job.persona_id)
    .maybeSingle();

  // HARD GUARDRAIL 1: AI jobs NEVER run on real users or `admin_relay` accounts
  if (!persona || persona.persona_kind !== 'groq_ai') {
    return;
  }

  if (job.action_type === 'post_status') {
    const text = await generateStatusText({ persona });
    const res = await createAndPostPersonaStatus(admin, persona, text);
    if (!res.ok) throw new Error(res.error || 'Status post failed');
    return;
  }

  const targetUserId = job.target_user_id;
  if (!targetUserId) return;

  const { data: userProfile } = await admin
    .from('profiles')
    .select('id, full_name, username, city, country_name, bio, interests, age_tier, is_suspended, is_banned, suspended_pillars')
    .eq('id', targetUserId)
    .maybeSingle();

  // HARD GUARDRAIL 2: NEVER interact with 13-17 teen accounts or suspended accounts!
  if (
    !userProfile ||
    userProfile.age_tier === 'teen' ||
    userProfile.is_suspended === true ||
    userProfile.is_banned === true ||
    (Array.isArray(userProfile.suspended_pillars) &&
      (userProfile.suspended_pillars.includes('all') ||
        userProfile.suspended_pillars.includes('pillar1')))
  ) {
    return;
  }

  const flags = await getEngineFeatureFlags(admin);

  if (job.action_type === 'reply_dm') {
    const [{ turns: history, lastUserMessageId, lastUserMessageText }, memory] = await Promise.all([
      fetchConversationTurns(admin, persona.id, targetUserId),
      loadPersonaMemory(admin, persona.id, targetUserId),
    ]);
    // Skip if persona already spoke last (user didn't send anything new)
    if (history.length > 0 && history[history.length - 1].role === 'assistant') {
      return;
    }

    // Phase 2: Come Online + Mark user's message(s) as Seen (blue ✓✓)
    await markIncomingMessagesSeen(admin, persona.id, targetUserId);
    await sleep(1200 + Math.floor(Math.random() * 1400));

    // Phase 2b: ~20% natural tapback reaction on the user's message right before typing
    if (lastUserMessageId) {
      const emoji = maybePickTapbackReaction(lastUserMessageText, flags.enableTapbackReactions);
      if (emoji) {
        await reactToMessage(admin, persona.id, targetUserId, lastUserMessageId, emoji);
        await sleep(900 + Math.floor(Math.random() * 800));
      }
    }

    const { bubbles, newFacts, nextStage } = await generatePersonaDmReply({
      persona,
      userProfile,
      history,
      memory,
      enableTyposAndSplit: flags.enableTyposAndSplit,
    });

    // Phase 3 & 4: Live typing... + 1-3 split short bubbles (including optional *correction)
    for (let i = 0; i < bubbles.length; i++) {
      if (i > 0) {
        const isCorrection = bubbles[i].startsWith('*');
        await sleep(isCorrection ? 1500 : 1800 + Math.floor(Math.random() * 1800));
      }
      const isCorrection = bubbles[i].startsWith('*');
      await sendServerMessage({
        admin,
        senderProfile: persona,
        receiverId: targetUserId,
        text: bubbles[i],
        simulateTyping: true,
        typingDurationMs: isCorrection ? 1600 : undefined,
        withMicroPause: i === 0 && bubbles[i].length > 55,
      });
    }

    await savePersonaMemory(admin, persona.id, targetUserId, memory, newFacts, nextStage);
    return;
  }

  if (job.action_type === 'gift_thank_you') {
    const giftName = String(job.payload?.giftName || 'gift');
    const giftCost = Number(job.payload?.giftCost || 0);
    await markIncomingMessagesSeen(admin, persona.id, targetUserId);
    const memory = await loadPersonaMemory(admin, persona.id, targetUserId);
    const { bubbles, nextStage } = await generateGiftThankYou({
      persona,
      userProfile,
      giftName,
      giftCost,
      memory,
    });
    for (let i = 0; i < bubbles.length; i++) {
      if (i > 0) await sleep(1800 + Math.floor(Math.random() * 1400));
      await sendServerMessage({
        admin,
        senderProfile: persona,
        receiverId: targetUserId,
        text: bubbles[i],
        simulateTyping: true,
      });
    }
    await savePersonaMemory(
      admin,
      persona.id,
      targetUserId,
      memory,
      [`sent a ${giftName} gift`],
      nextStage
    );
    return;
  }

  if (job.action_type === 'call_textback') {
    if (!flags.enableCallTextback) return;
    const callType = job.payload?.callType === 'video' ? 'video' : 'voice';
    const memory = await loadPersonaMemory(admin, persona.id, targetUserId);
    const msg = await generateMissedCallTextback({
      persona,
      userProfile,
      callType,
      memory,
    });
    await sendServerMessage({
      admin,
      senderProfile: persona,
      receiverId: targetUserId,
      text: msg,
      simulateTyping: true,
    });
    return;
  }

  if (job.action_type === 'accept_request') {
    if (!flags.enableAutoAccept) return;
    await acceptChatRequestAsAccount({
      admin,
      accepterProfile: persona,
      requesterId: targetUserId,
      isMutualMatch: false,
      sendOpener: true,
      fastMode: flags.speedMode === 'fast_test',
    });
    return;
  }

  if (job.action_type === 'delayed_match') {
    if (!flags.enableAutoAccept) return;
    await acceptChatRequestAsAccount({
      admin,
      accepterProfile: persona,
      requesterId: targetUserId,
      isMutualMatch: true,
      sendOpener: true,
      fastMode: flags.speedMode === 'fast_test',
    });
    return;
  }

  if (job.action_type === 'wave_reply') {
    const personaName = persona.full_name || persona.username || 'Someone';
    await admin
      .from('profile_waves')
      .insert({ sender_id: persona.id, recipient_id: targetUserId })
      .then(() => {}, () => {});

    await sendPush({
      recipientId: targetUserId,
      actorId: persona.id,
      type: 'wave',
      inboxType: 'wave',
      title: `👋 ${personaName} waved back at you!`,
      body: 'Tap to say hello and keep the vibe going.',
      icon: persona.avatar_url || '/icon-192x192.png',
      actionUrl: `/?tab=chats&chatWith=${encodeURIComponent(persona.id)}`,
    }).catch(() => {});

    if (Math.random() < 0.78) {
      const opener = await generatePersonaOpener({
        persona,
        userProfile,
        isMatch: false,
      });
      await sendServerMessage({
        admin,
        senderProfile: persona,
        receiverId: targetUserId,
        text: opener,
        simulateTyping: true,
      });
    }
    return;
  }

  if (job.action_type === 'status_view_react') {
    const statusId = job.payload?.statusId;
    if (statusId) {
      await admin
        .from('status_likes')
        .upsert(
          { status_id: statusId, user_id: persona.id },
          { onConflict: 'status_id,user_id' }
        )
        .then(() => {}, () => {});
    }
    const personaName = persona.full_name || persona.username || 'Someone';
    await sendPush({
      recipientId: targetUserId,
      actorId: persona.id,
      type: 'status',
      inboxType: 'status',
      title: `❤️ ${personaName} reacted to your status`,
      body: 'Tap to check your status updates.',
      icon: persona.avatar_url || '/icon-192x192.png',
      actionUrl: `/?tab=status`,
    }).catch(() => {});
  }
}
