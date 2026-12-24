import { NextResponse } from 'next/server';
import { z } from 'zod';
import { SafeSpaceError, loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';

const SafetySchema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('report'),
      targetId: z.string().uuid('Invalid user ID.'),
      reason: z.enum([
        'harassment',
        'fake_profile',
        'underage',
        'inappropriate_photos',
        'scam',
        'other',
      ]),
      details: z.string().trim().max(1000).optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal('block'),
      targetId: z.string().uuid('Invalid user ID.'),
    })
    .strict(),
  z
    .object({
      action: z.literal('unblock'),
      targetId: z.string().uuid('Invalid user ID.'),
    })
    .strict(),
]);

export async function POST(request: Request) {
  try {
    const { admin, user } = await loadMember(request, { requirePillar1: true });
    const rawBody = await request.json().catch(() => null);
    const body = SafetySchema.parse(rawBody);

    if (body.targetId === user.id) {
      throw new SafeSpaceError(400, 'SELF_ACTION', 'You cannot perform this action on yourself.');
    }

    if (body.action === 'report') {
      const sinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const { data: existing } = await admin
        .from('safety_reports')
        .select('id')
        .eq('reporter_id', user.id)
        .eq('reported_id', body.targetId)
        .eq('status', 'open')
        .gte('created_at', sinceIso)
        .limit(1);

      if (existing && existing.length > 0) {
        return NextResponse.json({ success: true, duplicate: true });
      }

      const { error } = await admin.from('safety_reports').insert({
        reporter_id: user.id,
        reported_id: body.targetId,
        reason: body.reason,
        details: body.details || null,
        status: 'open',
      });
      if (error) {
        console.error('[pillar1/safety] report error:', error.message);
        throw new SafeSpaceError(500, 'DB_ERROR', 'Could not submit report. Please try again.');
      }
      return NextResponse.json({ success: true, reported: true });
    }

    if (body.action === 'block') {
      const { error } = await admin
        .from('user_blocks')
        .upsert(
          { blocker_id: user.id, blocked_id: body.targetId },
          { onConflict: 'blocker_id,blocked_id' }
        );
      if (error) {
        console.error('[pillar1/safety] block error:', error.message);
        throw new SafeSpaceError(500, 'DB_ERROR', 'Could not block user. Please try again.');
      }
      // Best-effort mirror to legacy blocked_users table so older chat code stays in sync
      try {
        await admin
          .from('blocked_users')
          .upsert(
            { blocker_id: user.id, blocked_id: body.targetId },
            { onConflict: 'blocker_id,blocked_id' }
          );
      } catch {
        try {
          await admin
            .from('blocked_users')
            .insert({ blocker_id: user.id, blocked_id: body.targetId });
        } catch {
          /* ignore duplicate or missing legacy table */
        }
      }
      return NextResponse.json({ success: true, blocked: true });
    }

    // unblock
    await admin
      .from('user_blocks')
      .delete()
      .eq('blocker_id', user.id)
      .eq('blocked_id', body.targetId);
    try {
      await admin
        .from('blocked_users')
        .delete()
        .eq('blocker_id', user.id)
        .eq('blocked_id', body.targetId);
    } catch {
      /* ignore missing legacy table */
    }
    return NextResponse.json({ success: true, blocked: false });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
