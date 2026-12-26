'use client';

import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { createPortal } from 'react-dom';
import { supabase } from '../../utils/supabase';
import { authFetch } from '../../utils/authFetch';
import { useAuth } from '../../context/AuthContext';
import { useWallet } from '../../context/WalletContext';
import { X, ExternalLink, LogOut, Trash2, ArrowLeft, Mail, MessageCircle, ChevronRight, Lock, ShieldCheck, Navigation, MapPin, Loader2 } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { subscribeToPush } from '../../lib/push';
import { Pillar1PayoutModal } from '../wallet/Pillar1PayoutModal';
import { AccountCredentialsCard } from '../auth/ActivatedCredentialsBanner';
import FacialVerification from './FacialVerification';
import { ADULT_OPEN_MAX, TIER_RANGE, clampAgeRange, tierForDob, tierLabel } from '../../lib/ageTier';
import { countryLabel } from '../../lib/countryDisplay';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  userProfile: any;
  onProfileUpdated?: () => void;
}

export default function SettingsModal({ isOpen, onClose, userProfile, onProfileUpdated }: SettingsModalProps) {
  const { user } = useAuth();
  const { isPremium, openCoinStore } = useWallet();
  const [ghostMode, setGhostMode] = useState(false);
  const [hapticFeedback, setHapticFeedback] = useState(true);
  const [pushNotifications, setPushNotifications] = useState(true);
  const [preferredGender, setPreferredGender] = useState<'female' | 'male' | 'all'>('all');
  const [preferredScope, setPreferredScope] = useState<'country_only' | 'country_first' | 'region' | 'worldwide'>('country_first');
  const [allowLocationFind, setAllowLocationFind] = useState(true);
  const [minAge, setMinAge] = useState(18);
  const [maxAge, setMaxAge] = useState(45);
  const [isSavingP1, setIsSavingP1] = useState(false);
  const [isGpsBusy, setIsGpsBusy] = useState(false);
  const [showFaceModal, setShowFaceModal] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showBlockedUsers, setShowBlockedUsers] = useState(false);
  const [blockedUsers, setBlockedUsers] = useState<any[]>([]);
  const [isLoadingBlocked, setIsLoadingBlocked] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [showPayoutModal, setShowPayoutModal] = useState(false);
  const [mounted, setMounted] = useState(false);

  const userTier =
    userProfile?.age_tier === 'teen' || userProfile?.age_tier === 'adult'
      ? userProfile.age_tier
      : tierForDob(userProfile?.date_of_birth);
  const tierBounds = userTier ? TIER_RANGE[userTier] : TIER_RANGE.adult;

  useEffect(() => {
    setMounted(true);
    // Lock background scrolling while Settings is open
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = 'unset';
    };
  }, []);

  useEffect(() => {
    if (userProfile) {
      setGhostMode(userProfile.ghost_mode ?? false);
      setHapticFeedback(userProfile.haptic_feedback ?? true);
      setPushNotifications(userProfile.push_notifications ?? true);
      setPreferredGender(
        userProfile.preferred_gender === 'female' || userProfile.preferred_gender === 'male'
          ? userProfile.preferred_gender
          : 'all'
      );
      setPreferredScope(
        ['country_only', 'country_first', 'region', 'worldwide'].includes(userProfile.preferred_region_scope)
          ? userProfile.preferred_region_scope
          : 'country_first'
      );
      setAllowLocationFind(userTier === 'teen' ? false : userProfile.allow_location_find !== false);
      const effectiveTier = userTier || 'adult';
      const clamped = clampAgeRange(
        effectiveTier,
        userProfile.preferred_age_min ?? userProfile.min_age ?? TIER_RANGE[effectiveTier].min,
        userProfile.preferred_age_max ?? userProfile.max_age ?? (effectiveTier === 'adult' ? 45 : 17)
      );
      setMinAge(clamped.min);
      setMaxAge(clamped.max);
    }
  }, [userProfile, userTier]);

  const savePillar1Settings = async (patch: Record<string, any>) => {
    if (!userTier) {
      toast.error('Please finish Global Chat setup (date of birth) first.');
      return;
    }
    setIsSavingP1(true);
    try {
      const res = await authFetch('/api/pillar1/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        toast.error(data?.error || 'Could not update preference.');
        return;
      }
      toast.success('Preferences saved');
      if (onProfileUpdated) onProfileUpdated();
    } catch (err: any) {
      toast.error(err?.message || 'Could not update preference.');
    } finally {
      setIsSavingP1(false);
    }
  };

  const handleVerifyPreciseArea = () => {
    if (userTier === 'teen') return;
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      toast.error('GPS is unavailable on this browser.');
      return;
    }
    setIsGpsBusy(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
          const res = await authFetch('/api/geo/sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              timezone,
              gps: {
                lat: pos.coords.latitude,
                lon: pos.coords.longitude,
                accuracy: pos.coords.accuracy,
              },
            }),
          });
          const data = await res.json().catch(() => null);
          if (res.ok && data?.success) {
            toast.success('Precise area verified');
            if (onProfileUpdated) onProfileUpdated();
          } else {
            toast.error(data?.error || 'Could not verify area.');
          }
        } catch {
          toast.error('Could not verify area.');
        } finally {
          setIsGpsBusy(false);
        }
      },
      () => {
        setIsGpsBusy(false);
        toast.error('Location permission denied.');
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
    );
  };

  const triggerHaptic = () => {
    if (hapticFeedback && typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate(15);
    }
  };

  const handleToggleGhostMode = async () => {
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate(15);
    }
    const newValue = !ghostMode;
    if (newValue && !isPremium) {
      toast('👻 Invisible Ghost Browse Mode is a Premium VIP exclusive!', { icon: '👑' });
      openCoinStore({
        initialTab: 'UPGRADES',
        highlightedPlan: 'PREMIUM',
        bannerMessage: '👻 Upgrade to Premium VIP to browse invisibly with Ghost Mode!',
      });
      return;
    }
    setGhostMode(newValue);
    setIsUpdating(true);
    try {
      const res = await authFetch('/api/pillar1/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ghost_mode_enabled: newValue }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        if (res.status === 403 || data?.code === 'PREMIUM_REQUIRED') {
          openCoinStore({
            initialTab: 'UPGRADES',
            highlightedPlan: 'PREMIUM',
            bannerMessage: '👻 Invisible Ghost Browse Mode is exclusive to Premium VIP members!',
          });
        } else {
          toast.error(data?.error || 'Failed to update Ghost Mode');
        }
        setGhostMode(!newValue);
        return;
      }
      toast.success(newValue ? '👻 Invisible Ghost Browse Mode enabled' : 'Ghost Mode turned off');
      if (onProfileUpdated) onProfileUpdated();
    } catch {
      toast.error('Failed to update Ghost Mode');
      setGhostMode(!newValue);
    } finally {
      setIsUpdating(false);
    }
  };

  const handleToggleHaptic = async () => {
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate(15);
    }
    const newValue = !hapticFeedback;
    setHapticFeedback(newValue);
    setIsUpdating(true);
    try {
      const { error } = await supabase.from('profiles').update({ haptic_feedback: newValue }).eq('id', userProfile.id);
      if (error) throw error;
      if (onProfileUpdated) onProfileUpdated();
    } catch (error: any) {
      toast.error('Failed to update Haptic Feedback');
      setHapticFeedback(!newValue);
    } finally {
      setIsUpdating(false);
    }
  };

  const handleTogglePushNotifications = async () => {
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate(15);
    }

    if (!pushNotifications && 'Notification' in window) {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        toast.error('Push permission denied by OS.');
        return;
      }
      const isSubscribed = await subscribeToPush();
      if (!isSubscribed) {
         toast.error('Failed to subscribe to Push notifications.');
         return;
      }
    }

    const newValue = !pushNotifications;
    setPushNotifications(newValue);
    setIsUpdating(true);
    try {
      const { error } = await supabase.from('profiles').update({ push_notifications: newValue }).eq('id', userProfile.id);
      if (error) throw error;
      if (onProfileUpdated) onProfileUpdated();
    } catch (error: any) {
      toast.error('Failed to update Push Notifications');
      setPushNotifications(!newValue);
    } finally {
      setIsUpdating(false);
    }
  };

  const handleLogOut = async () => {
    triggerHaptic();
    await supabase.auth.signOut();
    window.location.href = '/';
  };

  const handleDeleteAccount = async () => {
    if (deleteConfirmText !== 'DELETE') return;
    triggerHaptic();
    setIsUpdating(true);

    try {
      const { error: profileError } = await supabase
        .from('profiles')
        .delete()
        .eq('id', userProfile.id);

      if (profileError) throw profileError;

      await supabase.auth.signOut();
      window.location.href = '/';
    } catch (error: any) {
      toast.error('Failed to delete account');
      setIsUpdating(false);
      setShowDeleteConfirm(false);
    }
  };


  const fetchBlockedUsers = async () => {
    setIsLoadingBlocked(true);
    try {
      if (!user) return;
      const mergedMap = new Map<string, any>();

      const [legacyRes, newRes] = await Promise.allSettled([
        supabase
          .from('blocked_users')
          .select(`id, blocked_id, profiles:blocked_id (id, full_name, username, avatar_url)`)
          .eq('blocker_id', user.id),
        supabase
          .from('user_blocks')
          .select('id, blocked_id')
          .eq('blocker_id', user.id),
      ]);

      if (legacyRes.status === 'fulfilled' && legacyRes.value.data) {
        for (const row of legacyRes.value.data) {
          if (row.blocked_id) mergedMap.set(row.blocked_id, row);
        }
      }
      const missingIds: string[] = [];
      if (newRes.status === 'fulfilled' && newRes.value.data) {
        for (const row of newRes.value.data) {
          if (row.blocked_id && !mergedMap.has(row.blocked_id)) {
            mergedMap.set(row.blocked_id, { id: row.id, blocked_id: row.blocked_id, profiles: null });
            missingIds.push(row.blocked_id);
          }
        }
      }
      if (missingIds.length > 0) {
        const { data: profs } = await supabase
          .from('profiles')
          .select('id, full_name, username, avatar_url')
          .in('id', missingIds);
        for (const p of profs || []) {
          const cur = mergedMap.get(p.id);
          if (cur) mergedMap.set(p.id, { ...cur, profiles: p });
        }
      }

      setBlockedUsers(Array.from(mergedMap.values()));
    } catch (error: any) {
      console.error('Failed to fetch blocked users:', error);
    } finally {
      setIsLoadingBlocked(false);
    }
  };

  const handleUnblockUser = async (blockedRowId: string, blockedUserId: string) => {
    try {
      const res = await authFetch('/api/pillar1/safety', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'unblock', targetId: blockedUserId }),
      });
      if (!res.ok) {
        await supabase.from('blocked_users').delete().eq('id', blockedRowId);
      }
      setBlockedUsers((prev) => prev.filter((u) => u.blocked_id !== blockedUserId));
      toast.success('User unblocked successfully');
    } catch (error: any) {
      toast.error('Failed to unblock user');
    }
  };


  if (!isOpen || !mounted) return null;

  return createPortal(
    <div
      className="fixed inset-0 w-[100vw] h-[100vh] bg-[#050505] z-[999999] overflow-y-auto m-0 p-0"
      style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, zIndex: 999999 }}
    >
      <AnimatePresence>
        <motion.div
          initial={{ y: '100%' }}
          animate={{ y: 0 }}
          exit={{ y: '100%' }}
          transition={{ type: 'spring', damping: 25, stiffness: 200 }}
          className="w-full min-h-full pb-24 text-white font-sans relative"
        >
        {/* THE STICKY LUXURY HEADER */}
        <div className="sticky top-0 w-full z-[100000] px-6 py-4 flex items-center justify-between bg-[#050505]/90 backdrop-blur-2xl border-b border-white/5">
          <button
            onClick={onClose}
            className="p-3 rounded-full bg-white/5 hover:bg-white/10 active:scale-95 transition-all text-white flex items-center justify-center"
          >
            <ArrowLeft size={24} />
          </button>
          <h1 className="text-sm font-black tracking-[0.3em] uppercase bg-clip-text text-transparent bg-gradient-to-r from-gray-100 to-gray-500">
            Settings
          </h1>
          <div className="w-[48px]" /> {/* Spacer to perfectly center the title */}
        </div>

        <div className="flex-1 overflow-y-auto space-y-4 pt-4">

          {/* Card A: Account Identity */}
          <div className="mx-4 mb-6 p-5 rounded-[24px] bg-[#0a0a0a]/60 backdrop-blur-2xl border border-white/[0.08] shadow-[0_0_30px_rgba(255,255,255,0.02)]">
            <h3 className="text-xs font-black tracking-[0.2em] text-gray-500 uppercase mb-4">Account Identity</h3>
            <div className="space-y-4">
              <div>
                <label className="text-[10px] font-medium text-gray-500 uppercase tracking-wider">Registered Email</label>
                <div className="text-white font-medium bg-black/40 rounded-xl px-4 py-3 mt-1 border border-white/5 truncate">
                  {user?.email || 'N/A'}
                </div>
              </div>
              <div>
                <label className="text-[10px] font-medium text-gray-500 uppercase tracking-wider">Phone Number</label>
                <div className="text-white font-medium bg-black/40 rounded-xl px-4 py-3 mt-1 border border-white/5 truncate">
                  {userProfile?.phone || 'N/A'}
                </div>
              </div>
              <AccountCredentialsCard
                userId={user?.id || userProfile?.id}
                email={user?.email || userProfile?.email}
                accountPassword={userProfile?.account_password}
              />
            </div>
          </div>

          {/* Card B: Privacy & Preferences */}
          <div className="mx-4 mb-6 p-5 rounded-[24px] bg-[#0a0a0a]/60 backdrop-blur-2xl border border-white/[0.08] shadow-[0_0_30px_rgba(255,255,255,0.02)]">
            <h3 className="text-xs font-black tracking-[0.2em] text-gray-500 uppercase mb-4">Privacy & Preferences</h3>
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-sm font-bold text-white">Ghost Mode</h4>
                  <p className="text-[10px] text-white/50 mt-0.5">Hide your online status</p>
                </div>
                <button
                  disabled={isUpdating}
                  onClick={handleToggleGhostMode}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-all duration-300 focus:outline-none ${ghostMode ? 'bg-gradient-to-r from-fuchsia-600 to-cyan-500 shadow-[0_0_15px_rgba(192,38,211,0.5)]' : 'bg-white/10'}`}
                >
                  <motion.span
                    layout
                    transition={{ type: "spring", stiffness: 700, damping: 30 }}
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-md transition-transform ${ghostMode ? 'translate-x-6' : 'translate-x-1'}`}
                  />
                </button>
              </div>

              <div className="w-full h-px bg-white/5" />

              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-sm font-bold text-white">Haptic Feedback</h4>
                  <p className="text-[10px] text-white/50 mt-0.5">App vibrations and micro-interactions</p>
                </div>
                <button
                  disabled={isUpdating}
                  onClick={handleToggleHaptic}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-all duration-300 focus:outline-none ${hapticFeedback ? 'bg-gradient-to-r from-fuchsia-600 to-cyan-500 shadow-[0_0_15px_rgba(192,38,211,0.5)]' : 'bg-white/10'}`}
                >
                  <motion.span
                    layout
                    transition={{ type: "spring", stiffness: 700, damping: 30 }}
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-md transition-transform ${hapticFeedback ? 'translate-x-6' : 'translate-x-1'}`}
                  />
                </button>
              </div>

              <div className="w-full h-px bg-white/5" />

              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-sm font-bold text-white">Push Notifications</h4>
                  <p className="text-[10px] text-white/50 mt-0.5">Status & message alerts</p>
                </div>
                <button
                  disabled={isUpdating}
                  onClick={handleTogglePushNotifications}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-all duration-300 focus:outline-none ${pushNotifications ? 'bg-gradient-to-r from-fuchsia-600 to-cyan-500 shadow-[0_0_15px_rgba(192,38,211,0.5)]' : 'bg-white/10'}`}
                >
                  <motion.span
                    layout
                    transition={{ type: "spring", stiffness: 700, damping: 30 }}
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-md transition-transform ${pushNotifications ? 'translate-x-6' : 'translate-x-1'}`}
                  />
                </button>
              </div>

              <div className="w-full h-px bg-white/5" />

              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-sm font-bold text-white">Blocked Users</h4>
                  <p className="text-[10px] text-white/50 mt-0.5">Manage users you have blocked</p>
                </div>
                <button
                  onClick={() => {
                    fetchBlockedUsers();
                    setShowBlockedUsers(true);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 transition-colors text-xs font-bold"
                >
                  Manage
                </button>
              </div>

            </div>
          </div>

          {/* Card C: Legal & Community */}
          <div className="mx-4 mb-6 p-5 rounded-[24px] bg-[#0a0a0a]/60 backdrop-blur-2xl border border-white/[0.08] shadow-[0_0_30px_rgba(255,255,255,0.02)]">
            <h3 className="text-xs font-black tracking-[0.2em] text-gray-500 uppercase mb-4">Legal & Community</h3>
            <div>
               <h4 className="text-sm font-bold text-white mb-2">Rules & Regulations</h4>
               <p className="text-xs text-white/60 mb-4 leading-relaxed">
                 By using HorPal, you agree to adhere to our community standards, fostering a safe and respectful environment.
               </p>
               <a
                 href="https://drive.google.com/drive/folders/1ucsTJMPzgUVWj5dqeSyyBAgXVpWztXT6"
                 target="_blank"
                 rel="noopener noreferrer"
                 className="flex items-center justify-center space-x-2 w-full py-3 bg-white/10 hover:bg-white/20 border border-white/10 rounded-xl transition-colors font-medium text-sm text-white"
               >
                 <span>Learn More</span>
                 <ExternalLink size={14} />
               </a>
            </div>
          </div>

          {/* Pillar 1 Discovery & Safe-Space Preferences */}
          <div className="mx-4 mb-6 p-5 rounded-[24px] bg-[#0a0a0a]/60 backdrop-blur-2xl border border-white/[0.08] shadow-[0_0_30px_rgba(255,255,255,0.02)] space-y-5">
            <h3 className="text-xs font-black tracking-[0.2em] text-gray-500 uppercase">Discovery &amp; Safety</h3>

            {/* Interested In */}
            <div>
              <h4 className="text-sm font-bold text-white mb-2">Interested In</h4>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { value: 'female' as const, label: 'Women' },
                  { value: 'male' as const, label: 'Men' },
                  { value: 'all' as const, label: 'Everyone' },
                ].map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={isSavingP1}
                    onClick={() => {
                      setPreferredGender(opt.value);
                      void savePillar1Settings({ preferred_gender: opt.value });
                    }}
                    className={`py-2.5 rounded-xl text-xs font-bold border transition-all ${
                      preferredGender === opt.value
                        ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                        : 'bg-white/5 border-white/10 text-white/70 hover:bg-white/10'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Tier-Clamped Age Range */}
            <div>
              <div className="flex justify-between items-center mb-1">
                <h4 className="text-sm font-bold text-white">Age Range</h4>
                <span className="text-xs font-bold text-emerald-300">
                  {minAge} – {userTier === 'adult' && maxAge >= ADULT_OPEN_MAX ? `${ADULT_OPEN_MAX}+` : maxAge}
                </span>
              </div>
              <p className="text-[10px] text-white/50 mb-4">
                {userTier === 'teen'
                  ? 'Locked to Teen Safe-Space (13–17)'
                  : 'Locked to Adult Community (18+)'}
              </p>
              <div className="grid grid-cols-2 gap-3 mb-3">
                <div className="bg-black/50 border border-white/10 rounded-xl p-3">
                  <div className="flex justify-between text-[10px] text-neutral-400 mb-1">
                    <span>Min</span>
                    <span className="text-white font-bold">{minAge}</span>
                  </div>
                  <input
                    type="range"
                    min={tierBounds.min}
                    max={tierBounds.max}
                    value={Math.min(tierBounds.max, Math.max(tierBounds.min, minAge))}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setMinAge(val);
                      if (val > maxAge) setMaxAge(val);
                      triggerHaptic();
                    }}
                    className="w-full accent-fuchsia-500"
                  />
                </div>
                <div className="bg-black/50 border border-white/10 rounded-xl p-3">
                  <div className="flex justify-between text-[10px] text-neutral-400 mb-1">
                    <span>Max</span>
                    <span className="text-white font-bold">
                      {userTier === 'adult' && maxAge >= ADULT_OPEN_MAX ? `${ADULT_OPEN_MAX}+` : maxAge}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={tierBounds.min}
                    max={tierBounds.max}
                    value={Math.min(tierBounds.max, Math.max(tierBounds.min, maxAge))}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setMaxAge(val);
                      if (val < minAge) setMinAge(val);
                      triggerHaptic();
                    }}
                    className="w-full accent-cyan-500"
                  />
                </div>
              </div>
              <button
                type="button"
                disabled={isSavingP1}
                onClick={() =>
                  void savePillar1Settings({
                    preferred_age_min: minAge,
                    preferred_age_max: maxAge,
                  })
                }
                className="w-full py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold text-white disabled:opacity-50"
              >
                {isSavingP1 ? 'Saving...' : 'Save Age Range'}
              </button>
            </div>

            {/* Discovery Scope */}
            <div>
              <h4 className="text-sm font-bold text-white mb-2">Discovery Scope</h4>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { value: 'country_only' as const, label: 'My Country Only' },
                  { value: 'country_first' as const, label: 'My Country First' },
                  { value: 'region' as const, label: 'My Region' },
                  { value: 'worldwide' as const, label: 'Worldwide' },
                ].map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={isSavingP1}
                    onClick={() => {
                      setPreferredScope(opt.value);
                      void savePillar1Settings({ preferred_region_scope: opt.value });
                    }}
                    className={`py-2.5 px-2 rounded-xl text-[11px] font-bold border transition-all ${
                      preferredScope === opt.value
                        ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                        : 'bg-white/5 border-white/10 text-white/70 hover:bg-white/10'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Allow Location Find (Adults only) */}
            <div className="flex items-center justify-between pt-3 border-t border-white/10 gap-3">
              <div>
                <h4 className="text-sm font-bold text-white">Allow Location Find</h4>
                <p className="text-[10px] text-white/50 mt-0.5">
                  {userTier === 'teen'
                    ? 'Automatically disabled for 13–17 Safe-Space accounts.'
                    : 'Lets 18+ members unlock your approximate city/region with coins.'}
                </p>
              </div>
              {userTier === 'teen' ? (
                <span className="px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-500/30 text-[10px] font-bold text-amber-300 shrink-0">
                  Locked Off
                </span>
              ) : (
                <button
                  type="button"
                  disabled={isSavingP1}
                  onClick={() => {
                    const next = !allowLocationFind;
                    setAllowLocationFind(next);
                    void savePillar1Settings({ allow_location_find: next });
                  }}
                  className={`w-12 h-6 rounded-full transition-colors relative shrink-0 ${
                    allowLocationFind ? 'bg-emerald-500' : 'bg-white/15'
                  }`}
                >
                  <span
                    className={`absolute top-1 w-4 h-4 rounded-full bg-white transition-all ${
                      allowLocationFind ? 'left-7' : 'left-1'
                    }`}
                  />
                </button>
              )}
            </div>

            {/* Verified Read-Only Identity & Location */}
            <div className="pt-3 border-t border-white/10 space-y-2.5 text-xs">
              <div className="flex items-center justify-between text-white/80">
                <span className="flex items-center gap-1.5 text-white/50">
                  <Lock size={12} /> Date of Birth
                </span>
                <span className="font-mono font-bold">
                  {userProfile?.date_of_birth ? String(userProfile.date_of_birth).slice(0, 10) : 'Not set'}{' '}
                  ({tierLabel(userTier)})
                </span>
              </div>
              <div className="flex items-center justify-between text-white/80 gap-2">
                <span className="flex items-center gap-1.5 text-white/50 shrink-0">
                  <MapPin size={12} /> Verified Location
                </span>
                <span className="font-bold text-right">
                  {userProfile?.country_code
                    ? `${userTier !== 'teen' && userProfile?.city ? `${userProfile.city}, ` : ''}${countryLabel(
                        userProfile.country_code,
                        userProfile.country_name
                      )}`
                    : userProfile?.location || 'Auto-detecting...'}
                </span>
              </div>
              {userTier !== 'teen' && (
                <button
                  type="button"
                  disabled={isGpsBusy}
                  onClick={handleVerifyPreciseArea}
                  className="text-[11px] font-bold text-cyan-300 hover:text-cyan-200 flex items-center gap-1.5"
                >
                  {isGpsBusy ? <Loader2 size={12} className="animate-spin" /> : <Navigation size={12} />}
                  <span>{isGpsBusy ? 'Verifying precise area...' : 'Verify Precise Area (Optional GPS)'}</span>
                </button>
              )}

              <div className="flex items-center justify-between pt-2 border-t border-white/10">
                <span className="flex items-center gap-1.5 text-white/50">
                  <ShieldCheck size={13} /> Face Verification
                </span>
                <div className="flex items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                      userProfile?.is_face_verified
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                        : userProfile?.face_verification_status === 'pending_review'
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                        : 'bg-white/10 text-gray-300 border border-white/15'
                    }`}
                  >
                    {userProfile?.is_face_verified
                      ? '✓ Verified'
                      : userProfile?.face_verification_status === 'pending_review'
                      ? 'Pending Review'
                      : 'Unverified'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowFaceModal(true)}
                    className="px-2.5 py-1 rounded-lg bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 text-[10px] font-bold"
                  >
                    {userProfile?.is_face_verified ? 'Re-scan' : 'Verify'}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Elite Concierge */}
          <div className="mx-4 mb-6 p-5 rounded-[24px] bg-[#0a0a0a]/60 backdrop-blur-2xl border border-white/[0.08] shadow-[0_0_30px_rgba(255,255,255,0.02)]">
            <h3 className="text-xs font-black tracking-[0.2em] text-gray-500 uppercase mb-4">24/7 Concierge</h3>
            <div className="space-y-4">
              <a
                href="mailto:horpalservice@gmail.com"
                className="flex items-center justify-between w-full p-4 bg-[#111] hover:bg-[#1a1a1a] border border-white/5 rounded-xl transition-all group"
              >
                <div className="flex items-center space-x-3">
                  <div className="w-10 h-10 rounded-full bg-white/5 flex items-center justify-center group-hover:bg-white/10 transition-colors">
                    <Mail className="w-5 h-5 text-white/70" />
                  </div>
                  <div className="text-left">
                    <h4 className="text-sm font-bold text-white">Email Support</h4>
                    <p className="text-[10px] text-white/50">horpalservice@gmail.com</p>
                  </div>
                </div>
                <ExternalLink size={16} className="text-white/30 group-hover:text-white/70 transition-colors" />
              </a>

              <a
                href="https://wa.me/233534671381"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between w-full p-4 bg-[#111] hover:bg-[#1a1a1a] border border-[#25D366]/20 hover:border-[#25D366]/40 rounded-xl transition-all group relative overflow-hidden"
              >
                <div className="absolute inset-0 bg-gradient-to-r from-[#25D366]/10 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
                <div className="flex items-center space-x-3 relative z-10">
                  <div className="w-10 h-10 rounded-full bg-[#25D366]/10 flex items-center justify-center group-hover:bg-[#25D366]/20 transition-colors">
                    <MessageCircle className="w-5 h-5 text-[#25D366]" />
                  </div>
                  <div className="text-left">
                    <h4 className="text-sm font-bold text-white">WhatsApp VIP Line</h4>
                    <p className="text-[10px] text-[#25D366]/70">Fastest response time</p>
                  </div>
                </div>
                <ExternalLink size={16} className="text-white/30 group-hover:text-[#25D366] transition-colors relative z-10" />
              </a>
            </div>
          </div>

          {/* Card D: The Danger Zone */}
          <div className="mx-4 mb-4 p-5 rounded-[24px] bg-[#0a0a0a]/60 backdrop-blur-2xl border border-white/[0.08] shadow-[0_0_30px_rgba(255,255,255,0.02)]">
            <h3 className="text-xs font-black tracking-[0.2em] text-gray-500 uppercase mb-4">The Danger Zone</h3>
            <div className="space-y-4">
              <button
                onClick={handleLogOut}
                className="w-full flex items-center justify-center gap-2 py-4 rounded-xl bg-white/5 border border-white/10 text-white hover:bg-white/10 transition-all font-bold tracking-wide"
              >
                <LogOut size={16} />
                <span>Log Out</span>
              </button>

              <button
                onClick={() => setShowDeleteConfirm(true)}
                className="w-full flex items-center justify-center gap-2 py-4 mt-3 rounded-xl bg-red-950/20 border border-red-900/50 text-red-500 hover:bg-red-900/40 hover:shadow-[0_0_20px_rgba(220,38,38,0.2)] transition-all font-bold tracking-wide"
              >
                <Trash2 size={16} />
                <span>Delete Account</span>
              </button>
            </div>
          </div>

          {/* Discreet Pillar 1 Payout Row at the very bottom of Settings */}
          <div className="mx-4 pt-2 pb-10">
            <button
              type="button"
              onClick={() => {
                triggerHaptic();
                setShowPayoutModal(true);
              }}
              className="w-full flex items-center justify-between px-4 py-3 rounded-xl bg-white/[0.02] hover:bg-white/[0.05] border border-white/[0.05] text-white/45 hover:text-white/75 transition-colors text-xs font-medium tracking-wide"
            >
              <span>Payout</span>
              <ChevronRight size={14} className="text-white/30" />
            </button>
          </div>
        </div>

        {/* Pillar 1 Coin Payout Modal */}
        <Pillar1PayoutModal
          isOpen={showPayoutModal}
          onClose={() => setShowPayoutModal(false)}
        />

        {/* Blocked Users Modal */}
        <AnimatePresence>
          {showBlockedUsers && (
            <motion.div
              initial={{ opacity: 0, x: '100%' }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: '100%' }}
              transition={{ type: 'spring', damping: 28, stiffness: 220 }}
              className="absolute inset-0 z-[105] bg-black/95 backdrop-blur-xl flex flex-col"
            >
              <div className="flex items-center justify-between p-4 border-b border-white/10 bg-zinc-900/50">
                <h2 className="text-xl font-bold tracking-tight text-white">Blocked Users</h2>
                <button
                  onClick={() => setShowBlockedUsers(false)}
                  className="p-2 rounded-full bg-white/10 hover:bg-white/20 transition-colors text-white"
                >
                  <X size={20} />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {isLoadingBlocked ? (
                  <div className="flex justify-center p-8 text-white/50">Loading...</div>
                ) : blockedUsers.length === 0 ? (
                  <div className="flex flex-col items-center justify-center p-8 text-center text-white/50">
                    <p>No blocked users.</p>
                  </div>
                ) : (
                  blockedUsers.map(bUser => {
                    const prof = Array.isArray(bUser.profiles) ? bUser.profiles[0] : bUser.profiles;
                    const name = prof?.full_name || prof?.username || 'Unknown User';
                    const avatar = prof?.avatar_url;

                    return (
                      <div key={bUser.id} className="flex items-center justify-between p-3 bg-white/5 border border-white/10 rounded-xl">
                        <div className="flex items-center space-x-3">
                          <div className="w-10 h-10 rounded-full bg-zinc-800 flex items-center justify-center overflow-hidden">
                            {avatar ? (
                              <img src={avatar} alt={name} className="w-full h-full object-cover" />
                            ) : (
                              <span className="text-white text-sm font-bold">{name.charAt(0)}</span>
                            )}
                          </div>
                          <span className="text-white font-medium">{name}</span>
                        </div>
                        <button
                          onClick={() => handleUnblockUser(bUser.id, bUser.blocked_id)}
                          className="px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-400 border border-rose-500/30 text-xs font-bold transition-colors"
                        >
                          Unblock
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {showDeleteConfirm && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-[110] bg-black/90 backdrop-blur-xl flex items-center justify-center p-4"
            >
               <motion.div
                 initial={{ scale: 0.9, y: 20 }}
                 animate={{ scale: 1, y: 0 }}
                 exit={{ scale: 0.9, y: 20 }}
                 transition={{ type: 'spring', damping: 25, stiffness: 300 }}
                 className="bg-zinc-900 border border-rose-500/50 rounded-3xl p-6 w-full max-w-sm shadow-[0_0_50px_rgba(225,29,72,0.3)] text-center relative"
               >
                 <div className="w-16 h-16 bg-rose-500/20 rounded-full flex items-center justify-center mx-auto mb-4 border border-rose-500/30">
                    <Trash2 className="w-8 h-8 text-rose-500" />
                 </div>
                 <h3 className="text-xl font-bold text-white mb-2">Are you sure?</h3>
                 <p className="text-sm text-gray-400 mb-6 leading-relaxed">
                   This action is permanent and will destroy all your coins, chats, and statuses.
                 </p>
                 <div className="space-y-4">
                   <input
                     type="text"
                     placeholder='Type "DELETE" to confirm'
                     value={deleteConfirmText}
                     onChange={(e) => setDeleteConfirmText(e.target.value)}
                     className="w-full bg-black/50 border border-white/10 rounded-xl px-4 py-3 text-center text-white font-mono tracking-widest focus:outline-none focus:border-rose-500/50"
                   />
                   <motion.button
                     whileTap={{ scale: 0.96 }}
                     onClick={handleDeleteAccount}
                     disabled={deleteConfirmText !== 'DELETE' || isUpdating}
                     className="w-full py-3 bg-rose-600 hover:bg-rose-500 disabled:opacity-50 disabled:bg-rose-900/50 text-white rounded-xl font-bold transition-colors"
                   >
                     {isUpdating ? 'Deleting...' : 'Permanently Delete'}
                   </motion.button>
                   <button
                     onClick={() => {
                        setShowDeleteConfirm(false);
                        setDeleteConfirmText('');
                     }}
                     className="w-full py-3 text-gray-400 hover:text-white font-medium transition-colors"
                   >
                     Cancel
                   </button>
                 </div>
               </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

      </motion.div>
    </AnimatePresence>
      {showFaceModal && (
        <FacialVerification
          allowSkip={true}
          onCancel={() => setShowFaceModal(false)}
          onComplete={() => {
            setShowFaceModal(false);
            if (onProfileUpdated) onProfileUpdated();
          }}
        />
      )}
    </div>,
    document.body
  );
}
