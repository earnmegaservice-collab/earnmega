'use client';

import React, { useEffect, useState } from 'react';
import {
  X,
  BarChart3,
  HelpCircle,
  Sparkles,
  Crown,
  Check,
  Clock,
  Pin,
  Mic,
  Palette,
  Send,
  Trash2,
} from 'lucide-react';
import type { LiveVisualFilter, LiveVoiceEffect } from './LiveMediaCanvas';

export interface LivePollOption {
  id: string;
  text: string;
}

export interface LivePollData {
  id: string;
  streamId: string;
  question: string;
  options: LivePollOption[];
  durationSeconds: number;
  endsAt: string;
  isActive: boolean;
  counts: Record<string, number>;
  totalVotes: number;
  votedOptionId: string | null;
}

export interface LiveQuestionData {
  id: string;
  stream_id: string;
  user_id: string;
  username: string;
  avatar_url?: string | null;
  question: string;
  is_spotlighted: boolean;
  is_answered: boolean;
  created_at: string;
}

function fmtSeconds(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

/**
 * Isolated StreamTimer leaf component — ticking every second NEVER re-renders LiveKit video, chat, or overlays!
 */
export const StreamTimer = React.memo(function StreamTimer({
  streamStartMs,
  className = '',
}: {
  streamStartMs: number | null;
  className?: string;
}) {
  const [elapsed, setElapsed] = useState<number>(() =>
    streamStartMs ? Math.max(0, Math.floor((Date.now() - streamStartMs) / 1000)) : 0
  );

  useEffect(() => {
    if (!streamStartMs) {
      setElapsed(0);
      return;
    }
    const tick = () => setElapsed(Math.max(0, Math.floor((Date.now() - streamStartMs) / 1000)));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [streamStartMs]);

  return <span className={`tabular-nums ${className}`}>{fmtSeconds(elapsed)}</span>;
});

/**
 * Compact floating live poll widget with animated % bars & countdown (ZERO backdrop-blur!)
 */
export const LivePollWidget = React.memo(function LivePollWidget({
  poll,
  isHost,
  isBlocked,
  onVote,
  onClosePoll,
  onDismissLocal,
}: {
  poll: LivePollData;
  isHost: boolean;
  isBlocked: boolean;
  onVote: (pollId: string, optionId: string) => void;
  onClosePoll: (pollId: string) => void;
  onDismissLocal: () => void;
}) {
  const [secondsLeft, setSecondsLeft] = useState<number>(() =>
    Math.max(0, Math.ceil((new Date(poll.endsAt).getTime() - Date.now()) / 1000))
  );

  useEffect(() => {
    const tick = () => {
      setSecondsLeft(Math.max(0, Math.ceil((new Date(poll.endsAt).getTime() - Date.now()) / 1000)));
    };
    tick();
    if (!poll.isActive) return;
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [poll.endsAt, poll.isActive]);

  const isEnded = !poll.isActive || secondsLeft <= 0;
  const maxVotes = Math.max(0, ...poll.options.map((o) => Number(poll.counts[o.id] || 0)));

  return (
    <div className="w-full max-w-[290px] rounded-2xl bg-black/75 border border-amber-400/35 p-3 shadow-2xl transform-gpu">
      <div className="flex items-start justify-between gap-2 mb-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <BarChart3 className="h-3.5 w-3.5 text-amber-400 shrink-0" />
          <span className="text-[11px] font-black text-white leading-snug line-clamp-2">
            {poll.question}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <span
            className={`px-1.5 py-0.5 rounded-full text-[9px] font-black uppercase ${
              isEnded
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                : 'bg-pink-500/25 text-pink-200 border border-pink-400/40'
            }`}
          >
            {isEnded ? 'Ended' : `${secondsLeft}s`}
          </span>
          {(isHost || isEnded) && (
            <button
              type="button"
              onClick={() => (isHost && !isEnded ? onClosePoll(poll.id) : onDismissLocal())}
              className="p-0.5 rounded-full bg-white/10 hover:bg-white/20 text-white/70"
              aria-label="Close poll"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      <div className="space-y-1.5">
        {poll.options.map((opt) => {
          const count = Number(poll.counts[opt.id] || 0);
          const pct = poll.totalVotes > 0 ? Math.round((count / poll.totalVotes) * 100) : 0;
          const isMine = poll.votedOptionId === opt.id;
          const isWinner = isEnded && maxVotes > 0 && count === maxVotes;
          const canClick = !isEnded && !poll.votedOptionId && !isBlocked;

          return (
            <button
              key={opt.id}
              type="button"
              disabled={!canClick && !isBlocked}
              onClick={() => onVote(poll.id, opt.id)}
              className={`relative w-full overflow-hidden rounded-xl border text-left px-2.5 py-1.5 transition active:scale-[0.98] ${
                isWinner
                  ? 'border-emerald-400/70 bg-emerald-950/50'
                  : isMine
                  ? 'border-amber-400/70 bg-amber-950/40'
                  : 'border-white/15 bg-white/5 hover:bg-white/10'
              }`}
            >
              <div
                style={{ width: `${poll.votedOptionId || isEnded || isHost ? pct : 0}%` }}
                className={`absolute inset-y-0 left-0 transition-all duration-300 ${
                  isWinner ? 'bg-emerald-500/35' : isMine ? 'bg-amber-400/30' : 'bg-white/15'
                }`}
              />
              <div className="relative z-10 flex items-center justify-between gap-2 text-[11px] font-bold">
                <span className="truncate text-white flex items-center gap-1">
                  {isWinner && <span>🏆</span>}
                  {isMine && <Check className="h-3 w-3 text-amber-300 shrink-0" />}
                  {opt.text}
                </span>
                {(poll.votedOptionId || isEnded || isHost) && (
                  <span className="text-[10px] font-black text-amber-200 tabular-nums shrink-0">
                    {pct}%
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      <div className="mt-1.5 flex items-center justify-between text-[9px] font-semibold text-white/55">
        <span>{poll.totalVotes} {poll.totalVotes === 1 ? 'vote' : 'votes'}</span>
        <span>{isEnded ? 'Final Results' : poll.votedOptionId ? 'Voted' : 'Tap an option'}</span>
      </div>
    </div>
  );
});

/**
 * Floating Q&A Spotlight Card (ZERO backdrop-blur!)
 */
export const SpotlightQuestionCard = React.memo(function SpotlightQuestionCard({
  question,
  isHost,
  onDismiss,
}: {
  question: LiveQuestionData;
  isHost: boolean;
  onDismiss: (id: string) => void;
}) {
  return (
    <div className="w-full max-w-[320px] rounded-2xl bg-[#0d0e16]/92 border border-cyan-400/50 p-3 shadow-2xl transform-gpu">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-cyan-300">
          <Sparkles className="h-3 w-3" />
          <span>Q&amp;A Spotlight</span>
        </div>
        {isHost && (
          <button
            type="button"
            onClick={() => onDismiss(question.id)}
            className="rounded-full bg-white/10 hover:bg-white/20 px-2 py-0.5 text-[10px] font-bold text-white/80"
          >
            Dismiss
          </button>
        )}
      </div>
      <p className="mt-1 text-xs font-bold text-white leading-snug">{question.question}</p>
      <p className="mt-1 text-[10px] font-semibold text-white/55">Asked by @{question.username}</p>
    </div>
  );
});

/**
 * Lightweight pure-CSS Goal Smashed Celebration Banner (no canvas, zero lag!)
 */
const CONFETTI_COLORS = ['#F5C451', '#EC4899', '#10B981', '#00E5FF', '#A855F7', '#F97316'];
export const GoalCelebrationBanner = React.memo(function GoalCelebrationBanner({
  goalTitle,
  goalTarget,
}: {
  goalTitle: string;
  goalTarget: number;
}) {
  return (
    <div className="pointer-events-none fixed inset-x-0 top-24 z-[85] flex flex-col items-center overflow-hidden">
      <div className="relative flex flex-col items-center">
        {Array.from({ length: 14 }).map((_, i) => {
          const left = (i - 6.5) * 18;
          const drift = ((i % 2 === 0 ? 1 : -1) * (18 + (i % 4) * 12));
          return (
            <span
              key={i}
              className="horpal-confetti-piece absolute top-0 h-2.5 w-1.5 rounded-sm"
              style={
                {
                  left: `calc(50% + ${left}px)`,
                  backgroundColor: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
                  animationDelay: `${(i % 5) * 0.08}s`,
                  '--confetti-x': `${drift}px`,
                } as React.CSSProperties
              }
            />
          );
        })}
        <div className="rounded-full bg-gradient-to-r from-amber-500 via-pink-500 to-purple-600 px-5 py-2 border border-amber-200/70 shadow-2xl text-center">
          <div className="text-xs sm:text-sm font-black uppercase tracking-wider text-white">
            🎉 GOAL SMASHED!
          </div>
          <div className="text-[10px] font-bold text-amber-100">
            {goalTitle} • {goalTarget.toLocaleString()} Coins
          </div>
        </div>
      </div>
    </div>
  );
});

/**
 * Host Modal: Launch Poll
 */
export function LaunchPollModal({
  isOpen,
  onClose,
  onLaunch,
}: {
  isOpen: boolean;
  onClose: () => void;
  onLaunch: (data: { question: string; options: string[]; durationSeconds: number }) => Promise<void>;
}) {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState<string[]>(['', '']);
  const [durationSeconds, setDurationSeconds] = useState<number>(60);
  const [submitting, setSubmitting] = useState(false);

  if (!isOpen) return null;

  const canSubmit =
    question.trim().length > 0 && options.filter((o) => o.trim().length > 0).length >= 2;

  return (
    <div
      className="fixed inset-0 z-[100020] flex items-end sm:items-center justify-center bg-black/75 p-3"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-3xl bg-[#0d0e16] border border-white/15 p-5 shadow-2xl text-white space-y-4"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-black flex items-center gap-2">
            <BarChart3 className="h-5 w-5 text-amber-400" />
            Launch Live Poll
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full bg-white/10 hover:bg-white/20"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-2.5">
          <input
            type="text"
            value={question}
            maxLength={140}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask viewers a question..."
            className="w-full rounded-xl bg-black/60 border border-white/15 px-3.5 py-2.5 text-sm text-white placeholder-white/40 focus:outline-none focus:border-amber-400"
          />

          <div className="space-y-2">
            {options.map((opt, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <input
                  type="text"
                  value={opt}
                  maxLength={80}
                  onChange={(e) => {
                    const next = [...options];
                    next[idx] = e.target.value;
                    setOptions(next);
                  }}
                  placeholder={`Option ${idx + 1}`}
                  className="flex-1 rounded-xl bg-black/60 border border-white/15 px-3 py-2 text-sm text-white placeholder-white/40 focus:outline-none focus:border-amber-400"
                />
                {options.length > 2 && (
                  <button
                    type="button"
                    onClick={() => setOptions((prev) => prev.filter((_, i) => i !== idx))}
                    className="p-2 rounded-xl bg-white/5 hover:bg-rose-500/20 text-white/60 hover:text-rose-300"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}
            {options.length < 4 && (
              <button
                type="button"
                onClick={() => setOptions((prev) => [...prev, ''])}
                className="w-full py-1.5 rounded-xl border border-dashed border-white/20 text-xs font-bold text-white/65 hover:text-white hover:border-white/40"
              >
                + Add Option
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 pt-1">
            <Clock className="h-3.5 w-3.5 text-white/60" />
            <span className="text-xs font-bold text-white/70">Duration:</span>
            {[30, 60, 120].map((sec) => (
              <button
                key={sec}
                type="button"
                onClick={() => setDurationSeconds(sec)}
                className={`px-2.5 py-1 rounded-full text-xs font-black border transition ${
                  durationSeconds === sec
                    ? 'bg-amber-400 text-black border-amber-300'
                    : 'bg-white/5 text-white/70 border-white/15 hover:bg-white/10'
                }`}
              >
                {sec === 120 ? '2m' : `${sec}s`}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          disabled={!canSubmit || submitting}
          onClick={async () => {
            if (!canSubmit) return;
            setSubmitting(true);
            try {
              await onLaunch({
                question: question.trim(),
                options: options.map((o) => o.trim()).filter(Boolean),
                durationSeconds,
              });
              setQuestion('');
              setOptions(['', '']);
              onClose();
            } finally {
              setSubmitting(false);
            }
          }}
          className="w-full py-3 rounded-xl bg-gradient-to-r from-amber-400 to-pink-500 text-black font-black text-sm uppercase tracking-wider disabled:opacity-40"
        >
          {submitting ? 'Launching...' : 'Launch Poll'}
        </button>
      </div>
    </div>
  );
}

/**
 * Live Q&A Drawer (Viewer Ask box + Host Question queue & Spotlight)
 */
export function LiveQaDrawer({
  isOpen,
  onClose,
  isHost,
  isBlocked,
  isMuted,
  questions,
  onAsk,
  onSpotlight,
  onDismissQuestion,
  onBlockedTap,
}: {
  isOpen: boolean;
  onClose: () => void;
  isHost: boolean;
  isBlocked: boolean;
  isMuted: boolean;
  questions: LiveQuestionData[];
  onAsk: (question: string) => Promise<void>;
  onSpotlight: (question: LiveQuestionData) => Promise<void>;
  onDismissQuestion: (questionId: string) => Promise<void>;
  onBlockedTap: () => void;
}) {
  const [text, setText] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[100020] flex items-end justify-center bg-black/70"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[72dvh] rounded-t-3xl bg-[#0d0e16] border-t border-white/15 flex flex-col text-white shadow-2xl"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <h3 className="text-base font-black flex items-center gap-2">
            <HelpCircle className="h-5 w-5 text-cyan-400" />
            {isHost ? `Live Q&A Queue (${questions.length})` : 'Ask the Host a Question'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full bg-white/10 hover:bg-white/20"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {questions.length === 0 ? (
            <p className="py-10 text-center text-xs text-white/45">
              {isHost
                ? 'No questions yet. Viewers can tap Ask to drop questions here!'
                : 'Be the first to ask a question for the host to spotlight!'}
            </p>
          ) : (
            questions.map((q) => (
              <div
                key={q.id}
                className={`rounded-2xl border p-3 ${
                  q.is_spotlighted
                    ? 'bg-cyan-950/50 border-cyan-400/50'
                    : 'bg-white/5 border-white/10'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-[11px] font-bold text-cyan-300">@{q.username}</span>
                  {q.is_spotlighted && (
                    <span className="text-[9px] font-black uppercase bg-cyan-400 text-black px-1.5 py-0.5 rounded-full">
                      On Screen
                    </span>
                  )}
                </div>
                <p className="text-sm font-medium text-white leading-snug">{q.question}</p>
                {isHost && (
                  <div className="mt-2.5 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void onSpotlight(q)}
                      className="flex-1 py-1.5 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-black text-xs font-black flex items-center justify-center gap-1"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      {q.is_spotlighted ? 'Spotlighted' : 'Spotlight on Screen'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDismissQuestion(q.id)}
                      className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-rose-500/25 text-white/80 text-xs font-bold"
                    >
                      Dismiss
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        {!isHost && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (isBlocked) {
                onBlockedTap();
                return;
              }
              if (isMuted || !text.trim() || submitting) return;
              setSubmitting(true);
              try {
                await onAsk(text.trim());
                setText('');
              } finally {
                setSubmitting(false);
              }
            }}
            onClick={() => {
              if (isBlocked) onBlockedTap();
            }}
            className="p-4 border-t border-white/10 flex items-center gap-2"
          >
            <input
              type="text"
              value={text}
              maxLength={240}
              readOnly={isBlocked || isMuted}
              onChange={(e) => setText(e.target.value)}
              placeholder={
                isBlocked
                  ? "🚫 Blocked from asking in this live"
                  : isMuted
                  ? "🔇 Muted by host"
                  : "Type your question..."
              }
              className="flex-1 rounded-full bg-black/60 border border-white/15 px-4 py-2.5 text-sm text-white placeholder-white/45 focus:outline-none focus:border-cyan-400"
            />
            <button
              type="submit"
              disabled={!text.trim() || submitting || isBlocked || isMuted}
              className="h-10 w-10 rounded-full bg-cyan-400 text-black flex items-center justify-center disabled:opacity-40"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

/**
 * Host Modal: Edit Live Goal Title & Coin Target
 */
export function EditGoalModal({
  isOpen,
  initialTitle,
  initialTarget,
  onClose,
  onSave,
}: {
  isOpen: boolean;
  initialTitle: string;
  initialTarget: number;
  onClose: () => void;
  onSave: (title: string, target: number) => Promise<void>;
}) {
  const [title, setTitle] = useState(initialTitle);
  const [target, setTarget] = useState(String(initialTarget));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setTitle(initialTitle || 'Live Gift Goal');
      setTarget(String(initialTarget || 500));
    }
  }, [isOpen, initialTitle, initialTarget]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[100020] flex items-center justify-center bg-black/75 p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-3xl bg-[#0d0e16] border border-amber-400/35 p-5 shadow-2xl text-white space-y-4"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-black flex items-center gap-2 text-amber-300">
            <Crown className="h-5 w-5" />
            Edit Live Coin Goal
          </h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded-full bg-white/10">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3">
          <div>
            <label className="text-[11px] font-bold uppercase tracking-wider text-white/60 block mb-1">
              Goal Title
            </label>
            <input
              type="text"
              value={title}
              maxLength={80}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Shoutouts & Music"
              className="w-full rounded-xl bg-black/60 border border-white/15 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-amber-400"
            />
          </div>
          <div>
            <label className="text-[11px] font-bold uppercase tracking-wider text-white/60 block mb-1">
              Target Coins
            </label>
            <input
              type="number"
              min={10}
              max={10000000}
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              className="w-full rounded-xl bg-black/60 border border-white/15 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-amber-400"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[250, 500, 1000, 2500, 5000].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setTarget(String(preset))}
                className="px-2.5 py-1 rounded-full bg-white/10 hover:bg-amber-400/25 border border-white/15 text-[11px] font-bold text-amber-200"
              >
                {preset.toLocaleString()}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={async () => {
            const num = Math.max(10, Math.round(Number(target) || 500));
            setSaving(true);
            try {
              await onSave(title.trim() || 'Live Gift Goal', num);
              onClose();
            } finally {
              setSaving(false);
            }
          }}
          className="w-full py-3 rounded-xl bg-gradient-to-r from-amber-400 to-yellow-500 text-black font-black text-sm uppercase tracking-wider disabled:opacity-50"
        >
          {saving ? 'Saving...' : 'Save Goal'}
        </button>
      </div>
    </div>
  );
}

/**
 * Host Modal: Pin Custom Announcement
 */
export function PinAnnouncementModal({
  isOpen,
  initialMessage,
  onClose,
  onPin,
}: {
  isOpen: boolean;
  initialMessage: string;
  onClose: () => void;
  onPin: (message: string) => Promise<void>;
}) {
  const [message, setMessage] = useState(initialMessage);

  useEffect(() => {
    if (isOpen) setMessage(initialMessage || '');
  }, [isOpen, initialMessage]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[100020] flex items-center justify-center bg-black/75 p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-3xl bg-[#0d0e16] border border-amber-400/35 p-5 shadow-2xl text-white space-y-4"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-black flex items-center gap-2 text-amber-300">
            <Pin className="h-4 w-4" />
            Pin Announcement
          </h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded-full bg-white/10">
            <X className="h-4 w-4" />
          </button>
        </div>

        <input
          type="text"
          maxLength={220}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Write a message to pin above chat..."
          className="w-full rounded-xl bg-black/60 border border-white/15 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-amber-400"
        />

        <div className="flex gap-2">
          {initialMessage && (
            <button
              type="button"
              onClick={async () => {
                await onPin('');
                onClose();
              }}
              className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-rose-500/25 text-white/80 text-xs font-bold"
            >
              Unpin
            </button>
          )}
          <button
            type="button"
            onClick={async () => {
              await onPin(message.trim());
              onClose();
            }}
            className="flex-1 py-2.5 rounded-xl bg-amber-400 text-black font-black text-xs uppercase tracking-wider"
          >
            Pin to Top
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Host Sheet: Studio FX (Zero-cost CSS Visual Filters + Bypass-Default Voice FX)
 */
export function StudioFxSheet({
  isOpen,
  voiceEffect,
  visualFilter,
  onSelectVoice,
  onSelectVisual,
  onClose,
}: {
  isOpen: boolean;
  voiceEffect: LiveVoiceEffect;
  visualFilter: LiveVisualFilter;
  onSelectVoice: (fx: LiveVoiceEffect) => void;
  onSelectVisual: (filter: LiveVisualFilter) => void;
  onClose: () => void;
}) {
  if (!isOpen) return null;

  const voiceOptions: Array<{ id: LiveVoiceEffect; label: string; desc: string }> = [
    { id: 'none', label: 'Off (Raw HD)', desc: 'Zero-latency hardware mic' },
    { id: 'studio', label: 'Studio Crisp', desc: 'Clean vocal boost' },
    { id: 'warm', label: 'Warm Radio', desc: 'Rich broadcast tone' },
    { id: 'echo', label: 'Concert Echo', desc: 'Light subtle delay' },
  ];

  const visualOptions: Array<{ id: LiveVisualFilter; label: string }> = [
    { id: 'none', label: 'Natural' },
    { id: 'glow', label: 'Studio Glow' },
    { id: 'warm', label: 'Warm' },
    { id: 'crisp', label: 'Crisp' },
  ];

  return (
    <div
      className="fixed inset-0 z-[100020] flex items-end justify-center bg-black/70"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-t-3xl bg-[#0d0e16] border-t border-white/15 p-5 pb-8 text-white space-y-5 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-black flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-pink-400" />
            Studio FX (Zero-Lag)
          </h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded-full bg-white/10">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-white/60">
            <Mic className="h-3.5 w-3.5 text-emerald-400" />
            Voice Effect
          </div>
          <div className="grid grid-cols-2 gap-2">
            {voiceOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onSelectVoice(opt.id)}
                className={`rounded-2xl border p-3 text-left transition ${
                  voiceEffect === opt.id
                    ? 'bg-emerald-500/20 border-emerald-400/60 text-white'
                    : 'bg-white/5 border-white/10 text-white/75 hover:bg-white/10'
                }`}
              >
                <div className="text-xs font-black">{opt.label}</div>
                <div className="text-[10px] text-white/50 mt-0.5">{opt.desc}</div>
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-white/60">
            <Palette className="h-3.5 w-3.5 text-amber-400" />
            Camera Filter (GPU CSS)
          </div>
          <div className="grid grid-cols-4 gap-2">
            {visualOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onSelectVisual(opt.id)}
                className={`rounded-xl border py-2.5 text-center text-xs font-black transition ${
                  visualFilter === opt.id
                    ? 'bg-amber-400 text-black border-amber-300'
                    : 'bg-white/5 border-white/10 text-white/80 hover:bg-white/10'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
