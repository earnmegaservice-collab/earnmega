"use client";

import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import { supabase } from '../utils/supabase';
import { authFetch } from '../utils/authFetch';
import { useAuth } from './AuthContext';
import {
    Room,
    RoomEvent,
    Track,
    VideoPresets,
    RemoteParticipant,
    RemoteTrack,
    RemoteTrackPublication,
    Participant,
    LocalVideoTrack,
    LocalAudioTrack,
    AudioPresets,
    ConnectionState,
} from 'livekit-client';
import toast from 'react-hot-toast';
import { DevicePermissionsModal } from '../components/chat/DevicePermissionsModal';

// ─────────────────────────────────────────────────────────────────────────────
// TYPES & STATE MACHINE DEFINITIONS
// ─────────────────────────────────────────────────────────────────────────────
export type CallType = 'audio' | 'video';
export type CallSessionStatus = 'ringing' | 'accepted' | 'declined' | 'ended' | 'missed';
export type CallState = 'idle' | 'calling' | 'ringing' | 'accepted' | 'connected' | 'ended';
export type FacingMode = 'user' | 'environment';

export interface ActiveCall {
    callId: string;
    roomId: string;
    callerId: string;
    callerName: string;
    callerAvatar: string;
    receiverId?: string;
    receiverName?: string;
    receiverAvatar?: string;
    isGroup: boolean;
    groupId?: string;
    groupName?: string;
    callType: CallType;
    status?: CallSessionStatus;
    participantIds?: string[];
    startedAt?: number;
}

interface CallContextType {
    callState: CallState;
    activeCall: ActiveCall | null;
    isMuted: boolean;
    isVideoOff: boolean;
    isSpeakerOn: boolean;
    facingMode: FacingMode;
    callDuration: number;
    remoteParticipants: RemoteParticipant[];
    activeSpeakerIds: string[];
    localVideoTrack: LocalVideoTrack | null;
    localAudioTrack: LocalAudioTrack | null;
    livekitRoom: Room | null;
    participantTrackVersion: number;
    audioPlaybackBlocked: boolean;
    ringtoneBlocked: boolean;
    initiateCall: (
        paramsOrReceiverId:
            | {
                  receiverId: string;
                  receiverName: string;
                  receiverAvatar?: string;
                  callType: CallType;
                  isGroup?: boolean;
                  groupName?: string;
                  participantIds?: string[];
              }
            | string,
        receiverName?: string,
        receiverAvatar?: string,
        callType?: CallType,
        isGroup?: boolean,
        groupName?: string,
        participantIds?: string[]
    ) => Promise<void>;
    joinCall: (roomId: string, callType?: CallType) => Promise<void>;
    acceptCall: () => Promise<void>;
    declineCall: () => Promise<void>;
    endCall: () => Promise<void>;
    toggleMute: () => Promise<void>;
    toggleVideo: () => Promise<void>;
    flipCamera: () => Promise<void>;
    toggleSpeaker: () => void;
    unlockAudio: () => Promise<void>;
}

const CallContext = createContext<CallContextType | undefined>(undefined);

// ─────────────────────────────────────────────────────────────────────────────
// DETERMINISTIC ROOM ID HELPERS
// ─────────────────────────────────────────────────────────────────────────────
export function getDeterministicRoomId(params: {
    callerId: string;
    receiverId: string;
    isGroup?: boolean;
    groupId?: string;
}): string {
    if (params.isGroup) {
        const gId = String(params.groupId || params.receiverId).replace(/^call_group_/, '');
        return `call_group_${gId}`;
    }
    const cleanCaller = String(params.callerId).trim();
    const cleanReceiver = String(params.receiverId).trim();
    const sorted = [cleanCaller, cleanReceiver].sort().join('_');
    return `call_dm_${sorted}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// SYNTHESIZED WAV GENERATOR (Zero-Dependency Guaranteed HTML5 + WebAudio Ring)
// ─────────────────────────────────────────────────────────────────────────────
function generateToneWavDataUri(options: {
    freq1: number;
    freq2: number;
    toneDurationSec: number;
    silenceDurationSec: number;
    volume?: number;
    doubleBurst?: boolean;
}): string {
    if (typeof window === 'undefined') return '';
    const sampleRate = 8000;
    const {
        freq1,
        freq2,
        toneDurationSec,
        silenceDurationSec,
        volume = 0.75,
        doubleBurst = true,
    } = options;
    const totalSec = toneDurationSec + silenceDurationSec;
    const numSamples = Math.floor(sampleRate * totalSec);
    const toneSamples = Math.floor(sampleRate * toneDurationSec);

    const buffer = new ArrayBuffer(44 + numSamples * 2);
    const view = new DataView(buffer);

    const writeString = (offset: number, str: string) => {
        for (let i = 0; i < str.length; i++) {
            view.setUint8(offset + i, str.charCodeAt(i));
        }
    };

    // RIFF WAV Header (44.1kHz 16-bit Mono PCM)
    writeString(0, 'RIFF');
    view.setUint32(4, 36 + numSamples * 2, true);
    writeString(8, 'WAVE');
    writeString(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeString(36, 'data');
    view.setUint32(40, numSamples * 2, true);

    const burst1End = doubleBurst ? Math.floor(toneSamples * 0.42) : toneSamples;
    const burst2Start = doubleBurst ? Math.floor(toneSamples * 0.56) : toneSamples + 1;

    for (let i = 0; i < numSamples; i++) {
        let sample = 0;
        const inBurst1 = i < burst1End;
        const inBurst2 = doubleBurst && i >= burst2Start && i < toneSamples;

        if (inBurst1 || inBurst2) {
            const t = i / sampleRate;
            const burstPos = inBurst1 ? i : i - burst2Start;
            const burstLen = inBurst1 ? burst1End : toneSamples - burst2Start;
            const fadeSamples = Math.min(800, Math.floor(burstLen * 0.08));
            let env = 1;
            if (burstPos < fadeSamples) env = burstPos / fadeSamples;
            else if (burstLen - burstPos < fadeSamples) env = (burstLen - burstPos) / fadeSamples;

            // Rich dual-tone + overtone harmonics so it cuts through clearly on all speakers
            const wave =
                0.42 * Math.sin(2 * Math.PI * freq1 * t) +
                0.42 * Math.sin(2 * Math.PI * freq2 * t) +
                0.16 * Math.sin(2 * Math.PI * (freq1 * 2) * t);
            sample = wave * volume * env;
        }

        const pcmValue = Math.max(-1, Math.min(1, sample));
        view.setInt16(44 + i * 2, pcmValue < 0 ? pcmValue * 0x8000 : pcmValue * 0x7fff, true);
    }

    const bytes = new Uint8Array(buffer);
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
        binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunkSize)));
    }
    return `data:audio/wav;base64,${btoa(binary)}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// CALL SOUND, VIBRATION & DESKTOP NOTIFICATION ENGINE
// ─────────────────────────────────────────────────────────────────────────────
export class CallSoundEngine {
    private static ctx: AudioContext | null = null;
    private static loopTimer: ReturnType<typeof setInterval> | null = null;
    private static vibrateTimer: ReturnType<typeof setInterval> | null = null;
    private static htmlAudio: HTMLAudioElement | null = null;
    private static incomingWavUri: string | null = null;
    private static outgoingWavUri: string | null = null;
    private static silentWavUri: string | null = null;
    private static activeNotification: Notification | null = null;
    private static isPlaying = false;
    private static mode: 'idle' | 'outgoing' | 'incoming' = 'idle';
    private static audioUnlocked = false;

    private static getContext(): AudioContext | null {
        if (typeof window === 'undefined') return null;
        if (!this.ctx || this.ctx.state === 'closed') {
            const AudioCtx =
                window.AudioContext ||
                (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
            if (AudioCtx) {
                this.ctx = new AudioCtx();
                this.ctx.onstatechange = () => {
                    if (this.isPlaying && this.mode !== 'idle' && this.ctx && this.ctx.state === 'suspended') {
                        this.ctx.resume().catch(() => {});
                    }
                };
            }
        }
        return this.ctx;
    }

    private static getPersistentAudioElement(): HTMLAudioElement | null {
        if (typeof window === 'undefined' || typeof document === 'undefined') return null;
        if (!this.htmlAudio) {
            const el = document.createElement('audio');
            el.setAttribute('playsinline', 'true');
            el.setAttribute('webkit-playsinline', 'true');
            el.preload = 'auto';
            el.style.display = 'none';
            el.addEventListener('pause', () => {
                // If getUserMedia or WebRTC hardware init pauses the audio element while ringing/calling, auto-resume!
                if (this.isPlaying && this.mode !== 'idle') {
                    setTimeout(() => {
                        if (this.isPlaying && this.mode !== 'idle' && el.paused) {
                            el.play().catch(() => {});
                        }
                    }, 60);
                }
            });
            document.body.appendChild(el);
            this.htmlAudio = el;
        }
        return this.htmlAudio;
    }

    public static warmUp() {
        if (typeof window === 'undefined') return;
        try {
            if (!this.incomingWavUri) {
                // Incoming ringtone: classic loud dual-burst 440Hz + 480Hz phone ring
                this.incomingWavUri = generateToneWavDataUri({
                    freq1: 440,
                    freq2: 480,
                    toneDurationSec: 1.2,
                    silenceDurationSec: 1.2,
                    volume: 0.85,
                    doubleBurst: true,
                });
                // Outgoing calling ringback: classic 425Hz + 450Hz single-burst dialback tone
                this.outgoingWavUri = generateToneWavDataUri({
                    freq1: 425,
                    freq2: 450,
                    toneDurationSec: 1.1,
                    silenceDurationSec: 1.7,
                    volume: 0.75,
                    doubleBurst: false,
                });
                // Tiny silent WAV to pre-unlock the persistent <audio> element on user gesture
                this.silentWavUri = generateToneWavDataUri({
                    freq1: 440,
                    freq2: 440,
                    toneDurationSec: 0.05,
                    silenceDurationSec: 0.05,
                    volume: 0.0001,
                    doubleBurst: false,
                });
            }

            const ctx = this.getContext();
            if (ctx && ctx.state === 'suspended') {
                ctx.resume().catch(() => {});
            }

            // Pre-unlock persistent HTMLAudioElement on user interaction when idle
            const audioEl = this.getPersistentAudioElement();
            if (audioEl && !this.audioUnlocked && this.mode === 'idle' && this.silentWavUri) {
                audioEl.src = this.silentWavUri;
                audioEl.loop = false;
                audioEl.volume = 0.01;
                audioEl
                    .play()
                    .then(() => {
                        this.audioUnlocked = true;
                        if (this.mode === 'idle') {
                            audioEl.pause();
                            audioEl.currentTime = 0;
                        }
                    })
                    .catch(() => {});
            } else if (this.isPlaying && this.mode !== 'idle') {
                this.ensurePlaying();
            }
        } catch {}
    }

    // Ensures neither getUserMedia nor WebRTC hardware init silences an active ring/dial tone
    public static ensurePlaying() {
        if (!this.isPlaying || this.mode === 'idle') return;
        try {
            const ctx = this.getContext();
            if (ctx && ctx.state === 'suspended') {
                ctx.resume().catch(() => {});
            }
            const audioEl = this.getPersistentAudioElement();
            const targetSrc = this.mode === 'incoming' ? this.incomingWavUri : this.outgoingWavUri;
            if (audioEl && targetSrc) {
                if (audioEl.src !== targetSrc) {
                    audioEl.src = targetSrc;
                }
                audioEl.loop = true;
                audioEl.volume = this.mode === 'incoming' ? 0.95 : 0.8;
                if (audioEl.paused) {
                    audioEl.play().catch(() => {});
                }
            }
        } catch {}
    }

    private static async playOutgoingWebAudioPulse() {
        if (!this.isPlaying || this.mode !== 'outgoing') return;
        try {
            const ctx = this.getContext();
            if (!ctx) return;
            if (ctx.state === 'suspended') {
                await ctx.resume().catch(() => {});
            }
            if (!this.isPlaying || this.mode !== 'outgoing' || ctx.state !== 'running') return;

            const start = ctx.currentTime + 0.02;
            const duration = 1.1;

            const osc1 = ctx.createOscillator();
            const osc2 = ctx.createOscillator();
            const gain = ctx.createGain();

            osc1.type = 'sine';
            osc2.type = 'sine';
            osc1.frequency.setValueAtTime(425, start);
            osc2.frequency.setValueAtTime(450, start);

            gain.gain.setValueAtTime(0.001, start);
            gain.gain.linearRampToValueAtTime(0.28, start + 0.04);
            gain.gain.setValueAtTime(0.28, start + duration - 0.05);
            gain.gain.linearRampToValueAtTime(0.0001, start + duration);

            osc1.connect(gain);
            osc2.connect(gain);
            gain.connect(ctx.destination);

            osc1.start(start);
            osc2.start(start);
            osc1.stop(start + duration + 0.02);
            osc2.stop(start + duration + 0.02);
        } catch {}
    }

    private static async playIncomingWebAudioBurst() {
        if (!this.isPlaying || this.mode !== 'incoming') return;
        try {
            const ctx = this.getContext();
            if (!ctx) return;
            if (ctx.state === 'suspended') {
                await ctx.resume().catch(() => {});
            }
            if (!this.isPlaying || this.mode !== 'incoming' || ctx.state !== 'running') return;

            const baseTime = ctx.currentTime + 0.02;
            const triggerChord = (startOffset: number, duration: number) => {
                const start = baseTime + startOffset;
                const osc1 = ctx.createOscillator();
                const osc2 = ctx.createOscillator();
                const osc3 = ctx.createOscillator();
                const gain = ctx.createGain();

                osc1.type = 'sine';
                osc2.type = 'sine';
                osc3.type = 'triangle';
                osc1.frequency.setValueAtTime(440, start);
                osc2.frequency.setValueAtTime(480, start);
                osc3.frequency.setValueAtTime(880, start);

                gain.gain.setValueAtTime(0.001, start);
                gain.gain.linearRampToValueAtTime(0.35, start + 0.03);
                gain.gain.setValueAtTime(0.35, start + duration - 0.04);
                gain.gain.linearRampToValueAtTime(0.0001, start + duration);

                osc1.connect(gain);
                osc2.connect(gain);
                osc3.connect(gain);
                gain.connect(ctx.destination);

                osc1.start(start);
                osc2.start(start);
                osc3.start(start);
                osc1.stop(start + duration + 0.02);
                osc2.stop(start + duration + 0.02);
                osc3.stop(start + duration + 0.02);
            };

            // Classic double-ring phone cadence: 400ms ring, 200ms gap, 450ms ring
            triggerChord(0, 0.4);
            triggerChord(0.6, 0.45);
        } catch {}
    }

    private static stopAudioOnly() {
        this.isPlaying = false;
        this.mode = 'idle';

        if (this.loopTimer) {
            clearInterval(this.loopTimer);
            this.loopTimer = null;
        }
        if (this.vibrateTimer) {
            clearInterval(this.vibrateTimer);
            this.vibrateTimer = null;
        }
        if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
            try {
                navigator.vibrate(0);
            } catch {}
        }
        if (this.htmlAudio) {
            try {
                this.htmlAudio.pause();
                this.htmlAudio.currentTime = 0;
            } catch {}
        }
    }

    public static startOutgoingRing() {
        if (this.isPlaying && this.mode === 'outgoing') {
            this.ensurePlaying();
            return;
        }
        // CRITICAL: Never post CLOSE_CALL_NOTIFICATION when starting a ring!
        this.stopAudioOnly();
        this.warmUp();
        this.isPlaying = true;
        this.mode = 'outgoing';

        // 1. Start looping persistent HTML5 Audio Element
        const audioEl = this.getPersistentAudioElement();
        if (audioEl && this.outgoingWavUri) {
            try {
                if (audioEl.src !== this.outgoingWavUri) {
                    audioEl.src = this.outgoingWavUri;
                }
                audioEl.loop = true;
                audioEl.volume = 0.9;
                audioEl.currentTime = 0;
                audioEl.play().catch(() => {});
            } catch {}
        }

        // 2. Start Web Audio API Synthesizer Loop + Self-Healing Check
        this.playOutgoingWebAudioPulse();
        this.loopTimer = setInterval(() => {
            if (!this.isPlaying || this.mode !== 'outgoing') return;
            this.ensurePlaying();
            this.playOutgoingWebAudioPulse();
        }, 2800);
    }

    public static startIncomingRing(
        callInfo?: {
            callId: string;
            roomId?: string;
            callerId?: string;
            callerName: string;
            callerAvatar?: string;
            callType: CallType;
            isGroup?: boolean;
            groupId?: string;
            groupName?: string;
        },
        onAutoplayBlocked?: (blocked: boolean) => void
    ) {
        // CRITICAL: Never post CLOSE_CALL_NOTIFICATION when starting an incoming ring!
        this.stopAudioOnly();
        this.warmUp();
        this.isPlaying = true;
        this.mode = 'incoming';

        // 1. Start looping persistent HTML5 Audio Element (loud, reliable dual-harmonic phone ring)
        const audioEl = this.getPersistentAudioElement();
        let htmlBlocked = false;
        if (audioEl && this.incomingWavUri) {
            try {
                audioEl.src = this.incomingWavUri;
                audioEl.loop = true;
                audioEl.volume = 0.95;
                audioEl.currentTime = 0;
                const playPromise = audioEl.play();
                if (playPromise && typeof playPromise.then === 'function') {
                    playPromise
                        .then(() => {
                            onAutoplayBlocked?.(false);
                        })
                        .catch(() => {
                            htmlBlocked = true;
                            const ctx = this.getContext();
                            if (!ctx || ctx.state !== 'running') {
                                onAutoplayBlocked?.(true);
                            }
                        });
                }
            } catch {
                htmlBlocked = true;
            }
        }

        // 2. Start Web Audio API Dual-Tone Ringtone Loop + Self-Healing Check
        this.playIncomingWebAudioBurst();
        const ctxNow = this.getContext();
        if (htmlBlocked && (!ctxNow || ctxNow.state !== 'running')) {
            onAutoplayBlocked?.(true);
        }
        let tickCount = 0;
        this.loopTimer = setInterval(() => {
            if (!this.isPlaying || this.mode !== 'incoming') return;
            tickCount++;
            this.ensurePlaying();
            this.playIncomingWebAudioBurst();

            // Re-fire ServiceWorker OS notification with renotify:true when app is minimized/backgrounded so OS sound continues ringing
            if (
                callInfo &&
                tickCount % 2 === 0 &&
                typeof document !== 'undefined' &&
                document.visibilityState !== 'visible' &&
                typeof navigator !== 'undefined' &&
                'serviceWorker' in navigator
            ) {
                navigator.serviceWorker.controller?.postMessage({
                    type: 'INCOMING_CALL',
                    payload: callInfo,
                });
            }
        }, 2800);

        // 3. Device Vibration Loop
        if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
            try {
                navigator.vibrate([600, 300, 600, 300]);
                this.vibrateTimer = setInterval(() => {
                    if (this.isPlaying && this.mode === 'incoming') {
                        try {
                            navigator.vibrate([600, 300, 600, 300]);
                        } catch {}
                    }
                }, 2800);
            } catch {}
        }

        // 4. Service Worker System Notification (Works even when browser is minimized / outside the app)
        if (typeof window !== 'undefined' && 'Notification' in window && callInfo) {
            const triggerOsCallNotification = async () => {
                try {
                    const callerTitle = callInfo.callerName || 'HorPal Call';
                    const targetUrl = callInfo.callId
                        ? `/?incomingCall=${encodeURIComponent(callInfo.callId)}&incomingCallId=${encodeURIComponent(
                              callInfo.callId
                          )}&roomId=${encodeURIComponent(
                              callInfo.roomId || ''
                          )}&callType=${encodeURIComponent(callInfo.callType)}`
                        : '/';

                    if ('serviceWorker' in navigator) {
                        const reg = await navigator.serviceWorker.ready.catch(() => null);
                        if (reg && 'showNotification' in reg) {
                            await reg.showNotification(callerTitle, {
                                body: `Incoming HorPal ${callInfo.callType === 'video' ? 'Video' : 'Voice'} Call - Tap to Answer`,
                                icon: callInfo.callerAvatar || '/icon-192x192.png',
                                badge: '/icon-192x192.png',
                                tag: callInfo.callId ? `horpal-call-${callInfo.callId}` : 'incoming-call',
                                renotify: true,
                                requireInteraction: true,
                                silent: false,
                                vibrate: [600, 300, 600, 300],
                                actions: [
                                    { action: 'answer', title: 'Answer' },
                                    { action: 'decline', title: 'Decline' },
                                ],
                                data: {
                                    type: 'call',
                                    callId: callInfo.callId,
                                    roomId: callInfo.roomId || '',
                                    callerId: callInfo.callerId || '',
                                    callerName: callerTitle,
                                    callerAvatar: callInfo.callerAvatar || '',
                                    callType: callInfo.callType,
                                    isGroup: !!callInfo.isGroup,
                                    groupId: callInfo.groupId || '',
                                    groupName: callInfo.groupName || '',
                                    url: targetUrl,
                                },
                            } as NotificationOptions);
                            return;
                        }
                    }

                    if (this.activeNotification) {
                        this.activeNotification.close();
                    }
                    this.activeNotification = new Notification(callerTitle, {
                        body: 'Incoming HorPal Call - Tap to Answer',
                        icon: callInfo.callerAvatar || '/icon-192x192.png',
                        badge: '/icon-192x192.png',
                        tag: callInfo.callId ? `horpal-call-${callInfo.callId}` : 'incoming-call',
                        requireInteraction: true,
                    });
                    this.activeNotification.onclick = () => {
                        window.focus();
                        this.activeNotification?.close();
                    };
                } catch {}
            };

            if (Notification.permission === 'granted') {
                triggerOsCallNotification();
            } else if (Notification.permission !== 'denied') {
                Notification.requestPermission()
                    .then((perm) => {
                        if (perm === 'granted' && this.isPlaying) {
                            triggerOsCallNotification();
                        }
                    })
                    .catch(() => {});
            }
        }
    }

    public static stopAllCallSounds(dismissCallId?: string | boolean) {
        this.stopAudioOnly();

        if (this.activeNotification) {
            try {
                this.activeNotification.close();
            } catch {}
            this.activeNotification = null;
        }
        if (dismissCallId !== false && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
            try {
                const callId = typeof dismissCallId === 'string' ? dismissCallId : '';
                navigator.serviceWorker.controller?.postMessage({
                    type: 'CLOSE_CALL_NOTIFICATION',
                    payload: callId ? { callId } : {},
                });
                navigator.serviceWorker.ready
                    .then((reg) =>
                        reg.getNotifications(callId ? { tag: `horpal-call-${callId}` } : { tag: 'incoming-call' })
                    )
                    .then((notifs) => notifs.forEach((n) => n.close()))
                    .catch(() => {});
            } catch {}
        }
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// CALL PROVIDER IMPLEMENTATION
// ─────────────────────────────────────────────────────────────────────────────
export const CallProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const { user: authUser } = useAuth();
    const [profileMeta, setProfileMeta] = useState<{ name: string; username: string; avatar: string }>({
        name: '',
        username: '',
        avatar: '',
    });

    useEffect(() => {
        if (!authUser?.id) return;
        let mounted = true;
        supabase
            .from('profiles')
            .select('username, full_name, avatar_url')
            .eq('id', authUser.id)
            .maybeSingle()
            .then(({ data }) => {
                if (!mounted || !data) return;
                setProfileMeta({
                    name: data.full_name || data.username || authUser.user_metadata?.full_name || authUser.email?.split('@')[0] || 'User',
                    username: data.username || data.full_name || authUser.user_metadata?.username || authUser.email?.split('@')[0] || 'User',
                    avatar: data.avatar_url || authUser.user_metadata?.avatar_url || '',
                });
            });
        return () => {
            mounted = false;
        };
    }, [authUser?.id]);

    const user = React.useMemo(() => {
        if (!authUser) return null;
        return {
            id: authUser.id,
            name: profileMeta.name || authUser.user_metadata?.full_name || authUser.user_metadata?.username || authUser.email?.split('@')[0] || 'User',
            username: profileMeta.username || authUser.user_metadata?.username || authUser.email?.split('@')[0] || 'User',
            avatar: profileMeta.avatar || authUser.user_metadata?.avatar_url || '',
        };
    }, [authUser, profileMeta]);

    const [callState, setCallState] = useState<CallState>('idle');
    const [activeCall, setActiveCall] = useState<ActiveCall | null>(null);
    const [isMuted, setIsMuted] = useState(false);
    const [isVideoOff, setIsVideoOff] = useState(false);
    const [isSpeakerOn, setIsSpeakerOn] = useState(true);
    const [facingMode, setFacingMode] = useState<FacingMode>('user');
    const [callDuration, setCallDuration] = useState(0);

    const [remoteParticipants, setRemoteParticipants] = useState<RemoteParticipant[]>([]);
    const [activeSpeakerIds, setActiveSpeakerIds] = useState<string[]>([]);
    const [localVideoTrack, setLocalVideoTrack] = useState<LocalVideoTrack | null>(null);
    const [localAudioTrack, setLocalAudioTrack] = useState<LocalAudioTrack | null>(null);
    const [livekitRoom, setLivekitRoom] = useState<Room | null>(null);
    const [participantTrackVersion, setParticipantTrackVersion] = useState(0);
    const [audioPlaybackBlocked, setAudioPlaybackBlocked] = useState(false);
    const [ringtoneBlocked, setRingtoneBlocked] = useState(false);

    // Permission Modal States
    const [permModalOpen, setPermModalOpen] = useState(false);
    const [permDeniedState, setPermDeniedState] = useState(false);
    const [permType, setPermType] = useState<CallType>('audio');
    const [pendingAction, setPendingAction] = useState<(() => Promise<void>) | null>(null);

    const livekitRoomRef = useRef<Room | null>(null);
    const prefetchedTokenRef = useRef<{ roomId: string; token: string; serverUrl: string } | null>(null);
    const durationTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const callDurationRef = useRef<number>(0);
    const ringTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const heartbeatTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const audioElementsRef = useRef<Map<string, HTMLMediaElement>>(new Map());
    const globalBusChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
    const userCallChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
    const userGroupIdsRef = useRef<Set<string>>(new Set());
    const handleIncomingRingSessionRef = useRef<((session: any) => Promise<void>) | null>(null);
    const handleSessionStateTransitionRef = useRef<((payload: any) => void) | null>(null);
    const cleanupCallRef = useRef<(() => void) | null>(null);
    const syncRemoteParticipantsRef = useRef<((room: Room) => void) | null>(null);
    const cleanupStaleDatabaseCallsRef = useRef<(() => Promise<void>) | null>(null);

    const activeCallRef = useRef<ActiveCall | null>(null);
    activeCallRef.current = activeCall;
    const callStateRef = useRef<CallState>('idle');
    callStateRef.current = callState;
    const isSpeakerOnRef = useRef<boolean>(true);
    isSpeakerOnRef.current = isSpeakerOn;
    const facingModeRef = useRef<FacingMode>('user');
    facingModeRef.current = facingMode;
    const callInitTimestampRef = useRef<number>(0);

    // Strict Audio-UI Synchronization Invariant:
    // Incoming/outgoing ringtone audio MUST NEVER play unless a visible Call Screen state is actively mounted.
    // For Group Calls, keep gentle outgoing ringback while waiting for the first remote member to join.
    useEffect(() => {
        if (!activeCall || callState === 'idle' || callState === 'ended') {
            CallSoundEngine.stopAllCallSounds(activeCall?.callId);
            setRingtoneBlocked(false);
            return;
        }
        if (activeCall.isGroup && callState !== 'ringing') {
            if (remoteParticipants.length > 0) {
                CallSoundEngine.stopAllCallSounds(activeCall.callId);
            }
            return;
        }
        if (!activeCall.isGroup && (callState === 'connected' || callState === 'accepted')) {
            CallSoundEngine.stopAllCallSounds(activeCall.callId);
            setRingtoneBlocked(false);
        }
    }, [activeCall, callState, remoteParticipants.length]);

    // Unlock WebAudio & persistent HTMLAudioElement on user interactions (never kill active calls!)
    useEffect(() => {
        if (typeof window === 'undefined') return;
        const handleInteraction = () => {
            CallSoundEngine.warmUp();
            if (activeCallRef.current && (callStateRef.current === 'ringing' || callStateRef.current === 'calling')) {
                CallSoundEngine.ensurePlaying();
                setRingtoneBlocked(false);
            }
        };
        window.addEventListener('click', handleInteraction, { passive: true });
        window.addEventListener('touchstart', handleInteraction, { passive: true });
        window.addEventListener('pointerdown', handleInteraction, { passive: true });
        window.addEventListener('keydown', handleInteraction, { passive: true });
        return () => {
            window.removeEventListener('click', handleInteraction);
            window.removeEventListener('touchstart', handleInteraction);
            window.removeEventListener('pointerdown', handleInteraction);
            window.removeEventListener('keydown', handleInteraction);
        };
    }, []);

    // Keep user's group memberships cached so Group Calls always ring every member
    useEffect(() => {
        if (!user?.id) return;
        let isMounted = true;

        const syncUserGroups = async () => {
            try {
                const [gmRes, rpRes] = await Promise.allSettled([
                    supabase.from('group_members').select('group_id').eq('user_id', user.id),
                    supabase.from('room_participants').select('room_id').eq('user_id', user.id),
                ]);
                if (!isMounted) return;
                const nextSet = new Set<string>(userGroupIdsRef.current);
                if (gmRes.status === 'fulfilled' && gmRes.value.data) {
                    gmRes.value.data.forEach((r: { group_id?: string }) => {
                        if (r.group_id) nextSet.add(r.group_id);
                    });
                }
                if (rpRes.status === 'fulfilled' && rpRes.value.data) {
                    rpRes.value.data.forEach((r: { room_id?: string }) => {
                        if (r.room_id) nextSet.add(r.room_id);
                    });
                }
                userGroupIdsRef.current = nextSet;
            } catch {}
        };

        syncUserGroups();
        const interval = setInterval(syncUserGroups, 30000);
        return () => {
            isMounted = false;
            clearInterval(interval);
        };
    }, [user?.id, supabase]);

    // ─────────────────────────────────────────────────────────────────────────
    // DATABASE CLEANUP & SIGNALING HELPERS
    // ─────────────────────────────────────────────────────────────────────────
    const cleanupStaleDatabaseCalls = useCallback(async () => {
        try {
            await supabase.rpc('cleanup_stale_calls');
        } catch {
            // Fallback direct queries if RPC fails
            const fortyFiveSecAgo = new Date(Date.now() - 45000).toISOString();
            const sixtySecAgo = new Date(Date.now() - 60000).toISOString();
            await Promise.allSettled([
                supabase
                    .from('call_sessions')
                    .update({ status: 'missed', updated_at: new Date().toISOString(), ended_at: new Date().toISOString() })
                    .eq('status', 'ringing')
                    .lt('created_at', fortyFiveSecAgo),
                supabase
                    .from('call_sessions')
                    .update({ status: 'ended', updated_at: new Date().toISOString(), ended_at: new Date().toISOString() })
                    .eq('status', 'accepted')
                    .lt('updated_at', sixtySecAgo),
            ]);
        }
    }, [supabase]);

    const sendUserCallSignal = useCallback(
        async (targetUserId: string | undefined | null, event: string, payload: Record<string, unknown>) => {
            if (!targetUserId) return;
            try {
                const topic = `user_calls:${targetUserId}`;
                const existing = supabase.getChannels().find((ch) => ch.topic === `realtime:${topic}`);
                if (existing && (existing as any).state === 'joined') {
                    await existing.send({ type: 'broadcast', event, payload });
                    return;
                }
                const ch = supabase.channel(topic, { config: { broadcast: { self: false } } });
                await new Promise<void>((resolve) => {
                    let settled = false;
                    const done = () => {
                        if (settled) return;
                        settled = true;
                        setTimeout(() => {
                            try { supabase.removeChannel(ch); } catch {}
                        }, 350);
                        resolve();
                    };
                    const timer = setTimeout(done, 2000);
                    ch.subscribe((status) => {
                        if (status === 'SUBSCRIBED') {
                            ch.send({ type: 'broadcast', event, payload }).finally(() => {
                                clearTimeout(timer);
                                done();
                            });
                        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
                            clearTimeout(timer);
                            done();
                        }
                    });
                });
            } catch (err) {
                console.warn('[CallEngine] Direct user_calls broadcast warning:', err);
            }
        },
        [supabase]
    );

    const broadcastSignal = useCallback(
        async (event: string, payload: Record<string, unknown>) => {
            try {
                if (globalBusChannelRef.current) {
                    await globalBusChannelRef.current.send({
                        type: 'broadcast',
                        event,
                        payload,
                    });
                }
            } catch (err) {
                console.warn('[CallEngine] Broadcast send warning:', err);
            }
        },
        []
    );

    const startCallTimer = useCallback(() => {
        if (durationTimerRef.current) clearInterval(durationTimerRef.current);
        callDurationRef.current = 0;
        setCallDuration(0);
        durationTimerRef.current = setInterval(() => {
            callDurationRef.current += 1;
            setCallDuration(callDurationRef.current);
        }, 1000);
    }, []);

    const startHeartbeat = useCallback(
        (callId: string) => {
            if (heartbeatTimerRef.current) clearInterval(heartbeatTimerRef.current);
            const sendBeat = async () => {
                if (!callId) return;
                try {
                    await supabase
                        .from('call_sessions')
                        .update({ updated_at: new Date().toISOString() })
                        .eq('id', callId)
                        .eq('status', 'accepted');
                } catch {}
            };
            sendBeat();
            heartbeatTimerRef.current = setInterval(sendBeat, 15000);
        },
        [supabase]
    );

    // ─────────────────────────────────────────────────────────────────────────
    // CLEANUP CALL (Guaranteed Full Teardown)
    // ─────────────────────────────────────────────────────────────────────────
    const cleanupCall = useCallback(() => {
        CallSoundEngine.stopAllCallSounds(activeCallRef.current?.callId);

        if (durationTimerRef.current) {
            clearInterval(durationTimerRef.current);
            durationTimerRef.current = null;
        }
        callDurationRef.current = 0;
        if (ringTimeoutRef.current) {
            clearTimeout(ringTimeoutRef.current);
            ringTimeoutRef.current = null;
        }
        if (heartbeatTimerRef.current) {
            clearInterval(heartbeatTimerRef.current);
            heartbeatTimerRef.current = null;
        }

        // Remove all attached remote audio elements
        audioElementsRef.current.forEach((el) => {
            try {
                el.pause();
                el.srcObject = null;
                el.remove();
            } catch {}
        });
        audioElementsRef.current.clear();

        if (livekitRoomRef.current) {
            const roomToDisconnect = livekitRoomRef.current;
            livekitRoomRef.current = null;
            try {
                roomToDisconnect.localParticipant.trackPublications.forEach((pub) => {
                    try {
                        pub.track?.stop();
                    } catch {}
                });
                roomToDisconnect.disconnect();
            } catch {}
        }

        prefetchedTokenRef.current = null;
        setLivekitRoom(null);
        setCallState('idle');
        callStateRef.current = 'idle';
        setActiveCall(null);
        activeCallRef.current = null;
        setRemoteParticipants([]);
        setActiveSpeakerIds([]);
        setLocalVideoTrack(null);
        setLocalAudioTrack(null);
        setCallDuration(0);
        setIsMuted(false);
        setIsVideoOff(false);
        setFacingMode('user');
        setAudioPlaybackBlocked(false);
        setRingtoneBlocked(false);
    }, []);

    // Helper: check if local client is genuinely busy or in a stale state
    const isLocalClientGenuinelyBusy = useCallback((): boolean => {
        const currentState = callStateRef.current;
        if (currentState === 'idle' || currentState === 'ended') return false;

        const now = Date.now();
        const elapsed = now - callInitTimestampRef.current;

        if (currentState === 'calling' || currentState === 'ringing') {
            if (elapsed > 45000) {
                // Stale ringing state (>45s) -> auto-clean immediately!
                cleanupCall();
                return false;
            }
            return true;
        }

        if (currentState === 'accepted' || currentState === 'connected') {
            const room = livekitRoomRef.current;
            if (!room || room.state === ConnectionState.Disconnected) {
                if (elapsed > 15000) {
                    cleanupCall();
                    return false;
                }
            }
            return true;
        }

        return false;
    }, [cleanupCall]);

    // ─────────────────────────────────────────────────────────────────────────
    // LIVEKIT WEBRTC CONNECTION ENGINE (WhatsApp-Grade Audio & Adaptive Video)
    // ─────────────────────────────────────────────────────────────────────────
    const syncLocalTracksFromRoom = useCallback((room: Room) => {
        let videoPub = room.localParticipant.getTrackPublication(Track.Source.Camera);
        if (!videoPub) {
            for (const pub of room.localParticipant.videoTrackPublications.values()) {
                if (pub.track) {
                    videoPub = pub;
                    break;
                }
            }
        }
        let audioPub = room.localParticipant.getTrackPublication(Track.Source.Microphone);
        if (!audioPub) {
            for (const pub of room.localParticipant.audioTrackPublications.values()) {
                if (pub.track) {
                    audioPub = pub;
                    break;
                }
            }
        }

        const vTrack = (videoPub?.track as LocalVideoTrack) || null;
        const aTrack = (audioPub?.track as LocalAudioTrack) || null;

        setLocalVideoTrack(vTrack);
        setLocalAudioTrack(aTrack);
        setIsVideoOff(!videoPub || videoPub.isMuted || !vTrack);
        setIsMuted(!audioPub || audioPub.isMuted || !aTrack);
        setParticipantTrackVersion((v) => v + 1);
    }, []);

    const attachRemoteAudioTrack = useCallback((track: RemoteTrack, publication: RemoteTrackPublication) => {
        if (track.kind !== Track.Kind.Audio) return;
        const sid = publication.trackSid || track.sid || Math.random().toString(36);

        const existing = audioElementsRef.current.get(sid);
        if (existing) {
            try {
                track.attach(existing);
                existing.volume = isSpeakerOnRef.current ? 1.0 : 0.25;
                existing.play().catch(() => {
                    setAudioPlaybackBlocked(true);
                });
                return;
            } catch {}
        }

        const audioEl = track.attach();
        audioEl.autoplay = true;
        audioEl.setAttribute('playsinline', 'true');
        audioEl.setAttribute('webkit-playsinline', 'true');
        audioEl.style.display = 'none';
        audioEl.volume = isSpeakerOnRef.current ? 1.0 : 0.25;
        document.body.appendChild(audioEl);
        audioElementsRef.current.set(sid, audioEl);

        audioEl.play().catch(() => {
            setAudioPlaybackBlocked(true);
        });
    }, []);

    const syncRemoteParticipants = useCallback(
        (room: Room) => {
            const remotes = Array.from(room.remoteParticipants.values());
            remotes.forEach((participant) => {
                participant.videoTrackPublications.forEach((pub) => {
                    try {
                        if (!pub.isSubscribed) {
                            pub.setSubscribed(true);
                        }
                    } catch {}
                });
                participant.audioTrackPublications.forEach((pub) => {
                    try {
                        if (!pub.isSubscribed) {
                            pub.setSubscribed(true);
                        }
                        if (pub.track) {
                            attachRemoteAudioTrack(pub.track as RemoteTrack, pub);
                        }
                    } catch {}
                });
            });
            setRemoteParticipants([...remotes]);
            setParticipantTrackVersion((v) => v + 1);
        },
        [attachRemoteAudioTrack]
    );

    const connectToLiveKit = useCallback(
        async (
            roomId: string,
            callType: CallType,
            tokenOverride?: { token?: string; wsUrl?: string; serverUrl?: string }
        ) => {
            if (!user) return;
            try {
                // Disconnect any leftover room instance before connecting
                if (livekitRoomRef.current) {
                    const prevRoom = livekitRoomRef.current;
                    livekitRoomRef.current = null;
                    try {
                        prevRoom.disconnect();
                    } catch {}
                }

                let token = '';
                let wsUrl = '';
                const defaultWsUrl =
                    process.env.NEXT_PUBLIC_LIVEKIT_URL ||
                    'wss://earnmega-mbwh7c26.livekit.cloud';

                if (tokenOverride?.token) {
                    token = tokenOverride.token;
                    wsUrl = tokenOverride.wsUrl || tokenOverride.serverUrl || defaultWsUrl;
                } else if (prefetchedTokenRef.current && prefetchedTokenRef.current.roomId === roomId) {
                    token = prefetchedTokenRef.current.token;
                    wsUrl = prefetchedTokenRef.current.serverUrl || defaultWsUrl;
                    prefetchedTokenRef.current = null;
                } else {
                    const username = user.username || user.name || user.id;
                    const res = await authFetch(
                        `/api/livekit/token?room=${encodeURIComponent(roomId)}&username=${encodeURIComponent(
                            username
                        )}&userId=${encodeURIComponent(user.id)}&avatar=${encodeURIComponent(user.avatar || '')}`
                    );
                    const data = await res.json();
                    if (!res.ok || !data.token) {
                        throw new Error(data.error || 'Failed to obtain LiveKit access token');
                    }
                    token = data.token;
                    wsUrl = data.serverUrl || data.wsUrl || defaultWsUrl;
                }

                const room = new Room({
                    adaptiveStream: true,
                    dynacast: true,
                    audioCaptureDefaults: {
                        echoCancellation: true,
                        noiseSuppression: true,
                        autoGainControl: true,
                        sampleRate: 48000,
                        channelCount: 1,
                    },
                    publishDefaults: {
                        dtx: false,
                        red: true,
                        audioPreset: { maxBitrate: 96_000 },
                        videoCodec: 'h264',
                        simulcast: true,
                        degradationPreference: 'maintain-framerate',
                        videoEncoding: {
                            maxBitrate: 1_600_000,
                            maxFramerate: 30,
                        },
                        videoSimulcastLayers: [
                            { width: 320, height: 180, resolution: { width: 320, height: 180, frameRate: 15 }, encoding: { maxBitrate: 150_000, maxFramerate: 15 } },
                            { width: 640, height: 360, resolution: { width: 640, height: 360, frameRate: 30 }, encoding: { maxBitrate: 550_000, maxFramerate: 30 } },
                            { width: 1280, height: 720, resolution: { width: 1280, height: 720, frameRate: 30 }, encoding: { maxBitrate: 1_600_000, maxFramerate: 30 } },
                        ],
                    },
                    videoCaptureDefaults: {
                        resolution: VideoPresets.h720.resolution,
                        frameRate: 30,
                        facingMode: facingModeRef.current,
                    },
                });

                livekitRoomRef.current = room;
                setLivekitRoom(room);

                room
                    .on(RoomEvent.ParticipantConnected, () => {
                        syncRemoteParticipants(room);
                        // Stop outgoing calling sound for both 1-on-1 and Group Calls as soon as any remote peer joins!
                        CallSoundEngine.stopAllCallSounds(activeCallRef.current?.callId);
                        if (callStateRef.current === 'calling') {
                            if (ringTimeoutRef.current) {
                                clearTimeout(ringTimeoutRef.current);
                                ringTimeoutRef.current = null;
                            }
                            setCallState('connected');
                            callStateRef.current = 'connected';
                            startCallTimer();
                            if (activeCallRef.current?.callId) {
                                startHeartbeat(activeCallRef.current.callId);
                            }
                        }
                    })
                    .on(RoomEvent.ParticipantDisconnected, () => {
                        syncRemoteParticipants(room);
                        if (
                            !activeCallRef.current?.isGroup &&
                            room.remoteParticipants.size === 0 &&
                            (callStateRef.current === 'connected' || callStateRef.current === 'accepted')
                        ) {
                            toast('Call ended', { icon: '📞' });
                            if (activeCallRef.current?.callId) {
                                supabase
                                    .from('call_sessions')
                                    .update({
                                        status: 'ended',
                                        updated_at: new Date().toISOString(),
                                        ended_at: new Date().toISOString(),
                                    })
                                    .eq('id', activeCallRef.current.callId)
                                    .then(() => {});
                            }
                            cleanupCall();
                        }
                    })
                    .on(RoomEvent.TrackPublished, (publication: RemoteTrackPublication) => {
                        try {
                            if (!publication.isSubscribed) {
                                publication.setSubscribed(true);
                            }
                        } catch {}
                        if (publication.kind === Track.Kind.Video && activeCallRef.current && activeCallRef.current.callType !== 'video') {
                            const upgradedCall: ActiveCall = { ...activeCallRef.current, callType: 'video' };
                            activeCallRef.current = upgradedCall;
                            setActiveCall(upgradedCall);
                        }
                        syncRemoteParticipants(room);
                    })
                    .on(RoomEvent.TrackUnpublished, () => {
                        syncRemoteParticipants(room);
                    })
                    .on(RoomEvent.TrackSubscribed, (track: RemoteTrack, publication: RemoteTrackPublication) => {
                        if (track.kind === Track.Kind.Audio) {
                            attachRemoteAudioTrack(track, publication);
                            room.startAudio().catch(() => {
                                setAudioPlaybackBlocked(true);
                            });
                        } else if (track.kind === Track.Kind.Video && activeCallRef.current && activeCallRef.current.callType !== 'video') {
                            const upgradedCall: ActiveCall = { ...activeCallRef.current, callType: 'video' };
                            activeCallRef.current = upgradedCall;
                            setActiveCall(upgradedCall);
                        }
                        syncRemoteParticipants(room);
                    })
                    .on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack, publication: RemoteTrackPublication) => {
                        const sid = publication.trackSid || track.sid;
                        if (sid && audioElementsRef.current.has(sid)) {
                            const el = audioElementsRef.current.get(sid);
                            try {
                                track.detach(el!);
                                el?.remove();
                            } catch {}
                            audioElementsRef.current.delete(sid);
                        }
                        syncRemoteParticipants(room);
                    })
                    .on(RoomEvent.TrackMuted, () => {
                        syncRemoteParticipants(room);
                        syncLocalTracksFromRoom(room);
                    })
                    .on(RoomEvent.TrackUnmuted, () => {
                        syncRemoteParticipants(room);
                        syncLocalTracksFromRoom(room);
                    })
                    .on(RoomEvent.TrackStreamStateChanged, () => {
                        syncRemoteParticipants(room);
                    })
                    .on(RoomEvent.LocalTrackPublished, () => {
                        syncLocalTracksFromRoom(room);
                    })
                    .on(RoomEvent.LocalTrackUnpublished, () => {
                        syncLocalTracksFromRoom(room);
                    })
                    .on(RoomEvent.DataReceived, (payloadBytes: Uint8Array) => {
                        try {
                            const text = new TextDecoder().decode(payloadBytes);
                            const msg = JSON.parse(text);
                            if (msg?.type === 'VIDEO_TOGGLED') {
                                if (msg.videoEnabled && activeCallRef.current && activeCallRef.current.callType !== 'video') {
                                    const upgradedCall: ActiveCall = { ...activeCallRef.current, callType: 'video' };
                                    activeCallRef.current = upgradedCall;
                                    setActiveCall(upgradedCall);
                                }
                                syncRemoteParticipants(room);
                            }
                        } catch {}
                    })
                    .on(RoomEvent.Reconnected, () => {
                        room.startAudio().catch(() => {});
                        syncLocalTracksFromRoom(room);
                        syncRemoteParticipants(room);
                    })
                    .on(RoomEvent.ActiveSpeakersChanged, (speakers: Participant[]) => {
                        setActiveSpeakerIds(speakers.map((s) => s.identity));
                    })
                    .on(RoomEvent.AudioPlaybackStatusChanged, () => {
                        setAudioPlaybackBlocked(!room.canPlaybackAudio);
                    })
                    .on(RoomEvent.Disconnected, () => {
                        if (livekitRoomRef.current === room && callStateRef.current !== 'idle') {
                            cleanupCall();
                        }
                    });

                await room.connect(wsUrl, token, {
                    autoSubscribe: true,
                });

                // Unlock browser audio output immediately
                await room.startAudio().catch(() => {
                    setAudioPlaybackBlocked(!room.canPlaybackAudio);
                });

                // Publish microphone track immediately (isolated try/catch so hardware quirks never drop the room connection)
                try {
                    await room.localParticipant.setMicrophoneEnabled(true, {
                        echoCancellation: true,
                        noiseSuppression: true,
                        autoGainControl: true,
                    });
                    setIsMuted(false);
                } catch {
                    try {
                        await room.localParticipant.setMicrophoneEnabled(true);
                        setIsMuted(false);
                    } catch (micErr) {
                        console.warn('[CallEngine] Microphone enable warning:', micErr);
                        setIsMuted(true);
                    }
                }

                // Publish camera track immediately when isVideoCall is true
                const isVideoCall = callType === 'video';
                if (isVideoCall) {
                    try {
                        await room.localParticipant.setCameraEnabled(true, {
                            facingMode: facingModeRef.current,
                            resolution: VideoPresets.h720.resolution,
                        });
                        setIsVideoOff(false);
                    } catch {
                        try {
                            await room.localParticipant.setCameraEnabled(true);
                            setIsVideoOff(false);
                        } catch (camErr) {
                            console.warn('[CallEngine] Camera enable warning, continuing with audio:', camErr);
                            setIsVideoOff(true);
                        }
                    }
                } else {
                    await room.localParticipant.setCameraEnabled(false).catch(() => {});
                    setIsVideoOff(true);
                }

                syncLocalTracksFromRoom(room);
                syncRemoteParticipants(room);

                // If a remote participant is already in the room, stop any outgoing ringback tone;
                // otherwise, if we are still waiting for the remote participant(s) to join, re-assert
                // outgoing ringback playback so WebRTC microphone capture doesn't mute it!
                if (room.remoteParticipants.size > 0) {
                    CallSoundEngine.stopAllCallSounds(activeCallRef.current?.callId);
                } else if (callStateRef.current === 'calling' || activeCallRef.current?.isGroup) {
                    CallSoundEngine.ensurePlaying();
                    setTimeout(() => {
                        if (
                            livekitRoomRef.current &&
                            livekitRoomRef.current.remoteParticipants.size === 0 &&
                            (callStateRef.current === 'calling' || activeCallRef.current?.isGroup)
                        ) {
                            CallSoundEngine.ensurePlaying();
                        }
                    }, 350);
                    setTimeout(() => {
                        if (
                            livekitRoomRef.current &&
                            livekitRoomRef.current.remoteParticipants.size === 0 &&
                            (callStateRef.current === 'calling' || activeCallRef.current?.isGroup)
                        ) {
                            CallSoundEngine.ensurePlaying();
                        }
                    }, 1000);
                }
            } catch (err: any) {
                console.error('[CallEngine] LiveKit connection failed:', err);
                toast.error(err?.message || 'Unable to establish media stream.');
                cleanupCall();
            }
        },
        [user, supabase, cleanupCall, syncLocalTracksFromRoom, syncRemoteParticipants, attachRemoteAudioTrack, startCallTimer, startHeartbeat]
    );

    // ─────────────────────────────────────────────────────────────────────────
    // GLOBAL INCOMING CALL & SESSION STATE LISTENER (Postgres Changes + Broadcast)
    // ─────────────────────────────────────────────────────────────────────────
    const handleIncomingRingSession = useCallback(
        async (session: {
            id: string;
            room_id: string;
            room_name?: string;
            livekit_room_id?: string;
            caller_id: string;
            caller_name: string;
            caller_avatar?: string;
            receiver_id?: string | null;
            callee_id?: string | null;
            group_id?: string | null;
            group_name?: string | null;
            is_group: boolean;
            call_type: CallType;
            status: CallSessionStatus;
            participant_ids?: string[];
            created_at?: string;
        }) => {
            if (!user?.id) return;
            if (session.caller_id === user.id) return; // Ignore our own outgoing call
            if (session.status !== 'ringing') return;

            // Ignore stale ringing events older than 45 seconds
            if (session.created_at) {
                const ageMs = Date.now() - new Date(session.created_at).getTime();
                if (ageMs > 45000) return;
            }

            // Determine if this user is a target of the call (supports both receiver_id and callee_id)
            const targetRecipientId = session.receiver_id || session.callee_id || null;
            const isTarget1on1 = !session.is_group && targetRecipientId === user.id;
            let isTargetGroup =
                session.is_group &&
                ((session.participant_ids && session.participant_ids.includes(user.id)) ||
                    (session.group_id && userGroupIdsRef.current.has(session.group_id)));

            // If this is a Group Call and membership wasn't cached in memory yet, verify membership on the fly
            if (session.is_group && !isTargetGroup && session.group_id) {
                try {
                    const [gmCheck, rpCheck] = await Promise.allSettled([
                        supabase
                            .from('group_members')
                            .select('group_id')
                            .eq('group_id', session.group_id)
                            .eq('user_id', user.id)
                            .maybeSingle(),
                        supabase
                            .from('room_participants')
                            .select('room_id')
                            .eq('room_id', session.group_id)
                            .eq('user_id', user.id)
                            .maybeSingle(),
                    ]);
                    const inGm = gmCheck.status === 'fulfilled' && !!gmCheck.value.data;
                    const inRp = rpCheck.status === 'fulfilled' && !!rpCheck.value.data;
                    if (inGm || inRp) {
                        userGroupIdsRef.current.add(session.group_id);
                        isTargetGroup = true;
                    }
                } catch {}
            }

            if (!isTarget1on1 && !isTargetGroup) return;

            // Prevent duplicate handling of the exact same callId
            if (activeCallRef.current?.callId === session.id && callStateRef.current !== 'idle') {
                return;
            }

            // Resolve 100% deterministic canonical LiveKit room ID
            const canonicalRoomId =
                session.livekit_room_id ||
                session.room_name ||
                session.room_id ||
                getDeterministicRoomId({
                    callerId: session.caller_id,
                    receiverId: session.is_group
                        ? session.group_id || targetRecipientId || ''
                        : targetRecipientId || user.id,
                    isGroup: !!session.is_group,
                    groupId: session.group_id || undefined,
                });

            // Strict busy check:
            // Group calls NEVER trigger a busy block.
            // 1-on-1 calls only trigger busy if the receiver is genuinely in an active call (<60s heartbeat) or fresh ring (<35s).
            if (isLocalClientGenuinelyBusy()) {
                if (!session.is_group) {
                    if (activeCallRef.current?.callId !== session.id) {
                        await supabase
                            .from('call_sessions')
                            .update({
                                status: 'declined',
                                updated_at: new Date().toISOString(),
                                ended_at: new Date().toISOString(),
                            })
                            .eq('id', session.id);
                        await broadcastSignal('CALL_BUSY', {
                            callId: session.id,
                            roomId: canonicalRoomId,
                            livekit_room_id: canonicalRoomId,
                            callerId: session.caller_id,
                            userId: user.id,
                        });
                    }
                }
                return;
            }

            const incomingCallObj: ActiveCall = {
                callId: session.id,
                roomId: canonicalRoomId,
                callerId: session.caller_id,
                callerName: session.caller_name || 'HorPal User',
                callerAvatar: session.caller_avatar || '',
                receiverId: targetRecipientId || user.id,
                isGroup: !!session.is_group,
                groupId: session.group_id || undefined,
                groupName: session.group_name || undefined,
                callType: session.call_type === 'video' ? 'video' : 'audio',
                status: 'ringing',
                participantIds: session.participant_ids || [],
                startedAt: Date.now(),
            };

            callInitTimestampRef.current = Date.now();
            setActiveCall(incomingCallObj);
            activeCallRef.current = incomingCallObj;
            setCallState('ringing');
            callStateRef.current = 'ringing';

            CallSoundEngine.startIncomingRing(
                {
                    callId: incomingCallObj.callId,
                    roomId: incomingCallObj.roomId,
                    callerId: incomingCallObj.callerId,
                    callerName: incomingCallObj.callerName,
                    callerAvatar: incomingCallObj.callerAvatar,
                    callType: incomingCallObj.callType,
                    isGroup: incomingCallObj.isGroup,
                    groupId: incomingCallObj.groupId,
                    groupName: incomingCallObj.groupName,
                },
                (blocked) => setRingtoneBlocked(blocked)
            );

            // Auto-expire incoming ringing modal after 45 seconds if unanswered
            if (ringTimeoutRef.current) clearTimeout(ringTimeoutRef.current);
            ringTimeoutRef.current = setTimeout(() => {
                if (callStateRef.current === 'ringing' && activeCallRef.current?.callId === incomingCallObj.callId) {
                    cleanupCall();
                }
            }, 45000);
        },
        [user?.id, supabase, isLocalClientGenuinelyBusy, broadcastSignal, cleanupCall]
    );

    const handleSessionStateTransition = useCallback(
        (payload: {
            callId?: string;
            roomId?: string;
            status: CallSessionStatus;
            isGroup?: boolean;
            responderId?: string;
        }) => {
            const current = activeCallRef.current;
            if (!current) return;

            // Strict callId matching: when callId is present, NEVER let an older call with the same roomId drop the active call!
            const matchesCall = payload.callId
                ? payload.callId === current.callId
                : Boolean(payload.roomId && payload.roomId === current.roomId);

            if (!matchesCall) return;

            if (payload.status === 'accepted') {
                // Stop outgoing calling sound for both 1-on-1 and Group Calls as soon as any receiver accepts!
                CallSoundEngine.stopAllCallSounds();
                // When receiver accepts, transition caller from 'calling' -> 'connected' immediately!
                if (callStateRef.current === 'calling') {
                    if (ringTimeoutRef.current) {
                        clearTimeout(ringTimeoutRef.current);
                        ringTimeoutRef.current = null;
                    }
                    setCallState('connected');
                    callStateRef.current = 'connected';
                    startCallTimer();
                    startHeartbeat(current.callId);

                    // Connect caller to the unique call room (reuses prefetched token for <300ms join!)
                    const existingRoom = livekitRoomRef.current;
                    if (!existingRoom || existingRoom.state === ConnectionState.Disconnected) {
                        void connectToLiveKit(current.roomId, current.callType);
                    } else if (existingRoom.state === ConnectionState.Connected) {
                        existingRoom.startAudio().catch(() => {});
                        existingRoom.localParticipant
                            .setMicrophoneEnabled(true, {
                                echoCancellation: true,
                                noiseSuppression: true,
                                autoGainControl: true,
                            })
                            .catch(() => {});
                        if (current.callType === 'video') {
                            existingRoom.localParticipant
                                .setCameraEnabled(true, {
                                    facingMode: facingModeRef.current,
                                    resolution: VideoPresets.h720.resolution,
                                })
                                .catch(() => {});
                        }
                        syncLocalTracksFromRoom(existingRoom);
                        syncRemoteParticipants(existingRoom);
                    }
                }
            } else if (payload.status === 'declined') {
                if (!current.isGroup) {
                    CallSoundEngine.stopAllCallSounds();
                    if (callStateRef.current === 'calling') {
                        toast.error(`${current.receiverName || 'User'} declined the call`);
                    }
                    cleanupCall();
                }
            } else if (payload.status === 'ended' || payload.status === 'missed') {
                // If caller hangs up, cancels, or hits 40s timeout, close receiver's modal immediately
                if (!current.isGroup || callStateRef.current === 'ringing' || callStateRef.current === 'calling') {
                    CallSoundEngine.stopAllCallSounds();
                    if (callStateRef.current === 'ringing') {
                        toast('Missed call', { icon: '📲' });
                    }
                    cleanupCall();
                }
            }
        },
        [cleanupCall, connectToLiveKit, startCallTimer, startHeartbeat, syncLocalTracksFromRoom, syncRemoteParticipants]
    );

    // Keep latest callbacks in refs so the Realtime subscription effect mounts ONCE per user?.id
    handleIncomingRingSessionRef.current = handleIncomingRingSession;
    handleSessionStateTransitionRef.current = handleSessionStateTransition;
    cleanupCallRef.current = cleanupCall;
    syncRemoteParticipantsRef.current = syncRemoteParticipants;
    cleanupStaleDatabaseCallsRef.current = cleanupStaleDatabaseCalls;

    useEffect(() => {
        if (!user?.id) return;
        const myUid = user.id;

        let userCallCh: any = null;
        let globalBusCh: any = null;
        let dbChannel: any = null;

        const onInvitePayload = (payload: any) => {
            if (!payload) return;
            void handleIncomingRingSessionRef.current?.({
                id: payload.callId || payload.id,
                room_id: payload.roomName || payload.livekit_room_id || payload.roomId,
                room_name: payload.roomName || payload.livekit_room_id || payload.roomId,
                livekit_room_id: payload.roomName || payload.livekit_room_id || payload.roomId,
                caller_id: payload.callerId,
                caller_name: payload.callerName,
                caller_avatar: payload.callerAvatar,
                receiver_id: payload.receiverId || payload.calleeId || myUid,
                callee_id: payload.calleeId || payload.receiverId || myUid,
                group_id: payload.groupId,
                group_name: payload.groupName,
                is_group: Boolean(payload.isGroup),
                call_type: payload.callType === 'video' ? 'video' : 'audio',
                status: 'ringing',
                participant_ids: payload.participantIds || [],
                created_at: payload.created_at || new Date().toISOString(),
            });
        };

        try {
            // 1. Dedicated per-user Broadcast channel (`user_calls:${user.id}`) for instant <200ms signaling
            userCallCh = supabase
                .channel(`user_calls:${myUid}`, {
                    config: { broadcast: { self: false } },
                })
                .on('broadcast', { event: 'incoming_call' }, ({ payload }) => onInvitePayload(payload))
                .on('broadcast', { event: 'call_accepted' }, ({ payload }) => {
                    if (!payload) return;
                    handleSessionStateTransitionRef.current?.({
                        callId: payload.callId,
                        roomId: payload.roomName || payload.livekit_room_id || payload.roomId,
                        status: 'accepted',
                        responderId: payload.responderId,
                    });
                })
                .on('broadcast', { event: 'call_declined' }, ({ payload }) => {
                    if (!payload) return;
                    handleSessionStateTransitionRef.current?.({
                        callId: payload.callId,
                        roomId: payload.roomName || payload.livekit_room_id || payload.roomId,
                        status: 'declined',
                        isGroup: payload.isGroup,
                    });
                })
                .on('broadcast', { event: 'call_ended' }, ({ payload }) => {
                    if (!payload) return;
                    handleSessionStateTransitionRef.current?.({
                        callId: payload.callId,
                        roomId: payload.roomName || payload.livekit_room_id || payload.roomId,
                        status: 'ended',
                        isGroup: payload.isGroup,
                    });
                })
                .on('broadcast', { event: 'call_missed' }, ({ payload }) => {
                    if (!payload) return;
                    handleSessionStateTransitionRef.current?.({
                        callId: payload.callId,
                        roomId: payload.roomName || payload.livekit_room_id || payload.roomId,
                        status: 'missed',
                        isGroup: payload.isGroup,
                    });
                })
                .on('broadcast', { event: 'call_busy' }, ({ payload }) => {
                    if (!payload) return;
                    const current = activeCallRef.current;
                    if (
                        current &&
                        !current.isGroup &&
                        (payload.callId ? payload.callId === current.callId : payload.roomId === current.roomId) &&
                        callStateRef.current === 'calling'
                    ) {
                        CallSoundEngine.stopAllCallSounds();
                        toast(`${current.receiverName || 'User'} is currently on another call`, { icon: '📞' });
                        cleanupCallRef.current?.();
                    }
                })
                .on('broadcast', { event: 'call_video_toggled' }, ({ payload }) => {
                    if (!payload) return;
                    const current = activeCallRef.current;
                    if (
                        current &&
                        (payload.callId ? payload.callId === current.callId : payload.roomId === current.roomId)
                    ) {
                        if (payload.videoEnabled && current.callType !== 'video') {
                            const upgradedCall: ActiveCall = { ...current, callType: 'video' };
                            activeCallRef.current = upgradedCall;
                            setActiveCall(upgradedCall);
                        }
                        if (livekitRoomRef.current) {
                            syncRemoteParticipantsRef.current?.(livekitRoomRef.current);
                        }
                    }
                })
                .subscribe();

            // 2. Group-call compatible global broadcast bus
            globalBusCh = supabase
                .channel('global_call_bus', {
                    config: { broadcast: { self: false } },
                })
                .on('broadcast', { event: 'CALL_INVITE' }, ({ payload }) => onInvitePayload(payload))
                .on('broadcast', { event: 'CALL_ACCEPTED' }, ({ payload }) => {
                    if (!payload) return;
                    handleSessionStateTransitionRef.current?.({
                        callId: payload.callId,
                        roomId: payload.livekit_room_id || payload.roomId,
                        status: 'accepted',
                        responderId: payload.responderId,
                    });
                })
                .on('broadcast', { event: 'CALL_VIDEO_TOGGLED' }, ({ payload }) => {
                    if (!payload) return;
                    const current = activeCallRef.current;
                    if (
                        current &&
                        (payload.callId ? payload.callId === current.callId : payload.roomId === current.roomId)
                    ) {
                        if (payload.videoEnabled && current.callType !== 'video') {
                            const upgradedCall: ActiveCall = { ...current, callType: 'video' };
                            activeCallRef.current = upgradedCall;
                            setActiveCall(upgradedCall);
                        }
                        if (livekitRoomRef.current) {
                            syncRemoteParticipantsRef.current?.(livekitRoomRef.current);
                        }
                    }
                })
                .on('broadcast', { event: 'CALL_DECLINED' }, ({ payload }) => {
                    if (!payload) return;
                    handleSessionStateTransitionRef.current?.({
                        callId: payload.callId,
                        roomId: payload.livekit_room_id || payload.roomId,
                        status: 'declined',
                        isGroup: payload.isGroup,
                    });
                })
                .on('broadcast', { event: 'CALL_BUSY' }, ({ payload }) => {
                    if (!payload) return;
                    const current = activeCallRef.current;
                    if (
                        current &&
                        !current.isGroup &&
                        (payload.callId ? payload.callId === current.callId : payload.roomId === current.roomId) &&
                        callStateRef.current === 'calling'
                    ) {
                        CallSoundEngine.stopAllCallSounds();
                        toast(`${current.receiverName || 'User'} is currently on another call`, { icon: '📞' });
                        cleanupCallRef.current?.();
                    }
                })
                .on('broadcast', { event: 'CALL_ENDED' }, ({ payload }) => {
                    if (!payload) return;
                    handleSessionStateTransitionRef.current?.({
                        callId: payload.callId,
                        roomId: payload.livekit_room_id || payload.roomId,
                        status: 'ended',
                        isGroup: payload.isGroup,
                    });
                })
                .on('broadcast', { event: 'CALL_MISSED' }, ({ payload }) => {
                    if (!payload) return;
                    handleSessionStateTransitionRef.current?.({
                        callId: payload.callId,
                        roomId: payload.livekit_room_id || payload.roomId,
                        status: 'missed',
                        isGroup: payload.isGroup,
                    });
                })
                .subscribe(async (status) => {
                    if (status === 'SUBSCRIBED') {
                        await cleanupStaleDatabaseCallsRef.current?.();

                        // 1. Check URL query parameter ?incomingCall=... or ?incomingCallId=...&action=answer from OS notification tap
                        if (typeof window !== 'undefined') {
                            const sp = new URLSearchParams(window.location.search);
                            const incomingCallIdParam = sp.get('incomingCall') || sp.get('incomingCallId');
                            const shouldAutoAnswer =
                                sp.get('action') === 'answer' || sp.get('autoAnswer') === '1';

                            if (incomingCallIdParam) {
                                const { data: notifCallRow } = await supabase
                                    .from('call_sessions')
                                    .select('*')
                                    .eq('id', incomingCallIdParam)
                                    .maybeSingle();
                                if (
                                    notifCallRow &&
                                    (notifCallRow.status === 'ringing' || notifCallRow.status === 'accepted')
                                ) {
                                    await handleIncomingRingSessionRef.current?.({ ...notifCallRow, status: 'ringing' });
                                    if (shouldAutoAnswer) {
                                        window.dispatchEvent(
                                            new CustomEvent('horpal:auto-answer-active-call', {
                                                detail: { callId: notifCallRow.id },
                                            })
                                        );
                                    }
                                }
                                try {
                                    const cleanUrl = new URL(window.location.href);
                                    cleanUrl.searchParams.delete('incomingCall');
                                    cleanUrl.searchParams.delete('incomingCallId');
                                    cleanUrl.searchParams.delete('roomId');
                                    cleanUrl.searchParams.delete('callType');
                                    cleanUrl.searchParams.delete('action');
                                    cleanUrl.searchParams.delete('autoAnswer');
                                    window.history.replaceState({}, '', cleanUrl.toString());
                                } catch {}
                            }
                        }

                        // 2. Query Supabase for any active ringing call targeted at the current user
                        const fortyFiveSecAgo = new Date(Date.now() - 45000).toISOString();
                        const { data: activeRings } = await supabase
                            .from('call_sessions')
                            .select('*')
                            .or(`callee_id.eq.${myUid},receiver_id.eq.${myUid}`)
                            .eq('status', 'ringing')
                            .gt('created_at', fortyFiveSecAgo)
                            .order('created_at', { ascending: false })
                            .limit(3);

                        if (activeRings && activeRings.length > 0) {
                            for (const r of activeRings) {
                                await handleIncomingRingSessionRef.current?.(r);
                            }
                        }
                    }
                });

            // 3. Strictly filtered Postgres Changes backup for incoming calls & state transitions
            dbChannel = supabase
                .channel(`user_calls_db_${myUid}`)
                .on(
                    'postgres_changes',
                    { event: 'INSERT', schema: 'public', table: 'call_sessions', filter: `callee_id=eq.${myUid}` },
                    (change) => {
                        const row = change.new as any;
                        if (row && row.status === 'ringing') {
                            void handleIncomingRingSessionRef.current?.(row);
                        }
                    }
                )
                .on(
                    'postgres_changes',
                    { event: 'INSERT', schema: 'public', table: 'call_sessions', filter: 'is_group=eq.true' },
                    (change) => {
                        const row = change.new as any;
                        if (row && row.status === 'ringing' && row.caller_id !== myUid) {
                            void handleIncomingRingSessionRef.current?.(row);
                        }
                    }
                )
                .on(
                    'postgres_changes',
                    { event: 'UPDATE', schema: 'public', table: 'call_sessions', filter: `callee_id=eq.${myUid}` },
                    (change) => {
                        const row = change.new as any;
                        if (!row) return;
                        if (row.status === 'ringing') {
                            void handleIncomingRingSessionRef.current?.(row);
                        } else {
                            handleSessionStateTransitionRef.current?.({
                                callId: row.id,
                                roomId: row.room_name || row.room_id,
                                status: row.status as CallSessionStatus,
                                isGroup: row.is_group,
                            });
                        }
                    }
                )
                .on(
                    'postgres_changes',
                    { event: 'UPDATE', schema: 'public', table: 'call_sessions', filter: `caller_id=eq.${myUid}` },
                    (change) => {
                        const row = change.new as any;
                        if (!row || row.status === 'ringing') return;
                        handleSessionStateTransitionRef.current?.({
                            callId: row.id,
                            roomId: row.room_name || row.room_id,
                            status: row.status as CallSessionStatus,
                            isGroup: row.is_group,
                        });
                    }
                )
                .subscribe();
        } catch (err) {
            console.warn('Realtime fallback to polling:', err);
        }

        userCallChannelRef.current = userCallCh;
        globalBusChannelRef.current = globalBusCh;

        return () => {
            if (userCallCh) supabase.removeChannel(userCallCh);
            if (globalBusCh) supabase.removeChannel(globalBusCh);
            if (dbChannel) supabase.removeChannel(dbChannel);
            userCallChannelRef.current = null;
            globalBusChannelRef.current = null;
        };
    }, [user?.id]);

    // ─────────────────────────────────────────────────────────────────────────
    // DEVICE PERMISSIONS PRE-FLIGHT
    // ─────────────────────────────────────────────────────────────────────────
    const verifyDevicePermissions = useCallback(async (type: CallType, onGranted: () => Promise<void>) => {
        setPermType(type);
        setPermDeniedState(false);

        if (typeof navigator === 'undefined' || !navigator.mediaDevices) {
            await onGranted();
            return;
        }

        try {
            const micPerm = await navigator.permissions?.query({ name: 'microphone' as PermissionName }).catch(() => null);
            const camPerm =
                type === 'video'
                    ? await navigator.permissions?.query({ name: 'camera' as PermissionName }).catch(() => null)
                    : null;

            if (micPerm?.state === 'denied' || (type === 'video' && camPerm?.state === 'denied')) {
                CallSoundEngine.stopAllCallSounds();
                setPendingAction(() => onGranted);
                setPermDeniedState(true);
                setPermModalOpen(true);
                return;
            }
        } catch {}

        // Execute onGranted directly so LiveKit's setMicrophoneEnabled / setCameraEnabled
        // acquires media tracks once without opening-and-closing camera/mic hardware twice!
        await onGranted();
    }, []);

    const handleRequestPermissionFromModal = async () => {
        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                audio: true,
                video: permType === 'video',
            });
            stream.getTracks().forEach((t) => t.stop());
            setPermModalOpen(false);
            if (pendingAction) {
                await pendingAction();
                setPendingAction(null);
            }
        } catch (err: any) {
            if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
                setPermDeniedState(true);
            } else {
                toast.error('Hardware error: ' + (err?.message || 'Unable to access media devices'));
                setPermModalOpen(false);
            }
        }
    };

    // ─────────────────────────────────────────────────────────────────────────
    // INITIATE CALL (1-ON-1 DM & GROUP CALLS)
    // ─────────────────────────────────────────────────────────────────────────
    const executeInitiateCall = useCallback(
        async ({
            receiverId,
            receiverName,
            receiverAvatar,
            callType,
            isGroup = false,
            groupName,
            participantIds = [],
        }: {
            receiverId: string;
            receiverName: string;
            receiverAvatar: string;
            callType: CallType;
            isGroup?: boolean;
            groupName?: string;
            participantIds?: string[];
        }) => {
            if (!user) {
                CallSoundEngine.stopAllCallSounds();
                toast.error('Please sign in to place a call.');
                return;
            }

            const callerDisplayName = user.name || user.username || 'HorPal User';
            const callId = crypto.randomUUID();

            // ── 1-ON-1 CALLS: Instant 0ms Calling UI FIRST, all signaling/network in parallel ──
            if (!isGroup) {
                if (isLocalClientGenuinelyBusy()) {
                    cleanupCall();
                }

                const roomId = `call_${callId}`;
                const nowIso = new Date().toISOString();
                const targetParticipantIds = receiverId ? [receiverId] : [];

                const newCall: ActiveCall = {
                    callId,
                    roomId,
                    callerId: user.id,
                    callerName: callerDisplayName,
                    callerAvatar: user.avatar || '',
                    receiverId,
                    receiverName,
                    receiverAvatar,
                    isGroup: false,
                    callType,
                    status: 'ringing',
                    participantIds: targetParticipantIds,
                    startedAt: Date.now(),
                };

                // Open full-screen Calling Overlay IMMEDIATELY before any network await
                callInitTimestampRef.current = Date.now();
                setActiveCall(newCall);
                activeCallRef.current = newCall;
                setCallState('calling');
                callStateRef.current = 'calling';

                // Play outgoing ringback ONLY after the Calling Overlay has painted (double rAF)
                requestAnimationFrame(() => {
                    requestAnimationFrame(() => {
                        if (activeCallRef.current?.callId === callId && callStateRef.current === 'calling') {
                            CallSoundEngine.startOutgoingRing();
                        }
                    });
                });

                // Enforce strict 45-second unanswered ring timeout for real-user 1-on-1 calls
                if (ringTimeoutRef.current) clearTimeout(ringTimeoutRef.current);
                ringTimeoutRef.current = setTimeout(() => {
                    if (activeCallRef.current?.callId !== callId || callStateRef.current !== 'calling') return;
                    CallSoundEngine.stopAllCallSounds(callId);
                    toast(`${receiverName} didn't answer`, { icon: '📲' });
                    // Server route inserts the single authoritative `missed_call` chat message & push
                    authFetch('/api/calls/respond', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ callId, action: 'miss' }),
                    }).catch(() => {});
                    void sendUserCallSignal(receiverId, 'call_missed', {
                        callId,
                        roomId,
                        roomName: roomId,
                        isGroup: false,
                    });
                    void broadcastSignal('CALL_MISSED', {
                        callId,
                        roomId,
                        livekit_room_id: roomId,
                        isGroup: false,
                    });
                    cleanupCall();
                }, 45000);

                // Multi-pulse ring cadence (~6.5s intervals, up to 4 pulses while status === 'calling')
                [6500, 13000, 19500, 26000].forEach((delayMs, idx) => {
                    setTimeout(() => {
                        if (activeCallRef.current?.callId !== callId) return;
                        if (callStateRef.current !== 'calling') return;
                        authFetch('/api/calls/ring-pulse', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ callId, pulse: idx + 1 }),
                        }).catch(() => {});
                    }, delayMs);
                });

                // Non-blocking stale DB cleanup
                void cleanupStaleDatabaseCalls();

                // Authoritative server start (returns LiveKit token + wsUrl in the SAME single HTTP response!):
                // enforces Safe Space + Teen/Adult wall + blocks, inserts call_sessions,
                // broadcasts server-side incoming_call to `user_calls:${receiverId}`, sends Web Push at t=0ms,
                // and schedules AI persona 8–12s missed-call textback.
                const startBody = JSON.stringify({
                    calleeId: receiverId,
                    callType,
                    roomName: roomId,
                    callId,
                });

                const attemptStart = async (): Promise<Response> =>
                    authFetch('/api/calls/start', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: startBody,
                    });

                try {
                    let startRes: Response;
                    try {
                        startRes = await attemptStart();
                        if (startRes.status >= 500) {
                            await new Promise((r) => setTimeout(r, 300));
                            if (activeCallRef.current?.callId !== callId) return;
                            startRes = await attemptStart();
                        }
                    } catch {
                        await new Promise((r) => setTimeout(r, 300));
                        if (activeCallRef.current?.callId !== callId) return;
                        startRes = await attemptStart();
                    }

                    if (!startRes.ok) {
                        if (activeCallRef.current?.callId === callId) {
                            const errData = await startRes.json().catch(() => null);
                            CallSoundEngine.stopAllCallSounds(callId);
                            toast.error(errData?.error || 'Could not connect call — check mic/camera permission.');
                            cleanupCall();
                        }
                        return;
                    }

                    const startData = await startRes.json().catch(() => null);
                    if (startData?.token && activeCallRef.current?.callId === callId) {
                        prefetchedTokenRef.current = {
                            roomId: startData.roomName || roomId,
                            token: startData.token,
                            serverUrl:
                                startData.wsUrl ||
                                process.env.NEXT_PUBLIC_LIVEKIT_URL ||
                                'wss://earnmega-mbwh7c26.livekit.cloud',
                        };
                    }

                    // Send redundant direct client broadcasts if still ringing on this callId
                    if (activeCallRef.current?.callId === callId && callStateRef.current === 'calling') {
                        const invitePayload = {
                            callId,
                            roomName: roomId,
                            roomId,
                            livekit_room_id: roomId,
                            callerId: user.id,
                            callerName: callerDisplayName,
                            callerAvatar: user.avatar || '',
                            receiverId,
                            calleeId: receiverId,
                            isGroup: false,
                            callType,
                            created_at: nowIso,
                        };
                        void sendUserCallSignal(receiverId, 'incoming_call', invitePayload);
                        void broadcastSignal('CALL_INVITE', {
                            ...invitePayload,
                            participantIds: targetParticipantIds,
                        });
                    }
                } catch {
                    if (activeCallRef.current?.callId === callId) {
                        CallSoundEngine.stopAllCallSounds(callId);
                        toast.error('Network error while placing call. Please try again.');
                        cleanupCall();
                    }
                }
                return;
            }

            // ── GROUP CALLS: Screen First at t=0ms + single round-trip /api/calls/start ──
            const roomId = getDeterministicRoomId({
                callerId: user.id,
                receiverId,
                isGroup: true,
                groupId: receiverId,
            });

            if (isLocalClientGenuinelyBusy()) {
                if (activeCallRef.current?.roomId === roomId) {
                    return;
                }
                cleanupCall();
            }

            const initialParticipantIds = participantIds.filter((id) => id && id !== user.id);
            const resolvedGroupName = groupName || receiverName;

            const newCall: ActiveCall = {
                callId,
                roomId,
                callerId: user.id,
                callerName: callerDisplayName,
                callerAvatar: user.avatar || '',
                receiverId,
                receiverName: resolvedGroupName,
                receiverAvatar,
                isGroup: true,
                groupId: receiverId,
                groupName: resolvedGroupName,
                callType,
                status: 'ringing',
                participantIds: initialParticipantIds,
                startedAt: Date.now(),
            };

            // Open full-screen Group Calling Overlay IMMEDIATELY before any network await
            callInitTimestampRef.current = Date.now();
            setActiveCall(newCall);
            activeCallRef.current = newCall;
            setCallState('calling');
            callStateRef.current = 'calling';

            // Play outgoing ringback ONLY after the Group Calling Overlay paints (double rAF)
            requestAnimationFrame(() => {
                requestAnimationFrame(() => {
                    if (
                        activeCallRef.current?.callId === callId &&
                        (callStateRef.current === 'calling' || activeCallRef.current?.isGroup)
                    ) {
                        CallSoundEngine.startOutgoingRing();
                    }
                });
            });

            // Non-blocking stale DB cleanup
            void cleanupStaleDatabaseCalls();

            const groupStartBody = JSON.stringify({
                isGroup: true,
                groupId: receiverId,
                groupName: resolvedGroupName,
                participantIds: initialParticipantIds,
                callType,
                callId,
                roomName: roomId,
            });

            const attemptGroupStart = async (): Promise<Response> =>
                authFetch('/api/calls/start', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: groupStartBody,
                });

            try {
                let startRes: Response;
                try {
                    startRes = await attemptGroupStart();
                    if (startRes.status >= 500) {
                        await new Promise((r) => setTimeout(r, 300));
                        if (activeCallRef.current?.callId !== callId) return;
                        startRes = await attemptGroupStart();
                    }
                } catch {
                    await new Promise((r) => setTimeout(r, 300));
                    if (activeCallRef.current?.callId !== callId) return;
                    startRes = await attemptGroupStart();
                }

                if (!startRes.ok) {
                    if (activeCallRef.current?.callId === callId) {
                        const errData = await startRes.json().catch(() => null);
                        CallSoundEngine.stopAllCallSounds(callId);
                        toast.error(errData?.error || 'Could not start group call.');
                        cleanupCall();
                    }
                    return;
                }

                const startData = await startRes.json().catch(() => ({}));
                // If caller already hung up while /api/calls/start was in flight, abort cleanly
                if (activeCallRef.current?.callId !== callId) {
                    return;
                }

                const finalCallId = startData.callId || callId;
                const finalRoomId = startData.roomName || roomId;
                const finalParticipantIds = Array.isArray(startData.participantIds)
                    ? startData.participantIds
                    : initialParticipantIds;
                const tokenOverride = startData?.token
                    ? { token: startData.token, wsUrl: startData.wsUrl }
                    : undefined;

                const updatedCall: ActiveCall = {
                    ...newCall,
                    callId: finalCallId,
                    roomId: finalRoomId,
                    participantIds: finalParticipantIds,
                    status: startData.joinedExisting ? 'accepted' : 'ringing',
                };

                activeCallRef.current = updatedCall;
                setActiveCall(updatedCall);

                if (startData.joinedExisting) {
                    CallSoundEngine.stopAllCallSounds(finalCallId);
                    void broadcastSignal('CALL_ACCEPTED', {
                        callId: finalCallId,
                        roomId: finalRoomId,
                        livekit_room_id: finalRoomId,
                        responderId: user.id,
                        responderName: callerDisplayName,
                    });
                } else {
                    const groupInvitePayload = {
                        callId: finalCallId,
                        roomId: finalRoomId,
                        roomName: finalRoomId,
                        livekit_room_id: finalRoomId,
                        callerId: user.id,
                        callerName: callerDisplayName,
                        callerAvatar: user.avatar || '',
                        groupId: receiverId,
                        groupName: resolvedGroupName,
                        isGroup: true,
                        callType,
                        participantIds: finalParticipantIds,
                    };
                    void broadcastSignal('CALL_INVITE', groupInvitePayload);
                }

                setCallState('connected');
                callStateRef.current = 'connected';
                startCallTimer();
                startHeartbeat(finalCallId);

                await connectToLiveKit(finalRoomId, callType, tokenOverride);

                if (ringTimeoutRef.current) clearTimeout(ringTimeoutRef.current);
                ringTimeoutRef.current = setTimeout(() => {
                    if (activeCallRef.current?.callId !== finalCallId) return;
                    if ((livekitRoomRef.current?.remoteParticipants.size || 0) === 0) {
                        CallSoundEngine.stopAllCallSounds(finalCallId);
                    }
                }, 45000);
            } catch {
                if (activeCallRef.current?.callId === callId) {
                    CallSoundEngine.stopAllCallSounds(callId);
                    toast.error('Network error while starting group call. Please try again.');
                    cleanupCall();
                }
            }
        },
        [
            user,
            supabase,
            cleanupStaleDatabaseCalls,
            isLocalClientGenuinelyBusy,
            cleanupCall,
            broadcastSignal,
            sendUserCallSignal,
            connectToLiveKit,
            startCallTimer,
            startHeartbeat,
        ]
    );

    const initiateCall = useCallback(
        async (
            paramsOrReceiverId:
                | {
                      receiverId: string;
                      receiverName: string;
                      receiverAvatar?: string;
                      callType: CallType;
                      isGroup?: boolean;
                      groupName?: string;
                      participantIds?: string[];
                  }
                | string,
            receiverNameArg?: string,
            receiverAvatarArg?: string,
            callTypeArg?: CallType,
            isGroupArg?: boolean,
            groupNameArg?: string,
            participantIdsArg?: string[]
        ) => {
            const normalized =
                typeof paramsOrReceiverId === 'string'
                    ? {
                          receiverId: paramsOrReceiverId,
                          receiverName: receiverNameArg || 'User',
                          receiverAvatar: receiverAvatarArg || '',
                          callType: callTypeArg || 'audio',
                          isGroup: !!isGroupArg,
                          groupName: groupNameArg,
                          participantIds: participantIdsArg || [],
                      }
                    : {
                          receiverId: paramsOrReceiverId.receiverId,
                          receiverName: paramsOrReceiverId.receiverName || 'User',
                          receiverAvatar: paramsOrReceiverId.receiverAvatar || '',
                          callType: paramsOrReceiverId.callType || 'audio',
                          isGroup: !!paramsOrReceiverId.isGroup,
                          groupName: paramsOrReceiverId.groupName,
                          participantIds: paramsOrReceiverId.participantIds || [],
                      };

            // Warm up WebAudio synchronously inside the user gesture WITHOUT playing ringtone yet;
            // outgoing ringtone starts inside executeInitiateCall ONLY after visible Call UI mounts!
            CallSoundEngine.warmUp();
            await verifyDevicePermissions(normalized.callType, async () => {
                await executeInitiateCall(normalized);
            });
        },
        [verifyDevicePermissions, executeInitiateCall]
    );

    const joinCall = useCallback(
        async (roomId: string, callType: CallType = 'video') => {
            if (!user) return;
            CallSoundEngine.warmUp();
            await verifyDevicePermissions(callType, async () => {
                const isGroup = roomId.startsWith('call_group_') || roomId.startsWith('group_');
                const normalizedRoomId =
                    roomId.startsWith('call_') || roomId.startsWith('dm_') || roomId.startsWith('group_')
                        ? roomId
                        : `call_dm_${roomId}`;

                const joinCallObj: ActiveCall = {
                    callId: crypto.randomUUID(),
                    roomId: normalizedRoomId,
                    callerId: user.id,
                    callerName: user.name || user.username || 'You',
                    callerAvatar: user.avatar || '',
                    isGroup,
                    groupName: isGroup ? 'Group Call' : undefined,
                    callType,
                    status: 'accepted',
                    startedAt: Date.now(),
                };

                callInitTimestampRef.current = Date.now();
                setActiveCall(joinCallObj);
                activeCallRef.current = joinCallObj;
                setCallState('connected');
                callStateRef.current = 'connected';
                startCallTimer();
                await connectToLiveKit(normalizedRoomId, callType);
            });
        },
        [user, verifyDevicePermissions, startCallTimer, connectToLiveKit]
    );

    // ─────────────────────────────────────────────────────────────────────────
    // ACCEPT CALL
    // ─────────────────────────────────────────────────────────────────────────
    const executeAcceptCall = useCallback(async () => {
        const current = activeCallRef.current;
        if (!current || !user) return;

        // 1. Stop ringtone immediately (strictly scoped to this callId)
        CallSoundEngine.stopAllCallSounds(current.callId);
        if (ringTimeoutRef.current) {
            clearTimeout(ringTimeoutRef.current);
            ringTimeoutRef.current = null;
        }

        // 2. Transition state to connected
        setCallState('connected');
        callStateRef.current = 'connected';
        startCallTimer();
        startHeartbeat(current.callId);

        const nowIso = new Date().toISOString();
        const acceptPayload = {
            callId: current.callId,
            roomId: current.roomId,
            roomName: current.roomId,
            livekit_room_id: current.roomId,
            responderId: user.id,
            responderName: user.name || user.username,
        };

        // 3. Fire direct caller broadcast, group bus broadcast & DB update in parallel
        void sendUserCallSignal(current.callerId, 'call_accepted', acceptPayload);
        void broadcastSignal('CALL_ACCEPTED', acceptPayload);
        void supabase
            .from('call_sessions')
            .update({
                status: 'accepted',
                updated_at: nowIso,
                answered_at: nowIso,
            })
            .eq('id', current.callId);

        // 4. Authoritative /api/calls/respond returns responder's LiveKit token + wsUrl in the same round-trip
        let tokenOverride: { token?: string; wsUrl?: string } | undefined;
        try {
            const respondRes = await authFetch('/api/calls/respond', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ callId: current.callId, action: 'accept' }),
            });
            if (respondRes.ok) {
                const respondData = await respondRes.json().catch(() => null);
                if (respondData?.token) {
                    tokenOverride = {
                        token: respondData.token,
                        wsUrl: respondData.wsUrl,
                    };
                }
            }
        } catch {}

        // If user already hung up while /api/calls/respond was in flight, abort cleanly
        if (activeCallRef.current?.callId !== current.callId) return;

        // 5. Connect receiver immediately to the exact same unique LiveKit room
        await connectToLiveKit(current.roomId, current.callType, tokenOverride);
    }, [user, supabase, broadcastSignal, sendUserCallSignal, connectToLiveKit, startCallTimer, startHeartbeat]);

    const acceptCall = useCallback(async () => {
        const current = activeCallRef.current;
        if (!current) return;
        // Stop ringtone and unlock WebAudio / LiveKit audio playback synchronously on button click!
        CallSoundEngine.stopAllCallSounds();
        CallSoundEngine.warmUp();
        if (livekitRoomRef.current) {
            await livekitRoomRef.current.startAudio().catch(() => {});
        }
        await verifyDevicePermissions(current.callType, async () => {
            await executeAcceptCall();
        });
    }, [verifyDevicePermissions, executeAcceptCall]);

    // ─────────────────────────────────────────────────────────────────────────
    // DECLINE CALL
    // ─────────────────────────────────────────────────────────────────────────
    const declineCall = useCallback(async () => {
        const current = activeCallRef.current;
        CallSoundEngine.stopAllCallSounds();
        if (!current || !user) {
            cleanupCall();
            return;
        }

        if (!current.isGroup) {
            const nowIso = new Date().toISOString();
            const declinePayload = {
                callId: current.callId,
                roomId: current.roomId,
                roomName: current.roomId,
                livekit_room_id: current.roomId,
                responderId: user.id,
                isGroup: false,
            };

            void sendUserCallSignal(current.callerId, 'call_declined', declinePayload);
            void broadcastSignal('CALL_DECLINED', declinePayload);
            void supabase
                .from('call_sessions')
                .update({
                    status: 'declined',
                    updated_at: nowIso,
                    ended_at: nowIso,
                })
                .eq('id', current.callId);

            void authFetch('/api/calls/respond', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ callId: current.callId, action: 'decline' }),
            }).catch(() => {});
        }

        cleanupCall();
    }, [user, supabase, broadcastSignal, sendUserCallSignal, cleanupCall]);

    // Hydrate active ringing/ongoing calls on visibility regain / focus / deep-link auto-answer
    useEffect(() => {
        if (typeof window === 'undefined' || !user?.id) return;

        const hydrateActiveCallFromSupabase = async () => {
            if (callStateRef.current !== 'idle' && activeCallRef.current) return;
            try {
                const fortyFiveSecAgo = new Date(Date.now() - 45000).toISOString();
                const { data: activeRows } = await supabase
                    .from('call_sessions')
                    .select('*')
                    .eq('status', 'ringing')
                    .gt('created_at', fortyFiveSecAgo)
                    .order('created_at', { ascending: false })
                    .limit(5);

                if (activeRows && activeRows.length > 0) {
                    for (const row of activeRows) {
                        await handleIncomingRingSession(row as any);
                    }
                }
            } catch {}
        };

        const handleVisibility = () => {
            if (document.visibilityState === 'visible') {
                void hydrateActiveCallFromSupabase();
            }
        };
        const handleFocus = () => {
            void hydrateActiveCallFromSupabase();
        };
        const handleAutoAnswerEvent = () => {
            if (activeCallRef.current && callStateRef.current === 'ringing') {
                void acceptCall();
            }
        };

        document.addEventListener('visibilitychange', handleVisibility);
        window.addEventListener('focus', handleFocus);
        window.addEventListener('horpal:auto-answer-active-call', handleAutoAnswerEvent);

        return () => {
            document.removeEventListener('visibilitychange', handleVisibility);
            window.removeEventListener('focus', handleFocus);
            window.removeEventListener('horpal:auto-answer-active-call', handleAutoAnswerEvent);
        };
    }, [user?.id, supabase, handleIncomingRingSession, acceptCall]);

    // Suspend background Pillar 1 polling/realtime while any call is active
    useEffect(() => {
        if (typeof window === 'undefined') return;
        const isActive = callState !== 'idle' && callState !== 'ended';
        window.dispatchEvent(new CustomEvent('horpal:media-active', { detail: { active: isActive, source: 'call' } }));
        return () => {
            if (isActive) {
                window.dispatchEvent(new CustomEvent('horpal:media-active', { detail: { active: false, source: 'call' } }));
            }
        };
    }, [callState]);

    // Handle ServiceWorker notification click actions & incoming push wakeups
    useEffect(() => {
        if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

        const handleSwMessage = async (event: MessageEvent) => {
            const msg = event.data;
            if (!msg) return;

            if (msg.type === 'HORPAL_INCOMING_CALL' || msg.type === 'INCOMING_CALL_RING') {
                const p = msg.payload || msg.data || {};
                if (p.callId && user?.id) {
                    const { data: sessionRow } = await supabase
                        .from('call_sessions')
                        .select('*')
                        .eq('id', p.callId)
                        .maybeSingle();
                    if (sessionRow && sessionRow.status === 'ringing') {
                        CallSoundEngine.warmUp();
                        await handleIncomingRingSession(sessionRow as any);
                        return;
                    }
                }
            } else if (msg.type === 'HORPAL_CALL_ENDED') {
                const p = msg.payload || {};
                if (p.callId && activeCallRef.current?.callId === p.callId) {
                    CallSoundEngine.stopAllCallSounds(p.callId);
                    cleanupCall();
                }
            } else if (msg.type === 'DECLINE_CALL_FROM_OS') {
                await declineCall();
            } else if (msg.type === 'ACCEPT_CALL_FROM_OS') {
                const callData = msg.data || {};
                if (activeCallRef.current && callStateRef.current === 'ringing') {
                    await acceptCall();
                } else if (callData.callId && user?.id) {
                    const { data: sessionRow } = await supabase
                        .from('call_sessions')
                        .select('*')
                        .eq('id', callData.callId)
                        .maybeSingle();
                    if (sessionRow) {
                        await handleIncomingRingSession({ ...sessionRow, status: 'ringing' } as any);
                        await executeAcceptCall();
                    } else if (callData.roomId) {
                        await joinCall(callData.roomId, callData.callType === 'video' ? 'video' : 'audio');
                    }
                } else if (callData.roomId) {
                    await joinCall(callData.roomId, callData.callType === 'video' ? 'video' : 'audio');
                }
            }
        };

        navigator.serviceWorker.addEventListener('message', handleSwMessage);
        return () => {
            navigator.serviceWorker.removeEventListener('message', handleSwMessage);
        };
    }, [user?.id, supabase, acceptCall, declineCall, executeAcceptCall, handleIncomingRingSession, joinCall, cleanupCall]);

    // ─────────────────────────────────────────────────────────────────────────
    // END CALL
    // ─────────────────────────────────────────────────────────────────────────
    const endCall = useCallback(async () => {
        const current = activeCallRef.current;
        const wasCalling = callStateRef.current === 'calling';
        const remainingRemotes = livekitRoomRef.current?.remoteParticipants.size || 0;
        const durationSeconds = callDurationRef.current;

        CallSoundEngine.stopAllCallSounds(current?.callId);

        if (current && user) {
            // For 1-on-1 calls OR group calls where no other remote participants are connected, mark session ended/missed
            if (!current.isGroup || remainingRemotes === 0) {
                const finalStatus: CallSessionStatus = wasCalling && !current.isGroup ? 'missed' : 'ended';
                const nowIso = new Date().toISOString();
                const otherId = current.callerId === user.id ? current.receiverId : current.callerId;
                const endPayload = {
                    callId: current.callId,
                    roomId: current.roomId,
                    roomName: current.roomId,
                    livekit_room_id: current.roomId,
                    enderId: user.id,
                    isGroup: current.isGroup,
                };

                if (otherId && !current.isGroup) {
                    void sendUserCallSignal(
                        otherId,
                        finalStatus === 'missed' ? 'call_missed' : 'call_ended',
                        endPayload
                    );
                }

                void broadcastSignal(finalStatus === 'missed' ? 'CALL_MISSED' : 'CALL_ENDED', endPayload);

                void supabase
                    .from('call_sessions')
                    .update({
                        status: finalStatus,
                        updated_at: nowIso,
                        ended_at: nowIso,
                    })
                    .eq('id', current.callId);

                // Notify server so callee's outside-app OS ring notification closes immediately
                // and server inserts + broadcasts the single authoritative call-log / missed_call chat card.
                void authFetch('/api/calls/respond', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        callId: current.callId,
                        action: finalStatus === 'missed' ? 'cancel' : 'end',
                        durationSeconds,
                    }),
                }).catch(() => {});
            }
        }

        cleanupCall();
    }, [user, supabase, broadcastSignal, sendUserCallSignal, cleanupCall]);

    // ─────────────────────────────────────────────────────────────────────────
    // MEDIA CONTROLS: MUTE, VIDEO ON/OFF, FRONT/BACK CAMERA FLIP, SPEAKER, AUDIO UNLOCK
    // ─────────────────────────────────────────────────────────────────────────
    const toggleMute = useCallback(async () => {
        const room = livekitRoomRef.current;
        if (!room) {
            setIsMuted((prev) => !prev);
            return;
        }
        try {
            const nextMuted = !isMuted;
            await room.localParticipant.setMicrophoneEnabled(!nextMuted);
            setIsMuted(nextMuted);
            syncLocalTracksFromRoom(room);
        } catch (err) {
            console.error('[CallEngine] Failed to toggle microphone:', err);
        }
    }, [isMuted, syncLocalTracksFromRoom]);

    const toggleVideo = useCallback(async () => {
        const room = livekitRoomRef.current;
        if (!room) {
            setIsVideoOff((prev) => !prev);
            return;
        }
        try {
            const nextVideoOff = !isVideoOff;
            const enableCamera = !nextVideoOff;
            try {
                await room.localParticipant.setCameraEnabled(enableCamera, {
                    facingMode: facingModeRef.current,
                    resolution: VideoPresets.h720.resolution,
                });
            } catch {
                await room.localParticipant.setCameraEnabled(enableCamera);
            }
            setIsVideoOff(nextVideoOff);

            if (enableCamera && activeCallRef.current && activeCallRef.current.callType !== 'video') {
                const upgradedCall: ActiveCall = { ...activeCallRef.current, callType: 'video' };
                activeCallRef.current = upgradedCall;
                setActiveCall(upgradedCall);
            }

            syncLocalTracksFromRoom(room);
            setTimeout(() => {
                if (livekitRoomRef.current === room) {
                    syncLocalTracksFromRoom(room);
                }
            }, 150);

            // Notify remote participants via both LiveKit DataChannel and Supabase Broadcast
            try {
                const payloadBytes = new TextEncoder().encode(
                    JSON.stringify({
                        type: 'VIDEO_TOGGLED',
                        userId: user?.id,
                        videoEnabled: enableCamera,
                    })
                );
                await room.localParticipant.publishData(payloadBytes, { reliable: true });
            } catch {}

            if (activeCallRef.current) {
                const current = activeCallRef.current;
                const videoPayload = {
                    callId: current.callId,
                    roomId: current.roomId,
                    userId: user?.id,
                    videoEnabled: enableCamera,
                };
                void broadcastSignal('CALL_VIDEO_TOGGLED', videoPayload);
                if (!current.isGroup) {
                    const otherId = current.callerId === user?.id ? current.receiverId : current.callerId;
                    if (otherId) {
                        void sendUserCallSignal(otherId, 'call_video_toggled', videoPayload);
                    }
                }
            }
        } catch (err) {
            console.error('[CallEngine] Failed to toggle camera:', err);
            toast.error('Unable to toggle camera');
        }
    }, [isVideoOff, user?.id, syncLocalTracksFromRoom, broadcastSignal, sendUserCallSignal]);

    const flipCamera = useCallback(async () => {
        const nextMode: FacingMode = facingModeRef.current === 'user' ? 'environment' : 'user';
        setFacingMode(nextMode);
        facingModeRef.current = nextMode;

        const room = livekitRoomRef.current;
        if (!room) return;

        try {
            const videoPub = room.localParticipant.getTrackPublication(Track.Source.Camera);
            const currentTrack = videoPub?.track as LocalVideoTrack | undefined;

            if (currentTrack && !isVideoOff) {
                await currentTrack.restartTrack({
                    facingMode: nextMode,
                    resolution: VideoPresets.h720.resolution,
                });
            } else {
                await room.localParticipant.setCameraEnabled(true, {
                    facingMode: nextMode,
                    resolution: VideoPresets.h720.resolution,
                });
                setIsVideoOff(false);
            }
            syncLocalTracksFromRoom(room);
        } catch (err) {
            console.error('[CallEngine] Failed to switch camera facingMode:', err);
            toast.error('Could not switch camera');
        }
    }, [isVideoOff, syncLocalTracksFromRoom]);

    const toggleSpeaker = useCallback(() => {
        const nextSpeaker = !isSpeakerOnRef.current;
        setIsSpeakerOn(nextSpeaker);
        isSpeakerOnRef.current = nextSpeaker;

        audioElementsRef.current.forEach((el) => {
            try {
                el.volume = nextSpeaker ? 1.0 : 0.25;
            } catch {}
        });
    }, []);

    const unlockAudio = useCallback(async () => {
        CallSoundEngine.warmUp();
        CallSoundEngine.ensurePlaying();
        setRingtoneBlocked(false);
        const room = livekitRoomRef.current;
        if (room) {
            try {
                await room.startAudio();
                setAudioPlaybackBlocked(!room.canPlaybackAudio);
            } catch {}
        }
        audioElementsRef.current.forEach((el) => {
            el.play().catch(() => {});
        });
        setAudioPlaybackBlocked(false);
    }, []);

    return (
        <CallContext.Provider
            value={{
                callState,
                activeCall,
                isMuted,
                isVideoOff,
                isSpeakerOn,
                facingMode,
                callDuration,
                remoteParticipants,
                activeSpeakerIds,
                localVideoTrack,
                localAudioTrack,
                livekitRoom,
                participantTrackVersion,
                audioPlaybackBlocked,
                ringtoneBlocked,
                initiateCall,
                joinCall,
                acceptCall,
                declineCall,
                endCall,
                toggleMute,
                toggleVideo,
                flipCamera,
                toggleSpeaker,
                unlockAudio,
            }}
        >
            {children}
            {permModalOpen && (
                <DevicePermissionsModal
                    onGrant={handleRequestPermissionFromModal}
                    onDeny={() => {
                        setPermModalOpen(false);
                        setPendingAction(null);
                    }}
                />
            )}
        </CallContext.Provider>
    );
};

export const useCall = () => {
    const context = useContext(CallContext);
    if (!context) {
        throw new Error('useCall must be used within a CallProvider');
    }
    return context;
};
