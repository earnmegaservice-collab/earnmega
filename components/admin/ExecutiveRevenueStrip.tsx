'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { RefreshCw, TrendingUp, Users, Wallet, Briefcase, AlertTriangle } from 'lucide-react';
import { authFetch } from '@/utils/authFetch';

interface OverviewData {
  todayTotalGhs: number;
  allTimeTotalGhs: number;
  pillars: {
    pillar1: { today: number; total: number };
    pillar2: { today: number; total: number };
    pillar3: { today: number; total: number };
    pillar4: { today: number; total: number };
  };
  onlineRealUsers: number;
  pendingWithdrawalsCount: number;
  pendingWithdrawalsGhs: number;
  flaggedWithdrawalsCount: number;
  pendingServiceBookings: number;
  updatedAt?: string;
}

const fmtGhs = (n: number) =>
  `GH₵ ${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function ExecutiveRevenueStrip({ onOpenFraudShield }: { onOpenFraudShield?: () => void }) {
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/admin/overview');
      const json = await res.json().catch(() => ({}));
      if (res.ok && json?.success) {
        setData(json);
      }
    } catch {
      // silent fallback
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 60000);
    return () => window.clearInterval(timer);
  }, [load]);

  const pillars = data?.pillars || {
    pillar1: { today: 0, total: 0 },
    pillar2: { today: 0, total: 0 },
    pillar3: { today: 0, total: 0 },
    pillar4: { today: 0, total: 0 },
  };

  return (
    <section className="rounded-2xl border border-amber-500/25 bg-gradient-to-br from-[#0F1016] via-[#0A0B10] to-[#0E1210] p-3.5 sm:p-4 space-y-3 shadow-xl">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <TrendingUp className="w-4 h-4 text-amber-400" />
          <h2 className="text-xs sm:text-sm font-black uppercase tracking-wider text-amber-200">
            Executive Revenue &amp; Pillar Command Strip
          </h2>
          {Boolean(data?.flaggedWithdrawalsCount) && (
            <button
              type="button"
              onClick={onOpenFraudShield}
              className="inline-flex items-center gap-1 rounded-full bg-rose-600/25 border border-rose-400/60 px-2.5 py-0.5 text-[10px] font-black text-rose-200 animate-pulse cursor-pointer"
            >
              <AlertTriangle className="w-3 h-3" />
              {data?.flaggedWithdrawalsCount} Flagged Withdrawal
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 px-2.5 py-1 text-[11px] font-bold text-zinc-300 cursor-pointer"
        >
          <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin text-amber-400' : ''}`} />
          Refresh
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-6 gap-2.5">
        <div className="col-span-2 lg:col-span-2 rounded-xl border border-amber-400/30 bg-amber-500/[0.07] p-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
            Verified Revenue (Today / All-Time)
          </p>
          <div className="mt-1 flex items-baseline gap-2 flex-wrap">
            <span className="text-lg sm:text-xl font-black text-white tabular-nums">
              {fmtGhs(data?.todayTotalGhs || 0)}
            </span>
            <span className="text-[11px] font-bold text-amber-200/80 tabular-nums">
              / {fmtGhs(data?.allTimeTotalGhs || 0)}
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.05] p-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1">
            <Users className="w-3 h-3" /> Real Users Online
          </p>
          <p className="mt-1 text-lg font-black text-white tabular-nums">
            {data?.onlineRealUsers ?? '—'}
          </p>
        </div>

        <div className="rounded-xl border border-rose-500/25 bg-rose-500/[0.06] p-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-rose-300 flex items-center gap-1">
            <Wallet className="w-3 h-3" /> Pending Payouts
          </p>
          <p className="mt-1 text-sm sm:text-base font-black text-white tabular-nums">
            {data?.pendingWithdrawalsCount ?? 0}{' '}
            <span className="text-[11px] font-bold text-rose-200">
              ({fmtGhs(data?.pendingWithdrawalsGhs || 0)})
            </span>
          </p>
        </div>

        <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/[0.05] p-3 col-span-2 lg:col-span-2">
          <p className="text-[10px] font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-1">
            <Briefcase className="w-3 h-3" /> Pending Service Bookings
          </p>
          <p className="mt-1 text-lg font-black text-white tabular-nums">
            {data?.pendingServiceBookings ?? 0}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        {[
          { label: 'Pillar 1 · Chat & Coins', p: pillars.pillar1, color: 'text-amber-300' },
          { label: 'Pillar 2 · Affiliate Hub', p: pillars.pillar2, color: 'text-emerald-300' },
          { label: 'Pillar 3 · HorPal AI', p: pillars.pillar3, color: 'text-cyan-300' },
          { label: 'Pillar 4 · Services', p: pillars.pillar4, color: 'text-purple-300' },
        ].map((item) => (
          <div
            key={item.label}
            className="rounded-xl border border-white/10 bg-black/35 px-3 py-2 flex items-center justify-between gap-2"
          >
            <div className="min-w-0">
              <p className={`text-[10px] font-extrabold uppercase truncate ${item.color}`}>
                {item.label}
              </p>
              <p className="text-xs font-black text-white tabular-nums">
                {fmtGhs(item.p.total)}
              </p>
            </div>
            <span className="text-[10px] font-bold text-zinc-400 whitespace-nowrap tabular-nums">
              +{fmtGhs(item.p.today)} today
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}
