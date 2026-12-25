import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { checkSafeSpacePair, safeSpaceErrorResponse } from '@/lib/server/safeSpace';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder.supabase.co';
const supabaseServiceKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  'placeholder_service_key';
const supabase = createClient(supabaseUrl, supabaseServiceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

function isPremiumProfile(p: any): boolean {
  if (!p) return false;
  const tier = String(p.subscription_tier || '').toLowerCase();
  if (p.is_vip === true) return true;
  if (p.is_premium === true || tier === 'premium') {
    if (!p.premium_expires_at) return true;
    const exp = new Date(p.premium_expires_at).getTime();
    return Number.isNaN(exp) || exp > Date.now();
  }
  return false;
}

export async function POST(request: Request) {
  try {
    const { streamId, userId: bodyUserId } = await request.json();

    if (!streamId) {
      return NextResponse.json({ error: 'Missing streamId' }, { status: 400 });
    }

    // 1. Resolve user ID from Bearer token or request body
    let userId: string | null = null;
    const authHeader = request.headers.get('Authorization');
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.split(' ')[1];
      const { data: { user } } = await supabase.auth.getUser(token);
      if (user?.id) userId = user.id;
    }
    if (!userId && bodyUserId) userId = bodyUserId;

    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // 2. Verify stream still exists and is live
    const { data: streamRecord } = await supabase
      .from('live_streams')
      .select('id, host_id, is_live, status, host_age_tier')
      .eq('id', streamId)
      .maybeSingle();

    if (!streamRecord || streamRecord.is_live === false || streamRecord.status === 'ended') {
      return NextResponse.json(
        { error: 'This live stream has already ended.', code: 'STREAM_ENDED' },
        { status: 410 }
      );
    }

    const hostId = streamRecord.host_id;

    // 3. Host watches own stream for free
    if (hostId && hostId === userId) {
      return NextResponse.json({
        success: true,
        isHost: true,
        unlocked: true,
      });
    }

    // 4. Fetch viewer profile & enforce Safe Space isolation
    const { data: userProfile, error: profErr } = await supabase
      .from('profiles')
      .select('id, coins, coin_balance, age_tier, date_of_birth, is_premium, is_vip, subscription_tier, premium_expires_at')
      .eq('id', userId)
      .single();

    if (profErr || !userProfile) {
      return NextResponse.json({ error: 'User profile not found' }, { status: 404 });
    }

    if (hostId) {
      try {
        await checkSafeSpacePair(supabase as any, userProfile as any, hostId);
      } catch (err) {
        return safeSpaceErrorResponse(err);
      }
    }

    // 5. Premium/VIP users enter live streams without extra unlock fee
    if (isPremiumProfile(userProfile)) {
      return NextResponse.json({
        success: true,
        isPremium: true,
        unlocked: true,
      });
    }

    // 6. Check if already unlocked
    const { data: existingUnlock } = await supabase
      .from('live_stream_unlocks')
      .select('id')
      .eq('user_id', userId)
      .eq('stream_id', streamId)
      .maybeSingle();

    if (existingUnlock) {
      return NextResponse.json({
        success: true,
        alreadyUnlocked: true,
        unlocked: true,
      });
    }

    const currentCoins =
      typeof userProfile.coins === 'number'
        ? userProfile.coins
        : typeof userProfile.coin_balance === 'number'
        ? userProfile.coin_balance
        : 0;

    const STREAM_VIEW_COST = 10;
    if (currentCoins < STREAM_VIEW_COST) {
      return NextResponse.json({
        error: 'Insufficient coins',
        code: 'INSUFFICIENT_COINS',
        requiredCoins: STREAM_VIEW_COST,
        balance: currentCoins,
      }, { status: 402 });
    }

    const nextCoins = currentCoins - STREAM_VIEW_COST;

    // Deduct coins atomically
    const { error: updateErr } = await supabase
      .from('profiles')
      .update({
        coins: nextCoins,
        coin_balance: nextCoins,
      })
      .eq('id', userId);

    if (updateErr) {
      await supabase
        .from('profiles')
        .update({ coins: nextCoins })
        .eq('id', userId);
    }

    // Record in live_stream_unlocks
    await supabase
      .from('live_stream_unlocks')
      .upsert({
        user_id: userId,
        stream_id: streamId,
        coins_paid: STREAM_VIEW_COST,
      }, { onConflict: 'user_id,stream_id' });

    // Optional notification
    try {
      await supabase.from('notifications').insert({
        user_id: userId,
        type: 'TRANSACTION',
        content: `🔴 Unlocked Full Live Stream access for ${STREAM_VIEW_COST} coins.`,
      });
    } catch (_) {}

    return NextResponse.json({
      success: true,
      newBalance: nextCoins,
      unlocked: true,
    });
  } catch (err: any) {
    console.error('unlock-stream error:', err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const streamId = searchParams.get('streamId');
    let userId = searchParams.get('userId');

    const authHeader = request.headers.get('Authorization');
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.split(' ')[1];
      const { data: { user } } = await supabase.auth.getUser(token);
      if (user?.id) userId = user.id;
    }

    if (!streamId || !userId) {
      return NextResponse.json({ unlocked: false });
    }

    // Verify stream exists and is live
    const { data: streamRecord } = await supabase
      .from('live_streams')
      .select('id, host_id, is_live, status, host_age_tier')
      .eq('id', streamId)
      .maybeSingle();

    if (!streamRecord || streamRecord.is_live === false || streamRecord.status === 'ended') {
      return NextResponse.json({ unlocked: false, ended: true });
    }

    const hostId = streamRecord.host_id;
    if (hostId && hostId === userId) {
      return NextResponse.json({ unlocked: true, isHost: true });
    }

    const { data: viewerProfile } = await supabase
      .from('profiles')
      .select('id, age_tier, date_of_birth, is_premium, is_vip, subscription_tier, premium_expires_at')
      .eq('id', userId)
      .maybeSingle();

    if (viewerProfile && hostId) {
      try {
        await checkSafeSpacePair(supabase as any, viewerProfile as any, hostId);
      } catch {
        return NextResponse.json({ unlocked: false, blocked: true });
      }
    }

    if (isPremiumProfile(viewerProfile)) {
      return NextResponse.json({ unlocked: true, isPremium: true });
    }

    const { data: existingUnlock } = await supabase
      .from('live_stream_unlocks')
      .select('id')
      .eq('user_id', userId)
      .eq('stream_id', streamId)
      .maybeSingle();

    return NextResponse.json({ unlocked: Boolean(existingUnlock) });
  } catch (_) {
    return NextResponse.json({ unlocked: false });
  }
}
