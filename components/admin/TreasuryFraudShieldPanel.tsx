'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { ShieldAlert, CheckCircle2, Ban, RotateCcw, RefreshCw, AlertTriangle } from 'lucide-react';
import toast from 'react-hot-toast';
import { authFetch } from '@/utils/authFetch';

const fmtGhs = (n: number) =>
  `GH₵ ${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function TreasuryFraudShieldPanel({ onActionDone }: { onActionDone?: () => void }) {
  const [summary, setSummary] = useState<any>(null);
  const [requests, setRequests] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/admin/treasury/fraud-shield');
      const json = await res.json().catch(() => ({}));
      if (res.ok && json?.success) {
        setSummary(json.summary);
        setRequests(json.requests || []);
      }
    } catch {
      toast.error('Failed to load Fraud Shield telemetry');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAction = async (
    requestId: string,
    action: 'approve_paid' | 'reject_refund' | 'reject_confiscate_freeze',
    label: string
  ) => {
    if (!window.confirm(`${label}? This action is audited and updates the treasury immediately.`)) {
      return;
    }
    setBusyId(requestId);
    try {
      const res = await authFetch('/api/admin/treasury/fraud-shield', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestId, action }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        toast.error(json?.error || 'Action failed');
        return;
      }
      toast.success(`Treasury updated: ${label}`);
      await load();
      onActionDone?.();
    } catch {
      toast.error('Network error while updating withdrawal');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="rounded-2xl border border-rose-500/35 bg-[#0C090C] p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-rose-600/20 border border-rose-400/50 flex items-center justify-center">
            <ShieldAlert className="w-5 h-5 text-rose-400" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-black text-white">
              🚨 Treasury &amp; Fraud Shield
            </h3>
            <p className="text-[11px] text-zinc-400">
              Compares Verified Paystack Revenue vs. Pending Withdrawals &amp; auto-flags anomalies
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 px-3 py-1.5 text-xs font-bold text-zinc-200 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-rose-400' : ''}`} />
          Scan Treasury
        </button>
      </div>

      {summary && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/[0.06] p-3">
            <p className="text-[10px] font-bold uppercase text-emerald-300">Verified Revenue</p>
            <p className="text-base sm:text-lg font-black text-white tabular-nums">
              {fmtGhs(summary.totalVerifiedRevenueGhs)}
            </p>
          </div>
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/[0.06] p-3">
            <p className="text-[10px] font-bold uppercase text-amber-300">
              Pending Withdrawals ({summary.pendingCount})
            </p>
            <p className="text-base sm:text-lg font-black text-white tabular-nums">
              {fmtGhs(summary.totalPendingWithdrawalsGhs)}
            </p>
          </div>
          <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/[0.06] p-3">
            <p className="text-[10px] font-bold uppercase text-cyan-300">Net Headroom</p>
            <p className="text-base sm:text-lg font-black text-white tabular-nums">
              {fmtGhs(summary.netTreasuryHeadroomGhs)}
            </p>
          </div>
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3">
            <p className="text-[10px] font-bold uppercase text-rose-300">Auto-Flagged Alerts</p>
            <p className="text-base sm:text-lg font-black text-rose-200 tabular-nums">
              {summary.flaggedCount}
            </p>
          </div>
        </div>
      )}

      {requests.length === 0 ? (
        <div className="rounded-xl border border-white/10 bg-black/30 p-6 text-center text-xs text-zinc-400">
          {loading ? 'Scanning withdrawals…' : '✅ No pending or suspicious withdrawals detected.'}
        </div>
      ) : (
        <div className="space-y-3">
          {requests.map((r) => (
            <div
              key={r.id}
              className={`rounded-xl border p-3.5 space-y-2.5 ${
                r.isSuspicious
                  ? 'border-rose-500/70 bg-rose-950/25 shadow-[0_0_24px_rgba(244,63,94,0.18)]'
                  : 'border-white/10 bg-black/40'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-black text-white tabular-nums">
                      {fmtGhs(r.amount_ghs)}
                    </span>
                    <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold uppercase text-zinc-200">
                      {r.payout_method}
                    </span>
                    <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-200">
                      {r.status}
                    </span>
                    {r.isSuspicious && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2.5 py-0.5 text-[10px] font-black text-white animate-pulse">
                        <AlertTriangle className="w-3 h-3" /> SUSPICIOUS
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-zinc-300 truncate">
                    <strong>{r.affiliate_name || 'User'}</strong> ({r.affiliate_email || r.user_id})
                  </p>
                  <p className="text-[11px] font-mono text-zinc-400 break-all">
                    Holder: <span className="text-white">{r.account_name || 'BLANK'}</span> • Acct:{' '}
                    <span className="text-amber-200">{r.account_number}</span>
                  </p>
                  <p className="text-[10px] text-zinc-400">
                    Verified Sales Commissions: <strong className="text-emerald-300">{fmtGhs(r.verifiedCommissionsGhs || 0)}</strong>
                    {' • '}Wallet Frozen:{' '}
                    <strong className={r.userProfile?.wallet_frozen ? 'text-cyan-300' : 'text-zinc-300'}>
                      {r.userProfile?.wallet_frozen ? 'YES ❄️' : 'No'}
                    </strong>
                  </p>
                </div>

                {Array.isArray(r.anomalies) && r.anomalies.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 max-w-sm">
                    {r.anomalies.map((tag: string) => (
                      <span
                        key={tag}
                        className="rounded-md border border-rose-400/50 bg-rose-500/20 px-2 py-0.5 text-[10px] font-black text-rose-200"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {(r.status === 'pending' || r.status === 'processing') && (
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    disabled={busyId === r.id}
                    onClick={() =>
                      void handleAction(
                        r.id,
                        'reject_confiscate_freeze',
                        'Reject, Confiscate & Freeze Wallet'
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 px-3 py-1.5 text-[11px] font-black text-white cursor-pointer disabled:opacity-50"
                  >
                    <Ban className="w-3.5 h-3.5" /> 🚫 Reject &amp; Freeze Wallet
                  </button>
                  <button
                    type="button"
                    disabled={busyId === r.id}
                    onClick={() =>
                      void handleAction(r.id, 'reject_refund', 'Reject & Refund Balance')
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 px-3 py-1.5 text-[11px] font-bold text-amber-200 cursor-pointer disabled:opacity-50"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Reject &amp; Refund
                  </button>
                  <button
                    type="button"
                    disabled={busyId === r.id}
                    onClick={() =>
                      void handleAction(r.id, 'approve_paid', 'Approve & Mark Paid')
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-[11px] font-black text-white cursor-pointer disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> ✅ Approve &amp; Mark Paid
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
