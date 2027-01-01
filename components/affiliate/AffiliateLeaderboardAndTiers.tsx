'use client';

import React, { useEffect, useState } from 'react';
import { Trophy, Share2, Download, Copy, Sparkles } from 'lucide-react';
import toast from 'react-hot-toast';
import { authFetch } from '@/utils/authFetch';

export function AffiliateLeaderboardAndTiers() {
  const [leaderboard, setLeaderboard] = useState<any[]>([]);
  const [myStats, setMyStats] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    authFetch('/api/affiliate/leaderboard')
      .then((r) => r.json())
      .then((json) => {
        if (!active) return;
        if (json?.success) {
          setLeaderboard(json.leaderboard || []);
          setMyStats(json.myStats || null);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const downloadAchievementCard = () => {
    if (!myStats) return;
    const canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = 1080;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Dark obsidian + gold gradient background
    const grad = ctx.createLinearGradient(0, 0, 1080, 1080);
    grad.addColorStop(0, '#07080D');
    grad.addColorStop(0.5, '#141008');
    grad.addColorStop(1, '#050507');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1080, 1080);

    // Gold border frame
    ctx.strokeStyle = '#E8BD54';
    ctx.lineWidth = 10;
    ctx.strokeRect(48, 48, 984, 984);

    ctx.fillStyle = '#F6E3A1';
    ctx.font = 'bold 34px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('HORPAL VERIFIED PARTNER', 540, 175);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 74px Arial, sans-serif';
    ctx.fillText(myStats.tier?.badge || 'Partner', 540, 380);

    ctx.fillStyle = '#E8BD54';
    ctx.font = 'bold 120px Arial, sans-serif';
    ctx.fillText(`${myStats.verifiedSales}`, 540, 560);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = 'bold 40px Arial, sans-serif';
    ctx.fillText('VERIFIED SALES COMPLETED', 540, 625);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 52px Arial, sans-serif';
    ctx.fillText(myStats.handle || '@partner', 540, 760);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '32px Arial, sans-serif';
    ctx.fillText(
      myStats.rank ? `Global Rank #${myStats.rank}` : 'Rising Global Partner',
      540,
      825
    );

    ctx.fillStyle = '#E8BD54';
    ctx.font = 'bold 28px Arial, sans-serif';
    ctx.fillText('www.horpal.com', 540, 955);

    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `horpal-partner-card-${String(myStats.handle || 'badge').replace('@', '')}.png`;
    a.click();
    toast.success('Achievement Card PNG downloaded!');
  };

  const copyShareCaption = () => {
    const text = `Proud to hit ${myStats?.tier?.label || 'Partner'} Tier with ${myStats?.verifiedSales || 0} verified sales on HorPal! 🔥 Shop my curated digital vault: https://www.horpal.com/shop/${encodeURIComponent(myStats?.handle || '')}`;
    navigator.clipboard.writeText(text);
    toast.success('WhatsApp Status / TikTok caption copied!');
  };

  return (
    <div className="rounded-3xl border border-amber-500/35 bg-[#0B0C12] p-5 sm:p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-400/50 flex items-center justify-center">
            <Trophy className="w-5 h-5 text-amber-300" />
          </div>
          <div>
            <h3 className="text-base sm:text-lg font-black text-white">
              🏆 Live Affiliate Leaderboard &amp; Tier System
            </h3>
            <p className="text-xs text-zinc-400">
              Bronze (0+) → Silver (3+) → Gold (10+) → Diamond VIP (25+) • 100% Real Verified Sales
            </p>
          </div>
        </div>
      </div>

      {/* Logged-in Affiliate Tier Progress + Shareable Card */}
      {myStats && (
        <div className="rounded-2xl border border-amber-400/40 bg-gradient-to-br from-amber-500/10 via-black/40 to-emerald-500/10 p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className={`rounded-full border px-3 py-1 text-xs font-black ${myStats.tier?.colorClass || ''}`}>
                {myStats.tier?.badge}
              </span>
              <span className="text-xs font-bold text-white">
                {myStats.verifiedSales} Verified Sales
              </span>
              {myStats.rank && (
                <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-black text-amber-300">
                  Rank #{myStats.rank}
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={downloadAchievementCard}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#F6E3A1] to-[#D4A644] px-3 py-1.5 text-[11px] font-black text-black cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Achievement Card
              </button>
              <button
                type="button"
                onClick={copyShareCaption}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 px-3 py-1.5 text-[11px] font-bold text-emerald-200 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" /> Copy Status Caption
              </button>
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-[11px] font-bold text-zinc-300">
              <span className="flex items-center gap-1">
                <Sparkles className="w-3 h-3 text-amber-400" />
                {myStats.tier?.nextTierLabel
                  ? `Progress to ${myStats.tier.nextTierLabel} (${myStats.verifiedSales} / ${myStats.tier.nextTierTarget} sales)`
                  : 'Maximum Diamond VIP Tier Unlocked!'}
              </span>
              <span className="text-amber-300">{myStats.tier?.progressPct || 0}%</span>
            </div>
            <div className="h-2.5 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-amber-400 to-emerald-400 transition-all"
                style={{ width: `${myStats.tier?.progressPct || 0}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Top 10 Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="border-b border-white/10 text-[10px] font-black uppercase text-zinc-400">
              <th className="py-2 px-3">Rank</th>
              <th className="py-2 px-3">Partner</th>
              <th className="py-2 px-3">Country</th>
              <th className="py-2 px-3">Tier</th>
              <th className="py-2 px-3 text-right">Verified Sales</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {leaderboard.map((row) => (
              <tr key={`${row.rank}-${row.handle}`} className={row.isMe ? 'bg-amber-500/10' : ''}>
                <td className="py-2.5 px-3 font-black text-amber-300">
                  {row.rank === 1 ? '🥇' : row.rank === 2 ? '🥈' : row.rank === 3 ? '🥉' : `#${row.rank}`}
                </td>
                <td className="py-2.5 px-3 font-bold text-white">
                  {row.handle} {row.isMe && <span className="text-[10px] text-amber-300">(You)</span>}
                </td>
                <td className="py-2.5 px-3 text-zinc-400 font-semibold">{row.country}</td>
                <td className="py-2.5 px-3">
                  <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold text-zinc-100">
                    {row.tierBadge}
                  </span>
                </td>
                <td className="py-2.5 px-3 text-right font-black text-emerald-300 tabular-nums">
                  {row.verifiedSales}
                </td>
              </tr>
            ))}
            {!loading && leaderboard.length === 0 && (
              <tr>
                <td colSpan={5} className="py-8 text-center text-zinc-500">
                  <Share2 className="w-5 h-5 mx-auto mb-1 text-zinc-600" />
                  Make your first verified sale to claim the #1 spot on the live leaderboard!
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
