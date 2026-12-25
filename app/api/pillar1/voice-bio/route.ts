import { NextResponse } from 'next/server';
import { computeProfileCompleteness } from '@/lib/pillar1/weekUtils';
import { loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';

const MAX_AUDIO_BYTES = 2.5 * 1024 * 1024; // 2.5 MB (~15s high quality audio)

export async function POST(request: Request) {
  try {
    const { admin, user, profile } = await loadMember(request, {
      requirePillar1: true,
      requireOnboarded: false,
    });

    const formData = await request.formData();
    const file = formData.get('audio') as File | null;
    if (!file || typeof file.arrayBuffer !== 'function') {
      return NextResponse.json(
        { success: false, error: 'Please record a short voice clip first.' },
        { status: 400 }
      );
    }

    if (file.size === 0 || file.size > MAX_AUDIO_BYTES) {
      return NextResponse.json(
        { success: false, error: 'Voice bio must be under 15 seconds (max 2.5 MB).' },
        { status: 400 }
      );
    }

    const rawMime = String(file.type || 'audio/webm').toLowerCase().split(';')[0].trim();
    const ext = rawMime.includes('mp4') || rawMime.includes('m4a')
      ? 'm4a'
      : rawMime.includes('ogg')
      ? 'ogg'
      : rawMime.includes('mpeg') || rawMime.includes('mp3')
      ? 'mp3'
      : 'webm';
    const contentType = rawMime.startsWith('audio/') ? rawMime : 'audio/webm';

    const buffer = Buffer.from(await file.arrayBuffer());
    const storagePath = `voice-bios/${user.id}.${ext}`;

    // Try profile-photos bucket first (as specified), then fallback to service-assets/public-assets if bucket MIME rejects audio
    let publicUrl: string | null = null;
    const { error: upErr } = await admin.storage
      .from('profile-photos')
      .upload(storagePath, buffer, {
        contentType,
        upsert: true,
        cacheControl: '3600',
      });

    if (!upErr) {
      const { data: pub } = admin.storage.from('profile-photos').getPublicUrl(storagePath);
      publicUrl = pub?.publicUrl ? `${pub.publicUrl}?v=${Date.now()}` : null;
    } else {
      // Fallback: update bucket mime types via service-role or store in audio-capable bucket
      console.warn('[voice-bio] profile-photos upload warning:', upErr.message);
      const { error: fallbackErr } = await admin.storage
        .from('service-assets')
        .upload(`${user.id}/voice-bio.${ext}`, buffer, {
          contentType,
          upsert: true,
          cacheControl: '3600',
        });
      if (!fallbackErr) {
        const { data: pub } = admin.storage
          .from('service-assets')
          .getPublicUrl(`${user.id}/voice-bio.${ext}`);
        publicUrl = pub?.publicUrl ? `${pub.publicUrl}?v=${Date.now()}` : null;
      } else {
        return NextResponse.json(
          {
            success: false,
            error: `Voice upload failed: ${upErr.message}. Ensure the latest SQL migration updated bucket MIME types.`,
          },
          { status: 500 }
        );
      }
    }

    if (!publicUrl) {
      return NextResponse.json(
        { success: false, error: 'Could not generate audio URL.' },
        { status: 500 }
      );
    }

    const { data: updatedProfile, error: dbErr } = await admin
      .from('profiles')
      .update({ voice_bio_url: publicUrl })
      .eq('id', user.id)
      .select('*')
      .maybeSingle();

    if (dbErr) {
      return NextResponse.json(
        {
          success: false,
          error: 'Voice bio column is pending migration. Run the latest SQL migration and retry.',
        },
        { status: 503 }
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
      completeness,
      spotlightUnlockedNow,
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}

export async function DELETE(request: Request) {
  try {
    const { admin, user, profile } = await loadMember(request, {
      requirePillar1: true,
      requireOnboarded: false,
    });

    const existingUrl = typeof profile?.voice_bio_url === 'string' ? profile.voice_bio_url.trim() : '';

    // 1. Delete exact object from Supabase Storage if URL points to a Supabase storage bucket
    if (existingUrl) {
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
      } catch {
        /* fall through to deterministic path cleanup */
      }
    }

    // 2. Also remove any deterministic voice-bio extensions in profile-photos bucket
    const candidatePaths = ['webm', 'm4a', 'ogg', 'mp3'].map(
      (ext) => `voice-bios/${user.id}.${ext}`
    );
    try {
      await admin.storage.from('profile-photos').remove(candidatePaths);
    } catch {
      /* ignore if already deleted */
    }

    // 3. Clear voice_bio_url on public.profiles
    const { error: dbErr } = await admin
      .from('profiles')
      .update({ voice_bio_url: null, updated_at: new Date().toISOString() })
      .eq('id', user.id);

    if (dbErr) {
      return NextResponse.json(
        { success: false, error: dbErr.message || 'Could not clear voice bio.' },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, voice_bio_url: null });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
