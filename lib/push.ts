import { authFetch } from '@/utils/authFetch';

export const NEXT_PUBLIC_VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || '';

export interface PushPreferencesPayload {
  notify_calls?: boolean;
  notify_live?: boolean;
  notify_statuses?: boolean;
  notify_gifts?: boolean;
  notify_messages?: boolean;
  quiet_hours_enabled?: boolean;
  quiet_start_hour?: number;
  quiet_end_hour?: number;
  timezone?: string;
  device_label?: string;
}

export function urlBase64ToUint8Array(base64String: string) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');

  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);

  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function uint8ArraysEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function getDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Web Device';
  const ua = navigator.userAgent || '';
  if (/iPhone/i.test(ua)) return 'iPhone Safari/PWA';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Android/i.test(ua)) return 'Android Device';
  if (/Mac/i.test(ua)) return 'Mac Browser';
  if (/Windows/i.test(ua)) return 'Windows Browser';
  return 'Web Device';
}

export function getBrowserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export async function hasActivePushSubscription(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return false;
  if ('Notification' in window && Notification.permission !== 'granted') return false;
  try {
    const reg = await navigator.serviceWorker.getRegistration('/');
    if (!reg) return false;
    const sub = await reg.pushManager.getSubscription();
    return Boolean(sub?.endpoint);
  } catch {
    return false;
  }
}

export async function subscribeToPush(
  userId?: string,
  preferences?: PushPreferencesPayload
): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return false;
  const vapidPublicKey = NEXT_PUBLIC_VAPID_PUBLIC_KEY.trim();
  if (!vapidPublicKey) {
    console.warn('[HorPal Push] NEXT_PUBLIC_VAPID_PUBLIC_KEY is not configured.');
    return false;
  }
  if ('Notification' in window && Notification.permission !== 'granted') {
    return false;
  }

  try {
    await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    const registration = await navigator.serviceWorker.ready;
    const expectedKey = urlBase64ToUint8Array(vapidPublicKey);

    let pushSubscription = await registration.pushManager.getSubscription();

    // Detect stale subscription bound to an old/different VAPID applicationServerKey and rotate cleanly
    if (pushSubscription?.options?.applicationServerKey) {
      const existingBytes = new Uint8Array(pushSubscription.options.applicationServerKey);
      if (!uint8ArraysEqual(existingBytes, expectedKey)) {
        try {
          await pushSubscription.unsubscribe();
        } catch {}
        pushSubscription = null;
      }
    }

    if (!pushSubscription) {
      pushSubscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: expectedKey,
      });
    }

    const res = await authFetch('/api/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...pushSubscription.toJSON(),
        userId: userId || undefined,
        user_agent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
        device_label: preferences?.device_label || getDeviceLabel(),
        timezone: preferences?.timezone || getBrowserTimezone(),
        ...(preferences || {}),
      }),
    });
    return res.ok;
  } catch (err) {
    console.warn('[HorPal Push] subscription warning:', err);
    return false;
  }
}

export async function updatePushPreferences(
  preferences: PushPreferencesPayload
): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  try {
    let endpoint: string | undefined;
    if ('serviceWorker' in navigator && 'PushManager' in window) {
      const reg = await navigator.serviceWorker.getRegistration('/');
      const sub = await reg?.pushManager?.getSubscription();
      endpoint = sub?.endpoint;
    }

    const res = await authFetch('/api/push/subscribe', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        endpoint,
        timezone: preferences.timezone || getBrowserTimezone(),
        ...preferences,
      }),
    });
    return res.ok;
  } catch (err) {
    console.warn('[HorPal Push] preference update warning:', err);
    return false;
  }
}

export async function fetchPushPreferences(): Promise<PushPreferencesPayload | null> {
  if (typeof window === 'undefined') return null;
  try {
    const res = await authFetch('/api/push/subscribe', { method: 'GET' });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.preferences || null;
  } catch {
    return null;
  }
}
