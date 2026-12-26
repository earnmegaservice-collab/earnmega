'use client';

import React, { useEffect, useState } from 'react';
import { Eye, Lock, Crown, Sparkles, Hand } from 'lucide-react';
import { authFetch } from '@/utils/authFetch';
import { useWallet } from '@/context/WalletContext';

interface WhoViewedTeaserCardProps {
  onSelectVisitor: (profile: any) => void;
}

export default function WhoViewedTeaserCard({ onSelectVisitor }: WhoViewedTeaserCardProps) {
  const { isPro, isPremium, openCoinStore } = useWallet();
  const [loading, setLoading] = useState(true);
  const [isLocked, setIsLocked] = useState(!isPro && !isPremium);
  const [totalCount, setTotalCount] = useState(0);
  const [visitors, setVisitors] = useState<any[]>([]);

  useEffect(() => {
    let active = true;
    authFetch('/api/pillar1/profile-views')
      .then((r) => r.json())
      .then((data) => {
        if (!active || !data?.success) return;
        setIsLocked(Boolean(data.isLocked));
        setTotalCount(Number(data.totalCount || 0));
        setVisitors(Array.isArray(data.visitors) ? data.visitors : []);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isPro, isPremium]);

  if (loading || totalCount === 0) return null;

  return (
    <div className="rounded-2xl border border-amber-400/35 bg-gradient-to-r from-[#1A1308] via-[#130E1D] to-[#0B0C14] p-3.5 sm:p-4 space-y-3 shadow-[0_0_25px_rgba(245,196,81,0.12)]">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-full bg-amber-400/15 border border-amber-400/40 flex items-center justify-center shrink-0">
            <Eye className="w-4 h-4 text-amber-300" />
          </div>
          <div className="min-w-0">
            <div className="text-xs sm:text-sm font-black text-white truncate">
              👀 {totalCount} {totalCount === 1 ? 'person' : 'people'} viewed or waved at you recently
            </div>
            <div className="text-[11px] text-zinc-400 truncate">
              {isLocked
                ? 'Upgrade to Pro to reveal every profile and wave back instantly'
                : 'Tap any profile below to view & connect'}
            </div>
          </div>
        </div>
        {isLocked && (
          <button
            type="button"
            onClick={() =>
              openCoinStore({
                initialTab: 'UPGRADES',
                highlightedPlan: 'PRO',
                bannerMessage: `👀 ${totalCount} people viewed or waved at you! Upgrade to Pro to reveal everyone instantly.`,
              })
            }
            className="shrink-0 px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#F6E3A1] to-[#E8BD54] hover:brightness-105 text-black font-black text-[11px] inline-flex items-center gap-1 cursor-pointer shadow-md"
          >
            <Crown className="w-3.5 h-3.5" />
            Reveal
          </button>
        )}
      </div>

      {/* Horizontal Visitor Strip */}
      <div className="flex items-center gap-2.5 overflow-x-auto scrollbar-hide pb-1">
        {isLocked
          ? visitors.slice(0, 6).map((t: any) => (
              <button
                key={t.teaserId}
                type="button"
                onClick={() =>
                  openCoinStore({
                    initialTab: 'UPGRADES',
                    highlightedPlan: 'PRO',
                    bannerMessage: `👀 Reveal who viewed & waved at you by upgrading to Pro!`,
                  })
                }
                className="relative shrink-0 w-20 rounded-2xl border border-amber-400/30 bg-white/[0.04] p-2 flex flex-col items-center gap-1.5 cursor-pointer group hover:border-amber-300/60 transition"
              >
                <div className="relative w-12 h-12 rounded-full bg-gradient-to-br from-amber-500/45 via-purple-600/45 to-pink-500/45 flex items-center justify-center overflow-hidden">
                  <div className="absolute inset-0 backdrop-blur-md bg-black/30" />
                  <Lock className="w-4 h-4 text-amber-200 relative z-10 group-hover:scale-110 transition" />
                </div>
                <span className="text-[10px] font-bold text-amber-200 flex items-center gap-0.5">
                  {t.kind === 'wave' ? '👋 Waved' : '👀 Viewed'} {t.country_flag || ''}
                </span>
              </button>
            ))
          : visitors.slice(0, 12).map((v: any) => (
              <button
                key={v.id}
                type="button"
                onClick={() => onSelectVisitor(v)}
                className="shrink-0 w-24 rounded-2xl border border-white/10 hover:border-amber-400/50 bg-white/[0.04] p-2 flex flex-col items-center gap-1.5 cursor-pointer transition"
              >
                <div className="relative w-12 h-12 rounded-full overflow-hidden border border-amber-400/40 bg-zinc-900">
                  {v.avatar_url ? (
                    <img
                      src={v.avatar_url}
                      alt={v.full_name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-xs font-black text-amber-200">
                      {String(v.full_name || 'M').slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-black border border-amber-400/50 flex items-center justify-center text-[10px]">
                    {v.kind === 'wave' ? <Hand className="w-2.5 h-2.5 text-amber-300" /> : <Sparkles className="w-2.5 h-2.5 text-sky-300" />}
                  </span>
                </div>
                <div className="text-[11px] font-bold text-white truncate w-full text-center">
                  {v.full_name}
                </div>
                <div className="text-[9px] text-amber-300 font-semibold">
                  {v.kind === 'wave' ? '👋 Waved' : '👀 Viewed'} {v.country_flag || ''}
                </div>
              </button>
            ))}
      </div>
    </div>
  );
}
