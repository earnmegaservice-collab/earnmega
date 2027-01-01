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
  if (!userId) {
    return NextResponse.json({ success: false, error: 'Missing userId' }, { status: 400 });
  }

  const nowIso = new Date().toISOString();

  // 1. Revoke refresh tokens server-side globally
  try {
    await admin.auth.admin.signOut(userId, 'global');
  } catch (err: any) {
    console.warn('[kick-session] global signOut warning:', err?.message);
  }

  // 2. Persist force_logout_at for server iat check & client polling
  const { data: updatedUser, error } = await admin
    .from('profiles')
    .update({ force_logout_at: nowIso, updated_at: nowIso })
    .eq('id', userId)
    .select('*')
    .maybeSingle();

  if (error) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }

  // 3. Fire real-time force_logout broadcast on user_control:${userId} + legacy channel
  try {
    await admin.channel(`user_control:${userId}`).send({
      type: 'broadcast',
      event: 'force_logout',
      payload: {
        userId,
        at: nowIso,
        reason: 'Your session was ended by an administrator. Please sign in again.',
      },
    });
  } catch {}
  try {
    await admin.channel('horpal_godmode_command').send({
      type: 'broadcast',
      event: 'USER_TERMINATED',
      payload: {
        userId,
        at: nowIso,
        reason: 'Your session was ended by an administrator. Please sign in again.',
      },
    });
  } catch {}

  await logAdminAudit(admin, {
    event_type: 'FORCE_LOGOUT',
    actor_email: adminUser.email || 'Admin',
    target_user: updatedUser?.email || userId,
    summary: `[KICK SESSION] Force-logged out ${updatedUser?.email || userId} across all devices`,
    metadata: { userId, force_logout_at: nowIso },
  });

  return NextResponse.json({ success: true, force_logout_at: nowIso, user: updatedUser });
}
