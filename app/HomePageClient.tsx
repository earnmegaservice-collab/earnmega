"use client";

import React, { useState, useEffect, Suspense, startTransition, useRef, useCallback } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import OnboardingFlow from "../components/profile/OnboardingFlow";
import { useAuth } from "../context/AuthContext";
import { supabase } from "../utils/supabase";
import { authFetch } from "../utils/authFetch";
import ChatInterface from "../components/chat/ChatInterface";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { HorPalLandingGateway } from "../components/home/HorPalLandingGateway";
import { RadarActivationModal } from "../components/location/RadarActivationModal";
import HorPalAuthGate, { syncAuthenticatedUserProfile } from "../components/auth/HorPalAuthGate";
import { signOutToSwitchAccount } from "../components/auth/PillarAuditBanner";
import PillarAccessGuard from "../components/auth/PillarAccessGuard";
import { ActivatedCredentialsBanner } from "../components/auth/ActivatedCredentialsBanner";
import {
  auditAccount,
  consumeVerifyReturn,
  EntitlementRow,
  fetchLiveEntitlements,
  hasPillar1Access,
  PillarId,
  purgeLegacyAccessFlags,
  VERIFY_TARGET_KEY,
  verifyPillarStatusFromServer,
} from "../utils/pillarAccess";
import { checkPillarSuspension } from "../lib/suspension";

const GlobalChatAccessGate = dynamic(() => import("../components/auth/GlobalChatAccessGate"), { ssr: false });
const Pillar3AccessGate = dynamic(() => import("../components/auth/Pillar3AccessGate"), { ssr: false });

const GATE_QUERY_PARAMS = [
  "verify_pillar",
  "pillar",
  "unlock",
  "tab",
  "chatWith",
  "streamId",
  "incomingCallId",
  "authorId",
  "joinGroup",
] as const;

function HomeContent() {
  const router = useRouter();
  const {
    session: ctxSession,
    user: ctxUser,
    profile: ctxProfile,
    isLoading,
    entitlementsReady,
    pillar1Unlocked: ctxP1Unlocked,
    pillar2Unlocked: ctxP2Unlocked,
    pillar3Unlocked: ctxP3Unlocked,
    refreshEntitlements,
  } = useAuth();

  const [appTab, setAppTab] = useState<"explore" | "find" | "chats" | "status" | "profile" | "live">("chats");
  const [showGateway, setShowGateway] = useState(true);
  const [targetPillar, setTargetPillar] = useState<"1" | "2" | "3">("1");
  const [session, setSession] = useState<any>(null);
  const [profileState, setProfileState] = useState<any>(null);
  const [isGateLoading, setIsGateLoading] = useState(true);
  const [hasMounted, setHasMounted] = useState(false);
  const [showGlobalChatGate, setShowGlobalChatGate] = useState(false);
  const [globalChatGateMode, setGlobalChatGateMode] = useState<"gate" | "login">("gate");
  const [showPillar3Gate, setShowPillar3Gate] = useState(false);
  const [pendingPassRef, setPendingPassRef] = useState<string | null>(null);
  const [p1DeniedAudit, setP1DeniedAudit] = useState<{ email: string; entitlements: EntitlementRow | null } | null>(null);
  const pendingVerifyRef = useRef<PillarId | null>(null);
  const isDismissingP1Ref = useRef(false);
  const isDismissingP3Ref = useRef(false);
  const lastGateDismissAtRef = useRef(0);
  const showGatewayRef = useRef(showGateway);

  useEffect(() => {
    showGatewayRef.current = showGateway;
  }, [showGateway]);

  const handleCloseGlobalChatGate = useCallback(() => {
    isDismissingP1Ref.current = true;
    lastGateDismissAtRef.current = Date.now();
    pendingVerifyRef.current = null;
    try {
      sessionStorage.removeItem(VERIFY_TARGET_KEY);
    } catch {}
    setShowGlobalChatGate(false);
    setP1DeniedAudit(null);
    setShowGateway(true);
    try {
      const url = new URL(window.location.href);
      let changed = false;
      for (const key of GATE_QUERY_PARAMS) {
        if (url.searchParams.has(key)) {
          url.searchParams.delete(key);
          changed = true;
        }
      }
      if (changed) {
        const qs = url.searchParams.toString();
        router.replace(qs ? `/?${qs}` : "/", { scroll: false });
      }
    } catch {}
  }, [router]);

  const handleClosePillar3Gate = useCallback(() => {
    isDismissingP3Ref.current = true;
    lastGateDismissAtRef.current = Date.now();
    try {
      sessionStorage.removeItem(VERIFY_TARGET_KEY);
    } catch {}
    setShowPillar3Gate(false);
    try {
      const url = new URL(window.location.href);
      let changed = false;
      for (const key of ["verify_pillar", "pillar", "unlock"]) {
        if (url.searchParams.has(key)) {
          url.searchParams.delete(key);
          changed = true;
        }
      }
      if (changed) {
        const qs = url.searchParams.toString();
        router.replace(qs ? `/?${qs}` : "/", { scroll: false });
      }
    } catch {}
  }, [router]);

  const handleOnboardingComplete = useCallback(() => {
    window.location.reload();
  }, []);

  // Prefetch all pillar routes immediately for instant (<300ms) navigation
  useEffect(() => {
    router.prefetch("/affiliate");
    router.prefetch("/horpal-ai");
    router.prefetch("/services");
    router.prefetch("/creator-bounty");
  }, [router]);

  // Mirror AuthContext into local state when hydrated
  useEffect(() => {
    if (ctxSession) setSession(ctxSession);
    if (ctxProfile) setProfileState((prev: any) => ({ ...(prev || {}), ...ctxProfile }));
  }, [ctxSession, ctxProfile]);

  useEffect(() => {
    const onRevoked = (e: any) => {
      const pillarNum = e?.detail?.pillar;
      if (pillarNum === 1) {
        if (isDismissingP1Ref.current || showGatewayRef.current) return;
        setShowGateway(true);
        setGlobalChatGateMode("gate");
        setShowGlobalChatGate(true);
      } else if (pillarNum === 3) {
        if (isDismissingP3Ref.current || showGatewayRef.current) return;
        setShowPillar3Gate(true);
      }
    };
    const onGranted = (e: any) => {
      const pillarNum = e?.detail?.pillar;
      const updatedProfile = e?.detail?.profile;
      if (updatedProfile) {
        setProfileState((prev: any) => ({ ...(prev || {}), ...updatedProfile }));
      }
      if (pillarNum === 1) {
        setP1DeniedAudit(null);
        setShowGlobalChatGate(false);
        setShowGateway(false);
      } else if (pillarNum === 3) {
        setShowPillar3Gate(false);
      }
    };
    const onEnforcementSync = (e: any) => {
      const updatedProfile = e?.detail?.profile;
      if (updatedProfile) {
        setProfileState((prev: any) => ({ ...(prev || {}), ...updatedProfile }));
      }
    };
    window.addEventListener("earnmega:pillar-access-revoked", onRevoked);
    window.addEventListener("earnmega:pillar-access-granted", onGranted);
    window.addEventListener("earnmega:admin-enforcement-sync", onEnforcementSync);
    return () => {
      window.removeEventListener("earnmega:pillar-access-revoked", onRevoked);
      window.removeEventListener("earnmega:pillar-access-granted", onGranted);
      window.removeEventListener("earnmega:admin-enforcement-sync", onEnforcementSync);
    };
  }, []);

  useEffect(() => {
    setHasMounted(true);
  }, []);

  const activeUser = session?.user || ctxUser;
  const activeProfile = profileState || ctxProfile;
  const p1Unlocked = Boolean(activeUser && (hasPillar1Access(activeProfile) || ctxP1Unlocked));
  const p2Unlocked = Boolean(activeUser && (ctxP2Unlocked || activeProfile?.has_paid_pillar2));
  const p3Unlocked = Boolean(activeUser && (ctxP3Unlocked || activeProfile?.has_paid_pillar3));

  useEffect(() => {
    const handleOpenPillar1 = () => {
      if (Date.now() - lastGateDismissAtRef.current < 650) return;
      isDismissingP1Ref.current = false;
      setTargetPillar("1");
      if (p1Unlocked) {
        setShowGateway(false);
      } else {
        setGlobalChatGateMode("gate");
        setShowGlobalChatGate(true);
      }
    };
    const handleReturnHome = () => setShowGateway(true);

    const applyDeepLinkUrl = (rawUrl: string) => {
      try {
        const parsed = new URL(rawUrl, window.location.origin);
        const tabParam = parsed.searchParams.get("tab");
        const incomingCallId = parsed.searchParams.get("incomingCallId");
        const chatWith = parsed.searchParams.get("chatWith");
        const streamId = parsed.searchParams.get("streamId");
        const authorId = parsed.searchParams.get("authorId");

        const validTabs = ["explore", "find", "chats", "status", "profile", "live"] as const;
        if (tabParam && (validTabs as readonly string[]).includes(tabParam)) {
          setAppTab(tabParam as any);
          if (p1Unlocked) setShowGateway(false);
        } else if (incomingCallId || chatWith || streamId || authorId) {
          if (streamId) setAppTab("live");
          else if (authorId) setAppTab("status");
          else setAppTab("chats");
          if (p1Unlocked) setShowGateway(false);
        }

        if (chatWith) {
          setTimeout(() => {
            window.dispatchEvent(new CustomEvent("open_profile", { detail: { id: chatWith } }));
          }, 300);
        }
        if (streamId) {
          setTimeout(() => {
            window.dispatchEvent(new CustomEvent("horpal:open-live-stream", { detail: { streamId } }));
          }, 300);
        }
      } catch {}
    };

    if (typeof window !== "undefined" && p1Unlocked) {
      const qs = window.location.search;
      if (
        qs.includes("incomingCallId=") ||
        qs.includes("tab=") ||
        qs.includes("streamId=") ||
        qs.includes("chatWith=")
      ) {
        applyDeepLinkUrl(window.location.href);
      }
    }

    const handleSwNavigate = (e: Event) => {
      const detail = (e as CustomEvent)?.detail || {};
      if (detail.url) {
        applyDeepLinkUrl(String(detail.url));
      }
    };

    window.addEventListener("earnmega:open-pillar-1", handleOpenPillar1);
    window.addEventListener("earnmega:return-home", handleReturnHome);
    window.addEventListener("horpal:sw-navigate", handleSwNavigate as EventListener);

    return () => {
      window.removeEventListener("earnmega:open-pillar-1", handleOpenPillar1);
      window.removeEventListener("earnmega:return-home", handleReturnHome);
      window.removeEventListener("horpal:sw-navigate", handleSwNavigate as EventListener);
    };
  }, [p1Unlocked]);

  useEffect(() => {
    let isMounted = true;
    purgeLegacyAccessFlags();

    const verifyTarget = consumeVerifyReturn();
    if (verifyTarget === 2) {
      router.replace("/affiliate?verify_pillar=2");
      return;
    }
    if (verifyTarget === 3) {
      router.replace("/horpal-ai?verify_pillar=3");
      return;
    }
    if (verifyTarget === 1) {
      pendingVerifyRef.current = 1;
      setShowGateway(true);
      setGlobalChatGateMode("gate");
      setShowGlobalChatGate(true);
    }

    const handleVerifyReturn = async () => {
      if (pendingVerifyRef.current !== 1) return;
      const {
        data: { session: activeSession },
      } = await supabase.auth.getSession();
      if (!activeSession?.user?.id) {
        if (isMounted) setIsGateLoading(false);
        return;
      }
      pendingVerifyRef.current = null;
      const [liveEnt, { data: profData }] = await Promise.all([
        auditAccount(activeSession.user.id, activeSession.user.email).catch(() => null),
        supabase
          .from("profiles")
          .select("*")
          .eq("id", activeSession.user.id)
          .maybeSingle(),
      ]);
      const merged = profData || liveEnt ? { ...(profData || {}), ...(liveEnt || {}) } : null;
      if (!isMounted || isDismissingP1Ref.current) return;
      if (hasPillar1Access(merged)) {
        startTransition(() => {
          setSession(activeSession);
          setProfileState(merged);
          setP1DeniedAudit(null);
          setShowGlobalChatGate(false);
          setShowGateway(false);
          setIsGateLoading(false);
        });
        void refreshEntitlements({ pillar: 1 });
        return;
      }
      const deniedEmail = activeSession.user.email || "this account";
      startTransition(() => {
        setSession(activeSession);
        setProfileState(merged);
        setP1DeniedAudit({ email: deniedEmail, entitlements: liveEnt || merged });
        setShowGateway(true);
        setGlobalChatGateMode("gate");
        if (!isDismissingP1Ref.current) {
          setShowGlobalChatGate(true);
        }
        setIsGateLoading(false);
      });
    };

    if (pendingVerifyRef.current === 1) {
      void handleVerifyReturn();
    } else if (isMounted) {
      setIsGateLoading(false);
    }

    return () => {
      isMounted = false;
    };
  }, [router, refreshEntitlements]);

  // Fire-and-forget profile sync when user session hydrates (never blocks pillar entry)
  useEffect(() => {
    if (!ctxUser?.id) return;
    void syncAuthenticatedUserProfile(ctxUser).catch(() => {});
  }, [ctxUser?.id]);

  // Mirror signed-out state from AuthContext immediately
  useEffect(() => {
    if (!isLoading && !ctxSession) {
      setSession(null);
      setProfileState(null);
      setIsGateLoading(false);
    }
  }, [isLoading, ctxSession]);

  if (showGateway) {
    return (
      <>
        <HorPalLandingGateway
          activeEmail={activeUser?.email || activeProfile?.email || null}
          pillar1Unlocked={p1Unlocked}
          pillar2Unlocked={p2Unlocked}
          pillar3Unlocked={p3Unlocked}
          onOpenSignIn={() => {
            if (Date.now() - lastGateDismissAtRef.current < 650) return;
            isDismissingP1Ref.current = false;
            setTargetPillar("1");
            setGlobalChatGateMode("login");
            setShowGlobalChatGate(true);
          }}
          onEnterPillar1={() => {
            if (Date.now() - lastGateDismissAtRef.current < 650) return;
            isDismissingP1Ref.current = false;
            setTargetPillar("1");
            if (p1Unlocked || checkPillarSuspension(activeProfile, "pillar1").blocked) {
              setShowGateway(false);
            } else {
              setGlobalChatGateMode("gate");
              setShowGlobalChatGate(true);
            }
          }}
          onEnterPillar2={() => {
            router.push("/affiliate");
          }}
          onEnterPillar3={() => {
            if (Date.now() - lastGateDismissAtRef.current < 650) return;
            isDismissingP3Ref.current = false;
            if (p3Unlocked || checkPillarSuspension(activeProfile, "pillar3").blocked) {
              router.push("/horpal-ai");
            } else {
              setShowPillar3Gate(true);
            }
          }}
          onSwitchAccount={async () => {
            await signOutToSwitchAccount();
            setSession(null);
            setProfileState(null);
            setP1DeniedAudit(null);
            setShowGateway(true);
          }}
        />

        <GlobalChatAccessGate
          isOpen={showGlobalChatGate}
          initialViewMode={globalChatGateMode}
          onClose={handleCloseGlobalChatGate}
          currentUser={activeUser}
          currentProfile={activeProfile}
          initialDeniedAudit={p1DeniedAudit}
          onLoginClick={() => {
            if (p1Unlocked || checkPillarSuspension(activeProfile, "pillar1").blocked) {
              setShowGlobalChatGate(false);
              setShowGateway(false);
            }
          }}
          onPaidLoginSuccess={async (authUser, prof) => {
            setSession({ user: authUser });
            const verified = await verifyPillarStatusFromServer(
              authUser.id,
              1,
              authUser?.email || ""
            );
            if (verified.suspended) {
              setProfileState((prev: any) => ({
                ...(prev || {}),
                ...(verified.entitlementRow || prof || {}),
                is_suspended: verified.isFullAccount ? true : prev?.is_suspended,
                suspended_pillars: verified.suspendedPillars,
                suspension_reason: verified.suspensionReason,
                suspended_at: verified.suspendedAt,
              }));
              setP1DeniedAudit(null);
              setShowGlobalChatGate(false);
              setShowGateway(false);
              return;
            }
            if (!verified.allowed) {
              setP1DeniedAudit({
                email: verified.email || authUser?.email || "this account",
                entitlements: verified.entitlementRow,
              });
              return;
            }
            const { data: fullProf } = await supabase
              .from("profiles")
              .select("*")
              .eq("id", authUser.id)
              .maybeSingle();
            setProfileState({ ...(fullProf || {}), ...(verified.entitlementRow || prof || {}) });
            void refreshEntitlements({ pillar: 1 });
            setP1DeniedAudit(null);
            setShowGlobalChatGate(false);
            setShowGateway(false);
          }}
          onUnpaidDenied={(deniedEmail, ents) => {
            setP1DeniedAudit({ email: deniedEmail, entitlements: ents ?? null });
            setShowGateway(true);
            setGlobalChatGateMode("gate");
            setShowGlobalChatGate(true);
          }}
          onSuccess={async (ref) => {
            setPendingPassRef(ref);
            if (activeUser?.id) {
              const freshEnt = await fetchLiveEntitlements(activeUser.id).catch(() => null);
              const { data: fullProf } = await supabase
                .from("profiles")
                .select("*")
                .eq("id", activeUser.id)
                .maybeSingle();
              const merged = { ...(fullProf || {}), ...(freshEnt || {}) };
              setProfileState(merged);
              void refreshEntitlements({ pillar: 1 });
              if (hasPillar1Access(merged)) {
                setP1DeniedAudit(null);
                setShowGlobalChatGate(false);
                setShowGateway(false);
              }
            } else {
              setShowGlobalChatGate(false);
              setShowGateway(false);
            }
          }}
        />

        <Pillar3AccessGate
          isOpen={showPillar3Gate}
          onClose={handleClosePillar3Gate}
          currentUser={activeUser}
          currentProfile={activeProfile}
          onAccessGranted={(authedUser, updatedProfile) => {
            setSession({ user: authedUser });
            setProfileState(updatedProfile);
            void refreshEntitlements({ pillar: 3 });
            setShowPillar3Gate(false);
            router.push("/horpal-ai");
          }}
        />
      </>
    );
  }

  if ((isGateLoading && !entitlementsReady) || isLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[100dvh] bg-[#050507]">
        <div className="w-10 h-10 border-2 border-white/15 border-t-[#F5C451] rounded-full animate-spin" />
        <p className="mt-4 text-zinc-400 text-xs uppercase tracking-widest">
          Opening Global Chat...
        </p>
      </div>
    );
  }

  if (!activeUser) {
    return (
      <HorPalAuthGate
        defaultTargetPillar={targetPillar}
        onAuthenticated={async (authedUser) => {
          setSession({ user: authedUser });
          if (pendingPassRef) {
            await authFetch('/api/paystack/verify-global-pass', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ reference: pendingPassRef, email: authedUser?.email }),
            }).catch(() => {});
          }
          const verified = await verifyPillarStatusFromServer(
            authedUser.id,
            1,
            authedUser.email || ""
          );
          const { data } = await supabase
            .from("profiles")
            .select("*")
            .eq("id", authedUser.id)
            .single();
          const merged = { ...(data || {}), ...(verified.entitlementRow || {}) };
          setProfileState(merged);
          void refreshEntitlements({ pillar: 1 });
          if (verified.suspended) {
            setP1DeniedAudit(null);
            setShowGlobalChatGate(false);
            setShowGateway(false);
            return;
          }
          if (!verified.allowed) {
            if (typeof window !== "undefined" && typeof navigator !== "undefined") {
              try {
                navigator.vibrate?.([200, 100, 200]);
              } catch {}
            }
            setP1DeniedAudit({
              email: verified.email || authedUser.email || "this account",
              entitlements: verified.entitlementRow,
            });
            setShowGateway(true);
            setGlobalChatGateMode("gate");
            setShowGlobalChatGate(true);
            return;
          }
          setShowGateway(false);
        }}
        onBackToHub={() => {
          setShowGateway(true);
        }}
      />
    );
  }

  const onboardingHydrated =
    typeof activeProfile?.onboarding_completed === "boolean" ||
    (entitlementsReady && activeProfile !== null && "onboarding_completed" in activeProfile);
  const isProfileComplete = activeProfile?.onboarding_completed === true;

  return (
    <PillarAccessGuard
      pillar={1}
      initialGranted={p1Unlocked}
      renderPaywall={({ user: guardUser, entitlements, recheck }) => (
        <div className="min-h-screen bg-[#050507] flex items-center justify-center p-4">
          <GlobalChatAccessGate
            isOpen={true}
            onClose={handleCloseGlobalChatGate}
            currentUser={guardUser}
            currentProfile={entitlements}
            initialDeniedAudit={
              guardUser ? { email: guardUser.email || "this account", entitlements } : p1DeniedAudit
            }
            onLoginClick={() => void recheck()}
            onPaidLoginSuccess={async (authUser, prof) => {
              setSession({ user: authUser });
              setProfileState((prev: any) => ({ ...(prev || {}), ...(prof || {}) }));
              setP1DeniedAudit(null);
              await recheck();
            }}
            onUnpaidDenied={(deniedEmail, ents) => {
              setP1DeniedAudit({ email: deniedEmail, entitlements: ents ?? null });
            }}
            onSuccess={async () => {
              setP1DeniedAudit(null);
              await recheck();
            }}
          />
        </div>
      )}
    >
      {!onboardingHydrated ? (
        <div className="flex flex-col items-center justify-center min-h-[100dvh] bg-[#050507]">
          <div className="w-10 h-10 border-2 border-white/15 border-t-[#F5C451] rounded-full animate-spin" />
          <p className="mt-4 text-zinc-400 text-xs uppercase tracking-widest">
            Opening Global Chat...
          </p>
        </div>
      ) : !isProfileComplete ? (
        <div className="flex flex-col items-center justify-center min-h-[100dvh] text-zinc-100 p-6 text-center font-sans relative bg-[#050507]">
          <ActivatedCredentialsBanner
            currentEmail={activeUser?.email || activeProfile?.email}
            currentPassword={activeProfile?.account_password}
            pillar={1}
          />
          <div className="fixed inset-0 z-0 pointer-events-none cinematic-bg opacity-100"></div>
          <Suspense
            fallback={
              <div className="w-10 h-10 border-2 border-white/15 border-t-[#F5C451] rounded-full animate-spin" />
            }
          >
            <OnboardingFlow
              key={activeUser?.id || "onboarding"}
              onComplete={handleOnboardingComplete}
            />
          </Suspense>
        </div>
      ) : (
        <ErrorBoundary>
          <ActivatedCredentialsBanner
            currentEmail={activeUser?.email || activeProfile?.email}
            currentPassword={activeProfile?.account_password}
            pillar={1}
          />
          <ChatInterface activeTab={appTab} setAppTab={setAppTab} />
          <RadarActivationModal />
        </ErrorBoundary>
      )}
    </PillarAccessGuard>
  );
}

export default function HomePageClient() {
  return (
    <Suspense
      fallback={
        <div className="flex flex-col items-center justify-center min-h-[100dvh] bg-[#050507]">
          <div className="w-10 h-10 border-2 border-white/15 border-t-[#F5C451] rounded-full animate-spin" />
          <p className="mt-4 text-zinc-400 text-xs uppercase tracking-widest">
            Loading HorPal...
          </p>
        </div>
      }
    >
      <HomeContent />
    </Suspense>
  );
}
