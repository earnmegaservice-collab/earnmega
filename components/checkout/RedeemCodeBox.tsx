'use client';

import React, { useState } from 'react';
import { Gift, Loader2, CheckCircle2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { authFetch } from '@/utils/authFetch';

interface RedeemCodeBoxProps {
  onRedeemed?: (result: any) => void;
  className?: string;
}

export function RedeemCodeBox({ onRedeemed, className = '' }: RedeemCodeBoxProps) {
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const handleRedeem = async () => {
    const clean = code.trim().toUpperCase();
    if (!clean) {
      setMessage({ type: 'err', text: 'Enter a voucher code first.' });
      return;
    }
    setLoading(true);
    setMessage(null);
    try {
      const res = await authFetch('/api/promo/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: clean }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        const errText = data?.error || 'Could not redeem this voucher code.';
        setMessage({ type: 'err', text: errText });
        toast.error(errText);
        return;
      }

      const okText =
        data?.reward_type === 'pro_pass'
          ? `🎉 Unlocked ${data?.reward_amount || 3}-Day Pro Pass!`
          : `🎉 Added +${data?.reward_amount || 0} Coins to your wallet!`;
      setMessage({ type: 'ok', text: okText });
      toast.success(okText);
      setCode('');
      onRedeemed?.(data);
    } catch {
      setMessage({ type: 'err', text: 'Network error while redeeming code.' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className={`rounded-2xl border border-amber-500/30 bg-gradient-to-br from-amber-500/10 to-black/40 p-3.5 space-y-2 ${className}`}
    >
      <div className="flex items-center gap-2 text-xs font-extrabold text-amber-200">
        <Gift className="w-4 h-4 text-amber-400 shrink-0" />
        <span>Redeem Voucher Code</span>
      </div>
      <div className="flex items-center gap-2">
        <input
          type="text"
          value={code}
          onChange={(e) => {
            setCode(e.target.value.toUpperCase());
            if (message) setMessage(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void handleRedeem();
            }
          }}
          placeholder="e.g. TIKTOK50"
          className="flex-1 min-w-0 rounded-xl bg-black/50 border border-white/15 focus:border-amber-400 px-3 py-2 text-xs font-bold tracking-wider text-white placeholder:text-zinc-500 outline-none uppercase"
        />
        <button
          type="button"
          disabled={loading}
          onClick={() => void handleRedeem()}
          className="shrink-0 rounded-xl bg-gradient-to-r from-[#F6E3A1] to-[#D4A644] px-4 py-2 text-xs font-black text-black hover:brightness-105 disabled:opacity-60 transition cursor-pointer inline-flex items-center gap-1"
        >
          {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Redeem'}
        </button>
      </div>
      {message && (
        <p
          className={`text-[11px] font-semibold flex items-center gap-1.5 ${
            message.type === 'ok' ? 'text-emerald-300' : 'text-rose-400'
          }`}
        >
          {message.type === 'ok' && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
          {message.text}
        </p>
      )}
    </div>
  );
}
