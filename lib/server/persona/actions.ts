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
  type ChatTurn,
  type PersonaMemoryRow,
  type RelationshipStage,
} from '../../ai/personaEngine';
import { isAutonomousPersonaKind } from '../../ai/persona/types';
import {
  computePersonaAge,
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
 * Character-accurate human phone-thumb typing duration:
 *   typingSeconds = clamp((bubbleChars / random(3.5, 5.0)) + random(1.2, 2.8), 2.5, 18.0)
 * Example: 12-char "im good wbu" -> ~4-5s; 55-char sentence -> ~13-17s.
 */
export function computeHumanTypingMs(text: string): number {
  const len = String(text || '').trim().length;
  const cps = randFloat(3.5, 5.0);
  const overhead = randFloat(1.2, 2.8);
  const secs = Math.max(2.5, Math.min(18.0, len / cps + overhead));
  return Math.round(secs * 1000);
}

export interface BubbleTypingStepPlan {
  totalMs: number;
  hasPause: boolean;
  typing1Ms: number;
  pauseMs: number;
  typing2Ms: number;
  preDelayMs: number; // gap before starting this bubble (4-7s for *correction, 1.8-3.4s for normal 2nd bubble)
  isCorrection: boolean;
}

export function buildBubbleTypingPlan(bubbles: string[]): BubbleTypingStepPlan[] {
  return bubbles.map((b, idx) => {
    const isCorrection = b.startsWith('*');
    const totalMs = isCorrection
      ? Math.round(Math.max(2200, Math.min(5200, computeHumanTypingMs(b) * 0.72)))
      : computeHumanTypingMs(b);

    // Mid-typing hesitation ("rethinking / backspacing") on >40 chars or ~30% of normal bubbles
    const hasPause = !isCorrection && totalMs >= 4200 && (b.length > 40 || Math.random() < 0.30);
    const typing1Ms = hasPause
      ? Math.max(2500, Math.min(Math.round(randFloat(3.3, 4.6) * 1000), Math.floor(totalMs * 0.55)))
      : totalMs;
    const pauseMs = hasPause ? Math.round(randFloat(1.5, 3.0) * 1000) : 0;
    const typing2Ms = hasPause ? Math.max(2000, totalMs - typing1Ms) : 0;

    let preDelayMs = 0;
    if (idx > 0) {
      preDelayMs = isCorrection
        ? Math.round(randFloat(4.0, 7.0) * 1000) // Realistic 4-7s gap before sending *correction
        : Math.round(randFloat(1.8, 3.4) * 1000);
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

export async function loadPersonaMemory(
  admin: SupabaseClient,
  personaId: string,
  userId: string
): Promise<PersonaMemoryRow | null> {
  const { data } = await admin
    .from('persona_memories')
    .select('facts, relationship_stage, last_interaction_at, last_gift_hint_at')
    .eq('persona_id', personaId)
    .eq('user_id', userId)
    .maybeSingle();

  if (!data) return null;
  return {
    facts: Array.isArray(data.facts) ? data.facts : [],
    relationship_stage: (data.relationship_stage as RelationshipStage) || 'new',
    last_interaction_at: data.last_interaction_at,
    last_gift_hint_at: (data as any).last_gift_hint_at || null,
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

  const accepterName = accepterProfile.username || accepterProfile.full_name || 'Someone';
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

  // Autonomous personas (`groq_ai` & `cf_bucket`) send a natural opener (NEVER admin_relay)
  if (sendOpener && isAutonomousPersonaKind(accepterProfile.persona_kind)) {
    await sleep(fastMode ? 3500 : 8000 + Math.floor(Math.random() * 6000));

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
    .limit(20);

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
}

export interface ExecuteActionResult {
  deferTo?: {
    scheduledFor: string;
    payload: Record<string, any>;
  };
}

/**
 * Runs or resumes a multi-step human DM reply state machine:
 *   reading (3-12s after Seen) -> typing_1 -> [pause 1.5-3s -> typing_2] -> send_bubble -> [typo_fix / next bubble]
 * Steps run smoothly inline while within `deadlineMs`, and cleanly hand off to the queue via `deferTo`
 * before a Vercel serverless timeout can ever happen — keeping live emerald `typing...` active on the user's phone!
 */
async function executeReplyDmStateMachine(opts: {
  admin: SupabaseClient;
  persona: any;
  userProfile: any;
  targetUserId: string;
  jobPayload: Record<string, any> | null;
  flags: Awaited<ReturnType<typeof getEngineFeatureFlags>>;
  deadlineMs: number;
}): Promise<ExecuteActionResult> {
  const { admin, persona, userProfile, targetUserId, flags, deadlineMs } = opts;
  const existingState = opts.jobPayload?.choreography as DmChoreographyState | undefined;

  let state: DmChoreographyState;
  let memory: PersonaMemoryRow | null = null;

  if (existingState && Array.isArray(existingState.bubbles) && existingState.bubbles.length > 0) {
    state = { ...existingState };
  } else {
    // Phase 1: Inspect conversation + load memory
    const [{ turns: history, lastUserMessageId, lastUserMessageText }, loadedMemory] =
      await Promise.all([
        fetchConversationTurns(admin, persona.id, targetUserId),
        loadPersonaMemory(admin, persona.id, targetUserId),
      ]);
    memory = loadedMemory;

    // Skip if persona already spoke last (user didn't send anything new)
    if (history.length > 0 && history[history.length - 1].role === 'assistant') {
      return {};
    }

    // Phase 2: Come Online + Mark user's message(s) Seen (blue ✓✓) BEFORE typing!
    const readStartedAt = Date.now();
    await markIncomingMessagesSeen(admin, persona.id, targetUserId);

    // Reading Lag FIRST: 3 to 12 seconds BEFORE showing typing...
    // Run LLM generation IN PARALLEL with the reading lag so zero time is wasted!
    const readingLagMs = Math.round(randFloat(3.0, 12.0) * 1000);

    const [generated] = await Promise.all([
      generatePersonaDmReply({
        persona,
        userProfile,
        history,
        memory,
        enableTyposAndSplit: flags.enableTyposAndSplit,
        adminClient: admin,
      }),
      // Small natural reading pause before optional tapback
      (async () => {
        if (lastUserMessageId) {
          const isMature = computePersonaAge(persona) >= 38;
          const emoji = maybePickTapbackReaction(
            lastUserMessageText,
            flags.enableTapbackReactions,
            isMature
          );
          if (emoji) {
            await sleep(Math.min(readingLagMs * 0.45, 2800));
            await reactToMessage(admin, persona.id, targetUserId, lastUserMessageId, emoji);
          }
        }
      })(),
    ]);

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
      const waitMs = plan.preDelayMs || Math.round(randFloat(4.0, 7.0) * 1000);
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

    if (Math.random() < 0.78) {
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
