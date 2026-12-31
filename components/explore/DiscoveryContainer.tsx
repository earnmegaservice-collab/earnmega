'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  motion,
  AnimatePresence,
  useMotionValue,
  useTransform,
  PanInfo,
} from 'framer-motion';
import {
  X,
  Heart,
  Star,
  RotateCcw,
  Gift,
  Compass,
  Globe,
  RefreshCw,
  SlidersHorizontal,
  MessageCircle,
  Sparkles,
  BadgeCheck,
  Crown,
} from 'lucide-react';
import { toast } from 'react-hot-toast';
import { useAuth } from '../../context/AuthContext';
import { authFetch } from '../../utils/authFetch';
import {
  fetchUserConnectionsAndRequests,
  sendLoveRequest,
  getRealSubscriptionTier,
  isRealVerified,
  isRealVip,
  isRealPremium,
} from '../../utils/connectionsStore';
import { usePaywallGate } from '../../hooks/usePaywallGate';
import { ADULT_OPEN_MAX, TIER_RANGE, clampAgeRange, type AgeTier } from '../../lib/ageTier';
import SafetyMenu from '../safety/SafetyMenu';
import GiftModal from '../chat/GiftModal';
import VoiceBioPill from '../profile/VoiceBioPill';

export interface FindCardProfile {
  id: string;
  username: string;
  full_name?: string;
  name?: string;
  age?: number | null;
  gender?: string | null;
  avatar_url: string;
  profile_photos: string[];
  bio?: string;
  interests?: string[];
  shared_interests?: string[];
  intent?: string | null;
  country_code?: string | null;
  country_name?: string | null;
  country_flag?: string | null;
  is_online?: boolean;
  is_face_verified?: boolean;
  is_verified?: boolean;
  is_vip?: boolean;
  is_premium?: boolean;
  subscription_tier?: string;
  distance_scope?: 'country' | 'region' | 'worldwide';
  location_locked?: boolean;
  revealed_location?: string | null;
  voice_bio_url?: string | null;
  spotlight_active?: boolean;
  [key: string]: any;
}

interface DiscoveryContainerProps {
  onStartChat: (user: any, initialIcebreaker?: string) => void;
}

const SWIPE_THRESHOLD = 95;

export default function DiscoveryContainer({ onStartChat }: DiscoveryContainerProps) {
  const { user: authUser } = useAuth();
  const { spendCoinsOrPromptStore } = usePaywallGate();

  const [deck, setDeck] = useState<FindCardProfile[]>([]);
  const [passHistory, setPassHistory] = useState<FindCardProfile[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [scope, setScope] = useState<'country_only' | 'country_first' | 'region' | 'worldwide'>('country_first');
  const [widenAge, setWidenAge] = useState(false);

  const [viewerTier, setViewerTier] = useState<AgeTier>('adult');
  const [activeFilters, setActiveFilters] = useState<{
    preferred_gender: 'female' | 'male' | 'all';
    preferred_age_min: number;
    preferred_age_max: number;
    preferred_region_scope: 'country_only' | 'country_first' | 'region' | 'worldwide';
  }>({
    preferred_gender: 'all',
    preferred_age_min: 18,
    preferred_age_max: 45,
    preferred_region_scope: 'country_first',
  });
  const [expansionCounts, setExpansionCounts] = useState({
    widen_age_count: 0,
    worldwide_count: 0,
    passed_count: 0,
  });
  const [showFilterSheet, setShowFilterSheet] = useState(false);
  const [draftGender, setDraftGender] = useState<'female' | 'male' | 'all'>('all');
  const [draftMinAge, setDraftMinAge] = useState(18);
  const [draftMaxAge, setDraftMaxAge] = useState(45);
  const [draftScope, setDraftScope] = useState<'country_only' | 'country_first' | 'region' | 'worldwide'>('country_first');
  const [savingFilters, setSavingFilters] = useState(false);

  const [photoIndex, setPhotoIndex] = useState(0);
  const [brokenUrls, setBrokenUrls] = useState<Set<string>>(new Set());
  const [isSending, setIsSending] = useState(false);
  const [acceptedUserIds, setAcceptedUserIds] = useState<Set<string>>(new Set());
  const [sentRequestIds, setSentRequestIds] = useState<Set<string>>(new Set());

  const [matchModalUser, setMatchModalUser] = useState<FindCardProfile | null>(null);
  const [giftTargetUser, setGiftTargetUser] = useState<FindCardProfile | null>(null);
  const [exitingCard, setExitingCard] = useState<{
    card: FindCardProfile;
    dir: 'left' | 'right' | 'up';
    key: number;
  } | null>(null);
  const [actionPill, setActionPill] = useState<{ id: number; text: string } | null>(null);

  const processedIdsRef = useRef<Set<string>>(new Set());
  const seenIdsRef = useRef<Set<string>>(new Set());
  const preloadedUrlsRef = useRef<Set<string>>(new Set());
  const refillingRef = useRef<boolean>(false);
  const hasMoreRef = useRef<boolean>(true);
  const exitSeqRef = useRef<number>(0);
  const pillTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const exitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const rotate = useTransform(x, [-220, 0, 220], [-14, 0, 14]);
  const connectOpacity = useTransform(x, [25, 110], [0, 1]);
  const passOpacity = useTransform(x, [-110, -25], [1, 0]);
  const superOpacity = useTransform(y, [-120, -35], [1, 0]);

  const cardRef = useRef<HTMLDivElement | null>(null);

  const activeCard = deck[0] || null;
  const activePhotos = useMemo(() => {
    if (!activeCard) return [];
    const raw =
      Array.isArray(activeCard.profile_photos) && activeCard.profile_photos.length > 0
        ? activeCard.profile_photos
        : activeCard.avatar_url
        ? [activeCard.avatar_url]
        : [];
    return raw.filter((u) => typeof u === 'string' && u.trim() && !brokenUrls.has(u));
  }, [activeCard, brokenUrls]);

  const showTopPill = useCallback((text: string) => {
    if (pillTimerRef.current) clearTimeout(pillTimerRef.current);
    setActionPill({ id: Date.now(), text });
    pillTimerRef.current = setTimeout(() => {
      setActionPill(null);
    }, 1800);
  }, []);

  useEffect(() => {
    return () => {
      if (pillTimerRef.current) clearTimeout(pillTimerRef.current);
      if (exitTimerRef.current) clearTimeout(exitTimerRef.current);
    };
  }, []);

  const loadDeck = useCallback(
    async (opts?: {
      nextScope?: 'country_only' | 'country_first' | 'region' | 'worldwide';
      nextWiden?: boolean;
      useProfileScope?: boolean;
    }) => {
      if (!authUser?.id) return;
      setIsLoading(true);
      setErrorMsg(null);
      processedIdsRef.current.clear();
      seenIdsRef.current.clear();
      hasMoreRef.current = true;
      try {
        const qs = new URLSearchParams({ limit: '20' });
        if (opts?.nextScope) qs.set('scope', opts.nextScope);
        if (opts?.nextWiden ?? widenAge) qs.set('widenAge', '1');

        const [res, connData] = await Promise.all([
          authFetch(`/api/pillar1/find?${qs.toString()}`),
          fetchUserConnectionsAndRequests(authUser.id).catch(() => ({
            acceptedUserIds: new Set<string>(),
            outgoingPendingIds: new Set<string>(),
          })),
        ]);

        setAcceptedUserIds(connData.acceptedUserIds);
        setSentRequestIds(connData.outgoingPendingIds);

        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.success) {
          setDeck([]);
          hasMoreRef.current = false;
          setErrorMsg(json?.error || 'Could not load discovery deck right now.');
          return;
        }

        const profiles: FindCardProfile[] = Array.isArray(json.profiles) ? json.profiles : [];
        profiles.forEach((p) => {
          if (p?.id) seenIdsRef.current.add(p.id);
        });
        setDeck(profiles);
        hasMoreRef.current = profiles.length < Number(json.meta?.total_eligible || 0);
        setPhotoIndex(0);
        setBrokenUrls(new Set());

        const meta = json.meta || {};
        if (meta.viewer_tier === 'teen' || meta.viewer_tier === 'adult') {
          setViewerTier(meta.viewer_tier);
        }
        if (meta.active_filters) {
          const af = meta.active_filters;
          setActiveFilters(af);
          setScope(af.preferred_region_scope || 'country_first');
          setDraftGender(af.preferred_gender || 'all');
          setDraftMinAge(af.preferred_age_min);
          setDraftMaxAge(af.preferred_age_max);
          setDraftScope(af.preferred_region_scope || 'country_first');
        }
        if (meta.expansion_counts) {
          setExpansionCounts({
            widen_age_count: Number(meta.expansion_counts.widen_age_count || 0),
            worldwide_count: Number(meta.expansion_counts.worldwide_count || 0),
            passed_count: Number(meta.expansion_counts.passed_count || 0),
          });
        }
      } catch (e: any) {
        console.error('[FindDeck] load error:', e);
        setErrorMsg('Unable to reach discovery right now. Please tap refresh.');
      } finally {
        setIsLoading(false);
      }
    },
    [authUser?.id, widenAge]
  );

  // Seamless background deck refill when remaining cards <= 6
  const refillDeckInBackground = useCallback(async () => {
    if (!authUser?.id || refillingRef.current || !hasMoreRef.current) return;
    refillingRef.current = true;
    try {
      const seenArr = Array.from(seenIdsRef.current).slice(-250);
      const qs = new URLSearchParams({ limit: '20' });
      if (scope) qs.set('scope', scope);
      if (widenAge) qs.set('widenAge', '1');
      if (seenArr.length > 0) qs.set('seen', seenArr.join(','));

      const res = await authFetch(`/api/pillar1/find?${qs.toString()}`);
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) return;

      const incoming: FindCardProfile[] = Array.isArray(json.profiles) ? json.profiles : [];
      if (incoming.length === 0) {
        hasMoreRef.current = false;
        return;
      }
      incoming.forEach((p) => {
        if (p?.id) seenIdsRef.current.add(p.id);
      });
      setDeck((prev) => {
        const existing = new Set(prev.map((p) => p.id));
        const additions = incoming.filter(
          (p) => p?.id && !existing.has(p.id) && !processedIdsRef.current.has(p.id)
        );
        if (additions.length === 0) {
          hasMoreRef.current = false;
          return prev;
        }
        return [...prev, ...additions];
      });
      hasMoreRef.current = incoming.length < Number(json.meta?.total_eligible || 0);
    } catch {
      /* silent background refill failure */
    } finally {
      refillingRef.current = false;
    }
  }, [authUser?.id, scope, widenAge]);

  useEffect(() => {
    void loadDeck();
  }, [loadDeck]);

  const persistFilters = useCallback(
    async (patch: {
      preferred_gender?: 'female' | 'male' | 'all';
      preferred_age_min?: number;
      preferred_age_max?: number;
      preferred_region_scope?: 'country_only' | 'country_first' | 'region' | 'worldwide';
    }) => {
      setSavingFilters(true);
      try {
        const res = await authFetch('/api/pillar1/settings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.success) {
          toast.error(data?.error || 'Could not update filters.');
          return;
        }
        setShowFilterSheet(false);
        setWidenAge(false);
        if (patch.preferred_region_scope) setScope(patch.preferred_region_scope);
        toast.success('Find filters updated!');
        await loadDeck({
          nextScope: patch.preferred_region_scope,
          nextWiden: false,
        });
      } catch {
        toast.error('Could not save filters.');
      } finally {
        setSavingFilters(false);
      }
    },
    [loadDeck]
  );

  const handleResetAllPasses = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await authFetch('/api/pillar1/find/rewind', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resetAllPasses: true }),
      });
      if (res.ok) {
        setPassHistory([]);
        toast.success('Passed profiles reset!');
        await loadDeck();
      } else {
        toast.error('Could not reset passed profiles.');
        setIsLoading(false);
      }
    } catch {
      toast.error('Could not reset passed profiles.');
      setIsLoading(false);
    }
  }, [loadDeck]);

  // Preload & decode next 5 cards' primary photos in GPU memory for 0ms swaps
  useEffect(() => {
    if (typeof window === 'undefined') return;
    deck.slice(1, 6).forEach((card) => {
      const hero = card?.profile_photos?.[0] || card?.avatar_url;
      if (hero && !preloadedUrlsRef.current.has(hero)) {
        preloadedUrlsRef.current.add(hero);
        const img = new Image();
        img.decoding = 'async';
        img.src = hero;
        img.decode?.().catch(() => {});
      }
    });
    if (!isLoading && deck.length > 0 && deck.length <= 6) {
      void refillDeckInBackground();
    }
  }, [activeCard?.id, deck.length, deck, isLoading, refillDeckInBackground]);

  useEffect(() => {
    setPhotoIndex(0);
    x.set(0);
    y.set(0);
  }, [activeCard?.id, x, y]);

  const toChatTarget = (profile: FindCardProfile) => {
    const uname = profile.username || profile.full_name || profile.name || 'Member';
    return {
      id: profile.id,
      name: uname,
      username: profile.username || uname,
      avatarInitials: uname.slice(0, 2).toUpperCase(),
      avatarUrl: profile.avatar_url || profile.profile_photos?.[0],
      bio: profile.bio || '',
      joinDate: 'Recently',
      tier: getRealSubscriptionTier(profile),
      isOnline: Boolean(profile.is_online),
      coinsGifted: 0,
      isSelf: false,
      isVerified: isRealVerified(profile),
      is_face_verified: Boolean(profile.is_face_verified),
      is_vip: isRealVip(profile),
      is_premium: isRealPremium(profile),
      city: (profile as any).city || null,
      country_name: profile.country_name || null,
      vibe: (profile as any).vibe || null,
      interests: Array.isArray(profile.interests) ? profile.interests : [],
      hubs: Array.isArray((profile as any).hubs) ? (profile as any).hubs : [],
      voice_bio_url: profile.voice_bio_url || null,
    };
  };

  // 0ms optimistic deck advance with decoupled 150ms GPU exit overlay
  const advanceDeckOptimistic = useCallback(
    (card: FindCardProfile, dir: 'left' | 'right' | 'up') => {
      exitSeqRef.current += 1;
      const key = exitSeqRef.current;
      setExitingCard({ card, dir, key });
      if (exitTimerRef.current) clearTimeout(exitTimerRef.current);
      exitTimerRef.current = setTimeout(() => {
        setExitingCard((prev) => (prev?.key === key ? null : prev));
      }, 160);

      setDeck((prev) => prev.filter((p) => p.id !== card.id));
      if (dir === 'left') {
        setPassHistory((prev) => [card, ...prev].slice(0, 20));
      }
      x.set(0);
      y.set(0);
    },
    [x, y]
  );

  // 0ms optimistic X (Skip) — fire-and-forget with keepalive, NEVER blocks next tap
  const handlePass = useCallback(
    (card?: FindCardProfile) => {
      const target = card || activeCard;
      if (!target?.id || processedIdsRef.current.has(target.id)) return;
      processedIdsRef.current.add(target.id);
      seenIdsRef.current.add(target.id);

      if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(12);
      advanceDeckOptimistic(target, 'left');

      authFetch('/api/pillar1/find/swipe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetId: target.id, action: 'pass' }),
        keepalive: true,
      }).catch(() => {});
    },
    [activeCard, advanceDeckOptimistic]
  );

  const handleRewind = useCallback(() => {
    const lastLocal = passHistory[0];
    if (!lastLocal) {
      toast('No previous pass to rewind yet', { icon: '↺' });
      return;
    }

    processedIdsRef.current.delete(lastLocal.id);
    seenIdsRef.current.delete(lastLocal.id);
    setPassHistory((prev) => prev.slice(1));
    setDeck((prev) => [lastLocal, ...prev.filter((p) => p.id !== lastLocal.id)]);
    setPhotoIndex(0);
    if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate([20, 40]);

    authFetch('/api/pillar1/find/rewind', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetId: lastLocal.id }),
      keepalive: true,
    }).catch(() => {});

    showTopPill(`↺ Brought back ${lastLocal.username}`);
  }, [passHistory, showTopPill]);

  // 0ms optimistic Love / Connect request — NEVER awaits fetch before advancing deck
  const handleConnect = useCallback(
    async (card?: FindCardProfile, isSuperStar: boolean = false) => {
      const target = card || activeCard;
      if (!target?.id || !authUser?.id) return;

      const targetName = target.username || target.full_name || target.name || 'Member';
      const firstName = String(target.full_name || target.name || targetName).trim().split(/\s+/)[0] || targetName;

      if (acceptedUserIds.has(target.id)) {
        onStartChat(toChatTarget(target));
        return;
      }

      if (sentRequestIds.has(target.id) && !isSuperStar) {
        if (!processedIdsRef.current.has(target.id)) {
          processedIdsRef.current.add(target.id);
          seenIdsRef.current.add(target.id);
          advanceDeckOptimistic(target, 'right');
        }
        showTopPill(`💌 Request already sent to ${firstName}`);
        return;
      }

      const fireOptimisticConnect = () => {
        if (processedIdsRef.current.has(target.id)) return;
        processedIdsRef.current.add(target.id);
        seenIdsRef.current.add(target.id);

        if (typeof navigator !== 'undefined' && navigator.vibrate) {
          navigator.vibrate(isSuperStar ? [45, 30, 80] : 20);
        }

        // Optimistically mark sent, pop non-blocking top pill & advance deck in 0ms
        setSentRequestIds((prev) => new Set(prev).add(target.id));
        showTopPill(
          isSuperStar
            ? `★ Super Star sent to ${firstName}`
            : `❤️ Request sent to ${firstName}`
        );
        advanceDeckOptimistic(target, isSuperStar ? 'up' : 'right');

        // Background fire-and-forget persistence (never blocks rapid tapping)
        authFetch('/api/pillar1/find/swipe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            targetId: target.id,
            action: isSuperStar ? 'superlike' : 'like',
          }),
          keepalive: true,
        }).catch(() => {});

        const senderName =
          authUser.user_metadata?.username ||
          authUser.user_metadata?.full_name ||
          authUser.email?.split('@')[0] ||
          'HorPal Member';

        sendLoveRequest({
          currentUserId: authUser.id,
          currentUsername: senderName,
          currentUserAvatar: authUser.user_metadata?.avatar_url,
          targetUserId: target.id,
          targetUsername: targetName,
          isSpark: isSuperStar,
        })
          .then((result) => {
            if (result.status === 'mutual_match' || result.status === 'already_connected') {
              setAcceptedUserIds((prev) => new Set(prev).add(target.id));
              authFetch('/api/push/event', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ type: 'match', recipientId: target.id }),
                keepalive: true,
              }).catch(() => {});
              setMatchModalUser(target);
            }
          })
          .catch((err: any) => {
            setSentRequestIds((prev) => {
              const next = new Set(prev);
              next.delete(target.id);
              return next;
            });
            toast.error(err?.message || `Could not send request to ${firstName}.`);
          });
      };

      if (isSuperStar) {
        if (isSending) return;
        setIsSending(true);
        try {
          await spendCoinsOrPromptStore({
            requiredCoins: 1,
            actionName: `Super Star @${targetName}`,
            actionCode: 'EXPLORE_SPARK',
            bypassTiers: [],
            onSuccess: fireOptimisticConnect,
          });
        } finally {
          setIsSending(false);
        }
      } else {
        fireOptimisticConnect();
      }
    },
    [
      activeCard,
      authUser,
      isSending,
      acceptedUserIds,
      sentRequestIds,
      onStartChat,
      advanceDeckOptimistic,
      showTopPill,
      spendCoinsOrPromptStore,
    ]
  );

  const handleDragEnd = (_event: any, info: PanInfo) => {
    if (!activeCard) return;
    if (info.offset.x > SWIPE_THRESHOLD || info.velocity.x > 650) {
      void handleConnect(activeCard, false);
    } else if (info.offset.x < -SWIPE_THRESHOLD || info.velocity.x < -650) {
      handlePass(activeCard);
    } else if (info.offset.y < -120 && Math.abs(info.offset.x) < 70) {
      void handleConnect(activeCard, true);
    }
  };

  const handlePhotoTap = (e: React.MouseEvent<HTMLDivElement>) => {
    if (activePhotos.length <= 1) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / rect.width;
    if (relX < 0.35) {
      setPhotoIndex((prev) => Math.max(0, prev - 1));
    } else {
      setPhotoIndex((prev) => Math.min(activePhotos.length - 1, prev + 1));
    }
  };

  const handleBlocked = (blockedId: string) => {
    setDeck((prev) => prev.filter((p) => p.id !== blockedId));
    setPassHistory((prev) => prev.filter((p) => p.id !== blockedId));
  };

  const icebreakers = useMemo(() => {
    if (!matchModalUser) return [];
    const shared = matchModalUser.shared_interests?.[0];
    const country = matchModalUser.country_name;
    return [
      shared
        ? `Hey ${matchModalUser.username}! Saw we both love ${shared} — what got you into it?`
        : `Hey ${matchModalUser.username}! Loved your profile, how's your week going?`,
      country
        ? `Hi ${matchModalUser.username}! Sending vibes — what's your favorite spot in ${country}?`
        : `Hi ${matchModalUser.username}! What's one thing that always makes your day?`,
      `Instant match! Want to hop on a quick voice note or chat here? ✨`,
    ];
  }, [matchModalUser]);

  // Loading state
  if (isLoading) {
    return (
      <div className="fixed inset-0 z-10 flex flex-col items-center justify-center bg-[#060608] text-white">
        <div className="relative flex items-center justify-center">
          <motion.div
            animate={{ scale: [1, 2.3], opacity: [0.55, 0] }}
            transition={{ duration: 2.2, repeat: Infinity, ease: 'easeOut' }}
            className="absolute h-28 w-28 rounded-full border border-amber-400/60"
          />
          <motion.div
            animate={{ scale: [1, 3.1], opacity: [0.35, 0] }}
            transition={{ duration: 2.2, delay: 0.7, repeat: Infinity, ease: 'easeOut' }}
            className="absolute h-28 w-28 rounded-full border border-amber-400/30"
          />
          <div className="flex h-20 w-20 items-center justify-center rounded-full border-2 border-amber-400/70 bg-amber-500/10 shadow-[0_0_45px_rgba(245,197,66,0.35)]">
            <Compass className="h-9 w-9 text-amber-300 animate-spin" style={{ animationDuration: '4s' }} />
          </div>
        </div>
        <p className="mt-7 text-[11px] font-black uppercase tracking-[0.35em] text-amber-300/90">
          Curating Verified Profiles...
        </p>
      </div>
    );
  }

  const tierBounds = TIER_RANGE[viewerTier];
  const genderLabel =
    activeFilters.preferred_gender === 'female'
      ? 'Women'
      : activeFilters.preferred_gender === 'male'
      ? 'Men'
      : 'Everyone';
  const scopeLabel =
    activeFilters.preferred_region_scope === 'country_only'
      ? 'My Country'
      : activeFilters.preferred_region_scope === 'country_first'
      ? 'Country First'
      : activeFilters.preferred_region_scope === 'region'
      ? 'My Region'
      : 'Worldwide';
  const agePillLabel = `${activeFilters.preferred_age_min}–${
    viewerTier === 'adult' && activeFilters.preferred_age_max >= ADULT_OPEN_MAX
      ? `${ADULT_OPEN_MAX}+`
      : activeFilters.preferred_age_max
  }`;

  const filterPillBar = (
    <div className="flex justify-center px-3 pb-1.5 shrink-0 z-20">
      <button
        type="button"
        onClick={() => {
          setDraftGender(activeFilters.preferred_gender);
          setDraftMinAge(activeFilters.preferred_age_min);
          setDraftMaxAge(activeFilters.preferred_age_max);
          setDraftScope(activeFilters.preferred_region_scope);
          setShowFilterSheet(true);
        }}
        className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-zinc-900/90 hover:border-amber-400/50 px-4 py-1.5 text-xs font-bold text-zinc-100 transform-gpu transition cursor-pointer shadow-lg"
      >
        <span>{genderLabel}</span>
        <span className="text-zinc-500">•</span>
        <span>{agePillLabel}</span>
        <span className="text-zinc-500">•</span>
        <span>{scopeLabel}</span>
        <span className="text-amber-300 inline-flex items-center gap-1 ml-0.5">
          <SlidersHorizontal className="w-3.5 h-3.5" /> Edit
        </span>
      </button>
    </div>
  );

  const filterSheetModal = showFilterSheet ? (
    <div
      className="fixed inset-0 z-[2147483500] flex items-end sm:items-center justify-center bg-black/80 p-3 sm:p-5 transform-gpu"
      onClick={() => setShowFilterSheet(false)}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-3xl border border-amber-400/35 bg-[#0b0b12] p-6 space-y-5 shadow-2xl text-white"
      >
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-lg font-black">Find Filters</h3>
            <p className="text-xs text-zinc-400">
              {viewerTier === 'teen'
                ? 'Locked inside Teen Safe Space (13–17 only)'
                : 'Adult Discovery (18+ only)'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowFilterSheet(false)}
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Show Me */}
        <div className="space-y-2">
          <label className="text-xs font-bold uppercase tracking-wider text-zinc-400">
            Show Me
          </label>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'female', label: 'Women' },
                { id: 'male', label: 'Men' },
                { id: 'all', label: 'Everyone' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setDraftGender(opt.id)}
                className={`min-h-[44px] rounded-xl border text-xs font-bold transition cursor-pointer ${
                  draftGender === opt.id
                    ? 'border-amber-400 bg-amber-400/20 text-amber-200'
                    : 'border-white/10 bg-white/5 text-zinc-300'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Age Range */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-bold">
            <span className="uppercase tracking-wider text-zinc-400">Age Range</span>
            <span className="text-amber-300">
              {draftMinAge} –{' '}
              {viewerTier === 'adult' && draftMaxAge >= ADULT_OPEN_MAX
                ? `${ADULT_OPEN_MAX}+`
                : draftMaxAge}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <label className="space-y-1 text-[11px] text-zinc-400">
              <span>Min ({tierBounds.min}+)</span>
              <input
                type="range"
                min={tierBounds.min}
                max={tierBounds.max}
                value={draftMinAge}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setDraftMinAge(val);
                  if (val > draftMaxAge) setDraftMaxAge(val);
                }}
                className="w-full accent-amber-400"
              />
            </label>
            <label className="space-y-1 text-[11px] text-zinc-400">
              <span>Max ({viewerTier === 'adult' ? `${ADULT_OPEN_MAX}+` : tierBounds.max})</span>
              <input
                type="range"
                min={tierBounds.min}
                max={tierBounds.max}
                value={draftMaxAge}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setDraftMaxAge(val);
                  if (val < draftMinAge) setDraftMinAge(val);
                }}
                className="w-full accent-amber-400"
              />
            </label>
          </div>
        </div>

        {/* Discovery Scope */}
        <div className="space-y-2">
          <label className="text-xs font-bold uppercase tracking-wider text-zinc-400">
            Discovery Scope
          </label>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { id: 'country_only', label: 'My Country Only' },
                { id: 'country_first', label: 'My Country First' },
                { id: 'region', label: 'My Region' },
                { id: 'worldwide', label: 'Worldwide' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setDraftScope(opt.id)}
                className={`min-h-[44px] rounded-xl border text-xs font-bold transition cursor-pointer ${
                  draftScope === opt.id
                    ? 'border-amber-400 bg-amber-400/20 text-amber-200'
                    : 'border-white/10 bg-white/5 text-zinc-300'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          disabled={savingFilters}
          onClick={() => {
            const clamped = clampAgeRange(viewerTier, draftMinAge, draftMaxAge);
            void persistFilters({
              preferred_gender: draftGender,
              preferred_age_min: clamped.min,
              preferred_age_max: clamped.max,
              preferred_region_scope: draftScope,
            });
          }}
          className="w-full min-h-[48px] rounded-2xl bg-gradient-to-r from-amber-400 to-yellow-500 text-black font-black text-sm cursor-pointer disabled:opacity-50"
        >
          {savingFilters ? 'Saving...' : 'Save & Refresh Find'}
        </button>
      </div>
    </div>
  ) : null;

  // Empty-state radar card (shows exact expansion counts & persists immediately)
  if (!activeCard) {
    return (
      <div
        className="fixed inset-0 z-10 flex flex-col items-center justify-center bg-[#060608] px-5 text-white gap-4"
        style={{
          paddingTop: 'max(4.5rem, env(safe-area-inset-top))',
          paddingBottom: 'calc(5.5rem + env(safe-area-inset-bottom))',
        }}
      >
        {filterPillBar}
        <div className="w-full max-w-sm rounded-[2rem] border border-white/10 bg-zinc-950/90 p-7 text-center shadow-2xl transform-gpu space-y-4">
          <div className="relative mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-amber-400/40 bg-amber-500/10">
            <Compass className="h-8 w-8 text-amber-300" />
          </div>
          <h3 className="text-xl font-black tracking-tight">
            {errorMsg ? 'Radar Paused' : "You're all caught up!"}
          </h3>
          <p className="text-xs leading-relaxed text-zinc-400">
            {errorMsg ||
              'No more profiles match your current filters inside your safe-space tier. Widen your filters below or reset passed profiles.'}
          </p>

          <div className="space-y-2.5 pt-2">
            {!errorMsg &&
              (activeFilters.preferred_age_min > tierBounds.min ||
                activeFilters.preferred_age_max < tierBounds.max) && (
                <button
                  type="button"
                  disabled={savingFilters}
                  onClick={() =>
                    void persistFilters({
                      preferred_age_min: tierBounds.min,
                      preferred_age_max: tierBounds.max,
                    })
                  }
                  className="flex w-full items-center justify-center gap-2 rounded-2xl border border-white/15 bg-white/10 py-3 text-xs font-bold hover:bg-white/15 transition cursor-pointer"
                >
                  <SlidersHorizontal className="h-4 w-4 text-amber-300" />
                  Widen Age Range ({tierBounds.min}–{viewerTier === 'adult' ? `${ADULT_OPEN_MAX}+` : tierBounds.max})
                  {expansionCounts.widen_age_count > 0 ? ` · ${expansionCounts.widen_age_count} available` : ''}
                </button>
              )}
            {!errorMsg && activeFilters.preferred_region_scope !== 'worldwide' && (
              <button
                type="button"
                disabled={savingFilters}
                onClick={() =>
                  void persistFilters({
                    preferred_region_scope: 'worldwide',
                  })
                }
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-amber-400 to-yellow-500 py-3 text-xs font-black text-black transition hover:brightness-110 cursor-pointer"
              >
                <Globe className="h-4 w-4" />
                Expand Worldwide
                {expansionCounts.worldwide_count > 0 ? ` · ${expansionCounts.worldwide_count} available` : ''}
              </button>
            )}
            {!errorMsg && expansionCounts.passed_count > 0 && (
              <button
                type="button"
                onClick={() => void handleResetAllPasses()}
                className="flex w-full items-center justify-center gap-2 rounded-2xl border border-amber-400/35 bg-amber-500/10 py-2.5 text-xs font-bold text-amber-200 hover:bg-amber-500/20 transition cursor-pointer"
              >
                <RotateCcw className="h-4 w-4" />
                Reset Passed Profiles ({expansionCounts.passed_count})
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadDeck()}
              className="flex w-full items-center justify-center gap-2 rounded-2xl border border-white/10 bg-white/5 py-2.5 text-xs font-bold text-zinc-300 hover:bg-white/10 transition cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh Radar
            </button>
          </div>
        </div>
        {filterSheetModal}
      </div>
    );
  }

  const nextCard = deck[1] || null;
  const safePhotoIdx = Math.min(photoIndex, Math.max(0, activePhotos.length - 1));
  const currentHeroPhoto = activePhotos[safePhotoIdx];
  const userIsVip = isRealVip(activeCard);
  const userIsPremium = !userIsVip && isRealPremium(activeCard);
  const sharedInterests = Array.isArray(activeCard.shared_interests)
    ? activeCard.shared_interests.slice(0, 4)
    : [];
  const locationText = [
    activeCard.revealed_location
      ? activeCard.revealed_location
      : activeCard.country_name
      ? `${activeCard.country_flag ? `${activeCard.country_flag} ` : ''}${activeCard.country_name}`
      : null,
    activeCard.intent,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div
      className="fixed inset-0 z-10 flex flex-col overflow-hidden bg-[#060608] text-white"
      style={{
        height: '100dvh',
        paddingTop: 'calc(4rem + env(safe-area-inset-top))',
        paddingBottom: 'calc(5rem + env(safe-area-inset-bottom))',
      }}
    >
      {/* Live Editable Filter Pill Bar */}
      {filterPillBar}

      {/* Non-blocking subtle top feedback pill */}
      {actionPill && (
        <div
          key={actionPill.id}
          className="pointer-events-none fixed left-1/2 top-[calc(4.5rem+env(safe-area-inset-top))] z-[90] -translate-x-1/2 rounded-full border border-white/15 bg-black/90 px-4 py-1.5 text-xs font-black text-white shadow-lg"
        >
          {actionPill.text}
        </div>
      )}

      {/* Card Stack Container — Strictly 2-Card Virtual DOM (Active + Next) */}
      <div className="relative flex-1 w-full max-w-md mx-auto px-2.5 pt-1 pb-2 min-h-0">
        {/* Back preview card (already mounted & decoded directly behind active card) */}
        {nextCard && (
          <div
            key={`next-${nextCard.id}`}
            className="pointer-events-none absolute inset-x-4 top-4 bottom-20 overflow-hidden rounded-[2rem] border border-white/10 bg-zinc-950 scale-[0.96] opacity-75 transform-gpu will-change-transform"
          >
            <img
              src={nextCard.profile_photos?.[0] || nextCard.avatar_url}
              alt=""
              loading="eager"
              decoding="async"
              className="h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/30 to-transparent" />
          </div>
        )}

        {/* Active Swipeable Card (NO AnimatePresence mode="wait" — swaps in 0ms!) */}
        <motion.div
          key={activeCard.id}
          ref={cardRef}
          drag
          dragConstraints={{ left: 0, right: 0, top: 0, bottom: 0 }}
          dragElastic={0.85}
          onDragEnd={handleDragEnd}
          style={{ x, y, rotate }}
          className="relative h-full w-full overflow-hidden rounded-[2rem] border border-white/15 bg-zinc-950 shadow-xl select-none touch-none transform-gpu will-change-transform"
        >
          {/* Full-bleed Photo with Left/Right Tap Zones */}
          <div className="absolute inset-0 cursor-pointer" onClick={handlePhotoTap}>
            {currentHeroPhoto ? (
              <img
                src={currentHeroPhoto}
                alt={activeCard.username}
                draggable={false}
                decoding="async"
                onError={() => {
                  setBrokenUrls((prev) => {
                    const next = new Set(prev);
                    next.add(currentHeroPhoto);
                    return next;
                  });
                  if (activePhotos.length <= 1) {
                    setDeck((prev) => prev.filter((p) => p.id !== activeCard.id));
                  }
                }}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="h-full w-full bg-gradient-to-br from-amber-600/35 via-zinc-900 to-black flex items-center justify-center">
                <div className="w-28 h-28 rounded-full border-2 border-amber-400/50 bg-black/70 flex items-center justify-center">
                  <span className="text-4xl font-black text-amber-100">
                    {String(activeCard.full_name || activeCard.username || 'M')
                      .slice(0, 2)
                      .toUpperCase()}
                  </span>
                </div>
              </div>
            )}

            {/* Lightweight GPU-friendly Gradients */}
            <div className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/75 to-transparent" />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[55%] bg-gradient-to-t from-black/90 via-black/30 to-transparent" />
          </div>

          {/* Live Swipe Stamps */}
          <motion.div
            style={{ opacity: connectOpacity }}
            className="pointer-events-none absolute left-5 top-16 z-30 -rotate-12 rounded-xl border-4 border-emerald-400 px-4 py-1.5"
          >
            <span className="text-2xl font-black tracking-widest text-emerald-300">CONNECT</span>
          </motion.div>
          <motion.div
            style={{ opacity: passOpacity }}
            className="pointer-events-none absolute right-5 top-16 z-30 rotate-12 rounded-xl border-4 border-rose-500 px-4 py-1.5"
          >
            <span className="text-2xl font-black tracking-widest text-rose-400">PASS</span>
          </motion.div>
          <motion.div
            style={{ opacity: superOpacity }}
            className="pointer-events-none absolute left-1/2 top-24 z-30 -translate-x-1/2 rounded-xl border-4 border-amber-300 px-4 py-1.5"
          >
            <span className="text-xl font-black tracking-widest text-amber-200 whitespace-nowrap">
              ★ SUPER STAR
            </span>
          </motion.div>

          {/* Top Multi-Photo Story Bars */}
          {activePhotos.length > 1 && (
            <div className="pointer-events-none absolute inset-x-3 top-3 z-20 flex gap-1.5">
              {activePhotos.map((_, idx) => (
                <div
                  key={idx}
                  className="h-1 flex-1 overflow-hidden rounded-full bg-white/30"
                >
                  <div
                    className={`h-full rounded-full transition-all duration-150 ${
                      idx <= safePhotoIdx ? 'w-full bg-white' : 'w-0'
                    }`}
                  />
                </div>
              ))}
            </div>
          )}

          {/* Top Badges + Safety Menu */}
          <div className="absolute inset-x-3 top-6 z-20 flex items-center justify-between">
            <div className="flex items-center gap-1.5 flex-wrap">
              {activeCard.spotlight_active && (
                <span className="flex items-center gap-1 rounded-full bg-gradient-to-r from-amber-400 to-yellow-300 px-2.5 py-1 text-[10px] font-black uppercase tracking-wider text-black">
                  ⚡ Spotlight
                </span>
              )}
              {activeCard.is_online && (
                <span className="flex items-center gap-1.5 rounded-full border border-emerald-400/50 bg-black/80 px-2.5 py-1 text-[10px] font-black uppercase tracking-wider text-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  Active Now
                </span>
              )}
              {userIsVip && (
                <span className="flex items-center gap-1 rounded-full border border-amber-400/60 bg-amber-950/85 px-2.5 py-1 text-[10px] font-black uppercase tracking-wider text-amber-200">
                  <Crown className="h-3 w-3" /> VIP
                </span>
              )}
              {userIsPremium && (
                <span className="rounded-full border border-purple-400/50 bg-purple-950/85 px-2.5 py-1 text-[10px] font-black uppercase tracking-wider text-purple-200">
                  PREMIUM
                </span>
              )}
            </div>

            <div onClick={(e) => e.stopPropagation()} className="pointer-events-auto">
              <SafetyMenu
                targetId={activeCard.id}
                targetName={activeCard.username}
                onBlocked={handleBlocked}
              />
            </div>
          </div>

          {/* Bottom Verified Identity Overlay (positioned cleanly above floating dock) */}
          <div className="pointer-events-none absolute inset-x-0 bottom-[76px] z-20 px-5 pb-3">
            {activeCard.voice_bio_url && (
              <div
                className="mb-2 pointer-events-auto"
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
              >
                <VoiceBioPill
                  url={activeCard.voice_bio_url}
                  profileId={activeCard.id}
                  initialTranscript={(activeCard as any).voice_bio_transcript || null}
                />
              </div>
            )}
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-3xl font-black tracking-tight text-white">
                {activeCard.username}
                {activeCard.age ? (
                  <span className="font-light text-white/90">, {activeCard.age}</span>
                ) : null}
              </h2>
              {activeCard.is_face_verified && (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/60 bg-emerald-950/85 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-emerald-200">
                  <BadgeCheck className="h-3 w-3" /> Face Verified
                </span>
              )}
            </div>

            {locationText && (
              <p className="mt-1 text-xs font-semibold text-white/90">
                {locationText}
              </p>
            )}

            {activeCard.bio && (
              <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-zinc-200/95">
                {activeCard.bio}
              </p>
            )}

            {sharedInterests.length > 0 && (
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {sharedInterests.map((interest) => (
                  <span
                    key={interest}
                    className="rounded-full border border-amber-400/40 bg-black/75 px-2.5 py-0.5 text-[10px] font-bold text-amber-200"
                  >
                    ✨ {interest}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Floating Action Dock (Rewind | Pass | Super Star | Connect | Gift) */}
          <div
            onClick={(e) => e.stopPropagation()}
            className="pointer-events-auto absolute inset-x-0 bottom-3 z-30 flex items-center justify-center gap-3 px-4"
          >
            <button
              type="button"
              onClick={handleRewind}
              disabled={passHistory.length === 0}
              title="Rewind Last Pass"
              className="flex h-11 w-11 items-center justify-center rounded-full border border-amber-400/40 bg-zinc-950/90 text-amber-300 shadow-md disabled:opacity-35 touch-manipulation select-none active:scale-90 transition-transform hover:bg-amber-950/70 cursor-pointer"
            >
              <RotateCcw className="h-5 w-5" />
            </button>

            <button
              type="button"
              onClick={() => handlePass(activeCard)}
              title="Pass"
              className="flex h-14 w-14 items-center justify-center rounded-full border-2 border-rose-500/70 bg-zinc-950/95 text-rose-400 shadow-md touch-manipulation select-none active:scale-90 transition-transform hover:bg-rose-950/80 cursor-pointer"
            >
              <X className="h-7 w-7" strokeWidth={2.8} />
            </button>

            <button
              type="button"
              onClick={() => void handleConnect(activeCard, true)}
              disabled={isSending}
              title="Super Star (1 Coin)"
              className="flex h-12 w-12 items-center justify-center rounded-full border border-amber-300 bg-gradient-to-br from-amber-300 via-yellow-400 to-orange-500 text-black shadow-md touch-manipulation select-none active:scale-90 transition-transform disabled:opacity-50 cursor-pointer"
            >
              <Star className="h-6 w-6 fill-black" />
            </button>

            <button
              type="button"
              onClick={() => void handleConnect(activeCard, false)}
              title="Connect"
              className="flex h-14 w-14 items-center justify-center rounded-full border-2 border-emerald-400/80 bg-gradient-to-br from-emerald-400 to-teal-600 text-black shadow-md touch-manipulation select-none active:scale-90 transition-transform cursor-pointer"
            >
              <Heart className="h-7 w-7 fill-black" />
            </button>

            <button
              type="button"
              onClick={() => setGiftTargetUser(activeCard)}
              title="Send Gift"
              className="flex h-11 w-11 items-center justify-center rounded-full border border-fuchsia-400/45 bg-zinc-950/90 text-fuchsia-300 shadow-md touch-manipulation select-none active:scale-90 transition-transform hover:bg-fuchsia-950/70 cursor-pointer"
            >
              <Gift className="h-5 w-5" />
            </button>
          </div>
        </motion.div>

        {/* Decoupled 150ms GPU exit overlay — never blocks tapping the newly revealed card! */}
        {exitingCard && (
          <motion.div
            key={`exit-${exitingCard.key}`}
            initial={{ x: 0, y: 0, rotate: 0, opacity: 1 }}
            animate={
              exitingCard.dir === 'left'
                ? { x: '-120%', rotate: -8, opacity: 0 }
                : exitingCard.dir === 'right'
                ? { x: '120%', rotate: 8, opacity: 0 }
                : { y: '-120%', opacity: 0 }
            }
            transition={{ duration: 0.15, ease: 'easeOut' }}
            className="pointer-events-none absolute inset-x-2.5 top-1 bottom-2 z-40 overflow-hidden rounded-[2rem] border border-white/15 bg-zinc-950 transform-gpu will-change-transform"
          >
            <img
              src={exitingCard.card.profile_photos?.[0] || exitingCard.card.avatar_url}
              alt=""
              className="h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/30 to-transparent" />
            {exitingCard.dir === 'right' && (
              <div className="absolute left-5 top-16 -rotate-12 rounded-xl border-4 border-emerald-400 px-4 py-1.5">
                <span className="text-2xl font-black tracking-widest text-emerald-300">LOVE</span>
              </div>
            )}
            {exitingCard.dir === 'left' && (
              <div className="absolute right-5 top-16 rotate-12 rounded-xl border-4 border-rose-500 px-4 py-1.5">
                <span className="text-2xl font-black tracking-widest text-rose-400">SKIP</span>
              </div>
            )}
          </motion.div>
        )}
      </div>

      {/* Instant "It's a Match!" Modal with 3 One-Tap Icebreakers */}
      <AnimatePresence>
        {matchModalUser && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[2147483600] flex items-center justify-center bg-black/85 p-5 transform-gpu"
          >
            <motion.div
              initial={{ scale: 0.86, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="w-full max-w-sm rounded-[2rem] border border-amber-400/50 bg-[#0b0a0e] p-6 text-center shadow-[0_0_80px_rgba(245,197,66,0.28)]"
            >
              <div className="mx-auto mb-3 inline-flex items-center gap-1.5 rounded-full border border-amber-400/40 bg-amber-500/15 px-3 py-1 text-[10px] font-black uppercase tracking-[0.2em] text-amber-300">
                <Sparkles className="h-3.5 w-3.5" /> It&apos;s a Match!
              </div>
              <div className="mx-auto mb-4 h-24 w-24 overflow-hidden rounded-full border-2 border-amber-400 shadow-[0_0_30px_rgba(245,197,66,0.4)]">
                <img
                  src={matchModalUser.profile_photos?.[0] || matchModalUser.avatar_url}
                  alt={matchModalUser.username}
                  className="h-full w-full object-cover"
                />
              </div>
              <h3 className="text-2xl font-black tracking-tight text-white">
                You &amp; {matchModalUser.username}
              </h3>
              <p className="mt-1 text-xs text-zinc-400">Tap an icebreaker to start chatting now</p>

              <div className="mt-4 space-y-2 text-left">
                {icebreakers.map((line, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      const target = toChatTarget(matchModalUser);
                      setMatchModalUser(null);
                      onStartChat(target, line);
                    }}
                    className="w-full rounded-2xl border border-white/10 bg-white/5 px-3.5 py-2.5 text-xs font-medium text-white/90 hover:border-amber-400/50 hover:bg-amber-500/10 transition"
                  >
                    {line}
                  </button>
                ))}
              </div>

              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  onClick={() => setMatchModalUser(null)}
                  className="flex-1 rounded-2xl border border-white/10 bg-white/5 py-2.5 text-xs font-bold text-zinc-300 hover:bg-white/10"
                >
                  Keep Swiping
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const target = toChatTarget(matchModalUser);
                    setMatchModalUser(null);
                    onStartChat(target);
                  }}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-gradient-to-r from-emerald-400 to-teal-500 py-2.5 text-xs font-black text-black"
                >
                  <MessageCircle className="h-4 w-4" /> Open Chat
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Gift Modal directly from Find card dock */}
      <GiftModal
        isOpen={Boolean(giftTargetUser)}
        onClose={() => setGiftTargetUser(null)}
        recipientId={giftTargetUser?.id || ''}
        onOpenStore={() => setGiftTargetUser(null)}
        onGiftSent={(giftData) => {
          if (giftTargetUser) {
            window.dispatchEvent(
              new CustomEvent('gift_received_local', {
                detail: {
                  giftData,
                  senderId: authUser?.id,
                  receiverId: giftTargetUser.id,
                  isSender: true,
                },
              })
            );
            toast.success(`🎁 Sent ${giftData.name} to @${giftTargetUser.username}!`);
          }
          setGiftTargetUser(null);
        }}
      />
      {/* Quick Find Filter Sheet */}
      {filterSheetModal}
    </div>
  );
}
