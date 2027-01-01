// Action queue scheduling and atomic processing for autonomous AI personas (`groq_ai` + `cf_bucket`).
// Strictly ignores `admin_relay` accounts AND strictly enforces 13-17 Teen Safe-Space wall.

import type { SupabaseClient } from '@supabase/supabase-js';
import { isAutonomousPersonaKind } from '../../ai/persona/types';
import { executeQueuedAction, logCommunityActivity, type QueuedActionRow } from './actions';
import { PersonaLlmUnavailableError } from '../../ai/personaEngine';
import { fetchReconciledConnectionsForTargets } from './connectionRequests';
import { isPersonaAwake } from './presence';

export type QueueActionType =
  | 'reply_dm'
  | 'accept_request'
  | 'gift_thank_you'
  | 'delayed_match'
  | 'post_status'
  | 'wave_reply'
  | 'call_textback'
  | 'status_view_react';

export interface EngineSettingsSnapshot {
  enabled: boolean;
  speedMode: 'natural' | 'fast_test';
  enableAutoAccept: boolean;
  enableCallTextback: boolean;
  enableStatusReactions: boolean;
}

function randInt(min: number, max: number): number {
  return min + Math.floor(Math.random() * (max - min + 1));
}

export async function loadCommunityEngineSettings(
  admin: SupabaseClient
): Promise<EngineSettingsSnapshot> {
  const { data } = await admin
    .from('community_engine_settings')
    .select('enabled, speed_mode, reply_speed_mode, enable_auto_accept, enable_call_textback, enable_status_reactions')
    .eq('id', 1)
    .maybeSingle();

  const rawSpeed = data?.speed_mode || data?.reply_speed_mode || 'natural';
  return {
    enabled: data?.enabled !== false,
    speedMode: rawSpeed === 'fast_test' ? 'fast_test' : 'natural',
    enableAutoAccept: data?.enable_auto_accept !== false,
    enableCallTextback: data?.enable_call_textback !== false,
    enableStatusReactions: data?.enable_status_reactions !== false,
  };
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
    coalescePending?: boolean;
  }
): Promise<{ id: string | null }> {
  // Coalesce burst messages: cancel older pending jobs for same pair & actionType so
  // the persona reads all consecutive messages together and sends ONE cohesive response.
  if (opts.coalescePending && opts.targetUserId) {
    await admin
      .from('persona_action_queue')
      .update({ status: 'cancelled', locked_at: null })
      .eq('persona_id', opts.personaId)
      .eq('target_user_id', opts.targetUserId)
      .eq('action_type', opts.actionType)
      .eq('status', 'pending')
      .then(() => {}, () => {});
  } else if (opts.dedupe && opts.targetUserId) {
    // Cross-dedupe accept_request & delayed_match so a pair can NEVER get both queued at once
    const dedupeTypes =
      opts.actionType === 'accept_request' || opts.actionType === 'delayed_match'
        ? ['accept_request', 'delayed_match']
        : [opts.actionType];

    const { data: existing } = await admin
      .from('persona_action_queue')
      .select('id, status')
      .eq('persona_id', opts.personaId)
      .eq('target_user_id', opts.targetUserId)
      .in('action_type', dedupeTypes)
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
    // Gracefully handle unique partial index race (uq_persona_action_queue_active_accept)
    if (error.code === '23505' || /duplicate key/i.test(error.message)) {
      return { id: null };
    }
    console.warn('[persona:queue] enqueue warning:', error.message);
    return { id: null };
  }
  return { id: data?.id || null };
}

async function hasAlreadyAcceptedOrMessaged(
  admin: SupabaseClient,
  personaId: string,
  userId: string
): Promise<boolean> {
  const [{ count: msgCount }, { data: doneJob }] = await Promise.all([
    admin
      .from('messages')
      .select('id', { count: 'exact', head: true })
      .eq('sender_id', personaId)
      .eq('receiver_id', userId)
      .not('content', 'like', '[CONNECTION_REQUEST:%'),
    admin
      .from('persona_action_queue')
      .select('id')
      .eq('persona_id', personaId)
      .eq('target_user_id', userId)
      .in('action_type', ['accept_request', 'delayed_match'])
      .eq('status', 'done')
      .limit(1)
      .maybeSingle(),
  ]);
  return (msgCount || 0) >= 1 || Boolean(doneJob?.id);
}

/**
 * Schedules an autonomous `accept_request` job for `groq_ai` or `cf_bucket` personas.
 */
export async function scheduleAcceptRequest(
  admin: SupabaseClient,
  opts: {
    persona: any;
    userId: string;
    requestId?: string | null;
    createdAtIso?: string | null;
  }
): Promise<{ jobId: string | null; delayMs: number; inlineEligible: boolean }> {
  if (!isAutonomousPersonaKind(opts.persona?.persona_kind)) {
    return { jobId: null, delayMs: 0, inlineEligible: false };
  }

  const settings = await loadCommunityEngineSettings(admin);
  if (!settings.enabled || !settings.enableAutoAccept) {
    return { jobId: null, delayMs: 0, inlineEligible: false };
  }

  if (await hasAlreadyAcceptedOrMessaged(admin, opts.persona.id, opts.userId)) {
    return { jobId: null, delayMs: 0, inlineEligible: false };
  }

  let delayMs: number;
  let inlineEligible = false;

  if (settings.speedMode === 'fast_test') {
    delayMs = randInt(12, 30) * 1000;
    inlineEligible = true;
  } else {
    const onlineOrAwake = opts.persona?.is_online === true || isPersonaAwake(opts.persona);
    const minutes = onlineOrAwake ? randInt(3, 12) : randInt(10, 30);
    delayMs = minutes * 60 * 1000;
  }

  const baseMs = opts.createdAtIso ? new Date(opts.createdAtIso).getTime() : Date.now();
  const effectiveBase = Number.isFinite(baseMs) ? baseMs : Date.now();
  const targetMs = Math.max(Date.now() + (inlineEligible ? delayMs : 5000), effectiveBase + delayMs);
  const scheduledFor =
    effectiveBase + delayMs <= Date.now()
      ? new Date(Date.now() + randInt(5, 15) * 1000).toISOString()
      : new Date(targetMs).toISOString();

  const { id } = await enqueuePersonaAction(admin, {
    actionType: 'accept_request',
    personaId: opts.persona.id,
    targetUserId: opts.userId,
    payload: { requestId: opts.requestId || null },
    scheduledFor,
    dedupe: true,
  });

  return { jobId: id, delayMs, inlineEligible };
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
  if (!isAutonomousPersonaKind(opts.persona?.persona_kind)) {
    return { jobId: null, delayMs: 0, inlineEligible: false };
  }

  const settings = await loadCommunityEngineSettings(admin);
  if (!settings.enabled) {
    return { jobId: null, delayMs: 0, inlineEligible: false };
  }

  let delayMs: number;
  let inlineEligible = false;
  let activeChatMode = false;

  // Check if persona already replied in this thread within the last 10 minutes (active back-and-forth!)
  try {
    const tenMinAgoIso = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const { data: recentReply } = await admin
      .from('messages')
      .select('id')
      .eq('sender_id', opts.persona.id)
      .eq('receiver_id', opts.userId)
      .not('content', 'like', '[CONNECTION_REQUEST:%')
      .gte('created_at', tenMinAgoIso)
      .limit(1)
      .maybeSingle();
    if (recentReply?.id) {
      activeChatMode = true;
    }
  } catch {}

  if (settings.speedMode === 'fast_test' || activeChatMode) {
    // Immediate seamless back-and-forth: mark Seen in 1.5-4s, type proportionally, send right away!
    delayMs = randInt(1500, 4000);
    inlineEligible = true;
  } else {
    const awake = opts.persona?.is_online === true || isPersonaAwake(opts.persona);
    const busyBreak = Math.random() < 0.14;
    if (awake && !busyBreak) {
      delayMs = randInt(4, 12) * 1000;
      inlineEligible = true;
    } else {
      // Inactive >15 min or offline: realistic 5-25 min delay
      delayMs = randInt(5, 25) * 60 * 1000;
    }
  }

  const scheduledForIso = new Date(Date.now() + delayMs).toISOString();

  const { id } = await enqueuePersonaAction(admin, {
    actionType: 'reply_dm',
    personaId: opts.persona.id,
    targetUserId: opts.userId,
    payload: { messageId: opts.messageId || null, activeChatMode },
    scheduledFor: scheduledForIso,
    coalescePending: true,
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
  if (!isAutonomousPersonaKind(opts.persona?.persona_kind)) {
    return { jobId: null, delayMs: 0 };
  }
  const settings = await loadCommunityEngineSettings(admin);
  const delayMs =
    settings.speedMode === 'fast_test'
      ? randInt(6, 12) * 1000
      : randInt(16, 36) * 1000;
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

export async function scheduleCallTextback(
  admin: SupabaseClient,
  opts: {
    persona: any;
    userId: string;
    callType: 'voice' | 'video';
    callId: string;
  }
): Promise<{ jobId: string | null; delayMs: number }> {
  if (!isAutonomousPersonaKind(opts.persona?.persona_kind)) {
    return { jobId: null, delayMs: 0 };
  }
  const settings = await loadCommunityEngineSettings(admin);
  if (!settings.enabled || !settings.enableCallTextback) {
    return { jobId: null, delayMs: 0 };
  }
  const delayMs =
    settings.speedMode === 'fast_test'
      ? randInt(8, 16) * 1000
      : randInt(18, 36) * 1000;
  const scheduledFor = new Date(Date.now() + delayMs).toISOString();
  const { id } = await enqueuePersonaAction(admin, {
    actionType: 'call_textback',
    personaId: opts.persona.id,
    targetUserId: opts.userId,
    payload: { callType: opts.callType, callId: opts.callId },
    scheduledFor,
    dedupe: true,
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
): Promise<{ matched: boolean; scheduledFor?: string; jobId?: string | null; delayMs?: number }> {
  if (!isAutonomousPersonaKind(opts.persona?.persona_kind)) {
    return { matched: false };
  }
  const settings = await loadCommunityEngineSettings(admin);
  if (!settings.enabled || !settings.enableAutoAccept) {
    return { matched: false };
  }

  if (await hasAlreadyAcceptedOrMessaged(admin, opts.persona.id, opts.userId)) {
    return { matched: false };
  }

  let delayMs: number;
  if (settings.speedMode === 'fast_test') {
    delayMs = randInt(15, 40) * 1000;
  } else {
    const roll = Math.random();
    const fastThreshold = opts.isSuperlike ? 0.65 : 0.45;
    delayMs =
      roll < fastThreshold
        ? randInt(3, 10) * 60 * 1000
        : randInt(10, 28) * 60 * 1000;
  }

  const scheduledFor = new Date(Date.now() + delayMs).toISOString();

  const { id } = await enqueuePersonaAction(admin, {
    actionType: 'delayed_match',
    personaId: opts.persona.id,
    targetUserId: opts.userId,
    payload: { isSuperlike: opts.isSuperlike },
    scheduledFor,
    dedupe: true,
  });

  return { matched: true, scheduledFor, jobId: id, delayMs };
}

/**
 * Safety-net sweep: scans live `public.messages` `[CONNECTION_REQUEST:pending]` (and optional `chat_requests`)
 * for ANY pending request targeting an autonomous AI persona (`groq_ai` or `cf_bucket`) that lacks a queued
 * `accept_request` job — strictly excluding `admin_relay` accounts and strictly excluding `age_tier = 'teen'` users!
 */
export async function sweepPendingRequestsForPersonas(
  admin: SupabaseClient
): Promise<{ scheduled: number; foundPending: number }> {
  const settings = await loadCommunityEngineSettings(admin);
  if (!settings.enabled || !settings.enableAutoAccept) {
    return { scheduled: 0, foundPending: 0 };
  }

  const { data: aiProfiles } = await admin
    .from('profiles')
    .select('id, persona_kind, is_online, persona_timezone, persona_active_start_hour, persona_active_end_hour')
    .in('persona_kind', ['groq_ai', 'cf_bucket'])
    .limit(1500);

  const aiMap = new Map<string, any>();
  for (const p of aiProfiles || []) aiMap.set(p.id, p);
  const aiIds = Array.from(aiMap.keys());
  if (aiIds.length === 0) return { scheduled: 0, foundPending: 0 };

  const { pendingRequests } = await fetchReconciledConnectionsForTargets(admin, aiIds);
  if (pendingRequests.length === 0) return { scheduled: 0, foundPending: 0 };

  // Filter out any teen or suspended requesters (HARD 13-17 Teen Safe-Space wall)
  const senderIds = Array.from(new Set(pendingRequests.map((r) => r.sender_id)));
  const { data: senderProfiles } = await admin
    .from('profiles')
    .select('id, age_tier, is_suspended, is_banned, persona_kind')
    .in('id', senderIds);

  const validAdultSenders = new Set<string>();
  for (const s of senderProfiles || []) {
    if (s.age_tier === 'teen') continue;
    if (s.is_suspended === true || s.is_banned === true) continue;
    if (s.persona_kind) continue; // real users only
    validAdultSenders.add(s.id);
  }

  const eligibleReqs = pendingRequests.filter((r) => validAdultSenders.has(r.sender_id));
  if (eligibleReqs.length === 0) return { scheduled: 0, foundPending: 0 };

  const { data: existingJobs } = await admin
    .from('persona_action_queue')
    .select('persona_id, target_user_id, status')
    .in('action_type', ['accept_request', 'delayed_match'])
    .in('status', ['pending', 'processing'])
    .limit(1000);

  const activeJobKeys = new Set(
    (existingJobs || []).map((j) => `${j.persona_id}:${j.target_user_id}`)
  );

  let scheduled = 0;
  for (const req of eligibleReqs) {
    const key = `${req.receiver_id}:${req.sender_id}`;
    if (activeJobKeys.has(key)) continue;
    const persona = aiMap.get(req.receiver_id);
    if (!persona) continue;

    const res = await scheduleAcceptRequest(admin, {
      persona,
      userId: req.sender_id,
      requestId: req.id,
      createdAtIso: req.created_at,
    });
    if (res.jobId) {
      activeJobKeys.add(key);
      scheduled += 1;
    }
  }

  return { scheduled, foundPending: eligibleReqs.length };
}

export async function processDueQueue(
  admin: SupabaseClient,
  opts: { limit?: number; jobId?: string | null; targetUserId?: string; deadlineMs?: number } = {}
): Promise<{ processed: number; succeeded: number; failed: number }> {
  const settings = await loadCommunityEngineSettings(admin);
  if (!settings.enabled) {
    return { processed: 0, succeeded: 0, failed: 0 };
  }

  const limit = Math.max(1, Math.min(opts.limit ?? 12, 25));
  const deadlineMs = opts.deadlineMs ?? Date.now() + 42000;

  // Atomically self-heal genuinely crashed jobs (locked_at > 3 min) and claim due rows with FOR UPDATE SKIP LOCKED
  const { data: rows, error } = await admin.rpc('claim_due_persona_actions', {
    p_limit: limit,
    p_job_id: opts.jobId || null,
    p_target_user_id: opts.targetUserId || null,
  });

  if (error) {
    console.warn('[persona:queue] claim_due_persona_actions warning:', error.message);
    return { processed: 0, succeeded: 0, failed: 0 };
  }
  if (!rows || !Array.isArray(rows) || rows.length === 0) {
    return { processed: 0, succeeded: 0, failed: 0 };
  }

  let succeeded = 0;
  let failed = 0;

  for (const row of rows as QueuedActionRow[]) {
    if (Date.now() + 3000 > deadlineMs) {
      // Release any unexecuted claimed rows immediately so the next tick picks them up
      await admin
        .from('persona_action_queue')
        .update({
          status: 'pending',
          locked_at: null,
          attempts: Math.max(0, Number(row.attempts || 1) - 1),
        })
        .eq('id', row.id)
        .eq('status', 'processing')
        .then(() => {}, () => {});
      continue;
    }

    try {
      const execRes = await executeQueuedAction(admin, row, { deadlineMs });
      if (execRes?.deferTo) {
        // Multi-step phase handoff (reading -> typing_1 -> pause -> typing_2 -> send_bubble -> typo_fix):
        // Reset attempts & locked_at so handoffs never count as errors or look stuck.
        await admin
          .from('persona_action_queue')
          .update({
            status: 'pending',
            attempts: 0,
            locked_at: null,
            last_error: null,
            scheduled_for: execRes.deferTo.scheduledFor,
            payload: execRes.deferTo.payload,
          })
          .eq('id', row.id);
      } else {
        await admin
          .from('persona_action_queue')
          .update({ status: 'done', locked_at: null, last_error: null })
          .eq('id', row.id);
      }
      succeeded += 1;
    } catch (err: any) {
      // `claim_due_persona_actions` ALREADY incremented `attempts` atomically
      const currentAttempts = Math.max(1, Number(row.attempts || 1));
      const retryDelaySec = randInt(60, 90);
      const errMsg =
        err instanceof PersonaLlmUnavailableError
          ? err.errorSummary
          : String(err?.message || err);

      if (row.action_type !== 'reply_dm') {
        await logCommunityActivity(admin, {
          eventType: err instanceof PersonaLlmUnavailableError ? 'llm_failure' : 'queue_action_error',
          personaId: row.persona_id,
          targetUserId: row.target_user_id,
          summary: `${row.action_type} attempt ${currentAttempts}/3 failed: ${errMsg}`,
        });
      }

      await admin
        .from('persona_action_queue')
        .update({
          status: currentAttempts >= 3 ? 'failed' : 'pending',
          locked_at: null,
          last_error: errMsg.slice(0, 400),
          scheduled_for: new Date(Date.now() + retryDelaySec * 1000).toISOString(),
        })
        .eq('id', row.id);
      failed += 1;
    }
  }

  return { processed: succeeded + failed, succeeded, failed };
}
