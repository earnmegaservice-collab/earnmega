'use client';

import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Send, Bot, Sparkles, Coins, Crown } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../../context/AuthContext';
import { useWallet } from '../../context/WalletContext';
import { authFetch } from '../../utils/authFetch';

interface HelpBotModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function HelpBotModal({ isOpen, onClose }: HelpBotModalProps) {
  const { user } = useAuth();
  const { isPro, isPremium, balance, setBalance, openCoinStore } = useWallet();
  const isUnlimited = isPro || isPremium;

  const [messages, setMessages] = useState<
    { id: string; role: 'user' | 'assistant'; content: string }[]
  >([
    {
      id: 'welcome',
      role: 'assistant',
      content:
        'Hello! I am your 24/7 HorPal AI Help Bot. Ask me anything about coins, gifts, statuses, verification, streaks, LiveArena, safety, or Pro & Premium perks!',
    },
  ]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [needsTopUp, setNeedsTopUp] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, needsTopUp]);

  useEffect(() => {
    if (isUnlimited || balance >= 1) {
      setNeedsTopUp(false);
    }
  }, [isUnlimited, balance]);

  const handleSendHelpMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || isLoading) return;

    if (!user) {
      toast.error('Please sign in first to ask the AI Help Bot.');
      return;
    }

    if (!isUnlimited && balance < 1) {
      setNeedsTopUp(true);
      return;
    }

    const userMsg = { id: Date.now().toString(), role: 'user' as const, content: input.trim() };
    const updatedMessages = [...messages, userMsg];
    setMessages(updatedMessages);
    setInput('');
    setNeedsTopUp(false);
    setIsLoading(true);

    try {
      const res = await authFetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: updatedMessages.slice(-12),
          botType: 'help',
        }),
      });
      const data = await res.json().catch(() => ({}));

      if (typeof data?.newBalance === 'number') {
        setBalance(data.newBalance);
      } else if (typeof data?.balance === 'number') {
        setBalance(data.balance);
      }

      if (res.status === 402 || data?.code === 'INSUFFICIENT_COINS') {
        // Remove optimistic user message so they can retry cleanly after topping up
        setMessages((prev) => prev.filter((m) => m.id !== userMsg.id));
        setInput(userMsg.content);
        setNeedsTopUp(true);
        return;
      }

      if (res.ok && data?.reply) {
        setMessages((prev) => [
          ...prev,
          { id: (Date.now() + 1).toString(), role: 'assistant', content: data.reply },
        ]);
        if (data.coinsCharged > 0) {
          toast(`-1 Coin • AI Help Bot`, { icon: '🪙', duration: 2200 });
        }
      } else {
        setMessages((prev) => prev.filter((m) => m.id !== userMsg.id));
        setInput(userMsg.content);
        toast.error(
          data?.refunded
            ? 'AI Help Bot could not respond — your 1 Coin was refunded automatically.'
            : data?.error || 'AI Help Bot could not respond right now.'
        );
      }
    } catch {
      setMessages((prev) => prev.filter((m) => m.id !== userMsg.id));
      setInput(userMsg.content);
      toast.error('Network error contacting AI Help Bot.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ y: '100%', opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: '100%', opacity: 0 }}
          transition={{ type: 'spring', damping: 25, stiffness: 200 }}
          className="fixed bottom-0 left-0 w-full h-[82vh] z-[100000] bg-[#06060A]/95 backdrop-blur-3xl border-t border-emerald-500/35 rounded-t-[36px] shadow-[0_-20px_50px_rgba(0,0,0,0.92)] flex flex-col"
        >
          {/* Header */}
          <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-emerald-500/20">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-full bg-emerald-500/20 flex items-center justify-center border border-emerald-400/50 shadow-[0_0_15px_rgba(34,197,94,0.3)] shrink-0">
                <Bot className="text-emerald-400" size={22} />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base sm:text-lg font-black text-white tracking-tight">
                    24/7 AI Help Bot
                  </h2>
                  {isUnlimited ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-emerald-500/25 to-amber-500/25 border border-emerald-400/50 text-[10px] font-black text-emerald-200 shadow-[0_0_12px_rgba(16,185,129,0.3)]">
                      <Sparkles className="w-3 h-3 text-amber-300" />
                      ✨ Free Unlimited (Pro/Premium)
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/40 text-[10px] font-black text-amber-300">
                      🪙 Balance: {balance}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-zinc-400">
                  Instant guidance on coins, statuses, streaks, LiveArena &amp; safety
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-full bg-white/5 hover:bg-white/10 active:scale-95 transition-all text-white/70 hover:text-white cursor-pointer"
            >
              <X size={22} />
            </button>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[84%] rounded-2xl px-4 py-3 ${
                    msg.role === 'user'
                      ? 'bg-gradient-to-br from-emerald-600 to-green-700 text-white rounded-tr-sm shadow-[0_5px_15px_rgba(34,197,94,0.2)]'
                      : 'bg-white/[0.06] border border-white/10 text-white/95 rounded-tl-sm backdrop-blur-md'
                  }`}
                >
                  <p className="text-sm leading-relaxed font-medium whitespace-pre-wrap">
                    {msg.content}
                  </p>
                </div>
              </div>
            ))}

            {isLoading && (
              <div className="flex justify-start">
                <div className="bg-white/5 border border-white/10 rounded-2xl rounded-tl-sm px-5 py-3 flex gap-1.5 items-center">
                  <span
                    className="w-2 h-2 bg-emerald-400 rounded-full animate-bounce"
                    style={{ animationDelay: '0ms' }}
                  />
                  <span
                    className="w-2 h-2 bg-emerald-400 rounded-full animate-bounce"
                    style={{ animationDelay: '150ms' }}
                  />
                  <span
                    className="w-2 h-2 bg-emerald-400 rounded-full animate-bounce"
                    style={{ animationDelay: '300ms' }}
                  />
                </div>
              </div>
            )}

            {/* Inline Low-Coin / Upgrade Card for Free Plan Users with 0 Coins */}
            {!isUnlimited && (needsTopUp || balance < 1) && (
              <div className="rounded-2xl border border-amber-400/45 bg-gradient-to-br from-amber-500/15 via-[#141008] to-[#0C0C14] p-4 space-y-3 shadow-lg">
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-xl bg-amber-400/20 border border-amber-400/40 flex items-center justify-center shrink-0">
                    <Coins className="w-5 h-5 text-amber-300" />
                  </div>
                  <div>
                    <h4 className="text-sm font-black text-white">
                      You need 1 Coin to ask a question
                    </h4>
                    <p className="text-xs text-zinc-300 mt-0.5">
                      Top up Coins anytime, or upgrade to Pro / Premium VIP for unlimited free 24/7 AI Help + AI Friend!
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      openCoinStore({
                        initialTab: 'BUY_COINS',
                        bannerMessage: '🪙 Top up Coins to ask the AI Help Bot (1 Coin / question)!',
                      });
                    }}
                    className="py-2.5 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-black font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <span>🪙 Top Up Coins</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      openCoinStore({
                        initialTab: 'UPGRADES',
                        highlightedPlan: 'PRO',
                        bannerMessage:
                          '✨ Upgrade to Pro for Unlimited Free AI Help Bot, AI Friend & Unlimited Calls!',
                      });
                    }}
                    className="py-2.5 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:brightness-110 text-white font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Crown className="w-3.5 h-3.5" />
                    <span>✨ Upgrade to Pro for Unlimited Free Help</span>
                  </button>
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Pricing Pill + Input */}
          <div className="px-4 pt-2.5 pb-4 bg-black/70 border-t border-white/10 space-y-2">
            <div className="flex items-center justify-between px-2">
              {isUnlimited ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-[11px] font-black text-emerald-300">
                  ✨ Free Unlimited (Pro/Premium)
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    openCoinStore({
                      initialTab: 'UPGRADES',
                      highlightedPlan: 'PRO',
                      bannerMessage: '✨ Upgrade to Pro for Unlimited Free AI Help Bot!',
                    });
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/15 border border-amber-400/40 text-[11px] font-extrabold text-amber-200 hover:bg-amber-500/25 transition cursor-pointer"
                >
                  <span>🪙 1 Coin / Question • Free on Pro</span>
                </button>
              )}
              {!isUnlimited && (
                <span className="text-[11px] font-bold text-zinc-400">
                  Auto-refunded on error
                </span>
              )}
            </div>

            <form
              onSubmit={handleSendHelpMessage}
              className="flex items-center gap-3 bg-white/[0.06] border border-white/15 rounded-full pl-5 pr-2 py-2"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  !isUnlimited && balance < 1
                    ? 'Top up 1 Coin or Upgrade to Pro to ask...'
                    : 'Ask anything about HorPal...'
                }
                className="flex-1 bg-transparent text-white placeholder-white/40 outline-none text-sm font-medium"
              />
              <button
                type="submit"
                disabled={!input.trim() || isLoading}
                className="w-10 h-10 rounded-full bg-emerald-500 text-black flex items-center justify-center disabled:opacity-40 disabled:bg-white/10 disabled:text-white/40 hover:bg-emerald-400 active:scale-95 transition-all shadow-[0_0_15px_rgba(34,197,94,0.3)] cursor-pointer shrink-0"
              >
                <Send size={17} />
              </button>
            </form>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
