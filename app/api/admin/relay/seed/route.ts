import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireMasterAdmin } from '@/lib/server/adminAuth';
import { seedPersonasBatch, seedRelayAccountsBatch } from '@/lib/server/persona/seed';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const SeedSchema = z.object({
  kind: z.enum(['groq_ai', 'admin_relay']),
  offset: z.number().int().min(0).default(0),
  limit: z.number().int().min(1).max(60).default(40),
});

export async function POST(req: Request) {
  const auth = await requireMasterAdmin(req);
  if (!auth.ok) return auth.response;
  const { admin } = auth;

  try {
    const parsed = SeedSchema.parse(await req.json());
    const result =
      parsed.kind === 'groq_ai'
        ? await seedPersonasBatch(admin, { offset: parsed.offset, limit: parsed.limit })
        : await seedRelayAccountsBatch(admin, { offset: parsed.offset, limit: parsed.limit });

    return NextResponse.json({ success: true, ...result });
  } catch (err: any) {
    console.error('[admin/relay/seed] error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Seed batch failed.' },
      { status: 500 }
    );
  }
}
