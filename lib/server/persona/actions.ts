// Server-side execution primitives for autonomous personas (`groq_ai` + `cf_bucket`) & admin relay accounts.
// Implements realistic human thumb-typing physics:
//   Online -> Seen (blue ✓✓) -> Reading Lag (3-12s) -> Optional Tapback ->
//   typing_1 -> Mid-Typing Hesitation Pause (1.5-3s on >40 chars or ~30%) -> typing_2 ->
//   Send Bubble -> Optional 4-7s *typo_fix correction!
// Supports serverless-safe step handoffs (`deferTo`) so Vercel functions never time out mid-typing.
// Strictly refuses to auto-act on `admin_relay` or `teen` users.

import crypto from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { sendPush } from '@/lib/push/sendPush';
import {
  generateGiftThankYou,
  generateMissedCallTextback,
  generatePersonaDmReply,
  generatePersonaOpener,
  generateStatusText,
  PersonaLlmUnavailableError,
  type ChatTurn,
  type PersonaMemoryRow,
  type RelationshipStage,
} from '../../ai/personaEngine';
import { isAutonomousPersonaKind } from '../../ai/persona/types';
import {
  computePersonaAge,
  formatElapsedGap,
  maybePickTapbackReaction,
} from '../../living-community/persona-prompt';
import { createAndPostPersonaStatus } from './statusCard';

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randFloat(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

/**
 * Non-blocking operational audit logger into `public.community_activity_log`.
 * Records exact LLM failures & duplicate-opener skips so production issues are never silent.
 */
export async function logCommunityActivity(
  admin: SupabaseClient,
  opts: {
    eventType: string;
    personaId?: string | null;
    targetUserId?: string | null;
    summary: string;
  }
): Promise<void> {
  try {
    await admin.from('community_activity_log').insert({
      event_type: opts.eventType.slice(0, 80),
      persona_id: opts.personaId || null,
      target_user_id: opts.targetUserId || null,
      summary: String(opts.summary || '').slice(0, 500),
    });
  } catch {
    /* non-blocking telemetry */
  }
}

/**
 * Exact proportional human phone-thumb typing duration:
 *   typingMs = clamp(Math.round((replyChars / random(4.8, 6.2)) * 1000) + random(700, 1400), 1800, 9500)
 * Examples: 7 chars -> ~2.2s; 27 chars -> ~5.5s; 50 chars -> ~9.0s.
 */
export function computeHumanTypingMs(text: string): number {
  const len = String(text || '').trim().length;
  const cps = randFloat(4.8, 6.2);
  const overheadMs = randFloat(700, 1400);
  const ms = Math.round((len / cps) * 1000 + overheadMs);
  return Math.max(1800, Math.min(9500, ms));
}

export interface BubbleTypingStepPlan {
  totalMs: number;
  hasPause: boolean;
  typing1Ms: number;
  pauseMs: number;
  typing2Ms: number;
  preDelayMs: number; // ~3s for *correction, 1.4-2.6s for normal 2nd bubble
  isCorrection: boolean;
}

export function buildBubbleTypingPlan(bubbles: string[]): BubbleTypingStepPlan[] {
  return bubbles.map((b, idx) => {
    const isCorrection = b.startsWith('*');
    const totalMs = isCorrection
      ? Math.round(Math.max(1800, Math.min(3400, computeHumanTypingMs(b) * 0.75)))
      : computeHumanTypingMs(b);

    // Subtle mid-typing pause (1.0-1.8s) only on longer replies > 48 chars
    const hasPause = !isCorrection && totalMs >= 5200 && b.length > 48;
    const typing1Ms = hasPause
      ? Math.max(1800, Math.min(Math.round(randFloat(2.4, 3.6) * 1000), Math.floor(totalMs * 0.55)))
      : totalMs;
    const pauseMs = hasPause ? Math.round(randFloat(1.0, 1.8) * 1000) : 0;
    const typing2Ms = hasPause ? Math.max(1500, totalMs - typing1Ms) : 0;

    let preDelayMs = 0;
    if (idx > 0) {
      preDelayMs = isCorrection
        ? Math.round(randFloat(2.5, 3.6) * 1000)
        : Math.round(randFloat(1.4, 2.6) * 1000);
    }

    return {
      totalMs,
      hasPause,
      typing1Ms,
      pauseMs,
      typing2Ms,
      preDelayMs,
      isCorrection,
    };
  });
}

export function chatRoomChannelName(userA: string, userB: string): string {
  const [a, b] = [userA, userB].sort();
  return `chat:${a}_${b}`;
}

export function dmLiveChannelName(userA: string, userB: string): string {
  const [a, b] = [userA, userB].sort();
  return `dm_live:${a}_${b}`;
}

export function groupLiveChannelName(groupId: string): string {
  return `group_live:${groupId}`;
}

export async function broadcastMany(
  messages: Array<{ topic: string; event: string; payload: Record<string, any> }>
): Promise<boolean> {
  if (!Array.isArray(messages) || messages.length === 0) return true;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceKey = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SERVICE_KEY ||
    ''
  ).trim();
  if (!url || !serviceKey) return false;

  const endpoint = `${url.replace(/\/+$/, '')}/realtime/v1/api/broadcast`;
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messages: messages.map((m) => ({
          topic: m.topic,
          event: m.event,
          payload: m.payload,
          private: false,
        })),
      }),
      signal: AbortSignal.timeout(3000),
    });
    if (res.ok) return true;
    console.warn('[broadcastMany] REST broadcast non-2xx:', res.status);
    return false;
  } catch (err) {
    console.warn('[broadcastMany] REST broadcast warning:', err);
    return false;
  }
}

export async function broadcastToChannel(
  admin: SupabaseClient,
  channelName: string,
  event: string,
  payload: Record<string, any>
): Promise<void> {
  // Fast path: official HTTP REST Broadcast (~30ms, zero WebSocket flakiness in serverless)
  const sentViaRest = await broadcastMany([{ topic: channelName, event, payload }]);
  if (sentViaRest) return;

  // Fallback path if env vars are absent or REST temporarily fails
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
  const clampedMs = Math.max(2500, Math.min(20000, durationMs));
  const typingUntilIso = isTyping ? new Date(Date.now() + clampedMs).toISOString() : null;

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
    durationMs: isTyping ? clampedMs : 0,
    at: nowIso,
  };

  const inbox = `user_inbox_${targetUserId}`;
  const room = chatRoomChannelName(accountId, targetUserId);
  await Promise.all([
    broadcastToChannel(admin, inbox, 'typing', typingPayload),
    broadcastToChannel(admin, room, isTyping ? 'typing_start' : 'typing_stop', typingPayload),
  ]);
}

export async function fetchRecentMessagesToUser(
  admin: SupabaseClient,
  targetUserId: string,
  limit = 8
): Promise<string[]> {
  try {
    const { data } = await admin
      .from('messages')
      .select('content, sender_id')
      .eq('receiver_id', targetUserId)
      .is('room_id', null)
      .not('content', 'like', '[CONNECTION_REQUEST:%')
      .not('content', 'like', '[GIFT:%')
      .order('created_at', { ascending: false })
      .limit(limit);
    return (data || [])
      .map((m: any) =>
        String(m.content || '')
          .replace(/^\[REPLY:[\s\S]*?\]\n\n/, '')
          .replace(/\s+/g, ' ')
          .trim()
      )
      .filter((s: string) => s.length >= 2)
      .slice(0, limit);
  } catch {
    return [];
  }
}

export async function fetchGlobalLastGiftAskAt(
  admin: SupabaseClient,
  targetUserId: string
): Promise<string | null> {
  try {
    const { data } = await admin
      .from('persona_memories')
      .select('last_gift_ask_at, last_gift_hint_at')
      .eq('user_id', targetUserId)
      .limit(50);

    let maxMs = 0;
    let maxIso: string | null = null;
    for (const row of data || []) {
      for (const val of [(row as any).last_gift_ask_at, (row as any).last_gift_hint_at]) {
        if (!val) continue;
        const ms = new Date(val).getTime();
        if (Number.isFinite(ms) && ms > maxMs) {
          maxMs = ms;
          maxIso = val;
        }
      }
    }
    return maxIso;
  } catch {
    return null;
  }
}

export async function loadPersonaMemory(
  admin: SupabaseClient,
  personaId: string,
  userId: string
): Promise<PersonaMemoryRow | null> {
  const { data } = await admin
    .from('persona_memories')
    .select('facts, relationship_stage, last_interaction_at, last_gift_hint_at, last_gift_ask_at, messages_since_gift_ask')
    .eq('persona_id', personaId)
    .eq('user_id', userId)
    .maybeSingle();

  if (!data) return null;
  return {
    facts: Array.isArray(data.facts) ? data.facts : [],
    relationship_stage: (data.relationship_stage as RelationshipStage) || 'new',
    last_interaction_at: data.last_interaction_at,
    last_gift_hint_at: (data as any).last_gift_ask_at || (data as any).last_gift_hint_at || null,
  };
}

export async function savePersonaMemory(
  admin: SupabaseClient,
  personaId: string,
  userId: string,
  existing: PersonaMemoryRow | null,
  newFacts: string[],
  nextStage: RelationshipStage,
  didGiftHint = false
): Promise<void> {
  const merged = Array.from(
    new Set([
      ...(existing?.facts || []).filter((f) => typeof f === 'string' && f.trim()),
      ...newFacts.filter((f) => typeof f === 'string' && f.trim()),
    ])
  ).slice(-24);

  const nowIso = new Date().toISOString();
  const payload: Record<string, any> = {
    persona_id: personaId,
    user_id: userId,
    facts: merged,
    relationship_stage: nextStage,
    last_interaction_at: nowIso,
  };
  if (didGiftHint) {
    payload.last_gift_hint_at = nowIso;
    payload.last_gift_ask_at = nowIso;
    payload.messages_since_gift_ask = 0;
  }

  await admin.from('persona_memories').upsert(payload, { onConflict: 'persona_id,user_id' });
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

/**
 * Low-level immediate message insert + typing clear + Realtime broadcast + Push notification.
 */
async function deliverMessageImmediately(opts: {
  admin: SupabaseClient;
  senderProfile: any;
  receiverId: string;
  text: string;
}): Promise<{ messageId: string }> {
  const { admin, senderProfile, receiverId, text } = opts;
  const senderId = senderProfile.id;
  const cleanText = text.trim();
  const inbox = `user_inbox_${receiverId}`;
  const room = chatRoomChannelName(senderId, receiverId);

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

  const senderName = senderProfile.username || senderProfile.full_name || 'Someone';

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

  if (simulateTyping) {
    const computedMs = typingDurationMs ?? computeHumanTypingMs(cleanText);
    const shouldPause =
      withMicroPause && computedMs >= 4200 && (cleanText.length > 40 || Math.random() < 0.30);

    if (shouldPause) {
      const firstHalf = Math.max(
        2500,
        Math.min(Math.round(randFloat(3.3, 4.6) * 1000), Math.floor(computedMs * 0.55))
      );
      const secondHalf = Math.max(2000, computedMs - firstHalf);
      const pauseMs = Math.round(randFloat(1.5, 3.0) * 1000);

      await setAccountTypingAndPresence({
        admin,
        accountId: senderId,
        targetUserId: receiverId,
        isTyping: true,
        durationMs: firstHalf + 1800,
      });
      await sleep(firstHalf);
      await setAccountTypingAndPresence({
        admin,
        accountId: senderId,
        targetUserId: receiverId,
        isTyping: false,
      });
      await sleep(pauseMs);
      await setAccountTypingAndPresence({
        admin,
        accountId: senderId,
        targetUserId: receiverId,
        isTyping: true,
        durationMs: secondHalf + 1800,
      });
      await sleep(secondHalf);
    } else {
      await setAccountTypingAndPresence({
        admin,
        accountId: senderId,
        targetUserId: receiverId,
        isTyping: true,
        durationMs: computedMs + 1800,
      });
      await sleep(computedMs);
    }
  } else {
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

  return deliverMessageImmediately({ admin, senderProfile, receiverId, text: cleanText });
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

  // 2. Check if already accepted & whether persona has EVER sent a message in this thread
  const { data: existingMsgs } = await admin
    .from('messages')
    .select('id, sender_id, content')
    .or(
      `and(sender_id.eq.${requesterId},receiver_id.eq.${accepterId}),and(sender_id.eq.${accepterId},receiver_id.eq.${requesterId})`
    )
    .limit(40);

  const alreadyAccepted = (existingMsgs || []).some(
    (m) => m.content === '[CONNECTION_REQUEST:accepted]'
  );
  const personaMessageCount = (existingMsgs || []).filter(
    (m) =>
      m.sender_id === accepterId &&
      typeof m.content === 'string' &&
      !m.content.startsWith('[CONNECTION_REQUEST:')
  ).length;

  // Authoritative source: replace pending control rows in `messages` with `[CONNECTION_REQUEST:accepted]`
  if (!alreadyAccepted) {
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
  }

  const accepterName = accepterProfile.username || accepterProfile.full_name || 'Someone';
  if (!alreadyAccepted) {
    await admin
      .from('notifications')
      .insert({
        recipient_id: requesterId,
        sender_id: accepterId,
        type: 'LOVE_ACCEPTED',
        message: isMutualMatch
          ? `It's a Match with @${accepterName}! Tap to chat.`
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
        ? `It's a Match with @${accepterName}!`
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
  }

  // Autonomous personas (`groq_ai` & `cf_bucket`) send a natural opener (NEVER admin_relay)
  // HARD 1-OPENER-EVER RULE: if the persona has EVER sent >= 1 message in this thread, skip opener!
  if (sendOpener && isAutonomousPersonaKind(accepterProfile.persona_kind)) {
    if (personaMessageCount >= 1) {
      await logCommunityActivity(admin, {
        eventType: 'opener_skipped_existing',
        personaId: accepterId,
        targetUserId: requesterId,
        summary: `Skipped duplicate opener (persona already sent ${personaMessageCount} message(s))`,
      });
      return;
    }

    // Re-check count right before generating to guard against concurrent races
    const { count: liveCount } = await admin
      .from('messages')
      .select('id', { count: 'exact', head: true })
      .eq('sender_id', accepterId)
      .eq('receiver_id', requesterId)
      .not('content', 'like', '[CONNECTION_REQUEST:%');
    if ((liveCount || 0) >= 1) {
      return;
    }

    await sleep(fastMode ? 3500 : 6000 + Math.floor(Math.random() * 5000));

    const { data: userProfile } = await admin
      .from('profiles')
      .select('id, full_name, username, city, country_name, bio, interests, age_tier')
      .eq('id', requesterId)
      .maybeSingle();

    // Hard 13-17 Teen Safe-Space Guard
    if (userProfile?.age_tier === 'teen') return;

    // Final re-check immediately before inserting opener
    const { count: finalCount } = await admin
      .from('messages')
      .select('id', { count: 'exact', head: true })
      .eq('sender_id', accepterId)
      .eq('receiver_id', requesterId)
      .not('content', 'like', '[CONNECTION_REQUEST:%');
    if ((finalCount || 0) >= 1) {
      return;
    }

    const recentMessagesToUser = await fetchRecentMessagesToUser(admin, requesterId, 8);
    const opener = await generatePersonaOpener({
      persona: accepterProfile,
      userProfile: userProfile || { id: requesterId },
      isMatch: isMutualMatch,
      recentMessagesToUser,
      adminClient: admin,
    });
    await sendServerMessage({
      admin,
      senderProfile: accepterProfile,
      receiverId: requesterId,
      text: opener,
      simulateTyping: true,
      withMicroPause: true,
    });
  }
}

function formatMessageContentForLlm(
  rawContent: string,
  rowById: Map<string, string>,
  replyToId?: string | null
): string {
  let content = String(rawContent || '').trim();
  if (!content) return '';

  if (content.startsWith('[GIFT:')) {
    return content.replace(/^\[GIFT:[^\]]+\]\s*/, '(sent a gift) ');
  }

  // Quoted DM format: [REPLY:<msgId>:<user|other>:<quotedSnippet>]\n\n<body>
  const dmReplyMatch = content.match(/^\[REPLY:([^:\]]+):(user|other):([\s\S]*?)\]\n\n([\s\S]*)$/);
  if (dmReplyMatch) {
    const quoted = dmReplyMatch[3].replace(/\s+/g, ' ').trim().slice(0, 120);
    const body = dmReplyMatch[4].trim();
    return quoted ? `[Replying to: "${quoted}"] ${body}` : body;
  }

  // Quoted status format: [REPLY:<statusId>:<mediaPreview>] <body>
  const statusReplyMatch = content.match(/^\[REPLY:[^:\]]+:[^\]]+\]\s*([\s\S]*)$/);
  if (statusReplyMatch) {
    return `[Replying to status] ${statusReplyMatch[1].trim()}`;
  }

  // Structured reply_to_id column fallback
  if (replyToId && rowById.has(replyToId)) {
    const quoted = (rowById.get(replyToId) || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (quoted) {
      return `[Replying to: "${quoted}"] ${content}`;
    }
  }

  return content;
}

async function fetchConversationTurns(
  admin: SupabaseClient,
  personaId: string,
  userId: string
): Promise<{
  turns: ChatTurn[];
  lastUserMessageId: string | null;
  lastUserMessageText: string;
  lastUserMessageAt: string | null;
  lastMessageGapLabel: string | null;
}> {
  const { data } = await admin
    .from('messages')
    .select('id, sender_id, content, message_type, reply_to_id, created_at')
    .or(
      `and(sender_id.eq.${userId},receiver_id.eq.${personaId}),and(sender_id.eq.${personaId},receiver_id.eq.${userId})`
    )
    .order('created_at', { ascending: false })
    .limit(20);

  if (!data) {
    return {
      turns: [],
      lastUserMessageId: null,
      lastUserMessageText: '',
      lastUserMessageAt: null,
      lastMessageGapLabel: null,
    };
  }

  const cleanRows = [...data]
    .reverse()
    .filter((m) => typeof m.content === 'string' && !m.content.startsWith('[CONNECTION_REQUEST:'));

  // Build quick lookup map for reply_to_id snippets (single query only if a referenced ID isn't in the last 20 rows)
  const rowById = new Map<string, string>();
  for (const m of cleanRows) {
    const plain = String(m.content || '')
      .replace(/^\[REPLY:[\s\S]*?\]\n\n/, '')
      .replace(/^\[REPLY:[^\]]+\]\s*/, '')
      .trim();
    if (plain) rowById.set(m.id, plain);
  }
  const missingReplyIds = Array.from(
    new Set(
      cleanRows
        .map((m: any) => m.reply_to_id)
        .filter((id: any): id is string => typeof id === 'string' && id.length > 0 && !rowById.has(id))
    )
  );
  if (missingReplyIds.length > 0) {
    const { data: quotedRows } = await admin
      .from('messages')
      .select('id, content')
      .in('id', missingReplyIds);
    for (const qr of quotedRows || []) {
      if (qr?.id && typeof qr?.content === 'string') {
        rowById.set(qr.id, qr.content.replace(/^\[REPLY:[\s\S]*?\]\n\n/, '').trim());
      }
    }
  }

  let lastUserMessageId: string | null = null;
  let lastUserMessageText = '';
  let lastUserMessageAt: string | null = null;
  let lastUserIdx = -1;
  for (let i = cleanRows.length - 1; i >= 0; i--) {
    if (cleanRows[i].sender_id === userId) {
      lastUserIdx = i;
      lastUserMessageId = cleanRows[i].id;
      lastUserMessageText = formatMessageContentForLlm(
        cleanRows[i].content,
        rowById,
        (cleanRows[i] as any).reply_to_id
      );
      lastUserMessageAt = cleanRows[i].created_at || null;
      break;
    }
  }

  // Compute elapsed gap between the message BEFORE the current user burst and the latest user message
  let lastMessageGapLabel: string | null = null;
  if (lastUserIdx > 0 && lastUserMessageAt) {
    let prevBeforeBurstIdx = lastUserIdx - 1;
    while (prevBeforeBurstIdx > 0 && cleanRows[prevBeforeBurstIdx].sender_id === userId) {
      prevBeforeBurstIdx -= 1;
    }
    const prevAt = cleanRows[prevBeforeBurstIdx]?.created_at;
    lastMessageGapLabel = formatElapsedGap(prevAt, lastUserMessageAt);
  }

  const turns: ChatTurn[] = cleanRows.map((m: any) => ({
    role: m.sender_id === personaId ? 'assistant' : 'user',
    content: formatMessageContentForLlm(m.content, rowById, m.reply_to_id),
  }));

  return { turns, lastUserMessageId, lastUserMessageText, lastUserMessageAt, lastMessageGapLabel };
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
  attempts?: number;
}

export type DmChoreographyPhase =
  | 'reading'
  | 'typing_1'
  | 'pause'
  | 'typing_2'
  | 'send_bubble'
  | 'typo_fix';

export interface DmChoreographyState {
  phase: DmChoreographyPhase;
  bubbles: string[];
  plans: BubbleTypingStepPlan[];
  bubbleIdx: number;
  newFacts: string[];
  nextStage: RelationshipStage;
  savedMemory?: boolean;
  didGiftHint?: boolean;
  lastUserMessageAt?: string | null;
}

export interface ExecuteActionResult {
  deferTo?: {
    scheduledFor: string;
    payload: Record<string, any>;
  };
}

/**
 * Runs or resumes a multi-step human DM reply state machine:
 *   coalesce burst check -> Seen (blue ✓✓) -> Reading Pause (3-10s) ->
 *   typing_1 -> [pause 1.5-2.5s on >45 chars -> typing_2] -> send_bubble -> [typo_fix / next bubble]
 * Steps run smoothly inline while within `deadlineMs`, and cleanly hand off via `deferTo`.
 */
async function executeReplyDmStateMachine(opts: {
  admin: SupabaseClient;
  persona: any;
  userProfile: any;
  targetUserId: string;
  jobId: string;
  jobPayload: Record<string, any> | null;
  flags: Awaited<ReturnType<typeof getEngineFeatureFlags>>;
  deadlineMs: number;
}): Promise<ExecuteActionResult> {
  const { admin, persona, userProfile, targetUserId, jobId, flags, deadlineMs } = opts;

  // Burst-coalescing guard: if a newer pending reply_dm job exists for this exact thread,
  // exit immediately so ONLY the newest job replies once to the full message burst.
  const { data: newerPending } = await admin
    .from('persona_action_queue')
    .select('id')
    .eq('persona_id', persona.id)
    .eq('target_user_id', targetUserId)
    .eq('action_type', 'reply_dm')
    .eq('status', 'pending')
    .neq('id', jobId)
    .limit(1)
    .maybeSingle();

  if (newerPending?.id) {
    return {};
  }

  let existingState = opts.jobPayload?.choreography as DmChoreographyState | undefined;

  // If resuming deferred choreography, verify no newer user message arrived mid-typing.
  // If a new user message arrived, discard stale bubbles and regenerate once for the full burst!
  if (existingState?.lastUserMessageAt && existingState.bubbleIdx === 0) {
    const { data: newerMsg } = await admin
      .from('messages')
      .select('id')
      .eq('sender_id', targetUserId)
      .eq('receiver_id', persona.id)
      .gt('created_at', existingState.lastUserMessageAt)
      .not('content', 'like', '[CONNECTION_REQUEST:%')
      .limit(1)
      .maybeSingle();
    if (newerMsg?.id) {
      existingState = undefined;
    }
  }

  let state: DmChoreographyState;
  let memory: PersonaMemoryRow | null = null;

  if (existingState && Array.isArray(existingState.bubbles) && existingState.bubbles.length > 0) {
    state = { ...existingState };
  } else {
    // Phase 1: Inspect last 20 messages + quoted replies + saved memory + cross-persona uniqueness + global gift-ask cooldown
    const [
      { turns: history, lastUserMessageId, lastUserMessageText, lastUserMessageAt, lastMessageGapLabel },
      loadedMemory,
      recentMessagesToUser,
      globalLastGiftAskAt,
    ] = await Promise.all([
      fetchConversationTurns(admin, persona.id, targetUserId),
      loadPersonaMemory(admin, persona.id, targetUserId),
      fetchRecentMessagesToUser(admin, targetUserId, 8),
      fetchGlobalLastGiftAskAt(admin, targetUserId),
    ]);
    memory = loadedMemory;

    // Skip if persona already spoke last (user didn't send anything new)
    if (history.length > 0 && history[history.length - 1].role === 'assistant') {
      return {};
    }
    if (history.length === 0) {
      return {};
    }

    // Phase 2: Come Online + Mark user's message(s) Seen (blue ✓✓) BEFORE typing!
    const readStartedAt = Date.now();
    await markIncomingMessagesSeen(admin, persona.id, targetUserId);

    const isActiveChatMode = Boolean(opts.jobPayload?.activeChatMode);
    // Snappy reading pause in active back-and-forth (0.8-1.6s overlapped with LLM); normal 2.2-5.0s otherwise
    const readingLagMs = isActiveChatMode
      ? Math.round(randFloat(0.8, 1.6) * 1000)
      : Math.round(randFloat(2.2, 5.0) * 1000);

    let generated: Awaited<ReturnType<typeof generatePersonaDmReply>>;
    try {
      const [genRes] = await Promise.all([
        generatePersonaDmReply({
          persona,
          userProfile,
          history,
          memory,
          enableTyposAndSplit: flags.enableTyposAndSplit,
          lastMessageGapLabel,
          recentMessagesToUser,
          globalLastGiftAskAt,
          adminClient: admin,
        }),
        (async () => {
          if (lastUserMessageId) {
            const isMature = computePersonaAge(persona) >= 38;
            const emoji = maybePickTapbackReaction(
              lastUserMessageText,
              flags.enableTapbackReactions,
              isMature
            );
            if (emoji) {
              await sleep(Math.min(readingLagMs * 0.45, 2600));
              await reactToMessage(admin, persona.id, targetUserId, lastUserMessageId, emoji);
            }
          }
        })(),
      ]);
      generated = genRes;
    } catch (err: any) {
      const summary =
        err instanceof PersonaLlmUnavailableError
          ? err.errorSummary
          : String(err?.message || err);
      await logCommunityActivity(admin, {
        eventType: 'llm_failure',
        personaId: persona.id,
        targetUserId,
        summary: `reply_dm failed (will retry): ${summary}`,
      });
      throw err;
    }

    const plans = buildBubbleTypingPlan(generated.bubbles);
    state = {
      phase: 'reading',
      bubbles: generated.bubbles,
      plans,
      bubbleIdx: 0,
      newFacts: generated.newFacts,
      nextStage: generated.nextStage,
      savedMemory: false,
      didGiftHint: generated.didGiftHint,
      lastUserMessageAt,
    };

    const elapsedRead = Date.now() - readStartedAt;
    const remainingReadMs = Math.max(0, readingLagMs - elapsedRead);
    if (remainingReadMs > 0) {
      if (Date.now() + remainingReadMs + 2500 > deadlineMs) {
        return {
          deferTo: {
            scheduledFor: new Date(Date.now() + remainingReadMs).toISOString(),
            payload: { ...(opts.jobPayload || {}), choreography: { ...state, phase: 'typing_1' } },
          },
        };
      }
      await sleep(remainingReadMs);
    }
    state.phase = 'typing_1';
  }

  const persistMemoryOnce = async () => {
    if (state.savedMemory) return;
    state.savedMemory = true;
    const mem = memory ?? (await loadPersonaMemory(admin, persona.id, targetUserId));
    await savePersonaMemory(
      admin,
      persona.id,
      targetUserId,
      mem,
      state.newFacts,
      state.nextStage,
      Boolean(state.didGiftHint)
    );
  };

  // Step through phases smoothly until all bubbles are sent or we approach `deadlineMs`
  while (state.bubbleIdx < state.bubbles.length) {
    const bubbleText = state.bubbles[state.bubbleIdx];
    const plan = state.plans[state.bubbleIdx] || buildBubbleTypingPlan([bubbleText])[0];

    if (state.phase === 'reading') {
      state.phase = 'typing_1';
    }

    if (state.phase === 'typo_fix') {
      const waitMs = plan.preDelayMs || Math.round(randFloat(2.5, 3.6) * 1000);
      if (Date.now() + waitMs + 2500 > deadlineMs) {
        return {
          deferTo: {
            scheduledFor: new Date(Date.now() + waitMs).toISOString(),
            payload: { ...(opts.jobPayload || {}), choreography: { ...state, phase: 'typing_1' } },
          },
        };
      }
      await sleep(waitMs);
      state.phase = 'typing_1';
    }

    if (state.phase === 'typing_1') {
      // Turn live emerald `typing...` ON for typing1Ms
      await setAccountTypingAndPresence({
        admin,
        accountId: persona.id,
        targetUserId,
        isTyping: true,
        durationMs: plan.typing1Ms + 2500,
      });

      const nextPhase: DmChoreographyPhase = plan.hasPause ? 'pause' : 'send_bubble';
      if (Date.now() + plan.typing1Ms + 2500 > deadlineMs) {
        return {
          deferTo: {
            scheduledFor: new Date(Date.now() + plan.typing1Ms).toISOString(),
            payload: { ...(opts.jobPayload || {}), choreography: { ...state, phase: nextPhase } },
          },
        };
      }
      await sleep(plan.typing1Ms);
      state.phase = nextPhase;
    }

    if (state.phase === 'pause') {
      // Mid-typing hesitation ("rethinking / backspacing"): turn typing... OFF for 1.5-3s
      await setAccountTypingAndPresence({
        admin,
        accountId: persona.id,
        targetUserId,
        isTyping: false,
      });

      const pauseMs = plan.pauseMs || Math.round(randFloat(1.5, 3.0) * 1000);
      if (Date.now() + pauseMs + 2500 > deadlineMs) {
        return {
          deferTo: {
            scheduledFor: new Date(Date.now() + pauseMs).toISOString(),
            payload: { ...(opts.jobPayload || {}), choreography: { ...state, phase: 'typing_2' } },
          },
        };
      }
      await sleep(pauseMs);
      state.phase = 'typing_2';
    }

    if (state.phase === 'typing_2') {
      const t2Ms = plan.typing2Ms || Math.round(randFloat(2.5, 5.5) * 1000);
      await setAccountTypingAndPresence({
        admin,
        accountId: persona.id,
        targetUserId,
        isTyping: true,
        durationMs: t2Ms + 2500,
      });

      if (Date.now() + t2Ms + 2500 > deadlineMs) {
        return {
          deferTo: {
            scheduledFor: new Date(Date.now() + t2Ms).toISOString(),
            payload: { ...(opts.jobPayload || {}), choreography: { ...state, phase: 'send_bubble' } },
          },
        };
      }
      await sleep(t2Ms);
      state.phase = 'send_bubble';
    }

    if (state.phase === 'send_bubble') {
      await deliverMessageImmediately({
        admin,
        senderProfile: persona,
        receiverId: targetUserId,
        text: bubbleText,
      });

      state.bubbleIdx += 1;
      if (state.bubbleIdx < state.bubbles.length) {
        const nextPlan = state.plans[state.bubbleIdx];
        if (nextPlan?.isCorrection) {
          state.phase = 'typo_fix';
        } else {
          const gapMs = nextPlan?.preDelayMs || Math.round(randFloat(1.8, 3.4) * 1000);
          if (Date.now() + gapMs + 2500 > deadlineMs) {
            return {
              deferTo: {
                scheduledFor: new Date(Date.now() + gapMs).toISOString(),
                payload: { ...(opts.jobPayload || {}), choreography: { ...state, phase: 'typing_1' } },
              },
            };
          }
          await sleep(gapMs);
          state.phase = 'typing_1';
        }
      }
    }
  }

  await persistMemoryOnce();
  return {};
}

export async function executeQueuedAction(
  admin: SupabaseClient,
  job: QueuedActionRow,
  opts: { deadlineMs?: number } = {}
): Promise<ExecuteActionResult> {
  const deadlineMs = opts.deadlineMs ?? Date.now() + 42000;

  const { data: persona } = await admin
    .from('profiles')
    .select('*')
    .eq('id', job.persona_id)
    .maybeSingle();

  // HARD GUARDRAIL 1: AI jobs run ONLY on autonomous AI personas (`groq_ai` + `cf_bucket`), NEVER real users or `admin_relay`
  if (!persona || !isAutonomousPersonaKind(persona.persona_kind)) {
    return {};
  }

  if (job.action_type === 'post_status') {
    const text = await generateStatusText({ persona, adminClient: admin });
    const res = await createAndPostPersonaStatus(admin, persona, text);
    if (!res.ok) throw new Error(res.error || 'Status post failed');
    return {};
  }

  const targetUserId = job.target_user_id;
  if (!targetUserId) return {};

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
    return {};
  }

  const flags = await getEngineFeatureFlags(admin);

  if (job.action_type === 'reply_dm') {
    return executeReplyDmStateMachine({
      admin,
      persona,
      userProfile,
      targetUserId,
      jobId: job.id,
      jobPayload: job.payload,
      flags,
      deadlineMs,
    });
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
      adminClient: admin,
    });
    await sleep(Math.round(randFloat(3.0, 6.0) * 1000));
    for (let i = 0; i < bubbles.length; i++) {
      if (i > 0) await sleep(Math.round(randFloat(1.8, 3.2) * 1000));
      await sendServerMessage({
        admin,
        senderProfile: persona,
        receiverId: targetUserId,
        text: bubbles[i],
        simulateTyping: true,
        withMicroPause: i === 0,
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
    return {};
  }

  if (job.action_type === 'call_textback') {
    if (!flags.enableCallTextback) return {};
    const callType = job.payload?.callType === 'video' ? 'video' : 'voice';
    const memory = await loadPersonaMemory(admin, persona.id, targetUserId);
    const msg = await generateMissedCallTextback({
      persona,
      userProfile,
      callType,
      memory,
      adminClient: admin,
    });
    await sendServerMessage({
      admin,
      senderProfile: persona,
      receiverId: targetUserId,
      text: msg,
      simulateTyping: true,
    });
    return {};
  }

  if (job.action_type === 'accept_request') {
    if (!flags.enableAutoAccept) return {};
    await acceptChatRequestAsAccount({
      admin,
      accepterProfile: persona,
      requesterId: targetUserId,
      isMutualMatch: false,
      sendOpener: true,
      fastMode: flags.speedMode === 'fast_test',
    });
    return {};
  }

  if (job.action_type === 'delayed_match') {
    if (!flags.enableAutoAccept) return {};
    await acceptChatRequestAsAccount({
      admin,
      accepterProfile: persona,
      requesterId: targetUserId,
      isMutualMatch: true,
      sendOpener: true,
      fastMode: flags.speedMode === 'fast_test',
    });
    return {};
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

    // 1-opener-ever rule: never send a wave opener if persona already sent a message in this thread
    const { count: existingCount } = await admin
      .from('messages')
      .select('id', { count: 'exact', head: true })
      .eq('sender_id', persona.id)
      .eq('receiver_id', targetUserId)
      .not('content', 'like', '[CONNECTION_REQUEST:%');

    if ((existingCount || 0) === 0 && Math.random() < 0.78) {
      const opener = await generatePersonaOpener({
        persona,
        userProfile,
        isMatch: false,
        adminClient: admin,
      });
      await sendServerMessage({
        admin,
        senderProfile: persona,
        receiverId: targetUserId,
        text: opener,
        simulateTyping: true,
      });
    }
    return {};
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

  return {};
}
