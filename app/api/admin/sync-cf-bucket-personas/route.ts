import { NextResponse } from 'next/server';
import { requireMasterAdmin } from '@/lib/server/adminAuth';
import { syncCloudflareBucketPersonas } from '@/lib/server/persona/cfBuckets';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(request: Request) {
  const auth = await requireMasterAdmin(request);
  if (!auth.ok || !auth.admin) return auth.response!;

  try {
    const body = await request.json().catch(() => ({}));
    const limitNew =
      typeof body?.limit === 'number' && Number.isFinite(body.limit)
        ? Math.max(1, Math.min(body.limit, 300))
        : 200;

    const summary = await syncCloudflareBucketPersonas(auth.admin, { limitNew });

    return NextResponse.json(
      {
        success: true,
        ...summary,
        message:
          summary.created > 0
            ? `Imported ${summary.created} new Cloudflare Persona(s) across the 4 buckets (${summary.skippedExisting} already synced).`
            : `All ${summary.totalScanned} bucket image(s) are already synced — zero duplicates created.`,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err: any) {
    console.error('[admin/sync-cf-bucket-personas] error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to sync bucket personas.' },
      { status: 500 }
    );
  }
}
