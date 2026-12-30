'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Sparkles, X, Loader2, Check, Crown, Wand2, Coins } from 'lucide-react';
import toast from 'react-hot-toast';
import { authFetch } from '@/utils/authFetch';
import { supabase } from '@/utils/supabase';
import { useAuth } from '@/context/AuthContext';
import { useWallet } from '@/context/WalletContext';

interface AiProfileGeneratorModalProps {
  isOpen: boolean;
  onClose: () => void;
  onGenerated?: (avatarUrl: string, updatedProfile?: any) => void;
}

type PresetId =
  | 'luxury_studio'
  | 'editorial_glow'
  | 'executive_boss'
  | 'streetwear_hd'
  | 'soft_glam';

const STYLE_PRESETS: Array<{
  id: PresetId;
  name: string;
  tagline: string;
  gradient: string;
  emoji: string;
}> = [
  {
    id: 'luxury_studio',
    name: 'Luxury Studio',
    tagline: 'Rich warm rim light & dark editorial depth',
    gradient: 'from-amber-500/30 via-yellow-500/15 to-zinc-900 border-amber-400/45',
    emoji: '✨',
  },
  {
    id: 'editorial_glow',
    name: 'Editorial Glow',
    tagline: 'Golden-hour sunlit magazine portrait',
    gradient: 'from-orange-500/30 via-rose-500/15 to-zinc-900 border-orange-400/45',
    emoji: '🌅',
  },
  {
    id: 'executive_boss',
    name: 'Executive Boss',
    tagline: 'Sharp tailored look & skyline bokeh',
    gradient: 'from-sky-500/30 via-indigo-500/15 to-zinc-900 border-sky-400/45',
    emoji: '💼',
  },
  {
    id: 'streetwear_hd',
    name: 'Streetwear HD',
    tagline: 'Crisp urban drip & cinematic bokeh',
    gradient: 'from-fuchsia-500/30 via-purple-500/15 to-zinc-900 border-fuchsia-400/45',
    emoji: '🔥',
  },
  {
    id: 'soft_glam',
    name: 'Soft Glam',
    tagline: 'Luminous softbox glow & radiant finish',
    gradient: 'from-pink-500/30 via-rose-400/15 to-zinc-900 border-pink-400/45',
    emoji: '💎',
  },
];

export default function AiProfileGeneratorModal({
  isOpen,
  onClose,
  onGenerated,
}: AiProfileGeneratorModalProps) {
  const { user, profile, refreshEntitlements } = useAuth();
  const { isPro, isPremium, balance, setBalance, openCoinStore, refreshWallet } = useWallet();

  const [preset, setPreset] = useState<PresetId>('luxury_studio');
  const [gender, setGender] = useState<string>('');
  const [vibe, setVibe] = useState<string>('');
  const [outfit, setOutfit] = useState<string>('');
  const [lighting, setLighting] = useState<string>('');
  const [customPrompt, setCustomPrompt] = useState<string>('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatedUrl, setGeneratedUrl] = useState<string | null>(null);

  const isFreeForPlan = isPro || isPremium;

  useEffect(() => {
    if (!isOpen) return;
    if (!gender && profile?.gender) {
      setGender(
        profile.gender === 'female' ? 'Woman' : profile.gender === 'male' ? 'Man' : ''
      );
    }
  }, [isOpen, profile?.gender, gender]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isGenerating) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, isGenerating, onClose]);

  if (!isOpen || typeof document === 'undefined') return null;

  const handleGenerate = async () => {
    if (isGenerating) return;

    if (!isFreeForPlan && balance < 30) {
      openCoinStore({
        initialTab: 'BUY_COINS',
        highlightedPlan: 'PRO',
        bannerMessage:
          'You need 30 Coins to generate an AI Profile — or Go Pro for unlimited FREE AI Profiles!',
      });
      return;
    }

    setIsGenerating(true);
    const toastId = toast.loading('Generating your HD HorPal AI Profile...');
    try {
      const res = await authFetch('/api/ai-profile/generate', {
        method: 'POST',
        body: JSON.stringify({
          preset,
          gender: gender.trim() || undefined,
          vibe: vibe.trim() || undefined,
          outfit: outfit.trim() || undefined,
          lighting: lighting.trim() || undefined,
          customPrompt: customPrompt.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));

      if (res.status === 402 || data?.code === 'INSUFFICIENT_COINS') {
        toast.dismiss(toastId);
        if (typeof data.balance === 'number') setBalance(data.balance);
        openCoinStore({
          initialTab: 'BUY_COINS',
          highlightedPlan: 'PRO',
          bannerMessage:
            'You need 30 Coins to generate an AI Profile — or Go Pro for unlimited FREE AI Profiles!',
        });
        return;
      }

      if (!res.ok || !data?.success || !data?.avatarUrl) {
        if (typeof data.balance === 'number') setBalance(data.balance);
        toast.error(data?.error || 'Could not generate AI Profile right now.', { id: toastId });
        return;
      }

      const nextAvatarUrl = String(data.avatarUrl);
      setGeneratedUrl(nextAvatarUrl);

      if (typeof data.newBalance === 'number') {
        setBalance(data.newBalance);
      } else {
        void refreshWallet();
      }

      // Propagate new avatar globally with ZERO page reload
      if (user?.id) {
        try {
          localStorage.setItem(`earnmega_avatar_${user.id}`, nextAvatarUrl);
          localStorage.setItem(`horpal_avatar_${user.id}`, nextAvatarUrl);
        } catch {}
        try {
          await supabase.auth.updateUser({
            data: { avatar_url: nextAvatarUrl, picture: nextAvatarUrl },
          });
        } catch {}
      }

      window.dispatchEvent(
        new CustomEvent('horpal:profile-updated', {
          detail: {
            avatar_url: nextAvatarUrl,
            avatarUrl: nextAvatarUrl,
            has_created_ai_profile: true,
            profile: data.profile || {
              avatar_url: nextAvatarUrl,
              has_created_ai_profile: true,
            },
          },
        })
      );

      void refreshEntitlements?.();
      onGenerated?.(nextAvatarUrl, data.profile);

      toast.success(
        data.coinsCharged > 0
          ? 'HD AI Profile generated & applied everywhere! (-30 Coins)'
          : 'HD AI Profile generated & applied everywhere! (FREE with Pro/Premium)',
        { id: toastId, duration: 4500 }
      );
    } catch (err: any) {
      toast.error(err?.message || 'Network error generating AI Profile.', { id: toastId });
    } finally {
      setIsGenerating(false);
    }
  };

  return createPortal(
    <div
      onClick={() => !isGenerating && onClose()}
      className="fixed inset-0 z-[100025] bg-black/85 backdrop-blur-2xl flex items-end sm:items-center justify-center p-3 sm:p-5 overflow-y-auto"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[92dvh] overflow-y-auto rounded-[32px] border border-amber-400/35 bg-gradient-to-b from-[#17131f] via-[#0d0c12] to-[#060608] p-5 sm:p-6 shadow-[0_30px_100px_rgba(0,0,0,0.95)] space-y-5 text-white"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-400/15 border border-amber-400/35 text-[10px] font-black uppercase tracking-[0.2em] text-amber-300">
              <Sparkles className="w-3 h-3" /> HorPal AI Profile Studio
            </div>
            <h2 className="text-xl sm:text-2xl font-black tracking-tight mt-1.5">
              Create Your HD AI Profile
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Instant portrait-centered HD avatar — auto-applied across Explore, Chats &amp; Status.
            </p>
          </div>

          <button
            type="button"
            disabled={isGenerating}
            onClick={onClose}
            aria-label="Close AI Profile Studio"
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/80 shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Success Preview */}
        {generatedUrl && (
          <div className="rounded-3xl border border-emerald-400/45 bg-emerald-500/10 p-4 flex items-center gap-4">
            <img
              src={generatedUrl}
              alt="Generated HD AI Profile"
              className="w-20 h-20 rounded-2xl object-cover border-2 border-emerald-300 shadow-[0_0_25px_rgba(16,185,129,0.45)] shrink-0"
            />
            <div className="min-w-0 flex-1">
              <div className="inline-flex items-center gap-1 text-[11px] font-black text-emerald-300 uppercase tracking-wider">
                <Check className="w-3.5 h-3.5" /> Live on Your Profile!
              </div>
              <p className="text-xs text-zinc-200 mt-0.5">
                Your new HD AI Profile picture is live everywhere on HorPal. Want another style? Pick a preset below.
              </p>
            </div>
          </div>
        )}

        {/* Style Presets */}
        <div className="space-y-2">
          <p className="text-[11px] font-black uppercase tracking-[0.18em] text-zinc-400">
            1. Choose Your Style
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {STYLE_PRESETS.map((item) => {
              const active = preset === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={isGenerating}
                  onClick={() => setPreset(item.id)}
                  className={`text-left rounded-2xl p-3 border bg-gradient-to-br transition cursor-pointer ${
                    item.gradient
                  } ${
                    active
                      ? 'ring-2 ring-amber-300 scale-[1.01] shadow-[0_0_25px_rgba(245,196,81,0.3)]'
                      : 'opacity-75 hover:opacity-100'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-lg">{item.emoji}</span>
                    {active && <Check className="w-4 h-4 text-amber-300" />}
                  </div>
                  <p className="text-xs font-black text-white mt-1.5">{item.name}</p>
                  <p className="text-[10px] text-zinc-300/85 leading-snug mt-0.5 line-clamp-2">
                    {item.tagline}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Optional Customizer */}
        <div className="space-y-2.5">
          <p className="text-[11px] font-black uppercase tracking-[0.18em] text-zinc-400">
            2. Customize (Optional)
          </p>
          <div className="grid grid-cols-2 gap-2.5">
            <input
              type="text"
              value={gender}
              onChange={(e) => setGender(e.target.value)}
              disabled={isGenerating}
              placeholder="Gender / Look (e.g. Black Woman)"
              maxLength={40}
              className="rounded-xl bg-white/[0.06] border border-white/12 px-3 py-2.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-amber-400/60"
            />
            <input
              type="text"
              value={vibe}
              onChange={(e) => setVibe(e.target.value)}
              disabled={isGenerating}
              placeholder="Vibe (e.g. Warm confident smile)"
              maxLength={80}
              className="rounded-xl bg-white/[0.06] border border-white/12 px-3 py-2.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-amber-400/60"
            />
            <input
              type="text"
              value={outfit}
              onChange={(e) => setOutfit(e.target.value)}
              disabled={isGenerating}
              placeholder="Outfit (e.g. Black tailored blazer)"
              maxLength={80}
              className="rounded-xl bg-white/[0.06] border border-white/12 px-3 py-2.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-amber-400/60"
            />
            <input
              type="text"
              value={lighting}
              onChange={(e) => setLighting(e.target.value)}
              disabled={isGenerating}
              placeholder="Lighting (e.g. Golden sunset rim)"
              maxLength={80}
              className="rounded-xl bg-white/[0.06] border border-white/12 px-3 py-2.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-amber-400/60"
            />
          </div>
          <input
            type="text"
            value={customPrompt}
            onChange={(e) => setCustomPrompt(e.target.value)}
            disabled={isGenerating}
            placeholder="Extra details (e.g. braided hair, subtle gold earrings, minimal studio)..."
            maxLength={200}
            className="w-full rounded-xl bg-white/[0.06] border border-white/12 px-3 py-2.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-amber-400/60"
          />
        </div>

        {/* Pricing & Dual-CTA Bar */}
        <div className="space-y-3 pt-1">
          <div className="flex items-center justify-between px-3.5 py-2.5 rounded-2xl bg-white/[0.04] border border-white/10 text-xs">
            <span className="text-zinc-400 font-semibold flex items-center gap-1.5">
              <Coins className="w-3.5 h-3.5 text-amber-300" />
              {isFreeForPlan ? 'Pro / Premium Perk' : 'Your Coin Balance'}
            </span>
            {isFreeForPlan ? (
              <span className="font-black text-emerald-300 uppercase tracking-wider text-[11px]">
                FREE (0 Coins)
              </span>
            ) : (
              <span className="font-black text-amber-300">{balance.toLocaleString()} Coins</span>
            )}
          </div>

          <button
            type="button"
            disabled={isGenerating}
            onClick={() => void handleGenerate()}
            className="w-full py-3.5 px-5 rounded-2xl bg-gradient-to-r from-amber-400 via-yellow-400 to-amber-500 text-black font-black text-sm shadow-[0_12px_35px_rgba(245,196,81,0.38)] hover:brightness-105 active:scale-[0.98] transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
          >
            {isGenerating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Generating HD Portrait...</span>
              </>
            ) : isFreeForPlan ? (
              <>
                <Wand2 className="w-4 h-4" />
                <span>Generate &amp; Apply AI Profile (Free)</span>
              </>
            ) : (
              <>
                <Wand2 className="w-4 h-4" />
                <span>Generate for 30 Coins</span>
              </>
            )}
          </button>

          {!isFreeForPlan && (
            <button
              type="button"
              disabled={isGenerating}
              onClick={() => {
                onClose();
                openCoinStore({
                  initialTab: 'UPGRADES',
                  highlightedPlan: 'PRO',
                  bannerMessage: 'Go Pro for FREE unlimited AI Profiles, Statuses & Live!',
                });
              }}
              className="w-full py-3 px-5 rounded-2xl bg-gradient-to-r from-fuchsia-600 via-purple-600 to-indigo-600 text-white font-black text-xs sm:text-sm border border-fuchsia-300/35 shadow-[0_10px_30px_rgba(192,38,211,0.3)] hover:brightness-110 active:scale-[0.98] transition flex items-center justify-center gap-2 cursor-pointer"
            >
              <Crown className="w-4 h-4 text-amber-300" />
              <span>Go Pro — Free AI Profile</span>
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
