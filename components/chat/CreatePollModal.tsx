"use client";

import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { BarChart2, Plus, Trash2, X } from 'lucide-react';
import { authFetch } from '../../utils/authFetch';
import { toast } from 'react-hot-toast';

interface CreatePollModalProps {
  isOpen: boolean;
  roomId: string;
  onClose: () => void;
  onPollCreated?: (poll: any, messageId: string) => void;
}

export default function CreatePollModal({
  isOpen,
  roomId,
  onClose,
  onPollCreated,
}: CreatePollModalProps) {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState<string[]>(['', '']);
  const [allowMultiple, setAllowMultiple] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  if (!isOpen) return null;

  const updateOption = (idx: number, val: string) => {
    setOptions((prev) => prev.map((o, i) => (i === idx ? val : o)));
  };

  const addOption = () => {
    if (options.length >= 6) return;
    setOptions((prev) => [...prev, '']);
  };

  const removeOption = (idx: number) => {
    if (options.length <= 2) return;
    setOptions((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanQ = question.trim();
    const cleanOpts = options.map((o) => o.trim()).filter(Boolean);
    if (cleanQ.length < 2) {
      toast.error('Please enter a poll question.');
      return;
    }
    if (cleanOpts.length < 2) {
      toast.error('Please add at least 2 options.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await authFetch('/api/pillar1/groups/polls', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomId,
          question: cleanQ,
          options: cleanOpts,
          allowMultiple,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'Could not create poll.');
      }
      toast.success('Poll launched!');
      onPollCreated?.(json.poll, json.messageId);
      setQuestion('');
      setOptions(['', '']);
      setAllowMultiple(false);
      onClose();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to launch poll');
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[99999] flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-0 sm:p-4">
      <motion.form
        onSubmit={handleSubmit}
        initial={{ y: '100%', opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: '100%', opacity: 0 }}
        transition={{ type: 'spring', damping: 26, stiffness: 260 }}
        className="w-full max-w-md bg-[#0E1118] border border-white/10 rounded-t-[28px] sm:rounded-3xl p-5 shadow-2xl space-y-4"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-black text-white flex items-center gap-2">
            <BarChart2 className="text-amber-400" size={20} /> Create Group Poll
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/70"
          >
            <X size={16} />
          </button>
        </div>

        <div>
          <label className="text-[11px] font-bold uppercase tracking-wider text-white/50 mb-1.5 block">
            Question
          </label>
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask the group something..."
            maxLength={200}
            className="w-full bg-white/5 border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-white/40 focus:outline-none focus:border-amber-400/50"
          />
        </div>

        <div className="space-y-2">
          <label className="text-[11px] font-bold uppercase tracking-wider text-white/50 block">
            Options
          </label>
          {options.map((opt, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <input
                type="text"
                value={opt}
                onChange={(e) => updateOption(idx, e.target.value)}
                placeholder={`Option ${idx + 1}`}
                maxLength={100}
                className="flex-1 bg-white/5 border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white placeholder-white/40 focus:outline-none focus:border-amber-400/50"
              />
              {options.length > 2 && (
                <button
                  type="button"
                  onClick={() => removeOption(idx)}
                  className="p-2 rounded-xl bg-white/5 hover:bg-red-500/20 text-white/50 hover:text-red-300"
                >
                  <Trash2 size={15} />
                </button>
              )}
            </div>
          ))}
          {options.length < 6 && (
            <button
              type="button"
              onClick={addOption}
              className="w-full py-2 rounded-xl border border-dashed border-white/20 text-xs font-bold text-white/70 hover:text-amber-300 hover:border-amber-400/40 flex items-center justify-center gap-1.5 transition-colors"
            >
              <Plus size={14} /> Add Option
            </button>
          )}
        </div>

        <label className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-white/[0.04] border border-white/10 cursor-pointer">
          <span className="text-xs font-bold text-white/80">Allow multiple answers</span>
          <input
            type="checkbox"
            checked={allowMultiple}
            onChange={(e) => setAllowMultiple(e.target.checked)}
            className="accent-amber-400 w-4 h-4"
          />
        </label>

        <button
          type="submit"
          disabled={submitting}
          className="w-full py-3 rounded-2xl bg-gradient-to-r from-amber-400 to-orange-500 text-black font-black text-sm hover:brightness-105 active:scale-[0.99] transition disabled:opacity-50"
        >
          {submitting ? 'Launching Poll...' : 'Launch Poll'}
        </button>
      </motion.form>
    </div>,
    document.body
  );
}
