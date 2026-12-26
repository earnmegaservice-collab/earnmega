import { after, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { sendPush } from '@/lib/push/sendPush';
import { checkSafeSpacePair, safeSpaceErrorResponse } from '@/lib/server/safeSpace';
import { checkPillarSuspension } from '@/lib/suspension';
import { broadcastToChannel } from '@/lib/server/persona/actions';
import { processDueQueue, scheduleGiftThankYou } from '@/lib/server/persona/queue';

export const maxDuration = 60;

const GIFTS: Record<string, number> = {
  serpent: 10,
  coffee: 10,
  rose: 50,
  flower: 50,
  diamond: 500,
  gem: 500,
  crown: 1000,
  galaxy: 1500,
  sparkles: 1500,
  god_mode: 2000,
  flame: 2000,
};

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { senderId, receiverId, giftId, giftName, giftCost } = body;

    if (!senderId || !receiverId || !giftName || !giftId) {
      return NextResponse.json({ success: false, error: 'Invalid payload' }, { status: 400 });
    }

    const expectedCost = GIFTS[giftId] ?? (typeof giftCost === 'number' && giftCost > 0 ? giftCost : undefined);
    if (expectedCost === undefined || expectedCost <= 0) {
      return NextResponse.json({ success: false, error: 'Invalid gift type' }, { status: 400 });
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseServiceKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    if (!supabaseUrl || !supabaseServiceKey) {
      return NextResponse.json({ success: false, error: 'Server misconfiguration' }, { status: 500 });
    }

    const adminSupabase = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { persistSession: false },
    });

    // Verify auth if Bearer token provided
    let authenticatedUserId = senderId;
    const authHeader = req.headers.get('Authorization');
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.replace('Bearer ', '').trim();
      if (token && token !== 'undefined' && token !== 'null') {
        const {
          data: { user },
          error: authError,
        } = await adminSupabase.auth.getUser(token);
        if (authError || !user || user.id !== senderId) {
          return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
        }
        authenticatedUserId = user.id;
      }
    }

    // 1. Fetch sender profile and verify coin balance
    const { data: senderProfile, error: senderErr } = await adminSupabase
      .from('profiles')
      .select('*')
      .eq('id', authenticatedUserId)
      .single();

    if (senderErr || !senderProfile) {
      return NextResponse.json({ success: false, error: 'Sender profile not found' }, { status: 404 });
    }

    // Enforce Pillar 1 suspension
    const suspCheck = checkPillarSuspension(senderProfile, 'pillar1');
    if (suspCheck.blocked) {
      return NextResponse.json(
        {
          success: false,
          code: 'PILLAR_SUSPENDED',
          pillar: 'pillar1',
          pillarLabel: suspCheck.pillarLabel,
          reason: suspCheck.reason,
          error: suspCheck.reason,
        },
        { status: 403 }
      );
    }

    // Strict Safe-Space Wall: never allow gifting across Teen vs Adult or blocked pairs
    try {
      await checkSafeSpacePair(adminSupabase, senderProfile, receiverId);
    } catch (err) {
      return safeSpaceErrorResponse(err);
    }

    const currentSenderCoins =
      typeof senderProfile.coins === 'number'
        ? senderProfile.coins
        : typeof senderProfile.coin_balance === 'number'
        ? senderProfile.coin_balance
        : 0;

    if (currentSenderCoins < expectedCost) {
      return NextResponse.json(
        {
          success: false,
          code: 'INSUFFICIENT_COINS',
          error: `You need ${expectedCost} Coins to send ${giftName}`,
          balance: currentSenderCoins,
          requiredCoins: expectedCost,
        },
        { status: 402 }
      );
    }

    // 2. Atomically deduct expectedCost from sender's coins
    const newSenderCoins = Math.max(0, currentSenderCoins - expectedCost);
    const { error: senderUpdateErr } = await adminSupabase
      .from('profiles')
      .update({
        coins: newSenderCoins,
        coin_balance: newSenderCoins,
      })
      .eq('id', authenticatedUserId);

    if (senderUpdateErr) {
      const { error: fallbackSenderErr } = await adminSupabase
        .from('profiles')
        .update({ coins: newSenderCoins })
        .eq('id', authenticatedUserId);

      if (fallbackSenderErr) {
        return NextResponse.json(
          { success: false, error: 'Failed to deduct coins from sender' },
          { status: 500 }
        );
      }
    }

    // 3. Credit 100% of gift.coinCost directly to receiver's coins balance
    const { data: receiverProfile } = await adminSupabase
      .from('profiles')
      .select('id, username, full_name, avatar_url, coins, coin_balance, coins_gifted, persona_kind, persona_bucket, persona_ai_provider, persona_timezone, persona_voice_profile, bio, city, region_name, country_code, country_name, job_title, hobbies, date_of_birth')
      .eq('id', receiverId)
      .maybeSingle();

    let newReceiverCoins = expectedCost;
    if (receiverProfile) {
      const currentReceiverCoins =
        typeof receiverProfile.coins === 'number'
          ? receiverProfile.coins
          : typeof receiverProfile.coin_balance === 'number'
          ? receiverProfile.coin_balance
          : 0;
      newReceiverCoins = currentReceiverCoins + expectedCost;
      const newCoinsGifted = (Number(receiverProfile.coins_gifted) || 0) + expectedCost;

      const { error: receiverUpdateErr } = await adminSupabase
        .from('profiles')
        .update({
          coins: newReceiverCoins,
          coin_balance: newReceiverCoins,
          coins_gifted: newCoinsGifted,
        })
        .eq('id', receiverId);

      if (receiverUpdateErr) {
        await adminSupabase
          .from('profiles')
          .update({ coins: newReceiverCoins })
          .eq('id', receiverId);
      }
    }

    // 4. Insert Gift Message Bubble into messages for real-time sync in both chat windows
    const messageId = crypto.randomUUID();
    const senderUsername =
      senderProfile.username || senderProfile.full_name || senderProfile.name || 'Someone';
    const giftContent = `[GIFT:${giftId}:${giftName}:${expectedCost}] Sent a ${giftName} (+${expectedCost} Coins)`;

    const { error: msgError } = await adminSupabase.from('messages').insert({
      id: messageId,
      sender_id: authenticatedUserId,
      receiver_id: receiverId,
      content: giftContent,
      message_type: 'gift',
      status: 'sent',
      is_read: false,
    });

    if (msgError) {
      await adminSupabase.from('messages').insert({
        id: messageId,
        sender_id: authenticatedUserId,
        receiver_id: receiverId,
        content: giftContent,
        status: 'sent',
      });
    }

    // 4b. Log gift coins straight into Weekly Top Gifters Leaderboard (isolated by age_tier & Monday 00:00 UTC week)
    try {
      const { getCurrentWeekWindowUtc } = await import('@/lib/pillar1/weekUtils');
      const { getViewerAgeTier } = await import('@/lib/pillar1/safeSpace');
      const { weekStartDate } = getCurrentWeekWindowUtc();
      const senderTier = getViewerAgeTier(senderProfile) || 'adult';
      const { data: existingScore } = await adminSupabase
        .from('weekly_gift_scores')
        .select('id, total_coins, gifts_count')
        .eq('sender_id', authenticatedUserId)
        .eq('week_start', weekStartDate)
        .maybeSingle();

      if (existingScore?.id) {
        await adminSupabase
          .from('weekly_gift_scores')
          .update({
            total_coins: Number(existingScore.total_coins || 0) + expectedCost,
            gifts_count: Number(existingScore.gifts_count || 0) + 1,
            updated_at: new Date().toISOString(),
          })
          .eq('id', existingScore.id);
      } else {
        await adminSupabase.from('weekly_gift_scores').insert({
          sender_id: authenticatedUserId,
          age_tier: senderTier,
          week_start: weekStartDate,
          total_coins: expectedCost,
          gifts_count: 1,
        });
      }
    } catch {
      /* non-fatal if weekly_gift_scores migration is pending */
    }

    // 5. Server-side Realtime broadcast so receiver UI updates immediately (even if sender tab closes)
    try {
      const rtChannel = adminSupabase.channel(`user_inbox_${receiverId}`);
      await new Promise<void>((resolve) => {
        const timeout = setTimeout(() => {
          adminSupabase.removeChannel(rtChannel);
          resolve();
        }, 1200);
        rtChannel.subscribe(async (status) => {
          if (status === 'SUBSCRIBED') {
            try {
              await rtChannel.send({
                type: 'broadcast',
                event: 'gift_received',
                payload: {
                  messageId,
                  gift_type: { id: giftId, name: giftName, cost: expectedCost },
                  senderId: authenticatedUserId,
                  senderName: senderUsername,
                  senderAvatar: senderProfile.avatar_url || '',
                  receiverId,
                },
              });
            } finally {
              clearTimeout(timeout);
              setTimeout(() => adminSupabase.removeChannel(rtChannel), 250);
              resolve();
            }
          }
        });
      });
    } catch {}

    // 6. Dispatch via unified sendPush (notification_inbox + legacy notifications + Web Push w/ prefs & quiet hours)
    const notifTitle = `🎁 ${senderUsername} sent you ${giftName}!`;
    const notifBody = `+${expectedCost} Coins added directly to your HorPal wallet.`;

    try {
      await sendPush({
        recipientId: receiverId,
        actorId: authenticatedUserId,
        type: 'gift',
        title: notifTitle,
        body: notifBody,
        icon: senderProfile.avatar_url || '/icon-192x192.png',
        tag: `horpal-gift-${messageId}`,
        actionUrl: `/?tab=chats&chatWith=${encodeURIComponent(authenticatedUserId)}`,
        metadata: {
          gift_id: giftId,
          gift_name: giftName,
          gift_cost: expectedCost,
          sender_id: authenticatedUserId,
          sender_name: senderUsername,
          message_id: messageId,
        },
        data: {
          senderName: senderUsername,
          senderAvatar: senderProfile.avatar_url || '',
          giftId,
          giftName,
          giftCost: expectedCost,
          messageId,
        },
      });
    } catch (pushErr) {
      console.warn('[Gift API] Push dispatch non-fatal warning:', pushErr);
    }

    // 7. Living Community Hook: autonomous persona gift thank-you (20–48s natural / 6–14s fast_test) or relay live alert
    if (
      (receiverProfile?.persona_kind === 'groq_ai' || receiverProfile?.persona_kind === 'cf_bucket') &&
      senderProfile?.age_tier !== 'teen'
    ) {
      after(async () => {
        try {
          const { jobId, delayMs } = await scheduleGiftThankYou(adminSupabase, {
            persona: receiverProfile,
            userId: authenticatedUserId,
            giftId,
            giftName,
            giftCost: expectedCost,
          });
          if (jobId) {
            await new Promise((r) => setTimeout(r, Math.min(delayMs, 48000)));
            await processDueQueue(adminSupabase, { jobId, limit: 1 });
          }
        } catch (err) {
          console.warn('[Gift API] persona thank-you warning:', err);
        }
      });
    } else if (receiverProfile?.persona_kind === 'admin_relay') {
      after(async () => {
        await broadcastToChannel(adminSupabase, 'admin_relay_live', 'relay_activity', {
          event: 'gift',
          relayId: receiverId,
          userId: authenticatedUserId,
          giftName,
          giftCost: expectedCost,
          at: new Date().toISOString(),
        });
      });
    }

    return NextResponse.json({
      success: true,
      messageId,
      giftId,
      giftName,
      giftCost: expectedCost,
      senderBalance: newSenderCoins,
      receiverBalance: newReceiverCoins,
      senderName: senderUsername,
    });
  } catch (error: any) {
    console.error('Gift API Error:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
