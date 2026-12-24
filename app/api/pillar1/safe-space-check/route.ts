import { NextResponse } from 'next/server';
import { z } from 'zod';
import { checkSafeSpacePair, loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';

const CheckSchema = z
  .object({
    targetId: z.string().uuid('Invalid user ID.'),
  })
  .strict();

export async function POST(request: Request) {
  try {
    const { admin, profile } = await loadMember(request, { requirePillar1: true });
    const rawBody = await request.json().catch(() => null);
    const { targetId } = CheckSchema.parse(rawBody);
    await checkSafeSpacePair(admin, profile, targetId);
    return NextResponse.json({ success: true, allowed: true });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
