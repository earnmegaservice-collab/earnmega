"use client";

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Send, Camera, Gift, Mic, Square, Sparkles, Loader2, X, BarChart2 } from 'lucide-react';
import { MutedCountdownBanner } from '@/components/moderation/MutedCountdownBanner';
import { useAdminRealtimeEnforcement } from '@/hooks/useAdminRealtimeEnforcement';

export interface WingmanChip {
  style: string;
  label: string;
  text: string;
}

export interface ReplyPreview {
  id: string;
  text: string;
  sender: 'user' | 'other';
  imageUrl?: string;
}

export interface ChatComposerProps {
  isGroupChat: boolean;
  canSendMessages: boolean;
  isBotChat: boolean;
  isSelfBotOrPersona: boolean;
  isUploading: boolean;
  isRecording: boolean;
  loadingWingman: boolean;
  wingmanChips: WingmanChip[];
  onClearWingmanChips: () => void;
  onAskWingman: () => void;
  replyingTo: ReplyPreview | null;
  replyAuthorLabel: string;
  onClearReply: () => void;
  quickGiftHint: { chipLabel: string } | null;
  partnerName: string;
  onOpenGiftModal: () => void;
  onOpenPollModal?: () => void;
  onCameraClick: () => void;
  onToggleRecording: () => void;
  onFileUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  isAdmin: boolean;
  groupMembers: any[];
  onSendMessage: (text: string) => void;
  onTypingChange: (isTyping: boolean) => void;
}

/**
 * Isolated React.memo leaf component for the Chat Input Composer, Reply bar, and Wingman chips.
 * Owns `inputValue` and `mentionQuery` locally so typing characters or dismissing quotes
 * NEVER re-renders the entire message history list.
 */
const ChatComposer = React.memo(function ChatComposer({
  isGroupChat,
  canSendMessages,
  isBotChat,
  isSelfBotOrPersona,
  isUploading,
  isRecording,
  loadingWingman,
  wingmanChips,
  onClearWingmanChips,
  onAskWingman,
  replyingTo,
  replyAuthorLabel,
  onClearReply,
  quickGiftHint,
  partnerName,
  onOpenGiftModal,
  onOpenPollModal,
  onCameraClick,
  onToggleRecording,
  onFileUpload,
  fileInputRef,
  isAdmin,
  groupMembers,
  onSendMessage,
  onTypingChange,
}: ChatComposerProps) {
  const [inputValue, setInputValue] = useState('');
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const { profile: enforcedProfile } = useAdminRealtimeEnforcement();
  const activeMutedUntil = enforcedProfile?.muted_until || enforcedProfile?.shadow_muted_until || null;
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const lastMyTypingSentRef = useRef<number>(0);
  const myTypingStopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (replyingTo) {
      inputRef.current?.focus();
    }
  }, [replyingTo?.id]);

  useEffect(() => {
    return () => {
      if (myTypingStopTimerRef.current) {
        clearTimeout(myTypingStopTimerRef.current);
        myTypingStopTimerRef.current = null;
      }
    };
  }, []);

  const submitCurrent = useCallback(() => {
    const trimmed = inputValue.trim();
    if (!trimmed) return;
    setInputValue('');
    setMentionQuery(null);
    if (myTypingStopTimerRef.current) {
      clearTimeout(myTypingStopTimerRef.current);
      myTypingStopTimerRef.current = null;
    }
    if (!isBotChat) {
      onTypingChange(false);
    }
    onSendMessage(trimmed);
  }, [inputValue, isBotChat, onSendMessage, onTypingChange]);

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submitCurrent();
  };

  if (!canSendMessages) {
    return (
      <div className="w-full py-3.5 px-4 bg-red-950/60 backdrop-blur-xl rounded-3xl border border-red-500/40 relative z-20 flex flex-col sm:flex-row items-center justify-between gap-2 text-center sm:text-left">
        <span className="text-red-200 text-xs sm:text-sm font-bold">
          🔒 This group chat has been locked by the Administrator. Only Admins can post right now.
        </span>
        <div className="flex items-center gap-2 opacity-40 pointer-events-none select-none">
          <button type="button" disabled className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center">
            <Gift size={18} />
          </button>
          <button type="button" disabled className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center">
            <Mic size={18} />
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      <MutedCountdownBanner mutedUntil={activeMutedUntil} />
      <AnimatePresence>
        {replyingTo && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            transition={{ duration: 0.14 }}
            className="mb-2 p-2.5 bg-[#11141C]/95 border border-white/10 rounded-2xl flex items-center justify-between shadow-lg relative z-20 border-l-4 border-l-emerald-500"
          >
            <div className="flex flex-col flex-1 min-w-0 pr-3">
              <span className="text-[11px] font-bold text-emerald-400">
                Replying to {replyAuthorLabel}
              </span>
              <span className="text-xs text-white/70 truncate">
                {typeof replyingTo.text === 'string'
                  ? replyingTo.text.replace(/\[REPLY:[\s\S]*?\]\n\n/g, '')
                  : replyingTo.imageUrl
                  ? '📷 Photo'
                  : 'Message'}
              </span>
            </div>
            <button
              type="button"
              onClick={onClearReply}
              className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/70 hover:text-white shrink-0 transition-colors"
              aria-label="Cancel reply"
            >
              <X size={14} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {wingmanChips.length > 0 && (
        <div className="mb-2 rounded-2xl bg-[#111116]/95 border border-amber-400/30 p-2.5 shadow-xl">
          <div className="flex items-center justify-between px-1 mb-1.5">
            <span className="text-[10px] font-black uppercase tracking-[0.18em] text-amber-300 flex items-center gap-1">
              <Sparkles size={11} className="text-amber-400" /> AI Wingman Replies — Tap to use
            </span>
            <button
              type="button"
              onClick={onClearWingmanChips}
              className="text-[11px] text-zinc-400 hover:text-white px-1"
              aria-label="Close AI Wingman suggestions"
            >
              <X size={13} />
            </button>
          </div>
          <div className="flex flex-col sm:flex-row gap-1.5">
            {wingmanChips.map((chip) => (
              <button
                key={chip.style}
                type="button"
                onClick={() => {
                  setInputValue(chip.text);
                  onClearWingmanChips();
                  inputRef.current?.focus();
                }}
                className="flex-1 text-left rounded-xl bg-white/[0.05] hover:bg-amber-500/15 border border-white/10 hover:border-amber-400/50 px-2.5 py-2 transition-all"
              >
                <span className="block text-[10px] font-black text-amber-300 mb-0.5">
                  {chip.label}
                </span>
                <span className="block text-xs text-zinc-100 leading-snug line-clamp-2">
                  {chip.text}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {quickGiftHint && !isGroupChat && !isBotChat && !isSelfBotOrPersona && (
        <div className="mb-2 flex items-center justify-between gap-2 rounded-2xl border border-amber-400/40 bg-gradient-to-r from-amber-500/15 via-fuchsia-500/15 to-amber-500/10 px-3 py-2 shadow-[0_8px_24px_rgba(245,196,81,0.16)]">
          <span className="text-[11px] font-bold text-amber-100 truncate">
            ✨ Surprise {partnerName || 'them'} right now
          </span>
          <button
            type="button"
            onClick={onOpenGiftModal}
            className="shrink-0 rounded-full bg-gradient-to-r from-amber-400 via-yellow-400 to-rose-400 px-3 py-1 text-[11px] font-black text-black shadow-[0_4px_14px_rgba(245,196,81,0.35)] hover:brightness-105 active:scale-95 transition cursor-pointer"
          >
            {quickGiftHint.chipLabel}
          </button>
        </div>
      )}

      <form
        onSubmit={handleFormSubmit}
        className="flex items-end bg-[#10131C]/95 border border-white/10 rounded-3xl pr-1.5 pl-4 py-1.5 focus-within:ring-1 focus-within:ring-white/20 transition-shadow shadow-[0_8px_32px_rgba(0,0,0,0.5)] relative z-10"
      >
        <input
          type="file"
          accept="image/*,video/mp4,video/webm,video/quicktime,video/*"
          ref={fileInputRef}
          onChange={onFileUpload}
          className="hidden"
        />

        {mentionQuery !== null && isGroupChat && (
          <div className="absolute bottom-full mb-2 left-0 w-64 max-h-48 overflow-y-auto bg-black/95 border border-white/10 rounded-xl shadow-2xl z-50 py-1">
            {isAdmin && (
              <div
                onClick={() => {
                  const pos = inputRef.current?.selectionStart || inputValue.length;
                  setInputValue(
                    (prev) => prev.slice(0, pos).replace(/@\w*$/, '@everyone ') + prev.slice(pos)
                  );
                  setMentionQuery(null);
                  inputRef.current?.focus();
                }}
                className="flex items-center gap-3 px-3 py-2 hover:bg-white/10 cursor-pointer transition-colors"
              >
                <div className="w-8 h-8 rounded-full bg-fuchsia-500/20 flex items-center justify-center text-fuchsia-400 font-black shrink-0">
                  @
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="text-sm font-bold text-white truncate">Everyone</span>
                  <span className="text-xs text-white/50 truncate">Notify all members</span>
                </div>
              </div>
            )}
            {groupMembers
              .filter(
                (m) =>
                  m.profiles &&
                  (m.profiles.username?.toLowerCase().includes(mentionQuery.toLowerCase()) ||
                    m.profiles.full_name?.toLowerCase().includes(mentionQuery.toLowerCase()))
              )
              .map((m) => (
                <div
                  key={m.user_id}
                  onClick={() => {
                    const pos = inputRef.current?.selectionStart || inputValue.length;
                    setInputValue(
                      (prev) =>
                        prev.slice(0, pos).replace(/@\w*$/, `@${m.profiles.username} `) +
                        prev.slice(pos)
                    );
                    setMentionQuery(null);
                    inputRef.current?.focus();
                  }}
                  className="flex items-center gap-3 px-3 py-2 hover:bg-white/10 cursor-pointer transition-colors"
                >
                  {m.profiles.avatar_url && !/bottts|robot|dicebear|\.svg(\?|$)/i.test(m.profiles.avatar_url) ? (
                    <img
                      src={m.profiles.avatar_url}
                      alt=""
                      className="w-8 h-8 rounded-full object-cover shrink-0 bg-white/10"
                    />
                  ) : (
                    <div className="w-8 h-8 rounded-full shrink-0 bg-amber-500/20 border border-amber-400/30 flex items-center justify-center text-xs font-black text-amber-200">
                      {String(m.profiles.full_name || m.profiles.username || '?').slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <div className="flex flex-col min-w-0">
                    <span className="text-sm font-bold text-white truncate">
                      {m.profiles.full_name || m.profiles.username}
                    </span>
                    <span className="text-xs text-white/50 truncate">@{m.profiles.username}</span>
                  </div>
                </div>
              ))}
          </div>
        )}

        <textarea
          ref={inputRef}
          value={inputValue}
          onChange={(e) => {
            const val = e.target.value;
            setInputValue(val);
            const cursorPosition = e.target.selectionStart || 0;
            const textBeforeCursor = val.slice(0, cursorPosition);
            const match = textBeforeCursor.match(/@(\w*)$/);
            if (match) {
              setMentionQuery(match[1]);
            } else {
              setMentionQuery(null);
            }
            if (!isBotChat) {
              if (myTypingStopTimerRef.current) {
                clearTimeout(myTypingStopTimerRef.current);
                myTypingStopTimerRef.current = null;
              }
              if (!val.trim()) {
                onTypingChange(false);
              } else {
                const now = Date.now();
                if (now - lastMyTypingSentRef.current > 2400) {
                  lastMyTypingSentRef.current = now;
                  onTypingChange(true);
                }
                myTypingStopTimerRef.current = setTimeout(() => {
                  onTypingChange(false);
                }, 3500);
              }
            }
          }}
          onBlur={() => {
            if (!isBotChat) {
              onTypingChange(false);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              submitCurrent();
            }
          }}
          placeholder={isGroupChat ? 'Message group (@mention)...' : 'Type a message...'}
          rows={1}
          className="flex-1 bg-transparent border-none focus:ring-0 text-white placeholder-white/50 py-2.5 outline-none text-[15px] resize-none min-h-[44px] max-h-32 px-2"
        />

        <div className="flex items-center space-x-1.5 ml-1 mb-0.5 self-end">
          {!isBotChat && (
            <button
              type="button"
              onClick={onAskWingman}
              disabled={loadingWingman}
              title="AI Wingman Smart Replies (Pro & Premium)"
              aria-label="AI Wingman Smart Replies"
              className="w-9 h-9 shrink-0 rounded-full bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/35 text-amber-300 flex items-center justify-center transition-all active:scale-90 disabled:opacity-50"
            >
              {loadingWingman ? (
                <Loader2 size={16} className="animate-spin text-amber-300" />
              ) : (
                <Sparkles size={16} className="text-amber-300" />
              )}
            </button>
          )}

          {isGroupChat && onOpenPollModal && !inputValue.trim() && (
            <button
              type="button"
              onClick={onOpenPollModal}
              title="Create Group Poll"
              aria-label="Create Group Poll"
              className="w-9 h-9 shrink-0 text-amber-300/90 hover:text-amber-200 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-400/25 rounded-full flex items-center justify-center transition-all active:scale-90"
            >
              <BarChart2 size={18} />
            </button>
          )}

          {!inputValue.trim() && (
            <button
              type="button"
              onClick={onCameraClick}
              disabled={isUploading}
              className="w-10 h-10 shrink-0 text-gray-400 hover:text-white bg-transparent rounded-full flex items-center justify-center transition-all active:scale-90 disabled:opacity-50"
              aria-label="Upload Image"
            >
              {isUploading ? (
                <div className="w-4 h-4 border-2 border-t-blue-500 border-gray-400 rounded-full animate-spin" />
              ) : (
                <Camera size={22} />
              )}
            </button>
          )}

          {!isBotChat && !isSelfBotOrPersona && !inputValue.trim() && (
            <button
              type="button"
              onClick={onOpenGiftModal}
              className="w-10 h-10 shrink-0 text-gray-400 hover:text-yellow-500 bg-transparent rounded-full flex items-center justify-center transition-all active:scale-90"
              aria-label="Send Gift"
            >
              <Gift size={22} />
            </button>
          )}

          {inputValue.trim() ? (
            <button
              type="submit"
              className="w-10 h-10 shrink-0 bg-emerald-500 text-white rounded-full flex items-center justify-center focus:outline-none shadow-lg shadow-emerald-500/20 active:scale-90 transition-transform"
              aria-label="Send Message"
            >
              <Send size={18} className="ml-0.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onToggleRecording}
              className={`w-10 h-10 shrink-0 rounded-full flex items-center justify-center transition-colors focus:outline-none active:scale-90 ${
                isRecording
                  ? 'bg-red-500 text-white animate-pulse shadow-lg shadow-red-500/30'
                  : 'bg-white/10 text-white/80 hover:bg-white/20'
              }`}
              aria-label={isRecording ? 'Stop Recording' : 'Record Voice Note'}
            >
              {isRecording ? <Square size={16} fill="currentColor" /> : <Mic size={20} />}
            </button>
          )}
        </div>
      </form>
    </>
  );
});

export default ChatComposer;
