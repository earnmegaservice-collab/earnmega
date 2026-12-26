'use client';

import React, { useState, useRef, useEffect } from 'react';
import { MessageSquare, X, Send, Sparkles, Mail, Loader2 } from 'lucide-react';

export type SupportWidgetContext = 'homepage' | 'affiliate' | 'horpal_ai' | 'services' | 'bounty' | 'general';

const QUICK_STARTERS: Record<SupportWidgetContext, string[]> = {
  homepage: [
    'How do the 4 HorPal pillars work?',
    'How does HorPal Services escrow protect me?',
    'How do I enter the Creator Bounty 1M+ challenge?',
  ],
  affiliate: [
    'How do I earn 50% commissions on Pillar 2?',
    'When and how are affiliate payouts sent?',
    'How do renewals work after 1 year?',
  ],
  horpal_ai: [
    'What can I create in HorPal AI Studio?',
    'How do Weekly, Pro & Premium passes differ?',
    'How do I recover my paid pass?',
  ],
  services: [
    'How do the 4-digit arrival & completion PINs work?',
    'What happens if a specialist cancels?',
    'How do I apply to become a verified pro?',
  ],
  bounty: [
    'How do I get my HP-CR-XXXX tracking code?',
    'How do I submit my 1M+ views video claim?',
    'Which platforms are eligible?',
  ],
  general: [
    'How do the 4 HorPal pillars work?',
    'How can I contact human support?',
  ],
};

interface SupportMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
}

export function HorPalSupportChatBody({
  context = 'general',
}: {
  context?: SupportWidgetContext;
}) {
  const [messages, setMessages] = useState<SupportMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content:
        'Hi! I’m the HorPal Concierge. Ask me anything about our 4 pillars, escrow bookings, affiliate payouts, or the Creator Bounty.',
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const sendMessage = async (text: string) => {
    const clean = text.trim();
    if (!clean || loading) return;
    const nextMsgs: SupportMessage[] = [
      ...messages,
      { id: `u-${Date.now()}`, role: 'user', content: clean },
    ];
    setMessages(nextMsgs);
    setInput('');
    setLoading(true);
    try {
      const res = await fetch('/api/support/ai-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          context,
          messages: nextMsgs.slice(-10).map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.reply) {
        setMessages((prev) => [
          ...prev,
          { id: `a-${Date.now()}`, role: 'assistant', content: data.reply },
        ]);
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: `e-${Date.now()}`,
            role: 'assistant',
            content:
              data?.error ||
              'Please email horpalservice@gmail.com (or earnmegadesk@gmail.com for Affiliate support) and our human team will help right away.',
          },
        ]);
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          content: 'Connection issue — you can always reach us at horpalservice@gmail.com.',
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const starters = QUICK_STARTERS[context] || QUICK_STARTERS.general;
  const escalationEmail =
    context === 'affiliate' ? 'earnmegadesk@gmail.com' : 'horpalservice@gmail.com';

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 overflow-y-auto p-3.5 space-y-3 min-h-[240px] max-h-[380px]">
        {messages.map((m) => (
          <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div
              className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-[13px] leading-relaxed whitespace-pre-wrap ${
                m.role === 'user'
                  ? 'bg-gradient-to-r from-[#E8BD54] to-[#C88B22] text-black font-bold rounded-tr-sm'
                  : 'bg-white/[0.06] border border-white/10 text-zinc-100 rounded-tl-sm'
              }`}
            >
              {m.content}
            </div>
          </div>
        ))}
        {loading && (
          <div className="flex justify-start">
            <div className="px-3.5 py-2 rounded-2xl bg-white/[0.06] border border-white/10 text-xs text-amber-300 flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Thinking...
            </div>
          </div>
        )}
        {messages.length === 1 && !loading && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {starters.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => void sendMessage(q)}
                className="text-left text-[11px] px-2.5 py-1.5 rounded-xl bg-amber-400/10 hover:bg-amber-400/20 border border-amber-400/30 text-amber-200 transition cursor-pointer"
              >
                {q}
              </button>
            ))}
          </div>
        )}
        <div ref={endRef} />
      </div>

      <div className="px-3.5 py-2 border-t border-white/10 bg-black/50 space-y-2">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage(input);
          }}
          className="flex items-center gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask HorPal Concierge..."
            className="flex-1 bg-white/[0.06] border border-white/15 rounded-full px-3.5 py-2 text-xs text-white placeholder-zinc-400 outline-none focus:border-amber-400/60"
          />
          <button
            type="submit"
            disabled={!input.trim() || loading}
            className="w-8 h-8 rounded-full bg-[#E8BD54] text-black flex items-center justify-center disabled:opacity-40 cursor-pointer shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
          </button>
        </form>
        <div className="flex items-center justify-between text-[10px] text-zinc-400 px-1">
          <span>24/7 Instant HorPal Concierge</span>
          <a
            href={`mailto:${escalationEmail}`}
            className="inline-flex items-center gap-1 text-amber-300 hover:underline font-semibold"
          >
            <Mail className="w-3 h-3" />
            Human Support
          </a>
        </div>
      </div>
    </div>
  );
}

export default function HorPalSupportWidget({
  context = 'homepage',
  bottomOffsetClass = 'bottom-5',
}: {
  context?: SupportWidgetContext;
  bottomOffsetClass?: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className={`fixed right-4 sm:right-6 ${bottomOffsetClass} z-[9000]`}>
      {open ? (
        <div className="w-[calc(100vw-2rem)] max-w-[370px] rounded-3xl border border-amber-400/35 bg-[#0A0A10]/95 backdrop-blur-2xl shadow-[0_20px_60px_rgba(0,0,0,0.85)] overflow-hidden text-white">
          <div className="flex items-center justify-between px-4 py-3 bg-gradient-to-r from-[#1A1408] via-[#110F18] to-[#0B0B12] border-b border-amber-400/20">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#F6E3A1] to-[#C88B22] flex items-center justify-center text-black shadow-[0_0_15px_rgba(232,189,84,0.4)]">
                <Sparkles className="w-4 h-4" />
              </div>
              <div>
                <div className="text-xs font-black text-white">HorPal AI Concierge</div>
                <div className="text-[10px] text-emerald-400 font-semibold flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  Online 24/7
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="p-1.5 rounded-full bg-white/5 hover:bg-white/15 text-zinc-300 cursor-pointer"
              aria-label="Close concierge"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <HorPalSupportChatBody context={context} />
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open HorPal Concierge Support"
          className="group flex items-center gap-2 rounded-full bg-gradient-to-r from-[#17130A] to-[#0D0D14] border border-amber-400/50 pl-3.5 pr-4 py-2.5 text-xs font-black text-amber-200 shadow-[0_10px_30px_rgba(0,0,0,0.7),0_0_20px_rgba(232,189,84,0.28)] hover:border-amber-300 hover:scale-[1.03] transition cursor-pointer"
        >
          <span className="w-7 h-7 rounded-full bg-gradient-to-br from-[#F6E3A1] to-[#C88B22] flex items-center justify-center text-black">
            <MessageSquare className="w-3.5 h-3.5" />
          </span>
          <span>HorPal Help</span>
        </button>
      )}
    </div>
  );
}
