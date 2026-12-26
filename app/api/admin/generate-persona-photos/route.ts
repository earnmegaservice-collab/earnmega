import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireMasterAdmin } from '@/lib/server/adminAuth';
import {
  generatePersonaPhotosBatch,
  syncUploadedBucketPersonaPhotos,
} from '@/lib/server/persona/photos';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const PhotosSchema = z.object({
  action: z.enum(['generate', 'sync_bucket']).default('generate'),
  provider: z.enum(['auto', 'cloudflare', 'magic_hour']).default('auto'),
  limit: z.number().int().min(1).max(10).default(4),
  model: z.string().max(60).optional(),
});

export async function POST(req: Request) {
  const auth = await requireMasterAdmin(req);
  if (!auth.ok) return auth.response;
  const { admin } = auth;

  try {
    const body = await req.json().catch(() => ({}));
    const parsed = PhotosSchema.parse(body);

    if (parsed.action === 'sync_bucket') {
      const syncRes = await syncUploadedBucketPersonaPhotos(admin);
      return NextResponse.json({ success: syncRes.ok, ...syncRes });
    }

    const result = await generatePersonaPhotosBatch(admin, {
      limit: parsed.limit,
      provider: parsed.provider,
      model: parsed.model,
    });
    return NextResponse.json({ success: result.ok, ...result }, { status: result.ok ? 200 : 400 });
  } catch (err: any) {
    console.error('[admin/generate-persona-photos] error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Photo generation batch failed.' },
      { status: 500 }
    );
  }
}
