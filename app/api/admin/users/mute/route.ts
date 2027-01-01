import { NextResponse } from 'next/server';
import { requireMasterAdmin } from '@/lib/server/adminAuth';
import { logAdminAudit } from '@/lib/server/userGuards';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const auth = await requireMasterAdmin(request);
  if (!auth.ok || !auth.admin || !auth.user) return auth.response!;
  const { admin, user: adminUser } = auth;

  const body = await request.json().catch(() => ({}));
  const userId = String(body?.userId || '').trim();
  const muted = Boolean(body?.muted);
  const hours = Math.min(720, Math.max(1, Number(body?.hours || 24)));

  if (!userId) {
    return NextResponse.json({ success: false, error: 'Missing userId' }, { status: 400 });
  }

  const mutedUntil = muted ? new Date(Date.now() + hours * 3600 * 1000).toISOString() : null;
  const { data: updatedUser, error } = await admin
    .from('profiles')
    .update({
      muted_until: mutedUntil,
      shadow_muted_until: mutedUntil,
      updated_at: new Date().toISOString(),
    })
    .eq('id', userId)
    .select('*')
    .maybeSingle();

  if (error || !updatedUser) {
    return NextResponse.json(
      { success: false, error: error?.message || 'User not found' },
      { status: error ? 500 : 404 }
    );
  }

  await logAdminAudit(admin, {
    event_type: muted ? 'USER_MUTED' : 'USER_UNMUTED',
    actor_email: adminUser.email || 'Admin',
    target_user: updatedUser.email || userId,
    summary: muted
      ? `[MUTED ${hours}H] Muted ${updatedUser.email || userId} until ${mutedUntil}`
      : `[UNMUTED] Restored messaging for ${updatedUser.email || userId}`,
    metadata: { userId, muted, hours: muted ? hours : 0, muted_until: mutedUntil },
  });

  try {
    await admin.channel('horpal_godmode_command').send({
      type: 'broadcast',
      event: 'USER_ENFORCEMENT_UPDATED',
      payload: { userId, profile: updatedUser, timestamp: Date.now() },
    });
  } catch {}

  return NextResponse.json({ success: true, muted_until: mutedUntil, user: updatedUser });
}
