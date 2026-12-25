import webpush from 'web-push';
import { getAdminClient } from '@/lib/server/paywall';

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

let vapidInitialized = false;
let vapidAvailable = false;

function ensureVapid(): boolean {
  if (vapidInitialized) return vapidAvailable;
  vapidInitialized = true;

  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim() || 'mailto:horpalservice@gmail.com';

  if (!publicKey || !privateKey) {
    vapidAvailable = false;
    return false;
  }

  try {
    webpush.setVapidDetails(subject, publicKey, privateKey);
    vapidAvailable = true;
    return true;
  } catch (err) {
    console.warn('[sendPush] VAPID init warning:', err);
    vapidAvailable = false;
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
  // Overnight range, e.g., 23 -> 7
  return hour >= start || hour < end;
}

export async function sendPush(input: SendPushInput): Promise<{ sent: number; skipped: number; vapidReady: boolean }> {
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
        // Older DB constraint before migration ran — safely store under 'message' with subtype metadata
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
    } catch {
      // Table may not be migrated yet in dev
    }

    // Legacy mirror into public.notifications so existing bell drawer picks it up seamlessly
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
    } catch {
      // Best-effort legacy mirror
    }
  }

  // 2. Dispatch outside-the-app Web Push if VAPID is configured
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
  const ttl = input.ttl ?? (isCall ? 45 : 86400);
  const urgency = isCall ? 'high' : 'normal';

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
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          pushPayload,
          { TTL: ttl, urgency }
        );
        sent++;
      } catch (err: any) {
        const statusCode = err?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          await admin.from('push_subscriptions').delete().eq('id', sub.id);
        } else {
          console.warn('[sendPush] delivery error:', statusCode || err?.message);
        }
      }
    })
  );

  return { sent, skipped, vapidReady: true };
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

/** Resolve connected Pillar 1 friends/followers in the same age tier for Live/Status broadcasts. */
export async function getConnectedSameTierIds(actorId: string, actorTier: string | null): Promise<string[]> {
  if (!actorId) return [];
  const admin = getAdminClient();
  const ids = new Set<string>();

  // 1. Accepted connections
  try {
    const { data: conns } = await admin
      .from('connections')
      .select('user_a, user_b, requester_id, receiver_id, status')
      .or(`user_a.eq.${actorId},user_b.eq.${actorId},requester_id.eq.${actorId},receiver_id.eq.${actorId}`)
      .limit(200);
    for (const row of conns || []) {
      const r: any = row;
      if (r.status && r.status !== 'accepted') continue;
      for (const candidate of [r.user_a, r.user_b, r.requester_id, r.receiver_id]) {
        if (candidate && candidate !== actorId) ids.add(String(candidate));
      }
    }
  } catch {}

  // 2. Followers
  try {
    const { data: follows } = await admin
      .from('follows')
      .select('follower_id')
      .eq('following_id', actorId)
      .limit(200);
    for (const f of follows || []) {
      if (f?.follower_id && f.follower_id !== actorId) ids.add(String(f.follower_id));
    }
  } catch {}

  // 3. Recent DM conversation peers (fallback if connections table uses messages)
  try {
    const { data: msgs } = await admin
      .from('messages')
      .select('sender_id, receiver_id')
      .or(`sender_id.eq.${actorId},receiver_id.eq.${actorId}`)
      .is('room_id', null)
      .order('created_at', { ascending: false })
      .limit(120);
    for (const m of msgs || []) {
      const peer = m.sender_id === actorId ? m.receiver_id : m.sender_id;
      if (peer && peer !== actorId) ids.add(String(peer));
    }
  } catch {}

  if (ids.size === 0) return [];

  // 4. Enforce Safe-Space Wall: same age_tier, not suspended, not blocked, paid Pillar 1
  const blocked = new Set<string>();
  for (const table of ['user_blocks', 'blocked_users']) {
    try {
      const { data: bRows } = await admin
        .from(table)
        .select('blocker_id, blocked_id')
        .or(`blocker_id.eq.${actorId},blocked_id.eq.${actorId}`)
        .limit(1000);
      for (const b of bRows || []) {
        if (b.blocker_id && b.blocker_id !== actorId) blocked.add(String(b.blocker_id));
        if (b.blocked_id && b.blocked_id !== actorId) blocked.add(String(b.blocked_id));
      }
    } catch {}
  }

  const candidateIds = Array.from(ids).filter((id) => !blocked.has(id));
  if (candidateIds.length === 0) return [];

  const { data: profiles } = await admin
    .from('profiles')
    .select('id, age_tier, is_suspended, is_banned, has_paid_global_chat, global_chat_paystack_ref')
    .in('id', candidateIds);

  return (profiles || [])
    .filter((p: any) => {
      if (!p || p.is_suspended === true || p.is_banned === true) return false;
      if (p.has_paid_global_chat !== true || !p.global_chat_paystack_ref) return false;
      if (actorTier && p.age_tier && p.age_tier !== actorTier) return false;
      return true;
    })
    .map((p: any) => String(p.id));
}
