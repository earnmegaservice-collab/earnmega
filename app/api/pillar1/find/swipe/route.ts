import { NextResponse } from 'next/server';
import { z } from 'zod';
import { checkSafeSpacePair, loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';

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

    if (parsed.action !== 'pass') {
      await checkSafeSpacePair(admin, profile, parsed.targetId);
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

    if (error) {
      console.warn('[find/swipe] insert warning:', error.message);
      return NextResponse.json({ success: true, persisted: false });
    }

    return NextResponse.json({ success: true, persisted: true, action: parsed.action });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
