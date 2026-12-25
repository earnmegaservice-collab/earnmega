import { NextResponse } from 'next/server';
import { requireMasterAdmin } from '@/lib/server/adminAuth';
import { runCommunityPulse } from '@/lib/server/persona/pulse';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req: Request) {
  const auth = await requireMasterAdmin(req);
  if (!auth.ok) return auth.response;
  const { admin } = auth;

  try {
    const result = await runCommunityPulse(admin, { force: true });
    return NextResponse.json({ success: true, ...result });
  } catch (err: any) {
    console.error('[admin/relay/pulse] error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Manual pulse failed.' },
      { status: 500 }
    );
  }
}
