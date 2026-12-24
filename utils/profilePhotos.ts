// Unified 6-photo source of truth for HorPal Pillar 1 Onboarding & Profile Grid.
// Uploads compressed photos directly to Supabase Storage bucket `profile-photos/{userId}/slot-{0..5}.ext`
// and mirrors ordered URLs into `profile_photos`, `publicImages`, `profile_images`, and `avatar_url`.
import { supabase } from './supabase';
import { compressImageFile } from './imageCompress';

export const PROFILE_PHOTOS_BUCKET = 'profile-photos';
export const MAX_PROFILE_PHOTOS = 6;

function cleanHttpUrls(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((u): u is string => typeof u === 'string' && /^https?:\/\//i.test(u.trim()))
    .map((u) => u.trim())
    .slice(0, MAX_PROFILE_PHOTOS);
}

/** Always reads `profile_photos` first, falling back cleanly to legacy columns. */
export function extractProfilePhotos(profile: any): string[] {
  if (!profile) return [];
  const primary = cleanHttpUrls(profile.profile_photos);
  if (primary.length > 0) return primary;
  const pub = cleanHttpUrls(profile.publicImages);
  if (pub.length > 0) return pub;
  const legacy = cleanHttpUrls(profile.profile_images);
  if (legacy.length > 0) return legacy;
  if (typeof profile.avatar_url === 'string' && /^https?:\/\//i.test(profile.avatar_url.trim())) {
    return [profile.avatar_url.trim()];
  }
  return [];
}

/** Extract storage object path inside `profile-photos` from a public URL, if it belongs to us. */
function storagePathFromUrl(url: string): string | null {
  try {
    const marker = `/storage/v1/object/public/${PROFILE_PHOTOS_BUCKET}/`;
    const idx = url.indexOf(marker);
    if (idx === -1) return null;
    const raw = url.slice(idx + marker.length).split('?')[0];
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

/** Pick a deterministic slot number `0..5` that isn't already occupied by another URL. */
export function pickFreeSlotIndex(existingUrls: string[], preferred?: number): number {
  if (typeof preferred === 'number' && preferred >= 0 && preferred < MAX_PROFILE_PHOTOS) {
    return preferred;
  }
  const used = new Set<number>();
  for (const url of existingUrls) {
    const m = /\/slot-([0-5])\.(webp|jpg|jpeg)(\?|$)/i.exec(url);
    if (m) used.add(Number(m[1]));
  }
  for (let i = 0; i < MAX_PROFILE_PHOTOS; i += 1) {
    if (!used.has(i)) return i;
  }
  return Math.min(MAX_PROFILE_PHOTOS - 1, existingUrls.length);
}

/** Compress and immediately upload one photo to `profile-photos/{userId}/slot-{slotIndex}.{ext}`. */
export async function uploadProfilePhotoSlot(
  userId: string,
  slotIndex: number,
  file: File | Blob
): Promise<string> {
  const safeSlot = Math.max(0, Math.min(MAX_PROFILE_PHOTOS - 1, Math.floor(slotIndex)));
  const { blob, ext, mime } = await compressImageFile(file, { maxDim: 1280, quality: 0.82 });
  const objectPath = `${userId}/slot-${safeSlot}.${ext}`;

  const { error: uploadError } = await supabase.storage
    .from(PROFILE_PHOTOS_BUCKET)
    .upload(objectPath, blob, {
      upsert: true,
      contentType: mime,
      cacheControl: '3600',
    });

  if (uploadError) {
    throw new Error(
      String(uploadError.message || '').replace(/supabase/gi, 'storage') ||
        'Could not upload photo. Please ensure photo storage is configured.'
    );
  }

  const { data } = supabase.storage.from(PROFILE_PHOTOS_BUCKET).getPublicUrl(objectPath);
  const publicUrl = data?.publicUrl;
  if (!publicUrl) throw new Error('Could not resolve uploaded photo URL.');

  // Append version param so browsers refresh immediately when a slot is replaced
  return `${publicUrl}?v=${Date.now()}`;
}

/** Persist the ordered array of URLs to `profile_photos` + `avatar_url`, then mirror legacy columns best-effort. */
export async function persistProfilePhotos(userId: string, orderedUrls: string[]): Promise<string[]> {
  const clean = cleanHttpUrls(orderedUrls);
  const corePayload = {
    id: userId,
    profile_photos: clean,
    avatar_url: clean[0] || null,
  };

  let { error } = await supabase
    .from('profiles')
    .upsert(corePayload, { onConflict: 'id' });
  if (error) {
    const retry = await supabase
      .from('profiles')
      .update({ profile_photos: clean, avatar_url: clean[0] || null })
      .eq('id', userId);
    error = retry.error;
  }
  if (error) {
    throw new Error(
      String(error.message || '').replace(/supabase/gi, 'database') ||
        'Could not save photos to your profile.'
    );
  }

  // Mirror legacy columns individually so missing or TEXT[]-typed legacy columns never block uploads
  for (const col of ['publicImages', 'profile_images'] as const) {
    try {
      await supabase.from('profiles').update({ [col]: clean }).eq('id', userId);
    } catch {
      /* ignore legacy column mismatch */
    }
  }
  return clean;
}

/** Delete a photo from the ordered array, persist immediately, and best-effort remove storage object. */
export async function deleteProfilePhotoSlot(
  userId: string,
  indexToRemove: number,
  currentUrls: string[]
): Promise<string[]> {
  const removedUrl = currentUrls[indexToRemove];
  const next = currentUrls.filter((_, idx) => idx !== indexToRemove);
  const saved = await persistProfilePhotos(userId, next);

  if (removedUrl) {
    const path = storagePathFromUrl(removedUrl);
    if (path && path.startsWith(`${userId}/`)) {
      // Best-effort cleanup of the removed slot (and alt extension if replaced earlier)
      const altPath = path.endsWith('.webp')
        ? path.replace(/\.webp$/, '.jpg')
        : path.replace(/\.jpe?g$/, '.webp');
      try {
        await supabase.storage.from(PROFILE_PHOTOS_BUCKET).remove([path, altPath]);
      } catch {
        /* ignore cleanup failures */
      }
    }
  }
  return saved;
}
