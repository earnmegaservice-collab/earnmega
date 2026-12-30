'use client';

import React from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, MapPin, Heart, X, CheckCircle, Check } from 'lucide-react';
import { LiveSpatialRadarCard } from '../location/LiveSpatialRadarCard';
import SafetyMenu from '../safety/SafetyMenu';
import VoiceBioPill from './VoiceBioPill';
import { useModalBackHandler } from '../../utils/useModalBackHandler';
import { extractProfilePhotos } from '../../utils/profilePhotos';
import { calcAge } from '../../lib/ageTier';
import { countryLabel } from '../../lib/countryDisplay';
import {
  isRealVip,
  isRealPremium,
  isRealVerified,
  insertScopedNotification,
  ConnectionRequestItem,
} from '../../utils/connectionsStore';

export type SubscriptionTier = 'FREE' | 'PRO' | 'PREMIUM' | 'VIP';

export interface UserProfileDetails {
  id: string;
  name: string;
  username?: string;
  avatarInitials: string;
  avatarUrl?: string;
  bio: string;
  joinDate: string;
  tier: SubscriptionTier;
  isOnline: boolean;
  last_seen?: string;
  coinsGifted: number;
  isSelf: boolean;
  ghost_mode?: boolean;
  isVerified?: boolean;
  is_verified?: boolean;
  is_premium?: boolean;
  is_vip?: boolean;
  subscription_tier?: string;
  age?: number;
  country?: string;
  location?: string;
  unreadCount?: number;
  lastMessageTime?: number;
  isGroup?: boolean;
  is_bot?: boolean;
}

interface UserProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: UserProfileDetails | null;
  onUpgradeClick: () => void;
  pendingRequest?: ConnectionRequestItem | null;
  onAcceptRequest?: (req: ConnectionRequestItem) => Promise<void> | void;
  onDeclineRequest?: (req: ConnectionRequestItem) => Promise<void> | void;
}

export default function UserProfileModal({
  isOpen,
  onClose,
  user,
  onUpgradeClick,
  pendingRequest,
  onAcceptRequest,
  onDeclineRequest,
}: UserProfileModalProps) {
  const [hasUnviewedStatus, setHasUnviewedStatus] = React.useState(false);
  const [hasStatus, setHasStatus] = React.useState(false);
  const [currentUser, setCurrentUser] = React.useState<any>(null);
  const [fullProfile, setFullProfile] = React.useState<any>(null);
  const [isProcessingRequest, setIsProcessingRequest] = React.useState(false);
  const [zoomPhotoUrl, setZoomPhotoUrl] = React.useState<string | null>(null);

  useModalBackHandler(Boolean(isOpen && user), onClose, 'horpalUserProfileModal');

  React.useEffect(() => {
    if (!isOpen || !user || typeof window === 'undefined') return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, user, onClose]);

  React.useEffect(() => {
    import('../../utils/supabase').then(({ supabase }) => {
      supabase.auth.getUser().then(({ data }) => {
        if (data.user) {
          setCurrentUser(data.user);
        }
      });
    });
  }, []);

  React.useEffect(() => {
    if (!user) {
      setFullProfile(null);
      return;
    }

    // Fetch full profile details from Supabase
    import('../../utils/supabase').then(async ({ supabase }) => {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', user.id)
        .single();
      if (!error && data) {
        setFullProfile(data);
      }
    });

    if (!currentUser) return;

    import('../../utils/supabase').then(async ({ supabase }) => {
      if (user.id !== currentUser.id && !(user.is_bot && !(user as any).persona_kind)) {
        try {
          await insertScopedNotification({
            recipientId: user.id,
            senderId: currentUser.id,
            type: 'PROFILE_VIEW',
            message: 'Viewed your profile',
          });
        } catch (e) {}
      }
      const checkStatuses = async () => {
        const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
        const { data: statuses } = await supabase
          .from('statuses')
          .select('id')
          .eq('user_id', user.id)
          .gt('created_at', twentyFourHoursAgo);

        if (statuses && statuses.length > 0) {
          setHasStatus(true);
          const { data: views } = await supabase
            .from('status_views')
            .select('status_id')
            .eq('viewer_id', currentUser.id);

          const viewedIds = new Set(views?.map((v: any) => v.status_id) || []);
          const allViewed = statuses.every((s: any) => viewedIds.has(s.id));
          setHasUnviewedStatus(!allViewed);
        } else {
          setHasStatus(false);
        }
      };

      checkStatuses();
    });
  }, [user, currentUser]);

  if (!isOpen || !user) return null;

  // PHASE 5: Strictly evaluate real database profile fields for VIP / PREMIUM / Verified
  const mergedProfile = fullProfile || user;
  const realVip = isRealVip(mergedProfile);
  const realPremium = isRealPremium(mergedProfile);
  const realVerified = isRealVerified(mergedProfile);

  // Gather photos from unified source of truth
  const photos = extractProfilePhotos(fullProfile).length > 0
    ? extractProfilePhotos(fullProfile)
    : user.avatarUrl
    ? [user.avatarUrl]
    : [];

  // Gather real attributes / tags (strictly exclude private, geo, and verification columns)
  const tags: string[] = [];

  const ignoredKeys = [
    'id',
    'user_id',
    'created_at',
    'updated_at',
    'avatar_url',
    'profile_photos',
    'publicImages',
    'profile_images',
    'name',
    'full_name',
    'username',
    'email',
    'account_password',
    'tier',
    'subscription_tier',
    'is_premium',
    'is_vip',
    'bio',
    'prompt_1_q',
    'prompt_1_a',
    'prompt_2_q',
    'prompt_2_a',
    'prompt_3_q',
    'prompt_3_a',
    'is_verified',
    'isVerified',
    'is_face_verified',
    'face_verification_status',
    'face_verified_at',
    'face_verification_selfie_path',
    'facial_verified',
    'is_location_active',
    'location_city',
    'location_country',
    'country_code',
    'country_name',
    'region_name',
    'city',
    'region_group',
    'location_source',
    'location_updated_at',
    'location_timezone_mismatch',
    'allow_location_find',
    'live_city',
    'live_neighborhood',
    'live_country',
    'liveLocation',
    'latitude',
    'longitude',
    'radar_updated_at',
    'date_of_birth',
    'age_tier',
    'onboarding_completed',
    'preferred_gender',
    'preferred_age_min',
    'preferred_age_max',
    'preferred_region_scope',
    'coins_gifted',
    'coin_balance',
    'coins',
    'ghost_mode',
    'last_seen',
    'is_bot',
    'bot_role',
    'bot_type',
    'notifications_muted',
    'age',
    'location',
    'country',
    'global_chat_paystack_ref',
    'pillar2_paystack_ref',
    'pillar3_paystack_ref',
    'affiliate_code',
    'referred_by',
    'suspension_reason',
  ];

  if (fullProfile) {
    if (Array.isArray(fullProfile.interests)) {
      for (const item of fullProfile.interests) {
        if (item) tags.push(String(item));
      }
    }
    for (const [key, value] of Object.entries(fullProfile)) {
      if (ignoredKeys.includes(key)) continue;
      if (!value) continue;
      if (typeof value === 'string' || typeof value === 'number') {
        if (key === 'intent') tags.push(`Looking for ${value}`);
        else if (key === 'zodiac_sign' || key === 'zodiac') tags.push(`♈ ${value}`);
        else if (key === 'hobbies' || key === 'languages_spoken') {
          if (typeof value === 'string') {
            const items = value
              .split(',')
              .map((item) => item.trim())
              .filter(Boolean);
            tags.push(...items);
          }
        } else {
          tags.push(String(value));
        }
      }
    }
  }

  if (fullProfile?.attributes) {
    const allAttributes = Object.entries(fullProfile.attributes || {}).filter(
      ([, val]) => val !== null && val !== ''
    );
    for (const [, val] of allAttributes) {
      if (typeof val === 'string' || typeof val === 'number') {
        tags.push(String(val));
      }
    }
  }

  const uniqueTags = Array.from(new Set(tags));
  // Display COUNTRY ONLY here (city/region is strictly gated inside LiveSpatialRadarCard)
  const displayLocation = fullProfile?.country_code
    ? countryLabel(fullProfile.country_code, fullProfile.country_name)
    : fullProfile?.country_name || user.country || '';
  const displayAge = calcAge(fullProfile?.date_of_birth) ?? fullProfile?.age ?? user.age;
  const displayBio = fullProfile?.bio || user.bio;
  const isSelfUser = Boolean(user.isSelf || (currentUser && currentUser.id === user.id));

  const modalContent = (
    <AnimatePresence>
      {isOpen && user && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-[99990] bg-black/85 backdrop-blur-md overflow-y-auto overflow-x-hidden sm:py-6 sm:px-4"
        >
          <motion.div
            initial={{ opacity: 0, y: 50 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 50 }}
            transition={{ type: 'spring', damping: 25, stiffness: 200 }}
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-xl mx-auto min-h-screen sm:min-h-0 w-full bg-[#020202] sm:rounded-3xl sm:border sm:border-white/10 flex flex-col shadow-2xl"
          >
            {/* Always-visible Sticky Top Header */}
            <div className="sticky top-0 z-50 w-full bg-black/85 backdrop-blur-xl border-b border-white/10 px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] flex items-center justify-between gap-3 shrink-0 sm:rounded-t-3xl">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onClose();
                }}
                aria-label="Go back"
                className="min-w-[44px] min-h-[44px] px-3.5 py-2 rounded-full bg-white/10 hover:bg-white/20 active:scale-95 text-white border border-white/20 text-sm font-bold flex items-center gap-1.5 transition cursor-pointer touch-manipulation shrink-0"
              >
                <ArrowLeft size={18} strokeWidth={2.5} />
                <span>Back</span>
              </button>

              <span className="text-sm font-black text-white truncate flex-1 text-center">
                {fullProfile?.username || fullProfile?.full_name || user.name}
              </span>

              <div className="flex items-center gap-2 shrink-0">
                {!isSelfUser && user.id && (
                  <SafetyMenu
                    targetId={user.id}
                    targetName={user.username || user.name}
                    onBlocked={() => onClose()}
                  />
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onClose();
                  }}
                  aria-label="Close profile"
                  className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-full bg-white/10 hover:bg-white/20 active:scale-95 text-white border border-white/20 flex items-center justify-center transition cursor-pointer touch-manipulation"
                >
                  <X size={20} strokeWidth={2.5} />
                </button>
              </div>
            </div>
            {/* 1. THE EDGE-TO-EDGE "AURA" HERO */}
            <div className="relative w-full h-[55vh] flex-shrink-0">
              {photos.length > 0 ? (
                <motion.img
                  src={photos[0]}
                  onClick={() => setZoomPhotoUrl(photos[0])}
                  className="absolute inset-0 w-full h-full object-cover z-0 cursor-zoom-in"
                  initial={{ scale: 1.1 }}
                  animate={{ scale: 1 }}
                  transition={{ duration: 1.5, ease: 'easeOut' }}
                />
              ) : (
                <div className="absolute inset-0 w-full h-full bg-slate-900 flex items-center justify-center z-0">
                  <span className="text-6xl font-bold text-white/20">{user.avatarInitials}</span>
                </div>
              )}
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#020202] via-[#020202]/60 to-transparent z-10" />

              {/* The Identity Lockup */}
              <div className="absolute bottom-6 left-0 w-full px-6 z-20 flex flex-col gap-2">
                {fullProfile?.voice_bio_url && (
                  <div className="mb-1">
                    <VoiceBioPill
                      url={fullProfile.voice_bio_url}
                      profileId={fullProfile.id || user.id}
                      initialTranscript={fullProfile.voice_bio_transcript || null}
                    />
                  </div>
                )}
                <div className="flex items-center gap-3">
                  <h1 className="text-4xl sm:text-5xl font-black text-white tracking-tighter drop-shadow-[0_10px_20px_rgba(0,0,0,0.9)]">
                    {fullProfile?.username || fullProfile?.full_name || user.name}
                  </h1>
                  {realVerified && (
                    <CheckCircle
                      size={28}
                      className="fill-blue-500 text-white drop-shadow-[0_10px_20px_rgba(0,0,0,0.9)]"
                    />
                  )}
                </div>
              </div>
            </div>

            {/* 2. THE FLOATING "BLACK CARD" */}
            <div className="mx-6 -mt-8 relative z-30 flex items-center justify-between p-5 rounded-2xl bg-white/5 backdrop-blur-3xl border border-white/10 shadow-[0_20px_40px_-10px_rgba(0,0,0,0.7)]">
              <div className="flex flex-col">
                {displayLocation ? (
                  <div className="flex items-center gap-1.5 text-white/90 font-medium">
                    <MapPin size={16} className="text-rose-400" />
                    <span className="bg-clip-text text-transparent bg-gradient-to-b from-white to-gray-400 font-bold">
                      {displayLocation}
                    </span>
                  </div>
                ) : (
                  <span className="text-sm text-white/60 font-medium">Member Profile</span>
                )}
                {displayAge && (
                  <span className="text-sm bg-clip-text text-transparent bg-gradient-to-b from-white to-gray-400 font-medium mt-1">
                    Age {displayAge}
                  </span>
                )}
              </div>
              <div className="flex flex-col items-end">
                {/* PHASE 5: Render VIP or PREMIUM badge ONLY if real DB upgrade exists */}
                {realVip && (
                  <div className="inline-block px-4 py-1.5 rounded-full bg-gradient-to-r from-yellow-400 to-amber-500 text-black text-xs font-black uppercase tracking-widest shadow-[0_0_15px_rgba(251,191,36,0.4)]">
                    VIP
                  </div>
                )}
                {!realVip && realPremium && (
                  <div className="inline-block px-4 py-1.5 rounded-full bg-gradient-to-r from-yellow-400 to-amber-500 text-black text-xs font-black uppercase tracking-widest shadow-[0_0_15px_rgba(251,191,36,0.4)]">
                    PREMIUM
                  </div>
                )}
                {user.isOnline && (
                  <div className="flex items-center gap-1.5 mt-2">
                    <div className="w-2 h-2 rounded-full bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.8)] animate-pulse" />
                    <span className="text-xs font-bold text-green-400 uppercase tracking-wider">Active Now</span>
                  </div>
                )}
              </div>
            </div>

            {/* 3. THE 6-IMAGE CINEMATIC VAULT */}
            {photos.length > 1 && (
              <div className="mx-6 mt-8 p-[1px] rounded-3xl bg-gradient-to-br from-fuchsia-600/40 via-transparent to-cyan-600/40">
                <div className="bg-[#020202] rounded-[23px] p-4 grid grid-cols-3 gap-2">
                  {photos.map((photo: string, idx: number) => (
                    <motion.div
                      key={idx}
                      whileTap={{ scale: 0.93 }}
                      onClick={() => setZoomPhotoUrl(photo)}
                      className="aspect-[4/5] rounded-xl overflow-hidden ring-1 ring-white/10 shadow-inner relative group cursor-zoom-in"
                    >
                      <img src={photo} className="w-full h-full object-cover" alt="Vault image" />
                      <div className="absolute inset-0 bg-gradient-to-t from-white/20 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
                    </motion.div>
                  ))}
                </div>
              </div>
            )}

            {/* 4. LUXURY ATTRIBUTES & BIO */}
            <div className="px-6 pt-8 flex flex-col gap-8">
              {/* PHASE 7: Live Spatial Radar Card (10 Coins Curiosity Paywall) */}
              <LiveSpatialRadarCard
                profile={mergedProfile}
                isSelf={Boolean(user.isSelf || (currentUser && currentUser.id === user.id))}
              />

              {displayBio && (
                <div className="bg-white/[0.02] border border-white/5 rounded-3xl p-6 shadow-2xl relative overflow-hidden backdrop-blur-3xl">
                  <span className="text-[10px] text-fuchsia-400 font-bold uppercase tracking-widest mb-3 block">
                    About Me
                  </span>
                  <p className="text-xl font-medium text-slate-100 leading-relaxed tracking-wide">
                    {displayBio}
                  </p>
                </div>
              )}

              {uniqueTags.length > 0 && (
                <motion.div
                  initial="hidden"
                  whileInView="visible"
                  viewport={{ once: true, amount: 0.2 }}
                  variants={{
                    hidden: { opacity: 0 },
                    visible: {
                      opacity: 1,
                      transition: { staggerChildren: 0.1 },
                    },
                  }}
                >
                  <h3 className="text-xs font-bold text-white/40 uppercase tracking-widest mb-4">Attributes</h3>
                  <div
                    className="flex overflow-x-auto gap-3 pb-4 hide-scrollbar snap-x snap-mandatory"
                    style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
                  >
                    {uniqueTags.map((tag, idx) => (
                      <motion.div
                        key={idx}
                        variants={{
                          hidden: { opacity: 0, y: 20 },
                          visible: {
                            opacity: 1,
                            y: 0,
                            transition: { type: 'spring', damping: 20, stiffness: 200 },
                          },
                        }}
                        className="snap-start flex-shrink-0 px-6 py-3 rounded-full bg-[#0a0a0a]/80 backdrop-blur-xl border border-white/10 shadow-[0_0_15px_rgba(255,255,255,0.04)] hover:border-fuchsia-500/50 transition-colors"
                      >
                        <span className="text-white/95 font-bold text-sm tracking-wide">{tag}</span>
                      </motion.div>
                    ))}
                  </div>
                </motion.div>
              )}

              {/* Deep Prompts */}
              {fullProfile?.prompt_1_a && (
                <div className="bg-white/5 backdrop-blur-2xl border border-white/10 rounded-3xl p-6 relative overflow-hidden shadow-[0_0_30px_rgba(255,255,255,0.05)]">
                  <span className="text-[10px] text-purple-400 font-bold uppercase tracking-widest mb-3 block">
                    {fullProfile.prompt_1_q || 'Prompt 1'}
                  </span>
                  <p className="text-lg font-medium text-white/90 leading-relaxed">
                    {fullProfile.prompt_1_a}
                  </p>
                </div>
              )}

              {fullProfile?.prompt_2_a && (
                <div className="bg-white/5 backdrop-blur-2xl border border-white/10 rounded-3xl p-6 relative overflow-hidden shadow-[0_0_30px_rgba(255,255,255,0.05)]">
                  <span className="text-[10px] text-pink-400 font-bold uppercase tracking-widest mb-3 block">
                    {fullProfile.prompt_2_q || 'Prompt 2'}
                  </span>
                  <p className="text-lg font-medium text-white/90 leading-relaxed">
                    {fullProfile.prompt_2_a}
                  </p>
                </div>
              )}
            </div>

            {/* PHASE 3: Incoming Love Request Decision Bar inside Profile Inspection Modal */}
            {pendingRequest && (onAcceptRequest || onDeclineRequest) && (
              <div className="sticky bottom-0 z-50 mt-auto w-full px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] bg-black/95 backdrop-blur-2xl border-t border-rose-500/30 flex items-center justify-between gap-3 sm:rounded-b-3xl">
                <div className="flex items-center gap-2 min-w-0">
                  <Heart size={18} className="text-rose-500 fill-rose-500 flex-shrink-0" />
                  <span className="text-xs font-bold text-white truncate">
                    {user.name} sent you a Love request
                  </span>
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  {onDeclineRequest && (
                    <button
                      disabled={isProcessingRequest}
                      onClick={async () => {
                        setIsProcessingRequest(true);
                        try {
                          await onDeclineRequest(pendingRequest);
                          onClose();
                        } finally {
                          setIsProcessingRequest(false);
                        }
                      }}
                      className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-rose-500/20 text-white/80 hover:text-rose-300 text-xs font-bold uppercase tracking-wider transition-all"
                    >
                      Decline
                    </button>
                  )}
                  {onAcceptRequest && (
                    <button
                      disabled={isProcessingRequest}
                      onClick={async () => {
                        setIsProcessingRequest(true);
                        try {
                          await onAcceptRequest(pendingRequest);
                          onClose();
                        } finally {
                          setIsProcessingRequest(false);
                        }
                      }}
                      className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 text-white text-xs font-black uppercase tracking-wider shadow-[0_0_15px_rgba(16,185,129,0.5)] flex items-center gap-1.5 transition-all"
                    >
                      <Check size={15} strokeWidth={3} />
                      <span>{isProcessingRequest ? 'Accepting...' : 'Accept & Chat'}</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </motion.div>

          {/* HD Tap-to-Zoom Photo Lightbox */}
          <AnimatePresence>
            {zoomPhotoUrl && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={(e) => {
                  e.stopPropagation();
                  setZoomPhotoUrl(null);
                }}
                className="fixed inset-0 z-[100000] bg-black/95 backdrop-blur-xl flex items-center justify-center p-4"
              >
                <button
                  type="button"
                  onClick={() => setZoomPhotoUrl(null)}
                  aria-label="Close HD photo"
                  className="absolute top-5 right-5 w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 text-white border border-white/25 flex items-center justify-center cursor-pointer"
                >
                  <X size={20} />
                </button>
                <motion.img
                  src={zoomPhotoUrl}
                  alt="HD Profile Photo"
                  initial={{ scale: 0.92, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.92, opacity: 0 }}
                  onClick={(e) => e.stopPropagation()}
                  className="max-h-[90vh] max-w-[94vw] rounded-3xl object-contain shadow-[0_24px_80px_rgba(0,0,0,0.9)] ring-1 ring-white/15"
                />
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      )}
    </AnimatePresence>
  );

  if (typeof document === 'undefined') return null;
  return createPortal(modalContent, document.body);
}
