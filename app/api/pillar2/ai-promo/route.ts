import { NextResponse } from 'next/server';
import { z } from 'zod';
import { paywallErrorResponse, requirePillarAccess } from '@/lib/server/paywall';
import {
  cfChatCompletion,
  isCloudflareAiConfigured,
  sanitizeWhiteLabelText,
} from '@/lib/cloudflare-ai';
import { callGroqChat } from '@/lib/ai/persona/groq';
import { logAiSupportUsage } from '@/lib/server/planTier';

export const dynamic = 'force-dynamic';
export const maxDuration = 25;

const PromoSchema = z.object({
  productTitle: z.string().min(2).max(180),
  productSummary: z.string().max(600).optional(),
  productPriceLabel: z.string().max(60).optional(),
  channel: z.enum(['whatsapp_status', 'tiktok_script', 'instagram_caption', 'x_thread']),
  referralLink: z.string().min(5).max(500),
  tone: z.enum(['bold', 'story', 'educational']).default('story'),
});

const CHANNEL_GUIDES: Record<string, string> = {
  whatsapp_status:
    'Write a crisp, high-converting WhatsApp Status sequence (3 short slides separated by blank lines) that feels personal, authentic, and ends with a clear CTA + the exact referral link.',
  tiktok_script:
    'Write a punchy 30-second TikTok / Reels talking-head or faceless hook script with [0-3s HOOK], [4-18s VALUE], [19-26s PROOF/BENEFIT], and [27-30s CTA] directing viewers to the bio/referral link.',
  instagram_caption:
    'Write a scroll-stopping Instagram carousel/reel caption with a curiosity hook, 3 crisp bullet takeaways, hashtags, and a clean CTA containing the referral link.',
  x_thread:
    'Write a tight 4-tweet X (Twitter) mini-thread (numbered 1/4 to 4/4) teaching a real insight related to the product and ending 4/4 with the referral link.',
};

export async function POST(request: Request) {
  try {
    let admin: any;
    let userId: string;
    try {
      const access = await requirePillarAccess(request, 2);
      admin = access.admin;
      userId = access.user.id;
    } catch (err) {
      return paywallErrorResponse(err);
    }

    const body = PromoSchema.parse(await request.json().catch(() => ({})));
    const guide = CHANNEL_GUIDES[body.channel] || CHANNEL_GUIDES.whatsapp_status;

    const systemPrompt = `You are HorPal's Affiliate Viral Copywriter.
Create ready-to-post promotional copy for a digital product on HorPal Affiliate Hub.
RULES:
- NEVER promise guaranteed income, "get rich quick", or fake earnings claims (comply strictly with honest marketing standards).
- Focus on real skills, time saved, clarity, and practical value.
- MUST include the exact personal referral link verbatim: ${body.referralLink}
- Never mention internal AI vendors or backend tech.
Channel instructions: ${guide}
Tone: ${body.tone}.`;

    const userPrompt = `Product: ${body.productTitle}
${body.productPriceLabel ? `Display Price: ${body.productPriceLabel}` : ''}
${body.productSummary ? `What it teaches/includes: ${body.productSummary}` : ''}
Personal Referral Link to embed: ${body.referralLink}`;

    let copyText = '';
    if (isCloudflareAiConfigured()) {
      const cfRes = await cfChatCompletion({
        systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
        maxTokens: 520,
        temperature: 0.78,
        adminClient: admin,
      });
      if (cfRes.ok && cfRes.content) {
        copyText = sanitizeWhiteLabelText(cfRes.content);
      }
    }

    if (!copyText) {
      const fallback = await callGroqChat({
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        maxTokens: 520,
        temperature: 0.78,
      });
      if (fallback) copyText = sanitizeWhiteLabelText(fallback);
    }

    if (!copyText) {
      copyText = `I’ve been going through "${body.productTitle}" and the practical step-by-step breakdown is genuinely worth checking out.\n\nIf you’ve been wanting a clearer blueprint without the fluff, check the official page here:\n${body.referralLink}`;
    } else if (!copyText.includes(body.referralLink)) {
      copyText = `${copyText}\n\n👉 Official link: ${body.referralLink}`;
    }

    void logAiSupportUsage(admin, {
      userId,
      botType: `pillar2_ai_promo_${body.channel}`,
      coinsCharged: 0,
      providerUsed: 'cloudflare',
      tokensEst: Math.ceil(copyText.length / 4),
    });

    return NextResponse.json({
      success: true,
      channel: body.channel,
      copy: copyText,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.issues?.[0]?.message || 'Could not generate promo copy.' },
      { status: 400 }
    );
  }
}
