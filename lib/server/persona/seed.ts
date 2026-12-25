// Idempotent seeders for the 450 autonomous AI personas and 100 admin relay accounts.
// Shared between CLI scripts (`scripts/seed-*.ts`) and Admin API routes (`/api/admin/relay/seed`,
// `/api/admin/seed-relay`, `/api/admin/seed-personas`).
// Relative imports only so CLI `tsx` runs cleanly without Next.js path aliases.

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { buildPersonaRoster, buildRelayRoster } from '../../ai/persona/roster';
import type { PersonaSpec } from '../../ai/persona/types';
import { renderRelayAvatarPng, renderRelayAvatarSvg } from './relayAvatars';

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

interface AuthEmailMapRef {
  loaded: boolean;
  loadingPromise: Promise<void> | null;
  map: Map<string, string>;
}

function randomPassword(): string {
  return `Hp!${crypto.randomBytes(18).toString('base64url')}9z`;
}

async function ensureAuthEmailMapLoaded(
  admin: SupabaseClient,
  authMapRef: AuthEmailMapRef
): Promise<void> {
  if (authMapRef.loaded) return;
  if (authMapRef.loadingPromise) {
    await authMapRef.loadingPromise;
    return;
  }
  authMapRef.loadingPromise = (async () => {
    try {
      for (let page = 1; page <= 5; page++) {
        const listRes = await admin.auth.admin.listUsers({ page, perPage: 1000 });
        const users = (listRes.data?.users as any[] | undefined) || [];
        for (const u of users) {
          const email = String(u?.email || '').trim().toLowerCase();
          if (email && u?.id) authMapRef.map.set(email, String(u.id));
        }
        if (users.length < 1000) break;
      }
    } catch (err: any) {
      console.warn('[seed] listUsers warning:', err?.message || err);
    } finally {
      authMapRef.loaded = true;
    }
  })();
  await authMapRef.loadingPromise;
}

async function ensureAuthUserId(
  admin: SupabaseClient,
  spec: PersonaSpec,
  existingBySeed: Map<string, any>,
  existingByEmail: Map<string, any>,
  authMapRef: AuthEmailMapRef
): Promise<{ id: string; isNew: boolean }> {
  const botMeta = {
    username: spec.username,
    full_name: spec.fullName,
    is_bot: true,
    persona_kind: spec.kind,
    persona_seed_key: spec.seedKey,
  };

  const targetEmail = spec.email.toLowerCase();
  const foundSeed = existingBySeed.get(spec.seedKey);
  if (foundSeed?.id) {
    void admin.auth.admin.updateUserById(foundSeed.id, { user_metadata: botMeta }).catch(() => {});
    return { id: foundSeed.id, isNew: false };
  }
  const foundEmail = existingByEmail.get(targetEmail);
  if (foundEmail?.id) {
    void admin.auth.admin.updateUserById(foundEmail.id, { user_metadata: botMeta }).catch(() => {});
    return { id: foundEmail.id, isNew: false };
  }

  const { data, error } = await admin.auth.admin.createUser({
    email: spec.email,
    password: randomPassword(),
    email_confirm: true,
    user_metadata: botMeta,
  });

  if (!error && data?.user?.id) {
    return { id: data.user.id, isNew: true };
  }

  // Orphan repair: load auth.users email map AT MOST ONCE per batch
  await ensureAuthEmailMapLoaded(admin, authMapRef);
  const existingAuthId = authMapRef.map.get(targetEmail);
  if (existingAuthId) {
    void admin.auth.admin.updateUserById(existingAuthId, { user_metadata: botMeta }).catch(() => {});
    return { id: existingAuthId, isNew: false };
  }

  throw new Error(error?.message || `Failed to create auth user for ${spec.seedKey}`);
}

async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  const queue = [...items];
  const workers = Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
    while (queue.length > 0) {
      const next = queue.shift();
      if (next !== undefined) {
        await worker(next);
      }
    }
  });
  await Promise.all(workers);
}

function extractMissingColumnName(message: string): string | null {
  if (!message) return null;
  // PostgREST PGRST204: "Could not find the 'foo' column of 'profiles' in the schema cache"
  const m1 = /find the '([^']+)' column/i.exec(message);
  if (m1?.[1]) return m1[1];
  // Postgres 42703: column "foo" of relation "profiles" does not exist
  const m2 = /column ["']?([a-zA-Z0-9_]+)["']?(?: of relation)? .* does not exist/i.exec(message);
  if (m2?.[1]) return m2[1];
  return null;
}

async function upsertSeedProfile(
  admin: SupabaseClient,
  id: string,
  corePayload: Record<string, any>,
  optionalMirrors: Record<string, any>
): Promise<void> {
  const payload: Record<string, any> = { ...corePayload };

  for (let attempt = 0; attempt < 8; attempt++) {
    const { error } = await admin.from('profiles').upsert(payload, { onConflict: 'id' });
    if (!error) break;
    const code = String(error.code || '');
    if (code === 'PGRST204' || code === '42703') {
      const missingCol = extractMissingColumnName(String(error.message || ''));
      if (missingCol && missingCol in payload && missingCol !== 'id') {
        delete payload[missingCol];
        continue;
      }
    }
    throw new Error(error.message);
  }

  // Apply optional/legacy mirror columns best-effort
  const mirrorEntries = Object.entries(optionalMirrors).filter(([, v]) => v !== undefined);
  if (mirrorEntries.length > 0) {
    const mirrorObj = Object.fromEntries(mirrorEntries);
    const { error: mirrorErr } = await admin.from('profiles').update(mirrorObj).eq('id', id);
    if (mirrorErr) {
      for (const [k, v] of mirrorEntries) {
        await admin.from('profiles').update({ [k]: v }).eq('id', id);
      }
    }
  }
}

async function uploadFlagshipWebps(
  admin: SupabaseClient,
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
    const storagePath = `personas/${seedKey}/${i + 1}.webp`;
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

  // Guaranteed public URL fallback if storage upload fails for any reason
  if (urls.length === 0) {
    const baseSiteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://horpal.com';
    for (const f of files) {
      urls.push(`${baseSiteUrl.replace(/\/$/, '')}/personas/flagship/${f}`);
    }
  }
  return urls;
}

function buildCoreProfilePayload(userId: string, spec: PersonaSpec, refPrefix: string) {
  const seqNum = Number(String(spec.seedKey).replace(/\D/g, '')) || 0;
  const isPremiumTier = seqNum % 2 === 1;
  const nowIso = new Date().toISOString();
  return {
    core: {
      id: userId,
      email: spec.email,
      full_name: spec.fullName,
      username: spec.username,
      gender: spec.gender,
      date_of_birth: spec.dob,
      age: String(spec.age),
      age_tier: 'adult',
      bio: spec.bio,
      prompt_1_q: spec.prompts[0]?.q || null,
      prompt_1_a: spec.prompts[0]?.a || null,
      prompt_2_q: spec.prompts[1]?.q || null,
      prompt_2_a: spec.prompts[1]?.a || null,
      prompt_3_q: spec.prompts[2]?.q || null,
      prompt_3_a: spec.prompts[2]?.a || null,
      interests: spec.interests,
      hubs: spec.interests.slice(0, 6),
      intent: spec.intent,
      looking_for: spec.lookingFor,
      vibe: spec.vibe,
      zodiac_sign: spec.zodiac,
      education_level: spec.education,
      job_title: spec.jobTitle,
      hobbies: spec.hobbies,
      communication_style: spec.communicationStyle,
      country: spec.countryName,
      country_code: spec.countryCode,
      country_name: spec.countryName,
      region_name: spec.regionName,
      city: spec.city,
      location_city: spec.city,
      location_country: spec.countryName,
      region_group: spec.regionGroup,
      location: `${spec.city}, ${spec.countryName}`,
      location_source: 'ip_auto',
      location_updated_at: nowIso,
      allow_location_find: true,
      has_paid_global_chat: true,
      global_chat_paystack_ref: `${refPrefix}_${spec.seedKey.toLowerCase()}`,
      onboarding_completed: true,
      is_face_verified: spec.isFaceVerified,
      is_verified: spec.isFaceVerified,
      face_verification_status: spec.isFaceVerified ? 'verified' : 'unverified',
      is_premium: isPremiumTier,
      is_vip: false,
      is_suspended: false,
      is_banned: false,
      subscription_tier: isPremiumTier ? 'premium' : 'free',
      is_online: seqNum % 3 === 0,
      preferred_gender: 'all',
      preferred_age_min: 18,
      preferred_age_max: 45,
      preferred_region_scope: 'worldwide',
      is_bot: true,
      persona_kind: spec.kind,
      persona_seed_key: spec.seedKey,
      persona_ethnicity_group: spec.ethnicity,
      persona_timezone: spec.timezone,
      persona_active_start_hour: spec.activeStartHour,
      persona_active_end_hour: spec.activeEndHour,
      persona_voice_profile: spec.voice,
      last_seen_at: nowIso,
    } as Record<string, any>,
    mirrors: {
      zodiac: spec.zodiac,
      education: spec.education,
      job: spec.jobTitle,
    } as Record<string, any>,
  };
}

function hasValidPhoto(row: any): boolean {
  if (!row) return false;
  if (typeof row.avatar_url === 'string' && /^(https?:\/\/|data:image\/)/i.test(row.avatar_url.trim())) {
    return true;
  }
  if (Array.isArray(row.profile_photos) && row.profile_photos.length > 0) {
    return row.profile_photos.some(
      (u: any) => typeof u === 'string' && /^(https?:\/\/|data:image\/)/i.test(u.trim())
    );
  }
  return false;
}

export async function seedPersonasBatch(
  admin: SupabaseClient,
  opts: { offset?: number; limit?: number; flagshipDir?: string } = {}
): Promise<SeedResult> {
  const roster = buildPersonaRoster();
  const offset = Math.max(0, opts.offset ?? 0);
  const limit = Math.max(1, Math.min(opts.limit ?? 5, roster.length));
  const slice = roster.slice(offset, offset + limit);
  const flagshipDir = opts.flagshipDir || path.join(process.cwd(), 'public/personas/flagship');

  // Include orphan persona emails even if persona_kind was NULL
  const { data: existing } = await admin
    .from('profiles')
    .select('id, email, persona_seed_key, persona_is_ready, profile_photos, avatar_url')
    .or('persona_kind.eq.groq_ai,email.ilike.%@personas.horpal.com')
    .limit(600);

  const bySeed = new Map<string, any>();
  const byEmail = new Map<string, any>();
  for (const r of existing || []) {
    if (r.persona_seed_key) bySeed.set(r.persona_seed_key, r);
    if (r.email) byEmail.set(String(r.email).toLowerCase(), r);
  }

  const authMapRef: AuthEmailMapRef = { loaded: false, loadingPromise: null, map: new Map() };

  let created = 0;
  let updated = 0;
  let photosUploaded = 0;
  const errors: SeedResult['errors'] = [];

  await runWithConcurrency(slice, 3, async (spec) => {
    try {
      const { id, isNew } = await ensureAuthUserId(admin, spec, bySeed, byEmail, authMapRef);
      const prev = bySeed.get(spec.seedKey) || byEmail.get(spec.email.toLowerCase());
      const { core, mirrors } = buildCoreProfilePayload(id, spec, 'persona_seed');

      // Upload flagship WebP portraits if bundled on disk (with https://horpal.com fallback)
      const uploadedUrls = await uploadFlagshipWebps(admin, spec.seedKey, flagshipDir);
      if (uploadedUrls.length > 0) {
        core.profile_photos = uploadedUrls;
        core.avatar_url = uploadedUrls[0];
        core.persona_is_ready = true;
        mirrors.publicImages = uploadedUrls;
        mirrors.profile_images = uploadedUrls;
        photosUploaded += uploadedUrls.length;
      } else if (hasValidPhoto(prev)) {
        // Preserve already-uploaded / Magic Hour photos on re-runs and mark ready
        const existingPhotos = Array.isArray(prev?.profile_photos) && prev.profile_photos.length > 0
          ? prev.profile_photos
          : [prev.avatar_url];
        core.profile_photos = existingPhotos;
        core.avatar_url = prev?.avatar_url || existingPhotos[0];
        core.persona_is_ready = true;
      } else {
        core.persona_is_ready = false;
      }

      await upsertSeedProfile(admin, id, core, mirrors);

      if (isNew) created += 1;
      else updated += 1;
    } catch (err: any) {
      errors.push({ seedKey: spec.seedKey, error: err?.message || 'Seed failed' });
    }
  });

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
  const limit = Math.max(1, Math.min(opts.limit ?? 5, roster.length));
  const slice = roster.slice(offset, offset + limit);

  // Include ALL existing orphan relay accounts (e.g. relay.r001..r050@relay.horpal.com)
  const { data: existing } = await admin
    .from('profiles')
    .select('id, email, persona_seed_key, avatar_url, profile_photos')
    .or('persona_kind.eq.admin_relay,email.ilike.%@relay.horpal.com')
    .limit(300);

  const bySeed = new Map<string, any>();
  const byEmail = new Map<string, any>();
  for (const r of existing || []) {
    if (r.persona_seed_key) bySeed.set(r.persona_seed_key, r);
    if (r.email) byEmail.set(String(r.email).toLowerCase(), r);
  }

  const authMapRef: AuthEmailMapRef = { loaded: false, loadingPromise: null, map: new Map() };

  let created = 0;
  let updated = 0;
  let photosUploaded = 0;
  const errors: SeedResult['errors'] = [];

  await runWithConcurrency(slice, 3, async (spec) => {
    try {
      const { id, isNew } = await ensureAuthUserId(admin, spec, bySeed, byEmail, authMapRef);
      const { core, mirrors } = buildCoreProfilePayload(id, spec, 'relay_seed');

      // Generate & upload crisp Colour Monogram Avatar (PNG -> SVG storage -> base64 SVG data URL fallback)
      if (spec.avatar) {
        let avatarUrl: string | null = null;
        try {
          const pngBuf = await renderRelayAvatarPng(spec.avatar, 512);
          const pngPath = `relay/${spec.seedKey}.png`;
          const { error: pngErr } = await admin.storage
            .from('profile-photos')
            .upload(pngPath, pngBuf, {
              contentType: 'image/png',
              upsert: true,
              cacheControl: '31536000',
            });
          if (!pngErr) {
            const { data: pub } = admin.storage.from('profile-photos').getPublicUrl(pngPath);
            if (pub?.publicUrl) avatarUrl = pub.publicUrl;
          } else {
            console.warn(`[seed] relay PNG upload warning for ${spec.seedKey}:`, pngErr.message);
          }
        } catch (sharpErr: any) {
          console.warn(`[seed] relay PNG render warning for ${spec.seedKey}:`, sharpErr?.message || sharpErr);
        }

        if (!avatarUrl) {
          const svgStr = renderRelayAvatarSvg(spec.avatar, 512);
          try {
            const svgPath = `relay/${spec.seedKey}.svg`;
            const { error: svgErr } = await admin.storage
              .from('profile-photos')
              .upload(svgPath, Buffer.from(svgStr, 'utf8'), {
                contentType: 'image/svg+xml',
                upsert: true,
                cacheControl: '31536000',
              });
            if (!svgErr) {
              const { data: pub } = admin.storage.from('profile-photos').getPublicUrl(svgPath);
              if (pub?.publicUrl) avatarUrl = pub.publicUrl;
            }
          } catch {}

          // Final guaranteed valid image URL so NO relay account is ever avatar-less
          if (!avatarUrl) {
            avatarUrl = `data:image/svg+xml;base64,${Buffer.from(svgStr, 'utf8').toString('base64')}`;
          }
        }

        core.profile_photos = [avatarUrl];
        core.avatar_url = avatarUrl;
        core.persona_is_ready = true;
        mirrors.publicImages = [avatarUrl];
        mirrors.profile_images = [avatarUrl];
        photosUploaded += 1;
      }

      await upsertSeedProfile(admin, id, core, mirrors);

      if (isNew) created += 1;
      else updated += 1;
    } catch (err: any) {
      errors.push({ seedKey: spec.seedKey, error: err?.message || 'Seed failed' });
    }
  });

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
