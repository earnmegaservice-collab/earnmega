import { NextResponse } from 'next/server';
import { requireMasterAdmin } from '@/lib/server/adminAuth';
import { logAdminAudit } from '@/lib/server/userGuards';
import { renderHorPalEmailHtml } from '@/lib/server/emailBranding';
import { sendHorPalEmail } from '@/lib/server/emailSender';

export const dynamic = 'force-dynamic';

async function loadOwnedProductIds(admin: any, userId: string): Promise<string[]> {
  const owned = new Set<string>();
  const [{ data: accessRows }, { data: legacyRows }, { data: prof }] = await Promise.all([
    admin.from('user_product_access').select('product_id').eq('user_id', userId),
    admin.from('pillar2_unlocked_courses').select('product_id').eq('user_id', userId),
    admin.from('profiles').select('unlocked_p2_courses').eq('id', userId).maybeSingle(),
  ]);
  for (const r of accessRows || []) if (r?.product_id) owned.add(String(r.product_id));
  for (const r of legacyRows || []) if (r?.product_id) owned.add(String(r.product_id));
  if (Array.isArray(prof?.unlocked_p2_courses)) {
    for (const pid of prof.unlocked_p2_courses) if (pid) owned.add(String(pid));
  }
  return Array.from(owned);
}

export async function GET(request: Request) {
  const auth = await requireMasterAdmin(request);
  if (!auth.ok || !auth.admin) return auth.response!;
  const { admin } = auth;

  const { searchParams } = new URL(request.url);
  const userId = String(searchParams.get('userId') || '').trim();
  if (!userId) {
    return NextResponse.json({ success: false, error: 'Missing userId' }, { status: 400 });
  }

  const [{ data: products, error: prodErr }, ownedIds] = await Promise.all([
    admin
      .from('pillar2_products')
      .select('id, title, category, price_ghs, price_usd, cover_image_url, is_active, drive_delivery_url')
      .order('created_at', { ascending: true }),
    loadOwnedProductIds(admin, userId),
  ]);

  if (prodErr) {
    return NextResponse.json({ success: false, error: prodErr.message }, { status: 500 });
  }

  return NextResponse.json({ success: true, products: products || [], ownedIds });
}

export async function POST(request: Request) {
  const auth = await requireMasterAdmin(request);
  if (!auth.ok || !auth.admin || !auth.user) return auth.response!;
  const { admin, user: adminUser } = auth;

  const body = await request.json().catch(() => ({}));
  const userId = String(body?.userId || '').trim();
  const productId = String(body?.productId || '').trim();
  const notifyEmail = Boolean(body?.notifyEmail);

  if (!userId || !productId) {
    return NextResponse.json({ success: false, error: 'userId and productId are required' }, { status: 400 });
  }

  const [{ data: prof }, { data: prod }] = await Promise.all([
    admin.from('profiles').select('id, email, full_name, username, unlocked_p2_courses').eq('id', userId).maybeSingle(),
    admin.from('pillar2_products').select('id, title, drive_delivery_url').eq('id', productId).maybeSingle(),
  ]);

  if (!prof) {
    return NextResponse.json({ success: false, error: 'User not found' }, { status: 404 });
  }

  const { error: upErr } = await admin
    .from('user_product_access')
    .upsert(
      { user_id: userId, product_id: productId, granted_by_admin: true, source: 'admin_grant' },
      { onConflict: 'user_id,product_id' }
    );
  if (upErr) {
    return NextResponse.json({ success: false, error: upErr.message }, { status: 500 });
  }

  // Keep legacy course checks in lock-step
  const nextList = Array.from(
    new Set([...(Array.isArray(prof.unlocked_p2_courses) ? prof.unlocked_p2_courses : []), productId])
  );
  const { data: updatedUser } = await admin
    .from('profiles')
    .update({ unlocked_p2_courses: nextList, updated_at: new Date().toISOString() })
    .eq('id', userId)
    .select('*')
    .maybeSingle();

  try {
    await admin.from('pillar2_unlocked_courses').upsert(
      { user_id: userId, product_id: productId, is_unlocked: true },
      { onConflict: 'user_id,product_id' }
    );
  } catch {}

  let emailSent = false;
  if (notifyEmail && prof.email) {
    const courseTitle = prod?.title || productId;
    const html = renderHorPalEmailHtml({
      badge: 'COURSE ACCESS GRANTED',
      title: `Your Course Is Now Unlocked, {{first_name}}!`,
      firstName: (prof.full_name || prof.username || '').split(' ')[0] || 'Member',
      body: `Great news! Our team has unlocked "${courseTitle}" on your HorPal account.\n\nOpen your Library inside HorPal Affiliate Hub to start right away.`,
      ctaLabel: 'Open My Courses →',
      ctaUrl: 'https://www.horpal.com/affiliate',
    });
    const res = await sendHorPalEmail({
      to: prof.email,
      subject: `🎓 Unlocked: ${courseTitle} — Ready in Your HorPal Library`,
      html,
    });
    emailSent = res.sent;
  }

  await logAdminAudit(admin, {
    event_type: 'COURSE_GRANTED',
    actor_email: adminUser.email || 'Admin',
    target_user: prof.email || userId,
    summary: `[COURSE GRANTED] ${prod?.title || productId} → ${prof.email || userId}${emailSent ? ' (emailed)' : ''}`,
    metadata: { userId, productId, emailSent },
  });

  const ownedIds = await loadOwnedProductIds(admin, userId);
  return NextResponse.json({ success: true, ownedIds, user: updatedUser, emailSent });
}

export async function DELETE(request: Request) {
  const auth = await requireMasterAdmin(request);
  if (!auth.ok || !auth.admin || !auth.user) return auth.response!;
  const { admin, user: adminUser } = auth;

  const body = await request.json().catch(() => ({}));
  const userId = String(body?.userId || '').trim();
  const productId = String(body?.productId || '').trim();

  if (!userId || !productId) {
    return NextResponse.json({ success: false, error: 'userId and productId are required' }, { status: 400 });
  }

  await admin.from('user_product_access').delete().eq('user_id', userId).eq('product_id', productId);
  try {
    await admin.from('pillar2_unlocked_courses').delete().eq('user_id', userId).eq('product_id', productId);
  } catch {}

  const { data: prof } = await admin
    .from('profiles')
    .select('email, unlocked_p2_courses')
    .eq('id', userId)
    .maybeSingle();

  const nextList = Array.isArray(prof?.unlocked_p2_courses)
    ? prof.unlocked_p2_courses.filter((pid: any) => String(pid) !== productId)
    : [];
  const { data: updatedUser } = await admin
    .from('profiles')
    .update({ unlocked_p2_courses: nextList, updated_at: new Date().toISOString() })
    .eq('id', userId)
    .select('*')
    .maybeSingle();

  await logAdminAudit(admin, {
    event_type: 'COURSE_REVOKED',
    actor_email: adminUser.email || 'Admin',
    target_user: prof?.email || userId,
    summary: `[COURSE REVOKED] ${productId} from ${prof?.email || userId}`,
    metadata: { userId, productId },
  });

  const ownedIds = await loadOwnedProductIds(admin, userId);
  return NextResponse.json({ success: true, ownedIds, user: updatedUser });
}
