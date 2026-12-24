'use client';

import { useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { authFetch } from '../../utils/authFetch';

/**
 * Silently syncs the signed-in user's server-verified location once per browser session
 * across ALL pillars (Pillar 1, Pillar 2, Pillar 3, and future Pillar 4).
 * Sends only the IANA timezone for VPN/proxy mismatch flagging — never a typed location.
 */
export function GeoSync() {
  const { user } = useAuth();

  useEffect(() => {
    const uid = user?.id;
    if (!uid || typeof window === 'undefined') return;

    const sessionKey = `hp_geo_synced_${uid}`;
    try {
      if (window.sessionStorage.getItem(sessionKey) === '1') return;
    } catch {
      /* sessionStorage may be blocked in strict private mode */
    }

    let cancelled = false;
    (async () => {
      try {
        const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
        const res = await authFetch('/api/geo/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(timezone ? { timezone } : {}),
        });
        if (!cancelled && res.ok) {
          try {
            window.sessionStorage.setItem(sessionKey, '1');
          } catch {
            /* ignore */
          }
        }
      } catch {
        /* silent non-blocking background sync */
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  return null;
}

export default GeoSync;
