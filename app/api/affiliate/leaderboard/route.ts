import { NextResponse } from 'next/server';
import { getAdminClient, getAuthedUser } from '@/lib/server/paywall';
import { getAffiliateTier } from '@/lib/affiliate/tiers';

export const dynamic = 'force-dynamic';

function maskHandle(prof: any, fallbackId: string): string {
  const username = String(prof?.username || '').trim().replace(/^@+/, '');
  if (username) return `@${username}`;
  const first = String(prof?.first_name || prof?.full_name || '').trim().split(/\s+/)[0];
  if (first) return `@${first.toLowerCase().replace(/[^a-z0-9]/g, '')}_${fallbackId.slice(0, 3)}`;
  return `@partner_${fallbackId.slice(0, 5)}`;
}

export async function GET(request: Request) {
  try {
    const admin = getAdminClient();
    const user = await getAuthedUser(request, admin).catch(() => null);

    const [{ data: p2Sales }, { data: affSales }] = await Promise.all([
      admin.from('pillar2_sales').select('affiliate_user_id, paystack_reference').limit(10000),
      admin.from('affiliate_sales').select('affiliate_id, paystack_reference, reference').limit(10000),
    ]);

    const seenRefs = new Set<string>();
    const countsByUser = new Map<string, number>();

    for (const s of [...(p2Sales || []), ...(affSales || [])]) {
      const uid = String((s as any).affiliate_user_id || (s as any).affiliate_id || '').trim();
      if (!uid) continue;
      const ref = String((s as any).paystack_reference || (s as any).reference || '').trim();
      const dedupeKey = ref ? `${uid}:${ref}` : `${uid}:${Math.random()}`;
      if (seenRefs.has(dedupeKey)) continue;
      seenRefs.add(dedupeKey);
      countsByUser.set(uid, (countsByUser.get(uid) || 0) + 1);
    }

    const sortedAll = Array.from(countsByUser.entries()).sort((a, b) => b[1] - a[1]);
    const top10Ids = sortedAll.slice(0, 10).map(([id]) => id);
    const profileMap = new Map<string, any>();

    if (top10Ids.length > 0) {
      const { data: profs } = await admin
        .from('profiles')
        .select('id, username, first_name, full_name, country, country_code')
        .in('id', top10Ids);
      for (const p of profs || []) profileMap.set(String(p.id), p);
    }

    const leaderboard = sortedAll.slice(0, 10).map(([uid, salesCount], idx) => {
      const prof = profileMap.get(uid);
      const tier = getAffiliateTier(salesCount);
      return {
        rank: idx + 1,
        handle: maskHandle(prof, uid),
        country: prof?.country_code || prof?.country || 'GH',
        verifiedSales: salesCount,
        tier: tier.id,
        tierLabel: tier.label,
        tierBadge: tier.badge,
        isMe: Boolean(user?.id && uid === user.id),
      };
    });

    let myStats: any = null;
    if (user?.id) {
      const mySales = countsByUser.get(user.id) || 0;
      const myRankIdx = sortedAll.findIndex(([uid]) => uid === user.id);
      const tier = getAffiliateTier(mySales);
      const { data: meProf } = await admin
        .from('profiles')
        .select('username, first_name, full_name, country_code, country')
        .eq('id', user.id)
        .maybeSingle();

      myStats = {
        handle: maskHandle(meProf, user.id),
        country: meProf?.country_code || meProf?.country || 'GH',
        rank: myRankIdx >= 0 ? myRankIdx + 1 : null,
        verifiedSales: mySales,
        tier,
      };
    }

    return NextResponse.json({
      success: true,
      leaderboard,
      myStats,
    });
  } catch (err: any) {
    console.error('[/api/affiliate/leaderboard] Error:', err);
    return NextResponse.json({ success: false, leaderboard: [], myStats: null }, { status: 500 });
  }
}
