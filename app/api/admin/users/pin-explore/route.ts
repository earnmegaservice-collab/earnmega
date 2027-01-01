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
  const pinned = Boolean(body?.pinned);

  if (!userId) {
    return NextResponse.json({ success: false, error: 'Missing userId' }, { status: 400 });
  }

  const nowIso = new Date().toISOString();
  const { data: updatedUser, error } = await admin
    .from('profiles')
    .update({
      explore_pinned: pinned,
      is_pinned_explore: pinned,
      explore_pinned_at: pinned ? nowIso : null,
      updated_at: nowIso,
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
    event_type: pinned ? 'EXPLORE_PINNED' : 'EXPLORE_UNPINNED',
    actor_email: adminUser.email || 'Admin',
    target_user: updatedUser.email || userId,
    summary: `[EXPLORE ${pinned ? 'PINNED' : 'UNPINNED'}] ${updatedUser.email || userId}`,
    metadata: { userId, pinned },
  });

  return NextResponse.json({ success: true, user: updatedUser });
}
