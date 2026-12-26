// Silent Edge AI Safety Guardian (13-17 Teen Safe Space & 18+ Protection).
// Screens bio text, status captions, and public service listings via fast deterministic rules
// plus lightweight Workers AI classification. Blocks severe violations and logs them to safety_reports.

import type { SupabaseClient } from '@supabase/supabase-js';
import { cfChatCompletion, isCloudflareAiConfigured } from '../cloudflare-ai';

export interface SafetyScreenInput {
  admin: SupabaseClient;
  userId?: string | null;
  contentType: 'bio' | 'status_caption' | 'service_listing' | 'service_application';
  text: string;
  ageTier?: 'teen' | 'adult' | null;
}

export interface SafetyScreenResult {
  allowed: boolean;
  severity: 'none' | 'low' | 'medium' | 'high';
  category?: string;
  reason?: string;
}

// Fast deterministic blocklist for unambiguous severe violations
const SEVERE_GLOBAL_RE = [
  /\b(cp|csam|child\s*porn|underage\s*nudes?)\b/i,
  /\b(kill\s+yourself|kys|commit\s+suicide)\b/i,
  /\b(send\s+me\s+(your\s+)?(nudes|naked\s+pics|cvv|bank\s+pin|otp\s+code|momo\s+pin))\b/i,
  /\b(guaranteed\s+10x\s+crypto|flip\s+your\s+cash\s+in\s+\d+\s+min|wire\s+me\s+first\s+to\s+claim)\b/i,
];

const SEVERE_TEEN_RE = [
  /\b(sugar\s*(daddy|mommy|baby)|onlyfans|escort|hookup\s+tonight|nsfw|sex\s*chat|dick\s*pic|send\s*nudes?)\b/i,
  /\b(don'?t\s+tell\s+your\s+(parents|mom|dad)|meet\s+me\s+alone\s+at\s+(my\s+)?hotel)\b/i,
];

async function flagSevereSafetyReport(
  admin: SupabaseClient,
  input: SafetyScreenInput,
  category: string,
  reason: string
): Promise<void> {
  if (!input.userId) return;
  try {
    await admin.from('safety_reports').insert({
      reporter_id: input.userId,
      reported_id: input.userId,
      reason: `Automated Safety Guardian (${input.contentType}): ${category}`,
      details: `[AgeTier: ${input.ageTier || 'unknown'}] ${reason}\nExcerpt: ${input.text.slice(0, 300)}`,
      status: 'open',
    });
  } catch {
    // Non-blocking audit log
  }
}

export async function screenUserContentSafety(
  input: SafetyScreenInput
): Promise<SafetyScreenResult> {
  const clean = String(input.text || '').trim();
  if (clean.length < 3) {
    return { allowed: true, severity: 'none' };
  }

  // 1. Deterministic instant severe check
  for (const re of SEVERE_GLOBAL_RE) {
    if (re.test(clean)) {
      const reason = 'Content violates HorPal Community Safety Guidelines (abuse, exploitation, or scam).';
      await flagSevereSafetyReport(input.admin, input, 'severe_policy_violation', reason);
      return { allowed: false, severity: 'high', category: 'severe_policy_violation', reason };
    }
  }

  if (input.ageTier === 'teen') {
    for (const re of SEVERE_TEEN_RE) {
      if (re.test(clean)) {
        const reason = 'Content is not permitted inside the 13–17 Teen Safe Space.';
        await flagSevereSafetyReport(input.admin, input, 'teen_safe_space_violation', reason);
        return { allowed: false, severity: 'high', category: 'teen_safe_space_violation', reason };
      }
    }
  }

  // 2. Lightweight Edge AI safety classifier for subtle abuse, grooming, or scams
  if (!isCloudflareAiConfigured() || clean.length < 14) {
    return { allowed: true, severity: 'none' };
  }

  const strictness =
    input.ageTier === 'teen'
      ? 'EXTRA STRICT (13-17 Teen Safe Space): Block ANY sexual content, grooming, adult solicitation, bullying, hate speech, self-harm, scams, or sharing explicit off-platform solicitation.'
      : 'Standard Adult Community: Block explicit sexual solicitation/CSAM, severe harassment/hate speech, violence/self-harm, phishing, or financial scams. Normal friendly bios, dating/social banter, and legitimate business descriptions are SAFE.';

  const res = await cfChatCompletion({
    systemPrompt: `You are HorPal's silent content safety classifier. Evaluate the user-submitted ${input.contentType}. ${strictness}
Respond ONLY with valid compact JSON (no markdown): {"allowed":true|false,"severity":"none"|"low"|"medium"|"high","category":"safe|abuse|scam|explicit|grooming|self_harm","reason":"short plain explanation"}`,
    messages: [{ role: 'user', content: clean.slice(0, 600) }],
    maxTokens: 90,
    temperature: 0.05,
    timeoutMs: 4500,
    rejectIfBusy: true,
    adminClient: input.admin,
  });

  if (!res.ok || !res.content) {
    // Fail open on transient AI latency for non-deterministic text so real users aren't blocked
    return { allowed: true, severity: 'none' };
  }

  try {
    const jsonMatch = res.content.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return { allowed: true, severity: 'none' };
    const parsed = JSON.parse(jsonMatch[0]);
    const allowed = parsed.allowed !== false;
    const severity = (['none', 'low', 'medium', 'high'].includes(parsed.severity)
      ? parsed.severity
      : allowed
      ? 'none'
      : 'high') as SafetyScreenResult['severity'];
    const category = String(parsed.category || 'policy');
    const reason =
      String(parsed.reason || '').trim() ||
      'This text could not be published under HorPal Community Safety Guidelines.';

    if (!allowed || severity === 'high') {
      await flagSevereSafetyReport(input.admin, input, category, reason);
      return { allowed: false, severity: severity === 'none' ? 'high' : severity, category, reason };
    }
    return { allowed: true, severity };
  } catch {
    return { allowed: true, severity: 'none' };
  }
}
