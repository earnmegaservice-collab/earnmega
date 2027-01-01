import { NextResponse } from 'next/server';
import { Resend } from 'resend';
import { createClient } from '@supabase/supabase-js';
import { AccessToken } from 'livekit-server-sdk';
import {
  adminSetUserPassword,
  ensureUserWithPassword,
  generateHorPalPassword,
  sendBuyerCongratulationsAndAdminPasswordEmails,
} from '@/lib/server/paywall';
import {
  sendPayoutProcessingGmail,
  sendPayoutSettledGmail,
  sendPayoutRejectedRefundedGmail,
  sendContestWinnerApprovedGmail,
  sendAffiliateCommissionEarnedGmail,
  sendTestGmailSmtp,
} from '@/lib/gmailSmtp';
import { sendAppealApprovedEmail } from '@/lib/server/horpalEmails';
import {
  CONCRETE_PILLARS,
  DEFAULT_SUSPENSION_REASON,
  normalizeSuspendedPillars,
  PILLAR_DISPLAY_LABELS,
  type SuspensionPillarKey,
} from '@/lib/suspension';

export const dynamic = 'force-dynamic';

const MASTER_ADMINS = [
  'horpalservice@gmail.com',
  'geestablish@gmail.com',
  'earnmegaservice@gmail.com',
  'geemingss@gmail.com',
  'moses@horpal.com',
  'admin@horpal.com',
];

function getAdminSupabase() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !supabaseServiceKey) {
    throw new Error('Server misconfiguration: Missing Supabase Admin Keys');
  }
  return createClient(supabaseUrl, supabaseServiceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

import { logAdminAudit } from '@/lib/server/userGuards';

const ADMIN_VAULT_SELECT =
  'id, email, full_name, username, avatar_url, country_code, country_name, city, gender, age, is_bot, persona_kind, persona_bucket, persona_ai_provider, persona_is_ready, persona_seed_key, is_premium, is_pro, is_vip, subscription_tier, is_verified, is_face_verified, face_verification_status, is_suspended, suspended_pillars, suspension_reason, suspended_at, is_banned, status, is_wallet_frozen, wallet_frozen, wallet_frozen_reason, muted_until, shadow_muted_until, explore_pinned, explore_pinned_at, is_pinned_explore, force_logout_at, has_paid_global_chat, is_paid, has_paid_pillar2, is_pillar2_paid, pillar2_expires_at, has_paid_pillar3, pillar3_tier, pillar3_expires_at, coins, coin_balance, affiliate_available_balance, affiliate_total_withdrawn, affiliate_pending_withdrawal, affiliate_lifetime_earned, affiliate_balance, available_balance_ghs, affiliate_code, account_password, allow_early_payout_override, date_of_birth, age_tier, location_timezone_mismatch, created_at, last_seen_at, current_active_pillar';

const ADMIN_VAULT_SELECT_FALLBACK = '*';

function isSyntheticAccount(u: any): boolean {
  if (!u) return false;
  if (u.is_bot === true || Boolean(u.persona_kind)) return true;
  const email = String(u.email || '').toLowerCase();
  return (
    email.endsWith('@relay.horpal.com') ||
    email.endsWith('@personas.horpal.com') ||
    email.endsWith('@cfpersonas.horpal.com')
  );
}

function applyRealUsersFilter(q: any, includePersonaKind = true) {
  let out = q;
  if (includePersonaKind) {
    out = out.is('persona_kind', null);
  }
  return out
    .not('is_bot', 'is', true)
    .not('email', 'ilike', '%@relay.horpal.com')
    .not('email', 'ilike', '%@personas.horpal.com')
    .not('email', 'ilike', '%@cfpersonas.horpal.com');
}

/**
 * GET /api/admin/action
 * Publicly readable enforcement snapshot used by `useAdminRealtimeEnforcement()` 5-second background polling.
 * Returns `platform_settings` (id = 1) and, if `userId` is provided, the user's enforcement/entitlement columns.
 */
export async function GET(request: Request) {
  try {
    const adminSupabase = getAdminSupabase();
    const { searchParams } = new URL(request.url);
    const userId = searchParams.get('userId');
    const activePillarParam = searchParams.get('pillar');

    const { data: settingsRow } = await adminSupabase
      .from('platform_settings')
      .select('*')
      .eq('id', 1)
      .maybeSingle();

    let profileRow = null;
    let directMessages: any[] = [];
    if (userId && /^[0-9a-fA-F-]{36}$/.test(userId.trim())) {
      const cleanUid = userId.trim();
      const nowIso = new Date().toISOString();

      // Silently update live online presence & active pillar heartbeat
      try {
        const presenceUpdate: Record<string, any> = { last_seen_at: nowIso };
        if (activePillarParam && activePillarParam.trim()) {
          presenceUpdate.current_active_pillar = activePillarParam.trim();
        }
        await adminSupabase.from('profiles').update(presenceUpdate).eq('id', cleanUid);
      } catch (_) {}

      const [{ data: prof }, { data: dmRows }] = await Promise.all([
        adminSupabase
          .from('profiles')
          .select(
            'id, email, full_name, username, account_password, is_banned, is_suspended, suspended_pillars, suspension_reason, suspended_at, status, wallet_frozen, wallet_frozen_reason, is_wallet_frozen, is_verified, unlocked_p2_courses, has_p2_exam_certificate, custom_commission_rate, muted_until, shadow_muted_until, force_logout_at, explore_pinned, explore_pinned_at, is_pinned_explore, hide_from_radar, coins, coin_balance, affiliate_available_balance, affiliate_total_withdrawn, affiliate_pending_withdrawal, affiliate_lifetime_earned, affiliate_balance, available_balance_ghs, has_paid_global_chat, global_chat_paystack_ref, is_paid, subscription_tier, is_pro, is_premium, subscription_started_at, subscription_expires_at, has_paid_pillar2, is_pillar2_paid, pillar2_paystack_ref, pillar2_paid_at, pillar2_expires_at, license_activated_at, license_expires_at, has_paid_pillar3, pillar3_paystack_ref, pillar3_tier, pillar3_started_at, pillar3_expires_at, allow_early_payout_override, last_seen_at, current_active_pillar, updated_at'
          )
          .eq('id', cleanUid)
          .maybeSingle(),
        adminSupabase
          .from('admin_direct_messages')
          .select('*')
          .eq('target_user_id', cleanUid)
          .eq('is_active', true)
          .order('created_at', { ascending: false })
          .limit(5),
      ]);
      profileRow = prof || null;
      directMessages = dmRows || [];
    }

    return NextResponse.json(
      {
        success: true,
        settings: settingsRow || {
          id: 1,
          maintenance_mode: false,
          maintenance_message: 'HorPal is undergoing a scheduled system upgrade. Back shortly!',
          freeze_p1_withdrawals: false,
          freeze_p2_withdrawals: false,
          force_open_friday_payouts: false,
          disable_live_streams: false,
          disable_new_signups: false,
          lock_pillar1: false,
          lock_pillar2: false,
          lock_pillar3: false,
          p1_entry_price_ghs: 50,
          p2_entry_price_ghs: 90,
          p2_renewal_price_ghs: 45,
          p3_weekly_price_ghs: 50,
          p3_pro_price_ghs: 100,
          p3_premium_price_ghs: 200,
          global_announcement_banner: '',
        },
        profile: profileRow,
        directMessages,
        activeDirectMessage: directMessages[0] || null,
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to read enforcement state' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const adminSupabase = getAdminSupabase();
    const resendApiKey =
      process.env.RESEND_API_KEY ||
      process.env.RESEND_API_KEY_MAIN ||
      process.env.RESEND_API_KEY_AFFILIATE;

    const body = await request.json();
    const { action, payload = {} } = body;

    // Allow user heartbeat updates & 1-on-1 direct message acknowledgement without master admin token
    if (action === 'USER_HEARTBEAT') {
      const { userId, pillar } = payload;
      if (userId && /^[0-9a-fA-F-]{36}$/.test(String(userId).trim())) {
        const nowIso = new Date().toISOString();
        const updates: Record<string, any> = { last_seen_at: nowIso };
        if (typeof pillar === 'string' && pillar.trim()) {
          updates.current_active_pillar = pillar.trim();
        }
        await adminSupabase.from('profiles').update(updates).eq('id', String(userId).trim());
      }
      return NextResponse.json({ success: true });
    }

    if (action === 'ACKNOWLEDGE_DIRECT_MESSAGE') {
      const { messageId, userId } = payload;
      const nowIso = new Date().toISOString();
      if (messageId && messageId !== 'ALL') {
        const { data: ackRow } = await adminSupabase
          .from('admin_direct_messages')
          .update({ is_active: false, acknowledged_at: nowIso })
          .eq('id', messageId)
          .select('*')
          .maybeSingle();

        try {
          await adminSupabase.from('admin_audit_logs').insert({
            event_type: 'VIP_BEAM_READ',
            actor_email: ackRow?.target_email || userId || 'User',
            target_user: ackRow?.target_email || ackRow?.target_user_id || userId || '',
            summary: `[VIP BEAM READ] ${ackRow?.target_email || 'User'} acknowledged private message: "${ackRow?.title || 'Executive Directive'}"`,
          });
          await adminSupabase.channel('horpal_godmode_command').send({
            type: 'broadcast',
            event: 'DIRECT_MESSAGE_UPDATED',
            payload: {
              messageId,
              targetUserId: ackRow?.target_user_id || userId,
              acknowledged_at: nowIso,
              timestamp: Date.now(),
            },
          });
        } catch (_) {}

        return NextResponse.json({ success: true, acknowledged_at: nowIso, message: ackRow });
      } else if (userId && /^[0-9a-fA-F-]{36}$/.test(String(userId).trim())) {
        await adminSupabase
          .from('admin_direct_messages')
          .update({ is_active: false, acknowledged_at: nowIso })
          .eq('target_user_id', String(userId).trim())
          .eq('is_active', true);
        return NextResponse.json({ success: true, acknowledged_at: nowIso });
      }
      return NextResponse.json({ success: false, error: 'Missing messageId or userId' }, { status: 400 });
    }

    // Allow in-app user live report submissions or silent Pillar 2 Help Bot submissions without requiring master admin token
    if (action === 'SUBMIT_P2_HELP_MESSAGE') {
      const { userId, userEmail, userName, message } = payload;
      if (!message || typeof message !== 'string') {
        return NextResponse.json({ success: false, error: 'Message is required' }, { status: 400 });
      }
      await adminSupabase.from('pillar2_help_messages').insert({
        user_id: userId && /^[0-9a-fA-F-]{36}$/.test(String(userId)) ? userId : null,
        user_email: userEmail || null,
        user_name: userName || 'Pillar 2 Affiliate',
        message: message.trim(),
        status: 'unread',
      });
      await adminSupabase.from('admin_audit_logs').insert({
        event_type: 'HELP_BOT_MSG',
        actor_email: userEmail || 'affiliate',
        summary: `New Pillar 2 Help Bot message from ${userName || userEmail || 'Affiliate'}`,
      });
      return NextResponse.json({ success: true });
    }

    if (action === 'SUBMIT_LIVE_REPORT') {
      const { Platform, Report_Type, Reason, Details, Reported_User, Reported_By, Stream_ID, Timestamp } = payload;
      const resend = resendApiKey ? new Resend(resendApiKey) : null;

      try {
        await adminSupabase.from('reports').insert([
          {
            content_type: 'live',
            reason: Reason,
            details: Details,
            reported_user_id: Reported_User,
            reporter_id: Reported_By,
          },
        ]);
      } catch (_) {}

      if (resend && process.env.ADMIN_CONTACT_EMAIL) {
        await resend.emails.send({
          from: 'trust-pipeline@resend.dev',
          to: process.env.ADMIN_CONTACT_EMAIL || 'earnmegaservice@gmail.com',
          subject: `[HorPal Trust & Safety] Live Report against ${Reported_User}`,
          html: `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; background-color: #09090b; color: #fff; padding: 20px; border: 1px solid #27272a; border-radius: 8px;">
              <h2 style="color: #fbbf24; text-align: center; text-transform: uppercase;">🚨 NEW LIVE REPORT</h2>
              <div style="background-color: #18181b; padding: 15px; border-left: 4px solid #ef4444; margin: 20px 0;">
                <p><strong>Reported User:</strong> ${Reported_User}</p>
                <p><strong>Reason:</strong> ${Reason}</p>
                <p><strong>Details:</strong> ${Details}</p>
                <p><strong>Reported By:</strong> ${Reported_By}</p>
                <p><strong>Stream ID:</strong> ${Stream_ID}</p>
                <p><strong>Timestamp:</strong> ${Timestamp}</p>
                <p><strong>Platform:</strong> ${Platform} (${Report_Type})</p>
              </div>
            </div>
          `,
        });
      }
      return NextResponse.json({ success: true, message: 'Report submitted successfully' });
    }

    // Verify Admin Authorization
    const authHeader = request.headers.get('Authorization');
    // SECURITY: a static client-side "command key" is NOT authentication (it shipped in the public JS bundle).
    // Only a verified Supabase session belonging to a master admin may pass.
    let isAuthorized = false;
    let adminActorEmail = 'Admin';

    if (!isAuthorized && authHeader) {
      const token = authHeader.replace(/^Bearer\s+/i, '').trim();
      if (token) {
        const {
          data: { user },
        } = await adminSupabase.auth.getUser(token);
        if (user?.email && MASTER_ADMINS.includes(user.email.toLowerCase().trim())) {
          isAuthorized = true;
          adminActorEmail = user.email.toLowerCase().trim();
        }
      }
    }

    if (!isAuthorized) {
      return NextResponse.json({ success: false, error: 'Unauthorized Access' }, { status: 401 });
    }

    const resend = resendApiKey ? new Resend(resendApiKey) : null;

    // -------------------------------------------------------------------------
    // PHASE 1 & 2: PLATFORM SETTINGS & KILL SWITCHES
    // -------------------------------------------------------------------------
    if (action === 'FETCH_PLATFORM_SETTINGS') {
      const { data: settings } = await adminSupabase
        .from('platform_settings')
        .select('*')
        .eq('id', 1)
        .maybeSingle();
      return NextResponse.json({ success: true, settings });
    }

    if (action === 'UPDATE_PLATFORM_SETTINGS' || action === 'GLOBAL_KILL_SWITCH') {
      const updates: Record<string, any> = { updated_at: new Date().toISOString() };
      const allowedBooleanKeys = [
        'maintenance_mode',
        'freeze_p1_withdrawals',
        'freeze_p2_withdrawals',
        'force_open_friday_payouts',
        'disable_live_streams',
        'disable_new_signups',
        'lock_pillar1',
        'lock_pillar2',
        'lock_pillar3',
        'full_screen_popup_active',
      ];
      const allowedNumericKeys = [
        'p1_entry_price_ghs',
        'p2_entry_price_ghs',
        'p2_renewal_price_ghs',
        'p3_weekly_price_ghs',
        'p3_pro_price_ghs',
        'p3_premium_price_ghs',
        'p2_contest_prize_pool_ghs',
      ];
      const allowedStringKeys = [
        'maintenance_message',
        'global_announcement_banner',
        'full_screen_popup_title',
        'full_screen_popup_message',
        'full_screen_popup_cta_text',
        'full_screen_popup_cta_url',
        'full_screen_popup_id',
        'pillar3_custom_system_prompt',
        'p2_contest_deadline',
      ];

      for (const k of allowedBooleanKeys) {
        if (typeof payload[k] === 'boolean') updates[k] = payload[k];
      }
      for (const k of allowedNumericKeys) {
        if (payload[k] !== undefined && Number.isFinite(Number(payload[k]))) {
          updates[k] = Number(payload[k]);
        }
      }
      for (const k of allowedStringKeys) {
        if (typeof payload[k] === 'string') updates[k] = payload[k];
      }
      if (Array.isArray(payload.pillar3_featured_prompts)) {
        updates.pillar3_featured_prompts = payload.pillar3_featured_prompts;
      }

      // Support single switch key + value format: { switchKey: 'maintenance_mode', value: true }
      if (typeof payload.switchKey === 'string' && allowedBooleanKeys.includes(payload.switchKey)) {
        updates[payload.switchKey] = Boolean(payload.value);
      }

      const { data: updatedSettings, error } = await adminSupabase
        .from('platform_settings')
        .upsert({ id: 1, ...updates }, { onConflict: 'id' })
        .select('*')
        .single();

      if (error) {
        return NextResponse.json({ success: false, error: error.message }, { status: 500 });
      }

      try {
        await adminSupabase.channel('horpal_godmode_command').send({
          type: 'broadcast',
          event: 'PLATFORM_SETTINGS_UPDATED',
          payload: { settings: updatedSettings, timestamp: Date.now() },
        });
      } catch (_) {}

      return NextResponse.json({ success: true, settings: updatedSettings });
    }

    // -------------------------------------------------------------------------
    // OVERWATCH STATS + LIVE OVERWATCH MATRIX AUDIT STREAM (#1 & #35)
    // -------------------------------------------------------------------------
    if (action === 'FETCH_ALL_STATS') {
      const staleCutoff = new Date(Date.now() - 120 * 1000).toISOString();
      await adminSupabase
        .from('active_live_streams')
        .update({ is_live: false, ended_at: new Date().toISOString() })
        .eq('is_live', true)
        .lt('last_heartbeat_at', staleCutoff);

      const [
        usersRes,
        p1PaidRes,
        p2ActiveRes,
        p3ActiveRes,
        liveActiveRes,
        coinsDataRes,
        revDataRes,
        pendingP2Res,
        pendingP1Res,
        p1PassRes,
        p2PassRes,
        p3PassRes,
        settingsRes,
        recentAuditRes,
        recentUsersRes,
        recentStreamsRes,
        onlineUsersRes,
        recentDirectMessagesRes,
      ] = await Promise.all([
        applyRealUsersFilter(adminSupabase.from('profiles').select('id', { count: 'exact', head: true })),
        applyRealUsersFilter(
          adminSupabase
            .from('profiles')
            .select('id', { count: 'exact', head: true })
            .or('has_paid_global_chat.eq.true,is_paid.eq.true')
        ),
        adminSupabase
          .from('profiles')
          .select('id', { count: 'exact', head: true })
          .or('has_paid_pillar2.eq.true,is_pillar2_paid.eq.true'),
        adminSupabase
          .from('profiles')
          .select('id', { count: 'exact', head: true })
          .eq('has_paid_pillar3', true),
        adminSupabase
          .from('active_live_streams')
          .select('id', { count: 'exact', head: true })
          .eq('is_live', true),
        applyRealUsersFilter(
          adminSupabase
            .from('profiles')
            .select('coin_balance, coins')
            .or('coin_balance.gt.0,coins.gt.0')
        ),
        applyRealUsersFilter(
          adminSupabase
            .from('profiles')
            .select('affiliate_available_balance')
            .gt('affiliate_available_balance', 0)
        ),
        adminSupabase
          .from('pillar2_payout_requests')
          .select('id, amount_ghs, status, affiliate_email, created_at')
          .in('status', ['pending', 'processing']),
        adminSupabase
          .from('payout_requests')
          .select('id, amount_ghs, amount, status, created_at')
          .in('status', ['pending', 'processing']),
        adminSupabase.from('global_chat_passes').select('amount_ghs, email, paystack_reference, created_at').order('created_at', { ascending: false }).limit(50),
        adminSupabase.from('pillar2_passes').select('amount_ghs, email, paystack_reference, created_at').order('created_at', { ascending: false }).limit(50),
        adminSupabase.from('pillar3_passes').select('amount_ghs, email, paystack_reference, created_at').order('created_at', { ascending: false }).limit(50),
        adminSupabase.from('platform_settings').select('*').eq('id', 1).maybeSingle(),
        adminSupabase.from('admin_audit_logs').select('*').order('created_at', { ascending: false }).limit(25),
        applyRealUsersFilter(
          adminSupabase
            .from('profiles')
            .select('id, username, email, is_bot, persona_kind, created_at')
            .order('created_at', { ascending: false })
            .limit(15)
        ),
        adminSupabase.from('active_live_streams').select('id, host_username, stream_title, is_live, started_at').order('started_at', { ascending: false }).limit(8),
        applyRealUsersFilter(
          adminSupabase
            .from('profiles')
            .select('id, username, full_name, email, avatar_url, last_seen_at, current_active_pillar, is_paid, has_paid_global_chat, has_paid_pillar2, is_pillar2_paid, has_paid_pillar3, affiliate_available_balance, affiliate_total_withdrawn, affiliate_pending_withdrawal, affiliate_balance, allow_early_payout_override')
            .not('last_seen_at', 'is', null)
            .order('last_seen_at', { ascending: false })
            .limit(60)
        ),
        adminSupabase
          .from('admin_direct_messages')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(30),
      ]);

      // Fallback if persona_kind column hasn't been migrated yet
      let users = usersRes.count;
      let p1Paid = p1PaidRes.count;
      let recentUsers = recentUsersRes.data;
      let onlineUsersRows = onlineUsersRes.data;
      if (usersRes.error?.code === '42703') {
        const [fbUsers, fbP1, fbRecent, fbOnline] = await Promise.all([
          applyRealUsersFilter(adminSupabase.from('profiles').select('id', { count: 'exact', head: true }), false),
          applyRealUsersFilter(
            adminSupabase
              .from('profiles')
              .select('id', { count: 'exact', head: true })
              .or('has_paid_global_chat.eq.true,is_paid.eq.true'),
            false
          ),
          applyRealUsersFilter(
            adminSupabase
              .from('profiles')
              .select('id, username, email, is_bot, created_at')
              .order('created_at', { ascending: false })
              .limit(15),
            false
          ),
          applyRealUsersFilter(
            adminSupabase
              .from('profiles')
              .select('id, username, full_name, email, avatar_url, last_seen_at, current_active_pillar, is_paid, has_paid_global_chat, has_paid_pillar2, is_pillar2_paid, has_paid_pillar3, affiliate_available_balance, affiliate_balance, allow_early_payout_override')
              .not('last_seen_at', 'is', null)
              .order('last_seen_at', { ascending: false })
              .limit(60),
            false
          ),
        ]);
        users = fbUsers.count;
        p1Paid = fbP1.count;
        recentUsers = fbRecent.data;
        onlineUsersRows = fbOnline.data;
      }

      const p2Active = p2ActiveRes.count;
      const p3Active = p3ActiveRes.count;
      const liveActive = liveActiveRes.count;
      const coinsData = coinsDataRes.data;
      const revData = revDataRes.data;
      const pendingP2Rows = pendingP2Res.data;
      const pendingP1Rows = pendingP1Res.data;
      const p1PassRows = p1PassRes.data;
      const p2PassRows = p2PassRes.data;
      const p3PassRows = p3PassRes.data;
      const settingsRow = settingsRes.data;
      const recentAuditRows = recentAuditRes.data;
      const recentStreams = recentStreamsRes.data;
      const recentDirectMessages = recentDirectMessagesRes.data;

      const coins = (coinsData || []).reduce(
        (acc, row: any) => acc + Math.max(Number(row.coin_balance || 0), Number(row.coins || 0)),
        0
      );
      const rev = (revData || []).reduce(
        (acc, row: any) => acc + Number(row.affiliate_available_balance ?? 0),
        0
      );

      const pendingP2Count = (pendingP2Rows || []).length;
      const pendingP1Count = (pendingP1Rows || []).length;
      const totalPendingCount = pendingP2Count + pendingP1Count;

      const pendingP2Sum = (pendingP2Rows || []).reduce(
        (acc, r: any) => acc + Number(r.amount_ghs || 0),
        0
      );
      const pendingP1Sum = (pendingP1Rows || []).reduce(
        (acc, r: any) => acc + Number(r.amount_ghs || r.amount || 0),
        0
      );
      const totalPendingGhs = Number((pendingP2Sum + pendingP1Sum).toFixed(2));

      const p1Rev = (p1PassRows || []).reduce((a, r: any) => a + Number(r.amount_ghs || 50), 0);
      const p2Rev = (p2PassRows || []).reduce((a, r: any) => a + Number(r.amount_ghs || 90), 0);
      const p3Rev = (p3PassRows || []).reduce((a, r: any) => a + Number(r.amount_ghs || 100), 0);
      const totalVerifiedPaystackRevenueGhs = Number((p1Rev + p2Rev + p3Rev).toFixed(2));

      // Build unified real-time Overwatch Matrix event feed (#35)
      const matrixEvents: any[] = [];
      for (const log of recentAuditRows || []) {
        matrixEvents.push({
          id: `audit_${log.id}`,
          type: log.event_type || 'ADMIN_ACTION',
          summary: log.summary,
          timestamp: log.created_at,
        });
      }
      for (const p of (p1PassRows || []).slice(0, 6)) {
        matrixEvents.push({
          id: `p1_${p.paystack_reference}`,
          type: 'PAYSTACK_P1',
          summary: `[P1 PAID] ${p.email} unlocked Pillar 1 Global Chat (GH₵ ${Number(p.amount_ghs || 50).toFixed(2)} • Ref: ${p.paystack_reference})`,
          timestamp: p.created_at,
        });
      }
      for (const p of (p2PassRows || []).slice(0, 6)) {
        matrixEvents.push({
          id: `p2_${p.paystack_reference}`,
          type: 'PAYSTACK_P2',
          summary: `[P2 LICENSE] ${p.email} activated Pillar 2 Affiliate Pass (GH₵ ${Number(p.amount_ghs || 90).toFixed(2)} • Ref: ${p.paystack_reference})`,
          timestamp: p.created_at,
        });
      }
      for (const p of (p3PassRows || []).slice(0, 6)) {
        matrixEvents.push({
          id: `p3_${p.paystack_reference}`,
          type: 'PAYSTACK_P3',
          summary: `[P3 AI STUDIO] ${p.email} activated Pillar 3 AI Pass (GH₵ ${Number(p.amount_ghs || 100).toFixed(2)} • Ref: ${p.paystack_reference})`,
          timestamp: p.created_at,
        });
      }
      for (const req of (pendingP2Rows || []).slice(0, 6)) {
        matrixEvents.push({
          id: `payout_${req.id}`,
          type: 'PAYOUT_REQUEST',
          summary: `[PAYOUT QUEUE] ${req.affiliate_email || 'Affiliate'} requested GH₵ ${Number(req.amount_ghs || 0).toFixed(2)} (${req.status})`,
          timestamp: req.created_at,
        });
      }
      for (const st of (recentStreams || []).slice(0, 5)) {
        matrixEvents.push({
          id: `stream_${st.id}`,
          type: 'LIVE_STREAM',
          summary: `[LIVE RADAR] @${st.host_username} broadcast "${st.stream_title}" (${st.is_live ? 'LIVE NOW' : 'Ended'})`,
          timestamp: st.started_at,
        });
      }
      // Defense-in-depth: strictly exclude synthetic/relay/AI accounts from [NEW CITIZEN] feed
      const realRecentUsers = (recentUsers || []).filter((u: any) => !isSyntheticAccount(u));
      for (const u of realRecentUsers.slice(0, 6)) {
        matrixEvents.push({
          id: `signup_${u.id}`,
          type: 'NEW_SIGNUP',
          summary: `[NEW CITIZEN] @${u.username || 'user'} (${u.email || 'verified'}) joined HorPal`,
          timestamp: u.created_at,
        });
      }
      matrixEvents.sort(
        (a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime()
      );

      const nowMsForPresence = Date.now();
      const onlineUsers = (onlineUsersRows || [])
        .filter((u: any) => !isSyntheticAccount(u))
        .map((u: any) => {
          const seenMs = u.last_seen_at ? new Date(u.last_seen_at).getTime() : 0;
          const secondsAgo = seenMs > 0 ? Math.max(0, Math.floor((nowMsForPresence - seenMs) / 1000)) : 999999;
          return {
            ...u,
            secondsAgo,
            isOnlineNow: secondsAgo <= 60,
          };
        });
      const onlineRightNowCount = onlineUsers.filter((u: any) => u.isOnlineNow).length;

      return NextResponse.json({
        success: true,
        totalUsers: users || 0,
        paidP1Users: p1Paid || 0,
        paidP2Users: p2Active || 0,
        paidP3Users: p3Active || 0,
        activeLiveRoomsCount: liveActive || 0,
        totalCoinsInCirculation: coins,
        totalP2AffiliateBalancesGhs: rev,
        totalVerifiedPaystackRevenueGhs,
        pendingPayoutsCount: totalPendingCount,
        pendingPayoutsAmountGhs: totalPendingGhs,
        platformSettings: settingsRow || null,
        matrixEvents: matrixEvents.slice(0, 35),
        onlineUsers,
        onlineRightNowCount,
        recentDirectMessages: recentDirectMessages || [],
        stats: {
          users: users || 0,
          p1Paid: p1Paid || 0,
          p2Active: p2Active || 0,
          p3Active: p3Active || 0,
          live: liveActive || 0,
          coins,
          rev,
          paystackRev: totalVerifiedPaystackRevenueGhs,
          pending: totalPendingCount,
          pendingAmountGhs: totalPendingGhs,
          onlineNow: onlineRightNowCount,
        },
        settings: settingsRow || null,
      });
    }

    // -------------------------------------------------------------------------
    // PHASE 4: LIVE RADAR SURVEILLANCE (ACTIVE STREAMS, GHOST WATCH, WARN, TERMINATE)
    // -------------------------------------------------------------------------
    if (action === 'FETCH_ACTIVE_STREAMS') {
      const staleCutoff = new Date(Date.now() - 120 * 1000).toISOString();
      await adminSupabase
        .from('active_live_streams')
        .update({ is_live: false, ended_at: new Date().toISOString() })
        .eq('is_live', true)
        .lt('last_heartbeat_at', staleCutoff);

      const { data: activeRows } = await adminSupabase
        .from('active_live_streams')
        .select('*')
        .eq('is_live', true)
        .order('started_at', { ascending: false });

      // Also check legacy live_streams table for any live streams not yet in active_live_streams
      const { data: legacyRows } = await adminSupabase
        .from('live_streams')
        .select('*')
        .eq('is_live', true)
        .neq('status', 'ended')
        .order('created_at', { ascending: false })
        .limit(25);

      const byRoom = new Map<string, any>();
      for (const row of activeRows || []) {
        byRoom.set(row.room_name, row);
      }

      for (const leg of legacyRows || []) {
        const rName = leg.livekit_room_name || leg.room_id || `live_${leg.host_id}`;
        if (!byRoom.has(rName) && !leg.admin_terminated) {
          byRoom.set(rName, {
            id: leg.id,
            room_name: rName,
            host_user_id: leg.host_id,
            host_username: leg.host_username || 'Creator',
            host_email: null,
            host_avatar: leg.host_avatar || null,
            stream_title: leg.title || 'Live on HorPal 🔥',
            viewer_count: leg.viewer_count || 1,
            coins_earned: leg.total_coins_earned || 0,
            is_live: true,
            started_at: leg.started_at || leg.created_at || new Date().toISOString(),
          });
        }
      }

      const combined = Array.from(byRoom.values());
      const hostIds = Array.from(new Set(combined.map((s) => s.host_user_id).filter(Boolean)));
      let profileMap: Record<string, any> = {};
      if (hostIds.length > 0) {
        const { data: profs } = await adminSupabase
          .from('profiles')
          .select('id, username, full_name, email, avatar_url')
          .in('id', hostIds);
        for (const p of profs || []) {
          profileMap[p.id] = p;
        }
      }

      const enriched = combined.map((s) => {
        const prof = profileMap[s.host_user_id] || {};
        return {
          ...s,
          host_username: s.host_username || prof.username || 'Creator',
          host_full_name: prof.full_name || s.host_username || prof.username || 'Creator',
          host_email: s.host_email || prof.email || 'N/A',
          host_avatar: s.host_avatar || prof.avatar_url || null,
        };
      });

      return NextResponse.json({ success: true, streams: enriched });
    }

    if (action === 'GHOST_WATCH_TOKEN') {
      const { roomName } = payload;
      if (!roomName || typeof roomName !== 'string') {
        return NextResponse.json({ success: false, error: 'Missing roomName' }, { status: 400 });
      }
      const apiKey = process.env.LIVEKIT_API_KEY;
      const apiSecret = process.env.LIVEKIT_API_SECRET;
      const wsUrl = process.env.NEXT_PUBLIC_LIVEKIT_URL || process.env.LIVEKIT_URL;
      if (!apiKey || !apiSecret || !wsUrl) {
        return NextResponse.json(
          { success: false, error: 'LiveKit credentials not configured' },
          { status: 500 }
        );
      }

      const ghostIdentity = `ghost_admin_${Date.now()}`;
      const at = new AccessToken(apiKey, apiSecret, {
        identity: ghostIdentity,
        name: 'Admin Ghost Observer',
        ttl: '4h',
      });
      at.addGrant({
        room: roomName,
        roomJoin: true,
        canPublish: false,
        canSubscribe: true,
        canPublishData: false,
        hidden: true,
      });
      const token = await at.toJwt();
      return NextResponse.json({
        success: true,
        token,
        wsUrl,
        roomName,
        identity: ghostIdentity,
      });
    }

    if (action === 'BEAM_STREAMER_WARNING') {
      const { streamId, roomName, hostUserId, message } = payload;
      if (!message || typeof message !== 'string') {
        return NextResponse.json({ success: false, error: 'Warning message is required' }, { status: 400 });
      }

      if (roomName) {
        await adminSupabase
          .from('active_live_streams')
          .update({ admin_warning_message: message })
          .eq('room_name', roomName);
      } else if (streamId) {
        await adminSupabase
          .from('active_live_streams')
          .update({ admin_warning_message: message })
          .eq('id', streamId);
      }

      if (hostUserId) {
        await adminSupabase
          .from('live_streams')
          .update({ admin_warning_message: message })
          .eq('host_id', hostUserId)
          .eq('is_live', true);
      }

      try {
        await adminSupabase.channel('horpal_godmode_command').send({
          type: 'broadcast',
          event: 'STREAMER_WARNING',
          payload: {
            streamId,
            roomName,
            hostUserId,
            message,
            timestamp: Date.now(),
          },
        });
      } catch (_) {}

      return NextResponse.json({ success: true });
    }

    if (action === 'FORCE_TERMINATE_STREAM' || action === 'KILL_STREAM') {
      const { streamId, roomName, hostId, hostUserId } = payload;
      const targetHostId = hostUserId || hostId;
      const nowIso = new Date().toISOString();

      if (roomName) {
        await adminSupabase
          .from('active_live_streams')
          .update({ is_live: false, admin_terminated: true, ended_at: nowIso })
          .eq('room_name', roomName);
      }
      if (streamId) {
        await adminSupabase
          .from('active_live_streams')
          .update({ is_live: false, admin_terminated: true, ended_at: nowIso })
          .eq('id', streamId);
        await adminSupabase
          .from('live_streams')
          .update({ is_live: false, status: 'ended', admin_terminated: true, ended_at: nowIso })
          .eq('id', streamId);
      }
      if (targetHostId) {
        await adminSupabase
          .from('active_live_streams')
          .update({ is_live: false, admin_terminated: true, ended_at: nowIso })
          .eq('host_user_id', targetHostId);
        await adminSupabase
          .from('live_streams')
          .update({ is_live: false, status: 'ended', admin_terminated: true, ended_at: nowIso })
          .eq('host_id', targetHostId);
      }

      try {
        await adminSupabase.channel('horpal_godmode_command').send({
          type: 'broadcast',
          event: 'FORCE_TERMINATE_STREAM',
          payload: {
            streamId,
            roomName,
            hostUserId: targetHostId,
            timestamp: Date.now(),
          },
        });
      } catch (_) {}

      return NextResponse.json({ success: true });
    }

    // -------------------------------------------------------------------------
    // PHASE 5: GROUP CHAT LOCKING & MANAGEMENT
    // -------------------------------------------------------------------------
    if (action === 'FETCH_GROUPS') {
      const [
        { data: chatGroups },
        { data: groupsTbl },
        { data: roomsTbl },
        { data: convsTbl },
      ] = await Promise.all([
        adminSupabase.from('chat_groups').select('*').order('created_at', { ascending: false }).limit(50),
        adminSupabase.from('groups').select('*').order('created_at', { ascending: false }).limit(50),
        adminSupabase.from('rooms').select('*').order('created_at', { ascending: false }).limit(50),
        adminSupabase
          .from('conversations')
          .select('*')
          .eq('is_group', true)
          .order('created_at', { ascending: false })
          .limit(50),
      ]);

      const groupMap = new Map<string, any>();
      const registerGroup = (g: any, sourceTable: string) => {
        if (!g || !g.id) return;
        const existing = groupMap.get(g.id);
        groupMap.set(g.id, {
          ...(existing || {}),
          ...g,
          id: g.id,
          name: g.name || existing?.name || 'Unnamed Group',
          is_locked: Boolean(g.is_locked || existing?.is_locked || g.only_admins_can_send || g.only_admins_message),
          locked_reason:
            g.locked_reason ||
            existing?.locked_reason ||
            '🔒 This group chat has been locked by the Administrator. Only Admins can post right now.',
          created_by: g.created_by || existing?.created_by || null,
          creator_username: g.creator_username || existing?.creator_username || null,
          source_table: existing?.source_table || sourceTable,
        });
      };

      (chatGroups || []).forEach((g) => registerGroup(g, 'chat_groups'));
      (groupsTbl || []).forEach((g) => registerGroup(g, 'groups'));
      (roomsTbl || []).forEach((g) => registerGroup(g, 'rooms'));
      (convsTbl || []).forEach((g) => registerGroup(g, 'conversations'));

      const allGroups = Array.from(groupMap.values());
      const creatorIds = Array.from(
        new Set(
          allGroups
            .map((g) => String(g.created_by || '').trim())
            .filter((id) => /^[0-9a-fA-F-]{36}$/.test(id))
        )
      );

      const profileById: Record<string, any> = {};
      if (creatorIds.length > 0) {
        const { data: creatorProfiles } = await adminSupabase
          .from('profiles')
          .select('id, username, full_name, email')
          .in('id', creatorIds);
        for (const p of creatorProfiles || []) {
          profileById[p.id] = p;
        }
      }

      // Also lookup group_members for any group still missing a creator
      const groupIds = allGroups.map((g) => g.id);
      const adminMemberByGroup: Record<string, string> = {};
      if (groupIds.length > 0) {
        const { data: gMembers } = await adminSupabase
          .from('group_members')
          .select('group_id, user_id, role')
          .in('group_id', groupIds);
        const memberUserIds = Array.from(
          new Set((gMembers || []).map((m: any) => m.user_id).filter(Boolean))
        );
        if (memberUserIds.length > 0) {
          const { data: mProfs } = await adminSupabase
            .from('profiles')
            .select('id, username, full_name, email')
            .in('id', memberUserIds);
          for (const p of mProfs || []) {
            profileById[p.id] = p;
          }
        }
        for (const m of gMembers || []) {
          const prof = profileById[m.user_id];
          const uname =
            prof?.username ||
            prof?.full_name ||
            (prof?.email ? prof.email.split('@')[0] : null);
          if (uname && (!adminMemberByGroup[m.group_id] || m.role === 'admin')) {
            adminMemberByGroup[m.group_id] = uname;
          }
        }
      }

      const enrichedGroups = allGroups.map((g) => {
        const prof = g.created_by ? profileById[String(g.created_by)] : null;
        const resolvedUsername =
          (g.creator_username && g.creator_username !== 'Unknown' ? g.creator_username : null) ||
          prof?.username ||
          prof?.full_name ||
          (prof?.email ? prof.email.split('@')[0] : null) ||
          adminMemberByGroup[g.id] ||
          'Admin';

        return {
          ...g,
          creator_username: String(resolvedUsername).replace(/^@+/, ''),
        };
      });

      return NextResponse.json({ success: true, groups: enrichedGroups });
    }

    if (action === 'TOGGLE_GROUP_LOCK' || action === 'LOCK_GROUP') {
      const { groupId, isLocked, lockedReason } = payload;
      if (!groupId || typeof groupId !== 'string') {
        return NextResponse.json({ success: false, error: 'Invalid groupId' }, { status: 400 });
      }

      let nextLocked = typeof isLocked === 'boolean' ? isLocked : true;
      if (typeof isLocked !== 'boolean') {
        const { data: curr } = await adminSupabase
          .from('chat_groups')
          .select('is_locked')
          .eq('id', groupId)
          .maybeSingle();
        if (curr && typeof curr.is_locked === 'boolean') {
          nextLocked = !curr.is_locked;
        }
      }

      const reasonText = nextLocked
        ? lockedReason ||
          '🔒 This group chat has been locked by the Administrator. Only Admins can post right now.'
        : null;

      await Promise.allSettled([
        adminSupabase
          .from('chat_groups')
          .update({
            is_locked: nextLocked,
            locked_reason: reasonText,
            only_admins_can_send: nextLocked,
            only_admins_message: nextLocked,
          })
          .eq('id', groupId),
        adminSupabase
          .from('groups')
          .update({ is_locked: nextLocked, locked_reason: reasonText })
          .eq('id', groupId),
        adminSupabase
          .from('rooms')
          .update({
            is_locked: nextLocked,
            locked_reason: reasonText,
            only_admins_can_send: nextLocked,
            only_admins_message: nextLocked,
          })
          .eq('id', groupId),
        adminSupabase
          .from('conversations')
          .update({
            is_locked: nextLocked,
            locked_reason: reasonText,
            only_admins_can_send: nextLocked,
            only_admins_message: nextLocked,
          })
          .eq('id', groupId),
      ]);

      try {
        await adminSupabase.channel('horpal_godmode_command').send({
          type: 'broadcast',
          event: 'GROUP_LOCK_UPDATED',
          payload: {
            groupId,
            is_locked: nextLocked,
            locked_reason: reasonText,
            timestamp: Date.now(),
          },
        });
      } catch (_) {}

      return NextResponse.json({
        success: true,
        groupId,
        is_locked: nextLocked,
        locked_reason: reasonText,
      });
    }

    if (action === 'DELETE_GROUP') {
      const { groupId } = payload;
      if (!groupId || typeof groupId !== 'string') {
        return NextResponse.json({ success: false, error: 'Invalid groupId' }, { status: 400 });
      }

      await Promise.allSettled([
        adminSupabase.from('messages').delete().eq('group_id', groupId),
        adminSupabase.from('messages').delete().eq('room_id', groupId),
        adminSupabase.from('group_members').delete().eq('group_id', groupId),
        adminSupabase.from('room_participants').delete().eq('room_id', groupId),
        adminSupabase.from('conversation_participants').delete().eq('conversation_id', groupId),
        adminSupabase.from('group_invites').delete().eq('group_id', groupId),
        adminSupabase.from('group_join_requests').delete().eq('group_id', groupId),
        adminSupabase.from('polls').delete().eq('group_id', groupId),
      ]);

      await Promise.allSettled([
        adminSupabase.from('chat_groups').delete().eq('id', groupId),
        adminSupabase.from('groups').delete().eq('id', groupId),
        adminSupabase.from('rooms').delete().eq('id', groupId),
        adminSupabase.from('conversations').delete().eq('id', groupId),
      ]);

      try {
        await adminSupabase.channel('horpal_godmode_command').send({
          type: 'broadcast',
          event: 'GROUP_DELETED',
          payload: { groupId, timestamp: Date.now() },
        });
      } catch (_) {}

      return NextResponse.json({ success: true, deletedGroupId: groupId });
    }

    if (action === 'CLEAR_GROUP_MESSAGES') {
      const { groupId } = payload;
      if (!groupId || typeof groupId !== 'string') {
        return NextResponse.json({ success: false, error: 'Invalid groupId' }, { status: 400 });
      }

      await Promise.allSettled([
        adminSupabase.from('messages').delete().eq('group_id', groupId),
        adminSupabase.from('messages').delete().eq('room_id', groupId),
      ]);

      try {
        await adminSupabase.channel('horpal_godmode_command').send({
          type: 'broadcast',
          event: 'GROUP_MESSAGES_CLEARED',
          payload: { groupId, timestamp: Date.now() },
        });
      } catch (_) {}

      return NextResponse.json({ success: true, groupId });
    }

    if (action === 'INSPECT_GROUP_MESSAGES') {
      const { groupId } = payload;
      if (!groupId || typeof groupId !== 'string') {
        return NextResponse.json({ success: false, error: 'Invalid groupId' }, { status: 400 });
      }

      const { data: msgs, error: msgErr } = await adminSupabase
        .from('messages')
        .select('*')
        .or(`group_id.eq.${groupId},room_id.eq.${groupId}`)
        .order('created_at', { ascending: false })
        .limit(100);

      if (msgErr) {
        return NextResponse.json({ success: false, error: msgErr.message }, { status: 500 });
      }

      const senderIds = Array.from(
        new Set((msgs || []).map((m: any) => m.sender_id).filter(Boolean))
      );
      const senderMap: Record<string, any> = {};
      if (senderIds.length > 0) {
        const { data: senderProfs } = await adminSupabase
          .from('profiles')
          .select('id, username, full_name, email, avatar_url')
          .in('id', senderIds);
        for (const p of senderProfs || []) {
          senderMap[p.id] = p;
        }
      }

      const enrichedMessages = (msgs || []).map((m: any) => {
        const prof = senderMap[m.sender_id] || {};
        return {
          ...m,
          sender_username:
            m.sender_name || prof.username || prof.full_name || (prof.email ? prof.email.split('@')[0] : 'User'),
          sender_email: prof.email || null,
          sender_avatar: m.sender_avatar || prof.avatar_url || null,
        };
      });

      return NextResponse.json({ success: true, messages: enrichedMessages });
    }

    if (action === 'DELETE_SINGLE_GROUP_MESSAGE') {
      const { messageId } = payload;
      if (!messageId || typeof messageId !== 'string') {
        return NextResponse.json({ success: false, error: 'Invalid messageId' }, { status: 400 });
      }
      await adminSupabase.from('messages').delete().eq('id', messageId);
      return NextResponse.json({ success: true, deletedMessageId: messageId });
    }

    // -------------------------------------------------------------------------
    // PHASE 7: FULL 3-PILLAR LICENSE ENFORCER & MASTER USER VAULT
    // -------------------------------------------------------------------------
    if (action === 'FETCH_USERS_VAULT') {
      const {
        searchTerm = '',
        search = '',
        filter = 'ALL',
        country = 'ALL',
        kind = 'real',
        bucket = 'all',
        page = 1,
        pageSize = 25,
        limit,
      } = payload;

      const resolvedPage = Math.max(1, Number(page) || 1);
      const resolvedPageSize = Math.max(
        1,
        Math.min(100, Number(page ? pageSize : limit || pageSize) || 25)
      );
      const from = (resolvedPage - 1) * resolvedPageSize;
      const to = from + resolvedPageSize - 1;

      // Compute LIVE exact counts across all user types (strictly isolating Real Users, AI Personas, Cloudflare Personas, Relay Accounts)
      const [
        realCntRes,
        aiCntRes,
        aiReadyCntRes,
        aiLocSyncedCntRes,
        cfCntRes,
        cfReadyCntRes,
        cfWwCntRes,
        cfBgCntRes,
        cfWmCntRes,
        cfBmCntRes,
        relayCntRes,
        relayReadyCntRes,
        relayLocSyncedCntRes,
        allCntRes,
      ] = await Promise.all([
        applyRealUsersFilter(
          adminSupabase.from('profiles').select('id', { count: 'exact', head: true })
        ),
        adminSupabase
          .from('profiles')
          .select('id', { count: 'exact', head: true })
          .or('persona_kind.eq.groq_ai,email.ilike.%@personas.horpal.com'),
        adminSupabase
          .from('profiles')
          .select('id', { count: 'exact', head: true })
          .eq('persona_kind', 'groq_ai')
          .eq('persona_is_ready', true),
        adminSupabase
          .from('profiles')
          .select('id', { count: 'exact', head: true })
          .eq('persona_kind', 'groq_ai')
          .not('country_name', 'is', null)
          .not('city', 'is', null),
        adminSupabase
          .from('profiles')
          .select('id', { count: 'exact', head: true })
          .or('persona_kind.eq.cf_bucket,email.ilike.%@cfpersonas.horpal.com'),
        adminSupabase
          .from('profiles')
          .select('id', { count: 'exact', head: true })
          .eq('persona_kind', 'cf_bucket')
          .eq('persona_is_ready', true),
        adminSupabase
          .from('profiles')
          .select('id', { count: 'exact', head: true })
          .eq('persona_kind', 'cf_bucket')
          .eq('persona_bucket', 'white-women'),
        adminSupabase
          .from('profiles')
          .select('id', { count: 'exact', head: true })
          .eq('persona_kind', 'cf_bucket')
          .eq('persona_bucket', 'black-girls'),
        adminSupabase
          .from('profiles')
          .select('id', { count: 'exact', head: true })
          .eq('persona_kind', 'cf_bucket')
          .eq('persona_bucket', 'white-men'),
        adminSupabase
          .from('profiles')
          .select('id', { count: 'exact', head: true })
          .eq('persona_kind', 'cf_bucket')
          .in('persona_bucket', ['black-boys', 'black-men']),
        adminSupabase
          .from('profiles')
          .select('id', { count: 'exact', head: true })
          .or('persona_kind.eq.admin_relay,email.ilike.%@relay.horpal.com'),
        adminSupabase
          .from('profiles')
          .select('id', { count: 'exact', head: true })
          .eq('persona_kind', 'admin_relay')
          .eq('persona_is_ready', true),
        adminSupabase
          .from('profiles')
          .select('id', { count: 'exact', head: true })
          .eq('persona_kind', 'admin_relay')
          .not('country_name', 'is', null)
          .not('city', 'is', null),
        adminSupabase.from('profiles').select('id', { count: 'exact', head: true }),
      ]);

      const isMissingPersonaKind = (err: any) =>
        Boolean(
          err &&
            (err.code === '42703' || err.code === 'PGRST204') &&
            /persona_kind/i.test(String(err.message || ''))
        );

      const schemaMissing = Boolean(
        isMissingPersonaKind(realCntRes.error) ||
          isMissingPersonaKind(aiCntRes.error) ||
          isMissingPersonaKind(relayCntRes.error)
      );

      let realCount = realCntRes.count || 0;
      if (schemaMissing) {
        const fbReal = await applyRealUsersFilter(
          adminSupabase.from('profiles').select('id', { count: 'exact', head: true }),
          false
        );
        realCount = fbReal.count || 0;
      }

      const counts = {
        real: schemaMissing ? realCount : realCntRes.count || 0,
        ai: schemaMissing ? 0 : aiCntRes.count || 0,
        aiReady: schemaMissing ? 0 : aiReadyCntRes.count || 0,
        aiLocationsSynced: schemaMissing ? 0 : aiLocSyncedCntRes.count || 0,
        cfBucket: schemaMissing ? 0 : cfCntRes.count || 0,
        cfBucketReady: schemaMissing ? 0 : cfReadyCntRes.count || 0,
        cfBuckets: {
          'white-women': schemaMissing ? 0 : cfWwCntRes.count || 0,
          'black-girls': schemaMissing ? 0 : cfBgCntRes.count || 0,
          'white-men': schemaMissing ? 0 : cfWmCntRes.count || 0,
          'black-men': schemaMissing ? 0 : cfBmCntRes.count || 0,
        },
        relay: schemaMissing ? 0 : relayCntRes.count || 0,
        relayReady: schemaMissing ? 0 : relayReadyCntRes.count || 0,
        relayLocationsSynced: schemaMissing ? 0 : relayLocSyncedCntRes.count || 0,
        all: allCntRes.count || 0,
      };

      // If persona_kind column is genuinely missing, NEVER mix real users into AI/Cloudflare/Relay tabs
      if (schemaMissing && (kind === 'ai' || kind === 'cf_bucket' || kind === 'relay')) {
        const rawErr =
          realCntRes.error?.message || aiCntRes.error?.message || relayCntRes.error?.message || '';
        return NextResponse.json({
          success: true,
          users: [],
          totalMatching: 0,
          page: 1,
          pageSize: resolvedPageSize,
          totalPages: 1,
          counts,
          availableCountries: [],
          schemaMissing: true,
          diagnostic: `SQL error: ${rawErr || 'persona_kind column missing on profiles'}. Run 20261226_cloudflare_bucket_personas.sql in the SQL Editor, then refresh.`,
        });
      }

      const buildVaultQuery = (applyPersonaKind: boolean, useFallbackSelect = false) => {
        const selectCols: string = useFallbackSelect ? ADMIN_VAULT_SELECT_FALLBACK : ADMIN_VAULT_SELECT;
        let q: any = (adminSupabase.from('profiles') as any)
          .select(selectCols, { count: 'exact' })
          .order('created_at', { ascending: false })
          .range(from, to);

        let hasOrClause = false;
        if (applyPersonaKind) {
          if (kind === 'real') {
            q = applyRealUsersFilter(q, true);
          } else if (kind === 'ai') {
            q = q.or('persona_kind.eq.groq_ai,email.ilike.%@personas.horpal.com');
            hasOrClause = true;
          } else if (kind === 'cf_bucket') {
            q = q.eq('persona_kind', 'cf_bucket');
            const cleanBucket = String(bucket || 'all').toLowerCase().trim();
            if (cleanBucket && cleanBucket !== 'all') {
              if (cleanBucket === 'black-men' || cleanBucket === 'black-boys') {
                q = q.in('persona_bucket', ['black-boys', 'black-men']);
              } else {
                q = q.eq('persona_bucket', cleanBucket);
              }
            }
          } else if (kind === 'relay') {
            q = q.or('persona_kind.eq.admin_relay,email.ilike.%@relay.horpal.com');
            hasOrClause = true;
          }
        } else if (kind === 'real') {
          q = applyRealUsersFilter(q, false);
        }

        const cleanCountry = String(country || '').trim().toUpperCase();
        if (cleanCountry && cleanCountry !== 'ALL' && /^[A-Z]{2}$/.test(cleanCountry)) {
          q = q.eq('country_code', cleanCountry);
        }

        const trimmed = String(searchTerm || search || '').trim();
        if (trimmed) {
          const safeTrim = trimmed.replace(/[,()%*]/g, ' ').trim();
          if (/^[0-9a-fA-F-]{36}$/.test(trimmed)) {
            q = q.eq('id', trimmed);
          } else if (safeTrim && !hasOrClause) {
            q = q.or(
              `username.ilike.%${safeTrim}%,email.ilike.%${safeTrim}%,full_name.ilike.%${safeTrim}%,affiliate_code.ilike.%${safeTrim}%`
            );
          } else if (safeTrim && hasOrClause) {
            q = q.ilike('email', `%${safeTrim}%`);
          }
        } else {
          if (filter === 'P1_PAID') {
            if (!hasOrClause) q = q.or('has_paid_global_chat.eq.true,is_paid.eq.true');
            else q = q.eq('has_paid_global_chat', true);
          }
          if (filter === 'P1_UNPAID') q = q.eq('has_paid_global_chat', false);
          if (filter === 'P2_PAID' || filter === 'P2_AFFILIATES') {
            if (!hasOrClause) q = q.or('has_paid_pillar2.eq.true,is_pillar2_paid.eq.true');
            else q = q.eq('has_paid_pillar2', true);
          }
          if (filter === 'P2_UNPAID') q = q.eq('has_paid_pillar2', false);
          if (filter === 'P3_PAID') q = q.eq('has_paid_pillar3', true);
          if (filter === 'P3_UNPAID') q = q.eq('has_paid_pillar3', false);
          if (filter === 'UNPAID') {
            q = q
              .eq('has_paid_global_chat', false)
              .eq('has_paid_pillar2', false)
              .eq('has_paid_pillar3', false);
          }
          if (filter === 'PRO') {
            if (!hasOrClause) q = q.or('is_pro.eq.true,is_premium.eq.true');
            else q = q.eq('is_premium', true);
          }
          if (filter === 'FROZEN') q = q.or('wallet_frozen.eq.true,is_wallet_frozen.eq.true');
          if (filter === 'BANNED') {
            if (!hasOrClause) q = q.or('is_banned.eq.true,is_suspended.eq.true,status.eq.suspended');
            else q = q.eq('is_suspended', true);
          }
          if (filter === 'FACE_PENDING') q = q.eq('face_verification_status', 'pending_review');
          if (filter === 'VPN_MISMATCH') q = q.eq('location_timezone_mismatch', true);
        }
        return q;
      };

      let { data: users, count: totalMatching, error } = await buildVaultQuery(!schemaMissing, false);

      // If an optional select column (such as is_vip or is_banned) is absent, cleanly retry using '*'
      // WITHOUT falsely claiming persona_kind is missing!
      if (error && (error.code === '42703' || error.code === 'PGRST204')) {
        const retryWithWildcard = await buildVaultQuery(!schemaMissing, true);
        users = retryWithWildcard.data;
        totalMatching = retryWithWildcard.count;
        error = retryWithWildcard.error;
      }

      if (error && (error.code === '42703' || error.code === 'PGRST204')) {
        if (isMissingPersonaKind(error) && (kind === 'ai' || kind === 'cf_bucket' || kind === 'relay')) {
          return NextResponse.json({
            success: true,
            users: [],
            totalMatching: 0,
            page: 1,
            pageSize: resolvedPageSize,
            totalPages: 1,
            counts,
            availableCountries: [],
            schemaMissing: true,
            diagnostic: `SQL error (${error.code}): ${error.message}`,
          });
        }
        const retrySafe = await buildVaultQuery(false, true);
        users = retrySafe.data;
        totalMatching = retrySafe.count;
        error = retrySafe.error;
      }

      if (error) {
        return NextResponse.json(
          {
            success: false,
            error: `User Vault query failed (${error.code || 'SQL_ERROR'}): ${error.message}`,
          },
          { status: 500 }
        );
      }

      const rawSafeUsers =
        kind === 'real' ? (users || []).filter((u: any) => !isSyntheticAccount(u)) : users || [];
      const safeUsers = rawSafeUsers.map((u: any) => {
        const subTier = String(u?.subscription_tier || 'free').toLowerCase();
        return {
          ...u,
          is_vip: Boolean(u?.is_vip === true || subTier === 'vip'),
          is_premium: Boolean(
            u?.is_premium === true || u?.is_pro === true || subTier === 'premium' || subTier === 'vip'
          ),
        };
      });

      const countryMap = new Map<string, string>();
      for (const u of safeUsers) {
        const cc = String(u?.country_code || '').trim().toUpperCase();
        if (cc && !countryMap.has(cc)) {
          countryMap.set(cc, String(u?.country_name || cc));
        }
      }
      const availableCountries = Array.from(countryMap.entries())
        .map(([code, name]) => ({ code, name }))
        .sort((a, b) => a.name.localeCompare(b.name));

      const resolvedTotal = Number(totalMatching ?? safeUsers.length ?? 0);
      const totalPages = Math.max(1, Math.ceil(resolvedTotal / resolvedPageSize));

      return NextResponse.json({
        success: true,
        users: safeUsers,
        totalMatching: resolvedTotal,
        page: resolvedPage,
        pageSize: resolvedPageSize,
        totalPages,
        counts,
        availableCountries,
        schemaMissing,
      });
    }

    if (action === 'ADMIN_SET_PILLAR_ACCESS') {
      let { userId, pillar, mode, pillarAction } = payload;
      if (pillarAction && (!pillar || !mode)) {
        const actionMap: Record<string, { pillar: number; mode: string }> = {
          GRANT_P1_FREE: { pillar: 1, mode: 'grant_free' },
          GRANT_P1_PRO_30D: { pillar: 1, mode: 'grant_pro' },
          GRANT_P1_PREMIUM_1YR: { pillar: 1, mode: 'grant_premium' },
          REVOKE_P1: { pillar: 1, mode: 'revoke' },
          GRANT_P2_1YR: { pillar: 2, mode: 'grant_1yr' },
          EXTEND_P2_1YR: { pillar: 2, mode: 'extend_1yr' },
          EXPIRE_P2_RENEWAL: { pillar: 2, mode: 'force_expire_renewal' },
          REVOKE_P2: { pillar: 2, mode: 'revoke' },
          GRANT_P3_WEEKLY_7D: { pillar: 3, mode: 'grant_weekly' },
          GRANT_P3_PRO_30D: { pillar: 3, mode: 'grant_pro' },
          GRANT_P3_PREMIUM_1YR: { pillar: 3, mode: 'grant_premium' },
          REVOKE_P3: { pillar: 3, mode: 'revoke' },
        };
        if (actionMap[pillarAction]) {
          pillar = actionMap[pillarAction].pillar;
          mode = actionMap[pillarAction].mode;
        }
      }
      if (!userId || typeof userId !== 'string' || ![1, 2, 3].includes(Number(pillar)) || !mode) {
        return NextResponse.json(
          { success: false, error: 'Invalid ADMIN_SET_PILLAR_ACCESS payload' },
          { status: 400 }
        );
      }

      const { data: prof } = await adminSupabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

      if (!prof) {
        return NextResponse.json({ success: false, error: 'User profile not found' }, { status: 404 });
      }

      const userEmail = String(prof.email || prof.pillar2_email || '').trim().toLowerCase();
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      let updates: Record<string, any> = { updated_at: nowIso };

      if (!prof.account_password && userEmail) {
        const provisioned = await ensureUserWithPassword(userEmail, prof.full_name, prof.phone);
        if (provisioned.accountPassword) {
          updates.account_password = provisioned.accountPassword;
        }
      }

      if (Number(pillar) === 1) {
        if (mode === 'grant_free') {
          const ref = `ADMIN_P1_PASS_${nowMs}`;
          updates = {
            ...updates,
            has_paid_global_chat: true,
            is_paid: true,
            global_chat_paystack_ref: ref,
            subscription_tier: 'free',
            is_pro: false,
            is_premium: false,
            subscription_started_at: nowIso,
            subscription_expires_at: null,
          };
          await adminSupabase.from('global_chat_passes').upsert(
            {
              paystack_reference: ref,
              email: userEmail || `user_${userId}@earnmega.com`,
              amount_ghs: 50,
              claimed_by_user_id: userId,
            },
            { onConflict: 'paystack_reference' }
          );
        } else if (mode === 'grant_pro') {
          const ref = `ADMIN_P1_PRO_${nowMs}`;
          const expIso = new Date(nowMs + 30 * 86400000).toISOString();
          updates = {
            ...updates,
            has_paid_global_chat: true,
            is_paid: true,
            global_chat_paystack_ref: ref,
            subscription_tier: 'pro',
            is_pro: true,
            is_premium: false,
            subscription_started_at: nowIso,
            subscription_expires_at: expIso,
          };
          await adminSupabase.from('global_chat_passes').upsert(
            {
              paystack_reference: ref,
              email: userEmail || `user_${userId}@earnmega.com`,
              amount_ghs: 100,
              claimed_by_user_id: userId,
            },
            { onConflict: 'paystack_reference' }
          );
        } else if (mode === 'grant_premium') {
          const ref = `ADMIN_P1_PRM_${nowMs}`;
          const expIso = new Date(nowMs + 365 * 86400000).toISOString();
          updates = {
            ...updates,
            has_paid_global_chat: true,
            is_paid: true,
            global_chat_paystack_ref: ref,
            subscription_tier: 'premium',
            is_pro: true,
            is_premium: true,
            subscription_started_at: nowIso,
            subscription_expires_at: expIso,
          };
          await adminSupabase.from('global_chat_passes').upsert(
            {
              paystack_reference: ref,
              email: userEmail || `user_${userId}@earnmega.com`,
              amount_ghs: 200,
              claimed_by_user_id: userId,
            },
            { onConflict: 'paystack_reference' }
          );
        } else if (mode === 'revoke') {
          updates = {
            ...updates,
            has_paid_global_chat: false,
            is_paid: false,
            global_chat_paystack_ref: null,
            subscription_tier: 'free',
            is_pro: false,
            is_premium: false,
            subscription_started_at: null,
            subscription_expires_at: null,
          };
          await adminSupabase.from('global_chat_passes').delete().eq('claimed_by_user_id', userId);
          if (userEmail) {
            await adminSupabase.from('global_chat_passes').delete().ilike('email', userEmail);
          }
        }
      } else if (Number(pillar) === 2) {
        if (mode === 'grant_1yr') {
          const ref = `ADMIN_P2_1YR_${nowMs}`;
          const expIso = new Date(nowMs + 365 * 86400000).toISOString();
          updates = {
            ...updates,
            has_paid_pillar2: true,
            is_pillar2_paid: true,
            pillar2_paystack_ref: ref,
            pillar2_paid_at: nowIso,
            pillar2_expires_at: expIso,
            license_activated_at: nowIso,
            license_expires_at: expIso,
          };
          await adminSupabase.from('pillar2_passes').upsert(
            {
              paystack_reference: ref,
              email: userEmail || `user_${userId}@earnmega.com`,
              amount_ghs: 90,
              pass_type: 'registration_1yr',
              claimed_by_user_id: userId,
            },
            { onConflict: 'paystack_reference' }
          );
        } else if (mode === 'extend_1yr') {
          const curExp = prof.pillar2_expires_at ? new Date(prof.pillar2_expires_at).getTime() : 0;
          const baseMs = prof.has_paid_pillar2 && curExp > nowMs ? curExp : nowMs;
          const expIso = new Date(baseMs + 365 * 86400000).toISOString();
          const ref = prof.pillar2_paystack_ref || `ADMIN_P2_EXT_${nowMs}`;
          updates = {
            ...updates,
            has_paid_pillar2: true,
            is_pillar2_paid: true,
            pillar2_paystack_ref: ref,
            pillar2_paid_at: prof.pillar2_paid_at || nowIso,
            pillar2_expires_at: expIso,
            license_activated_at: prof.license_activated_at || nowIso,
            license_expires_at: expIso,
          };
          await adminSupabase.from('pillar2_passes').upsert(
            {
              paystack_reference: ref,
              email: userEmail || `user_${userId}@earnmega.com`,
              amount_ghs: 90,
              pass_type: 'registration_1yr',
              claimed_by_user_id: userId,
            },
            { onConflict: 'paystack_reference' }
          );
        } else if (mode === 'force_expire_renewal') {
          const expiredIso = new Date(nowMs - 60000).toISOString();
          const ref = prof.pillar2_paystack_ref || `ADMIN_P2_EXPIRED_${nowMs}`;
          updates = {
            ...updates,
            has_paid_pillar2: false,
            is_pillar2_paid: false,
            pillar2_paystack_ref: ref,
            pillar2_expires_at: expiredIso,
            license_expires_at: expiredIso,
          };
          await adminSupabase.from('pillar2_passes').delete().eq('claimed_by_user_id', userId);
          if (userEmail) {
            await adminSupabase.from('pillar2_passes').delete().ilike('email', userEmail);
          }
        } else if (mode === 'revoke') {
          updates = {
            ...updates,
            has_paid_pillar2: false,
            is_pillar2_paid: false,
            pillar2_paystack_ref: null,
            pillar2_paid_at: null,
            pillar2_expires_at: null,
            license_activated_at: null,
            license_expires_at: null,
          };
          await adminSupabase.from('pillar2_passes').delete().eq('claimed_by_user_id', userId);
          if (userEmail) {
            await adminSupabase.from('pillar2_passes').delete().ilike('email', userEmail);
          }
        }
      } else if (Number(pillar) === 3) {
        if (mode === 'grant_weekly' || mode === 'grant_pro' || mode === 'grant_premium') {
          const days = mode === 'grant_weekly' ? 7 : mode === 'grant_pro' ? 30 : 365;
          const tier = mode === 'grant_weekly' ? 'weekly' : mode === 'grant_pro' ? 'pro' : 'premium';
          const amt = mode === 'grant_weekly' ? 50 : mode === 'grant_pro' ? 100 : 200;
          const ref = `ADMIN_P3_${tier.toUpperCase()}_${nowMs}`;
          const curExp = prof.pillar3_expires_at ? new Date(prof.pillar3_expires_at).getTime() : 0;
          const baseMs = prof.has_paid_pillar3 && curExp > nowMs ? curExp : nowMs;
          const expIso = new Date(baseMs + days * 86400000).toISOString();

          updates = {
            ...updates,
            has_paid_pillar3: true,
            pillar3_tier: tier,
            pillar3_paystack_ref: ref,
            pillar3_started_at: prof.pillar3_started_at || nowIso,
            pillar3_expires_at: expIso,
          };
          await adminSupabase.from('pillar3_passes').upsert(
            {
              paystack_reference: ref,
              email: userEmail || `user_${userId}@earnmega.com`,
              amount_ghs: amt,
              plan_tier: tier,
              duration_days: days,
              user_id: userId,
              claimed_by_user_id: userId,
              claimed: true,
            },
            { onConflict: 'paystack_reference' }
          );
        } else if (mode === 'revoke') {
          const expiredIso = new Date(nowMs - 60000).toISOString();
          updates = {
            ...updates,
            has_paid_pillar3: false,
            pillar3_tier: 'none',
            pillar3_paystack_ref: null,
            pillar3_expires_at: expiredIso,
          };
          await adminSupabase.from('pillar3_passes').delete().eq('user_id', userId);
          await adminSupabase.from('pillar3_passes').delete().eq('claimed_by_user_id', userId);
          if (userEmail) {
            await adminSupabase.from('pillar3_passes').delete().ilike('email', userEmail);
          }
        }
      }

      const { data: updatedUser, error: updErr } = await adminSupabase
        .from('profiles')
        .update(updates)
        .eq('id', userId)
        .select('*')
        .single();

      if (updErr) {
        return NextResponse.json({ success: false, error: updErr.message }, { status: 500 });
      }

      try {
        await adminSupabase.from('admin_audit_logs').insert({
          event_type: 'ADMIN_ACTION',
          actor_email: 'Admin',
          target_user: userEmail || userId,
          summary: `[LICENSE OVERRIDE] Set Pillar ${pillar} -> ${mode} for ${userEmail || userId}`,
        });
        await adminSupabase.channel('horpal_godmode_command').send({
          type: 'broadcast',
          event: 'PILLAR_ACCESS_UPDATED',
          payload: {
            userId,
            pillar: Number(pillar),
            mode,
            profile: updatedUser,
            timestamp: Date.now(),
          },
        });
      } catch (_) {}

      return NextResponse.json({ success: true, user: updatedUser, profile: updatedUser });
    }

    // -------------------------------------------------------------------------
    // EXISTING ADMIN ACTIONS (WARNINGS, BALANCES, BANS, PAYOUTS, CONTESTS)
    // -------------------------------------------------------------------------
    if (action === 'SEND_WARNING_EMAIL') {
      const { email, warningText, reason, strikeCount } = payload;

      if (resend) {
        await resend.emails.send({
          from: 'HorPal Trust & Safety <safety@horpal.com>',
          to: email,
          bcc: 'horpalservice@gmail.com',
          subject: '[URGENT] Official HorPal Administrative Warning',
          html: `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; background-color: #050811; color: #fff; padding: 20px; border: 1px solid #ef4444; border-radius: 8px;">
              <h2 style="color: #ef4444; text-align: center; text-transform: uppercase;">⚠️ Official Warning Strike</h2>
              <p>This is an official administrative warning regarding your HorPal account.</p>
              <div style="background-color: #1a0f14; padding: 15px; border-left: 4px solid #ef4444; margin: 20px 0;">
                <p><strong>Reason:</strong> ${reason}</p>
                <p><strong>Message:</strong> ${warningText}</p>
                <p><strong>Total Strikes:</strong> ${strikeCount}</p>
              </div>
              <p>Failure to comply with HorPal Community Guidelines may result in immediate account suspension or financial freeze.</p>
              <p style="text-align: center; margin-top: 30px; font-size: 12px; color: #9ca3af;">
                HorPal Trust & Safety Team<br/>
                If you believe this was an error, please contact horpalservice@gmail.com
              </p>
            </div>
          `,
        });
      }
      return NextResponse.json({ success: true, message: 'Warning email sent' });
    }

    if (action === 'SEND_PAYOUT_OTP') {
      const otp = Math.floor(100000 + Math.random() * 900000).toString();
      if (resend) {
        await resend.emails.send({
          from: 'HorPal Admin Ops <admin@horpal.com>',
          to: 'horpalservice@gmail.com',
          subject: `Admin Payout OTP: ${otp}`,
          html: `
            <h2>Friday Payout Authorization</h2>
            <p>Your one-time password to approve payouts is: <strong style="font-size: 24px;">${otp}</strong></p>
          `,
        });
      }
      return NextResponse.json({ success: true, otp, message: 'OTP dispatched' });
    }

    if (action === 'ADMIN_ALERT') {
      const { message, level = 'info' } = payload;
      if (resend) {
        await resend.emails.send({
          from: 'HorPal System Alerts <alerts@horpal.com>',
          to: 'horpalservice@gmail.com',
          subject: `[Admin Alert - ${level.toUpperCase()}] New System Event`,
          html: `<p><strong>Alert:</strong> ${message}</p>`,
        });
      }
      return NextResponse.json({ success: true, message: 'Alert sent' });
    }

    if (action === 'UPDATE_USER_ROLES') {
      const { userId, updates } = payload;
      const { data, error } = await adminSupabase
        .from('profiles')
        .update({ ...updates, updated_at: new Date().toISOString() })
        .eq('id', userId)
        .select('*')
        .single();
      if (error) throw error;

      try {
        await adminSupabase.channel('horpal_godmode_command').send({
          type: 'broadcast',
          event: 'USER_ENFORCEMENT_UPDATED',
          payload: { userId, profile: data, timestamp: Date.now() },
        });
      } catch (_) {}

      return NextResponse.json({ success: true, user: data });
    }

    if (action === 'UPDATE_USER_BALANCE') {
      const { userId, type, actionType, amount } = payload;
      if (!userId || typeof userId !== 'string' || typeof amount !== 'number' || amount <= 0) {
        return NextResponse.json({ success: false, error: 'Invalid balance request' });
      }

      if (type === 'ghs') {
        const mode = actionType === 'add' ? 'add' : 'deduct';
        const { data: rpcRes, error: rpcErr } = await adminSupabase.rpc('admin_adjust_affiliate_balance', {
          p_user_id: userId,
          p_mode: mode,
          p_amount: amount,
          p_admin_email: adminActorEmail,
          p_note: `Admin balance override: ${mode} ${amount} GHS`,
        });
        if (rpcErr || !rpcRes?.success) {
          return NextResponse.json({ success: false, error: rpcErr?.message || rpcRes?.error || 'Balance update failed' }, { status: 500 });
        }
        const { data: updatedUser } = await adminSupabase.from('profiles').select('*').eq('id', userId).single();
        return NextResponse.json({ success: true, user: updatedUser });
      }

      const { data: user } = await adminSupabase.from('profiles').select('*').eq('id', userId).single();
      if (!user) return NextResponse.json({ success: false, error: 'User not found' });

      const updates: any = { updated_at: new Date().toISOString() };
      if (type === 'coins') {
        const curCoins = Math.max(Number(user.coin_balance || 0), Number(user.coins || 0));
        const nextCoins = actionType === 'add' ? curCoins + amount : Math.max(0, curCoins - amount);
        updates.coin_balance = nextCoins;
        updates.coins = nextCoins;
      }

      const { data, error } = await adminSupabase
        .from('profiles')
        .update(updates)
        .eq('id', userId)
        .select('*')
        .single();
      if (error) throw error;

      try {
        await adminSupabase.from('wallet_transactions').insert([
          {
            user_id: userId,
            type: 'ADMIN_COIN_ADJUST',
            status: 'completed',
            amount_ghs: null,
            coin_amount: actionType === 'add' ? amount : -amount,
            description: `Admin balance override: ${actionType} ${amount} ${type}`,
          },
        ]);
      } catch (_) {}

      return NextResponse.json({ success: true, user: data });
    }

    if (action === 'BAN_USER') {
      const { userId } = payload;
      if (!userId || typeof userId !== 'string') {
        return NextResponse.json({ success: false, error: 'Invalid userId' });
      }
      const { data: updatedUser } = await adminSupabase
        .from('profiles')
        .update({
          is_banned: true,
          is_suspended: true,
          status: 'suspended',
          is_wallet_frozen: true,
          updated_at: new Date().toISOString(),
        })
        .eq('id', userId)
        .select('*')
        .maybeSingle();

      try {
        await adminSupabase.channel('horpal_godmode_command').send({
          type: 'broadcast',
          event: 'ACCOUNT_SUSPENDED',
          payload: { target: userId, is_banned: true, profile: updatedUser },
        });
      } catch (_) {}

      return NextResponse.json({ success: true, user: updatedUser });
    }

    if (action === 'UNBAN_USER') {
      const { userId } = payload;
      if (!userId || typeof userId !== 'string') {
        return NextResponse.json({ success: false, error: 'Invalid userId' });
      }
      const { data: updatedUser } = await adminSupabase
        .from('profiles')
        .update({
          is_banned: false,
          is_suspended: false,
          status: 'active',
          is_wallet_frozen: false,
          updated_at: new Date().toISOString(),
        })
        .eq('id', userId)
        .select('*')
        .maybeSingle();

      try {
        await adminSupabase.channel('horpal_godmode_command').send({
          type: 'broadcast',
          event: 'ACCOUNT_RESTORED',
          payload: { target: userId, profile: updatedUser },
        });
      } catch (_) {}

      return NextResponse.json({ success: true, user: updatedUser });
    }

    if (
      action === 'toggle_suspend_user' ||
      action === 'TOGGLE_SUSPEND_USER' ||
      action === 'SUSPEND_USER' ||
      action === 'UNSUSPEND_USER'
    ) {
      const userId = String(payload?.userId || body?.userId || '').trim();
      if (!userId) {
        return NextResponse.json({ success: false, error: 'Invalid userId' }, { status: 400 });
      }

      const { data: currentProf } = await adminSupabase
        .from('profiles')
        .select('id, email, username, is_suspended, suspended_pillars, suspension_reason')
        .eq('id', userId)
        .maybeSingle();

      const explicitFlag =
        typeof payload?.isSuspended === 'boolean'
          ? payload.isSuspended
          : typeof payload?.is_suspended === 'boolean'
          ? payload.is_suspended
          : typeof body?.isSuspended === 'boolean'
          ? body.isSuspended
          : typeof body?.is_suspended === 'boolean'
          ? body.is_suspended
          : undefined;

      const rawPillarsInput = payload?.suspendedPillars ?? payload?.suspended_pillars ?? body?.suspendedPillars;
      const hasExplicitPillars = Array.isArray(rawPillarsInput);

      const nextSuspendedFlag =
        action === 'SUSPEND_USER'
          ? true
          : action === 'UNSUSPEND_USER'
          ? false
          : typeof explicitFlag === 'boolean'
          ? explicitFlag
          : !Boolean(currentProf?.is_suspended);

      let nextPillars: SuspensionPillarKey[] = [];
      let nextFullSuspended = false;

      if (action === 'UNSUSPEND_USER' || (!hasExplicitPillars && !nextSuspendedFlag)) {
        nextPillars = [];
        nextFullSuspended = false;
      } else if (hasExplicitPillars) {
        const cleaned = normalizeSuspendedPillars(rawPillarsInput);
        if (cleaned.includes('all') || CONCRETE_PILLARS.every((p) => cleaned.includes(p))) {
          nextPillars = ['all'];
          nextFullSuspended = true;
        } else {
          nextPillars = cleaned;
          nextFullSuspended = false;
        }
      } else if (nextSuspendedFlag) {
        nextPillars = ['all'];
        nextFullSuspended = true;
      }

      const anySuspended = nextFullSuspended || nextPillars.length > 0;

      const rawReason =
        payload?.reason ??
        payload?.suspension_reason ??
        payload?.suspensionReason ??
        body?.reason ??
        body?.suspension_reason ??
        body?.suspensionReason;
      const cleanReason =
        typeof rawReason === 'string' && rawReason.trim().length > 0
          ? rawReason.trim()
          : DEFAULT_SUSPENSION_REASON;

      const nowIso = new Date().toISOString();
      const updatePayload: Record<string, any> = {
        is_suspended: nextFullSuspended,
        suspended_pillars: nextPillars,
        suspension_reason: anySuspended ? cleanReason : null,
        suspended_at: anySuspended ? nowIso : null,
        is_banned: false,
        status: nextFullSuspended ? 'suspended' : 'active',
        updated_at: nowIso,
      };

      const { data: updatedUser, error: suspErr } = await adminSupabase
        .from('profiles')
        .update(updatePayload)
        .eq('id', userId)
        .select('*')
        .maybeSingle();

      if (suspErr) {
        return NextResponse.json({ success: false, error: suspErr.message }, { status: 500 });
      }

      const scopeLabel = !anySuspended
        ? 'Restored'
        : nextFullSuspended
        ? 'All Pillars'
        : nextPillars.map((p) => PILLAR_DISPLAY_LABELS[p] || p).join(', ');

      try {
        await adminSupabase.from('admin_audit_logs').insert({
          event_type: anySuspended ? 'USER_SUSPENDED' : 'USER_UNSUSPENDED',
          actor_email: 'Admin',
          target_user: updatedUser?.email || currentProf?.email || userId,
          summary: anySuspended
            ? `[ACCOUNT SUSPENDED: ${scopeLabel}] Suspended ${updatedUser?.email || currentProf?.email || userId} — Reason: "${cleanReason}"`
            : `[ACCOUNT UNSUSPENDED] Restored active access for ${updatedUser?.email || currentProf?.email || userId}`,
        });

        await adminSupabase.channel('horpal_godmode_command').send({
          type: 'broadcast',
          event: anySuspended ? 'ACCOUNT_SUSPENDED' : 'ACCOUNT_RESTORED',
          payload: {
            target: userId,
            userId,
            is_suspended: nextFullSuspended,
            suspended_pillars: nextPillars,
            suspension_reason: anySuspended ? cleanReason : null,
            suspended_at: anySuspended ? nowIso : null,
            profile: updatedUser,
            timestamp: Date.now(),
          },
        });

        await adminSupabase.channel('horpal_godmode_command').send({
          type: 'broadcast',
          event: 'USER_ENFORCEMENT_UPDATED',
          payload: {
            userId,
            is_suspended: nextFullSuspended,
            suspended_pillars: nextPillars,
            suspension_reason: anySuspended ? cleanReason : null,
            profile: updatedUser,
            timestamp: Date.now(),
          },
        });
      } catch (_) {}

      return NextResponse.json({
        success: true,
        userId,
        is_suspended: nextFullSuspended,
        suspended_pillars: nextPillars,
        suspension_reason: anySuspended ? cleanReason : null,
        suspended_at: anySuspended ? nowIso : null,
        user: updatedUser,
        profile: updatedUser,
      });
    }

    if (action === 'FREEZE_WALLET') {
      const { userId, isFrozen, reason } = payload;
      if (!userId || typeof userId !== 'string') {
        return NextResponse.json({ success: false, error: 'Invalid userId' });
      }
      const nextFrozen = Boolean(isFrozen);
      const { data: updatedUser, error: frErr } = await adminSupabase
        .from('profiles')
        .update({
          wallet_frozen: nextFrozen,
          is_wallet_frozen: nextFrozen,
          wallet_frozen_reason: nextFrozen ? (String(reason || '').trim() || 'Security review by administrator') : null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', userId)
        .select('*')
        .maybeSingle();
      if (frErr) return NextResponse.json({ success: false, error: frErr.message }, { status: 500 });
      await logAdminAudit(adminSupabase, {
        event_type: nextFrozen ? 'WALLET_FROZEN' : 'WALLET_UNFROZEN',
        actor_email: adminActorEmail,
        target_user: updatedUser?.email || userId,
        summary: `[WALLET ${nextFrozen ? 'FROZEN' : 'UNFROZEN'}] ${updatedUser?.email || userId}${reason ? ` — ${reason}` : ''}`,
      });
      try {
        await adminSupabase.channel('horpal_godmode_command').send({
          type: 'broadcast',
          event: 'USER_ENFORCEMENT_UPDATED',
          payload: { userId, profile: updatedUser, timestamp: Date.now() },
        });
      } catch (_) {}
      return NextResponse.json({ success: true, user: updatedUser });
    }

    if (action === 'UPDATE_LICENSE') {
      const { userId, type } = payload;
      if (!userId || typeof userId !== 'string' || !type) {
        return NextResponse.json({ success: false, error: 'Invalid request' });
      }
      const { data: existingProf } = await adminSupabase
        .from('profiles')
        .select('pillar2_paystack_ref')
        .eq('id', userId)
        .maybeSingle();
      let updates: any = { updated_at: new Date().toISOString() };
      if (type === 'expire') {
        const expiredIso = new Date(Date.now() - 60000).toISOString();
        updates = {
          ...updates,
          has_paid_pillar2: false,
          is_pillar2_paid: false,
          pillar2_paystack_ref: existingProf?.pillar2_paystack_ref || `ADMIN_EXPIRED_${Date.now()}`,
          pillar2_expires_at: expiredIso,
          license_expires_at: expiredIso,
        };
      } else if (type === 'extend') {
        const extendedIso = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
        updates = {
          ...updates,
          has_paid_pillar2: true,
          is_pillar2_paid: true,
          pillar2_expires_at: extendedIso,
          license_expires_at: extendedIso,
          pillar2_paystack_ref: existingProf?.pillar2_paystack_ref || `ADMIN_EXTEND_${Date.now()}`,
        };
      }
      const { data: updatedUser } = await adminSupabase
        .from('profiles')
        .update(updates)
        .eq('id', userId)
        .select('*')
        .maybeSingle();

      try {
        await adminSupabase.channel('horpal_godmode_command').send({
          type: 'broadcast',
          event: 'USER_ENFORCEMENT_UPDATED',
          payload: { userId, pillar: 2, mode: type, profile: updatedUser, timestamp: Date.now() },
        });
      } catch (_) {}

      return NextResponse.json({ success: true, user: updatedUser });
    }

    if (action === 'GOD_VOICE_WARNING') {
      const { target, level, message } = payload;
      if (!target || !level || !message) {
        return NextResponse.json({ success: false, error: 'Invalid payload' });
      }

      if (
        target &&
        target !== 'ALL' &&
        target !== 'PILLAR_1' &&
        target !== 'PILLAR_2' &&
        !target.includes('@') &&
        /^[0-9a-fA-F-]{36}$/.test(target)
      ) {
        try {
          await adminSupabase.from('notifications').insert([
            {
              recipient_id: target,
              type: 'GOD_VOICE_WARNING',
              message: message,
              read: false,
            },
          ]);
        } catch (_) {}
      }

      await adminSupabase.channel('horpal_godmode_command').send({
        type: 'broadcast',
        event: 'GOD_VOICE_WARNING',
        payload: { target, level, message, timestamp: Date.now() },
      });
      return NextResponse.json({ success: true });
    }

    if (action === 'GET_SUBSCRIPTION_ALERTS') {
      const { data: alerts } = await adminSupabase
        .from('admin_subscription_alerts')
        .select('*')
        .order('expired_at', { ascending: false });
      return NextResponse.json({ success: true, alerts: alerts || [] });
    }

    if (action === 'FORCE_DOWNGRADE_USER') {
      const { userId, alertId } = payload;
      if (!userId) return NextResponse.json({ success: false, error: 'Missing userId' });

      await adminSupabase
        .from('profiles')
        .update({
          subscription_tier: 'free',
          is_pro: false,
          is_premium: false,
          updated_at: new Date().toISOString(),
        })
        .eq('id', userId);

      if (alertId) {
        await adminSupabase
          .from('admin_subscription_alerts')
          .update({
            admin_acknowledged: true,
            action_taken: 'force_downgraded_by_admin',
          })
          .eq('id', alertId);
      }

      return NextResponse.json({ success: true });
    }

    if (action === 'MANAGE_PILLAR3_ACCESS') {
      const { userId, alertId, mode, days } = payload;
      if (!userId) return NextResponse.json({ success: false, error: 'Missing userId' });

      if (mode === 'revoke') {
        const { error: revErr } = await adminSupabase
          .from('profiles')
          .update({
            has_paid_pillar3: false,
            pillar3_tier: 'none',
            pillar3_paystack_ref: null,
            pillar3_expires_at: new Date(Date.now() - 60000).toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq('id', userId);
        if (revErr) return NextResponse.json({ success: false, error: revErr.message });
      } else if (mode === 'extend') {
        const addDays = [7, 30, 365].includes(Number(days)) ? Number(days) : 0;
        if (!addDays) return NextResponse.json({ success: false, error: 'Invalid days (7, 30 or 365)' });

        const { data: prof } = await adminSupabase
          .from('profiles')
          .select('has_paid_pillar3, pillar3_expires_at, pillar3_started_at, pillar3_paystack_ref')
          .eq('id', userId)
          .maybeSingle();

        const nowMs = Date.now();
        const curExp = prof?.pillar3_expires_at ? new Date(prof.pillar3_expires_at).getTime() : 0;
        const baseMs = prof?.has_paid_pillar3 && curExp > nowMs ? curExp : nowMs;
        const newExp = new Date(baseMs + addDays * 86400000).toISOString();
        const tier = addDays === 7 ? 'weekly' : addDays === 30 ? 'pro' : 'premium';

        const { error: extErr } = await adminSupabase
          .from('profiles')
          .update({
            has_paid_pillar3: true,
            pillar3_tier: tier,
            pillar3_started_at: prof?.pillar3_started_at || new Date(nowMs).toISOString(),
            pillar3_expires_at: newExp,
            pillar3_paystack_ref: prof?.pillar3_paystack_ref || `ADMIN_EXTEND_${nowMs}`,
            updated_at: new Date(nowMs).toISOString(),
          })
          .eq('id', userId);
        if (extErr) return NextResponse.json({ success: false, error: extErr.message });
      } else {
        return NextResponse.json({ success: false, error: 'Invalid mode' });
      }

      if (alertId) {
        await adminSupabase
          .from('admin_subscription_alerts')
          .update({
            admin_acknowledged: true,
            action_taken: mode === 'revoke' ? 'pillar3_revoked_by_admin' : 'pillar3_extended_by_admin',
          })
          .eq('id', alertId);
      }

      return NextResponse.json({ success: true });
    }

    if (action === 'BULK_FORCE_DOWNGRADE') {
      const { userIds, alertIds } = payload;
      if (Array.isArray(userIds) && userIds.length > 0) {
        await adminSupabase
          .from('profiles')
          .update({
            subscription_tier: 'free',
            is_pro: false,
            is_premium: false,
            updated_at: new Date().toISOString(),
          })
          .in('id', userIds);
      }

      if (Array.isArray(alertIds) && alertIds.length > 0) {
        await adminSupabase
          .from('admin_subscription_alerts')
          .update({
            admin_acknowledged: true,
            action_taken: 'bulk_downgraded_by_admin',
          })
          .in('id', alertIds);
      }

      return NextResponse.json({ success: true });
    }

    if (action === 'FETCH_P2_PAYOUT_REQUESTS') {
      const { data, error } = await adminSupabase
        .from('pillar2_payout_requests')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(200);
      if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 });
      return NextResponse.json({ success: true, requests: data || [] });
    }

    if (action === 'UPDATE_P2_PAYOUT_STATUS') {
      const { requestId, status, adminNote, rejectMode } = payload || {};
      if (!requestId || !['processing', 'paid', 'rejected'].includes(status)) {
        return NextResponse.json({ success: false, error: 'Invalid payout update payload' }, { status: 400 });
      }
      const resolvedRejectMode = rejectMode === 'confiscate' ? 'confiscate' : 'refund';
      const { data: rpcData, error: rpcErr } = await adminSupabase.rpc('admin_update_pillar2_payout_rpc', {
        p_request_id: requestId,
        p_next_status: status,
        p_admin_note: typeof adminNote === 'string' && adminNote.trim() ? adminNote.trim() : null,
        p_reject_mode: resolvedRejectMode,
      });
      if (rpcErr || !rpcData?.success) {
        return NextResponse.json(
          { success: false, error: rpcErr?.message || rpcData?.error || 'Failed to update payout status' },
          { status: 400 }
        );
      }
      const updatedReq = rpcData.request;
      const isConfiscated = status === 'rejected' && resolvedRejectMode === 'confiscate';

      await logAdminAudit(adminSupabase, {
        event_type: isConfiscated ? 'PAYOUT_CONFISCATED_FRAUD' : `PAYOUT_${status.toUpperCase()}`,
        actor_email: adminActorEmail,
        target_user: updatedReq?.affiliate_email || updatedReq?.user_id || requestId,
        summary: `[PAYOUT ${status.toUpperCase()}${isConfiscated ? ' • CONFISCATED' : ''}] GH₵ ${Number(updatedReq?.amount_ghs || 0).toFixed(2)} (${updatedReq?.affiliate_email || requestId})`,
        metadata: { requestId, status, rejectMode: status === 'rejected' ? resolvedRejectMode : null },
      });

      if (updatedReq?.user_id) {
        const titleMap: Record<string, string> = {
          processing: `🔵 Payout Processing: GH₵ ${Number(updatedReq.amount_ghs || 0).toFixed(2)}`,
          paid: `🟢 Payout Settled: GH₵ ${Number(updatedReq.amount_ghs || 0).toFixed(2)}`,
          rejected: isConfiscated
            ? `🚫 Payout Rejected (Security Review): GH₵ ${Number(updatedReq.amount_ghs || 0).toFixed(2)}`
            : `🔴 Payout Declined & Refunded: GH₵ ${Number(updatedReq.amount_ghs || 0).toFixed(2)}`,
        };
        try {
          await adminSupabase.from('affiliate_notifications').insert({
            user_id: updatedReq.user_id,
            title: titleMap[status] || 'Payout Status Updated',
            subtitle: updatedReq.admin_status_note || `Updated by Admin (${status})`,
            amount_ghs: status === 'rejected' && !isConfiscated ? Number(updatedReq.amount_ghs || 0) : 0,
            read: false,
          });
        } catch (_) {}
      }

      // Send status email (skip "100% Refunded" email on fraud confiscation!)
      let emailSent = false;
      try {
        let targetAffiliateEmail = String(updatedReq?.affiliate_email || '').trim();
        let targetAffiliateName = String(updatedReq?.affiliate_name || '').trim();

        if ((!targetAffiliateEmail || !targetAffiliateName) && updatedReq?.user_id) {
          const { data: affProf } = await adminSupabase
            .from('profiles')
            .select('email, full_name, first_name, username')
            .eq('id', updatedReq.user_id)
            .maybeSingle();
          if (!targetAffiliateEmail && affProf?.email) {
            targetAffiliateEmail = String(affProf.email).trim();
          }
          if (!targetAffiliateName) {
            targetAffiliateName =
              affProf?.full_name || affProf?.first_name || affProf?.username || 'Valued Affiliate';
          }
        }

        if (targetAffiliateEmail && targetAffiliateEmail.includes('@')) {
          const payoutMethodLabel =
            updatedReq?.bank_or_network &&
            updatedReq.bank_or_network !== updatedReq.payout_method
              ? `${updatedReq.payout_method} (${updatedReq.bank_or_network})`
              : String(updatedReq?.payout_method || 'Mobile Money / Bank');

          const commonPayload = {
            affiliateEmail: targetAffiliateEmail,
            affiliateName: targetAffiliateName || 'Valued Affiliate',
            amountGhs: Number(updatedReq?.amount_ghs || 0),
            payoutMethod: payoutMethodLabel,
            accountNumber: String(updatedReq?.account_number || ''),
            accountName: String(updatedReq?.account_name || targetAffiliateName || ''),
            balanceAfterGhs:
              rpcData?.affiliate_available_balance !== undefined
                ? Number(rpcData.affiliate_available_balance)
                : rpcData?.affiliate_balance !== undefined
                ? Number(rpcData.affiliate_balance)
                : undefined,
            adminStatusNote: updatedReq?.admin_status_note || adminNote || null,
            timestampGmt: new Date().toUTCString(),
            requestId: String(updatedReq?.id || requestId),
          };

          if (status === 'processing') {
            const res = await sendPayoutProcessingGmail(commonPayload);
            emailSent = res.sent;
          } else if (status === 'paid') {
            const res = await sendPayoutSettledGmail(commonPayload);
            emailSent = res.sent;
          } else if (status === 'rejected' && !isConfiscated) {
            const res = await sendPayoutRejectedRefundedGmail(commonPayload);
            emailSent = res.sent;
          }
        }
      } catch (payoutEmailErr) {
        console.warn('[UPDATE_P2_PAYOUT_STATUS] Gmail SMTP warning:', payoutEmailErr);
      }

      return NextResponse.json({
        success: true,
        request: updatedReq,
        reject_mode: status === 'rejected' ? resolvedRejectMode : null,
        affiliate_available_balance: rpcData.affiliate_available_balance ?? rpcData.affiliate_balance,
        affiliate_total_withdrawn: rpcData.affiliate_total_withdrawn ?? rpcData.affiliate_withdrawn,
        affiliate_pending_withdrawal: rpcData.affiliate_pending_withdrawal ?? 0,
        affiliate_balance: rpcData.affiliate_available_balance ?? rpcData.affiliate_balance,
        affiliate_withdrawn: rpcData.affiliate_total_withdrawn ?? rpcData.affiliate_withdrawn,
        emailSent,
      });
    }

    if (action === 'FETCH_P2_CONTEST_SUBMISSIONS') {
      const { data, error } = await adminSupabase
        .from('pillar2_contest_submissions')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(200);
      if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 });
      return NextResponse.json({ success: true, submissions: data || [] });
    }

    if (action === 'UPDATE_P2_CONTEST_STATUS') {
      const { submissionId, status, adminNote } = payload || {};
      if (!submissionId || !['pending_review', 'processing', 'approved_winner', 'rejected'].includes(status)) {
        return NextResponse.json({ success: false, error: 'Invalid contest status update payload' }, { status: 400 });
      }
      const defaultNotes: Record<string, string> = {
        pending_review: 'Queued for Admin review',
        processing: 'Verification in progress by Admin team',
        approved_winner: 'Congratulations! Verified & Approved Contest Winner',
        rejected: 'Declined — did not meet contest qualification requirements',
      };
      const nextNote = typeof adminNote === 'string' && adminNote.trim() ? adminNote.trim() : defaultNotes[status];
      const { data: updatedSub, error: subErr } = await adminSupabase
        .from('pillar2_contest_submissions')
        .update({
          status,
          admin_note: nextNote,
          updated_at: new Date().toISOString(),
        })
        .eq('id', submissionId)
        .select('*')
        .single();
      if (subErr || !updatedSub) {
        return NextResponse.json({ success: false, error: subErr?.message || 'Failed to update submission' }, { status: 400 });
      }
      if (updatedSub.user_id) {
        const titleMap: Record<string, string> = {
          processing: `🔄 Contest Entry Processing: ${updatedSub.contest_title}`,
          approved_winner: `🏆 Approved Winner! ${updatedSub.contest_title}`,
          rejected: `❌ Contest Entry Declined: ${updatedSub.contest_title}`,
          pending_review: `⏳ Contest Entry Under Review: ${updatedSub.contest_title}`,
        };
        try {
          await adminSupabase.from('affiliate_notifications').insert({
            user_id: updatedSub.user_id,
            title: titleMap[status] || 'Contest Status Updated',
            subtitle: nextNote,
            amount_ghs: 0,
            read: false,
          });
        } catch (_) {}
      }

      // PHASE 4.2b: When Admin marks contest submission as "🏆 Approved Winner" in /geemings-command-x9v2, email winner!
      let emailSent = false;
      if (status === 'approved_winner' && updatedSub.email) {
        try {
          const winnerEmailRes = await sendContestWinnerApprovedGmail({
            affiliateEmail: String(updatedSub.email).trim(),
            affiliateName: String(updatedSub.full_name || 'Contest Winner').trim(),
            affiliateCode: updatedSub.affiliate_code || undefined,
            contestTitle: String(updatedSub.contest_title || 'HorPal Contest'),
            verifiedSalesCount: Number(updatedSub.verified_sales_count || 0),
            videoOrProofUrl: updatedSub.video_or_proof_url || null,
            adminNote: nextNote,
          });
          emailSent = winnerEmailRes.sent;
        } catch (contestEmailErr) {
          console.warn('[UPDATE_P2_CONTEST_STATUS] Gmail SMTP warning:', contestEmailErr);
        }
      }

      return NextResponse.json({ success: true, submission: updatedSub, emailSent });
    }

    // -------------------------------------------------------------------------
    // BLOCK 2 (PHASE 8): 35+ ENTERPRISE ADMIN COMMAND CAPABILITIES
    // -------------------------------------------------------------------------

    // #2 & #23 & #27: TREASURY, PAYSTACK LEDGER, P1 COIN CASHOUTS & P2 PAYOUTS DESK
    if (action === 'FETCH_TREASURY_DATA') {
      const [
        { data: p2Payouts },
        { data: p1Payouts },
        { data: p1Passes },
        { data: p2Passes },
        { data: p3Passes },
        { data: p2Sales },
        { data: settingsRow },
      ] = await Promise.all([
        adminSupabase
          .from('pillar2_payout_requests')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(200),
        adminSupabase
          .from('payout_requests')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(200),
        adminSupabase
          .from('global_chat_passes')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(100),
        adminSupabase
          .from('pillar2_passes')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(100),
        adminSupabase
          .from('pillar3_passes')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(100),
        adminSupabase
          .from('affiliate_sales')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(100),
        adminSupabase
          .from('platform_settings')
          .select('*')
          .eq('id', 1)
          .maybeSingle(),
      ]);

      // Build unified Paystack transaction ledger (#2)
      const paystackLedger: any[] = [];
      for (const p of p1Passes || []) {
        paystackLedger.push({
          id: `p1_${p.id || p.paystack_reference}`,
          pillar: 'Pillar 1 (Global Chat)',
          reference: p.paystack_reference,
          email: p.email,
          amount_ghs: Number(p.amount_ghs || 50),
          type: 'P1 Entry / Tier Pass',
          created_at: p.created_at,
        });
      }
      for (const p of p2Passes || []) {
        paystackLedger.push({
          id: `p2_${p.id || p.paystack_reference}`,
          pillar: 'Pillar 2 (Affiliate Hub)',
          reference: p.paystack_reference,
          email: p.email,
          amount_ghs: Number(p.amount_ghs || 90),
          type: p.pass_type === 'renewal_45' ? 'P2 Renewal (GH₵ 45)' : 'P2 1-Yr License (GH₵ 90)',
          created_at: p.created_at,
        });
      }
      for (const s of p2Sales || []) {
        paystackLedger.push({
          id: `sale_${s.id}`,
          pillar: 'Pillar 2 (Course Sale)',
          reference: s.paystack_reference || s.reference || `SALE_${s.id}`,
          email: s.buyer_email || 'Buyer',
          amount_ghs: Number(s.amount_ghs || s.amount || 0),
          type: `Course: ${s.product_title || s.product_id || 'Digital Product'}`,
          created_at: s.created_at,
        });
      }
      for (const p of p3Passes || []) {
        paystackLedger.push({
          id: `p3_${p.id || p.paystack_reference}`,
          pillar: 'Pillar 3 (HorPal AI)',
          reference: p.paystack_reference,
          email: p.email,
          amount_ghs: Number(p.amount_ghs || 100),
          type: `P3 ${String(p.plan_tier || 'pro').toUpperCase()} Pass`,
          created_at: p.created_at,
        });
      }
      paystackLedger.sort(
        (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
      );

      return NextResponse.json({
        success: true,
        p2Payouts: p2Payouts || [],
        p1Payouts: p1Payouts || [],
        payouts: [...(p2Payouts || []), ...(p1Payouts || [])],
        paystackLedger,
        platformSettings: settingsRow || null,
      });
    }

    // #23: Process Pillar 1 Coin Cashout or Legacy Payout Decision
    if (action === 'PROCESS_PAYOUT_DECISION') {
      const { payoutId, decision, adminNotes, sourceTable = 'payout_requests', rejectMode } = payload;
      if (!payoutId) {
        return NextResponse.json({ success: false, error: 'Missing payoutId' }, { status: 400 });
      }
      const nextStatus =
        decision === 'APPROVED'
          ? 'paid'
          : decision === 'PROCESSING'
          ? 'processing'
          : 'rejected';

      if (sourceTable === 'pillar2_payout_requests') {
        const resolvedRejectMode = rejectMode === 'confiscate' ? 'confiscate' : 'refund';
        const { data: rpcData, error: rpcErr } = await adminSupabase.rpc('admin_update_pillar2_payout_rpc', {
          p_request_id: payoutId,
          p_next_status: nextStatus,
          p_admin_note: typeof adminNotes === 'string' && adminNotes.trim() ? adminNotes.trim() : null,
          p_reject_mode: resolvedRejectMode,
        });
        if (rpcErr || !rpcData?.success) {
          return NextResponse.json({ success: false, error: rpcErr?.message || rpcData?.error || 'Could not update payout.' }, { status: 400 });
        }
        await logAdminAudit(adminSupabase, {
          event_type: 'PAYOUT_DECISION',
          actor_email: adminActorEmail,
          target_user: rpcData?.request?.affiliate_email || payoutId,
          summary: `[PAYOUT ${nextStatus.toUpperCase()}] Request ${String(payoutId).slice(0, 8)} marked ${nextStatus}`,
        });
        return NextResponse.json({ success: true, status: nextStatus, request: rpcData.request });
      }

      const { data: reqRow } = await adminSupabase
        .from(sourceTable)
        .select('*')
        .eq('id', payoutId)
        .maybeSingle();

      if (!reqRow) {
        return NextResponse.json({ success: false, error: 'Payout request not found.' }, { status: 404 });
      }
      if (reqRow.status === 'paid' || reqRow.status === 'rejected') {
        return NextResponse.json({ success: false, error: `This payout request is already ${reqRow.status}.` }, { status: 409 });
      }

      if (decision === 'REJECTED_REFUND' && reqRow.user_id) {
        const { data: prof } = await adminSupabase
          .from('profiles')
          .select('coins, coin_balance')
          .eq('id', reqRow.user_id)
          .maybeSingle();
        if (prof) {
          const refundCoins = Number(reqRow.coins_requested || reqRow.coins || 0);
          const refundGhs = Number(reqRow.amount_ghs || reqRow.amount || 0);
          if (refundCoins > 0) {
            const nextC = Math.max(Number(prof.coins || 0), Number(prof.coin_balance || 0)) + refundCoins;
            await adminSupabase
              .from('profiles')
              .update({ coins: nextC, coin_balance: nextC })
              .eq('id', reqRow.user_id);
          } else if (refundGhs > 0) {
            await adminSupabase.rpc('admin_adjust_affiliate_balance', {
              p_user_id: reqRow.user_id,
              p_mode: 'add',
              p_amount: refundGhs,
              p_admin_email: adminActorEmail,
              p_note: `Payout ${String(payoutId).slice(0, 8)} rejected & refunded`,
            });
          }
        }
      }

      await adminSupabase
        .from(sourceTable)
        .update({
          status: nextStatus,
          admin_notes: adminNotes || `Processed by Admin (${nextStatus})`,
          updated_at: new Date().toISOString(),
        })
        .eq('id', payoutId);

      await logAdminAudit(adminSupabase, {
        event_type: 'PAYOUT_DECISION',
        actor_email: adminActorEmail,
        target_user: reqRow.email || reqRow.user_id || payoutId,
        summary: `[PAYOUT ${nextStatus.toUpperCase()}] Request ${String(payoutId).slice(0, 8)} marked ${nextStatus}`,
      });

      // Also dispatch Digitstem-style Gmail SMTP payout update if email is available
      try {
        let targetEmail = String(reqRow?.affiliate_email || reqRow?.email || '').trim();
        let targetName = String(reqRow?.affiliate_name || reqRow?.account_name || '').trim();
        if ((!targetEmail || !targetName) && reqRow?.user_id) {
          const { data: uProf } = await adminSupabase
            .from('profiles')
            .select('email, full_name, username')
            .eq('id', reqRow.user_id)
            .maybeSingle();
          if (!targetEmail && uProf?.email) targetEmail = String(uProf.email).trim();
          if (!targetName) targetName = uProf?.full_name || uProf?.username || 'Valued Member';
        }
        if (targetEmail && targetEmail.includes('@')) {
          const amt = Number(reqRow?.amount_ghs || reqRow?.amount || 0);
          const method = String(reqRow?.payout_method || reqRow?.network || 'Mobile Money / Bank');
          const acctNum = String(reqRow?.account_number || reqRow?.momo_number || '');
          const acctName = String(reqRow?.account_name || targetName || '');
          const payloadOpts = {
            affiliateEmail: targetEmail,
            affiliateName: targetName || 'Valued Member',
            amountGhs: amt,
            payoutMethod: method,
            accountNumber: acctNum,
            accountName: acctName,
            adminStatusNote: adminNotes || null,
            timestampGmt: new Date().toUTCString(),
          };
          if (nextStatus === 'processing') {
            await sendPayoutProcessingGmail(payloadOpts);
          } else if (nextStatus === 'paid') {
            await sendPayoutSettledGmail(payloadOpts);
          } else if (nextStatus === 'rejected') {
            await sendPayoutRejectedRefundedGmail(payloadOpts);
          }
        }
      } catch (_) {}

      return NextResponse.json({ success: true, status: nextStatus });
    }

    // #3: Manual Paystack Reference Grant Tool (By Email)
    if (action === 'MANUAL_PAYSTACK_GRANT') {
      const { email, pillar, tier = 'pro', customRef } = payload;
      const cleanEmail = String(email || '').trim().toLowerCase();
      if (!cleanEmail || !cleanEmail.includes('@')) {
        return NextResponse.json({ success: false, error: 'Valid email is required' }, { status: 400 });
      }
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const ref = String(customRef || '').trim() || `ADMIN_MANUAL_P${pillar}_${nowMs}`;

      const { data: prof } = await adminSupabase
        .from('profiles')
        .select('*')
        .ilike('email', cleanEmail)
        .maybeSingle();

      const provisioned = await ensureUserWithPassword(
        cleanEmail,
        prof?.full_name || null,
        prof?.phone || null
      );
      const targetUserId = prof?.id || provisioned.userId || null;

      if (Number(pillar) === 1) {
        await adminSupabase.from('global_chat_passes').upsert(
          {
            paystack_reference: ref,
            email: cleanEmail,
            amount_ghs: 50,
            claimed_by_user_id: targetUserId,
          },
          { onConflict: 'paystack_reference' }
        );
        if (targetUserId) {
          await adminSupabase
            .from('profiles')
            .update({
              has_paid_global_chat: true,
              is_paid: true,
              global_chat_paystack_ref: ref,
              updated_at: nowIso,
            })
            .eq('id', targetUserId);
        }
      } else if (Number(pillar) === 2) {
        const expIso = new Date(nowMs + 365 * 86400000).toISOString();
        await adminSupabase.from('pillar2_passes').upsert(
          {
            paystack_reference: ref,
            email: cleanEmail,
            amount_ghs: 90,
            pass_type: 'registration_1yr',
            claimed_by_user_id: targetUserId,
          },
          { onConflict: 'paystack_reference' }
        );
        if (targetUserId) {
          await adminSupabase
            .from('profiles')
            .update({
              has_paid_pillar2: true,
              is_pillar2_paid: true,
              pillar2_paystack_ref: ref,
              pillar2_paid_at: nowIso,
              pillar2_expires_at: expIso,
              license_activated_at: nowIso,
              license_expires_at: expIso,
              updated_at: nowIso,
            })
            .eq('id', targetUserId);
        }
      } else if (Number(pillar) === 3) {
        const days = tier === 'weekly' ? 7 : tier === 'premium' ? 365 : 30;
        const amt = tier === 'weekly' ? 50 : tier === 'premium' ? 200 : 100;
        const expIso = new Date(nowMs + days * 86400000).toISOString();
        await adminSupabase.from('pillar3_passes').upsert(
          {
            paystack_reference: ref,
            email: cleanEmail,
            amount_ghs: amt,
            plan_tier: tier,
            duration_days: days,
            user_id: targetUserId,
            claimed_by_user_id: targetUserId,
            claimed: Boolean(targetUserId),
          },
          { onConflict: 'paystack_reference' }
        );
        if (targetUserId) {
          await adminSupabase
            .from('profiles')
            .update({
              has_paid_pillar3: true,
              pillar3_tier: tier,
              pillar3_paystack_ref: ref,
              pillar3_started_at: nowIso,
              pillar3_expires_at: expIso,
              updated_at: nowIso,
            })
            .eq('id', targetUserId);
        }
      }

      await adminSupabase.from('admin_audit_logs').insert({
        event_type: 'MANUAL_PAYSTACK_GRANT',
        actor_email: 'Admin',
        target_user: cleanEmail,
        summary: `[MANUAL GRANT] Marked ${cleanEmail} paid for Pillar ${pillar} (Ref: ${ref})`,
      });

      if (targetUserId) {
        try {
          await adminSupabase.channel('horpal_godmode_command').send({
            type: 'broadcast',
            event: 'PILLAR_ACCESS_UPDATED',
            payload: { userId: targetUserId, pillar: Number(pillar), timestamp: nowMs },
          });
        } catch (_) {}
      }

      return NextResponse.json({ success: true, reference: ref, email: cleanEmail, userId: targetUserId });
    }

    // #5 & #6: Global Megaphone & Full-Screen Popup Broadcast Modal
    if (action === 'SEND_GLOBAL_ANNOUNCEMENT' || action === 'PUSH_FULLSCREEN_POPUP') {
      const { title, message, ctaText = '', ctaUrl = '', active = true } = payload;
      const popupId = `popup_${Date.now()}`;
      const { data: updatedSettings } = await adminSupabase
        .from('platform_settings')
        .update({
          full_screen_popup_title: title || 'SYSTEM BROADCAST',
          full_screen_popup_message: message || '',
          full_screen_popup_cta_text: ctaText,
          full_screen_popup_cta_url: ctaUrl,
          full_screen_popup_active: Boolean(active),
          full_screen_popup_id: popupId,
          updated_at: new Date().toISOString(),
        })
        .eq('id', 1)
        .select('*')
        .single();

      await adminSupabase.from('admin_audit_logs').insert({
        event_type: 'GLOBAL_BROADCAST',
        actor_email: 'Admin',
        summary: `[POPUP BROADCAST] "${title || 'SYSTEM BROADCAST'}": ${String(message || '').slice(0, 80)}`,
      });

      try {
        await adminSupabase.channel('horpal_godmode_command').send({
          type: 'broadcast',
          event: 'PLATFORM_SETTINGS_UPDATED',
          payload: updatedSettings,
        });
      } catch (_) {}

      return NextResponse.json({ success: true, settings: updatedSettings });
    }

    // #7: Subscription Expiry Alert Inbox (Live Scan + 1-Click Revoke or Reminder)
    if (action === 'SCAN_EXPIRING_SUBSCRIPTIONS') {
      const soonCutoff = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
      const { data: users } = await adminSupabase
        .from('profiles')
        .select(
          'id, email, username, full_name, has_paid_global_chat, subscription_tier, subscription_expires_at, has_paid_pillar2, pillar2_expires_at, has_paid_pillar3, pillar3_tier, pillar3_expires_at'
        )
        .or(
          `subscription_expires_at.lte.${soonCutoff},pillar2_expires_at.lte.${soonCutoff},pillar3_expires_at.lte.${soonCutoff}`
        )
        .limit(100);

      const items: any[] = [];
      for (const u of users || []) {
        if (u.subscription_expires_at && new Date(u.subscription_expires_at) <= new Date(soonCutoff)) {
          items.push({
            id: `p1_${u.id}`,
            user_id: u.id,
            email: u.email,
            username: u.username || u.full_name || 'User',
            pillar: 1,
            tier: u.subscription_tier || 'Pro',
            expires_at: u.subscription_expires_at,
            is_expired: new Date(u.subscription_expires_at).getTime() <= Date.now(),
          });
        }
        if (u.pillar2_expires_at && new Date(u.pillar2_expires_at) <= new Date(soonCutoff)) {
          items.push({
            id: `p2_${u.id}`,
            user_id: u.id,
            email: u.email,
            username: u.username || u.full_name || 'Affiliate',
            pillar: 2,
            tier: '1-Yr Affiliate License',
            expires_at: u.pillar2_expires_at,
            is_expired: new Date(u.pillar2_expires_at).getTime() <= Date.now(),
          });
        }
        if (u.pillar3_expires_at && new Date(u.pillar3_expires_at) <= new Date(soonCutoff)) {
          items.push({
            id: `p3_${u.id}`,
            user_id: u.id,
            email: u.email,
            username: u.username || u.full_name || 'AI Member',
            pillar: 3,
            tier: u.pillar3_tier || 'Pro',
            expires_at: u.pillar3_expires_at,
            is_expired: new Date(u.pillar3_expires_at).getTime() <= Date.now(),
          });
        }
      }
      return NextResponse.json({ success: true, alerts: items });
    }

    if (action === 'SEND_RENEWAL_REMINDER') {
      const { userId, email, pillar, tier } = payload;
      if (resend && email) {
        try {
          await resend.emails.send({
            from: 'HorPal Billing <billing@resend.dev>',
            to: email,
            subject: `⏰ Action Required: Your HorPal Pillar ${pillar} (${tier}) License Renewal`,
            html: `<p>Hello! Your HorPal Pillar ${pillar} (${tier}) pass has expired or is expiring within 24 hours. Log in to HorPal to renew seamlessly and keep uninterrupted access.</p>`,
          });
        } catch (_) {}
      }
      if (userId) {
        try {
          await adminSupabase.from('notifications').insert({
            recipient_id: userId,
            type: 'RENEWAL_REMINDER',
            message: `⏰ Your Pillar ${pillar} (${tier}) access is due for renewal.`,
            read: false,
          });
        } catch (_) {}
      }
      return NextResponse.json({ success: true });
    }

    // #8: One-Click CSV Data Exporter
    if (action === 'EXPORT_CSV_DATA') {
      const [
        { data: users },
        { data: p2Payouts },
      ] = await Promise.all([
        adminSupabase
          .from('profiles')
          .select(
            'id, email, username, full_name, phone, account_password, affiliate_code, coins, coin_balance, affiliate_balance, available_balance_ghs, has_paid_global_chat, subscription_tier, has_paid_pillar2, pillar2_expires_at, has_paid_pillar3, pillar3_tier, created_at'
          )
          .order('created_at', { ascending: false })
          .limit(2000),
        adminSupabase
          .from('pillar2_payout_requests')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(1000),
      ]);
      return NextResponse.json({
        success: true,
        users: users || [],
        payouts: p2Payouts || [],
      });
    }

    // ADMIN PASSWORD MANAGER: Simultaneously updates BOTH supabaseAdmin.auth.admin.updateUserById(targetUserId, { password: newPassword, email_confirm: true })
    // AND public.profiles.account_password = newPassword so the user can immediately log in with that exact password!
    if (
      action === 'ADMIN_SET_USER_PASSWORD' ||
      action === 'UPDATE_USER_PASSWORD' ||
      action === 'SET_USER_PASSWORD'
    ) {
      const { userId, newPassword, generateRandom } = payload;
      const targetPassword = generateRandom
        ? generateHorPalPassword()
        : String(newPassword || '').trim();

      if (!userId || targetPassword.length < 4) {
        return NextResponse.json(
          {
            success: false,
            error: 'Valid userId and password (minimum 4 characters) are required.',
          },
          { status: 400 }
        );
      }

      try {
        await adminSupabase.auth.admin.updateUserById(String(userId), {
          password: targetPassword,
          email_confirm: true,
        });
      } catch (_) {}

      const pwResult = await adminSetUserPassword(String(userId), targetPassword);
      if (!pwResult.success) {
        return NextResponse.json(
          { success: false, error: pwResult.error || 'Failed to update user password' },
          { status: 500 }
        );
      }

      const { data: updatedUser } = await adminSupabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

      try {
        await adminSupabase.from('admin_audit_logs').insert({
          event_type: 'ADMIN_PASSWORD_SET',
          actor_email: 'Admin',
          target_user: updatedUser?.email || pwResult.email || userId,
          summary: `[PASSWORD OVERRIDE] Updated login password (${targetPassword}) for ${updatedUser?.email || pwResult.email || userId}`,
        });
        await adminSupabase.channel('horpal_godmode_command').send({
          type: 'broadcast',
          event: 'PILLAR_ACCESS_UPDATED',
          payload: {
            userId,
            profile: updatedUser || {
              id: userId,
              email: pwResult.email,
              account_password: targetPassword,
            },
            timestamp: Date.now(),
          },
        });
      } catch (_) {}

      return NextResponse.json({
        success: true,
        user: updatedUser || {
          id: userId,
          email: pwResult.email,
          account_password: targetPassword,
        },
        account_password: targetPassword,
      });
    }

    // #10–#18, #24, #26: USER VAULT SUPREME CONTROLS
    if (action === 'UPDATE_USER_GODMODE') {
      const { userId, updates } = payload;
      if (!userId) return NextResponse.json({ success: false, error: 'Missing userId' }, { status: 400 });

      const cleanUpdates: Record<string, any> = { ...updates, updated_at: new Date().toISOString() };
      if (
        typeof cleanUpdates.account_password === 'string' &&
        cleanUpdates.account_password.trim().length >= 4
      ) {
        const cleanPass = cleanUpdates.account_password.trim();
        cleanUpdates.account_password = cleanPass;
        await adminSetUserPassword(String(userId), cleanPass);
      }
      if (cleanUpdates.coins !== undefined) {
        cleanUpdates.coins = Number(cleanUpdates.coins);
        cleanUpdates.coin_balance = Number(cleanUpdates.coins);
      }
      if (
        cleanUpdates.affiliate_available_balance !== undefined ||
        cleanUpdates.affiliate_balance !== undefined
      ) {
        const val = Math.max(
          0,
          Number(cleanUpdates.affiliate_available_balance ?? cleanUpdates.affiliate_balance ?? 0)
        );
        delete cleanUpdates.affiliate_balance;
        delete cleanUpdates.available_balance_ghs;
        cleanUpdates.affiliate_available_balance = val;
      }
      if (cleanUpdates.is_wallet_frozen !== undefined && cleanUpdates.wallet_frozen === undefined) {
        cleanUpdates.wallet_frozen = Boolean(cleanUpdates.is_wallet_frozen);
      }
      if (cleanUpdates.wallet_frozen !== undefined) {
        cleanUpdates.is_wallet_frozen = Boolean(cleanUpdates.wallet_frozen);
      }
      if (cleanUpdates.shadow_muted_until !== undefined && cleanUpdates.muted_until === undefined) {
        cleanUpdates.muted_until = cleanUpdates.shadow_muted_until;
      }
      if (cleanUpdates.muted_until !== undefined) {
        cleanUpdates.shadow_muted_until = cleanUpdates.muted_until;
      }
      if (cleanUpdates.is_pinned_explore !== undefined && cleanUpdates.explore_pinned === undefined) {
        cleanUpdates.explore_pinned = Boolean(cleanUpdates.is_pinned_explore);
      }
      if (cleanUpdates.explore_pinned !== undefined) {
        cleanUpdates.is_pinned_explore = Boolean(cleanUpdates.explore_pinned);
        cleanUpdates.explore_pinned_at = cleanUpdates.explore_pinned ? new Date().toISOString() : null;
      }

      const { data: updatedUser, error } = await adminSupabase
        .from('profiles')
        .update(cleanUpdates)
        .eq('id', userId)
        .select('*')
        .single();

      if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 });

      await logAdminAudit(adminSupabase, {
        event_type: 'USER_GODMODE_UPDATE',
        actor_email: adminActorEmail,
        target_user: updatedUser?.email || userId,
        summary: `[USER UPDATE] Updated ${Object.keys(updates || {}).join(', ')} for @${updatedUser?.username || updatedUser?.email || userId}`,
      });

      try {
        await adminSupabase.channel('horpal_godmode_command').send({
          type: 'broadcast',
          event: 'PILLAR_ACCESS_UPDATED',
          payload: { userId, profile: updatedUser, timestamp: Date.now() },
        });
      } catch (_) {}

      return NextResponse.json({ success: true, user: updatedUser });
    }

    // #10 & #11: Direct Coin Editor & Affiliate Balance Editor (+ / - / Set Exact)
    if (action === 'ADJUST_USER_COINS_OR_GHS') {
      const { userId, targetField, mode, amount } = payload;
      if (!userId || !['coins', 'ghs'].includes(targetField)) {
        return NextResponse.json({ success: false, error: 'Invalid parameters' }, { status: 400 });
      }
      const numAmount = Number(amount);
      if (!Number.isFinite(numAmount) || numAmount < 0) {
        return NextResponse.json({ success: false, error: 'Invalid numeric amount' }, { status: 400 });
      }

      if (targetField === 'ghs') {
        const rpcMode = mode === 'set' ? 'set' : mode === 'add' ? 'add' : 'deduct';
        const { data: rpcRes, error: rpcErr } = await adminSupabase.rpc('admin_adjust_affiliate_balance', {
          p_user_id: userId,
          p_mode: rpcMode,
          p_amount: numAmount,
          p_admin_email: adminActorEmail,
          p_note: `Admin balance editor: ${rpcMode.toUpperCase()} ${numAmount} GHS`,
        });
        if (rpcErr || !rpcRes?.success) {
          return NextResponse.json({ success: false, error: rpcErr?.message || rpcRes?.error || 'Balance adjustment failed' }, { status: 500 });
        }
        const { data: updatedUser } = await adminSupabase.from('profiles').select('*').eq('id', userId).single();
        await logAdminAudit(adminSupabase, {
          event_type: 'BALANCE_OVERRIDE',
          actor_email: adminActorEmail,
          target_user: updatedUser?.email || userId,
          summary: `[BALANCE EDITOR] ${rpcMode.toUpperCase()} GH₵ ${numAmount.toFixed(2)} (${rpcRes.balance_before} → ${rpcRes.balance_after})`,
        });
        try {
          await adminSupabase.channel('horpal_godmode_command').send({
            type: 'broadcast',
            event: 'PILLAR_ACCESS_UPDATED',
            payload: { userId, profile: updatedUser, timestamp: Date.now() },
          });
        } catch (_) {}
        return NextResponse.json({
          success: true,
          user: updatedUser,
          balance_before: rpcRes.balance_before,
          balance_after: rpcRes.balance_after,
        });
      }

      const { data: prof } = await adminSupabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .single();
      if (!prof) return NextResponse.json({ success: false, error: 'User not found' }, { status: 404 });

      const cur = Math.max(Number(prof.coins || 0), Number(prof.coin_balance || 0));
      const nextVal =
        mode === 'set'
          ? Math.floor(numAmount)
          : mode === 'add'
          ? cur + Math.floor(numAmount)
          : Math.max(0, cur - Math.floor(numAmount));

      const { data: updatedUser, error } = await adminSupabase
        .from('profiles')
        .update({ coins: nextVal, coin_balance: nextVal, updated_at: new Date().toISOString() })
        .eq('id', userId)
        .select('*')
        .single();
      if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 });

      await logAdminAudit(adminSupabase, {
        event_type: 'BALANCE_OVERRIDE',
        actor_email: adminActorEmail,
        target_user: prof.email || userId,
        summary: `[BALANCE EDITOR] ${mode.toUpperCase()} ${numAmount} COINS for @${prof.username || prof.email}`,
      });

      try {
        await adminSupabase.channel('horpal_godmode_command').send({
          type: 'broadcast',
          event: 'PILLAR_ACCESS_UPDATED',
          payload: { userId, profile: updatedUser, timestamp: Date.now() },
        });
      } catch (_) {}

      return NextResponse.json({ success: true, user: updatedUser });
    }

    // #14: Grant / Unlock Any Pillar 2 Course for a Specific User
    if (action === 'GRANT_USER_P2_COURSE') {
      const { userId, courseId } = payload;
      if (!userId || !courseId) {
        return NextResponse.json({ success: false, error: 'Missing userId or courseId' }, { status: 400 });
      }
      const { data: prof } = await adminSupabase
        .from('profiles')
        .select('unlocked_p2_courses, email, username')
        .eq('id', userId)
        .single();

      const existingList: string[] = Array.isArray(prof?.unlocked_p2_courses)
        ? prof.unlocked_p2_courses
        : [];
      const nextList = Array.from(new Set([...existingList, String(courseId)]));

      const { data: updatedUser, error } = await adminSupabase
        .from('profiles')
        .update({
          unlocked_p2_courses: nextList,
          updated_at: new Date().toISOString(),
        })
        .eq('id', userId)
        .select('*')
        .single();

      if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 });

      try {
        await adminSupabase.from('user_product_access').upsert(
          { user_id: userId, product_id: String(courseId), granted_by_admin: true, source: 'admin_grant' },
          { onConflict: 'user_id,product_id' }
        );
      } catch (_) {}
      try {
        await adminSupabase.from('pillar2_unlocked_courses').upsert(
          { user_id: userId, product_id: String(courseId), is_unlocked: true },
          { onConflict: 'user_id,product_id' }
        );
      } catch (_) {}

      await logAdminAudit(adminSupabase, {
        event_type: 'COURSE_GRANTED',
        actor_email: adminActorEmail,
        target_user: prof?.email || userId,
        summary: `[COURSE UNLOCK] Unlocked ${courseId} for @${prof?.username || prof?.email}`,
      });

      return NextResponse.json({ success: true, user: updatedUser });
    }

    // #18: Force Logout / Kick Session Everywhere
    if (action === 'FORCE_LOGOUT_USER') {
      const { userId } = payload;
      if (!userId) return NextResponse.json({ success: false, error: 'Missing userId' }, { status: 400 });
      const nowIso = new Date().toISOString();

      try {
        await adminSupabase.auth.admin.signOut(userId, 'global');
      } catch (soErr: any) {
        console.warn('[FORCE_LOGOUT_USER] signOut warning:', soErr?.message);
      }

      await adminSupabase
        .from('profiles')
        .update({ force_logout_at: nowIso, updated_at: nowIso })
        .eq('id', userId);

      try {
        await adminSupabase.channel(`user_control:${userId}`).send({
          type: 'broadcast',
          event: 'force_logout',
          payload: { userId, at: nowIso, reason: 'Your session was ended by an administrator. Please sign in again.' },
        });
      } catch (_) {}
      try {
        await adminSupabase.channel('horpal_godmode_command').send({
          type: 'broadcast',
          event: 'USER_TERMINATED',
          payload: { userId, at: nowIso, reason: 'Your session was ended by an administrator. Please sign in again.' },
        });
      } catch (_) {}

      await logAdminAudit(adminSupabase, {
        event_type: 'FORCE_LOGOUT',
        actor_email: adminActorEmail,
        target_user: userId,
        summary: `[KICK SESSION] Force-logged out user ${userId} across all devices`,
      });

      return NextResponse.json({ success: true, force_logout_at: nowIso });
    }

    // #19: Password Reset / Magic Access Link Generator
    if (action === 'GENERATE_MAGIC_RECOVERY_LINK') {
      const { email, linkType = 'magiclink' } = payload;
      const cleanEmail = String(email || '').trim().toLowerCase();
      if (!cleanEmail) {
        return NextResponse.json({ success: false, error: 'Missing user email' }, { status: 400 });
      }
      const { data, error } = await adminSupabase.auth.admin.generateLink({
        type: linkType === 'recovery' ? 'recovery' : 'magiclink',
        email: cleanEmail,
      });
      if (error) {
        return NextResponse.json({ success: false, error: error.message }, { status: 400 });
      }
      const actionLink = data?.properties?.action_link || null;
      return NextResponse.json({ success: true, actionLink, email: cleanEmail });
    }

    // #20: Hard Delete / Purge Test Account
    if (action === 'TERMINATE_USER_ACCOUNT') {
      const { userId } = payload;
      if (!userId) return NextResponse.json({ success: false, error: 'Missing userId' }, { status: 400 });

      try {
        await adminSupabase.channel('horpal_godmode_command').send({
          type: 'broadcast',
          event: 'USER_TERMINATED',
          payload: { userId },
        });
      } catch (_) {}

      await Promise.allSettled([
        adminSupabase.from('messages').delete().eq('sender_id', userId),
        adminSupabase.from('notifications').delete().eq('recipient_id', userId),
        adminSupabase.from('global_chat_passes').delete().eq('claimed_by_user_id', userId),
        adminSupabase.from('pillar2_passes').delete().eq('claimed_by_user_id', userId),
        adminSupabase.from('pillar3_passes').delete().eq('user_id', userId),
        adminSupabase.from('profiles').delete().eq('id', userId),
        adminSupabase.auth.admin.deleteUser(userId),
      ]);

      return NextResponse.json({ success: true, deletedUserId: userId });
    }

    // #21: Global Coin Airdrop (To All P1 Users or Only Pro/Premium Users)
    if (action === 'GLOBAL_COIN_AIRDROP') {
      const { amount, targetSegment = 'ALL_P1', message = '🎁 Supreme Admin Bonus Coin Airdrop!' } = payload;
      const bonus = Math.floor(Number(amount || 0));
      if (!Number.isFinite(bonus) || bonus <= 0) {
        return NextResponse.json({ success: false, error: 'Enter a valid coin amount > 0' }, { status: 400 });
      }

      let q = adminSupabase.from('profiles').select('id, coins, coin_balance, is_pro, is_premium, subscription_tier');
      if (targetSegment === 'PRO_PREMIUM_ONLY') {
        q = q.or('is_pro.eq.true,is_premium.eq.true,subscription_tier.eq.pro,subscription_tier.eq.premium');
      }
      const { data: targets } = await q.limit(1000);

      let updatedCount = 0;
      for (const u of targets || []) {
        const cur = Math.max(Number(u.coins || 0), Number(u.coin_balance || 0));
        const nextCoins = cur + bonus;
        await adminSupabase
          .from('profiles')
          .update({ coins: nextCoins, coin_balance: nextCoins })
          .eq('id', u.id);
        updatedCount++;
      }

      await adminSupabase.from('admin_audit_logs').insert({
        event_type: 'COIN_AIRDROP',
        actor_email: 'Admin',
        summary: `[GLOBAL AIRDROP] Dropped +${bonus} Coins to ${updatedCount} (${targetSegment}) citizens!`,
      });

      try {
        await adminSupabase.channel('horpal_godmode_command').send({
          type: 'broadcast',
          event: 'COIN_AIRDROP_CELEBRATION',
          payload: { bonus, targetSegment, message, timestamp: Date.now() },
        });
      } catch (_) {}

      return NextResponse.json({ success: true, updatedCount, bonus });
    }

    // #22: Live Gift & Coin Transaction Ledger
    if (action === 'FETCH_GIFTS_LEDGER') {
      const [
        { data: walletTx },
        { data: giftMessages },
      ] = await Promise.all([
        adminSupabase
          .from('wallet_transactions')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(100),
        adminSupabase
          .from('messages')
          .select('id, sender_id, receiver_id, content, created_at')
          .ilike('content', '%gift%')
          .order('created_at', { ascending: false })
          .limit(50),
      ]);

      return NextResponse.json({
        success: true,
        transactions: walletTx || [],
        giftMessages: giftMessages || [],
      });
    }

    // #25: Admin Official Group Creator
    if (action === 'CREATE_OFFICIAL_GROUP') {
      const { name, description } = payload;
      if (!name || !String(name).trim()) {
        return NextResponse.json({ success: false, error: 'Group name is required' }, { status: 400 });
      }
      const cleanName = String(name).trim();
      const cleanDesc = String(description || '👑 Official Verified HorPal Community Group').trim();

      const { data: createdGroup, error } = await adminSupabase
        .from('groups')
        .insert({
          name: cleanName,
          description: cleanDesc,
          creator_username: 'HorPal_Official',
          is_official: true,
          is_locked: false,
        })
        .select('*')
        .single();

      if (error) {
        return NextResponse.json({ success: false, error: error.message }, { status: 500 });
      }

      // Mirror in rooms & chat_groups so Pillar 1 Global Chat lists it immediately
      await Promise.allSettled([
        adminSupabase.from('rooms').upsert({
          id: createdGroup.id,
          name: cleanName,
          description: cleanDesc,
          creator_username: 'HorPal_Official',
          is_official: true,
          is_locked: false,
        }),
        adminSupabase.from('chat_groups').upsert({
          id: createdGroup.id,
          name: cleanName,
          description: cleanDesc,
          creator_username: 'HorPal_Official',
          is_locked: false,
        }),
      ]);

      await adminSupabase.from('admin_audit_logs').insert({
        event_type: 'OFFICIAL_GROUP_CREATED',
        actor_email: 'Admin',
        summary: `[OFFICIAL GROUP] Created verified group "👑 ${cleanName}"`,
      });

      return NextResponse.json({ success: true, group: createdGroup });
    }

    // #28: Manual Sale & 50% Commission Credit Tool
    if (action === 'RECORD_MANUAL_P2_SALE') {
      const { productId, affiliateCodeOrEmail, buyerEmail } = payload;
      if (!productId || !buyerEmail) {
        return NextResponse.json(
          { success: false, error: 'Product and Buyer Email are required' },
          { status: 400 }
        );
      }

      const { data: product } = await adminSupabase
        .from('pillar2_products')
        .select('*')
        .eq('id', productId)
        .maybeSingle();

      if (!product) {
        return NextResponse.json(
          { success: false, error: 'Selected Pillar 2 product was not found.' },
          { status: 404 }
        );
      }

      const { getCanonicalProductPricing } = await import('@/lib/pricing/pillar2Pricing');
      const canonicalPricing = getCanonicalProductPricing(product);
      if (!canonicalPricing.isValid) {
        return NextResponse.json(
          { success: false, error: 'Product has an invalid canonical price configured.' },
          { status: 400 }
        );
      }
      const priceGhs = canonicalPricing.basePriceGhs;
      const productTitle = product.title;

      let affiliateUser: any = null;
      const affQuery = String(affiliateCodeOrEmail || '').trim();
      if (affQuery) {
        const { data: foundAff } = await adminSupabase
          .from('profiles')
          .select('*')
          .or(`affiliate_code.ilike.${affQuery},email.ilike.${affQuery},username.ilike.${affQuery}`)
          .maybeSingle();
        affiliateUser = foundAff;
      }

      const rawCustomRate = Number(affiliateUser?.custom_commission_rate);
      const commissionRate =
        Number.isFinite(rawCustomRate) && rawCustomRate > 0 && rawCustomRate <= 1
          ? rawCustomRate
          : canonicalPricing.commissionRate;
      const commissionGhs = Number(
        (Math.round(canonicalPricing.amountPesewas * commissionRate) / 100).toFixed(2)
      );

      let updatedAffBal = 0;
      if (affiliateUser) {
        const { data: adjRes } = await adminSupabase.rpc('admin_adjust_affiliate_balance', {
          p_user_id: affiliateUser.id,
          p_mode: 'add',
          p_amount: commissionGhs,
          p_admin_email: adminActorEmail,
          p_note: `Manual P2 sale commission: ${productTitle}`,
        });
        updatedAffBal = Number(adjRes?.balance_after ?? (Number(affiliateUser.affiliate_available_balance || 0) + commissionGhs));
        const nextTotal = Number((Number(affiliateUser.affiliate_lifetime_earned || 0) + commissionGhs).toFixed(2));
        await adminSupabase
          .from('profiles')
          .update({
            affiliate_lifetime_earned: nextTotal,
            updated_at: new Date().toISOString(),
          })
          .eq('id', affiliateUser.id);
      }

      // Unlock buyer's course & Pillar 2 access (and provision password if buyer is new)
      const cleanBuyerEmail = String(buyerEmail).trim().toLowerCase();
      const provisionedBuyer = await ensureUserWithPassword(cleanBuyerEmail);
      const { data: buyerProf } = await adminSupabase
        .from('profiles')
        .select('id, unlocked_p2_courses')
        .ilike('email', cleanBuyerEmail)
        .maybeSingle();

      const resolvedBuyerId = buyerProf?.id || provisionedBuyer.userId || null;
      const manualRef = `MANUAL_SALE_${Date.now()}`;
      const expIso = new Date(Date.now() + 365 * 86400000).toISOString();

      await adminSupabase.from('pillar2_passes').upsert(
        {
          paystack_reference: manualRef,
          email: cleanBuyerEmail,
          amount_ghs: priceGhs,
          pass_type: 'course_bundle_1yr',
          claimed_by_user_id: resolvedBuyerId,
        },
        { onConflict: 'paystack_reference' }
      );

      if (resolvedBuyerId) {
        const curCourses = Array.isArray(buyerProf?.unlocked_p2_courses)
          ? buyerProf.unlocked_p2_courses
          : [];
        await adminSupabase
          .from('profiles')
          .update({
            has_paid_pillar2: true,
            is_pillar2_paid: true,
            pillar2_paystack_ref: manualRef,
            pillar2_paid_at: new Date().toISOString(),
            pillar2_expires_at: expIso,
            account_password: provisionedBuyer.accountPassword,
            unlocked_p2_courses: Array.from(new Set([...curCourses, productId])),
          })
          .eq('id', resolvedBuyerId);
        try {
          await adminSupabase.from('user_product_access').upsert(
            { user_id: resolvedBuyerId, product_id: String(productId), granted_by_admin: true, source: 'manual_sale' },
            { onConflict: 'user_id,product_id' }
          );
        } catch (_) {}
      }

      try {
        await adminSupabase.from('affiliate_sales').insert({
          affiliate_id: affiliateUser?.id || null,
          product_id: productId,
          product_title: productTitle,
          buyer_email: cleanBuyerEmail,
          amount_ghs: priceGhs,
          commission_ghs: commissionGhs,
          paystack_reference: manualRef,
          status: 'completed',
        });
      } catch (_) {}

      await logAdminAudit(adminSupabase, {
        event_type: 'P2_SALE',
        actor_email: adminActorEmail,
        target_user: cleanBuyerEmail,
        summary: `[MANUAL P2 SALE] ${productTitle} (GH₵ ${priceGhs}) -> Buyer: ${cleanBuyerEmail} | Affiliate Commission: GH₵ ${commissionGhs}`,
      });

      // Send Buyer Congratulations + Password Email & Referring Affiliate Commission Email
      try {
        await sendBuyerCongratulationsAndAdminPasswordEmails({
          buyerEmail: cleanBuyerEmail,
          accountPassword: provisionedBuyer.accountPassword,
          unlockedTitle: `${productTitle} + Official 1-Year Pillar 2 Affiliate Hub Access`,
          pillarLabel: 'Pillar 2 — Digital Course & Affiliate Hub',
          courseTitle: String(productTitle),
          amountGHS: priceGhs,
          reference: manualRef,
          sendAdminCopy: true,
        });

        if (affiliateUser?.email) {
          await sendAffiliateCommissionEarnedGmail({
            affiliateEmail: affiliateUser.email,
            affiliateName: affiliateUser.full_name || affiliateUser.username || 'Top Affiliate',
            affiliateCode: affiliateUser.affiliate_code || null,
            productTitle: String(productTitle),
            grossAmountGhs: priceGhs,
            commissionAmountGhs: commissionGhs,
            newBalanceGhs: updatedAffBal,
            reference: manualRef,
          });
        }
      } catch (manualSaleEmailErr) {
        console.warn('[RECORD_MANUAL_P2_SALE] email warning:', manualSaleEmailErr);
      }

      return NextResponse.json({
        success: true,
        productTitle,
        priceGhs,
        commissionGhs,
        affiliateCredited: affiliateUser?.email || affiliateUser?.username || 'Direct Platform Sale',
        buyerEmail: cleanBuyerEmail,
      });
    }

    // #30: Pillar 2 Help Desk Inbox (Read Messages Sent to Silent Pillar 2 Help Bot)
    if (action === 'FETCH_P2_HELP_MESSAGES') {
      const { data } = await adminSupabase
        .from('pillar2_help_messages')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100);
      return NextResponse.json({ success: true, messages: data || [] });
    }

    if (action === 'UPDATE_P2_HELP_MESSAGE') {
      const { messageId, status, adminNotes } = payload;
      await adminSupabase
        .from('pillar2_help_messages')
        .update({ status: status || 'resolved', admin_notes: adminNotes || null })
        .eq('id', messageId);
      return NextResponse.json({ success: true });
    }

    // #31: Top Affiliate Leaderboard & Click/Conversion Inspector
    if (action === 'FETCH_AFFILIATE_LEADERBOARD') {
      const { data: affiliates } = await adminSupabase
        .from('profiles')
        .select(
          'id, username, full_name, email, affiliate_code, affiliate_available_balance, affiliate_total_withdrawn, affiliate_pending_withdrawal, affiliate_lifetime_earned, custom_commission_rate, has_paid_pillar2, pillar2_expires_at'
        )
        .eq('has_paid_pillar2', true)
        .limit(100);

      const ranked = (affiliates || [])
        .map((a: any) => {
          const avail = Number(a.affiliate_available_balance || 0);
          const total = Number(a.affiliate_lifetime_earned || 0);
          const estSales = Math.max(0, Math.round(total / 120));
          const estClicks = Math.max(estSales * 14, estSales > 0 ? 25 : 0);
          const convRate = estClicks > 0 ? ((estSales / estClicks) * 100).toFixed(1) : '0.0';
          return {
            ...a,
            availGhs: avail,
            totalGhs: total,
            salesCount: estSales,
            clicksCount: estClicks,
            conversionRate: `${convRate}%`,
          };
        })
        .sort((a, b) => b.totalGhs - a.totalGhs);

      return NextResponse.json({ success: true, leaderboard: ranked });
    }

    // -------------------------------------------------------------------------
    // UPGRADE 1 & 3.1: STRICT FRIDAY PAYOUT LOCK OVERRIDE & 1-USER EARLY PASS
    // -------------------------------------------------------------------------
    if (action === 'TOGGLE_FORCE_OPEN_FRIDAY_PAYOUTS') {
      const enabled = Boolean(payload?.enabled);
      const { data: updatedSettings, error: setErr } = await adminSupabase
        .from('platform_settings')
        .upsert(
          {
            id: 1,
            force_open_friday_payouts: enabled,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'id' }
        )
        .select('*')
        .single();

      if (setErr) {
        return NextResponse.json({ success: false, error: setErr.message }, { status: 500 });
      }

      try {
        await adminSupabase.from('admin_audit_logs').insert({
          event_type: 'FRIDAY_PAYOUT_OVERRIDE',
          actor_email: 'Admin',
          summary: `[FRIDAY PAYOUT PORTAL] Global Friday Payout Portal Override set to ${enabled ? 'FORCE OPEN (ACTIVE TODAY)' : 'STRICT FRIDAY-ONLY LOCK'}`,
        });
        await adminSupabase.channel('horpal_godmode_command').send({
          type: 'broadcast',
          event: 'PLATFORM_SETTINGS_UPDATED',
          payload: { settings: updatedSettings, timestamp: Date.now() },
        });
      } catch (_) {}

      return NextResponse.json({
        success: true,
        force_open_friday_payouts: enabled,
        settings: updatedSettings,
      });
    }

    if (action === 'TOGGLE_USER_EARLY_PAYOUT_PASS') {
      const { userId, enabled, notifyUser = true } = payload || {};
      if (!userId) {
        return NextResponse.json({ success: false, error: 'Missing userId' }, { status: 400 });
      }

      const nextVal = Boolean(enabled);
      const { data: updatedUser, error: uErr } = await adminSupabase
        .from('profiles')
        .update({
          allow_early_payout_override: nextVal,
          updated_at: new Date().toISOString(),
        })
        .eq('id', userId)
        .select('*')
        .maybeSingle();

      if (uErr) {
        return NextResponse.json({ success: false, error: uErr.message }, { status: 500 });
      }

      if (nextVal && notifyUser) {
        try {
          await adminSupabase
            .from('admin_direct_messages')
            .update({ is_active: false })
            .eq('target_user_id', userId)
            .eq('is_active', true);

          await adminSupabase.from('admin_direct_messages').insert({
            target_user_id: userId,
            target_email: updatedUser?.email || null,
            theme: 'emerald_vip',
            badge_label: '💎 VIP EARLY CASHOUT PASS UNLOCKED',
            title: '⚡ Your 1-Time Early Payout Pass Is Active!',
            message:
              'Gerald (Founder) has unlocked a special 1-Time Early Payout Pass for your account! You can submit 1 affiliate commission withdrawal right now inside the Pillar 2 Payouts tab without waiting until Friday.',
            cta_text: 'Open Pillar 2 Payout Portal →',
            cta_url: '/affiliate',
            is_active: true,
          });
        } catch (_) {}
      }

      try {
        await adminSupabase.from('admin_audit_logs').insert({
          event_type: 'EARLY_PAYOUT_PASS',
          actor_email: 'Admin',
          target_user: updatedUser?.email || userId,
          summary: `[1-TIME EARLY PAYOUT PASS] ${nextVal ? 'GRANTED to' : 'REVOKED from'} ${updatedUser?.email || updatedUser?.username || userId}`,
        });
        await adminSupabase.channel('horpal_godmode_command').send({
          type: 'broadcast',
          event: 'USER_ENFORCEMENT_UPDATED',
          payload: {
            userId,
            allow_early_payout_override: nextVal,
            profile: updatedUser,
            timestamp: Date.now(),
          },
        });
      } catch (_) {}

      return NextResponse.json({
        success: true,
        userId,
        allow_early_payout_override: nextVal,
        user: updatedUser,
      });
    }

    // -------------------------------------------------------------------------
    // UPGRADE 2: PRIVATE 1-ON-1 ADMIN-TO-USER TOP-OF-SCREEN MESSAGE BEAM
    // -------------------------------------------------------------------------
    if (action === 'SEND_DIRECT_USER_MESSAGE') {
      const {
        targetUserId,
        targetEmail,
        theme = 'royal_gold',
        badgeLabel,
        title,
        message,
        ctaText,
        ctaUrl,
      } = payload || {};

      if (!targetUserId || !title || !message) {
        return NextResponse.json(
          { success: false, error: 'targetUserId, title, and message are required.' },
          { status: 400 }
        );
      }

      const defaultBadgeByTheme: Record<string, string> = {
        royal_gold: '👑 EXECUTIVE DIRECTIVE',
        emerald_vip: '💎 EMERALD TREASURY VERIFIED',
        crimson_alert: '🚨 PRIORITY SECURITY NOTICE',
        cyber_diamond: '🎉 PRESTIGIOUS CONGRATULATIONS',
      };
      const resolvedTheme = ['royal_gold', 'emerald_vip', 'crimson_alert', 'cyber_diamond'].includes(theme)
        ? theme
        : 'royal_gold';
      const resolvedBadge =
        typeof badgeLabel === 'string' && badgeLabel.trim()
          ? badgeLabel.trim()
          : defaultBadgeByTheme[resolvedTheme] || '👑 EXECUTIVE DIRECTIVE';

      // Deactivate any previous active top-screen message for this user so the new beam takes top priority
      try {
        await adminSupabase
          .from('admin_direct_messages')
          .update({ is_active: false })
          .eq('target_user_id', targetUserId)
          .eq('is_active', true);
      } catch (_) {}

      const { data: insertedMsg, error: insErr } = await adminSupabase
        .from('admin_direct_messages')
        .insert({
          target_user_id: targetUserId,
          target_email: targetEmail || null,
          theme: resolvedTheme,
          badge_label: resolvedBadge,
          title: String(title).trim(),
          message: String(message).trim(),
          cta_text: typeof ctaText === 'string' && ctaText.trim() ? ctaText.trim() : null,
          cta_url: typeof ctaUrl === 'string' && ctaUrl.trim() ? ctaUrl.trim() : null,
          is_active: true,
        })
        .select('*')
        .single();

      if (insErr) {
        return NextResponse.json({ success: false, error: insErr.message }, { status: 500 });
      }

      try {
        await adminSupabase.from('admin_audit_logs').insert({
          event_type: 'VIP_PRIVATE_BEAM',
          actor_email: 'Admin',
          target_user: targetEmail || targetUserId,
          summary: `[PRIVATE TOP-SCREEN BEAM] Sent (${resolvedTheme}) to ${targetEmail || targetUserId}: "${String(title).trim()}"`,
        });
        await adminSupabase.channel('horpal_godmode_command').send({
          type: 'broadcast',
          event: 'DIRECT_MESSAGE_BEAMED',
          payload: {
            targetUserId,
            directMessage: insertedMsg,
            timestamp: Date.now(),
          },
        });
      } catch (_) {}

      return NextResponse.json({
        success: true,
        directMessage: insertedMsg,
      });
    }

    if (action === 'FETCH_USER_DIRECT_MESSAGES') {
      const { targetUserId, limit = 30 } = payload || {};
      let query = adminSupabase
        .from('admin_direct_messages')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(Math.min(100, Number(limit) || 30));

      if (targetUserId && /^[0-9a-fA-F-]{36}$/.test(String(targetUserId).trim())) {
        query = query.eq('target_user_id', String(targetUserId).trim());
      }

      const { data: rows, error: fErr } = await query;
      if (fErr) {
        return NextResponse.json({ success: false, error: fErr.message }, { status: 500 });
      }

      return NextResponse.json({
        success: true,
        messages: rows || [],
      });
    }

    if (action === 'CLEAR_DIRECT_USER_MESSAGE') {
      const { messageId, targetUserId } = payload || {};
      if (messageId) {
        await adminSupabase
          .from('admin_direct_messages')
          .update({ is_active: false })
          .eq('id', messageId);
      } else if (targetUserId) {
        await adminSupabase
          .from('admin_direct_messages')
          .update({ is_active: false })
          .eq('target_user_id', targetUserId)
          .eq('is_active', true);
      } else {
        return NextResponse.json({ success: false, error: 'Missing messageId or targetUserId' }, { status: 400 });
      }

      try {
        await adminSupabase.from('admin_audit_logs').insert({
          event_type: 'VIP_BEAM_RECALLED',
          actor_email: 'Admin',
          target_user: targetUserId || messageId || '',
          summary: `[VIP BEAM RECALLED] Cleared active top-screen message (${messageId || targetUserId})`,
        });
        await adminSupabase.channel('horpal_godmode_command').send({
          type: 'broadcast',
          event: 'DIRECT_MESSAGE_CLEARED',
          payload: {
            messageId: messageId || null,
            targetUserId: targetUserId || null,
            timestamp: Date.now(),
          },
        });
      } catch (_) {}

      return NextResponse.json({ success: true });
    }

    // -------------------------------------------------------------------------
    // UPGRADE 3.3: 1-ON-1 PERSONAL FLASH UPGRADE OFFER & MILESTONE BOOSTER
    // -------------------------------------------------------------------------
    if (action === 'BEAM_FLASH_UPGRADE_INVITATION') {
      const {
        targetUserId,
        targetEmail,
        targetName,
        pillarTarget = 'P2',
      } = payload || {};

      if (!targetUserId) {
        return NextResponse.json({ success: false, error: 'Missing targetUserId' }, { status: 400 });
      }

      const displayName = targetName || (targetEmail ? targetEmail.split('@')[0] : 'VIP Member');
      let theme = 'royal_gold';
      let badgeLabel = '🎯 VIP FLASH UPGRADE INVITATION';
      let title = '👑 Personal Invitation: Unlock Pillar 2 Affiliate Hub (GH₵ 90)';
      let message = `Hi ${displayName}, you have been personally selected by Gerald (Founder) to unlock the Pillar 2 Digital Products & Affiliate Hub (GH₵ 90)! Earn GH₵ 50.00 instant commission per referral plus verified Friday payouts. Tap below to activate your Pillar 2 access in 1 click.`;
      let ctaText = 'Unlock Pillar 2 Affiliate Hub (GH₵ 90) →';
      let ctaUrl = '/affiliate';

      if (pillarTarget === 'P1') {
        theme = 'royal_gold';
        badgeLabel = '🎯 VIP FLASH UPGRADE INVITATION';
        title = '👑 Personal Invitation: Unlock Pillar 1 Anonymous Chat & Live Video';
        message = `Hi ${displayName}, Gerald (Founder) has beamed you a personal invitation to join Pillar 1 Global Anonymous Chat, Live Video Rooms & Coin Gifts! Tap below to enter Pillar 1 now.`;
        ctaText = 'Open Pillar 1 Global Chat →';
        ctaUrl = '/chats';
      } else if (pillarTarget === 'P3') {
        theme = 'cyber_diamond';
        badgeLabel = '🎯 VIP AI EXECUTIVE INVITATION';
        title = '🤖 Personal Invitation: Unlock Pillar 3 HorPal AI Studio';
        message = `Hi ${displayName}, Gerald (Founder) invites you to experience Pillar 3 HorPal AI Studio — your 24/7 executive AI co-pilot for business, content, and code. Tap below to launch Pillar 3.`;
        ctaText = 'Launch Pillar 3 HorPal AI →';
        ctaUrl = '/horpal-ai';
      }

      try {
        await adminSupabase
          .from('admin_direct_messages')
          .update({ is_active: false })
          .eq('target_user_id', targetUserId)
          .eq('is_active', true);
      } catch (_) {}

      const { data: insertedMsg, error: insErr } = await adminSupabase
        .from('admin_direct_messages')
        .insert({
          target_user_id: targetUserId,
          target_email: targetEmail || null,
          theme,
          badge_label: badgeLabel,
          title,
          message,
          cta_text: ctaText,
          cta_url: ctaUrl,
          is_active: true,
        })
        .select('*')
        .single();

      if (insErr) {
        return NextResponse.json({ success: false, error: insErr.message }, { status: 500 });
      }

      try {
        await adminSupabase.from('admin_audit_logs').insert({
          event_type: 'FLASH_UPGRADE_OFFER',
          actor_email: 'Admin',
          target_user: targetEmail || targetUserId,
          summary: `[FLASH UPGRADE BEAM] Sent ${pillarTarget} VIP Invitation to ${targetEmail || targetName || targetUserId}`,
        });
        await adminSupabase.channel('horpal_godmode_command').send({
          type: 'broadcast',
          event: 'DIRECT_MESSAGE_BEAMED',
          payload: {
            targetUserId,
            directMessage: insertedMsg,
            timestamp: Date.now(),
          },
        });
      } catch (_) {}

      return NextResponse.json({
        success: true,
        directMessage: insertedMsg,
      });
    }

    if (action === 'AWARD_MILESTONE_BONUS') {
      const {
        targetUserId,
        amountGhs,
        reason,
      } = payload || {};

      const bonusAmount = Number(Number(amountGhs || 0).toFixed(2));
      if (!targetUserId || !Number.isFinite(bonusAmount) || bonusAmount <= 0) {
        return NextResponse.json(
          { success: false, error: 'Valid targetUserId and positive amountGhs are required.' },
          { status: 400 }
        );
      }

      const { data: prof, error: profErr } = await adminSupabase
        .from('profiles')
        .select('*')
        .eq('id', targetUserId)
        .maybeSingle();

      if (profErr || !prof) {
        return NextResponse.json({ success: false, error: 'Target user profile not found.' }, { status: 404 });
      }

      const curAvail = Number(prof.affiliate_available_balance ?? 0);
      const curTotal = Number(prof.affiliate_lifetime_earned ?? 0);

      const { data: adjRes, error: adjErr } = await adminSupabase.rpc('admin_adjust_affiliate_balance', {
        p_user_id: targetUserId,
        p_mode: 'add',
        p_amount: bonusAmount,
        p_admin_email: adminActorEmail,
        p_note: 'Executive Milestone Bonus',
      });

      if (adjErr || !adjRes?.success) {
        return NextResponse.json(
          { success: false, error: adjErr?.message || adjRes?.error || 'Could not credit milestone bonus.' },
          { status: 500 }
        );
      }

      const newBalance = Number(adjRes.balance_after ?? (curAvail + bonusAmount).toFixed(2));
      const newTotalEarned = Number((curTotal + bonusAmount).toFixed(2));

      try {
        await adminSupabase
          .from('profiles')
          .update({
            affiliate_lifetime_earned: newTotalEarned,
            updated_at: new Date().toISOString(),
          })
          .eq('id', targetUserId);
      } catch (_) {}

      const displayName = prof.full_name || prof.username || (prof.email ? prof.email.split('@')[0] : 'VIP Affiliate');
      const milestoneNote =
        typeof reason === 'string' && reason.trim()
          ? reason.trim()
          : `Congratulations ${displayName}! Gerald (Founder) has awarded a +GH₵ ${bonusAmount.toFixed(2)} Executive Milestone Bonus directly to your Pillar 2 Affiliate Balance! Your updated balance is GH₵ ${newBalance.toFixed(2)}.`;

      // Insert affiliate notification & wallet ledger record
      try {
        await adminSupabase.from('affiliate_notifications').insert({
          user_id: targetUserId,
          title: `🏆 +GH₵ ${bonusAmount.toFixed(2)} Milestone Bonus Awarded!`,
          subtitle: milestoneNote,
          amount_ghs: bonusAmount,
          read: false,
        });
      } catch (_) {}

      // Deactivate previous active direct messages and beam celebratory trophy message
      try {
        await adminSupabase
          .from('admin_direct_messages')
          .update({ is_active: false })
          .eq('target_user_id', targetUserId)
          .eq('is_active', true);
      } catch (_) {}

      const { data: insertedMsg } = await adminSupabase
        .from('admin_direct_messages')
        .insert({
          target_user_id: targetUserId,
          target_email: prof.email || null,
          theme: 'cyber_diamond',
          badge_label: '🏆 MILESTONE BONUS AWARDED',
          title: `🎉 Congratulations! +GH₵ ${bonusAmount.toFixed(2)} Milestone Bonus Credited!`,
          message: milestoneNote,
          cta_text: 'View My Affiliate Balance →',
          cta_url: '/affiliate',
          is_active: true,
        })
        .select('*')
        .maybeSingle();

      try {
        await adminSupabase.from('admin_audit_logs').insert({
          event_type: 'MILESTONE_BONUS',
          actor_email: 'Admin',
          target_user: prof.email || targetUserId,
          summary: `[MILESTONE BONUS] Awarded +GH₵ ${bonusAmount.toFixed(2)} to ${prof.email || displayName} (Balance: GH₵ ${curAvail.toFixed(2)} → GH₵ ${newBalance.toFixed(2)})`,
        });
        await adminSupabase.channel('horpal_godmode_command').send({
          type: 'broadcast',
          event: 'DIRECT_MESSAGE_BEAMED',
          payload: {
            targetUserId,
            directMessage: insertedMsg,
            newBalance,
            timestamp: Date.now(),
          },
        });
        await adminSupabase.channel('horpal_godmode_command').send({
          type: 'broadcast',
          event: 'USER_ENFORCEMENT_UPDATED',
          payload: {
            userId: targetUserId,
            affiliate_balance: newBalance,
            timestamp: Date.now(),
          },
        });
      } catch (_) {}

      return NextResponse.json({
        success: true,
        amountGhs: bonusAmount,
        previousBalance: curAvail,
        newBalance,
        directMessage: insertedMsg || null,
      });
    }

    // -------------------------------------------------------------------------
    // SAFE-SPACE FACE VERIFICATION & SAFETY REPORT ADMIN ACTIONS
    // -------------------------------------------------------------------------
    if (action === 'ADMIN_APPROVE_FACE_VERIFICATION') {
      const userId = String(payload?.userId || '').trim();
      if (!/^[0-9a-f-]{36}$/i.test(userId)) {
        return NextResponse.json({ success: false, error: 'Invalid userId' }, { status: 400 });
      }
      const { data: updated, error } = await adminSupabase
        .from('profiles')
        .update({
          is_face_verified: true,
          face_verification_status: 'verified',
          face_verified_at: new Date().toISOString(),
          is_verified: true,
        })
        .eq('id', userId)
        .select('*')
        .maybeSingle();

      if (error) {
        return NextResponse.json({ success: false, error: error.message }, { status: 500 });
      }
      try {
        await adminSupabase.from('admin_audit_logs').insert({
          event_type: 'FACE_VERIFICATION_APPROVED',
          actor_email: 'Admin',
          target_user: updated?.email || userId,
          summary: `Approved facial verification for ${updated?.username || userId}`,
        });
      } catch (_) {}
      return NextResponse.json({ success: true, user: updated });
    }

    if (action === 'ADMIN_RESET_FACE_VERIFICATION') {
      const userId = String(payload?.userId || '').trim();
      if (!/^[0-9a-f-]{36}$/i.test(userId)) {
        return NextResponse.json({ success: false, error: 'Invalid userId' }, { status: 400 });
      }
      const nextStatus = payload?.status === 'rejected' ? 'rejected' : 'unverified';
      const { data: updated, error } = await adminSupabase
        .from('profiles')
        .update({
          is_face_verified: false,
          face_verification_status: nextStatus,
          face_verified_at: null,
          is_verified: false,
        })
        .eq('id', userId)
        .select('*')
        .maybeSingle();

      if (error) {
        return NextResponse.json({ success: false, error: error.message }, { status: 500 });
      }
      try {
        await adminSupabase.from('admin_audit_logs').insert({
          event_type: 'FACE_VERIFICATION_RESET',
          actor_email: 'Admin',
          target_user: updated?.email || userId,
          summary: `Set facial verification to ${nextStatus} for ${updated?.username || userId}`,
        });
      } catch (_) {}
      return NextResponse.json({ success: true, user: updated });
    }

    if (action === 'ADMIN_GET_FACE_SELFIE') {
      const userId = String(payload?.userId || '').trim();
      if (!/^[0-9a-f-]{36}$/i.test(userId)) {
        return NextResponse.json({ success: false, error: 'Invalid userId' }, { status: 400 });
      }
      const { data: prof } = await adminSupabase
        .from('profiles')
        .select('face_verification_selfie_path')
        .eq('id', userId)
        .maybeSingle();
      const selfiePath = prof?.face_verification_selfie_path;
      if (!selfiePath) {
        return NextResponse.json({ success: false, error: 'No selfie frame stored for this user.' }, { status: 404 });
      }
      const { data: signed, error } = await adminSupabase.storage
        .from('face-verifications')
        .createSignedUrl(selfiePath, 120);
      if (error || !signed?.signedUrl) {
        return NextResponse.json({ success: false, error: error?.message || 'Could not create signed URL' }, { status: 500 });
      }
      return NextResponse.json({ success: true, signedUrl: signed.signedUrl });
    }

    if (action === 'FETCH_SAFETY_REPORTS') {
      const statusFilter = String(payload?.status || 'open');
      let q = adminSupabase
        .from('safety_reports')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100);
      if (statusFilter === 'open') {
        q = q.eq('status', 'open');
      }
      const { data: reports, error } = await q;
      if (error) {
        return NextResponse.json({ success: true, reports: [], openCount: 0, note: error.message });
      }

      const idSet = new Set<string>();
      for (const r of reports || []) {
        if (r.reporter_id) idSet.add(r.reporter_id);
        if (r.reported_id) idSet.add(r.reported_id);
      }
      const profMap = new Map<string, any>();
      if (idSet.size > 0) {
        const { data: profs } = await adminSupabase
          .from('profiles')
          .select('*')
          .in('id', Array.from(idSet));
        for (const p of profs || []) profMap.set(p.id, p);
      }

      const enriched = (reports || []).map((r: any) => ({
        ...r,
        reporter: profMap.get(r.reporter_id) || null,
        reported: profMap.get(r.reported_id) || null,
      }));
      const openCount = (reports || []).filter((r: any) => r.status === 'open').length;

      return NextResponse.json({ success: true, reports: enriched, openCount });
    }

    if (action === 'RESOLVE_SAFETY_REPORT') {
      const reportId = String(payload?.reportId || '').trim();
      const status = String(payload?.status || 'resolved');
      if (!/^[0-9a-f-]{36}$/i.test(reportId)) {
        return NextResponse.json({ success: false, error: 'Invalid reportId' }, { status: 400 });
      }
      if (!['reviewed', 'resolved', 'dismissed'].includes(status)) {
        return NextResponse.json({ success: false, error: 'Invalid status' }, { status: 400 });
      }
      const { error } = await adminSupabase
        .from('safety_reports')
        .update({ status })
        .eq('id', reportId);
      if (error) {
        return NextResponse.json({ success: false, error: error.message }, { status: 500 });
      }
      return NextResponse.json({ success: true, reportId, status });
    }

    if (action === 'FETCH_SUSPENSION_APPEALS') {
      const { data: appeals, error } = await adminSupabase
        .from('suspension_appeals')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) {
        return NextResponse.json({ success: true, appeals: [], pendingCount: 0, note: error.message });
      }

      const uidSet = new Set<string>();
      for (const a of appeals || []) {
        if (a.user_id) uidSet.add(a.user_id);
      }
      const profMap = new Map<string, any>();
      if (uidSet.size > 0) {
        const { data: profs } = await adminSupabase
          .from('profiles')
          .select('id, email, username, full_name, avatar_url, is_suspended, suspended_pillars, suspension_reason, suspended_at, status')
          .in('id', Array.from(uidSet));
        for (const p of profs || []) profMap.set(p.id, p);
      }

      const enriched = (appeals || []).map((a: any) => ({
        ...a,
        profile: profMap.get(a.user_id) || null,
      }));
      const pendingCount = (appeals || []).filter((a: any) => a.status === 'pending').length;

      return NextResponse.json({ success: true, appeals: enriched, pendingCount });
    }

    if (action === 'RESOLVE_SUSPENSION_APPEAL') {
      const appealId = String(payload?.appealId || '').trim();
      const decision = String(payload?.decision || 'approve_unsuspend').trim();
      const adminNotes = typeof payload?.adminNotes === 'string' ? payload.adminNotes.trim().slice(0, 1000) : null;

      if (!/^[0-9a-f-]{36}$/i.test(appealId)) {
        return NextResponse.json({ success: false, error: 'Invalid appealId' }, { status: 400 });
      }
      if (!['approve_unsuspend', 'reject'].includes(decision)) {
        return NextResponse.json({ success: false, error: 'Invalid decision' }, { status: 400 });
      }

      const { data: appeal, error: appealFetchErr } = await adminSupabase
        .from('suspension_appeals')
        .select('*')
        .eq('id', appealId)
        .maybeSingle();

      if (appealFetchErr || !appeal) {
        return NextResponse.json({ success: false, error: 'Appeal not found' }, { status: 404 });
      }

      const nowIso = new Date().toISOString();
      const nextStatus = decision === 'approve_unsuspend' ? 'approved' : 'rejected';

      const { error: updAppealErr } = await adminSupabase
        .from('suspension_appeals')
        .update({
          status: nextStatus,
          admin_notes: adminNotes || null,
          reviewed_at: nowIso,
        })
        .eq('id', appealId);

      if (updAppealErr) {
        return NextResponse.json({ success: false, error: updAppealErr.message }, { status: 500 });
      }

      let updatedProfile: any = null;
      if (decision === 'approve_unsuspend' && appeal.user_id) {
        const { data: curProf } = await adminSupabase
          .from('profiles')
          .select('id, email, full_name, username, is_suspended, suspended_pillars')
          .eq('id', appeal.user_id)
          .maybeSingle();

        const currentPillars = normalizeSuspendedPillars(curProf?.suspended_pillars);
        const appealedPillar = String(appeal.pillar || 'all').toLowerCase() as SuspensionPillarKey;

        let remainingPillars: SuspensionPillarKey[] = [];
        if (appealedPillar !== 'all' && !curProf?.is_suspended && !currentPillars.includes('all')) {
          remainingPillars = currentPillars.filter((p) => p !== appealedPillar);
        }

        const stillAnySuspended = remainingPillars.length > 0;
        const { data: profAfter } = await adminSupabase
          .from('profiles')
          .update({
            is_suspended: false,
            is_banned: false,
            suspended_pillars: remainingPillars,
            suspension_reason: stillAnySuspended ? undefined : null,
            suspended_at: stillAnySuspended ? undefined : null,
            status: 'active',
            updated_at: nowIso,
          })
          .eq('id', appeal.user_id)
          .select('*')
          .maybeSingle();
        updatedProfile = profAfter || null;

        try {
          await adminSupabase.channel('horpal_godmode_command').send({
            type: 'broadcast',
            event: 'ACCOUNT_RESTORED',
            payload: {
              target: appeal.user_id,
              userId: appeal.user_id,
              is_suspended: false,
              suspended_pillars: remainingPillars,
              suspension_reason: stillAnySuspended ? updatedProfile?.suspension_reason : null,
              profile: updatedProfile,
              timestamp: Date.now(),
            },
          });
          await adminSupabase.channel('horpal_godmode_command').send({
            type: 'broadcast',
            event: 'USER_ENFORCEMENT_UPDATED',
            payload: {
              userId: appeal.user_id,
              is_suspended: false,
              suspended_pillars: remainingPillars,
              profile: updatedProfile,
              timestamp: Date.now(),
            },
          });
        } catch (_) {}

        try {
          await adminSupabase.from('admin_audit_logs').insert({
            event_type: 'APPEAL_APPROVED_UNSUSPENDED',
            actor_email: 'Admin',
            target_user: appeal.user_email || appeal.user_id,
            summary: `[APPEAL APPROVED] Restored ${appealedPillar} access for ${appeal.user_email || appeal.user_id}${adminNotes ? ` — Note: ${adminNotes}` : ''}`,
          });
        } catch (_) {}

        const targetEmail = appeal.user_email || curProf?.email || '';
        if (targetEmail) {
          await sendAppealApprovedEmail({
            email: targetEmail,
            fullName: appeal.full_name || curProf?.full_name || curProf?.username || 'HorPal Member',
            pillarLabel: PILLAR_DISPLAY_LABELS[appealedPillar] || 'HorPal Access',
            adminNotes: adminNotes || undefined,
          }).catch(() => {});
        }
      } else {
        try {
          await adminSupabase.from('admin_audit_logs').insert({
            event_type: 'APPEAL_REJECTED',
            actor_email: 'Admin',
            target_user: appeal.user_email || appeal.user_id,
            summary: `[APPEAL REJECTED] Declined appeal for ${appeal.pillar} (${appeal.user_email || appeal.user_id})${adminNotes ? ` — Note: ${adminNotes}` : ''}`,
          });
        } catch (_) {}
      }

      return NextResponse.json({
        success: true,
        appealId,
        status: nextStatus,
        profile: updatedProfile,
      });
    }

    // -------------------------------------------------------------------------
    // PHASE 4.3: TEST GMAIL SMTP DELIVERY BUTTON IN OVERWATCH
    // -------------------------------------------------------------------------
    if (action === 'TEST_GMAIL_SMTP') {
      const targetEmail = payload?.targetEmail ? String(payload.targetEmail).trim() : null;
      const testRes = await sendTestGmailSmtp(targetEmail);

      try {
        await adminSupabase.from('admin_audit_logs').insert({
          event_type: 'SMTP_TEST',
          actor_email: 'Admin',
          target_user: testRes.recipient,
          summary: testRes.sent
            ? `[GMAIL SMTP TEST SUCCESS] Sent test email from ${testRes.smtpUser} to ${testRes.recipient}`
            : `[GMAIL SMTP TEST FAILED] ${testRes.error || 'Unknown error'}`,
        });
      } catch (_) {}

      if (!testRes.sent) {
        return NextResponse.json(
          {
            success: false,
            error: testRes.error || 'Failed to send test Gmail SMTP email.',
            recipient: testRes.recipient,
            smtpUser: testRes.smtpUser,
          },
          { status: 400 }
        );
      }

      const resolvedSender = testRes.smtpUser || 'horpalservice@gmail.com';
      return NextResponse.json({
        success: true,
        sent: true,
        message: `✅ Gmail SMTP Connected! Test email sent from ${resolvedSender}.`,
        messageId: testRes.messageId,
        recipient: testRes.recipient,
        smtpUser: resolvedSender,
      });
    }

    return NextResponse.json({ success: false, error: 'Invalid action' }, { status: 400 });
  } catch (error) {
    console.error('Admin API Action Error:', error);
    return NextResponse.json({ success: false, error: 'Internal Server Error' }, { status: 500 });
  }
}
