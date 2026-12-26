import { NextResponse } from 'next/server';
import { z } from 'zod';
import { loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';
import {
  isServerPremium,
  isServerProOrPremium,
  logAiSupportUsage,
  resolveServerPlanTier,
} from '@/lib/server/planTier';
import {
  cfChatCompletion,
  isCloudflareAiConfigured,
  sanitizeWhiteLabelText,
} from '@/lib/cloudflare-ai';
import { callGroqChat } from '@/lib/ai/persona/groq';

export const dynamic = 'force-dynamic';
export const maxDuration = 35;

export const AI_FRIEND_VIBES: Record<
  string,
  { label: string; emoji: string; tagline: string; systemAddendum: string }
> = {
  bestie: {
    label: 'Bestie',
    emoji: '💫',
    tagline: 'Warm, funny, loyal everyday best friend',
    systemAddendum:
      'Vibe Mode: Bestie. Be warm, witty, genuine, emotionally tuned-in, and naturally conversational like a loyal best friend texting back.',
  },
  hype_coach: {
    label: 'Hype Coach',
    emoji: '🔥',
    tagline: 'Unstoppable energy, confidence & action',
    systemAddendum:
      'Vibe Mode: Hype Coach. Bring electric encouragement, sharp confidence boosts, and crisp practical next steps to help them win their day.',
  },
  late_night: {
    label: 'Late-Night Listener',
    emoji: '🌙',
    tagline: 'Calm, empathetic, zero-judgment listener',
    systemAddendum:
      'Vibe Mode: Late-Night Listener. Be calm, deeply empathetic, thoughtful, and comforting. Validate feelings first and ask gentle reflective questions.',
  },
  mentor: {
    label: 'Mentor',
    emoji: '🧭',
    tagline: 'Wise career, money & life advisor',
    systemAddendum:
      'Vibe Mode: Mentor. Offer clear-headed strategic guidance on goals, productivity, communication, career, and personal growth with actionable steps.',
  },
  study_buddy: {
    label: 'Study Buddy',
    emoji: '📚',
    tagline: 'Clear explanations, quizzes & focus partner',
    systemAddendum:
      'Vibe Mode: Study Buddy. Break down tough concepts simply, offer quick memory hooks, and keep study sessions motivating and clear.',
  },
};

const PostSchema = z.object({
  message: z.string().max(2000).optional(),
  vibeMode: z.enum(['bestie', 'hype_coach', 'late_night', 'mentor', 'study_buddy']).optional(),
  clearHistory: z.boolean().optional(),
});

export async function GET(request: Request) {
  try {
    const { admin, user, profile, tier: ageTier } = await loadMember(request, {
      requirePillar1: false,
      requireOnboarded: false,
    });

    const planTier = resolveServerPlanTier(profile);
    if (!isServerProOrPremium(profile)) {
      return NextResponse.json(
        {
          success: false,
          code: 'PRO_REQUIRED',
          error: 'AI Friend is exclusive to Pro & Premium members.',
          tier: planTier,
          vibes: AI_FRIEND_VIBES,
        },
        { status: 403 }
      );
    }

    const { data: rows } = await admin
      .from('ai_friend_messages')
      .select('id, role, content, vibe_mode, created_at')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(30);

    const history = (rows || []).reverse();
    const currentVibe =
      profile.ai_friend_mode && AI_FRIEND_VIBES[profile.ai_friend_mode]
        ? profile.ai_friend_mode
        : 'bestie';

    return NextResponse.json({
      success: true,
      tier: planTier,
      canUseVoice: isServerPremium(profile),
      ageTier: ageTier || 'adult',
      vibeMode: currentVibe,
      messages: history,
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}

export async function POST(request: Request) {
  try {
    const { admin, user, profile, tier: ageTier } = await loadMember(request, {
      requirePillar1: false,
      requireOnboarded: false,
    });

    const planTier = resolveServerPlanTier(profile);
    if (!isServerProOrPremium(profile)) {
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

    const body = PostSchema.parse(await request.json().catch(() => ({})));

    if (body.clearHistory) {
      await admin.from('ai_friend_messages').delete().eq('user_id', user.id);
      if (body.vibeMode) {
        await admin
          .from('profiles')
          .update({ ai_friend_mode: body.vibeMode })
          .eq('id', user.id);
      }
      return NextResponse.json({ success: true, cleared: true });
    }

    const vibeMode =
      body.vibeMode ||
      (profile.ai_friend_mode && AI_FRIEND_VIBES[profile.ai_friend_mode]
        ? profile.ai_friend_mode
        : 'bestie');

    // Allow mode-only switch without sending a message
    if (!body.message || !body.message.trim()) {
      if (body.vibeMode) {
        await admin
          .from('profiles')
          .update({ ai_friend_mode: body.vibeMode })
          .eq('id', user.id);
        return NextResponse.json({ success: true, vibeMode });
      }
      return NextResponse.json(
        { success: false, error: 'Please type a message first.' },
        { status: 400 }
      );
    }

    const userText = body.message.trim();
    if (body.vibeMode && body.vibeMode !== profile.ai_friend_mode) {
      await admin
        .from('profiles')
        .update({ ai_friend_mode: body.vibeMode })
        .eq('id', user.id);
    }

    // Load recent conversation memory
    const { data: recentRows } = await admin
      .from('ai_friend_messages')
      .select('role, content')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(16);

    const historyMessages = (recentRows || [])
      .reverse()
      .map((r: any) => ({
        role: (r.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
        content: String(r.content || ''),
      }));

    historyMessages.push({ role: 'user', content: userText });

    const firstName =
      String(profile.full_name || profile.username || '')
        .trim()
        .split(/\s+/)[0] || '';

    const teenSafetyClause =
      ageTier === 'teen'
        ? ' STRICT TEEN SAFE-SPACE RULE (User is 13-17): Keep all responses 100% age-appropriate, wholesome, encouraging, and safe. NEVER engage in romantic, flirty, sexual, explicit, substance, or mature roleplay. Redirect unsafe topics kindly.'
        : ' Keep responses respectful, emotionally supportive, and engaging.';

    const vibeConfig = AI_FRIEND_VIBES[vibeMode] || AI_FRIEND_VIBES.bestie;
    const systemPrompt = `You are HorPal AI Friend — a warm, attentive, personal AI companion inside HorPal.${
      firstName ? ` The user's name is ${firstName}.` : ''
    } ${vibeConfig.systemAddendum}${teenSafetyClause} Keep replies crisp (2–4 sentences unless they ask for detailed guidance), human-sounding, and natural. Never mention internal AI providers, models, or backend infrastructure.`;

    let replyText = '';
    let providerUsed = 'cloudflare';
    let tokensEst = 0;

    if (isCloudflareAiConfigured()) {
      const cfRes = await cfChatCompletion({
        systemPrompt,
        messages: historyMessages,
        maxTokens: 340,
        temperature: 0.78,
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
        messages: [{ role: 'system', content: systemPrompt }, ...historyMessages],
        maxTokens: 340,
        temperature: 0.78,
      });
      if (groqReply) {
        replyText = sanitizeWhiteLabelText(groqReply);
        providerUsed = 'failover_llm';
      }
    }

    if (!replyText) {
      return NextResponse.json(
        {
          success: false,
          error: 'AI Friend is momentarily busy. Please send your message again in a second.',
        },
        { status: 503 }
      );
    }

    // Save user + assistant messages to persistent memory
    await admin.from('ai_friend_messages').insert([
      { user_id: user.id, role: 'user', content: userText, vibe_mode: vibeMode },
      { user_id: user.id, role: 'assistant', content: replyText, vibe_mode: vibeMode },
    ]);

    void logAiSupportUsage(admin, {
      userId: user.id,
      botType: `ai_friend_${vibeMode}`,
      coinsCharged: 0,
      providerUsed,
      tokensEst,
    });

    return NextResponse.json({
      success: true,
      reply: replyText,
      vibeMode,
      tier: planTier,
      canUseVoice: isServerPremium(profile),
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
