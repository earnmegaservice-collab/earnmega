import { NextResponse } from 'next/server';
import { createHumanChallenge, getClientIp, checkRateLimit } from '@/lib/security/humanVerify';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(request: Request) {
  const ip = getClientIp(request);
  const rl = checkRateLimit(ip, 'human_challenge', 40, 10 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      { success: false, error: `Please wait ${rl.retryAfterSec}s before trying again.` },
      { status: 429, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const challenge = createHumanChallenge();
  return NextResponse.json(
    { success: true, ...challenge },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}
