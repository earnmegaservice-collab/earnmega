'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Mic, Pause, Play, Loader2, Lock } from 'lucide-react';
import toast from 'react-hot-toast';
import { authFetch } from '../../utils/authFetch';
import { useWallet } from '../../context/WalletContext';

interface VoiceBioPillProps {
  url?: string | null;
  profileId?: string;
  initialTranscript?: string | null;
  compact?: boolean;
  className?: string;
}

function formatDuration(sec: number): string | null {
  if (!Number.isFinite(sec) || sec <= 0 || sec > 60) return null;
  const clamped = Math.min(15, Math.max(1, Math.round(sec)));
  return `0:${String(clamped).padStart(2, '0')}`;
}

export default function VoiceBioPill({
  url,
  profileId,
  initialTranscript = null,
  compact = false,
  className = '',
}: VoiceBioPillProps) {
  const { isPro, isPremium, openCoinStore } = useWallet();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isAudioLoading, setIsAudioLoading] = useState(false);
  const [duration, setDuration] = useState<number>(0);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [transcript, setTranscript] = useState<string | null>(initialTranscript);
  const [showTranscript, setShowTranscript] = useState(false);
  const [transcribing, setTranscribing] = useState(false);

  useEffect(() => {
    setIsPlaying(false);
    setIsAudioLoading(false);
    setCurrentTime(0);
    setDuration(0);
    setTranscript(initialTranscript || null);
    setShowTranscript(false);
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
  }, [url, initialTranscript]);

  useEffect(() => {
    const onGlobalPlay = (e: Event) => {
      const playingUrl = (e as CustomEvent)?.detail?.url;
      if (playingUrl && playingUrl !== url && audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
        setIsPlaying(false);
        setIsAudioLoading(false);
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
      setIsAudioLoading(false);
    } else {
      window.dispatchEvent(new CustomEvent('horpal:voice-bio-play', { detail: { url } }));
      setIsAudioLoading(true);
      audio
        .play()
        .then(() => {
          setIsPlaying(true);
          setIsAudioLoading(false);
        })
        .catch(() => {
          setIsPlaying(false);
          setIsAudioLoading(false);
        });
    }
  };

  const handleTranscribe = async (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();

    if (!isPro && !isPremium) {
      openCoinStore({
        initialTab: 'UPGRADES',
        highlightedPlan: 'PRO',
        bannerMessage: '🎙️ 1-Tap Voice Bio & Voice Note Transcripts are exclusive to Pro & Premium members!',
      });
      return;
    }

    if (transcript) {
      setShowTranscript((prev) => !prev);
      return;
    }

    setTranscribing(true);
    try {
      const res = await authFetch('/api/pillar1/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audioUrl: url, profileId }),
      });
      const data = await res.json().catch(() => null);
      if (res.status === 403) {
        openCoinStore({
          initialTab: 'UPGRADES',
          highlightedPlan: 'PRO',
          bannerMessage: '🎙️ Upgrade to Pro or Premium to unlock Voice Transcripts!',
        });
        return;
      }
      if (!res.ok || !data?.transcript) {
        toast.error(data?.error || 'Could not transcribe voice bio right now.');
        return;
      }
      setTranscript(data.transcript);
      setShowTranscript(true);
    } catch {
      toast.error('Network error transcribing audio.');
    } finally {
      setTranscribing(false);
    }
  };

  const remaining = duration > 0 && isPlaying ? Math.max(0, duration - currentTime) : duration;
  const durLabel = formatDuration(remaining);

  return (
    <div
      className={`inline-flex flex-col items-start gap-1.5 ${className}`}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="inline-flex items-center gap-1.5 flex-wrap">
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
          className={`inline-flex items-center gap-1.5 rounded-full border border-amber-400/50 bg-[#0A0C12]/95 text-amber-200 hover:bg-amber-500/20 hover:border-amber-300 transition shadow-[0_4px_18px_rgba(245,196,81,0.25)] cursor-pointer select-none touch-manipulation ${
            compact ? 'px-2.5 py-1 text-[10px] font-black' : 'px-3.5 py-1.5 text-xs font-black'
          }`}
        >
          <audio
            ref={audioRef}
            src={url}
            preload="metadata"
            playsInline
            onCanPlay={() => setIsAudioLoading(false)}
            onPlaying={() => {
              setIsAudioLoading(false);
              setIsPlaying(true);
            }}
            onWaiting={() => setIsAudioLoading(true)}
            onLoadedMetadata={(e) => {
              const d = (e.currentTarget as HTMLAudioElement).duration;
              if (Number.isFinite(d) && d > 0 && d < 60) setDuration(d);
            }}
            onTimeUpdate={(e) => {
              setCurrentTime((e.currentTarget as HTMLAudioElement).currentTime);
            }}
            onEnded={() => {
              setIsPlaying(false);
              setIsAudioLoading(false);
              setCurrentTime(0);
            }}
            onError={() => {
              setIsPlaying(false);
              setIsAudioLoading(false);
            }}
          />
          <span className="flex h-4 w-4 items-center justify-center rounded-full bg-amber-400 text-black shrink-0">
            {isAudioLoading ? (
              <Loader2 className="w-2.5 h-2.5 animate-spin" />
            ) : isPlaying ? (
              <Pause className="w-2.5 h-2.5 fill-black" />
            ) : (
              <Play className="w-2.5 h-2.5 fill-black ml-0.5" />
            )}
          </span>
          {!compact && <Mic className="w-3.5 h-3.5 text-amber-300 shrink-0" />}
          <span className="whitespace-nowrap">
            {isPlaying ? 'Playing Vibe' : 'Play Vibe'}
            {durLabel ? ` (${durLabel})` : ''}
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

        {/* 1-Tap Aa Read Transcript Button (Pro / Premium) */}
        <button
          type="button"
          onClick={handleTranscribe}
          disabled={transcribing}
          title={isPro || isPremium ? 'Read Voice Bio Transcript' : 'Pro/Premium Transcript'}
          className={`inline-flex items-center gap-1 rounded-full border backdrop-blur-md font-black transition cursor-pointer ${
            compact ? 'px-2 py-1 text-[10px]' : 'px-2.5 py-1.5 text-[11px]'
          } ${
            showTranscript
              ? 'bg-amber-400 text-black border-amber-300'
              : 'bg-black/75 text-amber-200 border-amber-400/40 hover:bg-amber-500/20'
          }`}
        >
          {transcribing ? (
            <Loader2 className="w-3 h-3 animate-spin" />
          ) : !isPro && !isPremium ? (
            <Lock className="w-2.5 h-2.5 opacity-80" />
          ) : null}
          <span>Aa Read</span>
        </button>
      </div>

      {showTranscript && transcript && (
        <div className="max-w-xs rounded-xl border border-amber-400/35 bg-black/85 backdrop-blur-xl px-3 py-2 text-[11px] text-amber-100 leading-relaxed shadow-xl">
          &ldquo;{transcript}&rdquo;
        </div>
      )}
    </div>
  );
}
