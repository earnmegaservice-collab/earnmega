'use client';

import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  MessageSquare,
  Star,
  Printer,
  RefreshCw,
  Send,
  X,
  Phone,
  CheckCircle2,
  Clock,
  MapPin,
  Calendar,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { supabase } from '@/utils/supabase';
import { authFetch } from '@/utils/authFetch';
import { useCurrency } from '@/components/CurrencyProvider';
import { buildPreferenceSummaryChips } from '@/lib/pillar4/categories';

const STAGES = [
  { key: 'match_locked', label: '1. 100% Match Locked' },
  { key: 'paid', label: '2. Escrow Funded' },
  { key: 'details_submitted', label: '3. Address & Schedule' },
  { key: 'arrival_pin', label: '4. Arrival & PIN Handoff' },
];

function stageIndex(order: any): number {
  if (
    order.fulfillment_status === 'completed' ||
    order.fulfillment_status === 'in_progress' ||
    order.fulfillment_status === 'pro_assigned' ||
    order.assigned_provider_id
  ) {
    return 3;
  }
  if (order.details_completed || order.intake_completed || order.fulfillment_status === 'matching_pro') {
    return 2;
  }
  if (order.payment_status === 'paid') return 1;
  return 0;
}

export function OrderTrackerPanel({
  orders,
  onOpenIntake,
  onRefresh,
}: {
  orders: any[];
  onOpenIntake: (order: any) => void;
  onRefresh: () => void;
}) {
  const { formatFromGhs, formatGhs } = useCurrency();
  const [chatOrder, setChatOrder] = useState<any | null>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [msgText, setMsgText] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);

  const [receiptOrder, setReceiptOrder] = useState<any | null>(null);
  const [rematchOrder, setRematchOrder] = useState<any | null>(null);
  const [rematchReason, setRematchReason] = useState('');
  const [reviewOrder, setReviewOrder] = useState<any | null>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');

  // Realtime subscription for order updates
  useEffect(() => {
    const channel = supabase
      .channel('p4_customer_orders_live')
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'service_orders' }, () => {
        onRefresh();
      })
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [onRefresh]);

  // Load & subscribe to chat messages when chat modal is open
  useEffect(() => {
    if (!chatOrder?.id) return;
    let active = true;

    const fetchMsgs = async () => {
      const res = await authFetch(`/api/pillar4/orders/${chatOrder.id}/messages`);
      const data = await res.json().catch(() => ({}));
      if (active && data?.messages) setMessages(data.messages);
    };
    void fetchMsgs();

    const ch = supabase
      .channel(`p4_order_msgs_${chatOrder.id}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'service_order_messages', filter: `order_id=eq.${chatOrder.id}` },
        (payload: any) => {
          if (payload?.new) {
            setMessages((prev) =>
              prev.some((m) => m.id === payload.new.id) ? prev : [...prev, payload.new]
            );
          }
        }
      )
      .subscribe();

    return () => {
      active = false;
      void supabase.removeChannel(ch);
    };
  }, [chatOrder?.id]);

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatOrder || !msgText.trim()) return;
    setSendingMsg(true);
    try {
      const res = await authFetch(`/api/pillar4/orders/${chatOrder.id}/messages`, {
        method: 'POST',
        body: JSON.stringify({ body: msgText.trim() }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Could not send message.');
      setMessages((prev) => [...prev, data.message]);
      setMsgText('');
    } catch (err: any) {
      toast.error(err?.message || 'Send failed.');
    } finally {
      setSendingMsg(false);
    }
  };

  const handleRematch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rematchOrder || rematchReason.trim().length < 5) return;
    const res = await authFetch('/api/pillar4/orders/rematch', {
      method: 'POST',
      body: JSON.stringify({ order_id: rematchOrder.id, reason: rematchReason.trim() }),
    });
    const data = await res.json();
    if (res.ok && data?.success) {
      toast.success('Free Re-Match requested! Our team has been alerted immediately.');
      setRematchOrder(null);
      setRematchReason('');
      onRefresh();
    } else {
      toast.error(data?.error || 'Request failed.');
    }
  };

  const handleReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewOrder) return;
    const res = await authFetch('/api/pillar4/reviews', {
      method: 'POST',
      body: JSON.stringify({
        order_id: reviewOrder.id,
        rating: reviewRating,
        comment: reviewComment.trim(),
      }),
    });
    const data = await res.json();
    if (res.ok && data?.success) {
      toast.success('Thank you! Your verified review has been saved.');
      setReviewOrder(null);
      setReviewComment('');
      onRefresh();
    } else {
      toast.error(data?.error || 'Could not save review.');
    }
  };

  if (orders.length === 0) {
    return (
      <div className="rounded-3xl border border-white/10 bg-[#0B0B12] p-12 text-center space-y-2">
        <Clock className="w-8 h-8 text-[#E8BD54] mx-auto" />
        <h3 className="text-lg font-black text-white">No Bookings Yet</h3>
        <p className="text-xs text-zinc-400">
          Browse Remote Digital or In-Person Local services to book your first vetted HorPal specialist.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {orders.map((order) => {
        const idx = stageIndex(order);
        const pro = order.assigned_provider;
        const proWaDigits = pro?.phone_whatsapp ? String(pro.phone_whatsapp).replace(/[^\d]/g, '') : '';
        const prefChips = buildPreferenceSummaryChips(order.match_preferences);
        const displayAddr = order.exact_address || order.street_address;
        const displayLandmark = order.landmark_notes || order.digital_address_or_landmark;
        const displayDate = order.preferred_start_date || order.preferred_date;
        const displayWindow = order.preferred_time_window || order.preferred_time_slot;

        return (
          <div
            key={order.id}
            className="rounded-3xl border border-[#E8BD54]/25 bg-[#0B0B12] p-5 sm:p-6 space-y-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-black text-[#F6E3A1]">{order.order_code}</span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                      order.payment_status === 'paid'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-amber-500/20 text-amber-300'
                    }`}
                  >
                    {order.payment_status}
                  </span>
                  {order.match_score && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-[#E8BD54]/15 text-[#F6E3A1] border border-[#E8BD54]/30">
                      {order.match_score}% Match
                    </span>
                  )}
                  {order.rematch_requested && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-rose-500/20 text-rose-300">
                      Re-Match Active
                    </span>
                  )}
                </div>
                <h3 className="text-lg font-black text-white mt-1">{order.service_title}</h3>
                <p className="text-xs text-zinc-400">
                  {order.package_tier.toUpperCase()} • {order.track === 'digital' ? 'Remote Worldwide' : `${order.service_city || ''}, ${order.service_country_name || ''}`} • Pref: {order.preferred_gender}
                </p>
              </div>
              <div className="text-right">
                <div className="text-xl font-black text-[#F6E3A1]">
                  {formatFromGhs(order.total_ghs)}
                </div>
                <div className="text-[11px] text-zinc-500">{formatGhs(order.total_ghs)}</div>
              </div>
            </div>

            {/* Matched Preference Chips */}
            {prefChips.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {prefChips.map((chip, i) => (
                  <span
                    key={i}
                    className="px-2.5 py-0.5 rounded-full bg-white/[0.05] border border-white/10 text-[10px] font-semibold text-[#F6E3A1]"
                  >
                    ✓ {chip}
                  </span>
                ))}
              </div>
            )}

            {/* 4-Stage Concierge Tracker */}
            {order.payment_status === 'paid' && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                {STAGES.map((st, sIdx) => {
                  const done = sIdx <= idx;
                  return (
                    <div key={st.key} className="space-y-1">
                      <div className={`h-1.5 rounded-full ${done ? 'bg-[#E8BD54]' : 'bg-white/10'}`} />
                      <div className={`text-[10px] font-bold leading-tight ${done ? 'text-[#F6E3A1]' : 'text-zinc-500'}`}>
                        {st.label} {done && sIdx < 2 ? '✓' : ''}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Submitted Dispatch Address & Schedule Summary */}
            {(displayAddr || displayDate) && (
              <div className="rounded-xl bg-white/[0.03] border border-white/10 px-3.5 py-2.5 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-zinc-300">
                {displayAddr && (
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-[#E8BD54] shrink-0" />
                    <strong className="text-white">{displayAddr}</strong>
                    {displayLandmark ? <span className="text-zinc-400">({displayLandmark})</span> : null}
                  </span>
                )}
                {displayDate && (
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span>{displayDate}{displayWindow ? ` • ${displayWindow}` : ''}</span>
                  </span>
                )}
              </div>
            )}

            {/* Safe-Handshake PINs */}
            {order.payment_status === 'paid' && (order.start_pin || order.completion_pin) && (
              <div className="rounded-xl bg-[#E8BD54]/10 border border-[#E8BD54]/30 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-[#F6E3A1] flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4" /> Safe-Handshake PINs
                </span>
                <div className="font-mono font-black space-x-4">
                  <span className="text-white">START: <span className="text-[#E8BD54]">{order.start_pin}</span></span>
                  <span className="text-white">COMPLETE: <span className="text-emerald-300">{order.completion_pin}</span></span>
                </div>
              </div>
            )}

            {/* Assigned Specialist Card */}
            {pro && (
              <div className="rounded-2xl border border-emerald-500/35 bg-emerald-950/20 p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-12 h-12 rounded-xl bg-[#E8BD54]/20 border border-[#E8BD54]/40 overflow-hidden shrink-0 flex items-center justify-center text-sm font-black text-[#F6E3A1]">
                    {pro.avatar_url ? (
                      <img src={pro.avatar_url} alt={pro.full_name} className="w-full h-full object-cover" />
                    ) : (
                      pro.full_name?.slice(0, 2).toUpperCase()
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="font-black text-white text-sm truncate">{pro.full_name}</div>
                    <div className="text-[11px] text-emerald-300 truncate">{pro.display_title}</div>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                      <span className="text-[10px] font-bold text-[#F6E3A1]">★ {Number(pro.rating_avg || 5).toFixed(1)}</span>
                      {(pro.badges || []).map((b: string) => (
                        <span key={b} className="px-2 py-0.5 rounded-full bg-white/10 text-[9px] font-bold text-zinc-200">
                          {b}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
                {proWaDigits && (
                  <a
                    href={`https://wa.me/${proWaDigits}?text=${encodeURIComponent(`Hi ${pro.full_name}, I booked ${order.service_title} on HorPal (${order.order_code}).`)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-black text-xs shrink-0"
                  >
                    <Phone className="w-3.5 h-3.5" /> Connect on WhatsApp
                  </a>
                )}
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex flex-wrap gap-2 pt-1">
              {order.payment_status === 'paid' && !order.intake_completed && (
                <button
                  type="button"
                  onClick={() => onOpenIntake(order)}
                  className="px-4 py-2 rounded-xl bg-[#E8BD54] text-black font-black text-xs cursor-pointer"
                >
                  Complete Contact &amp; Address Intake →
                </button>
              )}
              {order.payment_status === 'paid' && (
                <>
                  <button
                    type="button"
                    onClick={() => setChatOrder(order)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-white cursor-pointer"
                  >
                    <MessageSquare className="w-3.5 h-3.5 text-[#E8BD54]" /> Order Chat
                  </button>
                  <button
                    type="button"
                    onClick={() => setReceiptOrder(order)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-zinc-200 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" /> Official Receipt
                  </button>
                  <button
                    type="button"
                    onClick={() => setRematchOrder(order)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-xs font-bold text-rose-300 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Free Re-Match / Support
                  </button>
                </>
              )}
              {order.fulfillment_status === 'completed' && !order.review && (
                <button
                  type="button"
                  onClick={() => setReviewOrder(order)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500/20 border border-amber-400/40 text-xs font-bold text-amber-200 cursor-pointer"
                >
                  <Star className="w-3.5 h-3.5" /> Leave Verified Review
                </button>
              )}
              {order.review && (
                <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-300 px-2">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Reviewed ({order.review.rating}/5 ★)
                </span>
              )}
            </div>
          </div>
        );
      })}

      {/* IN-APP PRIVATE ORDER CHAT MODAL */}
      {chatOrder && (
        <div className="fixed inset-0 z-[140] bg-black/85 backdrop-blur-xl flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-3xl border border-[#E8BD54]/35 bg-[#0A0A12] overflow-hidden flex flex-col max-h-[80vh]">
            <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between">
              <div>
                <div className="text-[10px] font-mono text-[#E8BD54]">{chatOrder.order_code}</div>
                <div className="font-black text-white text-sm">Private Order Chat</div>
              </div>
              <button type="button" onClick={() => setChatOrder(null)} className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-2.5 min-h-[260px]">
              {messages.length === 0 ? (
                <p className="text-center text-xs text-zinc-500 py-8">Start a conversation with HorPal dispatch &amp; your assigned specialist.</p>
              ) : (
                messages.map((m) => (
                  <div
                    key={m.id}
                    className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-xs ${
                      m.sender_role === 'customer'
                        ? 'ml-auto bg-[#E8BD54] text-black font-semibold'
                        : m.sender_role === 'admin'
                        ? 'mr-auto bg-purple-500/25 border border-purple-400/40 text-purple-100'
                        : 'mr-auto bg-white/10 text-zinc-100'
                    }`}
                  >
                    <div className="text-[9px] uppercase font-black opacity-70 mb-0.5">{m.sender_role}</div>
                    <div>{m.body}</div>
                  </div>
                ))
              )}
            </div>
            <form onSubmit={handleSendMessage} className="p-3 border-t border-white/10 flex gap-2">
              <input
                type="text"
                value={msgText}
                onChange={(e) => setMsgText(e.target.value)}
                placeholder="Type a message..."
                className="flex-1 rounded-xl bg-black/70 border border-white/15 px-3 py-2 text-sm text-white outline-none focus:border-[#E8BD54]"
              />
              <button
                type="submit"
                disabled={sendingMsg}
                className="px-4 py-2 rounded-xl bg-[#E8BD54] text-black font-black text-xs inline-flex items-center gap-1 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        </div>
      )}

      {/* PRINTABLE OFFICIAL RECEIPT MODAL */}
      {receiptOrder && (
        <div className="fixed inset-0 z-[140] bg-black/85 backdrop-blur-xl flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl border border-[#E8BD54]/45 bg-[#0A0A12] p-6 space-y-4">
            <div className="flex justify-between items-start">
              <div>
                <div className="text-xs font-black uppercase tracking-widest text-[#E8BD54]">HorPal Services Official Receipt</div>
                <div className="text-xl font-mono font-black text-white">{receiptOrder.order_code}</div>
              </div>
              <button type="button" onClick={() => setReceiptOrder(null)} className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2 text-xs border-y border-white/10 py-4 text-zinc-300">
              <div className="flex justify-between"><span>Service</span><strong className="text-white">{receiptOrder.service_title}</strong></div>
              <div className="flex justify-between"><span>Tier</span><strong className="text-white uppercase">{receiptOrder.package_tier}</strong></div>
              <div className="flex justify-between"><span>Reference</span><strong className="text-white font-mono">{receiptOrder.paystack_reference}</strong></div>
              <div className="flex justify-between"><span>Start / Done PINs</span><strong className="text-[#F6E3A1] font-mono">{receiptOrder.start_pin} / {receiptOrder.completion_pin}</strong></div>
              <div className="flex justify-between text-base pt-2 border-t border-white/10">
                <span className="font-bold text-white">Total Paid</span>
                <strong className="text-[#F6E3A1]">{formatGhs(receiptOrder.total_ghs)} ({formatFromGhs(receiptOrder.total_ghs)})</strong>
              </div>
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-[#F6E3A1] to-[#E8BD54] text-black font-black text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Printer className="w-4 h-4" /> Print / Save Receipt PDF
            </button>
          </div>
        </div>
      )}

      {/* RE-MATCH MODAL */}
      {rematchOrder && (
        <div className="fixed inset-0 z-[140] bg-black/85 backdrop-blur-xl flex items-center justify-center p-4">
          <form onSubmit={handleRematch} className="w-full max-w-md rounded-3xl border border-rose-500/40 bg-[#0A0A12] p-6 space-y-4">
            <h3 className="text-lg font-black text-white">Request Free Re-Match Guarantee</h3>
            <p className="text-xs text-zinc-400">Tell us what happened with <strong className="text-white">{rematchOrder.order_code}</strong>. We assign a fresh top-rated specialist at $0 extra cost.</p>
            <textarea
              required
              rows={3}
              value={rematchReason}
              onChange={(e) => setRematchReason(e.target.value)}
              placeholder="Explain why you need a re-match or urgent help..."
              className="w-full rounded-xl bg-black/70 border border-white/15 px-3.5 py-2.5 text-sm text-white outline-none"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRematchOrder(null)} className="px-4 py-2 rounded-xl bg-white/10 text-xs font-bold text-white cursor-pointer">Cancel</button>
              <button type="submit" className="px-5 py-2 rounded-xl bg-rose-500 text-white font-black text-xs cursor-pointer">Submit Re-Match</button>
            </div>
          </form>
        </div>
      )}

      {/* REVIEW MODAL */}
      {reviewOrder && (
        <div className="fixed inset-0 z-[140] bg-black/85 backdrop-blur-xl flex items-center justify-center p-4">
          <form onSubmit={handleReview} className="w-full max-w-md rounded-3xl border border-[#E8BD54]/40 bg-[#0A0A12] p-6 space-y-4">
            <h3 className="text-lg font-black text-white">Rate Your Experience</h3>
            <div className="flex gap-2 justify-center py-2">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setReviewRating(n)}
                  className={`p-2 rounded-xl cursor-pointer ${n <= reviewRating ? 'text-[#E8BD54]' : 'text-zinc-600'}`}
                >
                  <Star className="w-7 h-7 fill-current" />
                </button>
              ))}
            </div>
            <textarea
              rows={3}
              value={reviewComment}
              onChange={(e) => setReviewComment(e.target.value)}
              placeholder="Share honest feedback about your specialist..."
              className="w-full rounded-xl bg-black/70 border border-white/15 px-3.5 py-2.5 text-sm text-white outline-none"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReviewOrder(null)} className="px-4 py-2 rounded-xl bg-white/10 text-xs font-bold text-white cursor-pointer">Cancel</button>
              <button type="submit" className="px-5 py-2 rounded-xl bg-[#E8BD54] text-black font-black text-xs cursor-pointer">Submit Review</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
