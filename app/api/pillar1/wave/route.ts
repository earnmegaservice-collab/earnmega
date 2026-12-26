import { after, NextResponse } from 'next/server';
import { z } from 'zod';
import { sendPush } from '@/lib/push/sendPush';
import { enqueuePersonaAction } from '@/lib/server/persona/queue';
import { triggerPiggybackPulse } from '@/lib/server/persona/pulse';
import {
  SafeSpaceError,
  checkSafeSpacePair,
  loadMember,
  safeSpaceErrorResponse,
} from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';

const WaveSchema = z.object({
  targetId: z.string().uuid(),
});

export async function POST(request: Request) {
  try {
    const { admin, user, profile, tier } = await loadMember(request, {
      requirePillar1: true,
      requireOnboarded: false,
    });

    const { targetId } = WaveSchema.parse(await request.json().catch(() => ({})));
    if (targetId === user.id) {
      throw new SafeSpaceError(400, 'SELF_WAVE', 'You cannot wave at yourself.');
    }

    // Strict Safe-Space Wall: 13-17 teen can NEVER wave at 18+ or AI/Relay
    const target = await checkSafeSpacePair(admin, profile, targetId);
    if (!target) {
      throw new SafeSpaceError(404, 'TARGET_NOT_FOUND', 'Member not found.');
    }

    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const since1h = new Date(Date.now() - 60 * 60 * 1000).toISOString();

    // Anti-spam rate limits: 1 wave per recipient per 24h & max 30 waves per hour
    const [existingWaveRes, hourlyCountRes] = await Promise.all([
      admin
        .from('profile_waves')
        .select('id')
        .eq('sender_id', user.id)
        .eq('recipient_id', targetId)
        .gte('created_at', since24h)
        .limit(1)
        .maybeSingle(),
      admin
        .from('profile_waves')
        .select('id', { count: 'exact', head: true })
        .eq('sender_id', user.id)
        .gte('created_at', since1h),
    ]);

    if (existingWaveRes.data?.id) {
      return NextResponse.json(
        {
          success: false,
          code: 'ALREADY_WAVED',
          error: 'You already waved at them today! Give them a moment to reply.',
        },
        { status: 429 }
      );
    }

    if ((hourlyCountRes.count || 0) >= 30) {
      return NextResponse.json(
        {
          success: false,
          code: 'RATE_LIMITED',
          error: 'Wave cooldown active — slow down a bit and try again shortly.',
        },
        { status: 429 }
      );
    }

    const { error: insErr } = await admin.from('profile_waves').insert({
      sender_id: user.id,
      recipient_id: targetId,
    });

    if (insErr && insErr.code !== '42P01' && insErr.code !== 'PGRST205') {
      throw insErr;
    }

    const senderName = profile.full_name || profile.username || 'Someone';

    // Real VAPID Web Push + unified notification_inbox entry
    await sendPush({
      recipientId: targetId,
      actorId: user.id,
      type: 'wave',
      inboxType: 'wave',
      title: `👋 ${senderName} waved at you on HorPal!`,
      body: 'Tap to check out their profile and say hello.',
      icon: profile.avatar_url || '/icon-192x192.png',
      tag: `horpal-wave-${user.id}-${targetId}`,
      actionUrl: `/?tab=explore`,
      metadata: {
        sender_id: user.id,
        sender_name: senderName,
        sender_avatar: profile.avatar_url || null,
      },
    }).catch(() => {});

    // If a real Adult user waves at an autonomous AI persona (`groq_ai` or `cf_bucket`), queue a natural wave-back / opening DM 1-5 mins later
    if (
      tier === 'adult' &&
      !profile.persona_kind &&
      (target.persona_kind === 'groq_ai' || target.persona_kind === 'cf_bucket')
    ) {
      const delayMs = (60 + Math.floor(Math.random() * 240)) * 1000; // 1–5 minutes
      const scheduledFor = new Date(Date.now() + delayMs).toISOString();
      after(async () => {
        try {
          await enqueuePersonaAction(admin, {
            actionType: 'wave_reply',
            personaId: target.id,
            targetUserId: user.id,
            payload: { senderName },
            scheduledFor,
            dedupe: true,
          });
          await triggerPiggybackPulse(admin);
        } catch (err) {
          console.warn('[wave] persona wave-back enqueue warning:', err);
        }
      });
    }

    return NextResponse.json({
      success: true,
      message: `👋 Waved at ${target.full_name || target.username || 'Member'}!`,
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
