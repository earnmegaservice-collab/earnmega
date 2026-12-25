'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Volume2, VolumeX, ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';

export interface EdgeLitMediaSlide {
  id: string | number;
  type: 'video' | 'image';
  src: string;
  title?: string;
  caption?: string;
  poster?: string;
}

interface EdgeLitVideoShowcaseProps {
  slides: EdgeLitMediaSlide[];
  heightClassName?: string;
  className?: string;
  autoAdvanceImageMs?: number;
  videoSafetyTimeoutMs?: number;
  muteStorageKey?: string;
  ariaLabel?: string;
  compact?: boolean;
}

const TRANSPARENT_POSTER =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

export const EdgeLitVideoShowcase: React.FC<EdgeLitVideoShowcaseProps> = ({
  slides,
  heightClassName = 'h-[44vh] sm:h-[52vh] max-h-[560px]',
  className = '',
  autoAdvanceImageMs = 5500,
  videoSafetyTimeoutMs = 18000,
  muteStorageKey = 'horpal_showcase_muted',
  ariaLabel = 'HorPal Featured Showcase',
  compact = false,
}) => {
  const [currentSlide, setCurrentSlide] = useState(0);
  const [isMuted, setIsMuted] = useState(true);
  const [isUserPaused, setIsUserPaused] = useState(false);
  const [isDocHidden, setIsDocHidden] = useState(false);
  const [showPlayPulse, setShowPlayPulse] = useState(false);
  const [mediaReadyMap, setMediaReadyMap] = useState<Record<string | number, boolean>>({});
  const [progress, setProgress] = useState(0);

  const touchStartX = useRef<number | null>(null);
  const touchEndX = useRef<number | null>(null);
  const videoRefs = useRef<(HTMLVideoElement | null)[]>([]);
  const pulseTimerRef = useRef<number | null>(null);

  const safeIndex = slides.length > 0 ? currentSlide % slides.length : 0;
  const activeSlide = slides[safeIndex];
  const isPaused = isUserPaused || isDocHidden;

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(muteStorageKey);
      if (saved === 'false') setIsMuted(false);
      else if (saved === 'true') setIsMuted(true);
    } catch {}
  }, [muteStorageKey]);

  useEffect(() => {
    const onVisibility = () => setIsDocHidden(document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      if (pulseTimerRef.current) window.clearTimeout(pulseTimerRef.current);
    };
  }, []);

  const goNext = useCallback(() => {
    if (slides.length <= 1) return;
    setProgress(0);
    setIsUserPaused(false);
    setCurrentSlide((prev) => (prev + 1) % slides.length);
  }, [slides.length]);

  const goPrev = useCallback(() => {
    if (slides.length <= 1) return;
    setProgress(0);
    setIsUserPaused(false);
    setCurrentSlide((prev) => (prev - 1 + slides.length) % slides.length);
  }, [slides.length]);

  const goTo = useCallback((idx: number) => {
    setProgress(0);
    setIsUserPaused(false);
    setCurrentSlide(idx);
  }, []);

  // Image progress + auto-advance & video safety timeout
  useEffect(() => {
    if (!activeSlide || slides.length <= 1 || isPaused) return;

    if (activeSlide.type === 'image') {
      const start = Date.now();
      const tick = window.setInterval(() => {
        const pct = Math.min(100, ((Date.now() - start) / autoAdvanceImageMs) * 100);
        setProgress(pct);
        if (pct >= 100) {
          window.clearInterval(tick);
          goNext();
        }
      }, 80);
      return () => window.clearInterval(tick);
    }

    const safety = window.setTimeout(() => {
      goNext();
    }, videoSafetyTimeoutMs);
    return () => window.clearTimeout(safety);
  }, [activeSlide, slides.length, isPaused, autoAdvanceImageMs, videoSafetyTimeoutMs, goNext]);

  // Sync video playback cleanly
  useEffect(() => {
    videoRefs.current.forEach((video, idx) => {
      if (!video) return;
      video.muted = isMuted;
      if (idx === safeIndex) {
        if (isPaused) {
          video.pause();
        } else {
          const playPromise = video.play();
          if (playPromise && typeof playPromise.catch === 'function') {
            playPromise.catch(() => {
              // Fallback to muted autoplay if browser blocked unmuted playback
              if (!video.muted) {
                video.muted = true;
                setIsMuted(true);
                video.play().catch(() => {});
              }
            });
          }
        }
      } else {
        video.pause();
        try {
          if (video.currentTime > 0) video.currentTime = 0;
        } catch {}
      }
    });
  }, [safeIndex, isPaused, isMuted]);

  const toggleMute = (e: React.MouseEvent | React.TouchEvent) => {
    e.stopPropagation();
    const next = !isMuted;
    setIsMuted(next);
    try {
      sessionStorage.setItem(muteStorageKey, String(next));
    } catch {}
    const activeVideo = videoRefs.current[safeIndex];
    if (activeVideo) {
      activeVideo.muted = next;
      if (!isPaused) activeVideo.play().catch(() => {});
    }
  };

  const handleTogglePause = () => {
    if (!activeSlide || activeSlide.type !== 'video') return;
    const nextPaused = !isUserPaused;
    setIsUserPaused(nextPaused);
    setShowPlayPulse(true);
    if (pulseTimerRef.current) window.clearTimeout(pulseTimerRef.current);
    if (!nextPaused) {
      pulseTimerRef.current = window.setTimeout(() => setShowPlayPulse(false), 800);
    }
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
    touchEndX.current = null;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    touchEndX.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = () => {
    if (touchStartX.current === null || touchEndX.current === null) return;
    const delta = touchStartX.current - touchEndX.current;
    touchStartX.current = null;
    touchEndX.current = null;
    if (delta > 50) goNext();
    else if (delta < -50) goPrev();
  };

  const markReady = (id: string | number) => {
    setMediaReadyMap((prev) => (prev[id] ? prev : { ...prev, [id]: true }));
  };

  if (!activeSlide) return null;

  const isActiveReady = Boolean(mediaReadyMap[activeSlide.id]);

  return (
    <div
      className={`relative rounded-[28px] sm:rounded-[32px] select-none group ${className}`}
      aria-label={ariaLabel}
    >
      {/* Soft outer multi-color ambient bloom (GPU-accelerated pure CSS rotation) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-[3px] rounded-[inherit] overflow-hidden blur-xl opacity-65"
      >
        <div className="absolute inset-[-120%] horpal-edge-conic" />
      </div>

      {/* Razor-sharp 2px inner glowing edge border */}
      <div className="relative rounded-[inherit] p-[2px] overflow-hidden shadow-[0_24px_70px_-20px_rgba(255,30,66,0.35)]">
        <div aria-hidden="true" className="pointer-events-none absolute inset-[-120%] horpal-edge-conic" />

        {/* Inner Obsidian Media Viewport */}
        <div
          className={`relative z-10 w-full ${heightClassName} rounded-[26px] sm:rounded-[30px] overflow-hidden bg-[#06060A] cursor-pointer`}
          onClick={handleTogglePause}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
        >
          {/* Dark shimmer skeleton while buffering */}
          {!isActiveReady && (
            <div
              aria-hidden="true"
              className="absolute inset-0 horpal-shimmer-bg z-0"
            />
          )}

          {/* Media Slide Layer */}
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.div
              key={activeSlide.id}
              initial={{ opacity: 0.25, scale: 1.02 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0.2, scale: 0.99 }}
              transition={{ duration: 0.45, ease: [0.32, 0.72, 0, 1] }}
              className="absolute inset-0 z-[1]"
            >
              {activeSlide.type === 'video' ? (
                <video
                  ref={(el) => {
                    videoRefs.current[safeIndex] = el;
                  }}
                  src={activeSlide.src}
                  poster={activeSlide.poster || TRANSPARENT_POSTER}
                  autoPlay
                  muted={isMuted}
                  playsInline
                  preload="metadata"
                  loop={slides.length === 1}
                  onLoadedData={() => markReady(activeSlide.id)}
                  onCanPlay={() => markReady(activeSlide.id)}
                  onTimeUpdate={(e) => {
                    const v = e.currentTarget;
                    if (v.duration && Number.isFinite(v.duration) && v.duration > 0) {
                      setProgress(Math.min(100, (v.currentTime / v.duration) * 100));
                    }
                  }}
                  onEnded={() => {
                    if (slides.length > 1) goNext();
                  }}
                  className={`w-full h-full object-cover transition-opacity duration-300 ${
                    isActiveReady ? 'opacity-100' : 'opacity-0'
                  }`}
                />
              ) : (
                <img
                  src={activeSlide.src}
                  alt={activeSlide.title || 'HorPal Featured Showcase'}
                  onLoad={() => markReady(activeSlide.id)}
                  loading="eager"
                  className={`w-full h-full object-cover transition-opacity duration-300 ${
                    isActiveReady ? 'opacity-100' : 'opacity-0'
                  }`}
                />
              )}
            </motion.div>
          </AnimatePresence>

          {/* Subtle top & bottom vignettes for crisp controls */}
          <div className="pointer-events-none absolute top-0 inset-x-0 h-20 bg-gradient-to-b from-black/65 to-transparent z-[5]" />
          <div className="pointer-events-none absolute bottom-0 inset-x-0 h-28 bg-gradient-to-t from-black/80 via-black/35 to-transparent z-[5]" />

          {/* Top Story-Style Progress Bars */}
          {slides.length > 1 && (
            <div
              className="absolute top-3 left-3 right-3 sm:top-4 sm:left-4 sm:right-4 z-20 flex gap-1.5"
              onClick={(e) => e.stopPropagation()}
            >
              {slides.map((s, idx) => {
                const fill = idx < safeIndex ? 100 : idx === safeIndex ? progress : 0;
                return (
                  <button
                    key={s.id}
                    type="button"
                    aria-label={`View slide ${idx + 1}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      goTo(idx);
                    }}
                    className="h-1 flex-1 rounded-full bg-white/20 overflow-hidden cursor-pointer hover:bg-white/30 transition"
                  >
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#FF1E42] via-[#F5C451] to-[#00E5FF] transition-[width] duration-150 ease-linear"
                      style={{ width: `${fill}%` }}
                    />
                  </button>
                );
              })}
            </div>
          )}

          {/* Mute / Unmute Floating Glass Control */}
          {activeSlide.type === 'video' && (
            <button
              type="button"
              onClick={toggleMute}
              aria-label={isMuted ? 'Unmute video' : 'Mute video'}
              className={`absolute ${
                compact ? 'top-6 right-3 w-9 h-9' : 'top-7 sm:top-8 right-4 w-10 h-10'
              } z-20 rounded-full bg-black/45 hover:bg-black/70 backdrop-blur-xl border border-white/20 text-white flex items-center justify-center transition shadow-lg cursor-pointer`}
            >
              {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4 text-[#F5C451]" />}
            </button>
          )}

          {/* Subtle Tap-to-Pause Center Indicator */}
          <AnimatePresence>
            {(isUserPaused || showPlayPulse) && activeSlide.type === 'video' && (
              <motion.div
                initial={{ opacity: 0, scale: 0.85 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                transition={{ duration: 0.2 }}
                className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center"
              >
                <div className="w-14 h-14 rounded-full bg-black/55 backdrop-blur-xl border border-white/25 flex items-center justify-center text-white shadow-2xl">
                  {isUserPaused ? (
                    <Pause className="w-6 h-6" strokeWidth={1.75} />
                  ) : (
                    <Play className="w-6 h-6 ml-0.5" strokeWidth={1.75} />
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Desktop Hover Navigation Arrows */}
          {slides.length > 1 && !compact && (
            <>
              <button
                type="button"
                aria-label="Previous slide"
                onClick={(e) => {
                  e.stopPropagation();
                  goPrev();
                }}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-black/40 hover:bg-black/70 backdrop-blur-xl border border-white/15 text-white opacity-0 group-hover:opacity-100 focus:opacity-100 transition flex items-center justify-center cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                aria-label="Next slide"
                onClick={(e) => {
                  e.stopPropagation();
                  goNext();
                }}
                className="absolute right-3.5 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-black/40 hover:bg-black/70 backdrop-blur-xl border border-white/15 text-white opacity-0 group-hover:opacity-100 focus:opacity-100 transition flex items-center justify-center cursor-pointer"
              >
                <ChevronRight className="w-5 h-5" strokeWidth={1.75} />
              </button>
            </>
          )}

          {/* Optional Minimal Title / Caption Chip */}
          {(activeSlide.title || activeSlide.caption) && !compact && (
            <div className="pointer-events-none absolute bottom-10 left-4 right-4 sm:left-6 sm:right-6 z-20 flex flex-col gap-0.5">
              {activeSlide.title && (
                <span className="text-xs sm:text-sm font-semibold tracking-wide text-white/95 drop-shadow">
                  {activeSlide.title}
                </span>
              )}
              {activeSlide.caption && (
                <span className="text-[11px] sm:text-xs text-white/65 drop-shadow">
                  {activeSlide.caption}
                </span>
              )}
            </div>
          )}

          {/* Bottom Pill Progress Indicators */}
          {slides.length > 1 && (
            <div
              className="absolute bottom-3.5 sm:bottom-4 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5"
              onClick={(e) => e.stopPropagation()}
            >
              {slides.map((s, idx) => (
                <button
                  key={s.id}
                  type="button"
                  aria-label={`Go to slide ${idx + 1}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    goTo(idx);
                  }}
                  className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
                    idx === safeIndex
                      ? 'w-7 bg-white shadow-[0_0_10px_rgba(255,255,255,0.6)]'
                      : 'w-2 bg-white/30 hover:bg-white/55'
                  }`}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default EdgeLitVideoShowcase;
