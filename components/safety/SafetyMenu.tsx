'use client';

import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { MoreHorizontal, ShieldAlert, Ban, X, Loader2 } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { authFetch } from '../../utils/authFetch';

interface SafetyMenuProps {
  targetId: string;
  targetName?: string;
  onBlocked?: (targetId: string) => void;
  className?: string;
}

const REPORT_REASONS = [
  { value: 'harassment', label: 'Harassment or abusive behavior' },
  { value: 'fake_profile', label: 'Fake profile / impersonation' },
  { value: 'underage', label: 'Possible underage user (<13 or wrong tier)' },
  { value: 'inappropriate_photos', label: 'Inappropriate photos' },
  { value: 'scam', label: 'Scam or spam' },
  { value: 'other', label: 'Other safety concern' },
] as const;

export function SafetyMenu({ targetId, targetName, onBlocked, className = '' }: SafetyMenuProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reason, setReason] = useState<(typeof REPORT_REASONS)[number]['value']>('harassment');
  const [details, setDetails] = useState('');
  const [isBusy, setIsBusy] = useState(false);

  if (!targetId) return null;

  const handleBlock = async () => {
    setMenuOpen(false);
    const label = targetName ? `@${targetName}` : 'this user';
    if (typeof window !== 'undefined' && !window.confirm(`Block ${label}? You will no longer see each other.`)) {
      return;
    }
    setIsBusy(true);
    try {
      const res = await authFetch('/api/pillar1/safety', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'block', targetId }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        toast.error(data?.error || 'Could not block user.');
        return;
      }
      toast.success(`Blocked ${label}`);
      if (onBlocked) onBlocked(targetId);
    } catch {
      toast.error('Could not block user.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleReportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsBusy(true);
    try {
      const res = await authFetch('/api/pillar1/safety', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'report',
          targetId,
          reason,
          details: details.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        toast.error(data?.error || 'Could not submit report.');
        return;
      }
      toast.success(data.duplicate ? 'Report already submitted for review.' : 'Report submitted safely.');
      setReportOpen(false);
      setDetails('');
    } catch {
      toast.error('Could not submit report.');
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div className={`relative ${className}`} onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        disabled={isBusy}
        onClick={(e) => {
          e.stopPropagation();
          setMenuOpen((prev) => !prev);
        }}
        className="w-10 h-10 rounded-full bg-black/60 hover:bg-black/85 backdrop-blur-md border border-white/20 text-white flex items-center justify-center shadow-lg transition active:scale-95"
        aria-label="Safety options"
        title="Safety options"
      >
        <MoreHorizontal size={20} />
      </button>

      {menuOpen && (
        <>
          <div
            className="fixed inset-0 z-[100040]"
            onClick={(e) => {
              e.stopPropagation();
              setMenuOpen(false);
            }}
          />
          <div className="absolute right-0 top-12 z-[100060] min-w-[180px] rounded-2xl bg-[#0d0d12]/95 backdrop-blur-2xl border border-white/15 p-1.5 shadow-2xl">
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setReportOpen(true);
              }}
              className="w-full px-3 py-2.5 rounded-xl text-left text-xs font-bold text-amber-300 hover:bg-white/10 flex items-center gap-2.5"
            >
              <ShieldAlert size={15} /> Report User
            </button>
            <button
              type="button"
              onClick={() => void handleBlock()}
              className="w-full px-3 py-2.5 rounded-xl text-left text-xs font-bold text-rose-400 hover:bg-white/10 flex items-center gap-2.5"
            >
              <Ban size={15} /> Block User
            </button>
          </div>
        </>
      )}

      {reportOpen &&
        typeof window !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[100100] bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
            onClick={() => !isBusy && setReportOpen(false)}
          >
            <form
              onSubmit={handleReportSubmit}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-3xl bg-[#0c0c10] border border-white/15 p-6 space-y-4 shadow-2xl text-white"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-black flex items-center gap-2">
                  <ShieldAlert size={18} className="text-rose-400" />
                  Report {targetName ? `@${targetName}` : 'User'}
                </h3>
                <button
                  type="button"
                  onClick={() => setReportOpen(false)}
                  className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="space-y-2">
                {REPORT_REASONS.map((r) => (
                  <button
                    key={r.value}
                    type="button"
                    onClick={() => setReason(r.value)}
                    className={`w-full text-left px-3.5 py-2.5 rounded-xl text-xs font-bold border transition ${
                      reason === r.value
                        ? 'bg-rose-500/20 border-rose-400 text-rose-200'
                        : 'bg-white/5 border-white/10 text-white/75 hover:bg-white/10'
                    }`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>

              <textarea
                rows={3}
                maxLength={1000}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                placeholder="Optional details for our safety team..."
                className="w-full p-3 rounded-xl bg-black/60 border border-white/15 text-xs text-white outline-none focus:border-rose-400 resize-none"
              />

              <div className="flex gap-2.5">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setReportOpen(false)}
                  className="flex-1 py-2.5 rounded-xl bg-white/10 text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isBusy}
                  className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-black flex items-center justify-center gap-1.5 disabled:opacity-60"
                >
                  {isBusy ? <Loader2 size={14} className="animate-spin" /> : null}
                  <span>Submit Report</span>
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}
    </div>
  );
}

export default SafetyMenu;
