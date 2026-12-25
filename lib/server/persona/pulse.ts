// Singleton-locked autonomous Living Community pulse runner.
// Safe for both `POST /api/cron/community-pulse` and lightweight piggyback `after()` triggers.

import type { SupabaseClient } from '@supabase/supabase-js';
import { generateStatusText } from '../../ai/personaEngine';
import { isPersonaAwake, rotatePersonaPresence } from './presence';
import { processDueQueue, sweepPendingRequestsForPersonas } from './queue';
import { createAndPostPersonaStatus } from './statusCard';

export interface PulseResult {
  skipped?: boolean;
  queue: { processed: number; succeeded: number; failed: number };
  requests: { scheduled: number };
  presence: { onlineCount: number; offlineCount: number };
  statuses: { posted: number };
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

export async function runCommunityPulse(
  admin: SupabaseClient,
  opts: { force?: boolean } = {}
): Promise<PulseResult> {
  const result: PulseResult = {
    queue: { processed: 0, succeeded: 0, failed: 0 },
    requests: { scheduled: 0 },
    presence: { onlineCount: 0, offlineCount: 0 },
    statuses: { posted: 0 },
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
