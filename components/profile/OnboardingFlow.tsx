'use client';

import React, { useState, useEffect, useCallback } from 'react';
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

function computeFirstIncompleteStep(p: any): Step | null {
  if (!p) return 'complete-profile';
  if (!String(p.full_name || '').trim() || !String(p.username || '').trim()) {
    return 'complete-profile';
  }
  const g = String(p.gender || '').toLowerCase();
  if (!['female', 'male', 'other'].includes(g) || !p.date_of_birth) {
    return 'about-you';
  }
  const hasPrompt = Boolean(String(p.prompt_1_a || '').trim());
  const hasInterests = Array.isArray(p.interests) && p.interests.length > 0;
  if (!hasPrompt && !hasInterests) {
    return 'the-interview';
  }
  if (extractProfilePhotos(p).length === 0) {
    return 'spatial-studio';
  }
  if (!String(p.intent || '').trim() || !String(p.vibe || '').trim()) {
    return 'extended-questionnaire';
  }
  const faceOk =
    p.is_face_verified === true ||
    p.face_verification_status === 'verified' ||
    p.face_verification_status === 'pending_review';
  if (!faceOk) {
    return 'facial-verification';
  }
  return null;
}

function stepForMissingKey(missing: string[]): Step {
  if (missing.includes('full_name') || missing.includes('username')) return 'complete-profile';
  if (missing.includes('gender') || missing.includes('date_of_birth')) return 'about-you';
  if (missing.includes('photos')) return 'spatial-studio';
  if (missing.includes('face_verification')) return 'facial-verification';
  return 'about-you';
}

export default function OnboardingFlow({ onComplete }: { onComplete?: () => void }) {
  const { user } = useAuth();
  const [step, setStep] = useState<Step>('complete-profile');
  const [profile, setProfile] = useState<any>(null);
  const [isLoaded, setIsLoaded] = useState(false);
  const [isFinalizing, setIsFinalizing] = useState(false);

  const finalizeOnboarding = useCallback(async () => {
    if (!user) return;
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
          toast.error('Please finish the highlighted setup step first.');
          return;
        }
        toast.error(data?.error || 'Could not finalize setup. Please try again.');
        return;
      }

      try {
        localStorage.removeItem('em_onboarding_step');
        localStorage.removeItem('em_matrix_photos');
        localStorage.removeItem('em_questionnaire_data');
      } catch {
        /* ignore */
      }

      if (onComplete) onComplete();
    } catch (err: any) {
      console.error('[OnboardingFlow] finalize error:', err);
      toast.error(err?.message || 'Failed to finalize setup. Please try again.');
    } finally {
      setIsFinalizing(false);
    }
  }, [user, onComplete]);

  // Data-driven resumable boot: inspect the live DB profile and jump to the first incomplete step
  useEffect(() => {
    let active = true;
    if (!user?.id) {
      setIsLoaded(true);
      return;
    }

    (async () => {
      try {
        const { data } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', user.id)
          .maybeSingle();

        if (!active) return;
        setProfile(data || null);

        const nextIncomplete = computeFirstIncompleteStep(data);
        if (nextIncomplete === null) {
          setIsLoaded(true);
          await finalizeOnboarding();
          return;
        }
        setStep(nextIncomplete);
      } catch (err) {
        console.error('[OnboardingFlow] hydrate error:', err);
      } finally {
        if (active) setIsLoaded(true);
      }
    })();

    return () => {
      active = false;
    };
  }, [user?.id, finalizeOnboarding]);

  const refreshProfileAndAdvance = async (nextStep: Step) => {
    if (user?.id) {
      const { data } = await supabase.from('profiles').select('*').eq('id', user.id).maybeSingle();
      if (data) setProfile(data);
    }
    setStep(nextStep);
    try {
      localStorage.setItem('em_onboarding_step', nextStep);
    } catch {
      /* ignore */
    }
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
        <OnboardingWizard onComplete={() => void refreshProfileAndAdvance('about-you')} />
      ) : step === 'about-you' ? (
        <AboutYouStep
          profile={profile}
          onComplete={(updated) => {
            if (updated) setProfile((prev: any) => ({ ...prev, ...updated }));
            void refreshProfileAndAdvance('the-interview');
          }}
        />
      ) : step === 'the-interview' ? (
        <TheInterview onComplete={() => void refreshProfileAndAdvance('spatial-studio')} />
      ) : step === 'spatial-studio' ? (
        <SpatialPhotoStudio onComplete={() => void refreshProfileAndAdvance('extended-questionnaire')} />
      ) : step === 'extended-questionnaire' ? (
        <ExtendedQuestionnaire onComplete={() => void refreshProfileAndAdvance('facial-verification')} />
      ) : step === 'facial-verification' ? (
        <FacialVerification onComplete={() => void finalizeOnboarding()} allowSkip={false} />
      ) : null}

      {isFinalizing && (
        <div className="fixed inset-0 z-[9999] bg-black/90 backdrop-blur-3xl flex flex-col items-center justify-center">
          <Loader2 className="w-12 h-12 text-emerald-500 animate-spin mb-4" />
          <h2 className="text-2xl font-black text-white">Finalizing Your Profile...</h2>
          <p className="text-emerald-400 mt-2">Securing your safe-space settings</p>
        </div>
      )}
    </div>
  );
}
