import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireMasterAdmin } from '@/lib/server/adminAuth';

export const dynamic = 'force-dynamic';

const SettingsSchema = z.object({
  speed_mode: z.enum(['natural', 'fast_test']).optional(),
  enabled: z.boolean().optional(),
  enable_auto_accept: z.boolean().optional(),
  enable_typos_and_split_bubbles: z.boolean().optional(),
  enable_call_textback: z.boolean().optional(),
  enable_tapback_reactions: z.boolean().optional(),
});

export async function GET(req: Request) {
  const auth = await requireMasterAdmin(req);
  if (!auth.ok) return auth.response;
  const { admin } = auth;

  const { data } = await admin
    .from('community_engine_settings')
    .select('*')
    .eq('id', 1)
    .maybeSingle();

  return NextResponse.json({
    success: true,
    settings: data || {
      id: 1,
      enabled: true,
      speed_mode: 'natural',
      reply_speed_mode: 'natural',
      enable_auto_accept: true,
      enable_typos_and_split_bubbles: true,
      enable_call_textback: true,
      enable_tapback_reactions: true,
    },
  });
}

export async function POST(req: Request) {
  const auth = await requireMasterAdmin(req);
  if (!auth.ok) return auth.response;
  const { admin } = auth;

  try {
    const parsed = SettingsSchema.parse(await req.json());
    const updatePayload: Record<string, any> = {
      id: 1,
      updated_at: new Date().toISOString(),
    };
    if (parsed.speed_mode) {
      updatePayload.speed_mode = parsed.speed_mode;
      updatePayload.reply_speed_mode = parsed.speed_mode;
    }
    if (typeof parsed.enabled === 'boolean') updatePayload.enabled = parsed.enabled;
    if (typeof parsed.enable_auto_accept === 'boolean') {
      updatePayload.enable_auto_accept = parsed.enable_auto_accept;
    }
    if (typeof parsed.enable_typos_and_split_bubbles === 'boolean') {
      updatePayload.enable_typos_and_split_bubbles = parsed.enable_typos_and_split_bubbles;
    }
    if (typeof parsed.enable_call_textback === 'boolean') {
      updatePayload.enable_call_textback = parsed.enable_call_textback;
    }
    if (typeof parsed.enable_tapback_reactions === 'boolean') {
      updatePayload.enable_tapback_reactions = parsed.enable_tapback_reactions;
    }

    const { data, error } = await admin
      .from('community_engine_settings')
      .upsert(updatePayload, { onConflict: 'id' })
      .select('*')
      .single();

    if (error) {
      return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, settings: data });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to update engine settings.' },
      { status: 400 }
    );
  }
}
