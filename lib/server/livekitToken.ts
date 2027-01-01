import { AccessToken, RoomServiceClient } from 'livekit-server-sdk';
import { NextResponse } from 'next/server';
import { getAdminClient, getAuthedUser } from '@/lib/server/paywall';
import { checkSafeSpacePair, safeSpaceErrorResponse } from '@/lib/server/safeSpace';
import { isServerProOrPremium, resolveServerPlanTier } from '@/lib/server/planTier';

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const ACTIVE_HOST_SESSION_WINDOW_MS = 6 * 60 * 60 * 1000;

export function isProductionLiveKitUrl(wsUrl: string): boolean {
  const normalized = wsUrl.trim().toLowerCase();
  if (!normalized.startsWith('wss://')) return false;
  if (
    normalized.includes('localhost') ||
    normalized.includes('127.0.0.1') ||
    normalized.includes('sandbox') ||
    normalized.includes('mock')
  ) {
    return false;
  }
  return true;
}

export async function deleteLiveKitRoomServer(roomName: string): Promise<boolean> {
  const cleanRoom = String(roomName || '').trim();
  if (!cleanRoom) return false;
  const apiKey = process.env.LIVEKIT_API_KEY?.trim();
  const apiSecret = process.env.LIVEKIT_API_SECRET?.trim();
  const wsUrl = (process.env.NEXT_PUBLIC_LIVEKIT_URL || process.env.LIVEKIT_URL || '').trim();
  if (!apiKey || !apiSecret || !wsUrl) return false;

  const httpUrl = wsUrl.replace(/^wss:\/\//i, 'https://').replace(/^ws:\/\//i, 'http://');
  try {
    const svc = new RoomServiceClient(httpUrl, apiKey, apiSecret);
    await svc.deleteRoom(cleanRoom);
    return true;
  } catch (err: any) {
    const msg = String(err?.message || err || '');
    if (/not found|does not exist|404/i.test(msg)) {
      return true;
    }
    console.warn('[deleteLiveKitRoomServer] non-fatal warning:', cleanRoom, msg);
    return false;
  }
}

function isAdminObserverProfile(profile: any, email?: string | null): boolean {
  const role = String(profile?.role || '').toLowerCase();
  const normalizedEmail = String(email || profile?.email || '').toLowerCase();
  return (
    role === 'admin' ||
    role === 'superadmin' ||
    profile?.is_admin === true ||
    normalizedEmail === 'horpalservice@gmail.com' ||
    normalizedEmail === 'earnmegaservice@gmail.com'
  );
}

/**
 * Enforces Safe Space isolation AND Live Stream server-side paywalls BEFORE
 * issuing a LiveKit JWT token:
 * - Free plan Go Live: requires active paid live_host_sessions row (20 coins)
 * - Free plan Watch Live: requires live_stream_unlocks row (10 coins)
 * - Pro & Premium: completely FREE (0 coins) for both Go Live and Watch Live
 */
export async function enforceLiveKitAccess(params: {
  req: Request;
  room: string | null;
  roleParam: string;
  canPublishOverride: boolean;
  targetUserId?: string | null;
  hidden?: boolean;
}): Promise<{ denied: NextResponse | null; verifiedUserId?: string | null; verifiedProfile?: any }> {
  const { req, room, roleParam, canPublishOverride, targetUserId, hidden } = params;
  if (!room) {
    return { denied: NextResponse.json({ error: 'Missing "room" parameter' }, { status: 400 }) };
  }

  const isLiveBroadcastRoom = room.startsWith('live_');
  const isCallRoom = room.startsWith('call_') || room.startsWith('dm_') || room.startsWith('group_');

  if (!isLiveBroadcastRoom && !isCallRoom) {
    return { denied: null };
  }

  let admin;
  try {
    admin = getAdminClient();
  } catch {
    return {
      denied: NextResponse.json(
        { error: 'Live streaming authentication service unavailable' },
        { status: 503 }
      ),
    };
  }

  const authed = await getAuthedUser(req, admin);

  if (isLiveBroadcastRoom && !authed) {
    return {
      denied: NextResponse.json(
        { error: 'Please sign in before connecting to HorPal Live.' },
        { status: 401 }
      ),
    };
  }

  if (!authed) {
    return { denied: null };
  }

  const { data: callerProfile } = await admin
    .from('profiles')
    .select('*')
    .eq('id', authed.id)
    .maybeSingle();

  if (!callerProfile) {
    if (isLiveBroadcastRoom) {
      return {
        denied: NextResponse.json({ error: 'User profile not found.' }, { status: 404 }),
      };
    }
    return { denied: null, verifiedUserId: authed.id };
  }

  const isAdmin = isAdminObserverProfile(callerProfile, authed.email);

  // 1. Safe Space & Group membership check for calls and live rooms
  const isGroupCallRoom = room.startsWith('call_group_') || room.startsWith('group_');
  const isDirectUuidCallRoom = room.startsWith('call_') && !room.startsWith('call_dm_') && !isGroupCallRoom;

  if (!isAdmin && isGroupCallRoom) {
    const groupId = room.replace(/^(call_group_|group_)/, '');
    if (groupId && /^[0-9a-f-]{36}$/i.test(groupId)) {
      const [rpCheck, rmCheck, gmCheck, grpCheck] = await Promise.allSettled([
        admin.from('room_participants').select('room_id').eq('room_id', groupId).eq('user_id', authed.id).maybeSingle(),
        admin.from('rooms').select('id').eq('id', groupId).eq('created_by', authed.id).maybeSingle(),
        admin.from('group_members').select('group_id').eq('group_id', groupId).eq('user_id', authed.id).maybeSingle(),
        admin.from('groups').select('id').eq('id', groupId).eq('created_by', authed.id).maybeSingle(),
      ]);
      const isMember =
        (rpCheck.status === 'fulfilled' && Boolean(rpCheck.value.data)) ||
        (rmCheck.status === 'fulfilled' && Boolean(rmCheck.value.data)) ||
        (gmCheck.status === 'fulfilled' && Boolean(gmCheck.value.data)) ||
        (grpCheck.status === 'fulfilled' && Boolean(grpCheck.value.data));

      // Also permit if user is listed on an active call_sessions row for this group
      let inActiveGroupCall = false;
      if (!isMember) {
        const { data: cs } = await admin
          .from('call_sessions')
          .select('caller_id, participant_ids')
          .or(`room_id.eq.${room},room_name.eq.${room}`)
          .in('status', ['ringing', 'accepted'])
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (cs) {
          inActiveGroupCall =
            cs.caller_id === authed.id ||
            (Array.isArray(cs.participant_ids) && cs.participant_ids.includes(authed.id));
        }
      }

      if (!isMember && !inActiveGroupCall) {
        return {
          denied: NextResponse.json(
            { error: 'You are not a member of this group call.' },
            { status: 403 }
          ),
        };
      }
    }
  } else if (!isAdmin && isDirectUuidCallRoom) {
    // Look up actual peer from call_sessions instead of treating callId UUID as a profiles.id!
    let resolvedTarget: string | null =
      targetUserId && /^[0-9a-f-]{36}$/i.test(targetUserId) ? targetUserId : null;
    let isGroupSession = false;

    const { data: callRow } = await admin
      .from('call_sessions')
      .select('caller_id, callee_id, receiver_id, is_group, group_id, participant_ids')
      .or(`room_name.eq.${room},room_id.eq.${room}`)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (callRow) {
      if (callRow.is_group) {
        isGroupSession = true;
      } else if (!resolvedTarget) {
        const callerId = String(callRow.caller_id || '');
        const peerId = String(callRow.callee_id || callRow.receiver_id || '');
        resolvedTarget =
          callerId.toLowerCase() === authed.id.toLowerCase() ? peerId || null : callerId || null;
      }
    }

    if (!isGroupSession && resolvedTarget && resolvedTarget.toLowerCase() !== authed.id.toLowerCase()) {
      try {
        await checkSafeSpacePair(admin, callerProfile, resolvedTarget);
      } catch (err) {
        return { denied: safeSpaceErrorResponse(err) };
      }
    }
  } else if (!isAdmin) {
    // call_dm_<uid1>_<uid2> and live_<hostId>
    const roomUuids = (room.match(UUID_RE) || []).map((u) => u.toLowerCase());
    const resolvedTarget =
      targetUserId && /^[0-9a-f-]{36}$/i.test(targetUserId)
        ? targetUserId
        : roomUuids.find((u) => u !== authed.id.toLowerCase()) || null;

    if (resolvedTarget && resolvedTarget.toLowerCase() !== authed.id.toLowerCase()) {
      try {
        await checkSafeSpacePair(admin, callerProfile, resolvedTarget);
      } catch (err) {
        return { denied: safeSpaceErrorResponse(err) };
      }
    }
  }

  // 2. Server-enforced Live paywalls for live_* rooms BEFORE minting token
  if (isLiveBroadcastRoom && !isAdmin) {
    const isFreeUnlimited = isServerProOrPremium(callerProfile);
    const planTier = resolveServerPlanTier(callerProfile);
    const expectedOwnRoom = `live_${authed.id}`;
    const isHostRequest =
      !hidden && (roleParam === 'host' || (canPublishOverride && roleParam !== 'cohost'));

    if (isHostRequest) {
      if (room !== expectedOwnRoom) {
        return {
          denied: NextResponse.json(
            { error: 'You can only broadcast inside your own Live room.' },
            { status: 403 }
          ),
        };
      }

      if (!isFreeUnlimited) {
        const activeWindowIso = new Date(Date.now() - ACTIVE_HOST_SESSION_WINDOW_MS).toISOString();
        const { data: hostSession } = await admin
          .from('live_host_sessions')
          .select('id')
          .eq('host_id', authed.id)
          .eq('room_name', room)
          .is('ended_at', null)
          .gte('created_at', activeWindowIso)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (!hostSession) {
          return {
            denied: NextResponse.json(
              {
                error: 'Going Live requires 20 coins or a Pro/Premium plan.',
                code: 'LIVE_HOST_PAYMENT_REQUIRED',
                requiredCoins: 20,
                planTier,
              },
              { status: 402 }
            ),
          };
        }
      }
    } else if (!hidden) {
      const hostIdFromRoom = room.replace(/^live_/, '');
      const isCohostRequest = roleParam === 'cohost' && canPublishOverride;

      // Always verify non-host caller isn't blocked or muted when upgrading to co-host publisher
      if (hostIdFromRoom !== authed.id) {
        const { data: activeStream } = await admin
          .from('live_streams')
          .select('id, host_id, is_live, status, active_guest_id')
          .or(`room_id.eq.${room},livekit_room_name.eq.${room}`)
          .eq('is_live', true)
          .order('started_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (activeStream && activeStream.host_id !== authed.id) {
          if (!isFreeUnlimited) {
            const { data: unlock } = await admin
              .from('live_stream_unlocks')
              .select('id')
              .eq('user_id', authed.id)
              .eq('stream_id', activeStream.id)
              .maybeSingle();

            if (!unlock) {
              return {
                denied: NextResponse.json(
                  {
                    error: 'Watching Live requires 10 coins or a Pro/Premium plan.',
                    code: 'LIVE_VIEWER_PAYMENT_REQUIRED',
                    requiredCoins: 10,
                    streamId: activeStream.id,
                    planTier,
                  },
                  { status: 402 }
                ),
              };
            }
          }

          if (isCohostRequest) {
            const { data: modRows } = await admin
              .from('live_stream_moderation')
              .select('action')
              .eq('stream_id', activeStream.id)
              .eq('user_id', authed.id);

            const hasBlock = (modRows || []).some((r: any) => r.action === 'block');
            const hasMute = (modRows || []).some((r: any) => r.action === 'mute');
            if (hasBlock || hasMute) {
              return {
                denied: NextResponse.json(
                  {
                    error: hasBlock
                      ? "You've been blocked by the host from this live."
                      : 'You are muted by the host in this live.',
                    code: hasBlock ? 'BLOCKED_FROM_LIVE' : 'MUTED_IN_LIVE',
                  },
                  { status: 403 }
                ),
              };
            }

            const isActiveGuest = activeStream.active_guest_id === authed.id;
            let hasAcceptedReq = false;
            if (!isActiveGuest) {
              const { data: reqRow } = await admin
                .from('live_guest_requests')
                .select('id, status')
                .eq('stream_id', activeStream.id)
                .eq('user_id', authed.id)
                .eq('status', 'accepted')
                .limit(1)
                .maybeSingle();
              hasAcceptedReq = Boolean(reqRow);
            }

            if (!isActiveGuest && !hasAcceptedReq) {
              return {
                denied: NextResponse.json(
                  {
                    error: 'Host approval is required before publishing audio or video.',
                    code: 'COHOST_NOT_APPROVED',
                  },
                  { status: 403 }
                ),
              };
            }
          }
        }
      }
    }
  }

  return { denied: null, verifiedUserId: authed.id, verifiedProfile: callerProfile };
}

export async function mintLiveKitTokenPayload(params: {
  room: string;
  username: string | null;
  userId?: string | null;
  avatar?: string | null;
  canPublishOverride?: boolean;
  hidden?: boolean;
}): Promise<{
  token: string;
  serverUrl: string;
  wsUrl: string;
  url: string;
  room: string;
  identity: string;
  name: string;
  canPublish: boolean;
  production: true;
} | null> {
  const { room, username, userId, avatar, canPublishOverride, hidden } = params;
  if (!room) return null;

  const participantName = username || userId || `user_${Math.random().toString(36).slice(2, 8)}`;
  const participantIdentity = userId || username || participantName;

  const apiKey = process.env.LIVEKIT_API_KEY?.trim();
  const apiSecret = process.env.LIVEKIT_API_SECRET?.trim();
  const wsUrl = (process.env.NEXT_PUBLIC_LIVEKIT_URL || process.env.LIVEKIT_URL || '').trim();

  if (!apiKey || !apiSecret || !wsUrl || !isProductionLiveKitUrl(wsUrl)) {
    console.error('[LiveKit Token API] Missing or non-production LiveKit configuration:', {
      hasApiKey: !!apiKey,
      hasApiSecret: !!apiSecret,
      wsUrlValid: !!wsUrl && isProductionLiveKitUrl(wsUrl),
    });
    return null;
  }

  const metadata = JSON.stringify({
    userId: participantIdentity,
    username: participantName,
    avatar: avatar || '',
  });

  const at = new AccessToken(apiKey, apiSecret, {
    identity: participantIdentity,
    name: participantName,
    metadata,
    ttl: '6h',
  });

  const isLiveBroadcastRoom = room.startsWith('live_');
  const isCallRoom =
    !hidden &&
    (room.startsWith('call_') || room.startsWith('dm_') || room.startsWith('group_'));

  const canPublish = hidden
    ? false
    : isCallRoom
    ? true
    : isLiveBroadcastRoom
    ? canPublishOverride === true
    : canPublishOverride !== false;

  at.addGrant({
    room,
    roomJoin: true,
    canPublish,
    canSubscribe: true,
    canPublishData: !hidden,
    hidden: Boolean(hidden),
  });

  const token = await at.toJwt();
  return {
    token,
    serverUrl: wsUrl,
    wsUrl,
    url: wsUrl,
    room,
    identity: participantIdentity,
    name: participantName,
    canPublish,
    production: true,
  };
}

export async function generateLiveKitToken(params: {
  room: string | null;
  username: string | null;
  userId?: string | null;
  avatar?: string | null;
  canPublishOverride?: boolean;
  hidden?: boolean;
}) {
  const { room } = params;

  if (!room) {
    return NextResponse.json({ error: 'Missing "room" parameter' }, { status: 400 });
  }

  try {
    const payload = await mintLiveKitTokenPayload({ ...params, room });
    if (!payload) {
      return NextResponse.json(
        { error: 'Production live streaming service is temporarily unavailable' },
        { status: 500 }
      );
    }
    return NextResponse.json(payload);
  } catch (err: any) {
    console.error('[Live Stream Token API] Error generating JWT:', err);
    return NextResponse.json(
      { error: 'Failed to connect to live stream' },
      { status: 500 }
    );
  }
}
