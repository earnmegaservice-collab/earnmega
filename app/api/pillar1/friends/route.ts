import { NextResponse } from 'next/server';
import { getViewerAgeTier } from '@/lib/pillar1/safeSpace';
import { getChatListContacts } from '@/lib/server/chatContacts';
import {
  AI_FRIENDS_BOT_ID,
  SUPPORT_BOT_ID,
  loadMember,
  safeSpaceErrorResponse,
} from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/**
 * Returns ALL active 1-on-1 Chat List contacts for the signed-in user
 * (real users, Bucket Users, personas, Relay accounts for adults;
 * strictly real 13-17 peers for teens via the Safe-Space Wall).
 * Excludes ONLY system AI Friends & Support bots.
 */
export async function GET(req: Request) {
  try {
    const { admin, user, profile } = await loadMember(req, {
      requirePillar1: false,
      requireOnboarded: false,
    });

    const tier = getViewerAgeTier(profile);
    const contacts = await getChatListContacts(admin, user.id, tier);

    const eligibleIds = contacts
      .map((c) => c.id)
      .filter((id) => id && id !== user.id && id !== AI_FRIENDS_BOT_ID && id !== SUPPORT_BOT_ID);

    if (eligibleIds.length === 0) {
      return NextResponse.json({
        success: true,
        friends: [],
        meta: { total: 0, viewer_tier: tier },
      });
    }

    // Enrich with presence / badges / subscription tier fields for polished pickers
    const { data: extraRows } = await admin
      .from('profiles')
      .select(
        'id, is_online, last_seen_at, subscription_tier, plan_tier, is_verified, is_face_verified, is_vip, is_premium, coins_gifted, created_at'
      )
      .in('id', eligibleIds);

    const extraMap = new Map<string, any>();
    for (const row of extraRows || []) {
      extraMap.set(String((row as any).id), row);
    }

    const nowMs = Date.now();
    const friends = contacts
      .filter((c) => c.id !== user.id && c.id !== AI_FRIENDS_BOT_ID && c.id !== SUPPORT_BOT_ID)
      .map((c) => {
        const extra = extraMap.get(c.id) || {};
        const lastSeenMs = extra.last_seen_at ? new Date(extra.last_seen_at).getTime() : 0;
        const isOnline =
          Boolean(extra.is_online) || (lastSeenMs > 0 && nowMs - lastSeenMs < 5 * 60 * 1000);
        const displayName = c.full_name || c.username || 'Member';
        const username = c.username || c.full_name || 'member';
        const subTier = String(extra.subscription_tier || extra.plan_tier || 'free').toLowerCase();
        const isVip = Boolean(extra.is_vip) || subTier === 'vip';
        const isPremium = Boolean(extra.is_premium) || subTier === 'premium';
        const tierLabel = isVip ? 'VIP' : isPremium ? 'PREMIUM' : subTier === 'pro' ? 'PRO' : 'FREE';

        // Never surface robot/svg/dicebear avatars
        const rawAvatar = typeof c.avatar_url === 'string' ? c.avatar_url.trim() : '';
        const cleanAvatar =
          rawAvatar && !/bottts|robot|dicebear|\.svg(\?|$)/i.test(rawAvatar) ? rawAvatar : null;

        return {
          id: c.id,
          username,
          full_name: c.full_name || null,
          name: displayName,
          avatar_url: cleanAvatar,
          avatarUrl: cleanAvatar,
          avatarInitials: displayName.substring(0, 2).toUpperCase(),
          bio: c.bio || '',
          city: c.city || null,
          country_name: c.country_name || null,
          is_online: isOnline,
          isOnline,
          last_seen_at: extra.last_seen_at || null,
          subscription_tier: subTier,
          tier: tierLabel,
          is_verified: Boolean(extra.is_verified || extra.is_face_verified),
          is_face_verified: Boolean(extra.is_face_verified),
          isVerified: Boolean(extra.is_verified || extra.is_face_verified),
          is_vip: isVip,
          is_premium: isPremium,
          coins_gifted: Number(extra.coins_gifted || 0),
          joinDate: extra.created_at
            ? new Date(extra.created_at).toLocaleDateString()
            : 'Member',
          isSelf: false,
        };
      })
      .sort((a, b) => {
        if (a.is_online !== b.is_online) return a.is_online ? -1 : 1;
        return a.name.localeCompare(b.name);
      });

    return NextResponse.json({
      success: true,
      friends,
      meta: { total: friends.length, viewer_tier: tier },
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
