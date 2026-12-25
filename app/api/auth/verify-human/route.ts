import { NextResponse } from 'next/server';
import { getClientIp, verifyHumanSubmission } from '@/lib/security/humanVerify';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const ip = getClientIp(request);

  const result = await verifyHumanSubmission({
    ip,
    turnstileToken: body?.turnstileToken ?? null,
    challengeToken: body?.challengeToken ?? null,
    sliderPct: typeof body?.sliderPct === 'number' ? body.sliderPct : Number(body?.sliderPct),
    durationMs: typeof body?.durationMs === 'number' ? body.durationMs : Number(body?.durationMs),
    honeypot: body?.website_url ?? body?.honeypot ?? '',
    email: body?.email ?? null,
    action: body?.action ? String(body.action) : 'auth',
  });

  if (!result.ok) {
    return NextResponse.json(
      { success: false, error: result.error || 'Verification failed.' },
      { status: result.status || 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  return NextResponse.json(
    {
      success: true,
      mode: result.mode,
      passToken: result.passToken,
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}
