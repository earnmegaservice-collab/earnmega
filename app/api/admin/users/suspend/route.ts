import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireMasterAdmin } from '@/lib/server/adminAuth';
import {
  CONCRETE_PILLARS,
  DEFAULT_SUSPENSION_REASON,
  type SuspensionPillarKey,
} from '@/lib/suspension';

export const dynamic = 'force-dynamic';

const SuspendSchema = z.object({
  userId: z.string().uuid(),
  suspendedPillars: z
    .array(z.enum(['pillar1', 'pillar2', 'pillar3', 'pillar4', 'all']))
    .default([]),
  reason: z.string().max(1000).optional().nullable(),
  liftAll: z.boolean().optional(),
});

export async function POST(req: Request) {
  const auth = await requireMasterAdmin(req);
  if (!auth.ok) return auth.response;
  const { admin, user: adminUser } = auth;

  try {
    const parsed = SuspendSchema.parse(await req.json());
    const { userId, liftAll } = parsed;

    const { data: currentProf, error: loadErr } = await admin
      .from('profiles')
      .select('id, email, username, full_name, is_suspended, suspended_pillars')
      .eq('id', userId)
      .maybeSingle();

    if (loadErr || !currentProf) {
      return NextResponse.json({ success: false, error: 'User profile not found.' }, { status: 404 });
    }

    const rawPillars = liftAll ? [] : Array.from(new Set(parsed.suspendedPillars));
    const isAllPillars =
      rawPillars.includes('all') ||
      CONCRETE_PILLARS.every((p) => rawPillars.includes(p));

    const finalPillars: SuspensionPillarKey[] = liftAll
      ? []
      : isAllPillars
      ? ['all']
      : rawPillars;

    const isRestoring = finalPillars.length === 0;
    const cleanReason =
      parsed.reason && parsed.reason.trim().length > 0
        ? parsed.reason.trim()
        : DEFAULT_SUSPENSION_REASON;
    const nowIso = new Date().toISOString();

    const updatePayload: Record<string, any> = isRestoring
      ? {
          is_suspended: false,
          is_banned: false,
          suspended_pillars: [],
          suspension_reason: null,
          suspended_at: null,
          status: 'active',
          updated_at: nowIso,
        }
      : {
          // Only set full-account `is_suspended = true` when ALL pillars are suspended.
          // Partial pillar suspension sets `suspended_pillars = ['pillar1', ...]` while leaving other pillars accessible!
          is_suspended: isAllPillars,
          is_banned: false,
          suspended_pillars: finalPillars,
          suspension_reason: cleanReason,
          suspended_at: nowIso,
          status: isAllPillars ? 'suspended' : 'active',
          updated_at: nowIso,
        };

    const { data: updatedUser, error: updErr } = await admin
      .from('profiles')
      .update(updatePayload)
      .eq('id', userId)
      .select('*')
      .maybeSingle();

    if (updErr) {
      return NextResponse.json({ success: false, error: updErr.message }, { status: 500 });
    }

    const pillarSummary = isRestoring
      ? 'ALL ACCESS RESTORED'
      : isAllPillars
      ? 'ALL PILLARS'
      : finalPillars.join(', ').toUpperCase();

    try {
      await admin.from('admin_audit_logs').insert({
        event_type: isRestoring ? 'USER_UNSUSPENDED' : 'USER_SUSPENDED',
        actor_email: adminUser.email || 'Admin',
        target_user: updatedUser?.email || currentProf.email || userId,
        summary: isRestoring
          ? `[ACCESS RESTORED] Lifted all pillar suspensions for ${updatedUser?.email || userId}`
          : `[PILLAR SUSPENSION] Suspended ${updatedUser?.email || userId} on [${pillarSummary}] — Reason: "${cleanReason}"`,
      });

      const broadcastPayload = {
        target: userId,
        userId,
        is_suspended: updatePayload.is_suspended,
        suspended_pillars: finalPillars,
        suspension_reason: updatePayload.suspension_reason,
        suspended_at: updatePayload.suspended_at,
        profile: updatedUser,
        timestamp: Date.now(),
      };

      const ch = admin.channel('horpal_godmode_command');
      await new Promise<void>((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          resolve();
        };
        const timer = setTimeout(() => {
          admin.removeChannel(ch);
          finish();
        }, 1200);
        ch.subscribe(async (status) => {
          if (status === 'SUBSCRIBED') {
            try {
              await ch.send({
                type: 'broadcast',
                event: isRestoring ? 'ACCOUNT_RESTORED' : 'ACCOUNT_SUSPENDED',
                payload: broadcastPayload,
              });
              await ch.send({
                type: 'broadcast',
                event: 'USER_ENFORCEMENT_UPDATED',
                payload: broadcastPayload,
              });
            } finally {
              clearTimeout(timer);
              setTimeout(() => admin.removeChannel(ch), 200);
              finish();
            }
          }
        });
      });
    } catch {
      /* non-blocking audit & broadcast */
    }

    return NextResponse.json({
      success: true,
      userId,
      is_suspended: updatePayload.is_suspended,
      suspended_pillars: finalPillars,
      suspension_reason: updatePayload.suspension_reason,
      suspended_at: updatePayload.suspended_at,
      user: updatedUser,
    });
  } catch (err: any) {
    console.error('[admin/users/suspend] error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to update user suspension.' },
      { status: 400 }
    );
  }
}
