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

export default function VoiceBioRecorder({ currentUrl, onSaved }: VoiceBioRecorderProps) {
  const [savedUrl, setSavedUrl] = useState<string | null>(currentUrl || null);
  const [isRecording, setIsRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    setSavedUrl(currentUrl || null);
  }, [currentUrl]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const stopRecording = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setIsRecording(false);
  };

  const startRecording = async () => {
    if (typeof window === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      toast.error('Microphone recording is not supported on this browser.');
      return;
    }
    try {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
        setPreviewUrl(null);
      }
      setRecordedBlob(null);
      setIsPlaying(false);

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const preferredTypes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
      ];
      const mimeType =
        typeof MediaRecorder !== 'undefined'
          ? preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) || ''
          : '';

      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const finalType = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: finalType });
        if (blob.size > 0) {
          setRecordedBlob(blob);
          setPreviewUrl(URL.createObjectURL(blob));
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start(200);
      setSeconds(0);
      setIsRecording(true);

      let elapsed = 0;
      timerRef.current = setInterval(() => {
        elapsed += 1;
        setSeconds(elapsed);
        if (elapsed >= MAX_SECONDS) {
          stopRecording();
        }
      }, 1000);
    } catch (err: any) {
      toast.error(err?.message || 'Microphone access denied. Allow mic permission to record.');
      setIsRecording(false);
    }
  };

  const handleUpload = async () => {
    if (!recordedBlob || isUploading) return;
    setIsUploading(true);
    try {
      const ext = recordedBlob.type.includes('mp4')
        ? 'm4a'
        : recordedBlob.type.includes('ogg')
        ? 'ogg'
        : 'webm';
      const fd = new FormData();
      fd.append('audio', recordedBlob, `voice-bio.${ext}`);

      const res = await authFetch('/api/pillar1/voice-bio', {
        method: 'POST',
        body: fd,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        toast.error(data?.error || 'Could not save voice bio.');
        return;
      }

      setSavedUrl(data.voice_bio_url);
      setRecordedBlob(null);
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
        setPreviewUrl(null);
      }
      if (data.spotlightUnlockedNow) {
        toast.success('⚡ 100% Profile Complete! FREE 30-Min Explore Spotlight Boost activated!', {
          duration: 5000,
        });
      } else {
        toast.success('🎙️ 15s Voice Bio live on your profile!');
      }
      onSaved?.(data.voice_bio_url, Boolean(data.spotlightUnlockedNow));
    } catch (err: any) {
      toast.error(err?.message || 'Upload error.');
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
    setIsPlaying(false);
    setIsDeleting(true);
    try {
      const res = await authFetch('/api/pillar1/voice-bio', { method: 'DELETE' });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success !== false) {
        setSavedUrl(null);
        setRecordedBlob(null);
        if (previewUrl) {
          URL.revokeObjectURL(previewUrl);
          setPreviewUrl(null);
        }
        toast.success('Voice note deleted');
        onSaved?.(null, false);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('horpal:profile-updated', { detail: { voice_bio_url: null } })
          );
        }
      } else {
        toast.error(data?.error || 'Could not delete voice note');
      }
    } catch {
      toast.error('Network error deleting voice note');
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
    setRecordedBlob(null);
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
    }
  };

  const activePlaybackUrl = previewUrl || savedUrl;

  const togglePlayback = () => {
    const audio = audioRef.current;
    if (!audio || !activePlaybackUrl) return;
    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
    } else {
      audio
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => setIsPlaying(false));
    }
  };

  return (
    <div className="rounded-[26px] border border-amber-400/35 bg-gradient-to-br from-amber-500/[0.08] via-[#09090e] to-black p-5 shadow-[0_14px_40px_rgba(0,0,0,0.65)] space-y-3.5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-[0.22em] text-amber-300">
            <Sparkles className="w-3.5 h-3.5" /> Hear My Vibe • 15s Voice Bio
          </div>
          <p className="text-xs text-zinc-400 mt-1">
            Let people hear your real voice on Explore &amp; Find before they connect.
          </p>
        </div>
      </div>

      {activePlaybackUrl && (
        <audio
          ref={audioRef}
          src={activePlaybackUrl}
          onEnded={() => setIsPlaying(false)}
          className="hidden"
        />
      )}

      {/* Recording progress bar */}
      {isRecording && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs font-black text-rose-300">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping" />
              Recording your vibe...
            </span>
            <span className="font-mono">
              0:{String(seconds).padStart(2, '0')} / 0:{MAX_SECONDS}
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-amber-400 via-rose-500 to-fuchsia-500 transition-all duration-300"
              style={{ width: `${Math.min(100, (seconds / MAX_SECONDS) * 100)}%` }}
            />
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2.5">
        {!isRecording ? (
          <button
            type="button"
            disabled={isDeleting || isUploading}
            onClick={() => void startRecording()}
            className="inline-flex items-center gap-2 min-h-[42px] px-4 rounded-2xl bg-gradient-to-r from-amber-400 to-yellow-500 text-black font-black text-xs uppercase tracking-wider shadow-[0_6px_20px_rgba(245,196,81,0.3)] hover:brightness-105 transition cursor-pointer disabled:opacity-50"
          >
            <Mic className="w-4 h-4" />
            {savedUrl || recordedBlob ? 'Re-Record (15s)' : 'Record Voice Bio'}
          </button>
        ) : (
          <button
            type="button"
            onClick={stopRecording}
            className="inline-flex items-center gap-2 min-h-[42px] px-4 rounded-2xl bg-rose-500 text-white font-black text-xs uppercase tracking-wider shadow-lg hover:bg-rose-400 transition cursor-pointer"
          >
            <Square className="w-3.5 h-3.5 fill-white" />
            Stop Recording
          </button>
        )}

        {activePlaybackUrl && !isRecording && (
          <button
            type="button"
            disabled={isDeleting}
            onClick={togglePlayback}
            className="inline-flex items-center gap-2 min-h-[42px] px-4 rounded-2xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold text-white transition cursor-pointer disabled:opacity-50"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5 text-amber-300" /> : <Play className="w-3.5 h-3.5 text-amber-300" />}
            {isPlaying ? 'Pause' : recordedBlob ? 'Preview Clip' : 'Play Saved Vibe'}
          </button>
        )}

        {recordedBlob && !isRecording && (
          <>
            <button
              type="button"
              disabled={isUploading}
              onClick={() => void handleUpload()}
              className="inline-flex items-center gap-2 min-h-[42px] px-4 rounded-2xl bg-emerald-400 hover:bg-emerald-300 text-black font-black text-xs uppercase tracking-wider shadow-lg transition cursor-pointer disabled:opacity-50"
            >
              {isUploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
              {isUploading ? 'Saving...' : 'Save Voice Bio'}
            </button>
            <button
              type="button"
              disabled={isUploading}
              onClick={handleDiscardRecorded}
              className="inline-flex items-center gap-1.5 min-h-[42px] px-3.5 rounded-2xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-xs font-bold text-rose-300 transition cursor-pointer disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Discard
            </button>
          </>
        )}

        {savedUrl && !isRecording && (
          <button
            type="button"
            disabled={isDeleting || isUploading}
            onClick={() => void handleDelete()}
            className="inline-flex items-center gap-1.5 min-h-[42px] px-4 rounded-2xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/50 text-xs font-black text-rose-300 hover:text-rose-200 transition cursor-pointer disabled:opacity-50"
          >
            {isDeleting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
            {isDeleting ? 'Deleting...' : 'Delete Voice Note'}
          </button>
        )}
      </div>
    </div>
  );
}
