'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Mic, Pause, Play } from 'lucide-react';

interface VoiceBioPillProps {
  url?: string | null;
  compact?: boolean;
  className?: string;
}

function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:12';
  const clamped = Math.min(15, Math.max(1, Math.round(sec)));
  return `0:${String(clamped).padStart(2, '0')}`;
}

export default function VoiceBioPill({
  url,
  compact = false,
  className = '',
}: VoiceBioPillProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [duration, setDuration] = useState<number>(0);
  const [currentTime, setCurrentTime] = useState<number>(0);

  useEffect(() => {
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
  }, [url]);

  useEffect(() => {
    const onGlobalPlay = (e: Event) => {
      const playingUrl = (e as CustomEvent)?.detail?.url;
      if (playingUrl && playingUrl !== url && audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
        setIsPlaying(false);
      }
    };
    window.addEventListener('horpal:voice-bio-play', onGlobalPlay);
    return () => {
      window.removeEventListener('horpal:voice-bio-play', onGlobalPlay);
      if (audioRef.current) {
        audioRef.current.pause();
      }
    };
  }, [url]);

  if (!url || !url.trim()) return null;

  const togglePlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const audio = audioRef.current;
    if (!audio) return;
    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
    } else {
      window.dispatchEvent(new CustomEvent('horpal:voice-bio-play', { detail: { url } }));
      audio
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => setIsPlaying(false));
    }
  };

  const remaining = duration > 0 && isPlaying ? Math.max(0, duration - currentTime) : duration;

  return (
    <div
      onClick={togglePlay}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          togglePlay(e as unknown as React.MouseEvent);
        }
      }}
      aria-label={isPlaying ? 'Pause Voice Bio' : 'Play Voice Bio'}
      className={`inline-flex items-center gap-1.5 rounded-full border border-amber-400/50 bg-black/75 backdrop-blur-md text-amber-200 hover:bg-amber-500/20 hover:border-amber-300 transition shadow-[0_4px_18px_rgba(245,196,81,0.25)] cursor-pointer select-none ${
        compact ? 'px-2.5 py-1 text-[10px] font-black' : 'px-3.5 py-1.5 text-xs font-black'
      } ${className}`}
    >
      <audio
        ref={audioRef}
        src={url}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const d = (e.currentTarget as HTMLAudioElement).duration;
          if (Number.isFinite(d) && d > 0 && d < 60) setDuration(d);
        }}
        onTimeUpdate={(e) => {
          setCurrentTime((e.currentTarget as HTMLAudioElement).currentTime);
        }}
        onEnded={() => {
          setIsPlaying(false);
          setCurrentTime(0);
        }}
      />
      <span className="flex h-4 w-4 items-center justify-center rounded-full bg-amber-400 text-black shrink-0">
        {isPlaying ? <Pause className="w-2.5 h-2.5 fill-black" /> : <Play className="w-2.5 h-2.5 fill-black ml-0.5" />}
      </span>
      {!compact && <Mic className="w-3.5 h-3.5 text-amber-300 shrink-0" />}
      <span className="whitespace-nowrap">
        {isPlaying ? 'Playing Vibe' : 'Play Vibe'} ({formatDuration(remaining)})
      </span>
      <span className="flex items-end gap-[2px] h-3 ml-0.5" aria-hidden="true">
        {[0.5, 1, 0.7, 0.9, 0.55].map((h, idx) => (
          <span
            key={idx}
            style={{
              height: isPlaying ? `${Math.round(h * 100)}%` : `${Math.round(h * 65)}%`,
              animationDelay: `${idx * 90}ms`,
            }}
            className={`w-[2px] rounded-full bg-amber-300 transition-all ${
              isPlaying ? 'animate-pulse' : 'opacity-70'
            }`}
          />
        ))}
      </span>
    </div>
  );
}
