'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { RefreshCw, ExternalLink, ShieldAlert, CheckCircle2, XCircle, Eye, DollarSign } from 'lucide-react';
import toast from 'react-hot-toast';
import { authFetch } from '@/utils/authFetch';
import { useCurrency } from '@/components/CurrencyProvider';

export function CreatorBountyAdmin({ onBadgeUpdate }: { onBadgeUpdate?: (pending: number) => void }) {
  const { formatFromGhs } = useCurrency();
  const [claims, setClaims] = useState<any[]>([]);
  const [registrations, setRegistrations] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [payoutRefs, setPayoutRefs] = useState<Record<string, string>>({});
  const [notesMap, setNotesMap] = useState<Record<string, string>>({});

  const loadClaims = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/admin/creator-bounty');
      const data = await res.json();
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Load failed.');
      setClaims(data.claims || []);
      setRegistrations(data.registrations || []);
      const pending = (data.claims || []).filter((c: any) =>
        ['pending_audit', 'under_review'].includes(c.status)
      ).length;
      onBadgeUpdate?.(pending);
    } catch (err: any) {
      toast.error(err?.message || 'Could not load Creator Bounty claims.');
    } finally {
      setLoading(false);
    }
  }, [onBadgeUpdate]);

  useEffect(() => {
    void loadClaims();
  }, [loadClaims]);

  const updateStatus = async (claimId: string, status: string) => {
    const res = await authFetch('/api/admin/creator-bounty', {
      method: 'POST',
      body: JSON.stringify({
        claim_id: claimId,
        status,
        payout_reference: payoutRefs[claimId] || null,
        admin_notes: notesMap[claimId] || null,
      }),
    });
    const data = await res.json();
    if (res.ok && data?.success) {
      toast.success(`Claim marked as ${status.replace(/_/g, ' ').toUpperCase()} & creator emailed!`);
      await loadClaims();
    } else {
      toast.error(data?.error || 'Update failed.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-3xl border border-[#E8BD54]/35 bg-gradient-to-r from-[#181308] via-[#0B0B12] to-[#0B0B12] p-5 sm:p-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="text-[10px] font-black uppercase tracking-widest text-[#E8BD54]">
            Anti-Fraud Audit Vault
          </span>
          <h2 className="text-2xl font-black text-white mt-0.5">
            Creator Bounty Claims (GH₵ 20,000 / {formatFromGhs(20000, { decimals: 0 })})
          </h2>
          <p className="text-xs text-zinc-400">
            {registrations.length} registered creators • {claims.length} total claims submitted
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadClaims()}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/10 text-xs font-bold text-white cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {claims.length === 0 ? (
        <div className="rounded-2xl border border-white/10 bg-[#0B0B12] p-10 text-center text-xs text-zinc-400">
          No creator bounty claims submitted yet.
        </div>
      ) : (
        <div className="space-y-4">
          {claims.map((c) => {
            const flags: string[] = Array.isArray(c.fraud_flags) ? c.fraud_flags : [];
            return (
              <div key={c.id} className="rounded-2xl border border-white/10 bg-[#0B0B12] p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-black text-[#F6E3A1]">{c.creator_code}</span>
                      <span className="font-black text-white text-sm">{c.creator_handle}</span>
                      <span className="px-2 py-0.5 rounded-full bg-white/10 text-[10px] font-bold uppercase text-zinc-200">{c.platform}</span>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                        c.status === 'paid' ? 'bg-emerald-500/20 text-emerald-300' : c.status === 'verified_winner' ? 'bg-[#E8BD54]/20 text-[#F6E3A1]' : c.status === 'rejected' ? 'bg-rose-500/20 text-rose-300' : 'bg-blue-500/20 text-blue-300'
                      }`}>{String(c.status).replace(/_/g, ' ')}</span>
                    </div>
                    <div className="text-xs text-zinc-300">
                      <strong>{Number(c.reported_views || 0).toLocaleString()}</strong> views • {Number(c.reported_likes || 0).toLocaleString()} likes • {Number(c.reported_comments || 0).toLocaleString()} comments • Published: {c.video_published_at || 'N/A'}
                    </div>
                    <div className="flex flex-wrap gap-3 pt-0.5">
                      <a href={c.video_url} target="_blank" rel="noreferrer" className="text-xs text-[#E8BD54] hover:underline inline-flex items-center gap-1">
                        Watch Public Video <ExternalLink className="w-3 h-3" />
                      </a>
                      {c.signed_proof_url && (
                        <a href={c.signed_proof_url} target="_blank" rel="noreferrer" className="text-xs text-emerald-300 hover:underline inline-flex items-center gap-1">
                          <Eye className="w-3 h-3" /> View Private Analytics Proof (15m signed link)
                        </a>
                      )}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-lg font-black text-[#F6E3A1]">
                      {c.reward_amount_ghs > 0 ? `GH₵ ${Number(c.reward_amount_ghs).toLocaleString()}` : c.milestone_tier}
                    </div>
                    <div className="text-[11px] text-zinc-400 uppercase">{c.payout_method}</div>
                  </div>
                </div>

                {/* Automated Fraud Signals */}
                <div className="flex flex-wrap gap-1.5">
                  {flags.length === 0 ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 text-[10px] font-black">
                      <CheckCircle2 className="w-3 h-3" /> CLEAN — Zero Fraud Flags
                    </span>
                  ) : (
                    flags.map((f, idx) => (
                      <span key={idx} className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-rose-500/20 text-rose-300 text-[10px] font-bold">
                        <ShieldAlert className="w-3 h-3" /> {f}
                      </span>
                    ))
                  )}
                </div>

                <div className="rounded-xl bg-black/40 border border-white/5 p-3 text-xs text-zinc-300">
                  <strong className="text-zinc-400">Private Payout Details:</strong> {c.payout_details_encrypted_or_private}
                  {c.registration?.phone_whatsapp && <> • WhatsApp: <strong className="text-emerald-300">{c.registration.phone_whatsapp}</strong></>}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    value={notesMap[c.id] ?? c.admin_notes ?? ''}
                    onChange={(e) => setNotesMap((prev) => ({ ...prev, [c.id]: e.target.value }))}
                    placeholder="Admin audit note (sent to creator)"
                    className="rounded-xl bg-black/60 border border-white/10 px-3 py-2 text-xs text-white outline-none"
                  />
                  <input
                    value={payoutRefs[c.id] ?? c.payout_reference ?? ''}
                    onChange={(e) => setPayoutRefs((prev) => ({ ...prev, [c.id]: e.target.value }))}
                    placeholder="Payout reference (when marking Paid)"
                    className="rounded-xl bg-black/60 border border-white/10 px-3 py-2 text-xs text-white outline-none"
                  />
                </div>

                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => void updateStatus(c.id, 'under_review')} className="px-3 py-1.5 rounded-lg bg-blue-500/20 text-blue-300 text-xs font-bold cursor-pointer">
                    Mark Under Review
                  </button>
                  <button type="button" onClick={() => void updateStatus(c.id, 'verified_winner')} className="px-3 py-1.5 rounded-lg bg-[#E8BD54] text-black text-xs font-black cursor-pointer">
                    Approve Winner
                  </button>
                  <button type="button" onClick={() => void updateStatus(c.id, 'paid')} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-500 text-black text-xs font-black cursor-pointer">
                    <DollarSign className="w-3.5 h-3.5" /> Mark Paid (+ Ref)
                  </button>
                  <button type="button" onClick={() => void updateStatus(c.id, 'rejected')} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-500/20 text-rose-300 text-xs font-bold cursor-pointer">
                    <XCircle className="w-3.5 h-3.5" /> Reject
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
