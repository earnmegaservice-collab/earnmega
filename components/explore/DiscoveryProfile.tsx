'use client';

import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  Heart,
  Check,
  MessageCircle,
  ChevronDown,
  MapPin,
  Briefcase,
  GraduationCap,
  Sparkles,
  Wine,
  Ruler,
  Dog,
  Music,
  Crown,
  Zap,
} from 'lucide-react';
import { DiscoveredUser } from './DiscoveryRadar';
import VerifiedBadge from '../ui/VerifiedBadge';
import { isRealVerified, isRealVip, isRealPremium } from '../../utils/connectionsStore';
import { extractProfilePhotos } from '../../utils/profilePhotos';
import { LiveSpatialRadarCard } from '../location/LiveSpatialRadarCard';
import { usePaywallGate } from '../../hooks/usePaywallGate';
import ProfileExitControls from '../profile/ProfileExitControls';
import VoiceBioPill from '../profile/VoiceBioPill';
import SafetyMenu from '../safety/SafetyMenu';
import { useModalBackHandler } from '../../utils/useModalBackHandler';

interface DiscoveryProfileProps {
  user: DiscoveredUser;
  onClose?: () => void;
  onSkip: () => void;
  onBlocked?: (id: string) => void;
  onSendGift: (user: DiscoveredUser) => void;
  onChat: (user: DiscoveredUser, isSpark?: boolean) => void;
  isRequestSent?: boolean;
  isConnected?: boolean;
  isSending?: boolean;
}

export default function DiscoveryProfile({
  user,
  onClose,
  onSkip,
  onBlocked,
  onSendGift,
  onChat,
  isRequestSent = false,
  isConnected = false,
  isSending = false,
}: DiscoveryProfileProps) {
  const handleExit = onClose || onSkip;
  useModalBackHandler(true, handleExit, 'horpalFindProfile');
  const [currentPhotoIndex, setCurrentPhotoIndex] = useState(0);
  const [brokenUrls, setBrokenUrls] = useState<Set<string>>(new Set());
  const [direction, setDirection] = useState<'skip' | 'love'>('skip');
  const [showLoveExplosion, setShowLoveExplosion] = useState(false);
  const [showSparkExplosion, setShowSparkExplosion] = useState(false);
  const { spendCoinsOrPromptStore } = usePaywallGate();

  const photos = extractProfilePhotos(user).filter((u) => !brokenUrls.has(u));
  const hasPhotos = photos.length > 0;

  const handlePhotoTap = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!hasPhotos || photos.length <= 1) return;

    const { clientX } = e;
    const screenWidth = window.innerWidth;

    if (clientX < screenWidth * 0.3) {
      setCurrentPhotoIndex((prev) => Math.max(0, prev - 1));
    } else {
      setCurrentPhotoIndex((prev) => Math.min(photos.length - 1, prev + 1));
    }

    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate(25);
    }
  };

  const handleSkip = () => {
    setDirection('skip');
    onSkip();
  };

  const handleLove = () => {
    if (isRequestSent || isSending) return;
    setDirection('love');
    setShowLoveExplosion(true);
    if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate([80, 40, 80]);

    setTimeout(() => {
      setShowLoveExplosion(false);
    }, 900);

    onChat(user, false);
  };

  const handleSpark = async () => {
    if (isSending) return;
    const targetName = user.username || user.full_name || user.name || 'Profile';
    await spendCoinsOrPromptStore({
      requiredCoins: 1,
      actionName: `Spark @${targetName}`,
      actionCode: 'EXPLORE_SPARK',
      bypassTiers: [],
      onSuccess: () => {
        setDirection('love');
        setShowSparkExplosion(true);
        if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate([60, 40, 120]);
        onChat(user, true);
        setTimeout(() => {
          setShowSparkExplosion(false);
        }, 1200);
      },
    });
  };

  const userIsVerified = isRealVerified(user);
  const userIsVip = isRealVip(user);
  const userIsPremium = !userIsVip && isRealPremium(user);

  const profileOverlay = (
    <div
      onClick={handleExit}
      className="fixed inset-0 z-[99990] bg-black/85 backdrop-blur-md overflow-y-auto overflow-x-hidden sm:py-6 sm:px-4"
    >
      <ProfileExitControls onClose={handleExit} positioning="sticky" zIndexClass="z-50" />
      {/* FULL-SCREEN 4K LOVE EXPLOSION */}
      <AnimatePresence>
        {showLoveExplosion && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[99999] flex items-center justify-center bg-black/50 backdrop-blur-sm pointer-events-none"
          >
            <motion.div
              initial={{ scale: 0, rotate: -45 }}
              animate={{ scale: [0, 1.5, 4, 15], opacity: [1, 1, 0.9, 0] }}
              transition={{ duration: 0.9, ease: 'easeOut' }}
              className="text-rose-500 drop-shadow-[0_0_80px_rgba(225,29,72,1)]"
            >
              <Heart size={140} fill="currentColor" />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence mode="wait">
        <motion.div
          key={user.id}
          initial={{ opacity: 0, y: 50, scale: 0.95 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{
            opacity: 0,
            x: direction === 'skip' ? -300 : 300,
            rotate: direction === 'skip' ? -10 : 10,
          }}
          transition={{ type: 'spring', damping: 25, stiffness: 200 }}
          onClick={(e) => e.stopPropagation()}
          className="relative max-w-xl mx-auto min-h-[150vh] w-full flex flex-col bg-slate-950 sm:rounded-3xl sm:border sm:border-white/10 sm:overflow-hidden shadow-2xl"
        >
          {/* 1. 100dvh HERO IMAGE & TAP ZONES */}
          <div className="relative h-[100dvh] w-full shrink-0">
            <div className="absolute inset-0 z-0 cursor-pointer" onClick={handlePhotoTap}>
              <div className="absolute top-4 right-16 z-30">
                <SafetyMenu
                  targetId={user.id}
                  targetName={user.username || user.full_name}
                  onBlocked={(id) => (onBlocked ? onBlocked(id) : onSkip())}
                />
              </div>
              <AnimatePresence initial={false} mode="wait">
                {photos[currentPhotoIndex] ? (
                  <motion.img
                    key={currentPhotoIndex}
                    src={photos[currentPhotoIndex]}
                    onError={() => {
                      const bad = photos[currentPhotoIndex];
                      setBrokenUrls((prev) => {
                        const next = new Set(prev);
                        next.add(bad);
                        return next;
                      });
                      if (photos.length <= 1) onSkip();
                    }}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.2 }}
                    className="absolute inset-0 w-full h-full object-cover transition-opacity duration-300"
                  />
                ) : (
                  <div className="absolute inset-0 w-full h-full bg-slate-900" />
                )}
              </AnimatePresence>

              <div className="absolute top-0 inset-x-0 h-32 bg-gradient-to-b from-black/70 to-transparent pointer-events-none" />
              <div className="absolute bottom-0 inset-x-0 h-[28rem] bg-gradient-to-t from-black via-black/70 to-transparent pointer-events-none" />
            </div>

            {/* Segmented Photo Progress Bars (Top) */}
            {photos.length > 1 && (
              <div className="absolute top-4 left-3 right-3 flex gap-1.5 z-20 pointer-events-none">
                {photos.map((_, idx) => (
                  <div
                    key={idx}
                    className="h-1 flex-1 bg-white/30 rounded-full overflow-hidden backdrop-blur-sm"
                  >
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: idx <= currentPhotoIndex ? '100%' : '0%' }}
                      transition={{ duration: 0.3 }}
                      className="h-full bg-white rounded-full shadow-[0_0_8px_white]"
                    />
                  </div>
                ))}
              </div>
            )}

            {/* Main Info Block */}
            <div className="absolute bottom-[120px] left-0 right-0 px-6 z-10 text-white pointer-events-none">
              <div className="flex items-center gap-2.5 flex-wrap mb-2 drop-shadow-xl">
                <h2 className="text-4xl sm:text-5xl font-black tracking-tight">
                  {user.username}
                  <span className="font-light">{(user as any).age ? `, ${(user as any).age}` : ''}</span>
                </h2>
                {(user as any).is_face_verified && (
                  <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/25 border border-emerald-400/60 text-emerald-200 text-[10px] font-black uppercase tracking-wider">
                    ✓ Verified
                  </span>
                )}
                {!(user as any).is_face_verified && userIsVerified && <VerifiedBadge />}
                {userIsVip && (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black uppercase tracking-wider bg-amber-500/20 text-amber-300 border border-amber-500/40 flex items-center gap-1">
                    <Crown size={12} /> VIP
                  </span>
                )}
                {userIsPremium && (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black uppercase tracking-wider bg-purple-500/20 text-purple-300 border border-purple-500/40">
                    PREMIUM
                  </span>
                )}
              </div>

              {((user as any).country_name || (user as any).country || (user as any).intent) && (
                <div className="flex items-center gap-2 text-white/90 font-medium drop-shadow-md mb-4">
                  <MapPin size={16} className="text-rose-400 shrink-0" />
                  <span className="text-sm">
                    {[
                      (user as any).country_name
                        ? `${(user as any).country_flag ? `${(user as any).country_flag} ` : ''}${(user as any).country_name}`
                        : (user as any).country,
                      (user as any).intent,
                    ]
                      .filter(Boolean)
                      .join(' • ')}
                  </span>
                </div>
              )}

              {user.bio && (
                <p className="text-base sm:text-lg text-gray-100 mb-4 font-medium leading-relaxed drop-shadow-lg line-clamp-2">
                  {user.bio}
                </p>
              )}

              {/* Vibe Match Score & Shared Highlights */}
              {typeof (user as any).vibe_match_pct === 'number' && (user as any).vibe_match_pct > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 mb-3">
                  <span className="px-3 py-1 rounded-full text-xs font-black tracking-wide bg-amber-500/25 text-amber-200 border border-amber-400/50 backdrop-blur-md">
                    ⚡ {(user as any).vibe_match_pct}% Vibe Match
                  </span>
                  {Array.isArray((user as any).vibe_match_reasons) &&
                    (user as any).vibe_match_reasons.slice(0, 3).map((reason: string, idx: number) => (
                      <span
                        key={idx}
                        className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-white/10 text-zinc-100 border border-white/15 backdrop-blur-md"
                      >
                        {reason}
                      </span>
                    ))}
                </div>
              )}

              {/* Voice Bio with 1-tap Transcript */}
              {(user as any).voice_bio_url && (
                <div className="mb-3 pointer-events-auto">
                  <VoiceBioPill
                    url={(user as any).voice_bio_url}
                    profileId={user.id}
                    initialTranscript={(user as any).voice_bio_transcript || null}
                  />
                </div>
              )}

              {/* Genuine Shared Interest Indicator */}
              {user.matchedKeyword && (
                <div className="flex flex-wrap gap-2 mb-4">
                  <span className="px-4 py-1.5 rounded-full text-xs font-black uppercase tracking-widest bg-amber-500/20 text-amber-200 border border-amber-400/40 backdrop-blur-md">
                    ✨ {user.matchedKeyword}
                  </span>
                </div>
              )}

              {/* Scroll Down Bounce Prompt */}
              <motion.div
                animate={{ y: [0, 8, 0] }}
                transition={{ duration: 1.5, repeat: Infinity }}
                className="flex justify-center mt-6 opacity-80"
              >
                <ChevronDown size={32} className="drop-shadow-lg" />
              </motion.div>
            </div>
          </div>

          {/* 2. SCROLLABLE DEEP PROFILE SHEET (Real fields only) */}
          <div className="relative w-full bg-slate-950 rounded-t-[40px] -mt-10 p-8 pb-48 z-20 shadow-[0_-20px_60px_rgba(0,0,0,0.8)] flex flex-col gap-8 text-white">
            {(user as any).hidden_talent && (
              <div className="bg-white/5 border border-white/10 rounded-3xl p-6 shadow-inner relative overflow-hidden">
                <div className="absolute top-0 right-0 p-4 opacity-10">
                  <Sparkles size={60} />
                </div>
                <span className="text-xs text-rose-400 font-bold uppercase tracking-widest mb-3 block">
                  My hidden talent is...
                </span>
                <p className="text-xl font-medium leading-relaxed">
                  {(user as any).hidden_talent}
                </p>
              </div>
            )}

            {/* PHASE 7: Live Spatial Radar Card (10 Coins Curiosity Paywall) */}
            <LiveSpatialRadarCard profile={user} />

            {((user as any).job_title || (user as any).education || (user as any).height || (user as any).zodiac_sign) && (
              <div>
                <h3 className="text-sm text-gray-400 font-bold uppercase tracking-wider mb-4">
                  Essentials
                </h3>
                <div className="grid grid-cols-2 gap-3">
                  {(user as any).job_title && (
                    <div className="flex items-center gap-3 bg-white/5 p-3.5 rounded-2xl border border-white/5">
                      <Briefcase size={20} className="text-cyan-400" />
                      <span className="text-sm font-medium">{(user as any).job_title}</span>
                    </div>
                  )}
                  {(user as any).education && (
                    <div className="flex items-center gap-3 bg-white/5 p-3.5 rounded-2xl border border-white/5">
                      <GraduationCap size={20} className="text-purple-400" />
                      <span className="text-sm font-medium">{(user as any).education}</span>
                    </div>
                  )}
                  {(user as any).height && (
                    <div className="flex items-center gap-3 bg-white/5 p-3.5 rounded-2xl border border-white/5">
                      <Ruler size={20} className="text-pink-400" />
                      <span className="text-sm font-medium">{(user as any).height}</span>
                    </div>
                  )}
                  {(user as any).zodiac_sign && (
                    <div className="flex items-center gap-3 bg-white/5 p-3.5 rounded-2xl border border-white/5">
                      <Sparkles size={20} className="text-yellow-400" />
                      <span className="text-sm font-medium">{(user as any).zodiac_sign}</span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {Array.isArray((user as any).interests) && (user as any).interests.length > 0 && (
              <div>
                <h3 className="text-sm text-gray-400 font-bold uppercase tracking-wider mb-4">
                  Interests
                </h3>
                <div className="flex flex-wrap gap-2.5">
                  {(user as any).interests.map((item: string) => (
                    <span key={item} className="px-4 py-2 bg-white/10 rounded-full text-sm font-medium">
                      {item}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {(user as any).romantic_prompt && (
              <div className="bg-gradient-to-br from-indigo-900/30 to-purple-900/30 border border-purple-500/20 rounded-3xl p-6 relative overflow-hidden">
                <span className="text-xs text-purple-400 font-bold uppercase tracking-widest mb-3 block">
                  The most romantic thing...
                </span>
                <p className="text-xl font-medium leading-relaxed">
                  {(user as any).romantic_prompt}
                </p>
              </div>
            )}
          </div>
        </motion.div>
      </AnimatePresence>

      {/* 3. FIXED FLOATING ACTION BUTTONS (X = Free Skip, Spark = 1 Coin, Love = Free Request) */}
      <div className="fixed bottom-8 left-0 right-0 flex items-center justify-center gap-5 px-6 z-[99999] pointer-events-none">
        <motion.button
          whileTap={{ scale: 0.85 }}
          onClick={handleSkip}
          className="pointer-events-auto w-[64px] h-[64px] rounded-full bg-slate-900/90 backdrop-blur-2xl border-2 border-white/10 flex items-center justify-center text-gray-400 shadow-[0_10px_40px_rgba(0,0,0,0.6)] hover:bg-slate-800 hover:text-white hover:border-white/30 transition-all"
          title="Next Profile"
        >
          <X size={30} strokeWidth={2.5} />
        </motion.button>

        <motion.button
          whileTap={{ scale: 0.85 }}
          onClick={handleSpark}
          disabled={isSending}
          title="Send Priority Spark (1 Coin)"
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
            onClick={() => onChat(user)}
            className="pointer-events-auto px-7 h-[68px] rounded-full bg-gradient-to-r from-emerald-500 to-teal-600 flex items-center justify-center gap-2.5 text-white font-black text-base shadow-[0_10px_50px_rgba(16,185,129,0.5)] border-2 border-emerald-400 hover:scale-105 transition-transform"
          >
            <MessageCircle size={24} />
            <span>Open Chat</span>
          </motion.button>
        ) : isRequestSent ? (
          <motion.button
            disabled
            className="pointer-events-auto px-7 h-[68px] rounded-full bg-rose-500/20 backdrop-blur-2xl border-2 border-rose-500/40 flex items-center justify-center gap-2.5 text-rose-300 font-black text-base shadow-[0_10px_40px_rgba(244,63,94,0.25)] cursor-default"
          >
            <Check size={22} strokeWidth={3} />
            <span>Request Sent</span>
          </motion.button>
        ) : (
          <motion.button
            whileTap={{ scale: 0.85 }}
            onClick={handleLove}
            disabled={isSending}
            className="pointer-events-auto w-[76px] h-[76px] rounded-full bg-gradient-to-br from-rose-500 to-red-600 flex items-center justify-center text-white shadow-[0_10px_50px_rgba(244,63,94,0.7)] border-2 border-rose-400 hover:scale-105 transition-transform disabled:opacity-60"
            title="Send Love Request"
          >
            <Heart size={36} fill="currentColor" strokeWidth={2.5} />
          </motion.button>
        )}
      </div>
    </div>
  );

  if (typeof document === 'undefined') return null;
  return createPortal(profileOverlay, document.body);
}
