"use client";

import React, { useState } from 'react';
import { BarChart2, Check } from 'lucide-react';
import { authFetch } from '../../utils/authFetch';
import { toast } from 'react-hot-toast';

export interface GroupPollData {
  id: string;
  room_id: string;
  message_id?: string | null;
  question: string;
  options: string[];
  allow_multiple?: boolean;
  is_closed?: boolean;
  counts?: number[];
  total_votes?: number;
  my_votes?: number[];
  voters_by_option?: string[][];
}

interface GroupPollCardProps {
  poll: GroupPollData;
  roomId: string;
  currentUserId: string;
  onPollUpdated?: (updated: GroupPollData) => void;
}

const GroupPollCard = React.memo(function GroupPollCard({
  poll,
  roomId,
  currentUserId,
  onPollUpdated,
}: GroupPollCardProps) {
  const [votingIdx, setVotingIdx] = useState<number | null>(null);

  const options = Array.isArray(poll.options) ? poll.options : [];
  const votersByOption = Array.isArray(poll.voters_by_option) ? poll.voters_by_option : [];
  const counts = options.map((_, i) =>
    Array.isArray(votersByOption[i])
      ? votersByOption[i].length
      : Array.isArray(poll.counts)
      ? Number(poll.counts[i] || 0)
      : 0
  );
  const totalVotes = counts.reduce((acc, c) => acc + c, 0);
  const myVotes = new Set<number>(
    votersByOption.length > 0
      ? votersByOption
          .map((list, i) => (Array.isArray(list) && list.includes(currentUserId) ? i : -1))
          .filter((i) => i >= 0)
      : Array.isArray(poll.my_votes)
      ? poll.my_votes
      : []
  );

  const handleVote = async (optionIndex: number) => {
    if (poll.is_closed || votingIdx !== null || !poll.id) return;
    setVotingIdx(optionIndex);
    try {
      const res = await authFetch('/api/pillar1/groups/polls', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pollId: poll.id,
          roomId,
          optionIndex,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.poll) {
        toast.error(json?.error || 'Vote failed');
        return;
      }
      onPollUpdated?.(json.poll);
    } catch {
      toast.error('Could not record vote');
    } finally {
      setVotingIdx(null);
    }
  };

  return (
    <div className="min-w-[230px] max-w-[300px] bg-black/35 border border-amber-400/25 rounded-2xl p-3 space-y-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-amber-300">
          <BarChart2 size={12} /> Group Poll
        </div>
        <span className="text-[10px] text-white/50 font-semibold">
          {totalVotes} {totalVotes === 1 ? 'vote' : 'votes'}
        </span>
      </div>

      <p className="text-sm font-bold text-white leading-snug">{poll.question}</p>

      <div className="space-y-1.5">
        {options.map((opt, idx) => {
          const count = counts[idx] || 0;
          const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
          const voted = myVotes.has(idx);
          return (
            <button
              key={idx}
              type="button"
              disabled={poll.is_closed || votingIdx !== null}
              onClick={() => handleVote(idx)}
              className={`relative w-full text-left overflow-hidden rounded-xl border px-3 py-2 transition-all active:scale-[0.99] ${
                voted
                  ? 'border-amber-400/70 bg-amber-500/15'
                  : 'border-white/10 bg-white/[0.04] hover:bg-white/[0.08]'
              }`}
            >
              <div
                className={`absolute inset-y-0 left-0 transition-all duration-500 ease-out ${
                  voted ? 'bg-amber-400/30' : 'bg-white/10'
                }`}
                style={{ width: `${pct}%` }}
              />
              <div className="relative z-10 flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-white truncate">
                  {voted && (
                    <span className="w-4 h-4 rounded-full bg-amber-400 text-black flex items-center justify-center shrink-0">
                      <Check size={10} strokeWidth={3} />
                    </span>
                  )}
                  <span className="truncate">{opt}</span>
                </span>
                <span className="text-[11px] font-black text-white/80 shrink-0">
                  {pct}%
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {poll.allow_multiple && (
        <p className="text-[10px] text-white/40 font-medium">Multiple choices allowed</p>
      )}
    </div>
  );
});

export default GroupPollCard;
