import { after, NextResponse } from 'next/server';
import { computeProfileCompleteness } from '@/lib/pillar1/weekUtils';
import { loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';
import { uploadMediaObject } from '@/lib/media-storage';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const MAX_AUDIO_BYTES = 5 * 1024 * 1024; // 5 MB headroom for 15s high-bitrate mobile audio

function resolveAudioFormat(rawType: string, filename?: string): { contentType: string; ext: string } {
  const base = String(rawType || '').toLowerCase().split(';')[0].trim();
  const nameLower = String(filename || '').toLowerCase();

  if (base === 'audio/mp4' || base === 'video/mp4' || base === 'audio/m4a' || base === 'audio/x-m4a' || nameLower.endsWith('.m4a') || nameLower.endsWith('.mp4')) {
    return { contentType: 'audio/mp4', ext: 'm4a' };
  }
  if (base === 'audio/aac' || base === 'audio/x-aac' || nameLower.endsWith('.aac')) {
    return { contentType: 'audio/aac', ext: 'aac' };
  }
  if (base === 'audio/ogg' || nameLower.endsWith('.ogg')) {
    return { contentType: 'audio/ogg', ext: 'ogg' };
  }
  if (base === 'audio/mpeg' || base === 'audio/mp3' || nameLower.endsWith('.mp3')) {
    return { contentType: 'audio/mpeg', ext: 'mp3' };
  }
  if (base === 'audio/wav' || base === 'audio/wave' || base === 'audio/x-wav' || nameLower.endsWith('.wav')) {
    return { contentType: 'audio/wav', ext: 'wav' };
  }
  if (base === 'audio/3gpp' || base === 'video/3gpp' || nameLower.endsWith('.3gp')) {
    return { contentType: 'audio/3gpp', ext: '3gp' };
  }
  return { contentType: 'audio/webm', ext: 'webm' };
}

export async function POST(request: Request) {
  try {
    const { admin, user, profile } = await loadMember(request, {
      requirePillar1: true,
      requireOnboarded: false,
    });

    let formData: FormData;
    try {
      formData = await request.formData();
    } catch (parseErr: any) {
      console.error('[voice-bio] multipart formData parse error:', parseErr?.message || parseErr);
      return NextResponse.json(
        {
          success: false,
          code: 'INVALID_FORM_DATA',
          error: 'Could not read recorded audio upload. Please re-record and try again.',
        },
        { status: 400 }
      );
    }

    const file = formData.get('audio') as File | null;
    if (!file || typeof file.arrayBuffer !== 'function') {
      return NextResponse.json(
        { success: false, code: 'MISSING_AUDIO', error: 'Please record a short voice clip first.' },
        { status: 400 }
      );
    }

    if (file.size === 0) {
      return NextResponse.json(
        { success: false, code: 'EMPTY_AUDIO', error: 'Recorded audio was empty. Please speak clearly and try again.' },
        { status: 400 }
      );
    }

    if (file.size > MAX_AUDIO_BYTES) {
      return NextResponse.json(
        { success: false, code: 'AUDIO_TOO_LARGE', error: 'Voice bio must be under 15 seconds (max 5 MB).' },
        { status: 400 }
      );
    }

    const { contentType, ext } = resolveAudioFormat(file.type, file.name);
    const buffer = Buffer.from(await file.arrayBuffer());
    const version = Date.now();
    const storagePath = `${user.id}/voice-bio.${ext}`;

    // 1. Primary upload to profile-photos (or R2 if configured), with clean fallback to avatars bucket
    let publicUrl: string | null = null;
    const uploaded = await uploadMediaObject(admin, {
      bucket: 'profile-photos',
      path: storagePath,
      body: buffer,
      contentType,
      cacheControl: 'public, max-age=31536000',
    });

    if (uploaded.ok && uploaded.publicUrl) {
      publicUrl = `${uploaded.publicUrl}?v=${version}`;
    } else {
      console.error('[voice-bio] profile-photos upload failed:', {
        userId: user.id,
        contentType,
        bytes: buffer.length,
        error: uploaded.error,
      });

      const { error: fallbackErr } = await admin.storage
        .from('avatars')
        .upload(storagePath, buffer, {
          contentType,
          upsert: true,
          cacheControl: '31536000',
        });

      if (!fallbackErr) {
        const { data: pub } = admin.storage.from('avatars').getPublicUrl(storagePath);
        publicUrl = pub?.publicUrl ? `${pub.publicUrl}?v=${version}` : null;
      } else {
        console.error('[voice-bio] avatars fallback upload failed:', {
          userId: user.id,
          contentType,
          error: fallbackErr.message,
        });
        return NextResponse.json(
          {
            success: false,
            code: 'STORAGE_UPLOAD_FAILED',
            error: `Voice upload failed (${fallbackErr.message || uploaded.error || 'storage error'}).`,
          },
          { status: 500 }
        );
      }
    }

    if (!publicUrl) {
      return NextResponse.json(
        { success: false, code: 'PUBLIC_URL_MISSING', error: 'Could not generate public voice bio URL.' },
        { status: 500 }
      );
    }

    const { data: updatedProfile, error: dbErr } = await admin
      .from('profiles')
      .update({
        voice_bio_url: publicUrl,
        voice_bio_transcript: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', user.id)
      .select('id, avatar_url, profile_images, photos, bio, date_of_birth, age, country_code, country_name, location, interests, hubs, voice_bio_url, spotlight_until, spotlight_reward_claimed')
      .maybeSingle();

    if (dbErr) {
      console.error('[voice-bio] profiles update error:', {
        userId: user.id,
        code: dbErr.code,
        message: dbErr.message,
      });
      return NextResponse.json(
        {
          success: false,
          code: dbErr.code || 'PROFILE_UPDATE_FAILED',
          error: `Could not save voice bio to profile (${dbErr.message}).`,
        },
        { status: 500 }
      );
    }

    const merged = updatedProfile || { ...profile, voice_bio_url: publicUrl };
    const completeness = computeProfileCompleteness(merged);
    let spotlightUnlockedNow = false;

    if (completeness.isComplete && !completeness.spotlightRewardClaimed) {
      const until = new Date(Date.now() + 30 * 60 * 1000).toISOString();
      const { error: spErr } = await admin
        .from('profiles')
        .update({ spotlight_until: until, spotlight_reward_claimed: true })
        .eq('id', user.id);
      if (!spErr) {
        spotlightUnlockedNow = true;
      }
    }

    return NextResponse.json({
      success: true,
      voice_bio_url: publicUrl,
      contentType,
      ext,
      completeness,
      spotlightUnlockedNow,
    });
  } catch (err: any) {
    console.error('[voice-bio] unexpected POST error:', err?.code || err?.message || err);
    return safeSpaceErrorResponse(err);
  }
}

export async function DELETE(request: Request) {
  try {
    const { admin, user, profile } = await loadMember(request, {
      requirePillar1: true,
      requireOnboarded: false,
    });

    const existingUrl =
      typeof profile?.voice_bio_url === 'string' ? profile.voice_bio_url.trim() : '';

    const exactDeletePromise = (async () => {
      if (!existingUrl) return;
      try {
        const parsedUrl = new URL(existingUrl);
        const match = /\/storage\/v1\/object\/public\/([^/]+)\/(.+)$/.exec(parsedUrl.pathname);
        if (match) {
          const bucket = decodeURIComponent(match[1]);
          const objectPath = decodeURIComponent(match[2]);
          if (bucket && objectPath) {
            await admin.storage.from(bucket).remove([objectPath]);
          }
        }
      } catch {}
    })();

    const dbUpdatePromise = admin
      .from('profiles')
      .update({
        voice_bio_url: null,
        voice_bio_transcript: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', user.id);

    const [, dbRes] = await Promise.all([exactDeletePromise, dbUpdatePromise]);
    const dbErr = dbRes?.error;

    if (dbErr) {
      console.error('[voice-bio] DELETE profile update error:', dbErr);
      return NextResponse.json(
        { success: false, code: dbErr.code, error: dbErr.message || 'Could not clear voice bio.' },
        { status: 500 }
      );
    }

    // Sweep any legacy extensions asynchronously after responding for sub-200ms delete latency
    after(async () => {
      try {
        const exts = ['webm', 'm4a', 'aac', 'ogg', 'mp3', 'wav', '3gp'];
        const allPaths = [
          ...exts.map((ext) => `${user.id}/voice-bio.${ext}`),
          ...exts.map((ext) => `voice-bios/${user.id}.${ext}`),
        ];
        await Promise.allSettled([
          admin.storage.from('profile-photos').remove(allPaths),
          admin.storage.from('avatars').remove(allPaths),
        ]);
      } catch {}
    });

    return NextResponse.json({ success: true, voice_bio_url: null });
  } catch (err: any) {
    console.error('[voice-bio] unexpected DELETE error:', err?.code || err?.message || err);
    return safeSpaceErrorResponse(err);
  }
}
