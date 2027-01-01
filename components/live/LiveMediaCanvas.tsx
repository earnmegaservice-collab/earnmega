'use client';

import React, {
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  forwardRef,
} from 'react';
import {
  LiveKitRoom,
  useRoomContext,
  useLocalParticipant,
  useConnectionState,
  useParticipants,
  useTracks,
} from '@livekit/components-react';
import {
  ConnectionQuality,
  ConnectionState,
  DisconnectReason,
  RemoteAudioTrack,
  RoomEvent,
  RoomOptions,
  Track,
  VideoPresets,
  VideoQuality,
} from 'livekit-client';
import { Radio } from 'lucide-react';

export type LiveMediaRole = 'host' | 'viewer';
export type LiveNetworkQuality = 'Good' | 'Fair' | 'Poor';
export type LiveVoiceEffect = 'none' | 'studio' | 'warm' | 'echo';
export type LiveVisualFilter = 'none' | 'warm' | 'glow' | 'crisp';
export type LiveCohostMode = 'none' | 'audio' | 'video';
export type LiveViewerAudioBoost = 'normal' | 'loud';
export type LiveViewerVideoQuality = 'hd' | 'smooth';

// 3-layer mobile-4G H.264 simulcast presets (silky 30fps without choking 4G upload)
const SIMULCAST_LOW_LAYER = {
  width: 320,
  height: 180,
  resolution: { width: 320, height: 180, frameRate: 15 },
  encoding: { maxBitrate: 150_000, maxFramerate: 15 },
};
const SIMULCAST_MID_LAYER = {
  width: 640,
  height: 360,
  resolution: { width: 640, height: 360, frameRate: 30 },
  encoding: { maxBitrate: 550_000, maxFramerate: 30 },
};
const SIMULCAST_HIGH_LAYER = {
  width: 1280,
  height: 720,
  resolution: { width: 1280, height: 720, frameRate: 30 },
  encoding: { maxBitrate: 1_600_000, maxFramerate: 30 },
};
const HIGH_CLARITY_AUDIO_PRESET = { maxBitrate: 96_000 };

export function getVisualFilterClass(filter: LiveVisualFilter, beautyMode: boolean): string {
  if (filter === 'warm') return 'brightness-105 contrast-105 saturate-125 sepia-[0.14]';
  if (filter === 'glow') return 'brightness-110 contrast-[1.03] saturate-110';
  if (filter === 'crisp') return 'contrast-110 saturate-115 brightness-[1.02]';
  return beautyMode ? 'brightness-105 contrast-105 saturate-110' : '';
}

export interface LiveMediaBridgeHandle {
  sendPacket: (payload: Record<string, any>) => Promise<void>;
  broadcastEnd: (duration: string, peakViewers: number) => Promise<void>;
  unlockAudio: () => void;
}

export interface LiveMediaCallbacks {
  onViewerCountChange: (count: number) => void;
  onParticipantsChange?: (participants: any[]) => void;
  onHostEnded: (duration?: string, peak?: number, durationSeconds?: number) => void;
  onPacketReceived: (packet: Record<string, any>) => void;
  onNetworkQualityChange?: (quality: LiveNetworkQuality) => void;
  onReconnectingChange?: (isReconnecting: boolean) => void;
  onAudioBlockedChange?: (blocked: boolean) => void;
  onConnectionError?: (message: string | null) => void;
}

export interface LiveMediaCanvasProps {
  token: string;
  serverUrl: string;
  role: LiveMediaRole;
  beautyMode: boolean;
  hd1080p: boolean;
  facingMode?: 'user' | 'environment';
  isMirrored?: boolean;
  voiceEffect?: LiveVoiceEffect;
  visualFilter?: LiveVisualFilter;
  localStream: MediaStream | null;
  isMicMuted: boolean;
  isCamOff: boolean;
  isAcceptedSpeaker: boolean;
  cohostMode?: LiveCohostMode;
  activeVideoCohostId?: string | null;
  viewerAudioBoost?: LiveViewerAudioBoost;
  viewerVideoQuality?: LiveViewerVideoQuality;
  micMeterElRef?: React.RefObject<HTMLDivElement | null>;
  hostId: string;
  hostUsername: string;
  localUserId: string;
  callbacksRef: React.MutableRefObject<LiveMediaCallbacks>;
  bridgeRef: React.RefObject<LiveMediaBridgeHandle | null>;
}

/**
 * Shared viewer Web Audio loudness normalizer + gain booster context
 * so even softly speaking hosts sound LOUD, CRISP, and 100% audible on mobile speakers.
 */
let sharedViewerAudioCtx: AudioContext | null = null;
function getViewerAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!sharedViewerAudioCtx || sharedViewerAudioCtx.state === 'closed') {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      try {
        sharedViewerAudioCtx = new AudioCtx({ latencyHint: 'playback' });
      } catch {
        sharedViewerAudioCtx = null;
      }
    }
  }
  return sharedViewerAudioCtx;
}

/**
 * Single boosted remote audio attachment:
 * - Always mounts a real <audio autoPlay playsInline /> element so WebRTC pulls packets reliably
 * - Routes mediaStreamTrack through DynamicsCompressorNode -> GainNode (1.5x normal / 2.0x loud)
 * - Mutes the raw <audio> element when AudioContext is running (ZERO double-audio echo!)
 * - Automatically falls back to unmuted <audio volume={1.0}> if AudioContext is suspended/unavailable
 */
const BoostedRemoteAudioTrack = React.memo(function BoostedRemoteAudioTrack({
  track,
  boostMode,
}: {
  track: RemoteAudioTrack;
  boostMode: LiveViewerAudioBoost;
}) {
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const targetGain = boostMode === 'loud' ? 2.0 : 1.5;

  useEffect(() => {
    if (gainNodeRef.current) {
      try {
        gainNodeRef.current.gain.value = targetGain;
      } catch {}
    }
  }, [targetGain]);

  useEffect(() => {
    const el = audioElRef.current;
    if (!el || !track) return;

    let sourceNode: MediaStreamAudioSourceNode | null = null;
    let compressor: DynamicsCompressorNode | null = null;
    let gainNode: GainNode | null = null;
    let disposed = false;

    try {
      track.attach(el);
    } catch {}

    el.volume = 1.0;
    const syncMuteState = (ctx: AudioContext | null) => {
      if (disposed || !audioElRef.current) return;
      if (ctx && ctx.state === 'running' && gainNode) {
        audioElRef.current.muted = true;
      } else {
        audioElRef.current.muted = false;
        audioElRef.current.volume = 1.0;
        audioElRef.current.play().catch(() => {});
      }
    };

    const mediaTrack = track.mediaStreamTrack;
    const ctx = getViewerAudioContext();
    if (ctx && mediaTrack && mediaTrack.readyState === 'live') {
      try {
        const ms = new MediaStream([mediaTrack]);
        sourceNode = ctx.createMediaStreamSource(ms);
        compressor = ctx.createDynamicsCompressor();
        compressor.threshold.setValueAtTime(-20, ctx.currentTime);
        compressor.knee.setValueAtTime(20, ctx.currentTime);
        compressor.ratio.setValueAtTime(6, ctx.currentTime);
        compressor.attack.setValueAtTime(0.005, ctx.currentTime);
        compressor.release.setValueAtTime(0.15, ctx.currentTime);

        gainNode = ctx.createGain();
        gainNode.gain.setValueAtTime(targetGain, ctx.currentTime);
        gainNodeRef.current = gainNode;

        sourceNode.connect(compressor);
        compressor.connect(gainNode);
        gainNode.connect(ctx.destination);

        if (ctx.state === 'suspended') {
          ctx.resume()
            .then(() => syncMuteState(ctx))
            .catch(() => syncMuteState(ctx));
        } else {
          syncMuteState(ctx);
        }

        const onStateChange = () => syncMuteState(ctx);
        ctx.addEventListener('statechange', onStateChange);

        return () => {
          disposed = true;
          ctx.removeEventListener('statechange', onStateChange);
          gainNodeRef.current = null;
          try { sourceNode?.disconnect(); } catch {}
          try { compressor?.disconnect(); } catch {}
          try { gainNode?.disconnect(); } catch {}
          try { track.detach(el); } catch {}
        };
      } catch {
        syncMuteState(null);
      }
    } else {
      syncMuteState(null);
    }

    el.play().catch(() => {});
    return () => {
      disposed = true;
      gainNodeRef.current = null;
      try { track.detach(el); } catch {}
    };
  }, [track]);

  return <audio ref={audioElRef} autoPlay playsInline className="hidden" />;
});

/**
 * Isolated Remote Audio Layer:
 * Subscribes to ALL remote audio tracks (both via useTracks AND explicit RoomEvent.TrackSubscribed
 * + initial room scan on join) so viewer audio NEVER misses an already-published host track.
 */
const IsolatedRemoteAudioLayer = React.memo(function IsolatedRemoteAudioLayer({
  role,
  hostId,
  localUserId,
  boostMode = 'normal',
}: {
  role: LiveMediaRole;
  hostId: string;
  localUserId: string;
  boostMode?: LiveViewerAudioBoost;
}) {
  const room = useRoomContext();
  const [extraTrackVersion, setExtraTrackVersion] = useState(0);
  const audioTrackRefs = useTracks([Track.Source.Microphone, Track.Source.Unknown], {
    onlySubscribed: true,
  });

  useEffect(() => {
    if (!room) return;
    const bump = () => setExtraTrackVersion((v) => v + 1);
    room.on(RoomEvent.TrackSubscribed, bump);
    room.on(RoomEvent.TrackUnsubscribed, bump);
    room.on(RoomEvent.ParticipantConnected, bump);
    room.on(RoomEvent.Connected, bump);
    return () => {
      room.off(RoomEvent.TrackSubscribed, bump);
      room.off(RoomEvent.TrackUnsubscribed, bump);
      room.off(RoomEvent.ParticipantConnected, bump);
      room.off(RoomEvent.Connected, bump);
    };
  }, [room]);

  const remoteAudioTracks = useMemo(() => {
    const byKey = new Map<string, RemoteAudioTrack>();

    const consider = (identity: string, isLocal: boolean, pub: any) => {
      if (!pub || isLocal) return;
      if (pub.kind !== Track.Kind.Audio || !pub.track) return;
      if (
        role === 'host' &&
        hostId &&
        (identity === hostId || identity === `host_${hostId}` || identity.includes(hostId))
      ) {
        return;
      }
      if (localUserId && identity.includes(localUserId)) return;
      const key = String(pub.trackSid || `${identity}_audio`);
      if (!byKey.has(key)) {
        byKey.set(key, pub.track as RemoteAudioTrack);
      }
    };

    for (const ref of audioTrackRefs) {
      if (!ref.participant) continue;
      consider(String(ref.participant.identity || ''), Boolean(ref.participant.isLocal), ref.publication);
    }

    if (room) {
      room.remoteParticipants.forEach((participant) => {
        participant.audioTrackPublications.forEach((pub) => {
          if (typeof pub.setSubscribed === 'function' && !pub.isSubscribed) {
            try { pub.setSubscribed(true); } catch {}
          }
          consider(String(participant.identity || ''), Boolean(participant.isLocal), pub);
        });
      });
    }

    return Array.from(byKey.entries()).map(([key, track]) => ({ key, track }));
  }, [audioTrackRefs, room, role, hostId, localUserId, extraTrackVersion]);

  return (
    <>
      {remoteAudioTracks.map((item) => (
        <BoostedRemoteAudioTrack
          key={item.key}
          track={item.track}
          boostMode={boostMode}
        />
      ))}
    </>
  );
});

/**
 * Reusable hardware-accelerated <video> tile that attaches cleanly without dropping frames.
 */
const HardwareVideoTile = React.memo(function HardwareVideoTile({
  track,
  muted = false,
  mirrored = false,
  filterClass = '',
  label,
}: {
  track: any;
  muted?: boolean;
  mirrored?: boolean;
  filterClass?: string;
  label?: string;
}) {
  const videoElRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = videoElRef.current;
    if (!el || !track) return;
    track.attach(el);
    el.muted = muted;
    el.play().catch(() => {});
    return () => {
      try {
        track.detach(el);
      } catch {}
    };
  }, [track, muted]);

  return (
    <div className="relative h-full w-full bg-[#070709] overflow-hidden transform-gpu">
      <video
        ref={videoElRef}
        autoPlay
        playsInline
        muted={muted}
        onLoadedMetadata={(e) => {
          e.currentTarget.play().catch(() => {});
        }}
        className={`h-full w-full object-cover ${mirrored ? 'scale-x-[-1]' : ''} ${filterClass}`}
        style={{ transform: mirrored ? 'scaleX(-1) translateZ(0)' : 'translateZ(0)', willChange: 'transform' }}
      />
      {label && (
        <div className="pointer-events-none absolute bottom-2 left-2 rounded-full bg-black/65 border border-white/15 px-2.5 py-0.5 text-[10px] font-bold text-white truncate max-w-[80%]">
          {label}
        </div>
      )}
    </div>
  );
});

/**
 * Isolated Video Stage:
 * - Single full-screen HD feed normally
 * - Automatic 50/50 split-screen when a Video Co-Host is publishing!
 * Decoupled completely from chat/heart/gift re-renders.
 */
const IsolatedVideoStage = React.memo(function IsolatedVideoStage({
  role,
  beautyMode,
  visualFilter,
  isMirrored,
  hostId,
  hostUsername,
  localUserId,
  cohostMode,
  viewerVideoQuality = 'hd',
}: {
  role: LiveMediaRole;
  beautyMode: boolean;
  visualFilter: LiveVisualFilter;
  isMirrored: boolean;
  hostId: string;
  hostUsername: string;
  localUserId: string;
  cohostMode: LiveCohostMode;
  viewerVideoQuality?: LiveViewerVideoQuality;
}) {
  const subscribedTracks = useTracks([Track.Source.Camera, Track.Source.Unknown], {
    onlySubscribed: true,
  });
  const allTracks = useTracks([Track.Source.Camera, Track.Source.Unknown], {
    onlySubscribed: false,
  });

  const filterClass = getVisualFilterClass(visualFilter, beautyMode);

  const remoteVideoRefs = useMemo(() => {
    const merged = [...subscribedTracks, ...allTracks];
    const seen = new Set<string>();
    const list: any[] = [];
    for (const t of merged) {
      if (!t.participant || t.participant.isLocal) continue;
      if (t.publication?.kind !== Track.Kind.Video || !t.publication?.track) continue;
      const key = String(t.publication.trackSid || t.participant.identity);
      if (seen.has(key)) continue;
      seen.add(key);
      list.push(t);
    }
    return list;
  }, [subscribedTracks, allTracks]);

  const localVideoRef = useMemo(() => {
    return (
      allTracks.find(
        (t) =>
          t.participant?.isLocal &&
          t.publication?.kind === Track.Kind.Video &&
          t.publication?.track
      ) || null
    );
  }, [allTracks]);

  // Ensure every remote video publication stays subscribed at requested HD / Smooth quality
  useEffect(() => {
    const desiredQuality =
      viewerVideoQuality === 'smooth' ? VideoQuality.LOW : VideoQuality.HIGH;
    for (const ref of remoteVideoRefs) {
      const pub: any = ref?.publication;
      if (pub) {
        if (typeof pub.setSubscribed === 'function') {
          try {
            pub.setSubscribed(true);
          } catch {}
        }
        if (typeof pub.setVideoQuality === 'function') {
          try {
            pub.setVideoQuality(desiredQuality);
          } catch {}
        }
      }
    }
  }, [remoteVideoRefs, viewerVideoQuality]);

  // Host view: Only render overlay split-screen when a remote video co-host actually joins!
  if (role === 'host') {
    const guestVideoRef = remoteVideoRefs.find((t) => {
      const id = String(t.participant?.identity || '');
      if (hostId && (id === hostId || id === `host_${hostId}` || id.includes(hostId))) return false;
      if (localUserId && id.includes(localUserId)) return false;
      return true;
    });
    if (!guestVideoRef) return null;

    const guestLabel =
      guestVideoRef.participant?.name ||
      String(guestVideoRef.participant?.identity || 'Guest')
        .replace(/^viewer__[^_]+__/, '') || 'Co-Host';

    return (
      <div className="pointer-events-none absolute inset-0 z-[5] grid grid-rows-2 sm:grid-rows-1 sm:grid-cols-2 bg-black">
        <div className="relative h-full w-full overflow-hidden border-b sm:border-b-0 sm:border-r border-white/15">
          {localVideoRef?.publication?.track && (
            <HardwareVideoTile
              track={localVideoRef.publication.track}
              muted={true}
              mirrored={isMirrored}
              filterClass={filterClass}
              label={`@${hostUsername} (Host)`}
            />
          )}
        </div>
        <div className="relative h-full w-full overflow-hidden">
          <HardwareVideoTile
            track={guestVideoRef.publication.track}
            muted={true}
            label={`@${guestLabel} • Co-Host`}
          />
        </div>
      </div>
    );
  }

  // Viewer view: identify host track vs co-host track
  const hostTrackRef =
    remoteVideoRefs.find((t) => {
      const id = String(t.participant?.identity || '');
      return (hostId && (id === hostId || id === `host_${hostId}` || id.includes(hostId))) ||
        (hostUsername && t.participant?.name === hostUsername);
    }) || remoteVideoRefs[0] || null;

  const cohostTrackRef =
    remoteVideoRefs.find((t) => t !== hostTrackRef) ||
    (cohostMode === 'video' && localVideoRef?.publication?.track ? localVideoRef : null);

  if (hostTrackRef && cohostTrackRef) {
    const cohostIsLocal = Boolean(cohostTrackRef.participant?.isLocal);
    const cohostLabel = cohostIsLocal
      ? 'You (Co-Host)'
      : `@${cohostTrackRef.participant?.name || 'Co-Host'} • Co-Host`;

    return (
      <div className="grid h-full w-full grid-rows-2 sm:grid-rows-1 sm:grid-cols-2 bg-[#070709] overflow-hidden">
        <div className="relative h-full w-full overflow-hidden border-b sm:border-b-0 sm:border-r border-white/15">
          <HardwareVideoTile
            track={hostTrackRef.publication.track}
            muted={true}
            filterClass={filterClass}
            label={`@${hostUsername} (Host)`}
          />
        </div>
        <div className="relative h-full w-full overflow-hidden">
          <HardwareVideoTile
            track={cohostTrackRef.publication.track}
            muted={true}
            mirrored={cohostIsLocal}
            label={cohostLabel}
          />
        </div>
      </div>
    );
  }

  if (hostTrackRef?.publication?.track) {
    return (
      <HardwareVideoTile
        track={hostTrackRef.publication.track}
        muted={true}
        filterClass={filterClass}
      />
    );
  }

  return (
    <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-b from-[#12091d] via-[#09090d] to-black">
      <div className="relative flex h-24 w-24 items-center justify-center rounded-full bg-pink-500/10 border border-pink-500/30">
        <Radio className="h-10 w-10 text-pink-500" />
      </div>
      <p className="mt-4 text-sm font-medium text-white/70 tracking-wide">
        Connecting HorPal Live HD...
      </p>
    </div>
  );
});

/**
 * Room Bridge inside LiveKitRoom:
 * - H.264 hardware-accelerated simulcast (720p/1080p, maintain-framerate)
 * - ZERO Web Audio AudioContext when voiceEffect === 'none' (default)
 * - Lightweight native BiquadFilterNode / DelayNode chain ONLY when user turns on a voice FX
 * - dtx: false + red: true (redundant audio encoding) eliminates breaking/choppy audio on 4G
 * - Video Co-Host publish & teardown on approval/removal
 */
const IsolatedRoomBridge = forwardRef<
  LiveMediaBridgeHandle,
  {
    role: LiveMediaRole;
    localStream: MediaStream | null;
    hd1080p: boolean;
    facingMode: 'user' | 'environment';
    voiceEffect: LiveVoiceEffect;
    isMicMuted: boolean;
    isCamOff: boolean;
    isAcceptedSpeaker: boolean;
    cohostMode: LiveCohostMode;
    micMeterElRef?: React.RefObject<HTMLDivElement | null>;
    hostId: string;
    hostUsername: string;
    callbacksRef: React.MutableRefObject<LiveMediaCallbacks>;
  }
>(
  (
    {
      role,
      localStream,
      hd1080p,
      facingMode,
      voiceEffect,
      isMicMuted,
      isCamOff,
      isAcceptedSpeaker,
      cohostMode,
      micMeterElRef,
      hostId,
      hostUsername,
      callbacksRef,
    },
    ref
  ) => {
    const room = useRoomContext();
    const { localParticipant } = useLocalParticipant();
    const connectionState = useConnectionState();
    const participants = useParticipants();

    const publishedVideoTrackRef = useRef<MediaStreamTrack | null>(null);
    const publishedAudioTrackRef = useRef<MediaStreamTrack | null>(null);
    const fxAudioContextRef = useRef<AudioContext | null>(null);
    const fxMicStreamRef = useRef<MediaStream | null>(null);
    const activeFxRef = useRef<LiveVoiceEffect>('none');
    const lastParticipantsSigRef = useRef<string>('');
    const lastHdRef = useRef<boolean>(hd1080p);

    // Lightweight live Host Mic Level Meter (directly mutates DOM height, zero React re-renders)
    useEffect(() => {
      if (role !== 'host' || isMicMuted || !micMeterElRef) {
        if (micMeterElRef?.current) {
          micMeterElRef.current.style.transform = 'scaleY(0.08)';
        }
        return;
      }
      const audioTrack =
        publishedAudioTrackRef.current || localStream?.getAudioTracks()?.[0] || null;
      if (!audioTrack || audioTrack.readyState !== 'live') return;

      let ctx: AudioContext | null = null;
      let timer: ReturnType<typeof setInterval> | null = null;
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        ctx = new AudioCtx();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 128;
        const src = ctx.createMediaStreamSource(new MediaStream([audioTrack]));
        src.connect(analyser);
        const buf = new Uint8Array(analyser.frequencyBinCount);
        timer = setInterval(() => {
          const el = micMeterElRef.current;
          if (!el) return;
          analyser.getByteFrequencyData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i++) sum += buf[i];
          const avg = sum / buf.length;
          const level = Math.max(0.12, Math.min(1, avg / 65));
          el.style.transform = `scaleY(${level.toFixed(2)})`;
        }, 120);
      } catch {}

      return () => {
        if (timer) clearInterval(timer);
        if (ctx) ctx.close().catch(() => {});
        if (micMeterElRef?.current) {
          micMeterElRef.current.style.transform = 'scaleY(0.08)';
        }
      };
    }, [role, isMicMuted, localStream, micMeterElRef, connectionState]);

    useImperativeHandle(
      ref,
      () => ({
        sendPacket: async (payload: Record<string, any>) => {
          if (localParticipant && connectionState === ConnectionState.Connected) {
            try {
              const encoded = new TextEncoder().encode(JSON.stringify(payload));
              await localParticipant.publishData(encoded, { reliable: true });
            } catch {}
          }
        },
        broadcastEnd: async (duration: string, peakViewers: number) => {
          if (localParticipant && connectionState === ConnectionState.Connected) {
            try {
              const encoded = new TextEncoder().encode(
                JSON.stringify({ type: 'HOST_ENDED_LIVE', duration, peakViewers })
              );
              await localParticipant.publishData(encoded, { reliable: true });
            } catch {}
          }
        },
        unlockAudio: () => {
          const ctx = getViewerAudioContext();
          if (ctx && ctx.state === 'suspended') {
            ctx.resume().catch(() => {});
          }
          if (typeof document !== 'undefined') {
            document.querySelectorAll('audio').forEach((a) => {
              if (a.paused) a.play().catch(() => {});
            });
          }
          if (room) {
            if (room.canPlaybackAudio) {
              callbacksRef.current.onAudioBlockedChange?.(false);
            } else {
              room
                .startAudio()
                .then(() => callbacksRef.current.onAudioBlockedChange?.(false))
                .catch(() => callbacksRef.current.onAudioBlockedChange?.(!room.canPlaybackAudio));
            }
          }
        },
      }),
      [localParticipant, connectionState, room, callbacksRef]
    );

    // Clear error and check autoplay on connect
    useEffect(() => {
      if (room && connectionState === ConnectionState.Connected) {
        callbacksRef.current.onConnectionError?.(null);
        callbacksRef.current.onReconnectingChange?.(false);
        if (!room.canPlaybackAudio) {
          room
            .startAudio()
            .then(() => callbacksRef.current.onAudioBlockedChange?.(false))
            .catch(() => callbacksRef.current.onAudioBlockedChange?.(true));
        } else {
          callbacksRef.current.onAudioBlockedChange?.(false);
        }
      }
    }, [room, connectionState, callbacksRef]);

    // Sync viewer count only when participant identities actually change
    useEffect(() => {
      const sig = participants
        .map((p) => `${p.identity || ''}:${p.name || ''}`)
        .sort()
        .join('|');
      if (sig === lastParticipantsSigRef.current) return;
      lastParticipantsSigRef.current = sig;

      const viewers = participants.filter((p) => {
        const id = p.identity || '';
        if (hostId && (id === hostId || id === `host_${hostId}` || id.includes(hostId))) {
          return false;
        }
        if (hostUsername && id === hostUsername) return false;
        return true;
      });
      callbacksRef.current.onViewerCountChange(viewers.length);
      callbacksRef.current.onParticipantsChange?.(participants);
    }, [participants, hostId, hostUsername, callbacksRef]);

    // Host HD 720p/1080p Hardware H.264 Simulcast Publisher
    useEffect(() => {
      if (
        role !== 'host' ||
        connectionState !== ConnectionState.Connected ||
        !localParticipant
      ) {
        return;
      }

      let isCancelled = false;

      const publishBroadcastVideo = async () => {
        try {
          const videoTrack = localStream?.getVideoTracks()?.[0];
          const primaryPreset = hd1080p ? VideoPresets.h1080 : VideoPresets.h720;
          const simulcastLayers = [SIMULCAST_LOW_LAYER, SIMULCAST_MID_LAYER, SIMULCAST_HIGH_LAYER];

          if (videoTrack && videoTrack.readyState === 'live') {
            try {
              videoTrack.contentHint = 'motion';
            } catch {}

            // Dynamic 720p / 1080p toggle mid-stream without tearing down the room
            if (lastHdRef.current !== hd1080p) {
              lastHdRef.current = hd1080p;
              try {
                await videoTrack.applyConstraints({
                  width: { ideal: primaryPreset.resolution.width },
                  height: { ideal: primaryPreset.resolution.height },
                  frameRate: { ideal: 30 },
                });
              } catch {}
            }

            if (
              publishedVideoTrackRef.current &&
              publishedVideoTrackRef.current !== videoTrack
            ) {
              await localParticipant
                .unpublishTrack(publishedVideoTrackRef.current, false)
                .catch(() => {});
              publishedVideoTrackRef.current = null;
            }

            const existingPub = localParticipant.getTrackPublication(Track.Source.Camera);
            if (!existingPub) {
              try {
                await localParticipant.publishTrack(videoTrack, {
                  name: 'camera',
                  source: Track.Source.Camera,
                  simulcast: true,
                  videoCodec: 'h264',
                  backupCodec: { codec: 'vp8', encoding: SIMULCAST_MID_LAYER.encoding },
                  degradationPreference: 'maintain-framerate',
                  videoSimulcastLayers: simulcastLayers,
                  videoEncoding: {
                    maxBitrate: hd1080p ? 2_200_000 : 1_600_000,
                    maxFramerate: 30,
                  },
                });
              } catch {
                await localParticipant.publishTrack(videoTrack, {
                  name: 'camera',
                  source: Track.Source.Camera,
                  simulcast: true,
                });
              }
              if (!isCancelled) {
                publishedVideoTrackRef.current = videoTrack;
              }
            }
          } else {
            localStream?.getVideoTracks().forEach((t) => {
              try { t.stop(); } catch {}
            });
            await localParticipant.setCameraEnabled(!isCamOff, {
              resolution: primaryPreset.resolution,
              frameRate: 30,
              facingMode,
            });
          }
        } catch {
          try {
            localStream?.getVideoTracks().forEach((t) => {
              try { t.stop(); } catch {}
            });
            await localParticipant.setCameraEnabled(!isCamOff);
          } catch {}
        }
      };

      void publishBroadcastVideo();

      return () => {
        isCancelled = true;
      };
    }, [role, connectionState, localParticipant, localStream, isCamOff, hd1080p, facingMode]);

    // Toggle video enabled cleanly without unpublishing
    useEffect(() => {
      if (role === 'host' && localStream) {
        localStream.getVideoTracks().forEach((t) => {
          t.enabled = !isCamOff;
        });
      }
    }, [role, localStream, isCamOff]);

    // Viewer Video Co-Host Publisher (ONLY when approved in video mode)
    useEffect(() => {
      if (role !== 'viewer' || connectionState !== ConnectionState.Connected || !localParticipant) {
        return;
      }

      const shouldPublishCam = isAcceptedSpeaker && cohostMode === 'video' && !isCamOff;
      if (shouldPublishCam) {
        localParticipant
          .setCameraEnabled(
            true,
            {
              resolution: VideoPresets.h720.resolution,
              frameRate: 30,
              facingMode: 'user',
            },
            {
              simulcast: true,
              videoCodec: 'h264',
              degradationPreference: 'maintain-framerate',
              videoSimulcastLayers: [VideoPresets.h360, VideoPresets.h720],
              videoEncoding: { maxBitrate: 1_800_000, maxFramerate: 30 },
            }
          )
          .catch(() => {});
      } else {
        const pub = localParticipant.getTrackPublication(Track.Source.Camera);
        if (pub) {
          localParticipant.setCameraEnabled(false).catch(() => {});
        }
      }
    }, [role, connectionState, localParticipant, isAcceptedSpeaker, cohostMode, isCamOff]);

    // Zero-Latency Studio Mic Publisher:
    // - Default voiceEffect === 'none' BYPASSES Web Audio AudioContext 100%!
    // - dtx: false + red: true eliminates breaking/choppy audio on 4G mobile networks!
    // - Optional Voice FX uses lightweight native BiquadFilterNode / DelayNode (NEVER ScriptProcessorNode!)
    useEffect(() => {
      if (connectionState !== ConnectionState.Connected || !localParticipant) return;

      let isCancelled = false;

      const teardownFxChain = () => {
        if (fxMicStreamRef.current) {
          fxMicStreamRef.current.getTracks().forEach((t) => {
            try { t.stop(); } catch {}
          });
          fxMicStreamRef.current = null;
        }
        if (fxAudioContextRef.current) {
          fxAudioContextRef.current.close().catch(() => {});
          fxAudioContextRef.current = null;
        }
      };

      const shouldPublishAudio =
        (role === 'host' && !isMicMuted) ||
        (role === 'viewer' && isAcceptedSpeaker && !isMicMuted);

      if (!shouldPublishAudio) {
        if (publishedAudioTrackRef.current) {
          publishedAudioTrackRef.current.enabled = false;
        }
        localStream?.getAudioTracks().forEach((t) => {
          t.enabled = false;
        });
        localParticipant.setMicrophoneEnabled(false).catch(() => {});
        return;
      }

      const publishMicTrack = async () => {
        // Fast path: voiceEffect changed, cleanly tear down old track so we swap cleanly
        if (activeFxRef.current !== voiceEffect) {
          if (publishedAudioTrackRef.current) {
            await localParticipant
              .unpublishTrack(publishedAudioTrackRef.current, false)
              .catch(() => {});
            publishedAudioTrackRef.current = null;
          }
          teardownFxChain();
          activeFxRef.current = voiceEffect;
        }

        // Fast path: already publishing matching raw/FX track
        if (
          publishedAudioTrackRef.current &&
          publishedAudioTrackRef.current.readyState === 'live'
        ) {
          publishedAudioTrackRef.current.enabled = true;
          return;
        }

        // DEFAULT ZERO-LATENCY PATH: bypass Web Audio AudioContext completely!
        if (voiceEffect === 'none') {
          const existingRawAudio =
            role === 'host' ? localStream?.getAudioTracks()?.[0] : undefined;
          if (existingRawAudio && existingRawAudio.readyState === 'live') {
            existingRawAudio.enabled = true;
            try {
              const existingPub = localParticipant.getTrackPublication(Track.Source.Microphone);
              if (!existingPub) {
                await localParticipant.publishTrack(existingRawAudio, {
                  name: 'microphone',
                  source: Track.Source.Microphone,
                  dtx: false,
                  red: true,
                  audioPreset: HIGH_CLARITY_AUDIO_PRESET,
                });
              }
              if (!isCancelled) {
                publishedAudioTrackRef.current = existingRawAudio;
              }
              return;
            } catch {}
          }

          await localParticipant
            .setMicrophoneEnabled(
              true,
              {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
                sampleRate: 48000,
                channelCount: 1,
              },
              {
                dtx: false,
                red: true,
                audioPreset: HIGH_CLARITY_AUDIO_PRESET,
              }
            )
            .catch(() => {});
          return;
        }

        // OPTIONAL LIGHTWEIGHT VOICE FX (native BiquadFilterNode / DelayNode — NO ScriptProcessorNode!)
        try {
          const baseAudioTrack =
            role === 'host' && localStream?.getAudioTracks()?.[0]?.readyState === 'live'
              ? localStream.getAudioTracks()[0]
              : null;

          const inputStream = baseAudioTrack
            ? new MediaStream([baseAudioTrack])
            : await navigator.mediaDevices.getUserMedia({
                audio: {
                  echoCancellation: true,
                  noiseSuppression: true,
                  autoGainControl: true,
                  sampleRate: 48000,
                  channelCount: 1,
                },
                video: false,
              });

          if (!baseAudioTrack) {
            fxMicStreamRef.current = inputStream;
          }
          if (isCancelled) {
            teardownFxChain();
            return;
          }

          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
          if (!AudioCtx) throw new Error('Web Audio unavailable');

          const ctx = new AudioCtx({ sampleRate: 48000, latencyHint: 'interactive' });
          fxAudioContextRef.current = ctx;
          if (ctx.state === 'suspended') {
            await ctx.resume().catch(() => {});
          }

          const src = ctx.createMediaStreamSource(inputStream);
          const dest = ctx.createMediaStreamDestination();
          dest.channelCount = 1;

          if (voiceEffect === 'studio') {
            const hp = ctx.createBiquadFilter();
            hp.type = 'highpass';
            hp.frequency.setValueAtTime(90, ctx.currentTime);
            const presence = ctx.createBiquadFilter();
            presence.type = 'peaking';
            presence.frequency.setValueAtTime(3000, ctx.currentTime);
            presence.gain.setValueAtTime(2.5, ctx.currentTime);
            src.connect(hp);
            hp.connect(presence);
            presence.connect(dest);
          } else if (voiceEffect === 'warm') {
            const lowShelf = ctx.createBiquadFilter();
            lowShelf.type = 'lowshelf';
            lowShelf.frequency.setValueAtTime(220, ctx.currentTime);
            lowShelf.gain.setValueAtTime(4.0, ctx.currentTime);
            const lowPass = ctx.createBiquadFilter();
            lowPass.type = 'lowpass';
            lowPass.frequency.setValueAtTime(6500, ctx.currentTime);
            src.connect(lowShelf);
            lowShelf.connect(lowPass);
            lowPass.connect(dest);
          } else if (voiceEffect === 'echo') {
            const dryGain = ctx.createGain();
            dryGain.gain.setValueAtTime(0.95, ctx.currentTime);
            const delay = ctx.createDelay(0.5);
            delay.delayTime.setValueAtTime(0.18, ctx.currentTime);
            const feedback = ctx.createGain();
            feedback.gain.setValueAtTime(0.28, ctx.currentTime);
            const wetGain = ctx.createGain();
            wetGain.gain.setValueAtTime(0.26, ctx.currentTime);

            src.connect(dryGain);
            dryGain.connect(dest);
            src.connect(delay);
            delay.connect(feedback);
            feedback.connect(delay);
            delay.connect(wetGain);
            wetGain.connect(dest);
          }

          const fxTrack = dest.stream.getAudioTracks()[0];
          if (fxTrack && !isCancelled) {
            await localParticipant.publishTrack(fxTrack, {
              name: 'microphone',
              source: Track.Source.Microphone,
              dtx: false,
              red: true,
              audioPreset: HIGH_CLARITY_AUDIO_PRESET,
            });
            publishedAudioTrackRef.current = fxTrack;
            return;
          }
        } catch {
          teardownFxChain();
          await localParticipant
            .setMicrophoneEnabled(
              true,
              {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
                sampleRate: 48000,
                channelCount: 1,
              },
              { dtx: false, red: true, audioPreset: HIGH_CLARITY_AUDIO_PRESET }
            )
            .catch(() => {});
        }
      };

      void publishMicTrack();

      return () => {
        isCancelled = true;
      };
    }, [role, isAcceptedSpeaker, isMicMuted, voiceEffect, localStream, connectionState, localParticipant]);

    // Cleanup FX AudioContext cleanly on unmount
    useEffect(() => {
      return () => {
        if (fxMicStreamRef.current) {
          fxMicStreamRef.current.getTracks().forEach((t) => {
            try { t.stop(); } catch {}
          });
          fxMicStreamRef.current = null;
        }
        if (fxAudioContextRef.current) {
          fxAudioContextRef.current.close().catch(() => {});
          fxAudioContextRef.current = null;
        }
      };
    }, []);

    // Stable RoomEvent subscriptions
    useEffect(() => {
      if (!room) return;

      const handleData = (payload: Uint8Array) => {
        try {
          const data = JSON.parse(new TextDecoder().decode(payload));
          if (data.type === 'HOST_ENDED_LIVE') {
            callbacksRef.current.onHostEnded(
              data.duration,
              data.peakViewers,
              data.durationSeconds
            );
          } else {
            callbacksRef.current.onPacketReceived(data);
          }
        } catch {}
      };

      const handleParticipantDisconnected = (participant: any) => {
        const id = participant?.identity || '';
        if (
          role === 'viewer' &&
          ((hostId && (id === hostId || id === `host_${hostId}` || id.includes(hostId))) ||
            (hostUsername && id === hostUsername))
        ) {
          callbacksRef.current.onHostEnded();
        } else if (id) {
          callbacksRef.current.onPacketReceived({
            type: 'PARTICIPANT_LEFT',
            identity: id,
          });
        }
      };

      const handleConnectionQualityChanged = (quality: ConnectionQuality, participant: any) => {
        const isTarget =
          role === 'host'
            ? participant?.isLocal
            : participant?.isLocal || (hostId && participant?.identity?.includes(hostId));
        if (!isTarget) return;

        if (quality === ConnectionQuality.Poor || quality === ConnectionQuality.Lost) {
          callbacksRef.current.onNetworkQualityChange?.('Poor');
        } else if (quality === ConnectionQuality.Good) {
          callbacksRef.current.onNetworkQualityChange?.('Fair');
        } else if (quality === ConnectionQuality.Excellent) {
          callbacksRef.current.onNetworkQualityChange?.('Good');
        }
      };

      const handleReconnecting = () => {
        callbacksRef.current.onReconnectingChange?.(true);
      };

      const handleReconnected = () => {
        callbacksRef.current.onReconnectingChange?.(false);
        callbacksRef.current.onConnectionError?.(null);
        callbacksRef.current.onNetworkQualityChange?.('Good');
      };

      const handleDisconnected = (reason?: DisconnectReason) => {
        callbacksRef.current.onReconnectingChange?.(false);
        if (
          role === 'viewer' &&
          (reason === DisconnectReason.ROOM_DELETED ||
            reason === DisconnectReason.PARTICIPANT_REMOVED ||
            reason === DisconnectReason.ROOM_CLOSED ||
            reason === DisconnectReason.CLIENT_INITIATED)
        ) {
          callbacksRef.current.onHostEnded();
          return;
        }
        callbacksRef.current.onConnectionError?.(
          'Live stream connection dropped. Tap Reconnect to rejoin in HD.'
        );
      };

      const handleAudioPlaybackStatusChanged = () => {
        callbacksRef.current.onAudioBlockedChange?.(!room.canPlaybackAudio);
      };

      room.on(RoomEvent.DataReceived, handleData);
      room.on(RoomEvent.ParticipantDisconnected, handleParticipantDisconnected);
      room.on(RoomEvent.ConnectionQualityChanged, handleConnectionQualityChanged);
      room.on(RoomEvent.Reconnecting, handleReconnecting);
      room.on(RoomEvent.Reconnected, handleReconnected);
      room.on(RoomEvent.Disconnected, handleDisconnected);
      room.on(RoomEvent.AudioPlaybackStatusChanged, handleAudioPlaybackStatusChanged);

      return () => {
        room.off(RoomEvent.DataReceived, handleData);
        room.off(RoomEvent.ParticipantDisconnected, handleParticipantDisconnected);
        room.off(RoomEvent.ConnectionQualityChanged, handleConnectionQualityChanged);
        room.off(RoomEvent.Reconnecting, handleReconnecting);
        room.off(RoomEvent.Reconnected, handleReconnected);
        room.off(RoomEvent.Disconnected, handleDisconnected);
        room.off(RoomEvent.AudioPlaybackStatusChanged, handleAudioPlaybackStatusChanged);
      };
    }, [room, role, hostId, hostUsername, callbacksRef]);

    return null;
  }
);
IsolatedRoomBridge.displayName = 'IsolatedRoomBridge';

/**
 * Strictly Memoized LiveMediaCanvas:
 * Zero-lag hardware-accelerated 3-layer H.264 simulcast + 96kbps RED audio + boosted viewer audio + 50/50 split-screen co-host.
 */
export const LiveMediaCanvas = React.memo(function LiveMediaCanvas({
  token,
  serverUrl,
  role,
  beautyMode,
  hd1080p,
  facingMode = 'user',
  isMirrored = true,
  voiceEffect = 'none',
  visualFilter = 'none',
  localStream,
  isMicMuted,
  isCamOff,
  isAcceptedSpeaker,
  cohostMode = 'none',
  activeVideoCohostId,
  viewerAudioBoost = 'normal',
  viewerVideoQuality = 'hd',
  micMeterElRef,
  hostId,
  hostUsername,
  localUserId,
  callbacksRef,
  bridgeRef,
}: LiveMediaCanvasProps) {
  const roomOptions = useMemo<RoomOptions>(
    () => ({
      adaptiveStream: true,
      dynacast: true,
      reconnectPolicy: {
        nextRetryDelayInMs: (context: { retryCount: number }) =>
          Math.min(800 * Math.pow(1.4, context.retryCount), 6000),
      },
      publishDefaults: {
        simulcast: true,
        videoCodec: 'h264',
        backupCodec: { codec: 'vp8', encoding: SIMULCAST_MID_LAYER.encoding },
        degradationPreference: 'maintain-framerate',
        videoEncoding: {
          maxBitrate: hd1080p ? 2_200_000 : 1_600_000,
          maxFramerate: 30,
        },
        videoSimulcastLayers: [SIMULCAST_LOW_LAYER, SIMULCAST_MID_LAYER, SIMULCAST_HIGH_LAYER],
        audioPreset: HIGH_CLARITY_AUDIO_PRESET,
        dtx: false,
        red: true,
      },
      videoCaptureDefaults: {
        resolution: (hd1080p ? VideoPresets.h1080 : VideoPresets.h720).resolution,
        frameRate: 30,
        facingMode,
      },
      audioCaptureDefaults: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
        sampleRate: 48000,
      },
    }),
    [hd1080p, facingMode]
  );

  if (!token || !serverUrl) {
    if (role === 'viewer') {
      return (
        <div className="flex h-full w-full flex-col items-center justify-center bg-[#070709]">
          <div className="relative flex h-24 w-24 items-center justify-center rounded-full bg-pink-500/10 border border-pink-500/30">
            <Radio className="h-10 w-10 text-pink-500" />
          </div>
          <p className="mt-4 text-sm font-medium text-white/70 tracking-wide">
            Connecting HorPal Live HD...
          </p>
        </div>
      );
    }
    return null;
  }

  return (
    <LiveKitRoom
      video={false}
      audio={false}
      options={roomOptions}
      token={token}
      serverUrl={serverUrl}
      connect={true}
      onError={(err) => {
        callbacksRef.current.onConnectionError?.(
          err?.message || 'Unable to connect to HorPal Live HD. Please tap Reconnect.'
        );
      }}
      className={`h-full w-full ${
        role === 'host' ? 'pointer-events-none absolute inset-0 z-[5]' : 'relative z-0'
      }`}
    >
      <IsolatedRoomBridge
        ref={bridgeRef as any}
        role={role}
        localStream={localStream}
        hd1080p={hd1080p}
        facingMode={facingMode}
        voiceEffect={voiceEffect}
        isMicMuted={isMicMuted}
        isCamOff={isCamOff}
        isAcceptedSpeaker={isAcceptedSpeaker}
        cohostMode={cohostMode}
        micMeterElRef={micMeterElRef}
        hostId={hostId}
        hostUsername={hostUsername}
        callbacksRef={callbacksRef}
      />
      <IsolatedVideoStage
        role={role}
        beautyMode={beautyMode}
        visualFilter={visualFilter}
        isMirrored={isMirrored}
        hostId={hostId}
        hostUsername={hostUsername}
        localUserId={localUserId}
        cohostMode={cohostMode}
        viewerVideoQuality={viewerVideoQuality}
      />
      <IsolatedRemoteAudioLayer
        role={role}
        hostId={hostId}
        localUserId={localUserId}
        boostMode={viewerAudioBoost}
      />
      {activeVideoCohostId ? null : null}
    </LiveKitRoom>
  );
});

LiveMediaCanvas.displayName = 'LiveMediaCanvas';

export default LiveMediaCanvas;
