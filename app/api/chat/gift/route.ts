import { after, NextResponse } from 'next/server';
import { sendPush } from '@/lib/push/sendPush';
import {
  checkSafeSpacePair,
  loadMember,
  safeSpaceErrorResponse,
} from '@/lib/server/safeSpace';
import { checkPillarSuspension } from '@/lib/suspension';
import { spendCoinsAtomicServer } from '@/lib/server/planTier';
import {
  broadcastMany,
  broadcastToChannel,
  chatRoomChannelName,
  dmLiveChannelName,
  groupLiveChannelName,
} from '@/lib/server/persona/actions';
import { assertWalletNotFrozen } from '@/lib/server/userGuards';
import { processDueQueue, scheduleGiftThankYou } from '@/lib/server/persona/queue';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const GIFTS: Record<string, { cost: number; icon: string }> = {
  serpent: { cost: 10, icon: '🐍' },
  coffee: { cost: 10, icon: '☕' },
  rose: { cost: 50, icon: '🌹' },
  flower: { cost: 50, icon: '🌹' },
  diamond: { cost: 500, icon: '💎' },
  gem: { cost: 500, icon: '💎' },
  crown: { cost: 1000, icon: '👑' },
  galaxy: { cost: 1500, icon: '🌌' },
  sparkles: { cost: 1500, icon: '✨' },
  god_mode: { cost: 2000, icon: '⚡' },
  flame: { cost: 2000, icon: '🔥' },
};

export async function POST(req: Request) {
  try {
    const { admin: adminSupabase, user, profile: senderProfile } = await loadMember(req, {
      requirePillar1: false,
      requireOnboarded: false,
    });

    const frozenResp = await assertWalletNotFrozen(adminSupabase, user.id);
    if (frozenResp) return frozenResp;

    const body = await req.json();
    const { receiverId, roomId, giftId, giftName, giftCost, giftImage } = body;

    if ((!receiverId && !roomId) || !giftName || !giftId) {
      return NextResponse.json({ success: false, error: 'Invalid payload' }, { status: 400 });
    }

    const authenticatedUserId = user.id;

    // MODULE 9 STRICT GUARD: AI personas, Bucket users, and Relay accounts MUST NEVER send gifts!
    if (senderProfile.persona_kind || senderProfile.is_bot === true) {
      return NextResponse.json(
        {
          success: false,
          code: 'ASK_ONLY_ACCOUNT',
          error: 'This account type cannot send gifts.',
        },
        { status: 403 }
      );
    }

    const catalogEntry = GIFTS[String(giftId).toLowerCase()];
    const expectedCost =
      catalogEntry?.cost ?? (typeof giftCost === 'number' && giftCost > 0 ? Math.floor(giftCost) : undefined);
    const giftIcon = catalogEntry?.icon || '🎁';

    if (expectedCost === undefined || expectedCost <= 0) {
      return NextResponse.json({ success: false, error: 'Invalid gift type' }, { status: 400 });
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

    // ---- GROUP COIN GIFT PATH ----
    if (roomId && typeof roomId === 'string') {
      const [rpRes, rmRes, gmRes] = await Promise.all([
        adminSupabase
          .from('room_participants')
          .select('user_id, role, is_deleted')
          .eq('room_id', roomId)
          .eq('user_id', authenticatedUserId)
          .maybeSingle(),
        adminSupabase
          .from('rooms')
          .select('id, name, created_by')
          .eq('id', roomId)
          .maybeSingle(),
        adminSupabase
          .from('group_members')
          .select('user_id, role')
          .eq('group_id', roomId)
          .eq('user_id', authenticatedUserId)
          .maybeSingle(),
      ]);

      const rm = rmRes.data;
      if (!rm) {
        return NextResponse.json({ success: false, error: 'Group not found' }, { status: 404 });
      }
      const isCreator = rm.created_by === authenticatedUserId;
      const isMember =
        isCreator || (rpRes.data && rpRes.data.is_deleted !== true) || Boolean(gmRes.data);
      if (!isMember) {
        return NextResponse.json(
          { success: false, error: 'You are not a member of this group' },
          { status: 403 }
        );
      }

      const spend = await spendCoinsAtomicServer(
        adminSupabase,
        authenticatedUserId,
        expectedCost,
        `GROUP_GIFT:${giftId}`
      );
      if (!spend.success) {
        return NextResponse.json(
          {
            success: false,
            code: 'INSUFFICIENT_COINS',
            error: `You need ${expectedCost} Coins to send ${giftName}`,
            balance: spend.newBalance,
            requiredCoins: expectedCost,
          },
          { status: 402 }
        );
      }

      // Credit group owner/creator (or first other member if sender is the owner)
      let creditTargetId: string | null =
        rm.created_by && rm.created_by !== authenticatedUserId ? String(rm.created_by) : null;
      if (!creditTargetId) {
        const { data: otherPart } = await adminSupabase
          .from('room_participants')
          .select('user_id')
          .eq('room_id', roomId)
          .neq('user_id', authenticatedUserId)
          .limit(1)
          .maybeSingle();
        if (otherPart?.user_id) creditTargetId = String(otherPart.user_id);
      }

      if (creditTargetId) {
        const { data: targetProf } = await adminSupabase
          .from('profiles')
          .select('id, coins, coin_balance, coins_gifted')
          .eq('id', creditTargetId)
          .maybeSingle();
        if (targetProf) {
          const curCoins = Math.max(
            0,
            typeof targetProf.coins === 'number' ? targetProf.coins : 0,
            typeof targetProf.coin_balance === 'number' ? targetProf.coin_balance : 0
          );
          const nextCoins = curCoins + expectedCost;
          const nextGifted = (Number(targetProf.coins_gifted) || 0) + expectedCost;
          const { error: creditErr } = await adminSupabase
            .from('profiles')
            .update({ coins: nextCoins, coin_balance: nextCoins, coins_gifted: nextGifted })
            .eq('id', creditTargetId);
          if (creditErr) {
            await adminSupabase
              .from('profiles')
              .update({ coins: nextCoins })
              .eq('id', creditTargetId);
          }
        }
      }

      const messageId = crypto.randomUUID();
      const senderUsername =
        senderProfile.username || senderProfile.full_name || (senderProfile as any).name || 'Someone';
      const giftContent = `[GIFT:${giftId}:${giftName}:${expectedCost}] Sent a ${giftName} to the group (+${expectedCost} Coins)`;
      const giftMetadata = {
        giftId: String(giftId),
        giftName: String(giftName),
        giftIcon,
        giftCost: expectedCost,
        senderName: senderUsername,
        senderAvatar: senderProfile.avatar_url || null,
        isGroupGift: true,
        roomId,
      };
      const nowIso = new Date().toISOString();

      const { data: giftRow, error: msgError } = await adminSupabase
        .from('messages')
        .insert({
          id: messageId,
          sender_id: authenticatedUserId,
          receiver_id: null,
          room_id: roomId,
          content: giftContent,
          message_type: 'gift',
          metadata: giftMetadata,
          sender_name: senderUsername,
          sender_avatar: senderProfile.avatar_url || null,
          status: 'sent',
          is_read: false,
          created_at: nowIso,
        })
        .select('*')
        .single();

      const insertedGiftMsg =
        giftRow ||
        (msgError
          ? {
              id: messageId,
              sender_id: authenticatedUserId,
              receiver_id: null,
              room_id: roomId,
              content: giftContent,
              message_type: 'gift',
              metadata: giftMetadata,
              sender_name: senderUsername,
              sender_avatar: senderProfile.avatar_url || null,
              status: 'sent',
              created_at: nowIso,
            }
          : null);

      const channelTopic = groupLiveChannelName(roomId);
      await broadcastMany([
        {
          topic: channelTopic,
          event: 'new_message',
          payload: {
            id: messageId,
            messageId,
            senderId: authenticatedUserId,
            sender_id: authenticatedUserId,
            senderName: senderUsername,
            sender_name: senderUsername,
            senderAvatar: senderProfile.avatar_url || null,
            sender_avatar: senderProfile.avatar_url || null,
            receiverId: null,
            roomId,
            room_id: roomId,
            content: giftContent,
            text: giftContent,
            messageType: 'gift',
            message_type: 'gift',
            metadata: giftMetadata,
            status: 'sent',
            created_at: nowIso,
          },
        },
        {
          topic: channelTopic,
          event: 'gift_received',
          payload: {
            giftId: String(giftId),
            name: String(giftName),
            giftName: String(giftName),
            icon: giftIcon,
            cost: expectedCost,
            senderId: authenticatedUserId,
            senderName: senderUsername,
            senderAvatar: senderProfile.avatar_url || null,
            roomId,
            isGroupGift: true,
            messageId,
          },
        },
      ]).catch(() => {});

      return NextResponse.json({
        success: true,
        messageId,
        message: insertedGiftMsg,
        giftIcon,
        giftCost: expectedCost,
        senderBalance: spend.newBalance,
        senderName: senderUsername,
        senderAvatar: senderProfile.avatar_url || null,
      });
    }

    // Strict Safe-Space Wall: never allow gifting across Teen vs Adult or blocked pairs
    await checkSafeSpacePair(adminSupabase, senderProfile, receiverId);

    // 1. Atomically deduct coins from sender
    const spend = await spendCoinsAtomicServer(
      adminSupabase,
      authenticatedUserId,
      expectedCost,
      `CHAT_GIFT:${giftId}`
    );

    if (!spend.success) {
      return NextResponse.json(
        {
          success: false,
          code: 'INSUFFICIENT_COINS',
          error: `You need ${expectedCost} Coins to send ${giftName}`,
          balance: spend.newBalance,
          requiredCoins: expectedCost,
        },
        { status: 402 }
      );
    }

    const newSenderCoins = spend.newBalance;

    // 2. Credit 100% of gift coin value directly to receiver's wallet
    const { data: receiverProfile } = await adminSupabase
      .from('profiles')
      .select(
        'id, username, full_name, avatar_url, coins, coin_balance, coins_gifted, persona_kind, persona_bucket, persona_ai_provider, persona_timezone, persona_voice_profile, bio, city, region_name, country_code, country_name, job_title, hobbies, date_of_birth'
      )
      .eq('id', receiverId)
      .maybeSingle();

    let newReceiverCoins = expectedCost;
    if (receiverProfile) {
      const currentReceiverCoins = Math.max(
        0,
        typeof receiverProfile.coins === 'number' ? receiverProfile.coins : 0,
        typeof receiverProfile.coin_balance === 'number' ? receiverProfile.coin_balance : 0
      );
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

    // 3. Insert Gift Message Bubble into messages for real-time sync in both chat windows
    const messageId = crypto.randomUUID();
    const senderUsername =
      senderProfile.username || senderProfile.full_name || (senderProfile as any).name || 'Someone';
    const giftContent = `[GIFT:${giftId}:${giftName}:${expectedCost}] Sent a ${giftName} (+${expectedCost} Coins)`;
    const giftMetadata = {
      giftId: String(giftId),
      giftName: String(giftName),
      giftIcon,
      giftCost: expectedCost,
      senderName: senderUsername,
      senderAvatar: senderProfile.avatar_url || null,
    };
    const nowIso = new Date().toISOString();

    let insertedGiftMsg: any = null;
    const { data: giftRow, error: msgError } = await adminSupabase
      .from('messages')
      .insert({
        id: messageId,
        sender_id: authenticatedUserId,
        receiver_id: receiverId,
        content: giftContent,
        message_type: 'gift',
        metadata: giftMetadata,
        sender_name: senderUsername,
        sender_avatar: senderProfile.avatar_url || null,
        status: 'sent',
        is_read: false,
        created_at: nowIso,
      })
      .select('*')
      .single();

    if (giftRow) {
      insertedGiftMsg = giftRow;
    } else if (msgError) {
      const { data: fallbackRow } = await adminSupabase
        .from('messages')
        .insert({
          id: messageId,
          sender_id: authenticatedUserId,
          receiver_id: receiverId,
          content: giftContent,
          status: 'sent',
          created_at: nowIso,
        })
        .select('*')
        .single();
      insertedGiftMsg = fallbackRow || {
        id: messageId,
        sender_id: authenticatedUserId,
        receiver_id: receiverId,
        content: giftContent,
        message_type: 'gift',
        metadata: giftMetadata,
        status: 'sent',
        is_read: false,
        created_at: nowIso,
      };
    }

    // 4. MODULE 6: Insert unseen offline gift celebration row (`animation_seen_at = NULL`)
    // so if receiver is offline/backgrounded/outside HorPal, it plays immediately upon app open!
    let pendingAnimationId: string | null = null;
    try {
      const { data: pendingRow } = await adminSupabase
        .from('pending_gift_animations')
        .insert({
          recipient_id: receiverId,
          sender_id: authenticatedUserId,
          sender_name: senderUsername,
          sender_avatar: senderProfile.avatar_url || null,
          gift_id: String(giftId),
          gift_name: String(giftName),
          gift_icon: giftIcon,
          gift_image: typeof giftImage === 'string' ? giftImage : null,
          coin_value: expectedCost,
          message_id: messageId,
          source: 'chat',
          animation_seen_at: null,
        })
        .select('id')
        .single();
      pendingAnimationId = pendingRow?.id || null;
    } catch (pendingErr) {
      console.warn('[Gift API] pending_gift_animations insert warning:', pendingErr);
    }

    // 4b. Log gift coins straight into Weekly Top Gifters Leaderboard (isolated by age_tier)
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
    } catch {}

    // 5. Instant HTTP REST Realtime broadcast (~30ms) so BOTH open chat windows show the gift bubble & animation immediately!
    const giftBroadcastPayload = {
      messageId,
      pendingAnimationId,
      gift_type: {
        id: giftId,
        name: giftName,
        cost: expectedCost,
        icon: giftIcon,
        image: typeof giftImage === 'string' ? giftImage : undefined,
      },
      senderId: authenticatedUserId,
      senderName: senderUsername,
      senderAvatar: senderProfile.avatar_url || '',
      receiverId,
    };

    const msgBroadcastPayload = {
      id: insertedGiftMsg?.id || messageId,
      messageId: insertedGiftMsg?.id || messageId,
      senderId: authenticatedUserId,
      sender_id: authenticatedUserId,
      senderName: senderUsername,
      senderAvatar: senderProfile.avatar_url || '',
      receiverId,
      receiver_id: receiverId,
      content: insertedGiftMsg?.content || giftContent,
      text: insertedGiftMsg?.content || giftContent,
      messageType: 'gift',
      message_type: 'gift',
      metadata: giftMetadata,
      status: 'sent',
      created_at: insertedGiftMsg?.created_at || nowIso,
    };

    const dmLiveTopic = dmLiveChannelName(authenticatedUserId, receiverId);
    const chatRoomTopic = chatRoomChannelName(authenticatedUserId, receiverId);
    const inboxTopic = `user_inbox_${receiverId}`;

    await broadcastMany([
      { topic: dmLiveTopic, event: 'new_message', payload: msgBroadcastPayload },
      { topic: dmLiveTopic, event: 'gift_received', payload: giftBroadcastPayload },
      { topic: chatRoomTopic, event: 'new_message', payload: msgBroadcastPayload },
      { topic: chatRoomTopic, event: 'gift_received', payload: giftBroadcastPayload },
      { topic: inboxTopic, event: 'gift_received', payload: giftBroadcastPayload },
      { topic: inboxTopic, event: 'new_message', payload: msgBroadcastPayload },
    ]).catch(() => {});

    // 6. Dispatch via unified sendPush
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
          pending_animation_id: pendingAnimationId,
        },
        data: {
          senderName: senderUsername,
          senderAvatar: senderProfile.avatar_url || '',
          giftId,
          giftName,
          giftCost: expectedCost,
          messageId,
          pendingAnimationId,
        },
      });
    } catch (pushErr) {
      console.warn('[Gift API] Push dispatch non-fatal warning:', pushErr);
    }

    // 7. Living Community Hook: autonomous persona gift thank-you or relay live alert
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
      message: insertedGiftMsg,
      pendingAnimationId,
      giftId,
      giftName,
      giftIcon,
      giftCost: expectedCost,
      senderBalance: newSenderCoins,
      receiverBalance: newReceiverCoins,
      senderName: senderUsername,
      senderAvatar: senderProfile.avatar_url || null,
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
