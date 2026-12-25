import { after, NextResponse } from 'next/server';
import { z } from 'zod';
import { loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';
import { broadcastToChannel } from '@/lib/server/persona/actions';
import { triggerPiggybackPulse } from '@/lib/server/persona/pulse';
import { processDueQueue, scheduleDmReply } from '@/lib/server/persona/queue';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const NudgeSchema = z.object({
  event: z.enum(['dm', 'request']),
  targetId: z.string().uuid(),
  messageId: z.string().optional(),
  content: z.string().max(2000).optional(),
});

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function POST(req: Request) {
  try {
    const { admin, user } = await loadMember(req, { requirePillar1: true });
    const parsed = NudgeSchema.parse(await req.json());

    const { data: target } = await admin
      .from('profiles')
      .select('id, persona_kind, persona_timezone, persona_active_start_hour, persona_active_end_hour')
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

    if (target.persona_kind === 'groq_ai') {
      if (parsed.event === 'dm') {
        const scheduled = await scheduleDmReply(admin, {
          persona: target,
          userId: user.id,
          messageId: parsed.messageId,
          content: parsed.content,
        });
        after(async () => {
          if (scheduled.inlineEligible && scheduled.jobId) {
            await sleep(Math.min(scheduled.delayMs, 42000));
            await processDueQueue(admin, { jobId: scheduled.jobId, limit: 1 });
          }
          await triggerPiggybackPulse(admin);
        });
        return NextResponse.json({ ok: true });
      }

      if (parsed.event === 'request') {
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
