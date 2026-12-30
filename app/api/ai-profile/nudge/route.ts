import { NextResponse } from 'next/server';
import { loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';

const MAX_EXPLORE_AI_PROMPTS = 5;

export async function GET(request: Request) {
  try {
    const { profile } = await loadMember(request, {
      requirePillar1: true,
      requireOnboarded: false,
    });

    const hasCreated = Boolean(profile?.has_created_ai_profile);
    const promptCount = Math.max(0, Number(profile?.ai_profile_prompt_count ?? 0));

    return NextResponse.json({
      success: true,
      has_created_ai_profile: hasCreated,
      ai_profile_prompt_count: promptCount,
      shouldPrompt: !hasCreated && promptCount < MAX_EXPLORE_AI_PROMPTS,
      maxPrompts: MAX_EXPLORE_AI_PROMPTS,
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}

export async function POST(request: Request) {
  try {
    const { admin, user, profile } = await loadMember(request, {
      requirePillar1: true,
      requireOnboarded: false,
    });

    const hasCreated = Boolean(profile?.has_created_ai_profile);
    const currentCount = Math.max(0, Number(profile?.ai_profile_prompt_count ?? 0));

    if (hasCreated || currentCount >= MAX_EXPLORE_AI_PROMPTS) {
      return NextResponse.json({
        success: true,
        incremented: false,
        has_created_ai_profile: hasCreated,
        ai_profile_prompt_count: currentCount,
        shouldPrompt: false,
      });
    }

    const nextCount = Math.min(MAX_EXPLORE_AI_PROMPTS, currentCount + 1);
    const { data: updated } = await admin
      .from('profiles')
      .update({
        ai_profile_prompt_count: nextCount,
        updated_at: new Date().toISOString(),
      })
      .eq('id', user.id)
      .eq('has_created_ai_profile', false)
      .lt('ai_profile_prompt_count', MAX_EXPLORE_AI_PROMPTS)
      .select('has_created_ai_profile, ai_profile_prompt_count')
      .maybeSingle();

    const finalCount = Number(updated?.ai_profile_prompt_count ?? nextCount);
    const finalHasCreated = Boolean(updated?.has_created_ai_profile ?? hasCreated);

    return NextResponse.json({
      success: true,
      incremented: Boolean(updated),
      has_created_ai_profile: finalHasCreated,
      ai_profile_prompt_count: finalCount,
      shouldPrompt: !finalHasCreated && finalCount < MAX_EXPLORE_AI_PROMPTS,
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
