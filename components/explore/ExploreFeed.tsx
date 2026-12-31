'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import ReactDOM from 'react-dom';
import { motion, AnimatePresence, useScroll, useTransform } from 'framer-motion';
import VerifiedBadge from '../ui/VerifiedBadge';
import {
  X,
  Heart,
  ChevronDown,
  MapPin,
  Briefcase,
  GraduationCap,
  Sparkles,
  Ruler,
  Zap,
  Check,
  MessageCircle,
  Search,
  Gift,
  Loader2,
  Clock,
  Crown,
  BadgeCheck,
  Trophy,
  Plus,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { authFetch } from '../../utils/authFetch';
import { getCached, setCached } from '../../utils/pillar1Cache';
import { usePaywallGate } from '../../hooks/usePaywallGate';
import { LiveSpatialRadarCard } from '../location/LiveSpatialRadarCard';
import ProfileExitControls from '../profile/ProfileExitControls';
import SafetyMenu from '../safety/SafetyMenu';
import GiftModal from '../chat/GiftModal';
import VoiceBioPill from '../profile/VoiceBioPill';
import ProfileCompletenessBar from '../profile/ProfileCompletenessBar';
import LeaderboardsDrawer from './LeaderboardsDrawer';
import WhoViewedTeaserCard from './WhoViewedTeaserCard';
import { useModalBackHandler } from '../../utils/useModalBackHandler';
import { toast } from 'react-hot-toast';
import {
  fetchUserConnectionsAndRequests,
  sendLoveRequest,
  getRealSubscriptionTier,
  isRealPremium,
  isRealVip,
  isRealVerified,
} from '../../utils/connectionsStore';
import { extractProfilePhotos } from '../../utils/profilePhotos';

const CATEGORIES = [
  { id: 'creatives', name: 'Creators', imageUrl: 'https://images.unsplash.com/photo-1542038784456-1ea8e935640e?q=80&w=800&auto=format&fit=crop' },
  { id: 'travel', name: 'Travel', imageUrl: 'https://images.unsplash.com/photo-1476514525535-07fb3b4ae5f1?q=80&w=800&auto=format&fit=crop' },
  { id: 'nightlife', name: 'Nightlife', imageUrl: 'https://images.unsplash.com/photo-1555096462-c1c5eb4e4d64?q=80&w=800&auto=format&fit=crop' },
  { id: 'fitness', name: 'Fitness', imageUrl: 'https://images.unsplash.com/photo-1534438327276-14e5300c3a48?q=80&w=800&auto=format&fit=crop' },
  { id: 'food', name: 'Foodies', imageUrl: 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?q=80&w=800&auto=format&fit=crop' },
  { id: 'cinema', name: 'Cinema', imageUrl: 'https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?q=80&w=800&auto=format&fit=crop' },
  { id: 'gaming', name: 'Gaming', imageUrl: 'https://images.unsplash.com/photo-1542751371-adc38448a05e?q=80&w=800&auto=format&fit=crop' },
  { id: 'fashion', name: 'Fashion', imageUrl: 'https://images.unsplash.com/photo-1483985988355-763728e1935b?q=80&w=800&auto=format&fit=crop' },
  { id: 'luxury', name: 'Luxury', imageUrl: 'https://images.unsplash.com/photo-1600596542815-ffad4c1539a9?q=80&w=800&auto=format&fit=crop' },
  { id: 'entrepreneurship', name: 'Business', imageUrl: 'https://images.unsplash.com/photo-1556761175-5973dc0f32e7?q=80&w=800&auto=format&fit=crop' },
  { id: 'astrology', name: 'Astrology', imageUrl: 'https://images.unsplash.com/photo-1532968961962-8a0cb3a2d4f5?q=80&w=800&auto=format&fit=crop' },
  { id: 'arts', name: 'Arts', imageUrl: 'https://images.unsplash.com/photo-1518998053401-878c73041ea2?q=80&w=800&auto=format&fit=crop' },
];

type QuickFilter = 'all' | 'online' | 'new' | 'my_country' | 'premium';

const QUICK_FILTERS: Array<{ id: QuickFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'online', label: '🟢 Online Now' },
  { id: 'new', label: '✨ New Members' },
  { id: 'my_country', label: '🌍 My Country' },
  { id: 'premium', label: '👑 Premium' },
];

const PAGE_LIMIT = 24;

const MONOGRAM_GRADIENTS = [
  'from-amber-600/45 via-yellow-900/50 to-zinc-950',
  'from-fuchsia-600/45 via-purple-900/50 to-zinc-950',
  'from-emerald-600/45 via-teal-900/50 to-zinc-950',
  'from-indigo-600/45 via-blue-900/50 to-zinc-950',
  'from-rose-600/45 via-pink-900/50 to-zinc-950',
];

function getInitials(name: string): string {
  const parts = String(name || 'M')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return String(parts[0] || 'M').slice(0, 2).toUpperCase();
}

function getMonogramGradient(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return MONOGRAM_GRADIENTS[hash % MONOGRAM_GRADIENTS.length];
}

interface CountryCountItem {
  code: string;
  name: string;
  flag: string;
  count: number;
}

interface ExploreFeedProps {
  onStartChat: (user: any, initialIcebreaker?: string) => void;
  currentUserProfile: any;
}

export default function ExploreFeed({
  onStartChat,
  currentUserProfile,
}: ExploreFeedProps) {
  const { user } = useAuth();

  const [quickFilter, setQuickFilter] = useState<QuickFilter>('all');
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [selectedCountry, setSelectedCountry] = useState<string | null>(null);
  const [profiles, setProfiles] = useState<any[]>([]);
  const [suggestedProfiles, setSuggestedProfiles] = useState<any[]>([]);
  const [countryCounts, setCountryCounts] = useState<CountryCountItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [onlineCount, setOnlineCount] = useState(0);
  const [hubIsEmpty, setHubIsEmpty] = useState(false);
  const [hubLabel, setHubLabel] = useState<string | null>(null);
  const [addingHub, setAddingHub] = useState(false);

  // Feature 3: Weekly Leaderboards Drawer
  const [showLeaderboards, setShowLeaderboards] = useState(false);

  // Feature 5: 1-Tap Quick Wave tracking
  const [wavedIds, setWavedIds] = useState<Set<string>>(new Set());
  const [wavingId, setWavingId] = useState<string | null>(null);

  // Feature 7: Completeness Bar refresh trigger
  const [completenessRefreshKey, setCompletenessRefreshKey] = useState(0);

  // Search state
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);

  // Connections & preview sheet
  const [sentRequestIds, setSentRequestIds] = useState<Set<string>>(new Set());
  const [acceptedUserIds, setAcceptedUserIds] = useState<Set<string>>(new Set());
  const [previewProfile, setPreviewProfile] = useState<any | null>(null);
  const [brokenAvatarIds, setBrokenAvatarIds] = useState<Set<string>>(new Set());
  const [actionPill, setActionPill] = useState<{ id: number; text: string } | null>(null);

  const processedLoveRef = useRef<Set<string>>(new Set());
  const preloadedUrlsRef = useRef<Set<string>>(new Set());
  const pillTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showTopPill = useCallback((text: string) => {
    if (pillTimerRef.current) clearTimeout(pillTimerRef.current);
    setActionPill({ id: Date.now(), text });
    pillTimerRef.current = setTimeout(() => setActionPill(null), 1800);
  }, []);

  useEffect(() => {
    return () => {
      if (pillTimerRef.current) clearTimeout(pillTimerRef.current);
    };
  }, []);

  // Record profile view for "Who Viewed & Waved at You" (respects Premium Ghost Mode & Safe-Space Wall server-side)
  useEffect(() => {
    if (!previewProfile?.id || !user?.id || previewProfile.id === user.id) return;
    authFetch('/api/pillar1/profile-views', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetId: previewProfile.id }),
    }).catch(() => {});
  }, [previewProfile?.id, user?.id]);

  const recentStorageKey = user?.id ? `horpal_explore_recent_searches_${user.id}` : null;

  useEffect(() => {
    if (!recentStorageKey) return;
    try {
      const raw = localStorage.getItem(recentStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setRecentSearches(parsed.slice(0, 6));
      }
    } catch {
      /* ignore */
    }
  }, [recentStorageKey]);

  const handleWave = async (profile: any, e?: React.MouseEvent) => {
    if (e) {
      e.stopPropagation();
      e.preventDefault();
    }
    if (!profile?.id || wavingId === profile.id) return;
    if (wavedIds.has(profile.id) || profile.waved_today) {
      toast('You already waved at them today 👋', { icon: '✨' });
      return;
    }

    setWavingId(profile.id);
    try {
      const res = await authFetch('/api/pillar1/wave', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetId: profile.id }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setWavedIds((prev) => new Set(prev).add(profile.id));
        toast.success(data.message || `👋 Waved at ${profile.full_name || profile.username}!`);
      } else if (data?.code === 'ALREADY_WAVED') {
        setWavedIds((prev) => new Set(prev).add(profile.id));
        toast(data.error || 'Already waved today!', { icon: '👋' });
      } else {
        toast.error(data?.error || 'Could not send wave right now.');
      }
    } catch {
      toast.error('Could not send wave right now.');
    } finally {
      setWavingId(null);
    }
  };

  const saveRecentSearch = useCallback(
    (term: string) => {
      const clean = term.trim();
      if (!clean || !recentStorageKey) return;
      setRecentSearches((prev) => {
        const next = [clean, ...prev.filter((t) => t.toLowerCase() !== clean.toLowerCase())].slice(0, 6);
        try {
          localStorage.setItem(recentStorageKey, JSON.stringify(next));
        } catch {
          /* ignore */
        }
        return next;
      });
    },
    [recentStorageKey]
  );

  // Debounce live search (250ms)
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(searchInput.trim()), 250);
    return () => clearTimeout(t);
  }, [searchInput]);

  // Load user connections
  useEffect(() => {
    if (!user?.id) return;
    fetchUserConnectionsAndRequests(user.id)
      .then(({ acceptedUserIds: acc, outgoingPendingIds }) => {
        setAcceptedUserIds(new Set(acc));
        setSentRequestIds(new Set(outgoingPendingIds));
      })
      .catch(() => {});
  }, [user?.id]);

  // Load open Explore feed
  const fetchExplore = useCallback(
    async (opts?: { offset?: number; append?: boolean; force?: boolean }) => {
      const offset = opts?.offset ?? 0;
      const append = Boolean(opts?.append);
      const cacheKey = `explore:${user?.id || 'anon'}:${quickFilter}:${selectedCategory || ''}:${selectedCountry || ''}`;

      if (!append && offset === 0 && !opts?.force) {
        const cached = getCached<any>(cacheKey, 45_000);
        if (cached) {
          setProfiles(cached.profiles);
          setSuggestedProfiles(cached.suggested);
          setOnlineCount(cached.onlineCount);
          setHasMore(cached.hasMore);
          setHubIsEmpty(cached.hubIsEmpty);
          setHubLabel(cached.hubLabel);
          if (Array.isArray(cached.countryCounts)) {
            setCountryCounts(cached.countryCounts);
          }
          setIsLoading(false);
          setIsLoadingMore(false);
          return;
        }
      }

      if (append) setIsLoadingMore(true);
      else setIsLoading(true);

      try {
        const qs = new URLSearchParams({
          filter: quickFilter,
          limit: String(PAGE_LIMIT),
          offset: String(offset),
        });
        if (selectedCategory) qs.set('category', selectedCategory);
        if (selectedCountry) qs.set('country', selectedCountry);

        const res = await authFetch(`/api/pillar1/explore?${qs.toString()}`);
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.success) {
          if (!append) {
            setProfiles([]);
            setSuggestedProfiles([]);
          }
          toast.error(data?.error || 'Could not load Explore right now.');
          return;
        }

        const list = Array.isArray(data.profiles) ? data.profiles : [];
        const suggested = Array.isArray(data.suggested_profiles) ? data.suggested_profiles : [];
        setProfiles((prev) => {
          if (!append) return list;
          const seen = new Set(prev.map((p) => p.id));
          return [...prev, ...list.filter((p: any) => !seen.has(p.id))];
        });
        if (!append) {
          setSuggestedProfiles(suggested);
          setCached(cacheKey, {
            profiles: list,
            suggested,
            onlineCount: Number(data.meta?.online_count || 0),
            hasMore: Boolean(data.meta?.has_more),
            hubIsEmpty: Boolean(data.meta?.hub_is_empty),
            hubLabel: data.meta?.hub_label || null,
            countryCounts: Array.isArray(data.meta?.country_counts) ? data.meta.country_counts : undefined,
          });
        }

        // Seed waved state from server
        const wavedFromApi = [...list, ...suggested]
          .filter((p: any) => p?.waved_today)
          .map((p: any) => p.id);
        if (wavedFromApi.length > 0) {
          setWavedIds((prev) => {
            const next = new Set(prev);
            wavedFromApi.forEach((id) => next.add(id));
            return next;
          });
        }

        setOnlineCount(Number(data.meta?.online_count || 0));
        setHasMore(Boolean(data.meta?.has_more));
        setHubIsEmpty(Boolean(data.meta?.hub_is_empty));
        setHubLabel(data.meta?.hub_label || null);
        if (Array.isArray(data.meta?.country_counts)) {
          setCountryCounts(data.meta.country_counts);
        }
      } catch (e) {
        console.error('[ExploreFeed] fetch error:', e);
        if (!append) {
          setProfiles([]);
          setSuggestedProfiles([]);
        }
      } finally {
        setIsLoading(false);
        setIsLoadingMore(false);
      }
    },
    [user?.id, quickFilter, selectedCategory, selectedCountry]
  );

  useEffect(() => {
    void fetchExplore({ offset: 0, append: false });
  }, [fetchExplore]);

  const handleAddHubToMyProfile = async (targetHubName: string) => {
    if (!targetHubName || addingHub) return;
    setAddingHub(true);
    try {
      const res = await authFetch('/api/pillar1/hubs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hub: targetHubName }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        toast.success(`✨ Added ${targetHubName} to your profile! You’re now a pioneer in this hub.`);
        setCompletenessRefreshKey((k) => k + 1);
        await fetchExplore({ offset: 0, append: false });
      } else {
        toast.error(data?.error || 'Could not update your hubs right now.');
      }
    } catch {
      toast.error('Could not update your hubs right now.');
    } finally {
      setAddingHub(false);
    }
  };

  // Live debounced search query
  useEffect(() => {
    if (!debouncedQuery) {
      setSearchResults([]);
      setIsSearching(false);
      return;
    }

    let cancelled = false;
    setIsSearching(true);
    (async () => {
      try {
        const res = await authFetch(
          `/api/pillar1/explore/search?q=${encodeURIComponent(debouncedQuery)}&limit=30`
        );
        const data = await res.json().catch(() => null);
        if (cancelled) return;
        if (res.ok && data?.success) {
          setSearchResults(Array.isArray(data.profiles) ? data.profiles : []);
          if (debouncedQuery.length >= 2) saveRecentSearch(debouncedQuery);
        } else {
          setSearchResults([]);
        }
      } catch {
        if (!cancelled) setSearchResults([]);
      } finally {
        if (!cancelled) setIsSearching(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [debouncedQuery, saveRecentSearch]);

  const buildCleanChatTarget = (profile: any) => {
    const displayName = profile.username || profile.full_name || profile.name || 'Member';
    return {
      id: profile.id,
      name: displayName,
      username: profile.username || displayName,
      avatarInitials: displayName.slice(0, 2).toUpperCase(),
      avatarUrl: profile.avatar_url || profile.profile_photos?.[0],
      bio: profile.bio || '',
      joinDate: profile.created_at ? new Date(profile.created_at).toLocaleDateString() : 'Recent',
      tier: getRealSubscriptionTier(profile),
      is_premium: isRealPremium(profile),
      is_vip: isRealVip(profile),
      subscription_tier: profile.subscription_tier || 'free',
      isVerified: isRealVerified(profile),
      is_verified: isRealVerified(profile),
      is_face_verified: profile.is_face_verified === true,
      isOnline: Boolean(profile.is_online),
      coinsGifted: profile.coins_gifted || 0,
      isSelf: false,
      interests: Array.isArray(profile.interests) ? profile.interests : [],
      hubs: Array.isArray(profile.hubs) ? profile.hubs : [],
      country_name: profile.country_name || null,
    };
  };

  // Preload & decode first 5 cards (and next 5 cards whenever stepping through previewProfile)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sourceList = profiles.length > 0 ? profiles : suggestedProfiles;
    if (sourceList.length === 0) return;

    const currentIdx = previewProfile
      ? Math.max(0, sourceList.findIndex((p) => p.id === previewProfile.id))
      : -1;
    const slice = sourceList.slice(currentIdx + 1, currentIdx + 6);
    slice.forEach((card) => {
      const hero = card?.avatar_url || card?.profile_photos?.[0];
      if (hero && !preloadedUrlsRef.current.has(hero)) {
        preloadedUrlsRef.current.add(hero);
        const img = new Image();
        img.decoding = 'async';
        img.src = hero;
        img.decode?.().catch(() => {});
      }
    });

    if (
      previewProfile &&
      profiles.length > 0 &&
      currentIdx >= 0 &&
      profiles.length - 1 - currentIdx <= 6 &&
      hasMore &&
      !isLoadingMore
    ) {
      void fetchExplore({ offset: profiles.length, append: true });
    }
  }, [previewProfile, profiles, suggestedProfiles, hasMore, isLoadingMore, fetchExplore]);

  const advancePreview = useCallback(
    (currentId: string) => {
      const sourceList = profiles.length > 0 ? profiles : suggestedProfiles;
      const idx = sourceList.findIndex((p) => p.id === currentId);
      if (idx >= 0 && idx < sourceList.length - 1) {
        setPreviewProfile(sourceList[idx + 1]);
      } else {
        setPreviewProfile(null);
      }
    },
    [profiles, suggestedProfiles]
  );

  // 0ms optimistic Love / Connect request — NEVER awaits fetch before advancing!
  const handleLike = (profile: any, isSpark: boolean = false) => {
    if (!user || !profile?.id) return;
    const targetUsername = profile.username || profile.full_name || profile.name || 'Member';
    const firstName = String(profile.full_name || profile.name || targetUsername).trim().split(/\s+/)[0] || targetUsername;

    if (acceptedUserIds.has(profile.id) || profile.connection_status === 'connected') {
      setPreviewProfile(null);
      onStartChat(buildCleanChatTarget(profile));
      return;
    }

    if ((sentRequestIds.has(profile.id) || profile.connection_status === 'pending') && !isSpark) {
      showTopPill(`💌 Request already sent to ${firstName}`);
      if (previewProfile?.id === profile.id) advancePreview(profile.id);
      return;
    }

    if (!isSpark && processedLoveRef.current.has(profile.id)) return;
    processedLoveRef.current.add(profile.id);

    // 0ms optimistic state update, subtle pill & immediate advance
    setSentRequestIds((prev) => new Set(prev).add(profile.id));
    showTopPill(
      isSpark
        ? `⚡ Priority Spark sent to ${firstName}`
        : `❤️ Request sent to ${firstName}`
    );
    if (previewProfile?.id === profile.id) advancePreview(profile.id);

    const myUsername =
      currentUserProfile?.name ||
      currentUserProfile?.username ||
      user.user_metadata?.username ||
      user.email?.split('@')[0] ||
      'Member';

    sendLoveRequest({
      currentUserId: user.id,
      currentUsername: myUsername,
      currentUserAvatar: currentUserProfile?.avatarUrl,
      targetUserId: profile.id,
      targetUsername,
      isSpark,
    })
      .then((result) => {
        if (result.status === 'already_connected' || result.status === 'mutual_match') {
          setAcceptedUserIds((prev) => new Set(prev).add(profile.id));
          if (result.status === 'mutual_match') toast.success("It's a Match! 🎉");
          setPreviewProfile(null);
          onStartChat(buildCleanChatTarget(profile));
        }
      })
      .catch((err: any) => {
        processedLoveRef.current.delete(profile.id);
        setSentRequestIds((prev) => {
          const next = new Set(prev);
          next.delete(profile.id);
          return next;
        });
        toast.error(err?.message || `Could not send request to ${firstName}.`);
      });
  };

  const handleBlocked = (blockedId: string) => {
    setProfiles((prev) => prev.filter((p) => p.id !== blockedId));
    setSuggestedProfiles((prev) => prev.filter((p) => p.id !== blockedId));
    setSearchResults((prev) => prev.filter((p) => p.id !== blockedId));
    setPreviewProfile((prev: any) => (prev?.id === blockedId ? null : prev));
  };

  const renderDiscoveryCard = (p: any) => {
    const photo = !brokenAvatarIds.has(p.id)
      ? p.avatar_url || p.profile_photos?.[0]
      : null;
    const isVip = isRealVip(p);
    const isPrem = !isVip && isRealPremium(p);
    const isConnected = acceptedUserIds.has(p.id) || p.connection_status === 'connected';
    const isPending = !isConnected && (sentRequestIds.has(p.id) || p.connection_status === 'pending');
    const isWaved = wavedIds.has(p.id) || Boolean(p.waved_today);
    const displayName = p.full_name || p.username || 'Member';
    const initials = getInitials(displayName);
    const monogramBg = getMonogramGradient(String(p.id || displayName));

    return (
      <div
        key={p.id}
        role="button"
        tabIndex={0}
        onClick={() => setPreviewProfile(p)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setPreviewProfile(p);
          }
        }}
        style={{
          contentVisibility: 'auto',
          containIntrinsicSize: '0 280px',
        }}
        className={`group relative aspect-[3/4] rounded-3xl overflow-hidden bg-zinc-900 border text-left transition shadow-lg cursor-pointer ${
          p.spotlight_active
            ? 'border-amber-400/80 ring-2 ring-amber-400/35'
            : 'border-white/10 hover:border-amber-400/60'
        }`}
      >
        {photo ? (
          <img
            src={photo}
            alt={p.username}
            width={360}
            height={480}
            loading="lazy"
            decoding="async"
            onError={() =>
              setBrokenAvatarIds((prev) => new Set(prev).add(p.id))
            }
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
          />
        ) : (
          <div
            className={`w-full h-full bg-gradient-to-br ${monogramBg} flex flex-col items-center justify-center relative`}
          >
            <div className="w-20 h-20 rounded-full border-2 border-amber-300/45 bg-black/65 flex items-center justify-center">
              <span className="text-2xl font-black tracking-tight text-amber-100">
                {initials}
              </span>
            </div>
            <span className="mt-2.5 px-2.5 py-0.5 rounded-full bg-black/60 border border-white/10 text-[9px] font-bold uppercase tracking-widest text-amber-200/80">
              HorPal Member
            </span>
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black via-black/30 to-transparent pointer-events-none" />

        {/* Top Badges */}
        <div className="absolute top-2.5 left-2.5 right-2.5 flex items-start justify-between gap-1 z-10">
          <div className="flex flex-col gap-1 items-start">
            {p.spotlight_active && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-gradient-to-r from-amber-400 to-yellow-300 text-black text-[9px] font-black uppercase tracking-wider">
                ⚡ Spotlight
              </span>
            )}
            {p.is_online && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-black/80 border border-emerald-400/55 text-[10px] font-black text-emerald-300">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                Active Now
              </span>
            )}
            {isConnected && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-950/85 border border-emerald-400/55 text-[9px] font-black uppercase text-emerald-200">
                ✓ Connected
              </span>
            )}
            {isPending && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-950/85 border border-rose-400/55 text-[9px] font-black uppercase text-rose-200">
                Pending
              </span>
            )}
          </div>

          <div className="flex flex-col items-end gap-1">
            {p.compatibility_score && (
              <span className="px-2 py-0.5 rounded-full bg-black/80 border border-amber-400/50 text-[10px] font-black text-amber-300">
                ⚡ {p.compatibility_score}% Vibe Match
              </span>
            )}
            {/* Feature 5: 1-Tap Quick Wave */}
            <button
              type="button"
              onClick={(e) => void handleWave(p, e)}
              disabled={wavingId === p.id}
              title={isWaved ? 'Waved today' : `Wave at ${displayName}`}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-black border transition cursor-pointer ${
                isWaved
                  ? 'bg-emerald-950/85 border-emerald-400/50 text-emerald-200'
                  : 'bg-black/80 border-amber-400/45 text-amber-200 hover:bg-amber-400 hover:text-black'
              }`}
            >
              <span>👋</span>
              <span>{wavingId === p.id ? '...' : isWaved ? 'Waved' : 'Wave'}</span>
            </button>
          </div>
        </div>

        {/* Bottom Card Info */}
        <div className="absolute bottom-0 inset-x-0 p-3 space-y-1.5 z-10">
          {p.voice_bio_url && (
            <div className="mb-0.5">
              <VoiceBioPill
                url={p.voice_bio_url}
                profileId={p.id}
                initialTranscript={p.voice_bio_transcript || null}
                compact
              />
            </div>
          )}
          <div className="flex items-center gap-1 flex-wrap">
            <span className="text-sm sm:text-base font-black text-white leading-tight truncate">
              {displayName}
              {p.age ? `, ${p.age}` : ''}
            </span>
            {p.is_face_verified && (
              <BadgeCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            )}
          </div>
          {Array.isArray(p.vibe_match_reasons) && p.vibe_match_reasons.length > 0 && (
            <div className="flex items-center gap-1 flex-wrap">
              {p.vibe_match_reasons.slice(0, 2).map((reason: string, idx: number) => (
                <span
                  key={idx}
                  className="px-1.5 py-0.5 rounded-md bg-black/70 text-[9px] font-bold text-amber-100/95 truncate max-w-[140px]"
                >
                  {reason}
                </span>
              ))}
            </div>
          )}
          <div className="flex items-center justify-between gap-1 text-[11px] text-zinc-200/90">
            <span className="truncate">
              {p.country_flag ? `${p.country_flag} ` : ''}
              {p.country_name || `@${p.username}`}
            </span>
            {(isVip || isPrem) && (
              <span className="inline-flex items-center gap-0.5 text-amber-300 font-black text-[10px] uppercase shrink-0">
                <Crown className="w-3 h-3" /> {isVip ? 'VIP' : 'PRO'}
              </span>
            )}
          </div>
        </div>
      </div>
    );
  };

  const isSearchActive = searchInput.trim().length > 0;
  const activeHubName =
    hubLabel ||
    CATEGORIES.find((c) => c.id === selectedCategory)?.name ||
    selectedCategory ||
    'this Hub';

  return (
    <div className="flex-1 overflow-y-auto w-full max-w-full bg-black text-white pb-28">
      {/* Non-blocking subtle top feedback pill */}
      {actionPill && (
        <div
          key={actionPill.id}
          className="pointer-events-none fixed left-1/2 top-[calc(4.5rem+env(safe-area-inset-top))] z-[100070] -translate-x-1/2 rounded-full border border-white/15 bg-black/90 px-4 py-1.5 text-xs font-black text-white shadow-lg"
        >
          {actionPill.text}
        </div>
      )}
      <div className="max-w-5xl mx-auto px-4 pt-5 space-y-4">
        {/* Header + Live Tier-Scoped Online Indicator */}
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h2 className="text-3xl font-black tracking-tight text-white">Explore</h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Open discovery inside your community safe space
            </p>
          </div>
          {onlineCount > 0 && (
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 text-xs font-bold shrink-0">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              {onlineCount} Online Now
            </div>
          )}
        </div>

        {/* Weekly Leaderboards Bar */}
        <div className="flex items-center gap-2.5 overflow-x-auto pb-0.5 no-scrollbar">
          <button
            type="button"
            onClick={() => setShowLeaderboards(true)}
            className="min-h-[40px] px-3.5 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-amber-400/35 text-xs font-black text-amber-200 whitespace-nowrap flex items-center gap-1.5 shrink-0 transition cursor-pointer"
          >
            <Trophy className="w-3.5 h-3.5 text-amber-300" />
            <span>Leaderboards</span>
          </button>
        </div>

        {/* Feature 6: Blurred "Who Viewed / Waved at You" Teaser -> Instant Pro Unlock */}
        <WhoViewedTeaserCard onSelectVisitor={(v) => setPreviewProfile(v)} />

        {/* Feature 7: Slim Dismissible Profile Completeness Meter */}
        <ProfileCompletenessBar compact refreshKey={completenessRefreshKey} />

        {/* Live Global Search Bar */}
        <div className="space-y-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-zinc-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search @username, name, city, or interest..."
              className="w-full min-h-[48px] rounded-2xl bg-zinc-900/90 border border-white/15 focus:border-amber-400 pl-11 pr-11 text-sm text-white placeholder-zinc-500 outline-none transition"
            />
            {searchInput && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setSearchInput('');
                  setDebouncedQuery('');
                  setSearchResults([]);
                }}
                className="absolute right-3 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-zinc-200 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {!isSearchActive && recentSearches.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
              <span className="inline-flex items-center gap-1 text-[11px] text-zinc-500 shrink-0">
                <Clock className="w-3 h-3" /> Recent:
              </span>
              {recentSearches.map((term) => (
                <button
                  key={term}
                  type="button"
                  onClick={() => setSearchInput(term)}
                  className="px-3 py-1 rounded-full bg-zinc-900 border border-white/10 text-xs text-zinc-300 hover:text-white hover:border-white/25 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {term}
                </button>
              ))}
            </div>
          )}

          {/* Feature 6: Live Country Hop Strip */}
          {!isSearchActive && countryCounts.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
              <button
                type="button"
                onClick={() => setSelectedCountry(null)}
                className={`min-h-[34px] px-3 rounded-full text-xs font-bold whitespace-nowrap border transition shrink-0 cursor-pointer ${
                  !selectedCountry
                    ? 'bg-amber-400/20 border-amber-400 text-amber-200'
                    : 'bg-zinc-900/90 border-white/10 text-zinc-300 hover:border-white/25'
                }`}
              >
                🌍 All Countries
              </button>
              {countryCounts.map((c) => {
                const active = selectedCountry === c.code;
                return (
                  <button
                    key={c.code}
                    type="button"
                    onClick={() => setSelectedCountry(active ? null : c.code)}
                    className={`min-h-[34px] px-3 rounded-full text-xs font-bold whitespace-nowrap border transition shrink-0 cursor-pointer flex items-center gap-1.5 ${
                      active
                        ? 'bg-amber-400 text-black border-amber-300'
                        : 'bg-zinc-900/90 border-white/10 text-zinc-200 hover:border-amber-400/45'
                    }`}
                  >
                    <span>{c.flag}</span>
                    <span>{c.name}</span>
                    <span
                      className={`text-[10px] font-black px-1.5 py-0.2 rounded-full ${
                        active ? 'bg-black/15 text-black' : 'bg-white/10 text-zinc-400'
                      }`}
                    >
                      {c.count}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* LIVE SEARCH RESULTS VIEW */}
        {isSearchActive ? (
          <section className="space-y-3">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>
                {isSearching
                  ? 'Searching members...'
                  : `${searchResults.length} result${searchResults.length === 1 ? '' : 's'} for "${debouncedQuery}"`}
              </span>
            </div>

            {isSearching ? (
              <div className="flex items-center justify-center py-14">
                <Loader2 className="w-7 h-7 text-amber-400 animate-spin" />
              </div>
            ) : searchResults.length === 0 ? (
              <div className="rounded-2xl border border-white/10 bg-zinc-950 p-10 text-center space-y-2">
                <p className="text-sm font-bold text-white">No matching profiles found</p>
                <p className="text-xs text-zinc-400">
                  Try searching another name, @username, city, or interest.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {searchResults.map((p) => {
                  const isConnected = acceptedUserIds.has(p.id);
                  const isSent = sentRequestIds.has(p.id);
                  const isVip = isRealVip(p);
                  const isPrem = !isVip && isRealPremium(p);
                  const avatar = !brokenAvatarIds.has(p.id)
                    ? p.avatar_url || p.profile_photos?.[0]
                    : null;

                  return (
                    <div
                      key={p.id}
                      className="rounded-2xl border border-white/10 hover:border-amber-400/40 bg-zinc-950/90 p-3.5 sm:p-4 flex items-center justify-between gap-3 transition"
                    >
                      <button
                        type="button"
                        onClick={() => setPreviewProfile(p)}
                        className="flex items-center gap-3.5 min-w-0 text-left flex-1 cursor-pointer"
                      >
                        <div className="relative w-14 h-14 rounded-2xl overflow-hidden bg-zinc-800 shrink-0 border border-white/10">
                          {avatar ? (
                            <img
                              src={avatar}
                              alt={p.username}
                              className="w-full h-full object-cover"
                              onError={() =>
                                setBrokenAvatarIds((prev) => new Set(prev).add(p.id))
                              }
                            />
                          ) : (
                            <div
                              className={`w-full h-full bg-gradient-to-br ${getMonogramGradient(
                                String(p.id || p.username)
                              )} flex items-center justify-center text-sm font-black text-amber-100`}
                            >
                              {getInitials(p.full_name || p.username || 'M')}
                            </div>
                          )}
                          {p.is_online && (
                            <span className="absolute bottom-1 right-1 w-3 h-3 rounded-full bg-emerald-400 border-2 border-zinc-950" />
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-sm sm:text-base font-bold text-white truncate">
                              {p.full_name || p.username}
                              {p.age ? <span className="font-normal text-zinc-300">, {p.age}</span> : null}
                            </span>
                            {p.is_face_verified && (
                              <BadgeCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                            )}
                            {isVip && (
                              <span className="px-2 py-0.5 rounded-full bg-amber-400/20 border border-amber-400/40 text-amber-200 text-[10px] font-black uppercase">
                                VIP
                              </span>
                            )}
                            {isPrem && (
                              <span className="px-2 py-0.5 rounded-full bg-amber-400 text-black text-[10px] font-black uppercase">
                                Premium
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-zinc-400 truncate mt-0.5">
                            @{p.username}
                            {p.country_name
                              ? ` · ${p.country_flag ? `${p.country_flag} ` : ''}${p.country_name}`
                              : ''}
                          </div>
                        </div>
                      </button>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => void handleWave(p, e)}
                          className="px-2.5 py-2 rounded-xl bg-white/10 hover:bg-amber-400 hover:text-black border border-white/15 text-xs font-bold text-amber-200 cursor-pointer transition"
                          title="Send Quick Wave"
                        >
                          👋
                        </button>
                        <button
                          type="button"
                          disabled={isSent && !isConnected}
                          onClick={() => handleLike(p)}
                          className={`px-3.5 py-2 rounded-xl text-xs font-black touch-manipulation select-none active:scale-95 transition-transform cursor-pointer disabled:opacity-60 ${
                            isConnected
                              ? 'bg-emerald-500 text-black'
                              : isSent
                              ? 'bg-rose-500/20 border border-rose-400/40 text-rose-200'
                              : 'bg-gradient-to-r from-amber-400 to-yellow-500 text-black'
                          }`}
                        >
                          {isConnected ? 'Chat' : isSent ? 'Sent' : 'Connect'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        ) : (
          <>
            {/* Quick Explore Filter Pills */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
              {QUICK_FILTERS.map((f) => {
                const active = quickFilter === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setQuickFilter(f.id)}
                    className={`min-h-[40px] px-4 rounded-full text-xs font-bold whitespace-nowrap border transition cursor-pointer shrink-0 ${
                      active
                        ? 'bg-amber-400 text-black border-amber-300'
                        : 'bg-zinc-900 border-white/10 text-zinc-300 hover:border-white/25'
                    }`}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>

            {/* Horizontal Live Hubs Strip */}
            <div className="flex items-center gap-2.5 overflow-x-auto pb-1 no-scrollbar">
              <button
                type="button"
                onClick={() => setSelectedCategory(null)}
                className={`px-3.5 py-2 rounded-2xl text-xs font-bold whitespace-nowrap border shrink-0 cursor-pointer transition ${
                  !selectedCategory
                    ? 'bg-white text-black border-white'
                    : 'bg-zinc-900/90 text-zinc-300 border-white/10 hover:border-white/25'
                }`}
              >
                All Hubs
              </button>
              {CATEGORIES.map((cat) => {
                const active = selectedCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategory(active ? null : cat.id)}
                    className={`relative h-10 px-4 rounded-2xl overflow-hidden text-xs font-black whitespace-nowrap border shrink-0 cursor-pointer transition ${
                      active
                        ? 'border-amber-400 ring-2 ring-amber-400/50 text-white'
                        : 'border-white/10 text-white/90 hover:border-white/30'
                    }`}
                  >
                    <img
                      src={cat.imageUrl}
                      alt=""
                      className="absolute inset-0 w-full h-full object-cover opacity-50"
                    />
                    <div className="absolute inset-0 bg-black/45" />
                    <span className="relative z-10">{cat.name}</span>
                  </button>
                );
              })}
            </div>

            {/* Open Live Discovery Grid / Smart Empty-Hub Experience */}
            {isLoading ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5 sm:gap-4">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div
                    key={i}
                    className="relative aspect-[3/4] rounded-3xl overflow-hidden bg-zinc-900/90 border border-white/10 p-3 flex flex-col justify-between"
                  >
                    <div className="flex items-center justify-between">
                      <div className="h-5 w-16 rounded-full bg-white/10 animate-pulse" />
                      <div className="h-5 w-12 rounded-full bg-white/10 animate-pulse" />
                    </div>
                    <div className="space-y-2">
                      <div className="h-4 w-3/4 rounded-lg bg-white/15 animate-pulse" />
                      <div className="h-3 w-1/2 rounded-lg bg-white/10 animate-pulse" />
                    </div>
                  </div>
                ))}
              </div>
            ) : hubIsEmpty && selectedCategory ? (
              <div className="space-y-6">
                {/* Smart Empty-Hub Pioneer Card */}
                <div className="rounded-3xl border border-amber-400/35 bg-gradient-to-br from-amber-500/12 via-zinc-950 to-black p-7 sm:p-8 text-center space-y-3 shadow-[0_14px_45px_rgba(0,0,0,0.6)]">
                  <div className="mx-auto w-12 h-12 rounded-2xl bg-amber-400/15 border border-amber-400/40 flex items-center justify-center text-amber-300">
                    <Sparkles className="w-6 h-6" />
                  </div>
                  <h3 className="text-lg sm:text-xl font-black text-white">
                    No one in {activeHubName} yet — Be the first!
                  </h3>
                  <p className="text-xs sm:text-sm text-zinc-400 max-w-md mx-auto">
                    Tag your profile with <strong className="text-amber-200">{activeHubName}</strong> so like-minded members in your safe space discover you first.
                  </p>
                  <div className="flex items-center justify-center gap-2.5 flex-wrap pt-1">
                    <button
                      type="button"
                      disabled={addingHub}
                      onClick={() => void handleAddHubToMyProfile(activeHubName)}
                      className="min-h-[44px] px-5 rounded-2xl bg-gradient-to-r from-amber-400 to-yellow-500 text-black text-xs font-black uppercase tracking-wider inline-flex items-center gap-1.5 shadow-[0_6px_24px_rgba(245,196,81,0.3)] hover:brightness-105 transition cursor-pointer disabled:opacity-50"
                    >
                      {addingHub ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Plus className="w-4 h-4" />
                      )}
                      {addingHub ? 'Adding...' : `+ Add ${activeHubName} to My Profile`}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedCategory(null)}
                      className="min-h-[44px] px-4 rounded-2xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold text-white cursor-pointer"
                    >
                      Back to All Hubs
                    </button>
                  </div>
                </div>

                {/* Suggested Active Members Underneath */}
                {suggestedProfiles.length > 0 && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="text-sm font-black uppercase tracking-wider text-amber-200">
                        Suggested Active Members
                      </h4>
                      <span className="text-[11px] text-zinc-400">
                        {suggestedProfiles.length} active in your safe space
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5 sm:gap-4">
                      {suggestedProfiles.map((p) => renderDiscoveryCard(p))}
                    </div>
                  </div>
                )}
              </div>
            ) : profiles.length === 0 ? (
              <div className="rounded-3xl border border-white/10 bg-zinc-950 p-10 text-center space-y-3">
                <p className="text-base font-bold text-white">No profiles match this filter right now</p>
                <p className="text-xs text-zinc-400">
                  Switch back to &ldquo;All&rdquo; to browse everyone inside your safe space.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setQuickFilter('all');
                    setSelectedCategory(null);
                    setSelectedCountry(null);
                  }}
                  className="px-5 py-2.5 rounded-xl bg-amber-400 text-black text-xs font-black cursor-pointer"
                >
                  Show All Members
                </button>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5 sm:gap-4">
                  {profiles.map((p) => renderDiscoveryCard(p))}
                </div>

                {hasMore && (
                  <div className="flex justify-center pt-4">
                    <button
                      type="button"
                      disabled={isLoadingMore}
                      onClick={() => void fetchExplore({ offset: profiles.length, append: true })}
                      className="min-h-[48px] px-8 rounded-2xl bg-white/10 hover:bg-white/15 border border-white/15 text-sm font-bold text-white flex items-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      {isLoadingMore && <Loader2 className="w-4 h-4 animate-spin" />}
                      {isLoadingMore ? 'Loading More...' : 'Load More Profiles'}
                    </button>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>

      {/* Feature 3: Weekly Leaderboards Drawer */}
      <LeaderboardsDrawer
        isOpen={showLeaderboards}
        onClose={() => setShowLeaderboards(false)}
      />

      {/* Quick Profile Preview Sheet */}
      {previewProfile && (
        <ProfileView
          activeProfile={previewProfile}
          onSkip={() => advancePreview(previewProfile.id)}
          onLike={handleLike}
          onWave={handleWave}
          isWaved={wavedIds.has(previewProfile.id) || Boolean(previewProfile.waved_today)}
          isWaving={wavingId === previewProfile.id}
          onBlocked={handleBlocked}
          onClose={() => setPreviewProfile(null)}
          isConnected={
            acceptedUserIds.has(previewProfile.id) ||
            previewProfile.connection_status === 'connected'
          }
          isRequestSent={
            sentRequestIds.has(previewProfile.id) ||
            previewProfile.connection_status === 'pending'
          }
        />
      )}
    </div>
  );
}

function ProfileView({
  activeProfile,
  onSkip,
  onLike,
  onWave,
  isWaved,
  isWaving,
  onBlocked,
  onClose,
  isConnected,
  isRequestSent,
}: {
  activeProfile: any;
  onSkip: () => void;
  onLike: (p: any, isSpark?: boolean) => void;
  onWave: (p: any, e?: React.MouseEvent) => void;
  isWaved?: boolean;
  isWaving?: boolean;
  onBlocked: (id: string) => void;
  onClose: () => void;
  isConnected?: boolean;
  isRequestSent?: boolean;
}) {
  const [currentPhotoIndex, setCurrentPhotoIndex] = useState(0);
  const [brokenUrls, setBrokenUrls] = useState<Set<string>>(new Set());
  const [showSparkExplosion, setShowSparkExplosion] = useState(false);
  const [showGiftModal, setShowGiftModal] = useState(false);
  const [zoomImageUrl, setZoomImageUrl] = useState<string | null>(null);
  const { spendCoinsOrPromptStore } = usePaywallGate();

  useModalBackHandler(true, onClose, 'horpalExploreProfile');

  useEffect(() => {
    setCurrentPhotoIndex(0);
    setBrokenUrls(new Set());
  }, [activeProfile?.id]);

  const handleSpark = async () => {
    const targetName = activeProfile?.username || activeProfile?.full_name || 'Member';
    await spendCoinsOrPromptStore({
      requiredCoins: 1,
      actionName: `Spark @${targetName}`,
      actionCode: 'EXPLORE_SPARK',
      bypassTiers: [],
      onSuccess: () => {
        setShowSparkExplosion(true);
        if (typeof navigator !== 'undefined' && navigator.vibrate) {
          navigator.vibrate([60, 40, 120]);
        }
        onLike(activeProfile, true);
        setTimeout(() => setShowSparkExplosion(false), 1200);
      },
    });
  };

  const profilePhotos = extractProfilePhotos(activeProfile).filter((u) => !brokenUrls.has(u));
  const hasPhotos = profilePhotos.length > 0;
  const safePhotoIndex = Math.min(currentPhotoIndex, Math.max(0, profilePhotos.length - 1));
  const displayImage = hasPhotos ? profilePhotos[safePhotoIndex] : null;

  const handlePhotoTap = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!hasPhotos || profilePhotos.length <= 1) return;
    if (e.clientX < window.innerWidth * 0.35) {
      setCurrentPhotoIndex((prev) => Math.max(0, prev - 1));
    } else {
      setCurrentPhotoIndex((prev) => Math.min(profilePhotos.length - 1, prev + 1));
    }
  };

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const { scrollY } = useScroll({ container: scrollContainerRef });
  const bgScale = useTransform(scrollY, [0, 500], [1, 0.92]);
  const bgOpacity = useTransform(scrollY, [0, 500], [1, 0.35]);

  const realVerified = isRealVerified(activeProfile);
  const realVip = isRealVip(activeProfile);
  const realPremium = isRealPremium(activeProfile);
  const displayName = activeProfile.full_name || activeProfile.username || 'Member';

  const countryDisplay = activeProfile.country_name
    ? `${activeProfile.country_flag ? `${activeProfile.country_flag} ` : ''}${activeProfile.country_name}`
    : null;

  const profileContent = (
    <div
      ref={scrollContainerRef}
      onClick={onClose}
      className="fixed inset-0 z-[99999] bg-black/90 overflow-y-auto overflow-x-hidden sm:py-6 sm:px-4"
    >
      <ProfileExitControls onClose={onClose} positioning="sticky" zIndexClass="z-[100050]" />
      <div className="fixed top-4 right-16 z-[100060]">
        <SafetyMenu
          targetId={activeProfile.id}
          targetName={activeProfile.username || activeProfile.full_name}
          onBlocked={onBlocked}
        />
      </div>

      <motion.div
        key={activeProfile.id}
        initial={{ opacity: 0.7, scale: 0.985 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.15, ease: 'easeOut' }}
        onClick={(e) => e.stopPropagation()}
        className="relative max-w-xl mx-auto min-h-[140vh] w-full flex flex-col bg-[#0a0a0c] sm:rounded-3xl sm:border sm:border-white/10 sm:overflow-hidden shadow-2xl transform-gpu"
      >
          {/* Hero Photo / Luxury Monogram */}
          <motion.div
            style={{ scale: bgScale, opacity: bgOpacity }}
            className="relative h-[85dvh] sm:h-[78dvh] w-full shrink-0 origin-top"
          >
            <div className="absolute inset-0 z-0 cursor-pointer" onClick={handlePhotoTap}>
              {displayImage ? (
                <img
                  src={displayImage}
                  alt={activeProfile.username}
                  decoding="async"
                  onError={() =>
                    setBrokenUrls((prev) => new Set(prev).add(displayImage))
                  }
                  className="w-full h-full object-cover"
                />
              ) : (
                <div
                  className={`w-full h-full bg-gradient-to-br ${getMonogramGradient(
                    String(activeProfile.id || displayName)
                  )} flex items-center justify-center`}
                >
                  <div className="w-32 h-32 rounded-full border-2 border-amber-300/50 bg-black/75 flex items-center justify-center">
                    <span className="text-4xl font-black text-amber-100">
                      {getInitials(displayName)}
                    </span>
                  </div>
                </div>
              )}
              <div className="absolute top-0 inset-x-0 h-28 bg-gradient-to-b from-black/75 to-transparent pointer-events-none" />
              <div className="absolute bottom-0 inset-x-0 h-[44%] bg-gradient-to-t from-black/90 via-black/30 to-transparent pointer-events-none" />
            </div>

            {profilePhotos.length > 1 && (
              <div className="absolute top-3 left-3 right-3 flex gap-1.5 z-50 pointer-events-none">
                {profilePhotos.map((_: any, idx: number) => (
                  <div key={idx} className="h-1 flex-1 bg-white/30 rounded-full overflow-hidden">
                    <div
                      className={`h-full bg-white rounded-full transition-all duration-200 ${
                        idx <= safePhotoIndex ? 'w-full' : 'w-0'
                      }`}
                    />
                  </div>
                ))}
              </div>
            )}

            <div className="absolute bottom-[100px] left-0 right-0 px-6 z-10 text-white pb-4">
              <div className="flex items-center gap-2.5 mb-1.5 flex-wrap">
                {activeProfile.spotlight_active && (
                  <span className="pointer-events-none inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-400 text-black text-[10px] font-black uppercase">
                    ⚡ Spotlight
                  </span>
                )}
                {activeProfile.is_online && (
                  <span className="pointer-events-none inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/25 border border-emerald-400/55 text-emerald-200 text-[10px] font-black uppercase shadow-[0_0_12px_rgba(16,185,129,0.4)]">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    Active Now
                  </span>
                )}
                {activeProfile.compatibility_score && (
                  <span className="pointer-events-none px-2.5 py-0.5 rounded-full bg-amber-400/20 border border-amber-400/50 text-amber-200 text-[10px] font-black uppercase">
                    {activeProfile.compatibility_score}% Match
                  </span>
                )}
                {displayImage && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setZoomImageUrl(displayImage);
                    }}
                    className="pointer-events-auto ml-auto px-2.5 py-0.5 rounded-full bg-black/65 hover:bg-black/85 border border-white/25 text-white/90 text-[10px] font-black uppercase tracking-wider backdrop-blur-md transition cursor-pointer"
                  >
                    HD Zoom
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2.5 mb-2 flex-wrap pointer-events-none">
                <h2 className="text-3xl sm:text-4xl font-black tracking-tight text-white">
                  {displayName}
                  {activeProfile.age ? <span className="font-light">, {activeProfile.age}</span> : null}
                </h2>
                {activeProfile.is_face_verified && (
                  <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/25 border border-emerald-400/60 text-emerald-200 text-[10px] font-black uppercase">
                    ✓ Verified
                  </span>
                )}
                {!activeProfile.is_face_verified && realVerified && <VerifiedBadge />}
                {realVip && (
                  <span className="px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-400 to-yellow-500 text-black text-[10px] font-black uppercase">
                    VIP
                  </span>
                )}
                {!realVip && realPremium && (
                  <span className="px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-400 to-yellow-500 text-black text-[10px] font-black uppercase">
                    PREMIUM
                  </span>
                )}
              </div>

              <div className="text-xs text-zinc-300 font-medium mb-1 pointer-events-none">
                @{activeProfile.username}
              </div>

              {(countryDisplay || activeProfile.intent) && (
                <div className="flex items-center gap-2 text-white/90 text-sm font-medium pointer-events-none">
                  <MapPin size={15} className="text-emerald-400 shrink-0" />
                  <span>{[countryDisplay, activeProfile.intent].filter(Boolean).join(' • ')}</span>
                </div>
              )}

              {/* Vibe Match Score & Shared Highlights */}
              {typeof activeProfile.vibe_match_pct === 'number' && activeProfile.vibe_match_pct > 0 && (
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5 pointer-events-none">
                  <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/45 text-amber-200 text-[11px] font-black tracking-wide">
                    ⚡ {activeProfile.vibe_match_pct}% Vibe Match
                  </span>
                  {Array.isArray(activeProfile.vibe_match_reasons) &&
                    activeProfile.vibe_match_reasons.slice(0, 3).map((reason: string, idx: number) => (
                      <span
                        key={idx}
                        className="px-2 py-0.5 rounded-full bg-white/10 border border-white/15 text-zinc-200 text-[10px] font-bold"
                      >
                        {reason}
                      </span>
                    ))}
                </div>
              )}

              {/* Feature 4: Voice Bio Pill directly on Profile Preview */}
              {activeProfile.voice_bio_url && (
                <div className="mt-3 pointer-events-auto">
                  <VoiceBioPill
                    url={activeProfile.voice_bio_url}
                    profileId={activeProfile.id}
                    initialTranscript={activeProfile.voice_bio_transcript || null}
                  />
                </div>
              )}
            </div>
          </motion.div>

          {/* Scrollable Profile Details */}
          <div className="bg-[#10131C]/95 border-t border-white/10 rounded-t-[40px] px-6 sm:px-8 pt-8 pb-36 w-full mt-[-90px] relative z-40">
            <div className="w-full flex justify-center mb-6 opacity-50">
              <ChevronDown size={24} />
            </div>

            <div className="flex flex-col gap-6">
              {activeProfile.bio && (
                <p className="text-base sm:text-lg font-medium text-zinc-200 leading-relaxed">
                  {activeProfile.bio}
                </p>
              )}

              {[1, 2, 3].map((n) => {
                const q = activeProfile[`prompt_${n}_q`];
                const a = activeProfile[`prompt_${n}_a`];
                if (!a) return null;
                return (
                  <div key={n} className="rounded-2xl bg-white/5 border border-white/10 p-4 space-y-1.5">
                    <span className="text-[11px] font-black uppercase tracking-widest text-amber-300">
                      {q}
                    </span>
                    <p className="text-lg font-bold text-white leading-snug">{a}</p>
                  </div>
                );
              })}

              <LiveSpatialRadarCard profile={activeProfile} />

              <div>
                <h3 className="text-xs text-zinc-400 font-bold uppercase tracking-wider mb-3">
                  Essentials
                </h3>
                <div className="grid grid-cols-2 gap-3">
                  <div className="flex items-center gap-2.5 bg-white/5 p-3 rounded-2xl border border-white/5">
                    <Briefcase size={18} className="text-cyan-400 shrink-0" />
                    <span className="text-sm font-medium text-white truncate">
                      {activeProfile.job_title || 'Member'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5 bg-white/5 p-3 rounded-2xl border border-white/5">
                    <GraduationCap size={18} className="text-purple-400 shrink-0" />
                    <span className="text-sm font-medium text-white truncate">
                      {activeProfile.education || 'Verified'}
                    </span>
                  </div>
                  {activeProfile.height && (
                    <div className="flex items-center gap-2.5 bg-white/5 p-3 rounded-2xl border border-white/5">
                      <Ruler size={18} className="text-pink-400 shrink-0" />
                      <span className="text-sm font-medium text-white">{activeProfile.height} cm</span>
                    </div>
                  )}
                  {activeProfile.zodiac_sign && (
                    <div className="flex items-center gap-2.5 bg-white/5 p-3 rounded-2xl border border-white/5">
                      <Sparkles size={18} className="text-yellow-400 shrink-0" />
                      <span className="text-sm font-medium text-white">{activeProfile.zodiac_sign}</span>
                    </div>
                  )}
                </div>
              </div>

              {(activeProfile.interests || []).length > 0 && (
                <div>
                  <h3 className="text-xs text-zinc-400 font-bold uppercase tracking-wider mb-3">
                    Interests
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    {activeProfile.interests.map((interest: string, idx: number) => (
                      <span
                        key={idx}
                        className="bg-white/10 border border-white/10 text-white text-sm font-semibold rounded-full px-4 py-1.5"
                      >
                        {interest}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Floating Action Bar */}
          <div className="fixed bottom-6 left-0 right-0 flex justify-center gap-2.5 sm:gap-3.5 px-4 z-[100000] pointer-events-none items-center">
            <button
              type="button"
              onClick={onSkip}
              className="pointer-events-auto w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-zinc-950/95 border border-white/20 flex items-center justify-center text-zinc-200 hover:text-white touch-manipulation select-none active:scale-90 transition-transform cursor-pointer"
              title="Close / Next"
            >
              <X size={22} />
            </button>

            <button
              type="button"
              onClick={(e) => onWave(activeProfile, e)}
              disabled={isWaving}
              className={`pointer-events-auto w-12 h-12 rounded-full border flex items-center justify-center text-lg touch-manipulation select-none active:scale-90 transition-transform cursor-pointer ${
                isWaved
                  ? 'bg-emerald-950/90 border-emerald-400/60 text-emerald-200'
                  : 'bg-zinc-950/95 border-amber-400/45 text-amber-200 hover:bg-amber-950/80'
              }`}
              title={isWaved ? 'Waved today' : 'Send Quick Wave'}
            >
              👋
            </button>

            <button
              type="button"
              onClick={() => setShowGiftModal(true)}
              className="pointer-events-auto w-12 h-12 rounded-full bg-zinc-950/95 border border-fuchsia-400/45 flex items-center justify-center text-fuchsia-300 touch-manipulation select-none active:scale-90 transition-transform cursor-pointer"
              title="Send Gift"
            >
              <Gift size={20} />
            </button>

            <button
              type="button"
              onClick={handleSpark}
              disabled={isRequestSent}
              className="pointer-events-auto w-12 h-12 bg-gradient-to-b from-amber-400 to-orange-500 rounded-full flex items-center justify-center text-white shadow-md border border-amber-300 touch-manipulation select-none active:scale-90 transition-transform disabled:opacity-50 cursor-pointer"
              title="Spark (1 Coin)"
            >
              <Zap size={22} fill="currentColor" />
            </button>

            {isConnected ? (
              <button
                type="button"
                onClick={() => onLike(activeProfile)}
                className="pointer-events-auto h-13 sm:h-14 px-5 sm:px-6 rounded-full bg-gradient-to-r from-emerald-500 to-teal-500 flex items-center gap-2 text-black font-black text-xs sm:text-sm uppercase tracking-wider touch-manipulation select-none active:scale-90 transition-transform cursor-pointer"
              >
                <MessageCircle size={18} />
                <span>Open Chat</span>
              </button>
            ) : isRequestSent ? (
              <button
                type="button"
                disabled
                className="pointer-events-auto h-13 sm:h-14 px-5 sm:px-6 rounded-full bg-rose-950/90 border border-rose-400/60 flex items-center gap-2 text-rose-200 font-black text-xs uppercase tracking-wider"
              >
                <Check size={18} />
                <span>Request Sent</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onLike(activeProfile)}
                className="pointer-events-auto h-13 sm:h-14 px-5 sm:px-6 rounded-full bg-gradient-to-br from-rose-500 to-red-600 flex items-center gap-2 text-white font-black text-xs sm:text-sm uppercase tracking-wider shadow-md touch-manipulation select-none active:scale-90 transition-transform cursor-pointer"
                title="Connect"
              >
                <Heart size={18} fill="currentColor" />
                <span>Connect</span>
              </button>
            )}
          </div>
      </motion.div>

      {showSparkExplosion && (
        <div className="fixed inset-0 z-[100001] pointer-events-none flex items-center justify-center">
          <motion.div
            initial={{ scale: 0, opacity: 0.9 }}
            animate={{ scale: 4, opacity: 0 }}
            transition={{ duration: 0.5 }}
            className="w-24 h-24 rounded-full bg-amber-400/40"
          />
        </div>
      )}

      <GiftModal
        isOpen={showGiftModal}
        onClose={() => setShowGiftModal(false)}
        recipientId={activeProfile.id}
        onGiftSent={() => {
          toast.success(`Gift sent to @${activeProfile.username}!`);
        }}
        onOpenStore={() => setShowGiftModal(false)}
      />

      {zoomImageUrl && (
        <div
          onClick={() => setZoomImageUrl(null)}
          className="fixed inset-0 z-[100005] bg-black/95 flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setZoomImageUrl(null)}
            aria-label="Close HD photo"
            className="absolute top-5 right-5 w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 text-white border border-white/25 flex items-center justify-center cursor-pointer"
          >
            <X size={20} />
          </button>
          <img
            src={zoomImageUrl}
            alt={activeProfile.username || 'Profile photo'}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] max-w-[94vw] rounded-3xl object-contain shadow-[0_24px_80px_rgba(0,0,0,0.9)] ring-1 ring-white/15"
          />
        </div>
      )}
    </div>
  );

  return typeof window !== 'undefined'
    ? (ReactDOM.createPortal(profileContent, document.body) as React.ReactElement)
    : null;
}
