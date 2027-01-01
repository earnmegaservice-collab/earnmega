import { NextResponse } from 'next/server';
import { z } from 'zod';
import { checkRateLimit, getClientIp } from '@/lib/security/humanVerify';
import {
  cfChatCompletion,
  isCloudflareAiConfigured,
  sanitizeWhiteLabelText,
} from '@/lib/cloudflare-ai';
import { callGroqChat } from '@/lib/ai/persona/groq';
import { getServiceRoleClient, tryGetAuthedUser } from '@/lib/server/safeSpace';
import { logAiSupportUsage } from '@/lib/server/planTier';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const SupportChatSchema = z.object({
  context: z
    .enum(['homepage', 'affiliate', 'horpal_ai', 'services', 'bounty', 'general'])
    .default('general'),
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().min(1).max(1500),
      })
    )
    .min(1)
    .max(12),
});

const SITE_CONCIERGE_KNOWLEDGE = `You are the official HorPal Concierge Support Assistant for horpal.com.
Give crisp, warm, accurate, high-trust answers (2–5 sentences or tight bullet points).
STRICT WHITE-LABEL RULE: NEVER mention internal infrastructure, hosting, databases, or AI providers.

Authoritative HorPal Ecosystem Facts (4 Independent Pillars — each pillar has its own independent entry):
1. **Pillar 1 — HorPal Global Chat & Live Arena**:
   - One-time lifetime entry pass (GH₵ 50 settled securely via Paystack; shown in USD or user's chosen currency).
   - Verified global social discovery (Explore, Find, Live Streams, 1-on-1 & Group Voice/Video Calls, 4K Statuses).
   - Strict 13–17 Teen Safe-Space Wall: users aged 13–17 only ever see and interact with other real 13–17 users.
   - Uploading a Status is 100% FREE for all users. Optional Pro & Premium VIP upgrades unlock unlimited calls, unlimited status watching, AI Friend (5 vibes + Premium voice replies), unlimited free AI Help Bot, 1-tap 50+ language translation, AI Wingman smart replies, voice transcripts, profile viewer reveal, and Premium Invisible Ghost Mode & Free Live Streaming.
2. **Pillar 2 — HorPal Affiliate Marketing Hub (/affiliate)**:
   - Official 1-Year Affiliate License (GH₵ 90 registration; GH₵ 45 annual renewal; or unlocked automatically when buying any flagship digital product).
   - Curated digital products with 50% affiliate commissions, instant tracking links, AI Viral Promo Copywriter, Swipe Vault, Bio LinkHub, and scheduled payouts.
   - Dedicated Affiliate Support Email: earnmegadesk@gmail.com (and horpalservice@gmail.com).
3. **Pillar 3 — HorPal AI Studio (/horpal-ai)**:
   - Independent executive reasoning, coding, business strategy, exam tutoring, and 4K visual/video prompt & creation studio with Weekly, Pro, and Premium passes.
4. **Pillar 4 — HorPal Services Marketplace (/services)**:
   - 100% FREE Google entry for customers!
   - 21 vetted services across 4 luxury categories: Home & Family Care (Nannies, House Help, Deep Cleaning, Private Chefs, Elderly Care), Digital & Tech Pros (Worldwide Remote), Repairs/Trades & Property (Electrical, Plumbing, AC, Handyman, Painting), and Events/Beauty & Lifestyle—plus 3 discounted Power Bundles (15% OFF).
   - Features an interactive Preference Builder & 100% Match preview, Escrow protection, 4-digit Safe-Handshake Arrival & Completion PINs, and a 100% Free Re-Match Guarantee.
   - Skilled professionals can apply to become verified HorPal Specialists at /services/apply.
5. **Creator Bounty Challenge (/creator-bounty)**:
   - Official 1M+ Views Creator Challenge where creators register to get a unique tracking code (HP-CR-XXXX), post eligible HorPal videos, and submit verified viral claims for cash rewards.
6. **Human Support Escalation**:
   - General, Global Chat, AI Studio, Services, or Creator Bounty support: horpalservice@gmail.com
   - Affiliate marketing & commission support: earnmegadesk@gmail.com`;

export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);
    const rl = checkRateLimit(ip, 'site_support_ai_chat', 25, 10 * 60 * 1000);
    if (!rl.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: `You're sending messages very fast. Please wait ${rl.retryAfterSec}s or email horpalservice@gmail.com for immediate human support.`,
        },
        { status: 429 }
      );
    }

    const body = SupportChatSchema.parse(await request.json().catch(() => ({})));
    let admin: any = null;
    let authedUserId: string | null = null;
    try {
      admin = getServiceRoleClient();
      const user = await tryGetAuthedUser(request, admin);
      authedUserId = user?.id || null;
    } catch {
      /* public route still works even if unauthenticated */
    }

    const contextHint: Record<string, string> = {
      homepage: 'The visitor is currently on the horpal.com Homepage exploring the 4 pillars.',
      affiliate: 'The visitor is currently on Pillar 2: HorPal Affiliate Marketing Hub (/affiliate). Mention earnmegadesk@gmail.com if they need human affiliate assistance.',
      horpal_ai: 'The visitor is currently on Pillar 3: HorPal AI Studio (/horpal-ai).',
      services: 'The visitor is currently on Pillar 4: HorPal Services Marketplace (/services). Highlight the 4 Category Boxes, 21 vetted services (including Nanny, House Help, Elderly Care, Handyman & Painting), interactive preference matching, 3 bundles (15% off), 4-digit escrow PINs, free re-match, and /services/apply.',
      bounty: 'The visitor is currently on the Creator Bounty Challenge page (/creator-bounty). Highlight the 1M+ views challenge and HP-CR-XXXX tracking code.',
      general: 'The visitor is browsing horpal.com.',
    };

    const systemPrompt = `${SITE_CONCIERGE_KNOWLEDGE}\n\nCurrent Page Context: ${contextHint[body.context] || contextHint.general}`;

    let replyText = '';
    let providerUsed = 'cloudflare';
    let tokensEst = 0;

    if (isCloudflareAiConfigured()) {
      const cfRes = await cfChatCompletion({
        systemPrompt,
        messages: body.messages,
        maxTokens: 380,
        temperature: 0.4,
        timeoutMs: 20000,
        adminClient: admin,
      });
      if (cfRes.ok && cfRes.content) {
        replyText = sanitizeWhiteLabelText(cfRes.content);
        tokensEst = cfRes.tokensEst || 0;
      }
    }

    if (!replyText) {
      const groqReply = await callGroqChat({
        messages: [{ role: 'system', content: systemPrompt }, ...body.messages],
        maxTokens: 380,
        temperature: 0.4,
      });
      if (groqReply) {
        replyText = sanitizeWhiteLabelText(groqReply);
        providerUsed = 'failover_llm';
      }
    }

    if (!replyText) {
      replyText =
        'Our HorPal Concierge is experiencing high volume right now. You can reach our human team directly at horpalservice@gmail.com (or earnmegadesk@gmail.com for Affiliate support) and we will assist you promptly.';
      providerUsed = 'static_fallback';
    }

    void logAiSupportUsage(admin, {
      userId: authedUserId,
      botType: `site_concierge_${body.context}`,
      coinsCharged: 0,
      providerUsed,
      tokensEst,
    });

    return NextResponse.json({
      success: true,
      reply: replyText,
    });
  } catch (err: any) {
    return NextResponse.json(
      {
        success: false,
        error: err?.issues?.[0]?.message || 'Could not send message. Please try again.',
      },
      { status: 400 }
    );
  }
}
