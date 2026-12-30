import { NextResponse } from 'next/server';
import { getChatListContacts } from '@/lib/server/chatContacts';
import { ensureDailyAiStatusesForPersonas, getUtcDailyKey } from '@/lib/server/persona/dailyStatus';
import { isServerProOrPremium, resolveServerPlanTier } from '@/lib/server/planTier';
import { loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';
import { extractProfilePhotos } from '@/utils/profilePhotos';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function GET(request: Request) {
  try {
    const { admin, user, profile, tier } = await loadMember(request, {
      requirePillar1: true,
      requireOnboarded: false,
    });

    const planTier = resolveServerPlanTier(profile);
    const isFreeUnlimited = isServerProOrPremium(profile);
    const todayKey = getUtcDailyKey();

    // 1. Resolve ONLY the user's active chat-list contacts (1-on-1 conversations/matches), Safe-Space isolated
    const contacts = await getChatListContacts(admin, user.id, tier);

    // 2. For adult users, guarantee every AI persona in their chat list has today's fresh active status
    if (tier !== 'teen' && contacts.length > 0) {
      await ensureDailyAiStatusesForPersonas(admin, contacts);
    }

    const allowedOwnerIds = [user.id, ...contacts.map((c) => c.id)];
    const profileMap = new Map<string, any>();
    profileMap.set(user.id, profile);
    for (const c of contacts) {
      profileMap.set(c.id, c);
    }

    const nowIso = new Date().toISOString();
    const twentyFourHoursAgoIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

    const [statusesRes, unlocksRes, mutesRes] = await Promise.all([
      admin
        .from('statuses')
        .select(
          'id, user_id, media_url, media_type, text_content, caption, background_gradient, bg_color, age_tier, expires_at, created_at, daily_key, is_daily_ai'
        )
        .in('user_id', allowedOwnerIds)
        .or(`expires_at.gt.${nowIso},and(expires_at.is.null,created_at.gt.${twentyFourHoursAgoIso})`)
        .order('created_at', { ascending: true }),
      isFreeUnlimited
        ? Promise.resolve({ data: [] as any[] })
        : admin
            .from('status_unlocks')
            .select('status_owner_id, status_id')
            .eq('user_id', user.id)
            .eq('unlocked_date', todayKey),
      admin
        .from('status_mutes')
        .select('muted_id')
        .eq('muter_id', user.id)
        .then((r) => r.data || [], () => []),
    ]);

    if (statusesRes.error) {
      console.error('[api/pillar1/statuses] query error:', statusesRes.error);
      return NextResponse.json(
        { success: false, error: 'Could not load statuses.' },
        { status: 500 }
      );
    }

    const activeRows = (statusesRes.data || []).filter((s: any) => {
      if (s.expires_at && new Date(s.expires_at).getTime() <= Date.now()) return false;
      // Only show today's daily AI status (avoid stacking yesterday's overlapping buffer row)
      if (s.is_daily_ai && s.daily_key && s.daily_key !== todayKey) return false;
      return true;
    });

    // Fetch accurate unique viewer counts via viewer_id
    const viewCountsMap = new Map<string, number>();
    const statusIds = activeRows.map((s: any) => s.id);
    if (statusIds.length > 0) {
      const { data: viewsData } = await admin
        .from('status_views')
        .select('status_id, viewer_id')
        .in('status_id', statusIds);

      const tracker = new Map<string, Set<string>>();
      for (const v of (viewsData || []) as any[]) {
        if (!v?.status_id || !v?.viewer_id) continue;
        if (!tracker.has(v.status_id)) tracker.set(v.status_id, new Set());
        tracker.get(v.status_id)!.add(String(v.viewer_id));
      }
      tracker.forEach((set, sid) => viewCountsMap.set(sid, set.size));
    }

    const unlockedOwnerIds = new Set<string>([user.id]);
    const unlockedStatusIds = new Set<string>();
    for (const u of (unlocksRes.data || []) as any[]) {
      if (u.status_owner_id) unlockedOwnerIds.add(String(u.status_owner_id));
      if (u.status_id) unlockedStatusIds.add(String(u.status_id));
    }

    const mutedUserIds = ((mutesRes || []) as any[])
      .map((m) => String(m.muted_id || ''))
      .filter(Boolean);

    const groupsMap = new Map<string, any>();
    for (const status of activeRows as any[]) {
      const ownerId = String(status.user_id);
      const ownerProf = profileMap.get(ownerId);
      if (!ownerProf) continue;

      const photos = extractProfilePhotos(ownerProf);
      const resolvedAvatar = ownerProf.avatar_url || photos[0] || '';
      const resolvedUsername =
        ownerId === user.id
          ? ownerProf.username || ownerProf.full_name || 'Me'
          : ownerProf.username || ownerProf.full_name || 'Member';

      const normalizedProfile = {
        id: ownerId,
        username: resolvedUsername,
        avatar_url: resolvedAvatar,
        avatarUrl: resolvedAvatar,
        city: ownerProf.city || null,
        country_name: ownerProf.country_name || null,
      };

      const enrichedStatus = {
        ...status,
        userId: ownerId,
        username: resolvedUsername,
        avatarUrl: resolvedAvatar,
        mediaUrl: status.media_url,
        mediaType: status.media_type || (status.media_url ? 'image' : 'text'),
        backgroundGradient: status.background_gradient || undefined,
        caption: status.caption || status.text_content || '',
        textContent: status.text_content || status.caption || '',
        viewsCount: viewCountsMap.get(status.id) || 0,
        isOwner: ownerId === user.id,
        profiles: normalizedProfile,
      };

      if (!groupsMap.has(ownerId)) {
        groupsMap.set(ownerId, {
          userId: ownerId,
          profile: normalizedProfile,
          statuses: [],
          latestUpdate: status.created_at,
          totalViews: 0,
          isUnlocked:
            ownerId === user.id || isFreeUnlimited || unlockedOwnerIds.has(ownerId),
        });
      }

      const grp = groupsMap.get(ownerId);
      grp.statuses.push(enrichedStatus);
      grp.latestUpdate = status.created_at;
      grp.totalViews += enrichedStatus.viewsCount;
      if (unlockedStatusIds.has(String(status.id))) {
        grp.isUnlocked = true;
      }
    }

    const groups = Array.from(groupsMap.values()).sort(
      (a, b) => new Date(b.latestUpdate).getTime() - new Date(a.latestUpdate).getTime()
    );

    return NextResponse.json({
      success: true,
      planTier,
      isFreeUnlimited,
      statusUnlockCost: isFreeUnlimited ? 0 : 10,
      todayKey,
      contactCount: contacts.length,
      unlockedOwnerIds: Array.from(unlockedOwnerIds),
      unlockedStatusIds: Array.from(unlockedStatusIds),
      mutedUserIds,
      groups,
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
