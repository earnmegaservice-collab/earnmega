import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Compass } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { authFetch } from '../../utils/authFetch';

export interface DiscoveredUser {
  id: string;
  username: string;
  name?: string;
  full_name?: string;
  avatar_url?: string;
  bio?: string;
  age?: number;
  country?: string;
  country_name?: string;
  country_flag?: string;
  is_verified?: boolean;
  is_face_verified?: boolean;
  is_vip?: boolean;
  is_premium?: boolean;
  subscription_tier?: string;
  profile_images?: string[];
  profile_photos?: string[];
  publicImages?: string[];
  matchedKeyword?: string;
  [key: string]: any;
}

interface DiscoveryRadarProps {
  onMatchFound: (user: DiscoveredUser) => void;
}

export default function DiscoveryRadar({ onMatchFound }: DiscoveryRadarProps) {
  const { user } = useAuth();
  const [dataFetched, setDataFetched] = useState(false);
  const [noMatches, setNoMatches] = useState(false);
  const [discoveredUser, setDiscoveredUser] = useState<DiscoveredUser | null>(null);

  useEffect(() => {
    let isMounted = true;

    async function fetchDiscoveryData() {
      if (!user) return;
      try {
        const res = await authFetch('/api/pillar1/explore?limit=15');
        const json = await res.json().catch(() => null);
        const list: any[] = res.ok && json?.success && Array.isArray(json.profiles) ? json.profiles : [];

        if (list.length === 0) {
          if (isMounted) {
            setNoMatches(true);
            setDataFetched(true);
          }
          return;
        }

        const matched = list[Math.floor(Math.random() * list.length)];
        const userFound: DiscoveredUser = {
          ...matched,
          username: matched.username || matched.full_name || matched.name || 'User',
          country: matched.country_name || undefined,
          matchedKeyword:
            Array.isArray(matched.interests) && matched.interests.length > 0
              ? matched.interests[0]
              : undefined,
        };

        if (isMounted) {
          setDiscoveredUser(userFound);
          setDataFetched(true);
        }
      } catch (err) {
        console.error('[DiscoveryRadar] fetch error:', err);
        if (isMounted) {
          setNoMatches(true);
          setDataFetched(true);
        }
      }
    }

    void fetchDiscoveryData();

    return () => {
      isMounted = false;
    };
  }, [user]);

  useEffect(() => {
    let isMounted = true;
    if (dataFetched && discoveredUser) {
      const timer = setTimeout(() => {
        if (!isMounted) return;
        if (typeof navigator !== 'undefined' && navigator.vibrate) {
          navigator.vibrate([50, 100, 50]);
        }
        onMatchFound(discoveredUser);
      }, 1500);
      return () => {
        isMounted = false;
        clearTimeout(timer);
      };
    }
    return () => {
      isMounted = false;
    };
  }, [dataFetched, discoveredUser, onMatchFound]);

  if (noMatches) {
    return (
      <div className="fixed inset-0 flex items-center justify-center bg-black p-6 text-center z-0">
        <div className="max-w-xs rounded-3xl border border-white/10 bg-zinc-950/90 p-6 space-y-3">
          <Compass className="w-10 h-10 text-emerald-400 mx-auto" />
          <h3 className="text-lg font-black text-white">No matches right now</h3>
          <p className="text-xs text-neutral-400 leading-relaxed">
            Try widening your age range or expanding to Region / Worldwide in Settings.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 flex items-center justify-center bg-black overflow-hidden z-0">
      {/* Pulsing Sonar Rings */}
      <motion.div
        animate={{ scale: [1, 2.5], opacity: [0.8, 0] }}
        transition={{ duration: 3, repeat: Infinity, ease: 'easeOut' }}
        className="absolute w-40 h-40 rounded-full border border-fuchsia-500/50"
      />
      <motion.div
        animate={{ scale: [1, 3.5], opacity: [0.5, 0] }}
        transition={{ duration: 3, delay: 1, repeat: Infinity, ease: 'easeOut' }}
        className="absolute w-40 h-40 rounded-full border border-purple-500/30"
      />

      {/* Rotating Scanner Sweep */}
      <motion.div
        animate={{ rotate: 360 }}
        transition={{ duration: 2, repeat: Infinity, ease: 'linear' }}
        className="absolute w-[200vw] h-[200vw] bg-[conic-gradient(from_0deg,_transparent_70%,_rgba(192,38,211,0.4)_100%)] rounded-full mix-blend-screen"
      />

      <div className="relative z-10 flex flex-col items-center">
        <div className="w-20 h-20 rounded-full bg-gradient-to-br from-fuchsia-600 to-purple-900 flex items-center justify-center shadow-[0_0_50px_rgba(192,38,211,0.6)] border-[3px] border-white/20 animate-pulse">
          <Compass className="text-white" size={32} />
        </div>
        <span className="mt-6 text-fuchsia-300 text-xs font-black tracking-[0.4em] uppercase animate-pulse">
          Scanning Global Network...
        </span>
      </div>
    </div>
  );
}
