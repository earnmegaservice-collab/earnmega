'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Upload,
  Loader2,
  Globe,
  MapPin,
  Briefcase,
  ShieldCheck,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { supabase } from '@/utils/supabase';
import { authFetch } from '@/utils/authFetch';
import {
  startGoogleOAuth,
  createOAuthSafetyTimeout,
  OAUTH_TIMEOUT_MESSAGE,
} from '@/utils/authHelpers';
import { compressImageFile } from '@/utils/imageCompress';
import { HumanVerifyWidget, HumanVerifyResult } from '@/components/HumanVerifyWidget';
import { GoogleLogoSvg } from '@/components/auth/PillarAuditBanner';
import { ServicesHeader } from './ServicesHeader';

export default function ApplyProPageClient() {
  const searchParams = useSearchParams();

  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<any>(null);
  const [services, setServices] = useState<any[]>([]);
  const [countries, setCountries] = useState<any[]>([]);
  const [applications, setApplications] = useState<any[]>([]);
  const [ordersCount, setOrdersCount] = useState(0);

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [serviceSlug, setServiceSlug] = useState(searchParams.get('service') || '');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phoneWhatsapp, setPhoneWhatsapp] = useState('');
  const [gender, setGender] = useState<'female' | 'male' | 'other'>('female');
  const [countryCode, setCountryCode] = useState('GH');
  const [city, setCity] = useState('');
  const [yearsExperience, setYearsExperience] = useState('3');
  const [bio, setBio] = useState('');
  const [portfolioUrl, setPortfolioUrl] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [isOAuthLoading, setIsOAuthLoading] = useState(false);
  const [resetSignal, setResetSignal] = useState(0);
  const [humanCheck, setHumanCheck] = useState<HumanVerifyResult>({
    verified: false,
    passToken: null,
    turnstileToken: null,
    honeypot: '',
  });

  const loadData = useCallback(async () => {
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const activeUser = session?.user || null;
      setUser(activeUser);
      if (activeUser?.email) setEmail((v) => v || activeUser.email || '');
      if (activeUser?.user_metadata?.full_name) {
        setFullName((v) => v || activeUser.user_metadata.full_name || '');
      }

      const res = activeUser
        ? await authFetch('/api/pillar4/catalog')
        : await fetch('/api/pillar4/catalog', { cache: 'no-store' });
      const data = await res.json();
      if (data?.success) {
        const list = data.services || [];
        setServices(list);
        setCountries(data.countries || []);
        setApplications(data.applications || []);
        setOrdersCount(Array.isArray(data.orders) ? data.orders.length : 0);
        if (!serviceSlug && list[0]?.slug) {
          setServiceSlug(searchParams.get('service') || list[0].slug);
        }
        if (data.detectedCountry?.code) {
          setCountryCode((prev) => prev || data.detectedCountry.code);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [searchParams, serviceSlug]);

  useEffect(() => {
    void loadData();
    const { data: listener } = supabase.auth.onAuthStateChange(() => {
      void loadData();
    });
    return () => listener.subscription.unsubscribe();
  }, [loadData]);

  const activeService = useMemo(
    () => services.find((s) => s.slug === serviceSlug) || services[0] || null,
    [services, serviceSlug]
  );

  const activeCountry = useMemo(
    () => countries.find((c) => c.country_code === countryCode) || countries[0],
    [countries, countryCode]
  );

  const schemaQuestions: any[] = Array.isArray(activeService?.application_schema)
    ? activeService.application_schema
    : [];

  const handlePhotoUpload = async (file: File | null) => {
    if (!file) return;
    if (!user?.id) {
      toast.error('Please sign in with Google first to upload a photo.');
      return;
    }
    setUploadingPhoto(true);
    try {
      const compressed = await compressImageFile(file, { maxDim: 720, quality: 0.82 });
      const path = `${user.id}/pro-${Date.now()}.${compressed.ext}`;
      const { error } = await supabase.storage
        .from('service-assets')
        .upload(path, compressed.blob, { contentType: compressed.mime, upsert: true });
      if (error) throw error;
      const { data: pub } = supabase.storage.from('service-assets').getPublicUrl(path);
      setAvatarUrl(pub.publicUrl);
      toast.success('Profile photo uploaded!');
    } catch {
      toast.error('Photo upload failed — you can still submit with a portfolio URL.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (isOAuthLoading) return;
    setIsOAuthLoading(true);
    const clearTimer = createOAuthSafetyTimeout(() => {
      setIsOAuthLoading(false);
      toast.error(OAUTH_TIMEOUT_MESSAGE);
    }, 8000);
    const { error } = await startGoogleOAuth('/services/apply');
    if (error) {
      clearTimer();
      toast.error(error);
      setIsOAuthLoading(false);
    }
  };

  const handleNextFromStep2 = () => {
    if (!fullName.trim() || !email.trim() || !phoneWhatsapp.trim() || !city.trim()) {
      toast.error('Please fill in your name, email, WhatsApp number, and city.');
      return;
    }
    setStep(3);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      void handleGoogleSignIn();
      return;
    }
    if (!activeService) return;
    if (bio.trim().length < 15) {
      toast.error('Please share at least 15 characters about your experience.');
      return;
    }
    if (!humanCheck.verified || !humanCheck.passToken) {
      toast.error('Please complete the human verification shield first.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await authFetch('/api/pillar4/applications', {
        method: 'POST',
        body: JSON.stringify({
          service_slug: activeService.slug,
          full_name: fullName.trim(),
          email: (email || user.email || '').trim(),
          phone_whatsapp: phoneWhatsapp.trim(),
          gender,
          country_code: countryCode,
          country_name: activeCountry?.country_name || 'Ghana',
          city: city.trim(),
          years_experience: Number(yearsExperience || 1),
          bio: bio.trim(),
          portfolio_or_id_url: portfolioUrl.trim() || null,
          avatar_url: avatarUrl || null,
          service_specific_answers: answers,
          human_pass_token: humanCheck.passToken,
          website_url: humanCheck.honeypot,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setResetSignal((s) => s + 1);
        throw new Error(data?.error || 'Could not submit application.');
      }
      setSubmitted(true);
      toast.success('Application submitted! Our vetting team has been notified.');
      void loadData();
    } catch (err: any) {
      toast.error(err?.message || 'Submission failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const digitalServices = services.filter((s) => s.track === 'digital');
  const inPersonServices = services.filter((s) => s.track === 'in_person');

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-[#050508] text-white pb-20">
      <ServicesHeader
        active="apply"
        user={user}
        ordersCount={ordersCount}
        onOpenAuth={() => void handleGoogleSignIn()}
      />

      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-12 sm:py-16 space-y-10">
        {/* Hero */}
        <div className="text-center space-y-4">
          <span className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-[#E8BD54]/12 border border-[#E8BD54]/35 text-sm font-semibold text-[#F6E3A1]">
            <ShieldCheck className="w-4 h-4" />
            Work With HorPal • Zero Listing Fee
          </span>
          <h1 className="text-3xl sm:text-5xl font-bold tracking-tight leading-[1.1]">
            Become a Verified HorPal Specialist
          </h1>
          <p className="text-base sm:text-lg text-zinc-300 max-w-2xl mx-auto leading-relaxed">
            Serve global and local clients with escrow protection and direct payouts. Every applicant is personally reviewed by HorPal.
          </p>
        </div>

        {/* Sign-in prompt banner if guest */}
        {!user && !loading && (
          <div className="rounded-3xl border border-[#E8BD54]/35 bg-[#0B0B12] p-6 sm:p-7 flex flex-col sm:flex-row items-center justify-between gap-4">
            <p className="text-base text-zinc-200 text-center sm:text-left">
              Sign in free with Google so we can save your application and email status updates.
            </p>
            <button
              type="button"
              disabled={isOAuthLoading}
              onClick={() => void handleGoogleSignIn()}
              className="min-h-[48px] px-6 rounded-2xl bg-white text-black font-bold text-base inline-flex items-center gap-2.5 shrink-0 cursor-pointer disabled:opacity-60"
            >
              {isOAuthLoading ? (
                <Loader2 className="w-4 h-4 animate-spin text-black" />
              ) : (
                <GoogleLogoSvg className="w-5 h-5" />
              )}
              <span>{isOAuthLoading ? 'Connecting...' : 'Sign In Free'}</span>
            </button>
          </div>
        )}

        {/* 3-Step Progress Bar */}
        {!submitted && (
          <div className="grid grid-cols-3 gap-2 sm:gap-4">
            {[
              { n: 1, label: 'Pick Your Service' },
              { n: 2, label: 'Personal & Location' },
              { n: 3, label: 'Skills & Submit' },
            ].map((s) => {
              const active = step === s.n;
              const done = step > s.n;
              return (
                <button
                  key={s.n}
                  type="button"
                  onClick={() => {
                    if (s.n <= step || (s.n === 2 && serviceSlug)) setStep(s.n as 1 | 2 | 3);
                  }}
                  className={`rounded-2xl border p-3.5 sm:p-4 text-left transition cursor-pointer ${
                    active
                      ? 'border-[#E8BD54] bg-[#E8BD54]/15 text-white'
                      : done
                      ? 'border-emerald-400/40 bg-emerald-500/10 text-emerald-200'
                      : 'border-white/10 bg-[#0B0B12] text-zinc-400'
                  }`}
                >
                  <div className="text-xs font-bold uppercase tracking-wider mb-1">
                    Step {s.n}
                  </div>
                  <div className="text-sm sm:text-base font-semibold leading-snug">{s.label}</div>
                </button>
              );
            })}
          </div>
        )}

        {loading ? (
          <div className="py-16 flex justify-center">
            <Loader2 className="w-8 h-8 text-[#E8BD54] animate-spin" />
          </div>
        ) : submitted ? (
          <div className="rounded-3xl border border-emerald-500/40 bg-emerald-950/20 p-10 sm:p-14 text-center space-y-5">
            <CheckCircle2 className="w-14 h-14 text-emerald-400 mx-auto" />
            <h2 className="text-3xl font-bold text-white">Application Received!</h2>
            <p className="text-base sm:text-lg text-zinc-200 max-w-lg mx-auto leading-relaxed">
              Our HorPal vetting team has received your specialist application for{' '}
              <strong className="text-[#F6E3A1]">{activeService?.title}</strong>. You will be emailed once reviewed.
            </p>
            <div className="flex flex-wrap justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  setSubmitted(false);
                  setAnswers({});
                  setStep(1);
                }}
                className="min-h-[48px] px-6 rounded-2xl bg-white/10 hover:bg-white/15 border border-white/15 text-base font-semibold text-white cursor-pointer"
              >
                Apply for Another Service
              </button>
              <Link
                href="/services"
                className="min-h-[48px] px-6 rounded-2xl bg-[#E8BD54] text-black text-base font-bold inline-flex items-center"
              >
                Browse Services
              </Link>
            </div>
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="rounded-3xl border border-white/12 bg-[#0B0B12] p-6 sm:p-10 space-y-8"
          >
            {/* STEP 1: Pick Your Service */}
            {step === 1 && (
              <div className="space-y-8">
                <div className="space-y-4">
                  <h2 className="text-2xl font-semibold text-white flex items-center gap-2">
                    <Globe className="w-5 h-5 text-emerald-400" />
                    Remote Digital Services (Worldwide)
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    {digitalServices.map((s) => {
                      const active = serviceSlug === s.slug;
                      return (
                        <button
                          key={s.slug}
                          type="button"
                          onClick={() => {
                            setServiceSlug(s.slug);
                            setAnswers({});
                          }}
                          className={`text-left p-5 rounded-2xl border transition cursor-pointer ${
                            active
                              ? 'border-[#E8BD54] bg-[#E8BD54]/14 text-white'
                              : 'border-white/10 bg-black/40 text-zinc-200 hover:border-white/25'
                          }`}
                        >
                          <div className="text-base sm:text-lg font-semibold">{s.title}</div>
                          <div className="text-sm text-zinc-400 mt-1 line-clamp-1">{s.category}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-4">
                  <h2 className="text-2xl font-semibold text-white flex items-center gap-2">
                    <MapPin className="w-5 h-5 text-[#E8BD54]" />
                    Local In-Person Services
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    {inPersonServices.map((s) => {
                      const active = serviceSlug === s.slug;
                      return (
                        <button
                          key={s.slug}
                          type="button"
                          onClick={() => {
                            setServiceSlug(s.slug);
                            setAnswers({});
                          }}
                          className={`text-left p-5 rounded-2xl border transition cursor-pointer ${
                            active
                              ? 'border-[#E8BD54] bg-[#E8BD54]/14 text-white'
                              : 'border-white/10 bg-black/40 text-zinc-200 hover:border-white/25'
                          }`}
                        >
                          <div className="text-base sm:text-lg font-semibold">{s.title}</div>
                          <div className="text-sm text-zinc-400 mt-1 line-clamp-1">{s.category}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex justify-end pt-2">
                  <button
                    type="button"
                    disabled={!activeService}
                    onClick={() => {
                      setStep(2);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="min-h-[52px] px-8 rounded-2xl bg-gradient-to-r from-[#F6E3A1] to-[#E8BD54] text-black font-bold text-base inline-flex items-center gap-2 cursor-pointer"
                  >
                    Continue to Personal Info
                    <ArrowRight className="w-5 h-5" />
                  </button>
                </div>
              </div>
            )}

            {/* STEP 2: Personal & Location Info */}
            {step === 2 && (
              <div className="space-y-6">
                <div>
                  <h2 className="text-2xl font-semibold text-white">Personal &amp; Location Info</h2>
                  <p className="text-base text-zinc-400 mt-1">
                    Applying for: <strong className="text-[#F6E3A1]">{activeService?.title}</strong>
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  <label className="space-y-2 block">
                    <span className="text-sm font-semibold text-zinc-300">Full Name *</span>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Your full legal name"
                      className="w-full min-h-[50px] rounded-xl bg-black/70 border border-white/15 px-4 text-base text-white outline-none focus:border-[#E8BD54]"
                    />
                  </label>
                  <label className="space-y-2 block">
                    <span className="text-sm font-semibold text-zinc-300">Email Address *</span>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full min-h-[50px] rounded-xl bg-black/70 border border-white/15 px-4 text-base text-white outline-none focus:border-[#E8BD54]"
                    />
                  </label>
                  <label className="space-y-2 block">
                    <span className="text-sm font-semibold text-zinc-300">WhatsApp Number *</span>
                    <input
                      type="tel"
                      required
                      value={phoneWhatsapp}
                      onChange={(e) => setPhoneWhatsapp(e.target.value)}
                      placeholder="+233..."
                      className="w-full min-h-[50px] rounded-xl bg-black/70 border border-white/15 px-4 text-base text-white outline-none focus:border-[#E8BD54]"
                    />
                  </label>
                  <label className="space-y-2 block">
                    <span className="text-sm font-semibold text-zinc-300">Gender</span>
                    <select
                      value={gender}
                      onChange={(e) => setGender(e.target.value as any)}
                      className="w-full min-h-[50px] rounded-xl bg-black/70 border border-white/15 px-4 text-base text-white outline-none"
                    >
                      <option value="female" className="bg-[#0B0B12]">Female</option>
                      <option value="male" className="bg-[#0B0B12]">Male</option>
                      <option value="other" className="bg-[#0B0B12]">Other / Prefer Not to Say</option>
                    </select>
                  </label>
                  <label className="space-y-2 block">
                    <span className="text-sm font-semibold text-zinc-300">Country *</span>
                    <select
                      value={countryCode}
                      onChange={(e) => setCountryCode(e.target.value)}
                      className="w-full min-h-[50px] rounded-xl bg-black/70 border border-white/15 px-4 text-base text-white outline-none"
                    >
                      {countries.map((c) => (
                        <option key={c.country_code} value={c.country_code} className="bg-[#0B0B12]">
                          {c.flag_emoji} {c.country_name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="space-y-2 block">
                      <span className="text-sm font-semibold text-zinc-300">City *</span>
                      <input
                        type="text"
                        required
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        placeholder="City"
                        className="w-full min-h-[50px] rounded-xl bg-black/70 border border-white/15 px-4 text-base text-white outline-none focus:border-[#E8BD54]"
                      />
                    </label>
                    <label className="space-y-2 block">
                      <span className="text-sm font-semibold text-zinc-300">Years Exp</span>
                      <input
                        type="number"
                        min={0}
                        max={50}
                        value={yearsExperience}
                        onChange={(e) => setYearsExperience(e.target.value)}
                        className="w-full min-h-[50px] rounded-xl bg-black/70 border border-white/15 px-4 text-base text-white outline-none focus:border-[#E8BD54]"
                      />
                    </label>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-4">
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="min-h-[50px] px-6 rounded-2xl bg-white/10 text-white font-semibold text-base inline-flex items-center gap-2 cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" /> Back
                  </button>
                  <button
                    type="button"
                    onClick={handleNextFromStep2}
                    className="min-h-[52px] px-8 rounded-2xl bg-gradient-to-r from-[#F6E3A1] to-[#E8BD54] text-black font-bold text-base inline-flex items-center gap-2 cursor-pointer"
                  >
                    Continue to Skills &amp; Submit
                    <ArrowRight className="w-5 h-5" />
                  </button>
                </div>
              </div>
            )}

            {/* STEP 3: Skills, Portfolio & Submit */}
            {step === 3 && (
              <div className="space-y-6">
                <div>
                  <h2 className="text-2xl font-semibold text-white">Skills, Portfolio &amp; Submit</h2>
                  <p className="text-base text-zinc-400 mt-1">
                    Share your best work for <strong className="text-[#F6E3A1]">{activeService?.title}</strong>.
                  </p>
                </div>

                <label className="space-y-2 block">
                  <span className="text-sm font-semibold text-zinc-300">
                    Why are you exceptional at this craft? *
                  </span>
                  <textarea
                    rows={4}
                    required
                    minLength={15}
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    placeholder="Summarize your skills, notable projects, and client approach (15+ characters)..."
                    className="w-full rounded-xl bg-black/70 border border-white/15 px-4 py-3 text-base text-white outline-none focus:border-[#E8BD54]"
                  />
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <label className="space-y-2 block">
                    <span className="text-sm font-semibold text-zinc-300">Portfolio / ID URL (Optional)</span>
                    <input
                      type="url"
                      value={portfolioUrl}
                      onChange={(e) => setPortfolioUrl(e.target.value)}
                      placeholder="https://..."
                      className="w-full min-h-[50px] rounded-xl bg-black/70 border border-white/15 px-4 text-base text-white outline-none focus:border-[#E8BD54]"
                    />
                  </label>
                  <div className="space-y-2">
                    <span className="text-sm font-semibold text-zinc-300 block">Profile Photo</span>
                    <label className="min-h-[50px] flex items-center justify-between gap-2 rounded-xl border border-dashed border-[#E8BD54]/45 bg-black/40 px-4 text-sm text-zinc-200 cursor-pointer">
                      <span className="truncate">
                        {uploadingPhoto ? 'Uploading...' : avatarUrl ? 'Photo uploaded' : 'Upload Photo (WebP)'}
                      </span>
                      <Upload className="w-5 h-5 text-[#E8BD54] shrink-0" />
                      <input
                        type="file"
                        accept="image/*"
                        className="sr-only"
                        onChange={(e) => void handlePhotoUpload(e.target.files?.[0] || null)}
                      />
                    </label>
                  </div>
                </div>

                {/* Dynamic Craft-Specific Questions */}
                {schemaQuestions.length > 0 && (
                  <div className="rounded-2xl border border-[#E8BD54]/25 bg-black/40 p-5 sm:p-6 space-y-5">
                    <div className="text-base font-semibold text-[#F6E3A1]">
                      {activeService?.title} — Craft-Specific Questions
                    </div>
                    {schemaQuestions.map((q) => (
                      <label key={q.key} className="block space-y-2">
                        <span className="text-sm font-semibold text-zinc-200">
                          {q.label} {q.required ? '*' : ''}
                        </span>
                        {q.type === 'textarea' ? (
                          <textarea
                            rows={2}
                            required={Boolean(q.required)}
                            value={answers[q.key] || ''}
                            onChange={(e) => setAnswers((prev) => ({ ...prev, [q.key]: e.target.value }))}
                            placeholder={q.placeholder || ''}
                            className="w-full rounded-xl bg-black/70 border border-white/15 px-4 py-3 text-base text-white outline-none focus:border-[#E8BD54]"
                          />
                        ) : q.type === 'select' ? (
                          <select
                            required={Boolean(q.required)}
                            value={answers[q.key] || ''}
                            onChange={(e) => setAnswers((prev) => ({ ...prev, [q.key]: e.target.value }))}
                            className="w-full min-h-[50px] rounded-xl bg-black/70 border border-white/15 px-4 text-base text-white outline-none"
                          >
                            <option value="" className="bg-[#0B0B12]">Select an option...</option>
                            {(q.options || []).map((opt: string) => (
                              <option key={opt} value={opt} className="bg-[#0B0B12]">{opt}</option>
                            ))}
                          </select>
                        ) : (
                          <input
                            type={q.type === 'number' ? 'number' : q.type === 'url' ? 'url' : 'text'}
                            required={Boolean(q.required)}
                            value={answers[q.key] || ''}
                            onChange={(e) => setAnswers((prev) => ({ ...prev, [q.key]: e.target.value }))}
                            placeholder={q.placeholder || ''}
                            className="w-full min-h-[50px] rounded-xl bg-black/70 border border-white/15 px-4 text-base text-white outline-none focus:border-[#E8BD54]"
                          />
                        )}
                      </label>
                    ))}
                  </div>
                )}

                <HumanVerifyWidget
                  action="p4_application"
                  email={email || user?.email || ''}
                  resetSignal={resetSignal}
                  onChange={setHumanCheck}
                />

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    className="min-h-[50px] px-6 rounded-2xl bg-white/10 text-white font-semibold text-base inline-flex items-center gap-2 cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" /> Back
                  </button>
                  <button
                    type="submit"
                    disabled={submitting || !humanCheck.verified}
                    className="min-h-[54px] px-8 rounded-2xl bg-gradient-to-r from-[#F6E3A1] via-[#E8BD54] to-[#C8962E] text-black font-bold text-base inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    {submitting ? (
                      <><Loader2 className="w-5 h-5 animate-spin" /> Submitting...</>
                    ) : !user ? (
                      'Sign In With Google to Submit'
                    ) : (
                      'Submit Application →'
                    )}
                  </button>
                </div>
              </div>
            )}
          </form>
        )}

        {/* Submitted Applications Tracker */}
        {user && applications.length > 0 && (
          <section className="rounded-3xl border border-white/10 bg-[#0B0B12] p-6 sm:p-8 space-y-4">
            <h2 className="text-xl sm:text-2xl font-semibold text-white flex items-center gap-2">
              <Briefcase className="w-5 h-5 text-[#E8BD54]" />
              My Submitted Applications
            </h2>
            <div className="space-y-3">
              {applications.map((a) => (
                <div
                  key={a.id}
                  className="rounded-2xl bg-black/50 border border-white/10 p-4 flex flex-wrap items-center justify-between gap-3"
                >
                  <div>
                    <div className="text-base font-semibold text-white">{a.service_title}</div>
                    <div className="text-sm text-zinc-400">
                      {a.city}, {a.country_name}
                    </div>
                  </div>
                  <span
                    className={`px-3 py-1 rounded-full font-bold uppercase text-xs ${
                      a.status === 'approved'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : a.status === 'rejected'
                        ? 'bg-rose-500/20 text-rose-300'
                        : 'bg-amber-500/20 text-amber-300'
                    }`}
                  >
                    {a.status}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
