'use client';

import React, { useEffect, useState, useCallback, useRef } from 'react';
import { Mail, Send, FlaskConical, Play, Pause, RefreshCw, Eye } from 'lucide-react';
import toast from 'react-hot-toast';
import { authFetch } from '@/utils/authFetch';

type AudienceKey = 'all_real' | 'pillar1' | 'pillar2' | 'pillar3' | 'pillar4';

const AUDIENCE_OPTIONS: { key: AudienceKey; label: string }[] = [
  { key: 'all_real', label: 'All Real Users' },
  { key: 'pillar1', label: 'Pillar 1 Users' },
  { key: 'pillar2', label: 'Pillar 2 Affiliates' },
  { key: 'pillar3', label: 'Pillar 3 AI Users' },
  { key: 'pillar4', label: 'Pillar 4 Clients' },
];

export function EmailBroadcastStudio() {
  const [counts, setCounts] = useState<Record<AudienceKey, number>>({
    all_real: 0,
    pillar1: 0,
    pillar2: 0,
    pillar3: 0,
    pillar4: 0,
  });
  const [quota, setQuota] = useState({ usedToday: 0, dailyLimit: 400, remainingToday: 400 });
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [audience, setAudience] = useState<AudienceKey>('all_real');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('Hi {{first_name}},\n\n');
  const [ctaLabel, setCtaLabel] = useState('Open HorPal →');
  const [ctaUrl, setCtaUrl] = useState('https://www.horpal.com');
  const [showPreview, setShowPreview] = useState(false);

  const [testing, setTesting] = useState(false);
  const [sending, setSending] = useState(false);
  const [activeProgress, setActiveProgress] = useState<{
    id: string;
    sent: number;
    total: number;
    remaining: number;
  } | null>(null);
  const stopFlagRef = useRef(false);

  const load = useCallback(async () => {
    try {
      const res = await authFetch('/api/admin/email-broadcast');
      const json = await res.json().catch(() => ({}));
      if (res.ok && json?.success) {
        if (json.counts) setCounts(json.counts);
        if (json.quota) setQuota(json.quota);
        setCampaigns(json.campaigns || []);
      }
    } catch {
      toast.error('Failed to load Email Broadcast Studio');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const sendTestToSelf = async () => {
    if (!subject.trim() || !body.trim()) {
      toast.error('Enter a Subject and Message Body first');
      return;
    }
    setTesting(true);
    try {
      const res = await authFetch('/api/admin/email-broadcast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'test',
          subject,
          body,
          ctaLabel: ctaLabel || undefined,
          ctaUrl: ctaUrl || undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.sent) {
        toast.error(json?.error || 'Test email failed');
        return;
      }
      toast.success(`Test sent to horpalservice@gmail.com via ${json.provider}!`);
      await load();
    } finally {
      setTesting(false);
    }
  };

  const runBatchLoop = async (broadcastId: string, totalRecipients: number) => {
    stopFlagRef.current = false;
    setSending(true);
    setActiveProgress({ id: broadcastId, sent: 0, total: totalRecipients, remaining: totalRecipients });

    try {
      while (!stopFlagRef.current) {
        const res = await authFetch('/api/admin/email-broadcast/send-batch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ broadcastId, batchSize: 10 }),
        });
        const json = await res.json().catch(() => ({}));
        if (json.usedToday !== undefined) {
          setQuota({
            usedToday: json.usedToday,
            dailyLimit: json.dailyLimit || 400,
            remainingToday: Math.max(0, (json.dailyLimit || 400) - json.usedToday),
          });
        }
        if (json.quotaReached) {
          toast.error(json.error || 'Daily safe limit reached. Resume later.');
          break;
        }
        if (!res.ok || !json?.success) {
          toast.error(json?.error || 'Batch send stopped');
          break;
        }

        const c = json.campaign;
        setActiveProgress({
          id: broadcastId,
          sent: Number(c?.sent_count || 0),
          total: Number(c?.total_recipients || totalRecipients),
          remaining: Number(json.remainingPending || 0),
        });

        if (Number(json.remainingPending || 0) <= 0) {
          toast.success('🎉 Broadcast completed!');
          break;
        }
      }
    } finally {
      setSending(false);
      await load();
    }
  };

  const launchBroadcast = async () => {
    if (!subject.trim() || !body.trim()) {
      toast.error('Enter Subject and Message Body');
      return;
    }
    const targetCount = counts[audience] || 0;
    if (targetCount === 0) {
      toast.error('No real recipients in this audience');
      return;
    }
    if (!window.confirm(`Send branded email to ${targetCount} REAL users (${audience}) in safe batches of 10?`)) {
      return;
    }

    const res = await authFetch('/api/admin/email-broadcast', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'campaign',
        audience,
        subject,
        body,
        ctaLabel: ctaLabel || undefined,
        ctaUrl: ctaUrl || undefined,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json?.success || !json?.broadcast?.id) {
      toast.error(json?.error || 'Could not queue broadcast');
      return;
    }
    await runBatchLoop(json.broadcast.id, json.totalRecipients || targetCount);
  };

  const quotaPct = Math.min(100, Math.round((quota.usedToday / Math.max(1, quota.dailyLimit)) * 100));

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-amber-500/30 bg-[#0B0C12] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Mail className="w-5 h-5 text-amber-400" />
            <div>
              <h2 className="text-base sm:text-lg font-black text-white">
                📧 Admin Email Broadcast Studio
              </h2>
              <p className="text-xs text-zinc-400">
                Real users ONLY (bots &amp; AI personas strictly excluded). Gmail SMTP primary + Resend fallback.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void load()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 px-3 py-1.5 text-xs font-bold text-zinc-200 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
          </div>
        </div>

        {/* Daily Quota Meter */}
        <div className="rounded-xl border border-white/10 bg-black/40 p-3 space-y-1.5">
          <div className="flex justify-between text-[11px] font-bold">
            <span className="text-zinc-300">
              Daily Quota Used: <span className="text-amber-300">{quota.usedToday}</span> / {quota.dailyLimit} safe limit
            </span>
            <span className="text-emerald-300">{quota.remainingToday} remaining today</span>
          </div>
          <div className="h-2 rounded-full bg-white/10 overflow-hidden">
            <div
              className={`h-full transition-all ${quotaPct >= 90 ? 'bg-rose-500' : 'bg-gradient-to-r from-emerald-400 to-amber-400'}`}
              style={{ width: `${quotaPct}%` }}
            />
          </div>
        </div>

        {/* Audience Selector */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {AUDIENCE_OPTIONS.map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => setAudience(opt.key)}
              className={`rounded-xl border p-2.5 text-left transition cursor-pointer ${
                audience === opt.key
                  ? 'border-amber-400 bg-amber-500/15'
                  : 'border-white/10 bg-black/30 hover:bg-white/5'
              }`}
            >
              <p className="text-[10px] font-bold text-zinc-400 uppercase truncate">{opt.label}</p>
              <p className="text-base font-black text-white tabular-nums">
                {counts[opt.key] ?? 0}
              </p>
            </button>
          ))}
        </div>

        {/* Composer */}
        <div className="space-y-3 bg-black/35 p-4 rounded-xl border border-white/10">
          <div>
            <label className="text-[10px] font-bold uppercase text-zinc-400">Subject</label>
            <input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Big news from HorPal, {{first_name}}!"
              className="mt-1 w-full rounded-xl bg-black/60 border border-white/15 px-3 py-2 text-sm text-white"
            />
          </div>
          <div>
            <div className="flex items-center justify-between">
              <label className="text-[10px] font-bold uppercase text-zinc-400">Message Body</label>
              <button
                type="button"
                onClick={() => setBody((b) => `${b}{{first_name}}`)}
                className="text-[10px] font-bold text-amber-300 hover:underline cursor-pointer"
              >
                + Insert {'{{first_name}}'}
              </button>
            </div>
            <textarea
              rows={6}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              className="mt-1 w-full rounded-xl bg-black/60 border border-white/15 px-3 py-2 text-sm text-white"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-[10px] font-bold uppercase text-zinc-400">CTA Button Label (optional)</label>
              <input
                value={ctaLabel}
                onChange={(e) => setCtaLabel(e.target.value)}
                className="mt-1 w-full rounded-xl bg-black/60 border border-white/15 px-3 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase text-zinc-400">CTA Link (optional)</label>
              <input
                value={ctaUrl}
                onChange={(e) => setCtaUrl(e.target.value)}
                className="mt-1 w-full rounded-xl bg-black/60 border border-white/15 px-3 py-2 text-xs text-white"
              />
            </div>
          </div>

          {showPreview && (
            <div className="rounded-xl border border-amber-400/50 bg-[#050507] p-4 space-y-2">
              <p className="text-[10px] font-black uppercase tracking-widest text-amber-300">
                Branded Obsidian &amp; Gold Preview
              </p>
              <h4 className="text-base font-black text-white">
                {subject.replace(/\{\{\s*first_name\s*\}\}/gi, 'Moses') || '(Subject)'}
              </h4>
              <p className="text-xs text-zinc-300 whitespace-pre-wrap">
                {body.replace(/\{\{\s*first_name\s*\}\}/gi, 'Moses')}
              </p>
              {ctaLabel && ctaUrl && (
                <span className="inline-block rounded-lg bg-gradient-to-r from-[#F6E3A1] to-[#C8962E] px-4 py-2 text-xs font-black text-black">
                  {ctaLabel}
                </span>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => setShowPreview((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 px-3.5 py-2.5 text-xs font-bold text-zinc-200 cursor-pointer"
            >
              <Eye className="w-4 h-4" /> {showPreview ? 'Hide Preview' : 'Preview'}
            </button>
            <button
              type="button"
              disabled={testing || sending}
              onClick={() => void sendTestToSelf()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/45 px-4 py-2.5 text-xs font-bold text-cyan-200 cursor-pointer disabled:opacity-50"
            >
              <FlaskConical className="w-4 h-4" />
              {testing ? 'Sending Test…' : '🧪 Send Test to Me First'}
            </button>
            {sending ? (
              <button
                type="button"
                onClick={() => {
                  stopFlagRef.current = true;
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 px-4 py-2.5 text-xs font-black text-white cursor-pointer"
              >
                <Pause className="w-4 h-4" /> Pause Batch Send
              </button>
            ) : (
              <button
                type="button"
                disabled={sending}
                onClick={() => void launchBroadcast()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#F6E3A1] to-[#D4A644] px-5 py-2.5 text-xs font-black text-black hover:brightness-105 cursor-pointer"
              >
                <Send className="w-4 h-4" />
                Send to {counts[audience] || 0} Real Users (10/batch)
              </button>
            )}
          </div>

          {activeProgress && sending && (
            <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3 text-xs text-emerald-200 font-bold">
              Sending live… {activeProgress.sent} / {activeProgress.total} sent ({activeProgress.remaining} pending)
            </div>
          )}
        </div>

        {/* Campaign History */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-white/10 text-[10px] font-black uppercase text-zinc-400">
                <th className="py-2 px-3">Subject</th>
                <th className="py-2 px-3">Audience</th>
                <th className="py-2 px-3">Status</th>
                <th className="py-2 px-3">Progress</th>
                <th className="py-2 px-3">Via</th>
                <th className="py-2 px-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {campaigns.map((c) => {
                const pendingLeft = Math.max(0, Number(c.total_recipients || 0) - Number(c.sent_count || 0) - Number(c.failed_count || 0));
                return (
                  <tr key={c.id}>
                    <td className="py-2.5 px-3 font-bold text-white max-w-xs truncate">{c.subject}</td>
                    <td className="py-2.5 px-3 text-zinc-300 uppercase text-[10px] font-bold">{c.audience}</td>
                    <td className="py-2.5 px-3">
                      <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-200">
                        {c.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 tabular-nums text-emerald-300 font-bold">
                      {c.sent_count}/{c.total_recipients}
                      {Number(c.failed_count || 0) > 0 && (
                        <span className="text-rose-400 ml-1">({c.failed_count} fail)</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-[10px] text-zinc-400">
                      G:{c.gmail_count || 0} / R:{c.resend_count || 0}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      {c.status !== 'test' && pendingLeft > 0 && !sending && (
                        <button
                          type="button"
                          onClick={() => void runBatchLoop(c.id, Number(c.total_recipients || 0))}
                          className="inline-flex items-center gap-1 rounded-lg bg-amber-400 text-black px-2.5 py-1 text-[11px] font-black cursor-pointer"
                        >
                          <Play className="w-3 h-3" /> Resume ({pendingLeft})
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {campaigns.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-zinc-500">
                    No email campaigns sent yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
