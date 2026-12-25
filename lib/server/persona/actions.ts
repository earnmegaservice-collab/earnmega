// Server-side execution primitives for autonomous personas & admin relay accounts.
// Sends DMs (with Realtime typing + push), accepts chat requests / Find matches,
// merges long-term persona memories, and strictly refuses to auto-act on `admin_relay`.

import crypto from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { sendPush } from '@/lib/push/sendPush';
import {
  generateGiftThankYou,
  generatePersonaDmReply,
  generatePersonaOpener,
  generateStatusText,
  type ChatTurn,
  type PersonaMemoryRow,
  type RelationshipStage,
} from '../../ai/personaEngine';
import { createAndPostPersonaStatus } from './statusCard';

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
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
  ).slice(-20);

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

export async function sendServerMessage(opts: {
  admin: SupabaseClient;
  senderProfile: any;
  receiverId: string;
  text: string;
  simulateTyping?: boolean;
}): Promise<{ messageId: string }> {
  const { admin, senderProfile, receiverId, text, simulateTyping = false } = opts;
  const senderId = senderProfile.id;
  const cleanText = text.trim();
  const inbox = `user_inbox_${receiverId}`;

  if (simulateTyping) {
    const typingMs = Math.max(2500, Math.min(6000, 1400 + cleanText.length * 42));
    await broadcastToChannel(admin, inbox, 'typing', {
      senderId,
      isTyping: true,
      durationMs: typingMs,
    });
    await sleep(typingMs);
  }

  const messageId = crypto.randomUUID();
  const { error: insErr } = await admin.from('messages').insert({
    id: messageId,
    sender_id: senderId,
    receiver_id: receiverId,
    content: cleanText,
    status: 'sent',
    is_read: false,
  });

  if (insErr) {
    throw new Error(`Message insert failed: ${insErr.message}`);
  }

  // Ensure dm_<sortedA>_<sortedB> row exists best-effort
  try {
    const [u1, u2] = [senderId, receiverId].sort();
    await admin.from('chats').upsert(
      {
        id: `dm_${u1}_${u2}`,
        user1_id: u1,
        user2_id: u2,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' }
    );
  } catch {
    /* optional chats table */
  }

  if (simulateTyping) {
    await broadcastToChannel(admin, inbox, 'typing', {
      senderId,
      isTyping: false,
    });
  }

  await broadcastToChannel(admin, inbox, 'new_message', {
    messageId,
    senderId,
    receiverId,
  });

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
}): Promise<void> {
  const { admin, accepterProfile, requesterId, isMutualMatch = false, sendOpener = false } = opts;
  const accepterId = accepterProfile.id;
  const nowIso = new Date().toISOString();

  // Mirror utils/connectionsStore.ts acceptLoveRequest
  const { data: updatedRows } = await admin
    .from('chat_requests')
    .update({ status: 'accepted', updated_at: nowIso })
    .or(
      `and(sender_id.eq.${requesterId},receiver_id.eq.${accepterId}),and(sender_id.eq.${accepterId},receiver_id.eq.${requesterId})`
    )
    .select('id');

  if (!updatedRows || updatedRows.length === 0) {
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

  // Delete stale pending marker messages and insert accepted control marker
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
  });

  const accepterName = accepterProfile.username || accepterProfile.full_name || 'Someone';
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
    title: isMutualMatch ? `It's a Match with @${accepterName}! 🎉` : `@${accepterName} accepted your request!`,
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
    const { data: userProfile } = await admin
      .from('profiles')
      .select('id, full_name, username, city, country_name, bio, interests')
      .eq('id', requesterId)
      .maybeSingle();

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
): Promise<ChatTurn[]> {
  const { data } = await admin
    .from('messages')
    .select('sender_id, content, message_type, created_at')
    .or(
      `and(sender_id.eq.${userId},receiver_id.eq.${personaId}),and(sender_id.eq.${personaId},receiver_id.eq.${userId})`
    )
    .order('created_at', { ascending: false })
    .limit(20);

  if (!data) return [];
  return [...data]
    .reverse()
    .filter((m) => typeof m.content === 'string' && !m.content.startsWith('[CONNECTION_REQUEST:'))
    .map((m) => ({
      role: m.sender_id === personaId ? 'assistant' : 'user',
      content: m.content.startsWith('[GIFT:')
        ? m.content.replace(/^\[GIFT:[^\]]+\]\s*/, '(sent a gift) ')
        : m.content,
    }));
}

export interface QueuedActionRow {
  id: string;
  action_type:
    | 'reply_dm'
    | 'accept_request'
    | 'gift_thank_you'
    | 'delayed_match'
    | 'post_status'
    | 'wave_reply';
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

  // HARD GUARDRAIL: AI jobs NEVER run on real users or `admin_relay` accounts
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
    .select('id, full_name, username, city, country_name, bio, interests, is_suspended, is_banned')
    .eq('id', targetUserId)
    .maybeSingle();

  if (!userProfile || userProfile.is_suspended || userProfile.is_banned) return;

  if (job.action_type === 'reply_dm') {
    const [history, memory] = await Promise.all([
      fetchConversationTurns(admin, persona.id, targetUserId),
      loadPersonaMemory(admin, persona.id, targetUserId),
    ]);
    // Skip if persona already spoke last (e.g., user didn't add anything new)
    if (history.length > 0 && history[history.length - 1].role === 'assistant') {
      return;
    }
    const { bubbles, newFacts, nextStage } = await generatePersonaDmReply({
      persona,
      userProfile,
      history,
      memory,
    });
    for (let i = 0; i < bubbles.length; i++) {
      if (i > 0) {
        await sleep(1600 + Math.floor(Math.random() * 1600));
      }
      await sendServerMessage({
        admin,
        senderProfile: persona,
        receiverId: targetUserId,
        text: bubbles[i],
        simulateTyping: true,
      });
    }
    await savePersonaMemory(admin, persona.id, targetUserId, memory, newFacts, nextStage);
    return;
  }

  if (job.action_type === 'gift_thank_you') {
    const giftName = String(job.payload?.giftName || 'gift');
    const giftCost = Number(job.payload?.giftCost || 0);
    const memory = await loadPersonaMemory(admin, persona.id, targetUserId);
    const { bubbles, nextStage } = await generateGiftThankYou({
      persona,
      userProfile,
      giftName,
      giftCost,
      memory,
    });
    for (let i = 0; i < bubbles.length; i++) {
      if (i > 0) await sleep(1500);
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

  if (job.action_type === 'accept_request') {
    const sendOpener = Math.random() < 0.72;
    await acceptChatRequestAsAccount({
      admin,
      accepterProfile: persona,
      requesterId: targetUserId,
      isMutualMatch: false,
      sendOpener,
    });
    return;
  }

  if (job.action_type === 'delayed_match') {
    const sendOpener = Math.random() < 0.78;
    await acceptChatRequestAsAccount({
      admin,
      accepterProfile: persona,
      requesterId: targetUserId,
      isMutualMatch: true,
      sendOpener,
    });
    return;
  }

  if (job.action_type === 'wave_reply') {
    // Send a natural wave-back push + warm opening DM if they feel like chatting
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

    if (Math.random() < 0.75) {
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
  }
}
