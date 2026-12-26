'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../../utils/supabase';
import { useAuth } from '../../context/AuthContext';
import PillarSuspendedScreen from './PillarSuspendedScreen';
import { checkPillarSuspension, pillarNumberToKey } from '../../lib/suspension';
import {
  EntitlementRow,
  PillarId,
  getScorecard,
  PillarScorecard,
  verifyPillarStatusFromServer,
} from '../../utils/pillarAccess';

export interface PillarGuardPaywallContext {
  user: any | null;
  entitlements: EntitlementRow | null;
  scorecard: PillarScorecard;
  /** Re-run the live database audit right now (call after a payment / login completes). */
  recheck: () => Promise<void>;
}

interface Props {
  pillar: PillarId;
  children: React.ReactNode;
  /** Rendered (full screen) whenever the live DB row does not grant this pillar. */
  renderPaywall: (ctx: PillarGuardPaywallContext) => React.ReactNode;
  intervalMs?: number;
  initialGranted?: boolean;
}

type Status = 'verifying' | 'granted' | 'denied' | 'suspended' | 'error';

const MAX_SILENT_FAILURES = 3;

/**
 * Hard component-level pillar guard.
 * Uses cached AuthContext entitlement state for instant (<50ms) entry with zero paywall flash,
 * while immediately re-verifying against the authoritative server endpoint in the background
 * (failing closed if the server returns allowed: false or suspended: true).
 */
export default function PillarAccessGuard({
  pillar,
  children,
  renderPaywall,
  intervalMs = 30000,
  initialGranted = false,
}: Props) {
  const {
    user: ctxUser,
    profile: ctxProfile,
    entitlements: ctxEntitlements,
    pillar1Unlocked,
    pillar2Unlocked,
    pillar3Unlocked,
  } = useAuth();

  const pillarKey = pillarNumberToKey(pillar);
  const initialSusp = ctxProfile ? checkPillarSuspension(ctxProfile, pillarKey) : null;
  const startsSuspended = Boolean(initialSusp?.blocked);
  const ctxUnlocked =
    pillar === 1 ? pillar1Unlocked : pillar === 2 ? pillar2Unlocked : pillar3Unlocked;
  const startsGranted = !startsSuspended && Boolean(initialGranted || (ctxUser && ctxUnlocked));

  const [status, setStatus] = useState<Status>(
    startsSuspended ? 'suspended' : startsGranted ? 'granted' : 'verifying'
  );
  const [user, setUser] = useState<any | null>(ctxUser || null);
  const [entitlements, setEntitlements] = useState<EntitlementRow | null>(ctxEntitlements || null);
  const [suspensionInfo, setSuspensionInfo] = useState<{
    reason: string | null;
    suspendedAt: string | null;
    pillarLabel: string | null;
    isFullAccount: boolean;
    email: string;
    fullName: string;
  } | null>(
    startsSuspended && initialSusp
      ? {
          reason: initialSusp.reason,
          suspendedAt: initialSusp.suspendedAt,
          pillarLabel: initialSusp.pillarLabel,
          isFullAccount: initialSusp.isFullAccount,
          email: ctxProfile?.email || ctxUser?.email || '',
          fullName: ctxProfile?.full_name || ctxProfile?.username || '',
        }
      : null
  );

  const statusRef = useRef<Status>(
    startsSuspended ? 'suspended' : startsGranted ? 'granted' : 'verifying'
  );
  const failuresRef = useRef(0);
  const inFlightRef = useRef<Promise<void> | null>(null);
  const mountedRef = useRef(true);

  const commit = useCallback((next: Status) => {
    statusRef.current = next;
    if (mountedRef.current) setStatus(next);
  }, []);

  const verify = useCallback((): Promise<void> => {
    if (inFlightRef.current) return inFlightRef.current;
    const run = (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const sessionUser = data?.session?.user ?? null;
        if (!sessionUser) {
          if (!mountedRef.current) return;
          setUser(null);
          setEntitlements(null);
          setSuspensionInfo(null);
          failuresRef.current = 0;
          commit('denied');
          return;
        }
        const verified = await verifyPillarStatusFromServer(
          sessionUser.id,
          pillar,
          sessionUser.email || ''
        );
        if (!mountedRef.current) return;
        failuresRef.current = 0;
        setUser(sessionUser);
        setEntitlements(verified.entitlementRow);
        if (verified.suspended) {
          setSuspensionInfo({
            reason: verified.suspensionReason || verified.bounceMessage || null,
            suspendedAt: verified.suspendedAt || null,
            pillarLabel: verified.suspendedPillarLabel || null,
            isFullAccount: Boolean(verified.isFullAccount),
            email: verified.email || sessionUser.email || '',
            fullName: verified.fullName || verified.entitlementRow?.full_name || '',
          });
          commit('suspended');
          return;
        }
        setSuspensionInfo(null);
        commit(verified.allowed ? 'granted' : 'denied');
      } catch {
        failuresRef.current += 1;
        if (statusRef.current === 'granted') return;
        if (failuresRef.current < MAX_SILENT_FAILURES) return;
        commit('error');
      } finally {
        inFlightRef.current = null;
      }
    })();
    inFlightRef.current = run;
    return run;
  }, [pillar, commit]);

  useEffect(() => {
    mountedRef.current = true;
    void verify();

    const timer = window.setInterval(() => void verify(), intervalMs);
    const onFocus = () => void verify();
    const onVisible = () => {
      if (document.visibilityState === 'visible') void verify();
    };
    const onAdminSync = () => void verify();
    const onRevoked = (e: any) => {
      if (!e?.detail?.pillar || e.detail.pillar === pillar) {
        commit('denied');
      }
      void verify();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('earnmega:admin-enforcement-sync', onAdminSync);
    window.addEventListener('earnmega:pillar-access-revoked', onRevoked);
    window.addEventListener('earnmega:pillar-access-granted', onAdminSync);

    const { data: listener } = supabase.auth.onAuthStateChange(() => {
      if (statusRef.current !== 'granted') commit('verifying');
      void verify();
    });

    return () => {
      mountedRef.current = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('earnmega:admin-enforcement-sync', onAdminSync);
      window.removeEventListener('earnmega:pillar-access-revoked', onRevoked);
      window.removeEventListener('earnmega:pillar-access-granted', onAdminSync);
      listener?.subscription?.unsubscribe();
    };
  }, [verify, intervalMs, commit, pillar]);

  if (status === 'suspended') {
    return (
      <PillarSuspendedScreen
        pillarKey={pillarNumberToKey(pillar)}
        pillarLabel={suspensionInfo?.pillarLabel || undefined}
        reason={suspensionInfo?.reason}
        suspendedAt={suspensionInfo?.suspendedAt}
        userEmail={suspensionInfo?.email || user?.email}
        fullName={suspensionInfo?.fullName}
        isFullAccount={Boolean(suspensionInfo?.isFullAccount)}
      />
    );
  }

  if (status === 'granted') return <>{children}</>;

  if (status === 'denied') {
    return <>{renderPaywall({ user, entitlements, scorecard: getScorecard(entitlements), recheck: verify })}</>;
  }

  return (
    <div
      data-testid={`pillar-guard-shield-${pillar}`}
      className="fixed inset-0 z-[500] flex flex-col items-center justify-center bg-[#050507] px-6 text-center"
    >
      <div className="h-10 w-10 animate-spin rounded-full border-2 border-white/15 border-t-[#F5C451]" />
      <p className="mt-4 text-xs font-medium tracking-widest uppercase text-zinc-400">
        {status === 'error'
          ? 'Could not verify access — staying locked for security'
          : 'Loading workspace...'}
      </p>
      {status === 'error' && (
        <button
          type="button"
          onClick={() => {
            commit('verifying');
            void verify();
          }}
          className="mt-5 min-h-[44px] cursor-pointer rounded-xl border border-white/15 bg-white/5 px-5 py-2 text-xs font-semibold text-white hover:bg-white/10"
        >
          Retry
        </button>
      )}
    </div>
  );
}
