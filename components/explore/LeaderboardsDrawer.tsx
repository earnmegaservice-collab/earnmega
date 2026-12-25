'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Trophy, Flame, Star, Crown, BadgeCheck, Clock, Loader2 } from 'lucide-react';
import { authFetch } from '@/utils/authFetch';

type BoardTab = 'gifters' | 'streaks' | 'stars';

interface BoardEntry {
  userId: string;
  username: string;
  fullName: string;
  avatarUrl: string | null;
  countryFlag: string | null;
  isVerified: boolean;
  score: number;
  scoreLabel: string;
  rank: number;
}

interface LeaderboardsDrawerProps {
  isOpen: boolean;
  onClose: () => void;
}

function getCountdownToReset(nextResetIso?: string | null): string {
  if (!nextResetIso) return 'Resets Monday 00:00 UTC';
  const diff = new Date(nextResetIso).getTime() - Date.now();
  if (!Number.isFinite(diff) || diff <= 0) return 'Resetting soon';
  const days = Math.floor(diff / (24 * 3600 * 1000));
  const hrs = Math.floor((diff % (24 * 3600 * 1000)) / (3600 * 1000));
  return days > 0 ? `Resets in ${days}d ${hrs}h` : `Resets in ${hrs}h`;
}

function AvatarBadge({ entry, size = 'md' }: { entry: BoardEntry; size?: 'sm' | 'md' | 'lg' }) {
  const dim =
    size === 'lg' ? 'w-16 h-16 text-lg' : size === 'sm' ? 'w-9 h-9 text-xs' : 'w-12 h-12 text-sm';
  const initials = String(entry.fullName || entry.username || 'M').slice(0, 2).toUpperCase();
  if (entry.avatarUrl) {
    return (
      <img
        src={entry.avatarUrl}
        alt={entry.username}
        className={`${dim} rounded-full object-cover border-2 border-amber-400/50 bg-zinc-900 shrink-0`}
      />
    );
  }
  return (
    <div
      className={`${dim} rounded-full border-2 border-amber-400/50 bg-gradient-to-br from-amber-500/30 via-fuchsia-600/25 to-zinc-900 flex items-center justify-center font-black text-amber-100 shrink-0`}
    >
      {initials}
    </div>
  );
}

export default function LeaderboardsDrawer({ isOpen, onClose }: LeaderboardsDrawerProps) {
  const [tab, setTab] = useState<BoardTab>('gifters');
  const [loading, setLoading] = useState(false);
  const [entries, setEntries] = useState<BoardEntry[]>([]);
  const [myRank, setMyRank] = useState<BoardEntry | null>(null);
  const [nextResetIso, setNextResetIso] = useState<string | null>(null);
  const [viewerTier, setViewerTier] = useState<'teen' | 'adult'>('adult');

  const fetchBoard = useCallback(async (selectedTab: BoardTab) => {
    setLoading(true);
    try {
      const res = await authFetch(`/api/pillar1/leaderboards?tab=${selectedTab}`);
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setEntries(Array.isArray(data.entries) ? data.entries : []);
        setMyRank(data.myRank || null);
        setNextResetIso(data.nextResetIso || null);
        if (data.viewerTier === 'teen' || data.viewerTier === 'adult') {
          setViewerTier(data.viewerTier);
        }
      } else {
        setEntries([]);
      }
    } catch {
      setEntries([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    void fetchBoard(tab);
  }, [isOpen, tab, fetchBoard]);

  const top3 = entries.slice(0, 3);
  const rest = entries.slice(3);

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[2147483550] flex items-end sm:items-center justify-center">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/80 backdrop-blur-md"
          />

          <motion.div
            initial={{ opacity: 0, y: 40, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 30, scale: 0.96 }}
            transition={{ type: 'spring', damping: 26, stiffness: 280 }}
            className="relative z-10 w-full sm:max-w-lg max-h-[88dvh] flex flex-col rounded-t-[2rem] sm:rounded-[2rem] border border-amber-400/35 bg-[#08080e] text-white shadow-[0_24px_90px_rgba(0,0,0,0.92)] overflow-hidden"
          >
            {/* Header */}
            <div className="px-5 pt-5 pb-4 border-b border-white/10 space-y-3 bg-gradient-to-b from-amber-500/10 to-transparent">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <Trophy className="w-5 h-5 text-amber-300" />
                    <h3 className="text-xl font-black tracking-tight">Weekly Leaderboards</h3>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-zinc-400 mt-0.5">
                    <Clock className="w-3 h-3 text-amber-300/80" />
                    <span>{getCountdownToReset(nextResetIso)}</span>
                    <span>•</span>
                    <span className="text-emerald-300 font-semibold">
                      {viewerTier === 'teen' ? 'Teen Safe Space (13–17)' : 'Adult Network (18+)'}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close Leaderboards"
                  className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* 3 Tabs */}
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'gifters', label: 'Top Gifters', icon: Trophy },
                    { id: 'streaks', label: 'Longest Streaks', icon: Flame },
                    { id: 'stars', label: 'Rising Stars', icon: Star },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const active = tab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setTab(item.id)}
                      className={`min-h-[40px] px-2.5 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 border transition cursor-pointer ${
                        active
                          ? 'bg-gradient-to-r from-amber-400 to-yellow-500 text-black border-amber-300 shadow-[0_4px_20px_rgba(245,196,81,0.3)]'
                          : 'bg-white/5 border-white/10 text-zinc-300 hover:bg-white/10'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
              {loading ? (
                <div className="py-16 flex flex-col items-center justify-center gap-2 text-zinc-400">
                  <Loader2 className="w-7 h-7 text-amber-400 animate-spin" />
                  <span className="text-xs font-semibold">Loading weekly rankings...</span>
                </div>
              ) : entries.length === 0 ? (
                <div className="py-14 text-center space-y-2 rounded-2xl border border-white/10 bg-white/[0.02] p-6">
                  <Trophy className="w-8 h-8 text-amber-400/50 mx-auto" />
                  <p className="text-sm font-bold text-white">Fresh week — claim #1 right now!</p>
                  <p className="text-xs text-zinc-400">
                    {tab === 'gifters'
                      ? 'Send gifts in Chat or Live Arena to top this week’s board.'
                      : tab === 'streaks'
                      ? 'Keep messaging your matches daily to ignite a chat flame.'
                      : 'Check in daily and wave at members to rise on the weekly board.'}
                  </p>
                </div>
              ) : (
                <>
                  {/* Top 3 Gold / Silver / Bronze Podium Cards */}
                  <div className="grid grid-cols-3 gap-2.5 items-end pt-2">
                    {[1, 0, 2].map((podiumIdx) => {
                      const entry = top3[podiumIdx];
                      if (!entry) return <div key={podiumIdx} />;
                      const isFirst = podiumIdx === 0;
                      const isSecond = podiumIdx === 1;
                      const ringClass = isFirst
                        ? 'border-amber-400 bg-gradient-to-b from-amber-500/25 via-amber-950/20 to-zinc-950 shadow-[0_0_30px_rgba(245,196,81,0.22)] -mt-2 pb-4 pt-4'
                        : isSecond
                        ? 'border-zinc-300/60 bg-gradient-to-b from-zinc-400/15 to-zinc-950 py-3'
                        : 'border-orange-400/50 bg-gradient-to-b from-orange-500/15 to-zinc-950 py-3';
                      const medal = isFirst ? '🥇 #1' : isSecond ? '🥈 #2' : '🥉 #3';

                      return (
                        <div
                          key={entry.userId}
                          className={`rounded-2xl border px-2 text-center flex flex-col items-center gap-1.5 ${ringClass}`}
                        >
                          <span className="text-[10px] font-black uppercase tracking-wider text-amber-200 flex items-center gap-1">
                            {isFirst && <Crown className="w-3.5 h-3.5 text-amber-300" />}
                            {medal}
                          </span>
                          <AvatarBadge entry={entry} size={isFirst ? 'lg' : 'md'} />
                          <div className="w-full min-w-0">
                            <p className="text-xs font-black text-white truncate">
                              {entry.countryFlag ? `${entry.countryFlag} ` : ''}
                              {entry.fullName}
                            </p>
                            <p className="text-[10px] font-extrabold text-amber-300 truncate mt-0.5">
                              {entry.scoreLabel}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Ranks 4+ */}
                  {rest.length > 0 && (
                    <div className="space-y-2">
                      {rest.map((entry) => (
                        <div
                          key={entry.userId}
                          className="rounded-2xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="w-7 text-center font-mono text-xs font-black text-zinc-400 shrink-0">
                              #{entry.rank}
                            </span>
                            <AvatarBadge entry={entry} size="sm" />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1">
                                <span className="text-xs font-bold text-white truncate">
                                  {entry.fullName}
                                </span>
                                {entry.isVerified && (
                                  <BadgeCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                )}
                              </div>
                              <span className="text-[10px] text-zinc-400 truncate block">
                                {entry.countryFlag ? `${entry.countryFlag} ` : ''}@{entry.username}
                              </span>
                            </div>
                          </div>
                          <span className="px-2.5 py-1 rounded-full bg-amber-400/15 border border-amber-400/30 text-[11px] font-black text-amber-200 shrink-0">
                            {entry.scoreLabel}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Pinned Viewer Live Rank Footer */}
            {myRank && (
              <div className="px-5 py-3.5 border-t border-amber-400/30 bg-gradient-to-r from-amber-500/15 via-zinc-950 to-zinc-950 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="px-2.5 py-1 rounded-xl bg-amber-400 text-black font-mono text-xs font-black shrink-0">
                    #{myRank.rank}
                  </span>
                  <AvatarBadge entry={myRank} size="sm" />
                  <div className="min-w-0">
                    <p className="text-xs font-black text-white truncate">Your Live Rank</p>
                    <p className="text-[10px] text-zinc-300 truncate">@{myRank.username}</p>
                  </div>
                </div>
                <span className="text-xs font-black text-amber-300 shrink-0">
                  {myRank.scoreLabel}
                </span>
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
