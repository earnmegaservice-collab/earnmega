'use client';

import React, {
  useState,
  useEffect,
  useRef,
  useCallback,
  forwardRef,
  useImperativeHandle,
  useMemo
} from 'react';
import { createPortal } from 'react-dom';
import {
  LiveKitRoom,
  VideoTrack,
  RoomAudioRenderer,
  useTracks,
  useLocalParticipant,
  useParticipants,
  useRoomContext,
  useConnectionState
} from '@livekit/components-react';
import { Track, RoomEvent, ConnectionState, ConnectionQuality, VideoQuality, VideoPresets } from 'livekit-client';
import LiveMediaCanvas, {
  type LiveMediaBridgeHandle,
  type LiveMediaCallbacks,
} from './LiveMediaCanvas';
import { motion, AnimatePresence } from 'framer-motion';
import { toast } from 'react-hot-toast';
import {
  Video,
  Mic,
  MicOff,
  Camera,
  CameraOff,
  RefreshCw,
  Sparkles,
  X,
  Search,
  Flame,
  Music,
  MessageSquare,
  Gamepad2,
  Diamond,
  Heart, Flag, User,
  Gift,
  Share2,
  Send,
  Users,
  Crown,
  Trophy,
  Plus,
  Check,
  Radio,
  Coins,
  Zap,
  Clock,
  Trash2,
  Hand,
  Volume2,
  Lock,
  MoreVertical,
  Wifi,
  Globe,
  Loader2,
} from 'lucide-react';
import { authFetch } from '../../utils/authFetch';
import { supabase } from '../../utils/supabase';
import { usePaywallGate } from '../../hooks/usePaywallGate';
import { useWallet } from '../../context/WalletContext';
import { calcAge, tierForAge } from '../../lib/ageTier';


const DrawerViewerList = React.memo(({ searchTerm, onViewerClick, hostId, activeParticipants }: { searchTerm: string, onViewerClick: (v: any) => void, hostId: string, activeParticipants: any[] }) => {
  const filtered = activeParticipants.filter((p) => {
    const id = p.identity || '';
    if (id === hostId || id === `host_${hostId}` || id.includes(hostId)) return false;
    const searchLower = searchTerm.toLowerCase();
    const nameLower = (p.name || id.replace('viewer__', '').split('__')[1] || id.replace('viewer_', '').split('_')[0]).toLowerCase();
    return nameLower.includes(searchLower);
  });

  return (
    <>
      {filtered.map(p => (
        <div key={p.identity} onClick={() => onViewerClick(p)} className="flex items-center justify-between p-2 rounded-xl hover:bg-white/10 cursor-pointer transition">
          <div className="flex items-center gap-3">
            <div className="relative">
              <div className="w-10 h-10 rounded-full bg-zinc-800 flex items-center justify-center border border-white/20">
                <User className="w-5 h-5 text-zinc-400" />
              </div>
              <div className="absolute -bottom-1 -right-1 w-3 h-3 bg-green-500 rounded-full border-2 border-[#111116]" />
            </div>
            <div className="flex flex-col">
              <span className="text-white font-bold text-sm flex items-center gap-1">
                @{p.name || p.identity.replace('viewer__', '').split('__')[1] || p.identity.replace('viewer_', '').split('_')[0]}
              </span>
            </div>
          </div>
        </div>
      ))}
    </>
  );
});
DrawerViewerList.displayName = 'DrawerViewerList';

// ============================================================================
// TYPES & FIXED LUXURY GIFT CATALOG
// ============================================================================
type ArenaStage = 'lobby' | 'setup' | 'countdown' | 'live' | 'ended';
type UserRole = 'host' | 'viewer';
type MicRequestStatus = 'idle' | 'pending' | 'accepted';
type NetworkQualityLabel = 'Good' | 'Fair' | 'Poor';

export interface GiftTierItem {
  id: string;
  name: string;
  icon: string;
  coins: number;
  tier: 'standard' | 'kinetic' | 'rocket' | 'universe';
  accent: string;
  tagline: string;
}

export const LUXURY_GIFT_CATALOG: GiftTierItem[] = [
  {
    id: 'rose_1',
    name: 'Rose',
    icon: '🌹',
    coins: 1,
    tier: 'standard',
    accent: 'from-rose-500/30 to-pink-600/30 border-rose-400/40',
    tagline: 'Glass Holograph'
  },
  {
    id: 'flame_5',
    name: 'Flame',
    icon: '🔥',
    coins: 5,
    tier: 'standard',
    accent: 'from-orange-500/30 to-red-600/30 border-orange-400/40',
    tagline: 'Blazing Spark'
  },
  {
    id: 'neon_heart_10',
    name: 'Neon Heart',
    icon: '💖',
    coins: 10,
    tier: 'standard',
    accent: 'from-fuchsia-500/30 to-purple-600/30 border-fuchsia-400/40',
    tagline: 'Pulse Glow'
  },
  {
    id: 'crown_25',
    name: 'Royal Crown',
    icon: '👑',
    coins: 25,
    tier: 'kinetic',
    accent: 'from-amber-400/30 to-yellow-600/30 border-amber-300/60',
    tagline: 'Royal Tribute'
  },
  {
    id: 'diamond_50',
    name: 'Diamond',
    icon: '💎',
    coins: 50,
    tier: 'kinetic',
    accent: 'from-cyan-400/30 to-blue-600/30 border-cyan-300/60',
    tagline: 'Kinetic Shockwave'
  },
  {
    id: 'sports_car_200',
    name: 'Sports Car',
    icon: '🏎️',
    coins: 200,
    tier: 'rocket',
    accent: 'from-red-500/30 to-amber-500/30 border-red-400/60',
    tagline: 'Nitro Drift'
  },
  {
    id: 'rocket_500',
    name: 'Rocket',
    icon: '🚀',
    coins: 500,
    tier: 'rocket',
    accent: 'from-orange-500/30 to-amber-500/30 border-amber-400/60',
    tagline: 'Screen Shake + Trail'
  },
  {
    id: 'lion_1000',
    name: 'Golden Lion',
    icon: '🦁',
    coins: 1000,
    tier: 'universe',
    accent: 'from-yellow-400/40 via-amber-500/30 to-orange-700/40 border-yellow-300',
    tagline: 'King Roar Takeover'
  },
  {
    id: 'universe_5000',
    name: 'HorPal Universe',
    icon: '🌌',
    coins: 5000,
    tier: 'universe',
    accent: 'from-amber-400/40 via-yellow-500/30 to-purple-700/40 border-amber-300',
    tagline: 'Full-Screen Takeover'
  }
];

export interface TopGifterEntry {
  userId: string;
  username: string;
  avatar: string;
  totalCoins: number;
}

interface LiveGiftEvent {
  id: string;
  stream_id: string;
  sender_id: string;
  sender_username: string;
  sender_avatar?: string;
  gift_id: string;
  gift_name: string;
  gift_icon: string;
  coin_value: number;
  combo_count: number;
  coin_delta?: number;
  // Normalized camelCase fields for instant multi-user sync
  giftId?: string;
  giftName?: string;
  giftIcon?: string;
  coinValue?: number;
  senderId?: string;
  senderName?: string;
  senderAvatar?: string;
  timestamp?: number;
}

interface LiveStreamRecord {
  id: string;
  host_id: string;
  host_username: string;
  host_avatar: string;
  title: string;
  category: string;
  gift_goal_target: number;
  gift_goal_current: number;
  total_coins_earned: number;
  viewer_count: number;
  allow_cohost: boolean;
  status?: 'active' | 'live' | 'ended';
  room_id?: string;
  livekit_room_name?: string;
  is_live?: boolean;
  started_at?: string;
  ended_at?: string;
  duration_seconds?: number;
  created_at?: string;
}

interface LiveComment {
  id: string;
  username: string;
  avatar_url?: string;
  sender_id?: string;
  content: string;
  is_system?: boolean;
  is_gift_announcement?: boolean;
  badge_level?: number;
}

interface FloatingHeart {
  id: number;
  xOffset: number;
  color: string;
  kind?: 'heart' | 'fire';
}

interface MicSpeakerRequest {
  userId: string;
  username: string;
  avatarUrl: string;
  requestedAt: number;
}

interface LiveArenaProps {
  currentUser?: {
    id: string;
    username: string;
    avatar_url: string;
    coin_balance: number;
  };
  onClose?: () => void;
  onBack?: () => void;
}

const DEFAULT_LIVEKIT_URL = process.env.NEXT_PUBLIC_LIVEKIT_URL || '';

const CATEGORIES = [
  { id: 'All', label: 'All', icon: null },
  { id: 'Just Chatting', label: 'Just Chatting', icon: Flame },
  { id: 'Music & Talent', label: 'Music & Talent', icon: Music },
  { id: 'VIP Lounge', label: 'VIP Lounge', icon: Diamond },
  { id: 'Talk & Debate', label: 'Talk & Debate', icon: MessageSquare },
  { id: 'Gaming', label: 'Gaming', icon: Gamepad2 }
];

// Format duration in seconds accurately as MM:SS or HH:MM:SS (never 0:00 after stream ends)
export function formatStreamDuration(totalSeconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const seconds = safeSeconds % 60;
  if (hours > 0) {
    return `${hours.toString().padStart(2, '0')}:${minutes
      .toString()
      .padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
  }
  return `${minutes.toString().padStart(2, '0')}:${seconds
    .toString()
    .padStart(2, '0')}`;
}

// Synthesized Web Audio sound effects for gift animations (zero external MP3 dependencies)
function playGiftSoundEffect(coinValue: number, giftId = '') {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    if (coinValue >= 1000 || giftId.includes('universe') || giftId.includes('lion')) {
      [261.63, 329.63, 392.0, 523.25, 659.25].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.06);
        osc.frequency.exponentialRampToValueAtTime(freq * 1.5, now + 0.9);
        gain.gain.setValueAtTime(0.05, now + idx * 0.06);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 1.0);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.06);
        osc.stop(now + 1.05);
      });
    } else if (coinValue >= 200 || giftId.includes('rocket') || giftId.includes('sports_car')) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.55);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.62);
    } else if (coinValue >= 25) {
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now + idx * 0.045);
        gain.gain.setValueAtTime(0.06, now + idx * 0.045);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.045 + 0.28);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.045);
        osc.stop(now + idx * 0.045 + 0.3);
      });
    } else {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, now);
      osc.frequency.exponentialRampToValueAtTime(1174.66, now + 0.25);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.3);
    }
    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 1500);
  } catch {}
}

// ============================================================================
// LIVE DURATION BADGE (ISOLATED TIMER TO PREVENT FULL-TREE RE-RENDERS)
// ============================================================================
const LiveDurationBadge = React.memo(({ streamStartMs, className = '' }: { streamStartMs: number | null, className?: string }) => {
  const [duration, setDuration] = useState('00:00');

  useEffect(() => {
    if (!streamStartMs) {
      setDuration('00:00');
      return;
    }
    const updateTick = () => {
      const diff = Math.max(1, Math.floor((Date.now() - streamStartMs) / 1000));
      setDuration(formatStreamDuration(diff));
    };
    updateTick();
    const interval = setInterval(updateTick, 1000);
    return () => clearInterval(interval);
  }, [streamStartMs]);

  return <span className={className}>{duration}</span>;
});
LiveDurationBadge.displayName = 'LiveDurationBadge';

// ============================================================================
// MASTER TIER GPU-ACCELERATED GIFT OVERLAY ENGINE (TRACK A & TRACK B)
// ============================================================================
export interface GiftOverlayHandle {
  triggerGift: (gift: LiveGiftEvent) => void;
}


const GiftUniverseAnimation = ({ activeMega, universeFlash }: { activeMega: any, universeFlash: boolean }) => {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animationFrameId: number;
    let width = window.innerWidth;
    let height = window.innerHeight;

    canvas.width = width;
    canvas.height = height;

    const stars: {x: number, y: number, z: number, o: number, c: string}[] = [];
    const numStars = 350;
    const colors = ['#00FFFF', '#FFD700', '#8A2BE2', '#FFFFFF'];

    for (let i = 0; i < numStars; i++) {
      stars.push({
        x: (Math.random() - 0.5) * width * 2,
        y: (Math.random() - 0.5) * height * 2,
        z: Math.random() * width,
        o: parseFloat('0.' + Math.floor(Math.random() * 99)) + 1,
        c: colors[Math.floor(Math.random() * colors.length)]
      });
    }

    const draw = () => {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.2)';
      ctx.fillRect(0, 0, width, height);

      const cx = width / 2;
      const cy = height / 2;

      stars.forEach(star => {
        star.z -= 15;
        if (star.z <= 0) {
          star.x = (Math.random() - 0.5) * width * 2;
          star.y = (Math.random() - 0.5) * height * 2;
          star.z = width;
        }

        const k = 128.0 / star.z;
        const px = star.x * k + cx;
        const py = star.y * k + cy;
        const radius = (1 - star.z / width) * 3;

        ctx.beginPath();
        ctx.arc(px, py, radius, 0, Math.PI * 2);
        ctx.fillStyle = star.c;
        ctx.fill();

        // Trail
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px - (star.x * k - star.x * 128.0 / (star.z + 15)), py - (star.y * k - star.y * 128.0 / (star.z + 15)));
        ctx.strokeStyle = star.c;
        ctx.lineWidth = radius * 0.8;
        ctx.stroke();
      });

      // Simple accretion disk / Galaxy core drawing
      const time = Date.now() * 0.001;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(time * 0.5);

      const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, 200);
      gradient.addColorStop(0, 'rgba(255, 255, 255, 1)');
      gradient.addColorStop(0.2, 'rgba(255, 215, 0, 0.8)');
      gradient.addColorStop(0.5, 'rgba(138, 43, 226, 0.5)');
      gradient.addColorStop(0.8, 'rgba(0, 255, 255, 0.2)');
      gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');

      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = gradient;
      ctx.scale(1, 0.4);
      ctx.beginPath();
      ctx.arc(0, 0, 300, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      animationFrameId = requestAnimationFrame(draw);
    };

    draw();

    return () => {
      cancelAnimationFrame(animationFrameId);
    };
  }, []);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="absolute inset-0 z-40 overflow-hidden bg-black flex flex-col items-center justify-center"
    >
      <canvas ref={canvasRef} className="absolute inset-0 z-0 pointer-events-none" />

      <motion.div
        initial={{ scale: 0, opacity: 0 }}
        animate={{ scale: [1, 2, 3], opacity: [1, 0, 0] }}
        transition={{ duration: 1.5, times: [0, 0.2, 1], ease: 'easeOut' }}
        className="absolute rounded-full border-4 border-cyan-400 z-10 w-32 h-32"
        style={{ boxShadow: '0 0 50px #00ffff' }}
      />
      <motion.div
        initial={{ scale: 0, opacity: 0 }}
        animate={{ scale: [1, 3, 5], opacity: [1, 0, 0] }}
        transition={{ duration: 2, delay: 1.5, times: [0, 0.2, 1], ease: 'easeOut' }}
        className="absolute rounded-full border-4 border-yellow-400 z-10 w-32 h-32"
        style={{ boxShadow: '0 0 50px #ffd700' }}
      />

      <div className="z-30 absolute bottom-20 w-full flex justify-center">
        <motion.div
          initial={{ y: 50, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ duration: 0.8, delay: 0.5 }}
          className="relative px-8 py-4 bg-zinc-900/80 backdrop-blur-xl border border-yellow-500/50 rounded-2xl flex flex-col items-center shadow-[0_0_40px_rgba(255,215,0,0.3)] overflow-hidden"
        >
          <div className="absolute inset-0 bg-gradient-to-r from-transparent via-yellow-200/20 to-transparent -translate-x-full animate-[shimmer_2s_infinite]" />
          <div className="flex items-center gap-2 mb-2">
            <span className="text-4xl drop-shadow-[0_0_16px_rgba(255,215,0,0.9)]">{activeMega?.gift_icon || '🌌'}</span>
            <Crown className="w-10 h-10 text-yellow-400 drop-shadow-[0_0_10px_rgba(255,215,0,0.8)]" />
          </div>
          <h2 className="text-xl md:text-2xl font-black bg-gradient-to-b from-yellow-100 via-yellow-400 to-yellow-600 bg-clip-text text-transparent uppercase tracking-wider text-center">
            @{activeMega?.sender_username} SENT {(activeMega?.gift_name || 'THE HORPAL UNIVERSE').toUpperCase()}!
          </h2>
        </motion.div>
      </div>

      <AnimatePresence>
        {universeFlash && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: [0, 1, 0] }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.45 }}
            className="absolute inset-0 z-50 bg-white"
          />
        )}
      </AnimatePresence>
    </motion.div>
  );
};

const GiftRocketAnimation = ({ activeMega }: { activeMega: any }) => {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animationFrameId: number;
    let width = window.innerWidth;
    let height = window.innerHeight;

    canvas.width = width;
    canvas.height = height;

    const lines: {x: number, y: number, speed: number, length: number}[] = [];
    for (let i = 0; i < 80; i++) {
      lines.push({
        x: Math.random() * width,
        y: Math.random() * height,
        speed: 15 + Math.random() * 20,
        length: 50 + Math.random() * 150
      });
    }

    const particles: {x: number, y: number, vx: number, vy: number, life: number, maxLife: number, color: string}[] = [];

    const colors = ['#FFFFFF', '#FFD700', '#FF4500', '#FF0000', '#808080'];

    let startTime = Date.now();

    const draw = () => {
      ctx.clearRect(0, 0, width, height);

      const time = Date.now() - startTime;
      const progress = Math.min(time / 2000, 1);

      // Draw warp lines
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
      ctx.lineWidth = 2;
      lines.forEach(line => {
        ctx.beginPath();
        ctx.moveTo(line.x, line.y);
        ctx.lineTo(line.x - line.length, line.y + line.length);
        ctx.stroke();

        line.x += line.speed;
        line.y -= line.speed;

        if (line.x > width + line.length || line.y < -line.length) {
          line.x = Math.random() * width * 1.5 - width * 0.5;
          line.y = height + Math.random() * height * 0.5;
        }
      });

      // Rocket position logic (matching Framer Motion rough path for exhaust generation)
      // Path goes from bottom-left to top-right
      const startX = -100;
      const startY = height + 100;
      const endX = width + 100;
      const endY = -100;

      // Bezier curve approximation
      const t = progress;
      const rx = startX + (endX - startX) * t;
      const ry = startY + (endY - startY) * Math.pow(t, 2); // Accelerating upward

      if (progress > 0.1 && progress < 0.9) {
        // Generate particles
        for(let i=0; i<5; i++) {
          particles.push({
            x: rx - 30, // Offset for nozzle
            y: ry + 30,
            vx: -5 - Math.random() * 5,
            vy: 5 + Math.random() * 5,
            life: 0,
            maxLife: 30 + Math.random() * 20,
            color: colors[Math.floor(Math.random() * colors.length)]
          });
        }
      }

      // Draw particles
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.x += p.vx;
        p.y += p.vy;
        p.life++;

        const opacity = 1 - (p.life / p.maxLife);

        ctx.beginPath();
        ctx.arc(p.x, p.y, (p.life / p.maxLife) * 15, 0, Math.PI * 2);
        ctx.fillStyle = p.color;
        ctx.globalAlpha = opacity;
        ctx.fill();
        ctx.globalAlpha = 1;

        if (p.life >= p.maxLife) {
          particles.splice(i, 1);
        }
      }

      animationFrameId = requestAnimationFrame(draw);
    };

    draw();

    return () => {
      cancelAnimationFrame(animationFrameId);
    };
  }, []);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="absolute inset-0 z-40 overflow-hidden bg-black/60 flex flex-col items-center justify-center"
    >
      <div className="absolute bottom-0 w-full h-1/2 bg-gradient-to-t from-orange-600/40 via-violet-600/20 to-transparent pointer-events-none" />
      <canvas ref={canvasRef} className="absolute inset-0 z-0 pointer-events-none" />

      <motion.div
        initial={{ x: '-100vw', y: '100vh', rotate: 45, scale: 0.5 }}
        animate={{ x: '100vw', y: '-100vh', scale: 1.5 }}
        transition={{ duration: 2, ease: 'easeInOut' }}
        className="absolute z-20 pointer-events-none"
      >
        <svg width="150" height="150" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="rocketBody" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#e0e0e0" />
              <stop offset="50%" stopColor="#ffffff" />
              <stop offset="100%" stopColor="#a0a0a0" />
            </linearGradient>
            <linearGradient id="rocketWindow" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#00ffff" />
              <stop offset="100%" stopColor="#0088ff" />
            </linearGradient>
            <linearGradient id="rocketFin" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#ff0000" />
              <stop offset="100%" stopColor="#880000" />
            </linearGradient>
          </defs>

          <path d="M40 80 L20 100 L35 70 Z" fill="url(#rocketFin)" />
          <path d="M60 80 L80 100 L65 70 Z" fill="url(#rocketFin)" />

          <path d="M35 70 C35 70, 50 10, 50 10 C50 10, 65 70, 65 70 C65 70, 50 85, 35 70" fill="url(#rocketBody)" />

          <ellipse cx="50" cy="40" rx="6" ry="10" fill="url(#rocketWindow)" />
          <ellipse cx="50" cy="40" rx="3" ry="5" fill="#ffffff" opacity="0.8" transform="translate(-1, -2)" />

          <path d="M42 75 L45 85 L55 85 L58 75 Z" fill="#333333" />
        </svg>
      </motion.div>

      <motion.div
        initial={{ scale: 0, opacity: 0 }}
        animate={{ scale: [1, 4], opacity: [1, 0] }}
        transition={{ duration: 1, delay: 0.8 }}
        className="absolute rounded-full border-4 border-white/50 z-10 w-40 h-40 pointer-events-none"
      />

      <div className="z-30 absolute top-20 w-full flex justify-center pointer-events-none">
        <motion.div
          initial={{ y: -50, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ duration: 0.5, delay: 0.2 }}
          className="px-6 py-2 bg-black/80 backdrop-blur-md border border-red-500/50 rounded-xl shadow-[0_0_20px_rgba(255,0,0,0.4)] flex items-center gap-2"
        >
          <span className="text-2xl">{activeMega?.gift_icon || '🚀'}</span>
          <span className="text-red-400 font-bold text-sm tracking-widest uppercase">
            @{activeMega?.sender_username} SENT {(activeMega?.gift_name || 'SUPERSONIC ROCKET').toUpperCase()}!
          </span>
        </motion.div>
      </div>
    </motion.div>
  );
};


const MasterLiveGiftOverlay = forwardRef<
  GiftOverlayHandle,
  { streamId?: string }
>(({ streamId }, ref) => {
  const [trackAQueue, setTrackAQueue] = useState<LiveGiftEvent[]>([]);
  const [activeTrackA, setActiveTrackA] = useState<LiveGiftEvent[]>([]);
  const [megaQueue, setMegaQueue] = useState<LiveGiftEvent[]>([]);
  const [activeMega, setActiveMega] = useState<LiveGiftEvent | null>(null);
  const [universeFlash, setUniverseFlash] = useState<boolean>(false);
  const processedIdsRef = useRef<Set<string>>(new Set());

  const enqueueGift = useCallback((rawGift: LiveGiftEvent) => {
    if (!rawGift) return;
    const giftId = rawGift.id || `gift-${rawGift.timestamp || Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    if (processedIdsRef.current.has(giftId)) return;
    processedIdsRef.current.add(giftId);

    const gift: LiveGiftEvent = {
      ...rawGift,
      id: giftId,
      sender_id: rawGift.sender_id || rawGift.senderId || 'viewer',
      sender_username: rawGift.sender_username || rawGift.senderName || 'VIP Gifter',
      sender_avatar: rawGift.sender_avatar || rawGift.senderAvatar,
      gift_id: rawGift.gift_id || rawGift.giftId || 'rose_1',
      gift_name: rawGift.gift_name || rawGift.giftName || 'Gift',
      gift_icon: rawGift.gift_icon || rawGift.giftIcon || '🌹',
      coin_value: Number(rawGift.coin_value ?? rawGift.coinValue ?? 1),
      combo_count: Number(rawGift.combo_count ?? 1)
    };

    playGiftSoundEffect(gift.coin_value, gift.gift_id);

    const totalCoins = (gift.coin_value || 1) * (gift.combo_count || 1);
    if (
      totalCoins >= 200 ||
      gift.coin_value >= 200 ||
      gift.gift_id?.includes('rocket') ||
      gift.gift_id?.includes('sports_car') ||
      gift.gift_id?.includes('lion') ||
      gift.gift_id?.includes('universe')
    ) {
      setMegaQueue((prev) => [...prev, gift]);
    } else {
      setTrackAQueue((prev) => [...prev, gift]);
    }
  }, []);

  useImperativeHandle(ref, () => ({
    triggerGift: (gift: LiveGiftEvent) => {
      enqueueGift(gift);
    }
  }));

  // Also listen to Supabase 'live_gifts' table inserts as a backup channel
  useEffect(() => {
    if (!streamId) return;
    let channel: any = null;
    try {
      const channelName =
        'live_gifts_db_' + streamId + '_' + Math.random().toString(36).substring(2, 9);
      channel = supabase
        .channel(channelName)
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'live_gifts',
            filter: `stream_id=eq.${streamId}`
          },
          (payload) => {
            const newGift = payload.new as LiveGiftEvent;
            if (newGift) {
              enqueueGift({
                ...newGift,
                id: newGift.id || `db-${Date.now()}-${Math.random()}`
              });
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
  }, [streamId, enqueueGift]);

  // Process Track B (Mega Gifts >= 500 Coins pause Track A)
  // 1. Dequeue next Mega Gift only when no activeMega is playing
  useEffect(() => {
    if (!activeMega && megaQueue.length > 0) {
      const nextMega = megaQueue[0];
      setMegaQueue((prev) => prev.slice(1));
      setActiveMega(nextMega);
    }
  }, [activeMega, megaQueue]);

  // 2. Run lifecycle timer strictly tied to activeMega.id so queue updates never cancel the timer
  useEffect(() => {
    if (!activeMega) return;
    const duration = activeMega.coin_value >= 5000 ? 4800 : 3200;
    const flashTimer =
      activeMega.coin_value >= 5000
        ? setTimeout(() => setUniverseFlash(true), duration - 450)
        : null;
    const clearTimer = setTimeout(() => {
      setUniverseFlash(false);
      setActiveMega(null);
    }, duration);

    return () => {
      if (flashTimer) clearTimeout(flashTimer);
      clearTimeout(clearTimer);
    };
  }, [activeMega]);

  // Process Track A (Up to 4 simultaneous standard/kinetic gifts on lower-left)
  useEffect(() => {
    if (activeMega) return;
    if (activeTrackA.length < 4 && trackAQueue.length > 0) {
      const nextGift = trackAQueue[0];
      const activeIdx = activeTrackA.findIndex(g => g.sender_id === nextGift.sender_id && g.gift_id === nextGift.gift_id);

      if (activeIdx !== -1) {
        setActiveTrackA(prev => {
          const updated = [...prev];
          updated[activeIdx] = { ...updated[activeIdx], combo_count: (updated[activeIdx].combo_count || 1) + (nextGift.combo_count || 1) };
          return updated;
        });
        setTrackAQueue(prev => prev.slice(1));

        // Reset timeout (we trigger a dummy timeout re-render or just let the main UI tick it)
        // Best approach here is to just rely on the queue clearing out duplicate items immediately so lag stops.
      } else {
        setTrackAQueue((prev) => prev.slice(1));
        setActiveTrackA((prev) => [...prev, nextGift]);
        setTimeout(() => {
          setActiveTrackA((prev) => prev.filter((item) => item.id !== nextGift.id));
        }, 3000);
      }
    }
  }, [activeTrackA, trackAQueue, activeMega]);

  const isRocket =
    activeMega &&
    ((activeMega.coin_value >= 200 && activeMega.coin_value < 1000) ||
      activeMega.gift_id?.includes('rocket') ||
      activeMega.gift_id?.includes('sports_car'));
  const isUniverse =
    activeMega &&
    (activeMega.coin_value >= 1000 ||
      activeMega.gift_id?.includes('universe') ||
      activeMega.gift_id?.includes('lion'));

  return (
    <motion.div
      animate={
        isRocket
          ? { x: [0, -8, 8, -5, 5, 0], y: [0, 4, -4, 0] }
          : { x: 0, y: 0 }
      }
      transition={{ duration: 0.45 }}
      className="pointer-events-none absolute inset-0 z-[9999] overflow-hidden"
    >
      {/* TRACK A: LOWER-LEFT HOLOGRAPHIC & KINETIC DIAMOND STREAM */}
      <div className="absolute bottom-60 left-3 flex flex-col gap-2.5 w-[280px]">
        <AnimatePresence>
          {!activeMega &&
            activeTrackA.map((gift) => {
              const isDiamond = gift.coin_value >= 50;
              return (
                <motion.div
                  key={gift.id}
                  initial={
                    isDiamond
                      ? { y: -140, scale: 0.5, rotateX: 80, opacity: 0 }
                      : { x: -260, y: 30, scale: 0.85, opacity: 0 }
                  }
                  animate={{ x: 0, y: 0, scale: 1, rotateX: 0, opacity: 1 }}
                  exit={{ y: -25, scale: 0.8, opacity: 0 }}
                  transition={{
                    type: 'spring',
                    mass: 1.1,
                    stiffness: 220,
                    damping: 16
                  }}
                  className={`relative flex items-center justify-between rounded-full p-1.5 pr-4 backdrop-blur-sm border transform-gpu ${
                    isDiamond
                      ? 'bg-cyan-950/60 border-cyan-300/70 shadow-[0_0_30px_rgba(34,211,238,0.65)]'
                      : 'bg-white/10 border-white/25 shadow-[0_8px_32px_rgba(255,46,147,0.3)]'
                  }`}
                >
                  {isDiamond && (
                    <motion.div
                      initial={{ scale: 0.8, opacity: 0.9 }}
                      animate={{ scale: 2.6, opacity: 0 }}
                      transition={{ duration: 0.45, ease: 'easeOut' }}
                      className="pointer-events-none absolute inset-0 rounded-full border-2 border-cyan-300"
                    />
                  )}

                  <div className="flex items-center gap-2.5">
                    <img
                      src={
                        gift.sender_avatar ||
                        'https://api.dicebear.com/7.x/avataaars/svg?seed=Gifter'
                      }
                      alt={gift.sender_username}
                      className="h-9 w-9 rounded-full object-cover ring-2 ring-pink-400"
                    />
                    <div className="flex flex-col">
                      <span className="max-w-[110px] truncate text-xs font-black text-white">
                        {gift.sender_username}
                      </span>
                      <span className="text-[10px] font-bold text-amber-300">
                        sent {gift.gift_name}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <motion.span
                      animate={{ y: ['-10%', '10%'], rotate: [0, 8, -8, 0] }}
                      transition={{
                        duration: 1.4,
                        repeat: Infinity,
                        repeatType: 'reverse',
                        ease: 'easeInOut'
                      }}
                      className="text-3xl drop-shadow-[0_0_12px_rgba(255,255,255,0.8)]"
                    >
                      {gift.gift_icon}
                    </motion.span>
                    <span className="text-lg font-black italic bg-gradient-to-b from-yellow-200 via-amber-400 to-orange-500 bg-clip-text text-transparent drop-shadow">
                      x{gift.combo_count || 1}
                    </span>
                  </div>
                </motion.div>
              );
            })}
        </AnimatePresence>
      </div>

      {/* TRACK B (500 COINS): THE ROCKET DIAGONAL LAUNCH */}
      <AnimatePresence>
        {isRocket && activeMega && <GiftRocketAnimation activeMega={activeMega} />}
      </AnimatePresence>

      {/* TRACK B (5000 COINS): HORPAL UNIVERSE FULL-SCREEN CINEMATIC TAKEOVER */}
      <AnimatePresence>
        {isUniverse && activeMega && <GiftUniverseAnimation activeMega={activeMega} universeFlash={universeFlash} />}
      </AnimatePresence>
    </motion.div>
  );
});
MasterLiveGiftOverlay.displayName = 'MasterLiveGiftOverlay';

// ============================================================================
// REALTIME LIVEKIT BRIDGE (HD VIDEO, 48KHZ CLEAR AUDIO, LIKES, GIFTS & MIC)
// ============================================================================
export interface LiveKitBridgeRef {
  sendPacket: (payload: Record<string, any>) => Promise<void>;
  broadcastEnd: (duration: string, peakViewers: number) => Promise<void>;
  unlockAudio: () => void;
}

const LiveKitRoomBridge = forwardRef<
  LiveKitBridgeRef,
  {
    role: UserRole;
    localStream: MediaStream | null;
    isMicMuted: boolean;
    isCamOff: boolean;
    isAcceptedSpeaker: boolean;
    hostId?: string;
    hostUsername?: string;
    onViewerCountChange: (count: number) => void;
    onParticipantsChange?: (participants: any[]) => void;
    onHostEnded: (duration?: string, peak?: number, durationSeconds?: number) => void;
    onPacketReceived: (packet: Record<string, any>) => void;
    onNetworkQualityChange?: (quality: NetworkQualityLabel) => void;
    onReconnectingChange?: (isReconnecting: boolean) => void;
    onAudioBlockedChange?: (blocked: boolean) => void;
  }
>(
  (
    {
      role,
      localStream,
      isMicMuted,
      isCamOff,
      isAcceptedSpeaker,
      hostId,
      hostUsername,
      onViewerCountChange,
      onParticipantsChange,
      onHostEnded,
      onPacketReceived,
      onNetworkQualityChange,
      onReconnectingChange,
      onAudioBlockedChange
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
    const audioContextRef = useRef<AudioContext | null>(null);
    const lastParticipantsSigRef = useRef<string>('');

    useImperativeHandle(ref, () => ({
      sendPacket: async (payload: Record<string, any>) => {
        if (localParticipant && connectionState === ConnectionState.Connected) {
          try {
            const encoded = new TextEncoder().encode(JSON.stringify(payload));
            await localParticipant.publishData(encoded, { reliable: true });
          } catch (err) {
            console.warn('Data packet publish warning:', err);
          }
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
            onAudioBlockedChange?.(false);
          } else {
            room
              .startAudio()
              .then(() => onAudioBlockedChange?.(false))
              .catch(() => onAudioBlockedChange?.(!room.canPlaybackAudio));
          }
        }
      }
    }));

    // Unlock browser audio output as soon as room connects; surface 1-tap unmute banner if autoplay blocks audio
    useEffect(() => {
      if (room && connectionState === ConnectionState.Connected) {
        if (!room.canPlaybackAudio) {
          room
            .startAudio()
            .then(() => onAudioBlockedChange?.(false))
            .catch(() => onAudioBlockedChange?.(true));
        } else {
          onAudioBlockedChange?.(false);
        }
      }
    }, [room, connectionState, onAudioBlockedChange]);

    // Track remote viewer count accurately WITHOUT re-rendering parent on every audio/speaking tick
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
        if (hostUsername && id === hostUsername) {
          return false;
        }
        return true;
      });
      onViewerCountChange(viewers.length);
      if (onParticipantsChange) onParticipantsChange(participants);
    }, [participants, hostId, hostUsername, onViewerCountChange, onParticipantsChange]);

    // Host HD 720p @ 30fps Video Track Publisher with Multi-Layer Simulcast (720p + 360p + 180p)
    useEffect(() => {
      if (
        role !== 'host' ||
        connectionState !== ConnectionState.Connected ||
        !localParticipant
      ) {
        return;
      }

      let isCancelled = false;

      const publishHighDefVideo = async () => {
        try {
          const videoTrack = localStream?.getVideoTracks()?.[0];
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

            const existingPub = localParticipant.getTrackPublication(
              Track.Source.Camera
            );
            if (!existingPub) {
              await localParticipant.publishTrack(videoTrack, {
                name: 'camera',
                source: Track.Source.Camera,
                simulcast: true,
                videoSimulcastLayers: [VideoPresets.h540, VideoPresets.h360, VideoPresets.h180],
                videoEncoding: {
                  maxBitrate: 1_800_000,
                  maxFramerate: 30
                }
              });
              if (!isCancelled) {
                publishedVideoTrackRef.current = videoTrack;
              }
            }
          } else {
            await localParticipant.setCameraEnabled(!isCamOff, {
              resolution: { width: 1280, height: 720, frameRate: 30 }
            });
          }
        } catch (err) {
          console.warn('HD video publish fallback:', err);
          try {
            await localParticipant.setCameraEnabled(!isCamOff);
          } catch {}
        }
      };

      publishHighDefVideo();

      return () => {
        isCancelled = true;
      };
    }, [role, connectionState, localParticipant, localStream, isCamOff]);

    // Host camera mute/unmute toggle
    useEffect(() => {
      if (role === 'host' && localStream) {
        localStream.getVideoTracks().forEach((t) => {
          t.enabled = !isCamOff;
        });
      }
    }, [role, localStream, isCamOff]);

    // Studio-Grade WebRTC/LiveKit Audio Pipeline with Web Audio Voice Presence & Boost Chain:
    // - Native WebRTC DSP: echoCancellation: true, noiseSuppression: true, autoGainControl: true, voiceIsolation: true
    // - HighPass BiquadFilterNode @ 80Hz (removes low mud/rumble only)
    // - Peaking BiquadFilterNode @ 2800Hz with gain: +3.5dB, Q: 1.0 (boosts human vocal clarity and speech intelligibility)
    // - DynamicsCompressorNode (threshold: -20dB, knee: 20, ratio: 4, attack: 0.005, release: 0.15)
    // - GainNode set to 1.8 (+5dB clean makeup gain) so host voice is loud, clear, and full on every viewer's phone
    useEffect(() => {
      if (connectionState !== ConnectionState.Connected || !localParticipant) return;

      let isCancelled = false;

      const teardownFilteredMic = async () => {
        if (publishedAudioTrackRef.current) {
          try {
            await localParticipant.unpublishTrack(publishedAudioTrackRef.current, true);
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
        if (audioContextRef.current) {
          audioContextRef.current.close().catch(() => {});
          audioContextRef.current = null;
        }
      };

      const shouldPublishAudio =
        (role === 'host' && !isMicMuted) ||
        (role === 'viewer' && isAcceptedSpeaker && !isMicMuted);

      if (!shouldPublishAudio) {
        if (publishedAudioTrackRef.current) {
          publishedAudioTrackRef.current.enabled = false;
        }
        localParticipant.setMicrophoneEnabled(false).catch(() => {});
        return;
      }

      const setupStudioFilteredMicrophone = async () => {
        // If we already have a live filtered track, simply re-enable it
        if (
          publishedAudioTrackRef.current &&
          publishedAudioTrackRef.current.readyState === 'live'
        ) {
          publishedAudioTrackRef.current.enabled = true;
          return;
        }

        try {
          const audioConstraints: MediaTrackConstraints & Record<string, any> = {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            voiceIsolation: true,
            channelCount: { ideal: 1 },
            sampleRate: { ideal: 48000 }
          };

          const rawMicStream = await navigator.mediaDevices.getUserMedia({
            audio: audioConstraints,
            video: false
          });

          if (isCancelled) {
            rawMicStream.getTracks().forEach((t) => t.stop());
            return;
          }

          rawMicStreamRef.current = rawMicStream;

          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

          if (AudioCtx) {
            const audioCtx = new AudioCtx({ sampleRate: 48000 });
            audioContextRef.current = audioCtx;
            if (audioCtx.state === 'suspended') {
              await audioCtx.resume().catch(() => {});
            }

            const sourceNode = audioCtx.createMediaStreamSource(rawMicStream);

            // 1. HighPass BiquadFilterNode at 80Hz (removes low mud/rumble only)
            const highPassFilter = audioCtx.createBiquadFilter();
            highPassFilter.type = 'highpass';
            highPassFilter.frequency.setValueAtTime(80, audioCtx.currentTime);
            highPassFilter.Q.setValueAtTime(0.707, audioCtx.currentTime);

            // 2. Peaking BiquadFilterNode at 2800Hz with gain: +3.5dB, Q: 1.0 (boosts human vocal clarity and speech intelligibility)
            const vocalPresenceFilter = audioCtx.createBiquadFilter();
            vocalPresenceFilter.type = 'peaking';
            vocalPresenceFilter.frequency.setValueAtTime(2800, audioCtx.currentTime);
            vocalPresenceFilter.gain.setValueAtTime(3.5, audioCtx.currentTime);
            vocalPresenceFilter.Q.setValueAtTime(1.0, audioCtx.currentTime);

            // 3. DynamicsCompressorNode (threshold: -20dB, knee: 20, ratio: 4, attack: 0.005, release: 0.15)
            const compressor = audioCtx.createDynamicsCompressor();
            compressor.threshold.setValueAtTime(-20, audioCtx.currentTime);
            compressor.knee.setValueAtTime(20, audioCtx.currentTime);
            compressor.ratio.setValueAtTime(4, audioCtx.currentTime);
            compressor.attack.setValueAtTime(0.005, audioCtx.currentTime);
            compressor.release.setValueAtTime(0.15, audioCtx.currentTime);

            // 4. GainNode set to 1.8 (+5dB clean makeup gain)
            const makeupGain = audioCtx.createGain();
            makeupGain.gain.setValueAtTime(1.8, audioCtx.currentTime);

            const destinationNode = audioCtx.createMediaStreamDestination();
            destinationNode.channelCount = 1;

            // Connect chain ONLY to destinationNode (NEVER to audioCtx.destination to prevent local loopback!)
            sourceNode.connect(highPassFilter);
            highPassFilter.connect(vocalPresenceFilter);
            vocalPresenceFilter.connect(compressor);
            compressor.connect(makeupGain);
            makeupGain.connect(destinationNode);

            const filteredAudioTrack = destinationNode.stream.getAudioTracks()[0];
            if (filteredAudioTrack) {
              const existingMicPub = localParticipant.getTrackPublication(
                Track.Source.Microphone
              );
              if (existingMicPub?.track && existingMicPub.track.mediaStreamTrack !== filteredAudioTrack) {
                await localParticipant
                  .unpublishTrack(existingMicPub.track.mediaStreamTrack, false)
                  .catch(() => {});
              }

              await localParticipant.publishTrack(filteredAudioTrack, {
                name: 'microphone',
                source: Track.Source.Microphone,
                dtx: true,
                red: true,
                audioPreset: { maxBitrate: 64_000 }
              });
              publishedAudioTrackRef.current = filteredAudioTrack;
              return;
            }
          }
        } catch (filterErr) {
          console.warn('Web Audio filter fallback to native LiveKit mic:', filterErr);
        }

        // Fallback to LiveKit native capture with strict voice isolation constraints
        await teardownFilteredMic();
        localParticipant
          .setMicrophoneEnabled(true, {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            voiceIsolation: true,
            sampleRate: 48000,
            channelCount: 1
          })
          .catch(() => {});
      };

      setupStudioFilteredMicrophone();

      return () => {
        isCancelled = true;
      };
    }, [role, isAcceptedSpeaker, isMicMuted, connectionState, localParticipant]);

    // Clean up Web Audio context & raw mic stream when bridge unmounts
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
        if (audioContextRef.current) {
          audioContextRef.current.close().catch(() => {});
          audioContextRef.current = null;
        }
      };
    }, []);

    // Listen for all incoming DataChannel packets, Host disconnect, Network Quality & Reconnection
    useEffect(() => {
      if (!room) return;

      const handleData = (payload: Uint8Array) => {
        try {
          const data = JSON.parse(new TextDecoder().decode(payload));
          if (data.type === 'HOST_ENDED_LIVE') {
            onHostEnded(data.duration, data.peakViewers, data.durationSeconds);
          } else {
            onPacketReceived(data);
          }
        } catch {}
      };

      const handleParticipantDisconnected = (participant: any) => {
        const id = participant?.identity || '';
        if (
          role === 'viewer' &&
          ((hostId &&
            (id === hostId || id === `host_${hostId}` || id.includes(hostId))) ||
            (hostUsername && id === hostUsername))
        ) {
          onHostEnded();
        } else if (id) {
          onPacketReceived({
            type: 'PARTICIPANT_LEFT',
            identity: id
          });
        }
      };

      const handleConnectionQualityChanged = (quality: ConnectionQuality, participant: any) => {
        if (!onNetworkQualityChange) return;
        const isTarget =
          role === 'host'
            ? participant?.isLocal
            : participant?.isLocal ||
              (hostId && participant?.identity?.includes(hostId));
        if (!isTarget) return;

        if (quality === ConnectionQuality.Poor || quality === ConnectionQuality.Lost) {
          onNetworkQualityChange('Poor');
        } else if (quality === ConnectionQuality.Good) {
          onNetworkQualityChange('Fair');
        } else if (quality === ConnectionQuality.Excellent) {
          onNetworkQualityChange('Good');
        }
      };

      const handleReconnecting = () => {
        onReconnectingChange?.(true);
      };

      const handleReconnected = () => {
        onReconnectingChange?.(false);
        onNetworkQualityChange?.('Good');
      };

      const handleAudioPlaybackStatusChanged = () => {
        onAudioBlockedChange?.(!room.canPlaybackAudio);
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
    }, [
      room,
      role,
      hostId,
      hostUsername,
      onHostEnded,
      onPacketReceived,
      onNetworkQualityChange,
      onReconnectingChange,
      onAudioBlockedChange
    ]);

    return null;
  }
);
LiveKitRoomBridge.displayName = 'LiveKitRoomBridge';

// ============================================================================
// STUDIO REMOTE AUDIO RENDERER (ZERO HOST AUDIO LOOPBACK GUARANTEE)
// ============================================================================
const RemoteParticipantAudioTile = React.memo(function RemoteParticipantAudioTile({
  track
}: {
  track: any;
}) {
  const audioElRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const el = audioElRef.current;
    if (!el || !track || typeof track.attach !== 'function') return;
    track.attach(el);
    el.muted = false;
    el.volume = 1.0;
    el.play().catch(() => {});
    return () => {
      try {
        track.detach(el);
      } catch {}
    };
  }, [track]);

  return <audio ref={audioElRef} autoPlay playsInline className="hidden" />;
});

const StudioRemoteAudioRenderer = React.memo(function StudioRemoteAudioRenderer({
  role,
  hostId,
  localUserId
}: {
  role: UserRole;
  hostId?: string;
  localUserId?: string;
}) {
  const audioTrackRefs = useTracks([Track.Source.Microphone, Track.Source.Unknown], {
    onlySubscribed: true
  });

  const remoteAudioTracks = useMemo(() => {
    return audioTrackRefs.filter((ref) => {
      // NEVER play back localParticipant audio on any device
      if (!ref.participant || ref.participant.isLocal) return false;
      const pub = ref.publication;
      if (!pub || pub.kind !== Track.Kind.Audio || !pub.track) return false;

      const identity = String(ref.participant.identity || '');
      // Extra safeguard on host's own device: never play back any track matching host's identity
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
        <RemoteParticipantAudioTile
          key={ref.publication.trackSid || ref.participant.identity}
          track={ref.publication.track}
        />
      ))}
    </>
  );
});

// ============================================================================
// VIEWER VIDEO STAGE (ADAPTIVE STREAM + SIMULCAST + AUTO-RECOVERY WATCHDOG)
// ============================================================================
const ViewerVideoStage = React.memo(function ViewerVideoStage({ beautyMode }: { beautyMode: boolean }) {
  const room = useRoomContext();
  const viewerVideoRef = useRef<HTMLVideoElement | null>(null);

  const subscribedTracks = useTracks(
    [Track.Source.Camera, Track.Source.Unknown],
    { onlySubscribed: true }
  );
  const allTracks = useTracks(
    [Track.Source.Camera, Track.Source.Unknown],
    { onlySubscribed: false }
  );

  const remoteTrack =
    subscribedTracks.find(
      (t) => !t.participant.isLocal && t.publication?.track
    ) ||
    allTracks.find(
      (t) =>
        !t.participant.isLocal &&
        t.publication?.track &&
        t.publication.kind === Track.Kind.Video
    );

  const videoTrack: any = remoteTrack?.publication?.track || null;

  // Subscribe cleanly and let LiveKit adaptiveStream + simulcast manage layer selection (540p / 360p / 180p)
  useEffect(() => {
    const pub: any = remoteTrack?.publication;
    if (pub) {
      try {
        pub.setSubscribed?.(true);
      } catch {}
    }
  }, [remoteTrack]);

  // Attach remote video track and run Anti-Freeze Watchdog on stalled / waiting / pause / TrackSubscribed / Reconnected
  useEffect(() => {
    const videoEl = viewerVideoRef.current;
    if (!videoEl || !videoTrack || typeof videoTrack.attach !== 'function') return;

    const attachAndPlay = () => {
      const el = viewerVideoRef.current;
      if (!el || !videoTrack || typeof videoTrack.attach !== 'function') return;
      try {
        videoTrack.attach(el);
        el.play().catch(() => {});
      } catch {}
    };

    attachAndPlay();

    const handleRecoverPlayback = () => {
      const el = viewerVideoRef.current;
      if (!el || !videoTrack) return;
      try {
        videoTrack.attach(el);
        el.play().catch(() => {});
      } catch {}
    };

    videoEl.addEventListener('stalled', handleRecoverPlayback);
    videoEl.addEventListener('waiting', handleRecoverPlayback);
    videoEl.addEventListener('pause', handleRecoverPlayback);

    const handleRoomTrackSubscribed = (track: any) => {
      if (track?.kind === Track.Kind.Video) {
        handleRecoverPlayback();
      }
    };

    const handleRoomReconnected = () => {
      handleRecoverPlayback();
    };

    if (room) {
      room.on(RoomEvent.TrackSubscribed, handleRoomTrackSubscribed);
      room.on(RoomEvent.Reconnected, handleRoomReconnected);
    }

    // Periodic watchdog check every 3s in case browser silently pauses or stalls the video element
    const watchdogInterval = setInterval(() => {
      const el = viewerVideoRef.current;
      if (!el || !videoTrack) return;
      if (el.paused || el.readyState < 2) {
        handleRecoverPlayback();
      }
    }, 3000);

    return () => {
      clearInterval(watchdogInterval);
      videoEl.removeEventListener('stalled', handleRecoverPlayback);
      videoEl.removeEventListener('waiting', handleRecoverPlayback);
      videoEl.removeEventListener('pause', handleRecoverPlayback);
      if (room) {
        room.off(RoomEvent.TrackSubscribed, handleRoomTrackSubscribed);
        room.off(RoomEvent.Reconnected, handleRoomReconnected);
      }
      try {
        videoTrack.detach(videoEl);
      } catch {}
    };
  }, [videoTrack, room]);

  if (remoteTrack && videoTrack) {
    return (
      <div className="relative h-full w-full bg-[#070709] overflow-hidden">
        <video
          ref={(el) => {
            viewerVideoRef.current = el;
            if (el && videoTrack && typeof videoTrack.attach === 'function') {
              el.muted = true;
              videoTrack.attach(el);
              el.play().catch(() => {});
            }
          }}
          autoPlay
          playsInline
          muted
          className={`h-full w-full object-cover transition-all duration-500 ${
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

// ============================================================================
// MAIN LIVE ARENA COMPONENT
// ============================================================================
const SetupMicLevelMeter = React.memo(function SetupMicLevelMeter({
  stream,
  isMuted,
}: {
  stream: MediaStream | null;
  isMuted: boolean;
}) {
  const [level, setLevel] = useState(0);

  useEffect(() => {
    if (isMuted || !stream) {
      setLevel(0);
      return;
    }
    const audioTrack = stream.getAudioTracks()[0];
    if (!audioTrack || audioTrack.readyState !== 'live') {
      setLevel(0);
      return;
    }
    const AudioCtx =
      typeof window !== 'undefined'
        ? window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        : null;
    if (!AudioCtx) return;

    let ctx: AudioContext | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    try {
      ctx = new AudioCtx();
      const src = ctx.createMediaStreamSource(new MediaStream([audioTrack]));
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      timer = setInterval(() => {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) {
          const v = (data[i] - 128) / 128;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / data.length);
        setLevel(Math.min(100, Math.round(rms * 380)));
      }, 120);
    } catch {
      setLevel(0);
    }

    return () => {
      if (timer) clearInterval(timer);
      if (ctx) ctx.close().catch(() => {});
    };
  }, [stream, isMuted]);

  return (
    <div className="flex items-end gap-0.5 h-3">
      {[18, 38, 58, 78, 95].map((thresh, idx) => (
        <span
          key={idx}
          className={`w-1 rounded-full transition-colors duration-100 ${
            !isMuted && level >= thresh
              ? idx >= 4
                ? 'bg-amber-400'
                : 'bg-emerald-400'
              : 'bg-white/20'
          }`}
          style={{ height: `${5 + idx * 2}px` }}
        />
      ))}
    </div>
  );
});

const GoLiveCountdownOverlay = React.memo(function GoLiveCountdownOverlay({
  onComplete,
}: {
  onComplete: () => void;
}) {
  const [count, setCount] = useState(3);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    let current = 3;
    const timer = setInterval(() => {
      current -= 1;
      if (current <= 0) {
        clearInterval(timer);
        onCompleteRef.current();
      } else {
        setCount(current);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-black/45 pointer-events-none">
      <div className="relative flex h-44 w-44 items-center justify-center rounded-full bg-pink-600/30 border-2 border-pink-400 shadow-[0_0_60px_rgba(236,72,153,0.75)]">
        <span className="text-8xl font-black text-white tabular-nums">{count}</span>
      </div>
      <span className="mt-4 text-xs font-black uppercase tracking-[0.28em] text-pink-200">
        Going Live...
      </span>
    </div>
  );
});

export default function LiveArena({ currentUser, onClose, onBack }: LiveArenaProps) {
  const [isMounted, setIsMounted] = useState(false);
  const { tier, isPremium, spendCoinsOrPromptStore } = usePaywallGate();
  const { balance: walletCoins, isPro, setBalance: setWalletBalance, openCoinStore, refreshWallet } = useWallet();
  const hasFreeUnlimitedLive = isPro || isPremium || tier === 'pro' || tier === 'premium';
  const [streamToUnlock, setStreamToUnlock] = useState<(LiveStreamRecord & { is_locked?: boolean }) | null>(null);
  const [isUnlockingStream, setIsUnlockingStream] = useState<boolean>(false);
  const [showGoLivePaywall, setShowGoLivePaywall] = useState<boolean>(false);
  const [isPayingGoLive, setIsPayingGoLive] = useState<boolean>(false);
  const [hd1080p, setHd1080p] = useState<boolean>(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isAcquiringCamera, setIsAcquiringCamera] = useState<boolean>(false);
  const [setupNetStrength, setSetupNetStrength] = useState<'Excellent' | 'Good' | 'Fair'>('Excellent');
  const [joiningStreamId, setJoiningStreamId] = useState<string | null>(null);
  const [audioBlocked, setAudioBlocked] = useState<boolean>(false);
  const [myAgeTier, setMyAgeTier] = useState<'teen' | 'adult' | null>(null);
  const hasPaidForCurrentLiveRef = useRef<boolean>(false);
  const liveHostSessionIdRef = useRef<string | null>(null);
  const viewerCountRef = useRef<number>(1);
  const totalCoinsEarnedRef = useRef<number>(0);
  const isInitializingRef = useRef<boolean>(false);
  const viewerLeavingIntentionallyRef = useRef<boolean>(false);
  const processedPacketIdsRef = useRef<Set<string>>(new Set());
  const processedGiftIdsRef = useRef<Set<string>>(new Set());

  const [user, setUser] = useState(
    currentUser || {
      id: 'default-user-id',
      username: 'MegaCreator',
      avatar_url: 'https://api.dicebear.com/7.x/avataaars/svg?seed=HorPal',
      coin_balance: 0
    }
  );

  // Core Stage Machine
  const [stage, setStage] = useState<ArenaStage>('lobby');
  const [role, setRole] = useState<UserRole>('viewer');
  const [livekitToken, setLivekitToken] = useState<string>('');
  const [livekitServerUrl, setLivekitServerUrl] = useState<string>(
    process.env.NEXT_PUBLIC_LIVEKIT_URL || DEFAULT_LIVEKIT_URL
  );
  const [endedAtFormatted, setEndedAtFormatted] = useState<string>('');
  const [streamStartMs, setStreamStartMs] = useState<number | null>(null);
  const streamStartTimeRef = useRef<number | null>(null);
  const streamStartMsRef = useRef<number | null>(null);
  const [finalDurationSeconds, setFinalDurationSeconds] = useState<number>(0);
  const finalDurationRef = useRef<string>('00:00');
  const [networkQuality, setNetworkQuality] = useState<NetworkQualityLabel>('Good');
  const [isReconnecting, setIsReconnecting] = useState<boolean>(false);
  const [topGiftersMap, setTopGiftersMap] = useState<Record<string, TopGifterEntry>>({});

  const topGiftersList = useMemo(() => {
    return Object.values(topGiftersMap)
      .sort((a, b) => b.totalCoins - a.totalCoins)
      .slice(0, 3);
  }, [topGiftersMap]);

  const recordGifterContribution = useCallback(
    (senderId: string, senderName: string, senderAvatar: string | undefined, coinsAdded: number) => {
      if (!coinsAdded || coinsAdded <= 0) return;
      const key = senderId || senderName || 'gifter';
      const resolvedName = senderName || 'VIP Gifter';
      const resolvedAvatar =
        senderAvatar ||
        `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(resolvedName)}`;
      setTopGiftersMap((prev) => {
        const existing = prev[key];
        return {
          ...prev,
          [key]: {
            userId: key,
            username: resolvedName,
            avatar: resolvedAvatar,
            totalCoins: (existing?.totalCoins || 0) + coinsAdded
          }
        };
      });
    },
    []
  );

  const roomOptions = useMemo(() => ({
    adaptiveStream: true,
    dynacast: true,
    reconnectPolicy: {
      nextRetryDelayInMs: (context: { retryCount: number }) =>
        Math.min(1000 * Math.pow(1.5, context.retryCount), 8000)
    },
    publishDefaults: {
      simulcast: true,
      videoCodec: 'vp8' as const,
      videoEncoding: {
        maxBitrate: 1_800_000,
        maxFramerate: 30
      },
      videoSimulcastLayers: [VideoPresets.h540, VideoPresets.h360, VideoPresets.h180],
      dtx: true,
      red: true,
    },
    videoCaptureDefaults: {
      resolution: VideoPresets.h720.resolution,
      frameRate: 30,
    },
    audioCaptureDefaults: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      voiceIsolation: true,
      channelCount: 1,
      sampleRate: 48000,
    },
  }), []);

  const getCalculatedDurationSeconds = useCallback(() => {
    const start = streamStartTimeRef.current || streamStartMsRef.current || streamStartMs;
    if (!start) return Math.max(1, finalDurationSeconds || 1);
    return Math.max(1, Math.floor((Date.now() - start) / 1000));
  }, [streamStartMs, finalDurationSeconds]);

  const getCalculatedDuration = useCallback(() => {
    const elapsedSeconds = getCalculatedDurationSeconds();
    return formatStreamDuration(elapsedSeconds);
  }, [getCalculatedDurationSeconds]);
  const [viewerCount, setViewerCount] = useState<number>(0);
  const [peakViewers, setPeakViewers] = useState<number>(0);

  // Lobby State
  const [activeStreams, setActiveStreams] = useState<LiveStreamRecord[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Host Setup State
  const [streamTitle, setStreamTitle] = useState<string>('');
  const [setupCategory, setSetupCategory] = useState<string>('Just Chatting');
  const [giftGoal, setGiftGoal] = useState<number>(500);
  const [allowCohost, setAllowCohost] = useState<boolean>(true);
  const [countdown, setCountdown] = useState<number>(3);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [beautyMode, setBeautyMode] = useState<boolean>(true);
  const [connectionError, setConnectionError] = useState<string | null>(null);

  // Active Broadcast State
  const [currentStream, setCurrentStream] = useState<LiveStreamRecord | null>(null);
  const [currentStreamDbId, setCurrentStreamDbId] = useState<string | null>(null);
  const currentStreamDbIdRef = useRef<string | null>(null);
  const roleRef = useRef<UserRole>(role);
  const [isMicMuted, setIsMicMuted] = useState<boolean>(false);
  const [isCamOff, setIsCamOff] = useState<boolean>(false);
  const [isFollowing, setIsFollowing] = useState<boolean>(false);
  const [comments, setComments] = useState<LiveComment[]>([]);
  const [commentInput, setCommentInput] = useState<string>('');
  const [liveTranslations, setLiveTranslations] = useState<Record<string, { text: string; lang: string }>>({});
  const [translatingLiveId, setTranslatingLiveId] = useState<string | null>(null);

  const handleTranslateLiveComment = async (msgId: string, content: string) => {
    if (!content?.trim()) return;
    if (!isPro && !isPremium) {
      openCoinStore({
        initialTab: 'UPGRADES',
        highlightedPlan: 'PRO',
        bannerMessage: '🌐 1-Tap Global Auto-Translate (50+ Languages) is exclusive to Pro & Premium members!',
      });
      return;
    }
    if (liveTranslations[msgId]) {
      setLiveTranslations((prev) => {
        const next = { ...prev };
        delete next[msgId];
        return next;
      });
      return;
    }
    setTranslatingLiveId(msgId);
    try {
      const res = await authFetch('/api/pillar1/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: content, targetLanguage: 'English' }),
      });
      const data = await res.json().catch(() => null);
      if (res.status === 403) {
        openCoinStore({
          initialTab: 'UPGRADES',
          highlightedPlan: 'PRO',
          bannerMessage: '🌐 Upgrade to Pro or Premium for 1-Tap Live Chat Auto-Translate!',
        });
        return;
      }
      if (!res.ok || !data?.translatedText) {
        toast.error(data?.error || 'Could not translate right now.');
        return;
      }
      setLiveTranslations((prev) => ({
        ...prev,
        [msgId]: { text: data.translatedText, lang: data.detectedLanguage || 'Auto' },
      }));
    } catch {
      toast.error('Translation temporarily unavailable.');
    } finally {
      setTranslatingLiveId(null);
    }
  };
  const [floatingHearts, setFloatingHearts] = useState<FloatingHeart[]>([]);
  const [likeCount, setLikeCount] = useState<number>(0);
  const likeCountRef = useRef<number>(0);
      const [mutedUserIds, setMutedUserIds] = useState<Set<string>>(new Set());
      const mutedUsernamesRef = useRef<Set<string>>(new Set());
      const [isMutedByHost, setIsMutedByHost] = useState(false);
      const [selectedViewerForAction, setSelectedViewerForAction] = useState<{userId: string, username: string, avatar?: string} | null>(null);
      const [reportModalTarget, setReportModalTarget] = useState<any>(null);
      const [reportCategory, setReportCategory] = useState<string>('');
      const [reportReason, setReportReason] = useState<string>('');
      const [isSubmittingReport, setIsSubmittingReport] = useState(false);
  const pendingLikesDeltaRef = useRef<number>(0);
  const [burstHearts, setBurstHearts] = useState<{id: string, x: number, y: number, color: string}[]>([]);

  // Gift Drawer & Instant Animation Ref

  const [showViewersDrawer, setShowViewersDrawer] = useState(false);
  const [activeParticipants, setActiveParticipants] = useState<any[]>([]);
  const [viewerSearchTerm, setViewerSearchTerm] = useState('');
  const [isRoomLocked, setIsRoomLocked] = useState(false);
  const [showHostMoreMenu, setShowHostMoreMenu] = useState(false);

  const [isGiftDrawerOpen, setIsGiftDrawerOpen] = useState<boolean>(false);
  const [selectedGiftId, setSelectedGiftId] = useState<string>('rose_1');
  const [quickRoseCombo, setQuickRoseCombo] = useState<number>(0);
  const [coinPopTrigger, setCoinPopTrigger] = useState<boolean>(false);
  const giftOverlayRef = useRef<GiftOverlayHandle>(null);

  // Rapid-Tap Rose & Drawer Combo Refs
  const roseComboCountRef = useRef<number>(0);
  const roseComboTimerRef = useRef<NodeJS.Timeout | null>(null);
  const [activeRoseComboBadge, setActiveRoseComboBadge] = useState<number | null>(null);
  const drawerComboCountRef = useRef<number>(0);
  const drawerComboGiftIdRef = useRef<string>('rose_1');
  const drawerComboTimerRef = useRef<NodeJS.Timeout | null>(null);
  const [drawerComboBadge, setDrawerComboBadge] = useState<number>(0);


  // Viewer Mic / Co-Host Request State (Private to Host until Accepted)
  const [micRequestStatus, setMicRequestStatus] = useState<MicRequestStatus>('idle');
  const [pendingMicRequests, setPendingMicRequests] = useState<MicSpeakerRequest[]>([]);
  const [activeSpeakers, setActiveSpeakers] = useState<MicSpeakerRequest[]>([]);

  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const liveHostVideoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const chatBottomRef = useRef<HTMLDivElement | null>(null);
  const livekitBridgeRef = useRef<LiveKitBridgeRef>(null);
  const realtimeEventChannelRef = useRef<any>(null);
  const realtimeHostBridgeChannelRef = useRef<any>(null);

  // Explicitly enforce DOM .muted = true, .defaultMuted = true, .volume = 0 on Host preview <video> elements (Zero Audio Loopback)
  useEffect(() => {
    const hostVideoEl = liveHostVideoRef.current;
    if (hostVideoEl) {
      hostVideoEl.muted = true;
      hostVideoEl.defaultMuted = true;
      hostVideoEl.volume = 0;
    }
    const previewEl = previewVideoRef.current;
    if (previewEl) {
      previewEl.muted = true;
      previewEl.defaultMuted = true;
      previewEl.volume = 0;
    }
  }, [stage, role, localStream]);

  const handleViewerCountChange = useCallback((count: number) => {
    setViewerCount(count);
    setPeakViewers((prev) => Math.max(prev, count));
  }, []);

  // --------------------------------------------------------------------------
  // CAMERA STREAM LIFECYCLE (KEPT CONTINUOUS FOR HOST FROM SETUP -> LIVE)
  // --------------------------------------------------------------------------
  const stopCameraTracks = useCallback(() => {
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {}
      });
      localStreamRef.current = null;
    }
    if (previewVideoRef.current) {
      previewVideoRef.current.srcObject = null;
    }
    if (liveHostVideoRef.current) {
      liveHostVideoRef.current.srcObject = null;
    }
    setLocalStream(null);
  }, []);

  const removeGhostStream = useCallback(
    async (streamId: string, hostId?: string, e?: React.MouseEvent) => {
      if (e) e.stopPropagation();
      setActiveStreams((prev) => prev.filter((s) => s.id !== streamId));
      try {
        await supabase.from('live_streams').delete().eq('id', streamId);
        if (hostId) {
          await supabase.from('live_streams').delete().eq('host_id', hostId);
        }
      } catch {}
    },
    []
  );

  // Keep live metrics refs synced without causing LiveMediaCanvas or Realtime channels to re-subscribe
  useEffect(() => {
    viewerCountRef.current = Math.max(1, viewerCount);
  }, [viewerCount]);

  useEffect(() => {
    totalCoinsEarnedRef.current = currentStream?.total_coins_earned || 0;
  }, [currentStream?.total_coins_earned]);

  const acquireHostCamera = useCallback(
    async (targetFacing: 'user' | 'environment', use1080p: boolean) => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCameraError('Camera is not supported in this browser. Try Chrome or Safari over HTTPS.');
        return false;
      }

      const existing = localStreamRef.current;
      const existingVideo = existing?.getVideoTracks()?.[0];
      const existingFacing = existingVideo?.getSettings?.()?.facingMode;
      if (
        existing &&
        existing.active &&
        existingVideo &&
        existingVideo.readyState === 'live' &&
        (!existingFacing || existingFacing === targetFacing)
      ) {
        setCameraError(null);
        if (previewVideoRef.current && previewVideoRef.current.srcObject !== existing) {
          previewVideoRef.current.srcObject = existing;
          previewVideoRef.current.play().catch(() => {});
        }
        return true;
      }

      if (existing) {
        existing.getTracks().forEach((t) => {
          try { t.stop(); } catch {}
        });
        localStreamRef.current = null;
        setLocalStream(null);
      }

      setIsAcquiringCamera(true);
      setCameraError(null);

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: targetFacing,
              width: { ideal: use1080p ? 1080 : 720 },
              height: { ideal: use1080p ? 1920 : 1280 },
              frameRate: { ideal: 30 },
            },
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
          });
        } catch {
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              video: { facingMode: targetFacing },
              audio: true,
            });
          } catch {
            stream = await navigator.mediaDevices.getUserMedia({
              video: true,
              audio: false,
            });
          }
        }

        localStreamRef.current = stream;
        setLocalStream(stream);
        setCameraError(null);

        if (previewVideoRef.current) {
          previewVideoRef.current.muted = true;
          previewVideoRef.current.defaultMuted = true;
          previewVideoRef.current.volume = 0;
          previewVideoRef.current.srcObject = stream;
          previewVideoRef.current.play().catch(() => {});
        }
        if (liveHostVideoRef.current) {
          liveHostVideoRef.current.muted = true;
          liveHostVideoRef.current.defaultMuted = true;
          liveHostVideoRef.current.volume = 0;
          liveHostVideoRef.current.srcObject = stream;
          liveHostVideoRef.current.play().catch(() => {});
        }
        return true;
      } catch (err: any) {
        const name = String(err?.name || '');
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setCameraError('Camera & mic permission denied. Tap the lock icon in your browser bar and allow Camera/Microphone.');
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setCameraError('No camera found on this device.');
        } else if (name === 'NotReadableError' || name === 'TrackStartError') {
          setCameraError('Camera is busy in another app. Close other camera apps and tap Retry.');
        } else {
          setCameraError(err?.message || 'Unable to open camera. Please check permissions and retry.');
        }
        return false;
      } finally {
        setIsAcquiringCamera(false);
      }
    },
    []
  );

  const setPreviewVideoElement = useCallback((el: HTMLVideoElement | null) => {
    previewVideoRef.current = el;
    if (!el) return;
    el.muted = true;
    el.defaultMuted = true;
    el.volume = 0;
    const active = localStreamRef.current;
    if (active && el.srcObject !== active) {
      el.srcObject = active;
      el.play().catch(() => {});
    }
  }, []);

  const setLiveHostVideoElement = useCallback((el: HTMLVideoElement | null) => {
    liveHostVideoRef.current = el;
    if (!el) return;
    el.muted = true;
    el.defaultMuted = true;
    el.volume = 0;
    const active = localStreamRef.current;
    if (active && el.srcObject !== active) {
      el.srcObject = active;
      el.play().catch(() => {});
    }
  }, []);

  // Pre-Live Host Check: Lightweight Connection Strength Probe only (Mic level runs in isolated SetupMicLevelMeter!)
  useEffect(() => {
    if (stage !== 'setup') return;

    const updateNet = () => {
      const navConn = (navigator as any)?.connection;
      const downlink = Number(navConn?.downlink || 10);
      const rtt = Number(navConn?.rtt || 50);
      if (downlink >= 5 && rtt <= 120) {
        setSetupNetStrength('Excellent');
      } else if (downlink >= 2 && rtt <= 250) {
        setSetupNetStrength('Good');
      } else {
        setSetupNetStrength('Fair');
      }
    };
    updateNet();
    const netTimer = setInterval(updateNet, 5000);
    return () => clearInterval(netTimer);
  }, [stage]);

  // --------------------------------------------------------------------------
  // UNIFIED PACKET RECEIVER (DEDUPLICATED ACROSS LIVEKIT & SUPABASE BROADCAST)
  // --------------------------------------------------------------------------
  const spawnVisualHeartOnly = useCallback((kind: 'heart' | 'fire' = 'heart') => {
    const colors =
      kind === 'fire'
        ? ['#FF5E00', '#FFB703', '#FF2E93', '#FB8500']
        : ['#FF2E93', '#00F5D4', '#FFD700', '#FF5E00', '#9B5DE5'];
    const newHeart: FloatingHeart = {
      id: Date.now() + Math.random(),
      xOffset: Math.floor(Math.random() * 60) - 30,
      color: colors[Math.floor(Math.random() * colors.length)],
      kind,
    };
    setFloatingHearts((prev) => [...prev.slice(-18), newHeart]);
  }, []);

  const handleIncomingArenaPacket = useCallback(
    (packet: Record<string, any>) => {
      if (!packet) return;
      const packetType =
        packet.type ||
        (packet.event === 'gift_sent' || packet.giftId || packet.gift_id ? 'LIVE_GIFT' : undefined);
      if (!packetType) return;

      // Deduplicate packets received over both LiveKit DataChannel and Supabase Broadcast strictly by packetId
      if (packet.packetId) {
        if (processedPacketIdsRef.current.has(packet.packetId)) return;
        processedPacketIdsRef.current.add(packet.packetId);
      }

      if (roleRef.current === 'host' && (packetType === 'LIVE_COMMENT' || packetType === 'MIC_REQUEST')) {
        if (packet.senderId && mutedUserIds.has(packet.senderId)) return;
        if (packet.comment?.username && mutedUsernamesRef.current.has(packet.comment.username.toLowerCase())) return;
        if (packet.requester?.username && mutedUsernamesRef.current.has(packet.requester.username.toLowerCase())) return;
      }

      if ((packetType === 'MUTE_VIEWER' || packetType === 'UNMUTE_VIEWER') && (packet.targetUserId === user.id || packet.targetUsername?.toLowerCase() === user.username?.toLowerCase() || packet.targetUserId?.toLowerCase().includes(user.username?.toLowerCase() || ''))) {
        setIsMutedByHost(packet.isMuted);
        if (typeof window !== 'undefined' && currentStream?.id) {
          localStorage.setItem('horpal_live_muted_' + currentStream.id, String(packet.isMuted));
        }
        if (packet.isMuted) {
          toast.error("🚫 You have been muted by the host for this live stream");
          setMicRequestStatus('idle');
          setIsMicMuted(true);
        }
      }
      if (packetType === 'LOCK_CHAT') {
        setIsRoomLocked(packet.locked);
      }
      switch (packetType) {
        case 'LIVE_LIKE':
        case 'LIKE_SYNC': {
          const delta = packet.delta || 1;
          const remoteTotal = packet.totalLikes || packet.authoritativeLikes || 0;

          setLikeCount((prev) => {
            const nextTotal = Math.max(prev + delta, remoteTotal);
            likeCountRef.current = nextTotal;
            return nextTotal;
          });

          for (let i = 0; i < delta; i++) {
            spawnVisualHeartOnly(packet.reactionKind === 'fire' ? 'fire' : 'heart');
          }
          break;
        }

        case 'broadcast': {
          if (packet.event === 'mute_viewer' && packet.payload) {
             if (packet.payload.targetUserId === user.id || packet.payload.targetUsername === user.username || (packet.payload.mutedUserIds && packet.payload.mutedUserIds.includes(user.id))) {
                const isMuted = packet.payload.isMuted !== undefined ? packet.payload.isMuted : true;
                setIsMutedByHost(isMuted);
                if (typeof window !== 'undefined' && currentStream?.id) {
                  localStorage.setItem('horpal_live_muted_' + currentStream.id, String(isMuted));
                }
                if (isMuted) {
                  toast.error("🔇 You have been muted by the host for this live");
                } else {
                  toast.success("🔊 The host unmuted you");
                }
             }
          }
          break;
        }
        case 'gift_sent':
        case 'LIVE_GIFT': {
          const rawGift = (packet.gift || packet) as LiveGiftEvent & Record<string, any>;
          if (rawGift) {
            const giftEventId =
              rawGift.id ||
              rawGift.giftEventId ||
              packet.id ||
              packet.giftEventId ||
              `gift-${rawGift.timestamp || packet.timestamp || Date.now()}`;

            // Deduplicate incoming gifts strictly by giftEventId across LiveKit DataChannel, Supabase Realtime Broadcast, and Postgres Changes
            if (processedGiftIdsRef.current.has(giftEventId)) {
              return;
            }
            processedGiftIdsRef.current.add(giftEventId);

            const resolvedCombo = Number(rawGift.combo_count ?? packet.comboCount ?? 1);
            const resolvedUnitCoins = Number(
              rawGift.coin_value ?? rawGift.coinValue ?? packet.coinValue ?? 1
            );
            const totalCost = Number(
              rawGift.coin_delta ??
                packet.coin_delta ??
                packet.coinValue ??
                resolvedUnitCoins * resolvedCombo
            );

            const normalizedGift: LiveGiftEvent = {
              ...rawGift,
              id: giftEventId,
              stream_id: rawGift.stream_id || rawGift.streamId || packet.streamId || currentStream?.id || '',
              sender_id: rawGift.sender_id || rawGift.senderId || packet.senderId || 'viewer',
              sender_username:
                rawGift.sender_username || rawGift.senderName || packet.senderName || 'VIP Gifter',
              sender_avatar: rawGift.sender_avatar || rawGift.senderAvatar || packet.senderAvatar,
              gift_id: rawGift.gift_id || rawGift.giftId || packet.giftId || 'rose_1',
              gift_name: rawGift.gift_name || rawGift.giftName || packet.giftName || 'Gift',
              gift_icon: rawGift.gift_icon || rawGift.giftIcon || packet.giftIcon || '🌹',
              coin_value: resolvedUnitCoins,
              combo_count: resolvedCombo,
              coin_delta: totalCost
            };

            giftOverlayRef.current?.triggerGift(normalizedGift);
            recordGifterContribution(
              normalizedGift.sender_id,
              normalizedGift.sender_username,
              normalizedGift.sender_avatar,
              totalCost
            );
            setCurrentStream((prev) =>
              prev
                ? {
                    ...prev,
                    gift_goal_current: (prev.gift_goal_current || 0) + totalCost,
                    total_coins_earned: (prev.total_coins_earned || 0) + totalCost
                  }
                : null
            );
            setComments((prev) => {
              const msgId = `gift-msg-${normalizedGift.id}`;
              if (prev.some((c) => c.id === msgId)) return prev;
              const comboSuffix =
                (normalizedGift.combo_count || 1) > 1
                  ? ` x${normalizedGift.combo_count}`
                  : '';
              return [
                ...prev.slice(-60),
                {
                  id: msgId,
                  username: normalizedGift.sender_username,
                  avatar_url: normalizedGift.sender_avatar,
                  content: `@${normalizedGift.sender_username} sent a ${normalizedGift.gift_name}! ${normalizedGift.gift_icon}${comboSuffix}`,
                  is_system: true,
                  is_gift_announcement: true
                }
              ];
            });
          }
          break;
        }

        case 'clear_chat': {
          setComments([]);
          break;
        }

        case 'LIVE_COMMENT': {
          if (packet.comment) {
            setComments((prev) => {
              if (prev.some((c) => c.id === packet.comment.id)) return prev;
              return [...prev.slice(-60), packet.comment];
            });
          }
          break;
        }

        case 'MIC_REQUEST': {
          // ONLY the Host receives and stores pending mic requests
          if (roleRef.current === 'host' && packet.requester) {
            const req: MicSpeakerRequest = packet.requester;
            setPendingMicRequests((prev) => {
              if (prev.some((r) => r.userId === req.userId)) return prev;
              return [...prev, req];
            });
          }
          break;
        }

        case 'MIC_CANCEL': {
          if (roleRef.current === 'host' && packet.userId) {
            setPendingMicRequests((prev) =>
              prev.filter((r) => r.userId !== packet.userId)
            );
          }
          break;
        }

        case 'MIC_ACCEPTED': {
          if (packet.speaker) {
            const spk: MicSpeakerRequest = packet.speaker;
            setActiveSpeakers((prev) => {
              if (prev.some((s) => s.userId === spk.userId)) return prev;
              return [...prev, spk];
            });
            if (spk.userId === user.id) {
              setMicRequestStatus('accepted');
              setIsMicMuted(false);
              toast.success('Host accepted your request! Your mic is now LIVE.');
            }
          }
          break;
        }

        case 'MIC_DECLINED': {
          if (packet.targetUserId === user.id) {
            setMicRequestStatus('idle');
            toast('Host declined your mic request.');
          }
          break;
        }

        case 'MIC_REMOVED': {
          if (packet.targetUserId) {
            setActiveSpeakers((prev) =>
              prev.filter((s) => s.userId !== packet.targetUserId)
            );
            if (packet.targetUserId === user.id) {
              setMicRequestStatus('idle');
              setIsMicMuted(true);
              toast('Your mic session has ended.');
            }
          }
          break;
        }

        case 'PARTICIPANT_LEFT': {
          if (packet.identity) {
            setPendingMicRequests((prev) => prev.filter((r) => r.userId !== packet.identity));
            setActiveSpeakers((prev) => prev.filter((s) => s.userId !== packet.identity));
          }
          break;
        }
      }
    },
    [user.id, spawnVisualHeartOnly, currentStream?.id, recordGifterContribution]
  );

  // Dispatch packet across BOTH LiveKit DataChannel & Supabase Broadcast
  const dispatchArenaPacket = useCallback(
    async (payload: Record<string, any>) => {
      const packetId = `pkt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      processedPacketIdsRef.current.add(packetId);
      const fullPayload = { ...payload, packetId, senderId: user.id };

      if (livekitBridgeRef.current) {
        await livekitBridgeRef.current.sendPacket(fullPayload);
      }

      const sendToChannel = (ch: any) => {
        if (!ch) return;
        try {
          ch.send({
            type: 'broadcast',
            event: 'arena-packet',
            payload: fullPayload
          });
          if (payload.type === 'LIVE_GIFT') {
            const giftBroadcastPayload = {
              id: payload.id || payload.gift?.id || packetId,
              giftEventId: payload.id || payload.gift?.id || packetId,
              streamId: payload.streamId || payload.gift?.stream_id || currentStream?.id,
              giftId: payload.giftId || payload.gift?.gift_id,
              giftName: payload.giftName || payload.gift?.gift_name,
              giftIcon: payload.giftIcon || payload.gift?.gift_icon,
              coinValue: payload.coinValue ?? payload.gift?.coin_delta ?? payload.gift?.coin_value,
              comboCount: payload.comboCount ?? payload.gift?.combo_count ?? 1,
              senderId: payload.senderId || user.id,
              senderName: payload.senderName || user.username,
              senderAvatar: payload.senderAvatar || user.avatar_url,
              timestamp: payload.timestamp || Date.now(),
              gift: payload.gift
            };
            ch.send({
              type: 'broadcast',
              event: 'gift_sent',
              payload: giftBroadcastPayload
            });
            ch.send({
              type: 'broadcast',
              event: 'live-gift',
              payload: payload.gift || giftBroadcastPayload
            });
          }
        } catch {}
      };

      sendToChannel(realtimeEventChannelRef.current);
      if (
        realtimeHostBridgeChannelRef.current &&
        realtimeHostBridgeChannelRef.current !== realtimeEventChannelRef.current
      ) {
        sendToChannel(realtimeHostBridgeChannelRef.current);
      }
    },
    [user.id, user.username, user.avatar_url, currentStream?.id]
  );

  // --------------------------------------------------------------------------
  // HOST BROADCAST INITIALIZATION
  // --------------------------------------------------------------------------
  const initializeHostBroadcast = useCallback(async () => {
    if (isInitializingRef.current) return;
    isInitializingRef.current = true;

    let activeUserId = user.id;
    let activeUsername = user.username || 'Creator';
    let activeAvatar = user.avatar_url;

    if (!activeUserId || activeUserId === 'default-user-id') {
      try {
        const { data: authData } = await supabase.auth.getUser();
        if (authData?.user) {
          activeUserId = authData.user.id;
          const { data: prof } = await supabase
            .from('profiles')
            .select('username, avatar_url')
            .eq('id', activeUserId)
            .maybeSingle();
          if (prof?.username) activeUsername = prof.username;
          if (prof?.avatar_url) activeAvatar = prof.avatar_url;

          setUser((prev) => ({
            ...prev,
            id: activeUserId,
            username: activeUsername,
            avatar_url: activeAvatar
          }));
        }
      } catch {}
    }

    // Canonical room name based on host_id so Host and Viewers ALWAYS match
    const roomId = `live_${activeUserId}`;
    const finalTitle = streamTitle.trim() || `${activeUsername}'s VIP Live`;
    let insertedStreamDbId: string | null = null;
    const exactStartMs = streamStartTimeRef.current || Date.now();
    streamStartTimeRef.current = exactStartMs;
    streamStartMsRef.current = exactStartMs;
    setStreamStartMs(exactStartMs);
    const nowIso = new Date(exactStartMs).toISOString();

    try {
      await supabase.from('live_streams').delete().eq('host_id', activeUserId);

      const insertPayload = {
        host_id: activeUserId,
        host_username: activeUsername,
        host_avatar: activeAvatar,
        host_age_tier: myAgeTier || 'adult',
        room_id: roomId,
        livekit_room_name: roomId,
        title: finalTitle,
        category: setupCategory,
        gift_goal_target: giftGoal,
        gift_goal_current: 0,
        total_coins_earned: 0,
        viewer_count: 1,
        allow_cohost: allowCohost,
        status: 'live',
        is_live: true,
        started_at: nowIso,
        duration_seconds: 0
      };

      const { data, error } = await supabase
        .from('live_streams')
        .insert([insertPayload])
        .select()
        .single();

      if (error) {
        const fallbackPayload = {
          host_id: activeUserId,
          host_username: activeUsername,
          host_age_tier: myAgeTier || 'adult',
          room_id: roomId,
          livekit_room_name: roomId,
          title: finalTitle,
          category: setupCategory,
          status: 'live',
          is_live: true,
          started_at: nowIso
        };
        const { data: fallbackData } = await supabase
          .from('live_streams')
          .insert([fallbackPayload])
          .select()
          .single();

        if (fallbackData) {
          setCurrentStreamDbId(fallbackData.id);
          insertedStreamDbId = fallbackData.id;
        }
      } else if (data) {
        setCurrentStreamDbId(data.id);
        insertedStreamDbId = data.id;
      }
    } catch (err) {
      console.error('Stream DB initialization warning:', err);
    }

    const activeHostStream: LiveStreamRecord = {
      id: insertedStreamDbId || roomId,
      host_id: activeUserId,
      host_username: activeUsername,
      host_avatar: activeAvatar,
      room_id: roomId,
      livekit_room_name: roomId,
      title: finalTitle,
      category: setupCategory,
      gift_goal_target: giftGoal,
      gift_goal_current: 0,
      total_coins_earned: 0,
      viewer_count: 1,
      allow_cohost: allowCohost,
      status: 'live',
      is_live: true,
      started_at: nowIso
    };
    setCurrentStream(activeHostStream);

    // Broadcast LIVE_STARTED over real-time + dispatch outside-the-app Web Push to same-tier followers/friends
    try {
      authFetch('/api/push/event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'live',
          streamId: roomId,
          body: finalTitle || `${activeUsername} just went LIVE on HorPal!`,
        }),
      }).catch(() => {});

      const globalChannel = supabase.channel('global_app_notifications');
      globalChannel.subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          globalChannel
            .send({
              type: 'broadcast',
              event: 'LIVE_STARTED',
              payload: { hostId: activeUserId, streamId: roomId, hostName: activeUsername }
            })
            .finally(() => {
              setTimeout(() => {
                try { supabase.removeChannel(globalChannel); } catch {}
              }, 400);
            });
        }
      });
    } catch (err) {
      console.warn('Realtime fallback to polling:', err);
    }

    // Phase 4: Upsert into public.active_live_streams via server API so Admin Live Radar detects stream on any device
    fetch('/api/livekit/active-stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'START',
        room_name: roomId,
        roomName: roomId,
        host_user_id: activeUserId,
        hostUserId: activeUserId,
        host_username: activeUsername,
        hostUsername: activeUsername,
        host_avatar: activeAvatar,
        hostAvatar: activeAvatar,
        stream_title: finalTitle,
        streamTitle: finalTitle,
        viewer_count: 1,
        viewerCount: 1,
        coins_earned: 0,
        coinsEarned: 0
      })
    }).catch(() => {});

    try {
      // 1. Server-enforced Go Live session gate (Pro & Premium FREE; Free = 20 coins once per active session)
      const gateRes = await authFetch('/api/livekit/go-live', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'START' }),
      });
      const gateData = await gateRes.json().catch(() => ({}));
      if (!gateRes.ok || !gateData?.success) {
        if (gateRes.status === 402 || gateData?.code === 'INSUFFICIENT_COINS') {
          toast.error('Going Live requires 20 Coins, or upgrade to Pro/Premium for free Live.');
          openCoinStore({
            initialTab: 'BUY_COINS',
            promptMessage: '🎥 Going Live requires 20 Coins — or Go Pro for unlimited free Live.',
          });
          setStage('setup');
          return;
        }
        throw new Error(gateData?.error || 'Could not authorize live broadcast session.');
      }
      if (gateData.sessionId) {
        liveHostSessionIdRef.current = gateData.sessionId;
      }
      if (typeof gateData.newBalance === 'number') {
        setWalletBalance(gateData.newBalance);
      }
      if (gateData.charged > 0) {
        refreshWallet?.().catch(() => {});
      }

      const hostIdentity = `host_${activeUserId}`;
      const res = await authFetch(
        `/api/livekit/token?room=${encodeURIComponent(roomId)}&username=${encodeURIComponent(
          user.username || 'Host'
        )}&userId=${encodeURIComponent(hostIdentity)}&role=host&canPublish=true`
      );
      const data = await res.json();
      if (!res.ok || !data.token) {
        // Refund coins if LiveKit token issuance fails right after payment
        if (gateData.charged > 0 && gateData.sessionId) {
          authFetch('/api/livekit/go-live', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'REFUND_ON_INIT_FAIL',
              sessionId: gateData.sessionId,
            }),
          })
            .then(() => refreshWallet?.())
            .catch(() => {});
        }
        throw new Error(data?.error || 'Failed to connect live broadcast.');
      }
      setLivekitServerUrl(data.serverUrl || data.wsUrl || data.url || DEFAULT_LIVEKIT_URL);
      setLivekitToken(data.token);
      setComments([
        {
          id: 'welcome-sys',
          username: 'HorPal Live',
          content:
            'Welcome to HorPal Live! Tap hearts, fire, or gifts to support the host — or request the mic to speak.',
          is_system: true
        }
      ]);
    } catch (err: any) {
      console.error('[LIVE STREAM] Host Token Error:', err);
      toast.error(err?.message || 'Unable to start live stream connection.');
      setStage('setup');
    } finally {
      isInitializingRef.current = false;
    }
  }, [user, streamTitle, setupCategory, giftGoal, allowCohost, openCoinStore, refreshWallet, setWalletBalance]);

  // --------------------------------------------------------------------------
  // GO LIVE PAYWALL: PRO & PREMIUM = FREE (0 COINS); FREE PLAN = 20 COINS
  // --------------------------------------------------------------------------
  const launchCountdownAfterGate = async () => {
    const hasLiveCamera = localStreamRef.current?.getVideoTracks()?.some((t) => t.readyState === 'live');
    if (!hasLiveCamera) {
      const ok = await acquireHostCamera(facingMode, hd1080p);
      if (!ok) {
        toast.error('Please allow camera access before going live.');
        return;
      }
    }
    setConnectionError(null);
    finalDurationRef.current = '00:00';
    setFinalDurationSeconds(0);
    streamStartTimeRef.current = null;
    streamStartMsRef.current = null;
    setStreamStartMs(null);
    setViewerCount(0);
    setPeakViewers(0);
    setLikeCount(0);
    setTopGiftersMap({});
    setPendingMicRequests([]);
    setActiveSpeakers([]);
    setRole('host');
    roleRef.current = 'host';
    setCountdown(3);
    setStage('countdown');
    // Fetch LiveKit token & create stream room in PARALLEL during the 3-second countdown!
    if (!isInitializingRef.current && !livekitToken) {
      void initializeHostBroadcast();
    }
  };

  const [adminStreamerWarning, setAdminStreamerWarning] = useState<string | null>(null);
  const [disableNewLiveStreams, setDisableNewLiveStreams] = useState<boolean>(false);

  // Subscribe to platform_settings.disable_live_streams + 15s active_live_streams heartbeat & Admin Force Terminate / Warning
  useEffect(() => {
    let mounted = true;
    fetch(`/api/admin/action?_t=${Date.now()}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        if (mounted && d?.settings) {
          setDisableNewLiveStreams(Boolean(d.settings.disable_live_streams));
        }
      })
      .catch(() => {});

    const onSettingsEvent = (e: any) => {
      if (e?.detail) {
        setDisableNewLiveStreams(Boolean(e.detail.disable_live_streams));
      }
    };
    window.addEventListener('earnmega:platform-settings-updated', onSettingsEvent);
    return () => {
      mounted = false;
      window.removeEventListener('earnmega:platform-settings-updated', onSettingsEvent);
    };
  }, []);

  const currentStreamRoomKey =
    currentStream?.room_id || currentStream?.livekit_room_name || `live_${user.id}`;
  const currentStreamHostIdKey = currentStream?.host_id || user.id;

  useEffect(() => {
    if (stage !== 'live') return;
    const roomId = currentStreamRoomKey;
    const hostId = currentStreamHostIdKey;

    const handleForceShutdown = (reasonMsg?: string) => {
      stopCameraTracks();
      setLivekitToken('');
      setEndedAtFormatted(
        new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      );
      setStage('ended');
      toast.error(
        reasonMsg || '🛑 This live broadcast was terminated by an Administrator.',
        { duration: 7000 }
      );
    };

    // 15-second heartbeat for Host (reads refs so viewerCount/gift ticks NEVER tear down channels!)
    let heartbeatTimer: any = null;
    if (role === 'host') {
      heartbeatTimer = setInterval(async () => {
        try {
          const res = await fetch('/api/livekit/active-stream', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'HEARTBEAT',
              room_name: roomId,
              roomName: roomId,
              host_user_id: hostId,
              hostUserId: hostId,
              viewer_count: Math.max(1, viewerCountRef.current),
              coins_earned: totalCoinsEarnedRef.current || 0
            })
          });
          const data = await res.json().catch(() => ({}));
          if (data?.terminated) {
            handleForceShutdown('🛑 Your live broadcast was terminated by an Administrator.');
          } else if (data?.warningMessage) {
            setAdminStreamerWarning(String(data.warningMessage));
            fetch('/api/livekit/active-stream', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                action: 'CLEAR_WARNING',
                room_name: roomId,
                host_user_id: hostId,
              })
            }).catch(() => {});
          }
        } catch {}
      }, 15000);
    }

    // Real-time Postgres & Broadcast listeners for instant warning & termination
    let radarSub: any = null;
    try {
      const radarChannelName =
        'active_live_radar_' + roomId + '_' + Math.random().toString(36).substring(2, 9);
      radarSub = supabase
        .channel(radarChannelName)
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'active_live_streams',
            filter: `room_name=eq.${roomId}`
          },
          (payload: any) => {
            const row = payload?.new;
            if (!row) return;
            if (row.admin_terminated === true || row.is_live === false) {
              handleForceShutdown('🛑 This live broadcast was terminated by an Administrator.');
            } else if (row.admin_warning_message && role === 'host') {
              setAdminStreamerWarning(String(row.admin_warning_message));
            }
          }
        )
        .subscribe();
    } catch (err) {
      console.warn('Realtime fallback to polling:', err);
    }

    let godmodeSub: any = null;
    try {
      godmodeSub = supabase
        .channel(`horpal_godmode_live_${roomId}`)
        .on('broadcast', { event: 'STREAMER_WARNING' }, (payload: any) => {
          const p = payload?.payload;
          if (
            role === 'host' &&
            (p?.roomName === roomId || p?.hostUserId === hostId) &&
            p?.message
          ) {
            setAdminStreamerWarning(String(p.message));
          }
        })
        .on('broadcast', { event: 'FORCE_TERMINATE_STREAM' }, (payload: any) => {
          const p = payload?.payload;
          if (p?.roomName === roomId || p?.hostUserId === hostId) {
            handleForceShutdown(
              p?.reason || '🛑 This live broadcast was terminated by an Administrator.'
            );
          }
        })
        .subscribe();
    } catch (err) {
      console.warn('Realtime fallback to polling:', err);
    }

    return () => {
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      if (radarSub) supabase.removeChannel(radarSub);
      if (godmodeSub) supabase.removeChannel(godmodeSub);
    };
  }, [stage, role, currentStreamRoomKey, currentStreamHostIdKey, stopCameraTracks]);

  const handleOpenGoLiveSetup = async () => {
    if (disableNewLiveStreams) {
      toast.error('📵 Starting new live streams is temporarily disabled by the Administrator.');
      return;
    }
    setStage('setup');
    // Request camera + mic IMMEDIATELY inside the user's tap handler (prevents mobile black screen / autoplay block)
    await acquireHostCamera(facingMode, hd1080p);
  };

  const handleStartCountdown = async () => {
    if (disableNewLiveStreams) {
      toast.error('📵 Starting new live streams is temporarily disabled by the Administrator.');
      return;
    }
    // Pro & Premium users Go Live completely FREE (0 coins)
    if (hasFreeUnlimitedLive || hasPaidForCurrentLiveRef.current) {
      launchCountdownAfterGate();
      return;
    }
    // Free plan user: open dual-CTA Go Live confirmation sheet (20 Coins OR Go Pro — Unlimited Free Live)
    setShowGoLivePaywall(true);
  };

  const handleConfirmPaidGoLive = async () => {
    if (isPayingGoLive) return;
    if (walletCoins < 20) {
      setShowGoLivePaywall(false);
      openCoinStore({
        initialTab: 'BUY_COINS',
        promptMessage: '🎥 Going Live requires 20 Coins — or Go Pro for unlimited free Live.',
      });
      return;
    }
    setIsPayingGoLive(true);
    try {
      hasPaidForCurrentLiveRef.current = true;
      setShowGoLivePaywall(false);
      launchCountdownAfterGate();
    } finally {
      setIsPayingGoLive(false);
    }
  };

  // --------------------------------------------------------------------------
  // VIEWER JOIN STREAM WORKFLOW
  // --------------------------------------------------------------------------
  const executeJoinStream = async (stream: LiveStreamRecord & { is_locked?: boolean }) => {
    if (stream.is_locked) {
      toast.error('This live room is currently locked by the host.');
      return;
    }

    setConnectionError(null);
    setAudioBlocked(false);
    viewerLeavingIntentionallyRef.current = false;
    stopCameraTracks();
    setRole('viewer');
    roleRef.current = 'viewer';
    setMicRequestStatus('idle');
    setPendingMicRequests([]);
    setActiveSpeakers([]);
    setLikeCount(0);
    setTopGiftersMap({});
    setCurrentStream(stream);
    finalDurationRef.current = '00:00';
    setFinalDurationSeconds(0);
    setViewerCount(stream.viewer_count || 1);
    setPeakViewers(stream.viewer_count || 1);
    const startMs = stream.started_at || stream.created_at
        ? new Date((stream.started_at || stream.created_at) as string).getTime()
        : Date.now();
    streamStartTimeRef.current = startMs;
    setStreamStartMs(startMs);
    streamStartMsRef.current = startMs;

    if (typeof window !== 'undefined') {
      const isMuted = localStorage.getItem('horpal_live_muted_' + stream.id) === 'true';
      setIsMutedByHost(isMuted);
    }

    setMutedUserIds(new Set()); // Reset per-live mute state
    const hostId = stream.host_id || (stream as any).user_id || '';
    const actualRoomName =
      stream.livekit_room_name || stream.room_id || `live_${hostId}`;
    const viewerIdentity = `viewer__${user.id}__${user.username || 'user'}`;

    try {
      // Issue strict subscriber JWT (roomJoin: true, canSubscribe: true, canPublish: false, canPublishData: true)
      const res = await authFetch(
        `/api/livekit/token?room=${encodeURIComponent(actualRoomName)}&username=${encodeURIComponent(
          user.username || 'Viewer'
        )}&userId=${encodeURIComponent(viewerIdentity)}&role=viewer&canPublish=false&targetUserId=${encodeURIComponent(
          hostId
        )}`
      );
      const data = await res.json();
      if (!res.ok || !data.token) {
        throw new Error(data?.error || 'Could not connect to this live stream.');
      }
      setLivekitServerUrl(data.serverUrl || data.wsUrl || data.url || DEFAULT_LIVEKIT_URL);
      setLivekitToken(data.token);
    } catch (err: any) {
      console.error('[LIVE PIPELINE] Viewer Token Error:', err);
      toast.error(err?.message || 'Could not connect to stream.');
      setCurrentStream(null);
      return;
    }

    const joinComment: LiveComment = {
      id: `join-${Date.now()}-${user.id.slice(0, 4)}`,
      username: user.username,
      content: 'joined the LIVE',
      is_system: true
    };
    setComments([joinComment]);
    setStage('live');

    try {
      await supabase.from('live_comments').insert([
        {
          stream_id: stream.id,
          user_id: user.id,
          username: user.username,
          avatar_url: user.avatar_url,
          content: 'joined the LIVE',
          is_system: true
        }
      ]);
    } catch (err) {
      console.error('Failed to log join comment:', err);
    }
  };

  // Upgrade viewer token to co-host publisher ONLY if host accepts their mic request
  useEffect(() => {
    if (stage !== 'live' || role !== 'viewer' || micRequestStatus !== 'accepted' || !currentStream) {
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const hostId = currentStream.host_id || (currentStream as any).user_id || '';
        const actualRoomName =
          currentStream.livekit_room_name || currentStream.room_id || `live_${hostId}`;
        const viewerIdentity = `viewer__${user.id}__${user.username || 'user'}`;
        const res = await authFetch(
          `/api/livekit/token?room=${encodeURIComponent(actualRoomName)}&username=${encodeURIComponent(
            user.username || 'Viewer'
          )}&userId=${encodeURIComponent(viewerIdentity)}&role=cohost&canPublish=true&targetUserId=${encodeURIComponent(
            hostId
          )}`
        );
        const data = await res.json();
        if (!cancelled && res.ok && data?.token) {
          setLivekitToken(data.token);
        }
      } catch {}
    })();
    return () => {
      cancelled = true;
    };
  }, [stage, role, micRequestStatus, currentStream, user.id, user.username]);

  const handleJoinStreamAsViewer = async (stream: LiveStreamRecord & { is_locked?: boolean }) => {
    if (joiningStreamId) return;
    setJoiningStreamId(stream.id);

    try {
      // 1. Re-verify stream is still live so we NEVER fail silently on ended streams
      const { data: liveCheck } = await supabase
        .from('live_streams')
        .select('id, is_live, status, host_id, room_id, livekit_room_name, host_age_tier')
        .eq('id', stream.id)
        .maybeSingle();

      if (!liveCheck || liveCheck.is_live === false || liveCheck.status === 'ended') {
        setActiveStreams((prev) => prev.filter((s) => s.id !== stream.id));
        setStreamToUnlock(null);
        toast.error('This live stream has already ended.');
        return;
      }

      const freshStream: LiveStreamRecord & { is_locked?: boolean } = {
        ...stream,
        host_id: liveCheck.host_id || stream.host_id,
        room_id: liveCheck.room_id || stream.room_id,
        livekit_room_name: liveCheck.livekit_room_name || stream.livekit_room_name,
      };

      const hostId = freshStream.host_id || (freshStream as any).user_id;
      if (hostId === user.id || hasFreeUnlimitedLive) {
        // Host, Pro, and Premium viewers watch Live completely FREE (0 coins)
        await executeJoinStream(freshStream);
        return;
      }

      // Check if already unlocked in live_stream_unlocks (or server confirms Pro/Premium)
      try {
        const res = await authFetch(
          `/api/pillar1/unlock-stream?streamId=${encodeURIComponent(freshStream.id)}`
        );
        const checkData = await res.json();
        if (checkData?.ended) {
          setActiveStreams((prev) => prev.filter((s) => s.id !== freshStream.id));
          toast.error('This live stream has already ended.');
          return;
        }
        if (checkData?.blocked) {
          toast.error('This live stream is not available in your Safe Space tier.');
          return;
        }
        if (checkData?.unlocked) {
          await executeJoinStream(freshStream);
          return;
        }
      } catch (_) {}

      // Show sleek dual-CTA Watch Live paywall modal right over the Lobby
      setStreamToUnlock(freshStream);
    } finally {
      setJoiningStreamId(null);
    }
  };

  const handleUnlockAndWatch = async () => {
    if (!streamToUnlock) return;
    if (walletCoins < 10) {
      toast.error('You need 10 Coins to watch this Live Stream.');
      openCoinStore({
        initialTab: 'BUY_COINS',
        promptMessage: '🪙 You need 10 Coins to watch this Live Stream — or Go Pro for unlimited free Live.',
      });
      return;
    }

    setIsUnlockingStream(true);
    try {
      const res = await authFetch('/api/pillar1/unlock-stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          streamId: streamToUnlock.id,
        }),
      });
      const data = await res.json();
      if (res.status === 410 || data?.code === 'STREAM_ENDED') {
        setActiveStreams((prev) => prev.filter((s) => s.id !== streamToUnlock.id));
        setStreamToUnlock(null);
        toast.error('This live stream has already ended.');
        return;
      }
      if (res.status === 402 || data?.code === 'INSUFFICIENT_COINS') {
        openCoinStore({
          initialTab: 'BUY_COINS',
          promptMessage: '🪙 You need 10 Coins to watch this Live Stream — or Go Pro for unlimited free Live.',
        });
        return;
      }
      if (res.ok && data.success) {
        if (typeof data.newBalance === 'number') {
          setWalletBalance(data.newBalance);
        }
        refreshWallet?.().catch(() => {});
        toast.success(
          data.isProOrPremium || data.isPremium || data.alreadyUnlocked || data.isHost
            ? 'Opening Live Stream...'
            : 'Live Stream Unlocked! (10 Coins)',
          { icon: '🔴' }
        );
        const target = streamToUnlock;
        setStreamToUnlock(null);
        await executeJoinStream(target);
      } else {
        toast.error(data.error || 'Failed to unlock stream');
      }
    } catch {
      toast.error('Network error unlocking stream');
    } finally {
      setIsUnlockingStream(false);
    }
  };

  // --------------------------------------------------------------------------
  // INTERACTIVE ACTIONS (CHAT, SYNCED LIKES, FREE GIFTS, MIC REQUESTS)
  // --------------------------------------------------------------------------
  const handleSendComment = async (e: React.FormEvent) => {
    if (isMutedByHost) {
      toast.error('You are muted by the host and cannot send comments.');
      return;
    }
    e.preventDefault();
    if (!commentInput.trim() || !currentStream) return;
    const text = commentInput.trim();
    setCommentInput('');
    const tempMsg: LiveComment = {
      id: `comment-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      sender_id: user.id,
      username: user.username,
      avatar_url: user.avatar_url,
      content: text,
      badge_level: 14
    };
    setComments((prev) => [...prev.slice(-60), tempMsg]);

    await dispatchArenaPacket({
      type: 'LIVE_COMMENT',
      comment: tempMsg
    });

    try {
      await supabase.from('live_comments').insert([
        {
          stream_id: currentStream.id,
          user_id: user.id,
          username: user.username,
          avatar_url: user.avatar_url,
          content: text
        }
      ]);
    } catch {}
  };

  // Synced Like Action: Shows on Viewer AND Host screen in real time
  const spawnFloatingHeart = useCallback((e?: React.MouseEvent | React.TouchEvent) => {
    livekitBridgeRef.current?.unlockAudio();

    const newTotal = likeCountRef.current + 1;
    likeCountRef.current = newTotal;
    setLikeCount(newTotal);
    spawnVisualHeartOnly();

    // Broadcast via both LiveKit and Supabase
    dispatchArenaPacket({
      type: 'LIVE_LIKE',
      delta: 1,
      totalLikes: newTotal,
      streamId: currentStreamDbIdRef.current || currentStream?.id,
      senderId: user?.id,
      username: user?.username
    });

    // Also save to database silently
    if (currentStreamDbIdRef.current || currentStream?.id) {
      try {
        supabase.from('live_streams').update({ likes_count: newTotal }).eq('id', currentStreamDbIdRef.current || currentStream?.id);
      } catch (err) {}
    }

    // Add burst heart at coordinates if event is provided
    if (e) {
      let clientX = 0, clientY = 0;
      if ('touches' in e && e.touches.length > 0) {
        clientX = e.touches[0].clientX;
        clientY = e.touches[0].clientY;
      } else if ('clientX' in e) {
        clientX = (e as React.MouseEvent).clientX;
        clientY = (e as React.MouseEvent).clientY;
      }

      if (clientX !== 0 && clientY !== 0) {
        const id = Math.random().toString(36).substr(2, 9);
        const colors = ['#FF1493', '#FF69B4', '#FFB6C1', '#FFC0CB', '#DC143C'];
        const color = colors[Math.floor(Math.random() * colors.length)];
        setBurstHearts(prev => [...prev.slice(-15), { id, x: clientX, y: clientY, color }]);

        setTimeout(() => {
          setBurstHearts(prev => prev.filter(h => h.id !== id));
        }, 1000);
      }
    }
  }, [spawnVisualHeartOnly, dispatchArenaPacket, user?.id, user?.username, currentStream?.id]);

  const spawnFloatingFire = useCallback(() => {
    livekitBridgeRef.current?.unlockAudio();
    const newTotal = likeCountRef.current + 1;
    likeCountRef.current = newTotal;
    setLikeCount(newTotal);
    spawnVisualHeartOnly('fire');

    dispatchArenaPacket({
      type: 'LIVE_LIKE',
      reactionKind: 'fire',
      delta: 1,
      totalLikes: newTotal,
      streamId: currentStreamDbIdRef.current || currentStream?.id,
      senderId: user?.id,
      username: user?.username,
    });
  }, [spawnVisualHeartOnly, dispatchArenaPacket, user?.id, user?.username, currentStream?.id]);

  // Production Gift Dispatch: Atomic server coin debit via process_live_gift RPC + sub-100ms live broadcast
  const handleDispatchGift = async (gift: GiftTierItem, amount = 1, displayComboCount = amount) => {
    if (!currentStream) return;
    livekitBridgeRef.current?.unlockAudio();

    const safeAmount = Math.max(1, Math.floor(amount));
    const totalCost = gift.coins * safeAmount;
    const nowTs = Date.now();

    if (walletCoins < totalCost) {
      toast.error(`You need ${totalCost.toLocaleString()} coins to send ${gift.name}.`);
      openCoinStore({
        initialTab: 'BUY_COINS',
        promptMessage: `🎁 Top up coins to send ${gift.icon} ${gift.name} (${totalCost.toLocaleString()} coins).`,
      });
      return;
    }

    const targetStreamId = currentStreamDbId || currentStream.id;
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      String(targetStreamId || '')
    );

    let giftEventId = `gift-${nowTs}-${Math.random().toString(36).slice(2, 7)}`;

    try {
      if (isUuid) {
        const { data: rpcRes, error: rpcErr } = await supabase.rpc('process_live_gift', {
          p_stream_id: targetStreamId,
          p_gift_id: gift.id,
          p_gift_name: gift.name,
          p_gift_icon: gift.icon,
          p_coin_value: gift.coins,
          p_combo_count: safeAmount,
        });

        if (rpcErr || !rpcRes || (rpcRes as any).success === false) {
          const msg = rpcErr?.message || (rpcRes as any)?.error || 'Insufficient coins';
          if (/insufficient/i.test(msg)) {
            openCoinStore({
              initialTab: 'BUY_COINS',
              promptMessage: `🎁 You need ${totalCost.toLocaleString()} coins to send ${gift.name}.`,
            });
          } else {
            toast.error(msg);
          }
          return;
        }

        if ((rpcRes as any).id) {
          giftEventId = String((rpcRes as any).id);
        }
        if (typeof (rpcRes as any).new_balance === 'number') {
          setWalletBalance((rpcRes as any).new_balance);
        }
        refreshWallet?.().catch(() => {});
      } else {
        // Fallback atomic spend via server endpoint if stream UUID is not yet resolved
        const spendRes = await authFetch('/api/pillar1/spend-coins', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            amount: totalCost,
            actionCode: 'LIVE_GIFT',
            actionName: `Send Live Gift: ${gift.name}`,
          }),
        });
        const spendData = await spendRes.json().catch(() => ({}));
        if (!spendRes.ok || !spendData?.success) {
          if (spendRes.status === 402) {
            openCoinStore({
              initialTab: 'BUY_COINS',
              promptMessage: `🎁 You need ${totalCost.toLocaleString()} coins to send ${gift.name}.`,
            });
          } else {
            toast.error(spendData?.error || 'Could not send gift right now.');
          }
          return;
        }
        if (typeof spendData.newBalance === 'number') {
          setWalletBalance(spendData.newBalance);
        }
        refreshWallet?.().catch(() => {});
      }
    } catch {
      toast.error('Network error while sending gift.');
      return;
    }

    setCoinPopTrigger(true);
    setTimeout(() => setCoinPopTrigger(false), 550);

    processedGiftIdsRef.current.add(giftEventId);

    const giftEvent: LiveGiftEvent = {
      id: giftEventId,
      stream_id: currentStream.id,
      sender_id: user.id,
      sender_username: user.username,
      sender_avatar: user.avatar_url,
      gift_id: gift.id,
      gift_name: gift.name,
      gift_icon: gift.icon,
      coin_value: gift.coins,
      combo_count: displayComboCount,
      coin_delta: totalCost,
      giftId: gift.id,
      giftName: gift.name,
      giftIcon: gift.icon,
      coinValue: totalCost,
      senderId: user.id,
      senderName: user.username,
      senderAvatar: user.avatar_url,
      timestamp: nowTs,
    };

    // 1. Trigger local animation, sound, leaderboard & goal update immediately via imperative ref
    giftOverlayRef.current?.triggerGift(giftEvent);
    recordGifterContribution(user.id, user.username, user.avatar_url, totalCost);
    setCurrentStream((prev) =>
      prev
        ? {
            ...prev,
            gift_goal_current: (prev.gift_goal_current || 0) + totalCost,
            total_coins_earned: (prev.total_coins_earned || 0) + totalCost,
          }
        : null
    );
    const comboSuffix = displayComboCount > 1 ? ` x${displayComboCount}` : '';
    setComments((prev) => [
      ...prev.slice(-60),
      {
        id: `gift-sys-${giftEvent.id}`,
        username: user.username,
        avatar_url: user.avatar_url,
        content: `@${user.username} sent a ${gift.name}! ${gift.icon}${comboSuffix}`,
        is_system: true,
        is_gift_announcement: true,
      },
    ]);

    // 2. Broadcast over LiveKit DataChannel + Supabase Broadcast so Host & all Viewers see it in <100ms
    await dispatchArenaPacket({
      type: 'LIVE_GIFT',
      event: 'gift_sent',
      id: giftEventId,
      giftEventId,
      streamId: currentStream.id,
      gift: giftEvent,
      giftId: gift.id,
      giftName: gift.name,
      giftIcon: gift.icon,
      coinValue: totalCost,
      comboCount: displayComboCount,
      senderId: user.id,
      senderName: user.username,
      senderAvatar: user.avatar_url,
      timestamp: nowTs,
    });

    // 3. Weekly Leaderboard score + host push alert
    authFetch('/api/pillar1/leaderboards/gift-score', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ coins: totalCost }),
    }).catch(() => {});

    if (currentStream.host_id && currentStream.host_id !== user.id) {
      authFetch('/api/push/event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'live_gift',
          recipientId: currentStream.host_id,
          streamId: currentStream.id,
          giftName: gift.name,
          giftCost: totalCost,
        }),
      }).catch(() => {});
    }
  };

  const handleDrawerGiftSend = (gift: GiftTierItem) => {
    if (drawerComboGiftIdRef.current === gift.id) {
      drawerComboCountRef.current += 1;
    } else {
      drawerComboGiftIdRef.current = gift.id;
      drawerComboCountRef.current = 1;
    }
    const nextCombo = drawerComboCountRef.current;
    setDrawerComboBadge(nextCombo);

    if (drawerComboTimerRef.current) {
      clearTimeout(drawerComboTimerRef.current);
    }

    handleDispatchGift(gift, 1, nextCombo);

    drawerComboTimerRef.current = setTimeout(() => {
      drawerComboCountRef.current = 0;
      setDrawerComboBadge(0);
    }, 2500);
  };

  const handleQuickRoseGift = () => {
    roseComboCountRef.current += 1;
    const currentCombo = roseComboCountRef.current;
    setActiveRoseComboBadge(currentCombo);

    if (roseComboTimerRef.current) {
      clearTimeout(roseComboTimerRef.current);
    }

    handleDispatchGift(LUXURY_GIFT_CATALOG[0], 1, currentCombo);

    roseComboTimerRef.current = setTimeout(() => {
      roseComboCountRef.current = 0;
      setActiveRoseComboBadge(null);
    }, 2500);
  };

  // --------------------------------------------------------------------------
  // VIEWER MIC REQUEST & HOST ACCEPT/DECLINE WORKFLOW
  // --------------------------------------------------------------------------
  const handleToggleMicRequest = async () => {
    livekitBridgeRef.current?.unlockAudio();
    if (isMutedByHost) {
      toast.error('You are muted by the host and cannot request the mic');
      return;
    }
    if (micRequestStatus === 'idle') {
      const reqPayload: MicSpeakerRequest = {
        userId: user.id,
        username: user.username,
        avatarUrl: user.avatar_url,
        requestedAt: Date.now()
      };
      setMicRequestStatus('pending');
      await dispatchArenaPacket({
        type: 'MIC_REQUEST',
        requester: reqPayload
      });
      toast.success('Mic request sent privately to Host');
    } else if (micRequestStatus === 'pending') {
      setMicRequestStatus('idle');
      await dispatchArenaPacket({
        type: 'MIC_CANCEL',
        userId: user.id
      });
      toast('Mic request cancelled');
    } else if (micRequestStatus === 'accepted') {
      setMicRequestStatus('idle');
      setIsMicMuted(true);
      setActiveSpeakers((prev) => prev.filter((s) => s.userId !== user.id));
      await dispatchArenaPacket({
        type: 'MIC_REMOVED',
        targetUserId: user.id
      });
      toast('You left the mic');
    }
  };

  const handleHostAcceptMicRequest = async (req: MicSpeakerRequest) => {
    setPendingMicRequests((prev) => prev.filter((r) => r.userId !== req.userId));
    setActiveSpeakers((prev) => {
      if (prev.some((s) => s.userId === req.userId)) return prev;
      return [...prev, req];
    });
    await dispatchArenaPacket({
      type: 'MIC_ACCEPTED',
      speaker: req
    });
    toast.success(`Accepted @${req.username} to speak live!`);
  };

  const handleHostDeclineMicRequest = async (req: MicSpeakerRequest) => {
    setPendingMicRequests((prev) => prev.filter((r) => r.userId !== req.userId));
    await dispatchArenaPacket({
      type: 'MIC_DECLINED',
      targetUserId: req.userId
    });
  };

  const handleHostRemoveSpeaker = async (targetUserId: string) => {
    setActiveSpeakers((prev) => prev.filter((s) => s.userId !== targetUserId));
    await dispatchArenaPacket({
      type: 'MIC_REMOVED',
      targetUserId
    });
  };

  // --------------------------------------------------------------------------
  // END OR LEAVE STREAM
  // --------------------------------------------------------------------------

  const handleClearChat = async () => {
    setComments([]);
    dispatchArenaPacket({ type: 'clear_chat' });
    toast.success('Chat cleared for everyone');
  };

  const handleEndOrLeaveStream = async () => {
    if (role === 'host') {
      const streamId = currentStreamDbId || currentStream?.id;
      const hostId = currentStream?.host_id || user.id;

      // 1. Snapshot exact elapsed seconds BEFORE clearing any timer or tearing down room state
      const startRefMs =
        streamStartTimeRef.current ||
        streamStartMsRef.current ||
        streamStartMs ||
        Date.now() - 1000;
      const elapsedSeconds = Math.max(1, Math.floor((Date.now() - startRefMs) / 1000));
      const finalDurationStr = formatStreamDuration(elapsedSeconds);
      const endedAtIso = new Date().toISOString();

      setFinalDurationSeconds(elapsedSeconds);
      finalDurationRef.current = finalDurationStr;

      if (livekitBridgeRef.current) {
        try {
          dispatchArenaPacket({
            type: 'HOST_ENDED_LIVE',
            duration: finalDurationStr,
            durationSeconds: elapsedSeconds,
            peakViewers
          }).catch(() => {});
          livekitBridgeRef.current.broadcastEnd(finalDurationStr, peakViewers).catch(() => {});
        } catch {}
      }
      stopCameraTracks();
      setLivekitToken('');
      setEndedAtFormatted(
        new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit'
        })
      );
      setStage('ended');

      // 2. Persist ended_at and duration_seconds to Supabase on stream termination
      const endUpdatePayload = {
        status: 'ended',
        is_live: false,
        ended_at: endedAtIso,
        duration_seconds: elapsedSeconds,
        peak_viewers: Math.max(1, peakViewers)
      };

      const roomKey = currentStream?.room_id || currentStream?.livekit_room_name || `live_${hostId}`;
      hasPaidForCurrentLiveRef.current = false;
      liveHostSessionIdRef.current = null;

      Promise.allSettled([
        streamId && !String(streamId).startsWith('live_')
          ? supabase.from('live_streams').update(endUpdatePayload).eq('id', streamId)
          : Promise.resolve(),
        supabase.from('live_streams').update(endUpdatePayload).eq('host_id', hostId),
        authFetch('/api/livekit/go-live', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'END' }),
        }),
        fetch('/api/livekit/active-stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'STOP',
            room_name: roomKey,
            roomName: roomKey,
            host_user_id: hostId,
            hostUserId: hostId
          })
        })
      ]);
    } else {
      viewerLeavingIntentionallyRef.current = true;
      if (micRequestStatus !== 'idle') {
        dispatchArenaPacket({
          type: 'MIC_REMOVED',
          targetUserId: user.id
        }).catch(() => {});
      }
      setMicRequestStatus('idle');
      setLivekitToken('');
      setCurrentStream(null);
      setCurrentStreamDbId(null);
      setStage('lobby');
    }
  };

  const handleHostEnded = useCallback(
    (durationStr?: string, peak?: number, remoteDurationSeconds?: number) => {
      if (roleRef.current === 'viewer' && !viewerLeavingIntentionallyRef.current) {
        const startRefMs =
          streamStartTimeRef.current ||
          streamStartMsRef.current ||
          Date.now() - 1000;
        const computedSeconds =
          remoteDurationSeconds && remoteDurationSeconds > 0
            ? remoteDurationSeconds
            : Math.max(1, Math.floor((Date.now() - startRefMs) / 1000));
        const resolvedDurationStr =
          durationStr && durationStr !== '00:00' && durationStr !== '0:00'
            ? durationStr
            : formatStreamDuration(computedSeconds);

        setFinalDurationSeconds(computedSeconds);
        finalDurationRef.current = resolvedDurationStr;
        if (peak !== undefined) setPeakViewers(peak);

        setEndedAtFormatted(
          new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        );
        setMicRequestStatus('idle');
        setLivekitToken('');
        setStage('ended');
      }
    },
    []
  );

  // Canonical Supabase Realtime Broadcast Channel for Likes, Gifts, Comments & Mic Requests
  useEffect(() => {
    if (stage !== 'live' || !currentStream) return;

    const streamId = currentStream.id;
    const hostRoomKey = `live_${currentStream.host_id}`;

    const attachArenaChannelHandlers = (ch: any) =>
      ch
        .on('broadcast', { event: 'gift_sent' }, (msg: any) => {
          const giftPayload = msg?.payload || msg;
          if (giftPayload) {
            handleIncomingArenaPacket({
              type: 'LIVE_GIFT',
              event: 'gift_sent',
              ...giftPayload,
              gift: giftPayload.gift || giftPayload,
              senderId: giftPayload.senderId || giftPayload.sender_id
            });
          }
        })
        .on('broadcast', { event: 'arena-packet' }, (msg: any) => {
          if (msg?.payload) {
            handleIncomingArenaPacket(msg.payload);
          }
        })
        .on('broadcast', { event: 'live-gift' }, (msg: any) => {
          if (msg?.payload) {
            handleIncomingArenaPacket({
              type: 'LIVE_GIFT',
              gift: msg.payload,
              senderId: msg.payload.senderId || msg.payload.sender_id
            });
          }
        });

    let eventChannel: any = null;
    try {
      eventChannel = attachArenaChannelHandlers(
        supabase.channel(`live_arena_${streamId}`, {
          config: {
            broadcast: { self: true, ack: true }
          }
        })
      ).subscribe();
      realtimeEventChannelRef.current = eventChannel;
    } catch (err) {
      console.warn('Realtime fallback to polling:', err);
    }

    let dbChannel: any = null;
    try {
      const dbChannelName =
        'live_arena_db_' + streamId + '_' + Math.random().toString(36).substring(2, 9);
      dbChannel = supabase
        .channel(dbChannelName)
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'live_gifts',
            filter: `stream_id=eq.${streamId}`
          },
          (change: any) => {
            const row = change?.new;
            if (row) {
              handleIncomingArenaPacket({
                type: 'LIVE_GIFT',
                id: row.id,
                gift: row,
                senderId: row.sender_id
              });
            }
          }
        )
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'live_streams',
            filter: `id=eq.${streamId}`
          },
          (change: any) => {
            const row = change?.new;
            if (row) {
              setCurrentStream((prev) =>
                prev
                  ? {
                      ...prev,
                      gift_goal_current: Math.max(
                        prev.gift_goal_current || 0,
                        Number(row.gift_goal_current || 0)
                      ),
                      total_coins_earned: Math.max(
                        prev.total_coins_earned || 0,
                        Number(row.total_coins_earned || row.total_coins || 0)
                      )
                    }
                  : null
              );
            }
          }
        )
        .subscribe();
    } catch (err) {
      console.warn('Realtime fallback to polling:', err);
    }

    let bridgeChannel: any = null;
    if (hostRoomKey && hostRoomKey !== String(streamId)) {
      try {
        bridgeChannel = attachArenaChannelHandlers(
          supabase.channel(`live_arena_${hostRoomKey}`, {
            config: {
              broadcast: { self: true, ack: true }
            }
          })
        ).subscribe();
        realtimeHostBridgeChannelRef.current = bridgeChannel;
      } catch (err) {
        console.warn('Realtime fallback to polling:', err);
      }
    }

    return () => {
      realtimeEventChannelRef.current = null;
      realtimeHostBridgeChannelRef.current = null;
      if (eventChannel) supabase.removeChannel(eventChannel);
      if (dbChannel) supabase.removeChannel(dbChannel);
      if (bridgeChannel) {
        supabase.removeChannel(bridgeChannel);
      }
    };
  }, [stage, currentStream?.id, currentStream?.host_id, handleIncomingArenaPacket]);

  // Viewer stream-end listener
  useEffect(() => {
    if (stage !== 'live' || role !== 'viewer' || !currentStream) return;

    const streamId = currentStream.id;

    let channel: any = null;
    try {
      const statusChannelName =
        'stream_status_' + streamId + '_' + Math.random().toString(36).substring(2, 9);
      channel = supabase
        .channel(statusChannelName)
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'live_streams',
            filter: `id=eq.${streamId}`
          },
          (payload) => {
            if (payload.new.status === 'ended' || payload.new.is_live === false) {
              handleHostEnded();
            }
          }
        )
        .on(
          'postgres_changes',
          {
            event: 'DELETE',
            schema: 'public',
            table: 'live_streams',
            filter: `id=eq.${streamId}`
          },
          () => {
            handleHostEnded();
          }
        )
        .subscribe();
    } catch (err) {
      console.warn('Realtime fallback to polling:', err);
    }

    const pollInterval = setInterval(async () => {
      if (!streamId || String(streamId).startsWith('live_')) return;
      try {
        const { data, error } = await supabase
          .from('live_streams')
          .select('*')
          .eq('id', streamId)
          .maybeSingle();

        if (!error && (!data || data.status === 'ended' || data.is_live === false)) {
          handleHostEnded();
        }
      } catch {}
    }, 5000);

    return () => {
      if (channel) supabase.removeChannel(channel);
      clearInterval(pollInterval);
    };
  }, [stage, role, currentStream?.id, handleHostEnded]);

  // Stable callback ref so <LiveMediaCanvas /> NEVER re-renders when chat/hearts/gifts/viewers update
  const liveMediaCallbacksRef = useRef<LiveMediaCallbacks>({
    onViewerCountChange: handleViewerCountChange,
    onParticipantsChange: setActiveParticipants,
    onHostEnded: handleHostEnded,
    onPacketReceived: handleIncomingArenaPacket,
    onNetworkQualityChange: setNetworkQuality,
    onReconnectingChange: setIsReconnecting,
    onAudioBlockedChange: setAudioBlocked,
  });
  liveMediaCallbacksRef.current = {
    onViewerCountChange: handleViewerCountChange,
    onParticipantsChange: setActiveParticipants,
    onHostEnded: handleHostEnded,
    onPacketReceived: handleIncomingArenaPacket,
    onNetworkQualityChange: setNetworkQuality,
    onReconnectingChange: setIsReconnecting,
    onAudioBlockedChange: setAudioBlocked,
  };

  useEffect(() => {
    currentStreamDbIdRef.current = currentStreamDbId;
  }, [currentStreamDbId]);

  useEffect(() => {
    roleRef.current = role;
  }, [role]);

  useEffect(() => {
    setIsMounted(true);
    const handleBeforeUnload = () => {
      const streamId = currentStreamDbIdRef.current || currentStream?.id;
      const currentRole = roleRef.current;
      if (currentRole === 'host') {
        if (streamId) {
          supabase.from('live_streams').delete().eq('id', streamId);
        }
        supabase.from('live_streams').delete().eq('host_id', currentStream?.host_id || user.id);
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [user.id, currentStream]);

  useEffect(() => {
    async function initUser() {
      const { data: authData } = await supabase.auth.getUser();
      if (authData?.user) {
        const { data: profile } = await supabase
          .from('profiles')
          .select('id, username, avatar_url, profile_photos, coin_balance, coins, age_tier, date_of_birth')
          .eq('id', authData.user.id)
          .maybeSingle();

        if (profile) {
          const derivedTier =
            tierForAge(calcAge(profile.date_of_birth)) ||
            (profile.age_tier === 'teen' ? 'teen' : 'adult');
          setMyAgeTier(derivedTier);

          if (!currentUser) {
            const firstPhoto =
              Array.isArray(profile.profile_photos) && profile.profile_photos.length > 0
                ? String(profile.profile_photos[0])
                : null;
            setUser({
              id: profile.id,
              username: profile.username || 'MegaUser',
              avatar_url:
                profile.avatar_url ||
                firstPhoto ||
                'https://api.dicebear.com/7.x/avataaars/svg?seed=HorPal',
              coin_balance:
                typeof profile.coin_balance === 'number'
                  ? profile.coin_balance
                  : typeof profile.coins === 'number'
                  ? profile.coins
                  : 0
            });
          }
        } else if (!currentUser) {
          setUser((prev) => ({
            ...prev,
            id: authData.user.id
          }));
        }
      }
    }
    initUser();
  }, [currentUser]);

  // Fetch active streams & enrich missing avatars from 'profiles' with strict Safe Space isolation
  useEffect(() => {
    const fetchStreams = async () => {
      try {
        const { data, error } = await supabase
          .from('live_streams')
          .select('*')
          .order('started_at', { ascending: false });
        if (error || !data) return;

        const validStreams = data.filter(
          (s: any) => s.status !== 'ended' && s.is_live !== false
        );

        const hostIds = Array.from(
          new Set(validStreams.map((s: any) => s.host_id).filter(Boolean))
        );
        const hostProfileMap: Record<
          string,
          { avatar?: string; age_tier?: string | null; is_bot?: boolean; persona_kind?: string | null }
        > = {};

        if (hostIds.length > 0) {
          const { data: profs } = await supabase
            .from('profiles')
            .select('id, avatar_url, profile_photos, age_tier, is_bot, persona_kind')
            .in('id', hostIds);
          if (profs) {
            profs.forEach((p: any) => {
              const firstPhoto =
                Array.isArray(p.profile_photos) && p.profile_photos.length > 0
                  ? String(p.profile_photos[0])
                  : undefined;
              hostProfileMap[p.id] = {
                avatar: p.avatar_url || firstPhoto,
                age_tier: p.age_tier || null,
                is_bot: Boolean(p.is_bot),
                persona_kind: p.persona_kind || null,
              };
            });
          }
        }

        const safeFiltered = validStreams.filter((s: any) => {
          if (s.host_id === user.id) return true;
          const hp = hostProfileMap[s.host_id];
          const hostTier = hp?.age_tier || s.host_age_tier || 'adult';
          if (myAgeTier === 'teen') {
            return hostTier === 'teen' && !hp?.is_bot && !hp?.persona_kind;
          }
          return hostTier !== 'teen';
        });

        const enriched: LiveStreamRecord[] = safeFiltered.map((s: any) => ({
          ...s,
          host_username: s.host_username || 'Creator',
          host_avatar:
            s.host_avatar ||
            hostProfileMap[s.host_id]?.avatar ||
            `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(
              s.host_username || s.host_id || 'Host'
            )}`,
          title: s.title || `${s.host_username || 'Creator'}'s VIP Live`,
          category: s.category || 'Just Chatting'
        }));

        setActiveStreams(enriched);
      } catch (err) {
        console.warn('Error fetching live streams:', err);
      }
    };

    fetchStreams();

    const interval = setInterval(() => {
      if (stage === 'lobby') {
        fetchStreams();
      }
    }, 2500);

    let channel: any = null;
    try {
      const lobbyChannelName =
        'live_streams_lobby_sync_' + Math.random().toString(36).substring(2, 9);
      channel = supabase
        .channel(lobbyChannelName)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'live_streams' },
          () => {
            fetchStreams();
          }
        )
        .subscribe();
    } catch (err) {
      console.warn('Realtime fallback to polling:', err);
    }

    return () => {
      clearInterval(interval);
      if (channel) supabase.removeChannel(channel);
    };
  }, [stage, myAgeTier, user.id]);

  // Keep Host Camera Active in HD across 'setup' -> 'countdown' -> 'live'
  useEffect(() => {
    const needsHostCamera =
      stage === 'setup' ||
      stage === 'countdown' ||
      (stage === 'live' && role === 'host');

    if (needsHostCamera) {
      const current = localStreamRef.current;
      const currentVideo = current?.getVideoTracks()?.[0];
      const currentFacing = currentVideo?.getSettings?.()?.facingMode;
      if (
        current &&
        current.active &&
        currentVideo &&
        currentVideo.readyState === 'live' &&
        (!currentFacing || currentFacing === facingMode)
      ) {
        if (stage === 'live' && liveHostVideoRef.current && liveHostVideoRef.current.srcObject !== current) {
          liveHostVideoRef.current.srcObject = current;
          liveHostVideoRef.current.play().catch(() => {});
        } else if (previewVideoRef.current && previewVideoRef.current.srcObject !== current) {
          previewVideoRef.current.srcObject = current;
          previewVideoRef.current.play().catch(() => {});
        }
        return;
      }
      // Only re-acquire if missing/inactive or user flipped camera (never tear down live stream mid-countdown)
      if (!isAcquiringCamera && !cameraError) {
        void acquireHostCamera(facingMode, hd1080p);
      }
    } else {
      stopCameraTracks();
      setCameraError(null);
    }
  }, [stage, role, facingMode, hd1080p, acquireHostCamera, stopCameraTracks, isAcquiringCamera, cameraError]);

  const handleCountdownComplete = useCallback(() => {
    finalDurationRef.current = '00:00';
    setFinalDurationSeconds(0);
    const startMs = Date.now();
    streamStartTimeRef.current = startMs;
    setStreamStartMs(startMs);
    streamStartMsRef.current = startMs;
    setStage('live');
  }, []);

  useEffect(() => {
    if (stage === 'live' && role === 'host' && !isInitializingRef.current && !livekitToken) {
      initializeHostBroadcast();
    }
  }, [stage, role, livekitToken, initializeHostBroadcast]);

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'auto' });
  }, [comments]);


  const goalProgress = currentStream
    ? Math.min(
        100,
        Math.round(
          ((currentStream.gift_goal_current || 0) /
            (currentStream.gift_goal_target || 500)) *
            100
        )
      )
    : 0;

  if (!isMounted) return null;

  // ==========================================================================
  // STAGE 1: THE LUXURY LIVE ARENA LOBBY
  // ==========================================================================
  // SHARED STREAM UNLOCK MODAL (RENDERED IN BOTH LOBBY AND LIVE STAGES)
  // ==========================================================================
  const renderStreamUnlockModal = () => (
    <AnimatePresence>
      {streamToUnlock && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={() => !isUnlockingStream && setStreamToUnlock(null)}
          className="fixed inset-0 z-[100020] flex items-center justify-center p-4 bg-black/90 backdrop-blur-md"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-sm rounded-3xl bg-gradient-to-b from-zinc-900 via-zinc-950 to-black border border-red-500/30 p-6 text-center shadow-2xl overflow-hidden"
          >
            {/* Blurred background preview of the stream avatar */}
            <div
              className="absolute inset-0 bg-cover bg-center opacity-20 blur-xl pointer-events-none"
              style={{ backgroundImage: `url(${streamToUnlock.host_avatar})` }}
            />

            <button
              type="button"
              onClick={() => setStreamToUnlock(null)}
              className="absolute top-4 right-4 z-20 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white/60 hover:text-white cursor-pointer"
              aria-label="Close"
            >
              <X size={18} />
            </button>

            <div className="relative z-10 flex flex-col items-center">
              <div className="w-16 h-16 rounded-full overflow-hidden border-2 border-red-500 shadow-[0_0_20px_rgba(239,68,68,0.5)] mb-3">
                <img
                  src={streamToUnlock.host_avatar}
                  alt={streamToUnlock.host_username}
                  className="w-full h-full object-cover"
                />
              </div>

              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-red-500/20 text-red-300 border border-red-500/30 text-[11px] font-black uppercase tracking-wider mb-2">
                <span className="w-2 h-2 rounded-full bg-red-500 animate-ping" />
                🔴 LIVE NOW — 10 Coins
              </div>

              <h3 className="text-lg font-bold text-white mb-1">
                {streamToUnlock.host_username || 'Host'} is Broadcasting Live
              </h3>
              <p className="text-xs text-zinc-400 mb-6 max-w-xs">
                Unlock full 4K interactive viewing, chat reactions, and 3D gifting for the entire duration of this broadcast.
              </p>

              <div className="w-full p-3 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-between mb-6">
                <span className="text-xs text-zinc-400">Stream Unlock Fee:</span>
                <div className="flex items-center gap-1 text-amber-400 font-black text-sm">
                  <Coins size={16} />
                  10 Coins
                </div>
              </div>

              <div className="flex flex-col gap-2.5 w-full">
                <button
                  type="button"
                  onClick={handleUnlockAndWatch}
                  disabled={isUnlockingStream}
                  className="w-full py-3.5 rounded-xl bg-gradient-to-r from-red-600 via-rose-600 to-amber-600 text-white font-black text-xs uppercase tracking-wider shadow-[0_0_25px_rgba(239,68,68,0.5)] hover:scale-[1.02] active:scale-[0.98] transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  <Coins size={16} />
                  {isUnlockingStream ? 'UNLOCKING...' : 'Watch for 10 Coins'}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setStreamToUnlock(null);
                    openCoinStore({
                      initialTab: 'UPGRADES',
                      promptMessage: '👑 Upgrade to Pro or Premium for Unlimited Free Live, Statuses & AI Profile!',
                    });
                  }}
                  className="w-full py-3 rounded-xl bg-gradient-to-r from-amber-500/20 via-yellow-500/20 to-amber-500/20 border border-amber-400/50 text-amber-200 font-black text-xs uppercase tracking-wider hover:bg-amber-500/30 active:scale-[0.98] transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Crown size={15} className="text-amber-300" />
                  <span>Go Pro — Unlimited Free Live</span>
                </button>

                <button
                  type="button"
                  onClick={() => setStreamToUnlock(null)}
                  className="w-full py-2 text-xs text-zinc-400 hover:text-zinc-200 font-semibold transition cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  // ==========================================================================
  if (stage === 'lobby') {
    const filteredStreams = activeStreams.filter((s) => {
      const matchesCategory = selectedCategory === 'All' || s.category === selectedCategory;
      const matchesSearch =
        (s.title || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
        (s.host_username || '').toLowerCase().includes(searchQuery.toLowerCase());
      return matchesCategory && matchesSearch;
    });

    const handleLobbyClose = () => {
      if (onClose) onClose();
      else if (onBack) onBack();
      else window.location.href = '/';
    };

    return createPortal(
      <div className="fixed inset-0 w-screen h-[100dvh] z-[100000] bg-[#060608] text-white flex flex-col select-none overflow-hidden">
        <div className="sticky top-0 z-30 bg-[#060608]/90 backdrop-blur-xl px-4 pt-4 pb-3 border-b border-white/5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <button
                onClick={handleLobbyClose}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-white/5 border border-white/10 active:scale-90 transition cursor-pointer"
                aria-label="Back"
              >
                <X className="h-5 w-5 text-white/80" />
              </button>
              <div className="flex items-center gap-2">
                <span className="relative flex h-3 w-3">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-pink-500 opacity-75" />
                  <span className="relative inline-flex rounded-full h-3 w-3 bg-pink-600" />
                </span>
                <h1 className="text-lg font-extrabold tracking-wider bg-gradient-to-r from-white via-pink-200 to-pink-500 bg-clip-text text-transparent">
                  LIVE ARENA
                </h1>
              </div>
            </div>

            <button
              onClick={handleOpenGoLiveSetup}
              className="flex items-center gap-2 rounded-full bg-gradient-to-r from-pink-600 via-rose-500 to-amber-500 px-4 py-2 text-sm font-bold text-white shadow-[0_0_20px_rgba(236,72,153,0.5)] active:scale-95 transition"
            >
              <Video className="h-4 w-4" />
              <span>Go Live</span>
            </button>
          </div>

          <div className="relative mt-4">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-white/40" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search live streams or VIP hosts..."
              className="w-full rounded-2xl bg-white/[0.04] border border-white/10 pl-10 pr-4 py-2.5 text-sm text-white placeholder-white/40 focus:border-pink-500/50 focus:outline-none"
            />
          </div>

          <div className="mt-3 flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
            {CATEGORIES.map((cat) => {
              const Icon = cat.icon;
              const isActive = selectedCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`flex items-center gap-1.5 whitespace-nowrap rounded-full px-4 py-1.5 text-xs font-bold transition ${
                    isActive
                      ? 'bg-gradient-to-r from-pink-600 to-purple-600 text-white shadow-[0_0_12px_rgba(219,39,119,0.4)]'
                      : 'bg-white/5 text-white/60 border border-white/10 hover:bg-white/10'
                  }`}
                >
                  {Icon && <Icon className="h-3.5 w-3.5" />}
                  {cat.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="px-4 mt-4">
          <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#1a1025] via-[#120d1d] to-[#1f1124] border border-pink-500/20 p-4 flex items-center justify-between shadow-lg">
            <div className="flex items-center gap-3.5">
              <div className="relative h-12 w-12 rounded-full p-0.5 bg-gradient-to-tr from-pink-500 to-amber-400">
                <img
                  src={user.avatar_url}
                  alt={user.username}
                  className="h-full w-full rounded-full object-cover bg-black"
                />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
                  Ready to broadcast?
                  <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                </h3>
                <p className="text-xs text-white/60">
                  Stream in 1080p HD & earn instant coins on Live Arena
                </p>
              </div>
            </div>
            <button
              onClick={handleOpenGoLiveSetup}
              className="rounded-xl bg-pink-600 px-4 py-2 text-xs font-bold text-white shadow-[0_0_15px_rgba(219,39,119,0.5)] active:scale-95 transition"
            >
              Start Live
            </button>
          </div>
        </div>

        <div className="flex-1 px-4 py-5 overflow-y-auto">
          {filteredStreams.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <div className="flex h-20 w-20 items-center justify-center rounded-full bg-pink-500/10 border border-pink-500/20 mb-4">
                <Video className="h-9 w-9 text-pink-500" />
              </div>
              <h2 className="text-lg font-extrabold text-white">No Active Streams</h2>
              <p className="mt-1 max-w-xs text-xs text-white/50">
                Be the first creator to go live right now and command the entire HorPal stage.
              </p>
              <button
                onClick={handleOpenGoLiveSetup}
                className="mt-6 rounded-full bg-gradient-to-r from-pink-600 via-purple-600 to-amber-500 px-7 py-3 text-sm font-extrabold text-white shadow-[0_0_25px_rgba(236,72,153,0.5)] active:scale-95 transition"
              >
                Start Broadcasting Now
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              {filteredStreams.map((stream) => (
                <div
                  key={stream.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => handleJoinStreamAsViewer(stream)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleJoinStreamAsViewer(stream);
                    }
                  }}
                  className="group relative aspect-[9/13] cursor-pointer overflow-hidden rounded-2xl bg-[#121218] border border-white/10 shadow-xl active:scale-[0.98] transition touch-manipulation"
                >
                  <img
                    src={stream.host_avatar}
                    alt={stream?.host_username || 'Host'}
                    className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                  />
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-black/40" />

                  <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between">
                    <span className="flex items-center gap-1 rounded-md bg-pink-600 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-white shadow">
                      <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
                      LIVE
                    </span>
                    <div className="flex items-center gap-1">
                      <span className="flex items-center gap-1 rounded-md bg-black/60 backdrop-blur-md px-2 py-0.5 text-[10px] font-semibold text-white">
                        <Users className="h-3 w-3 text-pink-400" />
                        {stream.viewer_count || 1}
                      </span>
                      {stream.host_id === user.id && (
                        <button
                          type="button"
                          onClick={(e) => removeGhostStream(stream.id, stream.host_id, e)}
                          title="Remove ended/stale stream"
                          className="flex h-5 w-5 items-center justify-center rounded-md bg-black/60 text-white/60 hover:text-rose-400 hover:bg-black/80"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  {joiningStreamId === stream.id && (
                    <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/65 backdrop-blur-xs">
                      <div className="h-7 w-7 rounded-full border-2 border-pink-500 border-t-transparent animate-spin" />
                      <span className="mt-2 text-[11px] font-bold text-white">Opening Live...</span>
                    </div>
                  )}

                  <div className="pointer-events-none absolute bottom-3 left-3 right-3">
                    <span className="inline-block rounded-full bg-white/10 backdrop-blur-md px-2 py-0.5 text-[9px] font-bold text-amber-300 mb-1">
                      {stream.category}
                    </span>
                    <h4 className="line-clamp-1 text-sm font-extrabold text-white">
                      {stream.title}
                    </h4>
                    <div className="mt-1 flex items-center gap-1.5">
                      <img
                        src={stream.host_avatar}
                        alt=""
                        className="h-4 w-4 rounded-full object-cover ring-1 ring-pink-500"
                      />
                      <span className="truncate text-xs font-medium text-white/80">
                        @{stream?.host_username || 'Creator'}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Stream Unlock Paywall Modal MUST mount in Lobby stage too */}
        {renderStreamUnlockModal()}
      </div>,
      document.body
    );
  }

  // ==========================================================================
  // STAGE 2 & 3: HOST CAMERA SETUP & 3-2-1 COUNTDOWN
  // ==========================================================================
  if (stage === 'setup' || stage === 'countdown') {
    return createPortal(
      <div className="fixed inset-0 w-screen h-[100dvh] z-[100000] bg-[#060608] text-white overflow-hidden flex flex-col select-none">
        <video
          ref={setPreviewVideoElement}
          autoPlay
          playsInline
          muted={true}
          onLoadedMetadata={(e) => {
            e.currentTarget.play().catch(() => {});
          }}
          className={`h-full w-full object-cover ${
            facingMode === 'user' ? 'scale-x-[-1]' : ''
          } ${beautyMode ? 'brightness-105 contrast-105 saturate-110' : ''}`}
        />
        <div className="absolute inset-0 bg-gradient-to-b from-black/45 via-transparent to-black/85 pointer-events-none" />

        {cameraError && (
          <div className="absolute inset-0 z-[60] flex flex-col items-center justify-center bg-[#060608]/95 px-6 text-center gap-4">
            <div className="h-16 w-16 rounded-full bg-rose-500/20 border border-rose-500/40 flex items-center justify-center">
              <Video className="h-8 w-8 text-rose-400" />
            </div>
            <h3 className="text-lg font-black text-white">Camera Not Ready</h3>
            <p className="text-sm text-white/75 max-w-xs leading-relaxed">{cameraError}</p>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => void acquireHostCamera(facingMode, hd1080p)}
                className="px-6 py-3 rounded-2xl bg-gradient-to-r from-pink-600 to-amber-500 text-white font-black text-sm shadow-lg active:scale-95 transition"
              >
                Retry Camera
              </button>
              <button
                type="button"
                onClick={() => {
                  stopCameraTracks();
                  setCameraError(null);
                  setStage('lobby');
                }}
                className="px-5 py-3 rounded-2xl bg-white/10 border border-white/15 text-white font-bold text-sm active:scale-95 transition"
              >
                Back
              </button>
            </div>
          </div>
        )}

        {stage === 'setup' && (
          <>
            <div className="absolute top-5 left-4 right-4 z-20 flex items-center justify-between">
              <button
                onClick={() => {
                  stopCameraTracks();
                  setStage('lobby');
                }}
                className="flex h-11 w-11 items-center justify-center rounded-full bg-black/50 backdrop-blur-xl border border-white/15 text-white active:scale-90 transition"
              >
                <X className="h-5 w-5" />
              </button>

              <div className="flex items-center gap-2">
                {/* Pre-Live Host Check: Camera Ready, Live Mic Meter & Connection Strength */}
                <div className="flex items-center gap-2 rounded-full bg-black/65 backdrop-blur-xl border border-white/15 px-3 py-1.5 shadow-lg">
                  <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase text-emerald-300">
                    <span className={`h-2 w-2 rounded-full ${localStream ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'}`} />
                    {isAcquiringCamera ? 'Init' : 'Cam'}
                  </span>
                  <div className="h-3 w-px bg-white/15" />
                  <div className="flex items-center gap-1" title="Live Microphone Level">
                    {isMicMuted ? (
                      <MicOff className="h-3 w-3 text-rose-400" />
                    ) : (
                      <Mic className="h-3 w-3 text-emerald-400" />
                    )}
                    <SetupMicLevelMeter stream={localStream} isMuted={isMicMuted} />
                  </div>
                  <div className="h-3 w-px bg-white/15" />
                  <span
                    className={`inline-flex items-center gap-1 text-[10px] font-extrabold ${
                      setupNetStrength === 'Excellent'
                        ? 'text-emerald-300'
                        : setupNetStrength === 'Good'
                        ? 'text-amber-300'
                        : 'text-rose-300'
                    }`}
                  >
                    <Wifi className="h-3 w-3" />
                    {setupNetStrength}
                  </span>
                  <button
                    type="button"
                    onClick={() => setHd1080p((prev) => !prev)}
                    className={`ml-1 rounded-full px-2 py-0.5 text-[9px] font-black uppercase tracking-wider border transition ${
                      hd1080p
                        ? 'bg-amber-500/30 border-amber-300 text-amber-200'
                        : 'bg-white/10 border-white/20 text-white/80'
                    }`}
                    title="Toggle 720p HD / 1080p Full HD"
                  >
                    {hd1080p ? '1080p' : '720p HD'}
                  </button>
                </div>
              </div>

              <div className="flex flex-col gap-3">
                <button
                  onClick={() =>
                    setFacingMode((prev) => (prev === 'user' ? 'environment' : 'user'))
                  }
                  className="flex h-11 w-11 items-center justify-center rounded-full bg-black/50 backdrop-blur-xl border border-white/15 text-white active:scale-90 transition"
                >
                  <RefreshCw className="h-5 w-5" />
                </button>
                <button
                  onClick={() => setIsMicMuted((prev) => !prev)}
                  className={`flex h-11 w-11 items-center justify-center rounded-full backdrop-blur-xl border transition ${
                    isMicMuted
                      ? 'bg-red-500/80 border-red-400 text-white'
                      : 'bg-black/50 border-white/15 text-white'
                  }`}
                >
                  {isMicMuted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
                </button>
                <button
                  onClick={() => setBeautyMode((prev) => !prev)}
                  className={`flex h-11 w-11 items-center justify-center rounded-full backdrop-blur-xl border transition ${
                    beautyMode
                      ? 'bg-pink-600/80 border-pink-400 text-white shadow-[0_0_15px_rgba(236,72,153,0.6)]'
                      : 'bg-black/50 border-white/15 text-white'
                  }`}
                >
                  <Sparkles className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="absolute pb-8 bottom-0 z-50 left-4 right-4 flex flex-col gap-3.5">
              <div className="rounded-2xl bg-black/60 backdrop-blur-sm border border-white/15 p-3.5 shadow-2xl">
                <input
                  type="text"
                  value={streamTitle}
                  onChange={(e) => setStreamTitle(e.target.value)}
                  placeholder="Live Stream Title (e.g. Late Night Vibes & Gifts)"
                  className="w-full bg-transparent text-sm font-semibold text-white placeholder-white/50 focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1">
                {CATEGORIES.filter((c) => c.id !== 'All').map((cat) => {
                  const Icon = cat.icon;
                  const active = setupCategory === cat.id;
                  return (
                    <button
                      key={cat.id}
                      onClick={() => setSetupCategory(cat.id)}
                      className={`flex items-center gap-1.5 whitespace-nowrap rounded-full px-4 py-2 text-xs font-bold transition ${
                        active
                          ? 'bg-white text-black shadow-[0_0_15px_rgba(255,255,255,0.4)]'
                          : 'bg-black/60 backdrop-blur-xl text-white/80 border border-white/15'
                      }`}
                    >
                      {Icon && <Icon className="h-3.5 w-3.5 text-pink-500" />}
                      {cat.label}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-2xl bg-black/60 backdrop-blur-xl border border-white/15 px-4 py-3">
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-white/50">
                    GIFT GOAL
                  </span>
                  <div className="mt-1 flex items-center gap-1.5">
                    <Coins className="h-4 w-4 text-amber-400" />
                    <input
                      type="number"
                      value={giftGoal}
                      onChange={(e) => setGiftGoal(Number(e.target.value) || 500)}
                      className="w-full bg-transparent text-sm font-extrabold text-white focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between rounded-2xl bg-black/60 backdrop-blur-xl border border-white/15 px-4 py-3">
                  <div>
                    <span className="block text-[10px] font-bold uppercase tracking-wider text-white/50">
                      MULTI-GUEST
                    </span>
                    <span className="text-sm font-extrabold text-white">Co-Host</span>
                  </div>
                  <button
                    onClick={() => setAllowCohost((prev) => !prev)}
                    className={`relative h-7 w-12 rounded-full transition-colors ${
                      allowCohost ? 'bg-pink-600' : 'bg-white/20'
                    }`}
                  >
                    <span
                      className={`absolute top-1 left-1 h-5 w-5 rounded-full bg-white transition-transform ${
                        allowCohost ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              </div>

              <button
                onClick={handleStartCountdown}
                className="mt-1 flex w-full items-center justify-center gap-2.5 rounded-2xl bg-gradient-to-r from-pink-600 via-fuchsia-600 to-amber-500 py-4 text-base font-black uppercase tracking-wider text-white shadow-[0_0_30px_rgba(236,72,153,0.6)] active:scale-98 transition"
              >
                <Video className="h-5 w-5 fill-white" />
                <span>
                  {hasFreeUnlimitedLive
                    ? 'GO LIVE • FREE'
                    : hasPaidForCurrentLiveRef.current
                    ? 'GO LIVE NOW'
                    : 'GO LIVE • 20 COINS'}
                </span>
              </button>
            </div>

            {/* Dual-CTA Go Live Paywall Sheet for Free Plan Users */}
            <AnimatePresence>
              {showGoLivePaywall && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  onClick={() => !isPayingGoLive && setShowGoLivePaywall(false)}
                  className="fixed inset-0 z-[100020] flex items-center justify-center p-4 bg-black/85 backdrop-blur-md"
                >
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="relative w-full max-w-sm rounded-3xl bg-gradient-to-b from-zinc-900 via-zinc-950 to-black border border-pink-500/35 p-6 text-center shadow-2xl"
                  >
                    <button
                      type="button"
                      onClick={() => setShowGoLivePaywall(false)}
                      className="absolute top-4 right-4 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white/70"
                    >
                      <X size={18} />
                    </button>
                    <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-tr from-pink-600 to-amber-500 shadow-[0_0_24px_rgba(236,72,153,0.5)]">
                      <Video className="h-7 w-7 text-white" />
                    </div>
                    <h3 className="text-lg font-black text-white mb-1">Go Live on HorPal</h3>
                    <p className="text-xs text-zinc-400 mb-5">
                      Stream in crisp {hd1080p ? '1080p Full HD' : '720p HD'} with studio audio and receive real-time gifts. Pro &amp; Premium hosts go live FREE.
                    </p>
                    <div className="flex flex-col gap-2.5">
                      <button
                        type="button"
                        onClick={handleConfirmPaidGoLive}
                        disabled={isPayingGoLive}
                        className="w-full py-3.5 rounded-xl bg-gradient-to-r from-pink-600 via-fuchsia-600 to-amber-500 text-white font-black text-xs uppercase tracking-wider shadow-[0_0_24px_rgba(236,72,153,0.45)] flex items-center justify-center gap-2 disabled:opacity-60"
                      >
                        <Coins size={15} />
                        <span>{isPayingGoLive ? 'STARTING...' : 'Go Live for 20 Coins'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowGoLivePaywall(false);
                          openCoinStore({
                            initialTab: 'UPGRADES',
                            promptMessage: '👑 Go Pro or Premium for Unlimited Free Live, Statuses & AI Profile!',
                          });
                        }}
                        className="w-full py-3 rounded-xl bg-amber-500/20 border border-amber-400/50 text-amber-200 font-black text-xs uppercase tracking-wider flex items-center justify-center gap-1.5"
                      >
                        <Crown size={15} className="text-amber-300" />
                        <span>Go Pro — Unlimited Free Live</span>
                      </button>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </>
        )}

        {stage === 'countdown' && (
          <GoLiveCountdownOverlay onComplete={handleCountdownComplete} />
        )}
      </div>,
      document.body
    );
  }

  // ==========================================================================
  // STAGE 4: ACTIVE BROADCAST & VIEWER ARENA
  // ==========================================================================
  return createPortal(
    <div
      onClick={() => livekitBridgeRef.current?.unlockAudio()}
      onDoubleClick={role === 'viewer' ? spawnFloatingHeart : undefined}
      className="fixed inset-0 w-screen h-[100dvh] z-[100000] bg-[#060608] text-white flex flex-col select-none overflow-hidden"
    >
      {/* 1. HOST ALWAYS RENDERS CONTINUOUS LOCAL CAMERA LAYER SO SCREEN NEVER GOES BLACK */}
      {role === 'host' && (
        <video
          ref={setLiveHostVideoElement}
          autoPlay
          playsInline
          muted={true}
          onLoadedMetadata={(e) => {
            e.currentTarget.play().catch(() => {});
          }}
          className={`absolute inset-0 h-full w-full object-cover z-0 ${
            facingMode === 'user' ? 'scale-x-[-1]' : ''
          } ${beautyMode ? 'brightness-105 contrast-105 saturate-110' : ''} ${
            isCamOff ? 'opacity-0' : 'opacity-100'
          }`}
        />
      )}

      {/* 1B. STRICTLY MEMOIZED LIVE MEDIA CANVAS (DECOUPLED FROM CHAT/HEARTS/GIFTS/VIEWER COUNTERS) */}
      <LiveMediaCanvas
        token={livekitToken}
        serverUrl={livekitServerUrl}
        role={role}
        beautyMode={beautyMode}
        hd1080p={hd1080p}
        localStream={localStream}
        isMicMuted={isMicMuted}
        isCamOff={isCamOff}
        isAcceptedSpeaker={micRequestStatus === 'accepted'}
        hostId={currentStream?.host_id || user.id}
        hostUsername={currentStream?.host_username || user.username}
        localUserId={user.id}
        callbacksRef={liveMediaCallbacksRef}
        bridgeRef={livekitBridgeRef as React.RefObject<LiveMediaBridgeHandle | null>}
      />

      {/* 1-TAP MOBILE AUDIO UNLOCK & BOOST PILL WHEN AUTOPLAY PAUSES AUDIO */}
      {role === 'viewer' && stage === 'live' && audioBlocked && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            livekitBridgeRef.current?.unlockAudio();
          }}
          className="fixed top-20 left-1/2 -translate-x-1/2 z-[75] flex items-center gap-2 rounded-full bg-gradient-to-r from-amber-500 via-rose-500 to-pink-600 px-5 py-2.5 text-xs font-extrabold uppercase tracking-wider text-white shadow-[0_0_28px_rgba(244,63,94,0.75)] border border-white/30 animate-bounce active:scale-95 transition cursor-pointer whitespace-nowrap"
        >
          <Volume2 className="h-4 w-4" />
          <span>Tap to Unmute &amp; Boost Audio</span>
        </button>
      )}

      <div className="pointer-events-none absolute inset-x-0 top-0 h-36 bg-gradient-to-b from-black/70 via-black/25 to-transparent z-10" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-80 bg-gradient-to-t from-black/85 via-black/40 to-transparent z-10" />

      {/* 2. MASTER TIER GPU GIFT OVERLAY (IMPERATIVE REF + REALTIME SYNCED) */}
      <MasterLiveGiftOverlay ref={giftOverlayRef} streamId={currentStream?.id} />

      {/* 2.5 LIVE TIMER PILL & NETWORK QUALITY BADGE */}
      {stage === 'live' || stage === 'ended' ? (
        <div className="absolute top-4 left-4 z-50 flex items-center gap-2">
          {role === 'host' && (
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-black/40 backdrop-blur-md border border-white/10 shadow-xl">
              <div className="w-2 h-2 rounded-full bg-red-500 animate-pulse shadow-[0_0_8px_rgba(239,68,68,0.8)]" />
              {stage === 'live' ? (
                <LiveDurationBadge streamStartMs={streamStartMs} className="text-white/90 font-mono text-sm tracking-widest font-medium" />
              ) : (
                <span className="text-white/90 font-mono text-sm tracking-widest font-medium">
                  {finalDurationSeconds > 0
                    ? formatStreamDuration(finalDurationSeconds)
                    : finalDurationRef.current || '00:01'}
                </span>
              )}
            </div>
          )}

          {/* Automatic Network Quality & Reconnection Badge */}
          <div
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full backdrop-blur-md border text-[10px] font-extrabold uppercase tracking-wider shadow-lg ${
              isReconnecting
                ? 'bg-amber-500/25 border-amber-400/50 text-amber-200 animate-pulse'
                : networkQuality === 'Poor'
                ? 'bg-rose-500/25 border-rose-400/50 text-rose-200'
                : networkQuality === 'Fair'
                ? 'bg-amber-500/20 border-amber-400/40 text-amber-200'
                : 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
            }`}
          >
            <Wifi className="w-3 h-3" />
            <span>{isReconnecting ? 'Reconnecting...' : networkQuality}</span>
          </div>
        </div>
      ) : null}

      {/* 3. TOP HUD: HOST CAPSULE, RANKINGS, TOP GIFTERS LEADERBOARD, WALLET & HD VIEWER PILL */}
      <div className="absolute left-3 right-3 top-14 z-30 flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 rounded-full bg-black/45 backdrop-blur-xl border border-white/15 p-1 pr-2.5 shadow-lg min-w-0 flex-1">
            <div className="relative h-9 w-9 shrink-0 rounded-full p-[1.5px] bg-gradient-to-tr from-pink-500 via-amber-400 to-purple-500">
              <img
                src={currentStream?.host_avatar || user.avatar_url}
                alt="Host"
                className="h-full w-full rounded-full object-cover bg-black"
              />
              <span className="absolute -bottom-0.5 left-1/2 -translate-x-1/2 rounded-sm bg-pink-600 px-1 text-[8px] font-black uppercase text-white">
                LIVE
              </span>
            </div>

            <div className="flex flex-col min-w-0">
              <span className="truncate text-xs font-extrabold text-white">
                {currentStream?.host_username || user.username}
              </span>
              <span className="flex items-center gap-1 text-[10px] font-bold text-pink-300">
                <Heart className="h-2.5 w-2.5 fill-pink-500 text-pink-500" />
                {likeCount.toLocaleString()}
              </span>
              <span className="flex items-center gap-1 text-[10px] font-bold text-amber-300">
                <Diamond className="h-2.5 w-2.5 fill-amber-500 text-amber-500" />
                {(currentStream?.total_coins_earned || 0).toLocaleString()}
              </span>
            </div>

            {role === 'viewer' && (
              <button
                onClick={() => setIsFollowing((prev) => !prev)}
                className={`ml-1 shrink-0 flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-extrabold transition ${
                  isFollowing
                    ? 'bg-white/15 text-white/80'
                    : 'bg-gradient-to-r from-pink-500 to-rose-600 text-white shadow-[0_0_12px_rgba(244,63,94,0.5)]'
                }`}
              >
                {isFollowing ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                {isFollowing ? 'Following' : 'Follow'}
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <motion.div
              animate={
                coinPopTrigger
                  ? { scale: [1, 1.38, 1], borderColor: '#FFD700' }
                  : { scale: 1 }
              }
              transition={{ duration: 0.35 }}
              onClick={() => setIsGiftDrawerOpen(true)}
              className="cursor-pointer flex items-center gap-1.5 rounded-full bg-black/50 backdrop-blur-xl border border-amber-400/35 px-3 py-1.5 shadow-md"
            >
              <Coins className="h-3.5 w-3.5 text-amber-400" />
              <span className="text-xs font-black text-amber-300">{walletCoins.toLocaleString()}</span>
            </motion.div>

            <button
              onClick={() => setShowViewersDrawer(true)}
              className="cursor-pointer hover:opacity-80 transition-opacity bg-black/50 backdrop-blur-md border border-white/15 px-2.5 py-1 rounded-full flex items-center gap-1.5 z-50 relative"
            >
              <span className="rounded bg-emerald-500/25 border border-emerald-400/50 px-1 py-0.2 text-[9px] font-black text-emerald-300">
                HD
              </span>
              <Users className="h-3.5 w-3.5 text-pink-400" />
              <span className="text-xs font-bold text-white">{viewerCount}</span>
            </button>


            <button
              onClick={() => setReportModalTarget('live')}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-black/50 backdrop-blur-xl border border-white/15 text-white active:scale-90 transition"
            >
              <Flag className="h-4 w-4 text-red-400" />
            </button>
            {role === 'host' && (
              <button
                onClick={handleEndOrLeaveStream}
                className="flex items-center justify-center gap-1.5 rounded-full bg-red-600 hover:bg-red-500 px-3 py-1.5 text-xs font-bold text-white shadow-lg active:scale-90 transition"
              >
                End Stream
              </button>
            )}
            {role === 'viewer' && (
              <button
                onClick={handleEndOrLeaveStream}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-black/50 backdrop-blur-xl border border-white/15 text-white active:scale-90 transition"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* Second Row HUD: Daily Ranking Badge, Top Gifters Leaderboard & Luxury Gift Goal Bar */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5">
            <div className="flex items-center gap-1.5 rounded-full bg-gradient-to-r from-amber-500/20 to-pink-500/20 backdrop-blur-md border border-amber-400/30 px-3 py-1 text-[11px] font-bold text-amber-200">
              <Trophy className="h-3 w-3 text-amber-400" />
              <span>Top Gifters</span>
            </div>
            {topGiftersList.length > 0 ? (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {topGiftersList.map((gifter, idx) => (
                  <div
                    key={gifter.userId}
                    className={`flex items-center gap-1 rounded-full px-2 py-0.5 border backdrop-blur-md text-[10px] font-extrabold ${
                      idx === 0
                        ? 'bg-amber-500/25 border-amber-300/60 text-amber-200 shadow-[0_0_12px_rgba(251,191,36,0.35)]'
                        : idx === 1
                        ? 'bg-slate-400/20 border-slate-300/40 text-slate-200'
                        : 'bg-orange-600/20 border-orange-400/40 text-orange-200'
                    }`}
                  >
                    <span className="text-[9px] font-black">#{idx + 1}</span>
                    <img
                      src={gifter.avatar}
                      alt={gifter.username}
                      className="h-4 w-4 rounded-full object-cover"
                    />
                    <span className="max-w-[60px] truncate">@{gifter.username}</span>
                    <span className="text-amber-300 font-black">
                      {gifter.totalCoins.toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <span className="text-[10px] font-semibold text-white/50">
                Send a gift to claim #1!
              </span>
            )}
          </div>

          <div className="flex-1 max-w-[190px] rounded-full bg-black/50 backdrop-blur-xl border border-white/10 px-3 py-1">
            <div className="flex items-center justify-between text-[9px] font-extrabold text-white/80 mb-0.5">
              <span className="flex items-center gap-1 text-pink-300">
                <Crown className="h-2.5 w-2.5 text-amber-400" /> Goal
              </span>
              <span>
                {currentStream?.gift_goal_current || 0}/
                {currentStream?.gift_goal_target || 500}
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/15">
              <div
                style={{ width: `${goalProgress}%` }}
                className="h-full rounded-full bg-gradient-to-r from-pink-500 via-amber-400 to-yellow-300 transition-all duration-500"
              />
            </div>
          </div>
        </div>

        {/* 3.5 HOST-ONLY PRIVATE MIC REQUEST BANNER (DOES NOT INTERRUPT STREAM OR SHOW TO VIEWERS) */}
        <AnimatePresence>
          {role === 'host' && pendingMicRequests.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: -12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              className="flex flex-col gap-1.5 mt-1"
            >
              {pendingMicRequests.map((req) => (
                <div
                  key={req.userId}
                  className="flex items-center justify-between rounded-2xl bg-black/75 backdrop-blur-sm border border-pink-500/40 px-3.5 py-2 shadow-[0_8px_25px_rgba(0,0,0,0.6)]"
                >
                  <div className="flex items-center gap-2.5">
                    <img
                      src={
                        req.avatarUrl ||
                        'https://api.dicebear.com/7.x/avataaars/svg?seed=Guest'
                      }
                      alt={req.username}
                      className="h-8 w-8 rounded-full object-cover ring-2 ring-pink-500"
                    />
                    <div>
                      <p className="text-xs font-extrabold text-white">
                        @{req.username} wants to speak
                      </p>
                      <p className="text-[10px] text-pink-300 font-semibold">
                        Private Host Request • Audio Co-Host
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => handleHostAcceptMicRequest(req)}
                      className="flex items-center gap-1 rounded-full bg-emerald-500 hover:bg-emerald-400 px-3 py-1.5 text-[11px] font-black text-black shadow transition active:scale-95"
                    >
                      <Check className="h-3.5 w-3.5 stroke-[3]" />
                      Accept
                    </button>
                    <button
                      onClick={() => handleHostDeclineMicRequest(req)}
                      className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 hover:bg-rose-500/30 text-white/80 hover:text-rose-300 transition active:scale-95"
                      title="Cancel Request"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </motion.div>
          )}
        </AnimatePresence>

        {/* 3.6 ACTIVE SPEAKERS PILL (SHOWS WHO IS TALKING LIVE ON STREAM) */}
        <AnimatePresence>
          {activeSpeakers.length > 0 && (
            <div className="flex flex-wrap gap-2 mt-1">
              {activeSpeakers.map((spk) => (
                <motion.div
                  key={spk.userId}
                  initial={{ scale: 0.85, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.85, opacity: 0 }}
                  className="flex items-center gap-2 rounded-full bg-emerald-950/75 backdrop-blur-xl border border-emerald-400/50 pl-1.5 pr-3 py-1 shadow-[0_0_20px_rgba(16,185,129,0.35)]"
                >
                  <img
                    src={
                      spk.avatarUrl ||
                      'https://api.dicebear.com/7.x/avataaars/svg?seed=Speaker'
                    }
                    alt={spk.username}
                    className="h-6 w-6 rounded-full object-cover ring-1 ring-emerald-400"
                  />
                  <Volume2 className="h-3.5 w-3.5 text-emerald-400 animate-pulse" />
                  <span className="text-[11px] font-extrabold text-white">
                    @{spk.username}
                  </span>
                  {role === 'host' && (
                    <button
                      onClick={() => handleHostRemoveSpeaker(spk.userId)}
                      title="Remove speaker from mic"
                      className="ml-1 rounded-full bg-rose-500/30 hover:bg-rose-500/60 p-0.5 text-rose-200"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </motion.div>
              ))}
            </div>
          )}
        </AnimatePresence>
      </div>

      {/* 4. FLOATING NEON HEARTS STREAM */}
      <div className="pointer-events-none absolute bottom-24 right-6 z-20 h-64 w-16">
        <AnimatePresence>
          {floatingHearts.map((heart) => (
            <motion.div
              key={heart.id}
              initial={{ opacity: 1, y: 0, x: 0, scale: 0.5 }}
              animate={{
                opacity: [1, 1, 0],
                y: -230,
                x: heart.xOffset,
                scale: [0.6, 1.25, 1]
              }}
              exit={{ opacity: 0 }}
              transition={{ duration: 2.2, ease: 'easeOut' }}
              onAnimationComplete={() =>
                setFloatingHearts((prev) => prev.filter((h) => h.id !== heart.id))
              }
              className="absolute bottom-0 right-2"
            >
              {heart.kind === 'fire' ? (
                <Flame
                  className="h-7 w-7 drop-shadow-[0_0_12px_rgba(255,94,0,0.9)]"
                  style={{ fill: heart.color, color: heart.color }}
                />
              ) : (
                <Heart
                  className="h-7 w-7 drop-shadow-[0_0_10px_rgba(255,46,147,0.8)]"
                  style={{ fill: heart.color, color: heart.color }}
                />
              )}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      {/* 5. REALTIME SCROLLING CHAT STREAM */}
      <div className="absolute bottom-20 left-3 z-20 flex max-h-[34dvh] w-[76%] flex-col gap-1.5 overflow-y-auto no-scrollbar pr-2 [mask-image:linear-gradient(to_bottom,transparent_0%,black_20%,black_100%)]">
        {comments.map((msg) => (
          <motion.div
            key={msg.id}
            initial={{ opacity: 0, x: -15 }}
            animate={{ opacity: 1, x: 0 }}
            onClick={() => {
              if (role === 'host' && msg.sender_id && msg.sender_id !== user.id && !msg.is_system) {
                setSelectedViewerForAction({ userId: msg.sender_id, username: msg.username, avatar: msg.avatar_url });
              }
            }}
            className={`${role === 'host' && !msg.is_system ? 'cursor-pointer hover:bg-white/10 transition-colors' : ''} inline-flex items-start gap-2 self-start rounded-2xl px-3 py-1.5 text-xs backdrop-blur-md ${
              msg.is_system
                ? 'bg-pink-500/20 border border-pink-400/30 text-pink-200 font-semibold'
                : 'bg-black/40 border border-white/5 text-white'
            }`}
          >
            {!msg.is_system && (
              <span className="mt-0.5 inline-flex items-center gap-0.5 rounded bg-gradient-to-r from-indigo-500 to-purple-600 px-1.5 py-0.2 text-[9px] font-black text-white">
                <Diamond className="h-2.5 w-2.5 fill-white" />
                {msg.badge_level || 12}
              </span>
            )}
            <div className="leading-snug flex-1 min-w-0">
              <div className="flex items-start gap-1.5">
                <div className="flex-1 min-w-0">
                  <span className="font-bold text-white/75 mr-1.5">{msg.username}:</span>
                  <span className="font-medium text-white">{msg.content}</span>
                </div>
                {!msg.is_system && msg.content && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleTranslateLiveComment(msg.id, msg.content);
                    }}
                    disabled={translatingLiveId === msg.id}
                    title={liveTranslations[msg.id] ? 'Hide translation' : 'Translate comment (Pro/VIP)'}
                    className={`shrink-0 mt-0.5 inline-flex items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-bold transition-colors ${
                      liveTranslations[msg.id]
                        ? 'bg-cyan-500/25 text-cyan-200 border border-cyan-400/40'
                        : 'bg-white/10 hover:bg-white/20 text-white/75 hover:text-white'
                    }`}
                  >
                    {translatingLiveId === msg.id ? (
                      <Loader2 className="h-2.5 w-2.5 animate-spin" />
                    ) : (
                      <Globe className="h-2.5 w-2.5" />
                    )}
                  </button>
                )}
              </div>
              {liveTranslations[msg.id] && (
                <div className="mt-1 rounded-lg bg-cyan-500/15 border border-cyan-400/30 px-2 py-1 text-[11px] text-cyan-100">
                  <span className="text-[9px] uppercase tracking-wider font-black text-cyan-300 mr-1">
                    🌐 {liveTranslations[msg.id].lang}:
                  </span>
                  {liveTranslations[msg.id].text}
                </div>
              )}
            </div>
          </motion.div>
        ))}
        <div ref={chatBottomRef} />
      </div>

      {/* 6. STRICT ROLE-BASED BOTTOM DECK (VIEWER VS HOST) */}
      {role === 'viewer' ? (
        <div className="absolute bottom-3 left-3 right-3 z-30 flex items-center gap-2">
          <form
            onSubmit={(e) => {
              if (isMutedByHost) {
                e.preventDefault();
                toast.error("🔇 You have been muted by the host for this live", { style: { background: '#333', color: '#fff' }});
                return;
              }
              if (isRoomLocked) {
                e.preventDefault();
                toast.error("🔒 Chat is currently locked by the host.", { style: { background: '#333', color: '#fff' }});
                return;
              }
              handleSendComment(e);
            }}
            className="flex-1 min-w-[140px] flex items-center bg-black/45 backdrop-blur-md border border-white/15 rounded-full px-3.5 py-1">
            <input
              type="text"
              value={commentInput}
              onChange={(e) => setCommentInput(e.target.value)}
              placeholder={isMutedByHost ? "🔇 Muted by host" : (isRoomLocked ? "🔒 Host locked live" : "Say something nice...")}
              readOnly={isMutedByHost || isRoomLocked}
              onClick={(e) => {
                if (isMutedByHost || isRoomLocked) {
                  e.currentTarget.blur();
                  toast.error(isMutedByHost ? "🔇 You have been muted by the host for this live" : "🔒 Host locked live chat");
                }
              }}
              onFocus={(e) => {
                if (isMutedByHost || isRoomLocked) {
                  e.currentTarget.blur();
                }
              }}
              className="flex-1 w-full min-w-0 bg-transparent border-none focus:ring-0 text-white placeholder-white/60 text-sm outline-none"
            />
            {commentInput.trim() && (
              <button
                type="submit"
                className="ml-2 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-pink-600 text-white"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            )}
          </form>

          {/* Viewer Request to Speak / Active Mic Controls */}
          {micRequestStatus === 'accepted' && (
            <button
              onClick={() => setIsMicMuted((prev) => !prev)}
              className={`shrink-0 flex h-10 w-10 items-center justify-center rounded-full backdrop-blur-xl border transition ${
                isMicMuted
                  ? 'bg-red-600/90 border-red-400 text-white'
                  : 'bg-emerald-500 border-emerald-300 text-black shadow-[0_0_15px_rgba(16,185,129,0.6)]'
              }`}
              title={isMicMuted ? 'Unmute Mic' : 'Mute Mic'}
            >
              {isMicMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
          )}

          <button
            onClick={handleToggleMicRequest}
            className={`shrink-0 relative flex h-10 px-3 items-center justify-center gap-1 rounded-full backdrop-blur-xl border text-[11px] font-extrabold transition active:scale-90 ${
              micRequestStatus === 'accepted'
                ? 'bg-rose-600/90 border-rose-400 text-white'
                : micRequestStatus === 'pending'
                ? 'bg-amber-500/30 border-amber-400 text-amber-200 animate-pulse'
                : 'bg-black/55 border-white/15 text-white hover:bg-white/10'
            }`}
            title="Request to Speak on Stream"
          >
            <Hand className="h-3.5 w-3.5 text-pink-400" />
            <span>
              {micRequestStatus === 'accepted'
                ? 'Leave Mic'
                : micRequestStatus === 'pending'
                ? 'Requested'
                : 'Speak'}
            </span>
          </button>

          {/* QUICK GIFT CONTROLS - MUST BE VISIBLE ON MAIN UI */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={handleQuickRoseGift}
              className="relative p-2 bg-pink-500/20 hover:bg-pink-500/40 border border-pink-500/50 rounded-full transition-all active:scale-95"
            >
              <span className="text-xl">🌹</span>
              <AnimatePresence>
                {activeRoseComboBadge && activeRoseComboBadge > 1 && (
                  <motion.div
                    initial={{ scale: 0.5, y: 10, opacity: 0 }}
                    animate={{ scale: 1, y: -35, opacity: 1 }}
                    exit={{ scale: 0.8, y: -45, opacity: 0 }}
                    className="absolute -top-1 left-1/2 -translate-x-1/2 bg-gradient-to-r from-pink-500 to-rose-500 text-white text-xs font-black px-1.5 py-0.5 rounded-md shadow-[0_0_10px_rgba(236,72,153,0.8)] pointer-events-none whitespace-nowrap"
                  >
                    x{activeRoseComboBadge}
                  </motion.div>
                )}
              </AnimatePresence>
            </button>
          </div>

          {/* Luxury Gift Box Trigger */}
          <button
            onClick={() => setIsGiftDrawerOpen(true)}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-tr from-amber-500 via-pink-600 to-purple-600 text-white shadow-[0_0_20px_rgba(236,72,153,0.6)] active:scale-90 transition"
          >
            <Gift className="h-5 w-5 animate-bounce" />
          </button>

          {/* Synced Floating Heart & Fire Reaction Buttons */}
          <button
            onClick={spawnFloatingHeart}
            title="Send Heart"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-black/55 backdrop-blur-xl border border-white/15 text-pink-500 active:scale-75 transition"
          >
            <Heart className="h-5 w-5 fill-pink-500" />
          </button>
          <button
            onClick={spawnFloatingFire}
            title="Send Fire"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-black/55 backdrop-blur-xl border border-orange-400/30 text-orange-400 active:scale-75 transition"
          >
            <Flame className="h-5 w-5 fill-orange-500" />
          </button>

          {/* Share Button */}
          <button
            onClick={() => {
              if (navigator.share) {
                navigator
                  .share({
                    title: currentStream?.title || 'HorPal Live',
                    url: window.location.href
                  })
                  .catch(() => {});
              }
            }}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-black/55 backdrop-blur-xl border border-white/15 text-white active:scale-90 transition"
          >
            <Share2 className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <div className="absolute bottom-3 left-3 right-3 z-30 flex items-center justify-between gap-2">
          <form
            onSubmit={(e) => {
              if (isMutedByHost) {
                e.preventDefault();
                toast.error("🔇 You have been muted by the host for this live", { style: { background: '#333', color: '#fff' }});
                return;
              }
              if (isRoomLocked) {
                e.preventDefault();
                toast.error("🔒 Chat is currently locked by the host.", { style: { background: '#333', color: '#fff' }});
                return;
              }
              handleSendComment(e);
            }}
            className="flex-1 min-w-0 flex items-center bg-white/5 border border-white/10 rounded-full px-3 relative z-10">
            <input
              type="text"
              value={commentInput}
              onChange={(e) => setCommentInput(e.target.value)}
              placeholder={isMutedByHost ? "🔇 Muted by host" : (isRoomLocked ? "🔒 Host locked live" : "Chat with your viewers...")}
              readOnly={isMutedByHost || isRoomLocked}
              onClick={(e) => {
                if (isMutedByHost || isRoomLocked) {
                  e.currentTarget.blur();
                  toast.error(isMutedByHost ? "🔇 You have been muted by the host for this live stream" : "🔒 Host locked live chat");
                }
              }}
              onFocus={(e) => {
                if (isMutedByHost || isRoomLocked) {
                  e.currentTarget.blur();
                }
              }}
              className="flex-1 w-full bg-transparent border-none focus:ring-0 text-white placeholder-white/50 py-2.5 outline-none text-[15px] resize-none min-h-[44px] max-h-32 px-2"
            />
            {commentInput.trim() && (
              <button
                type="submit"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-full bg-pink-600 text-white"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            )}
          </form>

          <button
            onClick={() => setIsMicMuted((prev) => !prev)}
            className={`flex h-10 w-10 items-center justify-center rounded-full backdrop-blur-xl border transition ${
              isMicMuted
                ? 'bg-red-600/90 border-red-400 text-white'
                : 'bg-black/60 border-white/15 text-white'
            }`}
          >
            {isMicMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>

          <button
            onClick={() =>
              setFacingMode((prev) => (prev === 'user' ? 'environment' : 'user'))
            }
            className="flex h-10 w-10 items-center justify-center rounded-full bg-black/60 backdrop-blur-xl border border-white/15 text-white transition hover:bg-white/10"
            title="Flip Camera"
          >
            <RefreshCw className="h-4 w-4" />
          </button>

          <div className="relative">
            <button
              onClick={() => setShowHostMoreMenu(!showHostMoreMenu)}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-black/60 backdrop-blur-xl border border-white/15 text-white transition hover:bg-white/10"
            >
              <MoreVertical className="h-5 w-5" />
            </button>

            <AnimatePresence>
              {showHostMoreMenu && (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 10 }}
                  className="absolute bottom-14 right-0 flex flex-col gap-2 p-2 rounded-2xl bg-[#111116]/95 backdrop-blur-xl border border-white/10 shadow-[0_-10px_40px_rgba(0,0,0,0.8)] min-w-[180px] z-[9999]"
                >
                  <button
                    onClick={async () => {
                      const newLockedState = !isRoomLocked;
                      setIsRoomLocked(newLockedState);
                      if (currentStreamDbId || currentStream?.id) {
                        try {
                          await supabase.from('rooms').update({ is_locked: newLockedState }).eq('id', currentStreamDbId || currentStream?.id);
                          await dispatchArenaPacket({ type: 'LOCK_CHAT', locked: newLockedState });
                          toast.success(newLockedState ? 'Room locked' : 'Room unlocked');
                        } catch (e) {
                          console.error(e);
                        }
                      }
                      setShowHostMoreMenu(false);
                    }}
                    className={`flex items-center gap-2 w-full px-3 py-2 rounded-xl transition ${isRoomLocked ? 'bg-red-500/20 text-red-400' : 'hover:bg-white/10 text-white'}`}
                  >
                    <Lock className="w-4 h-4" />
                    <span className="text-sm font-semibold">{isRoomLocked ? 'Unlock Chat' : 'Lock Chat'}</span>
                  </button>

                  <button
                    onClick={() => {
                      setBeautyMode(!beautyMode);
                      setShowHostMoreMenu(false);
                    }}
                    className={`flex items-center gap-2 w-full px-3 py-2 rounded-xl transition ${beautyMode ? 'bg-pink-500/20 text-pink-400' : 'hover:bg-white/10 text-white'}`}
                  >
                    <Sparkles className="w-4 h-4" />
                    <span className="text-sm font-semibold">Voice Effect / Studio FX</span>
                  </button>

                  <button
                    onClick={() => {
                      setIsCamOff(!isCamOff);
                      setShowHostMoreMenu(false);
                    }}
                    className={`flex items-center gap-2 w-full px-3 py-2 rounded-xl transition hover:bg-white/10 text-white`}
                  >
                    {isCamOff ? <CameraOff className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
                    <span className="text-sm font-semibold">Camera Toggle / Screenshot</span>
                  </button>

                  <button
                    onClick={() => {
                      handleClearChat();
                      setShowHostMoreMenu(false);
                    }}
                    className="flex items-center gap-2 w-full px-3 py-2 rounded-xl hover:bg-orange-500/20 text-orange-400 transition"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span className="text-sm font-semibold">Clear Chat</span>
                  </button>

                  <button
                    onClick={() => {
                      setIsGiftDrawerOpen(true);
                      setShowHostMoreMenu(false);
                    }}
                    className="flex items-center gap-2 w-full px-3 py-2 rounded-xl hover:bg-amber-500/20 text-amber-400 transition"
                  >
                    <Gift className="w-4 h-4" />
                    <span className="text-sm font-semibold">Gifts Drawer</span>
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      )}

      {/* HOST VIEWER ACTION SHEET */}
      <AnimatePresence>
        {selectedViewerForAction && role === 'host' && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setSelectedViewerForAction(null)}
              className="absolute inset-0 z-50 bg-black/60 backdrop-blur-sm"
            />
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              className="absolute bottom-0 inset-x-0 z-50 rounded-t-3xl bg-[#111116] border-t border-white/10 p-5 pb-8 shadow-[0_-20px_40px_rgba(0,0,0,0.8)]"
            >
              <div className="flex items-center gap-3 mb-6">
                {selectedViewerForAction.avatar ? (
                  <img src={selectedViewerForAction.avatar} alt="avatar" width={48} height={48} className="rounded-full object-cover border border-white/20" />
                ) : (
                  <div className="w-12 h-12 rounded-full bg-zinc-800 flex items-center justify-center">
                    <User className="w-6 h-6 text-zinc-400" />
                  </div>
                )}
                <div>
                  <h3 className="text-white font-bold text-lg">@{selectedViewerForAction.username}</h3>
                  <span className="text-zinc-500 text-xs">Viewer in Live Arena</span>
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <button
                  onClick={() => {
                    const isCurrentlyMuted = mutedUserIds.has(selectedViewerForAction.userId);
                    const newMutedState = !isCurrentlyMuted;

                    let updatedList: string[] = [];
                    if (newMutedState) {
                      mutedUsernamesRef.current.add(selectedViewerForAction.username.toLowerCase());
                      setMutedUserIds((prev) => {
                         const next = new Set(prev).add(selectedViewerForAction.userId);
                         updatedList = Array.from(next);
                         return next;
                      });
                      toast.success(`🔇 Muted @${selectedViewerForAction.username} for this live`);
                    } else {
                      mutedUsernamesRef.current.delete(selectedViewerForAction.username.toLowerCase());
                      setMutedUserIds((prev) => {
                         const next = new Set(prev);
                         next.delete(selectedViewerForAction.userId);
                         updatedList = Array.from(next);
                         return next;
                      });
                      toast.success(`🔊 Unmuted @${selectedViewerForAction.username}`);
                    }

                    // Dispatch via LiveKit and Supabase Realtime
                    dispatchArenaPacket({
                      type: 'MUTE_VIEWER',
                      targetUserId: selectedViewerForAction.userId,
                      targetUsername: selectedViewerForAction.username,
                      isMuted: newMutedState
                    });

                    dispatchArenaPacket({
                      type: 'broadcast',
                      event: 'mute_viewer',
                      payload: {
                        targetUserId: selectedViewerForAction.userId,
                        targetUsername: selectedViewerForAction.username,
                        isMuted: newMutedState,
                        mutedUserIds: updatedList
                      }
                    });

                    setSelectedViewerForAction(null);
                  }}
                  className="w-full flex items-center gap-3 px-4 py-3.5 bg-zinc-900 rounded-xl hover:bg-zinc-800 transition active:scale-[0.98]"
                >
                  {mutedUserIds.has(selectedViewerForAction.userId) ? (
                    <Volume2 className="w-5 h-5 text-emerald-400" />
                  ) : (
                    <MicOff className="w-5 h-5 text-amber-500" />
                  )}
                  <span className="text-white font-bold text-sm">
                    {mutedUserIds.has(selectedViewerForAction.userId) ? "🔊 Unmute user" : "🔇 Mute for this live"}
                  </span>
                </button>

                <button
                  onClick={() => {
                    setReportModalTarget(selectedViewerForAction);
                    setSelectedViewerForAction(null);
                  }}
                  className="w-full flex items-center gap-3 px-4 py-3.5 bg-zinc-900 rounded-xl hover:bg-zinc-800 transition active:scale-[0.98]"
                >
                  <Flag className="w-5 h-5 text-red-500" />
                  <span className="text-white font-bold text-sm">🚩 Report Viewer</span>
                </button>
                <button
                  onClick={() => setSelectedViewerForAction(null)}
                  className="w-full mt-2 py-3 rounded-xl bg-white/5 text-white/70 text-sm font-bold hover:bg-white/10"
                >
                  Cancel
                </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* REPORT MODAL */}
      <AnimatePresence>
        {reportModalTarget && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => {
                setReportModalTarget(null);
                setReportCategory('');
                setReportReason('');
              }}
              className="absolute inset-0 z-[60] bg-black/70 backdrop-blur-md"
            />
            <motion.div
              initial={{ scale: 0.95, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 20 }}
              className="absolute top-1/2 left-4 right-4 -translate-y-1/2 z-[70] bg-[#111116] rounded-2xl border border-white/10 p-5 shadow-2xl flex flex-col max-h-[80vh]"
            >
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-white font-bold text-lg flex items-center gap-2">
                  <Flag className="w-5 h-5 text-red-500" />
                  {reportModalTarget === 'live' ? 'Report Live Stream' : 'Report Viewer'}
                </h3>
                <button
                  onClick={() => {
                    setReportModalTarget(null);
                    setReportCategory('');
                    setReportReason('');
                  }}
                  className="text-zinc-500 hover:text-white"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="overflow-y-auto no-scrollbar flex flex-col gap-4">
                <div>
                  <label className="text-xs font-bold text-zinc-400 mb-2 block uppercase tracking-wider">Select Reason</label>
                  <div className="flex flex-wrap gap-2">
                    {(reportModalTarget === 'live'
                      ? ['Explicit / Inappropriate Content', 'Scam / Fraud', 'Violence / Dangerous Acts', 'Harassment / Hate Speech', 'Fake / Pre-recorded Stream', 'Other']
                      : ['Harassment / Bullying', 'Spam / Scams', 'Hate Speech / Abuse', 'Inappropriate Messages', 'Other']
                    ).map(cat => (
                      <button
                        key={cat}
                        onClick={() => setReportCategory(cat)}
                        className={`px-3 py-1.5 rounded-full text-sm font-semibold border transition ${reportCategory === cat ? 'bg-red-500/20 border-red-500/50 text-red-400' : 'bg-white/5 border-white/10 text-zinc-300 hover:bg-white/10'}`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="text-xs font-bold text-zinc-400 mb-2 block uppercase tracking-wider">Additional Details</label>
                  <textarea
                    value={reportReason}
                    onChange={(e) => setReportReason(e.target.value)}
                    placeholder={reportModalTarget === 'live' ? "Add details about this stream..." : `Add details or reason for reporting @${reportModalTarget?.username}...`}
                    className="w-full h-24 bg-black/50 border border-white/10 rounded-xl p-3 text-sm text-white placeholder-zinc-600 focus:outline-none focus:border-red-500/50 resize-none"
                  />
                </div>
              </div>

              <div className="mt-6">
                <button
                  disabled={!reportCategory || isSubmittingReport}
                  onClick={async () => {
                    setIsSubmittingReport(true);
                    const controller = new AbortController();
                    const timeoutId = setTimeout(() => controller.abort(), 8000);

                    try {
                      const reportData = {
                        Platform: "HorPal Live Stream Moderation",
                        Report_Type: "Live Stream User Report",
                        Reason: reportCategory,
                        Details: reportReason || "No additional notes provided",
                        Reported_User: reportModalTarget === 'live' ? `Live Stream Host` : `${reportModalTarget.username} (ID: ${reportModalTarget.userId})`,
                        Reported_By: `${user.username} (ID: ${user.id})`,
                        Stream_ID: currentStream?.id || "unknown",
                        Timestamp: new Date().toUTCString(),
                      };

                      await fetch('/api/admin/action', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ action: 'SUBMIT_LIVE_REPORT', payload: reportData }),
                        signal: controller.signal
                      });

                      try {
                        await supabase.from('notifications').insert([{
                          user_id: user.id,
                          type: 'SYSTEM_ALERT',
                          content: `Report submitted for ${reportData.Reported_User}`
                        }]);
                      } catch (e) {}

                      if (reportModalTarget !== 'live') {
                         toast.success("✅ Report submitted to HorPal Trust & Safety");
                         // Optional auto mute
                         if (!mutedUserIds.has(reportModalTarget.userId)) {
                           setMutedUserIds((prev) => new Set(prev).add(reportModalTarget.userId));
                           dispatchArenaPacket({
                             type: 'MUTE_VIEWER',
                             streamId: currentStream?.id,
                             targetUserId: reportModalTarget.userId,
                             targetUsername: reportModalTarget.username,
                             isMuted: true
                           });
                           toast.success(`🔇 Also auto-muted @${reportModalTarget.username} for this live stream`);
                         }
                      } else {
                         toast.success("✅ Report submitted to HorPal Trust & Safety");
                      }
                    } catch (err) {
                      console.error(err);
                    } finally {
                      clearTimeout(timeoutId);
                      setReportModalTarget(null);
                      setReportCategory('');
                      setReportReason('');
                      setIsSubmittingReport(false);
                    }
                  }}
                  className={`w-full py-3.5 rounded-xl font-bold text-sm transition ${!reportCategory || isSubmittingReport ? 'bg-zinc-800 text-zinc-500' : 'bg-red-500 hover:bg-red-600 text-white shadow-[0_0_15px_rgba(239,68,68,0.4)]'}`}
                >
                  {isSubmittingReport ? 'Submitting...' : 'Submit Report'}
                </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* 7. SMOOTH BOTTOM-SHEET QUICK GIFT DRAWER (PRODUCTION COIN WALLET) */}
      <AnimatePresence>
        {isGiftDrawerOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsGiftDrawerOpen(false)}
              className="absolute inset-0 z-40 bg-black/50 backdrop-blur-xs"
            />
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', damping: 24, stiffness: 260 }}
              className="absolute bottom-0 inset-x-0 z-50 rounded-t-3xl bg-[#0c0c12]/95 backdrop-blur-sm border-t border-white/15 p-5 shadow-[0_-15px_50px_rgba(0,0,0,0.9)]"
            >
              <div className="flex items-center justify-between pb-3 border-b border-white/10">
                <div className="flex items-center gap-2">
                  <Zap className="h-4 w-4 text-amber-400" />
                  <h3 className="text-sm font-black uppercase tracking-wider text-white">
                    HorPal Quick Gifts
                  </h3>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setIsGiftDrawerOpen(false);
                      openCoinStore({ initialTab: 'BUY_COINS' });
                    }}
                    className="flex items-center gap-1.5 rounded-full bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/40 px-3 py-1 transition"
                  >
                    <Coins className="h-3.5 w-3.5 text-amber-400" />
                    <span className="text-xs font-black text-amber-300">
                      {walletCoins.toLocaleString()}
                    </span>
                    <span className="text-[10px] font-bold text-amber-200/80">+ Top Up</span>
                  </button>
                  <button
                    onClick={() => setIsGiftDrawerOpen(false)}
                    className="rounded-full bg-white/10 p-1.5 text-white/70 hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5 my-4 max-h-[44vh] overflow-y-auto no-scrollbar pr-1">
                {LUXURY_GIFT_CATALOG.map((item) => {
                  const isSelected = selectedGiftId === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => {
                        setSelectedGiftId(item.id);
                        if (drawerComboGiftIdRef.current !== item.id) {
                          drawerComboCountRef.current = 0;
                          setDrawerComboBadge(0);
                        }
                      }}
                      className={`relative flex flex-col items-center justify-center rounded-2xl p-3 border transition transform-gpu ${
                        isSelected
                          ? `bg-gradient-to-b ${item.accent} scale-[1.03] shadow-[0_0_25px_rgba(236,72,153,0.4)]`
                          : 'bg-white/[0.03] border-white/10 hover:bg-white/[0.06]'
                      }`}
                    >
                      <span className="text-3xl mb-1 drop-shadow">{item.icon}</span>
                      <span className="text-xs font-extrabold text-white line-clamp-1">
                        {item.name}
                      </span>
                      <span className="text-[9px] font-semibold text-white/50 mb-1">
                        {item.tagline}
                      </span>
                      <div className="flex items-center gap-1 rounded-full bg-black/50 px-2 py-0.5 text-[10px] font-black text-amber-300">
                        <Coins className="h-3 w-3 text-amber-400" />
                        {item.coins.toLocaleString()}
                      </div>
                    </button>
                  );
                })}
              </div>

              {(() => {
                const chosen =
                  LUXURY_GIFT_CATALOG.find((g) => g.id === selectedGiftId) ||
                  LUXURY_GIFT_CATALOG[0];
                return (
                  <button
                    onClick={() => {
                      handleDrawerGiftSend(chosen);
                      if (chosen.coins >= 1000) setIsGiftDrawerOpen(false);
                    }}
                    className="relative w-full rounded-2xl bg-gradient-to-r from-pink-600 via-fuchsia-600 to-amber-500 py-3.5 text-sm font-black uppercase tracking-wider text-white shadow-[0_0_25px_rgba(236,72,153,0.5)] active:scale-95 transition flex items-center justify-center gap-2"
                  >
                    <span>
                      Send {chosen.icon} {chosen.name} • {chosen.coins.toLocaleString()} Coins
                    </span>
                    {drawerComboBadge > 1 && (
                      <span className="px-2 py-0.5 rounded-full bg-black/40 border border-amber-300/60 text-amber-300 font-black italic text-xs animate-bounce">
                        x{drawerComboBadge} COMBO!
                      </span>
                    )}
                  </button>
                );
              })()}
            </motion.div>
          </>
        )}
      </AnimatePresence>


      {/* VIEWER DRAWER MODAL */}
      <AnimatePresence>
        {showViewersDrawer && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowViewersDrawer(false)}
              className="absolute inset-0 z-[10000] bg-black/50 backdrop-blur-sm"
            />
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              className="absolute bottom-0 inset-x-0 z-[10000] rounded-t-3xl bg-[#111116] border-t border-white/10 p-5 shadow-[0_-20px_40px_rgba(0,0,0,0.8)] max-h-[80vh] flex flex-col"
            >
              <div className="flex items-center justify-between mb-4 shrink-0">
                <h3 className="text-white font-bold text-lg">Active Viewers in Live</h3>
                <button onClick={() => setShowViewersDrawer(false)} className="text-zinc-500 hover:text-white transition">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="relative mb-4 shrink-0">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
                <input
                  type="text"
                  value={viewerSearchTerm}
                  onChange={(e) => setViewerSearchTerm(e.target.value)}
                  placeholder="Search viewers..."
                  className="w-full bg-black/50 border border-white/10 rounded-xl pl-9 pr-3 py-2.5 text-sm text-white focus:outline-none focus:border-pink-500/50"
                />
              </div>
              <div className="overflow-y-auto no-scrollbar flex-1 flex flex-col gap-2">
                {/* Host always at top */}
                <div className="flex items-center justify-between p-2 rounded-xl bg-white/5">
                  <div className="flex items-center gap-3">
                    <div className="relative">
                      <img src={currentStream?.host_avatar || user.avatar_url} alt="host" className="w-10 h-10 rounded-full object-cover border border-pink-500" />
                      <div className="absolute -bottom-1 -right-1 w-3 h-3 bg-green-500 rounded-full border-2 border-[#111116]" />
                    </div>
                    <div className="flex flex-col">
                      <span className="text-white font-bold text-sm flex items-center gap-1">
                        @{currentStream?.host_username || user.username}
                        <span className="text-[9px] bg-pink-500 text-white px-1.5 py-0.5 rounded-sm font-black uppercase">Host</span>
                      </span>
                    </div>
                  </div>
                </div>
                {/* Viewers list logic (dummy mapping over a custom hook we will write above) */}
                {/* We'll handle this purely in React using LiveKit Participants */}
                <DrawerViewerList searchTerm={viewerSearchTerm} onViewerClick={(v) => { if (role === 'host') setSelectedViewerForAction({ userId: v.identity.replace('viewer__', '').split('__')[0], username: v.name || v.identity.replace('viewer__', '').split('__')[1] || v.identity.replace('viewer_', '').split('_')[0], avatar: undefined }); setShowViewersDrawer(false); }} hostId={currentStream?.host_id || user.id} activeParticipants={activeParticipants} />
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* 8. CINEMATIC STREAM END EXPERIENCE */}
      <AnimatePresence>
        {stage === 'ended' && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.5, ease: 'easeOut' }}
            className="fixed inset-0 z-[100] flex items-center justify-center p-5 bg-black/85 backdrop-blur-sm animate-in fade-in duration-500"
          >
            <div className="relative w-full max-w-sm rounded-[28px] bg-gradient-to-b from-[#16161a] via-[#0d0d10] to-[#070709] border border-amber-500/25 p-7 shadow-[0_25px_80px_rgba(0,0,0,0.95),0_0_50px_rgba(245,158,11,0.12)] overflow-hidden">
              <div className="absolute -top-20 left-1/2 -translate-x-1/2 w-56 h-28 bg-amber-500/20 blur-3xl pointer-events-none" />

              <div className="flex flex-col items-center">
                <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-amber-500/10 border border-amber-400/30 text-amber-300 text-[11px] font-bold tracking-[0.2em] uppercase mb-5">
                  Broadcast Concluded
                </div>

                <img
                  src={currentStream?.host_avatar || user.avatar_url}
                  alt="Host"
                  className="w-20 h-20 rounded-full object-cover ring-2 ring-amber-400 shadow-[0_0_30px_rgba(245,158,11,0.35)]"
                />

                <h3 className="text-xl font-bold text-white mt-3">
                  {currentStream?.host_username || user.username}
                </h3>

                <p className="text-xs text-zinc-400 mt-1">Ended at {endedAtFormatted}</p>
              </div>

              <div className="grid grid-cols-2 gap-3 my-6">
                <div className="rounded-2xl bg-white/[0.03] border border-white/[0.08] p-4 flex flex-col items-center justify-center">
                  <Clock className="w-5 h-5 text-amber-500 mb-2" />
                  <span className="text-xl font-mono text-white tracking-wider">
                    {finalDurationSeconds > 0
                      ? formatStreamDuration(finalDurationSeconds)
                      : finalDurationRef.current &&
                        finalDurationRef.current !== '00:00' &&
                        finalDurationRef.current !== '0:00'
                      ? finalDurationRef.current
                      : '00:01'}
                  </span>
                  <span className="text-[9px] font-bold tracking-[0.15em] text-white/50 mt-1">
                    DURATION
                  </span>
                </div>

                <div className="rounded-2xl bg-white/[0.03] border border-white/[0.08] p-4 flex flex-col items-center justify-center">
                  <Users className="w-5 h-5 text-emerald-400 mb-2" />
                  <span className="text-xl font-bold text-white">{peakViewers}</span>
                  <span className="text-[9px] font-bold tracking-[0.15em] text-white/50 mt-1">
                    PEAK VIEWERS
                  </span>
                </div>

                <div className="rounded-2xl bg-white/[0.03] border border-white/[0.08] p-4 flex flex-col items-center justify-center">
                  <div className="flex gap-4">
                    <div className="flex flex-col items-center">
                      <Heart className="w-5 h-5 text-pink-500 mb-2 fill-pink-500" />
                      <span className="text-xl font-bold text-white">
                        {likeCount.toLocaleString()}
                      </span>
                      <span className="text-[9px] font-bold tracking-[0.15em] text-white/50 mt-1">
                        LIKES
                      </span>
                    </div>
                    <div className="flex flex-col items-center">
                      <Diamond className="w-5 h-5 text-amber-400 mb-2" />
                      <span className="text-xl font-bold text-white">
                        {(currentStream?.total_coins_earned || 0).toLocaleString()}
                      </span>
                      <span className="text-[9px] font-bold tracking-[0.15em] text-white/50 mt-1">
                        DIAMONDS
                      </span>
                    </div>
                  </div>
                </div>

                <div className="rounded-2xl bg-white/[0.03] border border-white/[0.08] p-4 flex flex-col items-center justify-center">
                  <Check className="w-5 h-5 text-purple-400 mb-2" />
                  <span className="text-[13px] font-bold text-white">COMPLETED</span>
                  <span className="text-[9px] font-bold tracking-[0.15em] text-white/50 mt-1">
                    STATUS
                  </span>
                </div>
              </div>

              <button
                onClick={() => {
                  setLivekitToken('');
                  setCurrentStream(null);
                  setCurrentStreamDbId(null);
                  setStage('lobby');
                }}
                className="w-full py-4 rounded-2xl bg-gradient-to-r from-amber-400 via-yellow-500 to-amber-600 text-black font-extrabold text-sm tracking-wider uppercase shadow-[0_0_30px_rgba(245,158,11,0.4)] hover:brightness-110 active:scale-[0.98] transition-all"
              >
                Return to Live Arena
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* PHASE 4: ADMIN BEAMED STREAMER WARNING BANNER */}
      {adminStreamerWarning && (
        <div className="fixed top-4 left-4 right-4 z-[250] flex justify-center pointer-events-none">
          <div className="pointer-events-auto max-w-lg w-full bg-gradient-to-r from-red-900/95 via-amber-900/95 to-red-900/95 border-2 border-amber-400 rounded-2xl p-4 shadow-[0_0_50px_rgba(245,158,11,0.5)] flex items-start justify-between gap-3">
            <div className="text-left">
              <div className="text-[10px] font-black uppercase tracking-widest text-amber-300 mb-0.5">
                ⚠️ Official Admin Broadcast Warning
              </div>
              <p className="text-xs sm:text-sm font-bold text-white leading-snug">
                {adminStreamerWarning}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setAdminStreamerWarning(null)}
              className="px-2.5 py-1 rounded-lg bg-black/40 hover:bg-black/60 text-xs font-bold text-amber-200 shrink-0"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* PHASE 4: WATCHING LIVE STREAM PAYWALL OVERLAY (10 COINS) */}
      {renderStreamUnlockModal()}
    </div>,
    document.body
  );
}
