'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import ReactDOM from 'react-dom';
import { motion, AnimatePresence, useScroll, useTransform } from 'framer-motion';
import VerifiedBadge from '../ui/VerifiedBadge';
import {
  X,
  Heart,
  Image as ImageIcon,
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
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { authFetch } from '../../utils/authFetch';
import { usePaywallGate } from '../../hooks/usePaywallGate';
import { LiveSpatialRadarCard } from '../location/LiveSpatialRadarCard';
import ProfileExitControls from '../profile/ProfileExitControls';
import SafetyMenu from '../safety/SafetyMenu';
import GiftModal from '../chat/GiftModal';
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
  { id: 'creatives', name: 'Creatives', imageUrl: 'https://images.unsplash.com/photo-1542038784456-1ea8e935640e?q=80&w=800&auto=format&fit=crop' },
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

interface ExploreFeedProps {
  onStartChat: (user: any) => void;
  currentUserProfile: any;
}

export default function ExploreFeed({ onStartChat, currentUserProfile }: ExploreFeedProps) {
  const { user } = useAuth();

  const [quickFilter, setQuickFilter] = useState<QuickFilter>('all');
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [profiles, setProfiles] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [onlineCount, setOnlineCount] = useState(0);
  const [categoryFallback, setCategoryFallback] = useState(false);

  // Search state
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);

  // Connections & preview sheet
  const [sentRequestIds, setSentRequestIds] = useState<Set<string>>(new Set());
  const [acceptedUserIds, setAcceptedUserIds] = useState<Set<string>>(new Set());
  const [isSendingLove, setIsSendingLove] = useState(false);
  const [previewProfile, setPreviewProfile] = useState<any | null>(null);
  const [brokenAvatarIds, setBrokenAvatarIds] = useState<Set<string>>(new Set());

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
    async (opts?: { offset?: number; append?: boolean }) => {
      const offset = opts?.offset ?? 0;
      const append = Boolean(opts?.append);
      if (append) setIsLoadingMore(true);
      else setIsLoading(true);

      try {
        const qs = new URLSearchParams({
          filter: quickFilter,
          limit: String(PAGE_LIMIT),
          offset: String(offset),
        });
        if (selectedCategory) qs.set('category', selectedCategory);

        const res = await authFetch(`/api/pillar1/explore?${qs.toString()}`);
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.success) {
          if (!append) setProfiles([]);
          toast.error(data?.error || 'Could not load Explore right now.');
          return;
        }

        const list = Array.isArray(data.profiles) ? data.profiles : [];
        setProfiles((prev) => {
          if (!append) return list;
          const seen = new Set(prev.map((p) => p.id));
          return [...prev, ...list.filter((p: any) => !seen.has(p.id))];
        });
        setOnlineCount(Number(data.meta?.online_count || 0));
        setHasMore(Boolean(data.meta?.has_more));
        setCategoryFallback(Boolean(data.meta?.category_fallback));
      } catch (e) {
        console.error('[ExploreFeed] fetch error:', e);
        if (!append) setProfiles([]);
      } finally {
        setIsLoading(false);
        setIsLoadingMore(false);
      }
    },
    [quickFilter, selectedCategory]
  );

  useEffect(() => {
    void fetchExplore({ offset: 0, append: false });
  }, [fetchExplore]);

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
    };
  };

  const handleLike = async (profile: any, isSpark: boolean = false) => {
    if (!user || !profile?.id || isSendingLove) return;
    const targetUsername = profile.username || profile.full_name || profile.name || 'Member';

    if (acceptedUserIds.has(profile.id)) {
      setPreviewProfile(null);
      onStartChat(buildCleanChatTarget(profile));
      return;
    }

    if (sentRequestIds.has(profile.id) && !isSpark) {
      toast(`Request already sent to @${targetUsername}`, { icon: '💌' });
      return;
    }

    setIsSendingLove(true);
    try {
      const myUsername =
        currentUserProfile?.name ||
        currentUserProfile?.username ||
        user.user_metadata?.username ||
        user.email?.split('@')[0] ||
        'Member';

      const result = await sendLoveRequest({
        currentUserId: user.id,
        currentUsername: myUsername,
        currentUserAvatar: currentUserProfile?.avatarUrl,
        targetUserId: profile.id,
        targetUsername,
        isSpark,
      });

      if (result.status === 'already_connected' || result.status === 'mutual_match') {
        setAcceptedUserIds((prev) => new Set(prev).add(profile.id));
        if (result.status === 'mutual_match') toast.success("It's a Match! 🎉");
        setPreviewProfile(null);
        onStartChat(buildCleanChatTarget(profile));
        return;
      }

      setSentRequestIds((prev) => new Set(prev).add(profile.id));
      toast.success(
        isSpark
          ? `⚡ Priority Spark sent to @${targetUsername}!`
          : `Connect request sent to @${targetUsername}!`
      );
    } catch (err: any) {
      toast.error(err?.message || 'Could not send request right now.');
    } finally {
      setIsSendingLove(false);
    }
  };

  const handleBlocked = (blockedId: string) => {
    setProfiles((prev) => prev.filter((p) => p.id !== blockedId));
    setSearchResults((prev) => prev.filter((p) => p.id !== blockedId));
    setPreviewProfile((prev: any) => (prev?.id === blockedId ? null : prev));
  };

  const isSearchActive = searchInput.trim().length > 0;

  return (
    <div className="flex-1 overflow-y-auto w-full max-w-full bg-black text-white pb-28">
      <div className="max-w-5xl mx-auto px-4 pt-5 space-y-5">
        {/* Header + Live Tier-Scoped Online Indicator */}
        <div className="flex items-center justify-between gap-3">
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
                            <div className="w-full h-full flex items-center justify-center text-sm font-black text-zinc-400">
                              {String(p.full_name || p.username || 'M').slice(0, 2).toUpperCase()}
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
                          onClick={() => setPreviewProfile(p)}
                          className="hidden sm:inline-flex px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold text-white cursor-pointer"
                        >
                          View
                        </button>
                        <button
                          type="button"
                          disabled={isSendingLove || (isSent && !isConnected)}
                          onClick={() => void handleLike(p)}
                          className={`px-3.5 py-2 rounded-xl text-xs font-black cursor-pointer disabled:opacity-60 ${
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

            {categoryFallback && selectedCategory && (
              <div className="text-xs text-amber-300/90 bg-amber-500/10 border border-amber-400/25 rounded-xl px-3.5 py-2">
                Showing all active members in your safe space alongside this hub.
              </div>
            )}

            {/* Open Live Discovery Grid */}
            {isLoading ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5 sm:gap-4">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div key={i} className="aspect-[3/4] rounded-3xl bg-zinc-900 animate-pulse" />
                ))}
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
                  }}
                  className="px-5 py-2.5 rounded-xl bg-amber-400 text-black text-xs font-black cursor-pointer"
                >
                  Show All Members
                </button>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5 sm:gap-4">
                  {profiles.map((p) => {
                    const photo = !brokenAvatarIds.has(p.id)
                      ? p.avatar_url || p.profile_photos?.[0]
                      : null;
                    const isVip = isRealVip(p);
                    const isPrem = !isVip && isRealPremium(p);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setPreviewProfile(p)}
                        className="group relative aspect-[3/4] rounded-3xl overflow-hidden bg-zinc-900 border border-white/10 hover:border-amber-400/60 text-left transition shadow-lg cursor-pointer"
                      >
                        {photo ? (
                          <img
                            src={photo}
                            alt={p.username}
                            loading="lazy"
                            onError={() =>
                              setBrokenAvatarIds((prev) => new Set(prev).add(p.id))
                            }
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                          />
                        ) : (
                          <div className="w-full h-full bg-gradient-to-br from-zinc-800 to-zinc-950 flex items-center justify-center">
                            <ImageIcon className="w-10 h-10 text-white/20" />
                          </div>
                        )}
                        <div className="absolute inset-0 bg-gradient-to-t from-black via-black/25 to-transparent" />

                        {/* Top Badges */}
                        <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-1">
                          {p.is_online ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/65 backdrop-blur border border-emerald-400/40 text-[10px] font-bold text-emerald-300">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                              Online
                            </span>
                          ) : (
                            <span />
                          )}
                          {p.compatibility_score && (
                            <span className="px-2 py-0.5 rounded-full bg-black/65 backdrop-blur border border-amber-400/40 text-[10px] font-black text-amber-300">
                              {p.compatibility_score}%
                            </span>
                          )}
                        </div>

                        {/* Bottom Card Info */}
                        <div className="absolute bottom-0 inset-x-0 p-3.5 space-y-1">
                          <div className="flex items-center gap-1 flex-wrap">
                            <span className="text-sm sm:text-base font-black text-white leading-tight truncate">
                              {p.full_name || p.username}
                              {p.age ? `, ${p.age}` : ''}
                            </span>
                            {p.is_face_verified && (
                              <BadgeCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                            )}
                          </div>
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
                      </button>
                    );
                  })}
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

      {/* Quick Profile Preview Sheet */}
      {previewProfile && (
        <ProfileView
          activeProfile={previewProfile}
          onSkip={() => {
            const idx = profiles.findIndex((p) => p.id === previewProfile.id);
            if (idx >= 0 && idx < profiles.length - 1) {
              setPreviewProfile(profiles[idx + 1]);
            } else {
              setPreviewProfile(null);
            }
          }}
          onLike={handleLike}
          onBlocked={handleBlocked}
          onClose={() => setPreviewProfile(null)}
          isConnected={acceptedUserIds.has(previewProfile.id)}
          isRequestSent={sentRequestIds.has(previewProfile.id)}
          isSendingLove={isSendingLove}
        />
      )}
    </div>
  );
}

function ProfileView({
  activeProfile,
  onSkip,
  onLike,
  onBlocked,
  onClose,
  isConnected,
  isRequestSent,
  isSendingLove,
}: {
  activeProfile: any;
  onSkip: () => void;
  onLike: (p: any, isSpark?: boolean) => void;
  onBlocked: (id: string) => void;
  onClose: () => void;
  isConnected?: boolean;
  isRequestSent?: boolean;
  isSendingLove?: boolean;
}) {
  const [currentPhotoIndex, setCurrentPhotoIndex] = useState(0);
  const [brokenUrls, setBrokenUrls] = useState<Set<string>>(new Set());
  const [showSparkExplosion, setShowSparkExplosion] = useState(false);
  const [showGiftModal, setShowGiftModal] = useState(false);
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

  const countryDisplay = activeProfile.country_name
    ? `${activeProfile.country_flag ? `${activeProfile.country_flag} ` : ''}${activeProfile.country_name}`
    : null;

  const profileContent = (
    <div
      ref={scrollContainerRef}
      onClick={onClose}
      className="fixed inset-0 z-[99999] bg-black/85 backdrop-blur-md overflow-y-auto overflow-x-hidden sm:py-6 sm:px-4"
    >
      <ProfileExitControls onClose={onClose} positioning="sticky" zIndexClass="z-[100050]" />
      <div className="fixed top-4 right-16 z-[100060]">
        <SafetyMenu
          targetId={activeProfile.id}
          targetName={activeProfile.username || activeProfile.full_name}
          onBlocked={onBlocked}
        />
      </div>

      <AnimatePresence mode="wait">
        <motion.div
          key={activeProfile.id}
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 1.03 }}
          transition={{ type: 'spring', damping: 25, stiffness: 220 }}
          onClick={(e) => e.stopPropagation()}
          className="relative max-w-xl mx-auto min-h-[140vh] w-full flex flex-col bg-[#0a0a0c] sm:rounded-3xl sm:border sm:border-white/10 sm:overflow-hidden shadow-2xl"
        >
          {/* Hero Photo */}
          <motion.div
            style={{ scale: bgScale, opacity: bgOpacity }}
            className="relative h-[85dvh] sm:h-[78dvh] w-full shrink-0 origin-top"
          >
            <div className="absolute inset-0 z-0 cursor-pointer" onClick={handlePhotoTap}>
              {displayImage ? (
                <img
                  src={displayImage}
                  alt={activeProfile.username}
                  onError={() =>
                    setBrokenUrls((prev) => new Set(prev).add(displayImage))
                  }
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-zinc-800 to-slate-900 flex items-center justify-center">
                  <ImageIcon size={72} className="text-white/20" />
                </div>
              )}
              <div className="absolute top-0 inset-x-0 h-28 bg-gradient-to-b from-black/65 to-transparent pointer-events-none" />
              <div className="absolute bottom-0 inset-x-0 h-[42%] bg-gradient-to-t from-[#0a0a0c] via-[#0a0a0c]/80 to-transparent pointer-events-none" />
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

            <div className="absolute bottom-[100px] left-0 right-0 px-6 z-10 text-white pointer-events-none pb-4">
              <div className="flex items-center gap-2.5 mb-1.5 flex-wrap">
                {activeProfile.is_online && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/25 border border-emerald-400/50 text-emerald-200 text-[10px] font-black uppercase">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    Online
                  </span>
                )}
                {activeProfile.compatibility_score && (
                  <span className="px-2.5 py-0.5 rounded-full bg-amber-400/20 border border-amber-400/50 text-amber-200 text-[10px] font-black uppercase">
                    {activeProfile.compatibility_score}% Match
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2.5 mb-2 flex-wrap">
                <h2 className="text-3xl sm:text-4xl font-black tracking-tight text-white">
                  {activeProfile.full_name || activeProfile.username}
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

              <div className="text-xs text-zinc-300 font-medium mb-1">@{activeProfile.username}</div>

              {(countryDisplay || activeProfile.intent) && (
                <div className="flex items-center gap-2 text-white/90 text-sm font-medium">
                  <MapPin size={15} className="text-emerald-400 shrink-0" />
                  <span>{[countryDisplay, activeProfile.intent].filter(Boolean).join(' • ')}</span>
                </div>
              )}
            </div>
          </motion.div>

          {/* Scrollable Profile Details */}
          <div className="bg-[#050505]/90 backdrop-blur-2xl border-t border-white/10 rounded-t-[40px] px-6 sm:px-8 pt-8 pb-36 w-full mt-[-90px] relative z-40">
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
          <div className="fixed bottom-6 left-0 right-0 flex justify-center gap-3.5 px-4 z-[100000] pointer-events-none items-center">
            <motion.button
              whileTap={{ scale: 0.88 }}
              onClick={onSkip}
              className="pointer-events-auto w-14 h-14 rounded-full bg-zinc-900/90 backdrop-blur-xl border border-white/15 flex items-center justify-center text-zinc-300 hover:text-white cursor-pointer"
              title="Close / Next"
            >
              <X size={24} />
            </motion.button>

            <motion.button
              whileTap={{ scale: 0.88 }}
              onClick={() => setShowGiftModal(true)}
              className="pointer-events-auto w-12 h-12 rounded-full bg-zinc-900/90 backdrop-blur-xl border border-fuchsia-400/45 flex items-center justify-center text-fuchsia-300 cursor-pointer"
              title="Send Gift"
            >
              <Gift size={20} />
            </motion.button>

            <motion.button
              whileTap={{ scale: 0.88 }}
              onClick={handleSpark}
              disabled={isRequestSent || isSendingLove}
              className="pointer-events-auto w-12 h-12 bg-gradient-to-b from-amber-400 to-orange-500 rounded-full flex items-center justify-center text-white shadow-lg border border-amber-300 disabled:opacity-50 cursor-pointer"
              title="Spark (1 Coin)"
            >
              <Zap size={22} fill="currentColor" />
            </motion.button>

            {isConnected ? (
              <motion.button
                whileTap={{ scale: 0.94 }}
                onClick={() => onLike(activeProfile)}
                className="pointer-events-auto h-14 px-6 rounded-full bg-gradient-to-r from-emerald-500 to-teal-500 flex items-center gap-2 text-black font-black text-sm uppercase tracking-wider cursor-pointer"
              >
                <MessageCircle size={20} />
                <span>Open Chat</span>
              </motion.button>
            ) : isRequestSent ? (
              <button
                disabled
                className="pointer-events-auto h-14 px-6 rounded-full bg-rose-500/25 border border-rose-400/60 flex items-center gap-2 text-rose-200 font-black text-xs uppercase tracking-wider"
              >
                <Check size={18} />
                <span>Request Sent</span>
              </button>
            ) : (
              <motion.button
                whileTap={{ scale: 0.88 }}
                disabled={isSendingLove}
                onClick={() => onLike(activeProfile)}
                className="pointer-events-auto h-14 px-6 rounded-full bg-gradient-to-br from-rose-500 to-red-600 flex items-center gap-2 text-white font-black text-sm uppercase tracking-wider shadow-lg disabled:opacity-60 cursor-pointer"
                title="Connect"
              >
                <Heart size={20} fill="currentColor" />
                <span>Connect</span>
              </motion.button>
            )}
          </div>
        </motion.div>

        {showSparkExplosion && (
          <div className="fixed inset-0 z-[100001] pointer-events-none flex items-center justify-center">
            <motion.div
              initial={{ scale: 0, opacity: 0.9 }}
              animate={{ scale: 4, opacity: 0 }}
              transition={{ duration: 0.7 }}
              className="w-24 h-24 rounded-full bg-amber-400/40"
            />
          </div>
        )}
      </AnimatePresence>

      <GiftModal
        isOpen={showGiftModal}
        onClose={() => setShowGiftModal(false)}
        recipientId={activeProfile.id}
        onGiftSent={() => {
          toast.success(`Gift sent to @${activeProfile.username}!`);
        }}
        onOpenStore={() => setShowGiftModal(false)}
      />
    </div>
  );

  return typeof window !== 'undefined'
    ? (ReactDOM.createPortal(profileContent, document.body) as React.ReactElement)
    : null;
}
