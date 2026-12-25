'use client';
import { formatDistanceToNow } from 'date-fns';

import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Bell,
  X,
  Eye,
  Radio,
  Flame,
  Heart,
  ShieldCheck,
  UserPlus,
  Users,
  AlertCircle,
  MessageCircle,
  Trash2,
  Gift,
  Settings,
  PhoneCall,
  Download,
  Share,
  PlusSquare,
  Moon,
  Sparkles,
  Loader2,
  ArrowLeft,
  CheckCheck,
  Package,
  Clapperboard,
  CheckCircle2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useGlobalNotifications } from '../../context/NotificationContext';
import { toast } from 'react-hot-toast';
import {
  fetchPushPreferences,
  subscribeToPush,
  updatePushPreferences,
  PushPreferencesPayload,
} from '../../lib/push';
import { authFetch } from '../../utils/authFetch';
import { supabase } from '../../utils/supabase';

export type LegacyNotification = {
  id: string;
  user_id: string;
  type: string;
  content: string;
  is_read: boolean;
  created_at: string;
};

const getNotificationUI = (type: string, metadata?: Record<string, any> | null) => {
  const effectiveType = String(metadata?.subtype || type || '').toLowerCase();
  switch (effectiveType) {
    case 'wave':
      return {
        icon: <span className="text-base leading-none">👋</span>,
        bgClass: 'bg-amber-500/15',
      };
    case 'profile_view':
    case 'status_view':
    case 'status_posted':
    case 'status':
      return {
        icon: <Eye size={18} className="text-pink-400" />,
        bgClass: 'bg-pink-500/15',
      };
    case 'streak':
      return {
        icon: <Flame size={18} className="text-orange-400" />,
        bgClass: 'bg-orange-500/15',
      };
    case 'accepted':
    case 'love_accepted':
    case 'match_found':
    case 'match':
      return {
        icon: <CheckCircle2 size={18} className="text-emerald-400" />,
        bgClass: 'bg-emerald-500/15',
      };
    case 'order':
    case 'service_order':
      return {
        icon: <Package size={18} className="text-amber-300" />,
        bgClass: 'bg-amber-500/15',
      };
    case 'bounty':
    case 'creator_bounty':
      return {
        icon: <Clapperboard size={18} className="text-fuchsia-300" />,
        bgClass: 'bg-fuchsia-500/15',
      };
    case 'live_started':
    case 'live_stream':
    case 'live':
      return {
        icon: <Radio size={18} className="text-amber-400" />,
        bgClass: 'bg-amber-500/10',
      };
    case 'love_request':
      return {
        icon: <Heart size={18} className="text-rose-400 fill-rose-400" />,
        bgClass: 'bg-rose-500/10',
      };
    case 'report_success':
      return {
        icon: <ShieldCheck size={18} className="text-green-400" />,
        bgClass: 'bg-green-500/10',
      };
    case 'status_liked':
      return {
        icon: <Heart size={18} className="text-rose-400" />,
        bgClass: 'bg-rose-500/10',
      };
    case 'new_follower':
      return {
        icon: <UserPlus size={18} className="text-sky-400" />,
        bgClass: 'bg-sky-500/10',
      };
    case 'group_invite':
      return {
        icon: <Users size={18} className="text-violet-400" />,
        bgClass: 'bg-violet-500/10',
      };
    case 'call_missed':
      return {
        icon: <PhoneCall size={18} className="text-rose-400" />,
        bgClass: 'bg-rose-500/15',
      };
    case 'system_alert':
      return {
        icon: <AlertCircle size={18} className="text-red-500" />,
        bgClass: 'bg-red-500/10',
      };
    case 'message':
      return {
        icon: <MessageCircle size={18} className="text-blue-400" />,
        bgClass: 'bg-blue-500/10',
      };
    case 'chat_gift':
    case 'gift':
      return {
        icon: <Gift size={18} className="text-amber-400" />,
        bgClass: 'bg-amber-500/15',
      };
    default:
      return {
        icon: <Bell size={18} className="text-indigo-400" />,
        bgClass: 'bg-indigo-500/10',
      };
  }
};

export default function NotificationDrawer({
  isOpen,
  onClose,
}: {
  isOpen?: boolean;
  onClose?: () => void;
}) {
  const { user } = useAuth();
  const {
    notifications,
    markAllAsRead,
    clearAllNotifications,
    markAsRead,
    requestPushPermission,
    permissionStatus,
    isMuted,
    toggleMute,
  } = useGlobalNotifications();

  const [filter, setFilter] = useState<'ALL' | 'LIVE' | 'STATUS' | 'GROUPS' | 'DMS' | 'CHAT_GIFTS'>('ALL');
  const [showSettings, setShowSettings] = useState(false);
  const [inboxItems, setInboxItems] = useState<any[]>([]);
  const [prefs, setPrefs] = useState<PushPreferencesPayload>({
    notify_calls: true,
    notify_live: true,
    notify_statuses: true,
    notify_gifts: true,
    notify_messages: true,
    quiet_hours_enabled: false,
    quiet_start_hour: 23,
    quiet_end_hour: 7,
  });
  const [savingPref, setSavingPref] = useState(false);
  const [testingMode, setTestingMode] = useState<'alert' | 'call' | null>(null);
  const [installPrompt, setInstallPrompt] = useState<any>(null);
  const [isIOS, setIsIOS] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const ua = window.navigator.userAgent || '';
    setIsIOS(/iPhone|iPad|iPod/i.test(ua) && !(window as any).MSStream);
    setIsStandalone(
      window.matchMedia?.('(display-mode: standalone)').matches ||
        Boolean((window.navigator as any).standalone)
    );

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', onBeforeInstall);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    markAllAsRead?.();

    if (user?.id) {
      fetchPushPreferences().then((p) => {
        if (p) setPrefs((prev) => ({ ...prev, ...p }));
      });
      supabase
        .from('notification_inbox')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(40)
        .then(({ data }) => {
          if (Array.isArray(data)) setInboxItems(data);
        });
    }
  }, [isOpen, markAllAsRead, user?.id]);

  // Realtime subscription for notification_inbox
  useEffect(() => {
    if (!user?.id) return;
    const ch = supabase
      .channel(`horpal_inbox_${user.id}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'notification_inbox',
          filter: `user_id=eq.${user.id}`,
        },
        (payload: any) => {
          if (payload?.new) {
            setInboxItems((prev) => [payload.new, ...prev].slice(0, 50));
          }
        }
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [user?.id]);

  const handleTogglePref = async (key: keyof PushPreferencesPayload, value: boolean | number) => {
    const next = { ...prefs, [key]: value };
    setPrefs(next);
    setSavingPref(true);
    try {
      const ok = await updatePushPreferences({ [key]: value });
      if (ok) toast.success('Alert preference saved');
    } finally {
      setSavingPref(false);
    }
  };

  const handleEnableOutsideAlerts = async () => {
    try {
      requestPushPermission?.();
      if (typeof window !== 'undefined' && 'Notification' in window) {
        const perm =
          Notification.permission === 'granted'
            ? 'granted'
            : await Notification.requestPermission();
        if (perm === 'granted') {
          const ok = await subscribeToPush(user?.id, prefs);
          if (ok) {
            toast.success('Outside-the-app alerts enabled on this device!');
          } else {
            toast('Browser alerts enabled. Push sync pending server keys.', { icon: '🔔' });
          }
        }
      }
    } catch {}
  };

  const handleTest = async (mode: 'alert' | 'call') => {
    setTestingMode(mode);
    try {
      await handleEnableOutsideAlerts();
      const res = await authFetch('/api/push/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode }),
      });
      const data = await res.json().catch(() => null);
      if (data?.sent > 0) {
        toast.success(
          mode === 'call' ? 'Test ring sent! Check your notifications.' : 'Test alert sent!'
        );
      } else {
        // Fallback immediate local SW alert so user verifies device ring UX even before VAPID deploy
        if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
          const reg = await navigator.serviceWorker.getRegistration();
          reg?.active?.postMessage(
            mode === 'call'
              ? {
                  type: 'INCOMING_CALL',
                  payload: {
                    callId: `local-test-${Date.now()}`,
                    callerId: user?.id || 'test',
                    callerName: 'HorPal Test Ring',
                    callType: 'video',
                    isTest: true,
                  },
                }
              : {
                  type: 'SHOW_NOTIFICATION',
                  payload: {
                    type: 'gift',
                    title: '✨ HorPal Alerts Ready!',
                    body: 'Local alert test succeeded on this device.',
                  },
                }
          );
        }
        toast(
          data?.vapidReady === false
            ? 'Local preview triggered. Outside-the-app push activation is pending.'
            : 'Local preview triggered. Tap Enable Phone Alerts on this device.',
          { icon: '🔔', duration: 4500 }
        );
      }
    } finally {
      setTestingMode(null);
    }
  };

  const handleInstallClick = async () => {
    if (!installPrompt) return;
    try {
      installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice?.outcome === 'accepted') {
        toast.success('HorPal installed! Closed-app ringing is now super reliable.');
        setInstallPrompt(null);
      }
    } catch {}
  };

  // Merge notification_inbox rows with legacy notifications
  const mergedItems = React.useMemo(() => {
    const map = new Map<string, any>();
    for (const item of inboxItems) {
      map.set(`inbox-${item.id}`, {
        id: `inbox-${item.id}`,
        rawId: item.id,
        source: 'inbox',
        user_id: item.user_id,
        actor_id: item.actor_id,
        type: item.type,
        title: item.title,
        content: item.body,
        message: item.body,
        action_url: item.action_url,
        metadata: item.metadata || null,
        is_read: Boolean(item.is_read),
        created_at: item.created_at,
      });
    }
    for (const n of notifications) {
      if (user?.id && n.user_id && n.user_id !== user.id && n.recipient_id !== user.id) continue;
      map.set(n.id, n);
    }
    return Array.from(map.values()).sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
  }, [inboxItems, notifications, user?.id]);

  const handleMarkAllReadAction = async () => {
    markAllAsRead?.();
    setInboxItems((prev) => prev.map((it) => ({ ...it, is_read: true })));
    if (user?.id) {
      await supabase
        .from('notification_inbox')
        .update({ is_read: true })
        .eq('user_id', user.id)
        .eq('is_read', false)
        .then(() => {}, () => {});
    }
    toast.success('All notifications marked as read');
  };

  const filteredItems = mergedItems.filter((n) => {
    const t = String(n.metadata?.subtype || n.type || '').toLowerCase();
    if (filter === 'ALL') return true;
    if (filter === 'LIVE') return t === 'live_started' || t === 'live';
    if (filter === 'STATUS') return t === 'status_posted' || t === 'status_liked' || t === 'status' || t === 'profile_view';
    if (filter === 'GROUPS') return (t === 'message' && n.room_id) || t === 'group_invite';
    if (filter === 'DMS')
      return (
        (t === 'message' && !n.room_id) ||
        t === 'love_request' ||
        t === 'love_accepted' ||
        t === 'accepted' ||
        t === 'match_found' ||
        t === 'match' ||
        t === 'wave' ||
        t === 'streak' ||
        t === 'call_missed'
      );
    if (filter === 'CHAT_GIFTS') return t === 'chat_gift' || t === 'gift';
    return true;
  });

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => onClose?.()}
            className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50"
          />
          <motion.div
            initial={{ opacity: 0, y: -30, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -20, scale: 0.95 }}
            transition={{ type: 'spring', damping: 25, stiffness: 300 }}
            className="fixed top-16 right-3 left-3 sm:left-auto sm:right-4 sm:w-[380px] max-h-[80vh] bg-[#09090d]/95 backdrop-blur-3xl border border-white/10 rounded-[2rem] shadow-[0_40px_100px_rgba(0,0,0,0.9)] z-[9999] p-2 flex flex-col overflow-hidden"
          >
            {/* Header */}
            <div className="flex flex-col border-b border-white/10">
              <div className="flex justify-between items-center px-4 py-3.5 gap-2">
                <div className="flex items-center gap-2">
                  {showSettings && (
                    <button
                      type="button"
                      onClick={() => setShowSettings(false)}
                      className="p-1 rounded-full bg-white/5 hover:bg-white/10 text-white/80"
                      aria-label="Back to notifications"
                    >
                      <ArrowLeft size={15} />
                    </button>
                  )}
                  <h3 className="text-white font-black text-lg tracking-tight">
                    {showSettings ? 'Alert Settings' : 'Activity'}
                  </h3>
                </div>
                <div className="flex flex-row items-center gap-2">
                  {!showSettings && (
                    <button
                      type="button"
                      onClick={() => void handleMarkAllReadAction()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/35 text-[10px] font-black text-amber-200 transition cursor-pointer whitespace-nowrap"
                      title="Mark All Read"
                    >
                      <CheckCheck size={12} />
                      <span>Mark Read</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowSettings((v) => !v)}
                    className={`p-1.5 rounded-full border transition ${
                      showSettings
                        ? 'border-amber-400/60 bg-amber-500/20 text-amber-300'
                        : 'border-white/10 bg-white/5 text-white/70 hover:text-white'
                    }`}
                    title="Notification Settings"
                  >
                    <Settings size={14} />
                  </button>
                  {!showSettings && (
                    <>
                      <button
                        type="button"
                        onClick={toggleMute}
                        className={`relative inline-flex h-4 w-8 flex-shrink-0 items-center rounded-full transition-colors ${
                          isMuted ? 'bg-amber-500' : 'bg-zinc-700'
                        }`}
                        title={isMuted ? 'Unmute notifications' : 'Mute notifications'}
                      >
                        <span
                          className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${
                            isMuted ? 'translate-x-4' : 'translate-x-1'
                          }`}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          clearAllNotifications?.();
                          setInboxItems([]);
                          toast.success('All notifications cleared');
                        }}
                        className="text-red-400 hover:text-red-300 transition-colors"
                        title="Clear All"
                      >
                        <Trash2 size={14} />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => onClose?.()}
                    className="text-white/60 hover:text-white flex-shrink-0"
                  >
                    <X size={16} />
                  </button>
                </div>
              </div>

              {!showSettings && (
                <div className="flex items-center gap-2 px-4 pb-3 overflow-x-auto scrollbar-hide">
                  {[
                    { id: 'ALL', label: 'All', active: 'bg-amber-400 text-black' },
                    { id: 'LIVE', label: 'Live 🔴', active: 'bg-rose-500 text-white' },
                    { id: 'STATUS', label: 'Status ✨', active: 'bg-sky-500 text-white' },
                    { id: 'CHAT_GIFTS', label: 'Gifts 🎁', active: 'bg-amber-500 text-black' },
                    { id: 'DMS', label: 'DMs & Waves', active: 'bg-blue-500 text-white' },
                    { id: 'GROUPS', label: 'Groups', active: 'bg-violet-500 text-white' },
                  ].map((pill) => (
                    <button
                      key={pill.id}
                      type="button"
                      onClick={() => setFilter(pill.id as any)}
                      className={`px-3 py-1 rounded-full text-[10px] font-bold whitespace-nowrap transition-colors ${
                        filter === pill.id
                          ? pill.active
                          : 'bg-white/5 text-white/60 hover:bg-white/10'
                      }`}
                    >
                      {pill.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {showSettings ? (
              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {/* Enable Outside Alerts CTA */}
                <button
                  type="button"
                  onClick={handleEnableOutsideAlerts}
                  className="w-full p-3.5 rounded-2xl bg-gradient-to-r from-amber-500/20 via-yellow-500/15 to-amber-500/10 border border-amber-400/40 text-left flex items-center justify-between hover:border-amber-300 transition"
                >
                  <div>
                    <p className="text-xs font-black uppercase tracking-wider text-amber-300">
                      {permissionStatus === 'granted' ? 'Alerts Enabled ✓' : 'Enable Phone Alerts'}
                    </p>
                    <p className="text-[11px] text-white/70 mt-0.5">
                      Receive ringing calls, gifts & live alerts even when closed.
                    </p>
                  </div>
                  <Bell className="w-5 h-5 text-amber-300 shrink-0" />
                </button>

                {/* Category Toggles */}
                <div className="rounded-2xl border border-white/10 bg-white/[0.03] divide-y divide-white/5">
                  {[
                    { key: 'notify_calls', label: 'Incoming Calls', desc: 'Priority ringtone & lock-screen buttons' },
                    { key: 'notify_live', label: 'Live Alerts', desc: 'When friends go live on HorPal' },
                    { key: 'notify_statuses', label: 'Status Updates', desc: 'New photos & video statuses' },
                    { key: 'notify_gifts', label: 'Gifts Received', desc: 'Instant coin & gift celebrations' },
                    { key: 'notify_messages', label: 'Messages & Matches', desc: 'DMs, waves, streaks & matches' },
                  ].map((item) => {
                    const checked = Boolean((prefs as any)[item.key] !== false);
                    return (
                      <div key={item.key} className="flex items-center justify-between px-4 py-3 gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-white">{item.label}</p>
                          <p className="text-[10px] text-zinc-400">{item.desc}</p>
                        </div>
                        <button
                          type="button"
                          disabled={savingPref}
                          onClick={() =>
                            handleTogglePref(item.key as keyof PushPreferencesPayload, !checked)
                          }
                          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                            checked ? 'bg-amber-400' : 'bg-zinc-700'
                          }`}
                        >
                          <span
                            className={`inline-block h-3.5 w-3.5 transform rounded-full bg-black transition-transform ${
                              checked ? 'translate-x-4.5' : 'translate-x-1'
                            }`}
                          />
                        </button>
                      </div>
                    );
                  })}
                </div>

                {/* Quiet Hours */}
                <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Moon className="w-4 h-4 text-indigo-300" />
                      <div>
                        <p className="text-xs font-bold text-white">Quiet Hours</p>
                        <p className="text-[10px] text-zinc-400">
                          Silence non-call alerts while sleeping
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        handleTogglePref('quiet_hours_enabled', !prefs.quiet_hours_enabled)
                      }
                      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                        prefs.quiet_hours_enabled ? 'bg-indigo-400' : 'bg-zinc-700'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-black transition-transform ${
                          prefs.quiet_hours_enabled ? 'translate-x-4.5' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                  {prefs.quiet_hours_enabled && (
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <label className="text-[10px] text-zinc-400 flex flex-col gap-1">
                        Start Hour (0–23)
                        <input
                          type="number"
                          min={0}
                          max={23}
                          value={prefs.quiet_start_hour ?? 23}
                          onChange={(e) =>
                            handleTogglePref('quiet_start_hour', Number(e.target.value))
                          }
                          className="rounded-xl bg-black/70 border border-white/15 px-3 py-1.5 text-xs text-white"
                        />
                      </label>
                      <label className="text-[10px] text-zinc-400 flex flex-col gap-1">
                        End Hour (0–23)
                        <input
                          type="number"
                          min={0}
                          max={23}
                          value={prefs.quiet_end_hour ?? 7}
                          onChange={(e) =>
                            handleTogglePref('quiet_end_hour', Number(e.target.value))
                          }
                          className="rounded-xl bg-black/70 border border-white/15 px-3 py-1.5 text-xs text-white"
                        />
                      </label>
                    </div>
                  )}
                </div>

                {/* Test Ring / Alert */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={Boolean(testingMode)}
                    onClick={() => handleTest('alert')}
                    className="py-2.5 px-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold text-white flex items-center justify-center gap-1.5"
                  >
                    {testingMode === 'alert' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                    )}
                    Test Alert
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(testingMode)}
                    onClick={() => handleTest('call')}
                    className="py-2.5 px-3 rounded-xl bg-gradient-to-r from-amber-400 to-yellow-500 text-black text-xs font-black flex items-center justify-center gap-1.5"
                  >
                    {testingMode === 'call' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <PhoneCall className="w-3.5 h-3.5" />
                    )}
                    Test Ring
                  </button>
                </div>

                {/* PWA Install Helper */}
                {!isStandalone && installPrompt && (
                  <button
                    type="button"
                    onClick={handleInstallClick}
                    className="w-full py-3 px-4 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-xs font-black flex items-center justify-center gap-2 hover:bg-emerald-500/30 transition"
                  >
                    <Download className="w-4 h-4" />
                    Install HorPal App (Best for Background Calls)
                  </button>
                )}

                {!isStandalone && isIOS && (
                  <div className="rounded-2xl border border-amber-400/30 bg-amber-500/10 p-3.5 space-y-2">
                    <p className="text-[11px] font-black uppercase tracking-wider text-amber-300">
                      iPhone Outside-App Alerts (2 Steps)
                    </p>
                    <div className="flex items-center gap-2 text-xs text-white/85">
                      <Share className="w-4 h-4 text-amber-300 shrink-0" />
                      <span>1. Tap the Safari <strong>Share</strong> icon</span>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-white/85">
                      <PlusSquare className="w-4 h-4 text-amber-300 shrink-0" />
                      <span>2. Tap <strong>Add to Home Screen</strong> & open HorPal from there</span>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <>
                {typeof window !== 'undefined' &&
                  'Notification' in window &&
                  permissionStatus !== 'granted' && (
                    <div
                      onClick={handleEnableOutsideAlerts}
                      className="mx-3 mt-3 p-3 bg-gradient-to-r from-amber-500/20 to-orange-500/15 border border-amber-400/35 rounded-xl cursor-pointer hover:bg-amber-500/25 transition-all flex items-center justify-between"
                    >
                      <div className="flex flex-col gap-0.5">
                        <span className="text-white font-bold text-xs">
                          🔔 Enable Outside-the-App Alerts & Calls
                        </span>
                        <span className="text-white/65 text-[11px]">
                          Tap so HorPal can ring & alert you even when closed
                        </span>
                      </div>
                    </div>
                  )}

                <div className="flex-1 max-h-[420px] overflow-y-auto p-3 space-y-2">
                  {filteredItems.length === 0 ? (
                    <p className="text-white/50 text-sm text-center py-12">
                      No notifications yet
                    </p>
                  ) : (
                    filteredItems.map((notif) => {
                      const ui = getNotificationUI(notif.type, notif.metadata);
                      const displayMessage =
                        notif.content || notif.message || 'New activity on your account';

                      let relTime = '';
                      try {
                        relTime = formatDistanceToNow(new Date(notif.created_at), {
                          addSuffix: true,
                        })
                          .replace('about ', '')
                          .replace('less than a minute ago', 'Just now');
                      } catch {
                        relTime = '';
                      }

                      return (
                        <div
                          key={notif.id}
                          onClick={() => {
                            if (notif.source === 'inbox' && notif.rawId) {
                              supabase
                                .from('notification_inbox')
                                .update({ is_read: true })
                                .eq('id', notif.rawId)
                                .then(() => {});
                              setInboxItems((prev) =>
                                prev.map((it) =>
                                  it.id === notif.rawId ? { ...it, is_read: true } : it
                                )
                              );
                            } else {
                              markAsRead(notif.id);
                            }
                            const actionUrl = String(notif.action_url || '');
                            if (
                              actionUrl.startsWith('/services') ||
                              actionUrl.startsWith('/creator-bounty')
                            ) {
                              onClose?.();
                              window.location.href = actionUrl;
                              return;
                            }
                            if (
                              typeof window !== 'undefined' &&
                              window.location.pathname !== '/' &&
                              actionUrl.startsWith('/')
                            ) {
                              onClose?.();
                              window.location.href = actionUrl;
                              return;
                            }
                            window.dispatchEvent(
                              new CustomEvent('horpal:navigate-notification', { detail: notif })
                            );
                            onClose?.();
                          }}
                          className={`relative flex items-start gap-3 p-3.5 rounded-2xl transition-all cursor-pointer border overflow-hidden hover:bg-white/10 ${
                            notif.is_read
                              ? 'bg-zinc-950/60 border-white/5'
                              : 'bg-amber-500/[0.06] border-amber-400/25'
                          }`}
                        >
                          <div
                            className={`p-2 rounded-full ${ui.bgClass} flex items-center justify-center flex-shrink-0 mt-0.5`}
                          >
                            {notif.actor_avatar_url ? (
                              <img
                                src={notif.actor_avatar_url}
                                alt=""
                                className="w-6 h-6 rounded-full object-cover"
                              />
                            ) : (
                              ui.icon
                            )}
                          </div>
                          <div className="flex flex-col flex-1 min-w-0">
                            {notif.title && (
                              <span className="text-xs text-white font-bold leading-tight line-clamp-2 mb-0.5">
                                {notif.title}
                              </span>
                            )}
                            <span className="text-[11px] text-zinc-400 line-clamp-2">
                              {displayMessage}
                            </span>
                            {relTime && (
                              <span className="text-[10px] text-white/30 font-semibold uppercase tracking-wider mt-1.5">
                                {relTime}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </>
            )}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
