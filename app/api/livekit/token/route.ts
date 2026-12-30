import { NextRequest, NextResponse } from 'next/server';
import { enforceLiveKitAccess, generateLiveKitToken } from '@/lib/server/livekitToken';

export const dynamic = 'force-dynamic';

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

  const canPublishOverride = hidden
    ? false
    : canPublishParam === 'false' || roleParam === 'viewer' || roleParam === 'subscriber'
    ? false
    : canPublishParam === 'true' || roleParam === 'host' || roleParam === 'cohost'
    ? true
    : !(room || '').startsWith('live_');

  const { denied } = await enforceLiveKitAccess({
    req,
    room,
    roleParam,
    canPublishOverride,
    targetUserId,
    hidden,
  });
  if (denied) return denied;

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

    const canPublishOverride = hidden
      ? false
      : body.canPublish === false || roleParam === 'viewer' || roleParam === 'subscriber'
      ? false
      : body.canPublish === true || roleParam === 'host' || roleParam === 'cohost'
      ? true
      : !String(room || '').startsWith('live_');

    const { denied } = await enforceLiveKitAccess({
      req,
      room,
      roleParam,
      canPublishOverride,
      targetUserId,
      hidden,
    });
    if (denied) return denied;

    return generateLiveKitToken({
      room,
      username,
      userId,
      avatar,
      canPublishOverride,
      hidden,
    });
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }
}
