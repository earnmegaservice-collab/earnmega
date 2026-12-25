'use client';

import React, { useState } from 'react';
import { CheckCircle2, ShieldCheck, Loader2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { authFetch } from '@/utils/authFetch';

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
  const [phoneWhatsapp, setPhoneWhatsapp] = useState(order?.contact_phone_whatsapp || defaultWhatsapp);
  const [contactChannel, setContactChannel] = useState(order?.contact_channel || 'whatsapp');
  const [streetAddress, setStreetAddress] = useState(order?.street_address || defaultAddress);
  const [landmark, setLandmark] = useState(order?.digital_address_or_landmark || '');
  const [arrivalNotes, setArrivalNotes] = useState(order?.arrival_instructions || '');
  const [emergencyContact, setEmergencyContact] = useState(order?.emergency_contact || '');
  const [referenceLinks, setReferenceLinks] = useState(order?.reference_links || '');
  const [saving, setSaving] = useState(false);

  if (!order) return null;

  const isInPerson = order.track === 'in_person';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phoneWhatsapp.trim()) {
      toast.error('Please enter your active WhatsApp or phone number.');
      return;
    }
    setSaving(true);
    try {
      const res = await authFetch('/api/pillar4/orders/intake', {
        method: 'POST',
        body: JSON.stringify({
          order_id: order.id,
          contact_phone_whatsapp: phoneWhatsapp.trim(),
          contact_channel: contactChannel,
          street_address: isInPerson ? streetAddress.trim() : null,
          digital_address_or_landmark: isInPerson ? landmark.trim() : null,
          arrival_instructions: isInPerson ? arrivalNotes.trim() : null,
          emergency_contact: isInPerson ? emergencyContact.trim() : null,
          reference_links: !isInPerson ? referenceLinks.trim() : null,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Could not save details.');
      }
      toast.success('Details saved! Our dispatch team is matching your specialist now.');
      onComplete(data.order);
    } catch (err: any) {
      toast.error(err?.message || 'Submission failed.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[130] flex items-start sm:items-center justify-center bg-black/90 backdrop-blur-xl p-3 sm:p-5 overflow-y-auto">
      <div className="relative w-full max-w-xl rounded-3xl border-2 border-[#E8BD54]/60 bg-[#0A0A12] p-6 sm:p-7 shadow-[0_0_80px_rgba(232,189,84,0.22)] my-auto space-y-5">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-white cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="text-center space-y-2">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-500/20 border border-emerald-400/50 flex items-center justify-center">
            <CheckCircle2 className="w-8 h-8 text-emerald-400" />
          </div>
          <div className="text-[11px] font-black uppercase tracking-widest text-emerald-300">
            Payment Confirmed • {order.order_code}
          </div>
          <h2 className="text-2xl font-black text-white">Connect With Your Specialist</h2>
          <p className="text-xs text-zinc-400">
            Share where and how our vetted specialist should reach you for <strong className="text-white">{order.service_title}</strong>.
          </p>
        </div>

        {/* Safe-Handshake PINs Reveal */}
        <div className="rounded-2xl border border-[#E8BD54]/45 bg-[#E8BD54]/10 p-4 text-center">
          <div className="text-[10px] font-black uppercase tracking-widest text-[#F6E3A1] mb-1.5 flex items-center justify-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-[#E8BD54]" />
            Your 4-Digit Safe-Handshake PINs
          </div>
          <div className="flex items-center justify-center gap-6 text-lg font-mono font-black">
            <span className="text-white">
              START: <span className="text-[#E8BD54]">{order.start_pin || '----'}</span>
            </span>
            <span className="text-white">
              DONE: <span className="text-emerald-300">{order.completion_pin || '----'}</span>
            </span>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1">
                Active Phone / WhatsApp *
              </label>
              <input
                type="tel"
                required
                value={phoneWhatsapp}
                onChange={(e) => setPhoneWhatsapp(e.target.value)}
                placeholder="+233 24 000 0000"
                className="w-full rounded-xl bg-black/70 border border-white/15 focus:border-[#E8BD54] px-3.5 py-2.5 text-sm text-white outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1">
                Preferred Channel
              </label>
              <select
                value={contactChannel}
                onChange={(e) => setContactChannel(e.target.value)}
                className="w-full rounded-xl bg-black/70 border border-white/15 px-3 py-2.5 text-sm text-white outline-none"
              >
                <option value="whatsapp" className="bg-[#0B0B12]">WhatsApp</option>
                <option value="call" className="bg-[#0B0B12]">Phone Call</option>
                <option value="email" className="bg-[#0B0B12]">Email</option>
              </select>
            </div>
          </div>

          {isInPerson ? (
            <>
              <input
                type="text"
                required
                value={streetAddress}
                onChange={(e) => setStreetAddress(e.target.value)}
                placeholder="Street Address / Estate / Hotel / House No."
                className="w-full rounded-xl bg-black/70 border border-white/15 focus:border-[#E8BD54] px-3.5 py-2.5 text-sm text-white outline-none"
              />
              <input
                type="text"
                value={landmark}
                onChange={(e) => setLandmark(e.target.value)}
                placeholder="GhanaPostGPS Digital Address or Landmark"
                className="w-full rounded-xl bg-black/70 border border-white/15 focus:border-[#E8BD54] px-3.5 py-2.5 text-sm text-white outline-none"
              />
              <input
                type="text"
                value={arrivalNotes}
                onChange={(e) => setArrivalNotes(e.target.value)}
                placeholder="Gate code / Arrival instructions (optional)"
                className="w-full rounded-xl bg-black/70 border border-white/15 px-3.5 py-2.5 text-sm text-white outline-none"
              />
              <input
                type="text"
                value={emergencyContact}
                onChange={(e) => setEmergencyContact(e.target.value)}
                placeholder="Emergency contact name & phone (optional)"
                className="w-full rounded-xl bg-black/70 border border-white/15 px-3.5 py-2.5 text-sm text-white outline-none"
              />
            </>
          ) : (
            <textarea
              rows={3}
              value={referenceLinks}
              onChange={(e) => setReferenceLinks(e.target.value)}
              placeholder="Paste project brief links, Google Drive assets, logos, inspiration URLs, or brand details..."
              className="w-full rounded-xl bg-black/70 border border-white/15 focus:border-[#E8BD54] px-3.5 py-2.5 text-sm text-white outline-none"
            />
          )}

          <button
            type="submit"
            disabled={saving}
            className="w-full py-3.5 rounded-xl bg-gradient-to-r from-[#F6E3A1] via-[#E8BD54] to-[#A8741A] text-black font-black text-sm cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {saving ? <><Loader2 className="w-4 h-4 animate-spin" /> Sending to Dispatch...</> : 'Confirm & Match My Specialist →'}
          </button>
        </form>
      </div>
    </div>
  );
}
