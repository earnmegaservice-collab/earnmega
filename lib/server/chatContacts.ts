// Canonical server-side resolver for a user's active Pillar 1 chat-list contacts
// (1-on-1 conversations, accepted chat requests, and legacy accepted connection messages),
// strictly enforcing blocked-user exclusion and 13-17 Safe Space age-tier isolation.

import type { SupabaseClient } from '@supabase/supabase-js';
import type { AgeTier } from '../ageTier';
import { calcAge, tierForAge } from '../ageTier';

const SYSTEM_BOT_IDS = new Set([
  '00000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000002',
]);

export interface ChatContactProfile {
  id: string;
  username: string | null;
  full_name: string | null;
  avatar_url: string | null;
  profile_photos: unknown;
  age_tier: string | null;
  date_of_birth: string | null;
  city: string | null;
  country_name: string | null;
  country_code: string | null;
  job_title: string | null;
  hobbies: string | null;
  bio: string | null;
  is_bot: boolean | null;
  persona_kind: string | null;
  persona_bucket: string | null;
  persona_daily_mood: string | null;
  is_suspended: boolean | null;
  is_banned: boolean | null;
}

/**
 * Returns the exact set of active 1-on-1 chat-list peer profiles for `userId`,
 * isolated by Safe Space (13-17 teens never see adults, bots, or personas).
 */
export async function getChatListContacts(
  admin: SupabaseClient,
  userId: string,
  viewerTier: AgeTier | null
): Promise<ChatContactProfile[]> {
  if (!userId) return [];

  const peerIds = new Set<string>();
  const blockedIds = new Set<string>();

  const [reqRes, dmRes, blocks1, blocks2] = await Promise.all([
    admin
      .from('chat_requests')
      .select('sender_id, receiver_id, status')
      .eq('status', 'accepted')
      .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`)
      .limit(500)
      .then((r) => r.data || [], () => []),
    admin
      .from('messages')
      .select('sender_id, receiver_id, content, room_id, group_id')
      .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`)
      .is('room_id', null)
      .is('group_id', null)
      .order('created_at', { ascending: false })
      .limit(600)
      .then((r) => r.data || [], () => []),
    admin
      .from('user_blocks')
      .select('blocker_id, blocked_id')
      .or(`blocker_id.eq.${userId},blocked_id.eq.${userId}`)
      .limit(500)
      .then((r) => r.data || [], () => []),
    admin
      .from('blocked_users')
      .select('blocker_id, blocked_id')
      .or(`blocker_id.eq.${userId},blocked_id.eq.${userId}`)
      .limit(500)
      .then((r) => r.data || [], () => []),
  ]);

  for (const b of [...(blocks1 as any[]), ...(blocks2 as any[])]) {
    if (b?.blocker_id && b.blocker_id !== userId) blockedIds.add(String(b.blocker_id));
    if (b?.blocked_id && b.blocked_id !== userId) blockedIds.add(String(b.blocked_id));
  }

  for (const r of reqRes as any[]) {
    const peer = r.sender_id === userId ? r.receiver_id : r.sender_id;
    if (peer && peer !== userId && !SYSTEM_BOT_IDS.has(String(peer))) {
      peerIds.add(String(peer));
    }
  }

  // Track declined legacy requests so they are not treated as active chats unless a real DM exists
  const declinedPeers = new Set<string>();
  const activeDmPeers = new Set<string>();
  for (const m of dmRes as any[]) {
    const peer = m.sender_id === userId ? m.receiver_id : m.sender_id;
    if (!peer || peer === userId || SYSTEM_BOT_IDS.has(String(peer))) continue;
    const peerStr = String(peer);
    const content = typeof m.content === 'string' ? m.content.trim() : '';
    if (content === '[CONNECTION_REQUEST:declined]') {
      declinedPeers.add(peerStr);
      continue;
    }
    if (content === '[CONNECTION_REQUEST:pending]') {
      continue;
    }
    // Accepted connection marker OR any real message (text, media, gift, voice, etc.)
    activeDmPeers.add(peerStr);
  }

  for (const p of activeDmPeers) {
    if (!declinedPeers.has(p) || peerIds.has(p)) {
      peerIds.add(p);
    }
  }

  const candidateIds = Array.from(peerIds).filter((id) => !blockedIds.has(id));
  if (candidateIds.length === 0) return [];

  const { data: profiles, error } = await admin
    .from('profiles')
    .select(
      'id, username, full_name, avatar_url, profile_photos, age_tier, date_of_birth, city, country_name, country_code, job_title, hobbies, bio, is_bot, persona_kind, persona_bucket, persona_daily_mood, is_suspended, is_banned'
    )
    .in('id', candidateIds);

  if (error || !profiles) return [];

  return (profiles as ChatContactProfile[]).filter((p) => {
    if (!p?.id || p.is_suspended === true || p.is_banned === true) return false;
    const isPersonaOrBot = Boolean(p.persona_kind) || p.is_bot === true;
    const derivedTier = tierForAge(calcAge(p.date_of_birth)) || (p.age_tier === 'teen' ? 'teen' : p.age_tier === 'adult' ? 'adult' : null);

    if (viewerTier === 'teen') {
      // STRICT Safe Space (13-17): never surface 18+ adults or AI/Relay/Bucket personas
      return !isPersonaOrBot && derivedTier === 'teen';
    }
    if (viewerTier === 'adult') {
      return derivedTier !== 'teen';
    }
    return true;
  });
}

export async function getChatListContactIds(
  admin: SupabaseClient,
  userId: string,
  viewerTier: AgeTier | null
): Promise<string[]> {
  const contacts = await getChatListContacts(admin, userId, viewerTier);
  return contacts.map((c) => c.id);
}
