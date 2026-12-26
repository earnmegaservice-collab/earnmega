import { NextResponse } from 'next/server';
import { z } from 'zod';
import { loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';
import { isServerProOrPremium, logAiSupportUsage } from '@/lib/server/planTier';
import {
  cfChatCompletion,
  isCloudflareAiConfigured,
  sanitizeWhiteLabelText,
} from '@/lib/cloudflare-ai';
import { callGroqChat } from '@/lib/ai/persona/groq';

export const dynamic = 'force-dynamic';
export const maxDuration = 25;

const WingmanSchema = z.object({
  recentMessages: z
    .array(
      z.object({
        sender: z.enum(['me', 'them']),
        text: z.string().max(600),
      })
    )
    .max(8),
  otherName: z.string().max(80).optional(),
});

export async function POST(request: Request) {
  try {
    const { admin, user, profile, tier: ageTier } = await loadMember(request, {
      requirePillar1: false,
      requireOnboarded: false,
    });

    if (!isServerProOrPremium(profile)) {
      return NextResponse.json(
        {
          success: false,
          code: 'PRO_REQUIRED',
          error: 'AI Wingman Smart Replies are exclusive to Pro & Premium members.',
        },
        { status: 403 }
      );
    }

    const body = WingmanSchema.parse(await request.json().catch(() => ({ recentMessages: [] })));
    const last4 = body.recentMessages.slice(-4);
    const convoText =
      last4.length > 0
        ? last4
            .map((m) => `${m.sender === 'me' ? 'Me' : body.otherName || 'Them'}: ${m.text}`)
            .join('\n')
        : `Starting a fresh conversation with ${body.otherName || 'a new friend'}.`;

    const teenGuard =
      ageTier === 'teen'
        ? ' STRICT 13-17 SAFE SPACE: Keep all 3 replies friendly, fun, respectful, and 100% age-appropriate (NO flirty or mature lines).'
        : ' Keep all 3 replies natural, confident, warm, and non-cringe.';

    const systemPrompt = `You are HorPal AI Wingman — a sharp, natural DM reply coach.${teenGuard}
Based on the conversation below, generate 3 short, ready-to-send reply options (under 18 words each, natural texting style, no cheesy pickup lines):
1) chill: relaxed, easygoing
2) playful: witty, upbeat
3) direct: confident, clear
Return ONLY valid compact JSON: {"chill":"...","playful":"...","direct":"..."}`;

    let raw = '';
    if (isCloudflareAiConfigured()) {
      const cfRes = await cfChatCompletion({
        systemPrompt,
        messages: [{ role: 'user', content: convoText }],
        maxTokens: 220,
        temperature: 0.78,
        adminClient: admin,
      });
      if (cfRes.ok && cfRes.content) raw = cfRes.content;
    }

    if (!raw) {
      const fallback = await callGroqChat({
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: convoText },
        ],
        maxTokens: 220,
        temperature: 0.78,
      });
      if (fallback) raw = fallback;
    }

    let suggestions = {
      chill: "Haha fair enough! How's the rest of your day shaping up?",
      playful: "Okay you definitely have my attention now — tell me the full story!",
      direct: "I'm enjoying this vibe. What are you up to later today?",
    };

    if (raw) {
      try {
        const match = raw.match(/\{[\s\S]*\}/);
        if (match) {
          const parsed = JSON.parse(match[0]);
          if (parsed.chill && parsed.playful && parsed.direct) {
            suggestions = {
              chill: sanitizeWhiteLabelText(String(parsed.chill)),
              playful: sanitizeWhiteLabelText(String(parsed.playful)),
              direct: sanitizeWhiteLabelText(String(parsed.direct)),
            };
          }
        }
      } catch {
        /* keep clean defaults */
      }
    }

    void logAiSupportUsage(admin, {
      userId: user.id,
      botType: 'pillar1_wingman',
      coinsCharged: 0,
      providerUsed: 'cloudflare',
      tokensEst: 120,
    });

    return NextResponse.json({
      success: true,
      suggestions: [
        { style: 'chill', label: '😎 Chill', text: suggestions.chill },
        { style: 'playful', label: '✨ Playful', text: suggestions.playful },
        { style: 'direct', label: '⚡ Direct', text: suggestions.direct },
      ],
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
