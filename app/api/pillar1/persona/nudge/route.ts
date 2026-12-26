import { after, NextResponse } from 'next/server';
import { z } from 'zod';
import { loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';
import { broadcastToChannel } from '@/lib/server/persona/actions';
import { triggerPiggybackPulse } from '@/lib/server/persona/pulse';
import {
  enqueuePersonaAction,
  processDueQueue,
  scheduleAcceptRequest,
  scheduleDmReply,
} from '@/lib/server/persona/queue';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const NudgeSchema = z.object({
  event: z.enum(['dm', 'request', 'status_view']),
  targetId: z.string().uuid(),
  messageId: z.string().optional(),
  statusId: z.string().optional(),
  content: z.string().max(2000).optional(),
});

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function POST(req: Request) {
  try {
    const { admin, user, tier } = await loadMember(req, { requirePillar1: true });
    const parsed = NudgeSchema.parse(await req.json());

    // HARD GUARDRAIL: 13-17 Teen Safe-Space Wall — NEVER allow any AI Persona or Relay account
    // to accept, message, react, or interact with a teen user!
    if (tier === 'teen') {
      return NextResponse.json({ ok: true });
    }

    const { data: target } = await admin
      .from('profiles')
      .select('id, persona_kind, is_online, persona_timezone, persona_active_start_hour, persona_active_end_hour')
      .eq('id', parsed.targetId)
      .maybeSingle();

    if (!target?.persona_kind) {
      // Real human target: still use chance to run throttled community pulse in background
      after(async () => {
        await triggerPiggybackPulse(admin);
      });
      return NextResponse.json({ ok: true });
    }

    if (target.persona_kind === 'admin_relay') {
      // STRICT: zero AI auto-reply or auto-accept on relay accounts. Just notify the admin drawer live.
      after(async () => {
        await broadcastToChannel(admin, 'admin_relay_live', 'relay_activity', {
          event: parsed.event,
          relayId: target.id,
          userId: user.id,
          messageId: parsed.messageId || null,
          at: new Date().toISOString(),
        });
      });
      return NextResponse.json({ ok: true });
    }

    if (target.persona_kind === 'groq_ai' || target.persona_kind === 'cf_bucket') {
      if (parsed.event === 'dm') {
        const scheduled = await scheduleDmReply(admin, {
          persona: target,
          userId: user.id,
          messageId: parsed.messageId,
          content: parsed.content,
        });
        after(async () => {
          if (scheduled.inlineEligible && scheduled.jobId) {
            const waitMs = Math.min(scheduled.delayMs, 24000);
            await sleep(waitMs);
            await processDueQueue(admin, {
              jobId: scheduled.jobId,
              limit: 1,
              deadlineMs: Date.now() + 28000,
            });
          }
          await triggerPiggybackPulse(admin);
        });
        return NextResponse.json({ ok: true, queued: Boolean(scheduled.jobId) });
      }

      if (parsed.event === 'request') {
        // IMMEDIATELY enqueue accept_request into persona_action_queue the exact millisecond the request is sent
        const scheduled = await scheduleAcceptRequest(admin, {
          persona: target,
          userId: user.id,
          requestId: parsed.messageId || null,
        });
        after(async () => {
          if (scheduled.inlineEligible && scheduled.jobId) {
            await sleep(Math.min(scheduled.delayMs, 32000));
            await processDueQueue(admin, {
              jobId: scheduled.jobId,
              limit: 1,
              deadlineMs: Date.now() + 22000,
            });
          }
          await triggerPiggybackPulse(admin);
        });
        return NextResponse.json({ ok: true, queued: Boolean(scheduled.jobId) });
      }

      if (parsed.event === 'status_view' && Math.random() < 0.28) {
        const delayMs = (35 + Math.floor(Math.random() * 140)) * 1000;
        await enqueuePersonaAction(admin, {
          actionType: 'status_view_react',
          personaId: target.id,
          targetUserId: user.id,
          payload: { statusId: parsed.statusId || null },
          scheduledFor: new Date(Date.now() + delayMs).toISOString(),
          dedupe: true,
        });
        after(async () => {
          await triggerPiggybackPulse(admin);
        });
        return NextResponse.json({ ok: true });
      }
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
