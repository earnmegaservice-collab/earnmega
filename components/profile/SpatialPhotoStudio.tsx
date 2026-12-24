'use client';

import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ImagePlus, Camera, X, Zap, AlertCircle, Loader2, Star, ChevronLeft } from 'lucide-react';
import { supabase } from '../../utils/supabase';
import { useAuth } from '../../context/AuthContext';
import {
  MAX_PROFILE_PHOTOS,
  deleteProfilePhotoSlot,
  extractProfilePhotos,
  persistProfilePhotos,
  pickFreeSlotIndex,
  uploadProfilePhotoSlot,
} from '../../utils/profilePhotos';

interface SpatialPhotoStudioProps {
  onComplete?: () => void;
}

export const SpatialPhotoStudio = ({ onComplete }: SpatialPhotoStudioProps) => {
  const { user } = useAuth();
  const [photos, setPhotos] = useState<string[]>([]);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [uploadingSlots, setUploadingSlots] = useState<Record<number, boolean>>({});
  const [replaceIndex, setReplaceIndex] = useState<number | null>(null);
  const [errorToast, setErrorToast] = useState<string | null>(null);

  const bulkInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);

  const isBusy = Object.values(uploadingSlots).some(Boolean);

  // Hydrate immediately from the live Supabase profile so onboarding resumes seamlessly
  useEffect(() => {
    let active = true;
    try {
      localStorage.removeItem('em_matrix_photos');
    } catch {
      /* ignore */
    }
    if (!user?.id) {
      setIsInitialLoading(false);
      return;
    }

    (async () => {
      try {
        const { data } = await supabase
          .from('profiles')
          .select('profile_photos, publicImages, profile_images, avatar_url')
          .eq('id', user.id)
          .maybeSingle();
        if (active && data) {
          setPhotos(extractProfilePhotos(data));
        }
      } catch (err) {
        console.error('[SpatialPhotoStudio] load error:', err);
      } finally {
        if (active) setIsInitialLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [user?.id]);

  const uploadBatch = async (files: File[]) => {
    if (!user?.id || files.length === 0) return;
    setErrorToast(null);

    const remaining = MAX_PROFILE_PHOTOS - photos.length;
    if (remaining <= 0) {
      setErrorToast('Maximum 6 photos reached. Delete or tap a photo to replace it.');
      return;
    }
    const queue = files.slice(0, remaining);
    let current = [...photos];

    for (const file of queue) {
      const uiIndex = current.length;
      const storageSlot = pickFreeSlotIndex(current);
      setUploadingSlots((prev) => ({ ...prev, [uiIndex]: true }));
      try {
        const uploadedUrl = await uploadProfilePhotoSlot(user.id, storageSlot, file);
        current = [...current, uploadedUrl].slice(0, MAX_PROFILE_PHOTOS);
        const saved = await persistProfilePhotos(user.id, current);
        current = saved;
        setPhotos(saved);
      } catch (err: any) {
        setErrorToast(err?.message || 'Failed to upload photo. Please try again.');
      } finally {
        setUploadingSlots((prev) => {
          const next = { ...prev };
          delete next[uiIndex];
          return next;
        });
      }
    }
  };

  const handleBulkSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const incoming = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (incoming.length > 0) await uploadBatch(incoming);
  };

  const handleCameraCapture = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) await uploadBatch([file]);
  };

  const handleReplaceFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const targetIdx = replaceIndex;
    e.target.value = '';
    setReplaceIndex(null);
    if (!file || targetIdx === null || !user?.id) return;

    setErrorToast(null);
    setUploadingSlots((prev) => ({ ...prev, [targetIdx]: true }));
    try {
      const storageSlot = pickFreeSlotIndex(photos, targetIdx);
      const uploadedUrl = await uploadProfilePhotoSlot(user.id, storageSlot, file);
      const next = [...photos];
      next[targetIdx] = uploadedUrl;
      const saved = await persistProfilePhotos(user.id, next);
      setPhotos(saved);
    } catch (err: any) {
      setErrorToast(err?.message || 'Failed to replace photo.');
    } finally {
      setUploadingSlots((prev) => {
        const next = { ...prev };
        delete next[targetIdx];
        return next;
      });
    }
  };

  const removePhoto = async (indexToRemove: number) => {
    if (!user?.id || isBusy) return;
    setErrorToast(null);
    setUploadingSlots((prev) => ({ ...prev, [indexToRemove]: true }));
    try {
      const saved = await deleteProfilePhotoSlot(user.id, indexToRemove, photos);
      setPhotos(saved);
    } catch (err: any) {
      setErrorToast(err?.message || 'Could not remove photo.');
    } finally {
      setUploadingSlots((prev) => {
        const next = { ...prev };
        delete next[indexToRemove];
        return next;
      });
    }
  };

  const moveLeft = async (index: number) => {
    if (!user?.id || index <= 0 || isBusy) return;
    const next = [...photos];
    [next[index - 1], next[index]] = [next[index], next[index - 1]];
    setPhotos(next);
    try {
      const saved = await persistProfilePhotos(user.id, next);
      setPhotos(saved);
    } catch (err: any) {
      setErrorToast(err?.message || 'Could not reorder photos.');
    }
  };

  const handleFinalizeMatrix = () => {
    if (isBusy) {
      setErrorToast('Please wait for your photos to finish uploading.');
      return;
    }
    if (photos.length === 0) {
      setErrorToast('Please upload at least one photo to continue.');
      return;
    }
    if (onComplete) onComplete();
  };

  return (
    <div className="relative w-full min-h-screen bg-neutral-950 flex flex-col items-center pt-12 px-4 pb-28 overflow-hidden z-10">
      <div className="absolute top-[-10%] left-[-10%] w-[120%] h-[50%] bg-[radial-gradient(ellipse_at_center,_rgba(79,70,229,0.15)_0%,_transparent_70%)] pointer-events-none" />

      <div className="relative z-10 flex flex-col items-center w-full max-w-md">
        <AnimatePresence>
          {errorToast && (
            <motion.div
              initial={{ opacity: 0, y: -20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="mb-6 p-4 rounded-2xl bg-red-950/80 border border-red-500/50 text-red-200 flex items-start gap-3 w-full relative overflow-hidden"
            >
              <AlertCircle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
              <div className="flex-1 text-sm text-left">
                <span className="font-bold text-red-300 uppercase tracking-wider text-xs block mb-1">Alert</span>
                <span className="leading-relaxed font-mono text-xs">{errorToast}</span>
              </div>
              <button
                type="button"
                onClick={() => setErrorToast(null)}
                className="text-red-400 hover:text-white font-bold px-1.5 py-0.5 rounded-lg"
              >
                ✕
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        <motion.div
          initial={{ scale: 0.9, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          className="flex items-center gap-2 mb-3 text-indigo-400 font-mono text-xs tracking-widest uppercase"
        >
          <Zap className="w-4 h-4" />
          <span>Visual Deck · 6-Photo Sync</span>
        </motion.div>

        <motion.h1
          initial={{ y: 20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.08 }}
          className="text-3xl sm:text-4xl font-black text-white tracking-tighter mb-2 text-center"
        >
          Visual Identity
        </motion.h1>

        <motion.p
          initial={{ y: 20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.14 }}
          className="text-neutral-400 text-sm font-medium mb-8 text-center max-w-xs leading-relaxed"
        >
          Upload 1 to 6 photos. Every photo saves immediately and appears automatically in your Profile grid.
        </motion.p>

        {/* 3D Glassmorphic Live Upload Grid */}
        <div className="grid grid-cols-3 gap-3 w-full mb-8 relative">
          <div className="absolute inset-[-16px] bg-white/[0.02] border border-white/5 rounded-[2.25rem] backdrop-blur-3xl -z-10" />

          {[0, 1, 2, 3, 4, 5].map((index) => {
            const url = photos[index];
            const slotUploading = Boolean(uploadingSlots[index]);
            return (
              <motion.div
                initial={{ opacity: 0, scale: 0.85 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ delay: 0.08 + index * 0.04 }}
                key={index}
                onClick={() => {
                  if (isBusy) return;
                  if (url) {
                    setReplaceIndex(index);
                    replaceInputRef.current?.click();
                  } else {
                    bulkInputRef.current?.click();
                  }
                }}
                className="aspect-[3/4] rounded-2xl bg-black/40 backdrop-blur-md relative overflow-hidden group shadow-lg border border-white/10 cursor-pointer"
              >
                {slotUploading || (isInitialLoading && index === 0) ? (
                  <div className="w-full h-full flex flex-col items-center justify-center bg-black/70 gap-1">
                    <Loader2 className="w-6 h-6 text-indigo-400 animate-spin" />
                    <span className="text-[10px] font-bold text-indigo-300 uppercase tracking-wider">Saving</span>
                  </div>
                ) : url ? (
                  <>
                    <img src={url} className="w-full h-full object-cover" alt={`Slot ${index + 1}`} />
                    {index === 0 && (
                      <div className="absolute bottom-1.5 left-1.5 px-2 py-0.5 rounded-full bg-emerald-500/90 text-black text-[9px] font-black uppercase tracking-wider flex items-center gap-1 shadow">
                        <Star size={9} fill="currentColor" />
                        <span>Main</span>
                      </div>
                    )}
                    <div className="absolute top-1.5 right-1.5 flex items-center gap-1">
                      {index > 0 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void moveLeft(index);
                          }}
                          className="w-7 h-7 rounded-full bg-black/75 backdrop-blur-xl flex items-center justify-center text-white border border-white/20 hover:bg-indigo-600 transition-all"
                          title="Move left"
                        >
                          <ChevronLeft size={14} strokeWidth={2.5} />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void removePhoto(index);
                        }}
                        className="w-7 h-7 rounded-full bg-black/75 backdrop-blur-xl flex items-center justify-center text-white border border-white/20 hover:bg-red-500/90 transition-all"
                        title="Remove photo"
                      >
                        <X size={13} strokeWidth={3} />
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center border-[1.5px] border-dashed border-white/10 rounded-2xl group-hover:border-indigo-500/50 group-hover:bg-indigo-500/5 transition-all duration-300">
                    <span className="text-white/25 font-black text-2xl group-hover:text-indigo-400/50 transition-colors">
                      {index + 1}
                    </span>
                    <span className="text-[9px] text-white/30 uppercase tracking-wider mt-1">Add</span>
                  </div>
                )}
              </motion.div>
            );
          })}
        </div>

        {/* Hardware Hooks Console */}
        <motion.div
          initial={{ y: 20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.25 }}
          className="flex gap-4 w-full mb-8"
        >
          <button
            type="button"
            disabled={isBusy || photos.length >= MAX_PROFILE_PHOTOS}
            onClick={() => bulkInputRef.current?.click()}
            className="flex-1 h-14 rounded-[1.5rem] bg-neutral-900 border border-neutral-700 hover:border-indigo-500/50 hover:bg-neutral-800 flex items-center justify-center gap-3 cursor-pointer transition-all duration-300 active:scale-95 shadow-xl group disabled:opacity-50"
          >
            <ImagePlus className="text-indigo-400 group-hover:scale-110 transition-transform" size={22} strokeWidth={2} />
            <span className="text-white font-bold text-sm tracking-wide">Bulk Gallery</span>
          </button>
          <input
            ref={bulkInputRef}
            id="bulk-input"
            type="file"
            multiple
            accept="image/*"
            className="hidden"
            onChange={handleBulkSelect}
          />

          <button
            type="button"
            disabled={isBusy || photos.length >= MAX_PROFILE_PHOTOS}
            onClick={() => cameraInputRef.current?.click()}
            className="w-14 h-14 rounded-[1.5rem] bg-gradient-to-br from-indigo-500 to-purple-600 hover:opacity-90 flex items-center justify-center cursor-pointer transition-all duration-300 active:scale-95 shadow-[0_0_30px_rgba(99,102,241,0.5)] group border border-white/20 disabled:opacity-50"
            title="Take Photo"
          >
            <Camera className="text-white group-hover:scale-110 transition-transform" size={22} strokeWidth={2} />
          </button>
          <input
            ref={cameraInputRef}
            id="camera-input"
            type="file"
            accept="image/*"
            capture="user"
            className="hidden"
            onChange={handleCameraCapture}
          />
          <input
            ref={replaceInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleReplaceFile}
          />
        </motion.div>

        <p className="text-[11px] text-neutral-400 mb-6 font-medium">
          {photos.length} / {MAX_PROFILE_PHOTOS} saved · Photo #1 becomes your main avatar
        </p>

        {/* Finalize Button */}
        <AnimatePresence>
          {photos.length > 0 && (
            <motion.button
              type="button"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 20 }}
              disabled={isBusy}
              onClick={handleFinalizeMatrix}
              className="relative w-full h-14 rounded-full bg-white text-black font-black tracking-[0.18em] uppercase text-sm shadow-[0_0_40px_rgba(255,255,255,0.25)] transition-all active:scale-95 flex items-center justify-center gap-3 overflow-hidden disabled:opacity-60"
            >
              {isBusy ? (
                <>
                  <Loader2 size={18} className="animate-spin" />
                  <span>Uploading...</span>
                </>
              ) : (
                <>
                  <span>Continue Setup</span>
                  <Zap size={18} strokeWidth={2.5} />
                </>
              )}
            </motion.button>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
};
