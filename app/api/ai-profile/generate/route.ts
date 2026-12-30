import { NextResponse } from 'next/server';
import { z } from 'zod';
import { cfGenerateImage } from '@/lib/cloudflare-ai';
import {
  getEffectiveCoins,
  isServerProOrPremium,
  logAiSupportUsage,
  refundCoinsAtomicServer,
  resolveServerPlanTier,
  spendCoinsAtomicServer,
} from '@/lib/server/planTier';
import { loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';
import { extractProfilePhotos } from '@/utils/profilePhotos';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const AI_PROFILE_FREE_PLAN_COST = 30;

export const AI_PROFILE_STYLE_PRESETS: Record<
  string,
  { label: string; adultPrompt: string; teenPrompt: string }
> = {
  luxury_studio: {
    label: 'Luxury Studio',
    adultPrompt:
      'ultra-crisp luxury studio portrait photography, rich warm rim lighting, sleek dark charcoal studio backdrop, tailored high-fashion look, subtle golden bokeh, editorial skin texture, 85mm f/1.4 lens',
    teenPrompt:
      'clean bright studio portrait photography, warm soft key light, minimalist neutral studio backdrop, crisp stylish everyday hoodie or jacket, natural joyful expression, 85mm lens',
  },
  editorial_glow: {
    label: 'Editorial Glow',
    adultPrompt:
      'magazine cover editorial portrait, golden hour sunlit glow, soft cinematic depth of field, warm natural highlights, high-contrast refined color grading, crisp eyes, 85mm portrait lens',
    teenPrompt:
      'bright editorial portrait in natural golden hour sunlight, clean outdoors background, fresh modern youth style, crisp focus on face, natural authentic lighting',
  },
  executive_boss: {
    label: 'Executive Boss',
    adultPrompt:
      'confident executive luxury portrait, sharp tailored blazer, panoramic glass penthouse skyline softly blurred behind, dramatic crisp key light, refined power aesthetic, photorealistic 8K portrait',
    teenPrompt:
      'smart clean academic portrait, crisp structured jacket, modern bright library or campus architecture softly blurred, confident friendly smile, natural studio lighting',
  },
  streetwear_hd: {
    label: 'Streetwear HD',
    adultPrompt:
      'hyper-realistic urban streetwear portrait, designer layered jacket, sleek downtown neon-lit evening street bokeh, crisp sharp facial focus, high-fashion photography, 50mm f/1.4',
    teenPrompt:
      'clean modern streetwear portrait, stylish varsity jacket and sneakers vibe, bright sunlit city mural background softly blurred, crisp portrait-centered photography',
  },
  soft_glam: {
    label: 'Soft Glam',
    adultPrompt:
      'luminous soft glam beauty portrait, silky softbox studio glow, radiant natural skin finish, champagne silk aesthetic backdrop, refined jewelry accents, hyper-realistic portrait photography',
    teenPrompt:
      'fresh soft natural daylight portrait, pastel dreamy soft-focus background, clean wholesome glow, crisp natural smile, portrait-centered photography',
  },
};

const GenerateSchema = z.object({
  preset: z
    .enum(['luxury_studio', 'editorial_glow', 'executive_boss', 'streetwear_hd', 'soft_glam'])
    .default('luxury_studio'),
  gender: z.string().max(40).optional(),
  vibe: z.string().max(120).optional(),
  outfit: z.string().max(120).optional(),
  lighting: z.string().max(120).optional(),
  customPrompt: z.string().max(260).optional(),
});

function sanitizePromptChunk(val: string | undefined, maxLen = 120): string {
  if (!val) return '';
  return val
    .replace(/[\r\n]+/g, ' ')
    .replace(/\b(nude|naked|nsfw|lingerie|bikini|sexy|explicit|gun|weapon|blood|gore)\b/gi, '')
    .trim()
    .slice(0, maxLen);
}

export async function POST(request: Request) {
  try {
    const { admin, user, profile, tier } = await loadMember(request, {
      requirePillar1: true,
      requireOnboarded: false,
    });

    const parsed = GenerateSchema.parse(await request.json().catch(() => ({})));
    const planTier = resolveServerPlanTier(profile);
    const isFreeForUser = isServerProOrPremium(profile);
    const currentCoins = getEffectiveCoins(profile);

    // 1. Enforce pricing server-side BEFORE invoking Cloudflare Workers AI
    let coinsCharged = 0;
    let newBalance = currentCoins;

    if (!isFreeForUser) {
      const spend = await spendCoinsAtomicServer(
        admin,
        user.id,
        AI_PROFILE_FREE_PLAN_COST,
        'AI_PROFILE_GENERATE'
      );
      if (!spend.success) {
        return NextResponse.json(
          {
            success: false,
            code: 'INSUFFICIENT_COINS',
            error: `You need ${AI_PROFILE_FREE_PLAN_COST} Coins to generate an AI Profile — or Go Pro for unlimited FREE AI Profiles!`,
            requiredCoins: AI_PROFILE_FREE_PLAN_COST,
            balance: spend.newBalance,
            planTier,
          },
          { status: 402 }
        );
      }
      coinsCharged = AI_PROFILE_FREE_PLAN_COST;
      newBalance = spend.newBalance;
    }

    // 2. Build hyper-realistic, portrait-centered prompt with strict Safe Space (13-17) guard
    const isTeen = tier === 'teen';
    const presetSpec =
      AI_PROFILE_STYLE_PRESETS[parsed.preset] || AI_PROFILE_STYLE_PRESETS.luxury_studio;

    const resolvedGender =
      sanitizePromptChunk(parsed.gender, 30) ||
      (profile.gender === 'female'
        ? isTeen
          ? 'teenage girl'
          : 'woman'
        : profile.gender === 'male'
        ? isTeen
          ? 'teenage boy'
          : 'man'
        : isTeen
        ? 'young person'
        : 'person');

    const vibeText = sanitizePromptChunk(parsed.vibe, 100);
    const outfitText = sanitizePromptChunk(parsed.outfit, 100);
    const lightingText = sanitizePromptChunk(parsed.lighting, 100);
    const customText = sanitizePromptChunk(parsed.customPrompt, 200);

    const promptParts = [
      `Photorealistic head-and-shoulders centered avatar portrait of a stylish ${resolvedGender}`,
      isTeen ? 'wholesome age-appropriate youth style, safe for teens' : 'confident charismatic expression',
      isTeen ? presetSpec.teenPrompt : presetSpec.adultPrompt,
      vibeText ? `vibe: ${vibeText}` : '',
      outfitText ? `wearing ${outfitText}` : '',
      lightingText ? `lighting: ${lightingText}` : '',
      customText ? `details: ${customText}` : '',
      'perfect facial symmetry, sharp focus on eyes, natural skin pores, centered head framing ideal for circular profile avatar, no text, no watermarks, no borders, ultra-sharp HD',
    ].filter(Boolean);

    const finalPrompt = promptParts.join(', ');

    // 3. Generate image via Cloudflare Workers AI (FLUX.1 schnell -> SDXL automatic fallback)
    const genRes = await cfGenerateImage({
      prompt: finalPrompt,
      steps: 4,
      width: 1024,
      outputFormat: 'webp',
      timeoutMs: 45000,
      adminClient: admin,
    });

    if (!genRes.ok || !genRes.buffer) {
      // Automatically refund Free user's 30 coins on AI generation failure so coins are never lost
      if (coinsCharged > 0) {
        const refund = await refundCoinsAtomicServer(
          admin,
          user.id,
          coinsCharged,
          'AI_PROFILE_GENERATE_REFUND'
        );
        newBalance = refund.newBalance;
      }
      return NextResponse.json(
        {
          success: false,
          error:
            genRes.quotaExceeded
              ? 'AI Profile studio is temporarily busy. Your coins were refunded — please retry shortly.'
              : genRes.error || 'Could not generate AI Profile right now. Please try again.',
          refunded: coinsCharged > 0,
          balance: newBalance,
        },
        { status: genRes.rateLimited ? 429 : 502 }
      );
    }

    // 4. Upload HD portrait directly to Supabase Storage `avatars` bucket
    const ext = genRes.extension || 'webp';
    const contentType = genRes.contentType || 'image/webp';
    const storagePath = `ai-profiles/${user.id}/avatar-${Date.now()}.${ext}`;

    const { error: uploadErr } = await admin.storage
      .from('avatars')
      .upload(storagePath, genRes.buffer, {
        contentType,
        upsert: true,
        cacheControl: '31536000',
      });

    if (uploadErr) {
      if (coinsCharged > 0) {
        const refund = await refundCoinsAtomicServer(
          admin,
          user.id,
          coinsCharged,
          'AI_PROFILE_UPLOAD_REFUND'
        );
        newBalance = refund.newBalance;
      }
      console.error('[ai-profile/generate] avatars upload error:', uploadErr);
      return NextResponse.json(
        {
          success: false,
          error: `Could not save generated avatar: ${uploadErr.message}`,
          refunded: coinsCharged > 0,
          balance: newBalance,
        },
        { status: 500 }
      );
    }

    const { data: pubData } = admin.storage.from('avatars').getPublicUrl(storagePath);
    const avatarUrl = `${pubData.publicUrl}?v=${Date.now()}`;

    // 5. Auto-apply to `profiles.avatar_url`, gallery mirrors, and `has_created_ai_profile = true`
    const existingPhotos = extractProfilePhotos(profile);
    const nextPhotos = [avatarUrl, ...existingPhotos.filter((u) => u !== avatarUrl)].slice(0, 6);
    const existingPublic = Array.isArray(profile.publicImages) ? profile.publicImages : [];
    const existingProfileImages = Array.isArray(profile.profile_images) ? profile.profile_images : [];

    const { data: updatedProfile, error: dbErr } = await admin
      .from('profiles')
      .update({
        avatar_url: avatarUrl,
        profile_photos: nextPhotos,
        publicImages: Array.from(new Set([avatarUrl, ...existingPublic])).slice(0, 6),
        profile_images: Array.from(new Set([avatarUrl, ...existingProfileImages])).slice(0, 6),
        has_created_ai_profile: true,
        updated_at: new Date().toISOString(),
      })
      .eq('id', user.id)
      .select('*')
      .maybeSingle();

    if (dbErr) {
      console.error('[ai-profile/generate] profile update error:', dbErr);
      // Fallback minimal update if any legacy mirror column differed
      await admin
        .from('profiles')
        .update({
          avatar_url: avatarUrl,
          has_created_ai_profile: true,
          updated_at: new Date().toISOString(),
        })
        .eq('id', user.id);
    }

    void logAiSupportUsage(admin, {
      userId: user.id,
      botType: 'ai_profile_avatar',
      coinsCharged,
      providerUsed: genRes.modelUsed || 'horpal_visual_ai',
    });

    return NextResponse.json({
      success: true,
      avatarUrl,
      preset: parsed.preset,
      presetLabel: presetSpec.label,
      modelUsed: genRes.modelUsed || '@cf/black-forest-labs/flux-1-schnell',
      coinsCharged,
      newBalance,
      planTier,
      has_created_ai_profile: true,
      profile: updatedProfile || {
        ...profile,
        avatar_url: avatarUrl,
        profile_photos: nextPhotos,
        has_created_ai_profile: true,
      },
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
