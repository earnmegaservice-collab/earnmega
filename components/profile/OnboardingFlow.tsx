'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Loader2, ArrowLeft } from 'lucide-react';
import { toast } from 'react-hot-toast';
import OnboardingWizard from './OnboardingWizard';
import AboutYouStep from './AboutYouStep';
import { SpatialPhotoStudio } from './SpatialPhotoStudio';
import ExtendedQuestionnaire from './ExtendedQuestionnaire';
import TheInterview from './TheInterview';
import FacialVerification from './FacialVerification';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../utils/supabase';
import { authFetch } from '../../utils/authFetch';
import { extractProfilePhotos } from '../../utils/profilePhotos';
import {
  clearOnboardingDraft,
  isMeaningfulText,
  purgeOtherUserOnboardingDrafts,
} from '../../utils/onboardingDrafts';

type Step =
  | 'complete-profile'
  | 'about-you'
  | 'the-interview'
  | 'spatial-studio'
  | 'extended-questionnaire'
  | 'facial-verification';

const STEP_ORDER: Step[] = [
  'complete-profile',
  'about-you',
  'the-interview',
  'spatial-studio',
  'extended-questionnaire',
  'facial-verification',
];

function computeInitialStep(p: any): Step {
  if (!p) return 'complete-profile';
  if (
    !isMeaningfulText(p.full_name) ||
    !isMeaningfulText(p.username) ||
    !isMeaningfulText(p.bio)
  ) {
    return 'complete-profile';
  }
  const g = String(p.gender || '').toLowerCase();
  if (!['female', 'male', 'other'].includes(g) || !p.date_of_birth) {
    return 'about-you';
  }
  const hasPrompt =
    isMeaningfulText(p.prompt_1_a) &&
    isMeaningfulText(p.prompt_2_a) &&
    isMeaningfulText(p.prompt_3_a);
  const hasInterests = Array.isArray(p.interests) && p.interests.length > 0;
  if (!hasPrompt || !hasInterests) {
    return 'the-interview';
  }
  if (extractProfilePhotos(p).length === 0) {
    return 'spatial-studio';
  }
  if (!isMeaningfulText(p.intent) || !isMeaningfulText(p.vibe)) {
    return 'extended-questionnaire';
  }
  return 'facial-verification';
}

function stepForMissingKey(missing: string[]): Step {
  if (
    missing.includes('full_name') ||
    missing.includes('username') ||
    missing.includes('bio')
  ) {
    return 'complete-profile';
  }
  if (missing.includes('gender') || missing.includes('date_of_birth')) return 'about-you';
  if (missing.includes('photos')) return 'spatial-studio';
  if (missing.includes('face_verification')) return 'facial-verification';
  return 'about-you';
}

export default function OnboardingFlow({ onComplete }: { onComplete?: () => void }) {
  const { user, profile: ctxProfile } = useAuth();
  const hasCtxDetails = Boolean(
    ctxProfile &&
      (ctxProfile.full_name || ctxProfile.username || ctxProfile.bio || ctxProfile.date_of_birth)
  );
  const [step, setStep] = useState<Step>(() =>
    hasCtxDetails ? computeInitialStep(ctxProfile) : 'complete-profile'
  );
  const [profile, setProfile] = useState<any>(() => (hasCtxDetails ? ctxProfile : null));
  const [isLoaded, setIsLoaded] = useState<boolean>(hasCtxDetails);
  const [isFinalizing, setIsFinalizing] = useState(false);

  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const hasInitializedStepRef = useRef<string | null>(
    hasCtxDetails && user?.id ? user.id : null
  );

  const finalizeOnboarding = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    if (!user) return { ok: false, error: 'Please sign in first and try again.' };
    setIsFinalizing(true);
    try {
      const res = await authFetch('/api/pillar1/onboarding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'complete' }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        if (res.status === 409 && Array.isArray(data?.missing) && data.missing.length > 0) {
          const jump = stepForMissingKey(data.missing);
          setStep(jump);
          const msg = 'Please finish the highlighted setup step first.';
          toast.error(msg);
          return { ok: false, error: msg };
        }
        const msg = data?.error || 'Could not finalize setup. Please try again.';
        toast.error(msg);
        return { ok: false, error: msg };
      }

      clearOnboardingDraft(user.id);
      if (onCompleteRef.current) onCompleteRef.current();
      return { ok: true };
    } catch (err: any) {
      console.error('[OnboardingFlow] finalize error:', err);
      const msg = err?.message || 'Failed to finalize setup. Please try again.';
      toast.error(msg);
      return { ok: false, error: msg };
    } finally {
      setIsFinalizing(false);
    }
  }, [user]);

  // Compute the initial step ONCE per authenticated user on mount; never yank the user forward after.
  useEffect(() => {
    let active = true;
    const uid = user?.id;
    if (!uid) {
      setIsLoaded(true);
      return;
    }

    purgeOtherUserOnboardingDrafts(uid);

    if (hasInitializedStepRef.current === uid) {
      // Already hydrated immediately from AuthContext — refresh in background
      void supabase
        .from('profiles')
        .select('*')
        .eq('id', uid)
        .maybeSingle()
        .then(({ data }) => {
          if (active && data) setProfile(data);
        });
      return;
    }

    (async () => {
      try {
        const { data } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', uid)
          .maybeSingle();

        if (!active) return;
        setProfile(data || null);

        if (hasInitializedStepRef.current !== uid) {
          hasInitializedStepRef.current = uid;
          setStep(computeInitialStep(data));
        }
      } catch (err) {
        console.error('[OnboardingFlow] hydrate error:', err);
        if (active && hasInitializedStepRef.current !== uid) {
          hasInitializedStepRef.current = uid;
          setStep('complete-profile');
        }
      } finally {
        if (active) setIsLoaded(true);
      }
    })();

    return () => {
      active = false;
    };
  }, [user?.id]);

  const refreshProfileAndAdvance = async (nextStep: Step, optimisticPatch?: Record<string, any>) => {
    if (optimisticPatch) {
      setProfile((prev: any) => ({ ...(prev || {}), ...optimisticPatch }));
    }
    if (user?.id) {
      try {
        const { data } = await supabase.from('profiles').select('*').eq('id', user.id).maybeSingle();
        if (data) setProfile(data);
      } catch (err) {
        console.warn('[OnboardingFlow] refresh warning:', err);
      }
    }
    setStep(nextStep);
  };

  const stepIndex = STEP_ORDER.indexOf(step);
  const canGoBack = stepIndex > 0 && !isFinalizing;

  if (!isLoaded) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3">
        <Loader2 className="w-8 h-8 text-emerald-400 animate-spin" />
        <p className="text-xs font-mono uppercase tracking-widest text-neutral-400">
          Loading your setup...
        </p>
      </div>
    );
  }

  return (
    <div className="w-full max-w-xl mx-auto relative z-10">
      {/* Compact Step Progress Header */}
      <div className="mb-4 px-2 flex items-center justify-between gap-3">
        {canGoBack ? (
          <button
            type="button"
            onClick={() => setStep(STEP_ORDER[stepIndex - 1])}
            className="px-3 py-1.5 rounded-full bg-white/5 border border-white/10 text-xs font-bold text-white/80 hover:bg-white/10 flex items-center gap-1"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back
          </button>
        ) : (
          <span className="w-16" />
        )}
        <div className="flex-1 flex gap-1.5 max-w-[220px]">
          {STEP_ORDER.map((s, idx) => (
            <div
              key={s}
              className={`h-1.5 flex-1 rounded-full transition-colors ${
                idx <= stepIndex
                  ? 'bg-gradient-to-r from-emerald-400 to-cyan-400'
                  : 'bg-white/10'
              }`}
            />
          ))}
        </div>
        <span className="text-[11px] font-mono text-neutral-400 font-bold w-16 text-right">
          {stepIndex + 1} / {STEP_ORDER.length}
        </span>
      </div>

      {step === 'complete-profile' ? (
        <OnboardingWizard
          key={user?.id || 'anon'}
          profile={profile}
          onComplete={(updated) => void refreshProfileAndAdvance('about-you', updated)}
        />
      ) : step === 'about-you' ? (
        <AboutYouStep
          key={user?.id || 'anon'}
          profile={profile}
          onComplete={(updated) => void refreshProfileAndAdvance('the-interview', updated)}
        />
      ) : step === 'the-interview' ? (
        <TheInterview
          key={user?.id || 'anon'}
          profile={profile}
          onComplete={(updated) => void refreshProfileAndAdvance('spatial-studio', updated)}
        />
      ) : step === 'spatial-studio' ? (
        <SpatialPhotoStudio
          key={user?.id || 'anon'}
          onComplete={() => void refreshProfileAndAdvance('extended-questionnaire')}
        />
      ) : step === 'extended-questionnaire' ? (
        <ExtendedQuestionnaire
          key={user?.id || 'anon'}
          profile={profile}
          onComplete={(updated) => void refreshProfileAndAdvance('facial-verification', updated)}
        />
      ) : step === 'facial-verification' ? (
        <FacialVerification onComplete={() => finalizeOnboarding()} allowSkip={false} />
      ) : null}

      {isFinalizing && (
        <div className="fixed inset-0 z-[100001] bg-black/90 backdrop-blur-3xl flex flex-col items-center justify-center">
          <Loader2 className="w-12 h-12 text-emerald-500 animate-spin mb-4" />
          <h2 className="text-2xl font-black text-white">Finalizing Your Profile...</h2>
          <p className="text-emerald-400 mt-2">Securing your safe-space settings</p>
        </div>
      )}
    </div>
  );
}
