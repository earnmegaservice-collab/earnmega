import { after, NextResponse } from 'next/server';
import { z } from 'zod';
import { checkSafeSpacePair, loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';
import { isAutonomousPersonaKind } from '@/lib/ai/persona/types';
import { scheduleFindDelayedMatch } from '@/lib/server/persona/queue';
import { triggerPiggybackPulse } from '@/lib/server/persona/pulse';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const SwipeSchema = z.object({
  targetId: z.string().uuid(),
  action: z.enum(['pass', 'like', 'superlike']),
});

export async function POST(req: Request) {
  try {
    const { admin, user, profile } = await loadMember(req, {
      requirePillar1: true,
      requireOnboarded: true,
    });
    const parsed = SwipeSchema.parse(await req.json());

    if (parsed.targetId === user.id) {
      return NextResponse.json({ success: false, error: 'Cannot swipe on yourself.' }, { status: 400 });
    }

    let target: any = null;
    if (parsed.action !== 'pass') {
      target = await checkSafeSpacePair(admin, profile, parsed.targetId);
    }

    const { error } = await admin.from('find_swipes').upsert(
      {
        viewer_id: user.id,
        target_id: parsed.targetId,
        action: parsed.action,
        created_at: new Date().toISOString(),
      },
      { onConflict: 'viewer_id,target_id' }
    );

    if (parsed.action !== 'pass' && isAutonomousPersonaKind(target?.persona_kind)) {
      after(async () => {
        await scheduleFindDelayedMatch(admin, {
          persona: target,
          userId: user.id,
          isSuperlike: parsed.action === 'superlike',
        });
        await triggerPiggybackPulse(admin);
      });
    }

    if (error) {
      console.warn('[find/swipe] insert warning:', error.message);
      return NextResponse.json({ success: true, persisted: false });
    }

    return NextResponse.json({ success: true, persisted: true, action: parsed.action });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
