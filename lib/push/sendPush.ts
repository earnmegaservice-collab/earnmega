import webpush from 'web-push';
import { getAdminClient } from '@/lib/server/paywall';
import { getChatListContactIds } from '@/lib/server/chatContacts';

export type PushCategory =
  | 'call'
  | 'call_ended'
  | 'live'
  | 'status'
  | 'gift'
  | 'message'
  | 'match'
  | 'wave'
  | 'streak'
  | 'profile_view'
  | 'order'
  | 'bounty'
  | 'accepted';

export type InboxType =
  | 'call_missed'
  | 'live'
  | 'status'
  | 'gift'
  | 'match'
  | 'message'
  | 'wave'
  | 'streak'
  | 'profile_view'
  | 'order'
  | 'bounty'
  | 'accepted';

export interface SendPushInput {
  recipientId: string;
  actorId?: string | null;
  type: PushCategory;
  title: string;
  body: string;
  icon?: string;
  actionUrl?: string;
  tag?: string;
  metadata?: Record<string, any>;
  data?: Record<string, any>;
  /** Skip writing to notification_inbox (e.g., active ringing pings / re-rings) */
  skipInbox?: boolean;
  /** Override inbox type when writing to notification_inbox */
  inboxType?: InboxType;
  /** Bypass quiet hours (incoming calls default true) */
  ignoreQuietHours?: boolean;
  /** Custom TTL seconds */
  ttl?: number;
}

let vapidConfiguredKey = '';

function ensureVapid(): boolean {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() || '';
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim() || '';
  const subject = process.env.VAPID_SUBJECT?.trim() || 'mailto:horpalservice@gmail.com';

  if (!publicKey || !privateKey) {
    vapidConfiguredKey = '';
    return false;
  }

  const sig = `${subject}|${publicKey}|${privateKey.slice(0, 8)}`;
  if (vapidConfiguredKey === sig) return true;

  try {
    webpush.setVapidDetails(subject, publicKey, privateKey);
    vapidConfiguredKey = sig;
    return true;
  } catch (err) {
    console.warn('[sendPush] VAPID init warning:', err);
    vapidConfiguredKey = '';
    return false;
  }
}

export function isVapidConfigured(): boolean {
  return ensureVapid();
}

function prefColumnForType(type: PushCategory): string | null {
  switch (type) {
    case 'call':
    case 'call_ended':
      return 'notify_calls';
    case 'live':
      return 'notify_live';
    case 'status':
      return 'notify_statuses';
    case 'gift':
      return 'notify_gifts';
    case 'message':
    case 'match':
    case 'wave':
    case 'streak':
    case 'accepted':
    case 'profile_view':
      return 'notify_messages';
    default:
      return null;
  }
}

function defaultInboxTypeForCategory(type: PushCategory): InboxType | null {
  switch (type) {
    case 'call_ended':
      return 'call_missed';
    case 'live':
      return 'live';
    case 'status':
      return 'status';
    case 'gift':
      return 'gift';
    case 'match':
      return 'match';
    case 'message':
      return 'message';
    case 'wave':
      return 'wave';
    case 'streak':
      return 'streak';
    case 'profile_view':
      return 'profile_view';
    case 'order':
      return 'order';
    case 'bounty':
      return 'bounty';
    case 'accepted':
      return 'accepted';
    default:
      return null;
  }
}

function isWithinQuietHours(sub: any): boolean {
  if (!sub?.quiet_hours_enabled) return false;
  const start = Number.isFinite(Number(sub.quiet_start_hour)) ? Number(sub.quiet_start_hour) : 23;
  const end = Number.isFinite(Number(sub.quiet_end_hour)) ? Number(sub.quiet_end_hour) : 7;
  if (start === end) return false;

  const tz = typeof sub.timezone === 'string' && sub.timezone.trim() ? sub.timezone.trim() : 'UTC';
  let hour = new Date().getUTCHours();
  try {
    const formatted = new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      hour12: false,
      timeZone: tz,
    }).format(new Date());
    const parsed = parseInt(formatted, 10);
    if (Number.isFinite(parsed)) hour = parsed % 24;
  } catch {
    hour = new Date().getUTCHours();
  }

  if (start < end) {
    return hour >= start && hour < end;
  }
  return hour >= start || hour < end;
}

export async function sendPush(
  input: SendPushInput
): Promise<{ sent: number; skipped: number; vapidReady: boolean; statusCodes?: number[] }> {
  if (!input?.recipientId) {
    return { sent: 0, skipped: 0, vapidReady: ensureVapid() };
  }

  const admin = getAdminClient();

  // 1. Write to public.notification_inbox (best-effort with CHECK-constraint fallback)
  const resolvedInboxType = input.inboxType ?? defaultInboxTypeForCategory(input.type);
  if (!input.skipInbox && resolvedInboxType) {
    try {
      const { error: inboxErr } = await admin.from('notification_inbox').insert({
        user_id: input.recipientId,
        actor_id: input.actorId || null,
        type: resolvedInboxType,
        title: input.title,
        body: input.body,
        action_url: input.actionUrl || '/?tab=chats',
        metadata: { ...(input.metadata || {}), subtype: resolvedInboxType },
        is_read: false,
      });
      if (inboxErr && inboxErr.code === '23514') {
        await admin.from('notification_inbox').insert({
          user_id: input.recipientId,
          actor_id: input.actorId || null,
          type: 'message',
          title: input.title,
          body: input.body,
          action_url: input.actionUrl || '/?tab=chats',
          metadata: { ...(input.metadata || {}), subtype: resolvedInboxType },
          is_read: false,
        });
      }
    } catch {}

    // Legacy mirror into public.notifications so bell drawer stays in sync
    try {
      const legacyType =
        resolvedInboxType === 'live'
          ? 'LIVE_STARTED'
          : resolvedInboxType === 'status'
          ? 'STATUS_POSTED'
          : resolvedInboxType === 'gift'
          ? 'chat_gift'
          : resolvedInboxType === 'match' || resolvedInboxType === 'accepted'
          ? 'MATCH_FOUND'
          : resolvedInboxType === 'call_missed'
          ? 'SYSTEM_ALERT'
          : resolvedInboxType;
      const { error: legacyErr } = await admin.from('notifications').insert({
        user_id: input.recipientId,
        recipient_id: input.recipientId,
        actor_id: input.actorId || null,
        sender_id: input.actorId || null,
        type: legacyType,
        title: input.title,
        content: input.body,
        message: input.body,
        is_read: false,
        read: false,
        metadata: input.metadata || {},
      });
      if (legacyErr) {
        await admin.from('notifications').insert({
          recipient_id: input.recipientId,
          sender_id: input.actorId || null,
          type: 'MESSAGE',
          message: input.body,
          read: false,
        });
      }
    } catch {}
  }

  // 2. Dispatch outside-the-app Web Push via server-to-server VAPID
  const vapidReady = ensureVapid();
  if (!vapidReady) {
    return { sent: 0, skipped: 0, vapidReady: false };
  }

  const { data: subscriptions, error: subErr } = await admin
    .from('push_subscriptions')
    .select('*')
    .eq('user_id', input.recipientId);

  if (subErr || !subscriptions || subscriptions.length === 0) {
    return { sent: 0, skipped: 0, vapidReady: true };
  }

  const prefCol = prefColumnForType(input.type);
  const isCall = input.type === 'call';
  const isHighUrgency = isCall || input.type === 'live' || input.type === 'gift';
  const ttl = input.ttl ?? (isCall ? 45 : 86400);
  const urgency: 'high' | 'normal' = isHighUrgency ? 'high' : 'normal';

  const pushPayload = JSON.stringify({
    type: input.type,
    title: input.title,
    body: input.body,
    icon: input.icon || '/icon-192x192.png',
    badge: '/icon-192x192.png',
    tag: input.tag,
    url: input.actionUrl || '/?tab=chats',
    ...(input.data || {}),
    data: {
      type: input.type,
      url: input.actionUrl || '/?tab=chats',
      ...(input.metadata || {}),
      ...(input.data || {}),
    },
  });

  let sent = 0;
  let skipped = 0;
  const statusCodes: number[] = [];

  await Promise.allSettled(
    subscriptions.map(async (sub: any) => {
      if (prefCol && sub[prefCol] === false) {
        skipped++;
        return;
      }
      if (!input.ignoreQuietHours && !isCall && isWithinQuietHours(sub)) {
        skipped++;
        return;
      }
      if (!sub?.endpoint || !sub?.p256dh || !sub?.auth) {
        skipped++;
        return;
      }

      try {
        const result = await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          pushPayload,
          { TTL: ttl, urgency }
        );
        if (typeof result?.statusCode === 'number') {
          statusCodes.push(result.statusCode);
        }
        sent++;
      } catch (err: any) {
        const statusCode = err?.statusCode;
        if (typeof statusCode === 'number') {
          statusCodes.push(statusCode);
        }
        // Automatically purge expired (404/410) OR VAPID-mismatched (401/403) stale subscriptions
        if (statusCode === 401 || statusCode === 403 || statusCode === 404 || statusCode === 410) {
          await admin.from('push_subscriptions').delete().eq('id', sub.id);
        } else {
          console.warn('[sendPush] delivery error:', statusCode || err?.message);
        }
      }
    })
  );

  return { sent, skipped, vapidReady: true, statusCodes };
}

export async function sendPushToMany(
  recipientIds: string[],
  input: Omit<SendPushInput, 'recipientId'>
): Promise<{ sent: number; skipped: number; vapidReady: boolean }> {
  const uniqueIds = Array.from(new Set(recipientIds.filter(Boolean)));
  if (uniqueIds.length === 0) {
    return { sent: 0, skipped: 0, vapidReady: ensureVapid() };
  }

  let sent = 0;
  let skipped = 0;
  let vapidReady = false;

  const chunkSize = 20;
  for (let i = 0; i < uniqueIds.length; i += chunkSize) {
    const chunk = uniqueIds.slice(i, i + chunkSize);
    const results = await Promise.allSettled(
      chunk.map((recipientId) => sendPush({ ...input, recipientId }))
    );
    for (const r of results) {
      if (r.status === 'fulfilled') {
        sent += r.value.sent;
        skipped += r.value.skipped;
        vapidReady = vapidReady || r.value.vapidReady;
      }
    }
  }

  return { sent, skipped, vapidReady };
}

/**
 * Resolve ONLY active same-tier Pillar 1 chat-list contacts for Status & Live broadcasts.
 * Replaces legacy broken queries against non-existent `connections`/`follows` tables
 * with the authoritative chat_requests + DM messages contact resolver (Safe Space isolated).
 */
export async function getConnectedSameTierIds(
  actorId: string,
  actorTier: string | null
): Promise<string[]> {
  if (!actorId) return [];
  const admin = getAdminClient();
  const normalizedTier: 'teen' | 'adult' = actorTier === 'teen' ? 'teen' : 'adult';
  const contactIds = await getChatListContactIds(admin, actorId, normalizedTier);
  if (contactIds.length === 0) return [];

  // Only push real human Pillar 1 members (skip AI/Bucket/Relay accounts that have no push devices)
  const { data: profiles } = await admin
    .from('profiles')
    .select('id, age_tier, is_suspended, is_banned, is_bot, persona_kind, has_paid_global_chat, global_chat_paystack_ref')
    .in('id', contactIds);

  return (profiles || [])
    .filter((p: any) => {
      if (!p || p.is_suspended === true || p.is_banned === true) return false;
      if (p.is_bot === true || p.persona_kind) return false;
      if (p.has_paid_global_chat !== true || !p.global_chat_paystack_ref) return false;
      if (actorTier && p.age_tier && p.age_tier !== actorTier) return false;
      return true;
    })
    .map((p: any) => String(p.id));
}
