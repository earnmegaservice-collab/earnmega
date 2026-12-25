import { AccessToken } from 'livekit-server-sdk';
import { NextRequest, NextResponse } from 'next/server';
import { getAdminClient, getAuthedUser } from '@/lib/server/paywall';
import { checkSafeSpacePair, safeSpaceErrorResponse } from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

async function enforceCallSafeSpace(req: Request, room: string | null, targetUserId?: string | null) {
    if (!room || (!room.startsWith('call_') && !room.startsWith('dm_') && !room.startsWith('live_'))) return null;
    if (!req.headers.get('authorization')) return null;

    let admin;
    try {
        admin = getAdminClient();
    } catch {
        return null;
    }
    const authed = await getAuthedUser(req, admin);
    if (!authed) return null;

    const roomUuids = (room.match(UUID_RE) || []).map((u) => u.toLowerCase());
    const resolvedTarget =
        targetUserId && /^[0-9a-f-]{36}$/i.test(targetUserId)
            ? targetUserId
            : roomUuids.find((u) => u !== authed.id.toLowerCase()) || null;

    if (!resolvedTarget || resolvedTarget.toLowerCase() === authed.id.toLowerCase()) return null;

    const { data: callerProfile } = await admin
        .from('profiles')
        .select('*')
        .eq('id', authed.id)
        .maybeSingle();
    if (!callerProfile) return null;

    try {
        await checkSafeSpacePair(admin, callerProfile, resolvedTarget);
    } catch (err) {
        return safeSpaceErrorResponse(err);
    }
    return null;
}

async function generateLiveKitToken(params: {
    room: string | null;
    username: string | null;
    userId?: string | null;
    avatar?: string | null;
    canPublishOverride?: boolean;
    hidden?: boolean;
}) {
    const { room, username, userId, avatar, canPublishOverride, hidden } = params;

    if (!room) {
        return NextResponse.json({ error: 'Missing "room" parameter' }, { status: 400 });
    }
    const participantName = username || userId || `user_${Math.random().toString(36).slice(2, 8)}`;
    const participantIdentity = userId || username || participantName;

    const apiKey = process.env.LIVEKIT_API_KEY;
    const apiSecret = process.env.LIVEKIT_API_SECRET;
    const wsUrl = process.env.NEXT_PUBLIC_LIVEKIT_URL || process.env.LIVEKIT_URL;

    if (!apiKey || !apiSecret || !wsUrl) {
        console.error('[LiveKit Token API] Missing LiveKit environment variables:', {
            hasApiKey: !!apiKey,
            hasApiSecret: !!apiSecret,
            hasWsUrl: !!wsUrl,
        });
        return NextResponse.json(
            { error: 'Live streaming service is temporarily unavailable' },
            { status: 500 }
        );
    }

    try {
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
            (room.startsWith('call_') ||
                room.startsWith('dm_') ||
                room.startsWith('group_'));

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
        return NextResponse.json({
            token,
            serverUrl: wsUrl,
            wsUrl,
            url: wsUrl,
            room,
            identity: participantIdentity,
            name: participantName,
            canPublish,
        });
    } catch (err: any) {
        console.error('[Live Stream Token API] Error generating JWT:', err);
        return NextResponse.json(
            { error: 'Failed to connect to live stream' },
            { status: 500 }
        );
    }
}

export async function GET(req: NextRequest) {
    const sp = req.nextUrl.searchParams;
    const room = sp.get('room') || sp.get('room_id') || sp.get('roomName');
    const username = sp.get('username') || sp.get('name');
    const userId = sp.get('userId') || sp.get('identity') || username;
    const avatar = sp.get('avatar') || sp.get('avatarUrl');
    const targetUserId = sp.get('targetUserId');
    const roleParam = (sp.get('role') || '').toLowerCase();
    const canPublishParam = sp.get('canPublish');
    const hidden = sp.get('hidden') === 'true' || sp.get('ghost') === 'true';

    const denied = await enforceCallSafeSpace(req, room, targetUserId);
    if (denied) return denied;

    const canPublishOverride = hidden
        ? false
        : canPublishParam === 'false' || roleParam === 'viewer' || roleParam === 'subscriber'
        ? false
        : canPublishParam === 'true' || roleParam === 'host' || roleParam === 'cohost'
        ? true
        : !(room || '').startsWith('live_');

    return generateLiveKitToken({
        room,
        username,
        userId,
        avatar,
        canPublishOverride,
        hidden,
    });
}

export async function POST(req: NextRequest) {
    try {
        const body = await req.json();
        const room = body.room || body.room_id || body.roomName || null;
        const username = body.username || body.name || null;
        const userId = body.userId || body.identity || username || null;
        const avatar = body.avatar || body.avatarUrl || null;
        const targetUserId = body.targetUserId || null;
        const roleParam = String(body.role || '').toLowerCase();
        const hidden = Boolean(body.hidden || body.ghost);

        const denied = await enforceCallSafeSpace(req, room, targetUserId);
        if (denied) return denied;

        const canPublishOverride = hidden
            ? false
            : body.canPublish === false || roleParam === 'viewer' || roleParam === 'subscriber'
            ? false
            : body.canPublish === true || roleParam === 'host' || roleParam === 'cohost'
            ? true
            : !String(room || '').startsWith('live_');

        return generateLiveKitToken({
            room,
            username,
            userId,
            avatar,
            canPublishOverride,
            hidden,
        });
    } catch (err: any) {
        return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
    }
}
