import { NextResponse } from 'next/server';
import { z } from 'zod';
import { loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';

const USERNAME_REGEX = /^[a-z0-9_.]{3,24}$/;

const UpdateProfileSchema = z.object({
  username: z.string().max(40).optional(),
  full_name: z.string().max(80).optional(),
  bio: z.string().max(600).optional(),
  gender: z.enum(['female', 'male', 'other', '']).optional(),
  intent: z.string().max(120).optional(),
  vibe: z.string().max(120).optional(),
  zodiac_sign: z.string().max(60).optional(),
  education_level: z.string().max(120).optional(),
  job_title: z.string().max(120).optional(),
  hobbies: z.string().max(240).optional(),
  communication_style: z.string().max(120).optional(),
  prompt_1_q: z.string().max(180).optional(),
  prompt_1_a: z.string().max(400).optional(),
  prompt_2_q: z.string().max(180).optional(),
  prompt_2_a: z.string().max(400).optional(),
  prompt_3_q: z.string().max(180).optional(),
  prompt_3_a: z.string().max(400).optional(),
  profile_photos: z.array(z.string().max(1000)).max(6).optional(),
  avatar_url: z.string().max(1000).nullable().optional(),
  preferred_gender: z.enum(['female', 'male', 'all']).optional(),
  preferred_age_min: z.number().int().min(13).max(65).optional(),
  preferred_age_max: z.number().int().min(13).max(65).optional(),
  preferred_region_scope: z
    .enum(['country_only', 'country_first', 'region', 'worldwide'])
    .optional(),
});

async function handleUpdate(request: Request) {
  try {
    const { admin, user, profile } = await loadMember(request, {
      requirePillar1: false,
      requireOnboarded: false,
    });

    const rawBody = await request.json().catch(() => null);
    if (!rawBody || typeof rawBody !== 'object') {
      return NextResponse.json(
        { success: false, error: 'Invalid profile payload.' },
        { status: 400 }
      );
    }

    const parsed = UpdateProfileSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || 'Invalid profile fields.',
        },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const updates: Record<string, any> = {
      updated_at: new Date().toISOString(),
    };

    // Normalize, validate & uniqueness-check @username
    let normalizedUsername: string | undefined;
    if (input.username !== undefined) {
      const cleaned = input.username.replace(/^@+/, '').trim().toLowerCase();
      if (!USERNAME_REGEX.test(cleaned)) {
        return NextResponse.json(
          {
            success: false,
            code: 'INVALID_USERNAME',
            error:
              'Username must be 3–24 characters using only lowercase letters, numbers, underscores (_), or periods (.).',
          },
          { status: 400 }
        );
      }

      // Check case-insensitive uniqueness excluding the user's own id
      const { data: conflictRows, error: conflictErr } = await admin
        .from('profiles')
        .select('id, username')
        .ilike('username', cleaned)
        .neq('id', user.id)
        .limit(5);

      if (!conflictErr && Array.isArray(conflictRows)) {
        const exactMatch = conflictRows.find(
          (r: any) => String(r?.username || '').trim().toLowerCase() === cleaned
        );
        if (exactMatch) {
          return NextResponse.json(
            {
              success: false,
              code: 'USERNAME_TAKEN',
              error: 'That username is already taken',
            },
            { status: 409 }
          );
        }
      }

      normalizedUsername = cleaned;
      updates.username = cleaned;
    }

    if (input.full_name !== undefined) {
      const trimmedName = input.full_name.trim();
      if (trimmedName.length > 0) {
        updates.full_name = trimmedName;
      }
    }

    const textFields = [
      'bio',
      'intent',
      'vibe',
      'zodiac_sign',
      'education_level',
      'job_title',
      'hobbies',
      'communication_style',
      'prompt_1_q',
      'prompt_1_a',
      'prompt_2_q',
      'prompt_2_a',
      'prompt_3_q',
      'prompt_3_a',
    ] as const;

    for (const key of textFields) {
      if (input[key] !== undefined) {
        updates[key] = input[key];
      }
    }

    // Silent Edge AI Safety Guardian (13-17 & 18+ protection)
    const textToScreen = [input.bio, input.prompt_1_a, input.prompt_2_a, input.prompt_3_a]
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      .join('\n');
    if (textToScreen.length > 0) {
      const { screenUserContentSafety } = await import('@/lib/server/safetyGuardian');
      const { getViewerAgeTier } = await import('@/lib/pillar1/safeSpace');
      const safety = await screenUserContentSafety({
        admin,
        userId: user.id,
        contentType: 'bio',
        text: textToScreen,
        ageTier: getViewerAgeTier(profile),
      });
      if (!safety.allowed) {
        return NextResponse.json(
          {
            success: false,
            code: 'SAFETY_BLOCKED',
            error:
              safety.reason ||
              'Your bio contains content not permitted under HorPal Community Safety Guidelines.',
          },
          { status: 422 }
        );
      }
    }

    if (input.gender && ['female', 'male', 'other'].includes(input.gender)) {
      updates.gender = input.gender;
    }

    if (input.preferred_gender) updates.preferred_gender = input.preferred_gender;
    if (input.preferred_region_scope) updates.preferred_region_scope = input.preferred_region_scope;
    if (typeof input.preferred_age_min === 'number') {
      updates.preferred_age_min = input.preferred_age_min;
    }
    if (typeof input.preferred_age_max === 'number') {
      updates.preferred_age_max = input.preferred_age_max;
    }

    if (Array.isArray(input.profile_photos)) {
      const cleanPhotos = input.profile_photos.map((u) => u.trim()).filter(Boolean).slice(0, 6);
      updates.profile_photos = cleanPhotos;
      updates.avatar_url = cleanPhotos[0] || null;
    } else if (input.avatar_url !== undefined) {
      updates.avatar_url = input.avatar_url;
    }

    const { data: updatedProfile, error: updateErr } = await admin
      .from('profiles')
      .update(updates)
      .eq('id', user.id)
      .select('*')
      .single();

    if (updateErr) {
      if (
        updateErr.code === '23505' ||
        /idx_profiles_username_unique_lower|username/i.test(String(updateErr.message || ''))
      ) {
        return NextResponse.json(
          {
            success: false,
            code: 'USERNAME_TAKEN',
            error: 'That username is already taken',
          },
          { status: 409 }
        );
      }
      return NextResponse.json(
        { success: false, error: updateErr.message || 'Could not update profile.' },
        { status: 500 }
      );
    }

    // Best-effort sync of legacy mirror columns
    const mirrorUpdates: Record<string, any> = {};
    if (input.zodiac_sign !== undefined) mirrorUpdates.zodiac = input.zodiac_sign;
    if (input.education_level !== undefined) mirrorUpdates.education = input.education_level;
    if (input.job_title !== undefined) mirrorUpdates.job = input.job_title;
    if (Array.isArray(updates.profile_photos)) {
      mirrorUpdates.publicImages = updates.profile_photos;
      mirrorUpdates.profile_images = updates.profile_photos;
    }
    if (Object.keys(mirrorUpdates).length > 0) {
      for (const [k, v] of Object.entries(mirrorUpdates)) {
        try {
          await admin.from('profiles').update({ [k]: v }).eq('id', user.id);
        } catch {
          /* ignore optional legacy column */
        }
      }
    }

    // Best-effort sync auth user_metadata so username/full_name match across auth & profiles
    if (normalizedUsername || updates.full_name) {
      try {
        const existingMeta = (user as any)?.user_metadata || {};
        await admin.auth.admin.updateUserById(user.id, {
          user_metadata: {
            ...existingMeta,
            ...(normalizedUsername ? { username: normalizedUsername } : {}),
            ...(updates.full_name ? { full_name: updates.full_name } : {}),
          },
        });
      } catch {
        /* non-blocking */
      }
    }

    return NextResponse.json({
      success: true,
      profile: updatedProfile || { ...profile, ...updates },
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}

export async function PATCH(request: Request) {
  return handleUpdate(request);
}

export async function POST(request: Request) {
  return handleUpdate(request);
}
