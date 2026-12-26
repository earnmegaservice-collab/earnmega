'use client';

import React, { useState } from 'react';
import { Sparkles, Copy, Check, Loader2, Megaphone } from 'lucide-react';
import toast from 'react-hot-toast';
import { authFetch } from '@/utils/authFetch';

interface PromoProductOption {
  id: string;
  title: string;
  headline?: string;
  subheadline?: string;
  priceLabel?: string;
  referralLink: string;
}

const CHANNELS = [
  { id: 'whatsapp_status', label: '📱 WhatsApp Status' },
  { id: 'tiktok_script', label: '🎬 TikTok 30s Hook Script' },
  { id: 'instagram_caption', label: '📸 Instagram Caption' },
  { id: 'x_thread', label: '🧵 X Thread' },
] as const;

export default function AffiliateAiPromoStudio({
  products,
}: {
  products: PromoProductOption[];
}) {
  const [selectedId, setSelectedId] = useState<string>(products[0]?.id || '');
  const [channel, setChannel] = useState<
    'whatsapp_status' | 'tiktok_script' | 'instagram_caption' | 'x_thread'
  >('whatsapp_status');
  const [tone, setTone] = useState<'story' | 'bold' | 'educational'>('story');
  const [loading, setLoading] = useState(false);
  const [generatedCopy, setGeneratedCopy] = useState('');
  const [copied, setCopied] = useState(false);

  const activeProduct = products.find((p) => p.id === selectedId) || products[0];
  if (!activeProduct) return null;

  const handleGenerate = async () => {
    setLoading(true);
    setCopied(false);
    try {
      const res = await authFetch('/api/pillar2/ai-promo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productTitle: activeProduct.title,
          productSummary: activeProduct.headline || activeProduct.subheadline || '',
          productPriceLabel: activeProduct.priceLabel || '',
          channel,
          tone,
          referralLink: activeProduct.referralLink,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.copy) {
        toast.error(data?.error || 'Could not generate promo copy right now.');
        return;
      }
      setGeneratedCopy(data.copy);
      toast.success('✨ Viral promo copy ready with your link embedded!');
    } catch {
      toast.error('Network error generating promo copy.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = () => {
    if (!generatedCopy) return;
    navigator.clipboard?.writeText(generatedCopy);
    setCopied(true);
    toast.success('Copied promo copy + your referral link!');
    setTimeout(() => setCopied(false), 2200);
  };

  return (
    <div className="rounded-3xl border border-amber-400/35 bg-gradient-to-br from-[#171208] via-[#0F121D] to-[#0A0B12] p-5 sm:p-6 space-y-4 shadow-[0_0_35px_rgba(245,196,81,0.12)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[#F6E3A1] to-[#C88B22] flex items-center justify-center text-black shadow-md">
            <Megaphone className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base sm:text-lg font-black text-white flex items-center gap-1.5">
              <span>✨ AI Viral Promo Generator</span>
            </h3>
            <p className="text-xs text-zinc-400">
              Pick any product + platform — generates ready-to-post copy with your personal referral link embedded!
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {(['story', 'bold', 'educational'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTone(t)}
              className={`px-2.5 py-1 rounded-full text-[11px] font-bold capitalize border cursor-pointer transition ${
                tone === t
                  ? 'bg-amber-400 text-black border-amber-300'
                  : 'bg-white/5 text-zinc-300 border-white/10 hover:bg-white/10'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <label className="text-[11px] font-black uppercase tracking-wider text-amber-300">
            1. Choose Digital Product
          </label>
          <select
            value={activeProduct.id}
            onChange={(e) => setSelectedId(e.target.value)}
            className="w-full rounded-xl bg-black/70 border border-white/15 px-3.5 py-2.5 text-xs sm:text-sm font-bold text-white outline-none focus:border-amber-400"
          >
            {products.map((p) => (
              <option key={p.id} value={p.id} className="bg-[#0B0E17]">
                {p.title} {p.priceLabel ? `(${p.priceLabel})` : ''}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="text-[11px] font-black uppercase tracking-wider text-amber-300">
            2. Choose Channel
          </label>
          <div className="grid grid-cols-2 gap-1.5">
            {CHANNELS.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setChannel(c.id)}
                className={`px-2.5 py-2 rounded-xl text-[11px] font-extrabold border text-left transition cursor-pointer ${
                  channel === c.id
                    ? 'bg-amber-400/20 border-amber-400 text-amber-200'
                    : 'bg-white/[0.04] border-white/10 text-zinc-300 hover:bg-white/10'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <button
        type="button"
        disabled={loading}
        onClick={() => void handleGenerate()}
        className="w-full py-3 px-4 rounded-2xl bg-gradient-to-r from-[#F6E3A1] via-[#E8BD54] to-[#C88B22] hover:brightness-105 text-black font-black text-xs sm:text-sm flex items-center justify-center gap-2 shadow-[0_0_24px_rgba(232,189,84,0.3)] disabled:opacity-50 cursor-pointer"
      >
        {loading ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin" />
            Crafting High-Converting Promo Copy...
          </>
        ) : (
          <>
            <Sparkles className="w-4 h-4" />
            Generate Viral Promo Copy with My Link
          </>
        )}
      </button>

      {generatedCopy && (
        <div className="rounded-2xl border border-emerald-400/35 bg-black/65 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-black uppercase tracking-wider text-emerald-300">
              Ready to Post (Your Referral Link Pre-Embedded)
            </span>
            <button
              type="button"
              onClick={handleCopy}
              className="px-3 py-1.5 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-black font-black text-xs inline-flex items-center gap-1.5 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied!' : '1-Tap Copy'}
            </button>
          </div>
          <div className="text-xs sm:text-sm text-zinc-100 leading-relaxed whitespace-pre-wrap select-all">
            {generatedCopy}
          </div>
        </div>
      )}
    </div>
  );
}
