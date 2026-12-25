'use client';

import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Calendar, Lock, MapPin, ShieldCheck, Navigation, Loader2, Users } from 'lucide-react';
import { authFetch } from '../../utils/authFetch';
import {
  ADULT_OPEN_MAX,
  MIN_PLATFORM_AGE,
  TIER_RANGE,
  calcAge,
  clampAgeRange,
  tierForAge,
  toDobString,
} from '../../lib/ageTier';
import { countryLabel } from '../../lib/countryDisplay';

interface AboutYouStepProps {
  profile: any;
  onComplete: (updated?: any) => void;
}

type GenderOption = 'female' | 'male' | 'other';
type PreferredGender = 'female' | 'male' | 'all';
type RegionScope = 'country_first' | 'region' | 'worldwide';

function normalizeGender(val: unknown): GenderOption | '' {
  const s = String(val || '').toLowerCase();
  if (s === 'female' || s === 'woman') return 'female';
  if (s === 'male' || s === 'man') return 'male';
  if (s === 'other' || s === 'non-binary') return 'other';
  return '';
}

export default function AboutYouStep({ profile, onComplete }: AboutYouStepProps) {
  const existingDob = profile?.date_of_birth ? String(profile.date_of_birth).slice(0, 10) : '';
  const isDobLocked = Boolean(existingDob);

  const [gender, setGender] = useState<GenderOption | ''>(() => normalizeGender(profile?.gender));
  const [dob, setDob] = useState<string>(existingDob);
  const [preferredGender, setPreferredGender] = useState<PreferredGender>(
    profile?.preferred_gender === 'female' || profile?.preferred_gender === 'male'
      ? profile.preferred_gender
      : 'all'
  );
  const [preferredScope, setPreferredScope] = useState<RegionScope>(
    profile?.preferred_region_scope === 'region' || profile?.preferred_region_scope === 'worldwide'
      ? profile.preferred_region_scope
      : 'country_first'
  );

  const computedAge = calcAge(dob);
  const computedTier = tierForAge(computedAge);
  const isUnderage = computedAge !== null && computedAge < MIN_PLATFORM_AGE;

  const [ageMin, setAgeMin] = useState<number>(() => Number(profile?.preferred_age_min || 18));
  const [ageMax, setAgeMax] = useState<number>(() => Number(profile?.preferred_age_max || 45));

  const [locationBadge, setLocationBadge] = useState<string>(() => {
    if (profile?.country_code) {
      return countryLabel(profile.country_code, profile.country_name);
    }
    return '';
  });
  const [locationSource, setLocationSource] = useState<string>(profile?.location_source || 'ip_auto');
  const [isDetectingLoc, setIsDetectingLoc] = useState(false);
  const [isGpsBusy, setIsGpsBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Clamp age preferences immediately whenever DOB changes age tier
  useEffect(() => {
    if (!computedTier) return;
    const clamped = clampAgeRange(computedTier, ageMin, ageMax);
    if (clamped.min !== ageMin) setAgeMin(clamped.min);
    if (clamped.max !== ageMax) setAgeMax(clamped.max);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [computedTier]);

  // Trigger silent server-side geo sync on mount so location badge is accurate & read-only
  useEffect(() => {
    let active = true;
    (async () => {
      setIsDetectingLoc(true);
      try {
        const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
        const res = await authFetch('/api/geo/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(timezone ? { timezone } : {}),
        });
        const data = await res.json().catch(() => null);
        if (active && res.ok && data?.success) {
          const label =
            data.label ||
            (data.country_code ? countryLabel(data.country_code, data.country_name) : '');
          if (label) {
            const flagPrefix = data.flag && !label.startsWith(data.flag) ? `${data.flag} ` : '';
            setLocationBadge(`${flagPrefix}${label}`);
          }
          if (data.location_source) setLocationSource(data.location_source);
        }
      } catch {
        /* ignore */
      } finally {
        if (active) setIsDetectingLoc(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleVerifyPreciseGps = () => {
    if (computedTier === 'teen') return;
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setErrorMsg('GPS is unavailable on this browser. Country detection is already active.');
      return;
    }
    setIsGpsBusy(true);
    setErrorMsg(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
          const res = await authFetch('/api/geo/sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              timezone,
              gps: {
                lat: pos.coords.latitude,
                lon: pos.coords.longitude,
                accuracy: pos.coords.accuracy,
              },
            }),
          });
          const data = await res.json().catch(() => null);
          if (res.ok && data?.success) {
            const label = data.label || countryLabel(data.country_code, data.country_name);
            const flagPrefix = data.flag && !label.startsWith(data.flag) ? `${data.flag} ` : '';
            setLocationBadge(`${flagPrefix}${label}`);
            setLocationSource(data.location_source || 'gps_verified');
          }
        } catch {
          setErrorMsg('Could not verify precise area right now.');
        } finally {
          setIsGpsBusy(false);
        }
      },
      () => {
        setIsGpsBusy(false);
        setErrorMsg('Location permission declined. Your auto-detected country remains active.');
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!gender) {
      setErrorMsg('Please select your gender.');
      return;
    }
    if (!dob || computedAge === null) {
      setErrorMsg('Please enter a valid date of birth.');
      return;
    }
    if (isUnderage || !computedTier) {
      setErrorMsg('HorPal is only available to people aged 13 and older.');
      return;
    }

    const clamped = clampAgeRange(computedTier, ageMin, ageMax);
    setIsSaving(true);
    try {
      const res = await authFetch('/api/pillar1/onboarding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_about',
          gender,
          date_of_birth: dob,
          preferred_gender: preferredGender,
          preferred_age_min: clamped.min,
          preferred_age_max: clamped.max,
          preferred_region_scope: preferredScope,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setErrorMsg(data?.error || 'Could not save your details. Please try again.');
        return;
      }
      onComplete({
        gender,
        date_of_birth: dob,
        age_tier: data.age_tier,
        preferred_gender: preferredGender,
        preferred_age_min: data.preferred_age_min,
        preferred_age_max: data.preferred_age_max,
        preferred_region_scope: preferredScope,
      });
    } catch (err: any) {
      setErrorMsg(err?.message || 'Network error. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  const tierBounds = computedTier ? TIER_RANGE[computedTier] : TIER_RANGE.adult;
  const maxDob = toDobString(new Date());
  const canContinue = Boolean(gender && dob && computedTier && !isUnderage && !isSaving);

  return (
    <form
      onSubmit={handleSubmit}
      className="w-full max-w-lg mx-auto bg-neutral-900/80 backdrop-blur-3xl border border-white/10 rounded-3xl p-6 sm:p-8 shadow-[0_40px_80px_rgba(0,0,0,0.8)] text-left space-y-6"
    >
      <div>
        <div className="flex items-center gap-2 text-emerald-400 font-mono text-[11px] tracking-widest uppercase mb-2">
          <ShieldCheck className="w-4 h-4" />
          <span>Safe-Space Setup</span>
        </div>
        <h2 className="text-2xl sm:text-3xl font-black text-white tracking-tight">About You</h2>
        <p className="text-xs sm:text-sm text-neutral-400 mt-1">
          Helps keep teens and adults safely separated and powers smarter connections.
        </p>
      </div>

      {/* Auto-Detected Read-Only Location Badge */}
      <div className="p-4 rounded-2xl bg-black/60 border border-emerald-500/25 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-mono font-bold uppercase tracking-widest text-emerald-400 flex items-center gap-1.5">
            <Lock className="w-3 h-3" /> Detected Location (Read-Only)
          </span>
          {locationSource === 'gps_verified' && (
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-bold">
              GPS Verified
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 text-white font-bold text-sm">
          <MapPin className="w-4 h-4 text-emerald-400 shrink-0" />
          {isDetectingLoc && !locationBadge ? (
            <span className="text-neutral-400 flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Detecting your location...
            </span>
          ) : (
            <span>
              {locationBadge || 'Auto-detected on next connection'}
              {locationBadge ? ' (Auto-verified)' : ''}
            </span>
          )}
        </div>
        {computedTier !== 'teen' && (
          <button
            type="button"
            disabled={isGpsBusy}
            onClick={handleVerifyPreciseGps}
            className="text-[11px] font-semibold text-cyan-300 hover:text-cyan-200 flex items-center gap-1.5 transition-colors disabled:opacity-50"
          >
            <Navigation className="w-3 h-3" />
            {isGpsBusy ? 'Verifying precise area...' : 'Verify Precise Area (Optional GPS)'}
          </button>
        )}
      </div>

      {/* Gender */}
      <div>
        <label className="block text-[11px] font-mono text-neutral-400 uppercase tracking-widest mb-2.5">
          I am a...
        </label>
        <div className="grid grid-cols-3 gap-2.5">
          {[
            { value: 'female' as const, label: 'Woman' },
            { value: 'male' as const, label: 'Man' },
            { value: 'other' as const, label: 'Other' },
          ].map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setGender(opt.value)}
              className={`py-3 rounded-2xl text-sm font-bold border transition-all active:scale-95 ${
                gender === opt.value
                  ? 'bg-gradient-to-r from-indigo-600 to-fuchsia-600 text-white border-transparent shadow-[0_0_20px_rgba(217,70,239,0.35)]'
                  : 'bg-white/5 border-white/10 text-white/75 hover:bg-white/10'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Date of Birth */}
      <div>
        <label className="flex items-center justify-between text-[11px] font-mono text-neutral-400 uppercase tracking-widest mb-2">
          <span className="flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5" /> Date of Birth
          </span>
          {computedAge !== null && !isUnderage && (
            <span className="text-emerald-300 font-bold normal-case">
              Age {computedAge} · {computedTier === 'teen' ? 'Teen Safe-Space (13–17)' : 'Adult (18+)'}
            </span>
          )}
        </label>
        <input
          type="date"
          value={dob}
          min="1900-01-01"
          max={maxDob}
          disabled={isDobLocked}
          onChange={(e) => setDob(e.target.value)}
          className="w-full px-4 py-3.5 rounded-2xl bg-black/60 border border-white/15 text-white font-bold text-sm outline-none focus:border-emerald-400 disabled:opacity-70"
        />
        <p className="text-[11px] text-neutral-400 mt-1.5 flex items-center gap-1.5">
          <Lock className="w-3 h-3 shrink-0" />
          {isDobLocked
            ? 'Your Date of Birth is locked for community safety.'
            : 'Date of Birth is locked after setup for community safety.'}
        </p>
        {isUnderage && (
          <div className="mt-2.5 p-3 rounded-xl bg-red-950/70 border border-red-500/50 text-red-200 text-xs font-semibold">
            HorPal is only available to people aged 13 and older to protect younger users.
          </div>
        )}
      </div>

      {/* Discovery Preferences */}
      <div className="pt-2 border-t border-white/10 space-y-4">
        <div className="flex items-center gap-2 text-xs font-black uppercase tracking-widest text-white">
          <Users className="w-4 h-4 text-fuchsia-400" />
          <span>Who You Want to Connect With</span>
        </div>

        <div>
          <label className="block text-[11px] font-mono text-neutral-400 uppercase tracking-widest mb-2">
            Interested In
          </label>
          <div className="grid grid-cols-3 gap-2">
            {[
              { value: 'female' as const, label: 'Women' },
              { value: 'male' as const, label: 'Men' },
              { value: 'all' as const, label: 'Everyone' },
            ].map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setPreferredGender(opt.value)}
                className={`py-2.5 rounded-xl text-xs font-bold border transition-all ${
                  preferredGender === opt.value
                    ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                    : 'bg-white/5 border-white/10 text-white/70 hover:bg-white/10'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between text-[11px] font-mono text-neutral-400 uppercase tracking-widest mb-2">
            <span>Preferred Age Range</span>
            <span className="text-white font-bold">
              {ageMin} – {computedTier === 'adult' && ageMax >= ADULT_OPEN_MAX ? `${ADULT_OPEN_MAX}+` : ageMax}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-black/50 border border-white/10 rounded-xl p-3">
              <div className="flex justify-between text-[10px] text-neutral-400 mb-1">
                <span>Min</span>
                <span className="text-white font-bold">{ageMin}</span>
              </div>
              <input
                type="range"
                min={tierBounds.min}
                max={tierBounds.max}
                value={Math.min(tierBounds.max, Math.max(tierBounds.min, ageMin))}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setAgeMin(v);
                  if (v > ageMax) setAgeMax(v);
                }}
                className="w-full accent-fuchsia-500"
              />
            </div>
            <div className="bg-black/50 border border-white/10 rounded-xl p-3">
              <div className="flex justify-between text-[10px] text-neutral-400 mb-1">
                <span>Max</span>
                <span className="text-white font-bold">
                  {computedTier === 'adult' && ageMax >= ADULT_OPEN_MAX ? `${ADULT_OPEN_MAX}+` : ageMax}
                </span>
              </div>
              <input
                type="range"
                min={tierBounds.min}
                max={tierBounds.max}
                value={Math.min(tierBounds.max, Math.max(tierBounds.min, ageMax))}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setAgeMax(v);
                  if (v < ageMin) setAgeMin(v);
                }}
                className="w-full accent-emerald-400"
              />
            </div>
          </div>
          <p className="text-[10px] text-neutral-500 mt-1.5">
            {computedTier === 'teen'
              ? 'Strictly locked to Teen Safe-Space (13–17).'
              : 'Strictly locked to Adult Community (18+).'}
          </p>
        </div>

        <div>
          <label className="block text-[11px] font-mono text-neutral-400 uppercase tracking-widest mb-2">
            Discovery Scope
          </label>
          <div className="grid grid-cols-3 gap-2">
            {[
              { value: 'country_first' as const, label: 'My Country First' },
              { value: 'region' as const, label: 'My Region' },
              { value: 'worldwide' as const, label: 'Worldwide' },
            ].map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setPreferredScope(opt.value)}
                className={`py-2.5 px-2 rounded-xl text-[11px] font-bold border transition-all ${
                  preferredScope === opt.value
                    ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                    : 'bg-white/5 border-white/10 text-white/70 hover:bg-white/10'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-red-950/70 border border-red-500/50 text-red-200 text-xs font-semibold">
          {errorMsg}
        </div>
      )}

      <motion.button
        type="submit"
        whileTap={canContinue ? { scale: 0.97 } : {}}
        disabled={!canContinue}
        className={`w-full py-4 rounded-2xl font-bold uppercase tracking-widest text-sm transition-all flex items-center justify-center gap-2 ${
          canContinue
            ? 'bg-white text-black hover:bg-neutral-200'
            : 'bg-white/10 text-white/30 cursor-not-allowed'
        }`}
      >
        {isSaving ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin" /> Saving...
          </>
        ) : (
          'Continue Setup'
        )}
      </motion.button>
    </form>
  );
}
