export const LEGACY_ONBOARDING_DRAFT_KEYS = [
  'em_wizard_name',
  'em_wizard_username',
  'em_wizard_bio',
  'em_interview_p1_q',
  'em_interview_p1_a',
  'em_interview_p2_q',
  'em_interview_p2_a',
  'em_interview_p3_q',
  'em_interview_p3_a',
  'em_interview_interests',
  'em_questionnaire_data',
  'em_onboarding_step',
  'em_matrix_photos',
] as const;

export const ONBOARDING_DRAFT_PREFIX = 'horpal_onboarding_draft_';

export function getOnboardingDraftKey(userId: string): string {
  return `${ONBOARDING_DRAFT_PREFIX}${userId}`;
}

export function purgeLegacyOnboardingDrafts(): void {
  if (typeof window === 'undefined') return;
  for (const store of [window.localStorage, window.sessionStorage]) {
    try {
      for (const key of LEGACY_ONBOARDING_DRAFT_KEYS) {
        store.removeItem(key);
      }
    } catch {
      /* ignore storage access errors */
    }
  }
}

export function purgeOtherUserOnboardingDrafts(activeUserId?: string | null): void {
  if (typeof window === 'undefined') return;
  purgeLegacyOnboardingDrafts();
  const activeKey = activeUserId ? getOnboardingDraftKey(activeUserId) : '';
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(ONBOARDING_DRAFT_PREFIX) && k !== activeKey) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      window.localStorage.removeItem(k);
    }
  } catch {
    /* ignore storage access errors */
  }
}

export function readOnboardingDraft(userId?: string | null): Record<string, any> {
  if (!userId || typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(getOnboardingDraftKey(userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function writeOnboardingDraft(
  userId: string | null | undefined,
  patch: Record<string, any>
): void {
  if (!userId || typeof window === 'undefined') return;
  try {
    const current = readOnboardingDraft(userId);
    const next = { ...current, ...patch };
    window.localStorage.setItem(getOnboardingDraftKey(userId), JSON.stringify(next));
  } catch {
    /* ignore storage access errors */
  }
}

export function clearOnboardingDraft(userId?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (userId) {
      window.localStorage.removeItem(getOnboardingDraftKey(userId));
    }
  } catch {
    /* ignore */
  }
  purgeLegacyOnboardingDrafts();
}

export function sanitizePromptAnswer(value: unknown): string {
  const s = typeof value === 'string' ? value.trim() : '';
  if (!s) return '';
  if (/^\.+$/.test(s)) return '';
  return s;
}

export function sanitizeProfileText(value: unknown): string {
  const s = typeof value === 'string' ? value.trim() : '';
  if (!s || s === '.') return '';
  return s;
}

export function isMeaningfulText(value: unknown): boolean {
  return sanitizePromptAnswer(value).length > 0;
}
