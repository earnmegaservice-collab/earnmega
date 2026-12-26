import { after, NextResponse } from 'next/server';
import { getServiceRoleClient, tryGetAuthedUser } from '@/lib/server/safeSpace';
import { runCommunityPulse } from '@/lib/server/persona/pulse';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function isAuthorizedCron(req: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (secret) {
    const authHeader = req.headers.get('authorization') || '';
    if (authHeader === `Bearer ${secret}`) return true;
    const xSecret = req.headers.get('x-cron-secret') || '';
    if (xSecret === secret) return true;
  }
  // Vercel Cron native header (when CRON_SECRET is unset)
  if (!secret && req.headers.get('x-vercel-cron')) {
    return true;
  }
  return false;
}

async function handle(req: Request) {
  try {
    const admin = getServiceRoleClient();
    const url = new URL(req.url);
    const mode = url.searchParams.get('mode') || '';
    const force = url.searchParams.get('force') === '1';

    if (isAuthorizedCron(req)) {
      const result = await runCommunityPulse(admin, { force });
      return NextResponse.json({ success: true, mode: 'cron', ...result });
    }

    // Authenticated Pillar 1 heartbeat: non-blocking, strictly gated by atomic 20-second DB lock
    const authedUser = await tryGetAuthedUser(req, admin);
    if (!authedUser) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    if (mode === 'sync') {
      const result = await runCommunityPulse(admin, { force: false, heartbeat: true });
      return NextResponse.json({ success: true, mode: 'heartbeat', ...result });
    }

    // Return immediately so active Pillar 1 UI never waits; execute due actions in background
    after(async () => {
      try {
        await runCommunityPulse(admin, { force: false, heartbeat: true });
      } catch (err: any) {
        console.warn('[cron/community-pulse] heartbeat bg warning:', err?.message || err);
      }
    });

    return NextResponse.json({ success: true, mode: 'heartbeat', queued: true });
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
