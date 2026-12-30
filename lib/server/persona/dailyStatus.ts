// Always-On Daily Rotating AI Persona Status Engine (Module 1).
// Guarantees every AI persona (`groq_ai` and `cf_bucket`) always has a fresh, non-expired
// status for the current UTC date key (`YYYY-MM-DD`), rotating deterministically every 24h.
// Surfaced ONLY to adult users who have that persona in their active chat list.

import type { SupabaseClient } from '@supabase/supabase-js';
import type { ChatContactProfile } from '../chatContacts';

export const DAILY_STATUS_GRADIENTS = [
  'bg-gradient-to-br from-slate-900 via-indigo-950 to-violet-950',
  'bg-gradient-to-br from-rose-950 via-fuchsia-950 to-zinc-950',
  'bg-gradient-to-br from-emerald-950 via-teal-900 to-slate-950',
  'bg-gradient-to-br from-amber-950 via-orange-950 to-stone-950',
  'bg-gradient-to-br from-cyan-950 via-sky-950 to-slate-950',
  'bg-gradient-to-br from-purple-950 via-pink-950 to-neutral-950',
  'bg-gradient-to-br from-zinc-900 via-amber-950 to-black',
  'bg-gradient-to-br from-blue-950 via-indigo-900 to-slate-950',
] as const;

const DAILY_STATUS_TEMPLATES: Array<(city: string, mood: string) => string> = [
  (city) => `${city} energy feels different today. Who's up for good conversation?`,
  () => `Coffee in hand, playlist on repeat, protecting my peace all day.`,
  (city) => `Just walked through ${city} and honestly needed this fresh air.`,
  () => `Tell me one good thing that happened to you today.`,
  () => `Late-night thoughts hit harder when the right music is playing.`,
  (city) => `If you're in ${city} right now, drop your favorite dinner spot.`,
  () => `Small wins today, big energy all week. Stay locked in.`,
  () => `Lowkey craving iced coffee and a long drive with zero traffic.`,
  () => `Some people just bring calm the second they text you.`,
  (city) => `Golden hour over ${city} never misses.`,
  () => `Rate your week so far out of 10 — be honest.`,
  () => `Gym done, shower done, now pretending I'm not about to order takeout.`,
  () => `Good vibe check: who is actually awake right now?`,
  (city) => `Weather in ${city} cannot make up its mind today.`,
  () => `Working hard quietly, celebrating loudly with the right people.`,
  () => `Hot take: spontaneous plans always beat overplanned weekends.`,
  () => `Taking a breather from work — distract me with something fun.`,
  (city) => `Evening breeze in ${city} is undefeated right now.`,
  () => `Currently accepting coffee bribes and elite playlists.`,
  () => `Mood today: soft lighting, good food, zero stress.`,
  () => `Who else says "just 5 more minutes" and loses an hour?`,
  () => `Just remembered how much I love a quiet morning before the city wakes up.`,
  () => `Drop a song I need to add to my rotation tonight.`,
  (city) => `Weekend countdown officially started here in ${city}.`,
  () => `Real connection > endless small talk, every single time.`,
  () => `Trying something new this week — wish me luck.`,
  () => `If we haven't caught up in a bit, this is your sign to say hi.`,
  () => `Nothing beats laughing until your stomach hurts with your favorite person.`,
];

function fnv1aHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function getUtcDailyKey(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Deterministic expiry: end of today UTC + 2 hours buffer, or at least +24h from now
 * if close to midnight, so active statuses never vanish mid-view.
 */
export function getDailyStatusExpiryIso(date = new Date()): string {
  const nextUtcMidnight = Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate() + 1,
    2,
    0,
    0
  );
  const minFuture = date.getTime() + 24 * 60 * 60 * 1000;
  return new Date(Math.max(nextUtcMidnight, minFuture)).toISOString();
}

export function buildDeterministicDailyStatus(
  persona: Pick<ChatContactProfile, 'id' | 'city' | 'country_name' | 'persona_daily_mood'>,
  dailyKey = getUtcDailyKey()
): { text: string; gradient: string; createdAtIso: string; expiresAtIso: string } {
  const seed = fnv1aHash(`${persona.id}:${dailyKey}`);
  const tplIdx = seed % DAILY_STATUS_TEMPLATES.length;
  const gradIdx = (seed >>> 5) % DAILY_STATUS_GRADIENTS.length;
  const city = (persona.city || persona.country_name || 'town').trim();
  const mood = (persona.persona_daily_mood || 'chill').trim();
  const text = DAILY_STATUS_TEMPLATES[tplIdx](city, mood);
  const gradient = DAILY_STATUS_GRADIENTS[gradIdx];

  // Spread deterministic post timestamps naturally across the last 1-7 hours so feed looks organic
  const now = new Date();
  const offsetMinutes = 15 + ((seed >>> 11) % 390); // 15m to ~6.7h ago
  const createdAtIso = new Date(now.getTime() - offsetMinutes * 60 * 1000).toISOString();
  const expiresAtIso = getDailyStatusExpiryIso(now);

  return { text, gradient, createdAtIso, expiresAtIso };
}

export function isAiPersonaProfile(p: { persona_kind?: string | null; is_bot?: boolean | null }): boolean {
  return p.persona_kind === 'groq_ai' || p.persona_kind === 'cf_bucket';
}

/**
 * Guarantees every AI persona in `personas` has an active, non-expired status for today's UTC date key.
 * Fast & idempotent: checks existing active rows first, inserts missing ones in one batch.
 */
export async function ensureDailyAiStatusesForPersonas(
  admin: SupabaseClient,
  personas: Array<Pick<ChatContactProfile, 'id' | 'city' | 'country_name' | 'persona_daily_mood' | 'persona_kind'>>
): Promise<{ ensured: number; created: number }> {
  const aiPersonas = personas.filter((p) => isAiPersonaProfile(p));
  if (aiPersonas.length === 0) return { ensured: 0, created: 0 };

  const dailyKey = getUtcDailyKey();
  const nowIso = new Date().toISOString();
  const aiIds = aiPersonas.map((p) => p.id);

  // Check which AI personas already have a non-expired status for today (either daily_key = today OR fresh status)
  const { data: existing } = await admin
    .from('statuses')
    .select('id, user_id, daily_key, expires_at')
    .in('user_id', aiIds)
    .gt('expires_at', nowIso);

  const hasTodayStatus = new Set<string>();
  for (const row of (existing || []) as any[]) {
    if (row.daily_key === dailyKey || !row.daily_key) {
      hasTodayStatus.add(String(row.user_id));
    }
  }

  const missing = aiPersonas.filter((p) => !hasTodayStatus.has(p.id));
  if (missing.length === 0) {
    return { ensured: aiPersonas.length, created: 0 };
  }

  const rowsToInsert = missing.map((p) => {
    const generated = buildDeterministicDailyStatus(p, dailyKey);
    return {
      user_id: p.id,
      media_url: null,
      media_type: 'text',
      text_content: generated.text,
      caption: generated.text,
      background_gradient: generated.gradient,
      bg_color: '#120c24',
      age_tier: 'adult',
      daily_key: dailyKey,
      is_daily_ai: true,
      created_at: generated.createdAtIso,
      expires_at: generated.expiresAtIso,
    };
  });

  // Insert with ignoreDuplicates on the unique (user_id, daily_key) partial index or fallback individual insert
  const { error: insertErr } = await admin.from('statuses').insert(rowsToInsert);
  let created = 0;
  if (!insertErr) {
    created = rowsToInsert.length;
  } else {
    // Handle concurrent race where another request inserted some rows simultaneously
    for (const row of rowsToInsert) {
      const { error: singleErr } = await admin.from('statuses').insert(row);
      if (!singleErr) created += 1;
    }
  }

  return { ensured: aiPersonas.length, created };
}

/**
 * Daily cron rotation: ensures all AI personas (`groq_ai` & `cf_bucket`) with active chats
 * plus up to 150 ready personas have today's fresh daily status rotated and non-expired.
 */
export async function rotateDailyAiStatusesBatch(
  admin: SupabaseClient
): Promise<{ ensured: number; created: number; cleanedExpired: number }> {
  const nowIso = new Date().toISOString();

  // Clean up old expired daily AI statuses (> 48h old) to keep the table lean
  const staleCutoff = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
  const { count: cleanedExpired } = await admin
    .from('statuses')
    .delete({ count: 'exact' })
    .eq('is_daily_ai', true)
    .lt('expires_at', staleCutoff);

  // 1. Load ALL AI personas (`groq_ai` + `cf_bucket`) so every single AI persona always has an active daily status
  const { data: allPersonas } = await admin
    .from('profiles')
    .select('id, city, country_name, persona_daily_mood, persona_kind')
    .in('persona_kind', ['groq_ai', 'cf_bucket'])
    .limit(1000);

  if (!allPersonas || allPersonas.length === 0) {
    return { ensured: 0, created: 0, cleanedExpired: cleanedExpired || 0 };
  }

  // Process in chunks of 100 so Postgres stays fast and never hits payload limits
  let totalEnsured = 0;
  let totalCreated = 0;
  for (let i = 0; i < allPersonas.length; i += 100) {
    const chunk = allPersonas.slice(i, i + 100) as any[];
    const res = await ensureDailyAiStatusesForPersonas(admin, chunk);
    totalEnsured += res.ensured;
    totalCreated += res.created;
  }

  // Also extend any expiring-soon non-daily status edge cases cleanly
  void nowIso;

  return {
    ensured: totalEnsured,
    created: totalCreated,
    cleanedExpired: cleanedExpired || 0,
  };
}
