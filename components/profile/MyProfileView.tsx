'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../utils/supabase';
import { authFetch } from '../../utils/authFetch';
import { toast } from 'react-hot-toast';
import { motion, AnimatePresence } from 'framer-motion';
import {
  MapPin,
  Briefcase,
  GraduationCap,
  Sparkles,
  MessageSquare,
  Globe,
  X,
  Settings,
  Heart,
  Flame,
  Crown,
  Compass,
  Star,
  Quote,
  Check,
  ShieldCheck,
  ChevronLeft,
  Lock,
  Loader2,
} from 'lucide-react';
import SettingsModal from './SettingsModal';
import VerifiedTick from '../ui/VerifiedTick';
import FacialVerification from './FacialVerification';
import { PhoneSessionHeaderBar, signOutToSwitchAccount } from '../auth/PillarAuditBanner';
import { AccountCredentialsCard } from '../auth/ActivatedCredentialsBanner';
import {
  deleteProfilePhotoSlot,
  extractProfilePhotos,
  persistProfilePhotos,
  pickFreeSlotIndex,
  uploadProfilePhotoSlot,
} from '../../utils/profilePhotos';
import { calcAge } from '../../lib/ageTier';
import { countryLabel } from '../../lib/countryDisplay';
import ProfileCompletenessBar from './ProfileCompletenessBar';
import VoiceBioRecorder from './VoiceBioRecorder';
import VoiceBioPill from './VoiceBioPill';
import AiProfileGeneratorModal from './AiProfileGeneratorModal';

const USERNAME_RE = /^[a-z0-9_.]{3,24}$/;

interface UserProfile {
  name: string;
  age: number;
  isVerified: boolean;
  location?: string;
  liveLocation?: string;
  bio?: string;
  publicImages: string[];
  zodiac?: string;
  job?: string;
  education?: string;
  height?: string;
  familyPlans?: string;
  communicationStyle?: string;
  loveStyle?: string;
  languages?: string[];
  intent?: string;
  tier?: string;
  ghost_mode?: boolean;
  is_location_active?: boolean;
  location_city?: string;
  location_country?: string;
  gender?: string;
  hobbies?: string;
  vibe?: string;
  prompt_1_q?: string;
  prompt_1_a?: string;
  prompt_2_q?: string;
  prompt_2_a?: string;
  prompt_3_q?: string;
  prompt_3_a?: string;
}

export default function MyProfileView({
  profile: initialProfileProp,
  onEditClick,
  onProfileUpdated,
  onOpenAiProfile,
}: {
  profile: any;
  onEditClick?: () => void;
  onProfileUpdated?: (updatedProfile?: any) => void;
  onOpenAiProfile?: () => void;
}) {
  const router = useRouter();
  const { user, refreshEntitlements } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);

  // LIVE DATABASE TRUTH STATE
  const [liveProfile, setLiveProfile] = useState<any>(initialProfileProp);
  const [localImages, setLocalImages] = useState<string[]>([]);
  const [editForm, setEditForm] = useState<any>({});
  const [usernameError, setUsernameError] = useState<string | null>(null);

  // UI STATE
  const [fullscreenImage, setFullscreenImage] = useState<string | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [showAiProfileModal, setShowAiProfileModal] = useState(false);
  const [selectedSlotIndex, setSelectedSlotIndex] = useState<number | null>(null);

  useEffect(() => {
    const onProfileUpdatedEvent = (e: Event) => {
      const detail = (e as CustomEvent)?.detail || {};
      const nextAvatar = detail?.avatar_url || detail?.avatarUrl || detail?.profile?.avatar_url;
      if (typeof nextAvatar === 'string' && nextAvatar.trim()) {
        setLocalImages((prev) => [nextAvatar, ...prev.filter((u) => u !== nextAvatar)].slice(0, 6));
      }
      setLiveProfile((prev: any) => ({
        ...(prev || {}),
        ...(detail?.profile || {}),
        ...(typeof nextAvatar === 'string' && nextAvatar.trim()
          ? { avatar_url: nextAvatar, avatarUrl: nextAvatar }
          : {}),
        ...(detail?.voice_bio_url !== undefined ? { voice_bio_url: detail.voice_bio_url } : {}),
        ...(detail?.has_created_ai_profile !== undefined
          ? { has_created_ai_profile: detail.has_created_ai_profile }
          : {}),
      }));
    };
    window.addEventListener('horpal:profile-updated', onProfileUpdatedEvent);
    return () => window.removeEventListener('horpal:profile-updated', onProfileUpdatedEvent);
  }, []);
  const [isUploading, setIsUploading] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [showVerificationModal, setShowVerificationModal] = useState(false);
  const [completenessRefreshKey, setCompletenessRefreshKey] = useState(0);

  // Feature 5: 1-Tap AI Bio Polisher (Executive / Warm / Witty, max 5/day)
  const [polishingBio, setPolishingBio] = useState(false);
  const [bioOptions, setBioOptions] = useState<
    { style: string; label: string; text: string }[]
  >([]);
  const [bioRemainingToday, setBioRemainingToday] = useState<number | null>(null);

  const handlePolishBio = async () => {
    if (polishingBio) return;
    setPolishingBio(true);
    try {
      const res = await authFetch('/api/profile/polish-bio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bio: String(editForm.bio ?? liveProfile?.bio ?? '').slice(0, 600),
          hobbies: String(editForm.hobbies ?? liveProfile?.hobbies ?? '').slice(0, 240),
          jobTitle: String(editForm.job_title ?? liveProfile?.job_title ?? '').slice(0, 120),
          vibe: String(editForm.vibe ?? liveProfile?.vibe ?? '').slice(0, 120),
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.status === 429) {
        setBioRemainingToday(0);
        toast.error(data?.error || 'Daily AI Bio Polish limit reached (5/day). Try again tomorrow!');
        return;
      }
      if (!res.ok || !data?.success || !Array.isArray(data.options)) {
        toast.error(data?.error || 'Could not polish bio right now. Please try again.');
        return;
      }
      setBioOptions(data.options);
      if (typeof data.remainingToday === 'number') {
        setBioRemainingToday(data.remainingToday);
      }
    } catch {
      toast.error('Could not reach HorPal AI right now.');
    } finally {
      setPolishingBio(false);
    }
  };

  // 1. FORCE DIRECT DATABASE FETCH ON MOUNT
  useEffect(() => {
    let isMounted = true;
    const fetchFreshProfile = async () => {
      if (!user) return;
      try {
        const { data, error } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', user.id)
          .single();

        if (error) throw error;
        if (data && isMounted) {
          setLiveProfile(data);
          setLocalImages(extractProfilePhotos(data));
        }
      } catch (err) {
        console.error('Failed to fetch fresh profile data:', err);
      }
    };

    fetchFreshProfile();
    return () => {
      isMounted = false;
    };
  }, [user]);

  // 2. POPULATE EDIT FORM ONLY FROM LIVE DATA (location is read-only / auto-detected)
  useEffect(() => {
    if (isEditing && liveProfile) {
      const rawGender = String(liveProfile.gender || '').toLowerCase();
      const normGender =
        rawGender === 'female' || rawGender === 'woman'
          ? 'female'
          : rawGender === 'male' || rawGender === 'man'
          ? 'male'
          : rawGender
          ? 'other'
          : '';
      setUsernameError(null);
      setEditForm({
        username: String(liveProfile.username || '').replace(/^@+/, '').trim().toLowerCase(),
        full_name: liveProfile.full_name || '',
        bio: liveProfile.bio || '',
        gender: normGender,
        intent: liveProfile.intent || '',
        vibe: liveProfile.vibe || '',
        zodiac_sign: liveProfile.zodiac_sign || liveProfile.zodiac || '',
        education_level: liveProfile.education_level || liveProfile.education || '',
        job_title: liveProfile.job_title || liveProfile.job || '',
        hobbies: liveProfile.hobbies || '',
        communication_style: liveProfile.communication_style || '',
        prompt_1_q: liveProfile.prompt_1_q || '',
        prompt_1_a: liveProfile.prompt_1_a || '',
        prompt_2_q: liveProfile.prompt_2_q || '',
        prompt_2_a: liveProfile.prompt_2_a || '',
        prompt_3_q: liveProfile.prompt_3_q || '',
        prompt_3_a: liveProfile.prompt_3_a || ''
      });
    }
  }, [isEditing, liveProfile]);

  // 3. PERMANENT PROFILE SAVE VIA AUTHENTICATED /api/profile (validates unique @username + refreshes globally)
  const handleSaveProfile = async () => {
    if (!user || isSaving) return;
    setUsernameError(null);

    const rawUsername = String(editForm.username ?? '').replace(/^@+/, '').trim().toLowerCase();
    if (rawUsername && !USERNAME_RE.test(rawUsername)) {
      const msg = 'Username must be 3–24 characters using only letters, numbers, underscores (_) or periods (.).';
      setUsernameError(msg);
      toast.error(msg);
      return;
    }

    setIsSaving(true);
    try {
      const cleanPhotos = localImages.filter((url) => Boolean(url && url.trim())).slice(0, 6);
      const payload: Record<string, any> = {
        full_name: String(editForm.full_name ?? '').trim(),
        bio: editForm.bio ?? '',
        intent: editForm.intent ?? '',
        vibe: editForm.vibe ?? '',
        zodiac_sign: editForm.zodiac_sign ?? '',
        education_level: editForm.education_level ?? '',
        job_title: editForm.job_title ?? '',
        hobbies: editForm.hobbies ?? '',
        communication_style: editForm.communication_style ?? '',
        prompt_1_q: editForm.prompt_1_q ?? '',
        prompt_1_a: editForm.prompt_1_a ?? '',
        prompt_2_q: editForm.prompt_2_q ?? '',
        prompt_2_a: editForm.prompt_2_a ?? '',
        prompt_3_q: editForm.prompt_3_q ?? '',
        prompt_3_a: editForm.prompt_3_a ?? '',
        profile_photos: cleanPhotos,
        avatar_url: cleanPhotos[0] || null,
      };
      if (rawUsername) {
        payload.username = rawUsername;
      }
      if (['female', 'male', 'other'].includes(editForm.gender)) {
        payload.gender = editForm.gender;
      }

      const res = await authFetch('/api/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => null);

      if (!res.ok || !json?.success) {
        const errMsg = json?.error || 'Failed to update profile.';
        if (res.status === 409 || json?.code === 'USERNAME_TAKEN' || json?.code === 'INVALID_USERNAME') {
          setUsernameError(errMsg);
        }
        toast.error(errMsg);
        return;
      }

      const updated = json.profile;
      if (updated) {
        setLiveProfile(updated);
        setLocalImages(extractProfilePhotos(updated));
      }

      // Sync client-side session metadata, AuthContext, parent state, and Next.js router immediately
      try {
        if (updated?.username || updated?.full_name) {
          await supabase.auth.updateUser({
            data: {
              ...(updated.username ? { username: updated.username } : {}),
              ...(updated.full_name ? { full_name: updated.full_name } : {}),
            },
          });
        }
      } catch {
        /* non-blocking */
      }

      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('horpal:profile-updated', { detail: { profile: updated } })
        );
      }
      onProfileUpdated?.(updated);
      void refreshEntitlements();
      router.refresh();

      setCompletenessRefreshKey((k) => k + 1);
      toast.success('Profile updated!');
      setIsEditing(false);
    } catch (error: any) {
      toast.error('Failed to save: ' + (error?.message || 'Unexpected error'));
    } finally {
      setIsSaving(false);
    }
  };

  // 4. PERMANENT PHOTO SAVE (unified profile-photos bucket + profile_photos/legacy sync)
  const handlePhotoUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file || selectedSlotIndex === null || !user) return;
    setIsUploading(true);

    try {
      const storageSlot = pickFreeSlotIndex(localImages, selectedSlotIndex);
      const publicUrl = await uploadProfilePhotoSlot(user.id, storageSlot, file);

      const updatedImages = [...localImages];
      if (selectedSlotIndex < updatedImages.length) {
        updatedImages[selectedSlotIndex] = publicUrl;
      } else {
        updatedImages.push(publicUrl);
      }

      const saved = await persistProfilePhotos(user.id, updatedImages);
      setLocalImages(saved);
      setLiveProfile((prev: any) => ({
        ...prev,
        profile_photos: saved,
        publicImages: saved,
        profile_images: saved,
        avatar_url: saved[0] || null
      }));
      setCompletenessRefreshKey((k) => k + 1);
      toast.success('Photo uploaded and saved permanently!');
    } catch (error: any) {
      toast.error('Upload failed: ' + error.message);
    } finally {
      setIsUploading(false);
      setSelectedSlotIndex(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDeletePhoto = async (indexToDelete: number) => {
    if (!user || isUploading) return;
    if (localImages.length <= 1) {
      toast.error('Keep at least 1 photo to stay visible in Explore.');
      return;
    }
    setIsUploading(true);
    setSelectedSlotIndex(indexToDelete);
    try {
      const saved = await deleteProfilePhotoSlot(user.id, indexToDelete, localImages);
      setLocalImages(saved);
      setLiveProfile((prev: any) => ({
        ...prev,
        profile_photos: saved,
        publicImages: saved,
        profile_images: saved,
        avatar_url: saved[0] || null
      }));
      toast.success('Photo removed');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to remove photo');
    } finally {
      setIsUploading(false);
      setSelectedSlotIndex(null);
    }
  };

  const handleMovePhotoLeft = async (index: number) => {
    if (!user || index <= 0 || isUploading || !localImages[index]) return;
    const next = [...localImages];
    [next[index - 1], next[index]] = [next[index], next[index - 1]];
    setLocalImages(next);
    try {
      const saved = await persistProfilePhotos(user.id, next);
      setLocalImages(saved);
      setLiveProfile((prev: any) => ({
        ...prev,
        profile_photos: saved,
        publicImages: saved,
        profile_images: saved,
        avatar_url: saved[0] || null
      }));
    } catch (err: any) {
      toast.error(err?.message || 'Failed to reorder photos');
    }
  };

  const autoLocationLabel = liveProfile?.country_code
    ? countryLabel(liveProfile.country_code, liveProfile.country_name)
    : liveProfile?.location || '';
  const computedAge = calcAge(liveProfile?.date_of_birth);

  const mappedProfile: UserProfile = {
    name: liveProfile?.name || liveProfile?.username || liveProfile?.full_name || 'User',
    age: computedAge ?? liveProfile?.age ?? 25,
    isVerified: Boolean(
      liveProfile?.is_face_verified || liveProfile?.isVerified || liveProfile?.is_verified
    ),
    location: autoLocationLabel,
    liveLocation: liveProfile?.liveLocation || '',
    is_location_active: liveProfile?.is_location_active,
    location_city: liveProfile?.location_city,
    location_country: liveProfile?.location_country,
    ghost_mode: liveProfile?.ghost_mode,
    bio: liveProfile?.bio || '',
    publicImages: localImages,
    zodiac: liveProfile?.zodiac_sign || liveProfile?.zodiac,
    job: liveProfile?.job_title || liveProfile?.job,
    education: liveProfile?.education_level || liveProfile?.education,
    height: liveProfile?.height,
    familyPlans: liveProfile?.family_plans,
    communicationStyle: liveProfile?.communication_style,
    loveStyle: liveProfile?.love_style,
    languages: liveProfile?.languages_spoken
      ? String(liveProfile.languages_spoken).split(',')
      : [],
    intent: liveProfile?.intent,
    tier: liveProfile?.tier || liveProfile?.subscription_tier,
    gender: liveProfile?.gender,
    hobbies: liveProfile?.hobbies,
    vibe: liveProfile?.vibe,
    prompt_1_q: liveProfile?.prompt_1_q,
    prompt_1_a: liveProfile?.prompt_1_a,
    prompt_2_q: liveProfile?.prompt_2_q,
    prompt_2_a: liveProfile?.prompt_2_a,
    prompt_3_q: liveProfile?.prompt_3_q,
    prompt_3_a: liveProfile?.prompt_3_a
  };

  const displayPhotos = [...localImages];
  while (displayPhotos.length < 6) {
    displayPhotos.push('');
  }

  // MERGE ALL ONBOARDING ANSWERS + LIFESTYLE COLUMNS SO EVERY ANSWER DISPLAYS BOLDLY
  const structuredAttributes: { label: string; value: string; accent: string }[] = [];

  const pushIfPresent = (label: string, val: any, accent: string) => {
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      structuredAttributes.push({ label, value: String(val).trim(), accent });
    }
  };

  pushIfPresent('Identity', mappedProfile.gender, 'from-fuchsia-500/20 to-purple-500/10 border-fuchsia-500/30 text-fuchsia-300');
  pushIfPresent('Looking For', mappedProfile.intent, 'from-rose-500/20 to-pink-500/10 border-rose-500/30 text-rose-300');
  pushIfPresent('Signature Vibe', mappedProfile.vibe, 'from-amber-500/20 to-orange-500/10 border-amber-500/30 text-amber-300');
  pushIfPresent('Location', mappedProfile.location, 'from-emerald-500/20 to-teal-500/10 border-emerald-500/30 text-emerald-300');
  pushIfPresent('Zodiac Sign', mappedProfile.zodiac, 'from-indigo-500/20 to-violet-500/10 border-indigo-500/30 text-indigo-300');
  pushIfPresent('Career & Craft', mappedProfile.job, 'from-cyan-500/20 to-blue-500/10 border-cyan-500/30 text-cyan-300');
  pushIfPresent('Education', mappedProfile.education, 'from-purple-500/20 to-indigo-500/10 border-purple-500/30 text-purple-300');
  pushIfPresent('Passions & Hobbies', mappedProfile.hobbies, 'from-pink-500/20 to-rose-500/10 border-pink-500/30 text-pink-300');
  pushIfPresent('Communication', mappedProfile.communicationStyle, 'from-teal-500/20 to-emerald-500/10 border-teal-500/30 text-teal-300');
  pushIfPresent('Love Style', mappedProfile.loveStyle, 'from-red-500/20 to-rose-500/10 border-red-500/30 text-red-300');
  pushIfPresent('Family Plans', mappedProfile.familyPlans, 'from-violet-500/20 to-purple-500/10 border-violet-500/30 text-violet-300');
  pushIfPresent('Height', mappedProfile.height, 'from-sky-500/20 to-cyan-500/10 border-sky-500/30 text-sky-300');

  // Include any extra JSON onboarding attributes saved inside liveProfile.attributes
  if (liveProfile?.attributes && typeof liveProfile.attributes === 'object') {
    Object.entries(liveProfile.attributes).forEach(([rawKey, val]) => {
      if (val !== null && val !== undefined && String(val).trim() !== '') {
        const cleanLabel = rawKey
          .replace(/_/g, ' ')
          .replace(/\b\w/g, (l) => l.toUpperCase());
        const alreadyExists = structuredAttributes.some(
          (item) =>
            item.label.toLowerCase() === cleanLabel.toLowerCase() ||
            item.value.toLowerCase() === String(val).trim().toLowerCase()
        );
        if (!alreadyExists) {
          structuredAttributes.push({
            label: cleanLabel,
            value: String(val).trim(),
            accent: 'from-fuchsia-500/20 to-cyan-500/10 border-white/20 text-amber-300'
          });
        }
      }
    });
  }

  const liveHandle = String(liveProfile?.username || '').replace(/^@+/, '').trim();
  const displayTitle =
    String(liveProfile?.full_name || '').trim() ||
    liveHandle ||
    String(liveProfile?.name || '').trim() ||
    'User';
  const username = displayTitle;

  return (
    <div className="w-full h-[calc(100dvh-115px)] overflow-y-auto overflow-x-hidden overscroll-y-contain touch-pan-y pb-44 space-y-8 bg-[#030305]">
      <input
        type="file"
        ref={fileInputRef}
        className="hidden"
        accept="image/*"
        onChange={handlePhotoUpload}
      />

      {/* 1. CARDI-STYLE FULL-BLEED CINEMATIC HERO */}
      <div className="relative w-full h-[54vh] min-h-[390px] shrink-0 overflow-hidden">
        {displayPhotos[0] ? (
          <motion.img
            src={displayPhotos[0]}
            className="absolute inset-0 w-full h-full object-cover z-0"
            initial={{ scale: 1.06 }}
            animate={{ scale: 1 }}
            transition={{ duration: 1.2, ease: 'easeOut' }}
          />
        ) : (
          <div className="absolute inset-0 w-full h-full bg-gradient-to-br from-neutral-900 via-[#0a0a0f] to-black flex items-center justify-center z-0">
            <span className="text-5xl font-black text-white/15 tracking-tighter">
              NO COVER PHOTO
            </span>
          </div>
        )}

        {/* Multi-layer luxury vignette */}
        <div className="absolute inset-0 bg-gradient-to-t from-[#030305] via-[#030305]/45 to-black/25 z-10" />
        <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-[#030305] to-transparent z-10" />

        {/* Hero Identity Overlay */}
        <div className="absolute bottom-6 left-0 w-full px-6 z-20 flex flex-col gap-1.5">
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="text-5xl sm:text-6xl font-black text-white tracking-tighter drop-shadow-[0_10px_25px_rgba(0,0,0,0.95)]">
              {displayTitle}
            </h1>
            {mappedProfile.isVerified && <VerifiedTick />}
          </div>
          {liveHandle && (
            <span className="text-sm sm:text-base font-black text-amber-300/95 tracking-wide drop-shadow">
              @{liveHandle}
            </span>
          )}

          {mappedProfile.location && (
            <div className="flex items-center gap-2 text-white/95 font-bold mt-1">
              <div className="w-6 h-6 rounded-full bg-rose-500/20 border border-rose-500/40 flex items-center justify-center">
                <MapPin size={13} className="text-rose-400" />
              </div>
              <span className="text-base sm:text-lg tracking-wide bg-clip-text text-transparent bg-gradient-to-r from-white via-white to-white/70 font-extrabold">
                {mappedProfile.location}
              </span>
            </div>
          )}

          {liveProfile?.voice_bio_url && (
            <div className="mt-2">
              <VoiceBioPill
                url={liveProfile.voice_bio_url}
                profileId={liveProfile.id || user?.id}
                initialTranscript={liveProfile.voice_bio_transcript || null}
              />
            </div>
          )}
        </div>

        {/* Floating Action Buttons (Settings untouched + Edit Profile / Save Changes) */}
        <div className="absolute top-4 right-5 z-30 flex items-center gap-2.5">
          {!isEditing && (
            <button
              type="button"
              onClick={() => setIsSettingsOpen(true)}
              className="backdrop-blur-2xl bg-black/45 ring-1 ring-white/25 rounded-full p-2.5 transition active:scale-95 text-white shadow-[0_8px_25px_rgba(0,0,0,0.6)] cursor-pointer"
            >
              <Settings size={18} />
            </button>
          )}
          {isEditing && (
            <button
              type="button"
              disabled={isSaving}
              onClick={() => {
                setUsernameError(null);
                setIsEditing(false);
              }}
              className="backdrop-blur-2xl bg-black/55 ring-1 ring-white/25 rounded-full px-4 py-2.5 text-xs font-black uppercase tracking-wider text-white/85 hover:bg-white/10 transition active:scale-95 cursor-pointer"
            >
              Cancel
            </button>
          )}
          <button
            type="button"
            disabled={isSaving}
            onClick={isEditing ? () => void handleSaveProfile() : () => setIsEditing(true)}
            className={`backdrop-blur-2xl bg-black/45 ring-1 rounded-full px-5 py-2.5 text-xs font-black uppercase tracking-wider transition active:scale-95 shadow-[0_8px_25px_rgba(0,0,0,0.6)] cursor-pointer ${
              isEditing
                ? 'bg-emerald-500/25 ring-emerald-400 text-emerald-300 shadow-[0_0_25px_rgba(16,185,129,0.4)]'
                : 'ring-white/25 text-white hover:bg-white/10'
            }`}
          >
            {isEditing ? (isSaving ? 'Saving...' : 'Save Changes') : 'Edit Profile'}
          </button>
        </div>
      </div>

      {/* PHASE 6.3: Saved Multi-Account Switcher Drawer inside Profile Menu */}
      {user?.email && (
        <div className="mx-5 z-40 relative">
          <PhoneSessionHeaderBar
            targetPillar={1}
            activeEmail={user.email}
            entitlements={liveProfile}
            onSwitchAccount={async () => {
              await signOutToSwitchAccount();
              window.location.href = '/';
            }}
          />
        </div>
      )}

      {/* Feature 7: Profile Completeness Meter + FREE 30-Min Spotlight Boost */}
      <div className="mx-5 z-40 relative">
        <ProfileCompletenessBar
          refreshKey={completenessRefreshKey}
          onActionClick={() => setIsEditing(true)}
        />
      </div>

      {!mappedProfile.isVerified && (
          <div className="mx-5 -mt-2 mb-4 z-40 relative">
              <button
                  onClick={() => setShowVerificationModal(true)}
                  className="w-full bg-gradient-to-r from-zinc-900 via-black to-zinc-900 border border-amber-500/30 hover:border-amber-400/60 shadow-[0_0_20px_rgba(245,158,11,0.15)] text-transparent bg-clip-text bg-gradient-to-r from-amber-200 via-amber-100 to-amber-300 font-semibold tracking-wider text-sm py-3.5 px-6 rounded-2xl transition-all duration-300 transform active:scale-[0.98] flex items-center justify-center gap-2"
              >
                  <ShieldCheck size={18} className="text-amber-300" />
                  Verify Identity
              </button>
          </div>
      )}

      {/* Module 2: Sleek Create AI Profile Card in Profile Area */}
      <div className="mx-5 mb-4 z-40 relative">
        <button
          type="button"
          onClick={() => {
            if (onOpenAiProfile) onOpenAiProfile();
            else setShowAiProfileModal(true);
          }}
          className="w-full text-left rounded-[26px] border border-amber-400/45 bg-gradient-to-r from-amber-500/15 via-fuchsia-600/15 to-[#0b0a10] p-4 shadow-[0_14px_40px_rgba(0,0,0,0.65),0_0_25px_rgba(245,196,81,0.12)] hover:border-amber-300/80 active:scale-[0.99] transition flex items-center justify-between gap-3 cursor-pointer"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-amber-300 via-yellow-400 to-fuchsia-500 text-black flex items-center justify-center shrink-0 shadow-[0_0_20px_rgba(245,196,81,0.45)]">
              <Sparkles size={20} />
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-black uppercase tracking-[0.2em] text-amber-300">
                HorPal AI Studio
              </p>
              <p className="text-sm font-black text-white truncate">
                {liveProfile?.has_created_ai_profile
                  ? 'Generate New HD AI Profile'
                  : 'Create AI Profile'}
              </p>
              <p className="text-[11px] text-zinc-400 truncate">
                Luxury Studio, Editorial Glow &amp; more • Auto-applies instantly
              </p>
            </div>
          </div>
          <span className="px-3 py-1.5 rounded-full bg-gradient-to-r from-amber-400 to-yellow-500 text-black text-[11px] font-black uppercase tracking-wider shrink-0">
            Create
          </span>
        </button>
      </div>

      {/* 2. THE 6-IMAGE CINEMATIC VAULT */}
      <div className="mx-5 p-[1.5px] rounded-[28px] bg-gradient-to-br from-fuchsia-500/60 via-amber-500/25 to-cyan-500/60 shadow-[0_20px_60px_rgba(0,0,0,0.85)]">
        <div className="bg-[#060609] rounded-[26.5px] p-4">
          <div className="flex items-center justify-between px-1 mb-3">
            <span className="text-[11px] font-black uppercase tracking-[0.2em] text-white/60 flex items-center gap-1.5">
              <Sparkles size={13} className="text-fuchsia-400" /> Visual Vault (6)
            </span>
            <span className="text-[10px] font-bold uppercase tracking-widest text-fuchsia-400/80">
              {isEditing ? 'Tap any slot to upload' : 'Tap to view 4K'}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            {displayPhotos.slice(0, 6).map((imgUrl, index) => (
              <motion.div
                key={index}
                whileTap={{ scale: 0.94 }}
                onClick={() => {
                  if (isEditing) {
                    setSelectedSlotIndex(index);
                    fileInputRef.current?.click();
                  } else if (imgUrl) {
                    setFullscreenImage(imgUrl);
                  }
                }}
                className="aspect-[4/5] rounded-2xl overflow-hidden ring-1 ring-white/15 relative group shadow-[inset_0_0_15px_rgba(255,255,255,0.12)] cursor-pointer bg-neutral-900/70"
              >
                {isUploading && selectedSlotIndex === index ? (
                  <div className="w-full h-full flex flex-col items-center justify-center bg-black/60">
                    <motion.div
                      animate={{ rotate: 360 }}
                      transition={{ repeat: Infinity, duration: 1, ease: 'linear' }}
                      className="w-7 h-7 rounded-full border-2 border-emerald-500/30 border-t-emerald-400 shadow-[0_0_15px_rgba(16,185,129,0.5)]"
                    />
                  </div>
                ) : imgUrl ? (
                  <>
                    <img
                      src={imgUrl}
                      alt={`Photo ${index + 1}`}
                      className="w-full h-full object-cover rounded-2xl transition duration-500 group-hover:scale-105"
                    />
                    {isEditing && (
                      <>
                        <div className="absolute inset-0 bg-black/45 backdrop-blur-xs flex flex-col items-center justify-center">
                          <div className="w-9 h-9 rounded-full bg-emerald-500/25 border border-emerald-400 flex items-center justify-center shadow-[0_0_15px_rgba(16,185,129,0.5)]">
                            <span className="text-emerald-300 text-sm font-black">↻</span>
                          </div>
                          <span className="text-white text-[10px] font-black uppercase tracking-wider mt-1.5">
                            Replace
                          </span>
                        </div>
                        <div className="absolute top-1.5 right-1.5 flex items-center gap-1 z-10">
                          {index > 0 && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleMovePhotoLeft(index);
                              }}
                              className="w-6 h-6 rounded-full bg-black/80 border border-white/25 text-white flex items-center justify-center hover:bg-indigo-600"
                              title="Move left"
                            >
                              <ChevronLeft size={13} strokeWidth={2.5} />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleDeletePhoto(index);
                            }}
                            className="w-6 h-6 rounded-full bg-black/80 border border-white/25 text-white flex items-center justify-center hover:bg-red-500"
                            title="Delete photo"
                          >
                            <X size={12} strokeWidth={3} />
                          </button>
                        </div>
                      </>
                    )}
                  </>
                ) : (
                  <div
                    className="w-full h-full flex flex-col items-center justify-center bg-white/[0.02] hover:bg-white/[0.06] transition-colors"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedSlotIndex(index);
                      setIsEditing(true);
                      fileInputRef.current?.click();
                    }}
                  >
                    <div className="w-11 h-11 rounded-full bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center shadow-[0_0_20px_rgba(16,185,129,0.3)]">
                      <span className="text-emerald-400 text-2xl font-black">+</span>
                    </div>
                  </div>
                )}
              </motion.div>
            ))}
          </div>
        </div>
      </div>

      {/* Feature 4: 15-Second Voice Bio ("Hear My Vibe") */}
      <div className="px-5">
        <VoiceBioRecorder
          currentUrl={liveProfile?.voice_bio_url}
          onSaved={(url) => {
            setLiveProfile((prev: any) => ({ ...prev, voice_bio_url: url }));
            setCompletenessRefreshKey((k) => k + 1);
            onProfileUpdated?.({ voice_bio_url: url });
          }}
        />
      </div>

      {/* 2B. LOGIN EMAIL & ACCOUNT PASSWORD CREDENTIAL VIEWER */}
      <div className="px-5">
        <AccountCredentialsCard
          userId={liveProfile?.id || user?.id}
          email={liveProfile?.email || user?.email}
          accountPassword={liveProfile?.account_password}
        />
      </div>

      {/* 2C. EDITABLE @USERNAME & DISPLAY NAME (SHOWN IN EDIT MODE) */}
      {isEditing && (
        <div className="px-5">
          <div className="rounded-[28px] p-5 bg-neutral-950/95 border border-emerald-500/45 shadow-[0_0_30px_rgba(16,185,129,0.16)] space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1.5">
                <label
                  htmlFor="edit-profile-username"
                  className="text-xs font-black uppercase tracking-[0.2em] text-emerald-400 block"
                >
                  Username
                </label>
                <div
                  className={`flex items-center bg-black/70 border rounded-2xl px-4 py-3 transition ${
                    usernameError
                      ? 'border-rose-500 shadow-[0_0_15px_rgba(244,63,94,0.25)]'
                      : 'border-white/15 focus-within:border-emerald-400'
                  }`}
                >
                  <span className="text-emerald-400 font-black text-base mr-1 select-none">@</span>
                  <input
                    id="edit-profile-username"
                    type="text"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    maxLength={24}
                    value={editForm.username ?? ''}
                    onChange={(e) => {
                      const cleaned = e.target.value
                        .replace(/^@+/, '')
                        .toLowerCase()
                        .replace(/[^a-z0-9_.]/g, '');
                      setEditForm({ ...editForm, username: cleaned });
                      if (usernameError) setUsernameError(null);
                    }}
                    placeholder="your_username"
                    className="w-full bg-transparent text-white text-base font-black focus:outline-none placeholder:text-white/25"
                  />
                </div>
                {usernameError ? (
                  <p className="text-xs font-bold text-rose-400 mt-1">{usernameError}</p>
                ) : (
                  <p className="text-[11px] text-white/45 font-medium">
                    3–24 characters • letters, numbers, underscores (_) or periods (.)
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="edit-profile-fullname"
                  className="text-xs font-black uppercase tracking-[0.2em] text-emerald-400 block"
                >
                  Display Name
                </label>
                <input
                  id="edit-profile-fullname"
                  type="text"
                  maxLength={80}
                  value={editForm.full_name ?? ''}
                  onChange={(e) => setEditForm({ ...editForm, full_name: e.target.value })}
                  placeholder="Your display name"
                  className="w-full bg-black/70 border border-white/15 text-white text-base font-black rounded-2xl px-4 py-3 focus:outline-none focus:border-emerald-400 placeholder:text-white/25"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 3. LUXURY EDITORIAL BIO */}
      <div className="px-5">
        {isEditing ? (
          <div className="rounded-[28px] p-5 bg-neutral-950/90 border border-emerald-500/40 shadow-[0_0_30px_rgba(16,185,129,0.12)] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-black uppercase tracking-[0.2em] text-emerald-400">
                About Me / Bio
              </label>
              <button
                type="button"
                onClick={handlePolishBio}
                disabled={polishingBio || bioRemainingToday === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-gradient-to-r from-amber-500/20 via-fuchsia-500/20 to-amber-500/20 hover:from-amber-500/30 hover:to-fuchsia-500/30 border border-amber-400/45 text-amber-200 text-[11px] font-black tracking-wide transition-all disabled:opacity-50"
              >
                {polishingBio ? (
                  <>
                    <Loader2 size={12} className="animate-spin" />
                    Polishing...
                  </>
                ) : (
                  <>
                    <Sparkles size={12} className="text-amber-300" />
                    ✨ Polish My Bio
                    {bioRemainingToday !== null && (
                      <span className="ml-0.5 px-1.5 py-0.5 rounded-full bg-black/50 text-[9px] text-amber-300">
                        {bioRemainingToday}/5 left
                      </span>
                    )}
                  </>
                )}
              </button>
            </div>
            <textarea
              value={editForm.bio !== undefined ? editForm.bio : mappedProfile.bio}
              onChange={(e) => setEditForm({ ...editForm, bio: e.target.value })}
              className="w-full bg-black/60 border border-white/15 text-white text-lg font-bold leading-relaxed rounded-2xl p-4 focus:outline-none focus:border-emerald-400 resize-none"
              rows={3}
              placeholder="Write a bold, unforgettable bio..."
            />

            {bioOptions.length > 0 && (
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase tracking-[0.18em] text-amber-300">
                    Tap any style to apply instantly
                  </span>
                  <button
                    type="button"
                    onClick={() => setBioOptions([])}
                    className="text-[11px] text-zinc-400 hover:text-white font-semibold"
                  >
                    Dismiss
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {bioOptions.map((opt) => (
                    <button
                      key={opt.style}
                      type="button"
                      onClick={() => {
                        setEditForm({ ...editForm, bio: opt.text });
                        setBioOptions([]);
                        toast.success(`Applied ${opt.label} bio — tap Save Changes!`);
                      }}
                      className="text-left rounded-2xl p-3 bg-white/[0.04] hover:bg-amber-500/10 border border-white/10 hover:border-amber-400/50 transition-all group"
                    >
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <span className="text-[11px] font-black text-amber-300">{opt.label}</span>
                        <span className="text-[10px] font-bold text-emerald-400 opacity-80 group-hover:opacity-100">
                          Apply →
                        </span>
                      </div>
                      <p className="text-xs text-zinc-200 leading-snug font-medium">{opt.text}</p>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-[28px] p-[1px] bg-gradient-to-br from-white/20 via-white/5 to-fuchsia-500/30 shadow-[0_20px_50px_rgba(0,0,0,0.8)]">
            <div className="bg-[#08080c]/95 rounded-[27px] p-6 relative overflow-hidden backdrop-blur-3xl">
              <div className="absolute -top-6 -right-6 w-28 h-28 bg-fuchsia-500/10 rounded-full blur-2xl pointer-events-none" />
              <span className="text-xs text-fuchsia-400 font-black uppercase tracking-[0.25em] mb-3 flex items-center gap-2">
                <Crown size={14} className="text-amber-400" /> About {username}
              </span>
              <p className="text-2xl sm:text-3xl font-black text-white leading-snug tracking-tight">
                {mappedProfile.bio || 'Living life on the HorPal stage. Tap Edit Profile to add your bio.'}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* 4. BOLD ONBOARDING QUESTION ANSWERS & LIFESTYLE VAULT */}
      <div className="px-5 space-y-4">
        <div className="flex items-center justify-between px-1">
          <div>
            <h4 className="text-sm font-black uppercase tracking-[0.22em] text-white flex items-center gap-2">
              <Flame size={16} className="text-amber-400" /> Onboarding Answers & Vibe
            </h4>
            <p className="text-xs text-white/50 font-semibold mt-0.5">
              Identity, lifestyle & personal highlights
            </p>
          </div>
        </div>

        {isEditing ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 bg-neutral-950/90 border border-emerald-500/30 rounded-[28px] p-5 shadow-[0_0_30px_rgba(16,185,129,0.1)]">
            <div className="flex flex-col space-y-1.5 bg-black/60 border border-white/10 rounded-2xl p-3.5 focus-within:border-emerald-400 transition-all">
              <span className="text-[10px] font-black uppercase tracking-[0.2em] text-emerald-400">
                Gender / Identity
              </span>
              <select
                value={editForm.gender || ''}
                onChange={(e) => setEditForm({ ...editForm, gender: e.target.value })}
                className="bg-black text-white text-base font-black w-full focus:outline-none rounded-lg py-0.5"
              >
                <option value="">Select</option>
                <option value="female">Woman</option>
                <option value="male">Man</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div className="flex flex-col space-y-1.5 bg-black/40 border border-emerald-500/20 rounded-2xl p-3.5">
              <span className="text-[10px] font-black uppercase tracking-[0.2em] text-emerald-400 flex items-center gap-1.5">
                <Lock size={10} /> Location (Auto-Verified)
              </span>
              <span className="text-white/90 text-base font-black">
                {autoLocationLabel || 'Auto-detecting...'}
              </span>
            </div>
            {[
              { key: 'intent', label: 'Looking For', placeholder: 'e.g. Serious Relationship / VIP Networking', val: mappedProfile.intent },
              { key: 'vibe', label: 'Current Vibe', placeholder: 'e.g. High Energy & Ambition', val: mappedProfile.vibe },
              { key: 'zodiac_sign', label: 'Zodiac Sign', placeholder: 'e.g. Leo ♌', val: mappedProfile.zodiac },
              { key: 'education_level', label: 'Education', placeholder: 'e.g. Masters Degree', val: mappedProfile.education },
              { key: 'job_title', label: 'Career / Profession', placeholder: 'e.g. Entrepreneur & Creator', val: mappedProfile.job },
              { key: 'hobbies', label: 'Hobbies & Passions', placeholder: 'e.g. Travel, Music, Luxury Dining', val: mappedProfile.hobbies },
              { key: 'communication_style', label: 'Communication Style', placeholder: 'e.g. Direct, Loyal & Authentic', val: mappedProfile.communicationStyle }
            ].map((field) => (
              <div key={field.key} className="flex flex-col space-y-1.5 bg-black/60 border border-white/10 rounded-2xl p-3.5 focus-within:border-emerald-400 transition-all">
                <span className="text-[10px] font-black uppercase tracking-[0.2em] text-emerald-400">
                  {field.label}
                </span>
                <input
                  type="text"
                  value={editForm[field.key] !== undefined ? editForm[field.key] : field.val || ''}
                  onChange={(e) => setEditForm({ ...editForm, [field.key]: e.target.value })}
                  className="bg-transparent text-white text-base font-black w-full focus:outline-none placeholder:text-white/25"
                  placeholder={field.placeholder}
                />
              </div>
            ))}
          </div>
        ) : structuredAttributes.length > 0 ? (
          <div className="grid grid-cols-2 gap-3">
            {structuredAttributes.map((attr, idx) => (
              <motion.div
                key={idx}
                whileTap={{ scale: 0.98 }}
                className={`rounded-3xl p-4 bg-gradient-to-br ${attr.accent} border backdrop-blur-2xl shadow-[0_12px_30px_rgba(0,0,0,0.5)] flex flex-col justify-between min-h-[100px] ${
                  idx === 0 || attr.value.length > 22 ? 'col-span-2' : 'col-span-1'
                }`}
              >
                <span className="text-[10px] font-black uppercase tracking-[0.22em] opacity-80 block">
                  {attr.label}
                </span>
                <span className="text-xl sm:text-2xl font-black text-white tracking-tight leading-snug mt-2 break-words">
                  {attr.value}
                </span>
              </motion.div>
            ))}
          </div>
        ) : (
          <div
            onClick={() => setIsEditing(true)}
            className="rounded-3xl border border-dashed border-white/20 bg-white/[0.02] p-6 text-center cursor-pointer hover:bg-white/[0.05] transition"
          >
            <p className="text-lg font-black text-white">No Onboarding Answers Added Yet</p>
            <p className="text-xs text-fuchsia-400 font-bold uppercase tracking-widest mt-1">
              Tap here to fill out your vibe, zodiac, career & lifestyle
            </p>
          </div>
        )}
      </div>

      {/* 5. SUBSCRIPTION TIER BADGE */}
      {mappedProfile.tier && (
        <div className="px-5">
          <div className="p-5 bg-gradient-to-r from-amber-500/15 via-fuchsia-500/15 to-indigo-500/15 rounded-3xl border border-amber-400/30 backdrop-blur-xl shadow-[0_15px_40px_rgba(0,0,0,0.6)] flex items-center justify-between">
            <div>
              <span className="text-[10px] font-black uppercase tracking-[0.25em] text-amber-300 block mb-1">
                HorPal Membership
              </span>
              <h3 className="text-2xl font-black text-white tracking-tight">
                {mappedProfile.tier} Member
              </h3>
            </div>
            <div className="w-12 h-12 rounded-2xl bg-amber-400/20 border border-amber-400/40 flex items-center justify-center text-2xl shadow-[0_0_25px_rgba(251,191,36,0.3)]">
              💎
            </div>
          </div>
        </div>
      )}

      {/* 6. DEEP PROFILE PROMPTS (BOLD, LUXURIOUS Q&A CARDS) */}
      <div className="px-5 space-y-4">
        <div className="flex items-center justify-between px-1">
          <div>
            <h4 className="text-sm font-black uppercase tracking-[0.22em] text-white flex items-center gap-2">
              <Sparkles size={16} className="text-fuchsia-400" /> Deep Profile Prompts
            </h4>
            <p className="text-xs text-white/50 font-semibold mt-0.5">
              Bold icebreakers & personal stories
            </p>
          </div>
        </div>

        {[
          {
            num: 1,
            qKey: 'prompt_1_q',
            aKey: 'prompt_1_a',
            defaultQ: 'My hidden talent or superpower is...',
            qVal: mappedProfile.prompt_1_q,
            aVal: mappedProfile.prompt_1_a,
            gradient: 'from-fuchsia-600/25 via-purple-900/15 to-[#09090e] border-fuchsia-500/35',
            badgeText: 'text-fuchsia-300'
          },
          {
            num: 2,
            qKey: 'prompt_2_q',
            aKey: 'prompt_2_a',
            defaultQ: 'The most spontaneous thing I have ever done...',
            qVal: mappedProfile.prompt_2_q,
            aVal: mappedProfile.prompt_2_a,
            gradient: 'from-amber-500/20 via-rose-900/15 to-[#09090e] border-amber-500/35',
            badgeText: 'text-amber-300'
          },
          {
            num: 3,
            qKey: 'prompt_3_q',
            aKey: 'prompt_3_a',
            defaultQ: 'We will get along best if you love...',
            qVal: mappedProfile.prompt_3_q,
            aVal: mappedProfile.prompt_3_a,
            gradient: 'from-cyan-500/25 via-indigo-900/15 to-[#09090e] border-cyan-500/35',
            badgeText: 'text-cyan-300'
          }
        ].map((prompt) =>
          isEditing ? (
            <div
              key={prompt.num}
              className="bg-neutral-950/95 border border-emerald-500/40 rounded-3xl p-5 shadow-[0_0_25px_rgba(16,185,129,0.12)] space-y-3"
            >
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-black uppercase tracking-[0.2em] text-emerald-400">
                  Prompt #{prompt.num} Question
                </span>
              </div>
              <input
                type="text"
                value={
                  editForm[prompt.qKey] !== undefined
                    ? editForm[prompt.qKey]
                    : prompt.qVal || ''
                }
                onChange={(e) =>
                  setEditForm({ ...editForm, [prompt.qKey]: e.target.value })
                }
                className="bg-black/60 border border-white/15 rounded-xl px-4 py-3 text-sm font-extrabold text-white w-full focus:outline-none focus:border-emerald-400"
                placeholder={prompt.defaultQ}
              />
              <span className="text-[10px] font-black uppercase tracking-[0.2em] text-emerald-400 block pt-1">
                Your Bold Answer
              </span>
              <textarea
                value={
                  editForm[prompt.aKey] !== undefined
                    ? editForm[prompt.aKey]
                    : prompt.aVal || ''
                }
                onChange={(e) =>
                  setEditForm({ ...editForm, [prompt.aKey]: e.target.value })
                }
                className="w-full bg-black/60 border border-white/15 rounded-xl p-4 text-white text-xl font-black leading-snug resize-none focus:outline-none focus:border-emerald-400 placeholder:text-white/25"
                rows={3}
                placeholder="Write a bold answer..."
              />
            </div>
          ) : prompt.aVal ? (
            <div
              key={prompt.num}
              className={`bg-gradient-to-br ${prompt.gradient} border rounded-[28px] p-6 shadow-[0_20px_50px_rgba(0,0,0,0.75)] relative overflow-hidden backdrop-blur-2xl`}
            >
              <Quote
                size={48}
                className="absolute top-4 right-4 text-white/[0.06] pointer-events-none"
              />
              <span
                className={`text-xs uppercase tracking-[0.22em] ${prompt.badgeText} font-black block mb-3`}
              >
                {prompt.qVal || prompt.defaultQ}
              </span>
              <p className="text-2xl sm:text-3xl text-white font-black leading-tight tracking-tight break-words">
                “{prompt.aVal}”
              </p>
            </div>
          ) : (
            <div
              key={prompt.num}
              onClick={() => setIsEditing(true)}
              className="rounded-3xl border border-white/10 bg-white/[0.02] hover:bg-white/[0.05] p-5 transition cursor-pointer flex items-center justify-between"
            >
              <div>
                <span className="text-[11px] font-black uppercase tracking-[0.2em] text-white/40 block">
                  {prompt.qVal || prompt.defaultQ}
                </span>
                <p className="text-base font-extrabold text-white/70 mt-1">
                  Tap to add your Prompt #{prompt.num} answer
                </p>
              </div>
              <div className="w-10 h-10 rounded-full bg-fuchsia-500/15 border border-fuchsia-500/30 flex items-center justify-center text-fuchsia-400 font-black text-lg">
                +
              </div>
            </div>
          )
        )}

        {/* Bottom Save Button when Editing so user doesn't have to scroll back up */}
        {isEditing && (
          <button
            disabled={isSaving}
            onClick={handleSaveProfile}
            className="w-full py-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-400 text-black font-black text-base uppercase tracking-widest shadow-[0_0_30px_rgba(16,185,129,0.5)] active:scale-98 transition flex items-center justify-center gap-2 mt-4"
          >
            <Check size={20} strokeWidth={3} />
            {isSaving ? 'Saving Profile...' : 'Save All Profile Changes'}
          </button>
        )}
      </div>

      {/* 4K FULLSCREEN IMAGE MODAL */}
      <AnimatePresence>
        {fullscreenImage && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[9999] bg-black/95 backdrop-blur-3xl flex items-center justify-center p-2"
          >
            <button
              onClick={() => setFullscreenImage(null)}
              className="absolute top-6 right-6 w-11 h-11 rounded-full bg-white/10 border border-white/20 flex items-center justify-center z-10 active:scale-95"
            >
              <X className="w-6 h-6 text-white" />
            </button>
            <img
              src={fullscreenImage}
              alt="4K Enlarged Preview"
              className="w-full h-full object-contain rounded-2xl"
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* SETTINGS MODAL (UNTOUCHED FULLSCREEN BEHAVIOR) */}
      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        userProfile={liveProfile}
      />

      <AiProfileGeneratorModal
        isOpen={showAiProfileModal}
        onClose={() => setShowAiProfileModal(false)}
        onGenerated={(avatarUrl) => {
          setLiveProfile((prev: any) => ({
            ...prev,
            avatarUrl,
            avatar_url: avatarUrl,
            has_created_ai_profile: true,
          }));
          onProfileUpdated?.();
        }}
      />

      {showVerificationModal && (
          <div className="fixed inset-0 z-[100000] flex items-center justify-center bg-black/90 backdrop-blur-sm">
              <FacialVerification
                  onCancel={() => setShowVerificationModal(false)}
                  onComplete={() => {
                      setShowVerificationModal(false);
                      setLiveProfile({ ...liveProfile, isVerified: true, is_verified: true });
                      window.dispatchEvent(new Event('verification_complete'));
                  }}
                  onStartProcessing={(promise) => {
                      setShowVerificationModal(false);
                      const toastId = toast.loading('Analyzing Biometric Matrix... Your verification is processing in the background. You will receive your Blue Badge once confirmed.', { duration: 5000 });
                      promise.then(() => {
                          toast.success('Identity Verified', { id: toastId });
                          setLiveProfile({ ...liveProfile, isVerified: true, is_verified: true });
                          window.dispatchEvent(new Event('verification_complete'));
                      }).catch((err) => {
                          toast.error(err.message || 'Verification failed. Please ensure good lighting and a clear view of your face.', { id: toastId, duration: 4000 });
                      });
                  }}
              />
          </div>
      )}
    </div>
  );
}
