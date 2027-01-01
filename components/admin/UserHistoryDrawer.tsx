'use client';

import React, { useEffect, useState } from 'react';
import { X, Loader2, History, CreditCard, Coins, Wallet, GraduationCap, ShieldAlert, LogIn } from 'lucide-react';
import { authFetch } from '@/utils/authFetch';

type TabKey = 'timeline' | 'payments' | 'commissions' | 'adjustments' | 'withdrawals' | 'courses' | 'audit';

export function UserHistoryDrawer({
  userId,
  userLabel,
  onClose,
}: {
  userId: string | null;
  userLabel?: string;
  onClose: () => void;
}) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<TabKey>('timeline');

  useEffect(() => {
    if (!userId) return;
    let active = true;
    setLoading(true);
    setTab('timeline');
    authFetch(`/api/admin/users/${encodeURIComponent(userId)}/history`)
      .then((r) => r.json())
      .then((json) => {
        if (active && json?.success) setData(json);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [userId]);

  if (!userId) return null;

  const prof = data?.profile;

  return (
    <div className="fixed inset-0 z-[9990] flex justify-end bg-black/75 backdrop-blur-sm">
      <div className="w-full max-w-2xl h-full bg-[#0A0B10] border-l border-amber-500/30 flex flex-col shadow-2xl">
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-base font-black text-white flex items-center gap-2 truncate">
              <History className="w-4 h-4 text-amber-400 shrink-0" />
              User Activity &amp; Money Ledger
            </h3>
            <p className="text-xs text-zinc-400 truncate">
              {prof?.full_name || prof?.username || userLabel || userId} • {prof?.email || '—'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-center text-zinc-300 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {loading ? (
          <div className="flex-1 flex items-center justify-center text-zinc-400 gap-2 text-sm">
            <Loader2 className="w-5 h-5 animate-spin text-amber-400" /> Loading ledger…
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
            {prof && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-2.5">
                  <p className="text-[10px] font-bold uppercase text-emerald-300">Available</p>
                  <p className="text-sm font-black text-white tabular-nums">
                    GH₵ {Number(prof.affiliate_available_balance || 0).toFixed(2)}
                  </p>
                </div>
                <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-2.5">
                  <p className="text-[10px] font-bold uppercase text-amber-300">Withdrawn</p>
                  <p className="text-sm font-black text-white tabular-nums">
                    GH₵ {Number(prof.affiliate_total_withdrawn || 0).toFixed(2)}
                  </p>
                </div>
                <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/10 p-2.5">
                  <p className="text-[10px] font-bold uppercase text-cyan-300">Pending</p>
                  <p className="text-sm font-black text-white tabular-nums">
                    GH₵ {Number(prof.affiliate_pending_withdrawal || 0).toFixed(2)}
                  </p>
                </div>
                <div className="rounded-xl border border-purple-500/25 bg-purple-500/10 p-2.5">
                  <p className="text-[10px] font-bold uppercase text-purple-300">Coins</p>
                  <p className="text-sm font-black text-white tabular-nums">
                    {Number(prof.coins ?? prof.coin_balance ?? 0)}
                  </p>
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-1.5 text-[11px]">
              {prof?.wallet_frozen && (
                <span className="rounded-full bg-rose-600/30 border border-rose-400/60 px-2.5 py-0.5 font-black text-rose-200">
                  ❄️ Wallet Frozen
                </span>
              )}
              {prof?.muted_until && new Date(prof.muted_until).getTime() > Date.now() && (
                <span className="rounded-full bg-orange-600/30 border border-orange-400/60 px-2.5 py-0.5 font-black text-orange-200">
                  🔇 Muted until {new Date(prof.muted_until).toLocaleString()}
                </span>
              )}
              {prof?.explore_pinned && (
                <span className="rounded-full bg-amber-500/30 border border-amber-400/60 px-2.5 py-0.5 font-black text-amber-200">
                  📌 Pinned in Explore
                </span>
              )}
              {data?.lastSignInAt && (
                <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-0.5 font-semibold text-zinc-300">
                  <LogIn className="w-3 h-3" /> Last login: {new Date(data.lastSignInAt).toLocaleString()}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {(
                [
                  { id: 'timeline', label: 'All Timeline' },
                  { id: 'payments', label: `Payments (${data?.payments?.length || 0})` },
                  { id: 'commissions', label: `Commissions (${data?.commissions?.length || 0})` },
                  { id: 'adjustments', label: `Adjustments (${data?.adjustments?.length || 0})` },
                  { id: 'withdrawals', label: `Withdrawals (${data?.withdrawals?.length || 0})` },
                  { id: 'courses', label: `Courses (${data?.grantedCourses?.length || 0})` },
                  { id: 'audit', label: `Audit (${data?.auditLogs?.length || 0})` },
                ] as { id: TabKey; label: string }[]
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-bold whitespace-nowrap cursor-pointer transition ${
                    tab === t.id
                      ? 'bg-amber-400 text-black'
                      : 'bg-white/5 text-zinc-300 hover:bg-white/10'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="space-y-2">
              {tab === 'timeline' &&
                (data?.timeline || []).map((ev: any, idx: number) => (
                  <div key={idx} className="rounded-xl border border-white/10 bg-black/40 p-3 flex items-start gap-2.5">
                    <span className="mt-0.5 shrink-0">
                      {ev.kind === 'payment' && <CreditCard className="w-4 h-4 text-emerald-400" />}
                      {ev.kind === 'commission' && <Coins className="w-4 h-4 text-amber-400" />}
                      {ev.kind === 'adjustment' && <Wallet className="w-4 h-4 text-cyan-400" />}
                      {ev.kind === 'withdrawal' && <Wallet className="w-4 h-4 text-rose-400" />}
                      {ev.kind === 'course' && <GraduationCap className="w-4 h-4 text-purple-400" />}
                      {ev.kind === 'audit' && <ShieldAlert className="w-4 h-4 text-orange-400" />}
                      {ev.kind === 'login' && <LogIn className="w-4 h-4 text-zinc-400" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-white">{ev.title}</p>
                      <p className="text-[11px] text-zinc-400 break-words">{ev.detail}</p>
                      <p className="text-[10px] text-zinc-500 mt-0.5">
                        {ev.created_at ? new Date(ev.created_at).toLocaleString() : '—'}
                      </p>
                    </div>
                  </div>
                ))}

              {tab === 'payments' &&
                (data?.payments || []).map((p: any) => (
                  <div key={p.id} className="rounded-xl border border-white/10 bg-black/40 p-3 text-xs">
                    <div className="flex justify-between font-bold text-white">
                      <span>{p.pillar} · {p.label}</span>
                      <span className="text-emerald-300">GH₵ {p.amount_ghs.toFixed(2)}</span>
                    </div>
                    <p className="text-[11px] text-zinc-400 font-mono">{p.reference || '—'}</p>
                  </div>
                ))}

              {tab === 'commissions' &&
                (data?.commissions || []).map((c: any) => (
                  <div key={c.reference} className="rounded-xl border border-white/10 bg-black/40 p-3 text-xs">
                    <div className="flex justify-between font-bold text-white">
                      <span>{c.product}</span>
                      <span className="text-amber-300">+GH₵ {c.commission_ghs.toFixed(2)}</span>
                    </div>
                    <p className="text-[11px] text-zinc-400">
                      Buyer: {c.buyer_email || '—'} • Gross: GH₵ {c.gross_ghs.toFixed(2)}
                    </p>
                  </div>
                ))}

              {tab === 'adjustments' &&
                (data?.adjustments || []).map((l: any) => (
                  <div key={l.id} className="rounded-xl border border-white/10 bg-black/40 p-3 text-xs">
                    <div className="flex justify-between font-bold text-white">
                      <span>{String(l.mode).toUpperCase()} GH₵ {Number(l.amount).toFixed(2)}</span>
                      <span className="text-cyan-300">
                        {Number(l.balance_before).toFixed(2)} → {Number(l.balance_after).toFixed(2)}
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-400">
                      By {l.admin_email} {l.note ? `• ${l.note}` : ''}
                    </p>
                  </div>
                ))}

              {tab === 'withdrawals' &&
                (data?.withdrawals || []).map((w: any) => (
                  <div key={w.id} className="rounded-xl border border-white/10 bg-black/40 p-3 text-xs">
                    <div className="flex justify-between font-bold text-white">
                      <span>{w.source} • {w.payout_method || w.network}</span>
                      <span className={w.flagged_fraud ? 'text-rose-400' : 'text-amber-300'}>
                        GH₵ {Number(w.amount_ghs || w.amount || 0).toFixed(2)} ({w.status})
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-400 font-mono break-all">
                      {w.account_name || 'BLANK'} • {w.account_number}
                      {w.flagged_fraud ? ` • ⚠ ${w.flag_reason || 'FLAGGED'}` : ''}
                    </p>
                  </div>
                ))}

              {tab === 'courses' &&
                (data?.grantedCourses || []).map((g: any) => (
                  <div key={g.id} className="rounded-xl border border-white/10 bg-black/40 p-3 text-xs">
                    <p className="font-bold text-white">{g.product_id}</p>
                    <p className="text-[11px] text-zinc-400">Source: {g.source}</p>
                  </div>
                ))}

              {tab === 'audit' &&
                (data?.auditLogs || []).map((a: any) => (
                  <div key={a.id} className="rounded-xl border border-white/10 bg-black/40 p-3 text-xs">
                    <p className="font-bold text-amber-300">{a.event_type}</p>
                    <p className="text-[11px] text-zinc-300">{a.summary}</p>
                  </div>
                ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
