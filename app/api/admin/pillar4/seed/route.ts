import { NextResponse } from 'next/server';
import { requireMasterAdmin } from '@/lib/server/adminAuth';
import { runPillar4Seed } from '@/lib/pillar4/seedData';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const auth = await requireMasterAdmin(request);
  if (!auth.ok || !auth.admin) return auth.response!;

  try {
    const summary = await runPillar4Seed(auth.admin);
    return NextResponse.json({ success: true, summary });
  } catch (err: any) {
    console.error('[/api/admin/pillar4/seed] Error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Seed failed. Ensure SQL migration has been run.' },
      { status: 500 }
    );
  }
}
