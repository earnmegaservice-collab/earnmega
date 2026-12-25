// Idempotent seeders for the 450 autonomous AI personas and 100 admin relay accounts.
// Shared between CLI scripts (`scripts/seed-*.ts`) and Admin API route (`/api/admin/relay/seed`).
// Relative imports only so CLI `tsx` runs cleanly without Next.js path aliases.

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { buildPersonaRoster, buildRelayRoster } from '../../ai/persona/roster';
import type { PersonaSpec } from '../../ai/persona/types';
import { renderRelayAvatarPng } from './relayAvatars';

export interface SeedResult {
  kind: 'groq_ai' | 'admin_relay';
  offset: number;
  limit: number;
  totalRoster: number;
  processed: number;
  created: number;
  updated: number;
  photosUploaded: number;
  errors: Array<{ seedKey: string; error: string }>;
}

function randomPassword(): string {
  return `Hp!${crypto.randomBytes(18).toString('base64url')}9z`;
}

async function ensureAuthUserId(
  admin: SupabaseClient,
  spec: PersonaSpec,
  existingBySeed: Map<string, any>,
  existingByEmail: Map<string, any>
): Promise<{ id: string; isNew: boolean }> {
  const foundSeed = existingBySeed.get(spec.seedKey);
  if (foundSeed?.id) return { id: foundSeed.id, isNew: false };
  const foundEmail = existingByEmail.get(spec.email.toLowerCase());
  if (foundEmail?.id) return { id: foundEmail.id, isNew: false };

  const { data, error } = await admin.auth.admin.createUser({
    email: spec.email,
    password: randomPassword(),
    email_confirm: true,
    user_metadata: {
      username: spec.username,
      full_name: spec.fullName,
    },
  });

  if (!error && data?.user?.id) {
    return { id: data.user.id, isNew: true };
  }

  // Handle race/existing auth user created without profile sync
  const listRes = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const match = (listRes.data?.users as any[] | undefined)?.find(
    (u: any) => String(u?.email || '').toLowerCase() === spec.email.toLowerCase()
  );
  if (match?.id) return { id: match.id, isNew: false };

  throw new Error(error?.message || `Failed to create auth user for ${spec.seedKey}`);
}

async function uploadFlagshipWebps(
  admin: SupabaseClient,
  userId: string,
  seedKey: string,
  flagshipDir: string
): Promise<string[]> {
  if (!fs.existsSync(flagshipDir)) return [];
  const prefix = `${seedKey}-`;
  const files = fs
    .readdirSync(flagshipDir)
    .filter((f) => f.startsWith(prefix) && f.endsWith('.webp'))
    .sort();
  if (files.length === 0) return [];

  const urls: string[] = [];
  for (let i = 0; i < files.length; i++) {
    const fileBuf = fs.readFileSync(path.join(flagshipDir, files[i]));
    const storagePath = `personas/${userId}/${i + 1}.webp`;
    const { error } = await admin.storage
      .from('profile-photos')
      .upload(storagePath, fileBuf, {
        contentType: 'image/webp',
        upsert: true,
        cacheControl: '31536000',
      });
    if (error) {
      console.warn(`[seed] flagship upload warning for ${seedKey}:`, error.message);
      continue;
    }
    const { data: pub } = admin.storage.from('profile-photos').getPublicUrl(storagePath);
    if (pub?.publicUrl) urls.push(pub.publicUrl);
  }
  return urls;
}

function buildCoreProfilePayload(userId: string, spec: PersonaSpec, refPrefix: string) {
  return {
    id: userId,
    email: spec.email,
    full_name: spec.fullName,
    username: spec.username,
    gender: spec.gender,
    date_of_birth: spec.dob,
    age_tier: 'adult',
    bio: spec.bio,
    prompt_1_q: spec.prompts[0]?.q || null,
    prompt_1_a: spec.prompts[0]?.a || null,
    prompt_2_q: spec.prompts[1]?.q || null,
    prompt_2_a: spec.prompts[1]?.a || null,
    prompt_3_q: spec.prompts[2]?.q || null,
    prompt_3_a: spec.prompts[2]?.a || null,
    interests: spec.interests,
    intent: spec.intent,
    looking_for: spec.lookingFor,
    vibe: spec.vibe,
    zodiac_sign: spec.zodiac,
    zodiac: spec.zodiac,
    education_level: spec.education,
    education: spec.education,
    job_title: spec.jobTitle,
    job: spec.jobTitle,
    hobbies: spec.hobbies,
    communication_style: spec.communicationStyle,
    country_code: spec.countryCode,
    country_name: spec.countryName,
    region_name: spec.regionName,
    city: spec.city,
    region_group: spec.regionGroup,
    location: `${spec.city}, ${spec.countryName}`,
    location_source: 'static_persona',
    allow_location_find: true,
    has_paid_global_chat: true,
    global_chat_paystack_ref: `${refPrefix}_${spec.seedKey.toLowerCase()}`,
    onboarding_completed: true,
    is_face_verified: spec.isFaceVerified,
    is_verified: spec.isFaceVerified,
    face_verification_status: spec.isFaceVerified ? 'approved' : 'unverified',
    is_bot: true,
    persona_kind: spec.kind,
    persona_seed_key: spec.seedKey,
    persona_ethnicity_group: spec.ethnicity,
    persona_timezone: spec.timezone,
    persona_active_start_hour: spec.activeStartHour,
    persona_active_end_hour: spec.activeEndHour,
    persona_voice_profile: spec.voice,
    last_seen_at: new Date().toISOString(),
  };
}

export async function seedPersonasBatch(
  admin: SupabaseClient,
  opts: { offset?: number; limit?: number; flagshipDir?: string } = {}
): Promise<SeedResult> {
  const roster = buildPersonaRoster();
  const offset = Math.max(0, opts.offset ?? 0);
  const limit = Math.max(1, Math.min(opts.limit ?? roster.length, roster.length));
  const slice = roster.slice(offset, offset + limit);
  const flagshipDir = opts.flagshipDir || path.join(process.cwd(), 'public/personas/flagship');

  const { data: existing } = await admin
    .from('profiles')
    .select('id, email, persona_seed_key, persona_is_ready, profile_photos, avatar_url')
    .eq('persona_kind', 'groq_ai')
    .limit(600);

  const bySeed = new Map<string, any>();
  const byEmail = new Map<string, any>();
  for (const r of existing || []) {
    if (r.persona_seed_key) bySeed.set(r.persona_seed_key, r);
    if (r.email) byEmail.set(String(r.email).toLowerCase(), r);
  }

  let created = 0;
  let updated = 0;
  let photosUploaded = 0;
  const errors: SeedResult['errors'] = [];

  for (const spec of slice) {
    try {
      const { id, isNew } = await ensureAuthUserId(admin, spec, bySeed, byEmail);
      const prev = bySeed.get(spec.seedKey) || byEmail.get(spec.email.toLowerCase());
      const payload: Record<string, any> = buildCoreProfilePayload(id, spec, 'persona_seed');

      // Upload flagship WebP portraits if present on disk
      const uploadedUrls = await uploadFlagshipWebps(admin, id, spec.seedKey, flagshipDir);
      if (uploadedUrls.length > 0) {
        payload.profile_photos = uploadedUrls;
        payload.publicImages = uploadedUrls;
        payload.profile_images = uploadedUrls;
        payload.avatar_url = uploadedUrls[0];
        payload.persona_is_ready = true;
        photosUploaded += uploadedUrls.length;
      } else if (prev?.persona_is_ready && Array.isArray(prev.profile_photos) && prev.profile_photos.length > 0) {
        // Preserve already-generated Magic Hour photos on re-runs
        payload.persona_is_ready = true;
      } else {
        payload.persona_is_ready = false;
      }

      const { error: upsertErr } = await admin
        .from('profiles')
        .upsert(payload, { onConflict: 'id' });
      if (upsertErr) throw new Error(upsertErr.message);

      if (isNew) created += 1;
      else updated += 1;
    } catch (err: any) {
      errors.push({ seedKey: spec.seedKey, error: err?.message || 'Seed failed' });
    }
  }

  return {
    kind: 'groq_ai',
    offset,
    limit,
    totalRoster: roster.length,
    processed: slice.length,
    created,
    updated,
    photosUploaded,
    errors,
  };
}

export async function seedRelayAccountsBatch(
  admin: SupabaseClient,
  opts: { offset?: number; limit?: number } = {}
): Promise<SeedResult> {
  const roster = buildRelayRoster();
  const offset = Math.max(0, opts.offset ?? 0);
  const limit = Math.max(1, Math.min(opts.limit ?? roster.length, roster.length));
  const slice = roster.slice(offset, offset + limit);

  const { data: existing } = await admin
    .from('profiles')
    .select('id, email, persona_seed_key, avatar_url')
    .eq('persona_kind', 'admin_relay')
    .limit(200);

  const bySeed = new Map<string, any>();
  const byEmail = new Map<string, any>();
  for (const r of existing || []) {
    if (r.persona_seed_key) bySeed.set(r.persona_seed_key, r);
    if (r.email) byEmail.set(String(r.email).toLowerCase(), r);
  }

  let created = 0;
  let updated = 0;
  let photosUploaded = 0;
  const errors: SeedResult['errors'] = [];

  for (const spec of slice) {
    try {
      const { id, isNew } = await ensureAuthUserId(admin, spec, bySeed, byEmail);
      const payload: Record<string, any> = buildCoreProfilePayload(id, spec, 'relay_seed');

      // Always render/upload crisp colour monogram PNG avatar (no human face)
      if (spec.avatar) {
        const pngBuf = await renderRelayAvatarPng(spec.avatar, 512);
        const storagePath = `relay/${id}.png`;
        const { error: uploadErr } = await admin.storage
          .from('profile-photos')
          .upload(storagePath, pngBuf, {
            contentType: 'image/png',
            upsert: true,
            cacheControl: '31536000',
          });
        if (uploadErr) throw new Error(`Avatar upload failed: ${uploadErr.message}`);
        const { data: pub } = admin.storage.from('profile-photos').getPublicUrl(storagePath);
        if (!pub?.publicUrl) throw new Error('Missing avatar public URL');
        payload.profile_photos = [pub.publicUrl];
        payload.publicImages = [pub.publicUrl];
        payload.profile_images = [pub.publicUrl];
        payload.avatar_url = pub.publicUrl;
        payload.persona_is_ready = true;
        photosUploaded += 1;
      }

      const { error: upsertErr } = await admin
        .from('profiles')
        .upsert(payload, { onConflict: 'id' });
      if (upsertErr) throw new Error(upsertErr.message);

      if (isNew) created += 1;
      else updated += 1;
    } catch (err: any) {
      errors.push({ seedKey: spec.seedKey, error: err?.message || 'Seed failed' });
    }
  }

  return {
    kind: 'admin_relay',
    offset,
    limit,
    totalRoster: roster.length,
    processed: slice.length,
    created,
    updated,
    photosUploaded,
    errors,
  };
}
