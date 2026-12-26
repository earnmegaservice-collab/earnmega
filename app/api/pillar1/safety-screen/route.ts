import { NextResponse } from 'next/server';
import { z } from 'zod';
import { loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';
import { screenUserContentSafety } from '@/lib/server/safetyGuardian';

export const dynamic = 'force-dynamic';

const ScreenSchema = z.object({
  contentType: z.enum(['bio', 'status_caption', 'service_listing', 'service_application']),
  text: z.string().max(1000),
});

export async function POST(request: Request) {
  try {
    const { admin, user, tier } = await loadMember(request, {
      requirePillar1: false,
      requireOnboarded: false,
    });

    const body = ScreenSchema.parse(await request.json().catch(() => ({})));
    const result = await screenUserContentSafety({
      admin,
      userId: user.id,
      contentType: body.contentType,
      text: body.text,
      ageTier: tier,
    });

    if (!result.allowed) {
      return NextResponse.json(
        {
          success: false,
          allowed: false,
          code: 'SAFETY_BLOCKED',
          error:
            result.reason ||
            'This text could not be published under HorPal Community Safety Guidelines.',
        },
        { status: 422 }
      );
    }

    return NextResponse.json({ success: true, allowed: true, severity: result.severity });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
