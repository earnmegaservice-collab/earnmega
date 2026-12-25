// Singleton-locked autonomous Living Community pulse runner.
// Safe for both `POST /api/cron/community-pulse` and lightweight piggyback `after()` triggers.

import type { SupabaseClient } from '@supabase/supabase-js';
import { generateStatusText } from '../../ai/personaEngine';
import { isPersonaAwake, rotatePersonaPresence } from './presence';
import { processDueQueue, sweepPendingRequestsForPersonas } from './queue';
import { createAndPostPersonaStatus } from './statusCard';

import { getUtcDateString } from '../../pillar1/weekUtils';
import { sendPush } from '@/lib/push/sendPush';

export interface PulseResult {
  skipped?: boolean;
  queue: { processed: number; succeeded: number; failed: number };
  requests: { scheduled: number };
  presence: { onlineCount: number; offlineCount: number };
  statuses: { posted: number };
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
    // Migration likely not run yet; fail gracefully
    return false;
  }
  return data === true;
}

async function runStatusWave(admin: SupabaseClient): Promise<{ posted: number }> {
  const { data: candidates } = await admin
    .from('profiles')
    .select('id, username, full_name, city, country_name, job_title, persona_timezone, persona_active_start_hour, persona_active_end_hour, persona_voice_profile')
    .eq('persona_kind', 'groq_ai')
    .eq('persona_is_ready', true)
    .limit(200);

  if (!candidates || candidates.length === 0) return { posted: 0 };

  const sinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { data: recentStatuses } = await admin
    .from('statuses')
    .select('user_id')
    .gte('created_at', sinceIso)
    .limit(500);

  const postedRecently = new Set((recentStatuses || []).map((r) => r.user_id));
  const awakeFresh = candidates.filter((p) => isPersonaAwake(p) && !postedRecently.has(p.id));
  const pool = awakeFresh.length >= 3 ? awakeFresh : candidates.filter((p) => !postedRecently.has(p.id));
  if (pool.length === 0) return { posted: 0 };

  // Shuffle and pick 3–5 personas
  const shuffled = [...pool].sort(() => Math.random() - 0.5);
  const picks = shuffled.slice(0, Math.min(shuffled.length, 3 + Math.floor(Math.random() * 3)));

  let posted = 0;
  for (const p of picks) {
    try {
      const text = await generateStatusText({ persona: p });
      const res = await createAndPostPersonaStatus(admin, p, text);
      if (res.ok) posted += 1;
    } catch (err: any) {
      console.warn('[persona:pulse] status wave item warning:', err?.message || err);
    }
  }
  return { posted };
}

/**
 * Pre-Weekend Streak Saver: on Thursday & Friday evenings (17:00–22:00 UTC), send at most ONE
 * gentle reminder per day to real users with active >= 3-day streaks who haven't messaged today.
 */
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

    // Remind real human participants only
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
  opts: { force?: boolean } = {}
): Promise<PulseResult> {
  const result: PulseResult = {
    queue: { processed: 0, succeeded: 0, failed: 0 },
    requests: { scheduled: 0 },
    presence: { onlineCount: 0, offlineCount: 0 },
    statuses: { posted: 0 },
    streakReminders: { sent: 0 },
  };

  const force = opts.force === true;

  if (force || (await claimSlot(admin, 'request_sweep', '5 minutes'))) {
    result.requests = await sweepPendingRequestsForPersonas(admin);
  }

  if (force || (await claimSlot(admin, 'queue', '45 seconds'))) {
    result.queue = await processDueQueue(admin, { limit: 15 });
  }

  if (force || (await claimSlot(admin, 'presence', '10 minutes'))) {
    result.presence = await rotatePersonaPresence(admin);
  }

  if (force || (await claimSlot(admin, 'status_wave', '3 hours'))) {
    result.statuses = await runStatusWave(admin);
    result.streakReminders = await runPreWeekendStreakSaver(admin);
  }

  return result;
}

/**
 * Lightweight, non-blocking piggyback trigger called from active Pillar 1 routes via `after()`.
 * Throttled via DB lock so concurrent traffic never double-executes or slows requests.
 */
export async function triggerPiggybackPulse(admin: SupabaseClient): Promise<void> {
  try {
    const canPulse = await claimSlot(admin, 'pulse', '5 minutes');
    if (canPulse) {
      await runCommunityPulse(admin, { force: false });
      return;
    }
    // Even between full pulses, drain due DM replies / gift thank-yous every ~45s
    const canQueue = await claimSlot(admin, 'queue', '45 seconds');
    if (canQueue) {
      await processDueQueue(admin, { limit: 8 });
    }
  } catch (err: any) {
    console.warn('[persona:piggyback] warning:', err?.message || err);
  }
}
