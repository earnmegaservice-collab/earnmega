// Action queue scheduling and atomic processing for autonomous `groq_ai` personas.
// Strictly ignores `admin_relay` accounts everywhere.

import type { SupabaseClient } from '@supabase/supabase-js';
import { executeQueuedAction, type QueuedActionRow } from './actions';
import { isPersonaAwake, nextAwakeTimestamp } from './presence';

export type QueueActionType =
  | 'reply_dm'
  | 'accept_request'
  | 'gift_thank_you'
  | 'delayed_match'
  | 'post_status'
  | 'wave_reply';

function randInt(min: number, max: number): number {
  return min + Math.floor(Math.random() * (max - min + 1));
}

function deterministicWaitMinutes(seed: string, min = 3, max = 30): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return min + (h % (max - min + 1));
}

export async function enqueuePersonaAction(
  admin: SupabaseClient,
  opts: {
    actionType: QueueActionType;
    personaId: string;
    targetUserId?: string | null;
    payload?: Record<string, any>;
    scheduledFor: string;
    dedupe?: boolean;
  }
): Promise<{ id: string | null }> {
  if (opts.dedupe && opts.targetUserId) {
    const { data: existing } = await admin
      .from('persona_action_queue')
      .select('id, status')
      .eq('persona_id', opts.personaId)
      .eq('target_user_id', opts.targetUserId)
      .eq('action_type', opts.actionType)
      .in('status', ['pending', 'processing'])
      .limit(1)
      .maybeSingle();

    if (existing?.id) {
      return { id: existing.id };
    }
  }

  const { data, error } = await admin
    .from('persona_action_queue')
    .insert({
      action_type: opts.actionType,
      persona_id: opts.personaId,
      target_user_id: opts.targetUserId ?? null,
      payload: opts.payload || {},
      scheduled_for: opts.scheduledFor,
      status: 'pending',
    })
    .select('id')
    .maybeSingle();

  if (error) {
    console.warn('[persona:queue] enqueue warning:', error.message);
    return { id: null };
  }
  return { id: data?.id || null };
}

export async function scheduleDmReply(
  admin: SupabaseClient,
  opts: {
    persona: any;
    userId: string;
    messageId?: string;
    content?: string;
  }
): Promise<{ jobId: string | null; delayMs: number; inlineEligible: boolean }> {
  if (opts.persona?.persona_kind !== 'groq_ai') {
    return { jobId: null, delayMs: 0, inlineEligible: false };
  }

  const awake = isPersonaAwake(opts.persona);
  const busyBreak = Math.random() < 0.14;
  let scheduledForIso: string;
  let delayMs: number;
  let inlineEligible = false;

  if (awake && !busyBreak) {
    // Realistic human quick reply: 8–38s (occasionally longer)
    const sec = Math.random() < 0.85 ? randInt(8, 28) : randInt(29, 44);
    delayMs = sec * 1000;
    scheduledForIso = new Date(Date.now() + delayMs).toISOString();
    inlineEligible = true;
  } else if (awake && busyBreak) {
    delayMs = randInt(2, 4) * 60 * 1000;
    scheduledForIso = new Date(Date.now() + delayMs).toISOString();
  } else {
    // Sleeping / offline: 12–90 min later or next wake window
    if (Math.random() < 0.35) {
      delayMs = randInt(12, 90) * 60 * 1000;
      scheduledForIso = new Date(Date.now() + delayMs).toISOString();
    } else {
      scheduledForIso = nextAwakeTimestamp(opts.persona);
      delayMs = Math.max(60000, new Date(scheduledForIso).getTime() - Date.now());
    }
  }

  const { id } = await enqueuePersonaAction(admin, {
    actionType: 'reply_dm',
    personaId: opts.persona.id,
    targetUserId: opts.userId,
    payload: { messageId: opts.messageId || null },
    scheduledFor: scheduledForIso,
    dedupe: true,
  });

  return { jobId: id, delayMs, inlineEligible };
}

export async function scheduleGiftThankYou(
  admin: SupabaseClient,
  opts: {
    persona: any;
    userId: string;
    giftId: string;
    giftName: string;
    giftCost: number;
  }
): Promise<{ jobId: string | null; delayMs: number }> {
  if (opts.persona?.persona_kind !== 'groq_ai') {
    return { jobId: null, delayMs: 0 };
  }
  const delayMs = randInt(4, 12) * 1000;
  const scheduledFor = new Date(Date.now() + delayMs).toISOString();
  const { id } = await enqueuePersonaAction(admin, {
    actionType: 'gift_thank_you',
    personaId: opts.persona.id,
    targetUserId: opts.userId,
    payload: { giftId: opts.giftId, giftName: opts.giftName, giftCost: opts.giftCost },
    scheduledFor,
    dedupe: false,
  });
  return { jobId: id, delayMs };
}

export async function scheduleFindDelayedMatch(
  admin: SupabaseClient,
  opts: {
    persona: any;
    userId: string;
    isSuperlike: boolean;
  }
): Promise<{ matched: boolean; scheduledFor?: string }> {
  if (opts.persona?.persona_kind !== 'groq_ai') {
    return { matched: false };
  }
  // Roll natural match timing:
  // ~35% (55% superlike) in 1–3 min, ~45% in 10–35 min, ~20% don't match immediately
  const roll = Math.random();
  const fastThreshold = opts.isSuperlike ? 0.55 : 0.35;
  const medThreshold = opts.isSuperlike ? 0.92 : 0.8;

  if (roll >= medThreshold) {
    return { matched: false };
  }

  const delayMs =
    roll < fastThreshold
      ? randInt(60, 180) * 1000
      : randInt(10, 35) * 60 * 1000;
  const scheduledFor = new Date(Date.now() + delayMs).toISOString();

  await enqueuePersonaAction(admin, {
    actionType: 'delayed_match',
    personaId: opts.persona.id,
    targetUserId: opts.userId,
    payload: { isSuperlike: opts.isSuperlike },
    scheduledFor,
    dedupe: true,
  });

  return { matched: true, scheduledFor };
}

export async function sweepPendingRequestsForPersonas(
  admin: SupabaseClient
): Promise<{ scheduled: number }> {
  // Fetch ONLY autonomous `groq_ai` persona IDs (strictly excludes `admin_relay`)
  const { data: aiProfiles } = await admin
    .from('profiles')
    .select('id')
    .eq('persona_kind', 'groq_ai')
    .limit(600);

  const aiIds = (aiProfiles || []).map((r) => r.id);
  if (aiIds.length === 0) return { scheduled: 0 };

  const { data: pendingReqs } = await admin
    .from('chat_requests')
    .select('id, sender_id, receiver_id, created_at')
    .eq('status', 'pending')
    .in('receiver_id', aiIds)
    .order('created_at', { ascending: true })
    .limit(80);

  if (!pendingReqs || pendingReqs.length === 0) return { scheduled: 0 };

  const { data: existingJobs } = await admin
    .from('persona_action_queue')
    .select('persona_id, target_user_id')
    .eq('action_type', 'accept_request')
    .in('status', ['pending', 'processing', 'done'])
    .in('persona_id', aiIds)
    .limit(1000);

  const seen = new Set(
    (existingJobs || []).map((j) => `${j.persona_id}:${j.target_user_id}`)
  );

  let scheduled = 0;
  for (const req of pendingReqs) {
    const key = `${req.receiver_id}:${req.sender_id}`;
    if (seen.has(key)) continue;
    const baseMs = new Date(req.created_at || Date.now()).getTime();
    const waitMin = deterministicWaitMinutes(`${req.id}:${req.receiver_id}`, 3, 30);
    const targetMs = Math.max(Date.now() - 1000, baseMs + waitMin * 60 * 1000);
    await enqueuePersonaAction(admin, {
      actionType: 'accept_request',
      personaId: req.receiver_id,
      targetUserId: req.sender_id,
      payload: { requestId: req.id },
      scheduledFor: new Date(targetMs).toISOString(),
      dedupe: true,
    });
    seen.add(key);
    scheduled += 1;
  }

  return { scheduled };
}

export async function processDueQueue(
  admin: SupabaseClient,
  opts: { limit?: number; jobId?: string | null; targetUserId?: string } = {}
): Promise<{ processed: number; succeeded: number; failed: number }> {
  const limit = Math.max(1, Math.min(opts.limit ?? 12, 25));

  let q = admin
    .from('persona_action_queue')
    .select('id, action_type, persona_id, target_user_id, payload, attempts')
    .eq('status', 'pending')
    .lt('attempts', 3)
    .order('scheduled_for', { ascending: true })
    .limit(limit);

  if (opts.jobId) {
    q = q.eq('id', opts.jobId);
  } else {
    q = q.lte('scheduled_for', new Date().toISOString());
    if (opts.targetUserId) {
      q = q.eq('target_user_id', opts.targetUserId);
    }
  }

  const { data: rows, error } = await q;
  if (error || !rows || rows.length === 0) {
    return { processed: 0, succeeded: 0, failed: 0 };
  }

  let succeeded = 0;
  let failed = 0;

  for (const row of rows) {
    // Atomically claim job
    const { data: claimed } = await admin
      .from('persona_action_queue')
      .update({ status: 'processing', attempts: Number(row.attempts || 0) + 1 })
      .eq('id', row.id)
      .eq('status', 'pending')
      .select('id')
      .maybeSingle();

    if (!claimed) continue;

    try {
      await executeQueuedAction(admin, row as QueuedActionRow);
      await admin
        .from('persona_action_queue')
        .update({ status: 'done', last_error: null })
        .eq('id', row.id);
      succeeded += 1;
    } catch (err: any) {
      const nextAttempts = Number(row.attempts || 0) + 1;
      await admin
        .from('persona_action_queue')
        .update({
          status: nextAttempts >= 3 ? 'failed' : 'pending',
          last_error: String(err?.message || err).slice(0, 300),
          scheduled_for: new Date(Date.now() + 2 * 60 * 1000).toISOString(),
        })
        .eq('id', row.id);
      failed += 1;
    }
  }

  return { processed: succeeded + failed, succeeded, failed };
}
