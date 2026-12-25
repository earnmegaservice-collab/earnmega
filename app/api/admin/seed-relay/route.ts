import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireMasterAdmin } from '@/lib/server/adminAuth';
import { seedRelayAccountsBatch } from '@/lib/server/persona/seed';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const Schema = z.object({
  offset: z.number().int().min(0).default(0),
  limit: z.number().int().min(1).max(20).default(6),
});

export async function POST(req: Request) {
  const auth = await requireMasterAdmin(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json().catch(() => ({}));
    const parsed = Schema.parse(body);
    const result = await seedRelayAccountsBatch(auth.admin, {
      offset: parsed.offset,
      limit: parsed.limit,
    });
    return NextResponse.json({ success: true, ...result });
  } catch (err: any) {
    console.error('[admin/seed-relay] error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Relay seed batch failed.' },
      { status: 500 }
    );
  }
}
