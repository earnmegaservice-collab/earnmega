'use client';

import React, { useState, useEffect } from 'react';
import ReactDOM from 'react-dom';
import { motion, AnimatePresence, useScroll, useTransform } from 'framer-motion';
import VerifiedBadge from '../ui/VerifiedBadge';
import { 
  X, Heart, Image as ImageIcon, ArrowUpRight, 
  ChevronDown, MapPin, Briefcase, GraduationCap, 
  Sparkles, Ruler, Zap, Check, MessageCircle, Globe, SlidersHorizontal, Loader2
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { authFetch } from '../../utils/authFetch';
import { usePaywallGate } from '../../hooks/usePaywallGate';
import { LiveSpatialRadarCard } from '../location/LiveSpatialRadarCard';
import ProfileExitControls from '../profile/ProfileExitControls';
import SafetyMenu from '../safety/SafetyMenu';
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

// 4K Ultra-Realistic 2026 Category Backgrounds
const CATEGORIES = [
  { id: 'creatives', name: 'Creatives', imageUrl: 'https://images.unsplash.com/photo-1542038784456-1ea8e935640e?q=80&w=2000&auto=format&fit=crop' },
  { id: 'travel', name: 'Travel', imageUrl: 'https://images.unsplash.com/photo-1476514525535-07fb3b4ae5f1?q=80&w=2000&auto=format&fit=crop' },
  { id: 'nightlife', name: 'Nightlife', imageUrl: 'https://images.unsplash.com/photo-1555096462-c1c5eb4e4d64?q=80&w=2000&auto=format&fit=crop' },
  { id: 'fitness', name: 'Fitness', imageUrl: 'https://images.unsplash.com/photo-1534438327276-14e5300c3a48?q=80&w=2000&auto=format&fit=crop' },
  { id: 'food', name: 'Foodies', imageUrl: 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?q=80&w=2000&auto=format&fit=crop' },
  { id: 'cinema', name: 'Cinema', imageUrl: 'https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?q=80&w=2000&auto=format&fit=crop' },
  { id: 'gaming', name: 'Gaming', imageUrl: 'https://images.unsplash.com/photo-1542751371-adc38448a05e?q=80&w=2000&auto=format&fit=crop' },
  { id: 'fashion', name: 'Fashion', imageUrl: 'https://images.unsplash.com/photo-1483985988355-763728e1935b?q=80&w=2000&auto=format&fit=crop' },
  { id: 'luxury', name: 'Luxury', imageUrl: 'https://images.unsplash.com/photo-1600596542815-ffad4c1539a9?q=80&w=2000&auto=format&fit=crop' },
  { id: 'entrepreneurship', name: 'Entrepreneurship', imageUrl: 'https://images.unsplash.com/photo-1556761175-5973dc0f32e7?q=80&w=2000&auto=format&fit=crop' },
  { id: 'astrology', name: 'Astrology', imageUrl: 'https://images.unsplash.com/photo-1532968961962-8a0cb3a2d4f5?q=80&w=2000&auto=format&fit=crop' },
  { id: 'arts', name: 'Arts', imageUrl: 'https://images.unsplash.com/photo-1518998053401-878c73041ea2?q=80&w=2000&auto=format&fit=crop' },
];

interface ExploreFeedProps {
  onStartChat: (user: any) => void;
  currentUserProfile: any;
}

export default function ExploreFeed({ onStartChat, currentUserProfile }: ExploreFeedProps) {
  const { user } = useAuth();
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [profiles, setProfiles] = useState<any[]>([]);
  const [currentProfileIndex, setCurrentProfileIndex] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [exploreMeta, setExploreMeta] = useState<any>(null);
  const [sentRequestIds, setSentRequestIds] = useState<Set<string>>(new Set());
  const [acceptedUserIds, setAcceptedUserIds] = useState<Set<string>>(new Set());
  const [isSendingLove, setIsSendingLove] = useState(false);
  const [overrideScope, setOverrideScope] = useState<'region' | 'worldwide' | null>(null);
  const [widenAge, setWidenAge] = useState(false);

  useEffect(() => {
    if (!user?.id) return;
    fetchUserConnectionsAndRequests(user.id).then(({ acceptedUserIds: acc, outgoingPendingIds }) => {
      setAcceptedUserIds(new Set(acc));
      setSentRequestIds(new Set(outgoingPendingIds));
    });
  }, [user?.id, selectedCategory]);

  useEffect(() => {
    if (selectedCategory) {
      void loadProfilesForCategory();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCategory, overrideScope, widenAge]);

  const loadProfilesForCategory = async (opts?: { scope?: 'region' | 'worldwide'; widen?: boolean }) => {
    if (!selectedCategory) return;
    setIsLoading(true);
    try {
      const qs = new URLSearchParams({
        category: selectedCategory,
        limit: '25',
      });
      const activeScope = opts?.scope ?? overrideScope;
      const activeWiden = opts?.widen ?? widenAge;
      if (activeScope) qs.set('scope', activeScope);
      if (activeWiden) qs.set('widenAge', '1');

      const res = await authFetch(`/api/pillar1/explore?${qs.toString()}`);
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        toast.error(data?.error || 'Could not load Explore right now.');
        setProfiles([]);
        setExploreMeta(null);
        return;
      }

      setProfiles(Array.isArray(data.profiles) ? data.profiles : []);
      setExploreMeta(data.meta || null);
      setCurrentProfileIndex(0);
    } catch (e) {
      console.error('[ExploreFeed] fetch error:', e);
      setProfiles([]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSkip = () => {
    if (currentProfileIndex < profiles.length - 1) {
      setCurrentProfileIndex((prev) => prev + 1);
    } else {
      setSelectedCategory(null);
      setOverrideScope(null);
      setWidenAge(false);
    }
  };

  const handleBlocked = (blockedId: string) => {
    setProfiles((prev) => {
      const next = prev.filter((p) => p.id !== blockedId);
      setCurrentProfileIndex((idx) => (next.length === 0 ? 0 : Math.min(idx, next.length - 1)));
      return next;
    });
  };

  const buildCleanChatTarget = (profile: any) => {
    const displayName = profile.username || profile.full_name || profile.name || 'User';
    return {
      id: profile.id,
      name: displayName,
      username: profile.username || displayName,
      avatarInitials: displayName.slice(0, 2).toUpperCase(),
      avatarUrl: profile.avatar_url,
      bio: profile.bio || '',
      joinDate: profile.created_at ? new Date(profile.created_at).toLocaleDateString() : 'Recent',
      tier: getRealSubscriptionTier(profile),
      is_premium: isRealPremium(profile),
      is_vip: isRealVip(profile),
      subscription_tier: profile.subscription_tier || 'free',
      isVerified: isRealVerified(profile),
      is_verified: isRealVerified(profile),
      is_face_verified: profile.is_face_verified === true,
      isOnline: true,
      coinsGifted: profile.coins_gifted || 0,
      isSelf: false,
    };
  };

  const handleLike = async (profile: any, isSpark: boolean = false) => {
    if (!user || !profile?.id || isSendingLove) return;

    const targetUsername = profile.username || profile.full_name || profile.name || 'User';

    if (acceptedUserIds.has(profile.id)) {
      onStartChat(buildCleanChatTarget(profile));
      return;
    }

    if (sentRequestIds.has(profile.id) && !isSpark) {
      toast(`Love request already sent to @${targetUsername}! ❤️`, { icon: '💌' });
      return;
    }

    setIsSendingLove(true);
    try {
      const myUsername =
        currentUserProfile?.name ||
        currentUserProfile?.username ||
        user.user_metadata?.username ||
        user.email?.split('@')[0] ||
        'User';

      const result = await sendLoveRequest({
        currentUserId: user.id,
        currentUsername: myUsername,
        currentUserAvatar: currentUserProfile?.avatarUrl,
        targetUserId: profile.id,
        targetUsername,
        isSpark,
      });

      if (result.status === 'already_connected') {
        setAcceptedUserIds((prev) => new Set(prev).add(profile.id));
        onStartChat(buildCleanChatTarget(profile));
        return;
      }

      if (result.status === 'mutual_match') {
        setAcceptedUserIds((prev) => new Set(prev).add(profile.id));
        toast.success("It's a Match! 🎉");
        onStartChat(buildCleanChatTarget(profile));
        return;
      }

      setSentRequestIds((prev) => new Set(prev).add(profile.id));
      if (isSpark) {
        toast.success(`⚡ Priority Spark Request sent to @${targetUsername}!`);
      } else {
        toast.success(`Love request sent to @${targetUsername}! ❤️`);
      }
    } catch (err: any) {
      console.error('Error sending love request:', err);
      toast.error(err?.message || 'Could not send request right now. Please try again.');
    } finally {
      setIsSendingLove(false);
    }
  };

  if (selectedCategory && isLoading) {
    return (
      <div className="fixed inset-0 z-[99990] bg-black flex flex-col items-center justify-center gap-3 text-white">
        <Loader2 className="w-10 h-10 text-emerald-400 animate-spin" />
        <p className="text-xs font-mono uppercase tracking-widest text-neutral-400">
          Finding verified people in your safe space...
        </p>
      </div>
    );
  }

  if (selectedCategory && !isLoading && profiles.length === 0) {
    return (
      <div className="fixed inset-0 z-[99990] bg-black flex flex-col items-center justify-center p-6 text-center text-white">
        <div className="max-w-sm w-full rounded-3xl border border-white/10 bg-zinc-950/90 p-7 space-y-4">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
            <Globe className="w-7 h-7 text-emerald-400" />
          </div>
          <h3 className="text-xl font-black tracking-tight">No matching profiles yet</h3>
          <p className="text-xs text-neutral-400 leading-relaxed">
            Try widening your age range within your safe-space tier or expanding your discovery scope.
          </p>
          <div className="space-y-2.5 pt-2">
            {!widenAge && (
              <button
                type="button"
                onClick={() => setWidenAge(true)}
                className="w-full py-3 rounded-2xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold flex items-center justify-center gap-2"
              >
                <SlidersHorizontal size={14} /> Widen Age Range (Same Safe Tier)
              </button>
            )}
            {overrideScope !== 'worldwide' && (
              <button
                type="button"
                onClick={() => setOverrideScope(overrideScope === 'region' ? 'worldwide' : 'region')}
                className="w-full py-3 rounded-2xl bg-gradient-to-r from-emerald-500 to-cyan-500 text-black text-xs font-black flex items-center justify-center gap-2"
              >
                <Globe size={14} />{' '}
                {overrideScope === 'region' ? 'Expand Worldwide' : 'Expand to My Region'}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setSelectedCategory(null);
                setOverrideScope(null);
                setWidenAge(false);
              }}
              className="w-full py-2.5 text-xs font-bold text-neutral-400 hover:text-white"
            >
              Back to Categories
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (selectedCategory && profiles.length > 0) {
    const activeProfile = profiles[currentProfileIndex];
    if (!activeProfile) return null;
    const isAlreadyConnected = acceptedUserIds.has(activeProfile.id);
    const isRequestSent = sentRequestIds.has(activeProfile.id);

    return (
      <ProfileView
        activeProfile={activeProfile}
        expandedTo={exploreMeta?.expanded_to || null}
        onSkip={handleSkip}
        onLike={handleLike}
        onBlocked={handleBlocked}
        onClose={() => {
          setSelectedCategory(null);
          setOverrideScope(null);
          setWidenAge(false);
        }}
        isConnected={isAlreadyConnected}
        isRequestSent={isRequestSent}
        isSendingLove={isSendingLove}
      />
    );
  }

  return <ExploreFeedCategories onSelect={setSelectedCategory} />;
}

// Subcomponent to handle hooks for ProfileUI
function ProfileView({
  activeProfile,
  expandedTo,
  onSkip,
  onLike,
  onBlocked,
  onClose,
  isConnected,
  isRequestSent,
  isSendingLove,
}: {
  activeProfile: any;
  expandedTo?: 'region' | 'worldwide' | null;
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
  const { spendCoinsOrPromptStore } = usePaywallGate();

  useModalBackHandler(true, onClose, 'horpalExploreProfile');

  useEffect(() => {
    setCurrentPhotoIndex(0);
  }, [activeProfile?.id]);

  const handleSpark = async () => {
    const targetName = activeProfile?.username || activeProfile?.full_name || 'Profile';
    await spendCoinsOrPromptStore({
      requiredCoins: 1,
      actionName: `Spark @${targetName}`,
      actionCode: 'EXPLORE_SPARK',
      bypassTiers: [], // 1 Coin paywall for Spark
      onSuccess: () => {
        setShowSparkExplosion(true);
        if (typeof navigator !== 'undefined' && navigator.vibrate) {
          navigator.vibrate([60, 40, 120]);
        }
        onLike(activeProfile, true);
        setTimeout(() => {
          setShowSparkExplosion(false);
        }, 1200);
      },
    });
  };

  const profilePhotos = extractProfilePhotos(activeProfile).filter((u) => !brokenUrls.has(u));
  const hasPhotos = profilePhotos.length > 0;
  const safePhotoIndex = Math.min(currentPhotoIndex, Math.max(0, profilePhotos.length - 1));
  const displayImage = hasPhotos ? profilePhotos[safePhotoIndex] : null;

  const handlePhotoTap = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!hasPhotos || profilePhotos.length <= 1) return;

    const { clientX } = e;
    const screenWidth = window.innerWidth;

    if (clientX < screenWidth * 0.3) {
      setCurrentPhotoIndex(prev => Math.max(0, prev - 1));
    } else {
      setCurrentPhotoIndex(prev => Math.min(profilePhotos.length - 1, prev + 1));
    }

    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate(15);
    }
  };

  useEffect(() => {
    setBrokenUrls(new Set());
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate([30, 50, 30]);
    }
  }, [activeProfile.id]);

  const scrollContainerRef = React.useRef<HTMLDivElement>(null);
  const { scrollY } = useScroll({ container: scrollContainerRef });
  const bgScale = useTransform(scrollY, [0, 500], [1, 0.9]);
  const bgOpacity = useTransform(scrollY, [0, 500], [1, 0.3]);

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
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 1.05 }}
          transition={{ type: 'spring', damping: 25, stiffness: 200 }}
          onClick={(e) => e.stopPropagation()}
          className="relative max-w-xl mx-auto min-h-[150vh] w-full flex flex-col bg-[#0a0a0c] sm:rounded-3xl sm:border sm:border-white/10 sm:overflow-hidden shadow-2xl"
        >
          {/* 1. 100vh FULL SCREEN HERO IMAGE */}
          <motion.div style={{ scale: bgScale, opacity: bgOpacity }} className="relative h-[100dvh] w-full shrink-0 origin-top">
            <div className="absolute inset-0 z-0" onClick={handlePhotoTap}>
              {displayImage ? (
                <img
                  src={displayImage}
                  alt={activeProfile.username}
                  onError={() => {
                    setBrokenUrls((prev) => {
                      const next = new Set(prev);
                      next.add(displayImage);
                      return next;
                    });
                    if (profilePhotos.length <= 1) {
                      onSkip();
                    }
                  }}
                  className="w-full h-full object-cover transition-all duration-300"
                />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-indigo-900 to-slate-900 flex items-center justify-center">
                  <ImageIcon size={80} className="text-white/20" />
                </div>
              )}
              <div className="absolute top-0 inset-x-0 h-32 bg-gradient-to-b from-black/60 to-transparent pointer-events-none" />
              <div className="absolute bottom-0 inset-x-0 h-[40vh] bg-gradient-to-t from-[#0a0a0c] via-[#0a0a0c]/80 to-transparent pointer-events-none" />
            </div>

            {profilePhotos.length > 1 && (
              <div className="absolute top-3 left-3 right-3 flex gap-1.5 z-50">
                {profilePhotos.map((_: any, idx: number) => (
                  <div key={idx} className="h-1 flex-1 bg-white/30 rounded-full overflow-hidden backdrop-blur-sm">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: idx <= safePhotoIndex ? '100%' : '0%' }}
                      transition={{ duration: 0.3 }}
                      className="h-full bg-white rounded-full shadow-[0_0_8px_white]"
                    />
                  </div>
                ))}
              </div>
            )}

            {/* Expansion Pill Notice */}
            {expandedTo && activeProfile.distance_scope && activeProfile.distance_scope !== 'country' && (
              <div className="absolute top-16 left-4 z-20 pointer-events-none">
                <span className="px-3 py-1 rounded-full bg-black/60 backdrop-blur-md border border-cyan-400/40 text-cyan-200 text-[10px] font-bold uppercase tracking-wider">
                  {activeProfile.distance_scope === 'region' ? 'From your region' : 'Worldwide match'}
                </span>
              </div>
            )}

            {/* Core Info */}
            <div className="absolute bottom-[110px] left-0 right-0 px-6 z-10 text-white pointer-events-none pb-6">
              <div className="flex items-center gap-3 mb-2 drop-shadow-2xl flex-wrap">
                <h2 className="text-4xl sm:text-5xl font-black tracking-tighter text-white drop-shadow-2xl">
                  {activeProfile.username || activeProfile.full_name}
                  {activeProfile.age ? <span className="font-light">, {activeProfile.age}</span> : null}
                </h2>
                {activeProfile.is_face_verified && (
                  <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/25 border border-emerald-400/60 text-emerald-200 text-[10px] font-black uppercase tracking-wider">
                    ✓ Verified
                  </span>
                )}
                {!activeProfile.is_face_verified && realVerified && <VerifiedBadge />}
                {realVip && (
                  <span className="px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-400 to-yellow-500 text-black text-[10px] font-black uppercase tracking-widest">
                    VIP
                  </span>
                )}
                {!realVip && realPremium && (
                  <span className="px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-400 to-yellow-500 text-black text-[10px] font-black uppercase tracking-widest">
                    PREMIUM
                  </span>
                )}
              </div>

              {(countryDisplay || activeProfile.intent) && (
                <div className="flex items-center gap-2 text-white/90 font-medium drop-shadow-md mb-4">
                  <MapPin size={16} className="text-emerald-400 shrink-0" />
                  <span className="text-sm">
                    {[countryDisplay, activeProfile.intent].filter(Boolean).join(' • ')}
                  </span>
                </div>
              )}
            </div>
          </motion.div>

          {/* 2. SCROLLABLE DEEP PROFILE SHEET */}
          <div className="bg-[#050505]/75 backdrop-blur-[50px] border-t border-white/10 rounded-t-[48px] px-8 pt-10 pb-40 w-full mt-[-100px] relative z-40 shadow-[0_-40px_100px_rgba(0,0,0,0.9)]">
            <div className="absolute top-0 left-1/2 -translate-x-1/2 w-3/4 h-32 bg-fuchsia-500/20 blur-[100px] pointer-events-none -z-10 rounded-full"></div>

            <div className="w-full flex justify-center mb-8">
              <motion.div
                animate={{ y: [0, 8, 0] }}
                transition={{ duration: 1.5, repeat: Infinity }}
                className="opacity-50"
              >
                <ChevronDown size={28} />
              </motion.div>
            </div>

            <div className="flex flex-col gap-6">
              {activeProfile.bio && (
                <div className="mb-4">
                  <p className="text-xl font-medium text-slate-200 leading-relaxed tracking-wide drop-shadow-lg">
                    {activeProfile.bio}
                  </p>
                </div>
              )}

              {activeProfile.prompt_1_a && (
                <div className="bg-transparent relative overflow-hidden">
                  <div className="absolute top-0 right-0 p-4 opacity-10"><Sparkles size={60} /></div>
                  <span className="text-[10px] font-black uppercase tracking-[0.3em] text-transparent bg-clip-text bg-gradient-to-r from-fuchsia-400 to-rose-400 mb-2 block">{activeProfile.prompt_1_q}</span>
                  <p className="text-3xl font-black text-white leading-none tracking-tighter drop-shadow-xl mb-8">
                    {activeProfile.prompt_1_a}
                  </p>
                </div>
              )}

              {activeProfile.prompt_2_a && (
                <div className="bg-transparent relative overflow-hidden">
                  <span className="text-[10px] font-black uppercase tracking-[0.3em] text-transparent bg-clip-text bg-gradient-to-r from-fuchsia-400 to-rose-400 mb-2 block">{activeProfile.prompt_2_q}</span>
                  <p className="text-3xl font-black text-white leading-none tracking-tighter drop-shadow-xl mb-8">
                    {activeProfile.prompt_2_a}
                  </p>
                </div>
              )}

              {activeProfile.prompt_3_a && (
                <div className="bg-transparent relative overflow-hidden">
                  <span className="text-[10px] font-black uppercase tracking-[0.3em] text-transparent bg-clip-text bg-gradient-to-r from-fuchsia-400 to-rose-400 mb-2 block">{activeProfile.prompt_3_q}</span>
                  <p className="text-3xl font-black text-white leading-none tracking-tighter drop-shadow-xl mb-8">
                    {activeProfile.prompt_3_a}
                  </p>
                </div>
              )}

              {/* PHASE 7: Live Spatial Radar Card (10 Coins Curiosity Paywall) right above ESSENTIALS */}
              <LiveSpatialRadarCard profile={activeProfile} />

              <div>
                <h3 className="text-sm text-gray-400 font-bold uppercase tracking-wider mb-4">Essentials</h3>
                <div className="grid grid-cols-2 gap-3">
                  <div className="flex items-center gap-3 bg-white/5 p-3 rounded-2xl border border-white/5">
                    <Briefcase size={20} className="text-cyan-400" />
                    <span className="text-sm font-medium text-white">{activeProfile.job_title || 'Creator'}</span>
                  </div>
                  <div className="flex items-center gap-3 bg-white/5 p-3 rounded-2xl border border-white/5">
                    <GraduationCap size={20} className="text-purple-400" />
                    <span className="text-sm font-medium text-white">{activeProfile.education || 'Verified Member'}</span>
                  </div>
                  {activeProfile.height && (
                    <div className="flex items-center gap-3 bg-white/5 p-3 rounded-2xl border border-white/5">
                      <Ruler size={20} className="text-pink-400" />
                      <span className="text-sm font-medium text-white">{activeProfile.height} cm</span>
                    </div>
                  )}
                  {activeProfile.zodiac_sign && (
                    <div className="flex items-center gap-3 bg-white/5 p-3 rounded-2xl border border-white/5">
                      <Sparkles size={20} className="text-yellow-400" />
                      <span className="text-sm font-medium text-white">{activeProfile.zodiac_sign}</span>
                    </div>
                  )}
                </div>
              </div>

              {(activeProfile.interests || []).length > 0 && (
                <div>
                  <h3 className="text-sm text-gray-400 font-bold uppercase tracking-wider mb-4">Lifestyle</h3>
                  <div className="flex flex-wrap gap-3">
                    {activeProfile.interests.map((interest: string, idx: number) => (
                      <span key={idx} className="bg-white/10 border border-white/5 text-white font-semibold rounded-full px-4 py-2 flex items-center gap-2">{interest}</span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* 3. FLOATING ACTION BUTTONS */}
          <div className="fixed bottom-8 left-0 right-0 flex justify-center gap-5 px-6 z-[100000] pointer-events-none items-center">
            <motion.button
              whileTap={{ scale: 0.85 }}
              onClick={onSkip}
              className="pointer-events-auto w-[64px] h-[64px] rounded-full bg-slate-900/80 backdrop-blur-2xl border-2 border-white/10 flex items-center justify-center text-gray-300 shadow-[0_10px_40px_rgba(0,0,0,0.5)] hover:bg-slate-800 transition-colors"
              title="Next Profile"
            >
              <X size={30} strokeWidth={2.5} />
            </motion.button>

            <motion.button
              whileTap={{ scale: 0.85 }}
              onClick={handleSpark}
              disabled={isRequestSent || isSendingLove}
              className="pointer-events-auto w-14 h-14 bg-gradient-to-b from-amber-400 to-orange-500 rounded-full flex items-center justify-center text-white shadow-[0_0_30px_rgba(245,158,11,0.6)] border border-amber-300 hover:scale-105 transition-transform relative overflow-hidden disabled:opacity-50"
            >
              <Zap size={28} fill="currentColor" className="text-white drop-shadow-md" />
              {showSparkExplosion && (
                <motion.div
                  initial={{ scale: 0, opacity: 1 }}
                  animate={{ scale: 5, opacity: 0 }}
                  transition={{ duration: 0.8, ease: 'easeOut' }}
                  className="absolute inset-0 bg-yellow-300 rounded-full"
                />
              )}
            </motion.button>

            {isConnected ? (
              <motion.button
                whileTap={{ scale: 0.92 }}
                onClick={() => onLike(activeProfile)}
                className="pointer-events-auto h-[64px] px-6 rounded-full bg-gradient-to-r from-emerald-500 to-teal-500 flex items-center justify-center gap-2 text-white font-black text-sm uppercase tracking-wider shadow-[0_10px_40px_rgba(16,185,129,0.5)] border-2 border-emerald-300"
              >
                <MessageCircle size={22} />
                <span>Open Chat</span>
              </motion.button>
            ) : isRequestSent ? (
              <motion.button
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                disabled
                className="pointer-events-auto h-[64px] px-6 rounded-full bg-rose-500/25 backdrop-blur-2xl border-2 border-rose-400/60 flex items-center justify-center gap-2 text-rose-200 font-black text-xs uppercase tracking-wider shadow-[0_10px_40px_rgba(244,63,94,0.3)]"
              >
                <Check size={20} strokeWidth={3} className="text-rose-400" />
                <span>Request Sent</span>
              </motion.button>
            ) : (
              <motion.button
                whileTap={{ scale: 0.85 }}
                disabled={isSendingLove}
                onClick={() => onLike(activeProfile)}
                className="pointer-events-auto w-[64px] h-[64px] rounded-full bg-gradient-to-br from-rose-500 to-red-600 flex items-center justify-center text-white shadow-[0_10px_50px_rgba(244,63,94,0.6)] border-2 border-rose-400 hover:scale-105 transition-transform disabled:opacity-60"
                title="Send Love Request"
              >
                <Heart size={30} fill="currentColor" />
              </motion.button>
            )}
          </div>
        </motion.div>

        <AnimatePresence>
          {showSparkExplosion && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-[100001] pointer-events-none flex items-center justify-center"
            >
              <div className="relative w-full h-full">
                {[...Array(20)].map((_, i) => {
                  const angle = (Math.PI * 2 * i) / 20;
                  const velocity = 150 + Math.random() * 150;
                  const tx = Math.cos(angle) * velocity;
                  const ty = Math.sin(angle) * velocity;
                  return (
                    <motion.div
                      key={i}
                      initial={{ x: '50vw', y: '80vh', scale: 1, opacity: 1 }}
                      animate={{ x: `calc(50vw + ${tx}px)`, y: `calc(80vh + ${ty}px)`, scale: 0, opacity: 0 }}
                      transition={{ duration: 1, ease: 'easeOut' }}
                      className="absolute w-4 h-4 bg-yellow-400 rounded-full shadow-[0_0_15px_rgba(250,204,21,1)]"
                    />
                  );
                })}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </AnimatePresence>
    </div>
  );

  return typeof window !== 'undefined'
    ? (ReactDOM.createPortal(profileContent, document.body) as React.ReactElement)
    : null;
}

function ExploreFeedCategories({ onSelect }: { onSelect: (id: string) => void }) {
  return (
    <div className="flex-1 overflow-y-auto w-full max-w-full bg-black">
      <div className="px-5 mt-6 mb-2">
        <h2 className="text-3xl font-black text-transparent bg-clip-text bg-gradient-to-r from-white to-gray-400 tracking-tight drop-shadow-lg">Explore</h2>
        <p className="text-sm text-gray-500 font-medium mt-1">Discover 4K Live Hubs</p>
      </div>

      <div className="grid grid-cols-2 gap-4 px-4 pb-32 pt-4">
        {CATEGORIES.map((cat, i) => (
          <motion.div
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: i * 0.05, type: 'spring', stiffness: 100 }}
            key={cat.id}
            onClick={() => onSelect(cat.id)}
            className={`group relative rounded-[2rem] overflow-hidden cursor-pointer ${i % 3 === 0 ? 'col-span-2 aspect-[16/9]' : 'col-span-1 aspect-[4/5]'} shadow-2xl border border-white/10`}
          >
            <img
              src={cat.imageUrl}
              alt={cat.name}
              className="absolute inset-0 w-full h-full object-cover transition-transform duration-[2000ms] group-hover:scale-110 opacity-90"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black via-black/40 to-transparent transition-opacity duration-500 group-hover:opacity-80" />
            <div className="absolute bottom-0 left-0 w-full p-5 flex justify-between items-end">
              <div>
                <h3 className="text-white font-black text-2xl tracking-tighter drop-shadow-xl">{cat.name}</h3>
                <span className="text-white/70 text-[10px] uppercase tracking-[0.2em] font-black mt-1 block group-hover:text-yellow-400 transition-colors duration-300">Live Hub</span>
              </div>
              <div className="w-10 h-10 rounded-full bg-white/10 backdrop-blur-md flex items-center justify-center border border-white/20 group-hover:bg-white group-hover:text-black transition-all">
                <ArrowUpRight size={20} strokeWidth={3} />
              </div>
            </div>
          </motion.div>
        ))}
      </div>
    </div>
  );
}
