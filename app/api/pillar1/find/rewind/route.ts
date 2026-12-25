import { NextResponse } from 'next/server';
import { z } from 'zod';
import { loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';

const RewindSchema = z.object({
  targetId: z.string().uuid().optional(),
  resetAllPasses: z.boolean().optional(),
});

export async function POST(req: Request) {
  try {
    const { admin, user } = await loadMember(req, {
      requirePillar1: true,
      requireOnboarded: false,
    });
    const body = await req.json().catch(() => ({}));
    const parsed = RewindSchema.parse(body);

    if (parsed.resetAllPasses === true) {
      await admin
        .from('find_swipes')
        .delete()
        .eq('viewer_id', user.id)
        .eq('action', 'pass');
      return NextResponse.json({ success: true, reset: true });
    }

    let targetToUndo = parsed.targetId;
    if (!targetToUndo) {
      const { data: lastPass } = await admin
        .from('find_swipes')
        .select('id, target_id')
        .eq('viewer_id', user.id)
        .eq('action', 'pass')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (lastPass?.target_id) {
        targetToUndo = lastPass.target_id;
      }
    }

    if (!targetToUndo) {
      return NextResponse.json({ success: true, rewound: false });
    }

    await admin
      .from('find_swipes')
      .delete()
      .eq('viewer_id', user.id)
      .eq('target_id', targetToUndo)
      .eq('action', 'pass');

    return NextResponse.json({ success: true, rewound: true, targetId: targetToUndo });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
