"use client";

import { useEffect, useState, useRef, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabase } from "../../utils/supabase";
import { useAuth } from "../../context/AuthContext";
import HorPalAffiliatePillar from "../../components/affiliate/HorPalAffiliatePillar";
import HorPalAuthGate, { syncAuthenticatedUserProfile } from "../../components/auth/HorPalAuthGate";
import Pillar2AccessGate, { PaidPillar2PassData } from "../../components/affiliate/Pillar2AccessGate";
import PillarAccessGuard from "../../components/auth/PillarAccessGuard";
import { authFetch } from "../../utils/authFetch";
import type { CanonicalPillar2ProductRow } from "../../lib/server/pillar2Catalog";
import {
  auditAccount,
  consumeVerifyReturn,
  EntitlementRow,
  hasPillar2Access,
  purgeLegacyAccessFlags,
  VERIFY_TARGET_KEY,
} from "../../utils/pillarAccess";

interface AffiliatePageClientProps {
  initialProducts?: CanonicalPillar2ProductRow[] | null;
  initialProductUnavailable?: boolean;
  requestedProductParam?: string | null;
}

function WhiteLabelUnavailableScreen({ requestedProd }: { requestedProd?: string | null }) {
  const router = useRouter();
  return (
    <div className="min-h-[100dvh] bg-[#050508] text-white flex items-center justify-center p-6">
      <div className="w-full max-w-md rounded-3xl bg-[#0d1322] border border-emerald-500/30 p-8 text-center shadow-2xl space-y-5">
        <div className="w-16 h-16 mx-auto rounded-2xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-3xl">
          🛍️
        </div>
        <h1 className="text-xl sm:text-2xl font-black text-white">
          Offer Currently Unavailable
        </h1>
        <p className="text-sm text-gray-300 leading-relaxed">
          {requestedProd
            ? "This HorPal digital offer link is invalid, paused, or has been updated by the creator."
            : "We could not load the requested HorPal offer right now. Please try again shortly."}
        </p>
        <div className="flex flex-col gap-2.5 pt-2">
          <button
            type="button"
            onClick={() => {
              try {
                sessionStorage.removeItem("horpal_active_prod");
                localStorage.removeItem("horpal_affiliate_prod");
              } catch (_) {}
              router.push("/affiliate");
            }}
            className="w-full py-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-black text-sm transition cursor-pointer"
          >
            Browse Active HorPal Offers →
          </button>
          <button
            type="button"
            onClick={() => router.push("/")}
            className="w-full py-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 font-bold text-xs transition cursor-pointer"
          >
            Return to HorPal Home
          </button>
        </div>
      </div>
    </div>
  );
}

function AffiliatePageContent({
  initialProducts = null,
  initialProductUnavailable = false,
  requestedProductParam = null,
}: AffiliatePageClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const {
    session: ctxSession,
    profile: ctxProfile,
    entitlementsReady: ctxReady,
    pillar2Unlocked: ctxP2Unlocked,
  } = useAuth();
  const [profile, setProfile] = useState<any>(ctxProfile || null);
  const [loading, setLoading] = useState(!ctxReady);
  const [session, setSession] = useState<any>(ctxSession || null);
  const [pendingPaidPass, setPendingPaidPass] = useState<PaidPillar2PassData | null>(null);
  const [deniedAudit, setDeniedAudit] = useState<{
    email: string;
    entitlements: EntitlementRow | null;
  } | null>(null);
  const returningFromOAuthRef = useRef(false);
  const isDismissingGateRef = useRef(false);

  const handleBackToHome = () => {
    if (isDismissingGateRef.current) return;
    isDismissingGateRef.current = true;
    purgeLegacyAccessFlags();
    try {
      sessionStorage.removeItem(VERIFY_TARGET_KEY);
    } catch {}
    router.replace("/");
  };

  useEffect(() => {
    if (ctxSession && !session) setSession(ctxSession);
    if (ctxProfile && !profile) setProfile(ctxProfile);
    if (ctxReady && loading && (!ctxSession?.user || ctxP2Unlocked)) {
      setLoading(false);
    }
  }, [ctxSession, ctxProfile, ctxReady, ctxP2Unlocked, session, profile, loading]);

  useEffect(() => {
    const onRevoked = (e: any) => {
      if (e?.detail?.pillar && e.detail.pillar !== 2) return;
      const reason = e?.detail?.reason;
      setProfile((prev: any) =>
        prev
          ? {
              ...prev,
              has_paid_pillar2: reason === "expired_renewal" ? true : false,
              is_pillar2_paid: false,
              pillar2_access: false,
            }
          : prev
      );
    };
    const onGranted = async (e: any) => {
      if (e?.detail?.pillar && e.detail.pillar !== 2) return;
      const updatedProfile = e?.detail?.profile;
      setDeniedAudit(null);
      if (updatedProfile) {
        setProfile((prev: any) => ({ ...(prev || {}), ...updatedProfile }));
      }
      try {
        const {
          data: { session: activeSession },
        } = await supabase.auth.getSession();
        if (activeSession?.user) {
          setSession(activeSession);
        } else if (updatedProfile?.id) {
          setSession((prev: any) =>
            prev || {
              user: {
                id: updatedProfile.id,
                email: updatedProfile.email || updatedProfile.pillar2_email || "",
              },
            }
          );
        }
      } catch (_) {}
    };
    const onEnforcementSync = (e: any) => {
      const updatedProfile = e?.detail?.profile;
      if (updatedProfile) {
        setProfile((prev: any) => {
          if (!prev) return updatedProfile;
          const next = { ...prev };
          let changed = false;
          for (const key of Object.keys(updatedProfile)) {
            if (key === "updated_at") continue;
            const val = updatedProfile[key];
            if (
              (val === null || val === undefined || val === "") &&
              prev[key] !== null &&
              prev[key] !== undefined &&
              prev[key] !== ""
            ) {
              continue;
            }
            if (prev[key] !== val) {
              next[key] = val;
              changed = true;
            }
          }
          return changed ? next : prev;
        });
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

  const directBuyerProdParam =
    searchParams.get("prod") || searchParams.get("product") || requestedProductParam;

  useEffect(() => {
    purgeLegacyAccessFlags();
    const verifyReturn = consumeVerifyReturn();
    if (verifyReturn === 2) {
      returningFromOAuthRef.current = true;
    }

    // Only accept referral attribution and product identifier; ignore any tampered
    // ?price=, ?amount=, ?commission=, or ?discount= query parameters.
    const ref = searchParams.get("ref") || searchParams.get("aff");
    const prod = searchParams.get("prod") || searchParams.get("product");
    if (ref) {
      try {
        sessionStorage.setItem("horpal_active_ref", ref);
        localStorage.setItem(
          "horpal_last_ref_attribution",
          JSON.stringify({
            code: ref,
            expiresAt: Date.now() + 30 * 24 * 60 * 60 * 1000,
          })
        );
        localStorage.setItem("horpal_affiliate_ref", ref);
        localStorage.setItem("horpal_ref", ref);
      } catch (_) {}
    }
    if (prod) {
      try {
        sessionStorage.setItem("horpal_active_prod", prod);
        localStorage.setItem("horpal_affiliate_prod", prod);
      } catch (_) {}
    }

    const hydrateAndAudit = async (userObj: any) => {
      const [synced, liveEnt] = await Promise.all([
        syncAuthenticatedUserProfile(userObj),
        auditAccount(userObj.id, userObj.email || "").catch(() => null),
      ]);
      setProfile((prev: any) => {
        const base = prev && prev.id === userObj.id ? prev : {};
        const mergedProfile = liveEnt
          ? { ...base, ...(synced || {}), ...liveEnt }
          : synced
          ? { ...base, ...synced }
          : prev && prev.id === userObj.id
          ? prev
          : {
              id: userObj.id,
              email: userObj.email || "",
              has_paid_pillar2: false,
            };
        return mergedProfile;
      });
      if (hasPillar2Access(liveEnt)) {
        setDeniedAudit(null);
      } else if (liveEnt && returningFromOAuthRef.current) {
        setDeniedAudit({
          email: userObj.email || synced?.email || "",
          entitlements: liveEnt,
        });
      }
    };

    const checkAuth = async () => {
      try {
        const {
          data: { session: activeSession },
        } = await supabase.auth.getSession();

        if (activeSession?.user) {
          setSession(activeSession);
          if (ctxP2Unlocked && !returningFromOAuthRef.current) {
            setLoading(false);
            void hydrateAndAudit(activeSession.user);
            return;
          }
          await hydrateAndAudit(activeSession.user);
        } else {
          setSession(null);
          setProfile(null);
        }
      } catch (err) {
        console.error("Affiliate auth check error:", err);
      } finally {
        setLoading(false);
      }
    };

    checkAuth();

    const { data: authListener } = supabase.auth.onAuthStateChange(
      async (_event, nextSession) => {
        if (nextSession?.user) {
          await hydrateAndAudit(nextSession.user);
          setSession(nextSession);
        } else {
          setSession(null);
          setProfile(null);
          setDeniedAudit(null);
        }
        setLoading(false);
      }
    );

    return () => {
      authListener.subscription.unsubscribe();
    };
  }, [router, searchParams]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[100dvh] bg-[#050508]">
        <div className="w-16 h-16 border-4 border-emerald-500/20 border-t-emerald-500 rounded-full animate-spin shadow-[0_0_30px_rgba(16,185,129,0.5)]"></div>
        <p className="mt-6 text-emerald-400 font-mono text-xs uppercase tracking-widest animate-pulse">
          Loading HorPal Affiliate Hub...
        </p>
      </div>
    );
  }

  // Invalid or inactive product link: show clean white-labeled HorPal fallback
  if (directBuyerProdParam && initialProductUnavailable && !hasPillar2Access(profile)) {
    return <WhiteLabelUnavailableScreen requestedProd={directBuyerProdParam} />;
  }

  // Allow direct course buyers arriving via ?prod=prod_X link to view & purchase the course
  if (!session?.user && directBuyerProdParam) {
    return (
      <div className="min-h-screen bg-[#050508] relative">
        <HorPalAffiliatePillar
          currentProfile={profile}
          initialProducts={initialProducts || undefined}
          onRefreshProfile={async () => {
            const {
              data: { session: activeSession },
            } = await supabase.auth.getSession();
            if (activeSession?.user) {
              const [synced, liveEnt] = await Promise.all([
                syncAuthenticatedUserProfile(activeSession.user),
                auditAccount(
                  activeSession.user.id,
                  activeSession.user.email || ""
                ).catch(() => null),
              ]);
              if (liveEnt) {
                setProfile((prev: any) => ({
                  ...(prev || {}),
                  ...(synced || {}),
                  ...liveEnt,
                }));
              } else if (synced) {
                setProfile((prev: any) => ({ ...(prev || {}), ...synced }));
              }
              setSession(activeSession);
            }
          }}
        />
      </div>
    );
  }

  if (!session?.user) {
    if (!pendingPaidPass) {
      return (
        <Pillar2AccessGate
          onPassVerified={(passData) => {
            setPendingPaidPass(passData);
          }}
          onAlreadyPaidLoginVerified={(authedUser, verifiedProfile) => {
            setDeniedAudit(null);
            setSession({ user: authedUser });
            setProfile(verifiedProfile);
          }}
          onBackToHome={handleBackToHome}
        />
      );
    }

    return (
      <HorPalAuthGate
        defaultTargetPillar="2"
        initialEmail={pendingPaidPass.email}
        initialMode="signup"
        onAuthenticated={async (authedUser, syncedProf) => {
          setSession({ user: authedUser });
          try {
            const verifyRes = await authFetch("/api/paystack/verify-pillar2-pass", {
              method: "POST",
              body: JSON.stringify({
                reference: pendingPaidPass.reference,
                email: pendingPaidPass.email || authedUser.email || "",
                passType: "registration_1yr",
              }),
            });
            await verifyRes.json().catch(() => ({}));
          } catch (_) {}

          const liveEnt = await auditAccount(
            authedUser.id,
            authedUser.email || pendingPaidPass.email || ""
          ).catch(() => null);
          if (liveEnt) {
            setProfile({ ...(syncedProf || {}), ...liveEnt });
          } else if (syncedProf) {
            setProfile(syncedProf);
          }
          setPendingPaidPass(null);
        }}
        onBackToHub={() => {
          setPendingPaidPass(null);
        }}
      />
    );
  }

  if (directBuyerProdParam && !hasPillar2Access(profile)) {
    return (
      <div className="min-h-screen bg-[#050508] relative">
        <HorPalAffiliatePillar
          currentProfile={profile}
          initialProducts={initialProducts || undefined}
          onRefreshProfile={async () => {
            const {
              data: { session: activeSession },
            } = await supabase.auth.getSession();
            if (activeSession?.user) {
              const liveEnt = await auditAccount(
                activeSession.user.id,
                activeSession.user.email || ""
              ).catch(() => null);
              if (liveEnt) {
                setProfile((prev: any) => ({ ...(prev || {}), ...liveEnt }));
              }
            }
          }}
        />
      </div>
    );
  }

  if (!hasPillar2Access(profile)) {
    const userEmail = session.user.email || profile?.email || "";
    return (
      <Pillar2AccessGate
        initialEmail={userEmail}
        currentUserId={session.user.id}
        currentEntitlements={profile}
        initialDeniedAudit={deniedAudit}
        onPassVerified={async () => {
          const liveEnt = await auditAccount(session.user.id, userEmail).catch(() => null);
          if (liveEnt) {
            setDeniedAudit(null);
            setProfile((prev: any) => ({ ...(prev || {}), ...liveEnt }));
          }
        }}
        onAlreadyPaidLoginVerified={(authedUser, verifiedProfile) => {
          setDeniedAudit(null);
          setSession({ user: authedUser });
          setProfile(verifiedProfile);
        }}
        onBackToHome={handleBackToHome}
      />
    );
  }

  return (
    <PillarAccessGuard
      pillar={2}
      initialGranted={hasPillar2Access(profile)}
      renderPaywall={({ user, entitlements, recheck }) => {
        const guardEmail = user.email || "";
        return (
          <Pillar2AccessGate
            initialEmail={guardEmail}
            currentUserId={user.id}
            currentEntitlements={entitlements}
            initialDeniedAudit={{
              email: guardEmail,
              entitlements,
            }}
            onPassVerified={async () => {
              await recheck();
              const liveEnt = await auditAccount(user.id, guardEmail).catch(() => null);
              if (liveEnt) {
                setProfile((prev: any) => ({ ...(prev || {}), ...liveEnt }));
              }
            }}
            onAlreadyPaidLoginVerified={async (authedUser, verifiedProfile) => {
              setSession({ user: authedUser });
              setProfile(verifiedProfile);
              await recheck();
            }}
            onBackToHome={handleBackToHome}
          />
        );
      }}
    >
      <div className="min-h-screen bg-[#050508] relative">
        <HorPalAffiliatePillar
          currentProfile={profile}
          initialProducts={initialProducts || undefined}
          onRefreshProfile={async () => {
            const {
              data: { session: activeSession },
            } = await supabase.auth.getSession();
            if (activeSession?.user) {
              const [synced, liveEnt] = await Promise.all([
                syncAuthenticatedUserProfile(activeSession.user),
                auditAccount(activeSession.user.id, activeSession.user.email || "").catch(() => null),
              ]);
              if (liveEnt) {
                setProfile((prev: any) => ({ ...(prev || {}), ...(synced || {}), ...liveEnt }));
              } else if (synced) {
                setProfile((prev: any) => ({ ...(prev || {}), ...synced }));
              }
            }
          }}
        />
      </div>
    </PillarAccessGuard>
  );
}

export default function AffiliatePageClient(props: AffiliatePageClientProps) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#050508] flex items-center justify-center text-emerald-400 font-mono text-sm">
          Loading HorPal...
        </div>
      }
    >
      <AffiliatePageContent {...props} />
    </Suspense>
  );
}
