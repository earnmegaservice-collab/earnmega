'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Phone, PhoneOff, Video, MessageCircle } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { supabase } from '@/utils/supabase';
import { authFetch } from '@/utils/authFetch';
import { useAuth } from '@/context/AuthContext';
import { flagForCountry } from '@/lib/geoDetect';

interface IncomingCallPayload {
  callId: string;
  roomId: string;
  callerId: string;
  callerName: string;
  callerAvatar?: string;
  callerCountry?: string;
  callerFlag?: string;
  callType: 'voice' | 'video';
  isTest?: boolean;
}

class LuxuryRingtoneEngine {
  private ctx: AudioContext | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;

  start() {
    if (this.running || typeof window === 'undefined') return;
    this.running = true;

    const playChimeBurst = () => {
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (!AudioCtx) return;
        if (!this.ctx) this.ctx = new AudioCtx();
        const ctx = this.ctx;
        if (ctx.state === 'suspended') {
          ctx.resume().catch(() => {});
        }
        const now = ctx.currentTime;
        // Warm dual-tone harmonic gold ring pattern (no external MP3)
        const notes = [
          { freq: 523.25, t: 0, dur: 0.24 },
          { freq: 659.25, t: 0.14, dur: 0.26 },
          { freq: 783.99, t: 0.28, dur: 0.42 },
          { freq: 1046.5, t: 0.28, dur: 0.46 },
        ];
        for (const n of notes) {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(n.freq, now + n.t);
          gain.gain.setValueAtTime(0.001, now + n.t);
          gain.gain.linearRampToValueAtTime(0.11, now + n.t + 0.03);
          gain.gain.exponentialRampToValueAtTime(0.001, now + n.t + n.dur);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + n.t);
          osc.stop(now + n.t + n.dur + 0.02);
        }
      } catch {
        // Ignore autoplay restrictions
      }
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        try {
          navigator.vibrate([450, 200, 450]);
        } catch {}
      }
    };

    playChimeBurst();
    this.timer = setInterval(playChimeBurst, 2200);
  }

  stop() {
    this.running = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.ctx) {
      try {
        this.ctx.close().catch(() => {});
      } catch {}
      this.ctx = null;
    }
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      try {
        navigator.vibrate(0);
      } catch {}
    }
  }
}

export default function IncomingCallOverlay() {
  const { user } = useAuth();
  const [incoming, setIncoming] = useState<IncomingCallPayload | null>(null);
  const [busy, setBusy] = useState(false);
  const ringtoneRef = useRef<LuxuryRingtoneEngine | null>(null);
  const dismissedIdsRef = useRef<Set<string>>(new Set());

  const clearIncoming = useCallback((callId?: string) => {
    if (callId) dismissedIdsRef.current.add(callId);
    ringtoneRef.current?.stop();
    setIncoming((prev) => (!callId || prev?.callId === callId ? null : prev));
  }, []);

  const showIncoming = useCallback((payload: IncomingCallPayload) => {
    if (!payload?.callId || dismissedIdsRef.current.has(payload.callId)) return;
    setIncoming(payload);
    if (!ringtoneRef.current) {
      ringtoneRef.current = new LuxuryRingtoneEngine();
    }
    ringtoneRef.current.start();
  }, []);

  const handleAnswer = useCallback(async () => {
    if (!incoming || busy) return;
    setBusy(true);
    const active = incoming;
    clearIncoming(active.callId);

    try {
      if (!active.isTest) {
        authFetch('/api/calls/respond', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ callId: active.callId, action: 'answer' }),
        }).catch(() => {});
      }

      window.dispatchEvent(
        new CustomEvent('horpal:join-call', {
          detail: {
            callId: active.callId,
            roomId: active.roomId,
            callType: active.callType === 'video' ? 'video' : 'audio',
          },
        })
      );
      if (active.isTest) {
        toast.success('Test ring answered successfully! Audio & push are ready.');
      }
    } finally {
      setBusy(false);
    }
  }, [incoming, busy, clearIncoming]);

  const handleDecline = useCallback(async () => {
    if (!incoming || busy) return;
    setBusy(true);
    const active = incoming;
    clearIncoming(active.callId);

    try {
      if (!active.isTest) {
        await authFetch('/api/calls/respond', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ callId: active.callId, action: 'decline' }),
        }).catch(() => {});
      }
      window.dispatchEvent(new CustomEvent('horpal:decline-call', { detail: { callId: active.callId } }));
    } finally {
      setBusy(false);
    }
  }, [incoming, busy, clearIncoming]);

  const handleQuickReply = useCallback(async () => {
    if (!incoming || busy) return;
    setBusy(true);
    const active = incoming;
    clearIncoming(active.callId);

    try {
      if (!active.isTest) {
        await authFetch('/api/calls/respond', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            callId: active.callId,
            action: 'quick_reply',
            quickReplyText: "Can't talk now, message me 💬",
          }),
        }).catch(() => {});
      }
      toast.success("Sent quick reply to " + active.callerName);
    } finally {
      setBusy(false);
    }
  }, [incoming, busy, clearIncoming]);

  // Listen to Service Worker postMessage events
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;

    const onSwMessage = (event: MessageEvent) => {
      const msg = event.data;
      if (!msg) return;

      if (msg.type === 'HORPAL_INCOMING_CALL' && msg.payload) {
        const p = msg.payload;
        if (p.callerId && user?.id && p.callerId === user.id && !p.isTest) return;
        showIncoming({
          callId: String(p.callId || ''),
          roomId: String(p.roomId || p.roomName || ''),
          callerId: String(p.callerId || ''),
          callerName: String(p.callerName || 'HorPal Member'),
          callerAvatar: p.callerAvatar || '',
          callerCountry: p.callerCountry || '',
          callerFlag: p.callerFlag || '',
          callType: p.callType === 'video' ? 'video' : 'voice',
          isTest: Boolean(p.isTest),
        });
      } else if (msg.type === 'HORPAL_CALL_ENDED') {
        clearIncoming(msg.payload?.callId);
      } else if (msg.type === 'DECLINE_CALL_FROM_OS') {
        clearIncoming(msg.data?.callId);
      }
    };

    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', onSwMessage);
    };
  }, [user?.id, showIncoming, clearIncoming]);

  // Listen to Supabase Realtime call_sessions changes
  useEffect(() => {
    if (!user?.id) return;

    const channel = supabase
      .channel(`horpal_incoming_calls_${user.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'call_sessions' },
        async (payload: any) => {
          const row = payload?.new;
          if (!row) return;
          const targetId = row.callee_id || row.receiver_id;
          const isForMe =
            targetId === user.id ||
            (Array.isArray(row.participant_ids) &&
              row.participant_ids.includes(user.id) &&
              row.caller_id !== user.id);
          if (!isForMe) return;

          if (row.status !== 'ringing') {
            clearIncoming(String(row.id));
            return;
          }

          if (row.caller_id === user.id) return;

          let callerCountry = '';
          let callerFlag = '';
          let callerAvatar = row.caller_avatar || '';
          let callerName = row.caller_name || 'HorPal Member';

          try {
            const { data: prof } = await supabase
              .from('profiles')
              .select('username, full_name, avatar_url, country_code, country_name')
              .eq('id', row.caller_id)
              .maybeSingle();
            if (prof) {
              callerName = prof.username || prof.full_name || callerName;
              callerAvatar = prof.avatar_url || callerAvatar;
              callerCountry = prof.country_name || '';
              callerFlag = flagForCountry(prof.country_code);
            }
          } catch {}

          showIncoming({
            callId: String(row.id),
            roomId: String(row.room_name || row.room_id || ''),
            callerId: String(row.caller_id),
            callerName,
            callerAvatar,
            callerCountry,
            callerFlag,
            callType: row.call_type === 'video' ? 'video' : 'voice',
          });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user?.id, showIncoming, clearIncoming]);

  // Handle ?autoAnswer=1 deep link from closed-app notification tap
  useEffect(() => {
    if (typeof window === 'undefined' || !user?.id) return;
    const params = new URLSearchParams(window.location.search);
    const callId = params.get('incomingCallId');
    const roomId = params.get('roomId');
    const autoAnswer = params.get('autoAnswer');
    const callType = params.get('callType') === 'video' ? 'video' : 'audio';

    if (callId && roomId && autoAnswer === '1') {
      const cleanUrl = window.location.pathname;
      window.history.replaceState({}, '', cleanUrl);
      authFetch('/api/calls/respond', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ callId, action: 'answer' }),
      }).catch(() => {});
      window.dispatchEvent(
        new CustomEvent('horpal:join-call', { detail: { callId, roomId, callType } })
      );
    }
  }, [user?.id]);

  // Cleanup ringtone on unmount
  useEffect(() => {
    return () => {
      ringtoneRef.current?.stop();
    };
  }, []);

  return (
    <AnimatePresence>
      {incoming && (
        <motion.div
          key={incoming.callId}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[2147483645] flex flex-col items-center justify-between bg-[#060608]/95 backdrop-blur-3xl px-6 text-white"
          style={{
            paddingTop: 'max(3.5rem, env(safe-area-inset-top))',
            paddingBottom: 'max(2.5rem, env(safe-area-inset-bottom))',
          }}
        >
          {/* Ambient dark-gold radial aura */}
          <div className="pointer-events-none absolute inset-0 overflow-hidden">
            <div className="absolute left-1/2 top-1/3 h-80 w-80 -translate-x-1/2 -translate-y-1/2 rounded-full bg-amber-500/20 blur-[110px]" />
            <div className="absolute left-1/2 bottom-1/4 h-72 w-72 -translate-x-1/2 rounded-full bg-emerald-500/15 blur-[100px]" />
          </div>

          {/* Header Badge */}
          <div className="relative z-10 flex flex-col items-center gap-2">
            <div className="flex items-center gap-2 rounded-full border border-amber-400/40 bg-amber-500/10 px-4 py-1.5 backdrop-blur-md">
              {incoming.callType === 'video' ? (
                <Video className="h-3.5 w-3.5 text-amber-300" />
              ) : (
                <Phone className="h-3.5 w-3.5 text-amber-300" />
              )}
              <span className="text-[11px] font-black uppercase tracking-[0.22em] text-amber-200">
                Incoming {incoming.callType === 'video' ? 'Video' : 'Voice'} Call
              </span>
            </div>
          </div>

          {/* Center Pulsing Caller Avatar */}
          <div className="relative z-10 flex flex-col items-center text-center">
            <div className="relative mb-8 flex items-center justify-center">
              <motion.div
                animate={{ scale: [1, 1.55], opacity: [0.55, 0] }}
                transition={{ duration: 1.8, repeat: Infinity, ease: 'easeOut' }}
                className="absolute h-36 w-36 rounded-full border-2 border-amber-400/60"
              />
              <motion.div
                animate={{ scale: [1, 1.9], opacity: [0.35, 0] }}
                transition={{ duration: 1.8, delay: 0.6, repeat: Infinity, ease: 'easeOut' }}
                className="absolute h-36 w-36 rounded-full border border-amber-300/40"
              />
              <div className="relative h-36 w-36 overflow-hidden rounded-full border-[3px] border-amber-400/90 bg-zinc-900 shadow-[0_0_55px_rgba(245,197,66,0.45)]">
                {incoming.callerAvatar ? (
                  <img
                    src={incoming.callerAvatar}
                    alt={incoming.callerName}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-amber-500/30 to-zinc-900 text-4xl font-black text-amber-200">
                    {incoming.callerName.slice(0, 2).toUpperCase()}
                  </div>
                )}
              </div>
            </div>

            <h2 className="text-3xl font-black tracking-tight text-white drop-shadow-xl">
              {incoming.callerName}
            </h2>
            {(incoming.callerFlag || incoming.callerCountry) && (
              <p className="mt-2 text-sm font-semibold text-amber-200/85">
                {[incoming.callerFlag, incoming.callerCountry].filter(Boolean).join(' ')}
              </p>
            )}
            <p className="mt-3 text-xs font-medium uppercase tracking-[0.25em] text-zinc-400 animate-pulse">
              Ringing on HorPal...
            </p>
          </div>

          {/* Actions Footer */}
          <div className="relative z-10 flex w-full max-w-sm flex-col items-center gap-6">
            <button
              type="button"
              onClick={handleQuickReply}
              disabled={busy}
              className="flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-5 py-2.5 text-xs font-bold text-white/90 backdrop-blur-xl transition hover:bg-white/20 active:scale-95"
            >
              <MessageCircle className="h-4 w-4 text-amber-300" />
              <span>Can&apos;t talk now, message me</span>
            </button>

            <div className="flex w-full items-center justify-around">
              <div className="flex flex-col items-center gap-2">
                <button
                  type="button"
                  onClick={handleDecline}
                  disabled={busy}
                  aria-label="Decline call"
                  className="flex h-[72px] w-[72px] items-center justify-center rounded-full bg-gradient-to-br from-red-500 to-rose-700 text-white shadow-[0_0_35px_rgba(239,68,68,0.55)] transition active:scale-90 hover:scale-105"
                >
                  <PhoneOff className="h-8 w-8" />
                </button>
                <span className="text-xs font-bold text-zinc-400">Decline</span>
              </div>

              <div className="flex flex-col items-center gap-2">
                <motion.button
                  type="button"
                  animate={{ scale: [1, 1.07, 1] }}
                  transition={{ duration: 1.1, repeat: Infinity }}
                  onClick={handleAnswer}
                  disabled={busy}
                  aria-label="Answer call"
                  className="flex h-[72px] w-[72px] items-center justify-center rounded-full bg-gradient-to-br from-emerald-400 to-green-600 text-white shadow-[0_0_40px_rgba(16,185,129,0.65)] transition active:scale-90"
                >
                  {incoming.callType === 'video' ? (
                    <Video className="h-8 w-8" />
                  ) : (
                    <Phone className="h-8 w-8" />
                  )}
                </motion.button>
                <span className="text-xs font-bold text-emerald-300">Answer</span>
              </div>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
