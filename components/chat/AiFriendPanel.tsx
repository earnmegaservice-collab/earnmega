'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Sparkles,
  Lock,
  Crown,
  Send,
  Volume2,
  Loader2,
  Trash2,
  ArrowLeft,
  Check,
  ShieldCheck,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { authFetch } from '../../utils/authFetch';
import { useWallet } from '../../context/WalletContext';

export type AiFriendVibeId = 'bestie' | 'hype_coach' | 'late_night' | 'mentor' | 'study_buddy';

const VIBE_MODES: Array<{
  id: AiFriendVibeId;
  label: string;
  emoji: string;
  tagline: string;
  sample: string;
}> = [
  {
    id: 'bestie',
    label: 'Bestie',
    emoji: '💫',
    tagline: 'Warm, funny, loyal everyday best friend',
    sample: 'Wait—tell me everything! How did it go today? I’m grabbing virtual popcorn right now.',
  },
  {
    id: 'hype_coach',
    label: 'Hype Coach',
    emoji: '🔥',
    tagline: 'Unstoppable energy, confidence & action',
    sample: 'You already did the hardest part by showing up. Let’s lock in one bold win in the next 30 minutes!',
  },
  {
    id: 'late_night',
    label: 'Late-Night Listener',
    emoji: '🌙',
    tagline: 'Calm, empathetic, zero-judgment listener',
    sample: 'No rush at all—take a breath and unpack whatever’s been sitting heavy on your mind tonight.',
  },
  {
    id: 'mentor',
    label: 'Mentor',
    emoji: '🧭',
    tagline: 'Wise career, money & life advisor',
    sample: 'Let’s map your next 90 days cleanly: one income skill, one weekly rhythm, zero wasted motion.',
  },
  {
    id: 'study_buddy',
    label: 'Study Buddy',
    emoji: '📚',
    tagline: 'Clear explanations, quizzes & focus partner',
    sample: 'Drop any topic or tricky question—I’ll break it into 3 crystal-clear steps and quiz you after.',
  },
];

interface AiFriendMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  vibe_mode?: string;
  created_at?: string;
}

interface AiFriendPanelProps {
  onBack?: () => void;
}

export default function AiFriendPanel({ onBack }: AiFriendPanelProps) {
  const { isPro, isPremium, openCoinStore } = useWallet();
  const [selectedPreviewVibe, setSelectedPreviewVibe] = useState<AiFriendVibeId>('bestie');
  const [vibeMode, setVibeMode] = useState<AiFriendVibeId>('bestie');
  const [messages, setMessages] = useState<AiFriendMessage[]>([]);
  const [input, setInput] = useState('');
  const [isLoadingHistory, setIsLoadingHistory] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [serverLocked, setServerLocked] = useState(false);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const hasAccess = (isPro || isPremium) && !serverLocked;

  const loadHistory = useCallback(async () => {
    if (!isPro && !isPremium) {
      setServerLocked(true);
      setIsLoadingHistory(false);
      return;
    }
    setIsLoadingHistory(true);
    try {
      const res = await authFetch('/api/pillar1/ai-friend');
      const data = await res.json().catch(() => null);
      if (res.status === 403 || data?.code === 'PRO_REQUIRED') {
        setServerLocked(true);
        return;
      }
      if (res.ok && data?.success) {
        setServerLocked(false);
        if (data.vibeMode && VIBE_MODES.some((v) => v.id === data.vibeMode)) {
          setVibeMode(data.vibeMode);
        }
        const loaded = Array.isArray(data.messages) ? data.messages : [];
        if (loaded.length === 0) {
          setMessages([
            {
              id: 'welcome-friend',
              role: 'assistant',
              content:
                'Hey! I’m your personal HorPal AI Friend. Pick any Vibe Mode above and tell me what’s on your mind — I remember our conversations!',
              vibe_mode: data.vibeMode || 'bestie',
            },
          ]);
        } else {
          setMessages(loaded);
        }
      }
    } catch {
      /* ignore transient */
    } finally {
      setIsLoadingHistory(false);
    }
  }, [isPro, isPremium]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isSending]);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, []);

  const handleSelectVibe = async (nextVibe: AiFriendVibeId) => {
    setVibeMode(nextVibe);
    const meta = VIBE_MODES.find((v) => v.id === nextVibe);
    toast.success(`${meta?.emoji || '✨'} Switched to ${meta?.label || nextVibe} mode`);
    try {
      await authFetch('/api/pillar1/ai-friend', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ vibeMode: nextVibe }),
      });
    } catch {
      /* non-blocking */
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text || isSending) return;

    const userMsg: AiFriendMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: text,
      vibe_mode: vibeMode,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setIsSending(true);

    try {
      const res = await authFetch('/api/pillar1/ai-friend', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text, vibeMode }),
      });
      const data = await res.json().catch(() => null);
      if (res.status === 403 || data?.code === 'PRO_REQUIRED') {
        setServerLocked(true);
        toast.error('AI Friend is exclusive to Pro & Premium members.');
        return;
      }
      if (!res.ok || !data?.reply) {
        toast.error(data?.error || 'Could not reach AI Friend right now.');
        return;
      }
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: data.reply,
          vibe_mode: vibeMode,
        },
      ]);
    } catch {
      toast.error('Network error contacting AI Friend.');
    } finally {
      setIsSending(false);
    }
  };

  const handleListen = async (msg: AiFriendMessage) => {
    if (!isPremium) {
      openCoinStore({
        initialTab: 'UPGRADES',
        highlightedPlan: 'PREMIUM',
        bannerMessage: '🔊 AI Friend Voice Replies are exclusive to Premium VIP members!',
      });
      return;
    }

    if (speakingId === msg.id && audioRef.current) {
      audioRef.current.pause();
      setSpeakingId(null);
      return;
    }

    if (audioRef.current) {
      audioRef.current.pause();
    }

    setSpeakingId(msg.id);
    try {
      const res = await authFetch('/api/pillar1/ai-friend/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: msg.content, vibeMode }),
      });
      const data = await res.json().catch(() => null);
      if (res.status === 403) {
        setSpeakingId(null);
        openCoinStore({
          initialTab: 'UPGRADES',
          highlightedPlan: 'PREMIUM',
          bannerMessage: '🔊 Upgrade to Premium VIP for natural AI Friend voice replies!',
        });
        return;
      }
      if (!res.ok || !data?.audioDataUrl) {
        setSpeakingId(null);
        toast.error(data?.error || 'Voice playback temporarily unavailable.');
        return;
      }
      const audio = new Audio(data.audioDataUrl);
      audioRef.current = audio;
      audio.onended = () => setSpeakingId(null);
      audio.onerror = () => setSpeakingId(null);
      await audio.play();
    } catch {
      setSpeakingId(null);
      toast.error('Could not play voice reply.');
    }
  };

  const handleClearMemory = async () => {
    try {
      await authFetch('/api/pillar1/ai-friend', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clearHistory: true, vibeMode }),
      });
      setMessages([
        {
          id: 'fresh-start',
          role: 'assistant',
          content: 'Fresh slate! What would you like to talk about now?',
          vibe_mode: vibeMode,
        },
      ]);
      toast.success('Conversation memory cleared');
    } catch {
      toast.error('Could not reset conversation.');
    }
  };

  // =========================================================================
  // FREE PLAN -> IRRESISTIBLE DARK-GOLD AI FRIEND VIP PREVIEW SHEET
  // =========================================================================
  if (!hasAccess) {
    const activeSample =
      VIBE_MODES.find((v) => v.id === selectedPreviewVibe) || VIBE_MODES[0];

    return (
      <div className="flex flex-col h-full w-full bg-gradient-to-b from-[#0A090F] via-[#07070B] to-[#050508] text-white overflow-y-auto">
        <div className="sticky top-0 z-20 flex items-center justify-between px-4 py-3.5 bg-black/80 backdrop-blur-xl border-b border-amber-400/20">
          <div className="flex items-center gap-3">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="p-2 rounded-full bg-white/5 hover:bg-white/10 text-white/80 cursor-pointer"
                aria-label="Back to chats"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
            )}
            <div className="w-10 h-10 rounded-full bg-gradient-to-br from-amber-400 via-yellow-500 to-orange-500 flex items-center justify-center shadow-[0_0_20px_rgba(245,196,81,0.45)]">
              <Sparkles className="w-5 h-5 text-black" />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <h2 className="text-base font-black tracking-tight text-white">HorPal AI Friend</h2>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-400/20 border border-amber-400/50 text-[10px] font-black text-amber-300">
                  <Lock className="w-2.5 h-2.5" /> PRO &amp; VIP
                </span>
              </div>
              <p className="text-[11px] text-zinc-400">Personal AI Companion • 5 Vibe Modes + Voice</p>
            </div>
          </div>
        </div>

        <div className="flex-1 px-4 sm:px-6 py-6 max-w-xl mx-auto w-full space-y-5">
          {/* Glowing Lock Hero Card */}
          <div className="relative overflow-hidden rounded-3xl border border-amber-400/45 bg-gradient-to-br from-[#1A1408] via-[#110E18] to-[#0B0A10] p-6 text-center shadow-[0_0_45px_rgba(245,196,81,0.18)]">
            <div className="absolute -top-16 left-1/2 -translate-x-1/2 w-56 h-56 rounded-full bg-amber-400/15 blur-3xl pointer-events-none" />
            <div className="relative z-10 space-y-3">
              <div className="mx-auto w-14 h-14 rounded-2xl bg-gradient-to-br from-amber-300 via-amber-400 to-orange-500 flex items-center justify-center shadow-[0_0_30px_rgba(245,196,81,0.55)]">
                <Lock className="w-7 h-7 text-black" />
              </div>
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-400/15 border border-amber-300/40 text-[10px] font-black uppercase tracking-widest text-amber-300">
                <Crown className="w-3.5 h-3.5" />
                Exclusive to Pro &amp; Premium VIP
              </div>
              <h3 className="text-xl sm:text-2xl font-black tracking-tight text-white">
                Meet Your 24/7 Personal AI Friend
              </h3>
              <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed">
                Remembers your chats, adapts across 5 signature Vibe Modes, and speaks back in natural lifelike voice on Premium VIP.
              </p>
            </div>
          </div>

          {/* Interactive 5 Vibe Modes Preview */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-black uppercase tracking-widest text-amber-300">
                Preview 5 Signature Vibe Modes
              </span>
              <span className="text-[11px] text-zinc-400">Tap to preview</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {VIBE_MODES.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setSelectedPreviewVibe(v.id)}
                  className={`px-3 py-2 rounded-xl text-xs font-extrabold border transition cursor-pointer flex items-center gap-1.5 ${
                    selectedPreviewVibe === v.id
                      ? 'bg-amber-400 text-black border-amber-300 shadow-[0_0_16px_rgba(245,196,81,0.4)]'
                      : 'bg-white/5 text-zinc-200 border-white/10 hover:border-amber-400/40'
                  }`}
                >
                  <span>{v.emoji}</span>
                  <span>{v.label}</span>
                </button>
              ))}
            </div>

            {/* Live Sample Bubble */}
            <div className="rounded-2xl border border-amber-400/25 bg-white/[0.04] p-4 space-y-2">
              <div className="flex items-center justify-between text-[11px] text-amber-300 font-bold">
                <span>
                  {activeSample.emoji} {activeSample.label} — {activeSample.tagline}
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-400/15 text-[10px]">
                  <Volume2 className="w-3 h-3" /> Premium Voice
                </span>
              </div>
              <p className="text-sm text-white/95 leading-relaxed italic">
                &ldquo;{activeSample.sample}&rdquo;
              </p>
            </div>
          </div>

          {/* Included Perks Checklist */}
          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-2">
            {[
              'Remembers your conversation history across sessions',
              'Switch anytime between Bestie, Hype Coach, Late-Night Listener, Mentor & Study Buddy',
              'Premium VIP unlocks 1-tap natural Voice Replies (🔊 Listen)',
              'Plus Unlimited Free AI Help Bot, 50+ Lang Chat Translation & AI Wingman',
            ].map((perk, idx) => (
              <div key={idx} className="flex items-start gap-2 text-xs text-zinc-200">
                <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>{perk}</span>
              </div>
            ))}
          </div>

          {/* 1-Tap Upgrade CTA */}
          <button
            type="button"
            onClick={() =>
              openCoinStore({
                initialTab: 'UPGRADES',
                highlightedPlan: 'PRO',
                bannerMessage:
                  '✨ Upgrade to Pro or Premium VIP to unlock HorPal AI Friend (5 Vibes + Voice Replies)!',
              })
            }
            className="w-full py-4 px-5 rounded-2xl bg-gradient-to-r from-[#F6E3A1] via-[#E8BD54] to-[#C88B22] hover:brightness-105 text-black font-black text-sm sm:text-base shadow-[0_0_30px_rgba(232,189,84,0.45)] transition active:scale-[0.98] cursor-pointer"
          >
            ✨ Upgrade to Pro / Premium to Unlock AI Friend
          </button>

          <p className="text-center text-[11px] text-zinc-500 flex items-center justify-center gap-1.5 pb-4">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            Private to your account • Instant activation via Paystack
          </p>
        </div>
      </div>
    );
  }

  // =========================================================================
  // PRO / PREMIUM UNLOCKED AI FRIEND CHAT INTERFACE
  // =========================================================================
  return (
    <div className="flex flex-col h-full w-full bg-[#07070C] text-white">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 bg-black/80 backdrop-blur-xl border-b border-amber-400/20 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="p-2 rounded-full bg-white/5 hover:bg-white/10 text-white/80 cursor-pointer"
              aria-label="Back to chats"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          <div className="w-10 h-10 rounded-full bg-gradient-to-br from-amber-400 via-yellow-500 to-orange-500 flex items-center justify-center shadow-[0_0_18px_rgba(245,196,81,0.4)] shrink-0">
            <Sparkles className="w-5 h-5 text-black" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h2 className="text-sm sm:text-base font-black text-white truncate">HorPal AI Friend</h2>
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-[10px] font-black text-emerald-300 shrink-0">
                {isPremium ? '👑 VIP + VOICE' : '✨ PRO ACTIVE'}
              </span>
            </div>
            <p className="text-[11px] text-zinc-400 truncate">
              {VIBE_MODES.find((v) => v.id === vibeMode)?.emoji}{' '}
              {VIBE_MODES.find((v) => v.id === vibeMode)?.label} Mode • Memory Active
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void handleClearMemory()}
          title="Clear memory"
          className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-zinc-400 hover:text-white transition cursor-pointer"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </div>

      {/* 5 Vibe Mode Selector Strip */}
      <div className="flex items-center gap-1.5 px-3 py-2.5 overflow-x-auto scrollbar-hide border-b border-white/10 bg-[#0B0B13] shrink-0">
        {VIBE_MODES.map((v) => (
          <button
            key={v.id}
            type="button"
            onClick={() => void handleSelectVibe(v.id)}
            className={`px-3 py-1.5 rounded-full text-xs font-extrabold whitespace-nowrap border transition cursor-pointer flex items-center gap-1 ${
              vibeMode === v.id
                ? 'bg-amber-400 text-black border-amber-300 shadow-[0_0_12px_rgba(245,196,81,0.35)]'
                : 'bg-white/5 text-zinc-300 border-white/10 hover:bg-white/10'
            }`}
          >
            <span>{v.emoji}</span>
            <span>{v.label}</span>
          </button>
        ))}
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3.5">
        {isLoadingHistory ? (
          <div className="flex items-center justify-center py-16 text-zinc-400 text-xs gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
            Loading your conversation...
          </div>
        ) : (
          messages.map((m) => (
            <div
              key={m.id}
              className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[84%] rounded-2xl px-4 py-3 space-y-2 ${
                  m.role === 'user'
                    ? 'bg-gradient-to-br from-amber-500 to-yellow-600 text-black font-semibold rounded-tr-sm shadow-md'
                    : 'bg-white/[0.06] border border-white/10 text-white/95 rounded-tl-sm'
                }`}
              >
                <p className="text-sm leading-relaxed whitespace-pre-wrap">{m.content}</p>
                {m.role === 'assistant' && (
                  <div className="flex items-center justify-end pt-1">
                    <button
                      type="button"
                      onClick={() => void handleListen(m)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold transition cursor-pointer ${
                        isPremium
                          ? speakingId === m.id
                            ? 'bg-amber-400 text-black'
                            : 'bg-amber-400/15 text-amber-300 hover:bg-amber-400/25 border border-amber-400/30'
                          : 'bg-white/5 text-zinc-400 hover:text-amber-300 border border-white/10'
                      }`}
                    >
                      {speakingId === m.id ? (
                        <>
                          <Loader2 className="w-3 h-3 animate-spin" />
                          <span>Playing...</span>
                        </>
                      ) : (
                        <>
                          <Volume2 className="w-3 h-3" />
                          <span>{isPremium ? '🔊 Listen' : '🔊 Voice (VIP)'}</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))
        )}

        {isSending && (
          <div className="flex justify-start">
            <div className="bg-white/[0.06] border border-white/10 rounded-2xl rounded-tl-sm px-4 py-3 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-amber-400 animate-bounce" style={{ animationDelay: '0ms' }} />
              <span className="w-2 h-2 rounded-full bg-amber-400 animate-bounce" style={{ animationDelay: '150ms' }} />
              <span className="w-2 h-2 rounded-full bg-amber-400 animate-bounce" style={{ animationDelay: '300ms' }} />
            </div>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Compose Bar */}
      <form
        onSubmit={handleSend}
        className="p-3 bg-black/80 border-t border-white/10 flex items-center gap-2 shrink-0"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={`Message your ${VIBE_MODES.find((v) => v.id === vibeMode)?.label || 'AI Friend'}...`}
          className="flex-1 bg-white/[0.06] border border-white/15 rounded-full px-4 py-2.5 text-sm text-white placeholder-zinc-400 outline-none focus:border-amber-400/60"
        />
        <button
          type="submit"
          disabled={!input.trim() || isSending}
          className="w-10 h-10 rounded-full bg-gradient-to-r from-amber-400 to-yellow-500 text-black flex items-center justify-center disabled:opacity-40 hover:brightness-110 active:scale-95 transition cursor-pointer shrink-0"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
}
