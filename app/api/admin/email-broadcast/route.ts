import { NextResponse } from 'next/server';
import { requireMasterAdmin } from '@/lib/server/adminAuth';
import { logAdminAudit } from '@/lib/server/userGuards';
import { renderHorPalEmailHtml } from '@/lib/server/emailBranding';
import { sendHorPalEmail } from '@/lib/server/emailSender';

export const dynamic = 'force-dynamic';

const DAILY_LIMIT = 400;
const TEST_ADMIN_EMAIL = 'horpalservice@gmail.com';

type AudienceKey = 'all_real' | 'pillar1' | 'pillar2' | 'pillar3' | 'pillar4';

interface RecipientRecord {
  user_id: string | null;
  email: string;
  first_name: string | null;
}

function isRealUserEmail(row: any): boolean {
  if (!row) return false;
  if (row.is_bot === true || Boolean(row.persona_kind)) return false;
  const email = String(row.email || row.customer_email || '').trim().toLowerCase();
  if (!email || !email.includes('@')) return false;
  if (
    email.includes('@cfpersonas.horpal.com') ||
    email.includes('@relay.horpal.com') ||
    email.includes('@ai.horpal.com') ||
    email.includes('@personas.horpal.com')
  ) {
    return false;
  }
  return true;
}

function extractFirstName(row: any): string | null {
  const raw = String(row?.first_name || row?.full_name || row?.customer_name || row?.username || '').trim();
  if (!raw) return null;
  return raw.split(/\s+/)[0].slice(0, 60) || null;
}

async function resolveRealAudiences(admin: any): Promise<Record<AudienceKey, RecipientRecord[]>> {
  const [{ data: profiles }, { data: p4Users }, { data: p4Orders }] = await Promise.all([
    admin
      .from('profiles')
      .select(
        'id, email, first_name, full_name, username, is_bot, persona_kind, has_paid_global_chat, has_paid_pillar2, has_paid_pillar3, affiliate_code'
      )
      .limit(10000),
    admin
      .from('pillar4_users')
      .select('user_id, email, full_name')
      .limit(10000)
      .then((r: any) => r, () => ({ data: [] })),
    admin
      .from('service_orders')
      .select('customer_id, customer_email, customer_name')
      .limit(10000)
      .then((r: any) => r, () => ({ data: [] })),
  ]);

  const mapAll = new Map<string, RecipientRecord>();
  const mapP1 = new Map<string, RecipientRecord>();
  const mapP2 = new Map<string, RecipientRecord>();
  const mapP3 = new Map<string, RecipientRecord>();
  const mapP4 = new Map<string, RecipientRecord>();

  for (const p of profiles || []) {
    if (!isRealUserEmail(p)) continue;
    const email = String(p.email).trim().toLowerCase();
    const rec: RecipientRecord = {
      user_id: p.id ? String(p.id) : null,
      email,
      first_name: extractFirstName(p),
    };
    mapAll.set(email, rec);
    if (p.has_paid_global_chat === true || !p.has_paid_pillar2) {
      mapP1.set(email, rec);
    }
    if (p.has_paid_pillar2 === true || Boolean(p.affiliate_code)) {
      mapP2.set(email, rec);
    }
    if (p.has_paid_pillar3 === true) {
      mapP3.set(email, rec);
    }
  }

  for (const u of p4Users || []) {
    if (!isRealUserEmail(u)) continue;
    const email = String(u.email).trim().toLowerCase();
    const rec: RecipientRecord = {
      user_id: u.user_id ? String(u.user_id) : null,
      email,
      first_name: extractFirstName(u),
    };
    if (!mapAll.has(email)) mapAll.set(email, rec);
    mapP4.set(email, rec);
  }

  for (const o of p4Orders || []) {
    if (!isRealUserEmail({ email: o.customer_email })) continue;
    const email = String(o.customer_email).trim().toLowerCase();
    const rec: RecipientRecord = {
      user_id: o.customer_id ? String(o.customer_id) : null,
      email,
      first_name: extractFirstName(o),
    };
    if (!mapAll.has(email)) mapAll.set(email, rec);
    if (!mapP4.has(email)) mapP4.set(email, rec);
  }

  return {
    all_real: Array.from(mapAll.values()),
    pillar1: Array.from(mapP1.values()),
    pillar2: Array.from(mapP2.values()),
    pillar3: Array.from(mapP3.values()),
    pillar4: Array.from(mapP4.values()),
  };
}

async function getSentLast24hCount(admin: any): Promise<number> {
  const sinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count } = await admin
    .from('admin_email_broadcast_recipients')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'sent')
    .gte('sent_at', sinceIso);
  return Number(count || 0);
}

export async function GET(request: Request) {
  const auth = await requireMasterAdmin(request);
  if (!auth.ok || !auth.admin) return auth.response!;
  const { admin } = auth;

  const [audiences, usedToday, { data: campaigns }] = await Promise.all([
    resolveRealAudiences(admin),
    getSentLast24hCount(admin),
    admin
      .from('admin_email_broadcasts')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(30),
  ]);

  return NextResponse.json({
    success: true,
    counts: {
      all_real: audiences.all_real.length,
      pillar1: audiences.pillar1.length,
      pillar2: audiences.pillar2.length,
      pillar3: audiences.pillar3.length,
      pillar4: audiences.pillar4.length,
    },
    quota: {
      usedToday,
      dailyLimit: DAILY_LIMIT,
      remainingToday: Math.max(0, DAILY_LIMIT - usedToday),
    },
    campaigns: campaigns || [],
  });
}

export async function POST(request: Request) {
  const auth = await requireMasterAdmin(request);
  if (!auth.ok || !auth.admin || !auth.user) return auth.response!;
  const { admin, user: adminUser } = auth;

  const body = await request.json().catch(() => ({}));
  const subject = String(body?.subject || '').trim();
  const messageBody = String(body?.body || '').trim();
  const ctaLabel = body?.ctaLabel ? String(body.ctaLabel).trim() : null;
  const ctaUrl = body?.ctaUrl ? String(body.ctaUrl).trim() : null;
  const rawAudience = String(body?.audience || 'all_real').trim();
  const mode = body?.mode === 'test' || rawAudience === 'test_self' ? 'test' : 'campaign';

  if (!subject || !messageBody) {
    return NextResponse.json({ success: false, error: 'Subject and Message Body are required.' }, { status: 400 });
  }

  if (mode === 'test') {
    const html = renderHorPalEmailHtml({
      badge: 'HORPAL OFFICIAL (TEST PREVIEW)',
      title: subject,
      body: messageBody,
      firstName: 'Moses',
      ctaLabel,
      ctaUrl,
      footerNote: `Test preview sent from Admin Broadcast Studio by ${adminUser.email || 'Admin'}`,
    });

    const emailRes = await sendHorPalEmail({
      to: TEST_ADMIN_EMAIL,
      subject: `[TEST] ${subject}`,
      html,
    });

    await admin.from('admin_email_broadcasts').insert({
      subject: `[TEST] ${subject}`,
      body: messageBody,
      cta_label: ctaLabel,
      cta_url: ctaUrl,
      audience: 'test_self',
      status: 'test',
      total_recipients: 1,
      sent_count: emailRes.sent ? 1 : 0,
      failed_count: emailRes.sent ? 0 : 1,
      gmail_count: emailRes.provider === 'gmail' ? 1 : 0,
      resend_count: emailRes.provider === 'resend' ? 1 : 0,
      created_by: adminUser.email || 'Admin',
      completed_at: new Date().toISOString(),
    });

    return NextResponse.json({
      success: emailRes.sent,
      sent: emailRes.sent,
      provider: emailRes.provider,
      recipient: TEST_ADMIN_EMAIL,
      error: emailRes.error,
    });
  }

  const validAudiences: AudienceKey[] = ['all_real', 'pillar1', 'pillar2', 'pillar3', 'pillar4'];
  const audience: AudienceKey = validAudiences.includes(rawAudience as AudienceKey)
    ? (rawAudience as AudienceKey)
    : 'all_real';

  const audiences = await resolveRealAudiences(admin);
  const recipients = audiences[audience];

  if (recipients.length === 0) {
    return NextResponse.json(
      { success: false, error: `No real user recipients found for ${audience}.` },
      { status: 400 }
    );
  }

  const { data: broadcast, error: insErr } = await admin
    .from('admin_email_broadcasts')
    .insert({
      subject,
      body: messageBody,
      cta_label: ctaLabel,
      cta_url: ctaUrl,
      audience,
      status: 'draft',
      total_recipients: recipients.length,
      created_by: adminUser.email || 'Admin',
    })
    .select('*')
    .single();

  if (insErr || !broadcast) {
    return NextResponse.json({ success: false, error: insErr?.message || 'Failed to create campaign' }, { status: 500 });
  }

  // Chunk insert recipients in batches of 500
  const chunkSize = 500;
  for (let i = 0; i < recipients.length; i += chunkSize) {
    const chunk = recipients.slice(i, i + chunkSize).map((r) => ({
      broadcast_id: broadcast.id,
      user_id: r.user_id,
      email: r.email,
      first_name: r.first_name,
      status: 'pending',
    }));
    const { error: recErr } = await admin
      .from('admin_email_broadcast_recipients')
      .upsert(chunk, { onConflict: 'broadcast_id,email', ignoreDuplicates: true });
    if (recErr) {
      return NextResponse.json({ success: false, error: recErr.message }, { status: 500 });
    }
  }

  await logAdminAudit(admin, {
    event_type: 'EMAIL_BROADCAST_CREATED',
    actor_email: adminUser.email || 'Admin',
    summary: `[EMAIL BROADCAST] "${subject}" queued for ${recipients.length} real users (${audience})`,
    metadata: { broadcastId: broadcast.id, audience, totalRecipients: recipients.length },
  });

  return NextResponse.json({
    success: true,
    broadcast,
    totalRecipients: recipients.length,
  });
}
