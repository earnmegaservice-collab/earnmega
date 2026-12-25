'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Award, Check, Copy, Loader2, ArrowRight } from 'lucide-react';
import toast from 'react-hot-toast';
import { supabase } from '@/utils/supabase';
import { authFetch } from '@/utils/authFetch';
import {
  startGoogleOAuth,
  createOAuthSafetyTimeout,
  OAUTH_TIMEOUT_MESSAGE,
} from '@/utils/authHelpers';
import { GoogleLogoSvg } from '@/components/auth/PillarAuditBanner';
import { ServicesHeader } from './ServicesHeader';
import { OrderTrackerPanel } from './OrderTrackerPanel';
import { PostPaymentIntakeModal } from './PostPaymentIntakeModal';

export default function BookingsPageClient() {
  const searchParams = useSearchParams();
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<any>(null);
  const [p4User, setP4User] = useState<any>(null);
  const [orders, setOrders] = useState<any[]>([]);
  const [intakeOrder, setIntakeOrder] = useState<any | null>(null);
  const [copiedRef, setCopiedRef] = useState(false);
  const [isOAuthLoading, setIsOAuthLoading] = useState(false);

  const loadBookings = useCallback(async () => {
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const activeUser = session?.user || null;
      setUser(activeUser);

      if (!activeUser) {
        setOrders([]);
        setP4User(null);
        return;
      }

      const res = await authFetch('/api/pillar4/catalog');
      const data = await res.json();
      if (data?.success) {
        setOrders(data.orders || []);
        setP4User(data.p4User || null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBookings();
    const { data: listener } = supabase.auth.onAuthStateChange(() => {
      void loadBookings();
    });
    return () => listener.subscription.unsubscribe();
  }, [loadBookings]);

  // Verify Paystack return (?p4_ref= or ?reference=)
  useEffect(() => {
    const p4Ref = searchParams.get('p4_ref') || searchParams.get('reference');
    if (!p4Ref || !user?.id) return;

    let cancelled = false;
    (async () => {
      const res = await authFetch('/api/pillar4/orders/verify', {
        method: 'POST',
        body: JSON.stringify({ reference: p4Ref }),
      });
      const data = await res.json().catch(() => ({}));
      if (cancelled) return;
      if (res.ok && data?.success && data?.order) {
        toast.success(`Payment verified for ${data.order.order_code}!`);
        if (!data.order.intake_completed) {
          setIntakeOrder(data.order);
        }
        const url = new URL(window.location.href);
        url.searchParams.delete('p4_ref');
        url.searchParams.delete('reference');
        url.searchParams.delete('trxref');
        window.history.replaceState({}, '', url.pathname + url.search);
        void loadBookings();
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [searchParams, user?.id, loadBookings]);

  const handleGoogleSignIn = async () => {
    if (isOAuthLoading) return;
    setIsOAuthLoading(true);
    const clearTimer = createOAuthSafetyTimeout(() => {
      setIsOAuthLoading(false);
      toast.error(OAUTH_TIMEOUT_MESSAGE);
    }, 8000);
    const { error } = await startGoogleOAuth('/services/bookings');
    if (error) {
      clearTimer();
      toast.error(error);
      setIsOAuthLoading(false);
    }
  };

  const referralUrl = p4User?.referral_code
    ? `https://horpal.com/services?ref=${p4User.referral_code}`
    : 'https://horpal.com/services';

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-[#050508] text-white pb-20">
      <ServicesHeader
        active="bookings"
        user={user}
        ordersCount={orders.length}
        onOpenAuth={() => void handleGoogleSignIn()}
      />

      <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-10">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-2">
            <h1 className="text-3xl sm:text-5xl font-bold tracking-tight">My Bookings</h1>
            <p className="text-base text-zinc-400">
              Track orders, view 4-digit Safe-Handshake PINs, and chat with your assigned specialist.
            </p>
          </div>
          <Link
            href="/services"
            className="self-start sm:self-auto min-h-[48px] px-6 rounded-2xl bg-white/10 hover:bg-white/15 border border-white/15 text-base font-semibold text-white inline-flex items-center gap-2"
          >
            Book Another Service <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

        {loading ? (
          <div className="py-16 flex justify-center">
            <Loader2 className="w-8 h-8 text-[#E8BD54] animate-spin" />
          </div>
        ) : !user ? (
          <div className="rounded-3xl border border-[#E8BD54]/30 bg-[#0B0B12] p-12 text-center space-y-5">
            <Award className="w-12 h-12 text-[#E8BD54] mx-auto" />
            <h2 className="text-2xl font-bold text-white">Sign In to View Your Bookings</h2>
            <p className="text-base text-zinc-300 max-w-md mx-auto">
              Use the same Google account you booked with to view Safe-Handshake PINs and live status updates.
            </p>
            <button
              type="button"
              disabled={isOAuthLoading}
              onClick={() => void handleGoogleSignIn()}
              className="min-h-[52px] inline-flex items-center gap-3 px-7 rounded-2xl bg-white text-black font-bold text-base cursor-pointer disabled:opacity-60"
            >
              {isOAuthLoading ? (
                <Loader2 className="w-4 h-4 animate-spin text-black" />
              ) : (
                <GoogleLogoSvg className="w-5 h-5" />
              )}
              <span>{isOAuthLoading ? 'Connecting to Google...' : 'Free Entry with Google'}</span>
            </button>
          </div>
        ) : (
          <div className="space-y-8">
            <OrderTrackerPanel
              orders={orders}
              onOpenIntake={(o) => setIntakeOrder(o)}
              onRefresh={() => void loadBookings()}
            />

            {p4User?.referral_code && (
              <div className="rounded-3xl border border-[#E8BD54]/30 bg-[#E8BD54]/10 p-6 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1 min-w-0">
                  <div className="text-sm font-bold uppercase tracking-wider text-[#F6E3A1]">
                    Share HorPal Services
                  </div>
                  <div className="text-base text-zinc-200 font-mono truncate">{referralUrl}</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(referralUrl);
                    setCopiedRef(true);
                    toast.success('Referral link copied!');
                    setTimeout(() => setCopiedRef(false), 1800);
                  }}
                  className="min-h-[48px] inline-flex items-center justify-center gap-2 px-6 rounded-2xl bg-[#E8BD54] text-black font-bold text-base shrink-0 cursor-pointer"
                >
                  {copiedRef ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  Copy Link
                </button>
              </div>
            )}
          </div>
        )}
      </main>

      <PostPaymentIntakeModal
        order={intakeOrder}
        defaultWhatsapp={p4User?.phone_whatsapp || ''}
        defaultAddress={p4User?.saved_address || ''}
        onComplete={(updated) => {
          setIntakeOrder(null);
          setOrders((prev) => prev.map((o) => (o.id === updated.id ? { ...o, ...updated } : o)));
          void loadBookings();
        }}
        onClose={() => setIntakeOrder(null)}
      />
    </div>
  );
}
