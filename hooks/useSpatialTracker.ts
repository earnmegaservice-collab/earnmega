'use client';

import { useState, useCallback } from 'react';
import { authFetch } from '../utils/authFetch';

export interface SpatialRadarData {
  success: boolean;
  latitude?: number;
  longitude?: number;
  neighborhood?: string;
  city?: string;
  country?: string;
  usedFallback?: boolean;
}

/**
 * Opt-in GPS area verifier backed strictly by server-side `POST /api/geo/sync`.
 * Never falls back to fake cities or coordinates, and never writes directly to `profiles`.
 */
export function useSpatialTracker() {
  const [isLocating, setIsLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const syncWithServer = useCallback(
    async (gps?: { lat: number; lon: number; accuracy?: number }): Promise<SpatialRadarData> => {
      const timezone =
        typeof Intl !== 'undefined'
          ? Intl.DateTimeFormat().resolvedOptions().timeZone || undefined
          : undefined;

      const res = await authFetch('/api/geo/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(timezone ? { timezone } : {}),
          ...(gps ? { gps } : {}),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Could not sync location.');
      }

      return {
        success: true,
        city: data.city || undefined,
        country: data.country_name || undefined,
        usedFallback: !gps,
      };
    },
    []
  );

  const activateRadar = useCallback(
    async (_userId: string): Promise<SpatialRadarData> => {
      setIsLocating(true);
      setError(null);

      const fallbackIpSync = async () => {
        try {
          const result = await syncWithServer();
          setIsLocating(false);
          return result;
        } catch (err: any) {
          setError(err?.message || 'Could not verify location.');
          setIsLocating(false);
          return { success: false };
        }
      };

      if (typeof window === 'undefined' || !navigator.geolocation) {
        return fallbackIpSync();
      }

      return new Promise<SpatialRadarData>((resolve) => {
        let settled = false;
        const watchdog = setTimeout(async () => {
          if (settled) return;
          settled = true;
          resolve(await fallbackIpSync());
        }, 8000);

        navigator.geolocation.getCurrentPosition(
          async (pos) => {
            if (settled) return;
            settled = true;
            clearTimeout(watchdog);
            try {
              const result = await syncWithServer({
                lat: pos.coords.latitude,
                lon: pos.coords.longitude,
                accuracy: pos.coords.accuracy,
              });
              setIsLocating(false);
              resolve(result);
            } catch (err: any) {
              setError(err?.message || 'Could not verify precise area.');
              setIsLocating(false);
              resolve({ success: false });
            }
          },
          async () => {
            if (settled) return;
            settled = true;
            clearTimeout(watchdog);
            resolve(await fallbackIpSync());
          },
          { enableHighAccuracy: true, timeout: 7000, maximumAge: 60000 }
        );
      });
    },
    [syncWithServer]
  );

  return { activateRadar, isLocating, error };
}
