// Singleton-locked autonomous Living Community pulse runner.
// Safe for `GET/POST /api/cron/community-pulse`, Pillar 1 20s heartbeat, and piggyback `after()` triggers.

import type { SupabaseClient } from '@supabase/supabase-js';
import { generateStatusText } from '../../ai/personaEngine';
import { isPersonaAwake, rotatePersonaPresence } from './presence';
import { processDueQueue, sweepPendingRequestsForPersonas } from './queue';
import { createAndPostPersonaStatus } from './statusCard';

import { getUtcDateString } from '../../pillar1/weekUtils';
import { sendPush } from '@/lib/push/sendPush';
import { rotateDailyAiStatusesBatch } from './dailyStatus';

export interface PulseResult {
  skipped?: boolean;
  queue: { processed: number; succeeded: number; failed: number };
  requests: { scheduled: number; foundPending?: number };
  presence: { onlineCount: number; offlineCount: number };
  statuses: { posted: number; dailyEnsured?: number };
  streakReminders?: { sent: number };
}

async function claimSlot(
  admin: SupabaseClient,
  kind: 'pulse' | 'request_sweep' | 'status_wave' | 'queue' | 'presence',
  interval: string
): Promise<boolean> {
  const { data, error } = await admin.rpc('claim_community_pulse_slot', {
    p_kind: kind,
    p_min_interval: interval,
  });
  if (error) {
    console.warn('[persona:pulse] claim_community_pulse_slot warning:', error.message);
    return false;
  }
  return data === true;
}

async function runStatusWave(admin: SupabaseClient): Promise<{ posted: number; dailyEnsured: number }> {
  // 1. Guarantee EVERY AI persona (`groq_ai` + `cf_bucket`) always has today's fresh, non-expired daily status
  const dailyRes = await rotateDailyAiStatusesBatch(admin).catch((err) => {
    console.warn('[persona:pulse] daily AI status rotation warning:', err?.message || err);
    return { ensured: 0, created: 0, cleanedExpired: 0 };
  });

  // 2. Also post 2-3 fresh visual status cards for awake personas when LLM is available
  const { data: candidates } = await admin
    .from('profiles')
    .select('id, username, full_name, date_of_birth, city, region_name, country_code, country_name, job_title, persona_kind, persona_bucket, persona_ai_provider, persona_timezone, persona_active_start_hour, persona_active_end_hour, persona_voice_profile')
    .in('persona_kind', ['groq_ai', 'cf_bucket'])
    .eq('persona_is_ready', true)
    .limit(400);

  if (!candidates || candidates.length === 0) {
    return { posted: dailyRes.created, dailyEnsured: dailyRes.ensured };
  }

  const sinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { data: recentImageStatuses } = await admin
    .from('statuses')
    .select('user_id')
    .eq('media_type', 'image')
    .gte('created_at', sinceIso)
    .limit(500);

  const postedImageRecently = new Set((recentImageStatuses || []).map((r) => r.user_id));
  const awakeFresh = candidates.filter((p) => isPersonaAwake(p) && !postedImageRecently.has(p.id));
  const pool = awakeFresh.length >= 2 ? awakeFresh : candidates.filter((p) => !postedImageRecently.has(p.id));
  if (pool.length === 0) {
    return { posted: dailyRes.created, dailyEnsured: dailyRes.ensured };
  }

  const shuffled = [...pool].sort(() => Math.random() - 0.5);
  const picks = shuffled.slice(0, Math.min(shuffled.length, 3));

  let imagePosted = 0;
  for (const p of picks) {
    try {
      const text = await generateStatusText({ persona: p, adminClient: admin });
      const res = await createAndPostPersonaStatus(admin, p, text);
      if (res.ok) imagePosted += 1;
    } catch (err: any) {
      console.warn('[persona:pulse] status wave item warning:', err?.message || err);
    }
  }
  return { posted: dailyRes.created + imagePosted, dailyEnsured: dailyRes.ensured };
}

async function runPreWeekendStreakSaver(admin: SupabaseClient): Promise<{ sent: number }> {
  const now = new Date();
  const utcDay = now.getUTCDay(); // 4 = Thu, 5 = Fri
  const utcHour = now.getUTCHours();
  if ((utcDay !== 4 && utcDay !== 5) || utcHour < 17 || utcHour > 22) {
    return { sent: 0 };
  }

  const todayStr = getUtcDateString(now);
  const yesterdayStr = getUtcDateString(new Date(now.getTime() - 24 * 60 * 60 * 1000));

  const { data: atRiskRows, error } = await admin
    .from('chat_streaks')
    .select('id, user_a, user_b, streak_days, last_message_date, last_reminder_date')
    .gte('streak_days', 3)
    .eq('last_message_date', yesterdayStr)
    .limit(40);

  if (error || !atRiskRows || atRiskRows.length === 0) return { sent: 0 };

  let sent = 0;
  for (const row of atRiskRows as any[]) {
    if (row.last_reminder_date === todayStr) continue;
    const { data: participants } = await admin
      .from('profiles')
      .select('id, username, full_name, persona_kind, is_bot')
      .in('id', [row.user_a, row.user_b]);

    const map = new Map<string, any>();
    for (const p of participants || []) map.set(p.id, p);

    const a = map.get(row.user_a);
    const b = map.get(row.user_b);
    if (!a || !b) continue;

    const targets: Array<{ recipient: any; partner: any }> = [];
    if (!a.persona_kind && a.is_bot !== true) targets.push({ recipient: a, partner: b });
    if (!b.persona_kind && b.is_bot !== true) targets.push({ recipient: b, partner: a });

    for (const { recipient, partner } of targets) {
      const partnerName = partner.username || partner.full_name || 'your friend';
      await sendPush({
        recipientId: recipient.id,
        actorId: partner.id,
        type: 'streak',
        inboxType: 'streak',
        title: `🔥 Keep your ${row.streak_days}-day streak alive!`,
        body: `Send a quick hi to @${partnerName} before midnight UTC (or your 🛡️ Streak Freeze will protect it).`,
        actionUrl: `/?tab=chats&chatWith=${encodeURIComponent(partner.id)}`,
      }).catch(() => {});
      sent += 1;
    }

    await admin
      .from('chat_streaks')
      .update({ last_reminder_date: todayStr })
      .eq('id', row.id);
  }

  return { sent };
}

export async function runCommunityPulse(
  admin: SupabaseClient,
  opts: { force?: boolean; heartbeat?: boolean } = {}
): Promise<PulseResult> {
  const result: PulseResult = {
    queue: { processed: 0, succeeded: 0, failed: 0 },
    requests: { scheduled: 0, foundPending: 0 },
    presence: { onlineCount: 0, offlineCount: 0 },
    statuses: { posted: 0 },
    streakReminders: { sent: 0 },
  };

  const force = opts.force === true;

  // Atomic 20-second lock for heartbeat mode so concurrent Pillar 1 users never duplicate work
  if (opts.heartbeat && !force) {
    const claimedPulse = await claimSlot(admin, 'pulse', '20 seconds');
    if (!claimedPulse) {
      return { ...result, skipped: true };
    }
  } else {
    // Always bump last_pulse_at on cron or forced admin pulse
    await admin
      .from('community_pulse_state')
      .upsert({ id: 1, last_pulse_at: new Date().toISOString() }, { onConflict: 'id' })
      .then(() => {}, () => {});
  }

  // 1. Safety-net sweep: ensure NO pending AI request can ever stay stuck on "Request Sent"
  if (force || (await claimSlot(admin, 'request_sweep', '1 minute'))) {
    result.requests = await sweepPendingRequestsForPersonas(admin);
  }

  // 2. Drain due actions (accept_request, reply_dm, gift_thank_you, delayed_match, call_textback, wave_reply)
  if (force || (await claimSlot(admin, 'queue', '15 seconds'))) {
    result.queue = await processDueQueue(admin, {
      limit: opts.heartbeat ? 8 : 15,
      deadlineMs: Date.now() + 42000,
    });
  }

  // 3. Rotate circadian Online / Offline presence
  if (force || (await claimSlot(admin, 'presence', '6 minutes'))) {
    result.presence = await rotatePersonaPresence(admin);
  }

  // 4. Organic status wave + streak saver
  if (force || (await claimSlot(admin, 'status_wave', '3 hours'))) {
    result.statuses = await runStatusWave(admin);
    result.streakReminders = await runPreWeekendStreakSaver(admin);
  }

  return result;
}

/**
 * Lightweight, non-blocking piggyback trigger called from active Pillar 1 routes via `after()`.
 * Throttled via atomic DB lock so concurrent traffic never double-executes or slows requests.
 */
export async function triggerPiggybackPulse(admin: SupabaseClient): Promise<void> {
  try {
    await runCommunityPulse(admin, { force: false, heartbeat: true });
  } catch (err: any) {
    console.warn('[persona:piggyback] warning:', err?.message || err);
  }
}
