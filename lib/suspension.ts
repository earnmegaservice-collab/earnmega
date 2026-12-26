// Shared per-pillar suspension evaluator used by BOTH server APIs and client pillar gates.

export type SuspensionPillarKey = 'pillar1' | 'pillar2' | 'pillar3' | 'pillar4' | 'all';
export type ConcretePillarKey = 'pillar1' | 'pillar2' | 'pillar3' | 'pillar4';

export const CONCRETE_PILLARS: ConcretePillarKey[] = [
  'pillar1',
  'pillar2',
  'pillar3',
  'pillar4',
];

export const PILLAR_DISPLAY_LABELS: Record<SuspensionPillarKey, string> = {
  pillar1: 'Pillar 1 (Global Chat)',
  pillar2: 'Pillar 2 (Affiliate Marketing)',
  pillar3: 'Pillar 3 (HorPal AI Studio)',
  pillar4: 'Pillar 4 (HorPal Services)',
  all: 'All HorPal Pillars',
};

export const DEFAULT_SUSPENSION_REASON =
  'Violation of HorPal community guidelines. Submit an appeal below if you believe this was an error.';

export interface PillarSuspensionCheckResult {
  blocked: boolean;
  reason: string;
  pillarKey: ConcretePillarKey;
  pillarLabel: string;
  suspendedAt: string | null;
  isFullAccount: boolean;
  suspendedPillars: SuspensionPillarKey[];
}

export function normalizeSuspendedPillars(raw: unknown): SuspensionPillarKey[] {
  if (!Array.isArray(raw)) return [];
  const valid = new Set<SuspensionPillarKey>(['pillar1', 'pillar2', 'pillar3', 'pillar4', 'all']);
  const out: SuspensionPillarKey[] = [];
  for (const item of raw) {
    const k = String(item || '').trim().toLowerCase() as SuspensionPillarKey;
    if (valid.has(k) && !out.includes(k)) {
      out.push(k);
    }
  }
  return out;
}

export function pillarNumberToKey(pillar: 1 | 2 | 3 | 4): ConcretePillarKey {
  if (pillar === 2) return 'pillar2';
  if (pillar === 3) return 'pillar3';
  if (pillar === 4) return 'pillar4';
  return 'pillar1';
}

export function resolvePillarKeyFromPath(pathname: string): ConcretePillarKey | null {
  const path = String(pathname || '/').toLowerCase();
  if (path.startsWith('/geemings-command-x9v2')) return null;
  if (path.startsWith('/affiliate')) return 'pillar2';
  if (path.startsWith('/horpal-ai') || path.startsWith('/ai')) return 'pillar3';
  if (path.startsWith('/services')) return 'pillar4';
  if (
    path.startsWith('/chats') ||
    path.startsWith('/explore') ||
    path.startsWith('/live') ||
    path.startsWith('/profile') ||
    path.startsWith('/wallet') ||
    path.startsWith('/invite')
  ) {
    return 'pillar1';
  }
  return null;
}

export function hasAnySuspension(profile: any): boolean {
  if (!profile) return false;
  if (profile.is_banned === true || profile.is_suspended === true || profile.status === 'suspended') {
    return true;
  }
  const list = normalizeSuspendedPillars(profile.suspended_pillars);
  return list.length > 0;
}

export function formatSuspendedPillarsBadge(profile: any): string {
  if (!profile) return '';
  const list = normalizeSuspendedPillars(profile.suspended_pillars);
  if (
    profile.is_banned === true ||
    profile.is_suspended === true ||
    list.includes('all') ||
    CONCRETE_PILLARS.every((p) => list.includes(p))
  ) {
    return 'ALL PILLARS';
  }
  if (list.length === 0) return '';
  return list
    .map((p) =>
      p === 'pillar1'
        ? 'Pillar 1'
        : p === 'pillar2'
        ? 'Pillar 2'
        : p === 'pillar3'
        ? 'Pillar 3'
        : p === 'pillar4'
        ? 'Pillar 4'
        : 'All'
    )
    .join(', ');
}

/**
 * Authoritative per-pillar suspension check.
 * - If `is_suspended === true`, `is_banned === true`, or `suspended_pillars` includes `'all'`, ALL 4 pillars are blocked.
 * - If `suspended_pillars` contains specific pillar(s) (e.g. `['pillar1']`), ONLY those pillar(s) are blocked
 *   while all other pillars remain fully accessible.
 */
export function checkPillarSuspension(
  profile: any,
  pillarKey: ConcretePillarKey
): PillarSuspensionCheckResult {
  const suspendedPillars = normalizeSuspendedPillars(profile?.suspended_pillars);
  const isFullAccount = Boolean(
    profile?.is_banned === true ||
      profile?.is_suspended === true ||
      profile?.status === 'banned' ||
      profile?.status === 'suspended' ||
      suspendedPillars.includes('all') ||
      CONCRETE_PILLARS.every((p) => suspendedPillars.includes(p))
  );
  const blocked = Boolean(isFullAccount || suspendedPillars.includes(pillarKey));
  const reason =
    typeof profile?.suspension_reason === 'string' && profile.suspension_reason.trim().length > 0
      ? profile.suspension_reason.trim()
      : DEFAULT_SUSPENSION_REASON;

  return {
    blocked,
    reason,
    pillarKey,
    pillarLabel: PILLAR_DISPLAY_LABELS[pillarKey],
    suspendedAt: profile?.suspended_at || null,
    isFullAccount,
    suspendedPillars: isFullAccount ? ['all'] : suspendedPillars,
  };
}
