// Action queue scheduling and atomic processing for autonomous AI personas (`groq_ai` + `cf_bucket`).
// Strictly ignores `admin_relay` accounts AND strictly enforces 13-17 Teen Safe-Space wall.

import type { SupabaseClient } from '@supabase/supabase-js';
import { isAutonomousPersonaKind } from '../../ai/persona/types';
import { executeQueuedAction, type QueuedActionRow } from './actions';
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
  // the persona reads all 2-3 consecutive messages together and sends one cohesive response.
  if (opts.coalescePending && opts.targetUserId) {
    await admin
      .from('persona_action_queue')
      .update({ status: 'cancelled' })
      .eq('persona_id', opts.personaId)
      .eq('target_user_id', opts.targetUserId)
      .eq('action_type', opts.actionType)
      .eq('status', 'pending')
      .then(() => {}, () => {});
  } else if (opts.dedupe && opts.targetUserId) {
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

  if (settings.speedMode === 'fast_test') {
    delayMs = randInt(5, 14) * 1000;
    inlineEligible = true;
  } else {
    const awake = opts.persona?.is_online === true || isPersonaAwake(opts.persona);
    const busyBreak = Math.random() < 0.14;
    if (awake && !busyBreak) {
      // Realistic notice lag (8-22s), followed by Seen + 3-12s reading lag + character-accurate thumb typing!
      delayMs = randInt(8, 22) * 1000;
      inlineEligible = delayMs <= 24000;
    } else if (awake && busyBreak) {
      delayMs = randInt(2, 5) * 60 * 1000;
    } else {
      delayMs = randInt(10, 30) * 60 * 1000;
    }
  }

  const scheduledForIso = new Date(Date.now() + delayMs).toISOString();

  const { id } = await enqueuePersonaAction(admin, {
    actionType: 'reply_dm',
    personaId: opts.persona.id,
    targetUserId: opts.userId,
    payload: { messageId: opts.messageId || null },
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

  // Self-heal stuck 'processing' jobs older than 3 minutes (e.g., serverless timeout)
  const stuckCutoff = new Date(Date.now() - 3 * 60 * 1000).toISOString();
  await admin
    .from('persona_action_queue')
    .update({ status: 'pending' })
    .eq('status', 'processing')
    .lt('attempts', 3)
    .lte('created_at', stuckCutoff)
    .then(() => {}, () => {});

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
    if (Date.now() + 3000 > deadlineMs) break;

    const { data: claimed } = await admin
      .from('persona_action_queue')
      .update({ status: 'processing', attempts: Number(row.attempts || 0) + 1 })
      .eq('id', row.id)
      .eq('status', 'pending')
      .select('id')
      .maybeSingle();

    if (!claimed) continue;

    try {
      const execRes = await executeQueuedAction(admin, row as QueuedActionRow, { deadlineMs });
      if (execRes?.deferTo) {
        // Multi-step phase handoff (e.g. typing_1 -> pause -> typing_2 -> send_bubble -> typo_fix):
        // Reschedule seamlessly with attempts reset to 0 so it never counts as an error!
        await admin
          .from('persona_action_queue')
          .update({
            status: 'pending',
            attempts: 0,
            last_error: null,
            scheduled_for: execRes.deferTo.scheduledFor,
            payload: execRes.deferTo.payload,
          })
          .eq('id', row.id);
      } else {
        await admin
          .from('persona_action_queue')
          .update({ status: 'done', last_error: null })
          .eq('id', row.id);
      }
      succeeded += 1;
    } catch (err: any) {
      const nextAttempts = Number(row.attempts || 0) + 1;
      await admin
        .from('persona_action_queue')
        .update({
          status: nextAttempts >= 3 ? 'failed' : 'pending',
          last_error: String(err?.message || err).slice(0, 300),
          scheduled_for: new Date(Date.now() + 90 * 1000).toISOString(),
        })
        .eq('id', row.id);
      failed += 1;
    }
  }

  return { processed: succeeded + failed, succeeded, failed };
}
