import { NextResponse } from 'next/server';
import { getServiceRoleClient } from '@/lib/server/safeSpace';
import { runCommunityPulse } from '@/lib/server/persona/pulse';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function isAuthorizedCron(req: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const authHeader = req.headers.get('authorization') || '';
  if (authHeader === `Bearer ${secret}`) return true;
  const xSecret = req.headers.get('x-cron-secret') || '';
  if (xSecret === secret) return true;
  return false;
}

async function handle(req: Request) {
  if (!isAuthorizedCron(req)) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const admin = getServiceRoleClient();
    const url = new URL(req.url);
    const force = url.searchParams.get('force') === '1';
    const result = await runCommunityPulse(admin, { force });
    return NextResponse.json({ success: true, ...result });
  } catch (err: any) {
    console.error('[cron/community-pulse] error:', err);
    return NextResponse.json(
      { success: false, error: 'Pulse execution failed.' },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  return handle(req);
}

export async function GET(req: Request) {
  return handle(req);
}
