// Isomorphic (client + server) age / safe-space tier helpers.
//
// The DATE OF BIRTH is the single source of truth. The age tier is always (re)derived from it:
//   * 13-17  -> 'teen'
//   * 18+    -> 'adult'
//   * <13    -> not allowed on the platform
//
// Mirrors public.compute_age_tier() in the SQL migration so UI previews, API routes and the
// database triggers can never disagree.

export const MIN_PLATFORM_AGE = 13;
export const ADULT_AGE = 18;
/** Adult discovery slider tops out at 65 which is rendered/treated as "65+" (no upper bound). */
export const ADULT_OPEN_MAX = 65;

export type AgeTier = 'teen' | 'adult';

export const TIER_RANGE: Record<AgeTier, { min: number; max: number }> = {
  teen: { min: 13, max: 17 },
  adult: { min: 18, max: ADULT_OPEN_MAX },
};

const DOB_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Strictly parse a `YYYY-MM-DD` calendar date. Returns null for impossible / future / ancient dates. */
export function parseDob(value: unknown, now: Date = new Date()): { y: number; m: number; d: number } | null {
  if (typeof value !== 'string') return null;
  const match = DOB_RE.exec(value.trim());
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (y < 1900 || m < 1 || m > 12 || d < 1) return null;
  const probe = new Date(Date.UTC(y, m - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== m - 1 || probe.getUTCDate() !== d) return null;
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  if (probe.getTime() > today) return null;
  return { y, m, d };
}

/** Whole years between the DOB and `now` (UTC calendar based). Returns null when the DOB is invalid. */
export function calcAge(dob: unknown, now: Date = new Date()): number | null {
  const parsed = parseDob(dob, now);
  if (!parsed) return null;
  let age = now.getUTCFullYear() - parsed.y;
  const beforeBirthday =
    now.getUTCMonth() + 1 < parsed.m || (now.getUTCMonth() + 1 === parsed.m && now.getUTCDate() < parsed.d);
  if (beforeBirthday) age -= 1;
  return age;
}

export function tierForAge(age: number | null | undefined): AgeTier | null {
  if (typeof age !== 'number' || !Number.isFinite(age)) return null;
  if (age >= ADULT_AGE) return 'adult';
  if (age >= MIN_PLATFORM_AGE) return 'teen';
  return null;
}

export function tierForDob(dob: unknown, now: Date = new Date()): AgeTier | null {
  return tierForAge(calcAge(dob, now));
}

/** Clamp a preferred age range into the user's own safe tier. */
export function clampAgeRange(
  tier: AgeTier,
  min: number | null | undefined,
  max: number | null | undefined
): { min: number; max: number } {
  const range = TIER_RANGE[tier];
  const lo = Number.isFinite(Number(min)) ? Math.round(Number(min)) : range.min;
  const hi = Number.isFinite(Number(max)) ? Math.round(Number(max)) : tier === 'adult' ? 45 : range.max;
  let outMin = Math.min(range.max, Math.max(range.min, lo));
  let outMax = Math.min(range.max, Math.max(range.min, hi));
  if (outMax < outMin) {
    outMin = range.min;
    outMax = tier === 'adult' ? 45 : range.max;
  }
  return { min: outMin, max: outMax };
}

export function tierLabel(tier: AgeTier | string | null | undefined): string {
  if (tier === 'teen') return 'Teen 13–17';
  if (tier === 'adult') return '18+';
  return 'Unknown';
}

/** Format a Date as YYYY-MM-DD in local time (used by the DOB picker's max/min bounds). */
export function toDobString(date: Date): string {
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${mm}-${dd}`;
}
