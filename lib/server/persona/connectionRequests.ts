// Unified server-side reader/mutator for Pillar 1 connection requests.
// Handles BOTH live `public.messages` `[CONNECTION_REQUEST:...]` control rows AND
// optional `public.chat_requests` rows (gracefully ignoring missing-table errors).

import type { SupabaseClient } from '@supabase/supabase-js';

export const CONNECTION_REQ_PREFIX = '[CONNECTION_REQUEST:';

export interface ReconciledPendingRequest {
  id: string;
  sender_id: string;
  receiver_id: string;
  is_spark: boolean;
  created_at: string;
}

export interface ReconciledAcceptedPair {
  user_id: string;
  target_id: string;
  accepted_at: string;
}

function parseControlStatus(content?: string | null): 'pending' | 'accepted' | 'declined' | null {
  if (!content || !content.startsWith(CONNECTION_REQ_PREFIX)) return null;
  const inner = content.slice(CONNECTION_REQ_PREFIX.length).replace(']', '').trim().toLowerCase();
  if (inner === 'pending' || inner === 'spark_pending') return 'pending';
  if (inner === 'accepted' || inner === 'declined') return inner;
  return null;
}

function isSparkControl(content?: string | null): boolean {
  if (!content || !content.startsWith(CONNECTION_REQ_PREFIX)) return false;
  return content.slice(CONNECTION_REQ_PREFIX.length).replace(']', '').trim().toLowerCase() === 'spark_pending';
}

/**
 * Fetches all currently PENDING incoming requests where `receiver_id` is in `targetIds`,
 * plus all mutually ACCEPTED pairs involving `targetIds`, reconciling across both
 * `messages` (`[CONNECTION_REQUEST:%]`) and `chat_requests` (if the table exists).
 */
export async function fetchReconciledConnectionsForTargets(
  admin: SupabaseClient,
  targetIds: string[]
): Promise<{
  pendingRequests: ReconciledPendingRequest[];
  acceptedPairs: ReconciledAcceptedPair[];
}> {
  if (!targetIds || targetIds.length === 0) {
    return { pendingRequests: [], acceptedPairs: [] };
  }

  const targetSet = new Set(targetIds);

  type RawEvent = {
    id: string;
    sender_id: string;
    receiver_id: string;
    status: 'pending' | 'accepted' | 'declined';
    is_spark: boolean;
    created_at: string;
  };

  const events: RawEvent[] = [];

  // 1. Primary source of truth: `public.messages` `[CONNECTION_REQUEST:%]` rows
  // Chunk `in(...)` safely so 450+ IDs never exceed PostgREST URL length limits
  const chunkSize = 100;
  for (let i = 0; i < targetIds.length; i += chunkSize) {
    const slice = targetIds.slice(i, i + chunkSize);
    const [inRes, outRes] = await Promise.all([
      admin
        .from('messages')
        .select('id, sender_id, receiver_id, content, created_at')
        .in('receiver_id', slice)
        .like('content', `${CONNECTION_REQ_PREFIX}%`)
        .order('created_at', { ascending: true })
        .limit(500),
      admin
        .from('messages')
        .select('id, sender_id, receiver_id, content, created_at')
        .in('sender_id', slice)
        .like('content', `${CONNECTION_REQ_PREFIX}%`)
        .order('created_at', { ascending: true })
        .limit(500),
    ]);

    for (const row of [...(inRes.data || []), ...(outRes.data || [])]) {
      if (!row?.sender_id || !row?.receiver_id) continue;
      const st = parseControlStatus(row.content);
      if (!st) continue;
      events.push({
        id: row.id,
        sender_id: row.sender_id,
        receiver_id: row.receiver_id,
        status: st,
        is_spark: isSparkControl(row.content),
        created_at: row.created_at,
      });
    }
  }

  // 2. Optional secondary source: `public.chat_requests` (if present in DB)
  try {
    for (let i = 0; i < targetIds.length; i += chunkSize) {
      const slice = targetIds.slice(i, i + chunkSize);
      const { data: crRows, error: crErr } = await admin
        .from('chat_requests')
        .select('id, sender_id, receiver_id, status, is_spark, created_at, updated_at')
        .in('receiver_id', slice)
        .limit(400);
      if (crErr) break; // Table does not exist — stop immediately
      for (const r of crRows || []) {
        if (!r?.sender_id || !r?.receiver_id) continue;
        if (r.status !== 'pending' && r.status !== 'accepted' && r.status !== 'declined') continue;
        events.push({
          id: r.id,
          sender_id: r.sender_id,
          receiver_id: r.receiver_id,
          status: r.status,
          is_spark: Boolean(r.is_spark),
          created_at: r.updated_at || r.created_at,
        });
      }
    }
  } catch {
    /* chat_requests optional */
  }

  // 3. Reconcile per unordered (realUser, targetAccount) pair
  const pairGroups = new Map<string, RawEvent[]>();
  for (const ev of events) {
    const senderIsTarget = targetSet.has(ev.sender_id);
    const receiverIsTarget = targetSet.has(ev.receiver_id);
    // Ignore target-to-target rows
    if (senderIsTarget && receiverIsTarget) continue;
    const targetId = receiverIsTarget ? ev.receiver_id : ev.sender_id;
    const realUserId = receiverIsTarget ? ev.sender_id : ev.receiver_id;
    if (!targetId || !realUserId || targetId === realUserId) continue;

    const key = `${targetId}:${realUserId}`;
    const list = pairGroups.get(key) || [];
    list.push(ev);
    pairGroups.set(key, list);
  }

  const pendingRequests: ReconciledPendingRequest[] = [];
  const acceptedPairs: ReconciledAcceptedPair[] = [];

  for (const [key, list] of pairGroups.entries()) {
    list.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
    const latest = list[list.length - 1];
    const [targetId, realUserId] = key.split(':');

    const hasAccepted = list.some((e) => e.status === 'accepted') && latest.status !== 'declined';
    if (hasAccepted) {
      acceptedPairs.push({
        user_id: realUserId,
        target_id: targetId,
        accepted_at: latest.created_at,
      });
      continue;
    }

    // Pending incoming request where realUser sent request to targetId
    if (latest.status === 'pending' && latest.receiver_id === targetId && latest.sender_id === realUserId) {
      pendingRequests.push({
        id: latest.id,
        sender_id: realUserId,
        receiver_id: targetId,
        is_spark: list.some((e) => e.is_spark),
        created_at: latest.created_at,
      });
    }
  }

  pendingRequests.sort((a, b) => {
    if (a.is_spark && !b.is_spark) return -1;
    if (!a.is_spark && b.is_spark) return 1;
    return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
  });

  return { pendingRequests, acceptedPairs };
}

/**
 * Declines a connection request across BOTH `messages` control rows and optional `chat_requests`.
 */
export async function declineConnectionRequestAsAccount(
  admin: SupabaseClient,
  targetAccountId: string,
  requesterId: string
): Promise<void> {
  // 1. Delete pending control rows in `messages` (both directions)
  await admin
    .from('messages')
    .delete()
    .or(
      `and(sender_id.eq.${requesterId},receiver_id.eq.${targetAccountId}),and(sender_id.eq.${targetAccountId},receiver_id.eq.${requesterId})`
    )
    .like('content', `${CONNECTION_REQ_PREFIX}%`);

  // 2. Update optional `chat_requests` if present
  try {
    await admin
      .from('chat_requests')
      .update({ status: 'declined', updated_at: new Date().toISOString() })
      .or(
        `and(sender_id.eq.${requesterId},receiver_id.eq.${targetAccountId}),and(sender_id.eq.${targetAccountId},receiver_id.eq.${requesterId})`
      );
  } catch {
    /* optional */
  }
}
