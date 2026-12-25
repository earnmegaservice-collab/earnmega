'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Sparkles, X, Zap, CheckCircle2 } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { authFetch } from '@/utils/authFetch';
import type { ProfileCompletenessResult } from '@/lib/pillar1/weekUtils';

interface ProfileCompletenessBarProps {
  refreshKey?: number | string;
  onActionClick?: () => void;
  compact?: boolean;
}

export default function ProfileCompletenessBar({
  refreshKey,
  onActionClick,
  compact = false,
}: ProfileCompletenessBarProps) {
  const [data, setData] = useState<ProfileCompletenessResult | null>(null);
  const [dismissed, setDismissed] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await authFetch('/api/pillar1/completeness');
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success && json.completeness) {
        setData(json.completeness);
        if (json.spotlightJustUnlocked) {
          toast.success(
            '⚡ 100% Profile Complete! Your FREE 30-Min Explore Spotlight Boost is now LIVE!',
            { duration: 5500 }
          );
        }
      }
    } catch {
      /* non-fatal */
    }
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const hid = sessionStorage.getItem('horpal_completeness_dismissed');
      if (hid === '1') setDismissed(true);
    }
    void load();
  }, [load, refreshKey]);

  if (!data || dismissed) return null;

  // When 100% complete and spotlight is active, show a slim glowing Spotlight Active pill!
  if (data.isComplete) {
    if (!data.spotlightActive) return null;
    const minsLeft = data.spotlightUntil
      ? Math.max(1, Math.ceil((new Date(data.spotlightUntil).getTime() - Date.now()) / 60000))
      : 30;
    return (
      <div className="rounded-2xl border border-amber-400/50 bg-gradient-to-r from-amber-500/20 via-yellow-500/10 to-emerald-500/15 px-4 py-2.5 flex items-center justify-between gap-3 shadow-[0_0_25px_rgba(245,196,81,0.18)]">
        <div className="flex items-center gap-2 min-w-0">
          <Zap className="w-4 h-4 text-amber-300 fill-amber-300 shrink-0 animate-pulse" />
          <span className="text-xs font-black text-amber-100 truncate">
            ⚡ Spotlight Boost Active — Featured at the top of Explore &amp; Find ({minsLeft}m left)
          </span>
        </div>
        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
      </div>
    );
  }

  return (
    <div
      className={`rounded-2xl border border-amber-400/35 bg-gradient-to-r from-amber-500/12 via-zinc-950/95 to-zinc-950/95 ${
        compact ? 'px-3.5 py-2.5' : 'px-4 py-3.5'
      } space-y-2 shadow-[0_8px_28px_rgba(0,0,0,0.5)]`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="w-4 h-4 text-amber-300 shrink-0" />
          <p className="text-xs font-bold text-amber-100 leading-snug">
            Profile <span className="font-black text-amber-300">{data.percent}%</span> complete — finish to unlock a{' '}
            <span className="text-emerald-300 font-black">FREE 30-Min Spotlight Boost!</span>
          </p>
        </div>
        <button
          type="button"
          aria-label="Dismiss completeness bar"
          onClick={() => {
            setDismissed(true);
            try {
              sessionStorage.setItem('horpal_completeness_dismissed', '1');
            } catch {}
          }}
          className="p-1 rounded-full text-zinc-400 hover:text-white hover:bg-white/10 shrink-0 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Progress Track */}
      <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
        <div
          className="h-full rounded-full bg-gradient-to-r from-amber-400 via-yellow-300 to-emerald-400 transition-all duration-500"
          style={{ width: `${Math.max(8, Math.min(100, data.percent))}%` }}
        />
      </div>

      {/* Missing items */}
      {data.missing.length > 0 && (
        <div className="flex items-center justify-between gap-2 flex-wrap pt-0.5">
          <div className="flex items-center gap-1.5 flex-wrap">
            {data.missing.slice(0, 4).map((m) => (
              <span
                key={m.key}
                className="px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-[10px] font-bold text-zinc-300"
              >
                + {m.label}
              </span>
            ))}
          </div>
          {onActionClick && (
            <button
              type="button"
              onClick={onActionClick}
              className="px-3 py-1 rounded-full bg-amber-400 hover:bg-amber-300 text-black text-[10px] font-black uppercase tracking-wider shrink-0 cursor-pointer"
            >
              Complete Now
            </button>
          )}
        </div>
      )}
    </div>
  );
}
