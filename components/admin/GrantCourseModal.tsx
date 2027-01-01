'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { X, GraduationCap, CheckCircle2, Loader2, Mail } from 'lucide-react';
import toast from 'react-hot-toast';
import { authFetch } from '@/utils/authFetch';

export function GrantCourseModal({
  user,
  onClose,
  onUpdated,
}: {
  user: any | null;
  onClose: () => void;
  onUpdated?: (updatedUser: any) => void;
}) {
  const [products, setProducts] = useState<any[]>([]);
  const [ownedIds, setOwnedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyProductId, setBusyProductId] = useState<string | null>(null);
  const [notifyEmail, setNotifyEmail] = useState(true);

  const load = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    try {
      const res = await authFetch(`/api/admin/users/course-access?userId=${encodeURIComponent(user.id)}`);
      const json = await res.json().catch(() => ({}));
      if (res.ok && json?.success) {
        setProducts(json.products || []);
        setOwnedIds(json.ownedIds || []);
      }
    } catch {
      toast.error('Could not load course catalog');
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!user) return null;

  const toggleAccess = async (productId: string, currentlyOwned: boolean) => {
    setBusyProductId(productId);
    try {
      const res = await authFetch('/api/admin/users/course-access', {
        method: currentlyOwned ? 'DELETE' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: user.id,
          productId,
          notifyEmail: !currentlyOwned && notifyEmail,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        toast.error(json?.error || 'Could not update course access');
        return;
      }
      setOwnedIds(json.ownedIds || []);
      if (json.user) onUpdated?.(json.user);
      toast.success(
        currentlyOwned
          ? 'Course access revoked'
          : `Course granted${json.emailSent ? ' & user emailed!' : '!'}`
      );
    } catch {
      toast.error('Network error');
    } finally {
      setBusyProductId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-[9995] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
      <div className="w-full max-w-2xl max-h-[88vh] bg-[#0B0C12] border border-amber-500/35 rounded-2xl flex flex-col shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-base font-black text-white flex items-center gap-2">
              <GraduationCap className="w-5 h-5 text-amber-400" />
              Grant / Revoke Course Access
            </h3>
            <p className="text-xs text-zinc-400 truncate">
              {user.full_name || user.username || user.email} ({user.email})
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-center text-zinc-300 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-2.5 bg-amber-500/10 border-b border-amber-500/20 flex items-center justify-between gap-2 text-xs">
          <label className="flex items-center gap-2 text-amber-100 font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={notifyEmail}
              onChange={(e) => setNotifyEmail(e.target.checked)}
              className="accent-amber-400"
            />
            <Mail className="w-3.5 h-3.5 text-amber-300" />
            Send instant unlock email when granting
          </label>
          <span className="text-[11px] font-bold text-amber-300">
            {ownedIds.length} owned
          </span>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {loading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-zinc-400 text-sm">
              <Loader2 className="w-5 h-5 animate-spin text-amber-400" /> Loading catalog…
            </div>
          ) : products.length === 0 ? (
            <p className="py-10 text-center text-xs text-zinc-400">No courses found in catalog.</p>
          ) : (
            products.map((prod) => {
              const owned = ownedIds.includes(String(prod.id));
              return (
                <div
                  key={prod.id}
                  className={`rounded-xl border p-3 flex flex-wrap items-center justify-between gap-3 ${
                    owned
                      ? 'border-emerald-500/45 bg-emerald-500/[0.08]'
                      : 'border-white/10 bg-black/40'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-white truncate">{prod.title}</span>
                      {owned && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 px-2 py-0.5 text-[10px] font-black text-emerald-300">
                          <CheckCircle2 className="w-3 h-3" /> Owned
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-zinc-400">
                      {prod.category || 'Digital Course'} • GH₵ {Number(prod.price_ghs || 0).toFixed(2)}
                      {prod.price_usd ? ` ($${Number(prod.price_usd).toFixed(2)})` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busyProductId === prod.id}
                    onClick={() => void toggleAccess(String(prod.id), owned)}
                    className={`shrink-0 rounded-xl px-3.5 py-2 text-xs font-black cursor-pointer transition disabled:opacity-50 ${
                      owned
                        ? 'bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-rose-200'
                        : 'bg-gradient-to-r from-[#F6E3A1] to-[#D4A644] hover:brightness-105 text-black'
                    }`}
                  >
                    {busyProductId === prod.id
                      ? 'Saving…'
                      : owned
                      ? '✕ Revoke Access'
                      : '✅ Grant Access'}
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
