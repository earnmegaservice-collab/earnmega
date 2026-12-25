import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireMasterAdmin } from '@/lib/server/adminAuth';
import { generatePersonaPhotosBatch } from '@/lib/server/persona/photos';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const PhotosSchema = z.object({
  limit: z.number().int().min(1).max(25).default(25),
  model: z.string().max(60).optional(),
});

export async function POST(req: Request) {
  const auth = await requireMasterAdmin(req);
  if (!auth.ok) return auth.response;
  const { admin } = auth;

  try {
    const body = await req.json().catch(() => ({}));
    const parsed = PhotosSchema.parse(body);
    const result = await generatePersonaPhotosBatch(admin, {
      limit: parsed.limit,
      model: parsed.model,
    });
    return NextResponse.json({ success: result.ok, ...result }, { status: result.ok ? 200 : 400 });
  } catch (err: any) {
    console.error('[admin/relay/photos] error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Photo generation batch failed.' },
      { status: 500 }
    );
  }
}
