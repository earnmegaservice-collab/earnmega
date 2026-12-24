'use client';

import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Lock, Unlock, MapPin, ShieldCheck, Loader2 } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { authFetch } from '../../utils/authFetch';
import { useWallet } from '../../context/WalletContext';

interface LiveSpatialRadarCardProps {
  profile: any;
  isSelf?: boolean;
}

const DEFAULT_UNLOCK_COST = 10;

interface LocationStatus {
  loading: boolean;
  locked: boolean;
  available: boolean;
  reason: 'MINOR_BLOCKED' | 'LOCATION_UNAVAILABLE' | string | null;
  revealedLocation: string | null;
  cost: number;
}

/**
 * Strictly server-gated Coin-Gated Location Find card.
 * ZERO city, region, neighborhood, GPS coordinate, or fallback copy is ever rendered
 * before the server verifies payment in `public.location_unlocks`.
 */
export function LiveSpatialRadarCard({ profile, isSelf = false }: LiveSpatialRadarCardProps) {
  const { openCoinStore, refreshWallet } = useWallet();
  const targetId: string | undefined = profile?.id;

  const [status, setStatus] = useState<LocationStatus>(() => {
    if (profile?.location_locked === false && profile?.revealed_location) {
      return {
        loading: false,
        locked: false,
        available: true,
        reason: null,
        revealedLocation: String(profile.revealed_location),
        cost: DEFAULT_UNLOCK_COST,
      };
    }
    return {
      loading: Boolean(targetId),
      locked: true,
      available: false,
      reason: null,
      revealedLocation: null,
      cost: DEFAULT_UNLOCK_COST,
    };
  });
  const [isUnlocking, setIsUnlocking] = useState(false);

  useEffect(() => {
    if (!targetId) {
      setStatus((prev) => ({ ...prev, loading: false }));
      return;
    }

    if (!isSelf && profile?.location_locked === false && profile?.revealed_location) {
      setStatus({
        loading: false,
        locked: false,
        available: true,
        reason: null,
        revealedLocation: String(profile.revealed_location),
        cost: DEFAULT_UNLOCK_COST,
      });
      return;
    }

    let active = true;
    (async () => {
      setStatus((prev) => ({ ...prev, loading: true }));
      try {
        const res = await authFetch(
          `/api/pillar1/unlock-location?targetId=${encodeURIComponent(targetId)}`
        );
        const data = await res.json().catch(() => null);
        if (!active) return;

        if (!res.ok || !data?.success) {
          setStatus({
            loading: false,
            locked: true,
            available: false,
            reason: data?.code || 'LOCATION_UNAVAILABLE',
            revealedLocation: null,
            cost: DEFAULT_UNLOCK_COST,
          });
          return;
        }

        if (data.is_self) {
          setStatus({
            loading: false,
            locked: false,
            available: Boolean(data.revealed_location),
            reason: data.viewer_tier === 'teen' ? 'MINOR_BLOCKED' : null,
            revealedLocation: data.revealed_location || data.country_label || null,
            cost: Number(data.cost || DEFAULT_UNLOCK_COST),
          });
          return;
        }

        setStatus({
          loading: false,
          locked: data.location_locked !== false,
          available: Boolean(data.available),
          reason: data.reason || null,
          revealedLocation: data.location_locked === false ? data.revealed_location || null : null,
          cost: Number(data.cost || DEFAULT_UNLOCK_COST),
        });
      } catch {
        if (active) {
          setStatus({
            loading: false,
            locked: true,
            available: false,
            reason: 'LOCATION_UNAVAILABLE',
            revealedLocation: null,
            cost: DEFAULT_UNLOCK_COST,
          });
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [targetId, isSelf, profile?.location_locked, profile?.revealed_location]);

  const handleUnlock = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!targetId || isUnlocking || !status.available) return;

    setIsUnlocking(true);
    try {
      const res = await authFetch('/api/pillar1/unlock-location', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetId }),
      });
      const data = await res.json().catch(() => null);

      if (res.status === 402 || data?.code === 'INSUFFICIENT_COINS') {
        openCoinStore({
          initialTab: 'BUY_COINS',
          bannerMessage: `Top up coins to unlock approximate location (${status.cost} Coins).`,
        });
        return;
      }

      if (!res.ok || !data?.success) {
        toast.error(data?.error || 'Could not unlock location.');
        if (data?.code === 'LOCATION_UNAVAILABLE') {
          setStatus((prev) => ({ ...prev, available: false, reason: 'LOCATION_UNAVAILABLE' }));
        }
        return;
      }

      setStatus({
        loading: false,
        locked: false,
        available: true,
        reason: null,
        revealedLocation: data.revealed_location || null,
        cost: status.cost,
      });

      if (!data.already_unlocked && Number(data.charged || 0) > 0) {
        toast.success('Approximate location unlocked!');
        await refreshWallet();
      }
    } catch {
      toast.error('Network error while unlocking location.');
    } finally {
      setIsUnlocking(false);
    }
  };

  if (!targetId) return null;

  return (
    <div className="relative rounded-3xl p-[1px] bg-gradient-to-br from-emerald-500/35 via-white/10 to-cyan-500/25 overflow-hidden shadow-xl">
      <div className="bg-[#09090d]/95 rounded-[23px] p-4 sm:p-5 backdrop-blur-2xl">
        <AnimatePresence mode="wait">
          {status.loading ? (
            <motion.div
              key="loading"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="flex items-center gap-3 text-xs text-neutral-400 py-2"
            >
              <Loader2 size={16} className="animate-spin text-emerald-400" />
              <span>Checking location availability...</span>
            </motion.div>
          ) : isSelf ? (
            <motion.div
              key="self"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="flex items-start gap-3"
            >
              <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
                <MapPin size={18} className="text-emerald-300" />
              </div>
              <div className="text-left">
                <p className="text-[10px] font-black uppercase tracking-widest text-emerald-400">
                  Your Auto-Detected Area
                </p>
                <p className="text-sm font-bold text-white mt-0.5">
                  {status.revealedLocation || 'Auto-detecting on next sync'}
                </p>
                <p className="text-[11px] text-neutral-400 mt-1">
                  {status.reason === 'MINOR_BLOCKED'
                    ? 'Protected for 13–17 Safe-Space accounts. Others never see your city.'
                    : 'Only approximate area is ever shared if Location Find is enabled.'}
                </p>
              </div>
            </motion.div>
          ) : status.reason === 'MINOR_BLOCKED' ? (
            <motion.div
              key="minor"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="flex items-center gap-3 text-left"
            >
              <div className="w-10 h-10 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
                <ShieldCheck size={18} className="text-amber-300" />
              </div>
              <div>
                <p className="text-xs font-bold text-amber-200">Location Protected</p>
                <p className="text-[11px] text-neutral-400">
                  Location Find is disabled for 13–17 Safe-Space accounts.
                </p>
              </div>
            </motion.div>
          ) : !status.locked && status.revealedLocation ? (
            <motion.div
              key="unlocked"
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              className="flex items-start gap-3 text-left"
            >
              <div className="w-11 h-11 rounded-2xl bg-emerald-500/20 border border-emerald-400/60 flex items-center justify-center shrink-0 shadow-[0_0_15px_rgba(16,185,129,0.35)]">
                <MapPin size={20} className="text-emerald-300" />
              </div>
              <div>
                <div className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-emerald-400 mb-0.5">
                  <Unlock size={11} />
                  <span>Approximate Area Unlocked</span>
                </div>
                <h4 className="text-base font-black text-white leading-tight">
                  {status.revealedLocation}
                </h4>
                <p className="text-[11px] text-neutral-400 mt-1">
                  Approximate city/region only — exact GPS coordinates are never stored or shared.
                </p>
              </div>
            </motion.div>
          ) : !status.available ? (
            <motion.div
              key="unavailable"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="flex items-center gap-3 text-left"
            >
              <div className="w-10 h-10 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center shrink-0">
                <Lock size={18} className="text-neutral-400" />
              </div>
              <div>
                <p className="text-xs font-bold text-neutral-200">Location unavailable</p>
                <p className="text-[11px] text-neutral-500">
                  This user has not enabled approximate location sharing. No coins will be charged.
                </p>
              </div>
            </motion.div>
          ) : (
            <motion.div key="locked" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-3 text-left">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-white/5 border border-white/15 flex items-center justify-center shrink-0">
                  <Lock size={18} className="text-amber-300" />
                </div>
                <div>
                  <p className="text-sm font-black text-white">
                    🔒 Location Hidden — Unlock with Coins
                  </p>
                  <p className="text-[11px] text-neutral-400">
                    Reveals approximate city &amp; region only (never exact address or GPS).
                  </p>
                </div>
              </div>
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                disabled={isUnlocking}
                onClick={handleUnlock}
                className="w-full py-3 rounded-2xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-black font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg disabled:opacity-60"
              >
                {isUnlocking ? (
                  <>
                    <Loader2 size={14} className="animate-spin" />
                    <span>Unlocking...</span>
                  </>
                ) : (
                  <>
                    <Lock size={14} strokeWidth={2.5} />
                    <span>Unlock Approximate Area ({status.cost} Coins)</span>
                  </>
                )}
              </motion.button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

export default LiveSpatialRadarCard;
