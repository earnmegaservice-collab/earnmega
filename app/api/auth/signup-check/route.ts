import { NextResponse } from 'next/server';
import {
  checkRateLimit,
  getClientIp,
  isDisposableEmail,
  verifyHumanPassToken,
} from '@/lib/security/humanVerify';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const ip = getClientIp(request);
  const action = String(body?.action || 'signup').slice(0, 32);

  // Per-IP rate limit on signup / password reset submissions
  const rl = checkRateLimit(ip, `auth_gate:${action}`, 12, 15 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      {
        success: false,
        error: `Too many requests from this device. Please wait ${rl.retryAfterSec}s and try again.`,
      },
      { status: 429, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  // Honeypot trap
  if (body?.website_url && String(body.website_url).trim().length > 0) {
    return NextResponse.json(
      { success: false, error: 'Unable to process request right now.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  // Disposable email blocker
  const email = String(body?.email || '').trim().toLowerCase();
  if (!email || !email.includes('@')) {
    return NextResponse.json(
      { success: false, error: 'Please enter a valid email address.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }
  if (isDisposableEmail(email)) {
    return NextResponse.json(
      {
        success: false,
        error:
          'Disposable or throwaway email addresses are blocked. Please use Gmail, Outlook, Yahoo, iCloud, or your real domain email.',
      },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  // Require valid signed human pass token
  const passToken = body?.humanPassToken ? String(body.humanPassToken) : '';
  if (!verifyHumanPassToken(passToken)) {
    return NextResponse.json(
      {
        success: false,
        error: 'Please complete the human verification shield before continuing.',
      },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  return NextResponse.json(
    { success: true },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}
