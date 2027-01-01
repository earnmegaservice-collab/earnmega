'use client';

import React, { useState, useEffect } from 'react';
import { CheckCircle2, ShieldCheck, Loader2, X, MapPin, Calendar, Clock } from 'lucide-react';
import toast from 'react-hot-toast';
import { authFetch } from '@/utils/authFetch';
import { buildPreferenceSummaryChips } from '@/lib/pillar4/categories';

interface PostPaymentIntakeModalProps {
  order: any | null;
  defaultWhatsapp?: string;
  defaultAddress?: string;
  onComplete: (updatedOrder: any) => void;
  onClose: () => void;
}

export function PostPaymentIntakeModal({
  order,
  defaultWhatsapp = '',
  defaultAddress = '',
  onComplete,
  onClose,
}: PostPaymentIntakeModalProps) {
  const [phoneWhatsapp, setPhoneWhatsapp] = useState('');
  const [contactChannel, setContactChannel] = useState('whatsapp');
  const [exactAddress, setExactAddress] = useState('');
  const [landmarkNotes, setLandmarkNotes] = useState('');
  const [arrivalNotes, setArrivalNotes] = useState('');
  const [preferredStartDate, setPreferredStartDate] = useState('');
  const [preferredTimeWindow, setPreferredTimeWindow] = useState('Morning (8am – 12pm)');
  const [emergencyContact, setEmergencyContact] = useState('');
  const [referenceLinks, setReferenceLinks] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!order) return;
    setPhoneWhatsapp(order.contact_phone_whatsapp || defaultWhatsapp || '');
    setContactChannel(order.contact_channel || 'whatsapp');
    setExactAddress(order.exact_address || order.street_address || defaultAddress || '');
    setLandmarkNotes(order.landmark_notes || order.digital_address_or_landmark || '');
    setArrivalNotes(order.arrival_instructions || '');
    setPreferredStartDate(order.preferred_start_date || order.preferred_date || '');
    setPreferredTimeWindow(order.preferred_time_window || order.preferred_time_slot || 'Morning (8am – 12pm)');
    setEmergencyContact(order.emergency_contact || '');
    setReferenceLinks(order.reference_links || '');
  }, [order, defaultWhatsapp, defaultAddress]);

  if (!order) return null;

  const isInPerson = order.track === 'in_person';
  const prefChips = buildPreferenceSummaryChips(order.match_preferences);
  const spacedStartPin = order.start_pin ? String(order.start_pin).split('').join(' ') : '- - - -';
  const spacedDonePin = order.completion_pin ? String(order.completion_pin).split('').join(' ') : '- - - -';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phoneWhatsapp.trim()) {
      toast.error('Please enter your active WhatsApp or gate contact number.');
      return;
    }
    if (isInPerson && !exactAddress.trim()) {
      toast.error('Please enter your exact street address / house number for dispatch.');
      return;
    }

    setSaving(true);
    try {
      const res = await authFetch('/api/pillar4/bookings/complete-details', {
        method: 'POST',
        body: JSON.stringify({
          order_id: order.id,
          contact_phone_whatsapp: phoneWhatsapp.trim(),
          contact_channel: contactChannel,
          exact_address: isInPerson ? exactAddress.trim() : null,
          street_address: isInPerson ? exactAddress.trim() : null,
          landmark_notes: isInPerson ? landmarkNotes.trim() : null,
          digital_address_or_landmark: isInPerson ? landmarkNotes.trim() : null,
          arrival_instructions: isInPerson ? arrivalNotes.trim() : null,
          preferred_start_date: preferredStartDate || null,
          preferred_time_window: preferredTimeWindow || null,
          emergency_contact: isInPerson ? emergencyContact.trim() : null,
          reference_links: !isInPerson ? referenceLinks.trim() : null,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Could not save dispatch details.');
      }
      toast.success('Dispatch details locked! Your matched specialist is being notified.');
      onComplete(data.order);
    } catch (err: any) {
      toast.error(err?.message || 'Submission failed.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[130] flex items-start sm:items-center justify-center bg-black/90 backdrop-blur-xl p-3 sm:p-5 overflow-y-auto">
      <div className="relative w-full max-w-xl rounded-3xl border-2 border-[#E8BD54]/60 bg-[#0A0A12] p-5 sm:p-7 shadow-[0_0_80px_rgba(232,189,84,0.22)] my-auto space-y-5">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close dispatch details"
          className="absolute top-4 right-4 w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="text-center space-y-2">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-500/20 border border-emerald-400/50 flex items-center justify-center">
            <CheckCircle2 className="w-8 h-8 text-emerald-400" />
          </div>
          <div className="text-[11px] font-black uppercase tracking-widest text-emerald-300">
            Escrow Confirmed • {order.order_code}
          </div>
          <h2 className="text-xl sm:text-2xl font-black text-white">
            🎉 Booking Confirmed — Complete Your Dispatch Details
          </h2>
          <p className="text-xs sm:text-sm text-zinc-400">
            For <strong className="text-white">{order.service_title}</strong> ({order.service_city || 'Remote'}, {order.service_country_name || 'Worldwide'})
          </p>
        </div>

        {/* Prominent 4-Digit Safe-Handshake PIN Reveal */}
        <div className="rounded-2xl border border-[#E8BD54]/50 bg-gradient-to-br from-[#1C1609] to-[#0B0B12] p-4 sm:p-5 text-center space-y-2.5">
          <div className="text-[11px] font-black uppercase tracking-widest text-[#F6E3A1] flex items-center justify-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-[#E8BD54]" />
            Your 4-Digit Safe-Handshake PINs
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-black/60 border border-[#E8BD54]/35 py-2.5 px-2">
              <div className="text-[10px] font-bold uppercase text-zinc-400">Arrival / Start PIN</div>
              <div className="text-xl sm:text-2xl font-mono font-black tracking-widest text-[#F6E3A1] mt-0.5">
                {spacedStartPin}
              </div>
            </div>
            <div className="rounded-xl bg-black/60 border border-emerald-400/35 py-2.5 px-2">
              <div className="text-[10px] font-bold uppercase text-zinc-400">Completion PIN</div>
              <div className="text-xl sm:text-2xl font-mono font-black tracking-widest text-emerald-300 mt-0.5">
                {spacedDonePin}
              </div>
            </div>
          </div>
          <p className="text-[11px] text-zinc-300 leading-snug">
            Only share this PIN with your specialist upon verified arrival / milestone delivery to release Escrow.
          </p>
        </div>

        {/* Locked Match Preferences Summary */}
        {prefChips.length > 0 && (
          <div className="flex flex-wrap justify-center gap-1.5">
            {prefChips.map((chip, i) => (
              <span
                key={i}
                className="px-2.5 py-1 rounded-full bg-white/[0.06] border border-white/10 text-[10px] font-bold text-[#F6E3A1]"
              >
                ✓ {chip}
              </span>
            ))}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {isInPerson ? (
            <>
              <label className="space-y-1 block">
                <span className="text-[11px] font-bold uppercase text-zinc-300 flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-[#E8BD54]" /> Exact Street Address / House No. / Apt *
                </span>
                <input
                  type="text"
                  required
                  value={exactAddress}
                  onChange={(e) => setExactAddress(e.target.value)}
                  placeholder="e.g. House 14, Palm Court Estate, Apt 3B"
                  className="w-full min-h-[44px] rounded-xl bg-black/70 border border-white/15 focus:border-[#E8BD54] px-3.5 text-sm text-white outline-none"
                />
              </label>

              <label className="space-y-1 block">
                <span className="text-[11px] font-bold uppercase text-zinc-300">
                  Nearest Landmark / Estate Gate Instructions
                </span>
                <input
                  type="text"
                  value={landmarkNotes}
                  onChange={(e) => setLandmarkNotes(e.target.value)}
                  placeholder="e.g. Opposite Total Station / Digital GPS Address / Gate code"
                  className="w-full min-h-[44px] rounded-xl bg-black/70 border border-white/15 focus:border-[#E8BD54] px-3.5 text-sm text-white outline-none"
                />
              </label>

              <input
                type="text"
                value={arrivalNotes}
                onChange={(e) => setArrivalNotes(e.target.value)}
                placeholder="Additional arrival or parking notes (optional)"
                className="w-full min-h-[42px] rounded-xl bg-black/70 border border-white/15 focus:border-[#E8BD54] px-3.5 text-xs text-white outline-none"
              />
            </>
          ) : (
            <label className="space-y-1 block">
              <span className="text-[11px] font-bold uppercase text-zinc-300">
                Project Assets, Drive Links &amp; Brief References
              </span>
              <textarea
                rows={3}
                value={referenceLinks}
                onChange={(e) => setReferenceLinks(e.target.value)}
                placeholder="Paste Google Drive links, logos, inspiration URLs, or project details..."
                className="w-full rounded-xl bg-black/70 border border-white/15 focus:border-[#E8BD54] px-3.5 py-2.5 text-sm text-white outline-none"
              />
            </label>
          )}

          {/* Start Date & Arrival Window */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1 block">
              <span className="text-[11px] font-bold uppercase text-zinc-300 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-[#E8BD54]" />
                {isInPerson ? 'Preferred Start Date' : 'Kickoff Date'}
              </span>
              <input
                type="date"
                value={preferredStartDate}
                onChange={(e) => setPreferredStartDate(e.target.value)}
                className="w-full min-h-[44px] rounded-xl bg-black/70 border border-white/15 focus:border-[#E8BD54] px-3.5 text-sm text-white outline-none"
              />
            </label>
            <label className="space-y-1 block">
              <span className="text-[11px] font-bold uppercase text-zinc-300 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-[#E8BD54]" />
                {isInPerson ? 'Arrival Time Window' : 'Kickoff Time Window'}
              </span>
              <select
                value={preferredTimeWindow}
                onChange={(e) => setPreferredTimeWindow(e.target.value)}
                className="w-full min-h-[44px] rounded-xl bg-black/70 border border-white/15 px-3 text-sm text-white outline-none"
              >
                <option className="bg-[#0B0B12]">Morning (8am – 12pm)</option>
                <option className="bg-[#0B0B12]">Afternoon (12pm – 4pm)</option>
                <option className="bg-[#0B0B12]">Evening (4pm – 8pm)</option>
                <option className="bg-[#0B0B12]">Flexible / Remote</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1 block">
              <span className="text-[11px] font-bold uppercase text-zinc-300">
                WhatsApp / Contact Number *
              </span>
              <input
                type="tel"
                required
                value={phoneWhatsapp}
                onChange={(e) => setPhoneWhatsapp(e.target.value)}
                placeholder="+233 24 000 0000"
                className="w-full min-h-[44px] rounded-xl bg-black/70 border border-white/15 focus:border-[#E8BD54] px-3.5 text-sm text-white outline-none"
              />
            </label>
            <label className="space-y-1 block">
              <span className="text-[11px] font-bold uppercase text-zinc-300">
                {isInPerson ? 'Emergency / Gate Contact' : 'Preferred Channel'}
              </span>
              {isInPerson ? (
                <input
                  type="text"
                  value={emergencyContact}
                  onChange={(e) => setEmergencyContact(e.target.value)}
                  placeholder="Name & phone (optional)"
                  className="w-full min-h-[44px] rounded-xl bg-black/70 border border-white/15 focus:border-[#E8BD54] px-3.5 text-sm text-white outline-none"
                />
              ) : (
                <select
                  value={contactChannel}
                  onChange={(e) => setContactChannel(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl bg-black/70 border border-white/15 px-3 text-sm text-white outline-none"
                >
                  <option value="whatsapp" className="bg-[#0B0B12]">WhatsApp</option>
                  <option value="call" className="bg-[#0B0B12]">Phone Call</option>
                  <option value="email" className="bg-[#0B0B12]">Email</option>
                </select>
              )}
            </label>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full min-h-[52px] rounded-2xl bg-gradient-to-r from-[#F6E3A1] via-[#E8BD54] to-[#C8962E] text-black font-black text-sm cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2 shadow-[0_0_24px_rgba(232,189,84,0.28)]"
          >
            {saving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" /> Confirming Dispatch...
              </>
            ) : (
              'Confirm Dispatch & Unlock Specialist →'
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
