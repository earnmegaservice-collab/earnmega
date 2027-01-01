import { NextResponse } from 'next/server';
import { requireMasterAdmin } from '@/lib/server/adminAuth';
import { logAdminAudit } from '@/lib/server/userGuards';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await requireMasterAdmin(request);
  if (!auth.ok || !auth.admin) return auth.response!;
  const { admin } = auth;

  const { data, error } = await admin
    .from('promo_codes')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(200);

  if (error) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }

  return NextResponse.json({ success: true, promos: data || [] });
}

export async function POST(request: Request) {
  const auth = await requireMasterAdmin(request);
  if (!auth.ok || !auth.admin || !auth.user) return auth.response!;
  const { admin, user: adminUser } = auth;

  const body = await request.json().catch(() => ({}));
  const code = String(body?.code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  const kind = body?.kind === 'voucher' ? 'voucher' : 'discount';
  const scope = ['all', 'pillar1', 'pillar2', 'pillar3', 'pillar4'].includes(String(body?.scope))
    ? String(body.scope)
    : 'all';
  const maxUses = body?.max_uses ? Math.max(1, Math.floor(Number(body.max_uses))) : null;
  const expiresAt = body?.expires_at ? new Date(String(body.expires_at)).toISOString() : null;

  if (code.length < 3 || code.length > 32) {
    return NextResponse.json({ success: false, error: 'Code must be 3–32 letters/numbers.' }, { status: 400 });
  }

  const row: Record<string, any> = {
    code,
    kind,
    scope,
    max_uses: maxUses,
    expires_at: expiresAt,
    is_active: true,
    created_by: adminUser.email || 'Admin',
  };

  if (kind === 'discount') {
    const discountType = body?.discount_type === 'flat' ? 'flat' : 'percent';
    const discountValue = Number(body?.discount_value || 0);
    if (!Number.isFinite(discountValue) || discountValue <= 0) {
      return NextResponse.json({ success: false, error: 'Enter a valid discount value > 0.' }, { status: 400 });
    }
    if (discountType === 'percent' && discountValue > 90) {
      return NextResponse.json({ success: false, error: 'Percent discount cannot exceed 90%.' }, { status: 400 });
    }
    row.discount_type = discountType;
    row.discount_value = Number(discountValue.toFixed(2));
  } else {
    const rewardType = body?.voucher_reward_type === 'pro_pass' ? 'pro_pass' : 'coins';
    const rewardAmount = Math.max(1, Math.floor(Number(body?.voucher_reward_amount || (rewardType === 'coins' ? 20 : 3))));
    row.voucher_reward_type = rewardType;
    row.voucher_reward_amount = rewardAmount;
  }

  const { data, error } = await admin.from('promo_codes').insert(row).select('*').single();
  if (error) {
    return NextResponse.json(
      { success: false, error: error.code === '23505' ? `Code "${code}" already exists.` : error.message },
      { status: error.code === '23505' ? 409 : 500 }
    );
  }

  await logAdminAudit(admin, {
    event_type: 'PROMO_CREATED',
    actor_email: adminUser.email || 'Admin',
    summary: `[PROMO CREATED] ${code} (${kind})`,
    metadata: row,
  });

  return NextResponse.json({ success: true, promo: data });
}

export async function PATCH(request: Request) {
  const auth = await requireMasterAdmin(request);
  if (!auth.ok || !auth.admin || !auth.user) return auth.response!;
  const { admin, user: adminUser } = auth;

  const body = await request.json().catch(() => ({}));
  const id = String(body?.id || '').trim();
  if (!id) return NextResponse.json({ success: false, error: 'Missing promo id' }, { status: 400 });

  const updates: Record<string, any> = {};
  if (typeof body?.is_active === 'boolean') updates.is_active = body.is_active;
  if (body?.max_uses !== undefined) updates.max_uses = body.max_uses ? Math.max(1, Math.floor(Number(body.max_uses))) : null;
  if (body?.expires_at !== undefined) updates.expires_at = body.expires_at ? new Date(String(body.expires_at)).toISOString() : null;

  const { data, error } = await admin.from('promo_codes').update(updates).eq('id', id).select('*').single();
  if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 });

  await logAdminAudit(admin, {
    event_type: 'PROMO_UPDATED',
    actor_email: adminUser.email || 'Admin',
    summary: `[PROMO UPDATED] ${data.code} active=${data.is_active}`,
  });

  return NextResponse.json({ success: true, promo: data });
}

export async function DELETE(request: Request) {
  const auth = await requireMasterAdmin(request);
  if (!auth.ok || !auth.admin || !auth.user) return auth.response!;
  const { admin, user: adminUser } = auth;

  const { searchParams } = new URL(request.url);
  let id = searchParams.get('id') || '';
  if (!id) {
    const body = await request.json().catch(() => ({}));
    id = String(body?.id || '').trim();
  }
  if (!id) return NextResponse.json({ success: false, error: 'Missing promo id' }, { status: 400 });

  const { error } = await admin.from('promo_codes').delete().eq('id', id);
  if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 });

  await logAdminAudit(admin, {
    event_type: 'PROMO_DELETED',
    actor_email: adminUser.email || 'Admin',
    summary: `[PROMO DELETED] ${id}`,
  });

  return NextResponse.json({ success: true, deletedId: id });
}
