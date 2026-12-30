'use client';

import React, { useEffect, useState } from 'react';
import { BellRing, Share, X, CheckCircle2, Smartphone } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '@/context/AuthContext';
import { hasActivePushSubscription, subscribeToPush } from '@/lib/push';

/**
 * Clean Outside-App Push Activation Banner:
 * - Shown ONLY to signed-in users without an active Web Push subscription.
 * - Uses an explicit user-gesture button tap so Chrome, Android, and iOS PWA reliably grant permission.
 * - On iOS Safari browser tabs (not installed as Home Screen PWA), surfaces a crisp 1-step visual tip:
 *   "Tap Share -> Add to Home Screen" so iOS delivers background Web Push reliably.
 */
export default function PushActivationBanner() {
  const { user } = useAuth();
  const [visible, setVisible] = useState(false);
  const [isIosSafariBrowser, setIsIosSafariBrowser] = useState(false);
  const [isEnabling, setIsEnabling] = useState(false);
  const [showIosGuide, setShowIosGuide] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !user?.id) return;

    const dismissKey = `horpal_push_banner_dismissed_${user.id}`;
    if (sessionStorage.getItem(dismissKey) === '1') return;

    const ua = navigator.userAgent || '';
    const isIos = /iPhone|iPad|iPod/i.test(ua);
    const isStandalone =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      (window.navigator as any).standalone === true;

    if (isIos && !isStandalone) {
      setIsIosSafariBrowser(true);
      setVisible(true);
      return;
    }

    if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
      return;
    }

    if (Notification.permission === 'denied') {
      return;
    }

    let cancelled = false;
    hasActivePushSubscription()
      .then((active) => {
        if (cancelled) return;
        if (!active) {
          setVisible(true);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  if (!visible || !user?.id) return null;

  const handleDismiss = () => {
    try {
      sessionStorage.setItem(`horpal_push_banner_dismissed_${user.id}`, '1');
    } catch {}
    setVisible(false);
  };

  const handleEnable = async () => {
    if (isIosSafariBrowser) {
      setShowIosGuide((prev) => !prev);
      return;
    }

    setIsEnabling(true);
    try {
      const perm =
        Notification.permission === 'granted'
          ? 'granted'
          : await Notification.requestPermission();

      if (perm !== 'granted') {
        toast.error('Please allow notifications in browser settings to receive Call & Live alerts.');
        return;
      }

      const ok = await subscribeToPush(user.id);
      if (ok) {
        toast.success('Outside-App Call & Live Alerts enabled!', { icon: '🔔' });
        setVisible(false);
      } else {
        toast.error('Could not activate alerts right now. Please try again.');
      }
    } catch {
      toast.error('Notification permission request failed.');
    } finally {
      setIsEnabling(false);
    }
  };

  return (
    <div className="mx-3 mt-2 mb-1 rounded-2xl bg-gradient-to-r from-amber-500/15 via-rose-500/15 to-purple-500/15 border border-amber-400/35 px-3.5 py-2.5 shadow-lg backdrop-blur-xl">
      <div className="flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/20 border border-amber-400/40 text-amber-300">
            {isIosSafariBrowser ? (
              <Smartphone className="h-4 w-4" />
            ) : (
              <BellRing className="h-4 w-4 animate-pulse" />
            )}
          </div>
          <div className="min-w-0">
            <p className="text-xs font-extrabold text-white truncate">
              Enable Outside-App Call &amp; Live Alerts
            </p>
            <p className="text-[11px] text-zinc-300 leading-snug">
              {isIosSafariBrowser
                ? 'Add HorPal to Home Screen so iPhone delivers Call & Live rings.'
                : 'Get instant rings for incoming calls, chat statuses & Live streams.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleEnable}
            disabled={isEnabling}
            className="rounded-full bg-gradient-to-r from-amber-400 to-rose-500 px-3 py-1.5 text-[11px] font-black text-black shadow-md active:scale-95 transition disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            {isIosSafariBrowser
              ? showIosGuide
                ? 'Hide Steps'
                : 'How to Enable'
              : isEnabling
              ? 'Enabling...'
              : 'Enable Alerts'}
          </button>
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Dismiss notification banner"
            className="p-1.5 rounded-full bg-white/5 hover:bg-white/15 text-zinc-400 hover:text-white transition cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {isIosSafariBrowser && showIosGuide && (
        <div className="mt-2.5 rounded-xl bg-black/50 border border-white/10 p-2.5 text-[11px] text-zinc-200 flex items-start gap-2">
          <Share className="h-4 w-4 text-sky-400 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-bold text-white">1-Step iPhone Setup for Background Push:</p>
            <p className="text-zinc-300">
              Tap <span className="font-bold text-sky-300">Share</span> at the bottom of Safari →{' '}
              <span className="font-bold text-amber-300">Add to Home Screen</span> → open{' '}
              <span className="font-bold text-white">HorPal</span> from your Home Screen and tap{' '}
              <span className="font-bold text-emerald-300">Enable Alerts</span>.
            </p>
          </div>
          <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
        </div>
      )}
    </div>
  );
}
