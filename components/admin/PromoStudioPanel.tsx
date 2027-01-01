'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { Ticket, Plus, Copy, Pause, Play, Trash2, RefreshCw } from 'lucide-react';
import toast from 'react-hot-toast';
import { authFetch } from '@/utils/authFetch';

export function PromoStudioPanel() {
  const [promos, setPromos] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);

  const [code, setCode] = useState('');
  const [kind, setKind] = useState<'discount' | 'voucher'>('discount');
  const [scope, setScope] = useState('all');
  const [discountType, setDiscountType] = useState<'percent' | 'flat'>('percent');
  const [discountValue, setDiscountValue] = useState('20');
  const [rewardType, setRewardType] = useState<'coins' | 'pro_pass'>('coins');
  const [rewardAmount, setRewardAmount] = useState('20');
  const [maxUses, setMaxUses] = useState('50');
  const [expiresAt, setExpiresAt] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/admin/promo');
      const json = await res.json().catch(() => ({}));
      if (res.ok && json?.success) setPromos(json.promos || []);
    } catch {
      toast.error('Failed to load promo codes');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim()) {
      toast.error('Enter a promo code');
      return;
    }
    setCreating(true);
    try {
      const payload: any = {
        code: code.trim().toUpperCase(),
        kind,
        scope,
        max_uses: maxUses ? Number(maxUses) : null,
        expires_at: expiresAt || null,
      };
      if (kind === 'discount') {
        payload.discount_type = discountType;
        payload.discount_value = Number(discountValue);
      } else {
        payload.voucher_reward_type = rewardType;
        payload.voucher_reward_amount = Number(rewardAmount);
      }

      const res = await authFetch('/api/admin/promo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        toast.error(json?.error || 'Could not create promo');
        return;
      }
      toast.success(`Created ${json.promo.code}!`);
      setCode('');
      await load();
    } finally {
      setCreating(false);
    }
  };

  const toggleActive = async (promo: any) => {
    const res = await authFetch('/api/admin/promo', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: promo.id, is_active: !promo.is_active }),
    });
    if (res.ok) {
      toast.success(`${promo.code} ${promo.is_active ? 'paused' : 'resumed'}`);
      await load();
    }
  };

  const deletePromo = async (promo: any) => {
    if (!window.confirm(`Delete promo code ${promo.code}?`)) return;
    const res = await authFetch(`/api/admin/promo?id=${encodeURIComponent(promo.id)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      toast.success(`Deleted ${promo.code}`);
      await load();
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-amber-500/30 bg-[#0B0C12] p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Ticket className="w-5 h-5 text-amber-400" />
            <div>
              <h2 className="text-base sm:text-lg font-black text-white">
                🎟️ Promo Codes &amp; Redeemable Voucher Studio
              </h2>
              <p className="text-xs text-zinc-400">
                Launch checkout discounts across all 4 pillars OR viral redeemable coin/pro-pass vouchers in 10 seconds.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 px-3 py-1.5 text-xs font-bold text-zinc-200 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>

        <form onSubmit={handleCreate} className="grid grid-cols-1 md:grid-cols-6 gap-3 bg-black/40 p-4 rounded-xl border border-white/10">
          <div className="md:col-span-2">
            <label className="text-[10px] font-bold uppercase text-zinc-400">Code</label>
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder={kind === 'discount' ? 'HORPAL20' : 'TIKTOK50'}
              className="mt-1 w-full rounded-xl bg-black/60 border border-white/15 px-3 py-2 text-sm font-black tracking-wider text-white uppercase"
            />
          </div>

          <div>
            <label className="text-[10px] font-bold uppercase text-zinc-400">Type</label>
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value as any)}
              className="mt-1 w-full rounded-xl bg-black/60 border border-white/15 px-3 py-2 text-xs font-bold text-white"
            >
              <option value="discount">Checkout Discount</option>
              <option value="voucher">Redeemable Voucher</option>
            </select>
          </div>

          {kind === 'discount' ? (
            <>
              <div>
                <label className="text-[10px] font-bold uppercase text-zinc-400">Scope</label>
                <select
                  value={scope}
                  onChange={(e) => setScope(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-black/60 border border-white/15 px-3 py-2 text-xs font-bold text-white"
                >
                  <option value="all">All Pillars</option>
                  <option value="pillar1">Pillar 1 Upgrades</option>
                  <option value="pillar2">Pillar 2 Products</option>
                  <option value="pillar3">Pillar 3 AI</option>
                  <option value="pillar4">Pillar 4 Services</option>
                </select>
              </div>
              <div>
                <label className="text-[10px] font-bold uppercase text-zinc-400">Discount Mode</label>
                <select
                  value={discountType}
                  onChange={(e) => setDiscountType(e.target.value as any)}
                  className="mt-1 w-full rounded-xl bg-black/60 border border-white/15 px-3 py-2 text-xs font-bold text-white"
                >
                  <option value="percent">% Off</option>
                  <option value="flat">Flat GH₵ Off</option>
                </select>
              </div>
              <div>
                <label className="text-[10px] font-bold uppercase text-zinc-400">
                  Value ({discountType === 'percent' ? '%' : 'GH₵'})
                </label>
                <input
                  type="number"
                  min="1"
                  max={discountType === 'percent' ? '90' : '10000'}
                  value={discountValue}
                  onChange={(e) => setDiscountValue(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-black/60 border border-white/15 px-3 py-2 text-sm font-bold text-white"
                />
              </div>
            </>
          ) : (
            <>
              <div>
                <label className="text-[10px] font-bold uppercase text-zinc-400">Reward</label>
                <select
                  value={rewardType}
                  onChange={(e) => setRewardType(e.target.value as any)}
                  className="mt-1 w-full rounded-xl bg-black/60 border border-white/15 px-3 py-2 text-xs font-bold text-white"
                >
                  <option value="coins">Bonus Coins</option>
                  <option value="pro_pass">Pro Pass (Days)</option>
                </select>
              </div>
              <div className="md:col-span-2">
                <label className="text-[10px] font-bold uppercase text-zinc-400">
                  {rewardType === 'coins' ? 'Coins Granted' : 'Pro Pass Days'}
                </label>
                <input
                  type="number"
                  min="1"
                  value={rewardAmount}
                  onChange={(e) => setRewardAmount(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-black/60 border border-white/15 px-3 py-2 text-sm font-bold text-white"
                />
              </div>
            </>
          )}

          <div>
            <label className="text-[10px] font-bold uppercase text-zinc-400">Max Uses</label>
            <input
              type="number"
              min="1"
              value={maxUses}
              onChange={(e) => setMaxUses(e.target.value)}
              placeholder="Unlimited"
              className="mt-1 w-full rounded-xl bg-black/60 border border-white/15 px-3 py-2 text-sm font-bold text-white"
            />
          </div>
          <div className="md:col-span-2">
            <label className="text-[10px] font-bold uppercase text-zinc-400">Expires At (optional)</label>
            <input
              type="datetime-local"
              value={expiresAt}
              onChange={(e) => setExpiresAt(e.target.value)}
              className="mt-1 w-full rounded-xl bg-black/60 border border-white/15 px-3 py-2 text-xs font-bold text-white"
            />
          </div>
          <div className="md:col-span-3 flex items-end">
            <button
              type="submit"
              disabled={creating}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#F6E3A1] to-[#D4A644] py-2.5 px-4 text-sm font-black text-black hover:brightness-105 cursor-pointer disabled:opacity-60"
            >
              <Plus className="w-4 h-4" />
              {creating ? 'Creating…' : kind === 'discount' ? 'Create Discount Code' : 'Create Viral Voucher'}
            </button>
          </div>
        </form>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-white/10 text-[10px] font-black uppercase text-zinc-400">
                <th className="py-2 px-3">Code</th>
                <th className="py-2 px-3">Type</th>
                <th className="py-2 px-3">Value / Reward</th>
                <th className="py-2 px-3">Uses</th>
                <th className="py-2 px-3">Revenue</th>
                <th className="py-2 px-3">Expiry</th>
                <th className="py-2 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {promos.map((p) => (
                <tr key={p.id} className={!p.is_active ? 'opacity-55' : ''}>
                  <td className="py-2.5 px-3 font-mono font-black text-amber-300">{p.code}</td>
                  <td className="py-2.5 px-3">
                    <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold uppercase text-zinc-200">
                      {p.kind === 'voucher' ? 'Voucher' : `Discount (${p.scope})`}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 font-bold text-white">
                    {p.kind === 'voucher'
                      ? p.voucher_reward_type === 'pro_pass'
                        ? `${p.voucher_reward_amount}-Day Pro Pass`
                        : `+${p.voucher_reward_amount} Coins`
                      : p.discount_type === 'flat'
                      ? `GH₵ ${Number(p.discount_value || 0).toFixed(2)} OFF`
                      : `${Number(p.discount_value || 0)}% OFF`}
                  </td>
                  <td className="py-2.5 px-3 tabular-nums font-bold text-emerald-300">
                    {Number(p.uses_count || 0)} / {p.max_uses ?? '∞'}
                  </td>
                  <td className="py-2.5 px-3 tabular-nums text-zinc-300">
                    GH₵ {Number(p.total_revenue_ghs || 0).toFixed(2)}
                  </td>
                  <td className="py-2.5 px-3 text-zinc-400">
                    {p.expires_at ? new Date(p.expires_at).toLocaleDateString() : 'Never'}
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(p.code);
                          toast.success(`Copied ${p.code}`);
                        }}
                        className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-zinc-200 cursor-pointer"
                        title="Copy"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void toggleActive(p)}
                        className="p-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 cursor-pointer"
                        title={p.is_active ? 'Pause' : 'Resume'}
                      >
                        {p.is_active ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => void deletePromo(p)}
                        className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 cursor-pointer"
                        title="Delete"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {promos.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-zinc-500">
                    No promo codes or vouchers created yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
