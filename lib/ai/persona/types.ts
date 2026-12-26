// Shared types for the Living Community Engine (450 AI personas + 100 admin relay accounts).
// NOTE: kept free of `@/` aliases and `next/*` imports so CLI scripts (tsx) can import it.

export type EthnicityGroup = 'black' | 'white' | 'asian' | 'relay';
export type PersonaKind = 'groq_ai' | 'cf_bucket' | 'admin_relay';
export type PersonaGender = 'female' | 'male';

export const CF_PERSONA_BUCKETS = [
  'white-women',
  'black-girls',
  'white-men',
  'black-boys',
  'black-men',
] as const;

export type CfPersonaBucket = (typeof CF_PERSONA_BUCKETS)[number];

/**
 * Returns true for autonomous AI persona kinds (`groq_ai` and `cf_bucket`).
 * Strictly returns false for `admin_relay` and real users (`null`/`undefined`).
 */
export function isAutonomousPersonaKind(kind?: string | null): boolean {
  return kind === 'groq_ai' || kind === 'cf_bucket';
}

/**
 * Returns true if the persona should route primarily to Cloudflare Workers AI.
 */
export function prefersCloudflareAi(persona?: {
  persona_kind?: string | null;
  persona_ai_provider?: string | null;
} | null): boolean {
  if (!persona) return false;
  return persona.persona_kind === 'cf_bucket' || persona.persona_ai_provider === 'cloudflare';
}

export interface VoiceProfile {
  cadence: string;
  humor: string;
  lowercase: boolean;
  punctuation: string;
  emoji_frequency: 'none' | 'low' | 'medium' | 'high';
  slang_level: 'none' | 'light' | 'medium' | 'heavy';
  local_expressions: string[];
  reply_speed_tier: 'fast' | 'normal' | 'slow';
  sleep_hours: string;
  favorite_emojis: string[];
  occupation: string;
  backstory: string;
  traits: string[];
  languages: string[];
}

export interface PersonaPrompt {
  q: string;
  a: string;
}

export interface PersonaSpec {
  seedKey: string; // P001..P450 / R001..R100
  kind: PersonaKind;
  ethnicity: EthnicityGroup;
  localeId: string;
  flagship: boolean;
  gender: PersonaGender;
  firstName: string;
  fullName: string;
  username: string;
  email: string;
  dob: string; // YYYY-MM-DD, year strictly 1994..2005
  age: number;
  countryCode: string;
  countryName: string;
  regionName: string;
  regionGroup: string;
  city: string;
  neighborhood: string;
  timezone: string;
  activeStartHour: number;
  activeEndHour: number;
  bio: string;
  prompts: PersonaPrompt[]; // exactly 3
  interests: string[]; // 4-6
  intent: string;
  lookingFor: string;
  vibe: string;
  zodiac: string;
  education: string;
  jobTitle: string;
  hobbies: string;
  communicationStyle: string;
  isFaceVerified: boolean;
  voice: VoiceProfile;
  /** Realistic-photo prompt (Wave A built-in generator + Wave B Magic Hour). */
  photoPrompt: string;
  /** Relay colour avatar palette (relay accounts only). */
  avatar?: RelayAvatarSpec;
}

export interface RelayAvatarSpec {
  initials: string;
  from: string;
  to: string;
  fg: string;
  style: 'diagonal' | 'radial' | 'split' | 'rings';
}

export const PERSONA_MIN_BIRTH_YEAR = 1994;
export const PERSONA_MAX_BIRTH_YEAR = 2005;
