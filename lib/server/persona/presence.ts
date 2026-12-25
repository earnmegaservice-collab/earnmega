// Timezone-aware awake hours and organic presence rotation for seeded personas.
// Relative imports only so CLI scripts and API routes can share it.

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
  // Overnight window (e.g. 19 -> 2)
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
  // Walk forward in 15-minute increments (max 24h) to land inside the next awake window
  const probe = new Date(now.getTime() + 12 * 60 * 1000);
  for (let i = 0; i < 96; i++) {
    if (isPersonaAwake(persona, probe)) {
      // Add organic 0-25 min wake-up jitter so everyone doesn't reply at exact minute :00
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
 * using a deterministic 20-minute bucket so ~15%–28% are "Active Now" at any hour
 * based on their local timezone.
 */
export async function rotatePersonaPresence(
  admin: SupabaseClient
): Promise<{ onlineCount: number; offlineCount: number }> {
  const now = new Date();
  const bucket = Math.floor(now.getTime() / (20 * 60 * 1000));

  const { data: rows, error } = await admin
    .from('profiles')
    .select('id, persona_kind, persona_timezone, persona_active_start_hour, persona_active_end_hour, is_online')
    .in('persona_kind', ['groq_ai', 'admin_relay'])
    .limit(700);

  if (error || !rows) {
    console.warn('[persona:presence] fetch failed:', error?.message);
    return { onlineCount: 0, offlineCount: 0 };
  }

  const aiRows = rows.filter((r) => r.persona_kind === 'groq_ai');
  const relayRows = rows.filter((r) => r.persona_kind === 'admin_relay');

  // Target ~21% (within 15%–28%) of AI personas online right now
  const targetMin = Math.max(1, Math.round(aiRows.length * 0.17));
  const targetMax = Math.max(targetMin, Math.round(aiRows.length * 0.27));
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
    const shouldBeOnline = item.awake && i < targetOnline;
    if (shouldBeOnline) {
      onlineIds.push(item.p.id);
    } else if (item.p.is_online) {
      turnOfflineIds.push(item.p.id);
    }
  }

  // Rotate ~20% of relay accounts so they feel alive too (no AI replies ever fired for them)
  for (const r of relayRows) {
    const shouldBeOnline = isPersonaAwake(r, now) && (hashStr(`${r.id}:${bucket}`) % 100) < 22;
    if (shouldBeOnline) onlineIds.push(r.id);
    else if (r.is_online) turnOfflineIds.push(r.id);
  }

  const nowIso = now.toISOString();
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
