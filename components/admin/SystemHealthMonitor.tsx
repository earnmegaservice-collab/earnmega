'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  RefreshCw,
  Copy,
  Check,
  X,
  Wrench,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { authFetch } from '@/utils/authFetch';

interface HealthCheckItem {
  id: string;
  label: string;
  category: 'schema' | 'table' | 'env';
  ok: boolean;
  code?: string | null;
  detail: string;
  sqlFix?: string;
}

interface HealthResponse {
  success: boolean;
  status: 'healthy' | 'degraded' | 'action_needed';
  checkedAt: string;
  summary: {
    totalChecks: number;
    passed: number;
    schemaIssues: number;
    envWarnings: number;
    staleSchemaCache: boolean;
  };
  checks: HealthCheckItem[];
  sqlFix: string;
}

export function SystemHealthMonitor({ compact = false }: { compact?: boolean }) {
  const [data, setData] = useState<HealthResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const runCheck = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/admin/health');
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success) {
        setData(json);
      }
    } catch {
      /* non-fatal */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void runCheck();
  }, [runCheck]);

  // Close cleanly on Escape key; never lock document.body scroll permanently
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const handleCopySql = () => {
    if (!data?.sqlFix) return;
    navigator.clipboard?.writeText(data.sqlFix);
    setCopied(true);
    toast.success('Copied SQL repair script! Paste into SQL Editor and run.');
    setTimeout(() => setCopied(false), 2000);
  };

  const status = data?.status || 'healthy';
  const pillStyle =
    status === 'action_needed'
      ? 'border-rose-500/50 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25'
      : status === 'degraded'
      ? 'border-amber-500/50 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
      : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25';

  const dotStyle =
    status === 'action_needed'
      ? 'bg-rose-400'
      : status === 'degraded'
      ? 'bg-amber-400'
      : 'bg-emerald-400';

  const pillText =
    loading && !data
      ? 'Checking...'
      : status === 'action_needed'
      ? `${data?.summary.schemaIssues || 1} SQL Fix`
      : status === 'degraded'
      ? `${data?.summary.envWarnings || 1} Warning`
      : 'Healthy';

  // Portal modal to document.body so parent sticky/backdrop-blur headers NEVER trap `position: fixed`!
  const modalNode =
    open && mounted
      ? createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="System Health and Diagnostics"
            className="fixed inset-0 z-[160] bg-black/75 backdrop-blur-md flex items-center justify-center p-3 sm:p-5"
            onClick={() => setOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-2xl max-h-[88dvh] flex flex-col overflow-hidden rounded-3xl border border-white/15 bg-[#0B0B12] shadow-2xl text-white"
            >
              {/* STICKY TOP HEADER BAR (ALWAYS VISIBLE, NEVER SCROLLS AWAY) */}
              <div className="shrink-0 flex items-center justify-between gap-2 px-4 sm:px-5 py-3.5 border-b border-white/10 bg-[#10101A]">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Activity className="w-4 h-4 sm:w-5 sm:h-5 text-amber-400 shrink-0" />
                    <h3 className="text-sm sm:text-base font-black truncate">
                      🩺 System Health &amp; Diagnostics
                    </h3>
                  </div>
                  <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                    Live DB schema, tables, PostgREST cache &amp; API health
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void runCheck()}
                    title="Re-Scan System Health"
                    className="p-2 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-white cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                    Close
                  </button>
                </div>
              </div>

              {/* CLEANLY BOUNDED SCROLLABLE BODY */}
              <div className="flex-1 min-h-0 max-h-[65dvh] overflow-y-auto overscroll-contain touch-pan-y p-3 sm:p-5 space-y-4">
                {loading && !data ? (
                  <div className="py-12 text-center text-xs text-zinc-400">
                    Running live system health checks...
                  </div>
                ) : data ? (
                  <>
                    <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
                      <div className="rounded-2xl border border-white/10 bg-black/40 p-3 text-center">
                        <div className="text-xl sm:text-2xl font-black text-emerald-300">
                          {data.summary.passed}/{data.summary.totalChecks}
                        </div>
                        <div className="text-[10px] uppercase font-bold text-zinc-400">
                          Checks Passing
                        </div>
                      </div>
                      <div className="rounded-2xl border border-white/10 bg-black/40 p-3 text-center">
                        <div
                          className={`text-xl sm:text-2xl font-black ${
                            data.summary.schemaIssues > 0 ? 'text-rose-400' : 'text-emerald-300'
                          }`}
                        >
                          {data.summary.schemaIssues}
                        </div>
                        <div className="text-[10px] uppercase font-bold text-zinc-400">
                          Schema Issues
                        </div>
                      </div>
                      <div className="rounded-2xl border border-white/10 bg-black/40 p-3 text-center">
                        <div
                          className={`text-xl sm:text-2xl font-black ${
                            data.summary.envWarnings > 0 ? 'text-amber-300' : 'text-emerald-300'
                          }`}
                        >
                          {data.summary.envWarnings}
                        </div>
                        <div className="text-[10px] uppercase font-bold text-zinc-400">
                          API Notes
                        </div>
                      </div>
                    </div>

                    {/* Live Checks Grid */}
                    <div className="space-y-2">
                      {data.checks.map((item) => (
                        <div
                          key={item.id}
                          className={`rounded-2xl border px-3.5 py-2.5 flex items-start justify-between gap-3 ${
                            item.ok
                              ? 'border-white/10 bg-white/[0.03]'
                              : item.category === 'env'
                              ? 'border-amber-500/35 bg-amber-950/20'
                              : 'border-rose-500/45 bg-rose-950/25'
                          }`}
                        >
                          <div className="flex items-start gap-2.5 min-w-0">
                            {item.ok ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                            ) : item.category === 'env' ? (
                              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                            ) : (
                              <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                            )}
                            <div className="min-w-0">
                              <div className="text-xs font-black text-white font-mono break-all">
                                {item.label}
                              </div>
                              <div className="text-[11px] text-zinc-400 break-words">
                                {item.detail}
                              </div>
                            </div>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase shrink-0 ${
                              item.ok
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : item.category === 'env'
                                ? 'bg-amber-500/20 text-amber-200'
                                : 'bg-rose-500/25 text-rose-200'
                            }`}
                          >
                            {item.ok ? 'OK' : item.code || 'FIX'}
                          </span>
                        </div>
                      ))}
                    </div>

                    {/* 1-Tap Copyable SQL Repair Box */}
                    <div className="rounded-2xl border border-amber-400/35 bg-black/70 p-3.5 sm:p-4 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-black text-amber-300">
                          <Wrench className="w-4 h-4 shrink-0" />
                          1-Tap Copyable SQL Fix &amp; Schema Reload
                        </div>
                        <button
                          type="button"
                          onClick={handleCopySql}
                          className="px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-black font-black text-xs inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          {copied ? 'Copied!' : 'Copy SQL Fix'}
                        </button>
                      </div>
                      <pre className="text-[11px] font-mono text-emerald-200 bg-[#050508] border border-white/10 rounded-xl p-3 overflow-x-auto whitespace-pre-wrap break-words">
                        {data.sqlFix}
                      </pre>
                    </div>
                  </>
                ) : (
                  <div className="py-10 text-center text-xs text-zinc-400">
                    Could not load diagnostics right now. Tap Refresh above to retry.
                  </div>
                )}
              </div>

              {/* STICKY BOTTOM CLOSE BAR (INSTANT 1-TAP EXIT EVEN AFTER SCROLLING) */}
              <div className="shrink-0 px-4 sm:px-5 py-3 border-t border-white/10 bg-[#10101A]">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="w-full py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-white font-bold text-sm transition active:scale-[0.99] cursor-pointer"
                >
                  Close Diagnostics
                </button>
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          void runCheck();
        }}
        className={`inline-flex items-center gap-1.5 rounded-xl border font-bold transition cursor-pointer ${pillStyle} ${
          compact ? 'h-10 px-2.5 text-[11px]' : 'w-full py-2.5 px-3 text-xs justify-between'
        }`}
        title="System Health & Diagnostics"
      >
        <span className="inline-flex items-center gap-1.5 min-w-0">
          <span className={`w-2 h-2 rounded-full animate-pulse shrink-0 ${dotStyle}`} />
          <span className="truncate">🩺 {compact ? 'Health' : 'System Health'}</span>
        </span>
        <span className="text-[10px] font-black uppercase tracking-wider opacity-90 shrink-0">
          {pillText}
        </span>
      </button>

      {modalNode}
    </>
  );
}
