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

const TranslateSchema = z.object({
  text: z.string().min(1).max(2000),
  targetLanguage: z.string().max(40).default('English'),
});

export async function POST(request: Request) {
  try {
    const { admin, user, profile } = await loadMember(request, {
      requirePillar1: false,
      requireOnboarded: false,
    });

    if (!isServerProOrPremium(profile)) {
      return NextResponse.json(
        {
          success: false,
          code: 'PRO_REQUIRED',
          error: '1-Tap Global Chat Auto-Translator (50+ Languages) is exclusive to Pro & Premium members.',
        },
        { status: 403 }
      );
    }

    const body = TranslateSchema.parse(await request.json().catch(() => ({})));
    const targetLang = body.targetLanguage.trim() || 'English';

    const systemPrompt = `You are a fast, accurate real-time chat translator supporting 50+ languages.
Detect the language of the message and translate it naturally into ${targetLang}, preserving tone, slang, and emojis.
Return ONLY valid compact JSON: {"detectedLanguage":"<Language Name>","translatedText":"<Natural translation>"}`;

    let raw = '';
    if (isCloudflareAiConfigured()) {
      const cfRes = await cfChatCompletion({
        systemPrompt,
        messages: [{ role: 'user', content: body.text }],
        maxTokens: 320,
        temperature: 0.2,
        adminClient: admin,
      });
      if (cfRes.ok && cfRes.content) raw = cfRes.content;
    }

    if (!raw) {
      const fallback = await callGroqChat({
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: body.text },
        ],
        maxTokens: 320,
        temperature: 0.2,
      });
      if (fallback) raw = fallback;
    }

    if (!raw) {
      return NextResponse.json(
        { success: false, error: 'Translator is momentarily busy. Please try again.' },
        { status: 503 }
      );
    }

    let detectedLanguage = 'Auto-detected';
    let translatedText = '';

    try {
      const match = raw.match(/\{[\s\S]*\}/);
      if (match) {
        const parsed = JSON.parse(match[0]);
        detectedLanguage = String(parsed.detectedLanguage || 'Auto-detected').trim();
        translatedText = sanitizeWhiteLabelText(String(parsed.translatedText || '').trim());
      }
    } catch {
      /* fallback to raw */
    }

    if (!translatedText) {
      translatedText = sanitizeWhiteLabelText(raw.replace(/^```json|```$/gi, '').trim());
    }

    void logAiSupportUsage(admin, {
      userId: user.id,
      botType: 'pillar1_translate',
      coinsCharged: 0,
      providerUsed: 'cloudflare',
      tokensEst: Math.ceil((body.text.length + translatedText.length) / 4),
    });

    return NextResponse.json({
      success: true,
      detectedLanguage,
      targetLanguage: targetLang,
      translatedText,
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
