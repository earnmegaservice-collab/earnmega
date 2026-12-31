'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Mic, Square, Play, Pause, Upload, Trash2, Loader2, Sparkles } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { authFetch } from '@/utils/authFetch';

interface VoiceBioRecorderProps {
  currentUrl?: string | null;
  onSaved?: (url: string | null, spotlightUnlocked?: boolean) => void;
}

const MAX_SECONDS = 15;

function detectSupportedAudioMime(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/mp4',
    'audio/webm',
  ];
  return (
    candidates.find((type) => {
      try {
        return MediaRecorder.isTypeSupported(type);
      } catch {
        return false;
      }
    }) || ''
  );
}

function extensionForMime(mime: string): string {
  const lower = String(mime || '').toLowerCase();
  if (lower.includes('mp4') || lower.includes('m4a')) return 'm4a';
  if (lower.includes('aac')) return 'aac';
  if (lower.includes('ogg')) return 'ogg';
  if (lower.includes('mpeg') || lower.includes('mp3')) return 'mp3';
  if (lower.includes('wav')) return 'wav';
  return 'webm';
}

export default function VoiceBioRecorder({ currentUrl, onSaved }: VoiceBioRecorderProps) {
  const [savedUrl, setSavedUrl] = useState<string | null>(currentUrl || null);
  const [isStarting, setIsStarting] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [audioLevel, setAudioLevel] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isAudioLoading, setIsAudioLoading] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const startingRef = useRef(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const levelCtxRef = useRef<AudioContext | null>(null);
  const levelTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const previewUrlRef = useRef<string | null>(null);

  useEffect(() => {
    setSavedUrl(currentUrl || null);
  }, [currentUrl]);

  const stopAudioMeter = () => {
    if (levelTimerRef.current) {
      clearInterval(levelTimerRef.current);
      levelTimerRef.current = null;
    }
    if (levelCtxRef.current) {
      levelCtxRef.current.close().catch(() => {});
      levelCtxRef.current = null;
    }
    setAudioLevel(0);
  };

  const releaseMicStream = () => {
    stopAudioMeter();
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
      streamRef.current = null;
    }
  };

  // Unmount-only cleanup so previewUrl state changes NEVER kill an active mic recording
  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {}
      }
      releaseMicStream();
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
      }
    };
  }, []);

  const activePlaybackUrl = previewUrl || savedUrl;

  useEffect(() => {
    const audio = audioRef.current;
    if (audio && activePlaybackUrl) {
      try {
        audio.load();
      } catch {}
    }
  }, [activePlaybackUrl]);

  const stopRecording = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    stopAudioMeter();
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {}
    } else {
      releaseMicStream();
    }
    setIsRecording(false);
  };

  const startRecording = async () => {
    if (startingRef.current || isRecording || isUploading || isDeleting) return;
    if (
      typeof window === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      toast.error('Voice recording is not supported on this browser.');
      return;
    }

    startingRef.current = true;
    setIsStarting(true);

    try {
      if (audioRef.current) {
        try {
          audioRef.current.pause();
          audioRef.current.currentTime = 0;
        } catch {}
      }
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
        setPreviewUrl(null);
      }
      setRecordedBlob(null);
      setIsPlaying(false);
      setIsAudioLoading(false);

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            channelCount: 1,
            sampleRate: 48000,
          },
        });
      } catch {
        // Safe fallback if a mobile device rejects sampleRate/channelCount exact constraints
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }
      streamRef.current = stream;

      const mimeType = detectSupportedAudioMime();
      let recorder: MediaRecorder;
      try {
        const opts: MediaRecorderOptions = { audioBitsPerSecond: 128000 };
        if (mimeType) opts.mimeType = mimeType;
        recorder = new MediaRecorder(stream, opts);
      } catch {
        recorder = mimeType
          ? new MediaRecorder(stream, { mimeType })
          : new MediaRecorder(stream);
      }

      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        // Immediately release mic tracks & meter once final chunk is flushed
        releaseMicStream();

        const finalType = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: finalType });
        if (blob.size > 0) {
          const objUrl = URL.createObjectURL(blob);
          previewUrlRef.current = objUrl;
          setRecordedBlob(blob);
          setPreviewUrl(objUrl);
        } else {
          toast.error('No audio captured. Check microphone permission and speak for at least 1 second.');
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setSeconds(0);
      setIsRecording(true);

      // Lightweight animated audio level bars (polls every 100ms)
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          levelCtxRef.current = ctx;
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 128;
          src.connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount);
          levelTimerRef.current = setInterval(() => {
            analyser.getByteTimeDomainData(data);
            let sum = 0;
            for (let i = 0; i < data.length; i++) {
              const v = (data[i] - 128) / 128;
              sum += v * v;
            }
            const rms = Math.sqrt(sum / data.length);
            setAudioLevel(Math.min(100, Math.round(rms * 380)));
          }, 100);
        }
      } catch {}

      let elapsed = 0;
      timerRef.current = setInterval(() => {
        elapsed += 1;
        setSeconds(elapsed);
        if (elapsed >= MAX_SECONDS) {
          stopRecording();
        }
      }, 1000);
    } catch (err: any) {
      releaseMicStream();
      const name = String(err?.name || '');
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        toast.error('Microphone permission denied. Allow mic access in your browser settings.');
      } else {
        toast.error(err?.message || 'Could not start microphone. Please try again.');
      }
      setIsRecording(false);
    } finally {
      startingRef.current = false;
      setIsStarting(false);
    }
  };

  const handleUpload = async () => {
    if (!recordedBlob || isUploading) return;
    if (recordedBlob.size === 0) {
      toast.error('Recorded audio is empty. Please record again.');
      return;
    }

    setIsUploading(true);
    try {
      const ext = extensionForMime(recordedBlob.type);
      const fd = new FormData();
      fd.append('audio', recordedBlob, `voice-bio.${ext}`);

      const res = await authFetch('/api/pillar1/voice-bio', {
        method: 'POST',
        body: fd,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        const errMsg = data?.error || `Voice bio save failed (HTTP ${res.status}).`;
        console.error('[VoiceBioRecorder] save error:', { status: res.status, data });
        toast.error(errMsg);
        return;
      }

      setSavedUrl(data.voice_bio_url);
      setRecordedBlob(null);
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
        setPreviewUrl(null);
      }

      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('horpal:profile-updated', {
            detail: { voice_bio_url: data.voice_bio_url },
          })
        );
      }

      if (data.spotlightUnlockedNow) {
        toast.success('100% Profile Complete! FREE 30-Min Explore Spotlight Boost activated!', {
          duration: 5000,
        });
      } else {
        toast.success('Voice Bio saved & live on your profile!');
      }
      onSaved?.(data.voice_bio_url, Boolean(data.spotlightUnlockedNow));
    } catch (err: any) {
      console.error('[VoiceBioRecorder] network upload error:', err);
      toast.error(err?.message || 'Upload error. Please check your connection and try again.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleDelete = async () => {
    if (isDeleting) return;
    if (audioRef.current) {
      try {
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
      } catch {}
    }

    const previousSavedUrl = savedUrl;
    setIsPlaying(false);
    setIsAudioLoading(false);
    setIsDeleting(true);

    // Optimistic instant delete (<50ms UI response)
    setSavedUrl(null);
    setRecordedBlob(null);
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
      setPreviewUrl(null);
    }
    onSaved?.(null, false);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('horpal:profile-updated', { detail: { voice_bio_url: null } })
      );
    }

    try {
      const res = await authFetch('/api/pillar1/voice-bio', { method: 'DELETE' });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success !== false) {
        toast.success('Voice bio deleted');
      } else {
        // Roll back only on server failure
        setSavedUrl(previousSavedUrl);
        onSaved?.(previousSavedUrl, false);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('horpal:profile-updated', { detail: { voice_bio_url: previousSavedUrl } })
          );
        }
        toast.error(data?.error || 'Could not delete voice bio');
      }
    } catch {
      setSavedUrl(previousSavedUrl);
      onSaved?.(previousSavedUrl, false);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('horpal:profile-updated', { detail: { voice_bio_url: previousSavedUrl } })
        );
      }
      toast.error('Network error deleting voice bio');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleDiscardRecorded = () => {
    if (audioRef.current) {
      try {
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
      } catch {}
    }
    setIsPlaying(false);
    setIsAudioLoading(false);
    setRecordedBlob(null);
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
      setPreviewUrl(null);
    }
  };

  const togglePlayback = () => {
    const audio = audioRef.current;
    if (!audio || !activePlaybackUrl) return;
    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
      setIsAudioLoading(false);
    } else {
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
          toast.error('Could not play audio on this device.');
        });
    }
  };

  const levelMultipliers = [0.45, 0.75, 1.0, 0.8, 0.55, 0.9, 0.65, 0.85, 0.5];

  return (
    <div className="relative z-20 rounded-[26px] border border-amber-400/35 bg-gradient-to-br from-amber-500/[0.08] via-[#09090e] to-black p-5 shadow-[0_14px_40px_rgba(0,0,0,0.65)] space-y-3.5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-[0.22em] text-amber-300">
            <Sparkles className="w-3.5 h-3.5" /> Hear My Vibe • 15s Voice Bio
          </div>
          <p className="text-xs text-zinc-400 mt-1">
            Let people hear your real voice on Profile, Explore &amp; Find before they connect.
          </p>
        </div>
      </div>

      {activePlaybackUrl && (
        <audio
          ref={audioRef}
          src={activePlaybackUrl}
          preload="metadata"
          playsInline
          onCanPlay={() => setIsAudioLoading(false)}
          onPlaying={() => {
            setIsAudioLoading(false);
            setIsPlaying(true);
          }}
          onWaiting={() => setIsAudioLoading(true)}
          onPause={() => {
            setIsPlaying(false);
            setIsAudioLoading(false);
          }}
          onEnded={() => {
            setIsPlaying(false);
            setIsAudioLoading(false);
          }}
          onError={() => {
            setIsPlaying(false);
            setIsAudioLoading(false);
          }}
          className="hidden"
        />
      )}

      {isRecording && (
        <div className="space-y-2 rounded-2xl border border-rose-500/35 bg-rose-500/10 p-3">
          <div className="flex items-center justify-between text-xs font-black text-rose-300">
            <span className="inline-flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse" />
              Recording crystal-clear voice...
            </span>
            <span className="font-mono tabular-nums">
              0:{String(seconds).padStart(2, '0')} / 0:{MAX_SECONDS}
            </span>
          </div>
          <div className="flex items-end justify-center gap-1.5 h-6">
            {levelMultipliers.map((mult, idx) => {
              const heightPct = Math.max(18, Math.min(100, Math.round(audioLevel * mult)));
              return (
                <span
                  key={idx}
                  className="w-1.5 rounded-full bg-gradient-to-t from-rose-500 to-amber-300 transition-[height] duration-100"
                  style={{ height: `${heightPct}%` }}
                />
              );
            })}
          </div>
          <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-amber-400 via-rose-500 to-fuchsia-500 transition-[width] duration-300"
              style={{ width: `${Math.min(100, (seconds / MAX_SECONDS) * 100)}%` }}
            />
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2.5 relative z-10">
        {!isRecording ? (
          <button
            type="button"
            disabled={isDeleting || isUploading || isStarting}
            onClick={() => void startRecording()}
            className="inline-flex items-center justify-center gap-2 min-h-[48px] px-5 rounded-2xl bg-gradient-to-r from-amber-400 to-yellow-500 text-black font-black text-xs uppercase tracking-wider shadow-[0_6px_20px_rgba(245,196,81,0.3)] hover:brightness-105 active:scale-95 transition touch-manipulation select-none cursor-pointer disabled:opacity-60"
          >
            {isStarting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Mic className="w-4 h-4" />
            )}
            {isStarting
              ? 'Starting mic...'
              : savedUrl || recordedBlob
              ? 'Re-Record (15s)'
              : 'Record Voice Bio'}
          </button>
        ) : (
          <button
            type="button"
            onClick={stopRecording}
            className="inline-flex items-center justify-center gap-2 min-h-[48px] px-5 rounded-2xl bg-rose-500 text-white font-black text-xs uppercase tracking-wider shadow-lg hover:bg-rose-400 active:scale-95 transition touch-manipulation select-none cursor-pointer"
          >
            <Square className="w-4 h-4 fill-white" />
            Stop Recording
          </button>
        )}

        {activePlaybackUrl && !isRecording && (
          <button
            type="button"
            disabled={isDeleting}
            onClick={togglePlayback}
            className="inline-flex items-center justify-center gap-2 min-h-[48px] px-4 rounded-2xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold text-white active:scale-95 transition touch-manipulation select-none cursor-pointer disabled:opacity-50"
          >
            {isAudioLoading ? (
              <Loader2 className="w-4 h-4 animate-spin text-amber-300" />
            ) : isPlaying ? (
              <Pause className="w-4 h-4 text-amber-300" />
            ) : (
              <Play className="w-4 h-4 text-amber-300" />
            )}
            {isAudioLoading
              ? 'Loading...'
              : isPlaying
              ? 'Pause'
              : recordedBlob
              ? 'Play Preview'
              : 'Play Saved Vibe'}
          </button>
        )}

        {recordedBlob && !isRecording && (
          <>
            <button
              type="button"
              disabled={isUploading}
              onClick={() => void handleUpload()}
              className="inline-flex items-center justify-center gap-2 min-h-[48px] px-5 rounded-2xl bg-emerald-400 hover:bg-emerald-300 text-black font-black text-xs uppercase tracking-wider shadow-lg active:scale-95 transition touch-manipulation select-none cursor-pointer disabled:opacity-50"
            >
              {isUploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
              {isUploading ? 'Saving...' : 'Save Voice Bio'}
            </button>
            <button
              type="button"
              disabled={isUploading}
              onClick={handleDiscardRecorded}
              className="inline-flex items-center justify-center gap-1.5 min-h-[48px] px-4 rounded-2xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-xs font-bold text-rose-300 active:scale-95 transition touch-manipulation select-none cursor-pointer disabled:opacity-50"
            >
              <Trash2 className="w-4 h-4" />
              Discard
            </button>
          </>
        )}

        {savedUrl && !isRecording && (
          <button
            type="button"
            disabled={isDeleting || isUploading}
            onClick={() => void handleDelete()}
            className="inline-flex items-center justify-center gap-1.5 min-h-[48px] px-4 rounded-2xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/50 text-xs font-black text-rose-300 hover:text-rose-200 active:scale-95 transition touch-manipulation select-none cursor-pointer disabled:opacity-50"
          >
            {isDeleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
            {isDeleting ? 'Deleting...' : 'Delete Voice Bio'}
          </button>
        )}
      </div>
    </div>
  );
}
