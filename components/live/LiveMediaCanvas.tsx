'use client';

import React, {
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  forwardRef,
} from 'react';
import {
  LiveKitRoom,
  AudioTrack,
  useRoomContext,
  useLocalParticipant,
  useConnectionState,
  useParticipants,
  useTracks,
} from '@livekit/components-react';
import {
  AudioPresets,
  ConnectionQuality,
  ConnectionState,
  RoomEvent,
  RoomOptions,
  Track,
  VideoPresets,
} from 'livekit-client';
import { Radio } from 'lucide-react';

export type LiveMediaRole = 'host' | 'viewer';
export type LiveNetworkQuality = 'Good' | 'Fair' | 'Poor';
export type LiveVoiceEffect = 'none' | 'studio' | 'warm' | 'echo';
export type LiveVisualFilter = 'none' | 'warm' | 'glow' | 'crisp';
export type LiveCohostMode = 'none' | 'audio' | 'video';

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
  hostId: string;
  hostUsername: string;
  localUserId: string;
  callbacksRef: React.MutableRefObject<LiveMediaCallbacks>;
  bridgeRef: React.RefObject<LiveMediaBridgeHandle | null>;
}

/**
 * Isolated Remote Audio Layer:
 * Uses native hardware-decoded WebRTC <AudioTrack /> playback with ZERO per-track Web Audio
 * AudioContext/compressor overhead — eliminates audio crackling, distortion, and CPU spikes on 4G mobile.
 */
const IsolatedRemoteAudioLayer = React.memo(function IsolatedRemoteAudioLayer({
  role,
  hostId,
  localUserId,
}: {
  role: LiveMediaRole;
  hostId: string;
  localUserId: string;
}) {
  const audioTrackRefs = useTracks([Track.Source.Microphone, Track.Source.Unknown], {
    onlySubscribed: true,
  });

  const remoteAudioTracks = useMemo(() => {
    return audioTrackRefs.filter((ref) => {
      if (!ref.participant || ref.participant.isLocal) return false;
      const pub = ref.publication;
      if (!pub || pub.kind !== Track.Kind.Audio || !pub.track) return false;

      const identity = String(ref.participant.identity || '');
      if (
        role === 'host' &&
        hostId &&
        (identity === hostId || identity === `host_${hostId}` || identity.includes(hostId))
      ) {
        return false;
      }
      if (localUserId && identity.includes(localUserId)) {
        return false;
      }
      return true;
    });
  }, [audioTrackRefs, role, hostId, localUserId]);

  return (
    <>
      {remoteAudioTracks.map((ref) => (
        <AudioTrack
          key={ref.publication.trackSid || ref.participant.identity}
          trackRef={ref}
          volume={1.0}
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
}: {
  role: LiveMediaRole;
  beautyMode: boolean;
  visualFilter: LiveVisualFilter;
  isMirrored: boolean;
  hostId: string;
  hostUsername: string;
  localUserId: string;
  cohostMode: LiveCohostMode;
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

  // Ensure every remote video publication stays subscribed
  useEffect(() => {
    for (const ref of remoteVideoRefs) {
      const pub: any = ref?.publication;
      if (pub && typeof pub.setSubscribed === 'function') {
        try {
          pub.setSubscribed(true);
        } catch {}
      }
    }
  }, [remoteVideoRefs]);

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
          const simulcastLayers = [VideoPresets.h360, VideoPresets.h720];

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
                  backupCodec: { codec: 'vp8', encoding: VideoPresets.h540.encoding },
                  degradationPreference: 'maintain-framerate',
                  videoSimulcastLayers: simulcastLayers,
                  videoEncoding: {
                    maxBitrate: hd1080p ? 3_500_000 : 2_500_000,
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
                  audioPreset: AudioPresets.speech,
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
                audioPreset: AudioPresets.speech,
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
              audioPreset: AudioPresets.speech,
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
              { dtx: false, red: true, audioPreset: AudioPresets.speech }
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

      const handleDisconnected = () => {
        callbacksRef.current.onReconnectingChange?.(false);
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
 * Zero-lag hardware-accelerated H.264 simulcast + RED audio + zero-blur overlays + 50/50 split-screen co-host.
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
        backupCodec: { codec: 'vp8', encoding: VideoPresets.h540.encoding },
        degradationPreference: 'maintain-framerate',
        videoEncoding: {
          maxBitrate: hd1080p ? 3_500_000 : 2_500_000,
          maxFramerate: 30,
        },
        videoSimulcastLayers: [VideoPresets.h360, VideoPresets.h720],
        audioPreset: AudioPresets.speech,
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
      />
      <IsolatedRemoteAudioLayer
        role={role}
        hostId={hostId}
        localUserId={localUserId}
      />
      {activeVideoCohostId ? null : null}
    </LiveKitRoom>
  );
});

LiveMediaCanvas.displayName = 'LiveMediaCanvas';

export default LiveMediaCanvas;
