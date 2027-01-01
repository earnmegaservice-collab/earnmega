'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { RefreshCw, Mail, Copy, TrendingDown, CheckCircle2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { authFetch } from '@/utils/authFetch';

function timeAgo(iso?: string | null) {
  if (!iso) return '—';
  const mins = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 48) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

export function RecoveryRadarPanel() {
  const [intents, setIntents] = useState<any[]>([]);
  const [promos, setPromos] = useState<any[]>([]);
  const [recoveredCount, setRecoveredCount] = useState(0);
  const [recoveredRevenueGhs, setRecoveredRevenueGhs] = useState(0);
  const [selectedPromo, setSelectedPromo] = useState<string>('');
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/admin/recovery');
      const json = await res.json().catch(() => ({}));
      if (res.ok && json?.success) {
        setIntents(json.intents || []);
        setPromos(json.promos || []);
        setRecoveredCount(Number(json.recoveredCount || 0));
        setRecoveredRevenueGhs(Number(json.recoveredRevenueGhs || 0));
      }
    } catch {
      toast.error('Failed to load Recovery Radar');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const sendRecoveryEmail = async (intent: any) => {
    setSendingId(intent.id);
    try {
      const res = await authFetch('/api/admin/recovery/send-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          intentId: intent.id,
          promoCode: selectedPromo || undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        toast.error(json?.error || 'Could not send recovery email');
        return;
      }
      toast.success(`Recovery email sent to ${intent.email} via ${json.provider}!`);
      await load();
    } finally {
      setSendingId(null);
    }
  };

  const copyWhatsApp = (intent: any) => {
    const name = String(intent.full_name || 'there').trim().split(/\s+/)[0];
    const item = String(intent.item_name || 'your HorPal upgrade');
    const url = String(intent.checkout_url || 'https://www.horpal.com');
    const promoPart = selectedPromo ? `\n\n🎁 Bonus: Use promo code *${selectedPromo}* at checkout for a special discount!` : '';
    const msg = `Hi ${name}! 👋 We noticed you started checking out *${item}* on HorPal but didn’t finish. Your spot is still waiting—complete it in 30 seconds here: ${url}${promoPart}\n\nLet me know if you need any help!`;
    navigator.clipboard.writeText(msg);
    toast.success('WhatsApp follow-up copied!');
  };

  return (
    <div className="rounded-2xl border border-emerald-500/30 bg-[#0B0C12] p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <TrendingDown className="w-5 h-5 text-emerald-400" />
          <div>
            <h2 className="text-base sm:text-lg font-black text-white">
              💸 Abandoned Checkout &amp; Failed-Payment Recovery Radar
            </h2>
            <p className="text-xs text-zinc-400">
              Every user who started Paystack checkout &gt;15m ago without completing payment
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedPromo}
            onChange={(e) => setSelectedPromo(e.target.value)}
            className="rounded-xl bg-black/60 border border-amber-500/35 px-3 py-1.5 text-xs font-bold text-amber-200"
          >
            <option value="">No Promo Attached</option>
            {promos.map((p) => (
              <option key={p.id} value={p.code}>
                Attach {p.code} ({p.discount_type === 'flat' ? `GH₵${p.discount_value}` : `${p.discount_value}%`} OFF)
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 px-3 py-1.5 text-xs font-bold text-zinc-200 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3">
          <p className="text-[10px] font-bold uppercase text-emerald-300 flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5" /> Recovered Revenue
          </p>
          <p className="mt-1 text-xl font-black text-white tabular-nums">
            GH₵ {recoveredRevenueGhs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
        </div>
        <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 p-3">
          <p className="text-[10px] font-bold uppercase text-cyan-300">Recovered Checkouts</p>
          <p className="mt-1 text-xl font-black text-white tabular-nums">{recoveredCount}</p>
        </div>
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3">
          <p className="text-[10px] font-bold uppercase text-amber-300">Recoverable Now</p>
          <p className="mt-1 text-xl font-black text-white tabular-nums">{intents.length}</p>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="border-b border-white/10 text-[10px] font-black uppercase text-zinc-400">
              <th className="py-2 px-3">Customer</th>
              <th className="py-2 px-3">Pillar / Item</th>
              <th className="py-2 px-3">Amount</th>
              <th className="py-2 px-3">When</th>
              <th className="py-2 px-3">Nudges</th>
              <th className="py-2 px-3 text-right">Recover</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {intents.map((i) => (
              <tr key={i.id}>
                <td className="py-2.5 px-3">
                  <p className="font-bold text-white">{i.full_name || 'Guest'}</p>
                  <p className="text-[11px] text-zinc-400">{i.email || '—'}</p>
                </td>
                <td className="py-2.5 px-3">
                  <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-200 mr-1.5">
                    {i.pillar}
                  </span>
                  <span className="text-zinc-200">{i.item_name || i.item_id || 'Checkout'}</span>
                </td>
                <td className="py-2.5 px-3 font-black text-white tabular-nums">
                  {i.amount_ghs ? `GH₵ ${Number(i.amount_ghs).toFixed(2)}` : '—'}
                </td>
                <td className="py-2.5 px-3 text-zinc-400 whitespace-nowrap">
                  {timeAgo(i.created_at)}
                </td>
                <td className="py-2.5 px-3 text-zinc-300 tabular-nums">
                  {Number(i.recovery_count || 0)}
                  {i.recovery_promo_code && (
                    <span className="ml-1 text-[10px] text-emerald-300">({i.recovery_promo_code})</span>
                  )}
                </td>
                <td className="py-2.5 px-3">
                  <div className="flex items-center justify-end gap-1.5 flex-wrap">
                    <button
                      type="button"
                      disabled={sendingId === i.id || !i.email}
                      onClick={() => void sendRecoveryEmail(i)}
                      className="inline-flex items-center gap-1 rounded-lg bg-gradient-to-r from-[#F6E3A1] to-[#D4A644] px-2.5 py-1.5 text-[11px] font-black text-black hover:brightness-105 cursor-pointer disabled:opacity-50"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      {sendingId === i.id ? 'Sending…' : 'Send Email'}
                    </button>
                    <button
                      type="button"
                      onClick={() => copyWhatsApp(i)}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 px-2.5 py-1.5 text-[11px] font-bold text-emerald-200 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" /> WhatsApp
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {intents.length === 0 && (
              <tr>
                <td colSpan={6} className="py-8 text-center text-zinc-500">
                  No abandoned or failed checkouts waiting for recovery right now.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
