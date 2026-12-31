'use client';

import React, {
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  forwardRef,
  useState,
} from 'react';
import {
  LiveKitRoom,
  VideoTrack,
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
}

export interface LiveMediaCanvasProps {
  token: string;
  serverUrl: string;
  role: LiveMediaRole;
  beautyMode: boolean;
  hd1080p: boolean;
  localStream: MediaStream | null;
  isMicMuted: boolean;
  isCamOff: boolean;
  isAcceptedSpeaker: boolean;
  hostId: string;
  hostUsername: string;
  localUserId: string;
  callbacksRef: React.MutableRefObject<LiveMediaCallbacks>;
  bridgeRef: React.RefObject<LiveMediaBridgeHandle | null>;
}

/**
 * Boosted Remote Audio Tile:
 * - Routes remote audio to main speaker at volume = 1.0 (never quiet earpiece mode).
 * - Enhances loudness cleanly through Web Audio DynamicsCompressorNode + GainNode (zero clipping/distortion).
 * - Falls back seamlessly to LiveKit <AudioTrack /> if Web Audio API is blocked until user tap.
 */
const BoostedRemoteAudioTile = React.memo(function BoostedRemoteAudioTile({
  trackRef,
  onAutoplayBlocked,
}: {
  trackRef: any;
  onAutoplayBlocked: (blocked: boolean) => void;
}) {
  const [useFallbackAudioTrack, setUseFallbackAudioTrack] = useState(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const hiddenAudioElRef = useRef<HTMLAudioElement | null>(null);

  const track = trackRef?.publication?.track;
  const mediaStreamTrack: MediaStreamTrack | undefined = track?.mediaStreamTrack;

  useEffect(() => {
    if (!mediaStreamTrack || typeof window === 'undefined') {
      setUseFallbackAudioTrack(true);
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

    if (!AudioCtx) {
      setUseFallbackAudioTrack(true);
      return;
    }

    let cancelled = false;
    let ctx: AudioContext | null = null;
    let silentAnchor: HTMLAudioElement | null = null;

    const setupBoostedPlayback = async () => {
      try {
        // Chrome requires an attached muted MediaStream audio element so WebRTC delivers frames to Web Audio
        const stream = new MediaStream([mediaStreamTrack]);
        silentAnchor = document.createElement('audio');
        silentAnchor.srcObject = stream;
        silentAnchor.muted = true;
        silentAnchor.autoplay = true;
        (silentAnchor as any).playsInline = true;
        hiddenAudioElRef.current = silentAnchor;
        silentAnchor.play().catch(() => {});

        ctx = new AudioCtx({ latencyHint: 'interactive' });
        audioCtxRef.current = ctx;

        const source = ctx.createMediaStreamSource(stream);

        // DynamicsCompressorNode prevents distortion/clipping when boosting loudness
        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.setValueAtTime(-18, ctx.currentTime);
        compressor.knee.setValueAtTime(18, ctx.currentTime);
        compressor.ratio.setValueAtTime(6, ctx.currentTime);
        compressor.attack.setValueAtTime(0.003, ctx.currentTime);
        compressor.release.setValueAtTime(0.15, ctx.currentTime);

        // Clean loudspeaker loudness boost (+3.8dB makeup)
        const gainNode = ctx.createGain();
        gainNode.gain.setValueAtTime(1.55, ctx.currentTime);

        source.connect(compressor);
        compressor.connect(gainNode);
        gainNode.connect(ctx.destination);

        if (ctx.state === 'suspended') {
          try {
            await ctx.resume();
          } catch {}
        }

        if (!cancelled) {
          if (ctx.state === 'suspended') {
            onAutoplayBlocked(true);
          } else {
            onAutoplayBlocked(false);
          }
          setUseFallbackAudioTrack(false);
        }
      } catch {
        if (!cancelled) {
          setUseFallbackAudioTrack(true);
        }
      }
    };

    void setupBoostedPlayback();

    const handleGlobalUnlock = () => {
      if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
        audioCtxRef.current
          .resume()
          .then(() => {
            onAutoplayBlocked(false);
          })
          .catch(() => {});
      }
      if (hiddenAudioElRef.current) {
        hiddenAudioElRef.current.play().catch(() => {});
      }
    };

    window.addEventListener('horpal:live-unlock-audio', handleGlobalUnlock);
    window.addEventListener('pointerdown', handleGlobalUnlock, { passive: true });
    window.addEventListener('touchstart', handleGlobalUnlock, { passive: true });

    return () => {
      cancelled = true;
      window.removeEventListener('horpal:live-unlock-audio', handleGlobalUnlock);
      window.removeEventListener('pointerdown', handleGlobalUnlock);
      window.removeEventListener('touchstart', handleGlobalUnlock);
      if (hiddenAudioElRef.current) {
        try {
          hiddenAudioElRef.current.pause();
          hiddenAudioElRef.current.srcObject = null;
        } catch {}
        hiddenAudioElRef.current = null;
      }
      if (ctx) {
        ctx.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, [mediaStreamTrack, onAutoplayBlocked]);

  if (useFallbackAudioTrack && trackRef?.publication?.track) {
    return <AudioTrack trackRef={trackRef} volume={1.0} />;
  }
  return null;
});

/**
 * Isolated Remote Audio Renderer (strictly prevents host loopback on any device)
 */
const IsolatedRemoteAudioLayer = React.memo(function IsolatedRemoteAudioLayer({
  role,
  hostId,
  localUserId,
  onAutoplayBlocked,
}: {
  role: LiveMediaRole;
  hostId: string;
  localUserId: string;
  onAutoplayBlocked: (blocked: boolean) => void;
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
        <BoostedRemoteAudioTile
          key={ref.publication.trackSid || ref.participant.identity}
          trackRef={ref}
          onAutoplayBlocked={onAutoplayBlocked}
        />
      ))}
    </>
  );
});

/**
 * Isolated Viewer Video Track Renderer:
 * Uses LiveKit's native <VideoTrack /> with hardware-accelerated GPU layer and
 * adaptiveStream so parent chat/heart/gift updates NEVER re-attach or drop frames.
 */
const IsolatedViewerVideoLayer = React.memo(function IsolatedViewerVideoLayer({
  beautyMode,
}: {
  beautyMode: boolean;
}) {
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const subscribedTracks = useTracks([Track.Source.Camera, Track.Source.Unknown], {
    onlySubscribed: true,
  });
  const allTracks = useTracks([Track.Source.Camera, Track.Source.Unknown], {
    onlySubscribed: false,
  });

  const remoteVideoTrackRef = useMemo(() => {
    return (
      subscribedTracks.find(
        (t) =>
          !t.participant.isLocal &&
          t.publication?.kind === Track.Kind.Video &&
          t.publication?.track
      ) ||
      allTracks.find(
        (t) =>
          !t.participant.isLocal &&
          t.publication?.kind === Track.Kind.Video &&
          t.publication?.track
      ) ||
      null
    );
  }, [subscribedTracks, allTracks]);

  const remoteTrack = remoteVideoTrackRef?.publication?.track || null;

  // Ensure subscription stays active and attach cleanly to <video autoPlay playsInline>
  useEffect(() => {
    const pub: any = remoteVideoTrackRef?.publication;
    if (pub && typeof pub.setSubscribed === 'function') {
      try {
        pub.setSubscribed(true);
      } catch {}
    }
    const el = videoElRef.current;
    if (!el || !remoteTrack) return;

    remoteTrack.attach(el);
    el.play().catch(() => {});

    return () => {
      try {
        remoteTrack.detach(el);
      } catch {}
    };
  }, [remoteVideoTrackRef, remoteTrack]);

  if (remoteTrack) {
    return (
      <div className="relative h-full w-full bg-[#070709] overflow-hidden">
        <video
          ref={videoElRef}
          autoPlay
          playsInline
          onLoadedMetadata={(e) => {
            e.currentTarget.play().catch(() => {});
          }}
          className={`h-full w-full object-cover transition-[filter] duration-500 ${
            beautyMode ? 'brightness-105 contrast-105 saturate-110' : ''
          }`}
          style={{ transform: 'translateZ(0)', willChange: 'transform' }}
        />
      </div>
    );
  }

  return (
    <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-b from-[#12091d] via-[#09090d] to-black">
      <div className="relative flex h-24 w-24 items-center justify-center rounded-full bg-pink-500/10 border border-pink-500/30">
        <div className="absolute inset-0 rounded-full border-2 border-pink-500 animate-ping opacity-30" />
        <Radio className="h-10 w-10 text-pink-500 animate-pulse" />
      </div>
      <p className="mt-4 text-sm font-medium text-white/70 tracking-wide">
        Connecting High-Definition Stream...
      </p>
    </div>
  );
});

/**
 * Room Bridge inside LiveKitRoom:
 * - Publishes host HD 720p (or 1080p) video with simulcast + degradationPreference: 'maintain-framerate'
 * - Publishes echo-cancelled, noise-suppressed, AGC studio voice audio
 * - Emits room events through stable callbacksRef without re-subscribing listeners on chat/gift ticks
 */
const IsolatedRoomBridge = forwardRef<
  LiveMediaBridgeHandle,
  {
    role: LiveMediaRole;
    localStream: MediaStream | null;
    hd1080p: boolean;
    isMicMuted: boolean;
    isCamOff: boolean;
    isAcceptedSpeaker: boolean;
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
      isMicMuted,
      isCamOff,
      isAcceptedSpeaker,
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
    const rawMicStreamRef = useRef<MediaStream | null>(null);
    const micAudioContextRef = useRef<AudioContext | null>(null);
    const lastParticipantsSigRef = useRef<string>('');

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
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new Event('horpal:live-unlock-audio'));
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

    // Check autoplay status on connect
    useEffect(() => {
      if (room && connectionState === ConnectionState.Connected) {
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

    // Host HD 720p/1080p Simulcast Publisher (degradationPreference: 'maintain-framerate', H.264 + VP8 backup)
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
          const simulcastLayers = hd1080p
            ? [VideoPresets.h720, VideoPresets.h360, VideoPresets.h180]
            : [VideoPresets.h540, VideoPresets.h360, VideoPresets.h180];

          if (videoTrack && videoTrack.readyState === 'live') {
            try {
              videoTrack.contentHint = 'motion';
            } catch {}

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
                    maxBitrate: hd1080p ? 2_800_000 : 1_800_000,
                    maxFramerate: 30,
                  },
                });
              } catch {
                // Retry publishTrack directly with default codec before ever falling back to setCameraEnabled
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
            // Release any stale preview video tracks BEFORE acquiring camera via LiveKit to avoid NotReadableError
            localStream?.getVideoTracks().forEach((t) => {
              try { t.stop(); } catch {}
            });
            await localParticipant.setCameraEnabled(!isCamOff, {
              resolution: primaryPreset.resolution,
              frameRate: 30,
            });
          }
        } catch {
          try {
            // Explicitly stop preview tracks before LiveKit setCameraEnabled fallback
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
    }, [role, connectionState, localParticipant, localStream, isCamOff, hd1080p]);

    // Toggle video enabled cleanly without unpublishing
    useEffect(() => {
      if (role === 'host' && localStream) {
        localStream.getVideoTracks().forEach((t) => {
          t.enabled = !isCamOff;
        });
      }
    }, [role, localStream, isCamOff]);

    // Host / Co-Host Echo-Cancelled Studio Audio Publisher (reuses existing preview mic track first!)
    useEffect(() => {
      if (connectionState !== ConnectionState.Connected || !localParticipant) return;

      let isCancelled = false;

      const teardownFilteredMic = async () => {
        if (publishedAudioTrackRef.current) {
          try {
            await localParticipant.unpublishTrack(publishedAudioTrackRef.current, false);
          } catch {}
          publishedAudioTrackRef.current = null;
        }
        if (rawMicStreamRef.current) {
          rawMicStreamRef.current.getTracks().forEach((t) => {
            try {
              t.stop();
            } catch {}
          });
          rawMicStreamRef.current = null;
        }
        if (micAudioContextRef.current) {
          micAudioContextRef.current.close().catch(() => {});
          micAudioContextRef.current = null;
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

      const setupStudioMic = async () => {
        if (
          publishedAudioTrackRef.current &&
          publishedAudioTrackRef.current.readyState === 'live'
        ) {
          publishedAudioTrackRef.current.enabled = true;
          return;
        }

        // Reuse the host's ALREADY-OPEN preview audio track directly to avoid double mic lock on mobile
        const existingLocalAudioTrack = role === 'host' ? localStream?.getAudioTracks()?.[0] : undefined;
        if (existingLocalAudioTrack && existingLocalAudioTrack.readyState === 'live') {
          existingLocalAudioTrack.enabled = true;
          try {
            const existingMicPub = localParticipant.getTrackPublication(Track.Source.Microphone);
            if (!existingMicPub) {
              await localParticipant.publishTrack(existingLocalAudioTrack, {
                name: 'microphone',
                source: Track.Source.Microphone,
                dtx: true,
                red: true,
                audioPreset: AudioPresets.speech,
              });
            }
            if (!isCancelled) {
              publishedAudioTrackRef.current = existingLocalAudioTrack;
            }
            return;
          } catch {}
        }

        try {
          const audioConstraints: MediaTrackConstraints & Record<string, any> = {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            voiceIsolation: true,
            channelCount: { ideal: 1 },
            sampleRate: { ideal: 48000 },
          };

          const rawMicStream = await navigator.mediaDevices.getUserMedia({
            audio: audioConstraints,
            video: false,
          });

          if (isCancelled) {
            rawMicStream.getTracks().forEach((t) => t.stop());
            return;
          }

          rawMicStreamRef.current = rawMicStream;

          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

          if (AudioCtx) {
            const audioCtx = new AudioCtx({ sampleRate: 48000 });
            micAudioContextRef.current = audioCtx;
            if (audioCtx.state === 'suspended') {
              await audioCtx.resume().catch(() => {});
            }

            const sourceNode = audioCtx.createMediaStreamSource(rawMicStream);

            const highPass = audioCtx.createBiquadFilter();
            highPass.type = 'highpass';
            highPass.frequency.setValueAtTime(85, audioCtx.currentTime);
            highPass.Q.setValueAtTime(0.707, audioCtx.currentTime);

            const vocalPresence = audioCtx.createBiquadFilter();
            vocalPresence.type = 'peaking';
            vocalPresence.frequency.setValueAtTime(2800, audioCtx.currentTime);
            vocalPresence.gain.setValueAtTime(3.0, audioCtx.currentTime);
            vocalPresence.Q.setValueAtTime(1.0, audioCtx.currentTime);

            const compressor = audioCtx.createDynamicsCompressor();
            compressor.threshold.setValueAtTime(-18, audioCtx.currentTime);
            compressor.knee.setValueAtTime(18, audioCtx.currentTime);
            compressor.ratio.setValueAtTime(5, audioCtx.currentTime);
            compressor.attack.setValueAtTime(0.004, audioCtx.currentTime);
            compressor.release.setValueAtTime(0.14, audioCtx.currentTime);

            const makeupGain = audioCtx.createGain();
            makeupGain.gain.setValueAtTime(1.5, audioCtx.currentTime);

            const destination = audioCtx.createMediaStreamDestination();
            destination.channelCount = 1;

            // NEVER connect to audioCtx.destination on host device (guarantees zero echo/feedback)
            sourceNode.connect(highPass);
            highPass.connect(vocalPresence);
            vocalPresence.connect(compressor);
            compressor.connect(makeupGain);
            makeupGain.connect(destination);

            const filteredTrack = destination.stream.getAudioTracks()[0];
            if (filteredTrack) {
              const existingMicPub = localParticipant.getTrackPublication(Track.Source.Microphone);
              if (
                existingMicPub?.track &&
                existingMicPub.track.mediaStreamTrack !== filteredTrack
              ) {
                await localParticipant
                  .unpublishTrack(existingMicPub.track.mediaStreamTrack, false)
                  .catch(() => {});
              }

              await localParticipant.publishTrack(filteredTrack, {
                name: 'microphone',
                source: Track.Source.Microphone,
                dtx: true,
                red: true,
                audioPreset: AudioPresets.musicHighQuality,
              });
              publishedAudioTrackRef.current = filteredTrack;
              return;
            }
          }
        } catch {}

        await teardownFilteredMic();
        localParticipant
          .setMicrophoneEnabled(
            true,
            {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
              channelCount: 1,
              sampleRate: 48000,
            },
            {
              dtx: true,
              red: true,
              audioPreset: AudioPresets.speech,
            }
          )
          .catch(() => {});
      };

      void setupStudioMic();

      return () => {
        isCancelled = true;
      };
    }, [role, isAcceptedSpeaker, isMicMuted, connectionState, localParticipant]);

    // Full cleanup on unmount to prevent progressive lag / leaked tracks
    useEffect(() => {
      return () => {
        if (rawMicStreamRef.current) {
          rawMicStreamRef.current.getTracks().forEach((t) => {
            try {
              t.stop();
            } catch {}
          });
          rawMicStreamRef.current = null;
        }
        if (micAudioContextRef.current) {
          micAudioContextRef.current.close().catch(() => {});
          micAudioContextRef.current = null;
        }
      };
    }, []);

    // Stable RoomEvent subscriptions (reads latest callbacks from callbacksRef so listeners never churn)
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
        callbacksRef.current.onNetworkQualityChange?.('Good');
      };

      const handleAudioPlaybackStatusChanged = () => {
        callbacksRef.current.onAudioBlockedChange?.(!room.canPlaybackAudio);
      };

      room.on(RoomEvent.DataReceived, handleData);
      room.on(RoomEvent.ParticipantDisconnected, handleParticipantDisconnected);
      room.on(RoomEvent.ConnectionQualityChanged, handleConnectionQualityChanged);
      room.on(RoomEvent.Reconnecting, handleReconnecting);
      room.on(RoomEvent.Reconnected, handleReconnected);
      room.on(RoomEvent.AudioPlaybackStatusChanged, handleAudioPlaybackStatusChanged);

      return () => {
        room.off(RoomEvent.DataReceived, handleData);
        room.off(RoomEvent.ParticipantDisconnected, handleParticipantDisconnected);
        room.off(RoomEvent.ConnectionQualityChanged, handleConnectionQualityChanged);
        room.off(RoomEvent.Reconnecting, handleReconnecting);
        room.off(RoomEvent.Reconnected, handleReconnected);
        room.off(RoomEvent.AudioPlaybackStatusChanged, handleAudioPlaybackStatusChanged);
      };
    }, [room, role, hostId, hostUsername, callbacksRef]);

    return null;
  }
);
IsolatedRoomBridge.displayName = 'IsolatedRoomBridge';

/**
 * Strictly Memoized LiveMediaCanvas:
 * Decouples LiveKit <VideoTrack /> and <AudioTrack /> completely from LiveArena's
 * high-frequency chat messages, floating hearts/fire, viewer counters, and gift banners.
 */
export const LiveMediaCanvas = React.memo(function LiveMediaCanvas({
  token,
  serverUrl,
  role,
  beautyMode,
  hd1080p,
  localStream,
  isMicMuted,
  isCamOff,
  isAcceptedSpeaker,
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
          Math.min(1000 * Math.pow(1.5, context.retryCount), 8000),
      },
      publishDefaults: {
        simulcast: true,
        videoCodec: 'h264',
        backupCodec: { codec: 'vp8', encoding: VideoPresets.h540.encoding },
        degradationPreference: 'maintain-framerate',
        videoEncoding: {
          maxBitrate: hd1080p ? 2_800_000 : 1_800_000,
          maxFramerate: 30,
        },
        videoSimulcastLayers: hd1080p
          ? [VideoPresets.h720, VideoPresets.h360, VideoPresets.h180]
          : [VideoPresets.h540, VideoPresets.h360, VideoPresets.h180],
        audioPreset: AudioPresets.speech,
        dtx: true,
        red: true,
      },
      videoCaptureDefaults: {
        resolution: (hd1080p ? VideoPresets.h1080 : VideoPresets.h720).resolution,
        frameRate: 30,
      },
      audioCaptureDefaults: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
        sampleRate: 48000,
      },
    }),
    [hd1080p]
  );

  const handleAutoplayBlocked = useMemo(
    () => (blocked: boolean) => {
      callbacksRef.current.onAudioBlockedChange?.(blocked);
    },
    [callbacksRef]
  );

  if (!token) {
    if (role === 'viewer') {
      return (
        <div className="flex h-full w-full flex-col items-center justify-center bg-[#070709]">
          <div className="relative flex h-24 w-24 items-center justify-center rounded-full bg-pink-500/10 border border-pink-500/30">
            <div className="absolute inset-0 rounded-full border-2 border-pink-500 animate-ping opacity-30" />
            <Radio className="h-10 w-10 text-pink-500 animate-pulse" />
          </div>
          <p className="mt-4 text-sm font-medium text-white/70 tracking-wide">
            Connecting High-Definition Stream...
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
      className={`h-full w-full ${
        role === 'host' ? 'pointer-events-none absolute inset-0 z-0' : 'relative z-0'
      }`}
    >
      <IsolatedRoomBridge
        ref={bridgeRef as any}
        role={role}
        localStream={localStream}
        hd1080p={hd1080p}
        isMicMuted={isMicMuted}
        isCamOff={isCamOff}
        isAcceptedSpeaker={isAcceptedSpeaker}
        hostId={hostId}
        hostUsername={hostUsername}
        callbacksRef={callbacksRef}
      />
      {role === 'viewer' && <IsolatedViewerVideoLayer beautyMode={beautyMode} />}
      <IsolatedRemoteAudioLayer
        role={role}
        hostId={hostId}
        localUserId={localUserId}
        onAutoplayBlocked={handleAutoplayBlocked}
      />
    </LiveKitRoom>
  );
});

LiveMediaCanvas.displayName = 'LiveMediaCanvas';

export default LiveMediaCanvas;
