'use client';

import { useEffect, useRef } from 'react';
import { createClient } from '@/utils/supabase/client';

function clearLocalSessionKeys() {
  try {
    const clearStorage = (store: Storage) => {
      const toRemove: string[] = [];
      for (let i = 0; i < store.length; i++) {
        const key = store.key(i);
        if (!key) continue;
        if (
          key.startsWith('sb-') ||
          key.startsWith('horpal_') ||
          key.startsWith('earnmega_') ||
          key.includes('supabase.auth')
        ) {
          toRemove.push(key);
        }
      }
      for (const k of toRemove) store.removeItem(k);
    };
    clearStorage(window.localStorage);
    clearStorage(window.sessionStorage);
  } catch {}
}

function decodeClientJwtIatMs(token: string | undefined | null): number | null {
  if (!token) return null;
  try {
    const parts = token.split('.');
    if (parts.length < 2) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const parsed = JSON.parse(atob(padded));
    if (typeof parsed?.iat === 'number' && Number.isFinite(parsed.iat)) {
      return parsed.iat * 1000;
    }
    return null;
  } catch {
    return null;
  }
}

export function ForceLogoutListener() {
  const kickingRef = useRef(false);

  useEffect(() => {
    const supabase = createClient();
    let mounted = true;
    let activeUid: string | null = null;
    let controlChannel: any = null;
    let profileChannel: any = null;

    const triggerKick = async () => {
      if (kickingRef.current) return;
      kickingRef.current = true;
      try {
        await supabase.auth.signOut({ scope: 'local' });
      } catch {}
      clearLocalSessionKeys();
      if (typeof window !== 'undefined') {
        if (!window.location.pathname.startsWith('/login')) {
          window.location.href = '/login?kicked=1';
        }
      }
    };

    const checkSessionTimestamp = async (uid: string, accessToken?: string) => {
      const iatMs = decodeClientJwtIatMs(accessToken);
      if (!iatMs) return;
      try {
        const { data } = await supabase
          .from('profiles')
          .select('force_logout_at')
          .eq('id', uid)
          .maybeSingle();
        if (!mounted || !data?.force_logout_at) return;
        const forceMs = new Date(data.force_logout_at).getTime();
        if (Number.isFinite(forceMs) && forceMs > iatMs + 2000) {
          void triggerKick();
        }
      } catch {}
    };

    const tearDownChannels = () => {
      if (controlChannel) {
        try { supabase.removeChannel(controlChannel); } catch {}
        controlChannel = null;
      }
      if (profileChannel) {
        try { supabase.removeChannel(profileChannel); } catch {}
        profileChannel = null;
      }
    };

    const attachForUser = (uid: string, accessToken?: string) => {
      tearDownChannels();
      activeUid = uid;
      void checkSessionTimestamp(uid, accessToken);

      try {
        controlChannel = supabase
          .channel(`user_control:${uid}`)
          .on('broadcast', { event: 'force_logout' }, () => {
            void triggerKick();
          })
          .subscribe();
      } catch {}

      try {
        profileChannel = supabase
          .channel(`force_logout_profile_${uid}_${Math.random().toString(36).slice(2, 8)}`)
          .on(
            'postgres_changes',
            {
              event: 'UPDATE',
              schema: 'public',
              table: 'profiles',
              filter: `id=eq.${uid}`,
            },
            (payload: any) => {
              const forceAt = payload?.new?.force_logout_at;
              if (!forceAt) return;
              supabase.auth.getSession().then(({ data }) => {
                const iatMs = decodeClientJwtIatMs(data?.session?.access_token);
                const forceMs = new Date(forceAt).getTime();
                if (Number.isFinite(forceMs) && (!iatMs || forceMs > iatMs + 2000)) {
                  void triggerKick();
                }
              });
            }
          )
          .subscribe();
      } catch {}
    };

    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      const session = data?.session;
      if (session?.user?.id) {
        attachForUser(session.user.id, session.access_token);
      }
    });

    const { data: authSub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!mounted) return;
      const nextUid = session?.user?.id || null;
      if (nextUid && nextUid !== activeUid) {
        kickingRef.current = false;
        attachForUser(nextUid, session?.access_token);
      } else if (!nextUid) {
        activeUid = null;
        tearDownChannels();
      }
    });

    return () => {
      mounted = false;
      tearDownChannels();
      authSub.subscription.unsubscribe();
    };
  }, []);

  return null;
}

export default ForceLogoutListener;
