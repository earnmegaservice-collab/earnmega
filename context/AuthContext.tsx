'use client';

import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  useRef,
  ReactNode,
  startTransition,
} from 'react';
import { Session, User } from '@supabase/supabase-js';
import { supabase } from '../utils/supabase';
import {
  enforceCleanSlateVersion,
  EntitlementRow,
  hasPillar1Access,
  hasPillar2Access,
  hasPillar3Access,
  PillarId,
  readPhonePassport,
  savePhonePassport,
  verifyPillarStatusFromServer,
} from '../utils/pillarAccess';
import {
  purgeLegacyOnboardingDrafts,
  purgeOtherUserOnboardingDrafts,
} from '../utils/onboardingDrafts';

const entCacheKey = (userId: string) => `horpal_ent_cache_v1_${userId}`;

interface CachedEntitlementPayload {
  ts: number;
  email: string;
  onboarding_completed?: boolean | null;
  age_tier?: string | null;
  entitlementRow: EntitlementRow | null;
  pillar1Paid: boolean;
  pillar2Paid: boolean;
  pillar3Paid: boolean;
}

function readCachedEntitlements(userId: string): CachedEntitlementPayload | null {
  if (typeof window === 'undefined' || !userId) return null;
  try {
    const raw = sessionStorage.getItem(entCacheKey(userId));
    if (raw) {
      const parsed = JSON.parse(raw) as CachedEntitlementPayload;
      if (parsed && typeof parsed.ts === 'number') {
        if (parsed.entitlementRow) {
          if (
            typeof parsed.onboarding_completed === 'boolean' &&
            typeof parsed.entitlementRow.onboarding_completed !== 'boolean'
          ) {
            parsed.entitlementRow.onboarding_completed = parsed.onboarding_completed;
          }
          if (parsed.age_tier && !parsed.entitlementRow.age_tier) {
            parsed.entitlementRow.age_tier = parsed.age_tier;
          }
        }
        return parsed;
      }
    }
  } catch {}
  const passport = readPhonePassport(userId);
  if (passport) {
    return {
      ts: Date.now(),
      email: passport.email || '',
      entitlementRow: {
        id: userId,
        email: passport.email || '',
        has_paid_global_chat: passport.pillar1Paid,
        has_paid_pillar2: passport.pillar2Paid,
        pillar2_expires_at: passport.pillar2ExpiresAt || null,
        has_paid_pillar3: passport.pillar3Paid,
        pillar3_expires_at: passport.pillar3ExpiresAt || null,
        pillar3_tier: passport.pillar3Tier || 'none',
      },
      pillar1Paid: Boolean(passport.pillar1Paid),
      pillar2Paid: Boolean(passport.pillar2Paid),
      pillar3Paid: Boolean(passport.pillar3Paid),
    };
  }
  return null;
}

function writeCachedEntitlements(userId: string, payload: CachedEntitlementPayload) {
  if (typeof window === 'undefined' || !userId) return;
  try {
    sessionStorage.setItem(entCacheKey(userId), JSON.stringify(payload));
  } catch {}
}

interface AuthContextType {
  session: Session | null;
  user: User | null;
  isLoading: boolean;
  profile: any | null;
  entitlements: EntitlementRow | null;
  entitlementsReady: boolean;
  pillar1Unlocked: boolean;
  pillar2Unlocked: boolean;
  pillar3Unlocked: boolean;
  refreshEntitlements: (opts?: { pillar?: PillarId }) => Promise<EntitlementRow | null>;
}

const AuthContext = createContext<AuthContextType>({
  session: null,
  user: null,
  isLoading: true,
  profile: null,
  entitlements: null,
  entitlementsReady: false,
  pillar1Unlocked: false,
  pillar2Unlocked: false,
  pillar3Unlocked: false,
  refreshEntitlements: async () => null,
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [profile, setProfile] = useState<any | null>(null);
  const [entitlements, setEntitlements] = useState<EntitlementRow | null>(null);
  const [entitlementsReady, setEntitlementsReady] = useState(false);
  const [pillar1Unlocked, setPillar1Unlocked] = useState(false);
  const [pillar2Unlocked, setPillar2Unlocked] = useState(false);
  const [pillar3Unlocked, setPillar3Unlocked] = useState(false);

  const userRef = useRef<User | null>(null);
  const mountedRef = useRef(true);
  const refreshInFlightRef = useRef<Promise<EntitlementRow | null> | null>(null);

  const clearAuthState = useCallback(() => {
    userRef.current = null;
    if (!mountedRef.current) return;
    startTransition(() => {
      setSession(null);
      setUser(null);
      setProfile(null);
      setEntitlements(null);
      setPillar1Unlocked(false);
      setPillar2Unlocked(false);
      setPillar3Unlocked(false);
      setEntitlementsReady(true);
      setIsLoading(false);
    });
  }, []);

  const applyInstantCache = useCallback((activeUser: User) => {
    const cached = readCachedEntitlements(activeUser.id);
    if (cached && mountedRef.current) {
      startTransition(() => {
        if (cached.entitlementRow) {
          setEntitlements((prev) => ({ ...(prev || {}), ...cached.entitlementRow }));
          setProfile((prev: any) => ({ ...(prev || {}), ...cached.entitlementRow }));
        }
        setPillar1Unlocked(cached.pillar1Paid);
        setPillar2Unlocked(cached.pillar2Paid);
        setPillar3Unlocked(cached.pillar3Paid);
        setEntitlementsReady(true);
      });
    }
  }, []);

  const refreshEntitlementsForUser = useCallback(
    async (activeUser: User, targetPillar: PillarId = 1): Promise<EntitlementRow | null> => {
      if (refreshInFlightRef.current) return refreshInFlightRef.current;

      const task = (async () => {
        try {
          const [verified, profRes] = await Promise.all([
            verifyPillarStatusFromServer(activeUser.id, targetPillar, activeUser.email || '').catch(
              () => null
            ),
            supabase
              .from('profiles')
              .select('*')
              .eq('id', activeUser.id)
              .maybeSingle(),
          ]);

          const dbProf = profRes?.data || null;
          const entRow = verified?.entitlementRow || (dbProf as EntitlementRow | null);
          const merged = dbProf || entRow ? { ...(dbProf || {}), ...(entRow || {}) } : null;

          const p1 = verified ? verified.pillar1Paid : hasPillar1Access(entRow);
          const p2 = verified ? verified.pillar2Paid : hasPillar2Access(entRow);
          const p3 = verified ? verified.pillar3Paid : hasPillar3Access(entRow);

          if (verified) {
            const cachedOnboarded =
              typeof dbProf?.onboarding_completed === 'boolean'
                ? dbProf.onboarding_completed
                : typeof entRow?.onboarding_completed === 'boolean'
                ? entRow.onboarding_completed
                : null;
            const cachedAgeTier = dbProf?.age_tier || entRow?.age_tier || null;
            writeCachedEntitlements(activeUser.id, {
              ts: Date.now(),
              email: verified.email || activeUser.email || '',
              onboarding_completed: cachedOnboarded,
              age_tier: cachedAgeTier,
              entitlementRow: entRow
                ? {
                    ...entRow,
                    onboarding_completed: cachedOnboarded,
                    age_tier: cachedAgeTier,
                  }
                : null,
              pillar1Paid: p1,
              pillar2Paid: p2,
              pillar3Paid: p3,
            });
            savePhonePassport(activeUser.id, {
              email: verified.email || activeUser.email || '',
              pillar1Paid: p1,
              pillar2Paid: p2,
              pillar3Paid: p3,
              pillar2ExpiresAt: entRow?.pillar2_expires_at || null,
              pillar3ExpiresAt: entRow?.pillar3_expires_at || null,
              pillar3Tier: entRow?.pillar3_tier || 'none',
            });
          }

          if (mountedRef.current && userRef.current?.id === activeUser.id) {
            startTransition(() => {
              if (merged) setProfile(merged);
              if (entRow) setEntitlements(entRow);
              setPillar1Unlocked(p1);
              setPillar2Unlocked(p2);
              setPillar3Unlocked(p3);
              setEntitlementsReady(true);
            });
          }

          return entRow;
        } catch {
          if (mountedRef.current && userRef.current?.id === activeUser.id) {
            setEntitlementsReady(true);
          }
          return null;
        } finally {
          refreshInFlightRef.current = null;
        }
      })();

      refreshInFlightRef.current = task;
      return task;
    },
    []
  );

  const refreshEntitlements = useCallback(
    async (opts?: { pillar?: PillarId }): Promise<EntitlementRow | null> => {
      const current = userRef.current;
      if (!current) return null;
      return refreshEntitlementsForUser(current, opts?.pillar || 1);
    },
    [refreshEntitlementsForUser]
  );

  useEffect(() => {
    mountedRef.current = true;

    const initAuth = async () => {
      try {
        enforceCleanSlateVersion();
        purgeLegacyOnboardingDrafts();
        await new Promise((resolve) => setTimeout(resolve, 0));
        if (!mountedRef.current) return;

        const {
          data: { session: initialSession },
        } = await supabase.auth.getSession();

        if (!mountedRef.current) return;

        purgeOtherUserOnboardingDrafts(initialSession?.user?.id ?? null);

        if (!initialSession?.user) {
          clearAuthState();
          return;
        }

        userRef.current = initialSession.user;
        setSession(initialSession);
        setUser(initialSession.user);
        setIsLoading(false);

        // Instant cache hydration (zero paywall flicker) + background live revalidation
        applyInstantCache(initialSession.user);
        void refreshEntitlementsForUser(initialSession.user, 1);
      } catch (error) {
        console.error('Auth context init error:', error);
        if (mountedRef.current) {
          setIsLoading(false);
          setEntitlementsReady(true);
        }
      }
    };

    void initAuth();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!mountedRef.current) return;
      purgeLegacyOnboardingDrafts();
      purgeOtherUserOnboardingDrafts(nextSession?.user?.id ?? null);
      setTimeout(() => {
        if (!mountedRef.current) return;
        if (!nextSession?.user) {
          clearAuthState();
          return;
        }
        userRef.current = nextSession.user;
        startTransition(() => {
          setSession(nextSession);
          setUser(nextSession.user);
          setIsLoading(false);
        });
        applyInstantCache(nextSession.user);
        void refreshEntitlementsForUser(nextSession.user, 1);
      }, 0);
    });

    const onGranted = (e: any) => {
      const pillarNum = e?.detail?.pillar;
      const updatedProfile = e?.detail?.profile;
      if (updatedProfile) {
        setProfile((prev: any) => ({ ...(prev || {}), ...updatedProfile }));
        setEntitlements((prev) => ({ ...(prev || {}), ...updatedProfile }));
      }
      if (pillarNum === 1) setPillar1Unlocked(true);
      if (pillarNum === 2) setPillar2Unlocked(true);
      if (pillarNum === 3) setPillar3Unlocked(true);
      setEntitlementsReady(true);
      void refreshEntitlements({ pillar: pillarNum === 2 ? 2 : pillarNum === 3 ? 3 : 1 });
    };

    const onRevoked = (e: any) => {
      const pillarNum = e?.detail?.pillar;
      if (pillarNum === 1) setPillar1Unlocked(false);
      if (pillarNum === 2) setPillar2Unlocked(false);
      if (pillarNum === 3) setPillar3Unlocked(false);
      if (userRef.current) {
        void refreshEntitlementsForUser(userRef.current, pillarNum === 2 ? 2 : pillarNum === 3 ? 3 : 1);
      }
    };

    const onEnforcementSync = (e: any) => {
      const updatedProfile = e?.detail?.profile;
      if (updatedProfile) {
        setProfile((prev: any) => ({ ...(prev || {}), ...updatedProfile }));
        setEntitlements((prev) => ({ ...(prev || {}), ...updatedProfile }));
        setPillar1Unlocked(hasPillar1Access(updatedProfile));
        setPillar2Unlocked(hasPillar2Access(updatedProfile));
        setPillar3Unlocked(hasPillar3Access(updatedProfile));
      }
    };

    const onProfileUpdated = (e: any) => {
      const detail = e?.detail;
      const updatedProfile = detail?.profile || (detail && typeof detail === 'object' ? detail : null);
      if (updatedProfile) {
        setProfile((prev: any) => ({ ...(prev || {}), ...updatedProfile }));
      }
      if (userRef.current) {
        void refreshEntitlementsForUser(userRef.current, 1);
      }
    };

    window.addEventListener('earnmega:pillar-access-granted', onGranted);
    window.addEventListener('earnmega:pillar-access-revoked', onRevoked);
    window.addEventListener('earnmega:admin-enforcement-sync', onEnforcementSync);
    window.addEventListener('horpal:profile-updated', onProfileUpdated);

    return () => {
      mountedRef.current = false;
      subscription.unsubscribe();
      window.removeEventListener('earnmega:pillar-access-granted', onGranted);
      window.removeEventListener('earnmega:pillar-access-revoked', onRevoked);
      window.removeEventListener('earnmega:admin-enforcement-sync', onEnforcementSync);
      window.removeEventListener('horpal:profile-updated', onProfileUpdated);
    };
  }, [applyInstantCache, clearAuthState, refreshEntitlements, refreshEntitlementsForUser]);

  useEffect(() => {
    let profileChannel: any = null;
    if (user) {
      try {
        const channelName =
          'auth_updates_' + user.id + '_' + Math.random().toString(36).substring(2, 9);
        profileChannel = supabase
          .channel(channelName)
          .on(
            'postgres_changes',
            { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${user.id}` },
            (payload) => {
              const newProfile = payload.new as any;
              if (newProfile.is_banned || newProfile.status === 'suspended') {
                supabase.auth.signOut();
                return;
              }
              setProfile((prev: any) => ({ ...(prev || {}), ...newProfile }));
              setEntitlements((prev) => ({ ...(prev || {}), ...newProfile }));
              setPillar1Unlocked(hasPillar1Access(newProfile));
              setPillar2Unlocked(hasPillar2Access(newProfile));
              setPillar3Unlocked(hasPillar3Access(newProfile));
            }
          )
          .subscribe();
      } catch (err) {
        console.warn('Realtime fallback to polling:', err);
      }
    }
    return () => {
      if (profileChannel) supabase.removeChannel(profileChannel);
    };
  }, [user]);

  return (
    <AuthContext.Provider
      value={{
        session,
        user,
        isLoading,
        profile,
        entitlements,
        entitlementsReady,
        pillar1Unlocked,
        pillar2Unlocked,
        pillar3Unlocked,
        refreshEntitlements,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
