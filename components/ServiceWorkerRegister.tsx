'use client';

import { useEffect } from 'react';
import { subscribeToPush } from '../lib/push';
import { useAuth } from '../context/AuthContext';

export function ServiceWorkerRegister() {
  const { user } = useAuth();

  useEffect(() => {
    let active = true;

    async function registerServiceWorker() {
      if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
      try {
        await navigator.serviceWorker.register('/sw.js', { scope: '/' });
        await navigator.serviceWorker.ready;

        if (!active) return;

        // Only auto-sync subscription when permission is ALREADY granted (never prompt without user gesture,
        // which Safari/iOS & Chrome block). First-time permission is triggered from PushActivationBanner.
        if (
          user?.id &&
          'Notification' in window &&
          Notification.permission === 'granted' &&
          'PushManager' in window
        ) {
          await subscribeToPush(user.id);
        }
      } catch (error) {
        console.warn('[HorPal SW] Registration warning:', error);
      }
    }

    void registerServiceWorker();

    const handleMessage = (event: MessageEvent) => {
      const msg = event.data;
      if (!msg) return;

      if (msg.type === 'PLAY_AUDIO') {
        const audio = new Audio('/premium-chime.mp3');
        audio.play().catch(() => {});
        return;
      }

      if (msg.type === 'HORPAL_PUSH_SUBSCRIPTION_CHANGED' && user?.id) {
        subscribeToPush(user.id).catch(() => {});
        return;
      }

      if (msg.type === 'HORPAL_NAVIGATE') {
        window.dispatchEvent(
          new CustomEvent('horpal:sw-navigate', {
            detail: { url: msg.url || '/', data: msg.data || {} },
          })
        );
      }
    };

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', handleMessage);
    }

    return () => {
      active = false;
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', handleMessage);
      }
    };
  }, [user?.id]);

  return null;
}
