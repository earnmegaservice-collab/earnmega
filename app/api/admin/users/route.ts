import { NextResponse } from 'next/server';
import { requireMasterAdmin } from '@/lib/server/adminAuth';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function isSyntheticAccount(u: any): boolean {
  if (!u) return false;
  if (u.is_bot === true || Boolean(u.persona_kind)) return true;
  const email = String(u.email || '').toLowerCase();
  return email.endsWith('@relay.horpal.com') || email.endsWith('@personas.horpal.com');
}

function normalizeUserRow(u: any) {
  const subTier = String(u?.subscription_tier || 'free').toLowerCase();
  return {
    ...u,
    is_vip: Boolean(u?.is_vip === true || subTier === 'vip'),
    is_premium: Boolean(u?.is_premium === true || u?.is_pro === true || subTier === 'premium' || subTier === 'vip'),
  };
}

export async function GET(request: Request) {
  const auth = await requireMasterAdmin(request);
  if (!auth.ok || !auth.admin) return auth.response!;
  const admin = auth.admin;

  try {
    const url = new URL(request.url);
    const kind = (url.searchParams.get('kind') || 'real').toLowerCase();
    const search = (url.searchParams.get('search') || '').trim();
    const page = Math.max(1, Number(url.searchParams.get('page') || 1));
    const pageSize = Math.max(1, Math.min(100, Number(url.searchParams.get('pageSize') || 25)));
    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;

    // Live exact counts (resilient if persona_kind isn't present yet)
    const [realCnt, aiCnt, aiReadyCnt, aiLocCnt, relayCnt, relayReadyCnt, relayLocCnt, allCnt] = await Promise.all([
      admin
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .is('persona_kind', null)
        .not('is_bot', 'is', true)
        .not('email', 'ilike', '%@relay.horpal.com')
        .not('email', 'ilike', '%@personas.horpal.com'),
      admin
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .or('persona_kind.eq.groq_ai,email.ilike.%@personas.horpal.com'),
      admin
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .eq('persona_kind', 'groq_ai')
        .eq('persona_is_ready', true),
      admin
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .eq('persona_kind', 'groq_ai')
        .not('country_name', 'is', null)
        .not('city', 'is', null),
      admin
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .or('persona_kind.eq.admin_relay,email.ilike.%@relay.horpal.com'),
      admin
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .eq('persona_kind', 'admin_relay')
        .eq('persona_is_ready', true),
      admin
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .eq('persona_kind', 'admin_relay')
        .not('country_name', 'is', null)
        .not('city', 'is', null),
      admin.from('profiles').select('id', { count: 'exact', head: true }),
    ]);

    const personaKindMissing = Boolean(
      (realCnt.error && /persona_kind/i.test(realCnt.error.message || '')) ||
        (aiCnt.error && /persona_kind/i.test(aiCnt.error.message || ''))
    );

    let q: any = admin
      .from('profiles')
      .select('*', { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(from, to);

    if (!personaKindMissing) {
      if (kind === 'real') {
        q = q
          .is('persona_kind', null)
          .not('is_bot', 'is', true)
          .not('email', 'ilike', '%@relay.horpal.com')
          .not('email', 'ilike', '%@personas.horpal.com');
      } else if (kind === 'ai') {
        q = q.or('persona_kind.eq.groq_ai,email.ilike.%@personas.horpal.com');
      } else if (kind === 'relay') {
        q = q.or('persona_kind.eq.admin_relay,email.ilike.%@relay.horpal.com');
      }
    } else if (kind === 'real') {
      q = q
        .not('is_bot', 'is', true)
        .not('email', 'ilike', '%@relay.horpal.com')
        .not('email', 'ilike', '%@personas.horpal.com');
    }

    if (search) {
      const safe = search.replace(/[,()%*]/g, ' ').trim();
      if (/^[0-9a-f-]{36}$/i.test(search)) {
        q = q.eq('id', search);
      } else if (kind === 'ai' || kind === 'relay') {
        q = q.ilike('email', `%${safe}%`);
      } else {
        q = q.or(`username.ilike.%${safe}%,email.ilike.%${safe}%,full_name.ilike.%${safe}%`);
      }
    }

    const { data, count, error } = await q;
    if (error) {
      return NextResponse.json(
        { success: false, error: `${error.code || 'SQL_ERROR'}: ${error.message}` },
        { status: 500 }
      );
    }

    const rows = (data || [])
      .filter((u: any) => (kind === 'real' ? !isSyntheticAccount(u) : true))
      .map(normalizeUserRow);

    return NextResponse.json(
      {
        success: true,
        users: rows,
        totalMatching: count ?? rows.length,
        page,
        pageSize,
        totalPages: Math.max(1, Math.ceil((count ?? rows.length) / pageSize)),
        counts: {
          real: realCnt.count || 0,
          ai: aiCnt.count || 0,
          aiReady: aiReadyCnt.count || 0,
          aiLocationsSynced: aiLocCnt.count || 0,
          relay: relayCnt.count || 0,
          relayReady: relayReadyCnt.count || 0,
          relayLocationsSynced: relayLocCnt.count || 0,
          all: allCnt.count || 0,
        },
        schemaMissing: personaKindMissing,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load Admin users.' },
      { status: 500 }
    );
  }
}
