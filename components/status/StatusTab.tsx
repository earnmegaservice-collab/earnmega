'use client';

import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Plus,
  Play,
  Camera,
  Image as ImageIcon,
  Eye,
  EyeOff,
  Sparkles,
  ArrowLeft,
  Check,
  RefreshCw,
  Layers,
  ShieldCheck,
  Lock,
  Unlock,
  X,
  Send,
  Loader2
} from 'lucide-react';
import FacialVerification from '../profile/FacialVerification';
import { supabase } from '../../utils/supabase';
import { authFetch } from '../../utils/authFetch';
import { useAuth } from '../../context/AuthContext';
import { usePaywallGate } from '../../hooks/usePaywallGate';
import { extractProfilePhotos } from '../../utils/profilePhotos';
import { calcAge, tierForAge } from '../../lib/ageTier';
import { v4 as uuidv4 } from 'uuid';
import toast from 'react-hot-toast';

import { useWallet } from '../../context/WalletContext';

interface StatusTabProps {
  onStatusClick: (
    statusGroupId: string,
    statuses: any[],
    creatorProfile: any,
    opts?: { alreadyUnlocked?: boolean }
  ) => void;
  currentUserProfile: any;
  onOpenAiProfile?: () => void;
}

export default function StatusTab({
  onStatusClick,
  currentUserProfile,
  onOpenAiProfile,
}: StatusTabProps) {
  const { user } = useAuth();
  const { isPro, isPremium, balance, setBalance, openCoinStore, refreshWallet } = useWallet();
  const [groupedStatuses, setGroupedStatuses] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isUploadingStatus, setIsUploadingStatus] = useState(false);
  const [isUploadingPP, setIsUploadingPP] = useState(false);
  const [serverFreeUnlimited, setServerFreeUnlimited] = useState(false);
  const [unlockedOwnerIds, setUnlockedOwnerIds] = useState<Set<string>>(new Set());
  const [pendingUnlockGroup, setPendingUnlockGroup] = useState<any | null>(null);
  const [isUnlockingStatus, setIsUnlockingStatus] = useState(false);

  const hasUnlimitedStatuses = isPro || isPremium || serverFreeUnlimited;

  const isGroupUnlocked = (group: any): boolean => {
    if (!group) return false;
    if (group.userId === user?.id) return true;
    if (hasUnlimitedStatuses) return true;
    if (group.isUnlocked === true) return true;
    return unlockedOwnerIds.has(String(group.userId));
  };

  const handleOpenOtherUserStatus = async (group: any) => {
    if (!group) return;
    // Pro & Premium users and already-unlocked statuses open immediately with 0 coins & zero modal
    if (isGroupUnlocked(group)) {
      onStatusClick(group.userId, group.statuses, group.profile, { alreadyUnlocked: true });
      return;
    }
    // Free plan user hitting a locked status -> open sleek dual-CTA upgrade sheet
    setPendingUnlockGroup(group);
  };

  const handleConfirmUnlockWithCoins = async () => {
    const group = pendingUnlockGroup;
    if (!group || isUnlockingStatus) return;
    setIsUnlockingStatus(true);
    try {
      const latestStatusId = group.statuses?.[group.statuses.length - 1]?.id || null;
      const res = await authFetch('/api/pillar1/statuses/unlock', {
        method: 'POST',
        body: JSON.stringify({
          statusOwnerId: group.userId,
          statusId: latestStatusId,
        }),
      });
      const data = await res.json().catch(() => ({}));

      if (res.status === 402 || data?.code === 'INSUFFICIENT_COINS') {
        setPendingUnlockGroup(null);
        openCoinStore({
          initialTab: 'BUY_COINS',
          highlightedPlan: 'PRO',
          bannerMessage: 'You need 10 Coins to unlock this status — or Go Pro for unlimited free statuses!',
        });
        return;
      }

      if (!res.ok || !data?.success) {
        toast.error(data?.error || 'Could not unlock status right now.');
        return;
      }

      if (typeof data.newBalance === 'number') {
        setBalance(data.newBalance);
      } else {
        void refreshWallet();
      }
      if (data.charged > 0) {
        toast.success(`Unlocked @${group.profile?.username || 'Member'}'s Status (-10 Coins)`);
      }

      setUnlockedOwnerIds((prev) => {
        const next = new Set(prev);
        next.add(String(group.userId));
        return next;
      });
      setGroupedStatuses((prev) =>
        prev.map((g) => (g.userId === group.userId ? { ...g, isUnlocked: true } : g))
      );
      setPendingUnlockGroup(null);
      onStatusClick(group.userId, group.statuses, group.profile, { alreadyUnlocked: true });
    } catch (err: any) {
      toast.error(err?.message || 'Network error unlocking status.');
    } finally {
      setIsUnlockingStatus(false);
    }
  };

  // Active Filter Tab: 'all' | 'hidden'
  const [activeTab, setActiveTab] = useState<'all' | 'hidden'>('all');
  const [mutedUserIds, setMutedUserIds] = useState<Set<string>>(new Set());

  // Truth-Synced Profile Picture, Age Tier & Username State
  const [myAvatarUrl, setMyAvatarUrl] = useState<string>('');
  const [myUsername, setMyUsername] = useState<string>('');
  const [myAgeTier, setMyAgeTier] = useState<'teen' | 'adult' | null>(null);
  const [isHdAvatarOpen, setIsHdAvatarOpen] = useState(false);
  const [isVerified, setIsVerified] = useState(false);
  const [showVerificationModal, setShowVerificationModal] = useState(false);

  // Story Preview & Caption Composer State
  const [pendingStoryFile, setPendingStoryFile] = useState<File | null>(null);
  const [pendingStoryPreview, setPendingStoryPreview] = useState<string | null>(null);
  const [pendingStoryIsVideo, setPendingStoryIsVideo] = useState(false);
  const [pendingStoryCaption, setPendingStoryCaption] = useState('');

  const statusFileInputRef = useRef<HTMLInputElement>(null);
  const ppFileInputRef = useRef<HTMLInputElement>(null);

  // Close HD Lightbox or Story Composer on Escape key
  useEffect(() => {
    if (!isHdAvatarOpen && !pendingStoryFile) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isHdAvatarOpen) setIsHdAvatarOpen(false);
        else if (pendingStoryFile && !isUploadingStatus) {
          setPendingStoryFile(null);
          setPendingStoryPreview((prev) => {
            if (prev) try { URL.revokeObjectURL(prev); } catch {}
            return null;
          });
          setPendingStoryIsVideo(false);
          setPendingStoryCaption('');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isHdAvatarOpen, pendingStoryFile, isUploadingStatus]);

  // Format relative time (e.g., "Just now", "14m ago", "2h ago")
  const formatRelativeTime = (dateStr: string) => {
    try {
      const diffMs = Date.now() - new Date(dateStr).getTime();
      const diffMins = Math.floor(diffMs / 60000);
      if (diffMins < 1) return 'Just now';
      if (diffMins < 60) return `${diffMins}m ago`;
      const diffHours = Math.floor(diffMins / 60);
      if (diffHours < 24) return `${diffHours}h ago`;
      return new Date(dateStr).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      return 'Recently';
    }
  };

  // --- SYNC CURRENT USER PROFILE & AVATAR FROM DB + PROPS + LOCALSTORAGE ---
  useEffect(() => {
    const initProfile = async () => {
      if (!user?.id) return;

      // 1. Check local cache & incoming prop (supports both camelCase, snake_case, and profile_photos)
      const cachedAvatar =
        typeof window !== 'undefined' ? localStorage.getItem(`earnmega_avatar_${user.id}`) : null;
      const propPhotos = extractProfilePhotos(currentUserProfile);
      const propAvatar =
        currentUserProfile?.avatarUrl ||
        currentUserProfile?.avatar_url ||
        propPhotos[0] ||
        (user as any)?.user_metadata?.avatar_url ||
        '';
      const propName =
        currentUserProfile?.username ||
        currentUserProfile?.name ||
        (user as any)?.user_metadata?.username ||
        'VIP Member';

      if (propAvatar || cachedAvatar) setMyAvatarUrl(propAvatar || cachedAvatar || '');
      if (propName) setMyUsername(propName);
      if (currentUserProfile?.is_verified !== undefined) {
        setIsVerified(currentUserProfile.is_verified);
      }
      if (currentUserProfile?.age_tier === 'teen' || currentUserProfile?.age_tier === 'adult') {
        setMyAgeTier(currentUserProfile.age_tier);
      }

      // 2. Fetch fresh row directly from Supabase profiles table
      try {
        const { data } = await supabase
          .from('profiles')
          .select('username, full_name, avatar_url, profile_photos, publicImages, profile_images, is_verified, is_face_verified, age_tier, date_of_birth')
          .eq('id', user.id)
          .single();

        if (data) {
          const dbPhotos = extractProfilePhotos(data);
          const resolvedDbAvatar = data.avatar_url || dbPhotos[0] || '';
          if (resolvedDbAvatar) {
            setMyAvatarUrl(resolvedDbAvatar);
            if (typeof window !== 'undefined') {
              localStorage.setItem(`earnmega_avatar_${user.id}`, resolvedDbAvatar);
            }
            if (currentUserProfile) {
              currentUserProfile.avatarUrl = resolvedDbAvatar;
              currentUserProfile.avatar_url = resolvedDbAvatar;
            }
          }
          if (data.username || data.full_name) {
            setMyUsername(data.username || data.full_name);
          }
          setIsVerified(Boolean(data.is_verified || data.is_face_verified));
          const computedTier = tierForAge(calcAge(data.date_of_birth));
          setMyAgeTier(
            computedTier || (data.age_tier === 'teen' ? 'teen' : 'adult')
          );
        }
      } catch {
        // Fallback silently to prop/cache
      }
    };

    initProfile();
  }, [user, currentUserProfile]);

  // --- LOAD MUTED / HIDDEN USERS ---
  const fetchMutedUsers = async () => {
    if (!user?.id) return;
    const localMutes =
      typeof window !== 'undefined'
        ? JSON.parse(localStorage.getItem(`earnmega_muted_statuses_${user.id}`) || '[]')
        : [];
    const muteSet = new Set<string>(localMutes);

    try {
      const { data, error } = await supabase
        .from('status_mutes')
        .select('muted_id')
        .eq('muter_id', user.id);

      if (data && Array.isArray(data)) {
        data.forEach((row: any) => {
          const targetId = row.muted_id;
          if (targetId) muteSet.add(targetId);
        });
      }
    } catch {
      // Uses localStorage mutes if table schema differs
    }

    setMutedUserIds(muteSet);
  };

  // --- HIDE / UNHIDE USER STATUSES ---
  const handleToggleMuteUser = async (targetUserId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (!user?.id || !targetUserId) return;

    const isCurrentlyMuted = mutedUserIds.has(targetUserId);
    const updatedSet = new Set(mutedUserIds);

    if (isCurrentlyMuted) {
      updatedSet.delete(targetUserId);
      setMutedUserIds(updatedSet);
      if (typeof window !== 'undefined') {
        localStorage.setItem(
          `earnmega_muted_statuses_${user.id}`,
          JSON.stringify(Array.from(updatedSet))
        );
      }
      try {
        const { error } = await supabase
          .from('status_mutes')
          .delete()
          .match({ muter_id: user.id, muted_id: targetUserId });

        if (error) throw error;
      } catch (err: any) {
        console.error('Failed to unhide user:', err);
        toast.error('Failed to unhide user');
        return; // Revert optimistic update? For now just return
      }
      toast.success('User unhidden! Updates restored to your feed.');
    } else {
      updatedSet.add(targetUserId);
      setMutedUserIds(updatedSet);
      if (typeof window !== 'undefined') {
        localStorage.setItem(
          `earnmega_muted_statuses_${user.id}`,
          JSON.stringify(Array.from(updatedSet))
        );
      }
      try {
        const { error } = await supabase.from('status_mutes').insert({
          muter_id: user.id,
          muted_id: targetUserId
        });
        if (error && error.code !== '23505') throw error;
      } catch (err: any) {
        console.error('Failed to hide user:', err);
        toast.error('Failed to hide user');
        return;
      }
      toast.success('Status updates hidden.');
    }
  };

  // --- FETCH CHAT-LIST-ONLY ACTIVE STATUSES + DAILY ROTATING AI PERSONA STATUSES ---
  const fetchStatuses = async () => {
    if (!user?.id) return;
    setIsLoading(true);
    try {
      const res = await authFetch('/api/pillar1/statuses', { method: 'GET' });
      const payload = await res.json().catch(() => null);
      if (!res.ok || !payload?.success) {
        throw new Error(payload?.error || 'Could not load statuses');
      }

      setServerFreeUnlimited(Boolean(payload.isFreeUnlimited));
      if (Array.isArray(payload.unlockedOwnerIds)) {
        setUnlockedOwnerIds(new Set(payload.unlockedOwnerIds.map(String)));
      }
      if (Array.isArray(payload.mutedUserIds)) {
        setMutedUserIds((prev) => new Set([...Array.from(prev), ...payload.mutedUserIds.map(String)]));
      }

      const groups = (Array.isArray(payload.groups) ? payload.groups : []).map((g: any) => {
        if (g.userId === user.id && myAvatarUrl) {
          return {
            ...g,
            profile: { ...g.profile, avatar_url: myAvatarUrl, avatarUrl: myAvatarUrl },
            statuses: (g.statuses || []).map((s: any) => ({ ...s, avatarUrl: myAvatarUrl })),
          };
        }
        return g;
      });
      setGroupedStatuses(groups);
    } catch (err) {
      console.error('Error fetching statuses:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchMutedUsers();
    fetchStatuses();

    const onProfileUpdated = (e: Event) => {
      const detail = (e as CustomEvent)?.detail || {};
      const nextAvatar = detail?.avatar_url || detail?.avatarUrl || detail?.profile?.avatar_url;
      if (typeof nextAvatar === 'string' && nextAvatar.trim()) {
        setMyAvatarUrl(nextAvatar);
        setGroupedStatuses((prev) =>
          prev.map((g) =>
            g.userId === user?.id
              ? {
                  ...g,
                  profile: { ...g.profile, avatar_url: nextAvatar, avatarUrl: nextAvatar },
                  statuses: (g.statuses || []).map((s: any) => ({ ...s, avatarUrl: nextAvatar })),
                }
              : g
          )
        );
      }
    };
    window.addEventListener('horpal:profile-updated', onProfileUpdated);

    let channel: any = null;
    let statusDebounceTimer: ReturnType<typeof setTimeout> | null = null;
    try {
      const uniqueChannel = `status-updates-${user.id}`;
      channel = supabase
        .channel(uniqueChannel)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'statuses' }, () => {
          if (typeof document !== 'undefined' && document.body.dataset.horpalLiveActive === '1') {
            return;
          }
          if (statusDebounceTimer) clearTimeout(statusDebounceTimer);
          statusDebounceTimer = setTimeout(() => {
            statusDebounceTimer = null;
            if (typeof document !== 'undefined' && document.body.dataset.horpalLiveActive === '1') {
              return;
            }
            fetchStatuses();
          }, 4000);
        })
        .subscribe();
    } catch (err) {
      console.warn('Realtime fallback to polling:', err);
    }

    return () => {
      if (statusDebounceTimer) clearTimeout(statusDebounceTimer);
      window.removeEventListener('horpal:profile-updated', onProfileUpdated);
      if (channel) supabase.removeChannel(channel);
    };
  }, [user?.id]);

  // --- BULLETPROOF ISOLATED P.P. UPLOAD (SYNCED EVERYWHERE) ---
  const handleProfilePicUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;

    // File validation
    const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB
    if (file.size > MAX_FILE_SIZE) {
      toast.error('File size exceeds 10MB limit.');
      if (ppFileInputRef.current) ppFileInputRef.current.value = '';
      return;
    }
    if (!file.type.startsWith('image/')) {
      toast.error('Invalid file type. Only images are allowed.');
      if (ppFileInputRef.current) ppFileInputRef.current.value = '';
      return;
    }

    // 1. Instant Optimistic Preview on UI
    const optimisticBlobUrl = URL.createObjectURL(file);
    const previousAvatar = myAvatarUrl;
    setMyAvatarUrl(optimisticBlobUrl);
    setIsUploadingPP(true);

    const toastId = toast.loading('Uploading 4K Profile Picture...');

    try {
      const fileExt = file.name.split('.').pop() || 'jpg';
      const fileName = `avatars/${user.id}-${uuidv4()}.${fileExt}`;

      // 2. Upload to 'profile_images' bucket exclusively
      let finalPublicUrl = '';
      const { error: uploadErr } = await supabase.storage
        .from('profile_images')
        .upload(fileName, file, { upsert: true });

      if (uploadErr) {
         throw uploadErr;
      }

      const { data: urlData } = supabase.storage.from('profile_images').getPublicUrl(fileName);
      finalPublicUrl = urlData.publicUrl;

      // 3. Persist to Supabase `profiles` table (keep profile_photos synced so DB trigger preserves avatar_url)
      const { data: currentProfile } = await supabase
        .from('profiles')
        .select('profile_photos, publicImages, profile_images')
        .eq('id', user.id)
        .single();

      const currentProfilePhotos = extractProfilePhotos(currentProfile);
      const currentPublicImages = currentProfile?.publicImages || [];
      const currentProfileImages = currentProfile?.profile_images || [];

      const updatedProfilePhotos = [finalPublicUrl, ...currentProfilePhotos.filter((u) => u !== finalPublicUrl)].slice(0, 6);
      const updatedPublicImages = [...new Set([finalPublicUrl, ...currentPublicImages])];
      const updatedProfileImages = [...new Set([finalPublicUrl, ...currentProfileImages])];

      const { error: updateError } = await supabase
        .from('profiles')
        .update({
          avatar_url: finalPublicUrl,
          profile_photos: updatedProfilePhotos,
          publicImages: updatedPublicImages,
          profile_images: updatedProfileImages,
        })
        .eq('id', user.id);

      if (updateError) throw updateError;

      // 4. Sync with Supabase Auth User Metadata for global session access
      try {
        await supabase.auth.updateUser({
          data: { avatar_url: finalPublicUrl, picture: finalPublicUrl }
        });
      } catch {}

      // 5. Update state, parent reference (for ChatList/ChatInterface), and localStorage
      setMyAvatarUrl(finalPublicUrl);
      if (typeof window !== 'undefined') {
        localStorage.setItem(`earnmega_avatar_${user.id}`, finalPublicUrl);
      }
      if (currentUserProfile) {
        currentUserProfile.avatarUrl = finalPublicUrl;
        currentUserProfile.avatar_url = finalPublicUrl;
      }

      // 6. Update any active status cards for current user immediately
      setGroupedStatuses((prev) =>
        prev.map((g) =>
          g.userId === user.id
            ? {
                ...g,
                profile: { ...g.profile, avatar_url: finalPublicUrl, avatarUrl: finalPublicUrl },
                statuses: g.statuses.map((s: any) => ({ ...s, avatarUrl: finalPublicUrl }))
              }
            : g
        )
      );

      if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(25);
      toast.success('HD Profile Picture Live Everywhere!', { id: toastId });
    } catch (error: any) {
      console.error('PP Upload Failed:', error);
      setMyAvatarUrl(previousAvatar);
      toast.error(error?.message || 'Failed to update profile picture', { id: toastId });
    } finally {
      setIsUploadingPP(false);
      if (ppFileInputRef.current) ppFileInputRef.current.value = '';
    }
  };

  // --- STEP 1: FILE PICKER -> OPEN PREVIEW + CAPTION COMPOSER (100% FREE TO POST) ---
  const handleStatusFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;

    const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50MB
    if (file.size > MAX_FILE_SIZE) {
      toast.error('File size exceeds 50MB limit.');
      if (statusFileInputRef.current) statusFileInputRef.current.value = '';
      return;
    }

    const mime = String(file.type || '').toLowerCase();
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    const isVideo =
      mime.startsWith('video/') || ['mp4', 'mov', 'webm', 'm4v', 'ogg', '3gp'].includes(ext);
    const isImage =
      mime.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'heif'].includes(ext);

    if (!isVideo && !isImage) {
      toast.error('Please select a photo or video from your gallery.');
      if (statusFileInputRef.current) statusFileInputRef.current.value = '';
      return;
    }

    if (pendingStoryPreview) {
      try {
        URL.revokeObjectURL(pendingStoryPreview);
      } catch {}
    }

    const previewObjectUrl = URL.createObjectURL(file);
    setPendingStoryFile(file);
    setPendingStoryPreview(previewObjectUrl);
    setPendingStoryIsVideo(isVideo);
    setPendingStoryCaption('');

    // Reset input value so selecting the same file again still triggers onChange
    if (statusFileInputRef.current) statusFileInputRef.current.value = '';
  };

  const handleCancelStoryPreview = () => {
    if (isUploadingStatus) return;
    if (pendingStoryPreview) {
      try {
        URL.revokeObjectURL(pendingStoryPreview);
      } catch {}
    }
    setPendingStoryFile(null);
    setPendingStoryPreview(null);
    setPendingStoryIsVideo(false);
    setPendingStoryCaption('');
  };

  // --- STEP 2: UPLOAD & INSERT 24H SAFE-SPACE STORY (100% FREE FOR ALL USERS) ---
  const handleConfirmPostStory = async () => {
    const file = pendingStoryFile;
    if (!file || !user || isUploadingStatus) return;

    setIsUploadingStatus(true);
    const toastId = toast.loading('Publishing 4K Story...');

    try {
      const fileExt = (file.name.split('.').pop() || (pendingStoryIsVideo ? 'mp4' : 'jpg')).toLowerCase();
      const fileName = `${user.id}/${uuidv4()}.${fileExt}`;

      const { error: uploadError } = await supabase.storage
        .from('statuses')
        .upload(fileName, file, {
          contentType: file.type || (pendingStoryIsVideo ? 'video/mp4' : 'image/jpeg'),
          upsert: false,
        });
      if (uploadError) throw uploadError;

      const {
        data: { publicUrl }
      } = supabase.storage.from('statuses').getPublicUrl(fileName);

      const trimmedCaption = pendingStoryCaption.trim();
      if (trimmedCaption.length >= 3) {
        const screenRes = await authFetch('/api/pillar1/safety-screen', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contentType: 'status_caption',
            text: trimmedCaption,
          }),
        }).catch(() => null);
        if (screenRes && screenRes.status === 422) {
          const sJson = await screenRes.json().catch(() => ({}));
          toast.error(
            sJson?.error ||
              'Your status caption violates HorPal Community Safety Guidelines.'
          );
          setIsUploadingStatus(false);
          return;
        }
      }
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      const resolvedAgeTier = myAgeTier || (currentUserProfile?.age_tier === 'teen' ? 'teen' : 'adult');

      const { error: insertError } = await supabase.from('statuses').insert({
        user_id: user.id,
        media_url: publicUrl,
        media_type: pendingStoryIsVideo ? 'video' : 'image',
        text_content: trimmedCaption,
        caption: trimmedCaption,
        age_tier: resolvedAgeTier,
        expires_at: expiresAt,
      });

      if (insertError) throw insertError;

      // Clean up preview modal immediately
      if (pendingStoryPreview) {
        try {
          URL.revokeObjectURL(pendingStoryPreview);
        } catch {}
      }
      setPendingStoryFile(null);
      setPendingStoryPreview(null);
      setPendingStoryIsVideo(false);
      setPendingStoryCaption('');

      // Broadcast new status + dispatch outside-the-app Web Push to same-tier friends
      try {
        authFetch('/api/push/event', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: 'status',
            body: 'Posted a new photo or video status on HorPal!',
          }),
        }).catch(() => {});

        const channel = supabase.channel('global_app_notifications');
        channel.subscribe((status) => {
          if (status === 'SUBSCRIBED') {
            channel
              .send({
                type: 'broadcast',
                event: 'STATUS_POSTED',
                payload: { userId: user.id }
              })
              .finally(() => {
                setTimeout(() => {
                  try { supabase.removeChannel(channel); } catch {}
                }, 400);
              });
          }
        });
      } catch (err) {
        console.warn('Realtime fallback to polling:', err);
      }

      if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate([15, 30, 15]);
      toast.success('4K Story Posted!', { id: toastId });
      await fetchStatuses();
    } catch (error: any) {
      console.error('Status Upload Failed:', error);
      toast.error(error?.message || 'Failed to post story', { id: toastId });
    } finally {
      setIsUploadingStatus(false);
    }
  };

  const myStatusGroup = groupedStatuses.find((g) => g.userId === user?.id);
  const hasMyActiveStatus = Boolean(myStatusGroup && myStatusGroup.statuses.length > 0);

  const visibleOtherGroups = groupedStatuses.filter(
    (g) => g.userId !== user?.id && !mutedUserIds.has(g.userId)
  );
  const hiddenOtherGroups = groupedStatuses.filter(
    (g) => g.userId !== user?.id && mutedUserIds.has(g.userId)
  );

  const displayedGroups = activeTab === 'all' ? visibleOtherGroups : hiddenOtherGroups;

  return (
    <div className="flex flex-col gap-6 w-full max-w-2xl mx-auto pb-28 px-1 select-none">
      {/* Mobile-safe visually hidden inputs (sr-only, NEVER display:none, NEVER inside preventDefault parent!) */}
      <input
        id="horpal-status-media-input"
        type="file"
        accept="image/*,video/*"
        ref={statusFileInputRef}
        onChange={handleStatusFileSelected}
        className="sr-only"
      />
      <input
        id="horpal-pp-media-input"
        type="file"
        accept="image/*"
        ref={ppFileInputRef}
        onChange={handleProfilePicUpload}
        className="sr-only"
      />

      {/* =========================================================
          PHASE 1: 4K LUXURY IDENTITY & PROFILE PICTURE STUDIO
         ========================================================= */}
      <motion.div
        initial={{ opacity: 0, y: -15 }}
        animate={{ opacity: 1, y: 0 }}
        className="relative bg-gradient-to-br from-[#12131a]/95 via-[#090a0f]/98 to-[#050507] transform-gpu border border-white/10 rounded-[36px] p-5 sm:p-6 shadow-[0_25px_70px_rgba(0,0,0,0.85)] overflow-hidden"
      >
        {/* Ambient Luxury Glows */}
        <div className="absolute -top-24 -right-24 w-64 h-64 bg-fuchsia-600/20 blur-[90px] rounded-full pointer-events-none" />
        <div className="absolute -bottom-24 -left-24 w-64 h-64 bg-amber-500/10 blur-[90px] rounded-full pointer-events-none" />

        <div className="relative z-10 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4 sm:gap-5 min-w-0">
            {/* Avatar Container with Active Status Ring + Camera Trigger */}
            <div className="relative flex-shrink-0">
              <button
                type="button"
                aria-label="View profile photo in HD"
                onClick={() => setIsHdAvatarOpen(true)}
                className={`relative w-20 h-20 sm:w-24 sm:h-24 rounded-full cursor-pointer flex items-center justify-center transition-all duration-300 active:scale-95 ${
                  hasMyActiveStatus
                    ? 'p-[3px] bg-gradient-to-tr from-fuchsia-500 via-rose-500 to-amber-400 shadow-[0_0_25px_rgba(217,70,239,0.55)]'
                    : 'p-[2px] bg-gradient-to-tr from-white/30 via-white/10 to-white/5 shadow-xl'
                }`}
              >
                <div className="w-full h-full rounded-full bg-[#0a0b0e] overflow-hidden border-2 border-[#050505] flex items-center justify-center relative">
                  {myAvatarUrl ? (
                    <img
                      src={myAvatarUrl}
                      alt={myUsername || 'Profile'}
                      className="w-full h-full object-cover rounded-full"
                    />
                  ) : (
                    <span className="text-2xl font-black bg-gradient-to-br from-fuchsia-400 to-amber-300 bg-clip-text text-transparent">
                      {(myUsername?.[0] || 'U').toUpperCase()}
                    </span>
                  )}

                  {isUploadingPP && (
                    <div className="absolute inset-0 bg-black/70 transform-gpu flex items-center justify-center">
                      <div className="w-6 h-6 border-2 border-fuchsia-400 border-t-transparent rounded-full animate-spin" />
                    </div>
                  )}
                </div>
              </button>

              {/* Floating Frosted Camera Label (Isolated P.P. Upload) */}
              <label
                htmlFor="horpal-pp-media-input"
                onClick={(e) => e.stopPropagation()}
                title="Upload New Profile Picture"
                className={`absolute -bottom-1 -right-1 w-9 h-9 rounded-full bg-gradient-to-tr from-fuchsia-600 to-rose-500 border-2 border-[#050505] text-white flex items-center justify-center shadow-[0_4px_15px_rgba(217,70,239,0.6)] hover:scale-110 active:scale-90 transition-transform z-20 cursor-pointer ${
                  isUploadingPP ? 'pointer-events-none opacity-60' : ''
                }`}
              >
                <Camera size={15} />
              </label>
            </div>

            {/* Identity Details & Quick Actions */}
            <div className="flex flex-col min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-lg sm:text-xl font-black text-white tracking-tight truncate">
                  {myUsername || 'VIP Member'}
                </h2>
                {isVerified && (
                  <span className="px-2 py-0.5 text-[9px] font-black uppercase tracking-widest rounded-full bg-blue-500/15 text-blue-400 border border-blue-500/30 flex items-center gap-1">
                    <ShieldCheck size={10} />
                    VERIFIED
                  </span>
                )}
                {!isVerified && (
                    <span className="px-2 py-0.5 text-[9px] font-black uppercase tracking-widest rounded-full bg-fuchsia-500/15 text-fuchsia-400 border border-fuchsia-500/30">
                      4K HD
                    </span>
                )}
              </div>

              <p className="text-xs text-white/50 font-medium mt-0.5 truncate">
                {hasMyActiveStatus
                  ? `${myStatusGroup.statuses.length} active ${
                      myStatusGroup.statuses.length === 1 ? 'story' : 'stories'
                    } • ${myStatusGroup.totalViews || 0} views`
                  : 'Tap avatar for Full HD • Camera to change photo'}
              </p>

              {/* Dedicated Action Pills */}
              <div className="flex flex-wrap items-center gap-2 mt-3">
                <label
                  htmlFor="horpal-pp-media-input"
                  className={`px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-[11px] font-bold text-white flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer ${
                    isUploadingPP ? 'pointer-events-none opacity-60' : ''
                  }`}
                >
                  <Camera size={12} className="text-fuchsia-400" />
                  <span>Change Photo</span>
                </label>

                <button
                  type="button"
                  onClick={() => setIsHdAvatarOpen(true)}
                  className="px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/15 border border-amber-400/35 text-[11px] font-bold text-white flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                >
                  <Sparkles size={12} className="text-amber-400" />
                  <span>View HD</span>
                </button>

                {onOpenAiProfile && (
                  <button
                    type="button"
                    onClick={onOpenAiProfile}
                    className="px-3.5 py-1.5 rounded-full bg-gradient-to-r from-amber-400 via-yellow-400 to-fuchsia-500 text-black text-[11px] font-black flex items-center gap-1.5 shadow-[0_0_20px_rgba(245,196,81,0.35)] hover:brightness-110 transition-all active:scale-95 cursor-pointer"
                  >
                    <Sparkles size={12} />
                    <span>Create AI Profile</span>
                  </button>
                )}
              </div>

              {!isVerified && (
                  <div className="mt-4 flex w-full">
                      <button
                          onClick={() => setShowVerificationModal(true)}
                          className="w-full bg-gradient-to-r from-zinc-900 via-black to-zinc-900 border border-amber-500/30 hover:border-amber-400/60 shadow-[0_0_20px_rgba(245,158,11,0.15)] text-transparent bg-clip-text bg-gradient-to-r from-amber-200 via-amber-100 to-amber-300 font-semibold tracking-wider text-sm py-3.5 px-6 rounded-2xl transition-all duration-300 transform active:scale-[0.98] flex items-center justify-center gap-2"
                      >
                          <ShieldCheck size={18} className="text-amber-300" />
                          Verify Identity
                      </button>
                  </div>
              )}
            </div>
          </div>
        </div>
      </motion.div>


      {showVerificationModal && (
          <div className="fixed inset-0 z-[100000] flex items-center justify-center bg-black/90 transform-gpu">
              <FacialVerification
                  onCancel={() => setShowVerificationModal(false)}
                  onComplete={() => {
                      setShowVerificationModal(false);
                      setIsVerified(true);
                          window.dispatchEvent(new Event('verification_complete'));
                      window.dispatchEvent(new Event('verification_complete'));
                  }}
                  onStartProcessing={(promise) => {
                      setShowVerificationModal(false);
                      const toastId = toast.loading('Analyzing Biometric Matrix... Your verification is processing in the background. You will receive your Blue Badge once confirmed.', { duration: 5000 });
                      promise.then(() => {
                          toast.success('Identity Verified', { id: toastId });
                          setIsVerified(true);
                          window.dispatchEvent(new Event('verification_complete'));
                      }).catch((err) => {
                          toast.error(err.message || 'Verification failed. Please ensure good lighting and a clear view of your face.', { id: toastId, duration: 4000 });
                      });
                  }}
              />
          </div>
      )}

            {/* =========================================================
          PHASE 2: FEED NAVIGATION & PRIVACY FILTER BAR
         ========================================================= */}
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-2 bg-[#111418]/90 p-1 rounded-2xl border border-white/10 transform-gpu">
          <button
            type="button"
            onClick={() => setActiveTab('all')}
            className={`px-4 py-1.5 rounded-xl text-xs font-black tracking-wide transition-all ${
              activeTab === 'all'
                ? 'bg-gradient-to-r from-fuchsia-600 to-rose-500 text-white shadow-[0_0_15px_rgba(217,70,239,0.4)]'
                : 'text-white/50 hover:text-white'
            }`}
          >
            Chat Stories ({visibleOtherGroups.length + (hasMyActiveStatus ? 1 : 0)})
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('hidden')}
            className={`px-4 py-1.5 rounded-xl text-xs font-black tracking-wide flex items-center gap-1.5 transition-all ${
              activeTab === 'hidden'
                ? 'bg-white/15 text-white border border-white/20 shadow-lg'
                : 'text-white/50 hover:text-white'
            }`}
          >
            <EyeOff size={12} />
            <span>Hidden ({hiddenOtherGroups.length})</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => fetchStatuses()}
          className="p-2.5 rounded-full bg-white/5 hover:bg-white/10 border border-white/10 text-white/70 hover:text-white transition-all active:rotate-180"
          title="Refresh Stories"
        >
          <RefreshCw size={14} className={isLoading ? 'animate-spin text-fuchsia-400' : ''} />
        </button>
      </div>

      {/* =========================================================
          PHASE 3: 4K BENTO STATUS GRID
         ========================================================= */}
      {activeTab === 'all' ? (
        <div className="grid grid-cols-3 gap-3.5 sm:gap-4">
          {/* --- MY STATUS CARD (Mobile-safe native <label htmlFor> when posting!) --- */}
          {hasMyActiveStatus ? (
            <motion.div
              whileTap={{ scale: 0.96 }}
              onClick={() => {
                onStatusClick(myStatusGroup.userId, myStatusGroup.statuses, myStatusGroup.profile, {
                  alreadyUnlocked: true,
                });
              }}
              className="relative z-20 pointer-events-auto bg-gradient-to-b from-[#161922] to-[#090a0f] border border-white/15 hover:border-fuchsia-500/50 rounded-[28px] p-3.5 flex flex-col items-center justify-between shadow-[0_15px_35px_rgba(0,0,0,0.6)] cursor-pointer group aspect-[3/4] overflow-hidden transition-all"
            >
              {myStatusGroup.statuses[myStatusGroup.statuses.length - 1].media_type === 'video' &&
              myStatusGroup.statuses[myStatusGroup.statuses.length - 1].media_url ? (
                <video
                  src={myStatusGroup.statuses[myStatusGroup.statuses.length - 1].media_url}
                  className="absolute inset-0 w-full h-full object-cover opacity-65 group-hover:scale-105 transition-transform duration-500 pointer-events-none"
                  autoPlay
                  loop
                  muted
                  playsInline
                />
              ) : myStatusGroup.statuses[myStatusGroup.statuses.length - 1].media_url ? (
                <img
                  src={myStatusGroup.statuses[myStatusGroup.statuses.length - 1].media_url}
                  className="absolute inset-0 w-full h-full object-cover opacity-65 group-hover:scale-105 transition-transform duration-500 pointer-events-none"
                  alt="My Status"
                />
              ) : (
                <div
                  className={`absolute inset-0 ${
                    myStatusGroup.statuses[myStatusGroup.statuses.length - 1].backgroundGradient ||
                    'bg-gradient-to-br from-fuchsia-950 via-purple-950 to-slate-950'
                  } pointer-events-none`}
                />
              )}

              <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/30 to-black/40 pointer-events-none" />

              {/* Top Segment Indicators & Views Badge */}
              <div className="relative z-10 w-full flex flex-col gap-1.5 pointer-events-none">
                <div className="flex gap-1 w-full">
                  {myStatusGroup.statuses.map((s: any) => (
                    <div
                      key={s.id}
                      className="h-1 flex-1 rounded-full bg-gradient-to-r from-fuchsia-400 to-amber-400 shadow-[0_0_8px_rgba(217,70,239,0.8)]"
                    />
                  ))}
                </div>

                <div className="flex items-center justify-between w-full">
                  <span className="px-2 py-0.5 rounded-full bg-black/60 transform-gpu border border-white/15 text-[9px] font-black text-white flex items-center gap-1">
                    <Eye size={10} className="text-fuchsia-400" />
                    {myStatusGroup.totalViews || 0}
                  </span>
                </div>
              </div>

              {/* Center Add / Plus Label (opens gallery directly without bubbling) */}
              <label
                htmlFor="horpal-status-media-input"
                onClick={(e) => e.stopPropagation()}
                title="Post Another Story (Free)"
                className="relative z-20 w-14 h-14 rounded-full p-[2px] bg-gradient-to-tr from-fuchsia-500 via-rose-500 to-amber-500 shadow-[0_0_25px_rgba(217,70,239,0.5)] hover:scale-110 active:scale-95 transition-transform flex items-center justify-center cursor-pointer"
              >
                <div className="w-full h-full rounded-full bg-[#090a0f]/90 flex items-center justify-center">
                  {isUploadingStatus ? (
                    <div className="w-6 h-6 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <Plus size={24} className="text-white" />
                  )}
                </div>
              </label>

              {/* Bottom Label */}
              <div className="relative z-10 w-full text-center pointer-events-none">
                <h3 className="text-xs sm:text-sm font-black text-white tracking-tight drop-shadow-md">
                  My Story
                </h3>
                <p className="text-[10px] text-fuchsia-300 font-bold mt-0.5">
                  Tap to view • + to add
                </p>
              </div>
            </motion.div>
          ) : (
            <label
              htmlFor="horpal-status-media-input"
              className="relative z-20 pointer-events-auto bg-gradient-to-b from-[#161922] to-[#090a0f] border border-white/15 hover:border-fuchsia-500/50 rounded-[28px] p-3.5 flex flex-col items-center justify-between shadow-[0_15px_35px_rgba(0,0,0,0.6)] cursor-pointer group aspect-[3/4] overflow-hidden transition-all active:scale-95"
            >
              <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(217,70,239,0.18),transparent_65%)] pointer-events-none" />
              <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/30 to-black/40 pointer-events-none" />

              {/* Top Badge */}
              <div className="relative z-10 w-full flex items-center justify-between pointer-events-none">
                <span className="px-2 py-0.5 rounded-full bg-fuchsia-500/20 border border-fuchsia-500/30 text-[9px] font-black text-fuchsia-300">
                  FREE
                </span>
              </div>

              {/* Center Plus Circle */}
              <div className="relative z-10 w-14 h-14 rounded-full p-[2px] bg-gradient-to-tr from-fuchsia-500 via-rose-500 to-amber-500 shadow-[0_0_25px_rgba(217,70,239,0.5)] group-hover:scale-110 transition-transform flex items-center justify-center pointer-events-none">
                <div className="w-full h-full rounded-full bg-[#090a0f]/90 flex items-center justify-center">
                  {isUploadingStatus ? (
                    <div className="w-6 h-6 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <Plus size={24} className="text-white" />
                  )}
                </div>
              </div>

              {/* Bottom Label */}
              <div className="relative z-10 w-full text-center pointer-events-none">
                <h3 className="text-xs sm:text-sm font-black text-white tracking-tight drop-shadow-md">
                  + My Story
                </h3>
                <p className="text-[10px] text-fuchsia-300 font-bold mt-0.5">
                  Tap to post 4K
                </p>
              </div>
            </label>
          )}

          {/* --- OTHER USERS' STATUS CARDS (CHAT-LIST CONTACTS ONLY) --- */}
          <AnimatePresence>
            {!isLoading && visibleOtherGroups.length === 0 && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="col-span-2 bg-[#0d0f14]/80 transform-gpu border border-white/10 rounded-[28px] p-6 flex flex-col items-center justify-center text-center aspect-[3/2]"
              >
                <div className="w-12 h-12 rounded-full bg-white/5 border border-white/10 flex items-center justify-center mb-3">
                  <ImageIcon size={20} className="text-white/30" />
                </div>
                <h4 className="text-sm font-black text-white mb-1">No Chat Stories Yet</h4>
                <p className="text-[11px] text-white/40 max-w-[220px]">
                  Stories from people in your active chat list appear here automatically. Connect on Explore or Find to see their daily updates!
                </p>
              </motion.div>
            )}

            {!isLoading &&
              visibleOtherGroups.map((group, i) => {
                const latestStatus = group.statuses[group.statuses.length - 1];
                const isVideo = latestStatus?.media_type === 'video' && Boolean(latestStatus?.media_url);
                const isTextCard = latestStatus?.media_type === 'text' || !latestStatus?.media_url;
                const avatarSrc = group.profile?.avatar_url || group.profile?.avatarUrl;
                const unlocked = isGroupUnlocked(group);

                return (
                  <motion.div
                    key={group.userId}
                    initial={{ opacity: 0, scale: 0.92, y: 15 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.9 }}
                    transition={{ duration: 0.3, delay: i * 0.04 }}
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      handleOpenOtherUserStatus(group);
                    }}
                    className={`relative z-50 pointer-events-auto bg-[#090a0f] border rounded-[28px] p-3 flex flex-col items-center justify-between shadow-[0_15px_35px_rgba(0,0,0,0.7)] cursor-pointer group aspect-[3/4] overflow-hidden transition-all ${
                      unlocked
                        ? 'border-emerald-500/40 hover:border-emerald-400'
                        : 'border-amber-400/40 hover:border-amber-400 shadow-[0_10px_30px_rgba(245,158,11,0.15)]'
                    }`}
                  >
                    {/* 4K Story Media Preview (or Gradient Text Card, Blurred when Locked for Free Plan) */}
                    {isTextCard ? (
                      <div
                        className={`absolute inset-0 flex items-center justify-center p-3 text-center transition-all duration-500 ${
                          latestStatus?.backgroundGradient ||
                          latestStatus?.background_gradient ||
                          'bg-gradient-to-br from-indigo-950 via-purple-950 to-slate-950'
                        } ${unlocked ? 'opacity-90' : 'blur-[8px] scale-110 brightness-75'}`}
                      >
                        <p className="text-[11px] font-black text-white/90 line-clamp-4 leading-snug drop-shadow">
                          {latestStatus?.textContent || latestStatus?.text_content || latestStatus?.caption || 'New Status'}
                        </p>
                      </div>
                    ) : isVideo ? (
                      <video
                        src={latestStatus.media_url}
                        className={`absolute inset-0 w-full h-full object-cover transition-all duration-500 ${
                          unlocked
                            ? 'opacity-75 group-hover:scale-105'
                            : 'opacity-70 blur-[10px] scale-110 brightness-75 group-hover:blur-[8px]'
                        }`}
                        autoPlay
                        loop
                        muted
                        playsInline
                      />
                    ) : (
                      <img
                        src={latestStatus.media_url}
                        className={`absolute inset-0 w-full h-full object-cover transition-all duration-500 ${
                          unlocked
                            ? 'opacity-75 group-hover:scale-105'
                            : 'opacity-70 blur-[10px] scale-110 brightness-75 group-hover:blur-[8px]'
                        }`}
                        alt={group.profile?.username || 'Story'}
                      />
                    )}

                    <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/40 to-black/55" />

                    {/* Top Bar: Segment Count + Quick Hide Button */}
                    <div className="relative z-10 w-full flex flex-col gap-1.5">
                      <div className="flex gap-1 w-full">
                        {group.statuses.map((s: any) => (
                          <div
                            key={s.id}
                            className="h-1 flex-1 rounded-full bg-white/80 shadow-sm"
                          />
                        ))}
                      </div>

                      <div className="flex items-center justify-between w-full">
                        <span className="px-2 py-0.5 rounded-full bg-black/50 transform-gpu border border-white/10 text-[9px] font-bold text-white/90 flex items-center gap-1">
                          {isVideo ? <Play size={8} className="fill-white" /> : <Layers size={9} />}
                          {group.statuses.length}
                        </span>

                        <button
                          type="button"
                          onClick={(e) => handleToggleMuteUser(group.userId, e)}
                          title="Hide User's Statuses"
                          className="w-6 h-6 rounded-full bg-black/50 hover:bg-rose-500/80 transform-gpu border border-white/15 flex items-center justify-center text-white/70 hover:text-white transition-colors"
                        >
                          <EyeOff size={11} />
                        </button>
                      </div>
                    </div>

                    {/* Glowing 4K Ring Avatar + Lock Badge */}
                    <div className="relative z-10 flex flex-col items-center my-auto">
                      <div className="relative w-12 h-12 sm:w-14 sm:h-14 rounded-full p-[2.5px] bg-gradient-to-tr from-fuchsia-500 via-rose-500 to-amber-400 shadow-[0_0_20px_rgba(217,70,239,0.55)] group-hover:scale-105 transition-transform">
                        <div className="w-full h-full bg-[#050505] rounded-full p-[1.5px] overflow-hidden flex items-center justify-center">
                          {avatarSrc ? (
                            <img
                              src={avatarSrc}
                              alt={group.profile?.username || 'User'}
                              className="w-full h-full object-cover rounded-full"
                            />
                          ) : (
                            <span className="text-white font-black text-sm">
                              {(group.profile?.username?.[0] || 'U').toUpperCase()}
                            </span>
                          )}
                        </div>
                      </div>

                      {!unlocked ? (
                        <span className="mt-2 px-2 py-0.5 rounded-full bg-gradient-to-r from-amber-500/90 to-orange-500/90 border border-amber-300 text-black text-[8px] sm:text-[9px] font-black uppercase tracking-tight shadow-[0_0_15px_rgba(245,158,11,0.6)] whitespace-nowrap">
                          🔒 Unlock Status • 10 Coins
                        </span>
                      ) : (
                        <span className="mt-2 px-2 py-0.5 rounded-full bg-emerald-500/25 border border-emerald-400/50 text-emerald-300 text-[8px] sm:text-[9px] font-black uppercase tracking-tight">
                          🔓 Unlocked
                        </span>
                      )}
                    </div>

                    {/* Username & Timestamp */}
                    <div className="relative z-10 w-full text-center">
                      <h3 className="text-xs font-black text-white truncate w-full drop-shadow-md">
                        {group.profile?.username || 'User'}
                      </h3>
                      <p className="text-[9px] text-white/65 font-bold mt-0.5">
                        {formatRelativeTime(group.latestUpdate)}
                      </p>
                    </div>
                  </motion.div>
                );
              })}
          </AnimatePresence>
        </div>
      ) : (
        /* =========================================================
           PHASE 4: HIDDEN / MUTED STATUSES DRAWER (UNHIDE ANYTIME)
           ========================================================= */
        <div className="flex flex-col gap-3">
          {hiddenOtherGroups.length === 0 ? (
            <div className="bg-[#0d0f14]/80 border border-white/10 rounded-[28px] p-8 flex flex-col items-center justify-center text-center">
              <Eye size={28} className="text-white/25 mb-2" />
              <h4 className="text-sm font-black text-white">No Hidden Statuses</h4>
              <p className="text-xs text-white/40 mt-1">
                Users you hide from your status feed will appear here so you can unhide them anytime.
              </p>
            </div>
          ) : (
            hiddenOtherGroups.map((group) => {
              const avatarSrc = group.profile?.avatar_url || group.profile?.avatarUrl;
              return (
                <div
                  key={group.userId}
                  className="bg-[#11141c]/90 border border-white/10 rounded-2xl p-4 flex items-center justify-between gap-4"
                >
                  <div
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      handleOpenOtherUserStatus(group);
                    }}
                    className="flex items-center gap-3.5 cursor-pointer min-w-0 flex-1 relative z-50 pointer-events-auto"
                  >
                    <div className="w-12 h-12 rounded-full border-2 border-white/20 overflow-hidden bg-black flex-shrink-0 flex items-center justify-center">
                      {avatarSrc ? (
                        <img src={avatarSrc} alt="" loading="lazy" decoding="async" width={40} height={40} className="w-full h-full object-cover" />
                      ) : (
                        <span className="text-white font-bold">
                          {(group.profile?.username?.[0] || 'U').toUpperCase()}
                        </span>
                      )}
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-sm font-black text-white truncate">
                        {group.profile?.username || 'User'}
                      </h4>
                      <p className="text-xs text-white/40">
                        {group.statuses.length} hidden {group.statuses.length === 1 ? 'update' : 'updates'} • Tap to preview
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => handleToggleMuteUser(group.userId, e)}
                    className="px-4 py-2 rounded-full bg-fuchsia-500/20 hover:bg-fuchsia-500 border border-fuchsia-500/40 text-fuchsia-300 hover:text-white text-xs font-black transition-all flex items-center gap-1.5 flex-shrink-0"
                  >
                    <Check size={14} />
                    <span>Unhide</span>
                  </button>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* =========================================================
          PHASE 5: FULL-SCREEN HD PROFILE PHOTO LIGHTBOX
          (Direct createPortal to document.body — NEVER inside AnimatePresence)
         ========================================================= */}
      {isHdAvatarOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Full Screen HD Profile Photo"
            onClick={() => setIsHdAvatarOpen(false)}
            className="fixed inset-0 z-[100050] bg-black/95 transform-gpu flex flex-col justify-between overflow-hidden select-none"
          >
            {/* Top Action Header with Guaranteed-Clickable Go Back & Close Buttons */}
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative z-30 px-4 sm:px-6 pt-5 pb-4 bg-gradient-to-b from-black via-black/85 to-transparent flex items-center justify-between gap-3"
            >
              <button
                type="button"
                onClick={() => setIsHdAvatarOpen(false)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-white/15 hover:bg-white/25 border border-white/25 text-white text-xs sm:text-sm font-black active:scale-95 transition-all cursor-pointer shadow-lg"
              >
                <ArrowLeft size={16} />
                <span>Go Back</span>
              </button>

              <div className="min-w-0 text-center hidden sm:block">
                <h3 className="text-sm font-black text-white truncate">{myUsername || 'My Profile'}</h3>
                <p className="text-[11px] text-amber-300 font-bold">Full Resolution HD</p>
              </div>

              <div className="flex items-center gap-2">
                <label
                  htmlFor="horpal-pp-media-input"
                  onClick={() => setIsHdAvatarOpen(false)}
                  className="px-3.5 py-2 rounded-full bg-gradient-to-r from-fuchsia-600 to-rose-500 text-white text-xs font-black inline-flex items-center gap-1.5 shadow-[0_0_20px_rgba(217,70,239,0.5)] active:scale-95 transition-all cursor-pointer"
                >
                  <Camera size={14} />
                  <span>Change Photo</span>
                </label>

                <button
                  type="button"
                  aria-label="Close HD viewer"
                  onClick={() => setIsHdAvatarOpen(false)}
                  className="w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 border border-white/25 flex items-center justify-center text-white active:scale-90 transition-all cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* Full-Resolution Crisp HD Photo Viewport (object-contain, ZERO cropping) */}
            <div className="relative flex-1 flex items-center justify-center p-4 sm:p-8 overflow-hidden">
              {myAvatarUrl ? (
                <img
                  src={myAvatarUrl}
                  alt={myUsername || 'Profile Photo'}
                  onClick={(e) => e.stopPropagation()}
                  className="relative z-10 max-w-full max-h-[78dvh] w-auto h-auto object-contain rounded-2xl border border-white/15 shadow-[0_25px_90px_rgba(0,0,0,0.95)]"
                />
              ) : (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="relative z-10 w-72 h-72 rounded-[36px] bg-white/5 border border-white/10 flex flex-col items-center justify-center gap-3"
                >
                  <Camera size={42} className="text-white/30" />
                  <p className="text-sm text-white/60 font-bold">No profile photo uploaded yet</p>
                </div>
              )}
            </div>

            <div className="relative z-20 pb-7 pt-2 text-center text-xs text-white/55 font-semibold">
              Tap anywhere outside or click Go Back to return
            </div>
          </div>,
          document.body
        )}

      {/* =========================================================
          PHASE 6: FREE 4K STORY PREVIEW & CAPTION COMPOSER MODAL
         ========================================================= */}
      {pendingStoryFile &&
        pendingStoryPreview &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Preview and Post Story"
            className="fixed inset-0 z-[100060] bg-black/95 transform-gpu flex flex-col justify-between overflow-hidden select-none"
          >
            {/* Header */}
            <div className="relative z-20 px-4 sm:px-6 pt-5 pb-3 bg-gradient-to-b from-black via-black/80 to-transparent flex items-center justify-between gap-3">
              <button
                type="button"
                disabled={isUploadingStatus}
                onClick={handleCancelStoryPreview}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/15 hover:bg-white/25 border border-white/20 text-white text-xs font-black active:scale-95 transition cursor-pointer disabled:opacity-50"
              >
                <ArrowLeft size={15} />
                <span>Go Back</span>
              </button>

              <div className="text-center">
                <div className="text-sm font-black text-white">New Story (24h)</div>
                <div className="text-[10px] font-bold text-emerald-300 uppercase tracking-wider">
                  100% Free to Post
                </div>
              </div>

              <button
                type="button"
                disabled={isUploadingStatus}
                onClick={handleCancelStoryPreview}
                aria-label="Cancel story"
                className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 border border-white/20 flex items-center justify-center text-white cursor-pointer disabled:opacity-50"
              >
                <X size={16} />
              </button>
            </div>

            {/* Media Preview */}
            <div className="relative flex-1 flex items-center justify-center p-4 overflow-hidden">
              {pendingStoryIsVideo ? (
                <video
                  src={pendingStoryPreview}
                  controls
                  autoPlay
                  loop
                  playsInline
                  className="max-w-full max-h-[64dvh] w-auto h-auto object-contain rounded-2xl border border-white/15 shadow-2xl bg-black"
                />
              ) : (
                <img
                  src={pendingStoryPreview}
                  alt="Story preview"
                  className="max-w-full max-h-[64dvh] w-auto h-auto object-contain rounded-2xl border border-white/15 shadow-2xl"
                />
              )}
            </div>

            {/* Caption + Post Story (Free) Footer */}
            <div className="relative z-20 px-4 sm:px-6 pb-8 pt-3 bg-gradient-to-t from-black via-black/95 to-transparent">
              <div className="max-w-md mx-auto space-y-3">
                <input
                  type="text"
                  maxLength={180}
                  value={pendingStoryCaption}
                  onChange={(e) => setPendingStoryCaption(e.target.value)}
                  placeholder="Add an optional caption..."
                  disabled={isUploadingStatus}
                  className="w-full rounded-2xl bg-white/10 border border-white/20 px-4 py-3 text-sm text-white placeholder-white/50 focus:outline-none focus:border-fuchsia-400"
                />

                <div className="flex items-center gap-2.5">
                  <label
                    htmlFor="horpal-status-media-input"
                    className={`px-4 py-3.5 rounded-2xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold text-white cursor-pointer text-center ${
                      isUploadingStatus ? 'pointer-events-none opacity-50' : ''
                    }`}
                  >
                    Choose Another
                  </label>

                  <button
                    type="button"
                    disabled={isUploadingStatus}
                    onClick={() => void handleConfirmPostStory()}
                    className="flex-1 py-3.5 px-5 rounded-2xl bg-gradient-to-r from-fuchsia-600 via-rose-500 to-amber-500 text-white font-black text-sm tracking-wide shadow-[0_0_28px_rgba(217,70,239,0.55)] active:scale-[0.98] transition inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                  >
                    {isUploadingStatus ? (
                      <>
                        <Loader2 size={16} className="animate-spin" />
                        <span>Publishing Story...</span>
                      </>
                    ) : (
                      <>
                        <Send size={15} />
                        <span>Post Story (Free)</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* =========================================================
          PHASE 6: DUAL-CTA STATUS UNLOCK SHEET (FREE PLAN ONLY)
         ========================================================= */}
      {pendingUnlockGroup &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            onClick={() => !isUnlockingStatus && setPendingUnlockGroup(null)}
            className="fixed inset-0 z-[100020] bg-black/80 transform-gpu flex items-end sm:items-center justify-center p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-[30px] border border-amber-400/35 bg-gradient-to-b from-[#16141d] via-[#0c0b10] to-[#060608] p-6 shadow-[0_25px_80px_rgba(0,0,0,0.9)] space-y-5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-12 h-12 rounded-full p-[2px] bg-gradient-to-tr from-amber-400 via-rose-500 to-fuchsia-500 shrink-0">
                    <div className="w-full h-full rounded-full overflow-hidden bg-zinc-900 flex items-center justify-center">
                      {pendingUnlockGroup.profile?.avatar_url ? (
                        <img
                          src={pendingUnlockGroup.profile.avatar_url}
                          alt={pendingUnlockGroup.profile?.username || 'Member'}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Lock className="w-5 h-5 text-amber-300" />
                      )}
                    </div>
                  </div>
                  <div className="min-w-0">
                    <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-[0.2em] text-amber-300">
                      <Lock className="w-3 h-3" /> Status Gate • Free Plan
                    </span>
                    <h3 className="text-lg font-black text-white truncate">
                      Unlock @{pendingUnlockGroup.profile?.username || 'Member'}&apos;s Status
                    </h3>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isUnlockingStatus}
                  onClick={() => setPendingUnlockGroup(null)}
                  className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/70"
                >
                  <X size={16} />
                </button>
              </div>

              <p className="text-xs text-zinc-300 leading-relaxed">
                Free plan users unlock a contact&apos;s status for <strong className="text-amber-300">10 Coins</strong>. Upgrade to <strong className="text-white">Pro or Premium</strong> for free unlimited statuses, free Live streaming, and free Cloudflare AI Profiles!
              </p>

              <div className="flex items-center justify-between px-3.5 py-2.5 rounded-2xl bg-white/5 border border-white/10 text-xs">
                <span className="text-zinc-400 font-semibold">Your Coin Balance</span>
                <span className="font-black text-amber-300">{balance.toLocaleString()} Coins</span>
              </div>

              <div className="flex flex-col gap-2.5">
                <button
                  type="button"
                  disabled={isUnlockingStatus}
                  onClick={() => void handleConfirmUnlockWithCoins()}
                  className="w-full py-3.5 px-5 rounded-2xl bg-gradient-to-r from-amber-400 to-yellow-500 text-black font-black text-sm shadow-[0_10px_30px_rgba(245,196,81,0.35)] hover:brightness-105 active:scale-[0.98] transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  {isUnlockingStatus ? (
                    <>
                      <Loader2 size={16} className="animate-spin" />
                      <span>Unlocking...</span>
                    </>
                  ) : (
                    <>
                      <Unlock size={16} />
                      <span>Unlock for 10 Coins</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={isUnlockingStatus}
                  onClick={() => {
                    setPendingUnlockGroup(null);
                    openCoinStore({
                      initialTab: 'UPGRADES',
                      highlightedPlan: 'PRO',
                      bannerMessage: 'Go Pro for FREE unlimited Statuses, Live streaming & AI Profiles!',
                    });
                  }}
                  className="w-full py-3.5 px-5 rounded-2xl bg-gradient-to-r from-fuchsia-600 via-purple-600 to-indigo-600 text-white font-black text-xs sm:text-sm border border-fuchsia-300/35 shadow-[0_10px_30px_rgba(192,38,211,0.35)] hover:brightness-110 active:scale-[0.98] transition flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Sparkles size={15} />
                  <span>Go Pro — Free Unlimited Statuses, Live &amp; AI Profile</span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
