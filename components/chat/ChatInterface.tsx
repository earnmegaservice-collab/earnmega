'use client';

import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import dynamic from 'next/dynamic';
import { useWallet } from "../../context/WalletContext";
import { usePaywallGate } from "../../hooks/usePaywallGate";
import GiftOverlay from "./GiftOverlay";
import { useCall } from "../../context/CallContext";
import LiveArena from "../live/LiveArena";
import { useAuth } from "../../context/AuthContext";
import { UserProfileDetails } from "../../components/profile/UserProfileModal";
import { supabase } from "../../utils/supabase";
import { authFetch } from "../../utils/authFetch";
import { v4 as uuidv4 } from "uuid";
import { motion, AnimatePresence } from 'framer-motion';
import { MediaPreview } from './MediaPreview';
import VerifiedBadge from '../ui/VerifiedBadge';
import { Camera, Mic, Gift, Send, Check, CheckCheck, Clock, Menu, Play, Pause, X, Store, Lock, EyeOff, Video, Phone, PhoneMissed, Users, MoreVertical, Search, Share, ShieldAlert, Trash2, Ban, Bookmark, Settings, ChevronRight, BellOff, Download, UserPlus, ArrowLeft, UserMinus, ShieldCheck, AtSign, BarChart2, CalendarPlus, Plus, ImageIcon, FileText, Globe, Sparkles, Loader2 } from "lucide-react";
import { toast } from 'react-hot-toast';
import { submitUserReport } from '../../app/actions/submitUserReport';
import { dispatchNotificationAction } from '../../app/actions/dispatchNotificationAction';
import { deleteConversationPermanently, clearChatPermanently } from '../../utils/deleteUtils';
import {
  AI_FRIENDS_BOT_ID,
  SUPPORT_BOT_ID,
  ConnectionRequestItem,
  fetchUserConnectionsAndRequests,
  acceptLoveRequest,
  declineLoveRequest,
  isConnectionRequestControlMessage,
  isRealVip,
  isRealPremium,
  isRealPremiumOrVip,
  getRealSubscriptionTier,
  isRealVerified,
  isLegacyBotProfile,
  insertScopedNotification,
} from '../../utils/connectionsStore';
import { detectIncomingGiftHint } from '../../lib/living-community/giftStrategy';

const UserProfileModal = dynamic(() => import("../../components/profile/UserProfileModal"), { ssr: false });
const CoinStoreModal = dynamic(() => import("../../components/wallet/CoinStoreModal"), { ssr: false });
const GiftModal = dynamic(() => import("../../components/chat/GiftModal"), { ssr: false });
const NavigationDrawer = dynamic(() => import("../../components/chat/NavigationDrawer"), { ssr: false });
const StatusTab = dynamic(() => import("../../components/status/StatusTab"), { ssr: false });
const StatusViewer = dynamic(() => import("../../components/status/StatusViewer"), { ssr: false });
const AiFriendPanel = dynamic(() => import("./AiFriendPanel"), { ssr: false });
const ChatList = dynamic(() => import("./ChatList"), { ssr: false });
const MessageForwardModal = dynamic(() => import("./MessageForwardModal"), { ssr: false });
const CreateGroupModal = dynamic(() => import("./CreateGroupModal"), { ssr: false });
const GroupInfoDrawer = dynamic(() => import("./GroupInfoDrawer"), { ssr: false });
const AiProfileGeneratorModal = dynamic(() => import("../profile/AiProfileGeneratorModal"), { ssr: false });

type Message = {
  senderId?: string;
  id: string;
  text: string;
  sender: 'user' | 'other';
  timestamp: Date;
  status?: 'sending' | 'sent' | 'delivered' | 'read';
  reactions: string[];
  imageUrl?: string;
  audioUrl?: string;
  replyToId?: string;
  mediaType?: 'image' | 'video' | 'audio' | string;
  replyToText?: string;
  replyToSender?: 'user' | 'other';
  replyToSenderName?: string;
  isViewOnce?: boolean;
  viewedBy?: string[];
  isDeleted?: boolean;
  isSystemMessage?: boolean;
  systemEventType?: string;
  hiddenFor?: string[];
  messageType?: 'missed_call' | 'text' | 'image' | 'audio' | 'gift' | 'completed_call' | 'system';
  duration?: string;
  giftName?: string;
  giftCost?: number;
  senderName?: string;
  senderAvatar?: string;
}

const getDeterministicColor = (id: string | undefined) => {
    if (!id) return 'text-white/70';
    const colors = [
        'text-emerald-400', 'text-amber-400', 'text-sky-400',
        'text-violet-400', 'text-rose-400', 'text-fuchsia-400',
        'text-cyan-400', 'text-indigo-400', 'text-teal-400'
    ];
    let hash = 0;
    for (let i = 0; i < id.length; i++) {
        hash = id.charCodeAt(i) + ((hash << 5) - hash);
    }
    return colors[Math.abs(hash) % colors.length];
};

const GOD_MODE = false;
const DEFAULT_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '👏'];

// Helper to parse basic formatting
const formatText = (text: string) => {
  if (typeof text !== 'string' || !text) return text as any || null;
  // Simple regex for **bold**, *italic*, ~strikethrough~
  const parts = text.split(/(\*\*.*?\*\*|\*.*?\*|~.*?~)/g);

  return parts.map((part, index) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={index}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('*') && part.endsWith('*')) {
      return <em key={index}>{part.slice(1, -1)}</em>;
    }
    if (part.startsWith('~') && part.endsWith('~')) {
      return <del key={index} className="opacity-70">{part.slice(1, -1)}</del>;
    }
    return <React.Fragment key={index}>{part}</React.Fragment>;
  });
};


const AudioPlayer = ({ src }: { src: string }) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [durationStr, setDurationStr] = useState('Voice Note');
  const [currentStr, setCurrentStr] = useState('0:00');
  const audioRef = useRef<HTMLAudioElement>(null);
  const sliderRef = useRef<HTMLDivElement>(null);

  const formatDuration = (seconds: number) => {
    if (!isFinite(seconds)) return '0:00';
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  const togglePlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (audioRef.current) {
      if (isPlaying) {
        audioRef.current.pause();
      } else {
        audioRef.current.play();
      }
      setIsPlaying(!isPlaying);
    }
  };

  const handleTimeUpdate = () => {
    if (audioRef.current) {
      const current = audioRef.current.currentTime;
      const total = audioRef.current.duration;
      setProgress((current / total) * 100);
      setCurrentStr(formatDuration(current));
    }
  };

  const handleLoadedMetadata = () => {
    if (audioRef.current && isFinite(audioRef.current.duration)) {
      setDurationStr(formatDuration(audioRef.current.duration));
    }
  };

  const handleEnded = () => {
    setIsPlaying(false);
    setProgress(0);
    setCurrentStr('0:00');
  };

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (audioRef.current && sliderRef.current) {
      const rect = sliderRef.current.getBoundingClientRect();
      const x = Math.max(0, Math.min(e.clientX - rect.left, rect.width));
      const percentage = x / rect.width;
      const newTime = percentage * audioRef.current.duration;
      audioRef.current.currentTime = newTime;
      setProgress(percentage * 100);
    }
  };


  return (
    <div className="flex items-center space-x-3 w-[220px] bg-[#10131C]/95 border border-white/10 rounded-2xl p-2.5 shadow-lg" onClick={e => e.stopPropagation()}>
      <audio
        ref={audioRef}
        src={src}
        onTimeUpdate={handleTimeUpdate}
        onLoadedMetadata={handleLoadedMetadata}
        onEnded={handleEnded}
        className="hidden"
      />
      <motion.button
        whileTap={{ scale: 0.9 }}
        onClick={togglePlay}
        className="w-10 h-10 shrink-0 bg-gradient-to-br from-indigo-500/80 to-purple-600/80 hover:from-indigo-400 hover:to-purple-500 rounded-full flex items-center justify-center transition-colors text-white shadow-md shadow-purple-500/20"
      >
        {isPlaying ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" className="ml-1" />}
      </motion.button>
      <div className="flex-1 flex flex-col justify-center">
        <div
          ref={sliderRef}
          className="h-2 bg-black/40 rounded-full overflow-hidden mb-1.5 relative cursor-pointer group"
          onClick={handleSeek}
        >
          <motion.div
            className="h-full bg-gradient-to-r from-indigo-400 to-purple-400 absolute left-0 top-0 shadow-[0_0_10px_rgba(167,139,250,0.5)] rounded-full"
            style={{ width: `${progress}%` }}
            layout
          />
        </div>
        <div className="flex justify-between items-center text-[10px] text-white/70 font-bold tracking-wider">
          <span>{currentStr}</span>
          <span>{durationStr}</span>
        </div>
      </div>

      </div>
  );
};

import FacialVerification from '../profile/FacialVerification';

import ExploreFeed from '../explore/ExploreFeed';
import DiscoveryContainer from '../explore/DiscoveryContainer';
import MyProfileView from '../profile/MyProfileView';

import { User } from "lucide-react";

const renderInviteLink = (text: string) => {
  if (typeof text !== 'string' || !text) return text as any || null;
  const inviteRegex = /https?:\/\/[^\s]+\/invite\/([a-zA-Z0-9_-]+)/g;
  const parts = text.split(inviteRegex);
  const matches = [...text.matchAll(inviteRegex)];

  if (matches.length === 0) return <span>{text}</span>;

  return (
    <span>
      {parts.map((part, i) => {
        if (i % 2 === 1) return <a key={i} href={`/invite/${part}`} className="text-blue-400 underline decoration-blue-400/50 hover:text-blue-300 font-semibold" onClick={(e) => { e.preventDefault(); window.dispatchEvent(new CustomEvent("handle_invite_click", { detail: { code: part } })); }}>{matches[(i-1)/2][0]}</a>;
        return <span key={i}>{part}</span>;
      })}
    </span>
  );
};

const renderTextWithMentions = (text: string) => {
  if (typeof text !== 'string' || !text) return text as any || null;
  const mentionRegex = /@([a-zA-Z0-9_-]+)/g;
  const parts = text.split(mentionRegex);
  const matches = [...text.matchAll(mentionRegex)];

  if (matches.length === 0) return <span>{text}</span>;

  return (
    <span>
      {parts.map((part, i) => {
        if (i % 2 === 1) return <span key={i} className="text-fuchsia-400 font-bold bg-fuchsia-500/10 px-1 rounded-md cursor-pointer" onClick={(e) => { e.preventDefault(); e.stopPropagation(); window.dispatchEvent(new CustomEvent("open_profile_by_username", { detail: { username: part } })); }}>@{matches[(i-1)/2][1]}</span>;
        return <span key={i}>{part}</span>;
      })}
    </span>
  );
};

export const renderMessageContent = (message: any, currentUserId: string) => {
  const msgText = typeof message?.text === 'string' ? message.text : typeof (message as any)?.content === 'string' ? (message as any).content : '';
  if (!msgText && message.text) return <>{message.text}</>;
  if (msgText && msgText.startsWith('$PROFILE_SHARE$')) {
     const sharedId = msgText.split('$')[2];

     return (
        <div className="w-[250px] p-4 rounded-2xl bg-gradient-to-br from-[#1a1a1a] to-[#0a0a0a] border border-white/10 shadow-[0_10px_30px_rgba(0,0,0,0.5)]">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-12 h-12 rounded-full bg-fuchsia-600/20 border border-fuchsia-500 flex items-center justify-center shrink-0">
              <User className="text-fuchsia-500" size={24} />
            </div>
            <div>
              <p className="text-white font-bold text-sm">Shared Contact</p>
              <p className="text-white/50 text-[10px] uppercase tracking-wider">Tap to view profile</p>
            </div>
          </div>
          <button onClick={() => window.dispatchEvent(new CustomEvent('open_profile', { detail: { id: sharedId } }))} className="w-full py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/5 text-fuchsia-400 text-xs font-black tracking-widest uppercase transition-all">
            View Profile
          </button>
        </div>
     );
  }

  if (message.messageType === 'call_started') {
  return (
        <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} className="flex flex-col p-4 rounded-3xl bg-emerald-950/40 border border-emerald-500/40 w-[300px] my-3 transform-gpu shadow-2xl mx-auto">
          <div className="flex items-center gap-4 mb-4">
             <div className="p-3 bg-emerald-500/20 rounded-2xl text-emerald-400 shadow-[0_0_15px_rgba(16,185,129,0.3)]">
                <Video size={24}/>
             </div>
             <div className="flex flex-col">
                <span className="text-emerald-400 font-extrabold text-[16px] tracking-wide">Call in Progress</span>
                <span className="text-emerald-300/60 text-xs font-medium mt-0.5 animate-pulse">Live now</span>
             </div>
          </div>

          <button
             onClick={() => window.dispatchEvent(new CustomEvent('join_call', { detail: { roomId: message.room_id || message.sender_id, type: 'video' } }))}
             className="w-full py-3.5 bg-emerald-500/20 hover:bg-emerald-500/40 rounded-2xl text-sm font-black text-emerald-300 transition-all active:scale-95 border border-emerald-500/30 uppercase tracking-widest shadow-lg flex items-center justify-center gap-2"
          >
             <Phone size={16} /> Join Call
          </button>
        </motion.div>
     );
  }

  if ((message.messageType as any) === 'completed_call') {

  return (
        <div className="flex items-center gap-3.5 p-3.5 rounded-2xl bg-emerald-950/40 border border-emerald-500/30 transform-gpu w-72 my-1">
           <div className="p-2 bg-emerald-500/20 rounded-xl text-emerald-400">
               <Phone size={16} />
           </div>
           <div className="flex flex-col text-left">
               <span className="text-emerald-400 font-semibold text-sm">Call Ended</span>
               {message.duration && <span className="text-emerald-200/70 text-xs font-mono">{message.duration}</span>}
           </div>
        </div>
     );
  }
    if ((message.messageType as any) === 'missed_call') {

  return (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="flex items-center justify-between p-4 rounded-3xl bg-rose-950/40 border border-rose-500/40 w-80 my-2 transform-gpu shadow-lg">
          <div className="flex items-center gap-4">
             <div className="p-3 bg-rose-500/20 rounded-2xl text-rose-400 shadow-[0_0_15px_rgba(225,29,72,0.3)]"><PhoneMissed size={22}/></div>
             <div className="flex flex-col"><span className="text-rose-400 font-extrabold text-[15px] tracking-wide">Missed Call</span><span className="text-rose-300/60 text-xs font-medium mt-0.5">{new Date(message.timestamp).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</span></div>
          </div>
          <button onClick={() => window.dispatchEvent(new CustomEvent('initiate_call', { detail: { id: message.sender_id, type: 'audio' } }))} className="px-5 py-2.5 bg-rose-500/20 hover:bg-rose-500/40 rounded-xl text-xs font-black text-rose-300 transition-all active:scale-95 border border-rose-500/30 uppercase tracking-widest shadow-md">Call Back</button>
        </motion.div>
     );
  }

  const isMe = message.sender === 'user';
  const rawContent = typeof message.text === 'string' ? message.text : typeof (message as any)?.content === 'string' ? (message as any).content : '';

  const isForwarded = rawContent.startsWith('[FORWARDED]\n');
  const displayContent = isForwarded ? rawContent.replace('[FORWARDED]\n', '') : rawContent;

  // Format check for status reply: [REPLY:statusId:mediaPreview] text
  const replyMatch = rawContent.match(/^\[REPLY:([^:]+):([^\]]+)\]\s*(.*)$/);

  if (replyMatch) {
    const [, statusId, mediaPreview, actualText] = replyMatch;


  return (
      <div className={`flex flex-col space-y-1.5 max-w-[80%] ${isMe ? 'ml-auto items-end' : 'mr-auto items-start'}`}>
        {isForwarded && (
          <span className="text-[10px] italic text-white/50 mb-1 flex items-center"><Send size={10} className="mr-1 inline" /> Forwarded</span>
        )}
        {/* Sleek status thumbnail reply card */}
        <div className="flex items-center space-x-2.5 p-2 rounded-2xl bg-[#10131C]/95 border border-white/15 shadow-lg">
          <div className="w-10 h-12 rounded-lg overflow-hidden bg-black/50 border border-white/10 shrink-0">
            {mediaPreview && mediaPreview.startsWith('http') ? (
              <img src={mediaPreview} alt="Status thumbnail" className="w-full h-full object-cover " />
            ) : (
              <div className="w-full h-full p-1 bg-gradient-to-tr from-purple-800 to-indigo-900 flex items-center justify-center text-[7px] text-center font-bold text-white overflow-hidden">
                {mediaPreview ? mediaPreview.slice(0, 15) + '...' : 'Status'}
              </div>
            )}
          </div>
          <div className="pr-2">
            <span className="text-[10px] font-bold text-purple-400 block tracking-tight">Status Update</span>
            <span className="text-[11px] text-white/70 italic">Replying to status</span>
          </div>
        </div>

        {/* User response text */}
        {actualText && (
          <div className={`px-4 py-2.5 rounded-2xl text-[15px] leading-relaxed break-words whitespace-pre-wrap font-medium shadow-[0_4px_16px_rgba(0,0,0,0.3)] ${
            isMe
              ? 'bg-white/10 transform-gpu border border-amber-500/20 text-white rounded-tr-sm'
              : 'bg-[#10131C]/95 text-gray-100 border border-white/10 rounded-tl-sm'
          }`}>
            {formatText(actualText)}
          </div>
        )}
      </div>
    );
  }

  // Regular standard chat message processing (handles bold, italic formatting from formatText)

  return (
    <div className="text-[15px] leading-relaxed break-words whitespace-pre-wrap font-medium">
      {isForwarded && (
        <span className="text-[10px] italic text-white/50 mb-1 flex items-center"><Send size={10} className="mr-1 inline" /> Forwarded</span>
      )}
      {formatText(displayContent)}

      </div>
  );
};


import { AppShell } from '../layout/AppShell';

const getCanonicalDmKey = (userA: string, userB: string) => ['dm', ...[String(userA), String(userB)].sort()].join('_');

export default function ChatInterface({ activeTab, setAppTab }: { activeTab: 'explore' | 'find' | 'chats' | 'status' | 'profile' | 'live', setAppTab: (tab: 'explore' | 'find' | 'chats' | 'status' | 'profile' | 'live') => void }) {
  const { subscriptionTier, isPro, isPremium, balance, setBalance, refreshWallet } = useWallet();
  const { spendCoinsOrPromptStore, openCoinStore } = usePaywallGate();
  const { initiateCall, joinCall } = useCall();

  const handlePaywalledCall = React.useCallback(
    async (callConfig: {
      receiverId: string;
      receiverName: string;
      receiverAvatar?: string;
      callType: 'audio' | 'video';
      isGroup: boolean;
      groupName?: string;
      participantIds?: string[];
    }) => {
      if (callConfig.isGroup) {
        await spendCoinsOrPromptStore({
          actionKey: callConfig.callType === 'video' ? 'GROUP_VIDEO_CALL' : 'GROUP_VOICE_CALL',
          actionLabel:
            callConfig.callType === 'video'
              ? 'Start/Join Group Video Call'
              : 'Start/Join Group Voice Call',
          requiredCoins: 10,
          allowedTiers: ['pro', 'premium'],
          showPaywallModal: true,
          paywallModalTitle:
            'Start/Join Group Call for 10 Coins — or Upgrade to Pro / Premium for Unlimited Free Calls',
          paywallModalSubtitle:
            'Connect with everyone in live HD voice & video right now for 10 Coins, or upgrade to Pro / Premium for unlimited free calls.',
          upgradeHighlight: 'PRO',
          onAllowed: () => {
            initiateCall(callConfig);
          },
        });
      } else {
        const isVideo = callConfig.callType === 'video';
        const cost = isVideo ? 5 : 3;
        await spendCoinsOrPromptStore({
          actionKey: isVideo ? 'DM_VIDEO_CALL' : 'DM_VOICE_CALL',
          actionLabel: isVideo ? '1-on-1 Video Call' : '1-on-1 Voice Call',
          requiredCoins: cost,
          allowedTiers: ['pro', 'premium'],
          showPaywallModal: true,
          paywallModalTitle: `Start 1-on-1 ${isVideo ? 'Video' : 'Voice'} Call for ${cost} Coins — or Upgrade to Pro / Premium for Unlimited Free Calls`,
          paywallModalSubtitle: `Pro & Premium members enjoy unlimited free 1-on-1 voice & video calls anytime.`,
          upgradeHighlight: 'PRO',
          onAllowed: () => {
            initiateCall(callConfig);
          },
        });
      }
    },
    [spendCoinsOrPromptStore, initiateCall]
  );

  const handlePaywalledJoinCall = React.useCallback(
    async (roomId: string, callType: 'audio' | 'video' = 'video', isGroup = true) => {
      if (isGroup) {
        await spendCoinsOrPromptStore({
          actionKey: callType === 'video' ? 'GROUP_VIDEO_CALL' : 'GROUP_VOICE_CALL',
          actionLabel: 'Join Group Call',
          requiredCoins: 10,
          allowedTiers: ['pro', 'premium'],
          showPaywallModal: true,
          paywallModalTitle:
            'Start/Join Group Call for 10 Coins — or Upgrade to Pro / Premium for Unlimited Free Calls',
          paywallModalSubtitle:
            'Connect with everyone in live HD voice & video right now for 10 Coins, or upgrade to Pro / Premium for unlimited free calls.',
          upgradeHighlight: 'PRO',
          onAllowed: () => {
            joinCall?.(roomId, callType);
          },
        });
      } else {
        const cost = callType === 'video' ? 5 : 3;
        await spendCoinsOrPromptStore({
          actionKey: callType === 'video' ? 'DM_VIDEO_CALL' : 'DM_VOICE_CALL',
          actionLabel: `Join 1-on-1 ${callType === 'video' ? 'Video' : 'Voice'} Call`,
          requiredCoins: cost,
          allowedTiers: ['pro', 'premium'],
          showPaywallModal: true,
          paywallModalTitle: `Start/Join 1-on-1 ${callType === 'video' ? 'Video' : 'Voice'} Call for ${cost} Coins — or Upgrade to Pro / Premium for Unlimited Free Calls`,
          upgradeHighlight: 'PRO',
          onAllowed: () => {
            joinCall?.(roomId, callType);
          },
        });
      }
    },
    [spendCoinsOrPromptStore, joinCall]
  );

  useEffect(() => {
    const handleJoinCall = (e: CustomEvent) => {
       if (e.detail && e.detail.roomId) {
           handlePaywalledJoinCall(e.detail.roomId, e.detail.type || 'video', true);
       }
    };
    const handleInitiateCall = (e: CustomEvent) => {
       if (e.detail && e.detail.id) {
           handlePaywalledCall({
             receiverId: e.detail.id,
             receiverName: 'User',
             callType: e.detail.type || 'audio',
             isGroup: false,
           });
       }
    };
    window.addEventListener('join_call', handleJoinCall as EventListener);
    window.addEventListener('initiate_call', handleInitiateCall as EventListener);
    return () => {
        window.removeEventListener('join_call', handleJoinCall as EventListener);
        window.removeEventListener('initiate_call', handleInitiateCall as EventListener);
    };
  }, [handlePaywalledJoinCall, handlePaywalledCall]);

  const { user, isLoading } = useAuth();
  const [selectedProfile, setSelectedProfile] = useState<UserProfileDetails | null>(null);

  // Onboarding & Verification states
    const [needsVerification, setNeedsVerification] = useState(false);
  const [showVerificationGateModal, setShowVerificationGateModal] = useState(false);

  // Status State
  const [viewingStatuses, setViewingStatuses] = useState<{ groupId: string, statuses: any[], profile: any } | null>(null);
  const [userStatusMap, setUserStatusMap] = useState<Map<string, string[]>>(new Map());

  // Determine if a user's statuses are all viewed. Since activeStatusUsers just tells us they have one,
  // we might need to know if they have unviewed ones. For now, activeStatusUsers means they have *any* status in 24h.
  // A better check: userHasUnviewedStatus(userId). We need their status IDs.
  // Let's store a map of userId -> statusIds instead of just a Set.

  const [activeStatusUsers, setActiveStatusUsers] = useState<Set<string>>(new Set());
  const [viewedStatuses, setViewedStatuses] = useState<Set<string>>(new Set());
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isStoreOpen, setIsStoreOpen] = useState(false);
  const [storeTab, setStoreTab] = useState<'UPGRADES' | 'BUY_COINS'>('UPGRADES');
  const [isTierLockModalOpen, setIsTierLockModalOpen] = useState(false);
  const [isGiftModalOpen, setIsGiftModalOpen] = useState(false);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isGroupInfoDrawerOpen, setIsGroupInfoDrawerOpen] = useState(false);
  const setIsGroupInfoOpen = setIsGroupInfoDrawerOpen;
  const [activeGift, setActiveGift] = useState<{ id: string, icon: React.ReactNode } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const [lightboxMessageId, setLightboxMessageId] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isViewOnceMode, setIsViewOnceMode] = useState(false);
  const [shatterEffectId, setShatterEffectId] = useState<string | null>(null);
  const [isForwardModalOpen, setIsForwardModalOpen] = useState(false);
  // Phase 4 states


const [isChatMenuOpen, setIsChatMenuOpen] = useState(false);
  const [isGroupMoreMenuOpen, setIsGroupMoreMenuOpen] = useState(false);
  const [isExitGroupConfirmOpen, setIsExitGroupConfirmOpen] = useState(false);
  const [reportOnExit, setReportOnExit] = useState(false);
  const [isThemeModalOpen, setIsThemeModalOpen] = useState(false);
  const [activeWallpaper, setActiveWallpaper] = useState<string>('bg-[#050505]');
  const [isBlockedByMe, setIsBlockedByMe] = useState(false);
  const [isBlockedByThem, setIsBlockedByThem] = useState(false);

  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [reportOtherText, setReportOtherText] = useState('');
  const [isForwardContactModalOpen, setIsForwardContactModalOpen] = useState(false);
  const [isClearChatConfirmOpen, setIsClearChatConfirmOpen] = useState(false);

  const [messageToForward, setMessageToForward] = useState<Message | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const channelRef = useRef<any>(null);

  const [currentUserProfile, setCurrentUserProfile] = useState<UserProfileDetails | null>(null);











  const [isGroupModalOpen, setIsGroupModalOpen] = useState(false);

  const [groupPermissions, setGroupPermissions] = useState<{
    onlyAdminsCanSend?: boolean;
    onlyAdminsCanEditInfo?: boolean;
    onlyAdminsCanAddMembers?: boolean;
    approveNewMembers?: boolean;
    only_admins_can_send?: boolean;
    only_admins_can_edit_info?: boolean;
    only_admins_can_add_members?: boolean;
    approve_new_members?: boolean;
    [key: string]: any;
  }>({
    onlyAdminsCanSend: false,
    onlyAdminsCanEditInfo: false,
    onlyAdminsCanAddMembers: false,
    approveNewMembers: false,
    only_admins_can_send: false,
    only_admins_can_edit_info: false,
    only_admins_can_add_members: false,
    approve_new_members: false,
  });

  const currentUserProfileRef = useRef(currentUserProfile);
  const currentOtherUserRef = useRef<UserProfileDetails | null>(null);
  const [showAiProfileModal, setShowAiProfileModal] = useState(false);

  // Instant zero-reload avatar / voice bio sync across Pillar 1 when AI Profile or Voice Bio saves
  useEffect(() => {
    const handleProfileUpdated = (evt: Event) => {
      const detail = (evt as CustomEvent)?.detail || {};
      if (detail.avatar_url || detail.avatarUrl || detail.voice_bio_url !== undefined) {
        const nextAvatar = detail.avatar_url || detail.avatarUrl;
        setCurrentUserProfile((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            ...(nextAvatar ? { avatarUrl: nextAvatar, avatar_url: nextAvatar } : {}),
            ...(detail.voice_bio_url !== undefined ? { voice_bio_url: detail.voice_bio_url } : {}),
            ...(detail.has_created_ai_profile !== undefined ? { has_created_ai_profile: detail.has_created_ai_profile } : {}),
          } as any;
        });
      }
    };
    window.addEventListener('horpal:profile-updated', handleProfileUpdated as EventListener);
    return () => {
      window.removeEventListener('horpal:profile-updated', handleProfileUpdated as EventListener);
    };
  }, []);

  // Feature 2: Chat Streaks & Streak Freeze Shield Protection
  const [chatStreaksMap, setChatStreaksMap] = useState<
    Record<string, { streakDays: number; atRisk: boolean; freezeShieldsUsed: number }>
  >({});
  const [streakFreezesRemaining, setStreakFreezesRemaining] = useState<number>(1);
  const [refillingStreakShield, setRefillingStreakShield] = useState(false);

  const loadChatStreaks = useCallback(async () => {
    if (!user?.id) return;
    try {
      const res = await authFetch('/api/pillar1/streaks');
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setStreakFreezesRemaining(Number(data.freezesRemaining ?? 1));
        const nextMap: Record<string, { streakDays: number; atRisk: boolean; freezeShieldsUsed: number }> = {};
        for (const s of data.streaks || []) {
          if (s?.partnerId) {
            nextMap[s.partnerId] = {
              streakDays: Number(s.streakDays || 0),
              atRisk: Boolean(s.atRisk),
              freezeShieldsUsed: Number(s.freezeShieldsUsed || 0),
            };
          }
        }
        setChatStreaksMap(nextMap);
      }
    } catch {
      /* non-fatal */
    }
  }, [user?.id]);

  useEffect(() => {
    void loadChatStreaks();
  }, [loadChatStreaks]);

  const handleRefillStreakShield = useCallback(async () => {
    if (refillingStreakShield) return;
    setRefillingStreakShield(true);
    try {
      const res = await authFetch('/api/pillar1/streaks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'refill' }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setStreakFreezesRemaining(Number(data.freezesRemaining ?? 1));
        toast.success(data.message || '🛡️ +1 Streak Freeze Shield added!');
        void refreshWallet();
      } else {
        toast.error(data?.error || 'Need 25 Coins to refill a Streak Freeze Shield.');
      }
    } finally {
      setRefillingStreakShield(false);
    }
  }, [refillingStreakShield, refreshWallet]);

  useEffect(() => {
    const handleVerificationComplete = () => {
      fetchCurrentUserProfile();
    };
    window.addEventListener('verification_complete', handleVerificationComplete);
    return () => window.removeEventListener('verification_complete', handleVerificationComplete);
  }, []);

  const fetchCurrentUserProfile = async () => {
    if (!user) return;
    const { data, error } = await supabase.from('profiles').select('*').eq('id', user.id).single();
    if (!error && data) {
      if (data.has_completed_onboarding === false) {
                }

      // If completed onboarding but not verified (do not trap pending_review users)
      const isPendingOrVerified =
        data.is_face_verified === true ||
        data.face_verification_status === 'verified' ||
        data.face_verification_status === 'pending_review';
      if (data.has_completed_onboarding && data.is_verified === false && !isPendingOrVerified) {
          setNeedsVerification(true);
      }

      setCurrentUserProfile({
        id: user.id,
        name: data.username || data.full_name || user.email?.split('@')[0] || 'User',
        username: data.username || user.email?.split('@')[0] || 'User',
        avatarInitials: (data.username?.[0] || user.email?.[0] || 'U').toUpperCase() + (data.username?.[1] || user.email?.[1] || 'S').toUpperCase(),
        avatarUrl: data.avatar_url,
        bio: data.bio || 'HorPal member',
        joinDate: data.created_at ? new Date(data.created_at).toLocaleDateString() : 'Oct 2023',
        tier: getRealSubscriptionTier(data),
        is_pro: Boolean(data.is_pro),
        is_premium: Boolean(data.is_premium),
        is_vip: Boolean(data.is_vip),
        subscription_tier: data.subscription_tier || 'free',
        subscription_expires_at: data.subscription_expires_at || null,
        phone: data.phone,
        isOnline: true,
        coinsGifted: data.coins_gifted || 0,
        isSelf: true,
        isVerified: isRealVerified(data),
        is_verified: isRealVerified(data),
        is_face_verified: data.is_face_verified === true,
        face_verification_status: data.face_verification_status || 'unverified',
        ghost_mode: data.ghost_mode || false,
        age_tier: data.age_tier || null,
        interests: Array.isArray(data.interests) ? data.interests : [],
        persona_kind: data.persona_kind || null,
        is_bot: Boolean(data.is_bot),
      } as any);
    } else {
      setCurrentUserProfile({
        id: user.id,
        name: user.email?.split('@')[0] || 'User',
        avatarInitials: (user.email?.[0] || 'U').toUpperCase() + (user.email?.[1] || 'S').toUpperCase(),
        bio: 'HorPal member',
        joinDate: 'Oct 2023',
        tier: 'FREE',
        is_premium: false,
        is_vip: false,
        subscription_tier: 'free',
        isOnline: true,
        coinsGifted: 0,
        isSelf: true,
        isVerified: false,
        ghost_mode: false,
      });
    }
  };

  useEffect(() => { fetchCurrentUserProfile(); }, [user, subscriptionTier]);

  // Strict Phase 1 User Isolation: Purge legacy unscoped localStorage keys & wipe in-memory chat/group state whenever user switches or logs out
  const previousUserIdRef = useRef<string | null>(null);
  useEffect(() => {
    try {
      const legacyGlobalKeys = [
        'horpal_groups',
        'pillar1_chats',
        'earnmega_groups',
        'horpal_chats',
        'earnmega_chats',
        'pinnedChats',
        'mutedChats',
        'horpal_instant_chat_cache',
        'horpal_chat_activity',
      ];
      legacyGlobalKeys.forEach((k) => localStorage.removeItem(k));
    } catch (_) {}

    const nextUid = user?.id || null;
    if (previousUserIdRef.current !== nextUid) {
      previousUserIdRef.current = nextUid;
      setExploreUsers([]);
      setIncomingRequests([]);
      setMessages([]);
      setOtherUserProfile(null);
      setGroupDetails(null);
      setGroupMembers([]);
      setSelectedProfile(null);
      setIsProfileOpen(false);
      setInspectingRequest(null);
      setChatsFetchError(null);
      if (!nextUid) {
        setCurrentUserProfile(null);
        setIsChatsLoading(false);
      }
    }
  }, [user?.id]);


  // WebRTC configuration

















  const [otherUserProfile, setOtherUserProfile] = useState<UserProfileDetails | null>(null);

  useEffect(() => {
    currentOtherUserRef.current = otherUserProfile;
  }, [otherUserProfile]);

  useEffect(() => {
    setIsProfileOpen(false);
    setSelectedProfile(null);
    setInspectingRequest(null);
    if (activeTab !== 'chats') {
      setOtherUserProfile(null);
    }
  }, [activeTab]);

  const handleTabChange = useCallback(
    (nextTab: 'explore' | 'find' | 'chats' | 'status' | 'profile' | 'live') => {
      setIsProfileOpen(false);
      setSelectedProfile(null);
      setInspectingRequest(null);
      setIsDrawerOpen(false);
      setViewingStatuses(null);
      if (nextTab !== 'chats') {
        setOtherUserProfile(null);
      }
      setAppTab(nextTab);
    },
    [setAppTab]
  );

  const [groupDetails, setGroupDetails] = useState<any>(null);
  const [groupMembers, setGroupMembers] = useState<any[]>([]);
  const isGroupChat = Boolean(otherUserProfile?.isGroup || otherUserProfile?.bio === 'Group Chat' || otherUserProfile?.bio?.toLowerCase() === 'group chat' || (otherUserProfile as any)?.room_id);


  const isAdmin = Boolean(isGroupChat && (
    (otherUserProfile as any)?.created_by === user?.id ||
    (otherUserProfile as any)?.owner_id === user?.id ||
    (otherUserProfile as any)?.creator_id === user?.id ||
    groupDetails?.created_by === user?.id ||
    groupDetails?.owner_id === user?.id ||
    groupDetails?.creator_id === user?.id ||
    groupMembers.some(m => (m.user_id === user?.id || m.profiles?.id === user?.id) && (m.role === 'admin' || m.role === 'owner'))
  ));

  useEffect(() => {
    if (isGroupChat) {
        console.info("[RBAC] User Authority Evaluated:", { isAdmin });
    }
  }, [isGroupChat, isAdmin]);

  useEffect(() => {
    if (!otherUserProfile) return;

    if (isGroupChat || otherUserProfile.isGroup || otherUserProfile.bio === 'Group Chat') {
      const fetchGroup = async () => {
        if (!user?.id) return;
        let { data: group } = await supabase.from('rooms').select('*').eq('id', otherUserProfile.id).maybeSingle();
        const { data: legacyGroup } = await supabase.from('groups').select('*').eq('id', otherUserProfile.id).maybeSingle();
        const { data: chatGroup } = await supabase.from('chat_groups').select('*').eq('id', otherUserProfile.id).maybeSingle();

        const mergedGroup = group || legacyGroup || chatGroup
          ? {
              ...(chatGroup || {}),
              ...(legacyGroup || {}),
              ...(group || {}),
              is_locked: Boolean(
                group?.is_locked || legacyGroup?.is_locked || chatGroup?.is_locked
              ),
              locked_reason:
                group?.locked_reason ||
                legacyGroup?.locked_reason ||
                chatGroup?.locked_reason ||
                null,
            }
          : null;

        if (mergedGroup) {
          setGroupDetails(mergedGroup);
          const { data: members } = await supabase.from('room_participants').select('*, profiles(id, username, full_name, avatar_url)').eq('room_id', mergedGroup.id);
          if (members && members.length > 0) {
            setGroupMembers(members);
          } else {
            const { data: gm } = await supabase.from('group_members').select('*, profiles(id, username, full_name, avatar_url)').eq('group_id', mergedGroup.id);
            if (gm) setGroupMembers(gm);
          }
        }
      };

      fetchGroup();

      let groupSub: any = null;
      let adminBroadcastSub: any = null;
      try {
        const groupChannelName =
          'group_updates_' + otherUserProfile.id + '_' + Math.random().toString(36).substring(2, 9);
        groupSub = supabase.channel(groupChannelName)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'rooms', filter: `id=eq.${otherUserProfile.id}` }, (payload) => {
             if (payload.eventType === 'DELETE') {
               setGroupDetails((prev: any) => ({ ...(prev || {}), is_locked: true }));
             } else if (payload.new) {
               setGroupDetails((prev: any) => ({ ...(prev || {}), ...(payload.new as any) }));
             }
          })
          .on('postgres_changes', { event: '*', schema: 'public', table: 'groups', filter: `id=eq.${otherUserProfile.id}` }, (payload) => {
             if (payload.new) {
               setGroupDetails((prev: any) => ({ ...(prev || {}), ...(payload.new as any) }));
             }
          })
          .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_groups', filter: `id=eq.${otherUserProfile.id}` }, (payload) => {
             if (payload.new) {
               setGroupDetails((prev: any) => ({ ...(prev || {}), ...(payload.new as any) }));
             }
          })
          .on('postgres_changes', { event: '*', schema: 'public', table: 'room_participants', filter: `room_id=eq.${otherUserProfile.id}` }, async () => {
             const { data: members } = await supabase.from('room_participants').select('*, profiles(id, username, full_name, avatar_url)').eq('room_id', otherUserProfile.id);
             if (members) setGroupMembers(members);
          })
          .subscribe();
      } catch (err) {
        console.warn('Realtime fallback to polling:', err);
      }

      try {
        adminBroadcastSub = supabase.channel(`horpal_godmode_group_${otherUserProfile.id}`)
          .on('broadcast', { event: 'GROUP_LOCK_UPDATED' }, (payload: any) => {
            if (payload?.payload?.groupId === otherUserProfile.id) {
              setGroupDetails((prev: any) => ({
                ...(prev || {}),
                is_locked: Boolean(payload.payload.isLocked),
                locked_reason: payload.payload.reason || null,
              }));
            }
          })
          .on('broadcast', { event: 'GROUP_MESSAGES_CLEARED' }, (payload: any) => {
            if (payload?.payload?.groupId === otherUserProfile.id) {
              setMessages([]);
            }
          })
          .subscribe();
      } catch (err) {
        console.warn('Realtime fallback to polling:', err);
      }

      return () => {
        if (groupSub) supabase.removeChannel(groupSub);
        if (adminBroadcastSub) supabase.removeChannel(adminBroadcastSub);
      };
    } else {
       setGroupDetails(null);
       setGroupMembers([]);
    }
  }, [otherUserProfile?.id, isGroupChat]);

 

  const blockedUserIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const fetchBlockedUsers = async () => {
       if (!user) return;
       const { data: blockedByMe } = await supabase.from('blocked_users').select('blocked_id').eq('blocker_id', user.id);
       const { data: blockedByThem } = await supabase.from('blocked_users').select('blocker_id').eq('blocked_id', user.id);

       const blockedIds = new Set<string>();
       if (blockedByMe) blockedByMe.forEach(b => blockedIds.add(b.blocked_id));
       if (blockedByThem) blockedByThem.forEach(b => blockedIds.add(b.blocker_id));
       blockedUserIdsRef.current = blockedIds;
    };
    fetchBlockedUsers();

    // Set up user-scoped realtime listener for blocks
    let channel: any = null;
    if (user?.id) {
      try {
        const blockedChannelName = `blocked_users_${user.id}`;
        channel = supabase.channel(blockedChannelName)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'blocked_users', filter: `blocker_id=eq.${user.id}` }, () => {
            fetchBlockedUsers();
          })
          .on('postgres_changes', { event: '*', schema: 'public', table: 'blocked_users', filter: `blocked_id=eq.${user.id}` }, () => {
            fetchBlockedUsers();
          })
          .subscribe();
      } catch (err) {
        console.warn('Realtime fallback to polling:', err);
      }
    }

    return () => {
       if (channel) supabase.removeChannel(channel);
    };
  }, [user]);

  useEffect(() => {
    const checkBlocked = async () => {
       if (!otherUserProfile) {
           setIsBlockedByMe(false);
           setIsBlockedByThem(false);
           return;
       }
       if (blockedUserIdsRef.current.has(otherUserProfile.id)) {
           // Refetch specifically to determine who blocked who for the UI
           const { data: myBlock } = await supabase.from('blocked_users').select('*').eq('blocker_id', user?.id).eq('blocked_id', otherUserProfile.id).maybeSingle();
           if (myBlock) setIsBlockedByMe(true);
           else setIsBlockedByMe(false);

           const { data: theirBlock } = await supabase.from('blocked_users').select('*').eq('blocker_id', otherUserProfile.id).eq('blocked_id', user?.id).maybeSingle();
           if (theirBlock) setIsBlockedByThem(true);
           else setIsBlockedByThem(false);
       } else {
           setIsBlockedByMe(false);
           setIsBlockedByThem(false);
       }
    };
    checkBlocked();
  }, [user, otherUserProfile, blockedUserIdsRef.current]);

  // Phase 4 Load Wallpaper
  useEffect(() => {
    if (!otherUserProfile || !user) return;
    const key = `wallpaper_${user.id}_${otherUserProfile.id}`;
    const saved = localStorage.getItem(key);
    if (saved) {
       setActiveWallpaper(saved);
    } else {
       setActiveWallpaper('bg-[#050505]');
    }
  }, [otherUserProfile, user]);


  const toggleBlock = async () => {
     if (!user || !otherUserProfile) return;
     const action = isBlockedByMe ? 'unblock' : 'block';
     try {
        const res = await authFetch('/api/pillar1/safety', {
           method: 'POST',
           headers: { 'Content-Type': 'application/json' },
           body: JSON.stringify({ action, targetId: otherUserProfile.id }),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.success) {
           toast.error(data?.error || `Could not ${action} user.`);
           return;
        }
        if (action === 'unblock') {
           setIsBlockedByMe(false);
           toast.success('User unblocked');
        } else {
           const blockedId = otherUserProfile.id;
           setIsBlockedByMe(true);
           setExploreUsers((prev) => prev.filter((u) => u.id !== blockedId));
           setOtherUserProfile(null);
           toast.success('User blocked');
        }
     } catch (err: any) {
        toast.error(err?.message || `Could not ${action} user.`);
     }
  };

  const saveWallpaper = (val: string) => {
     setActiveWallpaper(val);
     if (user && otherUserProfile) {
        localStorage.setItem(`wallpaper_${user.id}_${otherUserProfile.id}`, val);
     }
  };



  const [exploreUsers, setExploreUsers] = useState<UserProfileDetails[]>([]);
  const [incomingRequests, setIncomingRequests] = useState<ConnectionRequestItem[]>([]);
  const [inspectingRequest, setInspectingRequest] = useState<ConnectionRequestItem | null>(null);
  const [isChatsLoading, setIsChatsLoading] = useState(true);
  const [chatsFetchError, setChatsFetchError] = useState<any>(null);
  const [refreshChatsKey, setRefreshChatsKey] = useState(0);
  const [onlineUsers] = useState<Set<string>>(new Set());
  const [typingUsers, setTypingUsers] = useState<Record<string, number>>({});
  const [partnerPresenceMap, setPartnerPresenceMap] = useState<
    Record<string, { is_online: boolean; last_seen_at: string | null; ghost_mode: boolean }>
  >({});
  const [lastMessageMap, setLastMessageMap] = useState<
    Record<string, { text: string; time: number; isFromMe: boolean }>
  >({});
  const lastPulseAtRef = useRef<number>(0);
  const exploreUsersRef = useRef<UserProfileDetails[]>([]);
  const activeChatRoomChannelRef = useRef<any>(null);
  const lastMyTypingSentRef = useRef<number>(0);
  const myTypingStopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);

  const formatWhatsAppLastSeen = (iso?: string | null, ghostMode?: boolean): string => {
    if (ghostMode || !iso) return 'Offline';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return 'Offline';
    const diffMs = Date.now() - d.getTime();
    const diffMin = Math.floor(diffMs / 60000);
    if (diffMin < 1) return 'Offline • Last seen just now';
    if (diffMin < 60) return `Offline • Last seen ${diffMin}m ago`;
    const now = new Date();
    const sameDay =
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate();
    const timeStr = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    if (sameDay) return `Last seen today at ${timeStr}`;
    const yesterday = new Date(now.getTime() - 86400000);
    const isYesterday =
      d.getFullYear() === yesterday.getFullYear() &&
      d.getMonth() === yesterday.getMonth() &&
      d.getDate() === yesterday.getDate();
    if (isYesterday) return `Last seen yesterday at ${timeStr}`;
    return `Last seen ${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} at ${timeStr}`;
  };

  const broadcastMyTyping = useCallback(
    (partnerId: string | null | undefined, isTyping: boolean) => {
      if (!user?.id || !partnerId || partnerId === AI_FRIENDS_BOT_ID || partnerId === SUPPORT_BOT_ID) return;
      const payload = {
        senderId: user.id,
        receiverId: partnerId,
        isTyping,
        durationMs: isTyping ? 5500 : 0,
      };
      try {
        if (activeChatRoomChannelRef.current) {
          activeChatRoomChannelRef.current.send({
            type: 'broadcast',
            event: isTyping ? 'typing_start' : 'typing_stop',
            payload,
          });
        }
      } catch {}

      try {
        const inboxCh = supabase.channel(`user_inbox_${partnerId}`);
        inboxCh.subscribe((status) => {
          if (status === 'SUBSCRIBED') {
            inboxCh.send({ type: 'broadcast', event: 'typing', payload });
            setTimeout(() => supabase.removeChannel(inboxCh), 400);
          }
        });
      } catch {}

      authFetch('/api/pillar1/presence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isOnline: true, typingToUserId: partnerId, isTyping }),
      }).catch(() => {});
    },
    [user?.id]
  );

  const handleAcceptConnectionRequest = async (req: ConnectionRequestItem) => {
    if (!user) return;
    // Optimistically remove from incoming pending requests
    setIncomingRequests(prev => prev.filter(r => r.id !== req.id && r.sender_id !== req.sender_id));

    await acceptLoveRequest({
      requestId: req.id,
      senderId: req.sender_id,
      receiverId: user.id,
      receiverUsername: currentUserProfile?.name || user.user_metadata?.username || user.email?.split('@')[0] || 'User',
      receiverAvatar: currentUserProfile?.avatarUrl,
    });

    if (req.senderProfile) {
      const sp = req.senderProfile;
      const newFriend: UserProfileDetails = {
        id: sp.id,
        name: sp.name || sp.username || 'User',
        username: sp.username || sp.name || 'User',
        avatarInitials: (sp.name || sp.username || 'US').slice(0, 2).toUpperCase(),
        avatarUrl: sp.avatar_url,
        bio: sp.bio || 'HorPal member',
        joinDate: sp.created_at ? new Date(sp.created_at).toLocaleDateString() : 'Recent',
        tier: getRealSubscriptionTier(sp),
        is_premium: isRealPremium(sp),
        is_vip: isRealVip(sp),
        subscription_tier: sp.subscription_tier || 'free',
        isOnline: onlineUsers.has(sp.id),
        coinsGifted: sp.coins_gifted || 0,
        isSelf: false,
        isVerified: isRealVerified(sp),
        is_verified: isRealVerified(sp),
        unreadCount: 0,
        lastMessageTime: Date.now(),
      };
      setExploreUsers(prev => {
        const filtered = prev.filter(u => u.id !== newFriend.id);
        return [...filtered, newFriend];
      });
    }

    toast.success(`Accepted @${req.senderProfile?.username || req.senderProfile?.name || 'User'}'s Love request! ❤️`);
    setRefreshChatsKey(prev => prev + 1);
  };

  const handleDeclineConnectionRequest = async (req: ConnectionRequestItem) => {
    if (!user) return;
    setIncomingRequests(prev => prev.filter(r => r.id !== req.id && r.sender_id !== req.sender_id));

    await declineLoveRequest({
      requestId: req.id,
      senderId: req.sender_id,
      receiverId: user.id,
    });

    toast('Connection request declined', { icon: '👋' });
    setRefreshChatsKey(prev => prev + 1);
  };

  const handleInspectRequesterProfile = (req: ConnectionRequestItem) => {
    const sp = req.senderProfile;
    const profileDetails: UserProfileDetails = {
      id: req.sender_id,
      name: sp?.name || sp?.username || 'User',
      username: sp?.username || sp?.name || 'User',
      avatarInitials: (sp?.name || sp?.username || 'US').slice(0, 2).toUpperCase(),
      avatarUrl: sp?.avatar_url,
      bio: sp?.bio || '',
      joinDate: sp?.created_at ? new Date(sp.created_at).toLocaleDateString() : 'Recent',
      tier: getRealSubscriptionTier(sp),
      is_premium: isRealPremium(sp),
      is_vip: isRealVip(sp),
      subscription_tier: sp?.subscription_tier || 'free',
      age: sp?.age,
      country: sp?.country,
      location: sp?.location,
      isOnline: onlineUsers.has(req.sender_id),
      coinsGifted: sp?.coins_gifted || 0,
      isSelf: false,
      isVerified: isRealVerified(sp),
      is_verified: isRealVerified(sp),
    };
    setInspectingRequest(req);
    setSelectedProfile(profileDetails);
    setIsProfileOpen(true);
  };


  useEffect(() => {
    if (!user) return;

    const fetchGlobalStatuses = async () => {
      try {
        const res = await authFetch('/api/pillar1/statuses', { method: 'GET' });
        const payload = await res.json().catch(() => null);
        if (res.ok && payload?.success && Array.isArray(payload.groups)) {
          const usersWithStatuses = new Set<string>();
          const statusMap = new Map<string, string[]>();
          payload.groups.forEach((g: any) => {
            if (!g?.userId || !Array.isArray(g.statuses) || g.statuses.length === 0) return;
            usersWithStatuses.add(String(g.userId));
            statusMap.set(
              String(g.userId),
              g.statuses.map((s: any) => String(s.id))
            );
          });
          setActiveStatusUsers(usersWithStatuses);
          setUserStatusMap(statusMap);
        }
      } catch {
        /* non-blocking */
      }
    };

    const fetchViewedStatuses = async () => {
      const { data, error } = await supabase
        .from('status_views')
        .select('status_id')
        .eq('viewer_id', user.id);

      if (!error && data) {
        const viewed = new Set<string>();
        data.forEach(v => viewed.add(v.status_id));
        setViewedStatuses(viewed);
      }
    };

    if (activeTab === 'live') return;

    fetchGlobalStatuses();
    fetchViewedStatuses();

    let statusesChannel: any = null;
    let statusDebounceTimer: ReturnType<typeof setTimeout> | null = null;
    try {
      const uniqueStatusesChannel = `global-status-updates-${user.id}`;
      statusesChannel = supabase.channel(uniqueStatusesChannel)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'statuses' }, () => {
          if (typeof document !== 'undefined' && document.body.dataset.horpalLiveActive === '1') return;
          if (statusDebounceTimer) clearTimeout(statusDebounceTimer);
          statusDebounceTimer = setTimeout(() => {
            statusDebounceTimer = null;
            if (typeof document !== 'undefined' && document.body.dataset.horpalLiveActive === '1') return;
            fetchGlobalStatuses();
          }, 5000);
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'status_views', filter: `viewer_id=eq.${user.id}` }, () => {
          if (typeof document !== 'undefined' && document.body.dataset.horpalLiveActive === '1') return;
          fetchViewedStatuses();
        })
        .subscribe();
    } catch (err) {
      console.warn('Realtime fallback to polling:', err);
    }

    return () => {
      if (statusDebounceTimer) clearTimeout(statusDebounceTimer);
      if (statusesChannel) supabase.removeChannel(statusesChannel);
    };
  }, [user?.id, activeTab === 'live']);

  // Keep exploreUsersRef synced for presence polling without recreating intervals
  useEffect(() => {
    exploreUsersRef.current = exploreUsers;
  }, [exploreUsers]);

  // Global user-scoped incoming messages listener (NEVER unfiltered public.messages!)
  useEffect(() => {
    if (!user?.id) return;
    let channel: any = null;
    try {
      const channelId = `chat-inbox-db-${user.id}`;
      channel = supabase.channel(channelId)
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'messages', filter: `receiver_id=eq.${user.id}` },
          (payload: any) => {
            const msg = payload.new;
            if (!msg) return;
            const otherId = msg.sender_id;
            if (otherId && blockedUserIdsRef.current.has(otherId)) return;

            // Control messages trigger a connection refresh instead of rendering a chat bubble
            if (isConnectionRequestControlMessage(msg.content, msg.message_type)) {
              setRefreshChatsKey((prev) => prev + 1);
              return;
            }

            const activePartner = currentOtherUserRef.current;
            const isFromActivePartner =
              activePartner &&
              !(activePartner as any).isGroup &&
              msg.sender_id === activePartner.id &&
              msg.receiver_id === user.id;

            // Update lastMessageMap preview for the sender row cleanly
            if (otherId) {
              const rawC = String(msg.content || '');
              const cleanPreview = rawC.startsWith('[GIFT:')
                ? rawC.replace(/^\[GIFT:[^\]]+\]\s*/, '🎁 ')
                : rawC.replace(/^\[REPLY:[\s\S]*?\]\n\n/, '');
              const msgTime = new Date(msg.created_at || Date.now()).getTime();
              setLastMessageMap((prev) => ({
                ...prev,
                [otherId]: {
                  text: cleanPreview || (msg.message_type === 'missed_call' ? '📞 Missed call' : 'Media message'),
                  time: msgTime,
                  isFromMe: false,
                },
              }));
            }

            if (isFromActivePartner) {
              setMessages((prev) => {
                if (prev.some((m) => m.id === msg.id)) return prev;
                let parsedText = msg.content || '';
                let parsedMessageType: Message['messageType'] = msg.message_type === 'system' ? 'system' : undefined;
                let parsedGiftName: string | undefined;
                let parsedGiftCost: number | undefined;

                const giftMatch =
                  typeof parsedText === 'string' ? parsedText.match(/^\[GIFT:(.*?):(.*?):(\d+)\](.*)/) : null;
                if (giftMatch) {
                  parsedMessageType = 'gift';
                  parsedGiftName = giftMatch[2];
                  parsedGiftCost = Number(giftMatch[3]);
                  parsedText = `Received a ${parsedGiftName} (+${parsedGiftCost} Coins)`;
                  refreshWallet();
                  window.dispatchEvent(
                    new CustomEvent('gift_received_local', {
                      detail: {
                        giftData: { id: giftMatch[1], name: parsedGiftName, cost: parsedGiftCost, messageId: msg.id },
                        senderId: msg.sender_id,
                        receiverId: user.id,
                      },
                    })
                  );
                }

                const newMessage: Message = {
                  id: msg.id,
                  text: parsedText,
                  sender: 'other',
                  timestamp: new Date(msg.created_at || Date.now()),
                  status: msg.status || 'delivered',
                  reactions: [],
                  imageUrl: msg.image_url,
                  audioUrl: msg.audio_url,
                  isViewOnce: msg.is_view_once,
                  replyToId: msg.reply_to_id,
                  isSystemMessage: msg.message_type === 'system' || msg.is_system_message === true || false,
                  messageType: parsedMessageType,
                  giftName: parsedGiftName,
                  giftCost: parsedGiftCost,
                  systemEventType: msg.system_event_type || null,
                  senderId: msg.sender_id,
                };
                return [...prev, newMessage];
              });
            } else {
              // Lightweight bump unread count for the sender without full chat-list re-fetch storm
              setExploreUsers((prev) =>
                prev.map((u) =>
                  u.id === otherId
                    ? { ...u, unreadCount: (u.unreadCount || 0) + 1, lastMessageTime: Date.now() }
                    : u
                )
              );
            }
          }
        )
        .subscribe();
    } catch (err) {
      console.warn('Realtime fallback to polling:', err);
    }

    return () => {
      if (channel) supabase.removeChannel(channel);
    };
  }, [user?.id]);

  // Active thread-scoped Realtime listener (group room_id INSERTs or DM read-receipt UPDATEs)
  useEffect(() => {
    if (!user?.id || !otherUserProfile?.id || otherUserProfile.id === AI_FRIENDS_BOT_ID) return;
    const activeId = otherUserProfile.id;
    const isGroup = Boolean((otherUserProfile as any).isGroup);
    let threadChannel: any = null;
    try {
      threadChannel = supabase.channel(`active-thread-${activeId}`);
      if (isGroup) {
        threadChannel.on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'messages', filter: `room_id=eq.${activeId}` },
          (payload: any) => {
            const msg = payload.new;
            if (!msg || msg.sender_id === user.id) return;
            if (msg.sender_id && blockedUserIdsRef.current.has(msg.sender_id)) return;
            if (isConnectionRequestControlMessage(msg.content, msg.message_type)) return;

            let senderName: string | undefined;
            let senderAvatar: string | undefined;
            if (msg.message_type !== 'system' && !msg.is_system_message) {
              const member = groupMembers.find((m) => m.user_id === msg.sender_id);
              if (member?.profiles) {
                senderName = member.profiles.full_name || member.profiles.username;
                senderAvatar = member.profiles.avatar_url;
              } else {
                supabase
                  .from('profiles')
                  .select('full_name, username, avatar_url')
                  .eq('id', msg.sender_id)
                  .maybeSingle()
                  .then(({ data: p }) => {
                    if (p) {
                      setMessages((prev) =>
                        prev.map((m) =>
                          m.id === msg.id
                            ? { ...m, senderName: p.full_name || p.username, senderAvatar: p.avatar_url }
                            : m
                        )
                      );
                    }
                  });
              }
            }

            setMessages((prev) => {
              if (prev.some((m) => m.id === msg.id)) return prev;
              return [
                ...prev,
                {
                  id: msg.id,
                  text: msg.content || '',
                  sender: 'other',
                  timestamp: new Date(msg.created_at || Date.now()),
                  status: msg.status || 'delivered',
                  reactions: [],
                  imageUrl: msg.image_url,
                  audioUrl: msg.audio_url,
                  isViewOnce: msg.is_view_once,
                  replyToId: msg.reply_to_id,
                  isSystemMessage: msg.message_type === 'system' || msg.is_system_message === true || false,
                  systemEventType: msg.system_event_type || null,
                  senderName,
                  senderId: msg.sender_id,
                  senderAvatar,
                },
              ];
            });
          }
        );
      } else {
        threadChannel.on(
          'postgres_changes',
          { event: 'UPDATE', schema: 'public', table: 'messages', filter: `sender_id=eq.${user.id}` },
          (payload: any) => {
            const msg = payload.new;
            if (!msg || msg.receiver_id !== activeId) return;
            if (msg.is_read || msg.status === 'read') {
              setMessages((prev) => {
                let changed = false;
                const next = prev.map((m) => {
                  if (m.id === msg.id && m.status !== 'read') {
                    changed = true;
                    return { ...m, status: 'read' as const };
                  }
                  return m;
                });
                return changed ? next : prev;
              });
            }
          }
        );
      }
      threadChannel.subscribe();
    } catch {}

    return () => {
      if (threadChannel) supabase.removeChannel(threadChannel);
    };
  }, [user?.id, otherUserProfile?.id, (otherUserProfile as any)?.isGroup]);

  // Dynamically derive `isOnline` & `last_seen` accurately for Real, AI Persona, and Relay chats
  const currentOtherUserProfile = otherUserProfile ? (() => {
    const liveP = partnerPresenceMap[otherUserProfile.id];
    const personaKind = (otherUserProfile as any).persona_kind;
    const ghost = Boolean(liveP?.ghost_mode || (otherUserProfile as any).ghost_mode || (otherUserProfile as any).ghost_mode_enabled);
    const recentLastSeen = liveP?.last_seen_at || otherUserProfile.last_seen;
    const recentActive =
      !personaKind &&
      recentLastSeen &&
      Date.now() - new Date(recentLastSeen).getTime() <= 2 * 60 * 1000;
    const resolvedOnline =
      otherUserProfile.id === AI_FRIENDS_BOT_ID
        ? true
        : ghost
        ? false
        : liveP
        ? Boolean(liveP.is_online || (!personaKind && onlineUsers.has(otherUserProfile.id)))
        : personaKind
        ? Boolean(otherUserProfile.isOnline)
        : Boolean(onlineUsers.has(otherUserProfile.id) || otherUserProfile.isOnline || recentActive);

    return {
      ...otherUserProfile,
      isOnline: resolvedOnline,
      last_seen: ghost ? null : recentLastSeen,
      ghost_mode: ghost,
    };
  })() : null;

  // Real user Online/Offline heartbeat (focus/visibilitychange/pagehide via sendBeacon)
  // + Non-blocking Pillar 1 Community Pulse heartbeat every 30s (20s atomic DB lock)
  useEffect(() => {
    if (!user?.id) return;
    let accessTokenCache = '';

    const syncToken = async () => {
      try {
        const { data } = await supabase.auth.getSession();
        accessTokenCache = data?.session?.access_token || '';
      } catch {}
    };
    void syncToken();

    const markOnline = () => {
      if (typeof document !== 'undefined' && document.body.dataset.horpalLiveActive === '1') return;
      authFetch('/api/pillar1/presence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isOnline: true }),
      }).catch(() => {});
    };

    const markOfflineBeacon = () => {
      try {
        const payload = JSON.stringify({ isOnline: false, accessToken: accessTokenCache });
        if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
          navigator.sendBeacon(
            '/api/pillar1/presence',
            new Blob([payload], { type: 'application/json' })
          );
        } else {
          fetch('/api/pillar1/presence', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: payload,
            keepalive: true,
          }).catch(() => {});
        }
      } catch {}
    };

    const pingCommunityPulse = () => {
      if (typeof document !== 'undefined') {
        if (document.visibilityState !== 'visible') return;
        if (document.body.dataset.horpalLiveActive === '1') return;
      }
      const now = Date.now();
      if (now - lastPulseAtRef.current < 75_000) return;
      lastPulseAtRef.current = now;
      authFetch('/api/cron/community-pulse?mode=heartbeat', {
        method: 'POST',
        priority: 'low',
      } as RequestInit).catch(() => {});
    };

    markOnline();
    pingCommunityPulse();

    const onlineTimer = setInterval(() => {
      if (typeof document === 'undefined' || (document.visibilityState === 'visible' && document.body.dataset.horpalLiveActive !== '1')) {
        markOnline();
      }
    }, 60_000);

    const pulseTimer = setInterval(pingCommunityPulse, 75_000);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void syncToken();
        markOnline();
        pingCommunityPulse();
      } else {
        markOfflineBeacon();
      }
    };
    const onFocus = () => markOnline();
    const onPageHide = () => markOfflineBeacon();

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);
    window.addEventListener('pagehide', onPageHide);

    return () => {
      clearInterval(onlineTimer);
      clearInterval(pulseTimer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [user?.id]);

  // Schedule a single timeout for the earliest typing expiry instead of a 1-second re-render interval
  useEffect(() => {
    const entries = Object.entries(typingUsers);
    if (entries.length === 0) return;
    const now = Date.now();
    const earliest = Math.min(...entries.map(([, exp]) => exp));
    const waitMs = Math.max(50, earliest - now + 20);
    const t = setTimeout(() => {
      const currentNow = Date.now();
      setTypingUsers((prev) => {
        let changed = false;
        const next: Record<string, number> = {};
        for (const [k, exp] of Object.entries(prev)) {
          if (exp > currentNow) next[k] = exp;
          else changed = true;
        }
        return changed ? next : prev;
      });
    }, waitMs);
    return () => clearTimeout(t);
  }, [typingUsers]);

  // Dedicated `chat:<sortedPair>` Realtime channel for instant typing_start/typing_stop, new_message, messages_read, message_reaction
  useEffect(() => {
    if (!user?.id || !otherUserProfile?.id || (otherUserProfile as any).isGroup || otherUserProfile.id === AI_FRIENDS_BOT_ID) {
      activeChatRoomChannelRef.current = null;
      return;
    }
    const partnerId = otherUserProfile.id;
    const [a, b] = [user.id, partnerId].sort();
    const roomName = `chat:${a}_${b}`;
    let roomChannel: any = null;
    try {
      roomChannel = supabase
        .channel(roomName)
        .on('broadcast', { event: 'typing_start' }, ({ payload }: any) => {
          const senderId = payload?.senderId;
          if (!senderId || senderId === user.id) return;
          const ttlMs = Math.max(3000, Math.min(20000, Number(payload?.durationMs) || 7000));
          setTypingUsers((prev) => ({ ...prev, [senderId]: Date.now() + ttlMs }));
        })
        .on('broadcast', { event: 'typing_stop' }, ({ payload }: any) => {
          const senderId = payload?.senderId;
          if (!senderId || senderId === user.id) return;
          setTypingUsers((prev) => {
            if (!prev[senderId]) return prev;
            const next = { ...prev };
            delete next[senderId];
            return next;
          });
        })
        .on('broadcast', { event: 'messages_read' }, ({ payload }: any) => {
          if (payload?.senderId === user.id || payload?.readerId === partnerId) {
            setMessages((prev) =>
              prev.map((m) => (m.sender === 'user' && m.status !== 'read' ? { ...m, status: 'read' } : m))
            );
          }
        })
        .on('broadcast', { event: 'message_reaction' }, ({ payload }: any) => {
          if (payload?.messageId && payload?.emoji) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === payload.messageId && !m.reactions.includes(payload.emoji)
                  ? { ...m, reactions: [...m.reactions, payload.emoji] }
                  : m
              )
            );
          }
        })
        .on('broadcast', { event: 'new_message' }, ({ payload }: any) => {
          if (!payload || payload.senderId === user.id) return;
          if (payload.senderId && blockedUserIdsRef.current.has(payload.senderId)) return;
          if (payload.senderId !== partnerId) return;
          const rawText = String(payload.content || payload.text || '').trim();
          const msgId = String(payload.messageId || payload.id || '');
          if (!msgId) return;

          // Clear typing indicator the instant the message lands
          setTypingUsers((prev) => {
            if (!prev[partnerId]) return prev;
            const next = { ...prev };
            delete next[partnerId];
            return next;
          });

          if (rawText) {
            let text = rawText;
            let messageType: any = undefined;
            let giftName: string | undefined;
            let giftCost: number | undefined;
            const giftMatch = text.match(/^\[GIFT:(.*?):(.*?):(\d+)\](.*)/);
            if (giftMatch) {
              messageType = 'gift';
              giftName = giftMatch[2];
              giftCost = Number(giftMatch[3]);
              text = `Received a ${giftName} (${giftCost} Coins)`;
            }
            const incoming: Message = {
              id: msgId,
              text,
              sender: 'other',
              timestamp: new Date(payload.created_at || Date.now()),
              reactions: [],
              status: 'delivered',
              imageUrl: payload.imageUrl || payload.image_url,
              audioUrl: payload.audioUrl || payload.audio_url,
              messageType,
              giftName,
              giftCost,
            };
            setMessages((prev) => (prev.some((m) => m.id === msgId) ? prev : [...prev, incoming]));
          } else {
            supabase
              .from('messages')
              .select('*')
              .eq('id', msgId)
              .maybeSingle()
              .then(({ data }) => {
                if (!data) return;
                const incoming: Message = {
                  id: data.id,
                  text: data.content || '',
                  sender: 'other',
                  timestamp: new Date(data.created_at || Date.now()),
                  reactions: [],
                  status: 'delivered',
                  imageUrl: data.image_url,
                  audioUrl: data.audio_url,
                };
                setMessages((prev) =>
                  prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]
                );
              });
          }
        })
        .on('broadcast', { event: 'gift_received' }, ({ payload }: any) => {
          if (!payload || payload.senderId === user.id || payload.receiverId !== user.id) return;
          refreshWallet();
          window.dispatchEvent(
            new CustomEvent('gift_received_local', {
              detail: {
                giftData: {
                  ...(payload.gift_type || {}),
                  messageId: payload.messageId,
                  pendingAnimationId: payload.pendingAnimationId || null,
                  senderName: payload.senderName,
                  senderAvatar: payload.senderAvatar,
                },
                senderId: payload.senderId,
                receiverId: payload.receiverId,
                senderName: payload.senderName,
                senderAvatar: payload.senderAvatar,
                pendingAnimationId: payload.pendingAnimationId || null,
                messageId: payload.messageId || null,
              },
            })
          );
        })
        .subscribe((status) => {
          if (status === 'SUBSCRIBED') {
            activeChatRoomChannelRef.current = roomChannel;
          }
        });
    } catch {}

    return () => {
      if (roomChannel) supabase.removeChannel(roomChannel);
      activeChatRoomChannelRef.current = null;
    };
  }, [user?.id, otherUserProfile?.id, (otherUserProfile as any)?.isGroup]);

  // Lightweight presence & active-thread fallback sync (NO unfiltered public.profiles subscription!)
  useEffect(() => {
    if (!user?.id) return;

    const syncLivePresence = async () => {
      if (typeof document !== 'undefined') {
        if (document.visibilityState !== 'visible') return;
        if (document.body.dataset.horpalLiveActive === '1') return;
      }
      const partnerIds = exploreUsersRef.current
        .filter((u) => u.id && !(u as any).isGroup && u.id !== AI_FRIENDS_BOT_ID && u.id !== SUPPORT_BOT_ID)
        .map((u) => u.id)
        .slice(0, 25);
      const activeId =
        otherUserProfile?.id && !(otherUserProfile as any).isGroup && otherUserProfile.id !== AI_FRIENDS_BOT_ID
          ? otherUserProfile.id
          : '';
      if (partnerIds.length === 0 && !activeId) return;

      try {
        const qs = new URLSearchParams();
        if (partnerIds.length > 0) qs.set('partnerIds', partnerIds.join(','));
        if (activeId) qs.set('activePartnerId', activeId);
        const res = await authFetch(`/api/pillar1/presence?${qs.toString()}`, { priority: 'low' } as RequestInit);
        if (!res.ok) return;
        const data = await res.json();
        if (data?.presence && typeof data.presence === 'object') {
          setPartnerPresenceMap((prev) => {
            let changed = false;
            const next = { ...prev };
            for (const [id, info] of Object.entries<any>(data.presence)) {
              const isOnline = Boolean(info.is_online);
              const lastSeenAt = info.last_seen_at || null;
              const ghostMode = Boolean(info.ghost_mode);
              const old = prev[id];
              if (!old || old.is_online !== isOnline || old.last_seen_at !== lastSeenAt || old.ghost_mode !== ghostMode) {
                next[id] = { is_online: isOnline, last_seen_at: lastSeenAt, ghost_mode: ghostMode };
                changed = true;
              }
            }
            return changed ? next : prev;
          });
          setTypingUsers((prev) => {
            let changed = false;
            const next = { ...prev };
            const now = Date.now();
            for (const [id, info] of Object.entries<any>(data.presence)) {
              if (info.is_typing && info.typing_until) {
                const exp = new Date(info.typing_until).getTime();
                if (exp > now && (!prev[id] || exp > prev[id])) {
                  next[id] = exp;
                  changed = true;
                }
              } else if (info.is_typing === false && next[id]) {
                delete next[id];
                changed = true;
              }
            }
            return changed ? next : prev;
          });
        }

        // Sync active-thread incoming messages & read receipts without manual refresh
        if (activeId && Array.isArray(data?.recentMessages) && data.recentMessages.length > 0) {
          setMessages((prev) => {
            const byId = new Map(prev.map((m) => [m.id, m]));
            let changed = false;
            const appended: Message[] = [];
            for (const r of data.recentMessages) {
              const existing = byId.get(r.id);
              if (existing) {
                const dbStatus = r.is_read || r.status === 'read' ? 'read' : r.status || existing.status;
                if (existing.sender === 'user' && existing.status !== 'read' && dbStatus === 'read') {
                  byId.set(r.id, { ...existing, status: 'read' });
                  changed = true;
                }
                continue;
              }
              if (r.sender_id === activeId) {
                const rawText = String(r.content || '');
                const giftMatch = rawText.match(/^\[GIFT:(.*?):(.*?):(\d+)\](.*)/);
                appended.push({
                  id: r.id,
                  text: giftMatch ? `Received a ${giftMatch[2]} (+${giftMatch[3]} Coins)` : rawText,
                  sender: 'other',
                  timestamp: new Date(r.created_at || Date.now()),
                  status: 'delivered',
                  reactions: [],
                  imageUrl: r.image_url,
                  audioUrl: r.audio_url,
                  replyToId: r.reply_to_id,
                  messageType: giftMatch ? 'gift' : r.message_type === 'system' ? 'system' : undefined,
                  giftName: giftMatch ? giftMatch[2] : undefined,
                  giftCost: giftMatch ? Number(giftMatch[3]) : undefined,
                });
                changed = true;
              }
            }
            if (!changed) return prev;
            const merged = [...Array.from(byId.values()), ...appended];
            return merged.sort((x, y) => x.timestamp.getTime() - y.timestamp.getTime());
          });
        }
      } catch {}
    };

    void syncLivePresence();
    const syncTimer = setInterval(syncLivePresence, otherUserProfile?.id ? 15_000 : 45_000);

    return () => {
      clearInterval(syncTimer);
    };
  }, [user?.id, otherUserProfile?.id]);

  const isGroupAdmin = Boolean(
    isGroupChat && (
      (currentOtherUserProfile as any)?.created_by === user?.id ||
      (currentOtherUserProfile as any)?.owner_id === user?.id ||
      (currentOtherUserProfile as any)?.creator_id === user?.id ||
      groupDetails?.created_by === user?.id ||
      groupDetails?.owner_id === user?.id ||
      groupDetails?.creator_id === user?.id ||
      groupMembers.some(m => (m.user_id === user?.id || m.profiles?.id === user?.id) && (m.role === 'admin' || m.role === 'owner'))
    )
  );

  const isGroupLockedByAdmin = Boolean(
    isGroupChat &&
      (groupDetails?.is_locked === true ||
        (currentOtherUserProfile as any)?.is_locked === true)
  );

  const canSendMessages =
    (isAdmin || !isGroupLockedByAdmin) &&
    (isGroupAdmin ||
      !(
        isGroupLockedByAdmin ||
        groupDetails?.only_admins_can_send ||
        groupDetails?.only_admins_send ||
        groupDetails?.only_admins_message ||
        groupPermissions?.only_admins_can_send ||
        groupPermissions?.onlyAdminsCanSend
      ));

  useEffect(() => {
    if (currentOtherUserProfile === null) {
      const fetchExploreUsers = async () => {
        if (!user) return;

        // Permanently pinned AI Friends chat object (Phase 1)
        const aiFriendsChat: UserProfileDetails = {
          id: AI_FRIENDS_BOT_ID,
          name: 'AI Friends',
          username: 'AI Friends',
          avatarInitials: 'AI',
          avatarUrl: 'https://api.dicebear.com/7.x/bottts/svg?seed=Friend&backgroundColor=d946ef',
          bio: 'Your 24/7 AI Companion — Always here to chat!',
          joinDate: 'Always',
          tier: 'FREE',
          isOnline: true,
          coinsGifted: 0,
          isSelf: false,
          is_bot: true,
          isVerified: true,
          is_verified: true,
          unreadCount: 0,
          lastMessageTime: Number.MAX_SAFE_INTEGER,
        };

        // Purge legacy caches so old random users or other people's groups never leak
        try {
          localStorage.removeItem(`horpal_instant_chat_cache_${user.id}`);
          localStorage.removeItem(`horpal_chat_activity_${user.id}`);
          localStorage.removeItem(`earnmega_clean_chat_cache_v3_${user.id}`);
        } catch (e) {}

        let hasCachedData = false;
        const cleanCacheKey = `horpal_chats_${user.id}`;
        try {
          const cachedChats = localStorage.getItem(cleanCacheKey);
          if (cachedChats) {
            const parsed = JSON.parse(cachedChats);
            if (Array.isArray(parsed) && parsed.length > 0) {
              const sanitized = parsed.filter((c: any) => c && c.id && c.id !== SUPPORT_BOT_ID);
              const withoutBot = sanitized.filter((c: any) => c.id !== AI_FRIENDS_BOT_ID);
              setExploreUsers([aiFriendsChat, ...withoutBot]);
              hasCachedData = true;
            }
          }
        } catch (e) {}

        if (!hasCachedData) {
          setExploreUsers([aiFriendsChat]);
          setIsChatsLoading(true);
        }
        setChatsFetchError(null);

        try {
          // 1. Fetch accepted connections, incoming Love requests, and strictly user-scoped group memberships
          const [
            connectionsResult,
            roomParticipantsRes,
            ownedRoomsRes,
            memberArrayRoomsRes,
            groupMembersRes,
            ownedGroupsRes,
          ] = await Promise.allSettled([
            fetchUserConnectionsAndRequests(user.id),
            supabase
              .from('room_participants')
              .select('room_id, is_deleted, role, rooms ( id, name, avatar_url, description, created_by, created_at, updated_at )')
              .eq('user_id', user.id),
            supabase
              .from('rooms')
              .select('id, name, avatar_url, description, created_by, created_at, updated_at')
              .eq('created_by', user.id),
            supabase
              .from('rooms')
              .select('id, name, avatar_url, description, created_by, created_at, updated_at')
              .contains('member_ids', [user.id]),
            supabase
              .from('group_members')
              .select('group_id, groups ( id, name, created_by, created_at )')
              .eq('user_id', user.id),
            supabase
              .from('groups')
              .select('id, name, created_by, created_at')
              .eq('created_by', user.id),
          ]);

          const connData =
            connectionsResult.status === 'fulfilled'
              ? connectionsResult.value
              : { acceptedUserIds: new Set<string>(), incomingRequests: [], connectionTimestamps: new Map<string, number>() };
          const { acceptedUserIds, incomingRequests: pendingReqs, connectionTimestamps } = connData;
          setIncomingRequests(pendingReqs);

          let localDeletedRooms: string[] = [];
          try {
            localDeletedRooms = JSON.parse(localStorage.getItem(`earnmega_deleted_rooms_${user.id}`) || '[]');
          } catch (e) {}

          // Strictly include ONLY groups where created_by === user.id OR user.id is explicitly a member
          const groupMap = new Map<string, UserProfileDetails>();
          const registerGroupRow = (rawGroup: any, isDeleted?: boolean) => {
            try {
              const room = Array.isArray(rawGroup) ? rawGroup[0] : rawGroup;
              if (!room || !room.id) return;
              if (isDeleted === true || localDeletedRooms.includes(room.id)) return;
              if (room.is_live === true || room.stream_key) return;
              if (groupMap.has(room.id)) return;
              const nameStr = room.name || 'Group Chat';
              const firstChar = nameStr[0] || 'G';
              const secondChar = nameStr[1] || 'R';
              groupMap.set(room.id, {
                id: room.id,
                name: nameStr,
                avatarInitials: (firstChar + secondChar).toUpperCase(),
                avatarUrl: room.avatar_url || room.icon_url || undefined,
                bio: room.description || 'Group Chat',
                joinDate: new Date(room.created_at || Date.now()).toLocaleDateString(),
                tier: 'FREE',
                isOnline: true,
                coinsGifted: 0,
                isSelf: false,
                isGroup: true,
                unreadCount: 0,
                lastMessageTime: new Date(room.updated_at || room.created_at || 0).getTime(),
              });
            } catch (err) {
              console.warn('Failed to parse group row', err);
            }
          };

          if (roomParticipantsRes.status === 'fulfilled' && !roomParticipantsRes.value.error) {
            (roomParticipantsRes.value.data || []).forEach((gm: any) => {
              registerGroupRow(gm?.rooms, gm?.is_deleted);
            });
          }
          if (ownedRoomsRes.status === 'fulfilled' && !ownedRoomsRes.value.error) {
            (ownedRoomsRes.value.data || []).forEach((rm: any) => {
              if (rm?.created_by === user.id) registerGroupRow(rm, false);
            });
          }
          if (memberArrayRoomsRes.status === 'fulfilled' && !memberArrayRoomsRes.value.error) {
            (memberArrayRoomsRes.value.data || []).forEach((rm: any) => {
              registerGroupRow(rm, false);
            });
          }
          if (groupMembersRes.status === 'fulfilled' && !groupMembersRes.value.error) {
            (groupMembersRes.value.data || []).forEach((gm: any) => {
              registerGroupRow(gm?.groups, false);
            });
          }
          if (ownedGroupsRes.status === 'fulfilled' && !ownedGroupsRes.value.error) {
            (ownedGroupsRes.value.data || []).forEach((g: any) => {
              if (g?.created_by === user.id) registerGroupRow(g, false);
            });
          }

          const roomsFormatted = Array.from(groupMap.values());

          // PHASE 1.3: Human 1-on-1 DM chat ONLY appears if there is a mutually accepted connection (`status === 'accepted'`)
          const acceptedIdsArray = Array.from(acceptedUserIds).filter(
            (id) => id && id !== user.id && id !== AI_FRIENDS_BOT_ID && id !== SUPPORT_BOT_ID && !localDeletedRooms.includes(id)
          );

          let formattedProfiles: UserProfileDetails[] = [];
          const statsMap = new Map<string, { unreadCount: number; lastMessageTime: number }>();

          if (acceptedIdsArray.length > 0) {
            const [{ data: acceptedProfiles }, { data: dmMessages }] = await Promise.all([
              supabase
                .from('profiles')
                .select('id, username, full_name, name, avatar_url, bio, created_at, tier, subscription_tier, is_premium, is_vip, is_verified, is_online, last_seen_at, ghost_mode, ghost_mode_enabled, persona_kind, coins_gifted, country, country_name, city, location, vibe, interests, hubs, voice_bio_url, age, date_of_birth')
                .in('id', acceptedIdsArray),
              supabase
                .from('messages')
                .select('id, sender_id, receiver_id, content, message_type, status, is_read, created_at')
                .or(`sender_id.eq.${user.id},receiver_id.eq.${user.id}`)
                .order('created_at', { ascending: false })
                .limit(200),
            ]);

            if (Array.isArray(dmMessages)) {
              const nextLastPreviews: Record<string, { text: string; time: number; isFromMe: boolean }> = {};
              for (const m of dmMessages) {
                if (isConnectionRequestControlMessage(m.content, m.message_type)) continue;
                const partnerId = m.sender_id === user.id ? m.receiver_id : m.sender_id;
                if (!partnerId || !acceptedUserIds.has(partnerId)) continue;
                const msgTime = new Date(m.created_at || 0).getTime();
                const current = statsMap.get(partnerId) || {
                  unreadCount: 0,
                  lastMessageTime: connectionTimestamps.get(partnerId) || 0,
                };
                if (!nextLastPreviews[partnerId] || msgTime > nextLastPreviews[partnerId].time) {
                  const rawC = String(m.content || '');
                  const cleanPreview = rawC.startsWith('[GIFT:')
                    ? rawC.replace(/^\[GIFT:[^\]]+\]\s*/, '🎁 ')
                    : rawC.replace(/^\[REPLY:[\s\S]*?\]\n\n/, '');
                  nextLastPreviews[partnerId] = {
                    text: cleanPreview || (m.message_type === 'missed_call' ? '📞 Missed call' : 'Media message'),
                    time: msgTime,
                    isFromMe: m.sender_id === user.id,
                  };
                }
                if (msgTime > current.lastMessageTime) {
                  current.lastMessageTime = msgTime;
                }
                if (m.receiver_id === user.id && m.sender_id === partnerId && m.is_read === false && m.status !== 'read') {
                  current.unreadCount += 1;
                }
                statsMap.set(partnerId, current);
              }
              setLastMessageMap((prev) => ({ ...prev, ...nextLastPreviews }));
            }

            if (Array.isArray(acceptedProfiles)) {
              const initialPresence: Record<string, { is_online: boolean; last_seen_at: string | null; ghost_mode: boolean }> = {};
              formattedProfiles = acceptedProfiles
                .filter((u: any) => u && u.id && !isLegacyBotProfile(u))
                .map((u: any) => {
                  const displayName = u.username || u.full_name || u.name || 'User';
                  const st = statsMap.get(u.id);
                  const fallbackTime = connectionTimestamps.get(u.id) || new Date(u.updated_at || u.created_at || 0).getTime();
                  const ghost = Boolean(u.ghost_mode || u.ghost_mode_enabled);
                  const lastSeenVal = u.last_seen_at || u.last_seen || null;
                  const recentActive =
                    !u.persona_kind &&
                    lastSeenVal &&
                    Date.now() - new Date(lastSeenVal).getTime() <= 2 * 60 * 1000;
                  const isUserOnline =
                    !ghost &&
                    (u.persona_kind
                      ? Boolean(u.is_online)
                      : Boolean(onlineUsers.has(u.id) || u.is_online || recentActive));

                  initialPresence[u.id] = {
                    is_online: isUserOnline,
                    last_seen_at: ghost ? null : lastSeenVal,
                    ghost_mode: ghost,
                  };

                  return {
                    id: u.id,
                    name: displayName,
                    username: u.username || displayName,
                    avatarInitials: displayName.substring(0, 2).toUpperCase(),
                    avatarUrl: u.avatar_url,
                    bio: u.bio || 'HorPal member',
                    joinDate: u.created_at ? new Date(u.created_at).toLocaleDateString() : 'Unknown',
                    // PHASE 5: Strict real badge verification
                    tier: getRealSubscriptionTier(u),
                    is_premium: isRealPremium(u),
                    is_vip: isRealVip(u),
                    subscription_tier: u.subscription_tier || 'free',
                    isOnline: isUserOnline,
                    last_seen: ghost ? null : lastSeenVal,
                    ghost_mode: ghost,
                    is_bot: Boolean(u.is_bot),
                    persona_kind: u.persona_kind || null,
                    coinsGifted: u.coins_gifted || 0,
                    isSelf: false,
                    unreadCount: st ? st.unreadCount : 0,
                    lastMessageTime: st ? st.lastMessageTime : fallbackTime,
                    isVerified: isRealVerified(u),
                    is_verified: isRealVerified(u),
                    city: u.city || null,
                    country_name: u.country_name || null,
                    vibe: u.vibe || null,
                    interests: Array.isArray(u.interests) ? u.interests : [],
                    hubs: Array.isArray(u.hubs) ? u.hubs : [],
                    voice_bio_url: u.voice_bio_url || null,
                  };
                });
              setPartnerPresenceMap((prev) => ({ ...prev, ...initialPresence }));
            }
          }

          // Combine rooms + accepted human DMs, sorted by newest activity, with AI Friends permanently pinned at index 0
          const humanAndGroups = [...roomsFormatted, ...formattedProfiles].sort(
            (a, b) => (b.lastMessageTime || 0) - (a.lastMessageTime || 0)
          );

          const allUsers: UserProfileDetails[] = [aiFriendsChat, ...humanAndGroups];

          try {
            localStorage.setItem(cleanCacheKey, JSON.stringify(allUsers));
          } catch (e) {}

          setExploreUsers(allUsers);
        } catch (error) {
          console.error('[CHAT LIST ERROR] Failed to fetch conversations:', error);
          setChatsFetchError(error);
          setExploreUsers([aiFriendsChat]);
        } finally {
          setIsChatsLoading(false);
        }
      };
      fetchExploreUsers();
    }
  }, [otherUserProfile?.id, user?.id, refreshChatsKey]);

  useEffect(() => {
    async function fetchMessages() {
      if (!currentOtherUserProfile || !user) return;
      setIsLoadingMessages(true);

      const cached = loadCachedChatMessages(user.id, currentOtherUserProfile.id);
      if (cached.length > 0) {
          setMessages(cached);
      } else {
          setMessages([]); // Clear stale messages if no cache
      }

      try {
        let query = supabase
          .from('messages')
          .select('id, sender_id, receiver_id, room_id, content, message_type, status, is_read, image_url, audio_url, is_view_once, viewed_by, reply_to_id, is_system_message, system_event_type, created_at');

        if (isGroupChat) {
             query = query.or(`room_id.eq.${currentOtherUserProfile.id},receiver_id.eq.${currentOtherUserProfile.id}`);
        } else {
             query = query.or(`and(sender_id.eq.${user.id},receiver_id.eq.${currentOtherUserProfile.id}),and(sender_id.eq.${currentOtherUserProfile.id},receiver_id.eq.${user.id})`);
        }

        query = query.order('created_at', { ascending: false }).limit(60);

        const { data: rawData, error } = await query;
        const data = Array.isArray(rawData) ? [...rawData].reverse() : null;

        if (error) {
          console.error("Failed to fetch messages", error);
          setMessages([]);
          return;
        }

        let currentClearedAt: Date | null = null;
        if (isGroupChat && user) {
            const member = groupMembers.find(m => m.user_id === user.id);
            if (member && member.cleared_at) {
                currentClearedAt = new Date(member.cleared_at);
            }
        }

        if (data && data.length > 0) {
          const isGroupConfigRow = (text?: string | null) => Boolean(text && text.trim().startsWith('[GROUP_CONFIG_JSON]'));
          const formattedMessages: Message[] = data.filter((msg: any) => {
             if (currentClearedAt) {
                 const msgTime = new Date(msg.created_at);
                 if (msgTime < currentClearedAt) return false;
             }
             if (isGroupConfigRow(msg.content || msg.text)) return false;
             if (isConnectionRequestControlMessage(msg.content || msg.text, msg.message_type)) return false;
             return true;
          }).map((msg: any) => {
            let text = msg.content || '';
            let replyToId, replyToSender, replyToText;
            let messageType = msg.message_type === 'system' ? 'system' : undefined;
            let giftName, giftCost;

            const giftMatch = text.match(/^\[GIFT:(.*?):(.*?):(\d+)\](.*)/);
            if (giftMatch) {
               messageType = 'gift';
               giftName = giftMatch[2];
               giftCost = Number(giftMatch[3]);
               text = msg.sender_id === user.id
                 ? `Sent a ${giftName} (${giftCost} Coins)`
                 : `Received a ${giftName} (${giftCost} Coins)`;
            }

            const replyMatch = text.match(/^\[REPLY:(.*?):(user|other):(.*?)\]\n\n/);
            if (replyMatch) {
               replyToId = replyMatch[1];
               // Ensure correct reply sender attribution relative to current viewing user
               replyToSender = replyMatch[2] === (msg.sender_id === user.id ? 'user' : 'other') ? 'user' : 'other';
               replyToText = replyMatch[3];
               text = text.replace(/^\[REPLY:.*?\]\n\n/, '');
            }

            let senderName;
            let senderAvatar;

            if (isGroupChat && msg.sender_id !== user.id && msg.message_type !== 'system' && !msg.is_system_message) {
                const member = groupMembers.find(m => m.user_id === msg.sender_id);
                if (member && member.profiles) {
                    senderName = member.profiles.full_name || member.profiles.username;
                    senderAvatar = member.profiles.avatar_url;
                }
            }

            return {
              id: msg.id,
              text,
              sender: msg.sender_id === user.id ? 'user' : 'other',
              timestamp: new Date(msg.created_at),
              reactions: [],
              status: msg.status || 'read',
              imageUrl: msg.image_url,
              audioUrl: msg.audio_url,
              replyToId,
              replyToSender,
              replyToText,
              isSystemMessage: msg.message_type === 'system' || msg.message_type === 'call_started' || msg.is_system_message === true || false,
              messageType: (msg.message_type === 'call_started' && msg.content?.includes('missed')) ? 'missed_call' : (msg.message_type === 'call_started' ? 'completed_call' : messageType) as any,
              giftName,
              giftCost,
              systemEventType: msg.system_event_type || null,
              senderName,
                            senderId: msg.sender_id,
              senderAvatar,
            };
          });

          // Fetch fallback profiles for group members not in groupMembers state yet
          if (isGroupChat) {
             const missingSenderIds = [...new Set(data
                .filter(msg => msg.sender_id !== user?.id && msg.message_type !== 'system' && !msg.is_system_message)
                .map(msg => msg.sender_id)
                .filter(id => !groupMembers.some(m => m.user_id === id)))];

             if (missingSenderIds.length > 0) {
                 const { data: fallbackProfiles } = await supabase.from('profiles').select('id, full_name, username, avatar_url').in('id', missingSenderIds);
                 if (fallbackProfiles) {
                     formattedMessages.forEach(msg => {
                         if (msg.sender === 'other' && !msg.senderName && missingSenderIds.includes(data.find(d => d.id === msg.id)?.sender_id)) {
                             const p = fallbackProfiles.find(fp => fp.id === data.find(d => d.id === msg.id)?.sender_id);
                             if (p) {
                                 msg.senderName = p.full_name || p.username;
                                 msg.senderAvatar = p.avatar_url;
                             }
                         }
                     });
                 }
             }
          }



          // Load deleted IDs
          let deletedIds: string[] = [];
          try {
             deletedIds = JSON.parse(localStorage.getItem(`horpal_deleted_msgs_${user.id}`) || '[]');
          } catch(e) {}

          // Merge with cache (Deduplicate by ID or identical sender+text within 10s)
          const merged = [...cached];
          formattedMessages.forEach(fm => {
             if (deletedIds.includes(fm.id) || fm.isDeleted) return; // Skip deleted

             const isDuplicate = merged.some(m =>
                 m.id === fm.id ||
                 (m.senderId === fm.senderId && m.text === fm.text && Math.abs(m.timestamp.getTime() - fm.timestamp.getTime()) < 10000)
             );

             if (!isDuplicate) {
                 merged.push(fm);
             }
          });
          merged.sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
          setMessages(merged);
          saveCachedChatMessages(user.id, currentOtherUserProfile.id, merged);

          // Mark unread messages from the other user as read
          const unreadIncomingRows = data.filter(
            msg => msg.sender_id !== user.id && (msg.status !== 'read' || msg.is_read === false)
          );
          const unreadMessageIds = unreadIncomingRows.map(msg => msg.id);

          // Trigger full-screen GiftOverlay animation on receiver's screen upon opening chat if they were offline when gifted
          const unreadGiftRow = [...unreadIncomingRows]
            .reverse()
            .find(msg => typeof msg.content === 'string' && msg.content.startsWith('[GIFT:'));
          if (unreadGiftRow && typeof unreadGiftRow.content === 'string') {
            const gMatch = unreadGiftRow.content.match(/^\[GIFT:(.*?):(.*?):(\d+)\]/);
            if (gMatch) {
              refreshWallet();
              setTimeout(() => {
                window.dispatchEvent(
                  new CustomEvent('gift_received_local', {
                    detail: {
                      giftData: {
                        id: gMatch[1],
                        name: gMatch[2],
                        cost: Number(gMatch[3]) || 10,
                        messageId: unreadGiftRow.id,
                      },
                      senderId: unreadGiftRow.sender_id,
                      receiverId: user.id,
                    },
                  })
                );
              }, 350);
            }
          }

          // Clear local unread badge count unconditionally when opening chat
          localStorage.setItem(`earnmega_last_read_${user.id}_${currentOtherUserProfile.id}`, String(Date.now()));
          setExploreUsers(prev => prev.map(u =>
            u.id === currentOtherUserProfile.id ? { ...u, unreadCount: 0 } : u
          ));

          if (unreadMessageIds.length > 0) {
            await supabase
              .from('messages')
              .update({ status: 'read', is_read: true })
              .in('id', unreadMessageIds);

            // Broadcast read status
            channelRef.current?.send({
               type: 'broadcast',
               event: 'messages_read',
               payload: { readerId: user.id, senderId: currentOtherUserProfile.id }
            });
          }
        } else {
          setMessages([]);
        }
      } catch (e) {
        console.error("Error fetching messages", e);
        setMessages([]);
      } finally {
        setIsLoadingMessages(false);
      }
    }

    fetchMessages();
  }, [currentOtherUserProfile?.id, user?.id]);



  // Block 3: BUMP CHAT HELPER
  const bumpChatToTop = (chatId: string, previewText: string, isIncoming = false) => {
    if (!user) return;
    const now = Date.now();
    const cleanPrev = String(previewText || '').replace(/^\[REPLY:[\s\S]*?\]\n\n/, '');
    setLastMessageMap((prev) => ({
      ...prev,
      [chatId]: { text: cleanPrev || 'Message', time: now, isFromMe: !isIncoming },
    }));
    try {
      const activityKey = 'horpal_chat_activity_' + user.id;
      const activityStr = localStorage.getItem(activityKey);
      const activity = activityStr ? JSON.parse(activityStr) : {};
      activity[chatId] = { text: previewText, timestamp: now };
      localStorage.setItem(activityKey, JSON.stringify(activity));
    } catch(e) {}

    setExploreUsers(prev => {
      const updated = [...prev];
      const idx = updated.findIndex(u => u.id === chatId);
      let userToMove;
      if (idx !== -1) {
        userToMove = updated[idx];
        updated.splice(idx, 1);
      } else {
        // We shouldn't strictly create a blank profile here, but we'll try to find it via profiles if needed later
        // Just return prev for now if not found, since they should exist
        return prev;
      }
      updated.unshift({
        ...userToMove,
        lastMessageTime: now,
        unreadCount: isIncoming && currentOtherUserProfile?.id !== chatId ? (userToMove.unreadCount || 0) + 1 : (userToMove.unreadCount || 0)
      });
      return updated.sort((a, b) => (b.lastMessageTime || 0) - (a.lastMessageTime || 0));
    });
  };


  // Block 2: CACHE HELPERS
  const loadCachedChatMessages = (userId: string, chatId: string): Message[] => {
    try {
      const stored = localStorage.getItem('horpal_chat_msgs_' + userId + '_' + chatId);
      if (stored) {
         const parsed = JSON.parse(stored);
         return parsed.map((m: any) => ({
            ...m,
            timestamp: new Date(m.timestamp)
         }));
      }
    } catch (e) {}
    return [];
  };

  const saveCachedChatMessages = (userId: string, chatId: string, msgs: Message[]) => {
    try {
      // Filter out blobs unless permanent url exists
      const safeMsgs = msgs.map(m => {
        if (m.imageUrl?.startsWith('blob:')) {
           return { ...m, imageUrl: undefined };
        }
        if (m.audioUrl?.startsWith('blob:')) {
           return { ...m, audioUrl: undefined };
        }
        return m;
      });
      // Keep last 100
      localStorage.setItem('horpal_chat_msgs_' + userId + '_' + chatId, JSON.stringify(safeMsgs.slice(-100)));
    } catch (e) {}
  };

  const openProfile = (userProfile: UserProfileDetails) => {
    setSelectedProfile(userProfile);
    setIsProfileOpen(true);
  };

  useEffect(() => {
    if (user?.id && currentOtherUserProfile?.id && messages.length > 0) {
       saveCachedChatMessages(user.id, currentOtherUserProfile.id, messages);
    }
  }, [messages, user?.id, currentOtherUserProfile?.id]);

  const [inputValue, setInputValue] = useState('');
  const [activeReactionId, setActiveReactionId] = useState<string | null>(null);
    const [activeContextMenuId, setActiveContextMenuId] = useState<string | null>(null);
  const [adminDeleteMessageId, setAdminDeleteMessageId] = useState<string | null>(null);
  const [mediaPreviewUrl, setMediaPreviewUrl] = useState<string | null>(null);
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [mediaCaption, setMediaCaption] = useState<string>("");
  const [showSearchBar, setShowSearchBar] = useState(false);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);



  const [replyingTo, setReplyingTo] = useState<Message | null>(null);
  const longPressTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Feature 1, 2, 3 (Pro/Premium): 1-Tap Auto-Translate, AI Wingman Smart Replies, Voice Note Whisper Transcripts
  const [translationsByMsgId, setTranslationsByMsgId] = useState<
    Record<string, { text: string; lang: string }>
  >({});
  const [translatingMsgId, setTranslatingMsgId] = useState<string | null>(null);
  const [audioTranscripts, setAudioTranscripts] = useState<Record<string, string>>({});
  const [transcribingMsgId, setTranscribingMsgId] = useState<string | null>(null);
  const [wingmanChips, setWingmanChips] = useState<
    { style: string; label: string; text: string }[]
  >([]);
  const [loadingWingman, setLoadingWingman] = useState(false);

  useEffect(() => {
    setWingmanChips([]);
  }, [currentOtherUserProfile?.id]);

  const handleTranslateMessage = async (msgId: string, text: string) => {
    if (!text?.trim()) return;
    if (!isPro && !isPremium) {
      openCoinStore({
        initialTab: 'UPGRADES',
        highlightedPlan: 'PRO',
        bannerMessage: '🌐 1-Tap Global Chat Auto-Translator (50+ Languages) is exclusive to Pro & Premium members!',
      });
      return;
    }
    if (translationsByMsgId[msgId]) {
      setTranslationsByMsgId((prev) => {
        const next = { ...prev };
        delete next[msgId];
        return next;
      });
      return;
    }
    setTranslatingMsgId(msgId);
    try {
      const res = await authFetch('/api/pillar1/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, targetLanguage: 'English' }),
      });
      const data = await res.json().catch(() => null);
      if (res.status === 403) {
        openCoinStore({
          initialTab: 'UPGRADES',
          highlightedPlan: 'PRO',
          bannerMessage: '🌐 Upgrade to Pro or Premium to unlock 1-Tap Auto-Translate!',
        });
        return;
      }
      if (!res.ok || !data?.translatedText) {
        toast.error(data?.error || 'Could not translate message right now.');
        return;
      }
      setTranslationsByMsgId((prev) => ({
        ...prev,
        [msgId]: { text: data.translatedText, lang: data.detectedLanguage || 'Auto' },
      }));
    } catch {
      toast.error('Translator is momentarily busy. Please try again.');
    } finally {
      setTranslatingMsgId(null);
    }
  };

  const handleTranscribeAudio = async (msgId: string, audioUrl: string) => {
    if (!audioUrl?.trim()) return;
    if (!isPro && !isPremium) {
      openCoinStore({
        initialTab: 'UPGRADES',
        highlightedPlan: 'PRO',
        bannerMessage: '🎙️ 1-Tap Voice Note Transcripts are exclusive to Pro & Premium members!',
      });
      return;
    }
    if (audioTranscripts[msgId]) {
      setAudioTranscripts((prev) => {
        const next = { ...prev };
        delete next[msgId];
        return next;
      });
      return;
    }
    setTranscribingMsgId(msgId);
    try {
      const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const res = await authFetch('/api/pillar1/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioUrl,
          ...(uuidRe.test(msgId) ? { messageId: msgId } : {}),
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.status === 403) {
        openCoinStore({
          initialTab: 'UPGRADES',
          highlightedPlan: 'PRO',
          bannerMessage: '🎙️ Upgrade to Pro or Premium to read Voice Note Transcripts!',
        });
        return;
      }
      if (!res.ok || !data?.transcript) {
        toast.error(data?.error || 'Could not transcribe voice note.');
        return;
      }
      setAudioTranscripts((prev) => ({ ...prev, [msgId]: data.transcript }));
    } catch {
      toast.error('Voice transcription temporarily unavailable.');
    } finally {
      setTranscribingMsgId(null);
    }
  };

  const handleAskWingman = async () => {
    if (loadingWingman) return;
    if (!isPro && !isPremium) {
      openCoinStore({
        initialTab: 'UPGRADES',
        highlightedPlan: 'PRO',
        bannerMessage: '✨ AI Wingman Smart Replies are exclusive to Pro & Premium members!',
      });
      return;
    }
    setLoadingWingman(true);
    try {
      const recentMessages = messages
        .filter((m) => m.text && m.messageType !== 'gift' && (m as any).messageType !== 'call_log')
        .slice(-4)
        .map((m) => ({
          sender: m.sender === 'user' ? ('me' as const) : ('them' as const),
          text: String(m.text).slice(0, 500),
        }));
      const res = await authFetch('/api/pillar1/wingman', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recentMessages,
          otherName: currentOtherUserProfile?.name || 'friend',
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.status === 403) {
        openCoinStore({
          initialTab: 'UPGRADES',
          highlightedPlan: 'PRO',
          bannerMessage: '✨ Upgrade to Pro or Premium to unlock AI Wingman Smart Replies!',
        });
        return;
      }
      if (!res.ok || !Array.isArray(data?.suggestions)) {
        toast.error(data?.error || 'AI Wingman is momentarily busy.');
        return;
      }
      setWingmanChips(data.suggestions);
    } catch {
      toast.error('Could not reach AI Wingman right now.');
    } finally {
      setLoadingWingman(false);
    }
  };

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    // For broadcast, we must use a shared channel name
    if (!user) return;
    let channel: any = null;
    try {
      channel = supabase.channel(`user_inbox_${user.id}`)
        .on('broadcast', { event: 'gift_received' }, (payload) => {
        const myUid = user.id;
        // SECURITY GATE: Verify the authenticated user matches sender or receiver
        if (myUid !== payload.payload.senderId && myUid !== payload.payload.receiverId) {
          return;
        }

        if (payload.payload.senderId !== myUid) {
          refreshWallet();
          // Trigger local animation via custom event so GiftOverlay picks it up instantly and marks seen
          const customEvent = new CustomEvent('gift_received_local', {
            detail: {
              giftData: {
                ...payload.payload.gift_type,
                messageId: payload.payload.messageId,
                pendingAnimationId: payload.payload.pendingAnimationId || null,
                senderName: payload.payload.senderName,
                senderAvatar: payload.payload.senderAvatar,
              },
              senderId: payload.payload.senderId,
              receiverId: payload.payload.receiverId,
              senderName: payload.payload.senderName,
              senderAvatar: payload.payload.senderAvatar,
              pendingAnimationId: payload.payload.pendingAnimationId || null,
              messageId: payload.payload.messageId || null,
            },
          });
          window.dispatchEvent(customEvent);

          const newMessage: Message = {
            id: payload.payload.messageId || Date.now().toString(),
            text: `Received a ${payload.payload.gift_type.name} (${payload.payload.gift_type.cost} Coins)`,
            sender: 'other',
            timestamp: new Date(),
            reactions: [],
            messageType: 'gift',
            giftName: payload.payload.gift_type.name,
            giftCost: payload.payload.gift_type.cost,
          };

          // Strict Thread Isolation using live ref (zero stale closure!)
          const activePartner = currentOtherUserRef.current;
          const isToMe = payload.payload.receiverId === myUid;
          const isFromOtherToMe = isToMe && payload.payload.senderId === activePartner?.id;
          const isGroupMatch = payload.payload.roomId && activePartner?.id === payload.payload.roomId;

          if (isFromOtherToMe || isGroupMatch) {
             setMessages((prev) => {
               if (prev.some(m => m.id === newMessage.id)) return prev;
               return [...prev, newMessage];
             });
          }
        }
      })
      .on('broadcast', { event: 'new_message' }, async (payload) => {
        if (payload.payload.senderId && blockedUserIdsRef.current.has(payload.payload.senderId)) return;

        const myUid = user.id;
        const activePartner = currentOtherUserRef.current;
        const isToMe = payload.payload.receiverId === myUid;
        const isFromOtherToMe = isToMe && payload.payload.senderId === activePartner?.id;
        const isGroupMatch = payload.payload.roomId && activePartner?.id === payload.payload.roomId;

        // Clear partner typing indicator immediately when their new message lands
        if (payload.payload.senderId && payload.payload.senderId !== myUid) {
          setTypingUsers((prev) => {
            if (!prev[payload.payload.senderId]) return prev;
            const next = { ...prev };
            delete next[payload.payload.senderId];
            return next;
          });
        }

        // Strict isolation check using live currentOtherUserRef (zero refresh needed!)
        if (isFromOtherToMe || isGroupMatch || (isToMe && !activePartner)) {
          // Fetch the message from DB to get full details
          const { data, error } = await supabase
             .from('messages')
             .select('*')
             .eq('id', payload.payload.messageId)
             .single();

          if (!error && data) {
             let text = data.content || data.text || '';
             let replyToId, replyToSender, replyToText;
             let messageType = data.message_type === 'system' ? 'system' : undefined;
             let giftName, giftCost;

             const giftMatch = text.match(/^\[GIFT:(.*?):(.*?):(\d+)\](.*)/);
             if (giftMatch) {
               messageType = 'gift';
               giftName = giftMatch[2];
               giftCost = Number(giftMatch[3]);
               text = `Received a ${giftName} (${giftCost} Coins)`;
             }

             const replyMatch = text.match(/^\[REPLY:(.*?):(user|other):([\s\S]*?)\]\n\n/);
             if (replyMatch) {
               replyToId = replyMatch[1];
               replyToSender = 'other'; // if it's incoming, the original msg was sent by us
               if (replyMatch[2] === 'other') replyToSender = 'user';
               replyToText = replyMatch[3];
               text = text.replace(/^\[REPLY:[\s\S]*?\]\n\n/, '');
             }

             const newMessage: Message = {
               id: data.id,
               text,
               sender: 'other',
               timestamp: new Date(data.created_at),
               reactions: [],
               status: 'delivered',
               imageUrl: data.image_url,
               audioUrl: data.audio_url,
               replyToId,
               replyToSender,
               replyToText,
               messageType: messageType as any,
               giftName,
               giftCost
             };
             setMessages((prev) => {
               if (prev.some(m => m.id === newMessage.id)) return prev;
               return [...prev, newMessage];
             });

             // Bump sender to top in exploreUsers
             const senderIdToUpdate = payload.payload.roomId || payload.payload.senderId;
             if (payload.payload.senderId) {
               setTypingUsers((prev) => {
                 if (!prev[payload.payload.senderId]) return prev;
                 const next = { ...prev };
                 delete next[payload.payload.senderId];
                 return next;
               });
             }
             setExploreUsers(prev => {
               const updated = [...prev];
               const idx = updated.findIndex(u => u.id === senderIdToUpdate);
               if (idx !== -1) {
                 const userToMove = updated[idx];
                 updated.splice(idx, 1);
                 updated.unshift({
                   ...userToMove,
                   lastMessageTime: new Date(data.created_at).getTime(),
                   unreadCount: (currentOtherUserProfile && currentOtherUserProfile.id === senderIdToUpdate) ? 0 : (userToMove.unreadCount || 0) + 1
                 });
               }
               return updated;
             });

             // If we are currently chatting with the sender, mark as read immediately
             if (currentOtherUserProfile && payload.payload.senderId === currentOtherUserProfile.id) {
               await supabase
                 .from('messages')
                 .update({ status: 'read' })
                 .eq('id', data.id);

               channelRef.current?.send({
                 type: 'broadcast',
                 event: 'messages_read',
                 payload: { readerId: currentUserProfile.id, senderId: payload.payload.senderId }
               });
             }
          }
        }
      })
      .on('broadcast', { event: 'messages_read' }, (payload) => {
        // If the other user read our messages, update our local state
        if (payload.payload.senderId === currentUserProfile?.id) {
          setMessages(prev => prev.map(msg =>
            msg.sender === 'user' && msg.status !== 'read'
              ? { ...msg, status: 'read' }
              : msg
          ));
        }
      })
      .on('broadcast', { event: 'delete_message' }, (payload) => {
        // Instantly mark message as deleted to show tombstone
        if (payload.payload.isDeleted) {
          setMessages(prev => prev.map(msg => msg.id === payload.payload.messageId ? { ...msg, isDeleted: true } : msg));

          // Also close lightbox if the deleted message is currently being viewed
          setLightboxMessageId(currentLightboxMessageId => {
             if (currentLightboxMessageId === payload.payload.messageId) {
                 setLightboxImage(null);
                 return null;
             }
             return currentLightboxMessageId;
          });
        } else {
          setMessages(prev => prev.filter(msg => msg.id !== payload.payload.messageId));
        }
      })
      .on('broadcast', { event: 'connection_request' }, (payload) => {
        const reqData = payload?.payload;
        if (!reqData || reqData.receiver_id !== user.id) return;
        toast(`@${reqData.sender_name || 'Someone'} sent you a Love request! ❤️`, { icon: '💌' });
        setRefreshChatsKey(prev => prev + 1);
      })
      .on('broadcast', { event: 'connection_accepted' }, (payload) => {
        const accData = payload?.payload;
        if (!accData) return;
        if (accData.sender_id !== user.id && accData.receiver_id !== user.id) return;
        if (accData.sender_id === user.id) {
          toast.success(
            accData.is_mutual_match
              ? `It's a Match with @${accData.accepter_name || 'Someone'}! 🎉`
              : `@${accData.accepter_name || 'Someone'} accepted your Love request! Tap to chat.`
          );
        }
        setRefreshChatsKey(prev => prev + 1);
      })
      .on('broadcast', { event: 'connection_declined' }, (payload) => {
        const decData = payload?.payload;
        if (!decData) return;
        if (decData.sender_id === user.id || decData.receiver_id === user.id) {
          setRefreshChatsKey(prev => prev + 1);
        }
      })
      .on('broadcast', { event: 'typing' }, (payload) => {
        const tData = payload?.payload;
        const senderId = tData?.senderId;
        if (!senderId) return;
        if (tData?.isTyping) {
          const ttlMs = Math.max(2500, Math.min(12000, Number(tData?.durationMs) || 8500));
          setTypingUsers((prev) => ({ ...prev, [senderId]: Date.now() + ttlMs }));
          setTimeout(() => {
            setTypingUsers((prev) => {
              if (!prev[senderId] || prev[senderId] > Date.now()) return prev;
              const next = { ...prev };
              delete next[senderId];
              return next;
            });
          }, ttlMs + 200);
        } else {
          setTypingUsers((prev) => {
            if (!prev[senderId]) return prev;
            const next = { ...prev };
            delete next[senderId];
            return next;
          });
        }
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          channelRef.current = channel;
        }
      });
    } catch (err) {
      console.warn('Realtime fallback to polling:', err);
    }


  return () => {
      if (channel) supabase.removeChannel(channel);
      channelRef.current = null;
    };
  }, [user?.id, currentUserProfile?.id, setMessages, setExploreUsers]);

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  // Handle outside clicks to close reaction tray & context menu
  useEffect(() => {
    const handleClickOutside = () => {
      setActiveReactionId(null);
      setActiveContextMenuId(null);
    };
    document.addEventListener('click', handleClickOutside);
    return () => {
      document.removeEventListener("click", handleClickOutside);
      document.removeEventListener("scroll", handleClickOutside, true);
    };
  }, []);

  useEffect(() => {
    const handleOpenProfileByUsername = async (e: CustomEvent) => {
       if (e.detail && e.detail.username) {
           const { data } = await supabase.from("profiles").select("*").eq("username", e.detail.username).maybeSingle();
           if (data) {
               openProfile(data);
           }
       }
    };
    window.addEventListener("open_profile_by_username", handleOpenProfileByUsername as EventListener);
    return () => window.removeEventListener("open_profile_by_username", handleOpenProfileByUsername as EventListener);
  }, []);

  const handleUnlockViewOnce = async (message: Message) => {
    if (!user) return;
    try {
      if ((!GOD_MODE && subscriptionTier === 'FREE')) {
        if ((!GOD_MODE && balance < 10)) {
          toast.error("Insufficient coins (Need 10).");
          return;
        }

        const { error: deductError } = GOD_MODE ? { error: null } : await supabase.rpc('deduct_coins', {
          user_id: user.id,
          amount: 10
        });

        if (deductError) throw deductError;
        setBalance(prev => prev - 10);
      }

      if (typeof window !== 'undefined' && navigator.vibrate) {
        navigator.vibrate([100, 50, 100]);
      }
      setShatterEffectId(message.id);

      setTimeout(() => {
        setShatterEffectId(null);
        setLightboxImage(message.imageUrl!);
        setLightboxMessageId(message.id);
      }, 600);
    } catch (err) {
      console.error("Failed to unlock media:", err);
      toast.error("Failed to unlock media");
    }
  };

  const closeLightbox = async () => {
    if (lightboxMessageId && user) {
      const msg = messages.find(m => m.id === lightboxMessageId);
      if (msg && msg.isViewOnce) {
        const newViewedBy = [...(msg.viewedBy || []), user.id];
        setMessages(prev => prev.map(m => m.id === lightboxMessageId ? { ...m, viewedBy: newViewedBy } : m));

        await supabase
          .from('messages')
          .update({ viewed_by: newViewedBy })
          .eq('id', lightboxMessageId);
      }
    }
    setLightboxImage(null);
    setLightboxMessageId(null);
  };

  const handleDeleteForEveryone = async (messageId: string) => {
    try {
      // Soft-delete in DB
      await supabase.from('messages').update({ is_deleted: true }).eq('id', messageId);

      // Update local state to show tombstone
      setMessages(prev => prev.map(msg => msg.id === messageId ? { ...msg, isDeleted: true } : msg));
      setActiveContextMenuId(null);

      // Broadcast deletion tombstone to other user
      channelRef.current?.send({
         type: 'broadcast',
         event: 'delete_message',
         payload: { messageId, senderId: user?.id, isDeleted: true }
      });

      toast.success("Message deleted for everyone");
    } catch (err) {
      console.error("Failed to delete message for everyone", err);
      toast.error("Failed to delete message");
    }
  };

  const handleDeleteForMe = async (messageId: string) => {
    if (!user) return;
    try {
      const msg = messages.find(m => m.id === messageId);
      if (!msg) return;

      const newHiddenFor = [...(msg.hiddenFor || []), user.id];

      await supabase.from('messages').update({ hidden_for: newHiddenFor }).eq('id', messageId);

      // Update local state to hide message completely
      setMessages(prev => prev.map(m => m.id === messageId ? { ...m, hiddenFor: newHiddenFor } : m));
      setActiveContextMenuId(null);

      toast.success("Message deleted for you");
    } catch (err) {
      console.error("Failed to delete message for me", err);
      toast.error("Failed to delete message");
    }
  };

  const handleDeleteGroup = async () => {
    if (!user || !currentOtherUserProfile) return;
    const targetId = currentOtherUserProfile.id;

    try {
      const { error } = await supabase.rpc('delete_group', { room_id_param: targetId });

      if (error) {
        console.warn("[SECURITY] Unauthorized Mutation Attempt Blocked", error);
        toast.error("Failed to delete group. You may not have permission.");
        return;
      }

      console.info("[DB] Mutation Successful - Group deleted");
      toast.success("Group deleted successfully");
      setIsChatMenuOpen(false);
      setAppTab('chats');
    } catch (err) {
      console.warn("[SECURITY] Unauthorized Mutation Attempt Blocked", err);
      toast.error("An error occurred while deleting the group.");
    }
  };


  const handleForwardMessage = async (receiverIds: string[]) => {
    if (!messageToForward || !user) return;

    const content = typeof messageToForward.text === 'string' ? `[FORWARDED]\n${messageToForward.text}` : typeof (messageToForward as any)?.content === 'string' ? `[FORWARDED]\n${(messageToForward as any).content}` : '';

    try {
      for (const receiverId of receiverIds) {
        const msgId = uuidv4();
        await supabase.from('messages').insert({
          id: msgId,
          sender_id: user.id,
          receiver_id: receiverId,
          content,
          image_url: messageToForward.imageUrl || null,
          audio_url: messageToForward.audioUrl || null,
          is_view_once: messageToForward.isViewOnce || false,
          status: 'sent'
        });

        channelRef.current?.send({
          type: 'broadcast',
          event: 'new_message',
          payload: { messageId: msgId, senderId: user.id, receiverId }
        });

        if (receiverId === currentOtherUserProfile?.id) {
           const optimisticMessage: Message = {
              id: msgId,
              text: content,
              sender: 'user',
              timestamp: new Date(),
              status: 'sent',
              reactions: [],
              imageUrl: messageToForward.imageUrl,
              audioUrl: messageToForward.audioUrl,
              isViewOnce: messageToForward.isViewOnce,
           };
           setMessages(prev => [...prev, optimisticMessage]);
        }
      }
      toast.success("Message forwarded!");
    } catch (err) {
      console.error("Failed to forward:", err);
      toast.error("Failed to forward message");
    } finally {
      setMessageToForward(null);
    }
  };

  const handleSendMessage = async (e?: React.FormEvent, overrideText?: string) => {
    e?.preventDefault();
    const rawOutgoing = typeof overrideText === 'string' ? overrideText.trim() : inputValue.trim();
    if (!rawOutgoing || !user || !currentOtherUserProfile) return;

    if (!canSendMessages) {
       toast.error('Only admins can send messages to this group.');
       return;
    }

    let textContent = rawOutgoing;

    // Format reply prefix if replying
    let finalContentToSave = textContent;
    if (replyingTo) {
       const replyText = typeof replyingTo.text === 'string' ? replyingTo.text : typeof (replyingTo as any)?.content === 'string' ? (replyingTo as any).content : '';
       finalContentToSave = `[REPLY:${replyingTo.id}:${replyingTo.sender}:${replyText.substring(0, 50).replace(/\[REPLY:[\s\S]*?\]\n\n/g, '')}]` + "\n\n" + textContent;
    }

    setInputValue('');
    if (myTypingStopTimerRef.current) {
      clearTimeout(myTypingStopTimerRef.current);
      myTypingStopTimerRef.current = null;
    }
    if (!(currentOtherUserProfile as any).isGroup && !isLegacyBotProfile(currentOtherUserProfile)) {
      broadcastMyTyping(currentOtherUserProfile.id, false);
    }
    const currentReplyingTo = replyingTo;
    setReplyingTo(null);

    const optimisticMessage: Message = {
      id: uuidv4(),
      text: textContent,
      sender: 'user',
      timestamp: new Date(),
      status: 'sending',
      reactions: [],
      replyToId: currentReplyingTo?.id,
      replyToText: typeof currentReplyingTo?.text === 'string' ? currentReplyingTo.text.replace(/\[REPLY:[\s\S]*?\]\n\n/g, '') : typeof (currentReplyingTo as any)?.content === 'string' ? (currentReplyingTo as any).content.replace(/\[REPLY:[\s\S]*?\]\n\n/g, '') : '',
      replyToSender: currentReplyingTo?.sender,
    };

    setMessages((prev) => [...prev, optimisticMessage]);

    try {
      let finalChatId = undefined;
      if (!(currentOtherUserProfile as any).isGroup) {
         const dmKey = getCanonicalDmKey(user.id, currentOtherUserProfile.id);
         const { data: existingChat } = await supabase.from('chats')
            .select('id')
            .or(`id.eq.${dmKey},and(user1_id.eq.${user.id},user2_id.eq.${currentOtherUserProfile.id}),and(user1_id.eq.${currentOtherUserProfile.id},user2_id.eq.${user.id})`)
            .maybeSingle();

         if (!existingChat) {
            await supabase.from('chats').insert({
               id: dmKey,
               user1_id: user.id,
               user2_id: currentOtherUserProfile.id,
               updated_at: new Date().toISOString()
            });
         } else {
            // Update updated_at of existing chat
            await supabase.from('chats').update({ updated_at: new Date().toISOString() }).eq('id', existingChat.id);
         }
         finalChatId = existingChat ? existingChat.id : dmKey;
      }

      const isGroup = Boolean((currentOtherUserProfile as any)?.isGroup || (currentOtherUserProfile as any)?.is_group);

      const coreInsertData: Record<string, any> = {
          id: optimisticMessage.id,
          sender_id: user.id,
          content: finalContentToSave,
      };

      if (isGroup) {
          coreInsertData.room_id = currentOtherUserProfile.id;
      } else {
          coreInsertData.receiver_id = currentOtherUserProfile.id;
      }

      let { data, error } = await supabase
        .from('messages')
        .insert(coreInsertData)
        .select()
        .single();

      if (error) {
        if ((error as any).code === '42501') {
          setMessages((prev) => prev.filter((m) => m.id !== optimisticMessage.id));
          toast.error('You cannot message this account (safe-space or block restriction).');
          return;
        }
        // Retry without client-generated id
        const minimalPayload: Record<string, any> = {
          sender_id: user.id,
          content: finalContentToSave,
          ...(isGroup ? { room_id: currentOtherUserProfile.id } : { receiver_id: currentOtherUserProfile.id })
        };
        const retry = await supabase.from('messages').insert(minimalPayload).select().single();
        data = retry.data;
        error = retry.error;
        if (error && (error as any).code === '42501') {
          setMessages((prev) => prev.filter((m) => m.id !== optimisticMessage.id));
          toast.error('You cannot message this account (safe-space or block restriction).');
          return;
        }
        // Don't throw error to prevent message wiping!
        if (error) console.error("Failed to insert message:", error);
      }

      bumpChatToTop(currentOtherUserProfile.id, finalContentToSave, false);

      if (!(currentOtherUserProfile as any).isGroup && !isLegacyBotProfile(currentOtherUserProfile)) {
         await insertScopedNotification({
           recipientId: currentOtherUserProfile.id,
           senderId: user.id,
           type: 'MESSAGE',
           message: `New message: ${finalContentToSave.substring(0, 50)}`,
         });
      }

      // Dynamically set status based on recipient's online state
      const nextStatus = currentOtherUserProfile.isOnline ? 'delivered' : 'sent';
      setMessages((prev) =>
        prev.map((msg) =>
          msg.id === optimisticMessage.id ? { ...msg, status: nextStatus } : msg
        )
      );

      // Bump current chat to top
      setExploreUsers(prev => {
         const updated = [...prev];
         const idx = updated.findIndex(u => u.id === currentOtherUserProfile.id);
         if (idx !== -1) {
            const userToMove = updated[idx];
            updated.splice(idx, 1);
            updated.unshift({
               ...userToMove,
               lastMessageTime: new Date().getTime()
            });
         }
         return updated;
      });

      // Notify recipient via channel to trigger read receipts or notification
      const targetId = (currentOtherUserProfile as any).isGroup ? currentOtherUserProfile.id : currentOtherUserProfile.id;
      if (targetId) {
        try {
          if (!(currentOtherUserProfile as any).isGroup && !isLegacyBotProfile(currentOtherUserProfile) && targetId !== user.id) {
            authFetch('/api/push/event', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                type: 'message',
                recipientId: targetId,
                previewText: finalContentToSave ? finalContentToSave.slice(0, 140) : 'Sent you a message',
              }),
            }).catch(() => {});
            authFetch('/api/pillar1/persona/nudge', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                event: 'dm',
                targetId,
                messageId: optimisticMessage.id,
                content: finalContentToSave,
              }),
            }).catch(() => {});
            // Feature 2: Update Chat Streak & auto-apply Streak Freeze Shield if 1 day missed
            authFetch('/api/pillar1/streaks', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ action: 'touch', partnerId: targetId }),
            })
              .then((r) => r.json())
              .then((sData) => {
                if (sData?.success && typeof sData.streakDays === 'number') {
                  setChatStreaksMap((prev) => ({
                    ...prev,
                    [targetId]: {
                      streakDays: sData.streakDays,
                      atRisk: false,
                      freezeShieldsUsed: Number(sData.freezeShieldsUsed || 0),
                    },
                  }));
                  if (sData.freezeUsed) {
                    setStreakFreezesRemaining((n) => Math.max(0, n - 1));
                    toast.success(
                      `🛡️ Your Streak Freeze saved your ${sData.streakDays}-day streak with ${currentOtherUserProfile.name || 'your friend'}!`,
                      { duration: 5000 }
                    );
                  }
                }
              })
              .catch(() => {});
          }
          const tempChannel = supabase.channel(`user_inbox_${targetId}`);
          tempChannel.subscribe((status) => {
              if (status === 'SUBSCRIBED') {
                  tempChannel.send({
                      type: 'broadcast',
                      event: 'new_message',
                      payload: {
                          messageId: optimisticMessage.id,
                          senderId: user.id,
                          receiverId: (currentOtherUserProfile as any).isGroup ? null : targetId,
                          roomId: (currentOtherUserProfile as any).isGroup ? targetId : undefined
                      }
                  });
                  setTimeout(() => {
                    if (targetId !== user.id) supabase.removeChannel(tempChannel);
                  }, 1000);
              }
          });
        } catch (err) {
          console.warn('Realtime fallback to polling:', err);
        }
      }

      if (isLegacyBotProfile(currentOtherUserProfile)) {
        try {
          const pastMessagesForAI = messages.slice(-10).map(m => ({
            role: m.sender === 'user' ? 'user' : 'assistant',
            content: m.text
          }));
          pastMessagesForAI.push({ role: 'user', content: finalContentToSave });

          const res = await fetch('/api/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              messages: pastMessagesForAI,
              userId: user.id,
              botId: currentOtherUserProfile.id,
              botType: 'ai_friend'
            })
          });
          const data = await res.json();

          if (data.reply) {
            const aiMessageId = uuidv4();
            const aiMessage: Message = {
              id: aiMessageId,
              text: data.reply,
              sender: 'other',
              timestamp: new Date(),
              status: 'delivered',
              reactions: []
            };
            setMessages(prev => [...prev, aiMessage]);

            // Bump bot to top
            setExploreUsers(prev => {
               const updated = [...prev];
               const idx = updated.findIndex(u => u.id === currentOtherUserProfile.id);
               if (idx !== -1) {
                  const userToMove = updated[idx];
                  updated.splice(idx, 1);
                  updated.unshift({
                     ...userToMove,
                     lastMessageTime: new Date().getTime()
                  });
               }
               return updated;
            });
          }
        } catch (e) {
          console.error("Failed to call AI endpoint", e);
        }
      }

    } catch (error) {
      console.error('Failed to send message:', error);
      // Keep optimistic message in UI for permanent cache, do NOT filter out
      setMessages((prev) => prev.map((msg) => msg.id === optimisticMessage.id ? { ...msg, status: 'sent' } : msg));
      toast.error('Network issue, message saved locally.');
    }
  };

    // Create isVideoMessage helper
  const isVideoMessage = (msg: Message) => {
    if (msg.mediaType === 'video') return true;
    if (msg.imageUrl && /\.(mp4|webm|ogg|mov|m4v|mkv)(\?.*|#.*)?$/i.test(msg.imageUrl)) return true;
    return false;
  };

  const handleMediaClick = () => {
    return true;
  };

  const handleCameraClick = () => {
    fileInputRef.current?.click();
  };

  const handleGiftSent = (giftData: any) => {
    // We will let the GiftOverlay listen to 'public:notifications' for local animation to avoid duplicate
    // But memory specifies we need to use broadcast for real-time. We'll fire both or rely on the broadcast.
    // The instruction: "Ensure the sendGift bypass instantly fires channel.send({ type: 'broadcast', event: 'gift_received', payload: { gift_type: selectedGift } })"

    // We update the active gift for the current user using the overlay which can be triggered by custom event or state if needed.
    // The memory states: "The receiver's screen MUST instantly mount the exact same React.createPortal 3D animation"
    // We will just do the broadcast.

    const newMessage: Message = {
      id: giftData.messageId || Date.now().toString(),
      text: `Sent a ${giftData.name} (${giftData.cost} Coins)`,
      sender: 'user',
      timestamp: new Date(),
      status: 'sent',
      reactions: [],
      messageType: 'gift',
      giftName: giftData.name,
      giftCost: giftData.cost,
    };
    setMessages((prev) => {
        if (prev.some(m => m.id === newMessage.id)) return prev;
        return [...prev, newMessage];
    });

    // Trigger local animation via custom event for sender
    const customEvent = new CustomEvent('gift_received_local', { detail: { giftData: giftData, senderId: currentUserProfile?.id, receiverId: currentOtherUserProfile?.id, isSender: true } });
    window.dispatchEvent(customEvent);

    // Broadcast gift event via Supabase Realtime using a temporary receiver channel
    if (currentOtherUserProfile?.id) {
      try {
        const tempChannel = supabase.channel(`user_inbox_${currentOtherUserProfile.id}`);
        tempChannel.subscribe((status) => {
          if (status === 'SUBSCRIBED') {
            tempChannel.send({
              type: 'broadcast',
              event: 'gift_received',
              payload: { messageId: newMessage.id, pendingAnimationId: giftData.pendingAnimationId || null, gift_type: giftData, senderId: currentUserProfile?.id, senderName: currentUserProfile?.name, senderAvatar: currentUserProfile?.avatarUrl, receiverId: (currentOtherUserProfile as any).isGroup ? null : currentOtherUserProfile?.id, roomId: (currentOtherUserProfile as any).isGroup ? currentOtherUserProfile?.id : undefined }
            });

            tempChannel.send({
              type: 'broadcast',
              event: 'new_message',
              payload: {
                 messageId: newMessage.id,
                 senderId: user?.id,
                 receiverId: currentOtherUserProfile?.id
              }
            });

            setTimeout(() => {
               if (currentOtherUserProfile.id !== user?.id) {
                 supabase.removeChannel(tempChannel);
               }
            }, 1000);
          }
        });
      } catch (err) {
        console.warn('Realtime fallback to polling:', err);
      }
    }

    // Simulate delivery
    setTimeout(() => {
      setMessages((prev) =>
        prev.map((msg) =>
          msg.id === newMessage.id ? { ...msg, status: 'delivered' } : msg
        )
      );
    }, 1000);
  };

  const toggleRecording = async () => {
    if (isRecording) {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
        mediaRecorderRef.current.stop();
        setIsRecording(false);
      }
    } else {
      // Voice Note paywall: 1 Coin for both Group Chat and 1-on-1 DM
      if (balance < 1) {
        openCoinStore({
          initialTab: 'BUY_COINS',
          bannerMessage: `You need 1 Coin to send a Voice Note in ${isGroupChat ? 'Group Chat' : 'Direct Message'}. Top up now!`,
        });
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const mediaRecorder = new MediaRecorder(stream);
        mediaRecorderRef.current = mediaRecorder;
        audioChunksRef.current = [];

        mediaRecorder.ondataavailable = (event) => {
          if (event.data.size > 0) {
            audioChunksRef.current.push(event.data);
          }
        };

        mediaRecorder.onstop = async () => {
          const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
          stream.getTracks().forEach(track => track.stop()); // Clean up microphone
          await uploadMediaFile(audioBlob, 'audio');
        };

        mediaRecorder.start();
        setIsRecording(true);
      } catch (err) {
        console.error('Error accessing microphone:', err);
        alert('Could not access microphone. Please check permissions.');
      }
    }
  };

  const uploadMediaFile = async (file: File | Blob, type: 'image' | 'audio' | 'video', caption?: string, originalName?: string) => {
    const isGroup = Boolean(
      isGroupChat ||
        (currentOtherUserProfile as any)?.isGroup ||
        (currentOtherUserProfile as any)?.is_group
    );

    // Enforce Pillar 1 Media & Voice Note Paywalls before uploading
    if (type === 'audio') {
      const allowed = await spendCoinsOrPromptStore({
        actionKey: isGroup ? 'GROUP_VOICE_NOTE' : 'DM_VOICE_NOTE',
        actionLabel: isGroup ? 'Send Group Voice Note' : 'Send DM Voice Note',
        requiredCoins: 1,
        allowedTiers: [],
      });
      if (!allowed) return;
    } else if (type === 'image') {
      if (isGroup) {
        // Phase 3.2: Group Chat Image Upload (5 Coins OR Pro/Premium Free)
        const allowed = await spendCoinsOrPromptStore({
          actionKey: 'GROUP_IMAGE_UPLOAD',
          actionLabel: 'Upload Image in Group Chat',
          requiredCoins: 5,
          allowedTiers: ['pro', 'premium'],
        });
        if (!allowed) return;
      } else {
        // Phase 4.4: 1-on-1 DM Photo Upload (2 Coins)
        const allowed = await spendCoinsOrPromptStore({
          actionKey: 'DM_PHOTO_UPLOAD',
          actionLabel: 'Upload Photo in 1-on-1 DM',
          requiredCoins: 2,
          allowedTiers: [],
        });
        if (!allowed) return;
      }
    } else if (type === 'video') {
      if (isGroup) {
        // Phase 3.3: Group Chat Video Upload (10 Coins OR Pro/Premium Free)
        const allowed = await spendCoinsOrPromptStore({
          actionKey: 'GROUP_VIDEO_UPLOAD',
          actionLabel: 'Upload Video in Group Chat',
          requiredCoins: 10,
          allowedTiers: ['pro', 'premium'],
        });
        if (!allowed) return;
      } else {
        // Phase 4.4: 1-on-1 DM Video Upload (5 Coins)
        const allowed = await spendCoinsOrPromptStore({
          actionKey: 'DM_VIDEO_UPLOAD',
          actionLabel: 'Upload Video in 1-on-1 DM',
          requiredCoins: 5,
          allowedTiers: [],
        });
        if (!allowed) return;
      }
    }

    setIsUploading(true);
    try {
      let fileExt = 'jpg';
      if (originalName) {
        fileExt = originalName.split('.').pop() || fileExt;
      } else {
        if (type === 'audio') fileExt = 'webm';
        if (type === 'video') fileExt = 'mp4';
      }
      let fileName = `${uuidv4()}.${fileExt}`;

      const filePath = `${fileName}`;

      let uploadErrorToThrow = null;
      let finalUrl = '';

      const { error: uploadError1 } = await supabase.storage.from('chat-media').upload(filePath, file);
      if (!uploadError1) {
        finalUrl = supabase.storage.from('chat-media').getPublicUrl(filePath).data.publicUrl;
      } else {
         const { error: uploadError2 } = await supabase.storage.from('public-assets').upload('chat-media/' + filePath, file);
         if (!uploadError2) {
             finalUrl = supabase.storage.from('public-assets').getPublicUrl('chat-media/' + filePath).data.publicUrl;
         } else {
             const { error: uploadError3 } = await supabase.storage.from('avatars').upload('chat-media/' + filePath, file);
             if (!uploadError3) {
                 finalUrl = supabase.storage.from('avatars').getPublicUrl('chat-media/' + filePath).data.publicUrl;
             } else {
                 // Try base64 fallback for images
                 if (type === 'image') {
                     finalUrl = await new Promise((resolve) => {
                         const reader = new FileReader();
                         reader.onload = (e) => {
                            const img = new Image();
                            img.onload = () => {
                                const canvas = document.createElement('canvas');
                                const MAX = 900;
                                let w = img.width; let h = img.height;
                                if (w > MAX) { h *= MAX/w; w = MAX; }
                                canvas.width = w; canvas.height = h;
                                canvas.getContext('2d')?.drawImage(img, 0, 0, w, h);
                                resolve(canvas.toDataURL('image/jpeg', 0.72));
                            };
                            img.src = e.target?.result as string;
                         };
                         reader.readAsDataURL(file as Blob);
                     });
                 } else {
                     throw new Error('All storage buckets failed');
                 }
             }
         }
      }

      const publicUrl = finalUrl;

      const msgId = uuidv4();
      const newMessage: Message = {
        id: msgId,
        text: caption || '',
        imageUrl: (type === 'image' || type === 'video') ? finalUrl : undefined,
        audioUrl: type === 'audio' ? finalUrl : undefined,
        sender: 'user',
        timestamp: new Date(),
        status: 'sent',
        reactions: [],
        isViewOnce: type === 'image' ? isViewOnceMode : false,
        viewedBy: [],
      };

      setMessages((prev) => [...prev, newMessage]);

      if (user && currentOtherUserProfile) {
        const isGroup = Boolean(isGroupChat || (currentOtherUserProfile as any)?.isGroup || (currentOtherUserProfile as any)?.is_group);
        const mediaInsert: Record<string, any> = {
           id: newMessage.id,
           sender_id: user.id,
           content: caption || (type === 'video' ? '[VIDEO]' : '[IMAGE]'),
           image_url: type === 'video' ? publicUrl + '#video' : (type === 'image' ? publicUrl : null),
           audio_url: type === 'audio' ? publicUrl : null,
           ...(isGroup ? { room_id: currentOtherUserProfile.id } : { receiver_id: currentOtherUserProfile.id })
        };

        let { error: mediaErr } = await supabase.from('messages').insert(mediaInsert);
        if (mediaErr && mediaErr.message?.includes('image_url')) {
           // Fallback to encode in content
           mediaInsert.content = `[MEDIA_URL:${publicUrl}]${caption || ''}`;
           mediaInsert.image_url = null;
           mediaInsert.audio_url = null;
           await supabase.from('messages').insert(mediaInsert);
        }
        bumpChatToTop(currentOtherUserProfile.id, mediaInsert.content || 'Media message', false);

        channelRef.current?.send({
           type: 'broadcast',
           event: 'new_message',
           payload: {
             messageId: msgId,
             id: msgId,
             senderId: user.id,
             senderName: currentUserProfile?.name,
             senderAvatar: currentUserProfile?.avatarUrl,
             receiverId: isGroupChat ? null : currentOtherUserProfile.id,
             roomId: isGroupChat ? currentOtherUserProfile.id : null,
             content: caption || '',
             imageUrl: (type === 'image' || type === 'video') ? finalUrl : undefined,
             audioUrl: type === 'audio' ? finalUrl : undefined,
             createdAt: new Date().toISOString()
           }
        });
      }

      setTimeout(() => {
        setMessages((prev) =>
          prev.map((msg) =>
            msg.id === msgId ? { ...msg, status: 'delivered' } : msg
          )
        );
      }, 1000);
    } catch (error) {
      console.error(`Error uploading ${type}:`, error);
      toast.error('Failed to upload file');
    } finally {
      setIsUploading(false);
      setIsViewOnceMode(false); // Reset toggle after upload
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 50 * 1024 * 1024) {
      toast.error('File must be under 50MB');
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      return;
    }

    if (fileInputRef.current) fileInputRef.current.value = '';
    await uploadMediaFile(file, file.type.startsWith('video/') ? 'video' : 'image', file.name);
  };

  const handleMediaSend = async () => {
     if (!mediaFile) return;
     setIsUploading(true);
     const isVideo = typeof mediaFile.type === 'string' && (mediaFile.type.startsWith('video/') || /\.(mp4|mov|webm|mkv|m4v|avi)$/i.test(mediaFile.name));
     await uploadMediaFile(mediaFile, isVideo ? 'video' : 'image', mediaCaption, mediaFile.name);
     setIsUploading(false);
     cancelMediaPreview();
  };

  const cancelMediaPreview = () => {
     setMediaPreviewUrl(null);
     setMediaFile(null);
     setMediaCaption('');
  };

  const handleAvatarProfileClick = async (userId: string) => {
    if (!userId) return;
    try {
      const { data, error } = await supabase.from("profiles").select("*").eq("id", userId).single();
      if (data && !error) {
        setInspectingRequest(null);
        openProfile({
          id: data.id,
          name: data.username || data.full_name || "User",
          avatarInitials: (data.username || data.full_name || "U").substring(0, 2).toUpperCase(),
          avatarUrl: data.avatar_url,
          bio: data.bio || "HorPal member",
          tier: getRealSubscriptionTier(data),
          is_premium: isRealPremium(data),
          is_vip: isRealVip(data),
          subscription_tier: data.subscription_tier || 'free',
          isVerified: isRealVerified(data),
          is_verified: isRealVerified(data),
          ...data
        });
      }
    } catch (err) {
      console.error("Failed to load profile", err);
    }
  };

  const handleReaction = (messageId: string, emoji: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setMessages((prev) =>
      prev.map((msg) => {
        if (msg.id === messageId) {
          const hasReaction = msg.reactions.includes(emoji);
          return {
            ...msg,
            reactions: hasReaction
              ? msg.reactions.filter((r) => r !== emoji)
              : [...msg.reactions, emoji],
          };
        }
        return msg;
      })
    );
    setActiveReactionId(null);
  };

  const formatTime = (date: Date) => {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  const renderStatus = (status?: 'sending' | 'sent' | 'delivered' | 'read') => {
    if (!status) return null;

  return (
      <motion.span
        initial={{ opacity: 0, scale: 0.8 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ type: 'spring', stiffness: 300, damping: 20 }}
        className="ml-1 flex items-center shrink-0"
      >
        {status === 'sending' && <Clock size={12} className="text-gray-400 drop-shadow-sm opacity-70" />}
        {status === 'sent' && <Check size={14} className="text-gray-400 drop-shadow-sm" />}
        {status === 'delivered' && <CheckCheck size={14} className="text-gray-400 drop-shadow-sm" />}
        {status === 'read' && <CheckCheck size={14} className="text-blue-500 drop-shadow-[0_0_8px_rgba(59,130,246,0.6)]" />}
      </motion.span>
    );
  };


  // Helper to determine ring class based on status
  const getStatusRingClass = (userId: string) => {
    if (!activeStatusUsers.has(userId)) return '';
    const userStatuses = userStatusMap.get(userId) || [];
    if (userStatuses.length === 0) return '';

    // Check if ALL statuses are viewed
    const allViewed = userStatuses.every(id => viewedStatuses.has(id));
    return allViewed ? 'status-ring-viewed' : 'status-ring-active';
  };

  const openStatusViewer = async (groupId: string, statuses: any[], profile: any) => {
    // If called from ChatList with empty statuses, fetch normalized chat-list statuses from server
    if (!statuses || statuses.length === 0) {
      try {
        const res = await authFetch('/api/pillar1/statuses', { method: 'GET' });
        const payload = await res.json().catch(() => null);
        if (res.ok && payload?.success && Array.isArray(payload.groups)) {
          const match = payload.groups.find((g: any) => String(g.userId) === String(groupId));
          if (match && Array.isArray(match.statuses) && match.statuses.length > 0) {
            setViewingStatuses({ groupId, statuses: match.statuses, profile: match.profile || profile });
            return;
          }
        }
        const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
        const { data, error } = await supabase
          .from('statuses')
          .select('*')
          .eq('user_id', groupId)
          .gt('created_at', twentyFourHoursAgo)
          .order('created_at', { ascending: true });

        if (data && !error && data.length > 0) {
          const normalized = data.map((s: any) => ({
            ...s,
            userId: s.user_id,
            username: profile?.username || profile?.name || 'Member',
            avatarUrl: profile?.avatar_url || profile?.avatarUrl || '',
            mediaUrl: s.media_url,
            mediaType: s.media_type || (s.media_url ? 'image' : 'text'),
            backgroundGradient: s.background_gradient || undefined,
            caption: s.caption || s.text_content || '',
            textContent: s.text_content || s.caption || '',
            isOwner: s.user_id === user?.id,
          }));
          setViewingStatuses({ groupId, statuses: normalized, profile });
        }
      } catch (err) {
        console.error('Failed to fetch statuses for viewer', err);
      }
    } else {
      setViewingStatuses({ groupId, statuses, profile });
    }
  };

  const handleStatusClick = async (
    groupId: string,
    statuses: any[],
    profile: any,
    opts?: { alreadyUnlocked?: boolean }
  ) => {
    // 1. Own status, Pro/Premium plans, or already server-unlocked statuses open FREE with 0 coins & zero modal
    if (!user?.id || groupId === user.id || isPro || isPremium || opts?.alreadyUnlocked) {
      await openStatusViewer(groupId, statuses, profile);
      return;
    }

    // 2. Free plan user clicking from ChatList: check server unlock status first so we never double-charge
    try {
      const feedRes = await authFetch('/api/pillar1/statuses', { method: 'GET' });
      const feedJson = await feedRes.json().catch(() => null);
      if (feedRes.ok && feedJson?.success) {
        const unlockedOwners: string[] = Array.isArray(feedJson.unlockedOwnerIds)
          ? feedJson.unlockedOwnerIds.map(String)
          : [];
        if (feedJson.isFreeUnlimited || unlockedOwners.includes(String(groupId))) {
          await openStatusViewer(groupId, statuses, profile);
          return;
        }
      }
    } catch {
      /* proceed to paywall choice */
    }

    // 3. Free plan gate: sleek dual-CTA modal (10 Coins OR Go Pro — Free Unlimited Statuses, Live & AI Profile)
    const creatorName = profile?.username || profile?.name || 'Member';
    await spendCoinsOrPromptStore({
      actionCode: 'STATUS_VIEW',
      actionName: `Unlock @${creatorName}'s Status`,
      requiredCoins: 10,
      bypassTiers: ['pro', 'premium'],
      showPaywallModal: true,
      paywallModalConfig: {
        title: `Unlock @${creatorName}'s Status`,
        subtitle:
          'Free plan users unlock statuses for 10 Coins. Go Pro for FREE unlimited Statuses, Live & AI Profile!',
        payButtonLabel: 'Unlock for 10 Coins',
        upgradeButtonLabel: 'Go Pro — Free Unlimited Statuses, Live & AI Profile',
        highlightPlan: 'PRO',
      },
      onSuccess: async () => {
        await openStatusViewer(groupId, statuses, profile);
      },
    });
  };

  const lastIncomingGiftHint = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.sender === 'other' && m.messageType !== 'gift') {
        return detectIncomingGiftHint(
          m.text,
          (currentUserProfile as any)?.age_tier === 'teen'
        );
      }
    }
    return null;
  }, [messages, (currentUserProfile as any)?.age_tier]);

  if (needsVerification) {
      return <FacialVerification onComplete={() => { setNeedsVerification(false); fetchCurrentUserProfile(); }} />;
  }

  if (!currentOtherUserProfile) {

  return (
      <AppShell
        activeTab={activeTab}
        setActiveTab={handleTabChange}
        coinBalance={balance}
        unreadCount={0}
        onOpenStore={() => {
          setStoreTab('BUY_COINS');
          setIsStoreOpen(true);
        }}
      >
        <div className="flex flex-col h-full w-full max-w-full min-w-0 overflow-x-hidden box-border font-sans text-gray-100 selection:bg-purple-500/30 relative">
          <div className="relative z-10 flex flex-col h-full w-full max-w-full min-w-0 overflow-x-hidden">

            <main className="flex-1 w-full max-w-full min-w-0 overflow-y-auto overflow-x-hidden relative z-10">
              {activeTab === 'explore' && (
                <ExploreFeed
                   onStartChat={(u) => {
                      if ((currentUserProfile as any)?.isVerified === false) {
                          setShowVerificationGateModal(true);
                          return;
                      }
                      setRefreshChatsKey(prev => prev + 1);
                      setOtherUserProfile(u);
                      setAppTab('chats');
                   }}
                   currentUserProfile={currentUserProfile}
                   onOpenAiProfile={() => setShowAiProfileModal(true)}
                />
              )}

              {activeTab === 'find' && (
                <DiscoveryContainer
                  onStartChat={(u, initialIcebreaker) => {
                    const pStatus = (currentUserProfile as any)?.face_verification_status;
                    if (
                      (currentUserProfile as any)?.isVerified === false &&
                      pStatus !== 'pending_review' &&
                      pStatus !== 'verified'
                    ) {
                        setShowVerificationGateModal(true);
                        return;
                    }
                    setRefreshChatsKey(prev => prev + 1);
                    setOtherUserProfile(u);
                    if (initialIcebreaker) {
                      setInputValue(initialIcebreaker);
                    }
                    setAppTab('chats');
                    setIsDrawerOpen(false);
                  }}
                />
              )}

            {activeTab === 'chats' && (
              <div className={`h-full w-full max-w-full min-w-0 overflow-x-hidden box-border relative ${ currentOtherUserProfile ? 'hidden md:block md:w-1/3 border-r border-white/5' : 'flex w-full'}`}>
                <ChatList
                  exploreUsers={exploreUsers}
                  chats={exploreUsers}
                  setChats={setExploreUsers}
                  getStatusRingClass={getStatusRingClass}
                  currentUserProfile={currentUserProfile}
                  setShowVerificationGateModal={setShowVerificationGateModal}
                  setOtherUserProfile={setOtherUserProfile}
                  isLoading={isChatsLoading}
                  fetchError={chatsFetchError}
                  onStatusClick={handleStatusClick}
                  activeStatusUsers={activeStatusUsers}
                  userStatusMap={userStatusMap}
                  blockedUserIds={blockedUserIdsRef.current}
                  incomingRequests={incomingRequests}
                  onAcceptRequest={handleAcceptConnectionRequest}
                  onDeclineRequest={handleDeclineConnectionRequest}
                  onInspectRequesterProfile={handleInspectRequesterProfile}
                  typingUsers={typingUsers}
                  partnerPresenceMap={partnerPresenceMap}
                  lastMessageMap={lastMessageMap}
                />
                <button
                   onClick={() => {
                     setIsGroupModalOpen(true);
                   }}
                   className="absolute bottom-6 right-6 w-14 h-14 bg-amber-500 hover:bg-amber-400 text-black shadow-[0_0_15px_rgba(245,158,11,0.4)] rounded-full flex items-center justify-center transition-all z-[9999] touch-manipulation cursor-pointer pointer-events-auto"
                >
                   <Users size={24} />
                </button>
              </div>
            )}

            {activeTab === 'status' && (
              <StatusTab
                onStatusClick={handleStatusClick}
                currentUserProfile={currentUserProfile}
                onOpenAiProfile={() => setShowAiProfileModal(true)}
              />
            )}

            <AnimatePresence>
              {activeTab === 'live' && (
                <LiveArena onClose={() => setAppTab('explore')} />
              )}
            </AnimatePresence>

            {activeTab === 'profile' && currentUserProfile && (
              <MyProfileView
                profile={currentUserProfile}
                onProfileUpdated={() => {
                  void fetchCurrentUserProfile();
                }}
                onEditClick={() => {
                  setIsDrawerOpen(true);
                }}
                onOpenAiProfile={() => setShowAiProfileModal(true)}
              />
            )}
          </main>

          {/* Status Viewer */}
          {viewingStatuses && (
                                    <StatusViewer
              statuses={viewingStatuses.statuses.map(s => ({
                id: s.id,
                userId: viewingStatuses.profile.id,
                username: viewingStatuses.profile.username,
                avatarUrl: viewingStatuses.profile.avatar_url,
                mediaUrl: s.media_url,
                mediaType: s.media_type,
                textContent: s.text_content,
                caption: s.caption || s.text_content || '',
                backgroundGradient: s.background_gradient,
                viewsCount: Number(s.viewsCount || 0),
                isOwner: user?.id === viewingStatuses.groupId
              }))}
              onClose={() => setViewingStatuses(null)}
                            onSendReply={async (statusId, text, mediaPreview) => {
                 if (!user) return;
                 const finalContent = `[REPLY:${statusId}:${mediaPreview}] ${text}`;
                 const msgId = uuidv4();

                 // Optimistic UI update could be handled here or by just letting standard chat sync
                 await supabase.from('messages').insert({
                    id: msgId,
                    sender_id: user.id,
                    receiver_id: viewingStatuses.groupId,
                    content: finalContent,
                    status: 'sent'
                 });

                 channelRef.current?.send({
                    type: 'broadcast',
                    event: 'new_message',
                    payload: { messageId: msgId, senderId: user.id, receiverId: viewingStatuses.groupId }
                 });

                 toast.success("Reply sent!");
                 setViewingStatuses(null); // Close viewer after reply
              }}
              onSendLike={async (statusId) => {
                 if (!user) return;
                 const msgId = uuidv4();
                 await supabase.from('messages').insert({
                    id: msgId,
                    sender_id: user.id,
                    receiver_id: viewingStatuses.groupId,
                    content: `[STATUS_LIKE]\n\nLiked your status`,
                    status: 'sent'
                 });

                 dispatchNotificationAction({
                    recipientId: viewingStatuses.groupId,
                    actorId: user.id,
                    type: 'STATUS_LIKED',
                    title: 'Status Liked',
                    body: `${user.user_metadata?.username || 'Someone'} liked your status`
                 }).catch(console.error);

                 channelRef.current?.send({
                    type: 'broadcast',
                    event: 'new_message',
                    payload: { messageId: msgId, senderId: user.id, receiverId: viewingStatuses.groupId }
                 });
              }}
              onForward={async (statusId, receiverId) => {
                 if (!user) return;
                 const msgId = uuidv4();
                 const content = `[FORWARDED_STATUS:${statusId}:${viewingStatuses.groupId}]`;

                 // Save message
                 await supabase.from('messages').insert({
                    id: msgId,
                    sender_id: user.id,
                    receiver_id: receiverId,
                    content: content,
                    status: 'sent'
                 });

                 channelRef.current?.send({
                    type: 'broadcast',
                    event: 'new_message',
                    payload: { messageId: msgId, senderId: user.id, receiverId: receiverId }
                 });

                 toast.success("Status forwarded!");
              }}
            />
          )}

            <NavigationDrawer
              isOpen={isDrawerOpen}
              onClose={() => setIsDrawerOpen(false)}
              onSelectUser={setOtherUserProfile}
              onProfileUpdated={fetchCurrentUserProfile}
            />
            <CoinStoreModal
              isOpen={isStoreOpen}
              onClose={() => setIsStoreOpen(false)}
              initialTab={storeTab}
            />
            <AiProfileGeneratorModal
              isOpen={showAiProfileModal}
              onClose={() => setShowAiProfileModal(false)}
              onGenerated={(avatarUrl) => {
                setCurrentUserProfile((prev) =>
                  prev
                    ? ({ ...prev, avatarUrl, avatar_url: avatarUrl, has_created_ai_profile: true } as any)
                    : prev
                );
                void fetchCurrentUserProfile();
              }}
            />
            <UserProfileModal
              isOpen={isProfileOpen}
              onClose={() => {
                setIsProfileOpen(false);
                setSelectedProfile(null);
                setInspectingRequest(null);
              }}
              user={selectedProfile}
              pendingRequest={inspectingRequest}
              onAcceptRequest={handleAcceptConnectionRequest}
              onDeclineRequest={handleDeclineConnectionRequest}
              onUpgradeClick={() => {
                setIsProfileOpen(false);
                setStoreTab('UPGRADES');
                setIsStoreOpen(true);
              }}
            />
            <AnimatePresence>
              {isGroupModalOpen && (
                <CreateGroupModal
                  isOpen={isGroupModalOpen}
                  onClose={() => setIsGroupModalOpen(false)}
                  userId={user?.id || ''}
                  acceptedFriends={exploreUsers.filter(
                    (u) => !u.isGroup && !u.is_bot && u.id !== AI_FRIENDS_BOT_ID && u.id !== SUPPORT_BOT_ID
                  )}
                  onGroupCreated={(room, members) => {
                    setIsGroupModalOpen(false);
                    setRefreshChatsKey((prev) => prev + 1);
                    if (room) {
                      const groupProfile = {
                        id: room.id,
                        name: room.name,
                        avatarInitials: (room.name || 'GR').substring(0, 2).toUpperCase(),
                        avatarUrl: room.avatar_url,
                        bio: room.description || 'Group Chat',
                        isGroup: true,
                        isOnline: true,
                      };
                      setOtherUserProfile(groupProfile as any);
                      setGroupDetails(room);
                      if (members) {
                        setGroupMembers(members);
                      }
                    }
                  }}
                />
              )}
            </AnimatePresence>
          </div>
        </div>

    </AppShell>
    );
  }





  if (currentOtherUserProfile?.id === AI_FRIENDS_BOT_ID) {
    return (
      <div className="flex flex-col h-[100dvh] w-full overflow-hidden bg-[#07070C]">
        <AiFriendPanel onBack={() => setOtherUserProfile(null)} />
      </div>
    );
  }

  return (
    <div className="flex flex-col h-[100dvh] w-full overflow-hidden font-sans text-gray-100 selection:bg-purple-500/30 relative bg-neutral-950">
      <GiftOverlay />
      {/* Verification Gate Modal */}
      <AnimatePresence>
          {showVerificationGateModal && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 transform-gpu p-4">
               <motion.div
                 initial={{ scale: 0.9, opacity: 0 }}
                 animate={{ scale: 1, opacity: 1 }}
                 exit={{ scale: 0.9, opacity: 0 }}
                 className="bg-white/5 transform-gpu border border-white/20 p-8 rounded-3xl shadow-2xl max-w-sm text-center relative"
               >
                  <button onClick={() => setShowVerificationGateModal(false)} className="absolute top-4 right-4 text-gray-400 hover:text-white">
                     <X size={20} />
                  </button>
                  <div className="w-16 h-16 bg-red-500/20 rounded-full flex items-center justify-center mx-auto mb-6 border border-red-500/50">
                     <Camera size={32} className="text-red-500" />
                  </div>
                  <h3 className="text-xl font-bold text-white mb-2">Security Check</h3>
                  <p className="text-gray-400 mb-6">Verify your face to unlock messaging and ensure community safety.</p>

                  <motion.button
                     whileTap={{ scale: 0.95 }}
                     onClick={() => {
                         setShowVerificationGateModal(false);
                         setNeedsVerification(true);
                     }}
                     className="w-full bg-red-600 hover:bg-red-500 text-white font-bold py-3 rounded-xl shadow-lg transition-colors"
                  >
                     Verify Now
                  </motion.button>
               </motion.div>
            </div>
          )}
      </AnimatePresence>

      {/* Tier Lock Modal */}
      <AnimatePresence>
        {isTierLockModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 transform-gpu p-4">
            <motion.div
              initial={{ scale: 0.9, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.9, opacity: 0, y: 20 }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              className="bg-white/5 transform-gpu border border-white/10 rounded-3xl shadow-2xl max-w-sm w-full p-6 text-center"
            >
              <div className="w-16 h-16 bg-blue-500/20 rounded-full flex items-center justify-center mx-auto mb-4 border border-blue-500/30">
                <span className="text-3xl">🔒</span>
              </div>
              <h3 className="text-xl font-bold text-white mb-2">Media Sharing is a Pro Feature</h3>
              <p className="text-gray-400 text-sm mb-6 leading-relaxed">
                Upgrade to Pro or Premium to unlock media sharing and voice notes to your network.
              </p>
              <div className="flex flex-col space-y-3">
                <motion.button
                  whileTap={{ scale: 0.95 }}
                  onClick={() => {
                    setIsTierLockModalOpen(false);
                    setStoreTab('UPGRADES');
                    setIsStoreOpen(true);
                  }}
                  className="w-full py-3 px-4 bg-gradient-to-r from-blue-600 to-purple-600 hover:from-blue-500 hover:to-purple-500 text-white rounded-xl font-bold shadow-lg shadow-blue-500/25 transition-all"
                >
                  Upgrade Now
                </motion.button>
                <motion.button
                  whileTap={{ scale: 0.95 }}
                  onClick={() => setIsTierLockModalOpen(false)}
                  className="w-full py-3 px-4 bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 rounded-xl font-medium transition-colors"
                >
                  Maybe Later
                </motion.button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <UserProfileModal
        isOpen={isProfileOpen}
        onClose={() => {
          setIsProfileOpen(false);
          setSelectedProfile(null);
          setInspectingRequest(null);
        }}
        user={selectedProfile}
        pendingRequest={inspectingRequest}
        onAcceptRequest={handleAcceptConnectionRequest}
        onDeclineRequest={handleDeclineConnectionRequest}
        onUpgradeClick={() => {
          setIsProfileOpen(false);
          setStoreTab('UPGRADES');
          setIsStoreOpen(true);
        }}
      />
      <CoinStoreModal
        isOpen={isStoreOpen}
        onClose={() => setIsStoreOpen(false)}
        initialTab={storeTab}
      />
      <GiftModal
        isOpen={isGiftModalOpen}
        onClose={() => setIsGiftModalOpen(false)}
        recipientId={currentOtherUserProfile.id}
        onGiftSent={handleGiftSent}
        onOpenStore={() => {
          setIsGiftModalOpen(false);
          setStoreTab('BUY_COINS');
          setIsStoreOpen(true);
        }}
      />
      <MessageForwardModal
        isOpen={isForwardModalOpen}
        onClose={() => {
          setIsForwardModalOpen(false);
          setMessageToForward(null);
        }}
        onForward={handleForwardMessage}
      />
      <NavigationDrawer
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        onSelectUser={setOtherUserProfile}
        onProfileUpdated={fetchCurrentUserProfile}
      />

      <AnimatePresence>
        {activeGift && (
          <motion.div
            key="gift-overlay"
            initial={{ opacity: 0, scale: 0, y: 150, rotate: -45 }}
            animate={{
              opacity: [0, 1, 1, 0],
              scale: [0, 2.5, 2.8, 0],
              y: [150, -100, -120, -300],
              rotate: [-45, 10, -5, 20]
            }}
            transition={{
              duration: 3,
              times: [0, 0.4, 0.8, 1],
              ease: "easeOut"
            }}
            className="fixed inset-0 z-50 flex items-center justify-center pointer-events-none"
          >
            <div className="relative flex items-center justify-center">
              {/* Radial Glow */}
              <motion.div
                animate={{ rotate: 360, scale: [1, 1.2, 1] }}
                transition={{ duration: 3, repeat: Infinity, ease: "linear" }}
                className="absolute inset-0 bg-gradient-to-r from-yellow-500/40 to-orange-500/40 blur-3xl rounded-full w-[300px] h-[300px] -m-[150px]"
              />
              {/* Particles */}
              {[...Array(6)].map((_, i) => (
                <motion.div
                  key={i}
                  initial={{ opacity: 1, scale: 0, x: 0, y: 0 }}
                  animate={{
                    opacity: 0,
                    scale: Math.random() * 2 + 1,
                    x: (Math.random() - 0.5) * 400,
                    y: (Math.random() - 0.5) * 400
                  }}
                  transition={{ duration: 1.5, delay: 0.2 + (i * 0.1), ease: "easeOut" }}
                  className="absolute w-4 h-4 bg-yellow-300 rounded-full blur-[2px]"
                />
              ))}
              {/* Main Icon */}
              <span className="relative z-10 text-[12rem] drop-shadow-[0_0_50px_rgba(255,215,0,1)] filter">
                {activeGift.icon}
              </span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {lightboxImage && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setLightboxImage(null)}
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 transform-gpu p-4 cursor-zoom-out"
          >
            <button
              onClick={() => setLightboxImage(null)}
              className="absolute top-4 right-4 w-10 h-10 bg-white/10 hover:bg-white/20 rounded-full flex items-center justify-center text-white transform-gpu transition-colors"
            >
              <X size={20} />
            </button>
            <motion.img
              layoutId={`image-${lightboxImage}`}
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              src={lightboxImage}
              alt="Fullscreen media"
              className="max-w-full max-h-full object-contain rounded-2xl shadow-2xl border border-white/10"
              onClick={e => e.stopPropagation()}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Header */}
      <header className="bg-black/60 transform-gpu px-4 py-3 border-b border-white/10 shadow-[0_8px_32px_rgba(0,0,0,0.37)] flex items-center shrink-0 sticky top-0 z-20 cursor-pointer select-none" onClick={() => setIsGroupInfoOpen(true)}>
        <button
          onClick={(e) => { e.stopPropagation(); setOtherUserProfile(null); }}
          className="mr-3 p-1.5 rounded-full hover:bg-white/10 text-white/70 transition-colors"
        >
          <X size={20} />
        </button>

        <div
          onClick={(e) => {
            e.stopPropagation();
            if (currentOtherUserProfile.avatarUrl) {
              setLightboxImage(currentOtherUserProfile.avatarUrl);
            } else if (isGroupChat) {
              setIsGroupInfoOpen(true);
            } else {
              openProfile(currentOtherUserProfile);
            }
          }}
          title={currentOtherUserProfile.avatarUrl ? 'Tap for HD photo' : 'Open profile'}
          className={`relative w-9 h-9 rounded-full flex items-center justify-center shadow-lg mr-3 shrink-0 cursor-zoom-in ${
            isRealPremiumOrVip(currentOtherUserProfile) ? 'p-[2px]' : 'border border-white/10 p-0.5 bg-white/5'
          } ${getStatusRingClass(currentOtherUserProfile.id)}`}
        >
           {isRealPremiumOrVip(currentOtherUserProfile) && (
             <div className="absolute inset-[-2px] rounded-full bg-gradient-to-r from-amber-400 via-purple-500 to-amber-400 animate-spin-slow" />
           )}
           <div className="relative w-full h-full rounded-full bg-neutral-900 flex items-center justify-center overflow-hidden z-10">
             {currentOtherUserProfile.avatarUrl ? (
               <img src={currentOtherUserProfile.avatarUrl} alt={currentOtherUserProfile.name} className="w-full h-full object-cover rounded-full" />
             ) : (
               <span className="text-white font-bold text-sm tracking-tighter drop-shadow-md">{currentOtherUserProfile.avatarInitials}</span>
             )}
           </div>
           {!isGroupChat && currentOtherUserProfile.isOnline && (
             <span
               className="absolute -bottom-0.5 -right-0.5 z-20 w-3 h-3 rounded-full bg-emerald-400 border-2 border-black shadow-[0_0_10px_#34d399] animate-pulse"
               aria-label="Active Now"
             />
           )}
        </div>
        <div className="flex-1 min-w-0 cursor-pointer" onClick={(e) => { e.stopPropagation(); if (isGroupChat) setIsGroupInfoOpen(true); else openProfile(currentOtherUserProfile); }}>
          <div className="flex items-center">
            <h1 className={`text-base leading-tight truncate drop-shadow-sm mr-2 ${
              isLegacyBotProfile(currentOtherUserProfile) ? 'bg-clip-text text-transparent bg-gradient-to-r from-fuchsia-400 via-purple-400 to-cyan-400 drop-shadow-[0_0_10px_rgba(232,121,249,0.8)] font-extrabold' :
              isRealPremiumOrVip(currentOtherUserProfile) ? 'bg-gradient-to-r from-purple-400 via-pink-500 to-amber-400 bg-[length:200%_auto] animate-pulse bg-clip-text text-transparent font-extrabold' :
              'text-neutral-200 font-bold'
            }`}>
              {isLegacyBotProfile(currentOtherUserProfile) && user?.id && typeof window !== 'undefined' && localStorage.getItem(`horpal_bot_name_${user.id}_${currentOtherUserProfile.id}`) ? localStorage.getItem(`horpal_bot_name_${user.id}_${currentOtherUserProfile.id}`) : currentOtherUserProfile.name}
            </h1>
            {isRealVerified(currentOtherUserProfile) && <VerifiedBadge />}
            {isRealVip(currentOtherUserProfile) && (
               <motion.span
                 animate={{ backgroundPosition: ['0% 50%', '100% 50%', '0% 50%'] }}
                 transition={{ duration: 3, repeat: Infinity, ease: 'linear' }}
                 className="px-1.5 py-0.5 rounded-sm text-[8px] font-black tracking-widest uppercase bg-gradient-to-r from-yellow-300 via-yellow-600 to-yellow-300 bg-[length:200%_auto] text-black shadow-[0_0_10px_rgba(250,204,21,0.5)] border border-yellow-400/50"
               >
                 VIP
               </motion.span>
            )}
            {!isRealVip(currentOtherUserProfile) && isRealPremium(currentOtherUserProfile) && (
               <motion.span
                 animate={{ backgroundPosition: ['0% 50%', '100% 50%', '0% 50%'] }}
                 transition={{ duration: 3, repeat: Infinity, ease: 'linear' }}
                 className="px-1.5 py-0.5 rounded-sm text-[8px] font-black tracking-widest uppercase bg-gradient-to-r from-yellow-300 via-yellow-600 to-yellow-300 bg-[length:200%_auto] text-black shadow-[0_0_10px_rgba(250,204,21,0.5)] border border-yellow-400/50"
               >
                 PREMIUM
               </motion.span>
            )}
          </div>
          <p className="text-xs text-white/50 truncate font-medium flex items-center">
              {isGroupChat ? (
                groupMembers.length > 0 ? (
                  <span className="truncate">~You, {groupMembers.map(m => '~' + (m.profiles?.username || m.profiles?.full_name || m.username || 'User')).join(', ')}</span>
                ) : (
                  <span className="cursor-pointer select-none" onClick={() => setIsGroupInfoDrawerOpen(true)}>Tap here for group info</span>
                )
              ) : (
                <>
                  {typingUsers[currentOtherUserProfile.id] && typingUsers[currentOtherUserProfile.id] > Date.now() ? (
                    <span className="text-emerald-400 font-semibold inline-flex items-center gap-1">
                      <span>typing</span>
                      <span className="inline-flex items-center gap-0.5">
                        <span className="w-1 h-1 rounded-full bg-emerald-400 animate-bounce [animation-delay:0ms]" />
                        <span className="w-1 h-1 rounded-full bg-emerald-400 animate-bounce [animation-delay:150ms]" />
                        <span className="w-1 h-1 rounded-full bg-emerald-400 animate-bounce [animation-delay:300ms]" />
                      </span>
                    </span>
                  ) : currentOtherUserProfile.isOnline ? (
                    <span className="text-emerald-400 font-semibold inline-flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]" />
                      <span>Online</span>
                    </span>
                  ) : (
                    <span className="text-white/55 inline-flex items-center gap-1">
                      <Clock size={10} className="opacity-70 shrink-0" />
                      <span>
                        {formatWhatsAppLastSeen(
                          currentOtherUserProfile.last_seen,
                          Boolean((currentOtherUserProfile as any).ghost_mode)
                        )}
                      </span>
                    </span>
                  )}
                  {!isLegacyBotProfile(currentOtherUserProfile) &&
                    (chatStreaksMap[currentOtherUserProfile.id]?.streakDays || 0) >= 1 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (streakFreezesRemaining <= 0) {
                            void handleRefillStreakShield();
                          } else {
                            toast(
                              `🔥 ${chatStreaksMap[currentOtherUserProfile.id]?.streakDays}-day streak protected by ${streakFreezesRemaining} 🛡️ Streak Freeze Shield${streakFreezesRemaining === 1 ? '' : 's'}!`,
                              { duration: 4000 }
                            );
                          }
                        }}
                        title={
                          streakFreezesRemaining > 0
                            ? `${streakFreezesRemaining} Streak Freeze Shield active`
                            : 'Tap to refill 1 Streak Freeze Shield (25 Coins)'
                        }
                        className="ml-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/40 text-[10px] font-black text-amber-200 hover:bg-amber-500/25 transition cursor-pointer shrink-0"
                      >
                        <span>🔥 {chatStreaksMap[currentOtherUserProfile.id]?.streakDays}d</span>
                        <span className="text-sky-300">
                          🛡️{streakFreezesRemaining > 0 ? streakFreezesRemaining : '+'}
                        </span>
                      </button>
                    )}
                </>
              )}
            </p>
        </div>

        {/* Header Icons */}
        <div className="flex items-center space-x-1 sm:space-x-2 shrink-0 ml-auto mr-2" onClick={(e) => e.stopPropagation()}>
          {isGroupChat ? (
            <>
              <button
                onClick={() => {
                  if (currentOtherUserProfile) {
                    handlePaywalledCall({
                      receiverId: groupDetails?.id || currentOtherUserProfile.id,
                      receiverName: groupDetails?.name || currentOtherUserProfile.name || 'Group Call',
                      receiverAvatar: groupDetails?.avatar_url || currentOtherUserProfile.avatarUrl || '',
                      callType: 'audio',
                      isGroup: true,
                      groupName: groupDetails?.name || currentOtherUserProfile.name || 'Group Call',
                      participantIds: groupMembers
                        .map((m: any) => m.user_id || m.profiles?.id || m.id)
                        .filter(Boolean),
                    });
                  }
                }}
                className="p-2 sm:p-2.5 rounded-full hover:bg-white/10 text-emerald-400 transition-all active:scale-95 flex items-center justify-center bg-emerald-500/10"
                title="Start Group Voice Call"
              >
                <Phone size={20} className="sm:w-[22px] sm:h-[22px]" />
              </button>
              <button
                onClick={() => {
                  if (currentOtherUserProfile) {
                    handlePaywalledCall({
                      receiverId: groupDetails?.id || currentOtherUserProfile.id,
                      receiverName: groupDetails?.name || currentOtherUserProfile.name || 'Group Call',
                      receiverAvatar: groupDetails?.avatar_url || currentOtherUserProfile.avatarUrl || '',
                      callType: 'video',
                      isGroup: true,
                      groupName: groupDetails?.name || currentOtherUserProfile.name || 'Group Call',
                      participantIds: groupMembers
                        .map((m: any) => m.user_id || m.profiles?.id || m.id)
                        .filter(Boolean),
                    });
                  }
                }}
                className="p-2 sm:p-2.5 rounded-full hover:bg-white/10 text-emerald-400 transition-all active:scale-95 flex items-center justify-center bg-emerald-500/10"
                title="Start Group Video Call"
              >
                <Video size={20} className="sm:w-[22px] sm:h-[22px]" />
              </button>
              <button onClick={() => toast("Search coming soon!", { icon: "🔍" })} className="p-2 sm:p-2.5 rounded-full hover:bg-white/10 text-white/70 transition-all active:scale-95 flex items-center justify-center">
                <Search size={20} className="sm:w-[22px] sm:h-[22px]" />
              </button>
              <div className="relative">
                <button
                   onClick={() => setIsChatMenuOpen(!isChatMenuOpen)}
                   className="p-2 sm:p-2.5 rounded-full hover:bg-white/10 text-white/70 transition-all active:scale-95 flex items-center justify-center"
                >
                   <MoreVertical size={20} className="sm:w-[22px] sm:h-[22px]" />
                </button>
                <AnimatePresence>
                   {isChatMenuOpen && (
                      <>
                         <div
                            className="fixed inset-0 w-[100vw] h-[100vh] z-[90]"
                            onClick={(e) => {
                               e.stopPropagation();
                               setIsChatMenuOpen(false);
                            }}
                         />
                         <motion.div
                            initial={{ opacity: 0, scale: 0.95, y: -10 }}
                            animate={{ opacity: 1, scale: 1, y: 0 }}
                            exit={{ opacity: 0, scale: 0.95, y: -10 }}
                            className="absolute right-0 top-12 z-[100] bg-[#050505]/95 transform-gpu border border-white/10 shadow-[0_20px_40px_rgba(0,0,0,0.9)] rounded-2xl p-2 min-w-[200px]"
                         >
<div className="flex flex-col">
  <button
    onClick={() => {
      setIsChatMenuOpen(false);
      setIsGroupInfoDrawerOpen(true);
    }}
    className="px-4 py-2.5 text-sm text-left text-white/90 hover:bg-white/10 transition-colors duration-200 flex items-center gap-3 rounded-lg font-semibold"
  >
    <Users size={16} className="text-fuchsia-400" /> Group Info & Members
  </button>
  <button
    onClick={() => {
      setIsChatMenuOpen(false);
      setIsThemeModalOpen(true);
    }}
    className="px-4 py-2.5 text-sm text-left text-white/90 hover:bg-white/10 transition-colors duration-200 flex items-center gap-3 rounded-lg"
  >
    <Camera size={16} className="text-white/50" /> Theme & Wallpaper
  </button>
  <div className="h-px w-full bg-white/10 my-1"></div>
  <button
    onClick={() => {
      setIsChatMenuOpen(false);
      setIsClearChatConfirmOpen(true);
    }}
    className="px-4 py-2.5 text-sm text-left text-rose-400 hover:bg-white/10 transition-colors duration-200 flex items-center gap-3 rounded-lg"
  >
    <Trash2 size={16} className="text-rose-400/50" /> {groupMembers.some(m => m.user_id === user?.id && (m.role === 'admin' || m.role === 'owner')) ? 'Clear Message History' : 'Clear Chat for Me'}
  </button>
  <button
    onClick={() => {
      setIsChatMenuOpen(false);
      setIsExitGroupConfirmOpen(true);
    }}
    className="px-4 py-2.5 text-sm text-left text-amber-400 hover:bg-white/10 transition-colors duration-200 flex items-center gap-3 rounded-lg"
  >
    <UserMinus size={16} className="text-amber-400/70" /> Exit Group
  </button>
  {groupMembers.some(m => m.user_id === user?.id && (m.role === 'admin' || m.role === 'owner')) && (
    <button
      onClick={handleDeleteGroup}
      className="px-4 py-2.5 text-sm text-left text-red-500 hover:bg-red-500/10 transition-colors duration-200 flex items-center gap-3 rounded-lg font-bold"
    >
      <Trash2 size={16} className="text-red-500" /> Delete Group
    </button>
  )}
</div>
                         </motion.div>
                      </>
                   )}
                </AnimatePresence>
              </div>
            </>
          ) : (
            <>
              <button onClick={() => {
                if (currentOtherUserProfile) {
                  handlePaywalledCall({
                    receiverId: currentOtherUserProfile.id,
                    receiverName: currentOtherUserProfile.name || (currentOtherUserProfile as any).username || 'User',
                    receiverAvatar: currentOtherUserProfile.avatarUrl || '',
                    callType: 'audio',
                    isGroup: false,
                  });
                }
              }} className="p-2 sm:p-2.5 rounded-full hover:bg-white/10 text-emerald-400 transition-all active:scale-95 flex items-center justify-center bg-emerald-500/10" title="Voice Call">
                 <Phone size={20} className="sm:w-[22px] sm:h-[22px]" />
              </button>
              <button onClick={() => {
                if (currentOtherUserProfile) {
                  handlePaywalledCall({
                    receiverId: currentOtherUserProfile.id,
                    receiverName: currentOtherUserProfile.name || (currentOtherUserProfile as any).username || 'User',
                    receiverAvatar: currentOtherUserProfile.avatarUrl || '',
                    callType: 'video',
                    isGroup: false,
                  });
                }
              }} className="p-2 sm:p-2.5 rounded-full hover:bg-white/10 text-emerald-400 transition-all active:scale-95 flex items-center justify-center bg-emerald-500/10" title="Video Call">
                 <Video size={20} className="sm:w-[22px] sm:h-[22px]" />
              </button>
              <button
                onClick={() => {
                  setStoreTab('BUY_COINS');
                  setIsStoreOpen(true);
                }}
                className="w-8 h-8 rounded-full bg-gradient-to-br from-amber-400/20 to-amber-600/20 hover:from-amber-400/40 hover:to-amber-600/40 border border-amber-400/30 flex items-center justify-center transition-all ml-2 shrink-0"
              >
                <Store size={14} className="text-amber-400" />
              </button>

              <div className="relative ml-2">
                  <button
                     onClick={() => setIsChatMenuOpen(!isChatMenuOpen)}
                     className="p-2 text-white/70 hover:text-white hover:bg-white/10 rounded-full transition-all"
                  >
                     <MoreVertical size={20} />
                  </button>
                  <AnimatePresence>
                     {isChatMenuOpen && (
                        <>
                           <div
                              className="fixed inset-0 w-[100vw] h-[100vh] z-[90]"
                              onClick={(e) => {
                                 e.stopPropagation();
                                 setIsChatMenuOpen(false);
                              }}
                           />
                           <motion.div
                              initial={{ opacity: 0, scale: 0.95, y: -10 }}
                              animate={{ opacity: 1, scale: 1, y: 0 }}
                              exit={{ opacity: 0, scale: 0.95, y: -10 }}
                              className="absolute right-0 top-12 z-[100] bg-[#050505]/95 transform-gpu border border-white/10 shadow-[0_20px_40px_rgba(0,0,0,0.9)] rounded-2xl p-2 min-w-[200px]"
                           >
                              <div className="flex flex-col">
                                 <button onClick={() => { setIsChatMenuOpen(false); setIsThemeModalOpen(true); }} className="px-4 py-2.5 text-sm text-left text-white/90 hover:bg-white/10 transition-colors duration-200 flex items-center gap-3 rounded-lg">
                                    <Camera size={16} className="text-white/50" /> Theme & Wallpaper
                                 </button>
                                 <button onClick={() => { setIsChatMenuOpen(false); setIsForwardContactModalOpen(true); }} className="px-4 py-2.5 text-sm text-left text-white/90 hover:bg-white/10 transition-colors duration-200 flex items-center gap-3 rounded-lg">
                                    <Share size={16} className="text-white/50" /> Forward Account
                                 </button>
                                 <button onClick={() => { setIsChatMenuOpen(false); toggleBlock(); }} className="px-4 py-2.5 text-sm text-left text-white/90 hover:bg-white/10 transition-colors duration-200 flex items-center gap-3 rounded-lg">
                                    <Ban size={16} className="text-white/50" /> {isBlockedByMe ? 'Unblock' : 'Block'} User
                                 </button>
                                 <button onClick={() => { setIsChatMenuOpen(false); setIsReportModalOpen(true); }} className="px-4 py-2.5 text-sm text-left text-rose-400 hover:bg-white/10 transition-colors duration-200 flex items-center gap-3 rounded-lg">
                                    <ShieldAlert size={16} className="text-rose-400/50" /> Report
                                 </button>
                                 <button onClick={() => { setIsChatMenuOpen(false); toast('Search coming soon!', { icon: '🔍' }); }} className="px-4 py-2.5 text-sm text-left text-white/90 hover:bg-white/10 transition-colors duration-200 flex items-center gap-3 rounded-lg">
                                    <Search size={16} className="text-white/50" /> Search Chat
                                 </button>
                                 <div className="h-px w-full bg-white/10 my-1"></div>
                                 <button onClick={() => { setIsChatMenuOpen(false); setIsClearChatConfirmOpen(true); }} className="px-4 py-2.5 text-sm text-left text-rose-400 hover:bg-white/10 transition-colors duration-200 flex items-center gap-3 rounded-lg">
                                    <Trash2 size={16} className="text-rose-400/50" /> Clear Chat for Me
                                 </button>
                              </div>
                           </motion.div>
                        </>
                     )}
                  </AnimatePresence>
              </div>
            </>
          )}
        </div>
</header>
      {showSearchBar && (
         <div className="bg-neutral-900 border-b border-white/10 p-3 sticky top-[72px] z-30">
            <div className="relative">
                <Search size={16} className="absolute left-3 top-1/2 transform -translate-y-1/2 text-white/50" />
                <input
                   type="text"
                   autoFocus
                   placeholder="Search in chat..."
                   onChange={(e) => {
                      const q = e.target.value.toLowerCase();
                      if (!q) return;
                      const msgElements = document.querySelectorAll('.text-\\[15px\\]');
                      msgElements.forEach(el => {
                         if (el.textContent?.toLowerCase().includes(q)) {
                             el.parentElement?.parentElement?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                             (el.parentElement as HTMLElement).style.boxShadow = '0 0 0 2px #f59e0b';
                             setTimeout(() => {
                                 (el.parentElement as HTMLElement).style.boxShadow = 'none';
                             }, 2000);
                         }
                      });
                   }}
                   className="w-full bg-white/5 border border-white/10 rounded-xl pl-10 pr-4 py-2 text-sm text-white focus:outline-none focus:border-amber-500"
                />
                <button onClick={() => setShowSearchBar(false)} className="absolute right-3 top-1/2 transform -translate-y-1/2 text-white/50 hover:text-white">
                   <X size={16} />
                </button>
            </div>
         </div>
      )}
      <main
        ref={scrollContainerRef}
        className={`flex-1 overflow-y-auto p-4 space-y-6 relative z-10 w-full ${
          isLegacyBotProfile(currentOtherUserProfile) ? 'bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-fuchsia-900/20 via-[#020202] to-[#020202]' :
          activeWallpaper.startsWith('bg-') ? activeWallpaper : 'bg-cover bg-center'
        }`}
        style={isLegacyBotProfile(currentOtherUserProfile) ? {} : activeWallpaper.startsWith('url') ? { backgroundImage: activeWallpaper } : {}}
      >
        <div className="absolute inset-0 bg-black/40 pointer-events-none z-0"></div>

        {/* Smooth Chat Thread Skeleton Loader */}
        {isLoadingMessages && messages.length === 0 && (
          <div className="relative z-10 space-y-4 py-4 px-1">
            {[
              { align: 'justify-start', w: 'w-52' },
              { align: 'justify-end', w: 'w-44' },
              { align: 'justify-start', w: 'w-64' },
              { align: 'justify-end', w: 'w-36' },
            ].map((row, idx) => (
              <div key={idx} className={`flex ${row.align}`}>
                <div
                  className={`${row.w} h-11 rounded-2xl bg-white/[0.06] border border-white/10 animate-pulse`}
                />
              </div>
            ))}
          </div>
        )}

        {/* Module 10: 3 Smart Contextual Tap-to-Send Icebreaker Chips inside fresh DM threads */}
        {!isLoadingMessages &&
          !isGroupChat &&
          !isLegacyBotProfile(currentOtherUserProfile) &&
          messages.filter((m) => !m.hiddenFor?.includes(user?.id || '')).length === 0 && (() => {
            const partnerFirstName = String(
              currentOtherUserProfile?.name || (currentOtherUserProfile as any)?.username || 'there'
            ).split(/\s+/)[0];
            const partnerInterests: string[] = Array.isArray((currentOtherUserProfile as any)?.interests)
              ? (currentOtherUserProfile as any).interests
              : [];
            const partnerHubs: string[] = Array.isArray((currentOtherUserProfile as any)?.hubs)
              ? (currentOtherUserProfile as any).hubs
              : [];
            const myInterests: string[] = Array.isArray((currentUserProfile as any)?.interests)
              ? (currentUserProfile as any).interests
              : [];
            const sharedTopic =
              partnerInterests.find((i) =>
                myInterests.some((m) => m.toLowerCase() === String(i).toLowerCase())
              ) ||
              partnerHubs[0] ||
              partnerInterests[0] ||
              null;
            const partnerVibe = String((currentOtherUserProfile as any)?.vibe || '').trim();
            const partnerCity = String((currentOtherUserProfile as any)?.city || '').trim();
            const partnerCountry = String(
              (currentOtherUserProfile as any)?.country_name ||
                (currentOtherUserProfile as any)?.location_country ||
                ''
            ).trim();
            const partnerPlace = partnerCity || partnerCountry;
            const hasVoiceBio = Boolean((currentOtherUserProfile as any)?.voice_bio_url);

            const icebreakers = [
              hasVoiceBio
                ? `Hey ${partnerFirstName}! Just heard your voice bio — love your energy already 🎙️ how's your day going?`
                : partnerVibe
                ? `Hey ${partnerFirstName}! Caught your "${partnerVibe}" vibe on HorPal — how's your week treating you? ✨`
                : sharedTopic
                ? `Hey ${partnerFirstName}! Saw you're into ${sharedTopic} too — what's been your favorite moment with it lately? ✨`
                : `Hey ${partnerFirstName}! Loved your vibe on HorPal — how's your week treating you so far? ✨`,
              partnerPlace
                ? `Hi ${partnerFirstName}! Sending good vibes — what's your favorite spot or hidden gem in ${partnerPlace}? 🌍`
                : `Hi ${partnerFirstName}! Quick question: coffee, late-night music, or spontaneous travel? ☕🎶✈️`,
              `Glad we connected ${partnerFirstName}! What's one thing that would make your weekend unforgettable? 🔥`,
            ];

            return (
              <div className="relative z-10 mx-auto max-w-md my-6 rounded-3xl border border-amber-400/30 bg-zinc-950/90 transform-gpu p-5 text-center space-y-3 shadow-[0_12px_40px_rgba(0,0,0,0.65)]">
                <p className="text-[11px] font-black uppercase tracking-[0.2em] text-amber-300">
                  ✨ Smart Icebreakers • Tap to Send
                </p>
                <p className="text-xs text-zinc-400">
                  Break the ice with {partnerFirstName} in 1 tap — no awkward &ldquo;Hi&rdquo; needed.
                </p>
                <div className="space-y-2 text-left pt-1">
                  {icebreakers.map((chip, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        void handleSendMessage(undefined, chip);
                      }}
                      className="w-full rounded-2xl border border-white/10 hover:border-amber-400/65 bg-white/[0.04] hover:bg-amber-400/15 px-3.5 py-2.5 text-xs font-semibold text-zinc-100 leading-relaxed transition text-left flex items-center justify-between gap-2 cursor-pointer group"
                    >
                      <span>{chip}</span>
                      <Send size={13} className="shrink-0 text-amber-300 opacity-70 group-hover:opacity-100" />
                    </button>
                  ))}
                </div>
              </div>
            );
          })()}

        {messages.filter(m => !m.hiddenFor?.includes(user?.id || '')).map((message) => {
          const isVideo = message.imageUrl?.includes('#video') || message.imageUrl?.match(/\.(mp4|webm|ogg)$/i);
          const msgText = typeof message?.text === 'string' ? message.text : typeof (message as any)?.content === 'string' ? (message as any).content : '';

          if ((message.messageType as any) === 'missed_call') {
              return (
                  <div key={message.id} className="my-4 flex justify-center select-none w-full">
                      <div className="bg-red-500/10 border border-red-500/20 rounded-2xl px-4 py-3 flex items-center gap-3 w-fit shadow-md">
                          <div className="w-8 h-8 rounded-full bg-red-500/20 flex items-center justify-center text-red-400">
                             <PhoneMissed size={16} />
                          </div>
                          <div>
                             <p className="text-red-400 text-sm font-medium">Missed Call</p>
                             <p className="text-red-500/60 text-xs mt-0.5">{message.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
                          </div>
                          <button onClick={() => handlePaywalledCall({ receiverId: currentOtherUserProfile?.id || '', receiverName: currentOtherUserProfile?.name || (currentOtherUserProfile as any)?.username || 'User', receiverAvatar: currentOtherUserProfile?.avatarUrl, callType: 'audio', isGroup: isGroupChat })} className="ml-2 px-3 py-1.5 rounded-full bg-red-500/20 text-red-400 text-xs font-semibold hover:bg-red-500/30 transition-colors">Call Back</button>
                      </div>
                  </div>
              );
          }

          if ((message.messageType as any) === 'completed_call') {
              return (
                  <div key={message.id} className="my-4 flex justify-center select-none w-full">
                      <div className="bg-zinc-900/80 border border-white/5 rounded-2xl px-4 py-3 flex items-center gap-3 w-fit shadow-sm">
                          <div className="w-8 h-8 rounded-full bg-emerald-500/10 flex items-center justify-center text-emerald-400">
                             <Phone size={16} />
                          </div>
                          <div>
                             <p className="text-zinc-300 text-sm font-medium">Call Ended</p>
                             <p className="text-zinc-500 text-xs mt-0.5">{message.duration || '00:00'}</p>
                          </div>
                          <button onClick={() => handlePaywalledCall({ receiverId: currentOtherUserProfile?.id || '', receiverName: currentOtherUserProfile?.name || (currentOtherUserProfile as any)?.username || 'User', receiverAvatar: currentOtherUserProfile?.avatarUrl, callType: 'audio', isGroup: isGroupChat })} className="ml-2 px-3 py-1.5 rounded-full bg-white/5 text-zinc-300 text-xs font-semibold hover:bg-white/10 transition-colors">Call Again</button>
                      </div>
                  </div>
              );
          }

          if (message.isSystemMessage || (msgText && msgText.startsWith('$SYSTEM$')) || (message.messageType as any) === 'system') {
              const text = msgText.startsWith('$SYSTEM$') ? msgText.substring(10).trim() : msgText;
              return (
                  <div key={message.id} className="my-2 flex justify-center select-none w-full">
                      <span className="px-3.5 py-1 rounded-full bg-zinc-900/90 border border-white/10 text-[11px] text-zinc-300 text-center shadow-sm max-w-[85%]">{text}</span>
                  </div>
              );
          }

          const isUser = message.sender === 'user';

          const isTrayOpen = activeReactionId === message.id;

          if (message.isDeleted) {

  return (
               <motion.div
                 layout
                 initial={{ opacity: 0, y: 10 }}
                 animate={{ opacity: 1, y: 0 }}
                 transition={{ type: 'spring', stiffness: 200, damping: 20 }}
                 key={message.id}
                 className={`flex flex-col group ${isUser ? 'items-end' : 'items-start'}`}
               >
                 <div className="flex items-end space-x-2 max-w-[85%] relative">
                   {!isUser && isGroupChat && (
                      <div className="w-6 h-6 rounded-full self-end shrink-0 mb-1 flex items-center justify-center bg-white/10 overflow-hidden">
                        {message.senderAvatar ? (
                           <img src={message.senderAvatar} className="w-full h-full object-cover cursor-pointer" onClick={(e) => { e.stopPropagation(); const targetId = message.senderId || (message as any).sender_id; if (targetId) handleAvatarProfileClick(targetId); }} />
                        ) : (
                           <span className="text-[10px] font-bold text-white/50 cursor-pointer" onClick={(e) => { e.stopPropagation(); const targetId = message.senderId || (message as any).sender_id; if (targetId) handleAvatarProfileClick(targetId); }}>{(message.senderName || 'U').substring(0,2).toUpperCase()}</span>
                        )}
                      </div>
                   )}

                   <div className={`px-4 py-2.5 rounded-2xl border border-white/10 italic text-white/50 text-sm ${isUser ? 'bg-white/5 rounded-tr-sm' : 'bg-white/5 rounded-tl-sm'}`}>
                     🚫 This message was deleted.
                   </div>
                 </div>
               </motion.div>
             );
          }


  return (
            <motion.div
              layout
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ type: 'spring', stiffness: 200, damping: 20 }}
              key={message.id}
              className={`flex flex-col group ${isUser ? 'items-end' : 'items-start'}`}
            >
              {/* Sender Name and Real Badge (VIP / Premium ONLY when DB verified) */}
              {!isUser && (
              <div className={`flex items-center space-x-1.5 mb-1 ${isUser ? 'mr-1' : 'ml-9'}`}>
                {isUser && isRealPremiumOrVip(currentUserProfile) && (
                   <motion.span animate={{ backgroundPosition: ['0% 50%', '100% 50%', '0% 50%'] }} transition={{ duration: 3, repeat: Infinity, ease: 'linear' }} className="px-1 py-0.5 rounded-sm text-[7px] font-black tracking-widest uppercase bg-gradient-to-r from-amber-300 via-yellow-500 to-amber-300 bg-[length:200%_auto] text-black shadow-[0_0_5px_rgba(251,191,36,0.4)] border border-amber-400/50">
                     {isRealVip(currentUserProfile) ? 'VIP' : 'PREMIUM'}
                   </motion.span>
                )}

                <span
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!isUser && isGroupChat && message.senderId) {
                        handleAvatarProfileClick(message.senderId);
                      }
                    }}
                    className={`text-xs drop-shadow-sm font-bold ${!isUser && isGroupChat ? 'cursor-pointer hover:underline ' + getDeterministicColor(message.senderId) : ''} ${
                  (isUser && isRealPremiumOrVip(currentUserProfile)) || (!isUser && !isGroupChat && isRealPremiumOrVip(currentOtherUserProfile))
                    ? 'bg-gradient-to-r from-fuchsia-400 via-pink-400 to-amber-400 bg-clip-text text-transparent drop-shadow-md font-black'
                    : (!isUser && isGroupChat ? '' : 'text-white/70')
                }`}>
                  {isUser && currentUserProfile ? currentUserProfile.name : (isGroupChat ? (message.senderName || 'User') : currentOtherUserProfile.name)}
                </span>

                {!isUser && !isGroupChat && isRealPremiumOrVip(currentOtherUserProfile) && (
                   <motion.span animate={{ backgroundPosition: ['0% 50%', '100% 50%', '0% 50%'] }} transition={{ duration: 3, repeat: Infinity, ease: 'linear' }} className="px-1 py-0.5 rounded-sm text-[7px] font-black tracking-widest uppercase bg-gradient-to-r from-amber-300 via-yellow-500 to-amber-300 bg-[length:200%_auto] text-black shadow-[0_0_5px_rgba(251,191,36,0.4)] border border-amber-400/50">
                     {isRealVip(currentOtherUserProfile) ? 'VIP' : 'PREMIUM'}
                   </motion.span>
                )}
              </div>

              )}

              {/* Message Bubble Row */}
              <div className={`flex items-end space-x-2 max-w-[85%] relative`}>

                {/* Avatar for other */}
                {!isUser && (
                  <div
                    onClick={(e) => {
                      e.stopPropagation();
                      if (isGroupChat) {
                        const targetId = message.senderId || (message as any).sender_id;
                        if (targetId) handleAvatarProfileClick(targetId);
                      } else if (currentOtherUserProfile) {
                        openProfile(currentOtherUserProfile);
                      }
                    }}
                    className={`relative w-6 h-6 rounded-full flex items-center justify-center shrink-0 mb-1 cursor-pointer transition-colors shadow-[0_4px_16px_rgba(0,0,0,0.3)] ${
                      !isGroupChat && isRealPremiumOrVip(currentOtherUserProfile) ? 'p-[1.5px]' :
                      'border border-white/20 hover:border-white/40 bg-white/5 transform-gpu'
                    }`}
                  >
                    {!isGroupChat && isRealPremiumOrVip(currentOtherUserProfile) && (
                      <div className="absolute inset-[-1.5px] rounded-full bg-gradient-to-r from-amber-400 via-purple-500 to-amber-400 animate-spin-slow" />
                    )}
                    <div className="relative w-full h-full rounded-full bg-neutral-900 flex items-center justify-center overflow-hidden z-10">
                      {isGroupChat ? (
                          message.senderAvatar ? (
                             <img src={message.senderAvatar} className="w-full h-full object-cover rounded-full" />
                          ) : (
                             <span className="text-[10px] text-white/70 font-bold">{(message.senderName || 'U').substring(0,2).toUpperCase()}</span>
                          )
                      ) : (
                          currentOtherUserProfile.avatarUrl ? (
                             <img src={currentOtherUserProfile.avatarUrl} alt={currentOtherUserProfile.name} className="w-full h-full object-cover rounded-full" />
                          ) : (
                             <span className="text-[10px] text-white/70 font-bold">{currentOtherUserProfile.avatarInitials}</span>
                          )
                      )}
                    </div>
                  </div>
                )}

                {false && currentUserProfile && (
                  <div
                    onClick={() => openProfile(currentUserProfile)}
                    className={`relative w-6 h-6 rounded-full flex items-center justify-center shrink-0 mb-1 cursor-pointer order-last ml-2 shadow-[0_4px_16px_rgba(0,0,0,0.3)] ${
                      currentUserProfile.tier?.toLowerCase() === 'premium' ? 'p-[1.5px]' :
                      currentUserProfile.tier?.toUpperCase() === 'PRO' ? 'bg-gradient-to-tr from-amber-400 to-yellow-600 p-[1.5px]' :
                      'border border-white/20 hover:border-white/40 bg-white/5 transform-gpu transition-colors'
                    }`}
                  >
                    {currentUserProfile.tier?.toLowerCase() === 'premium' && (
                      <div className="absolute inset-[-1.5px] rounded-full bg-gradient-to-r from-amber-400 via-purple-500 to-amber-400 animate-spin-slow" />
                    )}
                    <div className="relative w-full h-full rounded-full bg-neutral-900 flex items-center justify-center overflow-hidden z-10">
                      {currentUserProfile.avatarUrl ? (
                        <img src={currentUserProfile.avatarUrl} alt="Avatar" className="w-full h-full object-cover rounded-full" />
                      ) : (
                        <span className="text-[10px] text-white/70 font-bold">{currentUserProfile.avatarInitials}</span>
                      )}
                    </div>
                  </div>
                )}

                {/* Bubble Container */}
                <motion.div
                  className="relative flex flex-col"
                  drag="x"
                  dragConstraints={{ left: 0, right: 0 }}
                  dragElastic={0.1}
                  onDragEnd={(e, info) => {
                    if (Math.abs(info.offset.x) > 50) {
                      setReplyingTo(message);
                    }
                  }}
                >
                  {/* Reaction Tray (Popover) */}
                  {isTrayOpen && (
                    <div
                      className={`absolute bottom-full mb-2 ${isUser ? 'right-0' : 'left-0'} z-30 flex items-center space-x-1 p-1.5 bg-[#10131C]/95 border border-white/20 rounded-full shadow-[0_8px_32px_rgba(0,0,0,0.5)]`}
                      onClick={(e) => e.stopPropagation()}
                    >
                      {DEFAULT_EMOJIS.map(emoji => (
                        <button
                          key={emoji}
                          onClick={(e) => handleReaction(message.id, emoji, e)}
                          className="w-8 h-8 flex items-center justify-center hover:bg-white/20 rounded-full hover:scale-110 transition-transform focus:outline-none"
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Bubble */}
                  <div
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      setActiveReactionId(isTrayOpen ? null : message.id);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      if (isUser || isAdmin) {
                         setActiveContextMenuId(message.id);
                      }
                    }}
                    onTouchStart={() => {
                      if (isUser || isAdmin) {
                        longPressTimerRef.current = setTimeout(() => {
                           setActiveContextMenuId(message.id);
                        }, 500); // 500ms for long press
                      }
                    }}
                    onTouchEnd={() => {
                       if (longPressTimerRef.current) {
                         clearTimeout(longPressTimerRef.current);
                         longPressTimerRef.current = null;
                       }
                    }}
                    onTouchMove={() => {
                       if (longPressTimerRef.current) {
                         clearTimeout(longPressTimerRef.current);
                         longPressTimerRef.current = null;
                       }
                    }}
                    className={`px-4 py-2.5 relative transition-all duration-200 cursor-pointer ${
                      isUser
                        ? 'bg-[#1D2233]/95 hover:bg-[#242A3E] border border-amber-500/20 text-white rounded-2xl rounded-tr-sm shadow-[0_8px_32px_rgba(0,0,0,0.37)]'
                        : isLegacyBotProfile(currentOtherUserProfile)
                        ? 'bg-[#141224]/95 border border-white/10 shadow-[0_0_20px_rgba(192,38,211,0.05)] text-white rounded-2xl rounded-tl-sm'
                        : 'bg-[#10131C]/95 hover:bg-[#171B27] text-gray-100 border border-white/10 shadow-[0_4px_16px_rgba(0,0,0,0.3)] rounded-2xl rounded-tl-sm'
                    } ${(message.imageUrl || message.audioUrl) && !message.text ? '!p-1.5' : ''}`}
                  >

                    {/* Delete Context Menu */}
                    <AnimatePresence>
                      {activeContextMenuId === message.id && (
                        <motion.div
                          initial={{ opacity: 0, scale: 0.8 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.8 }}
                          className={`absolute bottom-full mb-1 ${isUser ? 'right-0' : 'left-0'} z-50`}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="bg-[#10131C]/95 border border-white/20 rounded-xl shadow-[0_8px_32px_rgba(0,0,0,0.5)] overflow-hidden flex flex-col py-1 min-w-[160px]">
                            <button
                               onClick={() => {
                                 setReplyingTo(message);
                                 setActiveContextMenuId(null);
                               }}
                               className="px-4 py-2 text-sm font-bold text-white hover:bg-white/10 flex items-center justify-between transition-colors w-full"
                            >
                               <span>Reply</span>
                            </button>
                            <button
                               onClick={() => {
                                 // Handle pin (simplified logic)
                                 toast.success('Message pinned');
                                 setActiveContextMenuId(null);
                               }}
                               className="px-4 py-2 text-sm font-bold text-white hover:bg-white/10 flex items-center justify-between transition-colors w-full"
                            >
                               <span>Pin</span>
                            </button>
                            <button
                               onClick={() => {
                                 // Handle keep (simplified logic)
                                 toast.success('Message kept');
                                 setActiveContextMenuId(null);
                               }}
                               className="px-4 py-2 text-sm font-bold text-white hover:bg-white/10 flex items-center justify-between transition-colors w-full"
                            >
                               <span>Keep</span>
                            </button>
                            <button
                               onClick={() => {
                                 navigator.clipboard.writeText(message.text || '');
                                 toast.success('Copied to clipboard');
                                 setActiveContextMenuId(null);
                               }}
                               className="px-4 py-2 text-sm font-bold text-white hover:bg-white/10 flex items-center justify-between transition-colors w-full"
                            >
                               <span>Copy</span>
                            </button>
                            <button
                               onClick={() => {
                                 setMessageToForward(message);
                                 setIsForwardModalOpen(true);
                                 setActiveContextMenuId(null);
                               }}
                               className="px-4 py-2 text-sm font-bold text-white hover:bg-white/10 flex items-center justify-between transition-colors w-full"
                            >
                               <span>Forward</span>
                            </button>
                            <button onClick={() => {
                              console.log('Create Group Button Tapped - State Updated');
                              setIsGroupModalOpen(true);
                            }} className="px-4 py-2 text-sm font-bold text-white hover:bg-white/10 flex items-center justify-between transition-colors w-full">
                               <span>Create Group with User</span>
                            </button>

                            <button
                               onClick={() => {
                                 if (isAdmin) {
                                    setAdminDeleteMessageId(message.id);
                                    setActiveContextMenuId(null);
                                 } else {
                                    handleDeleteForMe(message.id);
                                 }
                               }}
                               className="px-4 py-2 text-sm font-bold text-red-400 hover:bg-white/10 flex items-center justify-between transition-colors w-full"
                            >
                               <span>Delete</span>
                            </button>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                    {message.replyToText && (
                      <div className={`mb-2 p-2 rounded-lg text-sm border-l-2 transform-gpu shadow-inner ${isUser ? 'bg-white/10 border-blue-300 text-blue-50' : 'bg-black/20 border-white/30 text-gray-200'}`}>
                         <span className="font-bold text-[10px] uppercase tracking-wider opacity-75 mb-0.5 block">
                           {message.replyToSender === 'user' ? (currentUserProfile?.name || 'You') : (message.replyToSenderName || (isGroupChat ? 'Member' : (currentOtherUserProfile?.name || 'User')))}
                         </span>
                         <span className="line-clamp-2 text-xs italic">{message.replyToText}</span>
                      </div>
                    )}
                    {msgText.startsWith('[FORWARDED]\n') && !msgText.replace('[FORWARDED]\n', '') && (
                      <span className="text-[10px] italic text-white/50 mb-1 flex items-center"><Send size={10} className="mr-1 inline" /> Forwarded</span>
                    )}
                    {message.imageUrl && (
                      <div
                        className={`mb-1.5 relative overflow-hidden rounded-xl border border-white/10 ${message.isViewOnce && !message.viewedBy?.includes(user?.id || '') ? 'cursor-pointer' : (message.isViewOnce && message.viewedBy?.includes(user?.id || '') ? 'cursor-default' : 'cursor-zoom-in group')} bg-[#10131C]/95`}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (message.isViewOnce) {
                            if (!message.viewedBy?.includes(user?.id || '')) {
                              handleUnlockViewOnce(message);
                            }
                          } else {
                            setLightboxImage(message.imageUrl!);
                            setLightboxMessageId(message.id);
                          }
                        }}
                      >
                        {message.isViewOnce ? (
                           message.viewedBy?.includes(user?.id || '') ? (
                             <div className="w-[200px] h-[150px] bg-white/5 flex flex-col items-center justify-center text-white/40">
                               <EyeOff size={32} className="mb-2 opacity-50" />
                               <span className="text-xs font-bold uppercase tracking-widest">Opened</span>
                             </div>
                           ) : (
                             <div className="w-[200px] h-[150px] relative overflow-hidden rounded-xl">
                               <div className="absolute inset-0 bg-[#0A0C12]/95 z-10 flex flex-col items-center justify-center text-amber-500">
                                 {shatterEffectId === message.id ? (
                                   <div className="relative w-full h-full">
                                     {/* Shatter shards */}
                                     {[...Array(6)].map((_, i) => (
                                       <motion.div
                                         key={i}
                                         initial={{ x: 0, y: 0, opacity: 1, scale: 1, rotate: 0 }}
                                         animate={{
                                           x: (Math.random() - 0.5) * 200,
                                           y: (Math.random() - 0.5) * 200,
                                           opacity: 0,
                                           scale: 0,
                                           rotate: (Math.random() - 0.5) * 180
                                         }}
                                         transition={{ duration: 0.6, ease: "easeOut" }}
                                         className="absolute top-1/2 left-1/2 w-8 h-8 bg-white/90"
                                         style={{ clipPath: 'polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%)' }}
                                       />
                                     ))}
                                   </div>
                                 ) : (
                                   <>
                                     <Lock size={36} className="mb-3 animate-pulse drop-shadow-[0_0_20px_rgba(245,158,11,0.9)]" />
                                     <span className="text-[10px] font-bold uppercase tracking-widest text-center px-4 leading-tight text-amber-400">Tap to Unlock<br/>(10 Coins)</span>
                                   </>
                                 )}
                               </div>
                             </div>
                           )
                        ) : (
                          <>
                            {isVideo ? (
                              <video
                                src={message.imageUrl}
                                controls
                                playsInline
                                className="max-w-[200px] w-full rounded-xl object-cover transition-transform duration-500 group-hover:scale-105"
                                onClick={(e) => e.stopPropagation()}
                              />
                            ) : (
                              <motion.img
                                layoutId={`image-${message.imageUrl}`}
                                src={message.imageUrl}
                                alt="Uploaded media"
                                className="max-w-[200px] w-full rounded-xl object-cover transition-transform duration-500 group-hover:scale-105"
                              />
                            )}
                            <div className="absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-colors pointer-events-none" />
                          </>
                        )}
                      </div>
                    )}

                    {(message.messageType as any) === 'missed_call' && (
                      <div className="flex items-center space-x-2 p-2 bg-red-500/20 border border-red-500/30 rounded-lg">
                        <Phone className="w-5 h-5 text-red-400" />
                        <div className="flex flex-col">
                          <span className="text-red-400 font-semibold text-sm">Missed Call</span>
                          <span className="text-white/60 text-xs">Tap to call back</span>
                        </div>
                      </div>
                    )}

                    {message.messageType === 'gift' && (
                      <div className={`p-4 rounded-2xl border relative overflow-hidden flex flex-col items-center min-w-[220px] shadow-2xl ${
                        message.giftName?.toLowerCase().includes('serpent') ? 'bg-gradient-to-br from-cyan-950/80 via-slate-900 to-emerald-950/60 border-cyan-400/50 shadow-[0_0_25px_rgba(34,211,238,0.3)]' :
                        message.giftName === 'Coffee' ? 'bg-amber-950/50 border-amber-500/40 shadow-[0_0_20px_rgba(245,158,11,0.25)]' :
                        message.giftName === 'Rose' ? 'bg-rose-950/50 border-rose-500/40 shadow-[0_0_20px_rgba(244,63,94,0.25)]' :
                        message.giftName === 'Diamond' ? 'bg-cyan-950/50 border-cyan-400/40 shadow-[0_0_25px_rgba(34,211,238,0.35)]' :
                        message.giftName === 'Crown' ? 'bg-gradient-to-br from-amber-500/25 to-purple-900/50 border-yellow-400/60 shadow-[0_0_25px_rgba(250,204,21,0.45)]' :
                        message.giftName === 'Galaxy' ? 'bg-black border border-purple-500/70 shadow-[0_0_25px_rgba(168,85,247,0.45)]' :
                        message.giftName?.toLowerCase().includes('god') ? 'bg-gradient-to-br from-amber-500/35 via-orange-950/60 to-black border-amber-400 shadow-[0_0_30px_rgba(251,191,36,0.55)]' :
                        'bg-gradient-to-br from-amber-500/20 to-slate-900 border-amber-400/40'
                      }`}>
                         {message.giftName === 'Galaxy' && (
                            <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-fuchsia-600/25 via-purple-900/25 to-transparent z-0"></div>
                         )}
                         <div className="relative z-10 text-3xl mb-1.5 drop-shadow-[0_0_15px_rgba(251,191,36,0.6)]">
                           {message.giftName?.toLowerCase().includes('serpent') ? '🐍' :
                            message.giftName === 'Coffee' ? '☕' :
                            message.giftName === 'Rose' ? '🌹' :
                            message.giftName === 'Diamond' ? '💎' :
                            message.giftName === 'Crown' ? '👑' :
                            message.giftName === 'Galaxy' ? '🌌' :
                            message.giftName?.toLowerCase().includes('god') ? '⚡🔥' : '🎁'}
                         </div>
                         <div className={`relative z-10 font-black text-sm text-center tracking-wide ${
                             message.giftName === 'Galaxy' ? 'bg-gradient-to-r from-purple-300 via-pink-400 to-amber-300 bg-[length:200%_auto] animate-pulse bg-clip-text text-transparent' :
                             message.giftName === 'Crown' || message.giftName?.toLowerCase().includes('god') ? 'text-yellow-300 drop-shadow-md' :
                             'text-white'
                         }`}>
                             {isUser ? `Sent a ${message.giftName}` : `Received a ${message.giftName}`}
                         </div>
                         <div className="relative z-10 mt-2 px-3 py-1 rounded-full bg-amber-400/20 border border-amber-400/40 text-amber-300 text-[11px] font-black uppercase tracking-wider shadow-inner">
                           {isUser ? `${message.giftCost} Coins Gifted` : `+${message.giftCost} Coins Credited to Wallet`}
                         </div>
                      </div>
                    )}

                    {message.audioUrl && (
                      <div className="mb-1.5 space-y-1.5">
                        <AudioPlayer src={message.audioUrl} />
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleTranscribeAudio(message.id, message.audioUrl!);
                            }}
                            disabled={transcribingMsgId === message.id}
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black tracking-wide border transition-colors ${
                              audioTranscripts[message.id]
                                ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                                : 'bg-black/30 hover:bg-black/50 border-white/15 text-white/80 hover:text-white'
                            }`}
                          >
                            {transcribingMsgId === message.id ? (
                              <>
                                <Loader2 size={10} className="animate-spin" /> Transcribing...
                              </>
                            ) : (
                              <>
                                {!isPro && !isPremium && <Lock size={9} className="text-amber-300" />}
                                <span>{audioTranscripts[message.id] ? 'Aa Hide' : 'Aa Read'}</span>
                              </>
                            )}
                          </button>
                        </div>
                        {audioTranscripts[message.id] && (
                          <div className="rounded-xl bg-black/40 border border-amber-400/30 px-2.5 py-1.5 text-xs text-amber-50 leading-relaxed">
                            <span className="text-[9px] font-black uppercase tracking-widest text-amber-300 block mb-0.5">
                              🎙️ Transcript
                            </span>
                            {audioTranscripts[message.id]}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Render message text natively with our new function */}

                  {(message as any).messageType === 'poll' && (
                     <div className="mb-2 p-3 bg-black/40 rounded-xl border border-purple-500/30 flex flex-col shrink-0 min-w-[200px]">
                        <span className="text-sm font-bold text-white mb-2">📊 {(message as any).text}</span>
                        <div className="space-y-2">
                           <button className="w-full text-left bg-white/5 hover:bg-white/10 px-3 py-1.5 rounded-lg text-sm transition-colors border border-white/10">Option 1</button>
                           <button className="w-full text-left bg-white/5 hover:bg-white/10 px-3 py-1.5 rounded-lg text-sm transition-colors border border-white/10">Option 2</button>
                        </div>
                     </div>
                  )}
                  {(message as any).messageType === 'event' && (
                     <div className="mb-2 p-3 bg-black/40 rounded-xl border border-amber-500/30 flex flex-col shrink-0 min-w-[200px]">
                        <span className="text-sm font-bold text-white mb-1">🗓️ {(message as any).text}</span>
                        <span className="text-xs text-white/60 mb-2">Group Event</span>
                        <button className="w-full bg-amber-500/20 hover:bg-amber-500/30 text-amber-400 font-bold px-3 py-1.5 rounded-lg text-sm transition-colors">Going</button>
                     </div>
                  )}
                    {message.text && message.messageType !== 'gift' && (
      <div className="text-[15px] leading-relaxed break-words whitespace-pre-wrap font-medium">
         {typeof message.text === "string" && message.text.includes("/invite/")
            ? renderInviteLink(message.text)
            : renderMessageContent({...message, text: typeof message.text === "string" ? renderTextWithMentions(message.text) : message.text}, user?.id || "")}
      </div>
  )}
                    {/* Feature 1 (Pro/Premium): 1-Tap Auto-Translate inline below incoming text messages */}
                    {!isUser &&
                      typeof message.text === 'string' &&
                      message.text.trim().length > 0 &&
                      message.messageType !== 'gift' &&
                      (message as any).messageType !== 'poll' &&
                      (message as any).messageType !== 'event' &&
                      !message.text.startsWith('$$PROFILE_SHARE$$') && (
                        <div className="mt-1.5 space-y-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleTranslateMessage(message.id, message.text);
                            }}
                            disabled={translatingMsgId === message.id}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold transition-colors border ${
                              translationsByMsgId[message.id]
                                ? 'bg-cyan-500/20 border-cyan-400/40 text-cyan-200'
                                : 'bg-white/5 hover:bg-white/15 border-white/10 text-zinc-300 hover:text-white'
                            }`}
                          >
                            {translatingMsgId === message.id ? (
                              <>
                                <Loader2 size={10} className="animate-spin" /> Translating...
                              </>
                            ) : (
                              <>
                                <Globe size={10} className="text-cyan-300" />
                                <span>{translationsByMsgId[message.id] ? 'Hide translation' : 'Translate'}</span>
                                {!isPro && !isPremium && <Lock size={9} className="text-amber-300 ml-0.5" />}
                              </>
                            )}
                          </button>
                          {translationsByMsgId[message.id] && (
                            <div className="rounded-xl bg-cyan-500/10 border border-cyan-400/30 px-2.5 py-1.5 text-xs text-cyan-50 leading-relaxed">
                              <span className="text-[9px] font-black uppercase tracking-widest text-cyan-300 block mb-0.5">
                                🌐 Translated from {translationsByMsgId[message.id].lang}
                              </span>
                              {translationsByMsgId[message.id].text}
                            </div>
                          )}
                        </div>
                      )}
                    {/* Meta Row (Time & Status) */}
                    <div
                      className={`flex items-center justify-end mt-1.5 space-x-1.5 opacity-80 ${
                        isUser ? 'text-blue-100' : 'text-gray-400'
                      }`}
                    >
                      <span className="text-[10px] tracking-wide font-medium">{formatTime(message.timestamp)}</span>
                      {isUser && renderStatus(message.status)}
                    </div>
                  </div>

                  {/* Active Reactions Display */}
                  {message.reactions.length > 0 && (
                     <div className={`absolute -bottom-3.5 ${isUser ? 'right-2' : 'left-2'} z-10 flex items-center bg-white/10 transform-gpu border border-white/20 rounded-full px-1.5 py-0.5 shadow-[0_4px_16px_rgba(0,0,0,0.3)]`}>
                       {message.reactions.map((r, i) => (
                         <span key={i} className="text-[11px] leading-none drop-shadow-md">{r}</span>
                       ))}
                     </div>
                  )}
                </motion.div>
              </div>
            </motion.div>
          );
        })}
        <div ref={messagesEndRef} className="h-2" />
      </main>

      {/* Input Area */}
      {(isBlockedByMe || isBlockedByThem) ? (
        <div className="fixed bottom-0 left-0 right-0 z-50 bg-[#050505]/95 transform-gpu border-t border-red-900/50 p-4 flex justify-center pb-safe">
          {isBlockedByMe ? (
            <button
              onClick={async () => {
                if (!user || !currentOtherUserProfile) return;
                const { error } = await supabase.from('blocked_users').delete().eq('blocker_id', user.id).eq('blocked_id', currentOtherUserProfile.id);
                if (error) {
                   toast.error(`Unblock Failed: ${error.message}`);
                   return;
                }
                setIsBlockedByMe(false);
                toast.success("Contact restored.");
              }}
              className="px-6 py-3 rounded-full bg-white/5 border border-white/10 hover:bg-white/10 text-white/70 text-xs font-bold uppercase tracking-widest flex items-center gap-2"
            >
              <Lock size={16} className="text-emerald-500" />
              Tap to Unblock & Resume
            </button>
          ) : (
            <div className="flex flex-col items-center justify-center cursor-not-allowed">
              <Lock className="text-red-500 mb-1" size={20} />
              <p className="text-red-400 font-bold tracking-widest text-xs uppercase">User Blocked</p>
            </div>
          )}
        </div>
      ) : (
        <footer className="bg-white/5 transform-gpu border-t border-white/10 shadow-[0_8px_32px_rgba(0,0,0,0.37)] p-4 pb-safe shrink-0 w-full flex flex-col">
        <AnimatePresence>
          {mediaPreviewUrl && (
            <MediaPreview
              url={mediaPreviewUrl}
              onCancel={cancelMediaPreview}
              onSend={handleMediaSend}
              isUploading={isUploading}
              isViewOnce={isViewOnceMode}
              onToggleViewOnce={() => setIsViewOnceMode(!isViewOnceMode)}
              caption={mediaCaption}
              onCaptionChange={(e) => setMediaCaption(e.target.value)}
              isVideo={mediaFile ? (typeof mediaFile.type === 'string' && (mediaFile.type.startsWith('video/') || /\.(mp4|mov|webm|mkv|m4v|avi)$/i.test(mediaFile.name))) : false}
            />
          )}
        </AnimatePresence>
        <AnimatePresence>
          {replyingTo && (
            <motion.div
              initial={{ opacity: 0, y: 10, height: 0 }}
              animate={{ opacity: 1, y: 0, height: 'auto' }}
              exit={{ opacity: 0, y: 10, height: 0 }}
              className="bg-white/5 transform-gpu border border-white/20 rounded-t-2xl px-4 py-2 flex items-center justify-between mb-2 shadow-[0_8px_32px_rgba(0,0,0,0.5)]"
            >
               <div className="flex flex-col flex-1 truncate pr-4">
                 <span className="text-xs font-bold text-blue-400 mb-0.5">
                    Replying to {replyingTo.sender === 'user' ? 'yourself' : (replyingTo.senderName || 'Member')}
                 </span>
                 <span className="text-sm text-gray-300 truncate">{replyingTo.text}</span>
               </div>
               <button type="button" onClick={() => setReplyingTo(null)} className="text-gray-400 hover:text-white p-1 bg-gray-700/50 rounded-full">
                 <X size={16} />
               </button>
            </motion.div>
          )}
        </AnimatePresence>

      {isGroupChat && groupMembers.find(m => m.profiles?.id === user?.id)?.has_accepted_invite === false && (
        <div className="bg-[#1c1c1e]/90 transform-gpu border-t border-white/5 p-4 flex flex-col items-center justify-center space-y-3 shrink-0 relative z-20 w-full mb-2 rounded-2xl">
           <p className="text-white/70 text-sm">You were added to this group</p>
           <div className="flex w-full space-x-3 max-w-sm">
             <button className="flex-1 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-white/90 text-sm font-semibold transition-colors">Exit group</button>
             <button className="flex-1 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-400 text-sm font-semibold transition-colors border border-emerald-500/30">Stay</button>
           </div>
        </div>
      )}
{!canSendMessages ? (
        <div className="w-full py-3.5 px-4 bg-red-950/60 transform-gpu rounded-3xl border border-red-500/40 relative z-20 flex flex-col sm:flex-row items-center justify-between gap-2 text-center sm:text-left">
          <span className="text-red-200 text-xs sm:text-sm font-bold">
            🔒 This group chat has been locked by the Administrator. Only Admins can post right now.
          </span>
          <div className="flex items-center gap-2 opacity-40 pointer-events-none select-none">
            <button type="button" disabled className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center">
              <Gift size={18} />
            </button>
            <button type="button" disabled className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center">
              <Mic size={18} />
            </button>
          </div>
        </div>
      ) : (
        <>
          {wingmanChips.length > 0 && (
            <div className="mb-2 rounded-2xl bg-[#111116]/95 border border-amber-400/30 p-2.5 shadow-xl transform-gpu">
              <div className="flex items-center justify-between px-1 mb-1.5">
                <span className="text-[10px] font-black uppercase tracking-[0.18em] text-amber-300 flex items-center gap-1">
                  <Sparkles size={11} className="text-amber-400" /> AI Wingman Replies — Tap to use
                </span>
                <button
                  type="button"
                  onClick={() => setWingmanChips([])}
                  className="text-[11px] text-zinc-400 hover:text-white px-1"
                  aria-label="Close AI Wingman suggestions"
                >
                  <X size={13} />
                </button>
              </div>
              <div className="flex flex-col sm:flex-row gap-1.5">
                {wingmanChips.map((chip) => (
                  <button
                    key={chip.style}
                    type="button"
                    onClick={() => {
                      setInputValue(chip.text);
                      setWingmanChips([]);
                      inputRef.current?.focus();
                    }}
                    className="flex-1 text-left rounded-xl bg-white/[0.05] hover:bg-amber-500/15 border border-white/10 hover:border-amber-400/50 px-2.5 py-2 transition-all"
                  >
                    <span className="block text-[10px] font-black text-amber-300 mb-0.5">
                      {chip.label}
                    </span>
                    <span className="block text-xs text-zinc-100 leading-snug line-clamp-2">
                      {chip.text}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Module 9: Subtle 1-Tap Quick Gift Chip when partner playfully hints for a gift */}
          {!isGroupChat &&
            !isLegacyBotProfile(currentOtherUserProfile) &&
            !(currentUserProfile as any)?.persona_kind &&
            !(currentUserProfile as any)?.is_bot &&
            lastIncomingGiftHint && (
              <div className="mb-2 flex items-center justify-between gap-2 rounded-2xl border border-amber-400/40 bg-gradient-to-r from-amber-500/15 via-fuchsia-500/15 to-amber-500/10 px-3 py-2 transform-gpu shadow-[0_8px_24px_rgba(245,196,81,0.16)]">
                <span className="text-[11px] font-bold text-amber-100 truncate">
                  ✨ Surprise {currentOtherUserProfile?.name || 'them'} right now
                </span>
                <button
                  type="button"
                  onClick={() => setIsGiftModalOpen(true)}
                  className="shrink-0 rounded-full bg-gradient-to-r from-amber-400 via-yellow-400 to-rose-400 px-3 py-1 text-[11px] font-black text-black shadow-[0_4px_14px_rgba(245,196,81,0.35)] hover:brightness-105 active:scale-95 transition cursor-pointer"
                >
                  {lastIncomingGiftHint.chipLabel}
                </button>
              </div>
            )}

        <form
          onSubmit={handleSendMessage}
          className="flex items-end bg-[#10131C]/95 border border-white/10 rounded-3xl pr-1.5 pl-4 py-1.5 focus-within:ring-1 focus-within:ring-white/20 transition-shadow shadow-[0_8px_32px_rgba(0,0,0,0.5)] relative z-10"
        >


          <input
            type="file"
            accept="image/*,video/mp4,video/webm,video/quicktime,video/*"
            ref={fileInputRef}
            onChange={handleFileUpload}
            className="hidden"
          />

          {mentionQuery !== null && isGroupChat && (
              <div className="absolute bottom-full mb-2 left-0 w-64 max-h-48 overflow-y-auto bg-black/90 transform-gpu border border-white/10 rounded-xl shadow-2xl z-50 py-1">
                  {isAdmin && (
                      <div onClick={() => { setInputValue(prev => prev.slice(0, inputRef.current?.selectionStart || 0).replace(/@\w*$/, `@everyone `) + prev.slice(inputRef.current?.selectionStart || 0)); setMentionQuery(null); inputRef.current?.focus(); }} className="flex items-center gap-3 px-3 py-2 hover:bg-white/10 cursor-pointer transition-colors">
                          <div className="w-8 h-8 rounded-full bg-fuchsia-500/20 flex items-center justify-center text-fuchsia-400 font-black shrink-0">@</div>
                          <div className="flex flex-col min-w-0">
                              <span className="text-sm font-bold text-white truncate">Everyone</span>
                              <span className="text-xs text-white/50 truncate">Notify all members</span>
                          </div>
                      </div>
                  )}
                  {groupMembers.filter(m => m.profiles && (m.profiles.username?.toLowerCase().includes(mentionQuery.toLowerCase()) || m.profiles.full_name?.toLowerCase().includes(mentionQuery.toLowerCase()))).map(m => (
                      <div key={m.user_id} onClick={() => { setInputValue(prev => prev.slice(0, inputRef.current?.selectionStart).replace(/@\w*$/, `@${m.profiles.username} `) + prev.slice(inputRef.current?.selectionStart || 0)); setMentionQuery(null); inputRef.current?.focus(); }} className="flex items-center gap-3 px-3 py-2 hover:bg-white/10 cursor-pointer transition-colors">
                          <img src={m.profiles.avatar_url || ""} className="w-8 h-8 rounded-full object-cover shrink-0 bg-white/10" />
                          <div className="flex flex-col min-w-0">
                              <span className="text-sm font-bold text-white truncate">{m.profiles.full_name || m.profiles.username}</span>
                              <span className="text-xs text-white/50 truncate">@{m.profiles.username}</span>
                          </div>
                      </div>
                  ))}
              </div>
          )}

          <textarea
            ref={inputRef}
            value={inputValue}
            onChange={(e) => {
               const val = e.target.value;
               setInputValue(val);
               const cursorPosition = e.target.selectionStart;
               const textBeforeCursor = val.slice(0, cursorPosition);
               const match = textBeforeCursor.match(/@(\w*)$/);
               if (match) {
                   setMentionQuery(match[1]);
               } else {
                   setMentionQuery(null);
               }
               if (currentOtherUserProfile && !(currentOtherUserProfile as any).isGroup && !isLegacyBotProfile(currentOtherUserProfile)) {
                 if (myTypingStopTimerRef.current) {
                   clearTimeout(myTypingStopTimerRef.current);
                   myTypingStopTimerRef.current = null;
                 }
                 if (!val.trim()) {
                   broadcastMyTyping(currentOtherUserProfile.id, false);
                 } else {
                   const now = Date.now();
                   if (now - lastMyTypingSentRef.current > 2400) {
                     lastMyTypingSentRef.current = now;
                     broadcastMyTyping(currentOtherUserProfile.id, true);
                   }
                   myTypingStopTimerRef.current = setTimeout(() => {
                     broadcastMyTyping(currentOtherUserProfile.id, false);
                   }, 3500);
                 }
               }
            }}
            onBlur={() => {
              if (currentOtherUserProfile && !(currentOtherUserProfile as any).isGroup && !isLegacyBotProfile(currentOtherUserProfile)) {
                broadcastMyTyping(currentOtherUserProfile.id, false);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSendMessage(e);
              }
            }}
            placeholder={isGroupChat ? "Type a group message..." : "Type a message..."}
            rows={1}
            className="flex-1 bg-transparent border-none focus:ring-0 text-white placeholder-white/50 py-2.5 outline-none text-[15px] resize-none min-h-[44px] max-h-32 px-2"
          />

          <div className="flex items-center space-x-1.5 ml-1 mb-0.5 self-end">
            {!isLegacyBotProfile(currentOtherUserProfile) && (
              <motion.button
                whileTap={{ scale: 0.9 }}
                type="button"
                onClick={handleAskWingman}
                disabled={loadingWingman}
                title="AI Wingman Smart Replies (Pro & Premium)"
                aria-label="AI Wingman Smart Replies"
                className="w-9 h-9 shrink-0 rounded-full bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/35 text-amber-300 flex items-center justify-center transition-all disabled:opacity-50"
              >
                {loadingWingman ? (
                  <Loader2 size={16} className="animate-spin text-amber-300" />
                ) : (
                  <Sparkles size={16} className="text-amber-300" />
                )}
              </motion.button>
            )}

            {!inputValue.trim() && (
                <motion.button
                  whileTap={{ scale: 0.9 }}
                  type="button"
                  onClick={handleCameraClick}
                  disabled={isUploading}
                  className="w-10 h-10 shrink-0 text-gray-400 hover:text-white bg-transparent rounded-full flex items-center justify-center transition-all disabled:opacity-50"
                  aria-label="Upload Image"
                >
                  {isUploading ? (
                    <div className="w-4 h-4 border-2 border-t-blue-500 border-gray-400 rounded-full animate-spin"></div>
                  ) : (
                    <Camera size={22} />
                  )}
                </motion.button>
            )}

            {!isGroupChat &&
              !isLegacyBotProfile(currentOtherUserProfile) &&
              !(currentUserProfile as any)?.persona_kind &&
              !(currentUserProfile as any)?.is_bot &&
              !inputValue.trim() && (
            <motion.button
              whileTap={{ scale: 0.9 }}
              type="button"
              onClick={() => setIsGiftModalOpen(true)}
              className="w-10 h-10 shrink-0 text-gray-400 hover:text-yellow-500 bg-transparent rounded-full flex items-center justify-center transition-all"
              aria-label="Send Gift"
            >
              <Gift size={22} />
            </motion.button>
            )}

            {inputValue.trim() ? (
                <motion.button
                  initial={{ scale: 0.5, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  whileTap={{ scale: 0.9 }}
                  type="submit"
                  className="w-10 h-10 shrink-0 bg-emerald-500 text-white rounded-full flex items-center justify-center focus:outline-none shadow-lg shadow-emerald-500/20"
                >
                  <Send size={18} className="ml-0.5" />
                </motion.button>
            ) : (
                <motion.button
                  whileTap={{ scale: 0.9 }}
                  type="button"
                  onClick={toggleRecording}
                  disabled={isUploading && !isRecording}
                  className={`w-10 h-10 shrink-0 rounded-full flex items-center justify-center transition-all disabled:opacity-50 ${
                    isRecording
                      ? 'bg-red-500/20 text-red-500 hover:bg-red-500/30 animate-pulse'
                      : 'text-gray-400 hover:text-white bg-transparent'
                  }`}
                  aria-label="Record Voice Note"
                >
                  {isRecording ? (
                    <span className="w-3 h-3 bg-red-500 rounded-sm"></span>
                  ) : (
                    <Mic size={22} />
                  )}
                </motion.button>
            )}
          </div>
        </form>
        </>
          )}

        <p className="text-center text-[10px] text-gray-600 mt-2 font-medium tracking-wide">
          Double-tap a message to react
        </p>
      </footer>
      )}

      <AnimatePresence>
         {isGroupModalOpen && (
            <CreateGroupModal
               isOpen={isGroupModalOpen}
               onClose={() => setIsGroupModalOpen(false)}
               userId={user?.id || ''}
               acceptedFriends={exploreUsers.filter(
                 (u) => !u.isGroup && !u.is_bot && u.id !== AI_FRIENDS_BOT_ID && u.id !== SUPPORT_BOT_ID
               )}
               onGroupCreated={(room, members) => {
                   setIsGroupModalOpen(false);
                   setRefreshChatsKey(prev => prev + 1);
                   if (room) {
                       const groupProfile = {
                           id: room.id,
                           name: room.name,
                           avatarInitials: (room.name || 'GR').substring(0, 2).toUpperCase(),
                           avatarUrl: room.avatar_url,
                           bio: room.description || 'Group Chat',
                           isGroup: true,
                           isOnline: true,
                       };
                       setOtherUserProfile(groupProfile as any);
                       setGroupDetails(room);
                       if (members) {
                           setGroupMembers(members);
                       }
                   }
               }}
            />
         )}
      </AnimatePresence>





      {/* Theme & Wallpaper Modal */}
      <AnimatePresence>
        {isThemeModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[200] bg-black/80 transform-gpu flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 20 }}
              className="bg-[#111] border border-white/10 rounded-3xl w-full max-w-md overflow-hidden shadow-2xl"
            >
              <div className="p-4 border-b border-white/10 flex justify-between items-center">
                <h3 className="text-white font-bold text-lg">Theme & Wallpaper</h3>
                <button onClick={() => setIsThemeModalOpen(false)} className="p-2 text-white/50 hover:text-white rounded-full bg-white/5">
                  <X size={20} />
                </button>
              </div>

              <div className="p-4 max-h-[60vh] overflow-y-auto space-y-6">
                <div>
                  <h4 className="text-white/70 text-sm font-semibold mb-3 uppercase tracking-wider">Solid Colors</h4>
                  <div className="grid grid-cols-5 gap-3">
                    {[
                      { id: 'default', value: 'bg-[#050505]', label: 'Default' },
                      { id: 'onyx', value: 'bg-[#0f1115]', label: 'Onyx' },
                      { id: 'emerald', value: 'bg-[#022c22]', label: 'Emerald' },
                      { id: 'indigo', value: 'bg-[#1e1b4b]', label: 'Indigo' },
                      { id: 'ochre', value: 'bg-[#431407]', label: 'Ochre' },
                      { id: 'charcoal', value: 'bg-[#171717]', label: 'Charcoal' }
                    ].map(theme => (
                      <div key={theme.id} className="flex flex-col items-center gap-1.5">
                        <button
                          onClick={() => saveWallpaper(theme.value)}
                          className={`w-12 h-12 rounded-full border-2 transition-all ${activeWallpaper === theme.value ? 'border-fuchsia-500 scale-110' : 'border-white/10 hover:scale-105'}`}
                          style={theme.value.startsWith('bg-[') ? {} : { backgroundColor: theme.value.replace('bg-', '') }}
                          title={theme.label}
                        >
                           <div className={`w-full h-full rounded-full ${theme.value}`} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <h4 className="text-white/70 text-sm font-semibold mb-3 uppercase tracking-wider">Abstract & Patterns</h4>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                       onClick={() => saveWallpaper('bg-gradient-to-br from-[#0f172a] via-[#1e1b4b] to-[#0f172a]')}
                       className={`h-24 rounded-2xl border-2 transition-all bg-gradient-to-br from-[#0f172a] via-[#1e1b4b] to-[#0f172a] flex items-end p-2 ${activeWallpaper === 'bg-gradient-to-br from-[#0f172a] via-[#1e1b4b] to-[#0f172a]' ? 'border-fuchsia-500' : 'border-white/10'}`}
                    >
                       <span className="text-xs font-bold text-white shadow-sm">Cosmic</span>
                    </button>
                    <button
                       onClick={() => saveWallpaper('bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-gray-700 via-gray-900 to-black')}
                       className={`h-24 rounded-2xl border-2 transition-all bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-gray-700 via-gray-900 to-black flex items-end p-2 ${activeWallpaper === 'bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-gray-700 via-gray-900 to-black' ? 'border-fuchsia-500' : 'border-white/10'}`}
                    >
                       <span className="text-xs font-bold text-white shadow-sm">Wireframe</span>
                    </button>
                  </div>
                </div>

                <div>
                  <h4 className="text-white/70 text-sm font-semibold mb-3 uppercase tracking-wider">Premium Backdrops</h4>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                       onClick={() => saveWallpaper('url(https://images.unsplash.com/photo-1534796636918-9ce8e18fb635?ixlib=rb-4.0.3&auto=format&fit=crop&w=1000&q=80)')}
                       className={`h-24 rounded-2xl border-2 transition-all bg-cover bg-center flex items-end p-2 ${activeWallpaper.includes('1534796636918') ? 'border-fuchsia-500' : 'border-white/10'}`}
                       style={{ backgroundImage: 'url(https://images.unsplash.com/photo-1534796636918-9ce8e18fb635?ixlib=rb-4.0.3&auto=format&fit=crop&w=1000&q=80)' }}
                    >
                       <span className="text-xs font-bold text-white drop-shadow-md">Nebula</span>
                    </button>
                  </div>
                </div>
              </div>

              <div className="p-4 border-t border-white/10 bg-white/5">
                <button
                  onClick={() => saveWallpaper('bg-[#050505]')}
                  className="w-full py-3 bg-white/5 hover:bg-white/10 rounded-xl text-white font-bold transition-all"
                >
                  Reset to Default
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Phase 4: Report Modal */}
      <AnimatePresence>
         {isReportModalOpen && (
            <motion.div
               initial={{ opacity: 0 }}
               animate={{ opacity: 1 }}
               exit={{ opacity: 0 }}
               className="fixed inset-0 z-[200] bg-black/80 transform-gpu flex items-center justify-center p-4"
            >
               <motion.div
                  initial={{ scale: 0.95, opacity: 0, y: 20 }}
                  animate={{ scale: 1, opacity: 1, y: 0 }}
                  exit={{ scale: 0.95, opacity: 0, y: 20 }}
                  className="bg-[#111] border border-white/10 rounded-3xl w-full max-w-sm overflow-hidden shadow-2xl p-6"
               >
                  <div className="flex flex-col items-center text-center">
                     <div className="w-16 h-16 rounded-full bg-rose-500/20 flex items-center justify-center mb-4">
                        <ShieldAlert size={32} className="text-rose-500" />
                     </div>
                     <h3 className="text-xl font-bold text-white mb-2">Report User</h3>
                     <p className="text-sm text-white/60 mb-6">
                        This report will be sent to the HorPal Trust & Safety team. The user will not be notified.
                     </p>
                  </div>

                  <div className="space-y-3 mb-6">
                     {['Spam or scam', 'Inappropriate content', 'Harassment', 'Other'].map(reason => (
                        <button
                           key={reason}
                           onClick={() => setReportReason(reason)}
                           className={`w-full py-3 px-4 rounded-xl text-sm font-medium transition-all text-left ${reportReason === reason ? 'bg-rose-500 text-white border border-rose-400/50' : 'bg-white/5 text-white/70 border border-white/10 hover:bg-white/10'}`}
                        >
                           {reason}
                        </button>
                     ))}
                     <AnimatePresence>
                        {reportReason === 'Other' && (
                           <motion.textarea
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: '120px', opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              value={reportOtherText}
                              onChange={(e) => setReportOtherText(e.target.value)}
                              className="w-full mt-4 p-4 rounded-xl bg-white/5 border border-white/10 text-white outline-none focus:border-fuchsia-500 resize-none transition-all"
                              placeholder="Type your exact reason here..."
                           />
                        )}
                     </AnimatePresence>
                  </div>

                  <div className="flex gap-3">
                     <button
                        onClick={() => { setIsReportModalOpen(false); setReportReason(''); setReportOtherText(''); }}
                        className="flex-1 py-3 bg-white/5 hover:bg-white/10 rounded-xl text-white font-bold transition-all text-sm"
                     >
                        Cancel
                     </button>
                     <button
                        disabled={reportReason === "" || (reportReason === 'Other' && reportOtherText.trim() === "")}
                        onClick={async (e) => {
                           e.preventDefault();
                           if (reportReason === "" || (reportReason === 'Other' && reportOtherText.trim() === "")) {
                              toast.error('Please provide a reason');
                              return;
                           }

                           const reportedId = currentOtherUserProfile?.id;
                           const targetId = typeof reportedId === 'string' ? reportedId : (reportedId as any)?.id;

                           if (!targetId || !user?.id) {
                              toast.error("Invalid target user ID.");
                              return;
                           }

                           const { data: { session } } = await supabase.auth.getSession();

                           const formData = new FormData();
                           formData.append('reportedUserId', targetId);
                           formData.append('reason', reportReason === 'Other' ? reportOtherText : reportReason);
                           formData.append('contentType', 'user');
                           if (session?.user?.id) formData.append('reporterId', session.user.id);
                           if (session?.access_token) formData.append('accessToken', session.access_token);

                           const result = await submitUserReport(formData);

                           // Also record inside public.safety_reports for the unified Admin Safety tab
                           try {
                              const rawReason = String(reportReason || '').toLowerCase();
                              const mappedReason = rawReason.includes('harass')
                                 ? 'harassment'
                                 : rawReason.includes('fake') || rawReason.includes('imperson')
                                 ? 'fake_profile'
                                 : rawReason.includes('under') || rawReason.includes('minor')
                                 ? 'underage'
                                 : rawReason.includes('photo') || rawReason.includes('inappropriate') || rawReason.includes('nudity')
                                 ? 'inappropriate_photos'
                                 : rawReason.includes('scam') || rawReason.includes('spam')
                                 ? 'scam'
                                 : 'other';
                              await authFetch('/api/pillar1/safety', {
                                 method: 'POST',
                                 headers: { 'Content-Type': 'application/json' },
                                 body: JSON.stringify({
                                    action: 'report',
                                    targetId,
                                    reason: mappedReason,
                                    details: reportReason === 'Other' ? reportOtherText : reportReason,
                                 }),
                              });
                           } catch {
                              /* non-blocking mirror */
                           }

                           if (!result.success) {
                              toast.error(`Report Failed: ${result.error}`);
                              console.error(result.error);
                              return;
                           }
                           toast.success('Report submitted securely');

                           if (typeof navigator !== 'undefined' && navigator.vibrate) {
                              navigator.vibrate([50, 50, 50]);
                           }

                           toast.custom((t) => (
                              <div className={`${t.visible ? 'animate-enter' : 'animate-leave'} max-w-md w-full bg-[#111] shadow-2xl rounded-2xl pointer-events-auto flex ring-1 ring-white/10`}>
                                <div className="flex-1 w-0 p-4">
                                  <div className="flex items-start">
                                    <div className="flex-shrink-0 pt-0.5">
                                      <ShieldCheck className="text-emerald-500" size={24} />
                                    </div>
                                    <div className="ml-3 flex-1">
                                      <p className="text-sm font-medium text-white">Report secured.</p>
                                      <p className="mt-1 text-sm text-gray-400">Trust & Safety notified.</p>

                                      {!isBlockedByMe && (
                                        <button
                                          onClick={() => {
                                            toast.dismiss(t.id);
                                            toggleBlock();
                                          }}
                                          className="mt-3 px-4 py-1.5 bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/30 text-rose-400 text-xs font-bold rounded-lg transition-all"
                                        >
                                          Block User Now
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              </div>
                            ), { duration: 5000 });

                           setIsReportModalOpen(false);
                           setReportReason('');
                        }}
                        className="flex-1 py-3 bg-gradient-to-r from-red-600 to-rose-500 hover:from-red-500 hover:to-rose-400 rounded-xl text-white font-bold transition-all text-sm shadow-[0_0_30px_rgba(225,29,72,0.5)]"
                     >
                        Submit Report
                     </button>
                  </div>
               </motion.div>
            </motion.div>
         )}
      </AnimatePresence>

      {/* Phase 4: Forward Contact Modal */}
      <AnimatePresence>
         {isForwardContactModalOpen && (
            <motion.div
               initial={{ opacity: 0 }}
               animate={{ opacity: 1 }}
               exit={{ opacity: 0 }}
               className="fixed inset-0 z-[200] bg-black/80 transform-gpu flex items-center justify-center p-4"
            >
               <motion.div
                  initial={{ scale: 0.95, opacity: 0, y: 20 }}
                  animate={{ scale: 1, opacity: 1, y: 0 }}
                  exit={{ scale: 0.95, opacity: 0, y: 20 }}
                  className="bg-[#111] border border-white/10 rounded-3xl w-full max-w-sm overflow-hidden shadow-2xl flex flex-col max-h-[80vh]"
               >
                  <div className="p-4 border-b border-white/10 flex justify-between items-center bg-white/5">
                     <h3 className="text-white font-bold text-lg flex items-center gap-2">
                        <Share size={18} className="text-fuchsia-400" /> Share Contact
                     </h3>
                     <button onClick={() => setIsForwardContactModalOpen(false)} className="p-2 text-white/50 hover:text-white rounded-full hover:bg-white/10">
                        <X size={20} />
                     </button>
                  </div>

                  <div className="p-4 flex-1 overflow-y-auto space-y-2">
                     <p className="text-xs text-white/50 mb-4 px-1 uppercase tracking-wider font-semibold">Select a chat to share with:</p>

                     {Array.from(exploreUsers).filter((u: any) => u.id !== currentOtherUserProfile?.id && !u.isGroup).map((u: any) => (
                        <div key={u.id} className="flex items-center justify-between p-3 rounded-2xl hover:bg-white/10 cursor-pointer transition-colors border border-transparent hover:border-white/10" onClick={async () => {
                           // Forward logic
                           setIsForwardContactModalOpen(false);
                           const toastId = toast.loading('Sharing contact...');
                           try {
                              await supabase.from('messages').insert({
                                 sender_id: user?.id,
                                 receiver_id: u.id,
                                 content: `$$PROFILE_SHARE$$${currentOtherUserProfile?.id}`,
                                 status: 'sent'
                              });
                              toast.success('Profile forwarded to DM.', { id: toastId });
                           } catch (err) {
                              toast.error('Failed to share contact', { id: toastId });
                           }
                        }}>
                           <div className="flex items-center gap-3">
                              <img src={u.avatarUrl || '/placeholder.svg'} alt={u.name} className="w-10 h-10 rounded-full object-cover border border-white/20" />
                              <span className="text-white font-medium text-sm">{u.name}</span>
                           </div>
                           <div className="w-8 h-8 rounded-full bg-white/5 flex items-center justify-center text-white/50 group-hover:text-fuchsia-400 group-hover:bg-fuchsia-500/20 transition-all">
                              <Send size={14} />
                           </div>
                        </div>
                     ))}
                  </div>
               </motion.div>
            </motion.div>
         )}
      </AnimatePresence>

      {/* WhatsApp Exit Group Confirmation Modal */}
      <AnimatePresence>
         {isExitGroupConfirmOpen && (
            <motion.div
               initial={{ opacity: 0 }}
               animate={{ opacity: 1 }}
               exit={{ opacity: 0 }}
               className="fixed inset-0 z-[100000] bg-black/80 transform-gpu flex items-center justify-center p-4"
            >
               <motion.div
                  initial={{ scale: 0.95, opacity: 0, y: 20 }}
                  animate={{ scale: 1, opacity: 1, y: 0 }}
                  exit={{ scale: 0.95, opacity: 0, y: 20 }}
                  className="bg-[#111820] border border-white/10 rounded-3xl w-full max-w-sm overflow-hidden p-6 shadow-2xl"
               >
                  <h3 className="text-xl font-bold text-white mb-2">Exit group: "{currentOtherUserProfile?.name}"?</h3>
                  <p className="text-sm text-white/60 mb-4">Only admins are notified when you leave a group.</p>

                  <div className="bg-white/5 p-3.5 rounded-2xl mb-6 flex items-start gap-3 cursor-pointer hover:bg-white/10 transition-colors" onClick={() => setReportOnExit(!reportOnExit)}>
                     <div className={`w-5 h-5 rounded border mt-0.5 flex items-center justify-center transition-all ${reportOnExit ? 'bg-emerald-500 border-emerald-500' : 'border-white/30'}`}>
                        {reportOnExit && <Check size={14} className="text-black font-bold" />}
                     </div>
                     <div className="flex-1">
                        <span className="text-white text-sm font-bold block">Report group</span>
                        <span className="text-[11px] text-white/50 leading-tight block mt-1">The last 5 messages in this group will be sent to HorPal Trust & Safety. No one in this group will know about this report.</span>
                     </div>
                  </div>

                  <div className="flex flex-col gap-2">
                     <button
                        onClick={async (e) => {
                           e.preventDefault();
                           if (!user || !currentOtherUserProfile) return;
                           const targetId = currentOtherUserProfile.id;

                           if (reportOnExit) {
                               const { data: { session } } = await supabase.auth.getSession();

                               const formData = new FormData();
                               formData.append('reportedUserId', targetId);
                               formData.append('contentType', 'group');
                               formData.append('reason', 'Reported on exit');
                               if (session?.user?.id) formData.append('reporterId', session.user.id);
                               if (session?.access_token) formData.append('accessToken', session.access_token);

                               const result = await submitUserReport(formData);
                               if (result.success) {
                                   toast.success('Report submitted securely');
                               }
                           }

                           // Insert system message about user leaving FIRST so it doesn't fail foreign keys
                           await supabase.from('messages').insert({
                               id: uuidv4(),
                               sender_id: user.id,
                               room_id: targetId,
                               content: `~ ${user.user_metadata?.username || user.email} left`,
                               message_type: 'system'
                           });

                           // Use unified permanently delete utils for exits/deletes
                           await deleteConversationPermanently(user.id, targetId, true, false);

                           setIsExitGroupConfirmOpen(false);
                           setAppTab('chats');
                        }}
                        className="w-full py-3.5 bg-white/5 hover:bg-emerald-500/10 rounded-xl text-emerald-400 font-bold transition-all text-sm"
                     >
                        Exit group
                     </button>
                     <button
                        onClick={() => setIsExitGroupConfirmOpen(false)}
                        className="w-full py-3.5 bg-transparent hover:bg-white/5 rounded-xl text-white/60 font-bold transition-all text-sm mt-1"
                     >
                        Cancel
                     </button>
                  </div>
               </motion.div>
            </motion.div>
         )}
      </AnimatePresence>

      {/* Phase 4: Clear Chat Confirm Modal */}
      <AnimatePresence>
         {isClearChatConfirmOpen && (
            <motion.div
               initial={{ opacity: 0 }}
               animate={{ opacity: 1 }}
               exit={{ opacity: 0 }}
               className="fixed inset-0 z-[200] bg-black/80 transform-gpu flex items-center justify-center p-4"
            >
               <motion.div
                  initial={{ scale: 0.95, opacity: 0, y: 20 }}
                  animate={{ scale: 1, opacity: 1, y: 0 }}
                  exit={{ scale: 0.95, opacity: 0, y: 20 }}
                  className="bg-[#111] border border-white/10 rounded-3xl w-full max-w-sm overflow-hidden shadow-2xl p-6"
               >
                  <div className="flex flex-col items-center text-center">
                     <div className="w-16 h-16 rounded-full bg-rose-500/20 flex items-center justify-center mb-4">
                        <Trash2 size={32} className="text-rose-500" />
                     </div>
                     <h3 className="text-xl font-bold text-white mb-2">Clear History</h3>
                     <p className="text-sm text-white/60 mb-6">
                        Are you sure you want to delete all messages in this chat? This cannot be undone.
                     </p>
                  </div>

                  <div className="flex gap-3">
                     <button
                        onClick={() => setIsClearChatConfirmOpen(false)}
                        className="flex-1 py-3 bg-white/5 hover:bg-white/10 rounded-xl text-white font-bold transition-all text-sm"
                     >
                        Cancel
                     </button>
                     <button
                        onClick={async () => {
                           if (!user || !currentOtherUserProfile) return;
                           const targetId = currentOtherUserProfile.id;

                           try {
                               const isAdmin = groupMembers.some(m => m.user_id === user.id && (m.role === 'admin' || m.role === 'owner'));
                               await clearChatPermanently(user.id, targetId, isGroupChat, isAdmin);

                               // 2. Clear UI state
                               setMessages([]);
                               setIsClearChatConfirmOpen(false);
                               setIsChatMenuOpen(false);
                               toast.success("Chat history permanently erased.");
                               if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate([30, 50, 30]);
                           } catch (error: any) {
                               toast.error(`Database Error: ${error.message}`);
                               console.error(error);
                           }
                        }}
                        className="flex-1 py-3 bg-rose-600 hover:bg-rose-500 rounded-xl text-white font-bold transition-all text-sm shadow-[0_0_15px_rgba(225,29,72,0.4)]"
                     >
                        Clear Chat
                     </button>
                  </div>
               </motion.div>
            </motion.div>
         )}
      </AnimatePresence>

      {/* Admin Delete Message Confirmation Modal */}
      <AnimatePresence>
         {adminDeleteMessageId && (
            <motion.div
               initial={{ opacity: 0 }}
               animate={{ opacity: 1 }}
               exit={{ opacity: 0 }}
               className="fixed inset-0 z-[250] bg-black/80 transform-gpu flex items-center justify-center p-4"
            >
               <motion.div
                  initial={{ scale: 0.95, opacity: 0, y: 20 }}
                  animate={{ scale: 1, opacity: 1, y: 0 }}
                  exit={{ scale: 0.95, opacity: 0, y: 20 }}
                  className="bg-[#111] border border-white/10 rounded-3xl w-full max-w-sm overflow-hidden shadow-2xl p-6"
               >
                  <div className="flex flex-col items-center text-center">
                     <div className="w-16 h-16 rounded-full bg-rose-500/20 flex items-center justify-center mb-4">
                        <Trash2 size={32} className="text-rose-500" />
                     </div>
                     <h3 className="text-xl font-bold text-white mb-2">Delete Message</h3>
                     <p className="text-sm text-white/60 mb-6">
                        Are you sure you want to delete this message?
                     </p>
                  </div>

                  <div className="flex flex-col gap-3">
                     <button
                        onClick={() => {
                           handleDeleteForEveryone(adminDeleteMessageId);
                           setAdminDeleteMessageId(null);
                        }}
                        className="w-full py-3 bg-rose-600 hover:bg-rose-500 rounded-xl text-white font-bold transition-all text-sm shadow-[0_0_15px_rgba(225,29,72,0.4)]"
                     >
                        Delete for Everyone
                     </button>
                     <button
                        onClick={() => {
                           handleDeleteForMe(adminDeleteMessageId);
                           setAdminDeleteMessageId(null);
                        }}
                        className="w-full py-3 bg-white/5 hover:bg-white/10 rounded-xl text-white font-bold transition-all text-sm"
                     >
                        Delete for Me
                     </button>
                     <button
                        onClick={() => setAdminDeleteMessageId(null)}
                        className="w-full py-3 bg-transparent border border-white/20 hover:bg-white/5 rounded-xl text-white font-bold transition-all text-sm mt-2"
                     >
                        Cancel
                     </button>
                  </div>
               </motion.div>
            </motion.div>
         )}
      </AnimatePresence>

      {/* Group Info Drawer mounted in the Active Chat View */}
      {isGroupChat && user?.id && currentOtherUserProfile && (
        <GroupInfoDrawer
          isOpen={isGroupInfoDrawerOpen}
          onClose={() => setIsGroupInfoDrawerOpen(false)}
          groupId={groupDetails?.id || currentOtherUserProfile.id}
          groupName={groupDetails?.name || currentOtherUserProfile.name}
          groupAvatar={groupDetails?.avatar_url || currentOtherUserProfile.avatarUrl}
          currentUserId={user.id}
          onGroupUpdated={() => {
            setRefreshChatsKey((prev) => prev + 1);
          }}
          onSelectUserDM={(targetUserId) => {
            setIsGroupInfoDrawerOpen(false);
            handleAvatarProfileClick(targetUserId);
          }}
          onStartGroupCall={(callType) => {
            setIsGroupInfoDrawerOpen(false);
            handlePaywalledCall({
              receiverId: groupDetails?.id || currentOtherUserProfile.id,
              receiverName: groupDetails?.name || currentOtherUserProfile.name || 'Group Call',
              receiverAvatar: groupDetails?.avatar_url || currentOtherUserProfile.avatarUrl || '',
              callType,
              isGroup: true,
              groupName: groupDetails?.name || currentOtherUserProfile.name || 'Group Call',
              participantIds: groupMembers
                .map((m: any) => m.user_id || m.profiles?.id || m.id)
                .filter(Boolean),
            });
          }}
        />
      )}
</div>
  );
}
