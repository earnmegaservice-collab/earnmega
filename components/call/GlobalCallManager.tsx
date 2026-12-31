"use client";

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useCall } from '../../context/CallContext';
import { useAuth } from '../../context/AuthContext';
import { IncomingCallOverlay } from './IncomingCallOverlay';
import { OneOnOneCallScreen } from './OneOnOneCallScreen';
import { GroupCallScreen } from './GroupCallScreen';
import { Track, RemoteVideoTrack, RemoteAudioTrack, RemoteParticipant } from 'livekit-client';

const RemoteAudioTrackAttachment: React.FC<{
  track: RemoteAudioTrack;
  isSpeakerOn: boolean;
}> = React.memo(({ track, isSpeakerOn }) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const el = audioRef.current;
    if (!el || !track) return;
    track.attach(el);
    el.muted = false;
    el.volume = isSpeakerOn ? 1.0 : 0.3;
    el.play().catch(() => {});
    return () => {
      try {
        track.detach(el);
      } catch {}
    };
  }, [track]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = isSpeakerOn ? 1.0 : 0.3;
    }
  }, [isSpeakerOn]);

  return <audio ref={audioRef} autoPlay playsInline className="hidden" />;
});
RemoteAudioTrackAttachment.displayName = 'RemoteAudioTrackAttachment';

const RemoteParticipantsAudioRenderer: React.FC<{
  remoteParticipants: RemoteParticipant[];
  isSpeakerOn: boolean;
  trackVersion: number;
}> = ({ remoteParticipants, isSpeakerOn }) => {
  const audioTracks: { key: string; track: RemoteAudioTrack }[] = [];

  remoteParticipants.forEach((participant) => {
    participant.audioTrackPublications.forEach((pub) => {
      if (pub.track && !pub.isMuted) {
        audioTracks.push({
          key: `${participant.identity}_${pub.trackSid || pub.track.sid || 'audio'}`,
          track: pub.track as RemoteAudioTrack,
        });
      }
    });
  });

  return (
    <>
      {audioTracks.map((item) => (
        <RemoteAudioTrackAttachment
          key={item.key}
          track={item.track}
          isSpeakerOn={isSpeakerOn}
        />
      ))}
    </>
  );
};

/**
 * Global Root-Level Call Portal:
 * Always mounts directly onto `document.body` inside `fixed inset-0 z-[9999]` (with top-most portal
 * z-index above LiveArena and all modals/drawers) so navigation, modals, or tab switches can NEVER
 * unmount or cover the active Call Screen while call audio or ringtone plays.
 */
export const GlobalCallManager: React.FC = () => {
  const ctx = useCall();
  const { user } = useAuth();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted || typeof document === 'undefined') return null;
  if (!ctx || ctx.callState === 'idle' || ctx.callState === 'ended' || !ctx.activeCall) return null;

  const { activeCall, callState } = ctx;

  let content: React.ReactNode = null;

  // 1. INCOMING CALL RINGING STATE
  if (callState === 'ringing') {
    content = (
      <IncomingCallOverlay
        callerName={
          activeCall.isGroup
            ? `${activeCall.callerName} in ${activeCall.groupName || 'Group'}`
            : activeCall.callerName
        }
        callerAvatar={activeCall.callerAvatar}
        callType={activeCall.callType === 'video' ? 'video' : 'voice'}
        isGroup={activeCall.isGroup}
        groupName={activeCall.groupName}
        ringtoneBlocked={ctx.ringtoneBlocked || ctx.audioPlaybackBlocked}
        onUnlockAudio={ctx.unlockAudio}
        onAccept={() => ctx.acceptCall()}
        onDecline={ctx.declineCall}
      />
    );
  } else {
    // 2. ACTIVE / OUTGOING CALL STATES ('calling' | 'accepted' | 'connected')
    const mappedState: 'calling' | 'ringing' | 'connected' =
      callState === 'connected' || callState === 'accepted' ? 'connected' : 'calling';

    const localDisplayName =
      user?.user_metadata?.username ||
      user?.user_metadata?.full_name ||
      user?.email?.split('@')[0] ||
      'You';
    const localAvatar = user?.user_metadata?.avatar_url || '';

    if (activeCall.isGroup) {
      content = (
        <>
          <RemoteParticipantsAudioRenderer
            remoteParticipants={ctx.remoteParticipants}
            isSpeakerOn={ctx.isSpeakerOn}
            trackVersion={ctx.participantTrackVersion}
          />
          <GroupCallScreen
            groupName={activeCall.groupName || activeCall.receiverName || 'Group Call'}
            callState={mappedState}
            callDuration={ctx.callDuration}
            isMuted={ctx.isMuted}
            isCameraOff={ctx.isVideoOff}
            isSpeakerOn={ctx.isSpeakerOn}
            facingMode={ctx.facingMode}
            localUser={{
              id: user?.id || 'local',
              name: localDisplayName,
              avatar: localAvatar,
            }}
            localVideoTrack={ctx.localVideoTrack}
            remoteParticipants={ctx.remoteParticipants}
            activeSpeakerIds={ctx.activeSpeakerIds}
            participantTrackVersion={ctx.participantTrackVersion}
            audioPlaybackBlocked={ctx.audioPlaybackBlocked}
            onToggleMic={ctx.toggleMute}
            onToggleCamera={ctx.toggleVideo}
            onFlipCamera={ctx.flipCamera}
            onToggleSpeaker={ctx.toggleSpeaker}
            onUnlockAudio={ctx.unlockAudio}
            onEndCall={ctx.endCall}
          />
        </>
      );
    } else {
      let remotePeer: RemoteParticipant | null = ctx.remoteParticipants[0] || null;
      let remoteVideoTrack: RemoteVideoTrack | null = null;

      for (const participant of ctx.remoteParticipants) {
        remotePeer = participant;
        const camPub = participant.getTrackPublication(Track.Source.Camera);
        if (camPub && !camPub.isMuted && camPub.track) {
          remoteVideoTrack = camPub.track as RemoteVideoTrack;
          break;
        }
        for (const pub of participant.videoTrackPublications.values()) {
          if (pub.track && !pub.isMuted) {
            remoteVideoTrack = pub.track as RemoteVideoTrack;
            break;
          }
        }
        if (remoteVideoTrack) break;
      }

      const isRemoteSpeaking = remotePeer
        ? ctx.activeSpeakerIds.includes(remotePeer.identity)
        : false;

      const peerName =
        activeCall.callerId === user?.id
          ? activeCall.receiverName || 'User'
          : activeCall.callerName || 'User';
      const peerAvatar =
        activeCall.callerId === user?.id
          ? activeCall.receiverAvatar || ''
          : activeCall.callerAvatar || '';

      content = (
        <>
          <RemoteParticipantsAudioRenderer
            remoteParticipants={ctx.remoteParticipants}
            isSpeakerOn={ctx.isSpeakerOn}
            trackVersion={ctx.participantTrackVersion}
          />
          <OneOnOneCallScreen
            peerName={peerName}
            peerAvatar={peerAvatar}
            callType={activeCall.callType === 'video' ? 'video' : 'voice'}
            callState={mappedState}
            callDuration={ctx.callDuration}
            isMuted={ctx.isMuted}
            isSpeakerOn={ctx.isSpeakerOn}
            isCameraOff={ctx.isVideoOff}
            facingMode={ctx.facingMode}
            isRemoteSpeaking={isRemoteSpeaking}
            localVideoTrack={ctx.localVideoTrack}
            remoteVideoTrack={remoteVideoTrack}
            participantTrackVersion={ctx.participantTrackVersion}
            audioPlaybackBlocked={ctx.audioPlaybackBlocked}
            onToggleMic={ctx.toggleMute}
            onToggleSpeaker={ctx.toggleSpeaker}
            onToggleCamera={ctx.toggleVideo}
            onFlipCamera={ctx.flipCamera}
            onUnlockAudio={ctx.unlockAudio}
            onEndCall={ctx.endCall}
          />
        </>
      );
    }
  }

  return createPortal(
    <div
      id="horpal-global-call-portal"
      className="fixed inset-0 z-[9999] pointer-events-auto"
      style={{ zIndex: 2147483646 }}
    >
      {content}
    </div>,
    document.body
  );
};
