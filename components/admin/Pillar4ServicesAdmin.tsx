'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  RefreshCw,
  Database,
  CheckCircle2,
  XCircle,
  Plus,
  Search,
  Globe,
  Phone,
  Send,
  ShieldAlert,
  DollarSign,
  Users,
  Briefcase,
  Package,
  ClipboardList,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { authFetch } from '@/utils/authFetch';
import { useCurrency } from '@/components/CurrencyProvider';

type SubTab = 'applications' | 'workers' | 'orders' | 'countries' | 'pricing' | 'users';

const ALL_BADGES = ['ID Verified', 'Top Rated', 'HorPal Certified', 'Founding Pro'];

export function Pillar4ServicesAdmin({ onBadgeUpdate }: { onBadgeUpdate?: (pendingApps: number, paidOrders: number) => void }) {
  const { formatFromGhs, formatGhs } = useCurrency();
  const [subTab, setSubTab] = useState<SubTab>('applications');
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);

  const [applications, setApplications] = useState<any[]>([]);
  const [providers, setProviders] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [countries, setCountries] = useState<any[]>([]);
  const [services, setServices] = useState<any[]>([]);
  const [bundles, setBundles] = useState<any[]>([]);
  const [promoCodes, setPromoCodes] = useState<any[]>([]);
  const [quotes, setQuotes] = useState<any[]>([]);
  const [p4Users, setP4Users] = useState<any[]>([]);

  const [countryQuery, setCountryQuery] = useState('');
  const [workerQuery, setWorkerQuery] = useState('');

  // Approve modal state
  const [approveApp, setApproveApp] = useState<any | null>(null);
  const [approveSlugs, setApproveSlugs] = useState<string[]>([]);
  const [approveBadges, setApproveBadges] = useState<string[]>(['ID Verified', 'HorPal Certified']);

  // Manual provider modal
  const [showAddPro, setShowAddPro] = useState(false);
  const [newPro, setNewPro] = useState({
    full_name: '',
    display_title: '',
    gender: 'female',
    country_code: 'GH',
    country_name: 'Ghana',
    city: 'Accra',
    phone_whatsapp: '',
    email: '',
    service_slugs: ['web-app-dev'],
    bio: '',
  });

  // Promo form
  const [promoCode, setPromoCode] = useState('');
  const [promoPct, setPromoPct] = useState('10');
  const [promoMax, setPromoMax] = useState('500');

  // Chat reply
  const [replyOrderId, setReplyOrderId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/admin/pillar4/overview');
      const data = await res.json();
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Load failed');
      setApplications(data.applications || []);
      setProviders(data.providers || []);
      setOrders(data.orders || []);
      setCountries(data.countries || []);
      setServices(data.services || []);
      setBundles(data.bundles || []);
      setPromoCodes(data.promoCodes || []);
      setQuotes(data.quotes || []);
      setP4Users(data.users || []);

      const pendingApps = (data.applications || []).filter((a: any) => a.status === 'pending').length;
      const actionableOrders = (data.orders || []).filter(
        (o: any) => o.payment_status === 'paid' && !['completed', 'cancelled', 'refunded'].includes(o.fulfillment_status)
      ).length;
      onBadgeUpdate?.(pendingApps, actionableOrders);
    } catch (err: any) {
      toast.error(err?.message || 'Could not load Pillar 4 Admin data.');
    } finally {
      setLoading(false);
    }
  }, [onBadgeUpdate]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const adminAction = async (payload: Record<string, any>, successMsg?: string) => {
    const res = await authFetch('/api/admin/pillar4/action', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data?.success) {
      toast.error(data?.error || 'Action failed.');
      return false;
    }
    if (successMsg) toast.success(successMsg);
    await loadOverview();
    return true;
  };

  const handleSeed = async () => {
    setSeeding(true);
    try {
      const res = await authFetch('/api/admin/pillar4/seed-services', { method: 'POST' });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Seed failed.');
      toast.success(
        `Seeded ${data.summary.servicesCount} services, ${data.summary.bundlesCount} bundles & ${data.summary.countriesTotal} countries (${data.summary.countriesLiveInPerson} Live / ${data.summary.countriesExpanding} Soon)!`
      );
      await loadOverview();
    } catch (err: any) {
      toast.error(err?.message || 'Seed error.');
    } finally {
      setSeeding(false);
    }
  };

  const handleSendAdminChat = async (orderId: string) => {
    if (!replyText.trim()) return;
    const res = await authFetch(`/api/pillar4/orders/${orderId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ body: replyText.trim() }),
    });
    const data = await res.json();
    if (res.ok && data?.success) {
      toast.success('Message sent to client order chat!');
      setReplyText('');
      setReplyOrderId(null);
    } else {
      toast.error(data?.error || 'Failed to send.');
    }
  };

  const pendingAppsCount = applications.filter((a) => a.status === 'pending').length;
  const paidOrdersCount = orders.filter(
    (o) => o.payment_status === 'paid' && !['completed', 'cancelled', 'refunded'].includes(o.fulfillment_status)
  ).length;

  const filteredCountries = useMemo(() => {
    const q = countryQuery.trim().toLowerCase();
    if (!q) return countries;
    return countries.filter(
      (c) => c.country_name.toLowerCase().includes(q) || c.country_code.toLowerCase().includes(q)
    );
  }, [countries, countryQuery]);

  const filteredWorkers = useMemo(() => {
    const q = workerQuery.trim().toLowerCase();
    if (!q) return providers;
    return providers.filter(
      (p) =>
        p.full_name?.toLowerCase().includes(q) ||
        p.country_name?.toLowerCase().includes(q) ||
        p.city?.toLowerCase().includes(q) ||
        (p.service_slugs || []).join(' ').toLowerCase().includes(q)
    );
  }, [providers, workerQuery]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="rounded-3xl border border-[#E8BD54]/35 bg-gradient-to-r from-[#161309] via-[#0B0B12] to-[#081214] p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="text-[10px] font-black uppercase tracking-widest text-[#E8BD54]">
            Strictly Isolated Pillar 4 Command Deck
          </span>
          <h2 className="text-2xl font-black text-white mt-0.5">HorPal Services Marketplace Admin</h2>
          <p className="text-xs text-zinc-400">
            Zero mixing with Pillars 1, 2, or 3. All {p4Users.length} Pillar 4 users, {providers.length} vetted pros, and {orders.length} bookings are isolated here.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={seeding}
            onClick={() => void handleSeed()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#E8BD54] text-black font-black text-xs cursor-pointer disabled:opacity-50"
          >
            <Database className="w-3.5 h-3.5" />
            {seeding ? 'Seeding...' : '1-Tap Seed 21 Services & 195 Countries'}
          </button>
          <button
            type="button"
            onClick={() => void loadOverview()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 text-white font-bold text-xs cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* 6 Isolated Sub-Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {[
          { id: 'applications', label: 'Pro Applications', icon: ClipboardList, badge: pendingAppsCount },
          { id: 'workers', label: 'Approved Workers', icon: Briefcase, badge: providers.length },
          { id: 'orders', label: 'Paid Orders & Dispatch', icon: Package, badge: paidOrdersCount },
          { id: 'countries', label: 'Country Switchboard', icon: Globe, badge: countries.length },
          { id: 'pricing', label: 'Pricing, Bundles & Promos', icon: DollarSign },
          { id: 'users', label: 'Pillar 4 Users (Isolated)', icon: Users, badge: p4Users.length },
        ].map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id as SubTab)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap border cursor-pointer transition ${
                active
                  ? 'bg-[#E8BD54]/20 border-[#E8BD54]/60 text-[#F6E3A1]'
                  : 'bg-[#0B0B12] border-white/10 text-zinc-400 hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
              {typeof t.badge === 'number' && t.badge > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-[#E8BD54] text-black text-[10px] font-black">
                  {t.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* 1. PRO APPLICATIONS */}
      {subTab === 'applications' && (
        <div className="space-y-3">
          {applications.length === 0 ? (
            <div className="rounded-2xl border border-white/10 bg-[#0B0B12] p-8 text-center text-xs text-zinc-400">
              No specialist applications yet.
            </div>
          ) : (
            applications.map((app) => {
              const waDigits = String(app.phone_whatsapp || '').replace(/[^\d]/g, '');
              return (
                <div key={app.id} className="rounded-2xl border border-white/10 bg-[#0B0B12] p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-black text-white text-base">{app.full_name}</span>
                        <span className="px-2 py-0.5 rounded-full bg-white/10 text-[10px] font-bold text-[#F6E3A1]">
                          {app.service_title}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                          app.status === 'approved' ? 'bg-emerald-500/20 text-emerald-300' : app.status === 'rejected' ? 'bg-rose-500/20 text-rose-300' : 'bg-amber-500/20 text-amber-300'
                        }`}>{app.status}</span>
                      </div>
                      <div className="text-xs text-zinc-400 mt-0.5">
                        {app.email} • {app.gender} • {app.city}, {app.country_name} • {app.years_experience} yrs exp
                      </div>
                      {(app.expected_monthly_pay_usd || app.preferred_payout_method) && (
                        <div className="flex flex-wrap items-center gap-1.5 mt-2">
                          {app.expected_monthly_pay_usd && (
                            <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-[10px] font-bold text-emerald-300">
                              💵 {app.expected_monthly_pay_usd}
                            </span>
                          )}
                          {app.preferred_payout_method && (
                            <span className="px-2.5 py-0.5 rounded-full bg-[#E8BD54]/15 border border-[#E8BD54]/35 text-[10px] font-bold text-[#F6E3A1]">
                              🏦 Payout: {app.preferred_payout_method}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                    {waDigits && (
                      <a href={`https://wa.me/${waDigits}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 text-xs font-bold">
                        <Phone className="w-3 h-3" /> {app.phone_whatsapp}
                      </a>
                    )}
                  </div>
                  <p className="text-xs text-zinc-200 bg-black/40 p-3 rounded-xl">{app.bio}</p>
                  {app.service_specific_answers && Object.keys(app.service_specific_answers).length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      {Object.entries(app.service_specific_answers).map(([k, v]) => (
                        <div key={k} className="bg-black/30 rounded-lg p-2.5 border border-white/5">
                          <div className="text-[10px] uppercase text-zinc-500">{k.replace(/_/g, ' ')}</div>
                          <div className="text-zinc-200 font-medium">{String(v)}</div>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2 pt-1">
                    {app.portfolio_or_id_url && (
                      <a href={app.portfolio_or_id_url} target="_blank" rel="noreferrer" className="px-3 py-1.5 rounded-lg bg-white/10 text-xs font-bold text-[#F6E3A1]">
                        View Portfolio / ID →
                      </a>
                    )}
                    {app.status === 'pending' && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setApproveApp(app);
                            setApproveSlugs([app.service_slug]);
                            setApproveBadges(['ID Verified', 'HorPal Certified']);
                          }}
                          className="inline-flex items-center gap-1 px-4 py-1.5 rounded-lg bg-emerald-500 text-black font-black text-xs cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Approve &amp; Add to Service
                        </button>
                        <button
                          type="button"
                          onClick={() => void adminAction({ action: 'REJECT_APPLICATION', application_id: app.id }, 'Application rejected.')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-500/20 text-rose-300 font-bold text-xs cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" /> Reject
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* 2. APPROVED WORKERS */}
      {subTab === 'workers' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={workerQuery}
                onChange={(e) => setWorkerQuery(e.target.value)}
                placeholder="Search specialists by name, country, service..."
                className="w-full rounded-xl bg-black/60 border border-white/10 pl-9 pr-3 py-2 text-xs text-white outline-none"
              />
            </div>
            <button
              type="button"
              onClick={() => setShowAddPro(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#E8BD54] text-black font-black text-xs cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add Specialist Manually
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filteredWorkers.map((p) => (
              <div key={p.id} className="rounded-2xl border border-white/10 bg-[#0B0B12] p-4 flex items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="font-black text-white text-sm">{p.full_name} <span className="text-[11px] font-normal text-zinc-400">({p.gender})</span></div>
                  <div className="text-xs text-[#F6E3A1]">{p.city}, {p.country_name} • ★ {Number(p.rating_avg || 5).toFixed(1)} • {p.completed_jobs} jobs</div>
                  <div className="flex flex-wrap gap-1">
                    {(p.service_slugs || []).map((s: string) => (
                      <span key={s} className="px-2 py-0.5 rounded bg-white/10 text-[10px] text-zinc-200">{s}</span>
                    ))}
                  </div>
                  <div className="text-[11px] text-emerald-300">{p.phone_whatsapp}</div>
                </div>
                <button
                  type="button"
                  onClick={() => void adminAction({ action: 'TOGGLE_PROVIDER', provider_id: p.id, is_available: !p.is_available }, 'Availability updated.')}
                  className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase cursor-pointer ${
                    p.is_available ? 'bg-emerald-500/20 text-emerald-300' : 'bg-zinc-700 text-zinc-300'
                  }`}
                >
                  {p.is_available ? 'Available' : 'Paused'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 3. PAID ORDERS & DISPATCH */}
      {subTab === 'orders' && (
        <div className="space-y-3">
          {orders.length === 0 ? (
            <div className="rounded-2xl border border-white/10 bg-[#0B0B12] p-8 text-center text-xs text-zinc-400">No service orders yet.</div>
          ) : (
            orders.map((o) => {
              const matchingPros = [...providers].sort((a, b) => {
                const aMatch = (a.service_slugs || []).includes(o.service_slug) ? 2 : 0;
                const bMatch = (b.service_slugs || []).includes(o.service_slug) ? 2 : 0;
                const aLoc = a.country_code === o.service_country_code ? 1 : 0;
                const bLoc = b.country_code === o.service_country_code ? 1 : 0;
                return bMatch + bLoc - (aMatch + aLoc);
              });
              const assigned = providers.find((p) => p.id === o.assigned_provider_id);
              const assignedWa = assigned?.phone_whatsapp ? String(assigned.phone_whatsapp).replace(/[^\d]/g, '') : '';

              const displayAddress = o.exact_address || o.street_address || '';
              const displayLandmark = o.landmark_notes || o.digital_address_or_landmark || '';
              const displayDate = o.preferred_start_date || o.preferred_date || '';
              const displayWindow = o.preferred_time_window || o.preferred_time_slot || '';
              const prefs = o.match_preferences && typeof o.match_preferences === 'object' ? o.match_preferences : {};
              const prefTags: string[] = [];
              if (prefs.preferred_gender || o.preferred_gender) prefTags.push(`Gender: ${prefs.preferred_gender || o.preferred_gender}`);
              if (prefs.preferred_age_range) prefTags.push(`Age: ${prefs.preferred_age_range}`);
              if (prefs.service_arrangement_label) prefTags.push(String(prefs.service_arrangement_label));
              if (prefs.experience_level) prefTags.push(`Exp: ${prefs.experience_level}`);
              if (prefs.property_type) prefTags.push(String(prefs.property_type));
              if (prefs.turnaround_speed) prefTags.push(String(prefs.turnaround_speed));
              if (Array.isArray(prefs.preferred_languages) && prefs.preferred_languages.length > 0) {
                prefTags.push(`Lang: ${prefs.preferred_languages.join(', ')}`);
              }
              if (Array.isArray(prefs.special_duties) && prefs.special_duties.length > 0) {
                prefTags.push(`Duties: ${prefs.special_duties.join(', ')}`);
              }
              const addonsArr: any[] = Array.isArray(o.selected_addons) ? o.selected_addons : [];

              return (
                <div key={o.id} className="rounded-2xl border border-white/10 bg-[#0B0B12] p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-black text-[#F6E3A1]">{o.order_code}</span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${o.payment_status === 'paid' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'}`}>{o.payment_status}</span>
                        <span className="px-2 py-0.5 rounded-full bg-white/10 text-[10px] font-bold uppercase text-white">{o.fulfillment_status}</span>
                        {o.match_score && (
                          <span className="px-2 py-0.5 rounded-full bg-[#E8BD54]/15 border border-[#E8BD54]/30 text-[10px] font-black text-[#F6E3A1]">
                            {o.match_score}% Match
                          </span>
                        )}
                        {o.details_completed && (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 text-[10px] font-bold">
                            Dispatch Ready
                          </span>
                        )}
                        {o.rematch_requested && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/25 text-rose-300 text-[10px] font-black">
                            <ShieldAlert className="w-3 h-3" /> RE-MATCH: {o.rematch_reason}
                          </span>
                        )}
                      </div>
                      <div className="font-black text-white text-base">{o.service_title} ({o.package_tier.toUpperCase()})</div>
                      <div className="text-xs text-zinc-400">
                        Client: <strong className="text-zinc-200">{o.customer_name || o.customer_email}</strong> ({o.customer_email}) • Contact: <strong className="text-emerald-300">{o.contact_phone_whatsapp || 'Pending intake'}</strong> • {o.service_city || 'Remote'}, {o.service_country_name || 'Worldwide'}
                      </div>

                      {/* Preference Chips */}
                      {prefTags.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {prefTags.map((tag, idx) => (
                            <span key={idx} className="px-2 py-0.5 rounded-md bg-[#E8BD54]/12 border border-[#E8BD54]/30 text-[10px] font-bold text-[#F6E3A1]">
                              {tag}
                            </span>
                          ))}
                        </div>
                      )}

                      {/* Selected Add-Ons */}
                      {addonsArr.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                          {addonsArr.map((ad, idx) => (
                            <span key={idx} className="px-2 py-0.5 rounded-md bg-emerald-500/12 border border-emerald-400/25 text-[10px] font-semibold text-emerald-300">
                              + {ad.label || ad.id} ({formatGhs(Number(ad.price_ghs || 0))})
                            </span>
                          ))}
                        </div>
                      )}

                      {displayAddress && (
                        <div className="text-xs text-zinc-200 pt-1">
                          📍 <strong>{displayAddress}</strong>
                          {displayLandmark ? <span className="text-zinc-400"> ({displayLandmark})</span> : null}
                        </div>
                      )}
                      {displayDate && (
                        <div className="text-xs text-sky-300">
                          🗓 Start: <strong>{displayDate}</strong> {displayWindow ? `• ${displayWindow}` : ''}
                        </div>
                      )}
                      {o.emergency_contact && (
                        <div className="text-[11px] text-zinc-400">
                          Emergency / Gate Contact: {o.emergency_contact}
                        </div>
                      )}
                      {(prefs.custom_brief || o.project_notes) && (
                        <div className="text-[11px] text-zinc-300 bg-black/40 border border-white/5 rounded-lg px-2.5 py-1.5 mt-1">
                          Note: {prefs.custom_brief || o.project_notes}
                        </div>
                      )}
                      {o.is_gift_or_family_booking && (
                        <div className="text-xs text-[#F6E3A1] mt-0.5">🎁 Gift For: {o.recipient_name} — {o.recipient_phone}</div>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-lg font-black text-[#F6E3A1]">{formatFromGhs(o.total_ghs)}</div>
                      <div className="text-[11px] text-zinc-500">{formatGhs(o.total_ghs)}</div>
                      <div className="text-[11px] font-mono text-white bg-white/5 border border-white/10 rounded-lg px-2 py-1 mt-1.5">
                        PINs: <span className="text-[#F6E3A1] font-bold">{o.start_pin || '--'}</span> / <span className="text-emerald-300 font-bold">{o.completion_pin || '--'}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/10">
                    <select
                      defaultValue={o.assigned_provider_id || ''}
                      onChange={(e) => {
                        if (e.target.value) {
                          void adminAction({ action: 'ASSIGN_ORDER_PROVIDER', order_id: o.id, provider_id: e.target.value }, 'Specialist assigned & customer notified!');
                        }
                      }}
                      className="rounded-xl bg-black/70 border border-white/15 px-3 py-2 text-xs text-white outline-none"
                    >
                      <option value="" className="bg-[#0B0B12]">Assign Approved Specialist...</option>
                      {matchingPros.map((p) => (
                        <option key={p.id} value={p.id} className="bg-[#0B0B12]">
                          {p.full_name} ({p.gender}, {p.country_code})
                        </option>
                      ))}
                    </select>

                    <select
                      value={o.fulfillment_status}
                      onChange={(e) => void adminAction({ action: 'UPDATE_ORDER_STATUS', order_id: o.id, fulfillment_status: e.target.value }, 'Order status updated.')}
                      className="rounded-xl bg-black/70 border border-white/15 px-3 py-2 text-xs text-white outline-none"
                    >
                      {['awaiting_payment', 'awaiting_intake', 'matching_pro', 'pro_assigned', 'in_progress', 'completed', 'cancelled', 'refunded'].map((s) => (
                        <option key={s} value={s} className="bg-[#0B0B12]">{s}</option>
                      ))}
                    </select>

                    {assignedWa && (
                      <a
                        href={`https://wa.me/${assignedWa}?text=${encodeURIComponent(`HorPal Dispatch Brief\nOrder: ${o.order_code}\nService: ${o.service_title}\nClient: ${o.contact_phone_whatsapp || o.customer_email}\nAddress: ${o.street_address || 'Remote'}\nStart PIN: ${o.start_pin}`)}`}
                        target="_blank"
                        rel="noreferrer"
                        className="px-3 py-2 rounded-xl bg-emerald-500 text-black font-black text-xs"
                      >
                        Dispatch Brief on WhatsApp
                      </a>
                    )}

                    <button
                      type="button"
                      onClick={() => setReplyOrderId(replyOrderId === o.id ? null : o.id)}
                      className="px-3 py-2 rounded-xl bg-white/10 text-xs font-bold text-white cursor-pointer"
                    >
                      Chat Reply
                    </button>
                  </div>

                  {replyOrderId === o.id && (
                    <div className="flex gap-2 pt-2">
                      <input
                        value={replyText}
                        onChange={(e) => setReplyText(e.target.value)}
                        placeholder="Write message to client order chat..."
                        className="flex-1 rounded-xl bg-black/70 border border-white/15 px-3 py-2 text-xs text-white outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => void handleSendAdminChat(o.id)}
                        className="px-4 py-2 rounded-xl bg-[#E8BD54] text-black font-black text-xs inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Send className="w-3 h-3" /> Send
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* 4. COUNTRY SWITCHBOARD */}
      {subTab === 'countries' && (
        <div className="space-y-4">
          <div className="relative max-w-md">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={countryQuery}
              onChange={(e) => setCountryQuery(e.target.value)}
              placeholder="Search ~195 countries..."
              className="w-full rounded-xl bg-black/60 border border-white/10 pl-9 pr-3 py-2.5 text-xs text-white outline-none"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-[540px] overflow-y-auto pr-1">
            {filteredCountries.map((c) => {
              const workerCount = providers.filter((p) => p.country_code === c.country_code).length;
              return (
                <div key={c.country_code} className="rounded-xl border border-white/10 bg-[#0B0B12] px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-white truncate">{c.flag_emoji} {c.country_name}</div>
                    <div className="text-[10px] text-zinc-500">{workerCount} pros • {c.waitlist_count || 0} waitlist</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void adminAction({ action: 'TOGGLE_COUNTRY', country_code: c.country_code, in_person_available: !c.in_person_available }, `${c.country_name} flipped!`)}
                    className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase cursor-pointer shrink-0 ${
                      c.in_person_available ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40' : 'bg-amber-500/15 text-amber-300 border border-amber-400/30'
                    }`}
                  >
                    {c.in_person_available ? 'LIVE' : 'Soon'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 5. PRICING, BUNDLES & PROMOS */}
      {subTab === 'pricing' && (
        <div className="space-y-6">
          <div className="space-y-2.5">
            <h3 className="text-sm font-black uppercase tracking-wider text-[#F6E3A1]">16 Services (GHS Authoritative)</h3>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {services.map((s) => (
                <ServicePriceRow key={s.slug} service={s} onSave={(patch) => void adminAction({ action: 'UPDATE_SERVICE_PRICE', slug: s.slug, ...patch }, `${s.title} updated!`)} />
              ))}
            </div>
          </div>

          <div className="space-y-2.5">
            <h3 className="text-sm font-black uppercase tracking-wider text-[#F6E3A1]">3 Power Bundles</h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {bundles.map((b) => (
                <div key={b.slug} className="rounded-xl border border-white/10 bg-[#0B0B12] p-4 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-white truncate">{b.title}</div>
                    <div className="text-[11px] text-[#F6E3A1]">{formatGhs(b.bundle_price_ghs)} ({formatFromGhs(b.bundle_price_ghs)})</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-[#0B0B12] p-5 space-y-3">
            <h3 className="text-sm font-black uppercase tracking-wider text-[#F6E3A1]">Promo Codes</h3>
            <div className="flex flex-wrap gap-2">
              <input value={promoCode} onChange={(e) => setPromoCode(e.target.value.toUpperCase())} placeholder="CODE (e.g. LAUNCH20)" className="rounded-xl bg-black/60 border border-white/15 px-3 py-2 text-xs text-white uppercase outline-none" />
              <input type="number" value={promoPct} onChange={(e) => setPromoPct(e.target.value)} placeholder="% off" className="w-20 rounded-xl bg-black/60 border border-white/15 px-3 py-2 text-xs text-white outline-none" />
              <input type="number" value={promoMax} onChange={(e) => setPromoMax(e.target.value)} placeholder="Max uses" className="w-28 rounded-xl bg-black/60 border border-white/15 px-3 py-2 text-xs text-white outline-none" />
              <button
                type="button"
                onClick={async () => {
                  const ok = await adminAction({ action: 'UPSERT_PROMO', code: promoCode, discount_percent: Number(promoPct), max_uses: Number(promoMax), is_active: true }, 'Promo code saved!');
                  if (ok) setPromoCode('');
                }}
                className="px-4 py-2 rounded-xl bg-[#E8BD54] text-black font-black text-xs cursor-pointer"
              >
                Save Promo
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {promoCodes.map((p) => (
                <span key={p.code} className="px-3 py-1 rounded-full bg-white/10 text-xs font-bold text-white">
                  {p.code}: -{p.discount_percent}% ({p.current_uses || 0}/{p.max_uses || '∞'})
                </span>
              ))}
            </div>
          </div>

          {quotes.length > 0 && (
            <div className="rounded-2xl border border-white/10 bg-[#0B0B12] p-5 space-y-2">
              <h3 className="text-sm font-black uppercase tracking-wider text-[#F6E3A1]">Custom Corporate / VIP Quotes ({quotes.length})</h3>
              {quotes.map((q) => (
                <div key={q.id} className="p-3 rounded-xl bg-black/40 border border-white/5 text-xs">
                  <div className="font-bold text-white">{q.full_name} ({q.email}) • {q.phone_whatsapp} • {q.budget_range}</div>
                  <div className="text-zinc-400 mt-0.5">{q.service_summary}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 6. PILLAR 4 USERS (STRICTLY ISOLATED) */}
      {subTab === 'users' && (
        <div className="space-y-2.5">
          {p4Users.length === 0 ? (
            <div className="rounded-2xl border border-white/10 bg-[#0B0B12] p-8 text-center text-xs text-zinc-400">No Pillar 4 users yet.</div>
          ) : (
            p4Users.map((u) => {
              const userOrders = orders.filter((o) => o.customer_id === u.user_id).length;
              return (
                <div key={u.user_id} className="rounded-xl border border-white/10 bg-[#0B0B12] p-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="font-bold text-white text-sm">{u.full_name || u.email}</div>
                    <div className="text-xs text-zinc-400">{u.email} • {u.detected_country_name || 'Global'} • {userOrders} bookings {u.is_approved_provider ? '• ✅ Approved Pro' : ''}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void adminAction({ action: 'TOGGLE_P4_USER_SUSPEND', user_id: u.user_id, is_suspended: !u.is_suspended }, u.is_suspended ? 'User restored.' : 'User suspended.')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                      u.is_suspended ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
                    }`}
                  >
                    {u.is_suspended ? 'Unsuspend' : 'Suspend'}
                  </button>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* APPROVE APPLICATION MODAL */}
      {approveApp && (
        <div className="fixed inset-0 z-[150] bg-black/85 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl border border-[#E8BD54]/45 bg-[#0A0A12] p-6 space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="font-black text-white text-lg">Approve {approveApp.full_name}</h3>
              <button type="button" onClick={() => setApproveApp(null)} className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-white cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div>
              <label className="text-[11px] font-bold uppercase text-zinc-400 block mb-1.5">Assign Services</label>
              <div className="max-h-36 overflow-y-auto space-y-1 bg-black/40 p-2 rounded-xl">
                {services.map((s) => (
                  <label key={s.slug} className="flex items-center gap-2 text-xs text-zinc-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={approveSlugs.includes(s.slug)}
                      onChange={(e) =>
                        setApproveSlugs((prev) =>
                          e.target.checked ? [...prev, s.slug] : prev.filter((x) => x !== s.slug)
                        )
                      }
                      className="accent-[#E8BD54]"
                    />
                    {s.title}
                  </label>
                ))}
              </div>
            </div>
            <div>
              <label className="text-[11px] font-bold uppercase text-zinc-400 block mb-1.5">Trust Badges</label>
              <div className="flex flex-wrap gap-2">
                {ALL_BADGES.map((b) => (
                  <button
                    key={b}
                    type="button"
                    onClick={() =>
                      setApproveBadges((prev) =>
                        prev.includes(b) ? prev.filter((x) => x !== b) : [...prev, b]
                      )
                    }
                    className={`px-2.5 py-1 rounded-full text-[10px] font-bold border cursor-pointer ${
                      approveBadges.includes(b) ? 'bg-[#E8BD54] text-black border-[#E8BD54]' : 'border-white/15 text-zinc-300'
                    }`}
                  >
                    {b}
                  </button>
                ))}
              </div>
            </div>
            <button
              type="button"
              onClick={async () => {
                const ok = await adminAction(
                  { action: 'APPROVE_APPLICATION', application_id: approveApp.id, service_slugs: approveSlugs, badges: approveBadges },
                  `${approveApp.full_name} approved & emailed!`
                );
                if (ok) setApproveApp(null);
              }}
              className="w-full py-3 rounded-xl bg-emerald-500 text-black font-black text-sm cursor-pointer"
            >
              Publish Specialist Live →
            </button>
          </div>
        </div>
      )}

      {/* ADD PROVIDER MANUALLY MODAL */}
      {showAddPro && (
        <div className="fixed inset-0 z-[150] bg-black/85 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl border border-[#E8BD54]/45 bg-[#0A0A12] p-6 space-y-3">
            <div className="flex justify-between items-center">
              <h3 className="font-black text-white">Add Specialist Manually</h3>
              <button type="button" onClick={() => setShowAddPro(false)} className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-white cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <input value={newPro.full_name} onChange={(e) => setNewPro({ ...newPro, full_name: e.target.value })} placeholder="Full Name" className="w-full rounded-xl bg-black/70 border border-white/15 px-3 py-2 text-xs text-white" />
            <input value={newPro.display_title} onChange={(e) => setNewPro({ ...newPro, display_title: e.target.value })} placeholder="Display Title (e.g. Senior Event Photographer)" className="w-full rounded-xl bg-black/70 border border-white/15 px-3 py-2 text-xs text-white" />
            <div className="grid grid-cols-2 gap-2">
              <select value={newPro.gender} onChange={(e) => setNewPro({ ...newPro, gender: e.target.value })} className="rounded-xl bg-black/70 border border-white/15 px-3 py-2 text-xs text-white">
                <option value="female">Female</option>
                <option value="male">Male</option>
                <option value="other">Other</option>
              </select>
              <input value={newPro.phone_whatsapp} onChange={(e) => setNewPro({ ...newPro, phone_whatsapp: e.target.value })} placeholder="WhatsApp Phone" className="rounded-xl bg-black/70 border border-white/15 px-3 py-2 text-xs text-white" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input value={newPro.country_code} onChange={(e) => setNewPro({ ...newPro, country_code: e.target.value.toUpperCase() })} placeholder="Country Code (GH)" className="rounded-xl bg-black/70 border border-white/15 px-3 py-2 text-xs text-white" />
              <input value={newPro.city} onChange={(e) => setNewPro({ ...newPro, city: e.target.value })} placeholder="City" className="rounded-xl bg-black/70 border border-white/15 px-3 py-2 text-xs text-white" />
            </div>
            <select value={newPro.service_slugs[0]} onChange={(e) => setNewPro({ ...newPro, service_slugs: [e.target.value] })} className="w-full rounded-xl bg-black/70 border border-white/15 px-3 py-2 text-xs text-white">
              {services.map((s) => (
                <option key={s.slug} value={s.slug}>{s.title}</option>
              ))}
            </select>
            <button
              type="button"
              onClick={async () => {
                const ok = await adminAction({ action: 'ADD_PROVIDER_MANUAL', ...newPro }, 'Specialist added!');
                if (ok) setShowAddPro(false);
              }}
              className="w-full py-3 rounded-xl bg-[#E8BD54] text-black font-black text-xs cursor-pointer"
            >
              Save Approved Specialist
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function ServicePriceRow({ service, onSave }: { service: any; onSave: (patch: any) => void }) {
  const [std, setStd] = useState(String(service.price_standard_ghs));
  const [pro, setPro] = useState(String(service.price_pro_ghs));
  const [vip, setVip] = useState(String(service.price_vip_ghs));
  return (
    <div className="rounded-xl border border-white/10 bg-[#0B0B12] p-3.5 space-y-2">
      <div className="text-xs font-bold text-white truncate">{service.title}</div>
      <div className="grid grid-cols-4 gap-2 items-center">
        <input type="number" value={std} onChange={(e) => setStd(e.target.value)} className="rounded-lg bg-black/60 border border-white/10 px-2 py-1.5 text-xs text-white" title="Standard GHS" />
        <input type="number" value={pro} onChange={(e) => setPro(e.target.value)} className="rounded-lg bg-black/60 border border-white/10 px-2 py-1.5 text-xs text-white" title="Pro GHS" />
        <input type="number" value={vip} onChange={(e) => setVip(e.target.value)} className="rounded-lg bg-black/60 border border-white/10 px-2 py-1.5 text-xs text-white" title="VIP GHS" />
        <button
          type="button"
          onClick={() => onSave({ price_standard_ghs: Number(std), price_pro_ghs: Number(pro), price_vip_ghs: Number(vip) })}
          className="py-1.5 rounded-lg bg-[#E8BD54] text-black font-black text-[11px] cursor-pointer"
        >
          Save
        </button>
      </div>
    </div>
  );
}
