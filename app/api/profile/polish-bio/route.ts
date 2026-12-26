import { NextResponse } from 'next/server';
import { z } from 'zod';
import { loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';
import {
  cfChatCompletion,
  isCloudflareAiConfigured,
  sanitizeWhiteLabelText,
} from '@/lib/cloudflare-ai';
import { callGroqChat } from '@/lib/ai/persona/groq';
import { logAiSupportUsage } from '@/lib/server/planTier';

export const dynamic = 'force-dynamic';
export const maxDuration = 25;

const DAILY_LIMIT = 5;

const PolishSchema = z.object({
  bio: z.string().max(600).default(''),
  hobbies: z.string().max(240).optional(),
  jobTitle: z.string().max(120).optional(),
  vibe: z.string().max(120).optional(),
});

export async function POST(request: Request) {
  try {
    const { admin, user, profile, tier: ageTier } = await loadMember(request, {
      requirePillar1: false,
      requireOnboarded: false,
    });

    const todayUtc = new Date().toISOString().slice(0, 10);
    const { data: usageRow } = await admin
      .from('bio_polish_usage')
      .select('id, uses')
      .eq('user_id', user.id)
      .eq('day', todayUtc)
      .maybeSingle();

    const currentUses = Number(usageRow?.uses || 0);
    if (currentUses >= DAILY_LIMIT) {
      return NextResponse.json(
        {
          success: false,
          code: 'DAILY_LIMIT_REACHED',
          remainingToday: 0,
          error: `You've used all ${DAILY_LIMIT} free AI Bio Polishes today. Come back tomorrow!`,
        },
        { status: 429 }
      );
    }

    const body = PolishSchema.parse(await request.json().catch(() => ({})));
    const draft = [
      body.bio?.trim() ? `Current bio: "${body.bio.trim()}"` : 'No bio written yet.',
      body.jobTitle?.trim() ? `Role/Study: ${body.jobTitle.trim()}` : '',
      body.hobbies?.trim() ? `Hobbies: ${body.hobbies.trim()}` : '',
      body.vibe?.trim() ? `Vibe: ${body.vibe.trim()}` : '',
      profile?.country_name ? `Country: ${profile.country_name}` : '',
    ]
      .filter(Boolean)
      .join(' | ');

    const teenGuard =
      ageTier === 'teen'
        ? ' STRICT 13-17 SAFE SPACE: Keep all 3 bios wholesome, upbeat, friendship/hobby focused, and 100% teen-appropriate.'
        : ' Keep all 3 bios classy, magnetic, authentic, and under 160 characters each.';

    const systemPrompt = `You are HorPal's Profile Bio Editor.${teenGuard}
Turn the user's rough notes into 3 distinct, ultra-crisp profile bios (each 1-2 short sentences, max 160 chars, minimal tasteful emojis):
1) executive: sharp, ambitious, polished
2) warm: approachable, genuine, friendly
3) witty: clever, fun, memorable
Return ONLY valid compact JSON: {"executive":"...","warm":"...","witty":"..."}`;

    let raw = '';
    if (isCloudflareAiConfigured()) {
      const cfRes = await cfChatCompletion({
        systemPrompt,
        messages: [{ role: 'user', content: draft }],
        maxTokens: 280,
        temperature: 0.78,
        adminClient: admin,
      });
      if (cfRes.ok && cfRes.content) raw = cfRes.content;
    }

    if (!raw) {
      const fallback = await callGroqChat({
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: draft },
        ],
        maxTokens: 280,
        temperature: 0.78,
      });
      if (fallback) raw = fallback;
    }

    let options = {
      executive: 'Building meaningful things, chasing big milestones, and always up for sharp conversations.',
      warm: 'Good energy, great music, and genuine people. Always happy to connect and share laughs.',
      witty: 'Part-time daydreamer, full-time good company. Say hi before I forget my own icebreaker.',
    };

    if (raw) {
      try {
        const match = raw.match(/\{[\s\S]*\}/);
        if (match) {
          const parsed = JSON.parse(match[0]);
          if (parsed.executive && parsed.warm && parsed.witty) {
            options = {
              executive: sanitizeWhiteLabelText(String(parsed.executive)).slice(0, 220),
              warm: sanitizeWhiteLabelText(String(parsed.warm)).slice(0, 220),
              witty: sanitizeWhiteLabelText(String(parsed.witty)).slice(0, 220),
            };
          }
        }
      } catch {
        /* use clean fallback options */
      }
    }

    // Increment daily usage
    const nextUses = currentUses + 1;
    await admin
      .from('bio_polish_usage')
      .upsert(
        { user_id: user.id, day: todayUtc, uses: nextUses, updated_at: new Date().toISOString() },
        { onConflict: 'user_id,day' }
      );

    void logAiSupportUsage(admin, {
      userId: user.id,
      botType: 'profile_polish_bio',
      coinsCharged: 0,
      providerUsed: 'cloudflare',
      tokensEst: 140,
    });

    return NextResponse.json({
      success: true,
      remainingToday: Math.max(0, DAILY_LIMIT - nextUses),
      options: [
        { style: 'executive', label: '💼 Executive', text: options.executive },
        { style: 'warm', label: '☀️ Warm', text: options.warm },
        { style: 'witty', label: '✨ Witty', text: options.witty },
      ],
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
