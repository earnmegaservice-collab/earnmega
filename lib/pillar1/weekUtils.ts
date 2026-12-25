import { extractCandidatePhotos, normalizeInterestList } from './safeSpace';

/** Returns ISO timestamp & YYYY-MM-DD date string for Monday 00:00:00 UTC of the current week. */
export function getCurrentWeekWindowUtc(now: Date = new Date()) {
  const day = now.getUTCDay(); // 0 = Sun, 1 = Mon, ... 6 = Sat
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + diffToMonday, 0, 0, 0, 0)
  );
  const nextMonday = new Date(monday.getTime() + 7 * 24 * 60 * 60 * 1000);
  return {
    weekStartIso: monday.toISOString(),
    weekStartDate: monday.toISOString().slice(0, 10),
    nextResetIso: nextMonday.toISOString(),
  };
}

export function getUtcDateString(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export interface ProfileCompletenessItem {
  key: 'photo' | 'bio' | 'age_location' | 'hub' | 'interests' | 'voice_bio';
  label: string;
  weight: number;
  done: boolean;
}

export interface ProfileCompletenessResult {
  percent: number;
  completedCount: number;
  totalCount: number;
  items: ProfileCompletenessItem[];
  missing: ProfileCompletenessItem[];
  isComplete: boolean;
  spotlightActive: boolean;
  spotlightUntil: string | null;
  spotlightRewardClaimed: boolean;
}

export function computeProfileCompleteness(profile: any): ProfileCompletenessResult {
  const photos = extractCandidatePhotos(profile);
  const interests = normalizeInterestList(profile?.interests);
  const hubs = normalizeInterestList(profile?.hubs);
  const bio = typeof profile?.bio === 'string' ? profile.bio.trim() : '';
  const hasAgeOrDob = Boolean(profile?.date_of_birth || profile?.age);
  const hasLocation = Boolean(profile?.country_code || profile?.country_name || profile?.location);
  const hasVoiceBio = Boolean(
    typeof profile?.voice_bio_url === 'string' && profile.voice_bio_url.trim().length > 5
  );

  const items: ProfileCompletenessItem[] = [
    { key: 'photo', label: 'Profile Photo', weight: 20, done: photos.length > 0 },
    { key: 'bio', label: 'Short Bio', weight: 15, done: bio.length >= 10 },
    { key: 'age_location', label: 'Age & Location', weight: 15, done: hasAgeOrDob && hasLocation },
    { key: 'hub', label: 'At least 1 Hub', weight: 15, done: hubs.length > 0 || interests.length > 0 },
    { key: 'interests', label: 'Interests (2+)', weight: 15, done: interests.length >= 2 },
    { key: 'voice_bio', label: '15s Voice Bio', weight: 20, done: hasVoiceBio },
  ];

  const percent = items.reduce((acc, it) => acc + (it.done ? it.weight : 0), 0);
  const missing = items.filter((it) => !it.done);
  const spotlightUntil = profile?.spotlight_until || null;
  const spotlightActive = Boolean(
    spotlightUntil && new Date(spotlightUntil).getTime() > Date.now()
  );

  return {
    percent,
    completedCount: items.filter((it) => it.done).length,
    totalCount: items.length,
    items,
    missing,
    isComplete: percent >= 100,
    spotlightActive,
    spotlightUntil,
    spotlightRewardClaimed: Boolean(profile?.spotlight_reward_claimed),
  };
}
