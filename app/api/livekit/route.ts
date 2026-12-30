import { NextRequest, NextResponse } from 'next/server';
import { enforceLiveKitAccess, generateLiveKitToken } from '@/lib/server/livekitToken';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const room = sp.get('room') || sp.get('room_id') || sp.get('roomName');
  const username = sp.get('username') || sp.get('name');
  const userId = sp.get('userId') || sp.get('identity') || username;
  const avatar = sp.get('avatar') || sp.get('avatarUrl');
  const isCreatorParam = sp.get('isCreator');
  const roleParam = (
    sp.get('role') ||
    (isCreatorParam === 'true' ? 'host' : isCreatorParam === 'false' ? 'viewer' : '')
  ).toLowerCase();

  const isCallRoom = Boolean(
    room && (room.startsWith('call_') || room.startsWith('dm_') || room.startsWith('group_'))
  );
  const canPublishOverride =
    isCallRoom || isCreatorParam === 'true' || roleParam === 'host' || roleParam === 'cohost';

  const { denied } = await enforceLiveKitAccess({
    req,
    room,
    roleParam,
    canPublishOverride,
    targetUserId: sp.get('targetUserId'),
  });
  if (denied) return denied;

  return generateLiveKitToken({
    room,
    username,
    userId,
    avatar,
    canPublishOverride,
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const room = body.room || body.room_id || body.roomName || null;
    const username = body.username || body.name || null;
    const userId = body.userId || body.identity || username || null;
    const avatar = body.avatar || body.avatarUrl || null;
    const roleParam = String(body.role || '').toLowerCase();
    const isCallRoom = Boolean(
      room && (room.startsWith('call_') || room.startsWith('dm_') || room.startsWith('group_'))
    );
    const canPublishOverride =
      isCallRoom || body.canPublish === true || roleParam === 'host' || roleParam === 'cohost';

    const { denied } = await enforceLiveKitAccess({
      req,
      room,
      roleParam,
      canPublishOverride,
      targetUserId: body.targetUserId || null,
    });
    if (denied) return denied;

    return generateLiveKitToken({
      room,
      username,
      userId,
      avatar,
      canPublishOverride,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to generate token' },
      { status: 500 }
    );
  }
}
