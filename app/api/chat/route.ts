import { NextResponse } from 'next/server';
import {
  cfChatCompletion,
  isCloudflareAiConfigured,
  sanitizeWhiteLabelText,
} from '@/lib/cloudflare-ai';
import { callGroqChat } from '@/lib/ai/persona/groq';
import { loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';
import { assertNotMuted } from '@/lib/server/userGuards';
import {
  isServerPremium,
  isServerProOrPremium,
  logAiSupportUsage,
  refundCoinsAtomicServer,
  resolveServerPlanTier,
  spendCoinsAtomicServer,
} from '@/lib/server/planTier';

export const dynamic = 'force-dynamic';
export const maxDuration = 35;

const PILLAR1_HELP_SYSTEM_PROMPT = `You are HorPal's 24/7 AI Help Bot inside Global Chat (Pillar 1).
Be concise, warm, accurate, and practical. NEVER mention internal vendors, infrastructure, or backend tools.

Authoritative HorPal Pillar 1 Facts:
- Coins & Gifts: Coins power virtual gifts in 1-on-1 DMs & Live Arena, unlocking other users' statuses (for Free plan), unlocking Location Find, and Streak Freeze refills. Buy coins anytime in the HorPal Store (Paystack checkout).
- Status / Stories: Uploading your own 4K Status is 100% FREE for everyone. Watching other members' statuses costs coins on the Free plan and is UNLIMITED FREE on Pro & Premium VIP.
- Verification: Complete Face Verification from Profile -> Verify to earn your Blue Verified Tick and boost visibility on Explore.
- Streaks & Shields: Messaging a friend daily builds a Chat Streak. Free gets 1 Streak Freeze Shield/week, Pro gets 2/week, and Premium VIP gets Unlimited Auto-Shield.
- Live Arena: Tap any active stream to watch live, send animated gifts, or request to join as a guest. Going Live is 20 Coins on Free/Pro or UNLIMITED FREE on Premium VIP.
- Pro Plan Perks: Unlimited Free 1-on-1 & Group Calls, Unlimited Free Group Media, Unlimited Free Status Watching, Unlimited Free AI Help Bot, AI Friend (5 Vibes), 1-Tap Chat Auto-Translate (50+ languages), AI Wingman Smart Replies, Voice Transcripts, Reveal Who Viewed & Waved at You, 2 Weekly Streak Freezes.
- Premium VIP Perks: Everything in Pro PLUS Unlimited Free Live Streaming, AI Friend Voice Replies (Listen button), Invisible Ghost Browse Mode, Priority Top-of-Explore Boost + VIP Crown, and Unlimited Auto-Shield Streak Protection.
- Safety: Use the Safety Menu on any profile or stream to block or report instantly. Teens (13–17) have a strictly isolated Safe Space.
- Human Escalation: For account or billing assistance, email horpalservice@gmail.com.`;

export async function POST(req: Request) {
  try {
    const { admin, user, profile, tier: ageTier } = await loadMember(req, {
      requirePillar1: false,
      requireOnboarded: false,
    });

    const mutedResp = await assertNotMuted(admin, user.id);
    if (mutedResp) return mutedResp;

    const body = await req.json().catch(() => ({}));
    const rawMessages = Array.isArray(body?.messages) ? body.messages : [];
    const botType = String(body?.botType || 'help').toLowerCase();
    const botId = typeof body?.botId === 'string' ? body.botId : null;

    const cleanMessages = rawMessages
      .slice(-14)
      .map((m: any) => ({
        role: (m?.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
        content: String(m?.content || '').trim().slice(0, 1800),
      }))
      .filter((m: any) => m.content.length > 0);

    if (cleanMessages.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Please type a message first.' },
        { status: 400 }
      );
    }

    const planTier = resolveServerPlanTier(profile);
    const isProOrPremium = isServerProOrPremium(profile);

    // ------------------------------------------------------------------------
    // ROUTE A: AI FRIEND — STRICTLY PRO & PREMIUM ONLY (ZERO BYPASS)
    // ------------------------------------------------------------------------
    if (botType !== 'help') {
      if (!isProOrPremium) {
        return NextResponse.json(
          {
            success: false,
            code: 'PRO_REQUIRED',
            error: 'AI Friend is exclusive to Pro & Premium members.',
            tier: planTier,
          },
          { status: 403 }
        );
      }

      const teenGuard =
        ageTier === 'teen'
          ? ' STRICT 13-17 TEEN SAFETY: Keep conversation strictly wholesome, supportive, and age-appropriate. Never flirt or discuss explicit/adult content.'
          : '';
      const friendSystem = `You are HorPal AI Friend — witty, loyal, warm, and genuinely helpful.${teenGuard} Keep replies natural (2-4 sentences). Never mention internal tech or providers.`;

      let replyText = '';
      let providerUsed = 'cloudflare';
      let tokensEst = 0;

      if (isCloudflareAiConfigured()) {
        const cfRes = await cfChatCompletion({
          systemPrompt: friendSystem,
          messages: cleanMessages,
          maxTokens: 320,
          temperature: 0.78,
          adminClient: admin,
        });
        if (cfRes.ok && cfRes.content) {
          replyText = sanitizeWhiteLabelText(cfRes.content);
          tokensEst = cfRes.tokensEst || 0;
        }
      }

      if (!replyText) {
        const groqReply = await callGroqChat({
          messages: [{ role: 'system', content: friendSystem }, ...cleanMessages],
          maxTokens: 320,
          temperature: 0.78,
        });
        if (groqReply) {
          replyText = sanitizeWhiteLabelText(groqReply);
          providerUsed = 'failover_llm';
        }
      }

      if (!replyText) {
        return NextResponse.json(
          { success: false, error: 'AI Friend is momentarily busy. Please try again.' },
          { status: 503 }
        );
      }

      const lastUserText = cleanMessages[cleanMessages.length - 1]?.content || '';
      await admin
        .from('ai_friend_messages')
        .insert([
          { user_id: user.id, role: 'user', content: lastUserText, vibe_mode: profile.ai_friend_mode || 'bestie' },
          { user_id: user.id, role: 'assistant', content: replyText, vibe_mode: profile.ai_friend_mode || 'bestie' },
        ])
        .then(() => {}, () => {});

      if (botId) {
        await admin
          .from('messages')
          .insert({
            sender_id: botId,
            receiver_id: user.id,
            content: replyText,
          })
          .then(() => {}, () => {});
      }

      void logAiSupportUsage(admin, {
        userId: user.id,
        botType: 'ai_friend',
        coinsCharged: 0,
        providerUsed,
        tokensEst,
      });

      return NextResponse.json({
        success: true,
        reply: replyText,
        tier: planTier,
        canUseVoice: isServerPremium(profile),
      });
    }

    // ------------------------------------------------------------------------
    // ROUTE B: AI HELP BOT — FREE UNLIMITED FOR PRO/PREMIUM, 1 COIN FOR FREE
    // ------------------------------------------------------------------------
    let coinsCharged = 0;
    let newBalance: number | undefined;

    if (!isProOrPremium) {
      const spend = await spendCoinsAtomicServer(admin, user.id, 1, 'ai_help_bot_question');
      if (!spend.success) {
        return NextResponse.json(
          {
            success: false,
            code: 'INSUFFICIENT_COINS',
            error:
              'You need 1 Coin to ask the AI Help Bot, or upgrade to Pro for unlimited free help.',
            requiredCoins: 1,
            balance: spend.newBalance,
            tier: planTier,
          },
          { status: 402 }
        );
      }
      coinsCharged = 1;
      newBalance = spend.newBalance;
    }

    const teenGuard =
      ageTier === 'teen'
        ? '\nSTRICT 13-17 TEEN SAFETY: This user is in the 13–17 Safe Space. Keep all help responses strictly age-appropriate and never suggest adult-only features like Location Find.'
        : '';

    const systemPrompt = `${PILLAR1_HELP_SYSTEM_PROMPT}${teenGuard}`;

    let replyText = '';
    let providerUsed = 'cloudflare';
    let tokensEst = 0;

    if (isCloudflareAiConfigured()) {
      const cfRes = await cfChatCompletion({
        systemPrompt,
        messages: cleanMessages,
        maxTokens: 380,
        temperature: 0.45,
        timeoutMs: 22000,
        adminClient: admin,
      });
      if (cfRes.ok && cfRes.content) {
        replyText = sanitizeWhiteLabelText(cfRes.content);
        tokensEst = cfRes.tokensEst || 0;
      }
    }

    if (!replyText) {
      const groqReply = await callGroqChat({
        messages: [{ role: 'system', content: systemPrompt }, ...cleanMessages],
        maxTokens: 380,
        temperature: 0.45,
      });
      if (groqReply) {
        replyText = sanitizeWhiteLabelText(groqReply);
        providerUsed = 'failover_llm';
      }
    }

    // Automatic instant refund if AI failed after deducting 1 coin
    if (!replyText) {
      let refundedBalance = newBalance;
      if (coinsCharged > 0) {
        const refund = await refundCoinsAtomicServer(admin, user.id, coinsCharged, 'ai_help_bot_auto_refund');
        refundedBalance = refund.newBalance;
      }
      return NextResponse.json(
        {
          success: false,
          refunded: coinsCharged > 0,
          newBalance: refundedBalance,
          error:
            coinsCharged > 0
              ? 'AI Help Bot could not respond right now — your 1 Coin was refunded automatically.'
              : 'AI Help Bot could not respond right now. Please try again in a moment.',
        },
        { status: 503 }
      );
    }

    // Log usage & revenue telemetry
    void logAiSupportUsage(admin, {
      userId: user.id,
      botType: 'pillar1_help_bot',
      coinsCharged,
      providerUsed,
      tokensEst,
    });

    if (coinsCharged > 0) {
      await admin
        .from('wallet_transactions')
        .insert({
          user_id: user.id,
          reference: `helpbot_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          type: 'ai_help_bot',
          amount: coinsCharged,
          status: 'completed',
          created_at: new Date().toISOString(),
        })
        .then(() => {}, () => {});
    }

    return NextResponse.json({
      success: true,
      reply: replyText,
      coinsCharged,
      newBalance,
      tier: planTier,
      isUnlimited: isProOrPremium,
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
