import { NextResponse } from 'next/server';
import { z } from 'zod';
import { loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';
import { isServerPremium, logAiSupportUsage } from '@/lib/server/planTier';
import { cfTextToSpeech } from '@/lib/cloudflare-ai';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const TtsSchema = z.object({
  text: z.string().min(1).max(700),
  vibeMode: z.string().max(40).optional(),
});

const VIBE_SPEAKER_MAP: Record<string, 'asteria' | 'orion' | 'luna' | 'helios' | 'athena'> = {
  bestie: 'asteria',
  hype_coach: 'orion',
  late_night: 'luna',
  mentor: 'helios',
  study_buddy: 'athena',
};

export async function POST(request: Request) {
  try {
    const { admin, user, profile } = await loadMember(request, {
      requirePillar1: false,
      requireOnboarded: false,
    });

    if (!isServerPremium(profile)) {
      return NextResponse.json(
        {
          success: false,
          code: 'PREMIUM_REQUIRED',
          error: 'AI Friend voice replies are exclusive to Premium VIP members.',
        },
        { status: 403 }
      );
    }

    const body = TtsSchema.parse(await request.json().catch(() => ({})));
    const speaker = VIBE_SPEAKER_MAP[String(body.vibeMode || 'bestie')] || 'asteria';

    const ttsRes = await cfTextToSpeech({
      text: body.text,
      speaker,
      adminClient: admin,
    });

    if (!ttsRes.ok || !ttsRes.buffer) {
      return NextResponse.json(
        {
          success: false,
          error: 'Voice playback is temporarily unavailable. Please try again in a moment.',
        },
        { status: 503 }
      );
    }

    void logAiSupportUsage(admin, {
      userId: user.id,
      botType: 'ai_friend_tts',
      coinsCharged: 0,
      providerUsed: 'cloudflare_tts',
      tokensEst: Math.ceil(body.text.length / 4),
    });

    const audioBase64 = ttsRes.buffer.toString('base64');
    const mime = ttsRes.contentType || 'audio/mpeg';

    return NextResponse.json({
      success: true,
      audioDataUrl: `data:${mime};base64,${audioBase64}`,
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
