import { NextResponse } from 'next/server';
import { requireMasterAdmin } from '@/lib/server/adminAuth';
import { renderHorPalEmailHtml, interpolateFirstName } from '@/lib/server/emailBranding';
import { sendHorPalEmail } from '@/lib/server/emailSender';

export const dynamic = 'force-dynamic';

const DAILY_LIMIT = 400;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function POST(request: Request) {
  const auth = await requireMasterAdmin(request);
  if (!auth.ok || !auth.admin) return auth.response!;
  const { admin } = auth;

  const body = await request.json().catch(() => ({}));
  const broadcastId = String(body?.broadcastId || '').trim();
  const requestedBatch = Number(body?.batchSize || 10);
  const batchSize = Math.min(10, Math.max(1, Number.isFinite(requestedBatch) ? Math.floor(requestedBatch) : 10));

  if (!broadcastId) {
    return NextResponse.json({ success: false, error: 'Missing broadcastId' }, { status: 400 });
  }

  const { data: broadcast, error: bcErr } = await admin
    .from('admin_email_broadcasts')
    .select('*')
    .eq('id', broadcastId)
    .maybeSingle();

  if (bcErr || !broadcast) {
    return NextResponse.json({ success: false, error: 'Broadcast campaign not found' }, { status: 404 });
  }

  const sinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count: usedTodayRaw } = await admin
    .from('admin_email_broadcast_recipients')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'sent')
    .gte('sent_at', sinceIso);
  let usedToday = Number(usedTodayRaw || 0);
  const remainingQuota = Math.max(0, DAILY_LIMIT - usedToday);

  if (remainingQuota <= 0) {
    await admin
      .from('admin_email_broadcasts')
      .update({ status: 'paused', updated_at: new Date().toISOString() })
      .eq('id', broadcastId);

    const { count: pendingLeft } = await admin
      .from('admin_email_broadcast_recipients')
      .select('id', { count: 'exact', head: true })
      .eq('broadcast_id', broadcastId)
      .eq('status', 'pending');

    return NextResponse.json({
      success: false,
      quotaReached: true,
      error: `Daily safe email limit (${DAILY_LIMIT}) reached. Resume remaining in 24h.`,
      usedToday,
      dailyLimit: DAILY_LIMIT,
      remainingPending: Number(pendingLeft || 0),
    });
  }

  const take = Math.min(batchSize, remainingQuota);
  const { data: pendingRecipients, error: recErr } = await admin
    .from('admin_email_broadcast_recipients')
    .select('id, email, first_name')
    .eq('broadcast_id', broadcastId)
    .eq('status', 'pending')
    .order('created_at', { ascending: true })
    .limit(take);

  if (recErr) {
    return NextResponse.json({ success: false, error: recErr.message }, { status: 500 });
  }

  const batch = pendingRecipients || [];
  if (batch.length === 0) {
    const nowIso = new Date().toISOString();
    const { data: doneRow } = await admin
      .from('admin_email_broadcasts')
      .update({ status: 'completed', completed_at: nowIso, updated_at: nowIso })
      .eq('id', broadcastId)
      .select('*')
      .single();

    return NextResponse.json({
      success: true,
      processed: 0,
      remainingPending: 0,
      usedToday,
      dailyLimit: DAILY_LIMIT,
      campaign: doneRow || broadcast,
    });
  }

  await admin
    .from('admin_email_broadcasts')
    .update({ status: 'sending', updated_at: new Date().toISOString() })
    .eq('id', broadcastId);

  let batchSent = 0;
  let batchFailed = 0;

  for (let i = 0; i < batch.length; i++) {
    const recipient = batch[i];
    const firstName = recipient.first_name || 'there';
    const renderedSubject = interpolateFirstName(broadcast.subject, firstName);
    const html = renderHorPalEmailHtml({
      badge: 'HORPAL OFFICIAL',
      title: broadcast.subject,
      body: broadcast.body,
      firstName,
      ctaLabel: broadcast.cta_label,
      ctaUrl: broadcast.cta_url,
    });

    const result = await sendHorPalEmail({
      to: recipient.email,
      subject: renderedSubject,
      html,
    });

    await admin
      .from('admin_email_broadcast_recipients')
      .update({
        status: result.sent ? 'sent' : 'failed',
        provider: result.provider,
        error: result.error || null,
        sent_at: result.sent ? new Date().toISOString() : null,
      })
      .eq('id', recipient.id);

    if (result.sent) {
      batchSent += 1;
      usedToday += 1;
    } else {
      batchFailed += 1;
    }

    if (i < batch.length - 1) {
      await sleep(250);
    }
  }

  // Recalculate authoritative campaign counters
  const [{ count: sentCount }, { count: failedCount }, { count: gmailCount }, { count: resendCount }, { count: pendingCount }] =
    await Promise.all([
      admin.from('admin_email_broadcast_recipients').select('id', { count: 'exact', head: true }).eq('broadcast_id', broadcastId).eq('status', 'sent'),
      admin.from('admin_email_broadcast_recipients').select('id', { count: 'exact', head: true }).eq('broadcast_id', broadcastId).eq('status', 'failed'),
      admin.from('admin_email_broadcast_recipients').select('id', { count: 'exact', head: true }).eq('broadcast_id', broadcastId).eq('status', 'sent').eq('provider', 'gmail'),
      admin.from('admin_email_broadcast_recipients').select('id', { count: 'exact', head: true }).eq('broadcast_id', broadcastId).eq('status', 'sent').eq('provider', 'resend'),
      admin.from('admin_email_broadcast_recipients').select('id', { count: 'exact', head: true }).eq('broadcast_id', broadcastId).eq('status', 'pending'),
    ]);

  const remainingPending = Number(pendingCount || 0);
  const nextStatus = remainingPending === 0 ? 'completed' : 'sending';
  const nowIso = new Date().toISOString();

  const { data: updatedCampaign } = await admin
    .from('admin_email_broadcasts')
    .update({
      sent_count: Number(sentCount || 0),
      failed_count: Number(failedCount || 0),
      gmail_count: Number(gmailCount || 0),
      resend_count: Number(resendCount || 0),
      status: nextStatus,
      updated_at: nowIso,
      completed_at: remainingPending === 0 ? nowIso : null,
    })
    .eq('id', broadcastId)
    .select('*')
    .single();

  return NextResponse.json({
    success: true,
    processed: batch.length,
    batchSent,
    batchFailed,
    remainingPending,
    usedToday,
    dailyLimit: DAILY_LIMIT,
    campaign: updatedCampaign,
  });
}
