'use client';

import React, { useState, useMemo } from 'react';
import { Upload, Loader2, CheckCircle2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { supabase } from '@/utils/supabase';
import { authFetch } from '@/utils/authFetch';
import { compressImageFile } from '@/utils/imageCompress';
import { HumanVerifyWidget, HumanVerifyResult } from '@/components/HumanVerifyWidget';
import { useCurrency } from '@/components/CurrencyProvider';
import {
  PRO_PAYOUT_METHODS,
  getServiceMonthlyPayUsd,
  type ProPayoutMethod,
} from '@/lib/pillar4/proSalaries';

interface ProviderApplicationFormProps {
  services: any[];
  countries: any[];
  initialServiceSlug?: string;
  initialCountryCode?: string;
  user: any;
  onRequireAuth: () => void;
  onSuccess: () => void;
}

export function ProviderApplicationForm({
  services,
  countries,
  initialServiceSlug,
  initialCountryCode = 'GH',
  user,
  onRequireAuth,
  onSuccess,
}: ProviderApplicationFormProps) {
  const { formatFromUsd } = useCurrency();
  const [serviceSlug, setServiceSlug] = useState(initialServiceSlug || services[0]?.slug || 'web-app-dev');
  const [preferredPayoutMethod, setPreferredPayoutMethod] = useState<ProPayoutMethod>('Mobile Money');
  const [fullName, setFullName] = useState(user?.user_metadata?.full_name || '');
  const [email, setEmail] = useState(user?.email || '');
  const [phoneWhatsapp, setPhoneWhatsapp] = useState('');
  const [gender, setGender] = useState<'female' | 'male' | 'other'>('female');
  const [countryCode, setCountryCode] = useState(initialCountryCode);
  const [city, setCity] = useState('');
  const [yearsExperience, setYearsExperience] = useState('3');
  const [bio, setBio] = useState('');
  const [portfolioUrl, setPortfolioUrl] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [humanCheck, setHumanCheck] = useState<HumanVerifyResult>({
    verified: false,
    passToken: null,
    turnstileToken: null,
    honeypot: '',
  });
  const [resetSignal, setResetSignal] = useState(0);

  const activeService = useMemo(
    () => services.find((s) => s.slug === serviceSlug) || services[0],
    [services, serviceSlug]
  );

  const activePay = useMemo(() => getServiceMonthlyPayUsd(activeService), [activeService]);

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
      onRequireAuth();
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
      toast.error('Photo upload failed — you can still submit with a portfolio link.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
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
          expected_monthly_pay_usd: `$${activePay.minUsd.toLocaleString('en-US')} - $${activePay.maxUsd.toLocaleString('en-US')} USD/month`,
          preferred_payout_method: preferredPayoutMethod,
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
      setDone(true);
      toast.success('Application sent! Check your email for confirmation.');
      onSuccess();
    } catch (err: any) {
      toast.error(err?.message || 'Submission failed.');
    } finally {
      setSubmitting(false);
    }
  };

  if (done) {
    return (
      <div className="rounded-3xl border border-emerald-500/40 bg-emerald-950/20 p-10 text-center space-y-3">
        <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto" />
        <h3 className="text-2xl font-black text-white">Application Received!</h3>
        <p className="text-sm text-zinc-300 max-w-md mx-auto">
          Our HorPal vetting team has received your specialist application for <strong className="text-[#F6E3A1]">{activeService?.title}</strong>. You will be emailed once approved!
        </p>
        <button
          type="button"
          onClick={() => {
            setDone(false);
            setAnswers({});
          }}
          className="px-6 py-2.5 rounded-xl bg-white/10 text-xs font-bold text-white cursor-pointer"
        >
          Apply for Another Service
        </button>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-3xl border border-[#E8BD54]/30 bg-[#0B0B12] p-5 sm:p-8 space-y-5"
    >
      <div>
        <span className="text-[11px] font-black uppercase tracking-widest text-[#E8BD54]">
          Apply Worldwide • Any Country Allowed
        </span>
        <h2 className="text-2xl font-black text-white mt-1">Become a Verified HorPal Specialist</h2>
        <p className="text-xs text-zinc-400 mt-1">
          Questions below adapt dynamically to the exact craft you choose. Every pro is personally vetted by HorPal.
        </p>
      </div>

      {/* Service Selection */}
      <div>
        <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1.5">
          Which Service Are You Applying For? *
        </label>
        <select
          value={serviceSlug}
          onChange={(e) => {
            setServiceSlug(e.target.value);
            setAnswers({});
          }}
          className="w-full rounded-xl bg-black/70 border border-[#E8BD54]/40 px-3.5 py-3 text-sm text-white font-bold outline-none"
        >
          <optgroup label="Remote Digital Services (Worldwide)">
            {services.filter((s) => s.track === 'digital').map((s) => {
              const p = getServiceMonthlyPayUsd(s);
              return (
                <option key={s.slug} value={s.slug} className="bg-[#0B0B12]">
                  {s.title} — {formatFromUsd(p.minUsd, { roundWhole: true })} – {formatFromUsd(p.maxUsd, { roundWhole: true })} / mo
                </option>
              );
            })}
          </optgroup>
          <optgroup label="In-Person / Local Services">
            {services.filter((s) => s.track === 'in_person').map((s) => {
              const p = getServiceMonthlyPayUsd(s);
              return (
                <option key={s.slug} value={s.slug} className="bg-[#0B0B12]">
                  {s.title} — {formatFromUsd(p.minUsd, { roundWhole: true })} – {formatFromUsd(p.maxUsd, { roundWhole: true })} / mo
                </option>
              );
            })}
          </optgroup>
        </select>
        <div className="mt-2 rounded-xl border border-emerald-400/35 bg-emerald-950/25 px-3.5 py-2 text-xs font-bold text-emerald-300">
          Estimated Monthly Pay: {formatFromUsd(activePay.minUsd, { roundWhole: true })} – {formatFromUsd(activePay.maxUsd, { roundWhole: true })} / month
        </div>
      </div>

      <div>
        <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1.5">
          Preferred Payout Method *
        </label>
        <select
          value={preferredPayoutMethod}
          onChange={(e) => setPreferredPayoutMethod(e.target.value as ProPayoutMethod)}
          className="w-full rounded-xl bg-black/70 border border-white/15 px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#E8BD54]"
        >
          {PRO_PAYOUT_METHODS.map((method) => (
            <option key={method} value={method} className="bg-[#0B0B12]">
              {method}
            </option>
          ))}
        </select>
      </div>

      {/* Common Fields */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <input
          type="text"
          required
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          placeholder="Full Name *"
          className="rounded-xl bg-black/70 border border-white/15 px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#E8BD54]"
        />
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Email Address *"
          className="rounded-xl bg-black/70 border border-white/15 px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#E8BD54]"
        />
        <input
          type="tel"
          required
          value={phoneWhatsapp}
          onChange={(e) => setPhoneWhatsapp(e.target.value)}
          placeholder="WhatsApp Phone (+233...) *"
          className="rounded-xl bg-black/70 border border-white/15 px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#E8BD54]"
        />
        <select
          value={gender}
          onChange={(e) => setGender(e.target.value as any)}
          className="rounded-xl bg-black/70 border border-white/15 px-3.5 py-2.5 text-sm text-white outline-none"
        >
          <option value="female" className="bg-[#0B0B12]">Gender: Female</option>
          <option value="male" className="bg-[#0B0B12]">Gender: Male</option>
          <option value="other" className="bg-[#0B0B12]">Gender: Other / Prefer Not to Say</option>
        </select>
        <select
          value={countryCode}
          onChange={(e) => setCountryCode(e.target.value)}
          className="rounded-xl bg-black/70 border border-white/15 px-3.5 py-2.5 text-sm text-white outline-none"
        >
          {countries.map((c) => (
            <option key={c.country_code} value={c.country_code} className="bg-[#0B0B12]">
              {c.flag_emoji} {c.country_name}
            </option>
          ))}
        </select>
        <div className="grid grid-cols-2 gap-2">
          <input
            type="text"
            required
            value={city}
            onChange={(e) => setCity(e.target.value)}
            placeholder="City *"
            className="rounded-xl bg-black/70 border border-white/15 px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#E8BD54]"
          />
          <input
            type="number"
            min={0}
            max={50}
            value={yearsExperience}
            onChange={(e) => setYearsExperience(e.target.value)}
            placeholder="Years Exp"
            className="rounded-xl bg-black/70 border border-white/15 px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#E8BD54]"
          />
        </div>
      </div>

      {/* Bio & Portfolio */}
      <textarea
        rows={3}
        required
        minLength={15}
        value={bio}
        onChange={(e) => setBio(e.target.value)}
        placeholder="Tell clients why you're exceptional at this craft (15+ characters) *"
        className="w-full rounded-xl bg-black/70 border border-white/15 px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#E8BD54]"
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-center">
        <input
          type="url"
          value={portfolioUrl}
          onChange={(e) => setPortfolioUrl(e.target.value)}
          placeholder="Portfolio / ID / Certificate URL (optional)"
          className="rounded-xl bg-black/70 border border-white/15 px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#E8BD54]"
        />
        <label className="flex items-center justify-between gap-2 rounded-xl border border-dashed border-[#E8BD54]/40 bg-black/40 px-3.5 py-2.5 text-xs text-zinc-300 cursor-pointer">
          <span className="truncate">
            {uploadingPhoto ? 'Compressing & uploading...' : avatarUrl ? '✅ Photo Ready' : 'Upload Profile Photo (WebP)'}
          </span>
          <Upload className="w-4 h-4 text-[#E8BD54] shrink-0" />
          <input
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={(e) => void handlePhotoUpload(e.target.files?.[0] || null)}
          />
        </label>
      </div>

      {/* Dynamic Service-Specific Questions */}
      {schemaQuestions.length > 0 && (
        <div className="rounded-2xl border border-[#E8BD54]/25 bg-black/40 p-4 sm:p-5 space-y-3.5">
          <div className="text-xs font-black uppercase tracking-wider text-[#F6E3A1]">
            {activeService?.title} — Craft-Specific Questions
          </div>
          {schemaQuestions.map((q) => (
            <div key={q.key}>
              <label className="block text-[11px] font-bold text-zinc-300 mb-1">
                {q.label} {q.required ? '*' : ''}
              </label>
              {q.type === 'textarea' ? (
                <textarea
                  rows={2}
                  required={Boolean(q.required)}
                  value={answers[q.key] || ''}
                  onChange={(e) => setAnswers((prev) => ({ ...prev, [q.key]: e.target.value }))}
                  placeholder={q.placeholder || ''}
                  className="w-full rounded-xl bg-black/70 border border-white/15 px-3.5 py-2 text-sm text-white outline-none focus:border-[#E8BD54]"
                />
              ) : q.type === 'select' ? (
                <select
                  required={Boolean(q.required)}
                  value={answers[q.key] || ''}
                  onChange={(e) => setAnswers((prev) => ({ ...prev, [q.key]: e.target.value }))}
                  className="w-full rounded-xl bg-black/70 border border-white/15 px-3.5 py-2.5 text-sm text-white outline-none"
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
                  className="w-full rounded-xl bg-black/70 border border-white/15 px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#E8BD54]"
                />
              )}
            </div>
          ))}
        </div>
      )}

      <HumanVerifyWidget
        action="p4_application"
        email={email || user?.email || ''}
        resetSignal={resetSignal}
        onChange={setHumanCheck}
      />

      <button
        type="submit"
        disabled={submitting || !humanCheck.verified}
        className="w-full py-4 rounded-2xl bg-gradient-to-r from-[#F6E3A1] via-[#E8BD54] to-[#A8741A] text-black font-black text-sm shadow-[0_0_24px_rgba(232,189,84,0.35)] cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
      >
        {submitting ? (
          <><Loader2 className="w-4 h-4 animate-spin" /> Submitting Application...</>
        ) : !user ? (
          'Sign In With Google to Apply'
        ) : (
          'Submit Specialist Application →'
        )}
      </button>
    </form>
  );
}
