// Timezone-aware awake hours and organic presence rotation for seeded personas.
// Keeps personas who recently chatted online for 3-8 minutes, then transitions them offline
// naturally with authentic `last_seen_at` timestamps. Also clears stale typing indicators.

import type { SupabaseClient } from '@supabase/supabase-js';

export function getLocalHour(timezone?: string | null, date = new Date()): number {
  const tz = timezone && timezone.trim() ? timezone.trim() : 'UTC';
  try {
    const str = new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      hour12: false,
      timeZone: tz,
    }).format(date);
    const n = parseInt(str, 10);
    if (Number.isFinite(n)) return n % 24;
  } catch {
    /* fallback UTC */
  }
  return date.getUTCHours();
}

export function isPersonaAwake(
  persona: {
    persona_timezone?: string | null;
    persona_active_start_hour?: number | null;
    persona_active_end_hour?: number | null;
  },
  date = new Date()
): boolean {
  const hour = getLocalHour(persona.persona_timezone, date);
  const start =
    typeof persona.persona_active_start_hour === 'number' ? persona.persona_active_start_hour : 8;
  const end =
    typeof persona.persona_active_end_hour === 'number' ? persona.persona_active_end_hour : 23;
  if (start <= end) return hour >= start && hour <= end;
  return hour >= start || hour <= end;
}

export function nextAwakeTimestamp(
  persona: {
    persona_timezone?: string | null;
    persona_active_start_hour?: number | null;
    persona_active_end_hour?: number | null;
  },
  now = new Date()
): string {
  const probe = new Date(now.getTime() + 12 * 60 * 1000);
  for (let i = 0; i < 96; i++) {
    if (isPersonaAwake(persona, probe)) {
      const jitterMs = Math.floor(Math.random() * 25 * 60 * 1000);
      return new Date(probe.getTime() + jitterMs).toISOString();
    }
    probe.setTime(probe.getTime() + 15 * 60 * 1000);
  }
  return new Date(now.getTime() + 30 * 60 * 1000).toISOString();
}

function hashStr(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/**
 * Rotates `is_online` and `last_seen_at` organically across all `groq_ai` personas
 * using a deterministic 15-minute circadian bucket (~18%–30% awake online at any hour)
 * while preserving recently active chatters for 4–8 minutes before flipping them offline.
 */
export async function rotatePersonaPresence(
  admin: SupabaseClient
): Promise<{ onlineCount: number; offlineCount: number }> {
  const now = new Date();
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const bucket = Math.floor(nowMs / (15 * 60 * 1000));

  // Clear expired typing flags across all profiles
  await admin
    .from('profiles')
    .update({ typing_to_user_id: null, typing_until: null })
    .lt('typing_until', nowIso)
    .then(() => {}, () => {});

  // Also flip stale real human users offline if their heartbeat stopped > 3 minutes ago
  const realStaleCutoff = new Date(nowMs - 3 * 60 * 1000).toISOString();
  await admin
    .from('profiles')
    .update({ is_online: false })
    .is('persona_kind', null)
    .eq('is_online', true)
    .lt('last_seen_at', realStaleCutoff)
    .then(() => {}, () => {});

  const { data: rows, error } = await admin
    .from('profiles')
    .select('id, persona_kind, persona_timezone, persona_active_start_hour, persona_active_end_hour, is_online, last_seen_at')
    .in('persona_kind', ['groq_ai', 'cf_bucket', 'admin_relay'])
    .limit(1500);

  if (error || !rows) {
    console.warn('[persona:presence] fetch failed:', error?.message);
    return { onlineCount: 0, offlineCount: 0 };
  }

  const aiRows = rows.filter(
    (r) => r.persona_kind === 'groq_ai' || r.persona_kind === 'cf_bucket'
  );
  const relayRows = rows.filter((r) => r.persona_kind === 'admin_relay');

  const targetMin = Math.max(1, Math.round(aiRows.length * 0.18));
  const targetMax = Math.max(targetMin, Math.round(aiRows.length * 0.28));
  const targetOnline =
    targetMin + (hashStr(`target:${bucket}`) % Math.max(1, targetMax - targetMin + 1));

  const scoredAi = aiRows.map((p) => {
    const awake = isPersonaAwake(p, now);
    const h = hashStr(`${p.id}:${bucket}`) % 1000;
    return { p, awake, score: awake ? h : h + 1200 };
  });
  scoredAi.sort((a, b) => a.score - b.score);

  const onlineIds: string[] = [];
  const turnOfflineIds: string[] = [];

  for (let i = 0; i < scoredAi.length; i++) {
    const item = scoredAi[i];
    const lastSeenMs = item.p.last_seen_at ? new Date(item.p.last_seen_at).getTime() : 0;
    // Stay online for 4-8 minutes after chatting before naturally going offline
    const holdMinutes = 4 + (hashStr(`${item.p.id}:hold`) % 5);
    const recentlyActive =
      item.p.is_online === true &&
      Number.isFinite(lastSeenMs) &&
      nowMs - lastSeenMs < holdMinutes * 60 * 1000;

    const shouldBeOnline = recentlyActive || (item.awake && i < targetOnline);
    if (shouldBeOnline) {
      onlineIds.push(item.p.id);
    } else if (item.p.is_online) {
      turnOfflineIds.push(item.p.id);
    }
  }

  // Rotate ~20% of relay accounts organically (preserving any account Admin actively toggled within 15 min)
  for (const r of relayRows) {
    const lastSeenMs = r.last_seen_at ? new Date(r.last_seen_at).getTime() : 0;
    const recentlyTouchedByAdmin =
      Number.isFinite(lastSeenMs) && nowMs - lastSeenMs < 15 * 60 * 1000;
    if (recentlyTouchedByAdmin) {
      if (r.is_online) onlineIds.push(r.id);
      continue;
    }
    const shouldBeOnline = isPersonaAwake(r, now) && (hashStr(`${r.id}:${bucket}`) % 100) < 20;
    if (shouldBeOnline) onlineIds.push(r.id);
    else if (r.is_online) turnOfflineIds.push(r.id);
  }

  const chunk = async (ids: string[], payload: Record<string, any>) => {
    for (let i = 0; i < ids.length; i += 80) {
      const slice = ids.slice(i, i + 80);
      await admin.from('profiles').update(payload).in('id', slice);
    }
  };

  if (onlineIds.length > 0) {
    await chunk(onlineIds, { is_online: true, last_seen_at: nowIso });
  }
  if (turnOfflineIds.length > 0) {
    await chunk(turnOfflineIds, { is_online: false, last_seen_at: nowIso });
  }

  return { onlineCount: onlineIds.length, offlineCount: turnOfflineIds.length };
}
